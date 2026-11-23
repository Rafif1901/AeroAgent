const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const isLocal = process.env.PG_URI && (process.env.PG_URI.includes('localhost') || process.env.PG_URI.includes('127.0.0.1'));

const pool = new Pool({
    connectionString: process.env.PG_URI,
    ssl: isLocal ? false : { rejectUnauthorized: false }
});

const connectPG = async () => {
    try {
        const client = await pool.connect();
        console.log('Successfully connected to PostgreSQL');

        // 1. Pastikan tabel users ada
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(20) DEFAULT 'user',
                institution VARCHAR(100) DEFAULT 'Masyarakat Umum',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 2. Migrasi aman untuk tabel users lama yang belum punya kolom role & institution
        await client.query(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'user';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS institution VARCHAR(100) DEFAULT 'Masyarakat Umum';
            ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
            ALTER TABLE users ALTER COLUMN institution SET DEFAULT 'Masyarakat Umum';
            UPDATE users SET role = 'user' WHERE role IS NULL;
            UPDATE users SET institution = 'Masyarakat Umum' WHERE institution IS NULL;
        `);

        // 3. Auto-seed akun dummy Admin Pemerintah
        const adminUsername = 'adminExample123';
        const adminPassword = 'adminPassword123';
        const existingAdmin = await client.query('SELECT id FROM users WHERE username = $1', [adminUsername]);

        if (existingAdmin.rows.length === 0) {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(adminPassword, salt);
            await client.query(
                `INSERT INTO users (username, password, role, institution)
                 VALUES ($1, $2, 'admin', 'DLH Pemprov DKI Jakarta')`,
                [adminUsername, hashedPassword]
            );
            console.log(`Dummy Admin seeded -> username: ${adminUsername}`);
        } else {
            await client.query(
                `UPDATE users SET role = 'admin', institution = 'DLH Pemprov DKI Jakarta' WHERE username = $1`,
                [adminUsername]
            );
        }

        // 4. Tabel Warning & Priority Logs (Agent 2, 3, 4 + Human-in-the-Loop)
        await client.query(`
            CREATE TABLE IF NOT EXISTS warning_logs (
                id SERIAL PRIMARY KEY,
                station_id VARCHAR(50) NOT NULL,
                location_name VARCHAR(100),
                severity_score FLOAT NOT NULL,
                affected_area FLOAT NOT NULL,
                pollution_source VARCHAR(100) NOT NULL,
                priority_index FLOAT NOT NULL,
                urgency_level VARCHAR(30) NOT NULL,
                target_institution VARCHAR(100) NOT NULL,
                recommended_action TEXT NOT NULL,
                warning_message TEXT NOT NULL,
                is_approved BOOLEAN DEFAULT FALSE,
                approved_by VARCHAR(50),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await client.query(`
            ALTER TABLE warning_logs ADD COLUMN IF NOT EXISTS location_name VARCHAR(100);
            ALTER TABLE warning_logs ADD COLUMN IF NOT EXISTS is_approved BOOLEAN DEFAULT FALSE;
            ALTER TABLE warning_logs ADD COLUMN IF NOT EXISTS approved_by VARCHAR(50);
        `);

        // 5. Tabel Chatbot Feedback
        await client.query(`
            CREATE TABLE IF NOT EXISTS chatbot_feedback (
                id SERIAL PRIMARY KEY,
                user_query TEXT,
                bot_response TEXT,
                rating VARCHAR(10) NOT NULL,
                reason VARCHAR(50),
                comment TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        client.release();
    } catch (error) {
        console.error('Failed to connect to PostgreSQL:', error.message);
        process.exit(1);
    }
};

module.exports = { pool, connectPG };