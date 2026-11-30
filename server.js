require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { connectPG } = require('./config/pg');
const { ensureFreshISPUData, RANDOMIZE_INTERVAL_MS } = require('./controllers/telemetryController');

const authRoutes = require('./routes/authRoutes');
const telemetryRoutes = require('./routes/telemetryRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const chatbotRoutes = require('./routes/chatbotRoutes');

const app = express();

// CORS: izinkan frontend Vercel maupun localhost
const allowedOrigins = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
                return callback(null, true);
            }
            return callback(null, true);
        },
        credentials: true
    })
);

app.use(express.json());

// Middleware: pastikan MongoDB & PostgreSQL sudah siap sebelum memproses request API
let backendInitPromise = null;
const ensureBackendReady = async (req, res, next) => {
    try {
        if (!backendInitPromise) {
            backendInitPromise = Promise.all([connectDB(), connectPG()]).catch((err) => {
                backendInitPromise = null;
                throw err;
            });
        }
        await backendInitPromise;
        next();
    } catch (error) {
        console.error('[Init Error]:', error.message);
        res.status(500).json({
            success: false,
            message: 'Database initialization failed',
            error: error.message
        });
    }
};

// Health check endpoint (untuk verifikasi cepat setelah deploy)
app.get('/', (req, res) => {
    res.status(200).json({
        success: true,
        service: 'AeroAgent Backend API',
        status: 'running',
        timestamp: new Date().toISOString()
    });
});

app.get('/api/health', ensureBackendReady, (req, res) => {
    res.status(200).json({
        success: true,
        status: 'healthy',
        databases: ['MongoDB Atlas', 'PostgreSQL']
    });
});

// Auto-refresh ISPU on-demand tiap 10 menit saat overview diakses (aman di Vercel Serverless)
app.use('/api/dashboard/overview', ensureBackendReady, async (req, res, next) => {
    try {
        await ensureFreshISPUData();
    } catch (err) {
        console.error('[Auto-Refresh ISPU Warning]:', err.message);
    }
    next();
});

// Routes utama
app.use('/api/auth', ensureBackendReady, authRoutes);
app.use('/api/telemetry', ensureBackendReady, telemetryRoutes);
app.use('/api/dashboard', ensureBackendReady, dashboardRoutes);
app.use('/api/chatbot', ensureBackendReady, chatbotRoutes);

// Jalankan server lokal hanya jika TIDAK di Vercel
if (!process.env.VERCEL) {
    const PORT = process.env.PORT || 5000;
    Promise.all([connectDB(), connectPG()])
        .then(async () => {
            await ensureFreshISPUData();
            setInterval(() => {
                ensureFreshISPUData().catch((err) => console.error('[Interval Sync Error]:', err.message));
            }, RANDOMIZE_INTERVAL_MS);

            app.listen(PORT, () => {
                console.log(`AeroAgent Backend running locally on port ${PORT}`);
            });
        })
        .catch((err) => {
            console.error('Startup error:', err.message);
            process.exit(1);
        });
}

// Wajib di-export untuk Vercel Serverless
module.exports = app;