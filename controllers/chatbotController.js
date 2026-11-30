const Telemetry = require('../models/Telemetry');
const { pool } = require('../config/pg');
const { JAKARTA_STATIONS } = require('../config/jakartaStations');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = process.env.GEMINI_API_KEY
    ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
    : null;

const CHATBOT_MANUAL_GUIDE = [
    'Panduan Manual Aero Chat Bot (AeroAgent DKI Jakarta)',
    'Anda dapat menanyakan beberapa topik berikut:',
    '',
    '1. Cek Kualitas Udara Titik SPKU (15 Stasiun)',
    '   Contoh: "Bagaimana kualitas udara di Tebet?" atau "Status ISPU Bundaran HI"',
    '2. Ringkasan Wilayah Kota atau Seluruh Jakarta',
    '   Contoh: "Gimana udara Jakarta Selatan hari ini?" atau "Rata-rata ISPU seluruh Jakarta"',
    '3. Titik Polusi Tertinggi / Terparah',
    '   Contoh: "Titik mana dengan polusi tertinggi sekarang?" atau "Daftar 5 titik terparah"',
    '4. Kawasan Udara Terbersih',
    '   Contoh: "Daerah paling bersih di Jakarta mana?" atau "Titik ISPU terendah sekarang"',
    '5. Perbandingan Dua Lokasi',
    '   Contoh: "Bandingkan udara Tebet dan Kemayoran"',
    '6. Rute Paling Efektif & Alternatif (Sinkron Heatmap)',
    '   Contoh: "Rute aman dari Tebet ke Sawah Besar" atau "Bandingkan rute utama dan alternatif"',
    '7. Saran Olahraga & Aktivitas Luar Ruangan',
    '   Contoh: "Cocok untuk lari sore hari ini?" atau "Aman sepedaan di Senayan?"',
    '8. Rekomendasi Kesehatan & Masker',
    '   Contoh: "Perlu pakai masker KN95 di Kelapa Gading?" atau "Aman keluar untuk penderita asma?"',
    '9. Detail Parameter Polutan & Cuaca',
    '   Contoh: "Detail PM2.5, PM10, SO2, NO2, suhu, dan angin di Lubang Buaya"',
    '',
    'Ketik "!help" kapan saja untuk menampilkan panduan ini kembali.'
].join('\n');

