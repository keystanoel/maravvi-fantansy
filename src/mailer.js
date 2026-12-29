// Sends email over HTTPS with Resend when RESEND_API_KEY is set, or through SMTP when SMTP_HOST is set;
// otherwise prints the message to the logs. (Railway blocks SMTP below its Pro plan, so use Resend there.)
const nodemailer = require('nodemailer');

const RESEND_KEY = process.env.RESEND_API_KEY || '';
const FROM = process.env.MAIL_FROM || process.env.SMTP_USER || 'Maravvi Fantasy <no-reply@maravvi.com>';

let transport = null;
if (!RESEND_KEY && process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  });
}

/** key: optional; Resend sends a message with the same key only once in 24 hours. Errors carry .limited when the provider's quota is used up. */
async function sendMail({ to, subject, text, html, headers, key }) {
  if (RESEND_KEY) {
    const r = await fetch(process.env.RESEND_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
      body: JSON.stringify({ from: FROM, to: [to], subject, text, html, headers }),
    });
    if (r.ok) return r.json();
    const body = await r.json().catch(() => ({}));
    if (r.status === 409 && key && body.name === 'invalid_idempotent_request') return { duplicate: true }; // already sent
    throw Object.assign(new Error(`Resend ${r.status}: ${body.message || 'request failed'}`), { limited: r.status === 429 });
  }
  if (!transport) {
    console.log(`[mail disabled] To: ${to}\nSubject: ${subject}\n${text}`);
    return { logged: true };
  }
  return transport.sendMail({ from: FROM, to, subject, text, html, headers });
}

const mailProvider = () => (RESEND_KEY ? 'Resend' : transport ? 'SMTP' : null);
module.exports = { sendMail, mailProvider, mailEnabled: () => !!mailProvider() };
