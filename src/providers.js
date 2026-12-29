// The sign-in services. Each one appears on the site and in the app only when its Railway variables are set (see README).
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const env = (k) => (process.env[k] || '').trim();
const META = 'v26.0';               // Facebook Login and WhatsApp use the same Graph API
const SCOPES = { google: 'openid email profile', facebook: 'public_profile,email', apple: 'name email', x: 'users.read tweet.read users.email', telegram: 'openid profile' };

/** An error whose words may be shown to the person. */
class SignInError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

async function call(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new Error(`${new URL(url).host} answered ${res.status}: ${JSON.stringify(body && (body.error || body.errors || body)).slice(0, 300)}`);
  return body;
}
const form = (url, data, headers = {}) => call(url, { method: 'POST', headers, body: new URLSearchParams(data) });
const basic = (id, secret) => ({ Authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64')}` });
const bearer = (t) => ({ headers: { Authorization: `Bearer ${t}` } });

/* ---------- ID tokens (Google, Apple, Telegram) ---------- */
const keys = new Map();
async function signingKey(url, kid) {
  if (!keys.has(url + kid)) for (const k of (await call(url)).keys) keys.set(url + k.kid, crypto.createPublicKey({ key: k, format: 'jwk' }));
  if (!keys.has(url + kid)) throw new Error('Unknown signing key');
  return keys.get(url + kid);
}
async function readIdToken(token, { jwks, issuer, audience, nonce }) {
  const head = jwt.decode(token, { complete: true });
  if (!head) throw new Error('No ID token');
  const p = jwt.verify(token, await signingKey(jwks, head.header.kid), { algorithms: ['RS256', 'ES256'], issuer });
  if (![].concat(p.aud).map(String).includes(audience)) throw new Error('ID token is for another app');
  if (nonce && p.nonce !== nonce) throw new Error('ID token is for another sign-in');
  return p;
}
const yes = (v) => v === true || v === 'true';

/* ---------- Services that sign the person in on their own page ---------- */
// url(): where to send the person. person(): who they are, once they are back with a code.
const PROVIDERS = {
  google: {
    name: 'Google', needs: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    url: 'https://accounts.google.com/o/oauth2/v2/auth', extra: () => ({ client_id: env('GOOGLE_CLIENT_ID'), prompt: 'select_account' }), nonce: true, pkce: true,
    async person({ code, redirect, verifier, nonce }) {
      const t = await form('https://oauth2.googleapis.com/token', { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), code_verifier: verifier });
      return googlePerson(t.id_token, nonce);
    },
  },
  facebook: {
    name: 'Facebook', needs: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    url: `https://www.facebook.com/${META}/dialog/oauth`, extra: () => ({ client_id: env('FACEBOOK_APP_ID') }),
    async person({ code, redirect }) {
      const secret = env('FACEBOOK_APP_SECRET');
      const t = await form(`https://graph.facebook.com/${META}/oauth/access_token`, { client_id: env('FACEBOOK_APP_ID'), client_secret: secret, redirect_uri: redirect, code });
      const proof = crypto.createHmac('sha256', secret).update(t.access_token).digest('hex');
      const p = await call(`https://graph.facebook.com/${META}/me?fields=id,name,email&appsecret_proof=${proof}`, bearer(t.access_token));
      // Facebook does not promise that the person still owns this address, so it never opens an existing account by itself
      return { subject: p.id, name: p.name, email: p.email, emailVerified: false };
    },
  },
  x: {
    name: 'X', needs: ['X_CLIENT_ID', 'X_CLIENT_SECRET'],
    url: 'https://x.com/i/oauth2/authorize', extra: () => ({ client_id: env('X_CLIENT_ID') }), pkce: true,
    async person({ code, redirect, verifier }) {
      const t = await form('https://api.x.com/2/oauth2/token', { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier, client_id: env('X_CLIENT_ID') }, basic(env('X_CLIENT_ID'), env('X_CLIENT_SECRET')));
      const p = (await call('https://api.x.com/2/users/me?user.fields=confirmed_email', bearer(t.access_token))).data;
      return { subject: p.id, name: p.name, email: p.confirmed_email, emailVerified: !!p.confirmed_email };
    },
  },
  apple: {
    name: 'Apple', needs: ['APPLE_SERVICE_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'],
    url: 'https://appleid.apple.com/auth/authorize', extra: () => ({ client_id: env('APPLE_SERVICE_ID'), response_mode: 'form_post' }), nonce: true,
    async person({ code, redirect, nonce, user }) {
      // Railway may keep the line breaks of the key, or show them as \n
      const pem = env('APPLE_PRIVATE_KEY').replace(/\\n/g, '\n');
      const secret = jwt.sign({}, pem, { algorithm: 'ES256', keyid: env('APPLE_KEY_ID'), issuer: env('APPLE_TEAM_ID'), subject: env('APPLE_SERVICE_ID'), audience: 'https://appleid.apple.com', expiresIn: '5m' });
      const t = await form('https://appleid.apple.com/auth/token', { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: env('APPLE_SERVICE_ID'), client_secret: secret });
      const p = await readIdToken(t.id_token, { jwks: 'https://appleid.apple.com/auth/keys', issuer: 'https://appleid.apple.com', audience: env('APPLE_SERVICE_ID'), nonce });
      // Apple gives the name once, the first time, through the browser
      let name = '';
      try { const n = JSON.parse(user).name; name = [n.firstName, n.lastName].filter((x) => typeof x === 'string').join(' '); } catch { /* not the first time */ }
      return { subject: p.sub, name, email: p.email, emailVerified: yes(p.email_verified) };
    },
  },
  telegram: {
    name: 'Telegram', needs: ['TELEGRAM_CLIENT_ID', 'TELEGRAM_CLIENT_SECRET'],
    url: 'https://oauth.telegram.org/auth', extra: () => ({ client_id: env('TELEGRAM_CLIENT_ID') }), pkce: true,
    async person({ code, redirect, verifier }) {
      const id = env('TELEGRAM_CLIENT_ID');
      const t = await form('https://oauth.telegram.org/token', { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: id, code_verifier: verifier }, basic(id, env('TELEGRAM_CLIENT_SECRET')));
      const p = await readIdToken(t.id_token, { jwks: 'https://oauth.telegram.org/.well-known/jwks.json', issuer: 'https://oauth.telegram.org', audience: id });
      return { subject: String(p.sub), name: p.name || p.given_name || p.preferred_username };
    },
  },
};

async function googlePerson(idToken, nonce) {
  const p = await readIdToken(idToken, { jwks: 'https://www.googleapis.com/oauth2/v3/certs', issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env('GOOGLE_CLIENT_ID'), nonce });
  return { subject: p.sub, name: p.name, email: p.email, emailVerified: yes(p.email_verified) };
}

/* ---------- WhatsApp: the person messages us, and we answer with a code ---------- */
const WHATSAPP = {
  name: 'WhatsApp', needs: ['WHATSAPP_NUMBER', 'WHATSAPP_PHONE_ID', 'WHATSAPP_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'],
  link: (text) => `https://wa.me/${env('WHATSAPP_NUMBER').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`,
  verifyToken: () => env('WHATSAPP_VERIFY_TOKEN'),
  signed(raw, header) {
    const want = Buffer.from(`sha256=${crypto.createHmac('sha256', env('WHATSAPP_APP_SECRET')).update(raw).digest('hex')}`), got = Buffer.from(String(header || ''));
    return !!env('WHATSAPP_APP_SECRET') && want.length === got.length && crypto.timingSafeEqual(want, got);
  },
  // Someone with a WhatsApp username may hide the phone number; then only the WhatsApp user ID is known
  reply: ({ phone, userId }, text) => call(`https://graph.facebook.com/${META}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...(phone ? { to: phone } : { recipient: userId }), type: 'text', text: { body: text } }),
  }),
};

const ORDER = ['google', 'facebook', 'x', 'apple', 'whatsapp', 'telegram'];
const find = (id) => (id === 'whatsapp' ? WHATSAPP : Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null);
const isOn = (id) => { const p = find(id); return !!p && p.needs.every(env); };

module.exports = { PROVIDERS, WHATSAPP, SCOPES, SignInError, googlePerson, find, isOn, enabled: () => ORDER.filter(isOn) };
