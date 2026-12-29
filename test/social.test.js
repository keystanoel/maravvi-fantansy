// Runs the real server against DATABASE_URL (use an empty test database) with stand-ins for the sign-in services.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const PORT = process.env.TEST_PORT || 3977, BASE = `http://localhost:${PORT}`;
if (!/test/.test(process.env.DATABASE_URL || '')) throw new Error('Set DATABASE_URL to a database with "test" in its name: this test empties the users table.');
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
Object.assign(process.env, {
  PORT, APP_URL: BASE, JWT_SECRET: 'test', SEED_SAMPLE: 'false', GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-s', FACEBOOK_APP_ID: 'f-id', FACEBOOK_APP_SECRET: 'f-s', X_CLIENT_ID: 'x-id', X_CLIENT_SECRET: 'x-s',
  APPLE_SERVICE_ID: 'a-id', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_PRIVATE_KEY: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n'), TELEGRAM_CLIENT_ID: '123', TELEGRAM_CLIENT_SECRET: 't-s',
  WHATSAPP_NUMBER: '+265 999 000 111', WHATSAPP_PHONE_ID: '55', WHATSAPP_TOKEN: 'w-t', WHATSAPP_APP_SECRET: 'w-s', WHATSAPP_VERIFY_TOKEN: 'word',
});

