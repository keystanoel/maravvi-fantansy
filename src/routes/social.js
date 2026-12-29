// Sign in, or create an account, with Google, Facebook, X, Apple, WhatsApp or Telegram.
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query, tx } = require('../db');
const { setSession } = require('../auth');
const { PROVIDERS, WHATSAPP, SCOPES, SignInError, googlePerson, find, isOn, enabled } = require('../providers');

const r = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const APP = 'com.maravvi.fantasy://signed-in';       // opens the Android app
const secure = process.env.NODE_ENV === 'production';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
const random = () => crypto.randomBytes(32).toString('base64url');
const emailOk = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const site = (req) => (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

/* ---------- Sign-ins under way ---------- */
// Kept in the database, so a deploy does not break them. Only the hash of the secret id is stored.
async function open(kind, data, minutes) {
  const id = random();
  await query('DELETE FROM sign_ins WHERE expires_at < NOW()');
  await query("INSERT INTO sign_ins (id, kind, data, expires_at) VALUES ($1,$2,$3, NOW() + $4 * INTERVAL '1 minute')", [sha(id), kind, data, minutes]);
  return id;
}
const look = async (kind, id) => ((await query('SELECT data FROM sign_ins WHERE id=$1 AND kind=$2 AND expires_at > NOW()', [sha(id || ''), kind])).rows[0] || {}).data;
const take = async (kind, id) => ((await query('DELETE FROM sign_ins WHERE id=$1 AND kind=$2 AND expires_at > NOW() RETURNING data', [sha(id || ''), kind])).rows[0] || {}).data;
/** Counts a guess at a code or password. After 5 the sign-in is over. */
async function guess(kind, id) {
  const d = (await query("UPDATE sign_ins SET tries=tries+1 WHERE id=$1 AND kind=$2 AND expires_at > NOW() AND tries < 5 RETURNING data", [sha(id || ''), kind])).rows[0];
  if (!d) throw new SignInError('This sign-in has expired. Start again.', 410);
  return d.data;
}

/* ---------- Finding or creating the account ---------- */
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, is_admin: u.is_admin });
const byEmail = async (e) => (await query('SELECT * FROM users WHERE lower(email)=lower($1)', [e])).rows[0];
const link = (db, who, userId) => db.query('INSERT INTO user_identities (provider, subject, user_id) VALUES ($1,$2,$3) ON CONFLICT (provider, subject) DO NOTHING', [who.provider, who.subject, userId]);

async function create(who) {
  if ((await query('SELECT 1 FROM retired_emails WHERE email=lower($1)', [who.email])).rowCount) throw new SignInError('This email has already been used for an account and cannot be registered again.', 409);
  // No password yet: a random unusable one. "Forgot password" lets them add one later.
  const hash = await bcrypt.hash(random(), 10);
  return tx(async (db) => {
    const first = (await db.query('SELECT COUNT(*)::int n FROM users')).rows[0].n === 0;   // the very first account becomes the admin
    const u = (await db.query('INSERT INTO users (email, password_hash, name, phone, is_admin, email_verified) VALUES (lower($1),$2,$3,$4,$5,$6) RETURNING *',
      [who.email, hash, who.name.slice(0, 80), who.phone || null, first, !!who.emailVerified])).rows[0];
    await link(db, who, u.id);
    return u;
  });
}

/**
 * who: { provider, subject, name, email, emailVerified, phone }.
 * Gives { user, created }, or { need } when the person must first type something:
 * 'details' (name and email), or 'password' (to connect an account that has this email already).
 */
async function settle(who) {
  who = { ...who, name: String(who.name || '').trim(), email: emailOk(who.email) ? who.email.toLowerCase() : '' };
  const known = (await query('SELECT u.* FROM user_identities i JOIN users u ON u.id=i.user_id WHERE i.provider=$1 AND i.subject=$2', [who.provider, who.subject])).rows[0];
  if (known) return { user: known };
  const same = who.email && await byEmail(who.email);
  if (same) {
    // Without a password only when both sides proved the address. Otherwise someone could wait on another person's email.
    if (!who.emailVerified || !same.email_verified) return { need: 'password', who };
    await link({ query }, who, same.id);
    return { user: same };
  }
  if (!who.email || !who.name) return { need: 'details', who };
  return { user: await create(who), created: true };
}

const ask = (need, who) => ({ need, provider: who.provider, service: find(who.provider).name, name: who.name, email: who.email });
const PENDING = 'mf_pending';
/** Answers the page or the app with the result. The app keeps `pending` itself; the website has it in a cookie. */
async function answer(res, out) {
  if (out.user) { setSession(res, out.user); res.clearCookie(PENDING, { path: '/api/auth' }); return res.json({ user: publicUser(out.user), created: !!out.created }); }
  const pending = await open('pending', { need: out.need, who: out.who }, 20);
  res.cookie(PENDING, pending, { httpOnly: true, sameSite: 'lax', secure, path: '/api/auth', maxAge: 20 * 60000 });
  res.json({ pending, ...ask(out.need, out.who) });
}

