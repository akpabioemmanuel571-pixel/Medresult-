require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const db = require('./db');
const { signToken, setSessionCookie, clearSessionCookie, attachUser, requireAuth } = require('./middleware/auth');
const { sendResultReadyEmail, isConfigured: emailConfigured } = require('./services/email');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Behind a reverse proxy (HTTPS terminator) set TRUST_PROXY=true
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

app.use(express.json());
app.use(cookieParser());
app.use(attachUser);

// ---------- Helpers ----------
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(String(email || '').trim());
}

function publicUser(u) {
  return { id: u.id, role: u.role, name: u.name, email: u.email, created_at: u.created_at };
}

// ---------- Auth ----------
app.post('/api/auth/login', (req, res) => {
  const { email, password, role } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

  const user = findUserByEmail(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (role && user.role !== role) {
    return res.status(403).json({ error: `This account is not a ${role} account` });
  }
  const token = signToken(user);
  setSessionCookie(res, token);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/password', requireAuth(), (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'Current and new password are required' });
  }
  if (String(new_password).length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  if (!bcrypt.compareSync(current_password, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  const hash = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  res.json({ ok: true });
});

// ---------- Admin ----------
app.get('/api/admin/dashboard', requireAuth(['admin']), (_req, res) => {
  const totals = {
    patients: db.prepare("SELECT COUNT(*) c FROM users WHERE role='patient'").get().c,
    staff: db.prepare("SELECT COUNT(*) c FROM users WHERE role='staff'").get().c,
    results: db.prepare('SELECT COUNT(*) c FROM results').get().c,
    resultsReady: db.prepare("SELECT COUNT(*) c FROM results WHERE status='ready'").get().c,
  };
  const recentResults = db.prepare(`
    SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
           p.name AS patient_name, p.email AS patient_email,
           s.name AS staff_name
    FROM results r
    JOIN users p ON p.id = r.patient_id
    JOIN users s ON s.id = r.staff_id
    ORDER BY r.id DESC LIMIT 8
  `).all();
  const recentPatients = db.prepare(`
    SELECT id, name, email, created_at FROM users WHERE role='patient' ORDER BY id DESC LIMIT 8
  `).all();
  const recentStaff = db.prepare(`
    SELECT id, name, email, created_at FROM users WHERE role='staff' ORDER BY id DESC LIMIT 8
  `).all();
  res.json({ totals, recentResults, recentPatients, recentStaff, emailConfigured: emailConfigured() });
});

app.get('/api/admin/staff', requireAuth(['admin']), (_req, res) => {
  const staff = db.prepare("SELECT id, name, email, created_at FROM users WHERE role='staff' ORDER BY name").all();
  res.json({ staff });
});

app.post('/api/admin/staff', requireAuth(['admin']), (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (!emailRe.test(email)) return res.status(400).json({ error: 'Invalid email address' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (findUserByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare(
    "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('staff', ?, ?, ?, ?)"
  ).run(name.trim(), email.trim(), hash, req.user.id);
  const staff = db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ staff });
});

app.delete('/api/admin/staff/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user || user.role !== 'staff') return res.status(404).json({ error: 'Staff account not found' });
  const count = db.prepare('SELECT COUNT(*) c FROM results WHERE staff_id = ?').get(id).c;
  if (count > 0) return res.status(409).json({ error: 'This staff member has posted results and cannot be removed' });
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ---------- Staff ----------
app.get('/api/staff/patients', requireAuth(['staff']), (req, res) => {
  const q = String(req.query.q || '').trim();
  let patients;
  if (q) {
    patients = db.prepare(`
      SELECT id, name, email, created_at FROM users
      WHERE role='patient' AND (name LIKE ? OR email LIKE ?)
      ORDER BY name LIMIT 50
    `).all(`%${q}%`, `%${q}%`);
  } else {
    patients = db.prepare(`
      SELECT id, name, email, created_at FROM users WHERE role='patient' ORDER BY name LIMIT 50
    `).all();
  }
  res.json({ patients });
});

app.post('/api/staff/patients', requireAuth(['staff']), (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (!emailRe.test(email)) return res.status(400).json({ error: 'Invalid email address' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (findUserByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare(
    "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('patient', ?, ?, ?, ?)"
  ).run(name.trim(), email.trim(), hash, req.user.id);
  const patient = db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ patient });
});

app.get('/api/staff/results', requireAuth(['staff']), (req, res) => {
  const results = db.prepare(`
    SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
           p.name AS patient_name, p.email AS patient_email,
           s.name AS staff_name,
           CASE WHEN r.file_path IS NOT NULL THEN 1 ELSE 0 END AS has_file
    FROM results r
    JOIN users p ON p.id = r.patient_id
    JOIN users s ON s.id = r.staff_id
    ORDER BY r.id DESC LIMIT 100
  `).all();
  res.json({ results });
});

// ---------- Uploads (private) ----------
const allowedMimes = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, _file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (allowedMimes.has(file.mimetype)) return cb(null, true);
    cb(new Error('Only PDF, PNG, JPG or WEBP files are allowed'));
  },
});

app.post('/api/staff/results', requireAuth(['staff']), upload.single('file'), async (req, res) => {
  try {
    const { patient_id, test_name, test_date, status, notes } = req.body || {};
    if (!patient_id || !test_name || !test_date) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Patient, test name and test date are required' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(test_date))) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Test date must be in YYYY-MM-DD format' });
    }
    const patient = db.prepare("SELECT * FROM users WHERE id = ? AND role='patient'").get(Number(patient_id));
    if (!patient) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ error: 'Patient not found' });
    }
    const validStatus = status === 'pending' ? 'pending' : 'ready';

    const info = db.prepare(`
      INSERT INTO results (patient_id, staff_id, test_name, test_date, status, notes, file_path, file_original_name, file_mime)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      patient.id,
      req.user.id,
      String(test_name).trim(),
      String(test_date),
      validStatus,
      String(notes || ''),
      req.file ? req.file.filename : null,
      req.file ? req.file.originalname : null,
      req.file ? req.file.mimetype : null
    );

    const result = db.prepare('SELECT * FROM results WHERE id = ?').get(info.lastInsertRowid);

    let email = validStatus === 'ready' ? { sent: false, reason: 'not_configured' } : { sent: false, reason: 'not_attempted' };
    if (validStatus === 'ready') {
      email = await sendResultReadyEmail({
        to: patient.email,
        patientName: patient.name,
        testName: result.test_name,
        loginUrl: `${BASE_URL}/patient/login`,
      });
    }

    res.status(201).json({ result, email });
  } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    console.error('[medresults] Post result error:', err);
    res.status(500).json({ error: 'Could not save result' });
  }
});

// Publish a pending result: make it visible to the patient and email them.
app.post('/api/staff/results/:id/publish', requireAuth(['staff']), async (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('SELECT * FROM results WHERE id = ?').get(id);
  if (!result) return res.status(404).json({ error: 'Result not found' });
  if (result.status === 'ready') return res.status(409).json({ error: 'This result is already published' });

  db.prepare("UPDATE results SET status = 'ready' WHERE id = ?").run(id);

  const patient = db.prepare('SELECT * FROM users WHERE id = ?').get(result.patient_id);
  let email = { sent: false, reason: 'not_configured' };
  if (patient) {
    email = await sendResultReadyEmail({
      to: patient.email,
      patientName: patient.name,
      testName: result.test_name,
      loginUrl: `${BASE_URL}/patient/login`,
    });
  }

  const updated = db.prepare('SELECT * FROM results WHERE id = ?').get(id);
  res.json({ result: { id: updated.id, status: updated.status }, email });
});

// ---------- Patient ----------
app.get('/api/patient/results', requireAuth(['patient']), (req, res) => {
  const results = db.prepare(`
    SELECT r.id, r.test_name, r.test_date, r.status, r.created_at,
           CASE WHEN r.file_path IS NOT NULL THEN 1 ELSE 0 END AS has_file,
           s.name AS staff_name
    FROM results r
    JOIN users s ON s.id = r.staff_id
    WHERE r.patient_id = ? AND r.status = 'ready'
    ORDER BY r.test_date DESC, r.id DESC
  `).all(req.user.id);
  res.json({ results });
});

app.get('/api/patient/results/:id', requireAuth(['patient']), (req, res) => {
  const result = db.prepare(`
    SELECT r.*, s.name AS staff_name
    FROM results r
    JOIN users s ON s.id = r.staff_id
    WHERE r.id = ? AND r.patient_id = ? AND r.status = 'ready'
  `).get(Number(req.params.id), req.user.id);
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
      has_file: Boolean(result.file_path),
      file_original_name: result.file_original_name,
    },
  });
});

// ---------- File download (authorized only) ----------
app.get('/api/results/:id/file', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  const result = db.prepare('SELECT * FROM results WHERE id = ?').get(Number(req.params.id));
  if (!result || !result.file_path) return res.status(404).json({ error: 'File not found' });

  if (req.user.role === 'patient' && result.patient_id !== req.user.id) {
    return res.status(403).json({ error: 'Not allowed' });
  }
  if (req.user.role === 'patient' && result.status !== 'ready') {
    return res.status(404).json({ error: 'File not found' });
  }
  if (!['patient', 'staff', 'admin'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Not allowed' });
  }

  const filePath = path.join(UPLOAD_DIR, result.file_path);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });

  res.setHeader('Content-Type', result.file_mime || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(result.file_original_name || 'result')}`
  );
  fs.createReadStream(filePath).pipe(res);
});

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
    return res.status(400).json({ error: err.message });
  }
  if (err && err.message && err.message.startsWith('Only PDF')) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[medresults] Unhandled error:', err);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, HOST, () => {
  console.log(`[medresults] Running at http://${HOST}:${PORT}`);
});
