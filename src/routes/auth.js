const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { setSession, setAdminSession, clearAdminSession, clearSession } = require('../auth');
const { sendMail } = require('../mailer');

const r = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const emailOk = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

r.post('/register', wrap(async (req, res) => {
  const { name, email, password, phone } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'Enter your name.' });
  if (!emailOk(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const exists = await query('SELECT 1 FROM users WHERE lower(email)=lower($1)', [email.trim()]);
  if (exists.rowCount) return res.status(409).json({ error: 'An account with this email already exists. Log in instead, or use "Forgot password".' });
  const retired = await query('SELECT 1 FROM retired_emails WHERE email=lower($1)', [email.trim()]);
  if (retired.rowCount) return res.status(409).json({ error: 'This email has already been used for an account and cannot be registered again.' });
  const hash = await bcrypt.hash(password, 10);
  // The very first account becomes the admin
  const first = (await query('SELECT COUNT(*)::int n FROM users')).rows[0].n === 0;
  const { rows } = await query(
    'INSERT INTO users (email, password_hash, name, phone, is_admin) VALUES (lower($1),$2,$3,$4,$5) RETURNING id, email, name, is_admin',
    [email.trim(), hash, name.trim(), phone || null, first]);
  setSession(res, rows[0]);
  res.json({ user: rows[0] });
}));

r.post('/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await query('SELECT * FROM users WHERE lower(email)=lower($1)', [email || '']);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) {
    return res.status(401).json({ error: 'Wrong email or password.' });
  }
  setSession(res, u);
  res.json({ user: { id: u.id, email: u.email, name: u.name, is_admin: u.is_admin } });
}));

/* ---------- Admin login (separate from manager login) ---------- */
const fails = new Map(); // key -> { n, until }
const LIMIT = 5, LOCK_MIN = 15;
r.post('/admin/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const key = `${req.ip}|${String(email || '').toLowerCase()}`;
  const f = fails.get(key);
  if (f && f.until > Date.now()) return res.status(429).json({ error: `Too many attempts. Try again in ${Math.ceil((f.until - Date.now()) / 60000)} minutes.` });
  const u = (await query('SELECT * FROM users WHERE lower(email)=lower($1)', [email || ''])).rows[0];
  const ok = u && u.is_admin && (await bcrypt.compare(password || '', u.password_hash));
  if (!ok) {
    const n = (f && !(f.until && f.until <= Date.now()) ? f.n : 0) + 1;
    fails.set(key, { n, until: n >= LIMIT ? Date.now() + LOCK_MIN * 60000 : 0 });
    return res.status(401).json({ error: 'Wrong admin email or password.' });
  }
  fails.delete(key);
  setSession(res, u);       // also signed in as this manager
  setAdminSession(res, u);
  res.json({ user: { id: u.id, email: u.email, name: u.name, is_admin: u.is_admin }, adminSession: true });
}));
r.post('/admin/logout', (req, res) => { clearAdminSession(res); res.json({ ok: true }); });

r.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

r.get('/me', (req, res) => res.json({ user: req.user || null, adminSession: !!req.adminSession, sessionEnded: !!req.sessionEnded, idleMinutes: require('../auth').IDLE_MIN }));

r.post('/forgot', wrap(async (req, res) => {
  const { email } = req.body || {};
  const { rows } = await query('SELECT id, name, email FROM users WHERE lower(email)=lower($1)', [email || '']);
  if (rows[0]) {
    const token = crypto.randomBytes(24).toString('hex');
    await query("UPDATE users SET reset_token=$1, reset_expires=NOW() + INTERVAL '1 hour' WHERE id=$2", [token, rows[0].id]);
    const base = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const link = `${base}/#/reset/${token}`;
    await sendMail({
      to: rows[0].email,
      subject: 'Reset your Maravvi Fantasy password',
      text: `Hi ${rows[0].name},\n\nUse this link within one hour to set a new password:\n${link}\n\nIf you didn't ask for this, ignore this email.`,
    });
  }
  // Same answer either way so emails can't be probed
  res.json({ ok: true, message: 'If that email has an account, a reset link is on its way.' });
}));

r.post('/reset', wrap(async (req, res) => {
  const { token, password } = req.body || {};
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const { rows } = await query('SELECT id, email_verified FROM users WHERE reset_token=$1 AND reset_expires > NOW()', [token || '']);
  if (!rows[0]) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  const hash = await bcrypt.hash(password, 10);
  // The link came by email, so the address is theirs. Sign-in services that were connected before anyone proved that may be someone else's.
  if (!rows[0].email_verified) await query('DELETE FROM user_identities WHERE user_id=$1', [rows[0].id]);
  await query('UPDATE users SET password_hash=$1, reset_token=NULL, reset_expires=NULL, email_verified=TRUE WHERE id=$2', [hash, rows[0].id]);
  res.json({ ok: true });
}));

r.put('/profile', wrap(async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  const { name, phone, current_password, new_password } = req.body || {};
  if (name) await query('UPDATE users SET name=$1, phone=$2 WHERE id=$3', [name.trim(), phone || null, req.user.id]);
  if (new_password) {
    if (new_password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    const u = (await query('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (!(await bcrypt.compare(current_password || '', u.password_hash))) return res.status(400).json({ error: 'Current password is wrong.' });
    await query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(new_password, 10), req.user.id]);
  }
  res.json({ ok: true });
}));

module.exports = r;
