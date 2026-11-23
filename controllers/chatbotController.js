const Telemetry = require('../models/Telemetry');
const { pool } = require('../config/pg');
const { JAKARTA_STATIONS } = require('../config/jakartaStations');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const generateChatWithRetry = async (prompt, maxRetries = 2) => {
    const modelsToTry = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'];
    let lastError = null;

    for (const modelName of modelsToTry) {
        const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { responseMimeType: 'application/json' }
        });

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                const result = await model.generateContent(prompt);
                const rawText = result.response.text();
                const parsed = JSON.parse(rawText);
                console.log(`[Chatbot AI] Berhasil dijawab oleh ${modelName}`);
                return parsed;
            } catch (err) {
                lastError = err;
                const msg = err?.message || '';
                const isOverloaded = msg.includes('503') || msg.includes('high demand') || msg.includes('429');
                const isNotFound = msg.includes('404');

                console.warn(`[Chatbot AI] Gagal pada ${modelName} (percobaan ${attempt}): ${msg}`);

                if (isNotFound) break;
                if (isOverloaded && attempt < maxRetries) {
                    await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
                } else {
                    break;
                }
            }
        }
    }

    throw lastError || new Error('GEMINI_UNAVAILABLE');
};

const getHealthInstructionByAqi = (aqi, locationName) => {
    if (aqi <= 50) {
        return `Udara di ${locationName} sangat baik (ISPU ${aqi}). Aman untuk olahraga dan beraktivitas di luar ruangan tanpa masker.`;
    }
    if (aqi <= 100) {
        return `Udara di ${locationName} kategori sedang (ISPU ${aqi}). Aktivitas luar masih aman, kelompok sensitif disarankan memantau kualitas udara.`;
    }
    if (aqi <= 199) {
        return `Udara di ${locationName} tidak sehat (ISPU ${aqi}). Gunakan masker KN95/N95 dan kurangi aktivitas fisik berat di luar ruangan.`;
    }
    return `Peringatan! Udara di ${locationName} sangat tidak sehat (ISPU ${aqi}). Tetap berada di dalam ruangan, tutup ventilasi, dan gunakan air purifier.`;
};

const buildSmartFallbackAnswer = (message, matchedStation, destStation, cleanestTransit, stationList, reductionPct) => {
    const q = String(message || '').toLowerCase().trim();

    // 1. Sapaan / obrolan ringan
    if (/^(halo|hai|hi|hello|hey|selamat (pagi|siang|sore|malam)|p|tes|test)[\s!.,?]*$/i.test(q)) {
        return `Halo! Saya Aero Chat Bot, asisten pemantau kualitas udara DKI Jakarta. Saat ini saya memantau 15 titik SPKU Jakarta (lokasi aktif Anda: ${matchedStation.locationName}, ISPU ${matchedStation.aqi} - ${matchedStation.categori}). Ada yang ingin Anda tanyakan soal kualitas udara, saran olahraga, atau rute aman?`;
    }

    if (q.includes('terima kasih') || q.includes('makasih') || q.includes('thanks')) {
        return `Sama-sama! Jaga kesehatan selalu, dan silakan tanyakan kapan saja jika ingin mengecek kualitas udara atau rute aman di Jakarta.`;
    }

    // 2. Pertanyaan area terparah / terbersih
    if (q.includes('terparah') || q.includes('paling buruk') || q.includes('paling kotor') || q.includes('kritis')) {
        const worst = stationList[0] || matchedStation;
        return `Titik dengan polusi tertinggi di Jakarta saat ini adalah ${worst.locationName}, ${worst.region} (${worst.stationId}) dengan ISPU ${worst.aqi} (${worst.categori}, PM2.5: ${worst.pm25} µg/m³).`;
    }

    if (q.includes('terbersih') || q.includes('paling bagus') || q.includes('paling baik') || q.includes('segar')) {
        const best = stationList[stationList.length - 1] || matchedStation;
        return `Kawasan dengan kualitas udara paling bersih saat ini adalah ${best.locationName}, ${best.region} (${best.stationId}) dengan ISPU ${best.aqi} (${best.categori}, PM2.5: ${best.pm25} µg/m³).`;
    }

    // 3. Pertanyaan olahraga / lari
    if (q.includes('olahraga') || q.includes('lari') || q.includes('jogging') || q.includes('sepeda')) {
        const best = stationList[stationList.length - 1] || matchedStation;
        if (matchedStation.aqi <= 100) {
            return `Di ${matchedStation.locationName} (${matchedStation.stationId}), ISPU saat ini ${matchedStation.aqi} (${matchedStation.categori}). Relatif aman untuk berolahraga di luar ruangan—tetap jaga hidrasi dan hindari tepi jalan raya yang padat.`;
        }
        return `Di ${matchedStation.locationName} (${matchedStation.stationId}), ISPU sedang tinggi di angka ${matchedStation.aqi} (${matchedStation.categori}). Sebaiknya tunda olahraga luar ruangan intensitas tinggi, pindah ke dalam ruangan, atau pilih kawasan yang lebih bersih seperti ${best.locationName} (ISPU ${best.aqi}).`;
    }

    // 4. Pertanyaan rute
    if (q.includes('rute') || q.includes('jalan') || q.includes('kantor') || q.includes('menuju')) {
        return `Untuk perjalanan dari ${matchedStation.locationName} menuju ${destStation.locationName}, disarankan melewati koridor via ${cleanestTransit.locationName} karena paparan PM2.5 rata-rata lebih rendah sekitar ${reductionPct}% dibandingkan jalur arteri utama.`;
    }

    // 5. Default pertanyaan umum kualitas udara
    return `Pantauan terkini di ${matchedStation.locationName}, ${matchedStation.region} (${matchedStation.stationId}): ISPU ${matchedStation.aqi} (${matchedStation.categori}) dengan PM2.5 ${matchedStation.pm25} µg/m³ dan PM10 ${matchedStation.pm10} µg/m³. ${getHealthInstructionByAqi(matchedStation.aqi, matchedStation.locationName)}`;
};

