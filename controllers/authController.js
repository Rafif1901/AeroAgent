const { pool } = require('../config/pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const registerUser = async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const { password } = req.body;
        const requestedRole = String(req.body.role || 'user').trim().toLowerCase();
        const role = requestedRole === 'admin' ? 'admin' : 'user';
        const rawInstitution = String(req.body.institution || '').trim();

        if (!username || !email || !password) {
            return res.status(400).json({ success: false, message: 'Username, email, dan password wajib diisi' });
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, message: 'Format email tidak valid' });
        }
        if (role === 'admin' && !rawInstitution) {
            return res.status(400).json({ success: false, message: 'Instansi asal atau SPKU asal wajib diisi untuk akun Admin' });
        }

        const institution = role === 'admin' ? rawInstitution : 'Masyarakat Umum';
        const existingUser = await pool.query(
            'SELECT username, email FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2)',
            [email, username]
        );

        if (existingUser.rows.length > 0) {
            const match = existingUser.rows[0];
            if (match.email && match.email.toLowerCase() === email) {
                return res.status(400).json({ success: false, message: 'Email sudah terdaftar' });
            }
            return res.status(400).json({ success: false, message: 'Username sudah digunakan' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const result = await pool.query(
            `INSERT INTO users (username, email, password, role, institution)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, username, email, role, institution, created_at`,
            [username, email, hashedPassword, role, institution]
        );

        const newUser = result.rows[0];
        const token = jwt.sign(
            { id: newUser.id, username: newUser.username, email: newUser.email, role: newUser.role, institution: newUser.institution },
            process.env.JWT_SECRET || 'default_secret',
            { expiresIn: '1d' }
        );

        res.status(201).json({ success: true, message: 'Registrasi berhasil', token, user: newUser });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const loginUser = async (req, res) => {
    try {
        const identifier = String(req.body.email || req.body.identifier || req.body.username || '').trim();
        const { password } = req.body;

        if (!identifier || !password) {
            return res.status(400).json({ success: false, message: 'Email/Username dan password wajib diisi' });
        }

        const result = await pool.query(
            'SELECT * FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1) LIMIT 1',
            [identifier]
        );
        if (result.rows.length === 0) {
            return res.status(401).json({ success: false, message: 'Email/Username atau password salah' });
        }

        const user = result.rows[0];
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Email/Username atau password salah' });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email, role: user.role, institution: user.institution },
            process.env.JWT_SECRET || 'default_secret',
            { expiresIn: '1d' }
        );

        res.status(200).json({
            success: true,
            message: 'Login berhasil',
            token,
            user: { id: user.id, username: user.username, email: user.email, role: user.role, institution: user.institution }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

module.exports = { registerUser, loginUser };