// ============================================================
// 1. UTILITAS FUZZY MATCHING (TOLERANSI TYPO) & NORMALISASI
// ============================================================
const normalizeText = (text) =>
    String(text || '')
        .toLowerCase()
        .replace(/[^\w\s./-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const tokenize = (text) =>
    normalizeText(text)
        .replace(/[./-]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Levenshtein Distance untuk toleransi salah ketik (typo)
const levenshtein = (a, b) => {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;

    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    const curr = new Array(b.length + 1);

    for (let i = 1; i <= a.length; i++) {
        curr[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        }
        for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
};

const isFuzzyWordMatch = (word, target) => {
    if (!word || !target) return false;
    if (word === target) return true;
    if (word.length >= 4 && target.length >= 4 && (word.includes(target) || target.includes(word))) {
        return Math.abs(word.length - target.length) <= 2;
    }
    const maxDist = target.length <= 3 ? 0 : target.length <= 6 ? 1 : 2;
    if (Math.abs(word.length - target.length) > maxDist) return false;
    return levenshtein(word, target) <= maxDist;
};

// Toleransi ketat (maks. 1 typo) khusus nama lokasi agar "selatan" tidak cocok ke "senayan"
const isStrictStationFuzzyMatch = (word, target) => {
    if (!word || !target) return false;
    if (word === target) return true;
    const maxDist = target.length <= 4 ? 0 : 1;
    if (Math.abs(word.length - target.length) > maxDist) return false;
    return levenshtein(word, target) <= maxDist;
};

const hasFuzzyKeyword = (text, tokens, keywords) => {
    for (const kw of keywords) {
        if (kw.includes(' ')) {
            const kwParts = kw.split(' ');
            if (kwParts.every((part) => tokens.some((t) => isFuzzyWordMatch(t, part)))) {
                return true;
            }
        } else {
            if (text.includes(kw) || tokens.some((t) => isFuzzyWordMatch(t, kw))) {
                return true;
            }
        }
    }
    return false;
};

// Kata umum & nama wilayah yang dilarang memicu fuzzy match stasiun
const FUZZY_STATION_STOPWORDS = new Set([
    'jakarta', 'pusat', 'utara', 'barat', 'selatan', 'timur', 'dki',
    'jakpus', 'jakut', 'jakbar', 'jaksel', 'jaktim', 'kota', 'kecamatan', 'kec',
    'tolong', 'carikan', 'rute', 'jalur', 'paling', 'rendah', 'tinggi', 'polusi',
    'udara', 'kualitas', 'aman', 'menuju', 'dari', 'dair', 'untuk', 'sekarang',
    'hari', 'terbaik', 'terbersih', 'terparah', 'bandingkan', 'bagaimana', 'gimana'
]);

// Alias lokasi stasiun & wilayah Jakarta (mendukung singkatan + typo)
const STATION_ALIASES = {
    DKI1: ['bundaran hi', 'bunderan hi', 'hi', 'thamrin', 'menteng'],
    DKI2: ['kelapa gading', 'klp gading', 'gading'],
    DKI3: ['jagakarsa', 'lenteng agung'],
    DKI4: ['lubang buaya', 'lb buaya', 'cipayung'],
    DKI5: ['kebon jeruk', 'kbn jeruk'],
    DKI6: ['kemayoran'],
    DKI7: ['tanah abang', 'tn abang'],
    DKI8: ['tanjung priok', 'priok', 'priuk'],
    DKI9: ['pluit', 'penjaringan', 'pik'],
    DKI10: ['cengkareng'],
    DKI11: ['grogol', 'petamburan', 'grogol petamburan'],
    DKI12: ['tebet'],
    DKI13: ['kebayoran baru', 'kebayoran', 'senayan', 'blok m', 'scbd'],
    DKI14: ['cawang', 'kramat jati', 'kramatjati'],
    DKI15: ['cakung', 'pulogadung', 'pulo gadung']
};

const REGION_ALIASES = {
    'Jakarta Pusat': ['jakarta pusat', 'jakpus', 'pusat'],
    'Jakarta Utara': ['jakarta utara', 'jakut', 'utara'],
    'Jakarta Barat': ['jakarta barat', 'jakbar', 'barat'],
    'Jakarta Selatan': ['jakarta selatan', 'jaksel', 'selatan'],
    'Jakarta Timur': ['jakarta timur', 'jaktim', 'timur']
};

const getStationAliases = (st) => {
    const splitNames = st.locationName
        .toLowerCase()
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);

    return Array.from(
        new Set([
            st.locationName.toLowerCase(),
            ...splitNames,
            ...(STATION_ALIASES[st.stationId] || [])
        ])
    ).sort((a, b) => b.length - a.length);
};

const findMentionedStations = (message, stationList) => {
    const norm = normalizeText(message);
    let remainingText = norm;
    const matches = [];

    // Tahap 1: Exact match dengan word boundary (cegah "kebayoran" -> "kemayoran" & "dki13" -> "dki1")
    for (const st of stationList) {
        const idRegex = new RegExp(`\\b${escapeRegex(st.stationId.toLowerCase())}\\b`, 'i');
        const idMatch = idRegex.exec(remainingText);

        let matchIndex = -1;
        let matchedSpan = '';

        if (idMatch) {
            matchIndex = idMatch.index;
            matchedSpan = idMatch[0];
        } else {
            for (const alias of getStationAliases(st)) {
                const aliasRegex = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
                const m = aliasRegex.exec(remainingText);
                if (m) {
                    matchIndex = m.index;
                    matchedSpan = m[0];
                    break;
                }
            }
        }

        if (matchIndex !== -1) {
            matches.push({ station: st, index: matchIndex });
            // Masking teks yang sudah cocok agar tidak ikut terdeteksi fuzzy ke stasiun lain
            remainingText =
                remainingText.slice(0, matchIndex) +
                ' '.repeat(matchedSpan.length) +
                remainingText.slice(matchIndex + matchedSpan.length);
        }
    }

    // Tahap 2: Fuzzy match HANYA untuk sisa token non-wilayah dengan toleransi ketat (maks. 1 typo)
    const remainingTokens = tokenize(remainingText).filter(
        (t) => t.length >= 4 && !FUZZY_STATION_STOPWORDS.has(t)
    );
    if (remainingTokens.length > 0) {
        for (const st of stationList) {
            if (matches.some((m) => m.station.stationId === st.stationId)) continue;

            const matchedAlias = getStationAliases(st).find((alias) => {
                if (alias.length <= 4) return false;
                const parts = alias.split(/[\s/]+/).filter((p) => p.length >= 3);
                return (
                    parts.length > 0 &&
                    parts.every((p) => remainingTokens.some((t) => isStrictStationFuzzyMatch(t, p)))
                );
            });

            if (matchedAlias) {
                const firstPart = matchedAlias.split(/[\s/]+/)[0];
                const approxToken = remainingTokens.find((t) => isStrictStationFuzzyMatch(t, firstPart));
                const idx = approxToken ? norm.indexOf(approxToken) : norm.length;
                matches.push({ station: st, index: idx });
            }
        }
    }

    // Urutkan sesuai posisi kemunculan di pesan (Asal dulu, baru Tujuan)
    return matches.sort((a, b) => a.index - b.index).map((m) => m.station);
};

const findMentionedRegion = (message) => {
    const norm = normalizeText(message);
    const tokens = tokenize(message);
    for (const [region, aliases] of Object.entries(REGION_ALIASES)) {
        if (hasFuzzyKeyword(norm, tokens, aliases)) {
            return region;
        }
    }
    return null;
};

const extractPlaceCore = (place) =>
    normalizeText(place)
        .replace(/[./-]/g, ' ')
        .replace(
            /\b(?:dki\d+|kecamatan|kec|kota|adm|administrasi|dki\s+jakarta|jakarta\s+(?:pusat|utara|barat|selatan|timur))\b/g,
            ' '
        )
        .replace(/\s+/g, ' ')
        .trim();

const matchesCorePlace = (msgClean, msgTokens, corePlace) => {
    if (!corePlace) return false;
    if (msgClean.includes(corePlace)) return true;
    const parts = corePlace.split(' ').filter((p) => p.length >= 3);
    return (
        parts.length > 0 &&
        parts.every((p) => msgTokens.some((t) => isStrictStationFuzzyMatch(t, p)))
    );
};

const isRouteMatchingStations = (message, routeContext, mentionedStations) => {
    if (!routeContext?.recommended) return false;

    const msgClean = normalizeText(message).replace(/[./-]/g, ' ').replace(/\s+/g, ' ').trim();
    const msgTokens = tokenize(message);
    const originCore = extractPlaceCore(routeContext.origin);
    const destCore = extractPlaceCore(routeContext.destination);

    // 1. Cocokkan langsung nama kecamatan asal & tujuan aktif di panel Rute Aman dengan pesan
    if (
        originCore &&
        destCore &&
        matchesCorePlace(msgClean, msgTokens, originCore) &&
        matchesCorePlace(msgClean, msgTokens, destCore)
    ) {
        return true;
    }

    // 2. Jika pengguna tidak menyebut 2 lokasi lain (misal: "bandingkan rute utama dan alternatif")
    if (mentionedStations.length < 2) return true;

    // 3. Fallback pencocokan via alias stasiun SPKU
    const originNorm = normalizeText(routeContext.origin);
    const destNorm = normalizeText(routeContext.destination);
    const [originSt, destSt] = mentionedStations;

    const matchStationText = (text, st) =>
        [st.stationId.toLowerCase(), ...getStationAliases(st)].some(
            (alias) => alias.length >= 3 && text.includes(alias)
        );

    return matchStationText(originNorm, originSt) && matchStationText(destNorm, destSt);
};

// ============================================================
// 2. GEMINI LIVE GENERATOR (ROBUST JSON PARSER)
// ============================================================
const extractJsonObject = (rawText) => {
    const cleaned = String(rawText || '')
        .replace(/```json\s*/gi, '')
        .replace(/```\s*/g, '')
        .trim();

    try {
        return JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start !== -1 && end !== -1 && end > start) {
            return JSON.parse(cleaned.slice(start, end + 1));
        }
        throw new Error('INVALID_JSON_FROM_GEMINI');
    }
};

const generateChatWithRetry = async (prompt, maxRetries = 2) => {
    if (!genAI) throw new Error('GEMINI_API_KEY belum diatur di .env');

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
                const parsed = extractJsonObject(rawText);
                if (!parsed || typeof parsed.answer !== 'string' || !parsed.answer.trim()) {
                    throw new Error('EMPTY_ANSWER_FROM_GEMINI');
                }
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
                    await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
                } else {
                    break;
                }
            }
        }
    }

    throw lastError || new Error('GEMINI_UNAVAILABLE');
};

