const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'medresults.db');

const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL CHECK (role IN ('admin','staff','patient')),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    staff_id INTEGER NOT NULL REFERENCES users(id),
    test_name TEXT NOT NULL,
    test_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending','ready')),
    notes TEXT DEFAULT '',
    file_path TEXT,
    file_original_name TEXT,
    file_mime TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_results_patient ON results(patient_id);
  CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
`);

// Seed the default admin account from env (or safe defaults) on first run.
function seedAdmin() {
  const existing = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
  if (existing) return;

  const email = (process.env.ADMIN_EMAIL || 'admin@medresults.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const name = process.env.ADMIN_NAME || 'Administrator';
  const hash = bcrypt.hashSync(password, 10);

  db.prepare(
    "INSERT INTO users (role, name, email, password_hash) VALUES ('admin', ?, ?, ?)"
  ).run(name, email, hash);

  console.log(`[medresults] Seeded admin account: ${email}`);
  if (!process.env.ADMIN_PASSWORD) {
    console.warn('[medresults] Using default admin password "ChangeMe123!" - set ADMIN_PASSWORD in .env!');
  }
}

seedAdmin();

module.exports = db;
