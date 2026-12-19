# MedResults

A simple portal where healthcare professionals post test results and patients view **only their own** results online.

## Portals

| Portal | URL | Who |
| --- | --- | --- |
| Landing page | `/` | Everyone |
| Patient login | `/patient/login` | Patients |
| Healthcare professional login | `/staff/login` | Doctors / lab practitioners |
| Admin login | `/admin/login` | You (the app owner) |

## How it works

1. **Staff** logs in and registers a patient using the email the patient gave at the hospital (name + temporary password).
2. **Staff** posts a result for that patient: test name, test date, status, notes/result values, and an optional PDF/image.
3. When a result is marked **Ready**, it appears in the patient's portal and (if SMTP is configured) the patient gets an email alert with a login link.
   - Results posted as **Pending** are hidden from the patient. Staff can click **Publish** on a pending result to make it Ready (and send the email alert).
4. **Patient** logs in and sees only their own results, with view/download for attachments.
5. **Admin** sees totals and recent activity, and can create/remove staff accounts.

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
- Uploaded files are stored in `uploads/` and only served to authorized users.
- Only PDF, PNG, JPG and WEBP files up to 10 MB are accepted.

## Going live (production checklist)

- Change `ADMIN_PASSWORD` and `JWT_SECRET` in `.env` before the first run.
- Serve behind HTTPS and set `COOKIE_SECURE=true` (and `TRUST_PROXY=true` if behind a reverse proxy).
- Set `BASE_URL` to your public URL (used in email links).
- Add SMTP settings so patients receive email alerts.
- Keep `data/` and `uploads/` backed up; they are excluded from git.

## Deploying

MedResults needs a **persistent filesystem** for the SQLite database (`data/`) and uploaded files (`uploads/`). It is a long-running Node.js server, so serverless platforms without a persistent disk (e.g. **Vercel**) are **not suitable** as-is — they would lose the database and uploads between requests. (Vercel would require replacing storage with external services such as Turso/Postgres + Vercel Blob.)

Works well on **Render, Railway, Fly.io, or any VPS / Docker host**:

1. Build the client (Render/VPS: `cd client && npm install && npm run build`; the Dockerfile does this for you).
2. Start the server: `node server/index.js` (or `docker build -t medresults . && docker run ...`).
3. Attach a persistent disk/volume and set:
   - `HOST=0.0.0.0`
   - `BASE_URL=https://your-domain`
   - `COOKIE_SECURE=true`
   - `TRUST_PROXY=true` (if behind a proxy/HTTPS terminator)
   - `DATA_DIR=<disk>/data`
   - `UPLOAD_DIR=<disk>/uploads`
   - `JWT_SECRET`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and SMTP settings
4. On first run the admin account is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Tech

- Node.js + Express
- SQLite via the built-in `node:sqlite` module (single file at `data/medresults.db`)
- React (Vite) frontend, built into `client/dist` and served by Express
- Nodemailer for email alerts