// ============================================================
// 3. SMART NLU FALLBACK ENGINE (TAHAN TYPO & VARIASI KALIMAT)
// ============================================================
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

const formatRouteFallbackText = (routeContext) => {
    const { origin, destination, recommended, alternative } = routeContext;
    const lines = [
        `Berikut rekomendasi rute paling efektif dari ${origin} menuju ${destination} (gabungan efisiensi jarak & status ISPU terkini):`,
        '',
        `1. Rute Utama: ${recommended.summary}`,
        `   • Jarak: ${recommended.distanceKm} km | Estimasi: ${recommended.durationMin} menit | Rata-rata ISPU: ${recommended.avgIspu}`
    ];

    if (Array.isArray(recommended.steps) && recommended.steps.length > 0) {
        lines.push(`   • Arah Utama: ${recommended.steps.slice(0, 4).join(' → ')}`);
    }

    if (alternative) {
        lines.push(
            '',
            `2. Rute Alternatif: ${alternative.summary}`,
            `   • Jarak: ${alternative.distanceKm} km | Estimasi: ${alternative.durationMin} menit | Rata-rata ISPU: ${alternative.avgIspu}`
        );
        if (Array.isArray(alternative.steps) && alternative.steps.length > 0) {
            lines.push(`   • Arah Alternatif: ${alternative.steps.slice(0, 3).join(' → ')}`);
        }
    }

    lines.push('', 'Buka halaman Heatmap untuk melihat garis biru tua & biru muda beserta direksi step-by-step lengkapnya.');
    return lines.join('\n');
};

