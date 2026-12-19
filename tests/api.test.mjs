// MedResults end-to-end API test.
// Runs the server against an isolated temporary database/uploads dir on port 3999.
// Usage: npm test   (from the repo root)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TEST_PORT || 3999);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'medresults-test-'));
const DATA_DIR = path.join(TMP, 'data');
const UPLOAD_DIR = path.join(TMP, 'uploads');

let pass = 0;
const failures = [];

function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name} ${extra}`);
  }
}

function makeClient() {
  let cookie = '';
  return {
    async req(urlPath, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      if (cookie) headers.cookie = cookie;
      if (opts.json !== undefined) {
        headers['content-type'] = 'application/json';
        opts.body = JSON.stringify(opts.json);
      }
      const res = await fetch(BASE + urlPath, { ...opts, headers, redirect: 'manual' });
      const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const sc of setCookies) {
        const [pair] = sc.split(';');
        if (pair.startsWith('mr_session=')) cookie = pair === 'mr_session=' ? '' : pair;
      }
      const ct = res.headers.get('content-type') || '';
      let data = null;
      if (ct.includes('application/json')) data = await res.json();
      else data = await res.text();
      return { status: res.status, data, headers: res.headers };
    },
    get cookie() {
      return cookie;
    },
  };
}

async function waitForServer(child) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early with code ${child.exitCode}`);
    try {
      const res = await fetch(BASE + '/api/health');
      if (res.ok) return;
    } catch (_e) {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not start in time');
}

const env = { ...process.env };
delete env.TURSO_DATABASE_URL;
delete env.TURSO_AUTH_TOKEN;
delete env.VERCEL;
delete env.VERCEL_URL;
delete env.TRUST_PROXY;
const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
  cwd: ROOT,
  env: {
    ...env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR,
    UPLOAD_DIR,
    JWT_SECRET: 'test-secret',
    COOKIE_SECURE: 'false',
    BASE_URL: BASE,
    ADMIN_NAME: 'Administrator',
    ADMIN_EMAIL: 'admin@medresults.local',
    ADMIN_PASSWORD: 'ChangeMe123!',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => { serverLog += d.toString(); });
child.stderr.on('data', (d) => { serverLog += d.toString(); });

