// Sends email through SMTP when SMTP_HOST is set; otherwise prints the message to the logs.
const nodemailer = require('nodemailer');

let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

async function sendMail({ to, subject, text, html }) {
  if (!transport) {
    console.log(`[mail disabled] To: ${to}\nSubject: ${subject}\n${text}`);
    return { logged: true };
  }
  return transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text, html });
}

module.exports = { sendMail, mailEnabled: () => !!transport };
