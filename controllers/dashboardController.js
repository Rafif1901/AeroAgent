const Telemetry = require('../models/Telemetry');
const { pool } = require('../config/pg');
const { JAKARTA_STATIONS } = require('../config/jakartaStations');
const { getLastRandomizedAt } = require('./telemetryController');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const generateWithRetry = async (prompt, maxRetries = 2) => {
    const modelsToTry = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'];
    for (const modelName of modelsToTry) {
        const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { responseMimeType: 'application/json' }
        });
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                const result = await model.generateContent(prompt);
                console.log(`[Dashboard AI] Berhasil dianalisis oleh ${modelName}`);
                return JSON.parse(result.response.text());
            } catch (err) {
                const msg = err?.message || '';
                const isOverloaded = msg.includes('503') || msg.includes('high demand') || msg.includes('429');
                const isNotFound = msg.includes('404');
                console.warn(`[Dashboard AI] Gagal pada ${modelName}: ${msg}`);
                if (isNotFound) break;
                if (isOverloaded && attempt < maxRetries) {
                    await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
                } else {
                    break;
                }
            }
        }
    }
    throw new Error('GEMINI_OVERLOADED');
};

// @desc    Analisis Agent 2, 3, dan 4 (Khusus Admin)
// @route   POST /api/dashboard/analyze
const analyzeAndEscalate = async (req, res) => {
    try {
        let {
            stationId, locationName, pm25, pm10, co,
            so2 = 0, no2 = 0, o3 = 0,
            affectedArea = 5.0,
            pollutionSource = 'Urban Traffic & Industrial Activity'
        } = req.body;

        if (!stationId) {
            return res.status(400).json({ success: false, message: 'stationId is required for Priority Analysis' });
        }

        if (pm25 === undefined) {
            const latestBucket = await Telemetry.findOne({ stationId }).sort({ bucketDate: -1 });
            if (!latestBucket || latestBucket.readings.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: `Data telemetri stasiun ${stationId} belum ditemukan. Jalankan sync-ispu terlebih dahulu.`
                });
            }
            const latestReading = latestBucket.readings[latestBucket.readings.length - 1];
            locationName = locationName || latestBucket.locationName;
            pm25 = latestReading.pm25;
            pm10 = latestReading.pm10;
            co = latestReading.co;
            so2 = latestReading.so2 || 0;
            no2 = latestReading.no2 || 0;
            o3 = latestReading.o3 || 0;
        }

        const prompt = `
Anda adalah inti kecerdasan buatan AeroAgent untuk Pemerintah Provinsi DKI Jakarta (Agents 2, 3, 4).
Data Lingkungan Saat Ini:
- Stasiun SPKU: ${stationId} (${locationName || stationId})
- PM2.5: ${pm25} | PM10: ${pm10 || 0} | CO: ${co || 0} | SO2: ${so2} | NO2: ${no2} | O3: ${o3}
- Luas Area Terdampak: ${affectedArea} km² | Sumber Polusi: ${pollutionSource}

Kembalikan HANYA format JSON:
{
  "severity_score": <number 0-100>,
  "priority_index": <number 0-100>,
  "urgency_level": "<Level 1 - Monitoring | Level 2 - Attention | Level 3 - High Risk>",
  "target_institution": "<nama instansi Pemprov DKI Jakarta>",
  "recommended_action": "<rekomendasi tindakan lapangan konkret>",
  "warning_message": "<ringkasan peringatan dini>"
}`;

        let aiDecision;
        let executionMode = 'Gemini 3.8 Flash Live AI';

        try {
            aiDecision = await generateWithRetry(prompt);
        } catch (aiErr) {
            executionMode = 'AeroAgent Resilient Fallback Engine';
            const severity_score = Math.min(100, Math.round((pm25 * 0.55) + (pm10 * 0.25) + (so2 * 0.1)));
            const priority_index = Math.min(100, Math.round((severity_score * 0.75) + (Number(affectedArea) * 1.5)));
            let urgency_level = 'Level 1 - Monitoring';
            if (priority_index >= 70 || pm25 > 100) urgency_level = 'Level 3 - High Risk';
            else if (priority_index >= 45 || pm25 > 50) urgency_level = 'Level 2 - Attention';

            aiDecision = {
                severity_score,
                priority_index,
                urgency_level,
                target_institution: 'Dinas Lingkungan Hidup (DLH) & Dinas Perhubungan DKI Jakarta',
                recommended_action: `Lakukan inspeksi sumber emisi (${pollutionSource}) radius ${affectedArea} km² di sekitar ${locationName || stationId}, operasikan water mist generator, dan perketat uji emisi.`,
                warning_message: `Peringatan Kualitas Udara (${urgency_level}) di ${locationName || stationId}: ISPU PM2.5 mencapai ${pm25} dengan sumber dominan ${pollutionSource}.`
            };
        }
        await pool.query('DELETE FROM warning_logs WHERE station_id = $1', [stationId]);
        
        const savedLog = await pool.query(
            `INSERT INTO warning_logs 
            (station_id, location_name, severity_score, affected_area, pollution_source, priority_index, urgency_level, target_institution, recommended_action, warning_message) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
            [
                stationId, locationName || stationId, Number(aiDecision.severity_score), affectedArea,
                pollutionSource, Number(aiDecision.priority_index), aiDecision.urgency_level,
                aiDecision.target_institution, aiDecision.recommended_action, aiDecision.warning_message
            ]
        );

        res.status(201).json({
            success: true,
            message: `Analisis Agent 2, 3, 4 selesai (${executionMode})`,
            data: savedLog.rows[0]
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

// @desc    Ambil data lengkap 15 Titik Jakarta untuk Landing Page, Dashboard & Satellite Heatmap
// @route   GET /api/dashboard/overview
const getDashboardOverview = async (req, res) => {
    try {
const warningsResult = await pool.query(
    `SELECT * FROM warning_logs
     WHERE station_id LIKE 'DKI%'
     ORDER BY priority_index DESC, id ASC
     LIMIT 5`
);
        const buckets = await Telemetry.find().sort({ bucketDate: -1 });
        const stationMap = new Map();

        for (const bucket of buckets) {
            const safeId = bucket.stationId ? String(bucket.stationId).trim() : '';
            if (!safeId || !JAKARTA_STATIONS[safeId] || stationMap.has(safeId) || !bucket.readings?.length) continue;

            const latestReading = bucket.readings[bucket.readings.length - 1];
            const meta = JAKARTA_STATIONS[safeId];
            const aqi = Number(latestReading.ispuMax) || Math.max(
                Number(latestReading.pm25) || 0,
                Number(latestReading.pm10) || 0,
                Number(latestReading.so2) || 0,
                Number(latestReading.co) || 0,
                Number(latestReading.o3) || 0,
                Number(latestReading.no2) || 0
            );

            stationMap.set(safeId, {
                stationId: safeId,
                locationName: bucket.locationName || meta.locationName,
                region: bucket.region || meta.region,
                latitude: bucket.latitude ?? meta.latitude,
                longitude: bucket.longitude ?? meta.longitude,
                aqi: Math.round(aqi),
                latestReading
            });
        }

        const allStations = Array.from(stationMap.values()).sort((a, b) => b.aqi - a.aqi);

        res.status(200).json({
            success: true,
            lastRandomizedAt: getLastRandomizedAt(),
            summary: {
                totalMonitoredStations: allStations.length,
                allStations,
                criticalAreasRank: allStations.slice(0, 5),
                latestWarningsAndActions: warningsResult.rows
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

// @desc    Validasi Human-in-the-Loop (Khusus Admin)
// @route   PATCH /api/dashboard/warnings/:id/approve
const approveTaskDispatch = async (req, res) => {
    try {
        const { id } = req.params;
        const approvedBy = req.user?.username || 'Admin Government';

        const result = await pool.query(
            `UPDATE warning_logs SET is_approved = TRUE, approved_by = $1 WHERE id = $2 RETURNING *`,
            [approvedBy, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Warning log not found' });
        }

        res.status(200).json({
            success: true,
            message: `Task dispatch divalidasi oleh admin (${approvedBy})`,
            data: result.rows[0]
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

module.exports = { analyzeAndEscalate, getDashboardOverview, approveTaskDispatch };