r.get('/config', (req, res) => res.json({ googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim() || null, services: enabled() }));

/* ---------- 1. To the service's page and back ---------- */
const STATE = 'mf_signin';
// Apple comes back with a cross-site POST, which only carries SameSite=None cookies
const stateCookie = { httpOnly: true, secure, sameSite: secure ? 'none' : 'lax', path: '/api/auth/social' };

r.get('/social/:provider/start', wrap(async (req, res) => {
  const id = req.params.provider, p = Object.hasOwn(PROVIDERS, id) && PROVIDERS[id];
  if (!p || !isOn(id)) return res.redirect('/#/login/off');
  // The app proves with this that it is the one that started the sign-in (as in PKCE)
  const app = /^[\w-]{43}$/.test(req.query.app || '') ? req.query.app : null;
  const redirect = `${site(req)}/api/auth/social/${id}/callback`, verifier = random(), nonce = random();
  const state = await open('state', { provider: id, redirect, verifier, nonce, app }, 15);
  res.cookie(STATE, state, { ...stateCookie, maxAge: 15 * 60000 });
  const q = { ...p.extra(), redirect_uri: redirect, response_type: 'code', scope: SCOPES[id], state };
  if (p.nonce) q.nonce = nonce;
  if (p.pkce) Object.assign(q, { code_challenge: sha(verifier), code_challenge_method: 'S256' });
  // URLSearchParams writes spaces as +, which Apple shows as they are
  res.redirect(`${p.url}?${new URLSearchParams(q).toString().replace(/\+/g, '%20')}`);
}));

const callback = wrap(async (req, res) => {
  const b = { ...req.query, ...(req.body || {}) }, mine = req.cookies[STATE];
  res.clearCookie(STATE, stateCookie);
  const d = typeof b.state === 'string' && b.state === mine ? await take('state', b.state) : null;
  const fail = (why) => res.redirect(303, d && d.app ? `${APP}?error=${why}` : `/#/login/${why}`);
  if (!d || d.provider !== req.params.provider) return fail('expired');
  if (!b.code || typeof b.code !== 'string') return fail('cancelled');
  let out;
  try {
    const who = await PROVIDERS[d.provider].person({ code: b.code, user: b.user, redirect: d.redirect, verifier: d.verifier, nonce: d.nonce });
    if (!who.subject) throw new Error('No user ID');
    out = await settle({ ...who, subject: String(who.subject), provider: d.provider });
  } catch (e) {
    if (e instanceof SignInError) return fail('retired');
    console.error(`[sign-in] ${d.provider}: ${e.message}`);
    return fail('failed');
  }
  if (d.app) return res.redirect(303, `${APP}?ticket=${await open('ticket', { app: d.app, need: out.need, who: out.who, created: out.created, uid: out.user && out.user.id }, 5)}`);
  if (out.user) { setSession(res, out.user); return res.redirect(303, `/#/signed-in${out.created ? '/new' : ''}`); }
  res.cookie(PENDING, await open('pending', { need: out.need, who: out.who }, 20), { httpOnly: true, sameSite: 'lax', secure, path: '/api/auth', maxAge: 20 * 60000 });
  res.redirect(303, '/#/finish');
});
r.get('/social/:provider/callback', callback);
r.post('/social/:provider/callback', express.urlencoded({ extended: false }), callback);

/** The app swaps the ticket it got back for a session. */
r.post('/social/ticket', wrap(async (req, res) => {
  const { ticket, verifier } = req.body || {};
  const d = await take('ticket', ticket);
  if (!d || sha(verifier || '') !== d.app) throw new SignInError('This sign-in has expired. Start again.', 410);
  const user = d.uid && (await query('SELECT * FROM users WHERE id=$1', [d.uid])).rows[0];
  if (d.uid && !user) throw new SignInError('This sign-in has expired. Start again.', 410);
  await answer(res, user ? { user, created: d.created } : d);
}));

