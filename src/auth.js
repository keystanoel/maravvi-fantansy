const jwt = require('jsonwebtoken');
const { query } = require('./db');

const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('WARNING: JWT_SECRET is not set. Set it in Railway variables.');
}
const COOKIE = 'mf_session';
const ADMIN_COOKIE = 'mf_admin';          // separate admin session, only from the admin login
const ADMIN_HOURS = Number(process.env.ADMIN_SESSION_HOURS || 12);

function setSession(res, user) {
  const token = jwt.sign({ uid: user.id }, SECRET, { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 24 * 3600 * 1000,
  });
}

function setAdminSession(res, user) {
  const token = jwt.sign({ uid: user.id, adm: true }, SECRET, { expiresIn: `${ADMIN_HOURS}h` });
  res.cookie(ADMIN_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: ADMIN_HOURS * 3600 * 1000 });
}
function clearAdminSession(res) { res.clearCookie(ADMIN_COOKIE); }

function clearSession(res) { res.clearCookie(COOKIE); res.clearCookie(ADMIN_COOKIE); }

async function loadUser(req, _res, next) {
  const token = req.cookies[COOKIE];
  if (token) {
    try {
      const { uid } = jwt.verify(token, SECRET);
      const { rows } = await query('SELECT id, email, name, phone, is_admin FROM users WHERE id=$1', [uid]);
      req.user = rows[0] || null;
    } catch { req.user = null; }
  }
  // Admin session: valid admin token for the same account that is still an admin
  req.adminSession = false;
  const at = req.cookies[ADMIN_COOKIE];
  if (at && req.user && req.user.is_admin) {
    try { const t = jwt.verify(at, SECRET); req.adminSession = !!(t.adm && t.uid === req.user.id); } catch { /* expired */ }
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only.' });
  if (!req.adminSession) return res.status(401).json({ error: 'Admin login required.', adminLogin: true });
  next();
}

module.exports = { setSession, setAdminSession, clearAdminSession, clearSession, loadUser, requireUser, requireAdmin };
