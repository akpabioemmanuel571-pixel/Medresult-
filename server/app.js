const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const db = require('./database');
const { signToken, setSessionCookie, clearSessionCookie, attachUser, requireAuth } = require('./middleware/auth');
const { sendResultReadyEmail, isConfigured: emailConfigured } = require('./services/email');

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const MAX_FILE_BYTES = 4 * 1024 * 1024;

// Wrap async route handlers so errors reach the Express error handler.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function validName(name) {
  return typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 120;
}
function validEmail(email) {
  return typeof email === 'string' && email.trim().length <= 254 && emailRe.test(email.trim());
}
function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 200;
}

async function findUserByEmail(email) {
  return db.get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', [String(email || '').trim()]);
}

function publicUser(u) {
  return { id: u.id, role: u.role, name: u.name, email: u.email, created_at: u.created_at };
}

function publicResult(r) {
  return {
    id: r.id,
    patient_id: r.patient_id,
    staff_id: r.staff_id,
    test_name: r.test_name,
    test_date: r.test_date,
    status: r.status,
    notes: r.notes,
    created_at: r.created_at,
    has_file: Boolean(r.file_data || r.file_path),
    file_original_name: r.file_original_name,
  };
}

function createApp() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const BASE_URL =
    process.env.BASE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://127.0.0.1:${PORT}`);
  const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');

  // Behind a reverse proxy / on Vercel
  if (process.env.TRUST_PROXY === 'true' || process.env.VERCEL) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Basic security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    );
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(attachUser);

  // ---------- Health check ----------
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      await db.get('SELECT 1 AS ok');
      res.json({ ok: true, database: db.mode, time: new Date().toISOString() });
    })
  );

  // ---------- Auth ----------
  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const { email, password, role } = req.body || {};
      if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

      const user = await findUserByEmail(email);
      const passwordOk = user
        ? bcrypt.compareSync(String(password), user.password_hash)
        : (bcrypt.compareSync(String(password), DUMMY_HASH), false);
      if (!user || !passwordOk) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      if (role && user.role !== role) {
        return res.status(403).json({ error: `This account is not a ${role} account` });
      }
      const token = signToken(user);
      setSessionCookie(res, token);
      res.json({ user: publicUser(user) });
    })
  );

  // Patient self-registration. Staff/admin accounts are created by the admin.
  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
      const { name, email, password, role } = req.body || {};
      if (role && role !== 'patient') {
        return res.status(403).json({
          error: 'Only patient accounts can self-register. Healthcare professional accounts are created by the admin.',
        });
      }
      if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email and password are required' });
      }
      if (!validName(name)) return res.status(400).json({ error: 'Name must be 1-120 characters' });
      if (!validEmail(email)) return res.status(400).json({ error: 'Invalid email address' });
      if (!validPassword(password)) return res.status(400).json({ error: 'Password must be 8-200 characters' });

      const existing = await findUserByEmail(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with that email already exists. Please log in instead.' });
      }

      const hash = bcrypt.hashSync(password, 10);
      const info = await db.run(
        "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('patient', ?, ?, ?, NULL)",
        [name.trim(), email.trim(), hash]
      );
      const user = await db.get('SELECT * FROM users WHERE id = ?', [info.lastInsertRowid]);
      res.status(201).json({ user: publicUser(user), message: 'Account created. You can now log in.' });
    })
  );

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get(
    '/api/auth/me',
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: 'Not signed in' });
      const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
      if (!user) return res.status(401).json({ error: 'Not signed in' });
      res.json({ user: publicUser(user) });
    })
  );

  app.post(
    '/api/auth/password',
    requireAuth(),
    asyncHandler(async (req, res) => {
      const { current_password, new_password } = req.body || {};
      if (!current_password || !new_password) {
        return res.status(400).json({ error: 'Current and new password are required' });
      }
      if (!validPassword(new_password)) {
        return res.status(400).json({ error: 'New password must be 8-200 characters' });
      }
      const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
      if (!user) return res.status(401).json({ error: 'Not signed in' });
      if (!bcrypt.compareSync(String(current_password), user.password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      const hash = bcrypt.hashSync(String(new_password), 10);
      await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
      res.json({ ok: true });
    })
  );

  // ---------- Admin ----------
  app.get(
    '/api/admin/dashboard',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const totals = {
        patients: (await db.get("SELECT COUNT(*) c FROM users WHERE role='patient'")).c,
        staff: (await db.get("SELECT COUNT(*) c FROM users WHERE role='staff'")).c,
        results: (await db.get('SELECT COUNT(*) c FROM results')).c,
        resultsReady: (await db.get("SELECT COUNT(*) c FROM results WHERE status='ready'")).c,
      };
      const recentResults = await db.all(`
        SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
               p.name AS patient_name, p.email AS patient_email,
               s.name AS staff_name
        FROM results r
        JOIN users p ON p.id = r.patient_id
        JOIN users s ON s.id = r.staff_id
        ORDER BY r.id DESC LIMIT 8
      `);
      const recentPatients = await db.all(
        "SELECT id, name, email, created_at FROM users WHERE role='patient' ORDER BY id DESC LIMIT 8"
      );
      const recentStaff = await db.all(
        "SELECT id, name, email, created_at FROM users WHERE role='staff' ORDER BY id DESC LIMIT 8"
      );
      res.json({ totals, recentResults, recentPatients, recentStaff, emailConfigured: emailConfigured() });
    })
  );

  app.get(
    '/api/admin/staff',
    requireAuth(['admin']),
    asyncHandler(async (_req, res) => {
      const staff = await db.all(
        "SELECT id, name, email, created_at FROM users WHERE role='staff' ORDER BY name"
      );
      res.json({ staff });
    })
  );

  app.post(
    '/api/admin/staff',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const { name, email, password } = req.body || {};
      if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email and password are required' });
      }
      if (!validName(name)) return res.status(400).json({ error: 'Name must be 1-120 characters' });
      if (!validEmail(email)) return res.status(400).json({ error: 'Invalid email address' });
      if (!validPassword(password)) return res.status(400).json({ error: 'Password must be 8-200 characters' });
      if (await findUserByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists' });

      const hash = bcrypt.hashSync(String(password), 10);
      const info = await db.run(
        "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('staff', ?, ?, ?, ?)",
        [name.trim(), email.trim(), hash, req.user.id]
      );
      const staff = await db.get('SELECT id, name, email, created_at FROM users WHERE id = ?', [info.lastInsertRowid]);
      res.status(201).json({ staff });
    })
  );

  app.delete(
    '/api/admin/staff/:id',
    requireAuth(['admin']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
      if (!user || user.role !== 'staff') return res.status(404).json({ error: 'Staff account not found' });
      const count = (await db.get('SELECT COUNT(*) c FROM results WHERE staff_id = ?', [id])).c;
      if (count > 0) {
        return res.status(409).json({ error: 'This staff member has posted results and cannot be removed' });
      }
      await db.run('DELETE FROM users WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  // ---------- Staff ----------
  app.get(
    '/api/staff/patients',
    requireAuth(['staff']),
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '').trim();
      let patients;
      if (q) {
        patients = await db.all(
          `SELECT id, name, email, created_at FROM users
           WHERE role='patient' AND (name LIKE ? OR email LIKE ?)
           ORDER BY name LIMIT 50`,
          [`%${q}%`, `%${q}%`]
        );
      } else {
        patients = await db.all(
          "SELECT id, name, email, created_at FROM users WHERE role='patient' ORDER BY name LIMIT 50"
        );
      }
      res.json({ patients });
    })
  );

  app.post(
    '/api/staff/patients',
    requireAuth(['staff']),
    asyncHandler(async (req, res) => {
      const { name, email, password } = req.body || {};
      if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email and password are required' });
      }
      if (!validName(name)) return res.status(400).json({ error: 'Name must be 1-120 characters' });
      if (!validEmail(email)) return res.status(400).json({ error: 'Invalid email address' });
      if (!validPassword(password)) return res.status(400).json({ error: 'Password must be 8-200 characters' });
      if (await findUserByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists' });

      const hash = bcrypt.hashSync(String(password), 10);
      const info = await db.run(
        "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('patient', ?, ?, ?, ?)",
        [name.trim(), email.trim(), hash, req.user.id]
      );
      const patient = await db.get('SELECT id, name, email, created_at FROM users WHERE id = ?', [
        info.lastInsertRowid,
      ]);
      res.status(201).json({ patient });
    })
  );

  app.get(
    '/api/staff/results',
    requireAuth(['staff']),
    asyncHandler(async (_req, res) => {
      const results = await db.all(`
        SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
               p.name AS patient_name, p.email AS patient_email,
               s.name AS staff_name,
               CASE WHEN r.file_path IS NOT NULL OR r.file_data IS NOT NULL THEN 1 ELSE 0 END AS has_file
        FROM results r
        JOIN users p ON p.id = r.patient_id
        JOIN users s ON s.id = r.staff_id
        ORDER BY r.id DESC LIMIT 100
      `);
      res.json({ results });
    })
  );

  // ---------- Uploads (private) ----------
  const allowedMimes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES },
    fileFilter: (_req, file, cb) => {
      if (allowedMimes.has(file.mimetype)) return cb(null, true);
      cb(new Error('Only PDF, PNG, JPG or WEBP files are allowed'));
    },
  });

  app.post(
    '/api/staff/results',
    requireAuth(['staff']),
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const { patient_id, test_name, test_date, status, notes } = req.body || {};
      if (!patient_id || !test_name || !test_date) {
        return res.status(400).json({ error: 'Patient, test name and test date are required' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(test_date))) {
        return res.status(400).json({ error: 'Test date must be in YYYY-MM-DD format' });
      }
      if (String(test_name).length > 200) {
        return res.status(400).json({ error: 'Test name must be 1-200 characters' });
      }
      if (String(notes || '').length > 5000) {
        return res.status(400).json({ error: 'Notes must be at most 5000 characters' });
      }
      const patient = await db.get("SELECT * FROM users WHERE id = ? AND role='patient'", [Number(patient_id)]);
      if (!patient) return res.status(404).json({ error: 'Patient not found' });

      const validStatus = status === 'pending' ? 'pending' : 'ready';
      const fileData = req.file ? req.file.buffer.toString('base64') : null;

      const info = await db.run(
        `INSERT INTO results (patient_id, staff_id, test_name, test_date, status, notes, file_path, file_original_name, file_mime, file_data)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          patient.id,
          req.user.id,
          String(test_name).trim(),
          String(test_date),
          validStatus,
          String(notes || ''),
          req.file ? req.file.originalname : null,
          req.file ? req.file.mimetype : null,
          fileData,
        ]
      );

      const result = await db.get('SELECT * FROM results WHERE id = ?', [info.lastInsertRowid]);

      let email = validStatus === 'ready' ? { sent: false, reason: 'not_configured' } : { sent: false, reason: 'not_attempted' };
      if (validStatus === 'ready') {
        email = await sendResultReadyEmail({
          to: patient.email,
          patientName: patient.name,
          testName: result.test_name,
          loginUrl: `${BASE_URL}/patient/login`,
        });
      }

      res.status(201).json({ result: publicResult(result), email });
    })
  );

  // Publish a pending result: make it visible to the patient and email them.
  app.post(
    '/api/staff/results/:id/publish',
    requireAuth(['staff']),
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const result = await db.get('SELECT * FROM results WHERE id = ?', [id]);
      if (!result) return res.status(404).json({ error: 'Result not found' });
      if (result.status === 'ready') return res.status(409).json({ error: 'This result is already published' });

      await db.run("UPDATE results SET status = 'ready' WHERE id = ?", [id]);

      const patient = await db.get('SELECT * FROM users WHERE id = ?', [result.patient_id]);
      let email = { sent: false, reason: 'not_configured' };
      if (patient) {
        email = await sendResultReadyEmail({
          to: patient.email,
          patientName: patient.name,
          testName: result.test_name,
          loginUrl: `${BASE_URL}/patient/login`,
        });
      }

      res.json({ result: { id, status: 'ready' }, email });
    })
  );

  // ---------- Patient ----------
  app.get(
    '/api/patient/results',
    requireAuth(['patient']),
    asyncHandler(async (req, res) => {
      const results = await db.all(
        `SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
                CASE WHEN r.file_path IS NOT NULL OR r.file_data IS NOT NULL THEN 1 ELSE 0 END AS has_file,
                s.name AS staff_name
         FROM results r
         JOIN users s ON s.id = r.staff_id
         WHERE r.patient_id = ? AND r.status = 'ready'
         ORDER BY r.test_date DESC, r.id DESC`,
        [req.user.id]
      );
      res.json({ results });
    })
  );

  app.get(
    '/api/patient/results/:id',
    requireAuth(['patient']),
    asyncHandler(async (req, res) => {
      const result = await db.get(
        `SELECT r.*, s.name AS staff_name
         FROM results r
         JOIN users s ON s.id = r.staff_id
         WHERE r.id = ? AND r.patient_id = ? AND r.status = 'ready'`,
        [Number(req.params.id), req.user.id]
      );
      if (!result) return res.status(404).json({ error: 'Result not found' });
      res.json({
        result: {
          id: result.id,
          test_name: result.test_name,
          test_date: result.test_date,
          status: result.status,
          notes: result.notes,
          created_at: result.created_at,
          staff_name: result.staff_name,
          has_file: Boolean(result.file_path || result.file_data),
          file_original_name: result.file_original_name,
        },
      });
    })
  );

  // ---------- File download (authorized only) ----------
  app.get(
    '/api/results/:id/file',
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: 'Not signed in' });
      const result = await db.get('SELECT * FROM results WHERE id = ?', [Number(req.params.id)]);
      if (!result || (!result.file_path && !result.file_data)) {
        return res.status(404).json({ error: 'File not found' });
      }
      if (req.user.role === 'patient' && result.patient_id !== req.user.id) {
        return res.status(403).json({ error: 'Not allowed' });
      }
      if (req.user.role === 'patient' && result.status !== 'ready') {
        return res.status(404).json({ error: 'File not found' });
      }
      if (!['patient', 'staff', 'admin'].includes(req.user.role)) {
        return res.status(403).json({ error: 'Not allowed' });
      }

      let fileBuffer;
      if (result.file_data) {
        fileBuffer = Buffer.from(result.file_data, 'base64');
      } else {
        // Legacy local uploads stored on disk
        const filePath = path.join(UPLOAD_DIR, result.file_path);
        if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
        fileBuffer = fs.readFileSync(filePath);
      }

      res.setHeader('Content-Type', result.file_mime || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(result.file_original_name || 'result')}`
      );
      res.send(fileBuffer);
    })
  );

  // ---------- API 404 (JSON, never the SPA page) ----------
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---------- Serve React build ----------
  const CLIENT_DIST = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  // ---------- Errors ----------
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File is too large (max 4 MB)' });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err && err.message && err.message.startsWith('Only PDF')) {
      return res.status(400).json({ error: err.message });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request is too large' });
    }
    console.error('[medresults] Unhandled error:', err);
    res.status(500).json({ error: 'Server error' });
  });

  return app;
}

async function buildApp() {
  await db.initDb();
  return createApp();
}

module.exports = { createApp, buildApp };