const handleChatQuery = async (req, res) => {
    try {
        const message = req.body?.message;
        const location = req.body?.location || 'Bundaran HI';
        const destination = req.body?.destination || '';

        if (!message) {
            return res.status(400).json({ success: false, message: 'Message query is required' });
        }

        const buckets = await Telemetry.find().sort({ bucketDate: -1 });
        const stationMap = new Map();

        for (const bucket of buckets) {
            const safeId = bucket.stationId ? String(bucket.stationId).trim() : '';
            if (!safeId || !JAKARTA_STATIONS[safeId] || stationMap.has(safeId) || !bucket.readings?.length) continue;

            const latest = bucket.readings[bucket.readings.length - 1];
            const meta = JAKARTA_STATIONS[safeId];
            const aqi = Math.round(Number(latest.ispuMax) || Number(latest.pm25) || 50);

            stationMap.set(safeId, {
                stationId: safeId,
                locationName: String(bucket.locationName || meta.locationName),
                region: String(bucket.region || meta.region),
                aqi,
                pm25: Number(latest.pm25) || 0,
                pm10: Number(latest.pm10) || 0,
                co: Number(latest.co) || 0,
                so2: Number(latest.so2) || 0,
                no2: Number(latest.no2) || 0,
                o3: Number(latest.o3) || 0,
                categori: String(latest.categori || 'SEDANG'),
                temperature: Number(latest.temperature) || 29.5,
                windSpeed: Number(latest.windSpeed) || 2.2,
                humidity: Number(latest.humidity) || 76
            });
        }

        const stationList = Array.from(stationMap.values()).sort((a, b) => b.aqi - a.aqi);
        const msgText = String(message || '').toLowerCase();
        const originText = String(location || '').toLowerCase();

        // Prioritaskan lokasi yang disebut langsung di pesan user, baru fallback ke dropdown lokasi
        const matchedStation =
            stationList.find((s) => msgText.includes(s.locationName.toLowerCase().split('/')[0].trim()) || msgText.includes(s.stationId.toLowerCase())) ||
            stationList.find((s) => originText.includes(s.locationName.toLowerCase().split('/')[0].trim()) || originText.includes(s.stationId.toLowerCase())) ||
            stationList[0] || {
                stationId: 'DKI1',
                locationName: 'Bundaran HI',
                region: 'Jakarta Pusat',
                aqi: 65,
                pm25: 65,
                pm10: 45,
                co: 12,
                so2: 30,
                no2: 24,
                o3: 18,
                categori: 'SEDANG',
                temperature: 29.5,
                windSpeed: 2.1,
                humidity: 78
            };

        const destText = String(destination || '').toLowerCase();
        const destStation =
            (destText && stationList.find((s) => destText.includes(s.locationName.toLowerCase().split('/')[0].trim()) || destText.includes(s.stationId.toLowerCase()))) ||
            stationList.find((s) => s.stationId !== matchedStation.stationId) ||
            matchedStation;

        const cleanestTransit =
            [...stationList]
                .reverse()
                .find((s) => s.stationId !== matchedStation.stationId && s.stationId !== destStation.stationId) ||
            stationList[stationList.length - 1] ||
            matchedStation;

        const recPm25Default = Math.max(12, Math.round((matchedStation.pm25 + cleanestTransit.pm25 + destStation.pm25) / 3));
        const altPm25Default = Math.max(recPm25Default + 8, Math.round((matchedStation.pm25 + destStation.pm25) / 2));
        const reductionPct = Math.max(5, Math.round(((altPm25Default - recPm25Default) / Math.max(1, altPm25Default)) * 100));

        const prompt = `
Anda adalah Agent 5 (Aero Chat Bot), asisten AI ramah dan cerdas dari sistem pemantauan polusi udara AeroAgent DKI Jakarta.

Pesan Pengguna: "${message}"

Konteks Data Telemetri Terverifikasi (15 Titik SPKU DKI Jakarta):
- Lokasi Aktif Pengguna: ${matchedStation.locationName}, ${matchedStation.region} (${matchedStation.stationId}) -> ISPU ${matchedStation.aqi} (${matchedStation.categori}), PM2.5=${matchedStation.pm25}, PM10=${matchedStation.pm10}, SO2=${matchedStation.so2}, CO=${matchedStation.co}, O3=${matchedStation.o3}, NO2=${matchedStation.no2}.
- Lokasi Tujuan Default: ${destStation.locationName}, ${destStation.region} (${destStation.stationId}) -> ISPU ${destStation.aqi} (${destStation.categori}), PM2.5=${destStation.pm25}.
- Data Lengkap 15 Titik (diurutkan dari ISPU tertinggi):
${JSON.stringify(stationList.map(s => ({ id: s.stationId, lokasi: s.locationName, wilayah: s.region, ispu: s.aqi, kategori: s.categori, pm25: s.pm25 })))}

Aturan Respons:
1. Jawab field "answer" SECARA NATURAL sesuai maksud pesan pengguna:
   - Jika pengguna hanya menyapa (misal "halo", "hai", "pagi", "terima kasih"), balas sapaan dengan ramah, perkenalkan diri singkat, dan tawarkan bantuan tanpa memaksakan laporan rute yang tidak ditanyakan.
   - Jika pengguna bertanya topik kualitas udara, perbandingan wilayah, kesehatan, olahraga, atau rute, jawab langsung, spesifik, dan akurat berdasarkan data 15 titik di atas (jangan mengarang angka di luar data).
2. Untuk field kartu UI ("healthInstruction" & rute):
   - BAIK (<=50): aman aktivitas luar tanpa masker.
   - SEDANG (51-100): aktivitas luar aman, masker opsional bagi kelompok sensitif.
   - TIDAK SEHAT (101-199): gunakan masker KN95/N95, kurangi aktivitas berat di luar.
   - SANGAT TIDAK SEHAT (>=200): tetap di dalam ruangan & gunakan air purifier.
   - Rute aman dari ${matchedStation.locationName} menuju ${destStation.locationName}.

Kembalikan HANYA format JSON valid berikut:
{
  "answer": "<jawaban bahasa Indonesia yang natural dan langsung menjawab pesan pengguna>",
  "aqiCategory": "<BAIK | SEDANG | TIDAK SEHAT | SANGAT TIDAK SEHAT>",
  "healthInstruction": "<1 kalimat instruksi kesehatan praktis untuk kartu UI>",
  "safeRouteBadge": "<contoh: PM2.5 lebih rendah ${reductionPct}%>",
  "recommendedRouteName": "<1. ${matchedStation.locationName} → ${destStation.locationName} (via ...)>",
  "recommendedRouteDuration": "<contoh: 24 menit>",
  "recommendedRoutePm25": "<contoh: ${recPm25Default} µg/m³>",
  "alternativeRouteName": "<Alternatif: ${matchedStation.locationName} → ${destStation.locationName} (via ...)>",
  "alternativeRouteDuration": "<contoh: 29 menit>",
  "alternativeRoutePm25": "<contoh: ${altPm25Default} µg/m³>"
}`;

        let aiOutput;
        try {
            aiOutput = await generateChatWithRetry(prompt);
        } catch (aiErr) {
            console.warn('[Chatbot Fallback] Beralih ke Smart Fallback Engine karena:', aiErr.message);
            aiOutput = {
                answer: buildSmartFallbackAnswer(message, matchedStation, destStation, cleanestTransit, stationList, reductionPct),
                aqiCategory: matchedStation.categori,
                healthInstruction: getHealthInstructionByAqi(matchedStation.aqi, matchedStation.locationName),
                safeRouteBadge: `PM2.5 lebih rendah ${reductionPct}%`,
                recommendedRouteName: `1. ${matchedStation.locationName} → ${destStation.locationName} (via ${cleanestTransit.locationName})`,
                recommendedRouteDuration: '24 menit',
                recommendedRoutePm25: `${recPm25Default} µg/m³`,
                alternativeRouteName: `Alternatif: ${matchedStation.locationName} → ${destStation.locationName} (via Arteri ${matchedStation.region})`,
                alternativeRouteDuration: '29 menit',
                alternativeRoutePm25: `${altPm25Default} µg/m³`
            };
        }

        res.status(200).json({
            success: true,
            chatbotReply: {
                sender: 'Aero Chat Bot',
                timestamp: new Date().toISOString(),
                answer: aiOutput.answer,
                dataSource: 'Satu Data DKI Jakarta (ISPU 15 Titik)',
                disclaimer: 'Berikut panduan umum, bukan saran medis personal.'
            },
            rightPanelData: {
                airQualityCard: {
                    location: `${matchedStation.locationName}, ${matchedStation.region}`,
                    aqi: matchedStation.aqi,
                    category: aiOutput.aqiCategory || matchedStation.categori,
                    pm25: `${matchedStation.pm25} µg/m³`,
                    temperature: `${matchedStation.temperature}C`,
                    windSpeed: `${matchedStation.windSpeed}km/h`,
                    humidity: `${matchedStation.humidity}%`
                },
                healthRecommendationCard: {
                    icons: ['mask', 'footwear', 'phone', 'house'],
                    instruction: aiOutput.healthInstruction || getHealthInstructionByAqi(matchedStation.aqi, matchedStation.locationName)
                },
                safeRouteCard: {
                    badge: aiOutput.safeRouteBadge || `PM2.5 lebih rendah ${reductionPct}%`,
                    routes: [
                        {
                            name: aiOutput.recommendedRouteName || `1. ${matchedStation.locationName} → ${destStation.locationName}`,
                            duration: aiOutput.recommendedRouteDuration || '24 menit',
                            avgPm25: aiOutput.recommendedRoutePm25 || `${recPm25Default} µg/m³`,
                            isRecommended: true
                        },
                        {
                            name: aiOutput.alternativeRouteName || `Alternatif: via Arteri ${matchedStation.region}`,
                            duration: aiOutput.alternativeRouteDuration || '29 menit',
                            avgPm25: aiOutput.alternativeRoutePm25 || `${altPm25Default} µg/m³`,
                            isRecommended: false
                        }
                    ]
                }
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const submitChatFeedback = async (req, res) => {
    try {
        const { userQuery, botResponse, rating, reason, comment } = req.body;
        if (!rating || !['up', 'down'].includes(String(rating).toLowerCase())) {
            return res.status(400).json({ success: false, message: 'Rating is required ("up" or "down")' });
        }

        const savedFeedback = await pool.query(
            `INSERT INTO chatbot_feedback (user_query, bot_response, rating, reason, comment)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [userQuery || '', botResponse || '', String(rating).toLowerCase(), reason || null, comment || null]
        );

        res.status(201).json({ success: true, message: 'Feedback tersimpan', data: savedFeedback.rows[0] });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

module.exports = { handleChatQuery, submitChatFeedback };