const buildSmartFallbackAnswer = (message, contextStation, mentionedStations, mentionedRegion, stationList, routeContext) => {
    const norm = normalizeText(message);
    const tokens = tokenize(message);
    const activeStation = mentionedStations[0] || contextStation;
    const worst = stationList[0] || activeStation;
    const best = stationList[stationList.length - 1] || activeStation;

    // 1. Sapaan singkat
    const greetingWords = ['halo', 'hallo', 'hai', 'hey', 'hello', 'pagi', 'siang', 'sore', 'malam', 'permisi', 'assalamualaikum', 'tes', 'test'];
    if (tokens.length <= 3 && hasFuzzyKeyword(norm, tokens, greetingWords)) {
        return {
            answer: 'Halo! Saya Aero Chat Bot, asisten pemantau kualitas udara DKI Jakarta. Saya dapat membantu mengecek ISPU 15 titik SPKU Jakarta, mencari area terparah/terbersih, membandingkan lokasi, memberi saran olahraga & masker, serta merekomendasikan rute paling efektif. Ketik "!help" untuk melihat panduan lengkap.',
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 2. Terima kasih
    if (hasFuzzyKeyword(norm, tokens, ['terima kasih', 'makasih', 'thanks', 'thank you', 'mantap', 'oke siap'])) {
        return {
            answer: 'Sama-sama! Jaga kesehatan selalu, dan silakan tanyakan kapan saja jika ingin mengecek kualitas udara atau rute aman di Jakarta.',
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 3. Pertanyaan kemampuan bot / bantuan / !help
    if (hasFuzzyKeyword(norm, tokens, ['bisa apa', 'fitur apa', 'bantuan', 'help', 'panduan', 'cara pakai', 'manual'])) {
        return {
            answer: CHATBOT_MANUAL_GUIDE,
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 4. Pertanyaan Rute / Direksi / Jalur / Alternatif (WAJIB di atas Perbandingan!)
    const isRouteIntent =
        hasFuzzyKeyword(norm, tokens, [
            'rute', 'jalur', 'direksi', 'navigasi', 'alternatif', 'lewat mana', 'menuju', 'perjalanan', 'berangkat', 'arah ke'
        ]) ||
        /\b(?:dari|dair|dr)\b.+\b(?:ke|menuju)\b/i.test(norm);

    if (isRouteIntent) {
        if (routeContext?.recommended && isRouteMatchingStations(message, routeContext, mentionedStations)) {
            return {
                answer: formatRouteFallbackText(routeContext),
                focusStation: activeStation,
                usedRouteContext: true
            };
        }

        if (mentionedStations.length >= 2) {
            const [originSt, destSt] = mentionedStations;
            const higher = originSt.aqi >= destSt.aqi ? originSt : destSt;
            return {
                answer: [
                    `Pantauan kualitas udara untuk rencana perjalanan dari ${originSt.locationName} ke ${destSt.locationName}:`,
                    `• Titik Asal — ${originSt.locationName} (${originSt.stationId}): ISPU ${originSt.aqi} (${originSt.categori}), PM2.5 ${originSt.pm25} µg/m³`,
                    `• Titik Tujuan — ${destSt.locationName} (${destSt.stationId}): ISPU ${destSt.aqi} (${destSt.categori}), PM2.5 ${destSt.pm25} µg/m³`,
                    '',
                    `Saran perjalanan: ${getHealthInstructionByAqi(higher.aqi, higher.locationName)}`,
                    `Untuk menghitung jalur jalan teraman (garis biru utama & alternatif OSRM di Heatmap), pilih Asal (${originSt.locationName}) dan Tujuan (${destSt.locationName}) pada kartu "Rute Aman" di sebelah kanan lalu tanyakan kembali.`
                ].join('\n'),
                focusStation: originSt,
                usedRouteContext: false
            };
        }

        return {
            answer: 'Untuk mendapatkan rute paling efektif (garis biru utama & alternatif biru muda), pilih Kota & Kecamatan Asal serta Tujuan pada kartu "Rute Aman" di sebelah kanan, lalu tanyakan kembali di sini.',
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 5. Perbandingan 2+ titik SPKU (hanya jika BUKAN pertanyaan rute)
    const isCompare =
        mentionedStations.length >= 2 ||
        hasFuzzyKeyword(norm, tokens, ['banding', 'bandingkan', 'perbandingan', 'beda', 'vs', 'lebih bersih mana', 'lebih parah mana']);
    if (isCompare && mentionedStations.length >= 2) {
        const [a, b] = mentionedStations;
        const cleaner = a.aqi <= b.aqi ? a : b;
        const diff = Math.abs(a.aqi - b.aqi);
        return {
            answer: [
                'Perbandingan kualitas udara terkini:',
                `• ${a.locationName} (${a.stationId}): ISPU ${a.aqi} (${a.categori}), PM2.5 ${a.pm25} µg/m³`,
                `• ${b.locationName} (${b.stationId}): ISPU ${b.aqi} (${b.categori}), PM2.5 ${b.pm25} µg/m³`,
                `Kesimpulan: Udara di ${cleaner.locationName} lebih bersih dengan selisih ${diff} poin ISPU.`
            ].join('\n'),
            focusStation: cleaner,
            usedRouteContext: false
        };
    }

    // 6. Titik Polusi Tertinggi / Terparah / Terburuk / Bahaya / Top 5
    const isWorstIntent = hasFuzzyKeyword(norm, tokens, [
        'terparah', 'tertinggi', 'terburuk', 'terkotor', 'parah', 'kritis', 'berbahaya', 'darurat', 'urgent',
        'paling tinggi', 'paling parah', 'paling buruk', 'paling kotor', 'paling bahaya',
        'polusi tinggi', 'ispu tinggi', 'zona merah', 'ranking polusi'
    ]);

    if (isWorstIntent) {
        const askTopList =
            hasFuzzyKeyword(norm, tokens, ['top', 'daftar', 'list', 'urutan', 'ranking', 'lima']) ||
            /\b([3-9]|1[0-5])\b/.test(norm);
        const top5 = stationList.slice(0, 5);
        if (askTopList) {
            const listText = top5
                .map((s, idx) => `${idx + 1}. ${s.locationName}, ${s.region} (${s.stationId}) — ISPU ${s.aqi} (${s.categori}, PM2.5: ${s.pm25} µg/m³)`)
                .join('\n');
            return {
                answer: `Berikut 5 titik SPKU dengan tingkat polusi tertinggi di DKI Jakarta saat ini:\n${listText}`,
                focusStation: worst,
                usedRouteContext: false
            };
        }
        const runnerUps = top5
            .slice(1, 3)
            .map((s) => `${s.locationName} (ISPU ${s.aqi})`)
            .join(' dan ');
        return {
            answer: `Titik dengan polusi tertinggi di DKI Jakarta saat ini adalah ${worst.locationName}, ${worst.region} (${worst.stationId}) dengan ISPU ${worst.aqi} (${worst.categori}, PM2.5: ${worst.pm25} µg/m³), diikuti oleh ${runnerUps}. ${getHealthInstructionByAqi(worst.aqi, worst.locationName)}`,
            focusStation: worst,
            usedRouteContext: false
        };
    }

    // 7. Titik Terbersih / Terendah / Paling Aman / Paling Baik
    const isBestIntent = hasFuzzyKeyword(norm, tokens, [
        'terbersih', 'terendah', 'terbaik', 'terbagus', 'tersegar', 'segar',
        'paling bersih', 'paling rendah', 'paling bagus', 'paling baik', 'paling aman', 'paling sehat',
        'polusi rendah', 'ispu rendah', 'zona hijau'
    ]);

    if (isBestIntent) {
        const cleanTop3 = [...stationList].reverse().slice(0, 3);
        const others = cleanTop3
            .slice(1)
            .map((s) => `${s.locationName} (ISPU ${s.aqi})`)
            .join(' dan ');
        return {
            answer: `Kawasan dengan kualitas udara paling bersih di DKI Jakarta saat ini adalah ${best.locationName}, ${best.region} (${best.stationId}) dengan ISPU ${best.aqi} (${best.categori}, PM2.5: ${best.pm25} µg/m³), diikuti oleh ${others}.`,
            focusStation: best,
            usedRouteContext: false
        };
    }

    // 8. Pertanyaan Olahraga / Lari / Aktivitas Outdoor
    if (hasFuzzyKeyword(norm, tokens, ['olahraga', 'lari', 'jogging', 'sepeda', 'gowes', 'senam', 'outdoor', 'cfd', 'jalan santai'])) {
        if (activeStation.aqi <= 100) {
            return {
                answer: `Di ${activeStation.locationName} (${activeStation.stationId}), ISPU saat ini ${activeStation.aqi} (${activeStation.categori}). Relatif aman untuk berolahraga di luar ruangan—tetap jaga hidrasi dan hindari tepi jalan arteri yang padat.`,
                focusStation: activeStation,
                usedRouteContext: false
            };
        }
        return {
            answer: `Di ${activeStation.locationName} (${activeStation.stationId}), ISPU sedang tinggi di angka ${activeStation.aqi} (${activeStation.categori}). Sebaiknya tunda olahraga luar ruangan intensitas tinggi, pindah ke dalam ruangan, atau pilih kawasan lebih bersih seperti ${best.locationName} (ISPU ${best.aqi}).`,
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 9. Pertanyaan Masker / Saran Kesehatan / Aman Keluar Rumah
    if (hasFuzzyKeyword(norm, tokens, ['masker', 'kn95', 'n95', 'kesehatan', 'saran', 'rekomendasi', 'aman keluar', 'keluar rumah', 'asma', 'sesak', 'anak', 'lansia', 'purifier'])) {
        return {
            answer: `Status udara ${activeStation.locationName} (${activeStation.stationId}) saat ini ISPU ${activeStation.aqi} (${activeStation.categori}, PM2.5: ${activeStation.pm25} µg/m³). ${getHealthInstructionByAqi(activeStation.aqi, activeStation.locationName)}`,
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 10. Pertanyaan Detail Parameter Polutan / Cuaca
    if (
        hasFuzzyKeyword(norm, tokens, ['pm25', 'pm2.5', 'pm10', 'so2', 'no2', 'ozon', 'suhu', 'temperatur', 'angin', 'kelembapan', 'lembap', 'detail', 'parameter']) ||
        tokens.includes('co') ||
        tokens.includes('o3')
    ) {
        return {
            answer: [
                `Detail parameter sensor ${activeStation.locationName}, ${activeStation.region} (${activeStation.stationId}):`,
                `• ISPU: ${activeStation.aqi} (${activeStation.categori})`,
                `• Polutan: PM2.5 = ${activeStation.pm25} µg/m³ | PM10 = ${activeStation.pm10} | SO2 = ${activeStation.so2} | CO = ${activeStation.co} | O3 = ${activeStation.o3} | NO2 = ${activeStation.no2}`,
                `• Cuaca: Suhu ${activeStation.temperature}°C | Angin ${activeStation.windSpeed} km/h | Kelembapan ${activeStation.humidity}%`
            ].join('\n'),
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 11. Ringkasan Wilayah Kota (Jakpus/Jakut/Jakbar/Jaksel/Jaktim) atau Seluruh Jakarta
    if (mentionedRegion && mentionedStations.length === 0) {
        const regStations = stationList.filter((s) => s.region.toLowerCase() === mentionedRegion.toLowerCase());
        if (regStations.length > 0) {
            const avg = Math.round(regStations.reduce((acc, s) => acc + s.aqi, 0) / regStations.length);
            const lines = regStations.map((s) => `• ${s.locationName} (${s.stationId}): ISPU ${s.aqi} (${s.categori})`).join('\n');
            return {
                answer: `Pantauan kualitas udara di wilayah ${mentionedRegion} (rata-rata ISPU ${avg}):\n${lines}`,
                focusStation: regStations[0],
                usedRouteContext: false
            };
        }
    }

    if (hasFuzzyKeyword(norm, tokens, ['semua titik', 'seluruh jakarta', 'rata rata', 'ringkasan', 'keseluruhan', 'semua stasiun'])) {
        const avgAll = Math.round(stationList.reduce((acc, s) => acc + s.aqi, 0) / Math.max(1, stationList.length));
        return {
            answer: `Ringkasan 15 titik SPKU DKI Jakarta saat ini: rata-rata ISPU berada di angka ${avgAll}. Titik terparah di ${worst.locationName} (ISPU ${worst.aqi} - ${worst.categori}), sedangkan titik terbersih di ${best.locationName} (ISPU ${best.aqi} - ${best.categori}).`,
            focusStation: worst,
            usedRouteContext: false
        };
    }

    // 12. Pertanyaan umum kualitas udara / lokasi spesifik
    const isAirQualityDomain =
        mentionedStations.length > 0 ||
        Boolean(mentionedRegion) ||
        hasFuzzyKeyword(norm, tokens, [
            'udara', 'polusi', 'ispu', 'aqi', 'spku', 'kualitas', 'cuaca', 'jakarta', 'sehat', 'aman', 'titik', 'stasiun', 'lokasi', 'hari ini', 'sekarang', 'gimana', 'bagaimana', 'kondisi', 'status'
        ]);

    if (isAirQualityDomain) {
        return {
            answer: `Pantauan terkini di ${activeStation.locationName}, ${activeStation.region} (${activeStation.stationId}): ISPU ${activeStation.aqi} (${activeStation.categori}) dengan PM2.5 ${activeStation.pm25} µg/m³ dan PM10 ${activeStation.pm10} µg/m³. ${getHealthInstructionByAqi(activeStation.aqi, activeStation.locationName)}`,
            focusStation: activeStation,
            usedRouteContext: false
        };
    }

    // 13. Pertanyaan di luar cakupan AeroAgent
    return {
        answer: 'Maaf, saya khusus membantu informasi kualitas udara DKI Jakarta (15 titik SPKU), rekomendasi kesehatan/olahraga, dan rute paling efektif. Ketik "!help" untuk melihat daftar lengkap pertanyaan yang bisa Anda ajukan.',
        focusStation: activeStation,
        usedRouteContext: false
    };
};

// ============================================================
// 4. CONTROLLER HANDLER UTAMA
// ============================================================
const handleChatQuery = async (req, res) => {
    try {
        const message = req.body?.message;
        const location = req.body?.location || 'Bundaran HI';
        const routeContext = req.body?.routeContext || null;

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
        const mentionedStations = findMentionedStations(message, stationList);
        const mentionedRegion = findMentionedRegion(message);

        const originText = normalizeText(location);
        const contextStation =
            mentionedStations[0] ||
            stationList.find(
                (s) =>
                    originText.includes(s.locationName.toLowerCase().split('/')[0].trim()) ||
                    originText.includes(s.stationId.toLowerCase())
            ) ||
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

        const trimmedMsg = String(message || '').trim().toLowerCase();
        const isHelpCommand = /^!help(\s+.*)?$/i.test(trimmedMsg) || trimmedMsg === 'help';
        const routeMatchesQuery = isRouteMatchingStations(message, routeContext, mentionedStations);

        const routeContextSection = routeContext?.recommended
            ? `
Data Rute Aktif Pengguna (HASIL PERHITUNGAN NYATA OSRM + IDW 15 SPKU DI DASHBOARD & HEATMAP):
- Asal: ${routeContext.origin}
- Tujuan: ${routeContext.destination}
- Rute Utama (Paling Efektif - Garis Biru Tua): ${routeContext.recommended.summary}, Jarak ${routeContext.recommended.distanceKm} km, Estimasi ${routeContext.recommended.durationMin} menit, Rata-rata ISPU ${routeContext.recommended.avgIspu}.
  Langkah Jalan Utama: ${(routeContext.recommended.steps || []).join(' -> ')}
${
    routeContext.alternative
        ? `- Rute Alternatif (Garis Biru Muda): ${routeContext.alternative.summary}, Jarak ${routeContext.alternative.distanceKm} km, Estimasi ${routeContext.alternative.durationMin} menit, Rata-rata ISPU ${routeContext.alternative.avgIspu}.
  Langkah Jalan Alternatif: ${(routeContext.alternative.steps || []).join(' -> ')}`
        : '- Rute Alternatif: Tidak ada jalur alternatif terpisah.'
}`
            : '- Belum ada data rute aktif yang dipilih pengguna.';

        const prompt = `
Anda adalah Agent 5 (Aero Chat Bot), asisten AI pemantauan polusi udara DKI Jakarta yang cerdas, ramah, dan fleksibel.

Pesan Pengguna (mungkin mengandung typo, singkatan, atau bahasa santai):
"${message}"

Data Telemetri Terverifikasi (15 Titik SPKU DKI Jakarta, diurutkan dari ISPU TERTINGGI ke TERENDAH):
${JSON.stringify(
    stationList.map((s) => ({
        id: s.stationId,
        lokasi: s.locationName,
        wilayah: s.region,
        ispu: s.aqi,
        kategori: s.categori,
        pm25: s.pm25,
        pm10: s.pm10,
        so2: s.so2,
        co: s.co,
        o3: s.o3,
        no2: s.no2,
        suhu: s.temperature,
        angin: s.windSpeed,
        kelembapan: s.humidity
    }))
)}
- Lokasi dropdown konteks aktif pengguna: ${contextStation.locationName}, ${contextStation.region} (${contextStation.stationId}), ISPU ${contextStation.aqi} (${contextStation.categori}).
${routeContextSection}

Aturan Wajib:
1. Pahami maksud pengguna secara fleksibel meskipun ada typo, singkatan (jaksel, jakpus, hi, dll.), atau susunan kalimat informal.
2. Jawab field "answer" LANGSUNG dan AKURAT sesuai pertanyaan pengguna:
  - Sapaan/terima kasih -> balas ramah dan singkat.
  - Polusi tertinggi/terparah/terburuk atau terbersih/terendah -> ambil persis dari urutan data 15 titik di atas (jangan menjawab lokasi dropdown jika tidak diminta).
  - Perbandingan wilayah/stasiun atau ringkasan kota (misal Jakarta Selatan) -> hitung dan bandingkan akurat dari data di atas.
  - Pertanyaan rute/direksi/jalur/alternatif -> WAJIB gunakan data Rute Utama & Rute Alternatif dari "Data Rute Aktif Pengguna" di atas HANYA JIKA asal & tujuan cocok dengan permintaan pengguna. Jika asal/tujuan berbeda dengan Data Rute Aktif Pengguna, jangan mengarang nama jalan; berikan status ISPU titik asal & tujuan lalu arahkan pengguna memilih asal & tujuan tersebut pada kartu "Rute Aman".
  - Pertanyaan olahraga/masker/kesehatan/polutan -> jawab spesifik berdasarkan angka ISPU/polutan lokasi terkait.
  - Pertanyaan di luar cakupan kualitas udara/cuaca/rute Jakarta -> tolak dengan sopan dan arahkan mengetik "!help" untuk melihat panduan fitur AeroAgent.
3. Isi "focusStationId" dengan ID stasiun (DKI1..DKI15) yang paling relevan dengan jawaban Anda.

Kembalikan HANYA JSON valid tanpa teks tambahan:
{
  "answer": "<jawaban bahasa Indonesia yang natural, akurat, dan terstruktur rapi>",
  "focusStationId": "<DKI1..DKI15>",
  "aqiCategory": "<BAIK | SEDANG | TIDAK SEHAT | SANGAT TIDAK SEHAT>",
  "healthInstruction": "<1 kalimat instruksi kesehatan praktis>"
}`;

        let aiOutput;
        let focusStation = contextStation;
        let usedRouteContext = false;

        if (isHelpCommand) {
            aiOutput = {
                answer: CHATBOT_MANUAL_GUIDE,
                aqiCategory: contextStation.categori,
                healthInstruction: getHealthInstructionByAqi(contextStation.aqi, contextStation.locationName)
            };
        } else {
            try {
                aiOutput = await generateChatWithRetry(prompt);
                const matchedFocus = stationList.find((s) => s.stationId === aiOutput.focusStationId);
                if (matchedFocus) focusStation = matchedFocus;
                usedRouteContext = Boolean(routeContext?.recommended && routeMatchesQuery);
            } catch (aiErr) {
                console.warn('[Chatbot Fallback] Beralih ke Smart Fuzzy NLU Engine karena:', aiErr.message);
                const fallbackResult = buildSmartFallbackAnswer(
                    message,
                    contextStation,
                    mentionedStations,
                    mentionedRegion,
                    stationList,
                    routeContext
                );
                const fallbackAnswer = typeof fallbackResult === 'string' ? fallbackResult : fallbackResult.answer;
                if (typeof fallbackResult === 'object') {
                    if (fallbackResult.focusStation) focusStation = fallbackResult.focusStation;
                    usedRouteContext = Boolean(fallbackResult.usedRouteContext);
                }
                aiOutput = {
                    answer: fallbackAnswer,
                    aqiCategory: focusStation.categori,
                    healthInstruction: getHealthInstructionByAqi(focusStation.aqi, focusStation.locationName)
                };
            }
        }

        res.status(200).json({
            success: true,
            chatbotReply: {
                sender: 'Aero Chat Bot',
                timestamp: new Date().toISOString(),
                answer: aiOutput.answer,
                dataSource: isHelpCommand
                    ? 'AeroAgent Manual Guide'
                    : usedRouteContext
                    ? 'Satu Data DKI Jakarta (15 SPKU) & OSRM Routing'
                    : 'Satu Data DKI Jakarta (ISPU 15 Titik)',
                disclaimer: 'Berikut panduan umum, bukan saran medis personal.'
            },
            rightPanelData: {
                airQualityCard: {
                    location: `${focusStation.locationName}, ${focusStation.region}`,
                    aqi: focusStation.aqi,
                    category: aiOutput.aqiCategory || focusStation.categori,
                    pm25: `${focusStation.pm25} µg/m³`,
                    temperature: `${focusStation.temperature}C`,
                    windSpeed: `${focusStation.windSpeed}km/h`,
                    humidity: `${focusStation.humidity}%`
                },
                healthRecommendationCard: {
                    icons: ['mask', 'footwear', 'phone', 'house'],
                    instruction: aiOutput.healthInstruction || getHealthInstructionByAqi(focusStation.aqi, focusStation.locationName)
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