/* ---------- 2. What is still missing: an email, or the password of the existing account ---------- */
const pendingId = (req) => (req.body && req.body.pending) || req.cookies[PENDING];
r.get('/social/pending', wrap(async (req, res) => {
  const d = await look('pending', pendingId(req));
  if (!d) throw new SignInError('This sign-in has expired. Start again.', 410);
  res.json(ask(d.need, d.who));
}));
r.post('/social/finish', wrap(async (req, res) => {
  const id = pendingId(req), { name, email, password } = req.body || {};
  const d = await look('pending', id);
  if (!d) throw new SignInError('This sign-in has expired. Start again.', 410);
  if (d.need === 'password') {
    await guess('pending', id);
    const u = await byEmail(d.who.email);
    if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) throw new SignInError('Wrong password.', 401);
    if (!(await take('pending', id))) throw new SignInError('This sign-in has expired. Start again.', 410);
    await link({ query }, d.who, u.id);
    if (d.who.emailVerified) await query('UPDATE users SET email_verified=TRUE WHERE id=$1', [u.id]);
    return answer(res, { user: u });
  }
  const who = { ...d.who, name: String(name || d.who.name || '').trim() };
  if (!who.name) throw new SignInError('Enter your name.');
  // An address the service confirmed stays as it is; only a missing one is typed
  if (!who.email) { if (!emailOk((email || '').trim())) throw new SignInError('Enter a valid email address.'); who.email = email.trim(); who.emailVerified = false; }
  const out = await settle(who);
  await take('pending', id);
  await answer(res, out);
}));

/* ---------- Google inside the Android app (Android's own account chooser) ---------- */
r.post('/google', wrap(async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) throw new SignInError('Google sign-in is not set up yet.');
  let who;
  try { who = await googlePerson((req.body || {}).credential); } catch { throw new SignInError('Google sign-in could not be verified. Try again.', 401); }
  if (!who.email || !who.emailVerified) throw new SignInError('Your Google email is not verified.', 401);
  const out = await settle({ ...who, provider: 'google' });
  // App version 2.0.0 cannot ask for more
  if (out.need && !req.body.steps) throw new SignInError('An account with this email already exists. Log in with your password.', 409);
  await answer(res, out);
}));

/* ---------- WhatsApp ---------- */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
r.post('/whatsapp/start', wrap(async (req, res) => {
  if (!isOn('whatsapp')) throw new SignInError('WhatsApp sign-in is not set up yet.');
  const ref = Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  res.json({ id: await open('whatsapp', { ref }, 15), link: WHATSAPP.link(`Hi Maravvi Fantasy, please send me my sign-in code. (${ref})`) });
}));
r.post('/whatsapp/verify', wrap(async (req, res) => {
  const { id, code } = req.body || {};
  const d = await look('whatsapp', id);
  if (d && !d.code) throw new SignInError('Send the message in WhatsApp first. We answer it with your code.');
  const { code: want, who } = await guess('whatsapp', id);
  if (sha(`${d.ref}${String(code || '').replace(/\D/g, '')}`) !== want) throw new SignInError('That code is not right. Check the newest message from us.', 401);
  if (!(await take('whatsapp', id))) throw new SignInError('This sign-in has expired. Start again.', 410);
  await answer(res, await settle(who));
}));

/** Messages from WhatsApp. Mounted before the JSON parser, because the signature is over the raw text. */
const webhook = express.Router();
webhook.get('/', (req, res) => {
  const q = req.query, t = WHATSAPP.verifyToken();
  if (t && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === t) return res.type('text').send(String(q['hub.challenge'] || ''));
  res.sendStatus(403);
});
webhook.post('/', express.raw({ type: () => true, limit: '3mb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !WHATSAPP.signed(req.body, req.get('X-Hub-Signature-256'))) return res.sendStatus(401);
  res.sendStatus(200);                               // at once, or WhatsApp sends it again
  try {
    const { entry = [] } = JSON.parse(req.body);
    for (const c of entry.flatMap((e) => e.changes || [])) if (c.field === 'messages') for (const m of c.value.messages || []) await received(m, c.value.contacts || []);
  } catch (e) { console.error(`[sign-in] whatsapp: ${e.message}`); }
}));
async function received(m, contacts) {
  const ref = m.type === 'text' && (/\(([A-Z2-9]{8})\)/.exec(m.text.body) || [])[1];
  if (!ref) return;
  const c = contacts.find((x) => (m.from_user_id ? x.user_id === m.from_user_id : x.wa_id === m.from)) || {};
  const phone = m.from, userId = m.from_user_id || c.user_id;
  // The WhatsApp user ID changes with the phone number, so a number that is given to someone else does not open the old account
  const who = { provider: 'whatsapp', subject: userId || phone, name: (c.profile || {}).name || '', phone: phone ? `+${phone}` : null };
  const code = String(crypto.randomInt(1e6)).padStart(6, '0');
  // One code per sign-in: WhatsApp may deliver a message twice
  const n = await query("UPDATE sign_ins SET data = data || $2::jsonb WHERE kind='whatsapp' AND data->>'ref'=$1 AND NOT data ? 'code' AND expires_at > NOW()", [ref, JSON.stringify({ code: sha(ref + code), who })]);
  if (n.rowCount) await WHATSAPP.reply({ phone, userId }, `${code} is your Maravvi Fantasy sign-in code. Type it on the page where you started.\n\nDo not give this code to anyone. If you did not ask to sign in, ignore this message.`);
}

module.exports = { router: r, webhook };
