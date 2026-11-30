const Telemetry = require('../models/Telemetry');
const { pool } = require('../config/pg');
const { JAKARTA_STATIONS } = require('../config/jakartaStations');
const fs = require('fs');
const csv = require('csv-parser');
const path = require('path');

let lastRandomizedAt = null;
let activeRefreshPromise = null;
const RANDOMIZE_INTERVAL_MS = 10 * 60 * 1000; // 10 menit

const resolveCsvPath = () => {
    const candidates = [
        path.join(process.cwd(), 'data_ispu_jakarta.csv'),
        path.join(__dirname, '../data_ispu_jakarta.csv')
    ];
    return candidates.find((p) => fs.existsSync(p)) || candidates[0];
};

const classifyISPU = (val) => {
    if (val <= 50) return 'BAIK';
    if (val <= 100) return 'SEDANG';
    if (val <= 199) return 'TIDAK SEHAT';
    if (val <= 299) return 'SANGAT TIDAK SEHAT';
    return 'BERBAHAYA';
};

const buildUrgentWarningPayload = (st) => {
    const ispu = Number(st.ispuMax) || Number(st.pm25) || 50;
    const affectedArea = Number(Math.min(25, Math.max(3.5, 3 + ispu / 16)).toFixed(1));

    let pollutionSource = 'Emisi Transportasi & Partikulat Perkotaan';
    if (st.criticalPollutant === 'SO2') pollutionSource = 'Emisi Industri & Pembangkit Listrik';
    else if (st.criticalPollutant === 'NO2' || st.criticalPollutant === 'CO') pollutionSource = 'Kepadatan Lalu Lintas & Kendaraan Berat';
    else if (st.criticalPollutant === 'O3') pollutionSource = 'Reaksi Fotokimia & Emisi Urban';

    const severityScore = Math.min(100, Math.max(15, Math.round((ispu / 240) * 100)));
    const priorityIndex = Math.min(100, Math.round(severityScore * 0.8 + Math.min(20, affectedArea * 1.1)));

    let urgencyLevel = 'Level 1 - Monitoring';
    let targetInstitution = `Suku Dinas Lingkungan Hidup ${st.region}`;
    let recommendedAction = `Lakukan pemantauan rutin kualitas udara di sekitar ${st.locationName} (${st.region}) serta edukasi uji emisi kendaraan.`;

    if (ispu >= 200 || priorityIndex >= 80) {
        urgencyLevel = 'Level 3 - High Risk';
        targetInstitution = 'DLH DKI Jakarta, Dinas Perhubungan & Dinas Kesehatan DKI';
        recommendedAction = `Kerahkan unit water mist generator di ${st.locationName} (radius ${affectedArea} km²), terapkan rekayasa lalu lintas, inspeksi sumber ${pollutionSource.toLowerCase()}, dan terbitkan imbauan pembatasan aktivitas luar ruangan.`;
    } else if (ispu >= 101 || priorityIndex >= 55) {
        urgencyLevel = 'Level 2 - Attention';
        targetInstitution = 'Dinas Lingkungan Hidup (DLH) & Dinas Perhubungan DKI Jakarta';
        recommendedAction = `Lakukan inspeksi sumber emisi (${pollutionSource}) pada radius ${affectedArea} km² di sekitar ${st.locationName}, perketat razia uji emisi, dan siagakan penyemprotan water mist.`;
    }

    const warningMessage = `Peringatan ${urgencyLevel} di ${st.locationName}, ${st.region}: ISPU mencapai ${ispu} (${st.categori}) dengan polutan kritis ${st.criticalPollutant}.`;

    return {
        stationId: st.stationId,
        locationName: st.locationName,
        severityScore,
        affectedArea,
        pollutionSource,
        priorityIndex,
        urgencyLevel,
        targetInstitution,
        recommendedAction,
        warningMessage
    };
};

const refreshTop5UrgentWarnings = async (stationSnapshots) => {
    await pool.query(`TRUNCATE TABLE warning_logs RESTART IDENTITY`);

    const top5Worst = [...stationSnapshots]
        .sort((a, b) => b.ispuMax - a.ispuMax)
        .slice(0, 5);

    for (const st of top5Worst) {
        const w = buildUrgentWarningPayload(st);
        await pool.query(
            `INSERT INTO warning_logs
            (station_id, location_name, severity_score, affected_area, pollution_source, priority_index, urgency_level, target_institution, recommended_action, warning_message, is_approved)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE)`,
            [
                w.stationId,
                w.locationName,
                w.severityScore,
                w.affectedArea,
                w.pollutionSource,
                w.priorityIndex,
                w.urgencyLevel,
                w.targetInstitution,
                w.recommendedAction,
                w.warningMessage
            ]
        );
    }
};

