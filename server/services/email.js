const nodemailer = require('nodemailer');

function isConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transporter = null;
function getTransporter() {
  if (!isConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

async function sendResultReadyEmail({ to, patientName, testName, loginUrl }) {
  const t = getTransporter();
  if (!t) {
    console.log(`[medresults] Email not configured; skipping alert to ${to} for "${testName}"`);
    return { sent: false, reason: 'not_configured' };
  }
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: 'Your test result is ready - MedResults',
      text: [
        `Hello ${patientName},`,
        '',
        `Your test result for "${testName}" is now ready to view.`,
        `Log in to your MedResults portal to see it: ${loginUrl}`,
        '',
        'This is an automated message. Please do not reply.',
      ].join('\n'),
      html: `
        <p>Hello ${escapeHtml(patientName)},</p>
        <p>Your test result for <strong>${escapeHtml(testName)}</strong> is now ready to view.</p>
        <p><a href="${loginUrl}">Log in to your MedResults portal</a> to see it.</p>
        <p style="color:#888;font-size:12px">This is an automated message. Please do not reply.</p>
      `,
    });
    return { sent: true };
  } catch (err) {
    console.error('[medresults] Failed to send result email:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

function escapeHtml(s = '') {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

module.exports = { sendResultReadyEmail, isConfigured };
