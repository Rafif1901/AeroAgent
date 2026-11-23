const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const connectDB = require('./config/db');
const { connectPG } = require('./config/pg');
const { randomizeISPUFromCSV, RANDOMIZE_INTERVAL_MS } = require('./controllers/telemetryController');

const telemetryRoutes = require('./routes/telemetryRoutes');
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const chatbotRoutes = require('./routes/chatbotRoutes');

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/telemetry', telemetryRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/chatbot', chatbotRoutes);

app.get('/', (req, res) => {
    res.send('AeroAgent DKI Jakarta Backend API is Running!');
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    await connectDB();
    await connectPG();

    // Auto-randomize 15 titik Jakarta saat startup & setiap 5 menit
    const runRandomCycle = async () => {
        try {
            const { syncedStations, lastRandomizedAt } = await randomizeISPUFromCSV();
            console.log(`[Auto-Randomizer 5m] Berhasil memperbarui ${syncedStations.length} titik Jakarta pada ${lastRandomizedAt}`);
        } catch (err) {
            console.error('[Auto-Randomizer 5m] Gagal:', err.message);
        }
    };

    await runRandomCycle();
    setInterval(runRandomCycle, RANDOMIZE_INTERVAL_MS);

    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
};

startServer();