const randomizeISPUFromCSV = async () => {
    const csvFilePath = resolveCsvPath();
    if (!fs.existsSync(csvFilePath)) {
        throw new Error(`File data_ispu_jakarta.csv tidak ditemukan di ${csvFilePath}`);
    }

    const rowsByStation = new Map();

    await new Promise((resolve, reject) => {
        fs.createReadStream(csvFilePath)
            .pipe(csv({ mapHeaders: ({ header }) => header.replace(/^\uFEFF/, '').trim() }))
            .on('data', (row) => {
                const stasiunRaw = String(row.stasiun || '');
                const match = stasiunRaw.match(/DKI\d+/);
                if (!match) return;

                const stationId = match[0];
                if (!JAKARTA_STATIONS[stationId]) return;

                const kategori = String(row.kategori || '').trim().toUpperCase();
                if (!kategori || kategori === 'TIDAK ADA DATA') return;

                const pm25 = Number(row.pm_duakomalima);
                const maxVal = Number(row.max);
                if (isNaN(pm25) && isNaN(maxVal)) return;

                if (!rowsByStation.has(stationId)) rowsByStation.set(stationId, []);
                rowsByStation.get(stationId).push(row);
            })
            .on('end', resolve)
            .on('error', reject);
    });

    const validIds = Object.keys(JAKARTA_STATIONS);
    await Telemetry.deleteMany({ stationId: { $nin: validIds } });

    const now = new Date();
    const bucketDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const syncedStations = [];
    const currentSnapshots = [];

    for (const stationId of validIds) {
        const meta = JAKARTA_STATIONS[stationId];
        const poolRows = rowsByStation.get(stationId) || [];
        if (poolRows.length === 0) continue;

        const availableCategories = [...new Set(poolRows.map((r) => String(r.kategori).trim().toUpperCase()))];
        const pickedCategory = availableCategories[Math.floor(Math.random() * availableCategories.length)];
        const categoryRows = poolRows.filter((r) => String(r.kategori).trim().toUpperCase() === pickedCategory);
        const chosenPool = categoryRows.length > 0 ? categoryRows : poolRows;
        const picked = chosenPool[Math.floor(Math.random() * chosenPool.length)];

        const pm25 = Number(picked.pm_duakomalima) || Number(picked.max) || 50;
        const pm10 = Number(picked.pm_sepuluh) || Math.round(pm25 * 0.75);
        const so2 = Number(picked.sulfur_dioksida) || 25;
        const co = Number(picked.karbon_monoksida) || 12;
        const o3 = Number(picked.ozon) || 22;
        const no2 = Number(picked.nitrogen_dioksida) || 28;
        const ispuMax = Number(picked.max) || Math.max(pm25, pm10, so2, co, o3, no2);
        const categori = String(picked.kategori || classifyISPU(ispuMax)).trim().toUpperCase();
        const criticalPollutant = String(picked.parameter_pencemar_kritis || 'PM25').trim().toUpperCase();

        const readingData = {
            timestamp: now,
            pm25,
            pm10,
            co,
            so2,
            no2,
            o3,
            ispuMax,
            criticalPollutant,
            categori,
            temperature: Number((27.5 + Math.random() * 5.0).toFixed(1)),
            humidity: Math.round(62 + Math.random() * 24),
            windSpeed: Number((1.2 + Math.random() * 3.5).toFixed(1)),
            externalEvent: 'Normal'
        };

        const updated = await Telemetry.findOneAndUpdate(
            { stationId, bucketDate },
            {
                $set: {
                    locationName: meta.locationName,
                    region: meta.region,
                    latitude: meta.latitude,
                    longitude: meta.longitude
                },
                $inc: { count: 1 },
                $push: { readings: { $each: [readingData], $slice: -24 } }
            },
            { upsert: true, new: true }
        );

        syncedStations.push(updated);
        currentSnapshots.push({
            stationId,
            locationName: meta.locationName,
            region: meta.region,
            ispuMax,
            pm25,
            pm10,
            so2,
            co,
            o3,
            no2,
            criticalPollutant,
            categori
        });
    }

    await refreshTop5UrgentWarnings(currentSnapshots);

    lastRandomizedAt = now.toISOString();
    return { syncedStations, lastRandomizedAt };
};

