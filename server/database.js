// Database layer.
// - Production/Vercel: set TURSO_DATABASE_URL (+ TURSO_AUTH_TOKEN) to use Turso (libSQL over HTTP).
// - Local/dev: uses a libSQL file database at DATA_DIR/medresults.db.
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const TURSO_URL = process.env.TURSO_DATABASE_URL || '';
const MODE = TURSO_URL ? 'turso' : 'local';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

let client = null;

function getClient() {
  if (client) return client;
  if (TURSO_URL) {
    const { createClient } = require('@libsql/client/http');
    client = createClient({ url: TURSO_URL, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
    return client;
  }
  if (process.env.VERCEL) {
    throw new Error(
      'TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) must be configured on Vercel; the local SQLite file is not persistent there.'
    );
  }
  const { createClient } = require('@libsql/client');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  client = createClient({ url: 'file:' + path.join(DATA_DIR, 'medresults.db') });
  return client;
}

async function get(sql, args = []) {
  const rs = await getClient().execute({ sql, args });
  return rs.rows[0];
}

async function all(sql, args = []) {
  const rs = await getClient().execute({ sql, args });
  return rs.rows;
}

async function run(sql, args = []) {
  const rs = await getClient().execute({ sql, args });
  return {
    lastInsertRowid: Number(rs.lastInsertRowid || 0),
    changes: Number(rs.rowsAffected || 0),
  };
}

let initPromise = null;

function initDb() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await getClient();

    await getClient().execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL CHECK (role IN ('admin','staff','patient')),
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    await getClient().execute(`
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
        file_data TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    // Migration for databases created before file_data existed (uploaded files stored in DB).
    try {
      await getClient().execute('ALTER TABLE results ADD COLUMN file_data TEXT');
    } catch (_err) {
      // Column already exists
    }

    await getClient().execute('CREATE INDEX IF NOT EXISTS idx_results_patient ON results(patient_id)');
    await getClient().execute('CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)');

    await seedAdmin();
    console.log(`[medresults] Database ready (${MODE})`);
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

async function seedAdmin() {
  const existing = await get("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (existing) return;

  const email = (process.env.ADMIN_EMAIL || 'admin@medresults.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const name = process.env.ADMIN_NAME || 'Administrator';
  const hash = bcrypt.hashSync(password, 10);

  try {
    await run(
      "INSERT INTO users (role, name, email, password_hash, created_by) VALUES ('admin', ?, ?, ?, NULL)",
      [name, email, hash]
    );
    console.log(`[medresults] Seeded admin account: ${email}`);
  } catch (err) {
    // Another cold start may have seeded the admin concurrently.
    if (!/UNIQUE/i.test(String(err && err.message))) throw err;
  }
  if (!process.env.ADMIN_PASSWORD) {
    console.warn('[medresults] Using default admin password "ChangeMe123!" - set ADMIN_PASSWORD in .env!');
  }
}

module.exports = { initDb, get, all, run, mode: MODE };
