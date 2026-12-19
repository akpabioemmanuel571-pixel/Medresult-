# MedResults

A simple portal where healthcare professionals post test results and patients view **only their own** results online.

## Portals

| Portal | URL | Who |
| --- | --- | --- |
| Landing page | `/` | Everyone |
| Patient login | `/patient/login` | Patients |
| Patient registration | `/patient/register` | New patients (self-signup) |
| Healthcare professional login | `/staff/login` | Doctors / lab practitioners |
| Admin login | `/admin/login` | You (the app owner) |

## How it works

1. **Patients** can create their own account at `/patient/register` (name, email, password) or a staff member can register them at the hospital with a temporary password. Users who register can log in later and their account persists in the database.
2. **Staff** logs in and registers a patient using the patient's name, email and a temporary password, or finds a self-registered patient by name/email.
3. **Staff** posts a result for that patient: test name, test date, status, notes/result values, and an optional PDF/image.
4. When a result is marked **Ready**, it appears in the patient's portal and (if SMTP is configured) the patient gets an email alert with a login link.
   - Results posted as **Pending** are hidden from the patient. Staff can click **Publish** on a pending result to make it Ready (and send the email alert).
5. **Patient** logs in and sees only their own results, with view/download for attachments.
6. **Admin** sees totals and recent activity, and can create/remove staff accounts. Only patients can self-register; staff and admin accounts are created by the admin.

## Setup

```bash
cp .env.example .env
# edit .env: set a strong JWT_SECRET, change the admin password,
# and add SMTP settings if you want email alerts
```

The default admin account is created from `.env` on first run:

- Email: `ADMIN_EMAIL` (default `admin@medresults.local`)
- Password: `ADMIN_PASSWORD` (default `ChangeMe123!` — **change this**)

## Run

```bash
./start.sh
```

Then open <http://127.0.0.1:3000>.

To rebuild the client after frontend changes:

```bash
cd client && npm run build
```

Run the API test suite (starts an isolated server on port 3999 with a temporary DB):

```bash
npm test
```

## Email alerts (optional)

Add these to `.env` to enable email notifications:

```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=you@yourdomain.com
SMTP_PASS=your-app-password
SMTP_FROM=MedResults <you@yourdomain.com>
```

If SMTP is not configured, results are still saved and shown in the portal — no email is sent.

## Security notes

- Passwords are hashed with bcrypt.
- Sessions use signed, httpOnly cookies (JWT).
- Patients can only access their own results (enforced on the server).
- Uploaded files are stored in the database and only served to authorized users via `/api/results/:id/file`.
- Only PDF, PNG, JPG and WEBP files up to 4 MB are accepted.

## Going live (production checklist)

- Change `ADMIN_PASSWORD` and `JWT_SECRET` in the environment before the first run.
- Serve over HTTPS and set `BASE_URL` to your public URL (used in email links).
- `COOKIE_SECURE` is enabled automatically on Vercel; set `COOKIE_SECURE=true` on other hosts when serving over HTTPS.
- Add SMTP settings so patients receive email alerts.
- Keep the database backed up (Turso backups on Vercel; `data/` on a persistent-disk host).
- Revoke/rotate any credentials that were shared in plain text.

## Deploying

MedResults has two storage modes:

- **Turso (libSQL)** when `TURSO_DATABASE_URL` is set — required for serverless hosts like **Vercel**.
- **Local SQLite file** (`DATA_DIR/medresults.db`) when it is not set — fine for local dev and hosts with a persistent disk.

Uploaded result files are stored in the database (base64), so no separate file storage service is needed.

### Vercel (serverless)

The repo includes `api/index.js` (serverless entry) and `vercel.json` (builds the Vite client and rewrites every route, including `/api/*`, to the Express app). The old production 404 on `/api/auth/login` was because no serverless API entry/rewrites existed; now it does.

1. Create a free Turso database and get its URL and token:
   ```bash
   turso db create medresults
   turso db show medresults --url
   turso db tokens create medresults
   ```
2. Import this GitHub repo at <https://vercel.com/new>.
3. Add these **Environment Variables** in Vercel (for Production and Preview):
   - `TURSO_DATABASE_URL=libsql://...turso.io`
   - `TURSO_AUTH_TOKEN=<token from step 1>`
   - `JWT_SECRET=<long random string>`
   - `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD=<strong password>`
   - `BASE_URL=https://<your-vercel-domain>`
   - Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
4. Deploy. On first request the schema is created and the admin account is seeded.

Notes for Vercel: `HOST`, `DATA_DIR`, `UPLOAD_DIR`, `COOKIE_SECURE` and `TRUST_PROXY` are handled automatically (`secure` cookies are on because Vercel serves HTTPS). Without `TURSO_DATABASE_URL` the API returns a clear server error because Vercel's filesystem is not persistent. Vercel's request size limit is 4.5 MB, which is why attachments are capped at 4 MB.

### Long-running host / Docker (Render, Railway, Fly.io, VPS)

Works with either the local SQLite file (attach a persistent disk/volume) or Turso (no disk needed):

1. Build the client (`cd client && npm install && npm run build`) or let the `Dockerfile` do it.
2. Start the server with `node server/index.js` (or `docker build -t medresults .` / `docker run -p 3000:3000 -v medresults-data:/data medresults`).
3. Environment:
   - `HOST=0.0.0.0`
   - `BASE_URL=https://your-domain`
   - `COOKIE_SECURE=true`
   - `TRUST_PROXY=true` (if behind a proxy/HTTPS terminator)
   - For local storage: `DATA_DIR=/data/data`, `UPLOAD_DIR=/data/uploads` (legacy files) on the mounted disk
   - Or `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`
   - `JWT_SECRET`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optional SMTP settings
4. On first run the admin account is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Tech

- Node.js + Express
- libSQL / SQLite via `@libsql/client` (local file or Turso for serverless)
- React (Vite) frontend, built into `client/dist` and served by Express (bundled into the Vercel function)
- Nodemailer for email alerts
