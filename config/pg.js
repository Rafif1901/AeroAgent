const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const isLocal =
    process.env.PG_URI &&
    (process.env.PG_URI.includes('localhost') || process.env.PG_URI.includes('127.0.0.1'));

const pool = new Pool({
    connectionString: process.env.PG_URI,
    ssl: isLocal ? false : { rejectUnauthorized: false }
});

let pgInitPromise = null;

const connectPG = async () => {
    if (pgInitPromise) return pgInitPromise;

    pgInitPromise = (async () => {
        if (!process.env.PG_URI) {
            throw new Error('PG_URI belum diatur di Environment Variables.');
        }

        const client = await pool.connect();
        try {
            console.log('Successfully connected to PostgreSQL');

            // 1. Pastikan tabel users ada
            await client.query(`
                CREATE TABLE IF NOT EXISTS users (
                    id SERIAL PRIMARY KEY,
                    username VARCHAR(50) UNIQUE NOT NULL,
                    email VARCHAR(100),
                    password VARCHAR(255) NOT NULL,
                    role VARCHAR(20) DEFAULT 'user',
                    institution VARCHAR(100) DEFAULT 'Masyarakat Umum',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            `);

            // 2. Migrasi aman untuk tabel users lama
            await client.query(`
                ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(100);
                ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'user';
                ALTER TABLE users ADD COLUMN IF NOT EXISTS institution VARCHAR(100) DEFAULT 'Masyarakat Umum';
                ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
                ALTER TABLE users ALTER COLUMN institution SET DEFAULT 'Masyarakat Umum';
                UPDATE users SET role = 'user' WHERE role IS NULL;
                UPDATE users SET institution = 'Masyarakat Umum' WHERE institution IS NULL;
                CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON users (LOWER(email)) WHERE email IS NOT NULL;
            `);

            // 3. Auto-seed akun dummy Admin Instansi Pemerintah
            const adminUsername = 'Admin DLH DKI Jakarta';
            const adminEmail = 'admin123@gmail.com';
            const adminPassword = 'adminPassword123';
            const adminInstitution = 'Dinas Lingkungan Hidup (DLH) DKI Jakarta';

            const matchingAdmins = await client.query(
                `SELECT id, username, email FROM users
                 WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2) OR username = 'adminExample123'
                 ORDER BY id ASC`,
                [adminEmail, adminUsername]
            );

            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(adminPassword, salt);

            if (matchingAdmins.rows.length === 0) {
                await client.query(
                    `INSERT INTO users (username, email, password, role, institution)
                     VALUES ($1, $2, $3, 'admin', $4)`,
                    [adminUsername, adminEmail, hashedPassword, adminInstitution]
                );
                console.log(`Dummy Admin seeded -> ${adminUsername} (${adminEmail})`);
            } else {
                const primaryId = matchingAdmins.rows[0].id;
                if (matchingAdmins.rows.length > 1) {
                    const duplicateIds = matchingAdmins.rows.slice(1).map((r) => r.id);
                    await client.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [duplicateIds]);
                }

                await client.query(
                    `UPDATE users
                     SET username = $1, email = $2, password = $3, role = 'admin', institution = $4
                     WHERE id = $5`,
                    [adminUsername, adminEmail, hashedPassword, adminInstitution, primaryId]
                );
                console.log(`Dummy Admin synced -> ${adminUsername} (${adminEmail})`);
            }

            // 4. Tabel Warning & Priority Logs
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
        } finally {
            client.release();
        }
    })().catch((error) => {
        pgInitPromise = null;
        console.error('Failed to connect to PostgreSQL:', error.message);
        throw error;
    });

    return pgInitPromise;
};

module.exports = { pool, connectPG };