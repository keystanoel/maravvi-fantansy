const jwt = require('jsonwebtoken');
const { query } = require('./db');

const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('WARNING: JWT_SECRET is not set. Set it in Railway variables.');
}
const COOKIE = 'mf_session';
const ADMIN_COOKIE = 'mf_admin';          // separate admin session, only from the admin login
const ADMIN_HOURS = Number(process.env.ADMIN_SESSION_HOURS || 12);

// Sessions end after IDLE_MINUTES without activity. The app sends "X-Active: 1" only while the person
// is actually using it, so background refreshes (live scores, version checks) don't keep a session alive.
const IDLE_MIN = Number(process.env.IDLE_MINUTES || 10);
const IDLE_MS = IDLE_MIN * 60000;
const SLIDE_MS = Math.min(30000, IDLE_MS / 4);
const secure = process.env.NODE_ENV === 'production';

function issue(res, name, payload, maxHours, sameSite) {
  const token = jwt.sign({ ...payload, la: Date.now() }, SECRET, { expiresIn: `${maxHours}h` });
  res.cookie(name, token, { httpOnly: true, sameSite, secure, maxAge: maxHours * 3600 * 1000 });
}
function setSession(res, user) { issue(res, COOKIE, { uid: user.id }, 30 * 24, 'lax'); }
function setAdminSession(res, user) { issue(res, ADMIN_COOKIE, { uid: user.id, adm: true }, ADMIN_HOURS, 'strict'); }
function clearAdminSession(res) { res.clearCookie(ADMIN_COOKIE); }
function clearSession(res) { res.clearCookie(COOKIE); res.clearCookie(ADMIN_COOKIE); }

// Returns the token payload if valid and not idle for too long
function readToken(raw) {
  if (!raw) return null;
  try { const t = jwt.verify(raw, SECRET); return t.la && Date.now() - t.la <= IDLE_MS ? t : 'idle'; } catch { return null; }
}

async function loadUser(req, res, next) {
  req.user = null; req.adminSession = false; req.sessionEnded = false;
  const active = req.get('X-Active') === '1';
  const t = readToken(req.cookies[COOKIE]);
  if (t === 'idle') { clearSession(res); req.sessionEnded = true; return next(); }
  if (t) {
    const { rows } = await query('SELECT id, email, name, phone, is_admin FROM users WHERE id=$1', [t.uid]);
    req.user = rows[0] || null;
    // Slide the session forward on real activity (at most every 30s)
    if (req.user && active && Date.now() - t.la > SLIDE_MS) setSession(res, req.user);
  }
  // Admin session: valid, not idle, same account, still an admin
  const a = readToken(req.cookies[ADMIN_COOKIE]);
  if (a === 'idle') clearAdminSession(res);
  else if (a && req.user && req.user.is_admin && a.adm && a.uid === req.user.id) {
    req.adminSession = true;
    if (active && Date.now() - a.la > SLIDE_MS) setAdminSession(res, req.user);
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

module.exports = { IDLE_MIN, setSession, setAdminSession, clearAdminSession, clearSession, loadUser, requireUser, requireAdmin };