// Pengganti setInterval untuk Vercel Serverless:
// Cek usia data terbaru di MongoDB; jika kosong atau sudah >= 10 menit, otomatis randomize.
const ensureFreshISPUData = async () => {
    if (activeRefreshPromise) return activeRefreshPromise;

    const nowMs = Date.now();
    if (lastRandomizedAt && nowMs - new Date(lastRandomizedAt).getTime() < RANDOMIZE_INTERVAL_MS) {
        return;
    }

    activeRefreshPromise = (async () => {
        try {
            const latestDoc = await Telemetry.findOne({ stationId: 'DKI1' }).sort({ bucketDate: -1 }).lean();
            const latestReading = latestDoc?.readings?.[latestDoc.readings.length - 1];
            const warningsCount = await pool.query('SELECT COUNT(*)::int AS total FROM warning_logs');
            const hasWarnings = (warningsCount.rows[0]?.total || 0) > 0;

            if (latestReading?.timestamp && hasWarnings) {
                const dbTimestampMs = new Date(latestReading.timestamp).getTime();
                lastRandomizedAt = new Date(dbTimestampMs).toISOString();

                if (Date.now() - dbTimestampMs < RANDOMIZE_INTERVAL_MS) {
                    return;
                }
            }

            console.log('[Serverless Auto-Sync] Data ISPU > 10 menit / kosong, memperbarui 15 titik SPKU...');
            await randomizeISPUFromCSV();
        } finally {
            activeRefreshPromise = null;
        }
    })();

    return activeRefreshPromise;
};

const addTelemetryData = async (req, res) => {
    try {
        const { stationId, locationName, pm25, pm10, co, so2, no2, o3, categori, temperature, humidity, windSpeed, externalEvent } = req.body;
        const meta = JAKARTA_STATIONS[stationId] || { locationName: locationName || stationId, region: 'DKI Jakarta', latitude: -6.1944, longitude: 106.8229 };
        const now = new Date();
        const bucketDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
        const ispuMax = Math.max(Number(pm25) || 0, Number(pm10) || 0, Number(so2) || 0, Number(co) || 0, Number(no2) || 0, Number(o3) || 0);

        const readingData = {
            timestamp: now,
            pm25: Number(pm25) || 0,
            pm10: Number(pm10) || 0,
            co: Number(co) || 0,
            so2: Number(so2) || 0,
            no2: Number(no2) || 0,
            o3: Number(o3) || 0,
            ispuMax,
            criticalPollutant: 'PM25',
            categori: categori || classifyISPU(ispuMax),
            temperature: temperature ?? 29.0,
            humidity: humidity ?? 75.0,
            windSpeed: windSpeed ?? 2.5,
            externalEvent: externalEvent || 'Normal'
        };

        const updatedBucket = await Telemetry.findOneAndUpdate(
            { stationId, bucketDate },
            {
                $set: {
                    locationName: meta.locationName,
                    region: meta.region,
                    latitude: meta.latitude,
                    longitude: meta.longitude
                },
                $inc: { count: 1 },
                $push: { readings: { $each: [readingData], $slice: -24 } }
            },
            { upsert: true, new: true }
        );

        res.status(201).json({ success: true, message: 'Telemetry data successfully stored', data: updatedBucket });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const syncISPUData = async (req, res) => {
    try {
        const { syncedStations, lastRandomizedAt: ts } = await randomizeISPUFromCSV();
        res.status(201).json({
            success: true,
            message: 'Berhasil menyinkronkan data ISPU',
            lastRandomizedAt: ts,
            data: syncedStations
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getTelemetryByStation = async (req, res) => {
    try {
        const { stationId } = req.params;
        const data = await Telemetry.find({ stationId }).sort({ bucketDate: -1 });
        res.status(200).json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getLastRandomizedAt = () => lastRandomizedAt;

module.exports = {
    addTelemetryData,
    syncISPUData,
    getTelemetryByStation,
    randomizeISPUFromCSV,
    ensureFreshISPUData,
    getLastRandomizedAt,
    RANDOMIZE_INTERVAL_MS
};