let exitCode = 0;
try {
  await waitForServer(child);

  const admin = makeClient();
  const staff = makeClient();
  const staff2 = makeClient();
  const patA = makeClient();
  const patB = makeClient();
  const anon = makeClient();

  const stamp = Date.now();
  const staffEmail = `staff${stamp}@test.local`;
  const staff2Email = `staff2${stamp}@test.local`;
  const patAEmail = `patA${stamp}@test.local`;
  const patBEmail = `patB${stamp}@test.local`;

  // ---------- health & headers ----------
  {
    const h = await anon.req('/api/health');
    check('GET /api/health -> ok', h.status === 200 && h.data.ok === true && h.data.database === 'local', JSON.stringify(h.data));
    const landing = await anon.req('/');
    check('CSP header present', /default-src 'self'/.test(h.headers.get('content-security-policy') || ''));
    check('X-Content-Type-Options nosniff', h.headers.get('x-content-type-options') === 'nosniff');
    check('X-Frame-Options DENY', h.headers.get('x-frame-options') === 'DENY');
    check('X-Powered-By hidden', !h.headers.get('x-powered-by'));
    check('landing page served', landing.status === 200 && String(landing.data).includes('<div id="root">'));
  }

  // ---------- unauth ----------
  {
    const r = await anon.req('/api/auth/me');
    check('anonymous /api/auth/me is 401', r.status === 401);
    const r2 = await anon.req('/api/patient/results');
    check('anonymous patient results is 401', r2.status === 401);
    const r3 = await anon.req('/api/admin/dashboard');
    check('anonymous admin dashboard is 401', r3.status === 401);
  }

  // ---------- admin login ----------
  {
    const bad = await admin.req('/api/auth/login', { method: 'POST', json: { email: 'admin@medresults.local', password: 'wrong', role: 'admin' } });
    check('admin login wrong password -> 401', bad.status === 401);
    const wrongRole = await admin.req('/api/auth/login', { method: 'POST', json: { email: 'admin@medresults.local', password: 'ChangeMe123!', role: 'staff' } });
    check('admin login wrong role -> 403', wrongRole.status === 403);
    const r = await admin.req('/api/auth/login', { method: 'POST', json: { email: 'ADMIN@medresults.local', password: 'ChangeMe123!', role: 'admin' } });
    check('admin login (case-insensitive email) -> 200', r.status === 200 && r.data.user.role === 'admin', JSON.stringify(r.data));
    check('session cookie set httpOnly', /HttpOnly/i.test(r.headers.get('set-cookie') || ''), r.headers.get('set-cookie') || '');
  }

  // ---------- admin creates staff ----------
  {
    const short = await admin.req('/api/admin/staff', { method: 'POST', json: { name: 'X', email: 'x@test.local', password: 'short' } });
    check('create staff short password -> 400', short.status === 400);
    const badEmail = await admin.req('/api/admin/staff', { method: 'POST', json: { name: 'X', email: 'not-an-email', password: 'Password123' } });
    check('create staff bad email -> 400', badEmail.status === 400);

    const r = await admin.req('/api/admin/staff', { method: 'POST', json: { name: 'Dr Test', email: staffEmail, password: 'StaffPass123' } });
    check('admin creates staff -> 201', r.status === 201 && r.data.staff && r.data.staff.id, JSON.stringify(r.data));
    const dup = await admin.req('/api/admin/staff', { method: 'POST', json: { name: 'Dr Dup', email: staffEmail.toUpperCase(), password: 'StaffPass123' } });
    check('duplicate staff email (case-insensitive) -> 409', dup.status === 409);

    const r2 = await admin.req('/api/admin/staff', { method: 'POST', json: { name: 'Dr Second', email: staff2Email, password: 'StaffPass123' } });
    check('admin creates second staff -> 201', r2.status === 201);

    const list = await admin.req('/api/admin/staff');
    check('admin staff list includes new staff', list.status === 200 && list.data.staff.some((s) => s.email === staffEmail));
    check('staff list does not leak password hashes', !JSON.stringify(list.data).includes('password_hash'));
  }

  // ---------- staff login & role guard ----------
  {
    const r = await staff.req('/api/auth/login', { method: 'POST', json: { email: staffEmail, password: 'StaffPass123', role: 'staff' } });
    check('staff login -> 200', r.status === 200 && r.data.user.role === 'staff');
    const r2 = await staff2.req('/api/auth/login', { method: 'POST', json: { email: staff2Email, password: 'StaffPass123', role: 'staff' } });
    check('second staff login -> 200', r2.status === 200);
    const noRoleClient = makeClient();
    const noRole = await noRoleClient.req('/api/auth/login', { method: 'POST', json: { email: staffEmail, password: 'StaffPass123' } });
    check('login without role field works (no role check)', noRole.status === 200);
    const adm = await staff.req('/api/admin/dashboard');
    check('staff blocked from admin dashboard -> 403', adm.status === 403);
  }

  // ---------- staff registers patients ----------
  let patientAId, patientBId;
  {
    const bad = await staff.req('/api/staff/patients', { method: 'POST', json: { name: 'X', email: 'bad', password: 'PatientPass123' } });
    check('register patient bad email -> 400', bad.status === 400);
    const short = await staff.req('/api/staff/patients', { method: 'POST', json: { name: 'X', email: patAEmail, password: '123' } });
    check('register patient short password -> 400', short.status === 400);

    const a = await staff.req('/api/staff/patients', { method: 'POST', json: { name: 'Patient A', email: patAEmail, password: 'PatientPass123' } });
    check('staff registers patient A -> 201', a.status === 201 && a.data.patient && a.data.patient.id);
    patientAId = a.data.patient && a.data.patient.id;
    const dup = await staff.req('/api/staff/patients', { method: 'POST', json: { name: 'Patient A2', email: patAEmail.toUpperCase(), password: 'PatientPass123' } });
    check('duplicate patient email -> 409', dup.status === 409);
    const b = await staff.req('/api/staff/patients', { method: 'POST', json: { name: 'Patient B', email: patBEmail, password: 'PatientPass123' } });
    check('staff registers patient B -> 201', b.status === 201 && b.data.patient && b.data.patient.id);
    patientBId = b.data.patient && b.data.patient.id;

    const q = await staff.req(`/api/staff/patients?q=${encodeURIComponent('Patient A')}`);
    check('patient search finds patient A', q.status === 200 && q.data.patients.some((p) => p.id === patientAId));
    const noMatch = await staff.req('/api/staff/patients?q=zzzznomatchzzz');
    check('patient search no match returns empty', noMatch.status === 200 && noMatch.data.patients.length === 0);
    check('patient list does not leak password hashes', !JSON.stringify(q.data).includes('password_hash'));
  }

  // ---------- staff posts results ----------
  let resultA1, resultAPending, resultB1;
  {
    const pdf = new File(['%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'], 'blood-test.pdf', { type: 'application/pdf' });

    const fd = new FormData();
    fd.append('patient_id', String(patientAId));
    fd.append('test_name', 'Full Blood Count');
    fd.append('test_date', '2026-12-17');
    fd.append('status', 'ready');
    fd.append('notes', 'Hb 13.5 g/dL\nWBC 6.2 x10^9/L');
    fd.append('file', pdf);
    const r = await staff.req('/api/staff/results', { method: 'POST', body: fd });
    check('staff posts result with PDF -> 201', r.status === 201 && r.data.result && r.data.result.id, JSON.stringify(r.data).slice(0, 200));
    resultA1 = r.data.result && r.data.result.id;
    check('post result response does not leak file_data/file_path', !JSON.stringify(r.data).includes('file_data') && !JSON.stringify(r.data).includes('file_path'));
    check('email not configured -> saved with email.sent=false', r.status === 201 && r.data.email && r.data.email.sent === false && r.data.email.reason === 'not_configured', JSON.stringify(r.data.email));

    const fd2 = new FormData();
    fd2.append('patient_id', String(patientAId));
    fd2.append('test_name', 'Pending Panel');
    fd2.append('test_date', '2026-12-17');
    fd2.append('status', 'pending');
    fd2.append('notes', 'hidden');
    const r2 = await staff.req('/api/staff/results', { method: 'POST', body: fd2 });
    check('staff posts pending result -> 201', r2.status === 201 && r2.data.result.status === 'pending');
    resultAPending = r2.data.result && r2.data.result.id;
    check('pending post sends no email', r2.data.email && r2.data.email.sent === false && r2.data.email.reason === 'not_attempted');

    const fd3 = new FormData();
    fd3.append('patient_id', String(patientBId));
    fd3.append('test_name', 'Lipid Profile');
    fd3.append('test_date', '2026-12-16');
    fd3.append('status', 'ready');
    fd3.append('notes', 'Cholesterol 4.8 mmol/L');
    const r3 = await staff.req('/api/staff/results', { method: 'POST', body: fd3 });
    check('staff posts result without file -> 201', r3.status === 201 && r3.data.result.id);
    resultB1 = r3.data.result && r3.data.result.id;

    // missing fields
    const fd4 = new FormData();
    fd4.append('patient_id', String(patientAId));
    fd4.append('test_name', 'No Date');
    const r4 = await staff.req('/api/staff/results', { method: 'POST', body: fd4 });
    check('post result missing test_date -> 400', r4.status === 400);

    // bad date format
    const fd4b = new FormData();
    fd4b.append('patient_id', String(patientAId));
    fd4b.append('test_name', 'Bad Date');
    fd4b.append('test_date', '17/12/2026');
    const r4b = await staff.req('/api/staff/results', { method: 'POST', body: fd4b });
    check('post result bad test_date -> 400', r4b.status === 400);

    // nonexistent patient
    const fd5 = new FormData();
    fd5.append('patient_id', '999999');
    fd5.append('test_name', 'Ghost');
    fd5.append('test_date', '2026-12-17');
    const r5 = await staff.req('/api/staff/results', { method: 'POST', body: fd5 });
    check('post result nonexistent patient -> 404', r5.status === 404);

    // invalid file type
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const fd6 = new FormData();
    fd6.append('patient_id', String(patientAId));
    fd6.append('test_name', 'Bad File');
    fd6.append('test_date', '2026-12-17');
    fd6.append('file', txt);
    const r6 = await staff.req('/api/staff/results', { method: 'POST', body: fd6 });
    check('post result with .txt file -> 400', r6.status === 400, JSON.stringify(r6.data));

    const list = await staff.req('/api/staff/results');
    check('staff results list includes all 3 results', list.status === 200 && list.data.results.length >= 3);
    const rowA1 = list.data.results.find((x) => x.id === resultA1);
    check('staff results list shows has_file=1 for PDF result', rowA1 && rowA1.has_file === 1);
    check('staff results list does not leak file paths/data', !JSON.stringify(list.data).includes('file_path') && !JSON.stringify(list.data).includes('file_data'));
  }

  // ---------- patient A ----------
  {
    const login = await patA.req('/api/auth/login', { method: 'POST', json: { email: patAEmail, password: 'PatientPass123', role: 'patient' } });
    check('patient A login -> 200', login.status === 200 && login.data.user.role === 'patient');

    const list = await patA.req('/api/patient/results');
    check('patient A sees own ready result', list.status === 200 && list.data.results.some((x) => x.id === resultA1));
    check('patient A does NOT see pending result', !list.data.results.some((x) => x.id === resultAPending));
    check('patient A does NOT see patient B result', !list.data.results.some((x) => x.id === resultB1));
    check('patient list does not leak notes/file paths', !JSON.stringify(list.data).includes('notes') && !JSON.stringify(list.data).includes('file_path') && !JSON.stringify(list.data).includes('file_data'));

    const detail = await patA.req(`/api/patient/results/${resultA1}`);
    check('patient A views own result detail', detail.status === 200 && detail.data.result.notes.includes('Hb 13.5'));
    check('patient detail does not leak file_data', !JSON.stringify(detail.data).includes('file_data'));
    const pendingDetail = await patA.req(`/api/patient/results/${resultAPending}`);
    check('patient A cannot view own pending detail -> 404', pendingDetail.status === 404);
    const bDetail = await patA.req(`/api/patient/results/${resultB1}`);
    check('patient A cannot view patient B detail -> 404', bDetail.status === 404);

    const file = await patA.req(`/api/results/${resultA1}/file`);
    check('patient A downloads own PDF -> 200 + pdf content', file.status === 200 && String(file.data).startsWith('%PDF-1.4') && (file.headers.get('content-type') || '').includes('application/pdf'));
    check('file download has nosniff header', file.headers.get('x-content-type-options') === 'nosniff');
    check('file download uses RFC 5987 filename', /filename\*=UTF-8''blood-test\.pdf/.test(file.headers.get('content-disposition') || ''), file.headers.get('content-disposition') || '');

    const bFile = await patA.req(`/api/results/${resultB1}/file`);
    check('patient A cannot download patient B file (B has no file) -> 404', bFile.status === 404);

    const blocks = await Promise.all([
      patA.req('/api/staff/patients'),
      patA.req('/api/staff/results'),
      patA.req('/api/admin/dashboard'),
      patA.req('/api/admin/staff'),
    ]);
    check('patient A blocked from all staff/admin GET endpoints', blocks.every((x) => x.status === 403), blocks.map((x) => x.status).join(','));

    const postResult = await patA.req('/api/staff/results', { method: 'POST', body: new FormData() });
    check('patient A blocked from posting results -> 403', postResult.status === 403);
    const addStaff = await patA.req('/api/admin/staff', { method: 'POST', json: { name: 'H', email: 'h@x.com', password: 'Password123' } });
    check('patient A blocked from creating staff -> 403', addStaff.status === 403);
    const regStaff = await patA.req('/api/auth/register', { method: 'POST', json: { name: 'H', email: 'h2@x.com', password: 'Password123', role: 'staff' } });
    check('register endpoint blocks non-patient role -> 403', regStaff.status === 403);
  }

  // ---------- publish a pending result ----------
  {
    const blocked = await patA.req(`/api/staff/results/${resultAPending}/publish`, { method: 'POST' });
    check('patient cannot publish a result -> 403', blocked.status === 403);

    const missing = await staff.req('/api/staff/results/999999/publish', { method: 'POST' });
    check('publish nonexistent result -> 404', missing.status === 404);

    const already = await staff.req(`/api/staff/results/${resultA1}/publish`, { method: 'POST' });
    check('publish already-ready result -> 409', already.status === 409);

    const pub = await staff.req(`/api/staff/results/${resultAPending}/publish`, { method: 'POST' });
    check('staff publishes pending result -> 200', pub.status === 200 && pub.data.result.status === 'ready', JSON.stringify(pub.data));
    check('publish reports email not configured', pub.data.email && pub.data.email.sent === false && pub.data.email.reason === 'not_configured');

    const listA = await patA.req('/api/patient/results');
    check('after publish patient A sees the result', listA.data.results.some((x) => x.id === resultAPending));
    const detail = await patA.req(`/api/patient/results/${resultAPending}`);
    check('after publish patient A opens the result detail', detail.status === 200 && detail.data.result.status === 'ready');
  }

  // ---------- patient B ----------
  {
    const login = await patB.req('/api/auth/login', { method: 'POST', json: { email: patBEmail, password: 'PatientPass123', role: 'patient' } });
    check('patient B login -> 200', login.status === 200);
    const list = await patB.req('/api/patient/results');
    check('patient B sees only own result', list.status === 200 && list.data.results.length === 1 && list.data.results[0].id === resultB1);
    const aDetail = await patB.req(`/api/patient/results/${resultA1}`);
    check('patient B cannot view patient A detail -> 404', aDetail.status === 404);
    const aFile = await patB.req(`/api/results/${resultA1}/file`);
    check('patient B cannot download patient A file -> 403', aFile.status === 403, `got ${aFile.status}`);
    const ownFile = await patB.req(`/api/results/${resultB1}/file`);
    check('patient B result without file -> 404', ownFile.status === 404);
  }

  // ---------- self-registration flow ----------
  {
    const regEmail = `selfreg${stamp}@test.local`;
    const reg = await anon.req('/api/auth/register', { method: 'POST', json: { name: 'Self Reg Patient', email: regEmail, password: 'SelfPass123' } });
    check('patient self-registers -> 201', reg.status === 201 && reg.data.user && reg.data.user.role === 'patient' && reg.data.user.email === regEmail, JSON.stringify(reg.data));
    check('registration response does not leak password hash', !JSON.stringify(reg.data).includes('password_hash'));
    check('registration does not auto-login', !(await anon.req('/api/auth/me')).status || (await anon.req('/api/auth/me')).status === 401);

    const dup = await anon.req('/api/auth/register', { method: 'POST', json: { name: 'Dup', email: regEmail.toUpperCase(), password: 'SelfPass123' } });
    check('self-register duplicate email -> 409', dup.status === 409);
    const short = await anon.req('/api/auth/register', { method: 'POST', json: { name: 'X', email: 'x1@test.local', password: 'short' } });
    check('self-register short password -> 400', short.status === 400);
    const badEmail = await anon.req('/api/auth/register', { method: 'POST', json: { name: 'X', email: 'bad', password: 'SelfPass123' } });
    check('self-register bad email -> 400', badEmail.status === 400);
    const noName = await anon.req('/api/auth/register', { method: 'POST', json: { email: 'x2@test.local', password: 'SelfPass123' } });
    check('self-register missing name -> 400', noName.status === 400);
    const wrongRole = await anon.req('/api/auth/register', { method: 'POST', json: { name: 'X', email: 'x3@test.local', password: 'SelfPass123', role: 'admin' } });
    check('self-register as admin -> 403', wrongRole.status === 403);

    // self-registered patient can log in and is visible to staff
    const regClient = makeClient();
    const login = await regClient.req('/api/auth/login', { method: 'POST', json: { email: regEmail, password: 'SelfPass123', role: 'patient' } });
    check('self-registered patient can log in -> 200', login.status === 200 && login.data.user.role === 'patient');
    const emptyList = await regClient.req('/api/patient/results');
    check('self-registered patient starts with no results', emptyList.status === 200 && emptyList.data.results.length === 0);

    const search = await staff.req(`/api/staff/patients?q=${encodeURIComponent('Self Reg')}`);
    const found = search.data.patients.find((p) => p.email === regEmail);
    check('staff can find self-registered patient', search.status === 200 && Boolean(found));

    // staff posts a result to the self-registered patient
    const fd = new FormData();
    fd.append('patient_id', String(found.id));
    fd.append('test_name', 'Malaria Test');
    fd.append('test_date', '2026-12-18');
    fd.append('status', 'ready');
    fd.append('notes', 'Negative');
    const post = await staff.req('/api/staff/results', { method: 'POST', body: fd });
    check('staff posts result to self-registered patient -> 201', post.status === 201);
    const after = await regClient.req('/api/patient/results');
    check('self-registered patient sees new result after login', after.status === 200 && after.data.results.some((r) => r.test_name === 'Malaria Test'));

    // registration survives a fresh login session
    const regClient2 = makeClient();
    const login2 = await regClient2.req('/api/auth/login', { method: 'POST', json: { email: regEmail, password: 'SelfPass123', role: 'patient' } });
    check('self-registered account persists across sessions -> 200', login2.status === 200);
  }

  // ---------- staff can download any file, admin too ----------
  {
    const sf = await staff.req(`/api/results/${resultA1}/file`);
    check('staff can download result file -> 200', sf.status === 200);
    const af = await admin.req(`/api/results/${resultA1}/file`);
    check('admin can download result file -> 200', af.status === 200);
    const noAuthFile = await anon.req(`/api/results/${resultA1}/file`);
    check('anonymous file download -> 401', noAuthFile.status === 401);
  }

  // ---------- admin dashboard + delete staff ----------
  {
    const d = await admin.req('/api/admin/dashboard');
    check('admin dashboard totals present', d.status === 200 && d.data.totals && d.data.totals.patients >= 3 && d.data.totals.results >= 4);
    check('admin dashboard emailConfigured=false', d.data.emailConfigured === false);
    check('admin dashboard recentResults does not leak notes', !JSON.stringify(d.data.recentResults).includes('notes'));

    const staffList = await admin.req('/api/admin/staff');
    const staffId = staffList.data.staff.find((s) => s.email === staffEmail).id;
    const del = await admin.req(`/api/admin/staff/${staffId}`, { method: 'DELETE' });
    check('admin cannot delete staff who posted results -> 409', del.status === 409);

    const staff2Id = staffList.data.staff.find((s) => s.email === staff2Email).id;
    const del2 = await admin.req(`/api/admin/staff/${staff2Id}`, { method: 'DELETE' });
    check('admin deletes staff with no results -> 200', del2.status === 200);
    const del3 = await admin.req(`/api/admin/staff/${staff2Id}`, { method: 'DELETE' });
    check('deleting nonexistent staff -> 404', del3.status === 404);
  }

  // ---------- change password ----------
  {
    const wrong = await staff.req('/api/auth/password', { method: 'POST', json: { current_password: 'nope', new_password: 'NewStaffPass123' } });
    check('change password wrong current -> 400', wrong.status === 400);
    const short = await staff.req('/api/auth/password', { method: 'POST', json: { current_password: 'StaffPass123', new_password: 'short' } });
    check('change password too short -> 400', short.status === 400);
    const ok = await staff.req('/api/auth/password', { method: 'POST', json: { current_password: 'StaffPass123', new_password: 'NewStaffPass123' } });
    check('change password valid -> 200', ok.status === 200);
    const fresh = makeClient();
    const oldLogin = await fresh.req('/api/auth/login', { method: 'POST', json: { email: staffEmail, password: 'StaffPass123', role: 'staff' } });
    check('old password no longer works -> 401', oldLogin.status === 401);
    const newLogin = await fresh.req('/api/auth/login', { method: 'POST', json: { email: staffEmail, password: 'NewStaffPass123', role: 'staff' } });
    check('new password works -> 200', newLogin.status === 200);
    const restore = await fresh.req('/api/auth/password', { method: 'POST', json: { current_password: 'NewStaffPass123', new_password: 'StaffPass123' } });
    check('restore password -> 200', restore.status === 200);
    const anonPw = await anon.req('/api/auth/password', { method: 'POST', json: { current_password: 'x', new_password: 'Password123' } });
    check('anonymous change password -> 401', anonPw.status === 401);
  }

  // ---------- logout & SPA routes ----------
  {
    const out = await staff.req('/api/auth/logout', { method: 'POST' });
    check('logout -> 200', out.status === 200);
    const me = await staff.req('/api/auth/me');
    check('after logout /me -> 401', me.status === 401);

    for (const p of ['/', '/patient/login', '/patient/register', '/staff/login', '/admin/login', '/patient', '/staff', '/admin']) {
      const r = await anon.req(p);
      check(`SPA route ${p} served -> 200 html`, r.status === 200 && String(r.data).includes('<div id="root">'));
    }
    const unknownApi = await anon.req('/api/nope');
    check('unknown API route returns JSON 404 (not SPA html)', unknownApi.status === 404 && unknownApi.data && unknownApi.data.error === 'Not found', `status ${unknownApi.status} ${JSON.stringify(unknownApi.data).slice(0, 80)}`);
  }
} catch (err) {
  console.error('\nTEST RUN ERROR:', err);
  exitCode = 1;
} finally {
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n==== ${pass} passed, ${failures.length} failed ====`);
if (failures.length || exitCode) {
  if (failures.length) {
    console.log('FAILED:');
    for (const f of failures) console.log(' - ' + f);
  }
  if (serverLog) console.log('--- server log ---\n' + serverLog);
  process.exit(1);
}