/* Stand-ins. `person` is who signs in at the service; `asked` is what our server last sent to the token address. */
let person = {}, asked = {}, challenge = '', sent = [];
const real = globalThis.fetch;
const idToken = (iss, aud, extra) => jwt.sign({ sub: person.id, name: person.name, email: person.email, ...extra }, rsa.privateKey, { algorithm: 'RS256', keyid: 'k1', issuer: iss, audience: aud, expiresIn: '5m' });
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url); if (u.host === `localhost:${PORT}`) return real(url, opts);
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const at = u.host + u.pathname;
  if (opts.body instanceof URLSearchParams) {
    asked = Object.fromEntries(opts.body);
    if (asked.code !== 'good') return json({ error: 'invalid_grant' }, 400);
    if (asked.code_verifier) assert.equal(crypto.createHash('sha256').update(asked.code_verifier).digest('base64url'), challenge);
  }
  if (at.endsWith('/certs') || at.endsWith('/keys') || at.endsWith('/jwks.json')) return json({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
  if (at === 'oauth2.googleapis.com/token') return json({ id_token: idToken('https://accounts.google.com', 'g-id', { email_verified: true, nonce: person.nonce }) });
  if (at === 'appleid.apple.com/auth/token') { jwt.verify(asked.client_secret, ec.publicKey, { algorithms: ['ES256'], audience: 'https://appleid.apple.com', issuer: 'TEAM', subject: 'a-id' }); return json({ id_token: idToken('https://appleid.apple.com', 'a-id', { email_verified: 'true', nonce: person.nonce }) }); }
  if (at === 'oauth.telegram.org/token') { assert.equal(opts.headers.Authorization, `Basic ${Buffer.from('123:t-s').toString('base64')}`); return json({ id_token: idToken('https://oauth.telegram.org', person.aud || '123') }); }
  if (at.endsWith('/oauth/access_token') || at === 'api.x.com/2/oauth2/token') return json({ access_token: 'tok' });
  if (at.endsWith('/me') && u.host === 'graph.facebook.com') return json({ id: person.id, name: person.name, email: person.email });
  if (at === 'api.x.com/2/users/me') return json({ data: { id: person.id, name: person.name, confirmed_email: person.email } });
  if (at === 'graph.facebook.com/v26.0/55/messages') { sent.push(JSON.parse(opts.body)); return json({ messages: [{}] }); }
  throw new Error(`Unexpected call: ${url}`);
};

/* A browser: keeps cookies, does not follow redirects */
function browser() {
  const jar = {};
  const go = async (path, { body, form, headers } = {}) => {
    const res = await real(path.startsWith('http') ? path : BASE + path, {
      method: body || form ? 'POST' : 'GET', redirect: 'manual', body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* page */ }
    return { status: res.status, to: res.headers.get('location'), data, text };
  };
  return { go, jar, me: async () => (await go('/api/auth/me')).data.user };
}
async function signIn(b, service, who, { app = '', code = 'good', user } = {}) {
  const u = new URL((await b.go(`/api/auth/social/${service}/start${app && `?app=${app}`}`)).to), q = Object.fromEntries(u.searchParams);
  assert.equal(q.redirect_uri, `${BASE}/api/auth/social/${service}/callback`);
  person = { ...who, nonce: q.nonce }; challenge = q.code_challenge;
  const back = { state: q.state, ...(code ? { code } : { error: 'denied' }), ...(user ? { user } : {}) };
  return q.response_mode === 'form_post' ? b.go(`/api/auth/social/${service}/callback`, { form: back }) : b.go(`/api/auth/social/${service}/callback?${new URLSearchParams(back)}`);
}
const webhook = (msg, contacts, secret = 'w-s') => {
  const raw = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { contacts, messages: [msg] } }] }] });
  return real(`${BASE}/api/auth/whatsapp/webhook`, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}` } });
};
const db = require('../src/db');

before(async () => {
  require('../src/server');
  for (let i = 0; i < 100; i++) { try { await real(`${BASE}/healthz`); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
  await db.query('TRUNCATE users, retired_emails, sign_ins RESTART IDENTITY CASCADE');
  await browser().go('/api/auth/register', { body: { name: 'Admin', email: 'admin@t.mw', password: 'password1' } });
});

test('all services are offered once set up', async () => {
  assert.deepEqual((await browser().go('/api/auth/config')).data.services, ['google', 'facebook', 'x', 'apple', 'whatsapp', 'telegram']);
});

for (const [service, email] of [['google', 'g@t.mw'], ['facebook', 'f@t.mw'], ['x', 'x@t.mw']]) {
  test(`${service}: creates an account, then signs in to the same one`, async () => {
    const who = { id: `${service}-1`, name: 'Chikondi Banda', email };
    const a = browser(); assert.equal((await signIn(a, service, who)).to, '/#/signed-in/new');
    const me = await a.me(); assert.equal(me.email, email); assert.equal(me.is_admin, false);
    const b = browser(); assert.equal((await signIn(b, service, { ...who, email: 'changed@t.mw' })).to, '/#/signed-in');
    assert.equal((await b.me()).id, me.id);
  });
}

test('apple: takes the name from the first visit, and asks for it if it is missing', async () => {
  const a = browser(); assert.equal((await signIn(a, 'apple', { id: 'a1', email: 'a1@privaterelay.appleid.com' }, { user: JSON.stringify({ name: { firstName: 'Tadala', lastName: 'Phiri' } }) })).to, '/#/signed-in/new');
  assert.equal((await a.me()).name, 'Tadala Phiri');
  const b = browser(); assert.equal((await signIn(b, 'apple', { id: 'a2', email: 'a2@privaterelay.appleid.com' })).to, '/#/finish');
  const p = (await b.go('/api/auth/social/pending')).data; assert.equal(p.need, 'details'); assert.equal(p.email, 'a2@privaterelay.appleid.com');
  // The address Apple confirmed cannot be swapped for another
  await b.go('/api/auth/social/finish', { body: { name: 'Mphatso', email: 'admin@t.mw' } });
  assert.equal((await b.me()).email, 'a2@privaterelay.appleid.com');
});

test('telegram: asks for an email, and an email that is taken needs its password', async () => {
  const a = browser(); assert.equal((await signIn(a, 'telegram', { id: 't1', name: 'Limbani' })).to, '/#/finish');
  assert.equal((await a.go('/api/auth/social/finish', { body: { name: 'Limbani', email: 'nonsense' } })).status, 400);
  const next = (await a.go('/api/auth/social/finish', { body: { name: 'Limbani', email: 'ADMIN@t.mw' } })).data;
  assert.equal(next.need, 'password'); assert.equal(await a.me(), null);
  assert.equal((await a.go('/api/auth/social/finish', { body: { password: 'wrong' } })).status, 401);
  assert.equal((await a.go('/api/auth/social/finish', { body: { password: 'password1' } })).data.user.email, 'admin@t.mw');
  const b = browser(); assert.equal((await signIn(b, 'telegram', { id: 't1', name: 'Limbani' })).to, '/#/signed-in');
  assert.equal((await b.me()).email, 'admin@t.mw');
});

test('telegram: a token for another bot is refused', async () => {
  assert.equal((await signIn(browser(), 'telegram', { id: 't9', name: 'No', aud: '999' })).to, '/#/login/failed');
});

test('five wrong passwords end the sign-in', async () => {
  const a = browser(); await signIn(a, 'facebook', { id: 'f9', name: 'Guess', email: 'admin@t.mw' });
  for (let i = 0; i < 5; i++) assert.equal((await a.go('/api/auth/social/finish', { body: { password: 'nope' } })).status, 401);
  assert.equal((await a.go('/api/auth/social/finish', { body: { password: 'password1' } })).status, 410);
  assert.equal(await a.me(), null);
});

test('an account made earlier with someone else\'s email is not opened, and a reset link shuts its maker out', async () => {
  // The attacker connects Telegram to an account with the victim's address
  const bad = browser(); await signIn(bad, 'telegram', { id: 'attacker', name: 'A' });
  await bad.go('/api/auth/social/finish', { body: { name: 'A', email: 'victim@t.mw' } });
  const v = browser(); assert.equal((await signIn(v, 'google', { id: 'victim', name: 'V', email: 'victim@t.mw' })).to, '/#/finish');
  assert.equal((await v.go('/api/auth/social/pending')).data.need, 'password');
  await v.go('/api/auth/forgot', { body: { email: 'victim@t.mw' } });
  const token = (await db.query("SELECT reset_token t FROM users WHERE email='victim@t.mw'")).rows[0].t;
  await v.go('/api/auth/reset', { body: { token, password: 'mine-now-1' } });
  // Now both sides proved the address: Google opens it, Telegram no longer does
  assert.equal((await signIn(v, 'google', { id: 'victim', name: 'V', email: 'victim@t.mw' })).to, '/#/signed-in');
  assert.equal((await signIn(browser(), 'telegram', { id: 'attacker', name: 'A' })).to, '/#/finish');
});

test('a callback needs the browser that started, once, with a good code', async () => {
  const a = browser(), q = new URL((await a.go('/api/auth/social/x/start')).to).searchParams, back = `/api/auth/social/x/callback?code=good&state=${q.get('state')}`;
  assert.equal((await browser().go(back)).to, '/#/login/expired');
  person = { id: 'x-1', name: 'C', email: 'x@t.mw' }; challenge = q.get('code_challenge');
  assert.equal((await a.go(back)).to, '/#/signed-in');
  assert.equal((await a.go(back)).to, '/#/login/expired');
  assert.equal((await signIn(browser(), 'x', { id: 'x-1' }, { code: 'bad' })).to, '/#/login/failed');
  assert.equal((await signIn(browser(), 'x', { id: 'x-1' }, { code: '' })).to, '/#/login/cancelled');
  assert.equal((await browser().go('/api/auth/social/constructor/start')).to, '/#/login/off');
});

test('a deleted account\'s email cannot come back through a service', async () => {
  await db.query("INSERT INTO retired_emails (email) VALUES ('gone@t.mw')");
  assert.equal((await signIn(browser(), 'google', { id: 'gone', name: 'G', email: 'gone@t.mw' })).to, '/#/login/retired');
});

test('the app gets a ticket that only it can use, once', async () => {
  const verifier = crypto.randomBytes(32).toString('base64url'), app = crypto.createHash('sha256').update(verifier).digest('base64url');
  const get = async () => new URL((await signIn(browser(), 'facebook', { id: 'facebook-1', name: 'C', email: 'f@t.mw' }, { app })).to);
  const u = await get(); assert.equal(u.protocol, 'com.maravvi.fantasy:'); assert.equal(u.host, 'signed-in');
  const phone = browser();
  assert.equal((await phone.go('/api/auth/social/ticket', { body: { ticket: u.searchParams.get('ticket'), verifier: 'x'.repeat(43) } })).status, 410);
  const ticket = (await get()).searchParams.get('ticket');
  assert.equal((await phone.go('/api/auth/social/ticket', { body: { ticket, verifier } })).data.user.email, 'f@t.mw');
  assert.equal((await phone.me()).email, 'f@t.mw');
  assert.equal((await phone.go('/api/auth/social/ticket', { body: { ticket, verifier } })).status, 410);
  const n = new URL((await signIn(browser(), 'telegram', { id: 'app-new', name: 'New' }, { app })).to).searchParams.get('ticket');
  const p = (await browser().go('/api/auth/social/ticket', { body: { ticket: n, verifier } })).data;
  assert.equal(p.need, 'details');
  assert.equal((await browser().go('/api/auth/social/finish', { body: { pending: p.pending, name: 'New', email: 'appnew@t.mw' } })).data.user.email, 'appnew@t.mw');
});

test('google in the app: the old version is told to use a password, the new one can go on', async () => {
  const credential = () => { person = { id: 'g-app', name: 'Ad', email: 'admin@t.mw' }; return idToken('https://accounts.google.com', 'g-id', { email_verified: true }); };
  assert.equal((await browser().go('/api/auth/google', { body: { credential: credential() } })).status, 409);
  assert.equal((await browser().go('/api/auth/google', { body: { credential: credential(), steps: true } })).data.need, 'password');
  assert.equal((await browser().go('/api/auth/google', { body: { credential: 'junk' } })).status, 401);
});

test('whatsapp: a message brings a code, and the code signs in', async () => {
  const a = browser(), w = (await a.go('/api/auth/whatsapp/start', { body: {} })).data;
  const link = new URL(w.link); assert.equal(link.pathname, '/265999000111');
  const verify = (code) => a.go('/api/auth/whatsapp/verify', { body: { id: w.id, code } });
  assert.equal((await verify('123456')).status, 400);          // nothing sent yet
  const msg = { from_user_id: 'MW.1', id: 'm', type: 'text', text: { body: link.searchParams.get('text') } }, contacts = [{ profile: { name: 'Yamikani' }, user_id: 'MW.1' }];
  assert.equal((await webhook(msg, contacts, 'forged')).status, 401); assert.equal(sent.length, 0);
  await webhook(msg, contacts); await webhook(msg, contacts); await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(sent.length, 1); assert.equal(sent[0].recipient, 'MW.1');
  const code = sent[0].text.body.slice(0, 6);
  assert.equal((await verify(code === '000000' ? '000001' : '000000')).status, 401);
  assert.equal((await verify(code)).data.need, 'details');
  assert.equal((await a.go('/api/auth/social/finish', { body: { name: 'Yamikani', email: 'yami@t.mw' } })).data.created, true);
  assert.equal((await verify(code)).status, 410);
});

test('whatsapp: Meta can confirm the webhook only with the right word', async () => {
  const q = (t) => browser().go(`/api/auth/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`);
  assert.equal((await q('word')).text, '42'); assert.equal((await q('other')).status, 403);
});
