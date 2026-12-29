/* Maravvi Fantasy — single-page app (no build step) */
const $app = document.getElementById('app');
const S = { boot: null, me: null, team: null, players: {}, clubs: {} };
const TZ = 'Africa/Blantyre';

/* ======================= Helpers ======================= */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n).toFixed(1)}`;
const P = (id) => S.players[id];
const C = (id) => S.clubs[id] || { short_name: '?', name: '?', color: '#999', color2: '#fff' };
const POS_ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
const POS_NAME = { GK: 'Goalkeepers', DEF: 'Defenders', MID: 'Midfielders', FWD: 'Forwards' };
const STATUS = { a: '', d: 'Doubtful', i: 'Injured', s: 'Suspended', u: 'Not in squad' };
const fmtDate = (d, opts = {}) => new Date(d).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...opts });
const fmtDay = (d) => new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const toLocalInput = (iso) => (iso ? new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(0, 16) : '');
const fromLocalInput = (v) => (v ? new Date(`${v}:00+02:00`).toISOString() : null);
const gwByNum = (n) => S.boot.gameweeks.find((g) => g.number === n);

/* Inactivity: sessions end after IDLE minutes without the person using the app */
let IDLE_MIN = 10;
let lastActive = Date.now();
const isActive = () => Date.now() - lastActive < 60000; // touched the app in the last minute
let lastPing = Date.now();
['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach((ev) => addEventListener(ev, () => {
  lastActive = Date.now();
  // Keep the server session in step with real activity, at most once a minute
  if (S.me && lastActive - lastPing > 60000) { lastPing = lastActive; fetch('/api/auth/me', { credentials: 'same-origin', headers: { 'X-Active': '1' } }).catch(() => {}); }
}, { passive: true, capture: true }));

// Share buttons on every table and team (share.js). A team's link opens that manager's points page, for anyone.
window.shareConfig = {
  brand: 'Maravvi Fantasy', logo: '/img/logo-128.png',
  get background() { return getComputedStyle(document.body).backgroundColor; }, get color() { return getComputedStyle(document.body).color; },
  toast: (m) => toast(m),
  targets: [{ sel: '.table-wrap', rows: 'tr:has(td)' }, { sel: '[data-shot]' }, { sel: '.pitch-wrap', title: () => {
    // A manager's own team: named after the team; other pitches (Team of the Week…) use the page heading
    const own = S.me && S.team && S.team.entry && /^#\/(team|fantasy|create|transfers)(\/|$)/.test(location.hash);
    return own ? `${S.team.entry.team_name}${S.team.next ? ` · ${S.team.next.name}` : ''}` : null;
  }, link: () => {
    const h = location.hash;
    if (/^#\/points\/\d+/.test(h)) return location.href;
    if (S.me && /^#\/(team|fantasy|points|create|transfers)(\/|$)/.test(h)) return `${location.origin}/#/points/${S.me.id}`;
    return location.href;
  } }],
};
async function api(path, { method = 'GET', body } = {}) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (isActive()) headers['X-Active'] = '1';
  const res = await fetch(`/api${path}`, {
    method, credentials: 'same-origin', headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    if (data && data.adminLogin) { S.adminSession = false; if (location.hash.startsWith('#/admin')) setTimeout(() => { toast('Admin session ended. Sign in again.', 'err'); pageAdminLogin(); }, 0); }
    throw err;
  }
  return data;
}

function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function modal(html, { wide = false } = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  const close = () => bg.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(bg);
  return { el: bg.querySelector('.modal'), close };
}

/**
 * Themed replacement for window.confirm(). Resolves true/false.
 * The first paragraph is the title, the rest the explanation.
 */
function ask(message, { ok, cancel = 'Cancel', danger, typeToConfirm } = {}) {
  const [title, ...rest] = String(message).split(/\n\s*\n/);
  const isDanger = danger ?? /delete|remove|leave|finali[sz]e/i.test(title);
  const okLabel = ok || (/^delete/i.test(title) ? 'Delete' : /^leave/i.test(title) ? 'Leave' : /^remove/i.test(title) ? 'Remove' : 'Confirm');
  return new Promise((resolve) => {
    const m = modal(`<div class="dialog-icon ${isDanger ? 'danger' : ''}">${isDanger ? '!' : '?'}</div>
      <h2 class="center">${esc(title)}</h2>${rest.map((r) => `<p class="center muted">${esc(r)}</p>`).join('')}
      ${typeToConfirm ? `<label class="center">Type <b>${esc(typeToConfirm)}</b> to confirm</label><input id="askType" autocomplete="off" class="center">` : ''}
      <div class="dialog-btns">${cancel === false ? '' : `<button class="btn ghost" data-no>${esc(cancel)}</button>`}<button class="btn ${isDanger ? 'red' : 'white'}" data-yes ${typeToConfirm ? 'disabled' : ''}>${esc(okLabel)}</button></div>`);
    m.el.parentElement.classList.add('dialog-bg');
    m.el.classList.add('dialog');
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') finish(false); if (e.key === 'Enter' && !m.el.querySelector('[data-yes]').disabled) finish(true); };
    document.addEventListener('keydown', onKey);
    { const no = m.el.querySelector('[data-no]'); if (no) no.onclick = () => finish(false); }
    m.el.querySelector('[data-yes]').onclick = () => finish(true);
    m.el.parentElement.addEventListener('click', (e) => { if (e.target === m.el.parentElement) finish(false); });
    const ti = m.el.querySelector('#askType');
    if (ti) { ti.focus(); ti.oninput = () => { m.el.querySelector('[data-yes]').disabled = ti.value.trim() !== typeToConfirm; }; } else m.el.querySelector('[data-yes]').focus();
  });
}

const modalHead = (title, sub = '') => `<div class="modal-head"><div><h2>${title}</h2>${sub ? `<div class="muted small">${sub}</div>` : ''}</div><button class="modal-close" data-close>&times;</button></div>`;

async function refreshBoot() {
  S.boot = await api('/bootstrap');
  S.players = Object.fromEntries(S.boot.players.map((p) => [p.id, p]));
  S.clubs = Object.fromEntries(S.boot.clubs.map((c) => [c.id, c]));
}
async function refreshTeam() { S.team = S.me ? await api('/my-team') : null; }

function shirt(club, gk = false) {
  const body = gk ? '#f2c500' : club.color;
  const trim = gk ? '#222' : club.color2;
  return `<svg viewBox="0 0 64 60"><path d="M20 4 L8 10 L1 24 L11 29 L14 22 L14 58 L50 58 L50 22 L53 29 L63 24 L56 10 L44 4 Q38 11 32 11 Q26 11 20 4Z" fill="${body}" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/><path d="M20 4 Q26 11 32 11 Q38 11 44 4" fill="none" stroke="${trim}" stroke-width="3"/><path d="M1 24 L11 29 M63 24 L53 29" stroke="${trim}" stroke-width="3"/></svg>`;
}

function countdown(deadline) {
  const ms = new Date(deadline) - Date.now();
  if (ms <= 0) return '<span>Deadline passed</span>';
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4), sec = Math.floor((ms % 6e4) / 1e3);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d ? `<span>${d}d</span>` : ''}<span>${pad(h)}h</span><span>${pad(m)}m</span><span>${pad(sec)}s</span>`;
}
const countdownEl = (deadline) => `<div class="countdown" data-deadline="${deadline}">${countdown(deadline)}</div>`;

function nextFixtureFor(clubId, fromGw, count = 1) {
  const fx = (S.fixtures || []).filter((f) => f.gw >= fromGw && (f.home_club_id === clubId || f.away_club_id === clubId));
  return fx.slice(0, count).map((f) => (f.home_club_id === clubId ? `${C(f.away_club_id).short_name} (H)` : `${C(f.home_club_id).short_name} (A)`));
}
async function ensureFixtures() { if (!S.fixtures) S.fixtures = await api('/fixtures'); }

/* ======================= Layout ======================= */
const ICONS = {
  latest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  fantasy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3L3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-1 2-2.5 3-4 3S9 5 8 3z"/></svg>',
  season: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg>',
  explore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  transfers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg>',
};
const SECTION = {
  '': '', fantasy: 'fantasy', team: 'fantasy', transfers: 'fantasy', points: 'fantasy', leagues: 'fantasy', league: 'fantasy', history: 'fantasy', create: 'fantasy', fdr: 'fantasy',
  season: 'season', table: 'season', fixtures: 'season', results: 'season', match: 'season',
  stats: 'season', seasons: 'season', explore: 'season', about: 'fantasy', prices: 'fantasy', wrapped: 'fantasy', more: 'fantasy', rules: 'fantasy', profile: 'fantasy', admin: 'fantasy', login: 'fantasy', register: 'fantasy', news: '', reveals: '',
};

function renderChrome() {
  const route = location.hash.split('/')[1] || '';
  const sec = SECTION[route] ?? route;
  const items = [['', 'Latest', 'latest'], ['fantasy', 'Fantasy', 'fantasy'], ['season', 'Season', 'season']];
  document.getElementById('topbar').innerHTML = `
    <a class="brand" href="#/"><img class="logo-img" src="/img/logo-128.png" alt="Maravvi" width="34" height="34"><span>Maravvi Fantasy<small>FDH Bank Premiership</small></span></a>
    <nav class="nav">${items.map(([r, l]) => `<a href="#/${r}" class="${sec === r ? 'active' : ''}">${l}</a>`).join('')}</nav>
    ${S.me ? `<a class="userchip" href="#/profile">👤 ${esc(S.me.name.split(' ')[0])}</a>` : '<a class="userchip" href="#/login">Log in</a>'}`;
  const bn = document.getElementById('bottomnav');
  bn.innerHTML = items.map(([r, l, i]) => `<a href="#/${r}" class="${sec === r ? 'active' : ''}">${ICONS[i]}${l}</a>`).join('');
  bn.classList.remove('hidden');
}

/* ======================= Router ======================= */
const routes = {
  '': pageHome, reveals: pageReveals, join: pageJoin, seasons: pageSeasons, news: pageNews, about: pageAbout, prices: pagePrices, wrapped: pageWrapped, fantasy: (...a) => (S.me ? pageFantasy(...a) : pageLogin()), season: pageSeason, explore: pageExplore, more: pageMore, fdr: pageFdr, login: pageLogin, register: pageRegister, forgot: pageForgot, reset: pageReset, finish: pageFinish, whatsapp: pageWhatsApp, 'signed-in': pageSignedIn,
  create: pageCreate, team: pageTeam, transfers: pageTransfers, points: pagePoints, history: pageHistory,
  leagues: pageLeagues, league: pageLeague, fixtures: (gw) => pageMatches('fixtures', gw),
  stats: (tab, arg) => pageStats(tab || 'leaders', arg), results: (gw) => pageMatches('results', gw),
  table: () => pageMatches('table'), match: pageMatch, rules: pageRules,
  profile: pageProfile, admin: pageAdmin,
};
const LIVE_PAGES = new Set(['', 'fantasy', 'season', 'fixtures', 'results', 'table', 'match', 'points', 'league']);
const needsLogin = new Set(['create', 'team', 'transfers', 'points', 'history', 'leagues', 'league', 'profile', 'admin']);

async function render(keepScroll = false) {
  const [, name = '', ...args] = location.hash.replace(/^#/, '').split('/');
  clearTimeout(S.liveTimer);
  const y = window.scrollY;
  renderChrome();
  if (!keepScroll) window.scrollTo(0, 0);
  if (name !== 'admin') document.body.classList.remove('adm-mode');
  // A shared team link (#/points/ID) opens for anyone; only that team, for gameweeks past their deadline
  const sharedTeam = name === 'points' && /^\d+$/.test(args[0] || '');
  if (needsLogin.has(name) && !S.me && name !== 'admin' && !sharedTeam) { location.hash = '#/login'; return; }
  const page = routes[name] || pageNotFound;
  if (!keepScroll) $app.innerHTML = '<div class="loader">Loading…</div>';
  try {
    await page(...args.map(decodeURIComponent));
    if (keepScroll) window.scrollTo(0, y);
    // While matches are being played, refresh live pages every 30 seconds
    if (LIVE_PAGES.has(name) && anyLive()) {
      S.liveTimer = setTimeout(async () => {
        if (document.querySelector('.modal-bg')) { render(true); return; }
        S.fixtures = null; await refreshBoot(); render(true);
      }, 30000);
    }
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="card empty-state"><h2>Something went wrong</h2><p>${esc(e.message)}</p><a class="btn" href="#/">Go home</a></div>`;
  }
}
window.addEventListener('hashchange', render);

function pageNotFound() { $app.innerHTML = '<div class="card empty-state"><h2>Page not found</h2><a class="btn" href="#/">Go home</a></div>'; }

/* ======================= Auth pages ======================= */
function authShell(title, sub, body) {
  $app.innerHTML = `<div class="auth-wrap"><div class="center"><img class="auth-logo" src="/img/logo-128.png" alt="Maravvi"><h1>${title}</h1><p class="muted">${sub}</p></div><div class="card">${body}</div></div>`;
}
function bindForm(id, fn) {
  const f = document.getElementById(id);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    const err = f.querySelector('.err');
    btn.disabled = true; if (err) err.textContent = '';
    try { await fn(Object.fromEntries(new FormData(f))); } catch (x) { if (err) err.textContent = x.message; else toast(x.message, 'err'); }
    btn.disabled = false;
  });
}

/* Sign in or create an account with another service. The server lists the ones that are set up. */
const SERVICES = {
  google: ['Google', '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'],
  facebook: ['Facebook', '<svg viewBox="0 0 24 24" fill="#4599ff" aria-hidden="true"><path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/></svg>'],
  x: ['X', '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>'],
  apple: ['Apple', '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>'],
  whatsapp: ['WhatsApp', '<svg viewBox="0 0 24 24" fill="#25d366" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>'],
  telegram: ['Telegram', '<svg viewBox="0 0 24 24" fill="#29a9eb" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>'],
};
async function serviceButtons(verb) {
  let on;
  try { on = (await api('/auth/config')).services.filter((s) => SERVICES[s]); } catch { return; }
  const box = document.getElementById('services');
  if (!box || !on.length) return;
  box.innerHTML = `<div class="or"><span>or</span></div>${on.map((s) => `<a class="svc" href="${s === 'whatsapp' ? '#/whatsapp' : `/api/auth/social/${s}/start`}">${SERVICES[s][1]}<span>${verb} with ${SERVICES[s][0]}</span></a>`).join('')}`;
}
const SIGN_IN_PROBLEMS = {
  cancelled: 'Sign-in was cancelled.', expired: 'That sign-in took too long or was already used. Try again.', failed: 'That service could not sign you in just now. Try again, or use another way.',
  off: 'That way of signing in is not set up yet.', retired: 'This email has already been used for an account and cannot be registered again.',
};
async function signedInAs(r) {
  S.me = r.user;
  if (r.created) toast(`Welcome, ${S.me.name.split(' ')[0]}! Your account is ready.`, 'ok');
  await refreshTeam(); goAfterAuth();
}
/* Back from another service with a session */
function pageSignedIn(created) { if (!S.me) { location.hash = '#/login/failed'; return; } history.replaceState(null, '', '#/'); return signedInAs({ user: S.me, created: created === 'new' }); }

/* The service did not give everything an account needs, or the email has an account already */
async function pageFinish(p) {
  if (S.me) { location.hash = '#/'; return; }
  if (!p || !p.need) { try { p = await api('/auth/social/pending'); } catch { location.hash = '#/login/expired'; return; } }
  const pass = p.need === 'password';
  if (pass) authShell('You already have an account', `<b>${esc(p.email)}</b> is already registered. Enter its password once to connect ${esc(p.service)}. After that, ${esc(p.service)} alone is enough.`, `
    <form id="f"><label>Password</label><input name="password" type="password" required autocomplete="current-password">
      <div class="err"></div><button class="btn block" type="submit">Connect and log in</button></form>
    <p class="center small" style="margin-bottom:0">No password, or forgot it? <a href="#/forgot">Set one by email</a></p>`);
  else authShell('Almost done', `${esc(p.service)} did not give us everything your account needs.`, `
    <form id="f"><label>Full name</label><input name="name" value="${esc(p.name)}" maxlength="80" required autocomplete="name">
      <label>Email</label><input name="email" type="email" value="${esc(p.email)}" ${p.email ? 'disabled' : ''} required autocomplete="email">
      <div class="err"></div><button class="btn block" type="submit">Create account</button></form>
    <p class="center small muted" style="margin-bottom:0">Already have an account? Enter its email to connect it.</p>`);
  bindForm('f', async (d) => {
    const r = await api('/auth/social/finish', { method: 'POST', body: d });
    if (r.need) pageFinish(r); else await signedInAs(r);
  });
}

/* WhatsApp: the person sends us a message, we answer with a code. Kept for the tab, which may reload while WhatsApp is open. */
async function pageWhatsApp() {
  if (S.me) { location.hash = '#/'; return; }
  let w = null;
  try { w = JSON.parse(sessionStorage.getItem('mf_wa')); } catch { /* none */ }
  if (!w || Date.now() - w.at > 14 * 60000) {
    w = { ...(await api('/auth/whatsapp/start', { method: 'POST', body: {} })), at: Date.now() };
    try { sessionStorage.setItem('mf_wa', JSON.stringify(w)); } catch { /* private tab */ }
  }
  const forget = () => { try { sessionStorage.removeItem('mf_wa'); } catch { /* */ } };
  authShell('Continue with WhatsApp', 'We confirm it is you with a code', `
    <ol class="steps"><li>Open WhatsApp and send the message that is ready there.</li><li>We answer with a 6-digit code.</li><li>Come back here and type it.</li></ol>
    <a class="svc" href="${esc(w.link)}" target="_blank" rel="noopener">${SERVICES.whatsapp[1]}<span>Open WhatsApp</span></a>
    <form id="f"><label>Code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" required>
      <div class="err"></div><button class="btn block" type="submit">Continue</button></form>
    <p class="center small" style="margin-bottom:0"><a href="#" id="again">Start again</a> · <a href="#/login">Other ways to log in</a></p>`);
  document.getElementById('again').onclick = (e) => { e.preventDefault(); forget(); pageWhatsApp(); };
  bindForm('f', async (d) => {
    let r;
    try { r = await api('/auth/whatsapp/verify', { method: 'POST', body: { id: w.id, code: d.code } }); } catch (x) { if (x.status === 410) forget(); throw x; }
    forget();
    if (r.need) location.hash = '#/finish'; else await signedInAs(r);
  });
}

function pageLogin(problem) {
  if (S.me) { location.hash = '#/'; return; }
  authShell('Welcome back', 'Log in to your account', `
    <form id="f">
      <label>Email</label><input name="email" type="email" placeholder="you@example.com" required autocomplete="email">
      <div class="inline" style="justify-content:space-between"><label>Password</label><a class="small" href="#/forgot">Forgot password?</a></div>
      <input name="password" type="password" placeholder="••••••••" required autocomplete="current-password">
      <div class="err">${SIGN_IN_PROBLEMS[problem] || ''}</div>
      <button class="btn block" type="submit">Log in</button>
    </form><div id="services"></div>
    <p class="center small" style="margin-bottom:0">Don't have an account? <a href="#/register">Create one</a></p>`);
  serviceButtons('Sign in');
  bindForm('f', async (d) => {
    S.me = (await api('/auth/login', { method: 'POST', body: d })).user;
    await refreshTeam();
    goAfterAuth();
  });
}

function pageRegister() {
  if (S.me) { location.hash = '#/'; return; }
  authShell('Create your account', 'Join the Malawi fantasy football game — it\'s free', `
    <form id="f">
      <label>Full name</label><input name="name" required autocomplete="name">
      <label>Email</label><input name="email" type="email" required autocomplete="email">
      <label>Phone (optional)</label><input name="phone" type="tel" placeholder="+265…" autocomplete="tel">
      <label>Password</label><input name="password" type="password" minlength="8" required autocomplete="new-password" placeholder="At least 8 characters">
      <div class="err"></div>
      <button class="btn block" type="submit">Create account</button>
    </form><div id="services"></div>
    <p class="center small" style="margin-bottom:0">Already have an account? <a href="#/login">Log in</a></p>
    <p class="center tiny muted" style="margin:.8rem 0 0">By creating an account you accept the <a href="/terms">terms</a> and <a href="/privacy">privacy notice</a>.</p>`);
  serviceButtons('Sign up');
  bindForm('f', async (d) => {
    S.me = (await api('/auth/register', { method: 'POST', body: d })).user;
    await refreshTeam();
    toast('Account created — now pick your squad!', 'ok');
    location.hash = '#/create';
  });
}

function pageForgot() {
  authShell('Forgot password', 'We\'ll email you a link to set a new one', `
    <form id="f"><label>Email</label><input name="email" type="email" required>
    <div class="err"></div><button class="btn block" type="submit">Send reset link</button></form>
    <p class="center small" style="margin-bottom:0"><a href="#/login">Back to log in</a></p>`);
  bindForm('f', async (d) => {
    const r = await api('/auth/forgot', { method: 'POST', body: d });
    document.getElementById('f').innerHTML = `<p>${esc(r.message)}</p>`;
  });
}

function pageReset(token) {
  authShell('Set a new password', 'Choose a password of at least 8 characters', `
    <form id="f"><label>New password</label><input name="password" type="password" minlength="8" required>
    <div class="err"></div><button class="btn block" type="submit">Save password</button></form>`);
  bindForm('f', async (d) => {
    await api('/auth/reset', { method: 'POST', body: { token, password: d.password } });
    toast('Password updated — please log in.', 'ok');
    location.hash = '#/login';
  });
}

/* ======================= Home ======================= */
/* ======================= Price reveals (flyers) ======================= */
const POS_FULL = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' };
const revealed = () => { try { return new Set(JSON.parse(localStorage.getItem('mf_reveals') || '[]')); } catch { return new Set(); } };
function markRevealed(ids) { const r = revealed(); ids.forEach((i) => r.add(i)); try { localStorage.setItem('mf_reveals', JSON.stringify([...r])); } catch { /* */ } }
const topPlayers = (n = 12) => [...S.boot.players].sort((a, b) => b.price - a.price || b.total_points - a.total_points || a.name.localeCompare(b.name)).slice(0, n);
function flyer(p, open = false, cls = '') {
  const c = C(p.club_id); const parts = p.name.split(' '); const last = parts.pop(); const first = parts.join(' ');
  const show = open || revealed().has(p.id);
  return `<div class="flyer ${cls} ${show ? 'shown' : ''}" data-flyer="${p.id}" style="--c1:${c.color};--c2:${c.color2}">
    <div class="fl-top"><img src="/img/logo-128.png" alt=""><span>PRICE REVEAL</span></div>
    <div class="fl-shirt">${shirt(c, p.position === 'GK')}</div>
    <div class="fl-name">${first ? `<small>${esc(first)}</small>` : ''}<b>${esc(last)}</b></div>
    <div class="fl-meta">${esc(c.name)} · ${POS_FULL[p.position]}</div>
    <div class="fl-price"><span class="fl-real">K${p.price.toFixed(1)}m</span><span class="fl-hide">K ?.?m<small>Tap to reveal</small></span></div>
  </div>`;
}
function bindFlyers(root) {
  root.querySelectorAll('[data-flyer]').forEach((el) => el.onclick = () => {
    const id = Number(el.dataset.flyer);
    if (!el.classList.contains('shown')) { el.classList.add('shown', 'pop'); markRevealed([id]); return; }
    flyerModal(S.boot.players.find((x) => x.id === id));
  });
}
function revealsRow() {
  if (!S.boot || !S.boot.players.length) return '';
  return `<div class="sec-h">Price reveals 💰 <a href="#/reveals">All players →</a></div><div class="fl-row">${topPlayers().map((p) => flyer(p)).join('')}</div>`;
}
function flyerModal(p) {
  const m = modal(`<div class="fl-modal">${flyer(p, true, 'big')}
    <div class="inline" style="justify-content:center;margin-top:1rem"><button class="btn" id="flShare">Share flyer</button><button class="btn ghost" id="flPlayer">Player details</button></div></div>`);
  m.el.querySelector('#flPlayer').onclick = () => { m.close(); showPlayer(p.id); };
  m.el.querySelector('#flShare').onclick = async () => {
    try {
      const blob = await flyerImage(p); const file = new File([blob], `${p.name.replace(/[^A-Za-z0-9]+/g, '-')}-price.png`, { type: 'image/png' });
      const text = `${p.name} (${C(p.club_id).name}) is priced at K${p.price.toFixed(1)}m on Maravvi Fantasy. See the flyer: ${location.origin}/reveal/${p.id}`;
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Flyer downloaded.', 'ok');
    } catch (x) { if (x && x.name !== 'AbortError') toast('Could not create the flyer image.', 'err'); }
  };
}
// 1080×1350 PNG of a flyer for sharing on WhatsApp / social media
async function flyerImage(p) {
  const c = C(p.club_id); const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, c.color); bg.addColorStop(1, '#071226');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.globalAlpha = .12; g.fillStyle = c.color2; g.beginPath(); g.arc(W * .85, H * .2, 420, 0, 7); g.fill(); g.beginPath(); g.arc(W * .05, H * .95, 300, 0, 7); g.fill(); g.globalAlpha = 1;
  const logo = await load('/img/logo-128.png'); g.drawImage(logo, 70, 70, 96, 96);
  g.fillStyle = '#fff'; g.font = '800 40px system-ui, sans-serif'; g.fillText('MARAVVI FANTASY', 190, 115);
  g.font = '600 30px system-ui, sans-serif'; g.globalAlpha = .8; g.fillText('FDH Bank Premiership', 190, 156); g.globalAlpha = 1;
  g.fillStyle = '#f5a623'; g.beginPath(); g.roundRect(70, 220, 360, 70, 35); g.fill();
  g.fillStyle = '#1a1200'; g.font = '900 36px system-ui, sans-serif'; g.fillText('PRICE REVEAL', 103, 268);
  const svg = shirt(c, p.position === 'GK').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="600" ');
  const sh = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); g.drawImage(sh, 220, 310, 640, 600);
  const parts = p.name.split(' '); const last = parts.pop(); const first = parts.join(' ');
  g.textAlign = 'center'; g.fillStyle = '#fff';
  if (first) { g.font = '600 52px system-ui, sans-serif'; g.fillText(first, W / 2, 985); }
  let fs = 110; g.font = `900 ${fs}px system-ui, sans-serif`; while (g.measureText(last.toUpperCase()).width > W - 140 && fs > 50) { fs -= 6; g.font = `900 ${fs}px system-ui, sans-serif`; }
  g.fillText(last.toUpperCase(), W / 2, 1090);
  g.font = '600 40px system-ui, sans-serif'; g.globalAlpha = .85; g.fillText(`${c.name} · ${POS_FULL[p.position]}`, W / 2, 1150); g.globalAlpha = 1;
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(W / 2 - 230, 1185, 460, 120, 60); g.fill();
  g.fillStyle = '#0e4d4a'; g.font = '900 84px system-ui, sans-serif'; g.fillText(`K${p.price.toFixed(1)}m`, W / 2, 1275);
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}

async function pageReveals(openId) {
  const f = S.revF || (S.revF = { pos: '', club: '', q: '' });
  const list = S.boot.players.filter((p) => (!f.pos || p.position === f.pos) && (!f.club || p.club_id === Number(f.club)) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
  const left = list.filter((p) => !revealed().has(p.id)).length;
  $app.innerHTML = `${pageHead('Price reveals', '#/')}
    <p class="muted small">Every player's Maravvi Fantasy price. Tap a flyer to reveal the price, tap again to share it.</p>
    <div class="card"><div class="rv-chips">${[['', 'All'], ['GK', 'GK'], ['DEF', 'DEF'], ['MID', 'MID'], ['FWD', 'FWD']].map(([k, l]) => `<button class="rv-chip ${f.pos === k ? 'on' : ''}" data-pos="${k}">${l}</button>`).join('')}</div>
      <div class="inline" style="margin-top:.6rem"><select id="rvClub" style="flex:1;min-width:0"><option value="">All clubs</option>${[...S.boot.clubs].sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <input id="rvQ" placeholder="Search player" value="${esc(f.q)}" style="flex:1;min-width:0"></div>
      <div class="inline" style="margin-top:.6rem;justify-content:space-between"><span class="small muted" id="rvCount">${list.length} players · ${left} still hidden</span>${left ? '<button class="btn sm" id="rvAll">Reveal all</button>' : ''}</div></div>
    <div class="fl-grid">${list.map((p) => flyer(p)).join('') || '<div class="card muted">No players match.</div>'}</div>`;
  bindFlyers($app);
  $app.querySelectorAll('[data-pos]').forEach((b) => b.onclick = () => { f.pos = b.dataset.pos; pageReveals(); });
  document.getElementById('rvClub').onchange = (e) => { f.club = e.target.value; pageReveals(); };
  document.getElementById('rvQ').onchange = (e) => { f.q = e.target.value; pageReveals(); };
  // Opened from a shared link: show that player's flyer, revealed
  if (openId) {
    const p = S.boot.players.find((x) => x.id === Number(openId));
    if (p) { markRevealed([p.id]); const card = $app.querySelector(`[data-flyer="${p.id}"]`); if (card) card.classList.add('shown'); flyerModal(p); }
    history.replaceState(null, '', '#/reveals');
  }
  const all = document.getElementById('rvAll');
  if (all) all.onclick = () => { markRevealed(list.map((p) => p.id)); $app.querySelectorAll('.flyer').forEach((x, i) => setTimeout(() => x.classList.add('shown', 'pop'), Math.min(i, 40) * 40)); all.remove(); document.getElementById('rvCount').textContent = `${list.length} players · all revealed`; };
}

async function pageHome() {
  const [fx, news, st] = await Promise.all([api('/fixtures'), api('/news'), playerStats()]);
  S.fixtures = fx;
  if (S.me) await refreshTeam();
  const b = S.boot;
  const next = b.next ? gwByNum(b.next) : null;
  // Which matchweek to feature: live one, else one still in progress, else the next
  const liveF = fx.find((f) => ['live', 'awaiting'].includes(matchState(f)));
  const curGw = b.current && fx.some((f) => f.gw === b.current && !f.finished) ? b.current : null;
  const mwNum = liveF ? liveF.gw : curGw || (next ? next.number : b.current);
  const mwList = fx.filter((f) => f.gw === mwNum).sort((x, y) => new Date(x.kickoff) - new Date(y.kickoff));
  const states = mwList.map(matchState);
  const headline = states.some((x) => x === 'live' || x === 'awaiting') ? 'Matchday live' : mwList.length && states.every((x) => x === 'ft') ? 'Full time' : states.some((x) => x === 'ft') ? 'In progress' : 'Coming up';
  const day = mwList.length ? new Date(mwList[0].kickoff).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const mwRow = (f) => {
    const h = C(f.home_club_id), a = C(f.away_club_id), s0 = matchState(f);
    const score = f.home_score != null && f.started;
    const st = s0 === 'ft' ? 'FT' : s0 === 'live' ? (f.status === 'HT' ? 'HT' : f.elapsed ? `${f.elapsed}'` : 'Live') : s0 === 'awaiting' ? 'Kicked off' : '';
    return `<div class="mw-row ${s0 === 'live' ? 'live' : ''}" data-fixture="${f.id}"><span class="h">${esc(h.name)} <span class="crest">${shirt(h)}</span></span>
      <div class="mw-sc">${score ? `<span class="box">${f.home_score} - ${f.away_score}</span>` : `<div class="t">${new Date(f.kickoff).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}</div>`}
        <div class="st ${s0 === 'live' ? 'live' : ''}">${st || new Date(f.kickoff).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })}</div></div>
      <span class="a"><span class="crest">${shirt(a)}</span> ${esc(a.name)}</span></div>`;
  };
  const mwCard = mwList.length ? `<div class="mw-card"><div class="mw-top"><div class="mw-sub">${esc(gwByNum(mwNum)?.name || 'Matchweek')} <span>· ${day}</span></div>
      <div class="mw-title"><span class="mw-dot ${headline === 'Matchday live' ? 'live' : ''}"></span>${headline}</div>
      <div class="mw-btns"><a href="#/table">Log table</a><a href="#/fixtures/${mwNum}">All fixtures</a></div></div>
    <div class="mw-list">${mwList.slice(0, 4).map(mwRow).join('')}<div id="mwRest" class="hidden">${mwList.slice(4).map(mwRow).join('')}</div>
      ${mwList.length > 4 ? '<button class="mw-more" id="mwMore">Show all matches ⌄</button>' : ''}</div></div>` : '';

  // ---- League news: admin posts + automatic round-ups
  const thumb = (n) => (n.image_url ? `<img class="ni-img" src="${esc(n.image_url)}" alt="" loading="lazy">` : `<span class="ni-img">${n.icon || '📰'}</span>`);
  const item = (n) => `<a class="news-item" href="${n.href}">${thumb(n)}<span><b>${esc(n.title)}</b><span class="ni-meta">${n.meta}</span></span></a>`;
  const leagueNews = news.filter((n) => n.category === 'league').map((n) => ({ at: new Date(n.created_at), title: n.title, image_url: n.image_url, href: `#/news/${n.id}`, meta: `${fmtDate(n.created_at)}${n.author ? ` · ${esc(n.author)}` : ''}` }));
  const played = [...new Set(fx.filter((f) => f.finished).map((f) => f.gw))].sort((x, y) => y - x).slice(0, 4);
  for (const g of played) {
    const done = fx.filter((f) => f.gw === g && f.finished);
    const goals = done.reduce((t, f) => t + f.home_score + f.away_score, 0);
    const big = done.slice().sort((x, y) => Math.abs(y.home_score - y.away_score) - Math.abs(x.home_score - x.away_score))[0];
    const at = new Date(Math.max(...done.map((f) => new Date(f.finished_at || f.kickoff))));
    leagueNews.push({ at, icon: '⚽', href: `#/results/${g}`, title: `Gameweek ${g} round-up: ${goals} goals in ${done.length} matches${big && big.home_score !== big.away_score ? `, ${C(big.home_club_id).name} ${big.home_score}–${big.away_score} ${C(big.away_club_id).name}` : ''}`, meta: `${fmtDate(at)} · Results` });
  }
  const tbl = computeTable(fx);
  if (tbl.some((r) => r.p)) leagueNews.push({ at: new Date(Math.max(0, ...fx.filter((f) => f.finished).map((f) => new Date(f.finished_at || f.kickoff)))), icon: '🏆', href: '#/table', title: `${tbl[0].club.name} top the table on ${tbl[0].pts} points`, meta: 'Log table' });
  leagueNews.sort((x, y) => y.at - x.at);

  // ---- Fantasy news: admin posts + automatic items
  const fantasyNews = news.filter((n) => n.category === 'fantasy').map((n) => ({ at: new Date(n.created_at), title: n.title, image_url: n.image_url, href: `#/news/${n.id}`, meta: `${fmtDate(n.created_at)}${n.author ? ` · ${esc(n.author)}` : ''}` }));
  if (next) fantasyNews.push({ at: new Date(), icon: '⏰', href: S.me ? '#/team' : '#/register', title: `${next.name} deadline: ${fmtDeadline(next.deadline)}`, meta: 'Make your transfers and pick your captain' });
  for (const g of [...new Set(st.gwPlayers.map((x) => x.gw))].sort((x, y) => y - x).slice(0, 3)) {
    const gwo = gwByNum(g); const at = new Date(gwo ? gwo.deadline : Date.now());
    const w = st.gwWinners.find((x) => x.gw === g);
    if (w) fantasyNews.push({ at: new Date(+at + 2), icon: '🥇', href: `#/points/${w.user_id}/${g}`, title: `${w.team_name} win Gameweek ${g} with ${w.points} points`, meta: `Top manager · ${esc(w.manager)}` });
    const best = st.gwPlayers.filter((x) => x.gw === g).sort((x, y) => y.points - x.points)[0];
    if (best && P(best.id)) fantasyNews.push({ at: new Date(+at + 1), icon: '⭐', href: `#/stats/dream/${g}`, title: `Team of the Week ${g}: ${P(best.id).name} leads with ${best.points} points`, meta: 'Team of the Week' });
    const cap = st.captains.filter((x) => x.gw === g).sort((x, y) => y.n - x.n)[0];
    if (cap && P(cap.id)) fantasyNews.push({ at, icon: '©️', href: `#/stats/fantasy`, title: `${P(cap.id).name} was the most captained player in Gameweek ${g}`, meta: 'Fantasy game stats' });
  }
  const prices = await api('/prices').catch(() => []);
  if (prices.length) {
    const g = prices[0].gw; const pg = prices.filter((x) => x.gw === g);
    const ups = pg.filter((x) => x.new_price > x.old_price).length, downs = pg.length - ups;
    const top = pg.filter((x) => x.new_price > x.old_price && P(x.id))[0];
    fantasyNews.push({ at: new Date(Math.max(...pg.map((x) => new Date(x.created_at)))), icon: '💹', href: '#/prices', title: `Price changes after Gameweek ${g}: ${ups} up, ${downs} down${top ? ` — ${P(top.id).name} now K${money(top.new_price)}m` : ''}`, meta: 'Price Changes' });
  }
  const knocks = S.boot.players.filter((p) => ['i', 'd', 's', 'u'].includes(p.status));
  if (knocks.length) fantasyNews.push({ at: new Date(Date.now() - 1000), icon: '🩹', href: '#/stats/players', title: `Team news: ${knocks.filter((p) => p.status === 'i').length} injured, ${knocks.filter((p) => p.status === 'd').length} doubtful, ${knocks.filter((p) => p.status === 's').length} suspended, ${knocks.filter((p) => p.status === 'u').length} not in squad`, meta: knocks.slice(0, 3).map((p) => `${esc(p.name)} (${STATUS[p.status]})`).join(', ') });
  fantasyNews.sort((x, y) => y.at - x.at);

  // ---- Highlights (videos)
  const ytId = (u) => { const m = String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/); return m ? m[1] : null; };
  const hls = news.filter((n) => n.category === 'highlight' && n.video_url);
  const hlCard = (n) => { const id = ytId(n.video_url); const img = n.image_url || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '');
    return `<div class="hl" data-hl="${n.id}"><div class="thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}<span class="play">▶</span></div><b>${esc(n.title)}</b><span class="tiny muted">${fmtDate(n.created_at)}</span></div>`; };

  const deadlineCard = next ? `<div class="fh-card" style="padding:1rem 1.2rem"><div class="fh-gw">${esc(next.name)}</div><div class="fh-deadline">Deadline: ${fmtDeadline(next.deadline)}</div><div class="center" style="margin-top:.4rem">${countdownEl(next.deadline)}</div>
      ${S.me ? (S.team && S.team.entry ? `<div class="grid g2" style="gap:.6rem"><a class="fh-btn" href="#/team">${ICONS.fantasy} Pick Team</a><a class="fh-btn" href="#/transfers">${ICONS.transfers} Transfers</a></div>` : `<a class="fh-btn" href="#/create">${ICONS.fantasy} Pick your squad</a>`)
        : `<div class="grid g2" style="gap:.6rem"><a class="fh-btn" href="#/register">Play now — it's free</a><a class="fh-btn" href="#/login">Log in</a></div>`}</div>` : '';
  const upcoming = next && next.number !== mwNum ? fx.filter((f) => f.gw === next.number) : [];
  $app.innerHTML = `
    ${b.seasonComplete ? `<a class="wr-banner" href="#/wrapped"><span class="wr-gift">🎁</span><span><b>Season Wrapped is here</b><span>Your ${b.seasonGameweeks}-gameweek season in review — points, MVPs, awards and more</span></span><span>→</span></a>` : ''}
    ${!S.me ? `<div class="hero"><h1>Malawi's fantasy football game</h1><p style="max-width:560px;opacity:.95">Pick 15 players from the FDH Bank Premiership, captain your stars every gameweek and beat your friends in private leagues.</p></div>` : ''}
    <div class="split">
      <div>${mwCard}
        ${upcoming.length ? `<div class="sec-h">Upcoming matches <a href="#/fixtures/${next.number}">All fixtures →</a></div><div class="mw-card"><div class="mw-list" style="margin:0">${upcoming.slice(0, 4).map(mwRow).join('')}</div></div>` : ''}
        ${revealsRow()}
        ${hls.length ? `<div class="sec-h">Highlights 🔥</div><div class="hl-row">${hls.map(hlCard).join('')}</div>` : ''}
        <div class="sec-h">Latest league news</div><div class="news-list">${leagueNews.slice(0, 8).map(item).join('') || '<div class="card muted">League news will appear here.</div>'}</div>
        <div class="sec-h">Latest fantasy news</div><div class="news-list">${fantasyNews.slice(0, 8).map(item).join('')}</div>
      </div>
      <div>${deadlineCard}${miniTable()}</div>
    </div>`;
  bindFlyers($app);
  const more = document.getElementById('mwMore');
  if (more) more.onclick = () => { const r = document.getElementById('mwRest'); r.classList.toggle('hidden'); more.textContent = r.classList.contains('hidden') ? 'Show all matches ⌄' : 'Hide all matches ⌃'; };
  $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
  $app.querySelectorAll('[data-hl]').forEach((el) => el.onclick = () => playHighlight(hls.find((n) => String(n.id) === el.dataset.hl)));
  bindRowLinks();
}

function playHighlight(n) {
  const m0 = String(n.video_url).match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  if (!m0) { window.open(n.video_url, '_blank', 'noopener'); return; }
  modal(`${modalHead(esc(n.title), fmtDate(n.created_at))}<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${m0[1]}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="${esc(n.title)}"></iframe></div>${n.body ? `<p>${esc(n.body)}</p>` : ''}`, { wide: true });
}

function newsCard(n, full = false) {
  const paras = n.body.split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`);
  const text = full ? paras.join('') : `<p>${esc(n.body.length > 280 ? `${n.body.slice(0, 280).trim()}…` : n.body)}</p>`;
  const tag = { league: 'League news', fantasy: 'Fantasy news', highlight: 'Highlight' }[n.category] || 'News';
  return `<article class="card news">${n.image_url ? `<img src="${esc(n.image_url)}" alt="" class="news-img" loading="lazy">` : ''}
    <div class="news-tag">${tag}</div><h2>${full ? esc(n.title) : `<a href="#/news/${n.id}">${esc(n.title)}</a>`}</h2>
    <p class="muted small">${fmtDate(n.created_at)}${n.author ? ` · ${esc(n.author)}` : ''}</p>${text}
    ${!full && n.body.length > 280 ? `<a href="#/news/${n.id}">Read more →</a>` : ''}</article>`;
}

async function pageNews(id) {
  const n = (await api('/news')).find((x) => String(x.id) === String(id));
  $app.innerHTML = `<a href="#/" class="small">‹ Latest</a>${n ? newsCard(n, true) : '<div class="card empty-state">Article not found.</div>'}`;
  if (n && n.video_url) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = '▶ Watch video'; b.onclick = () => playHighlight(n); $app.appendChild(b); }
}

const fmtDeadline = (d) => `${new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short' })} at ${new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}`;

/* ======================= Fantasy hub ======================= */
async function pageFantasy() {
  await refreshTeam();
  if (!S.fixtures) S.fixtures = await api('/fixtures');
  const t = S.team; const b = S.boot;
  const next = b.next ? gwByNum(b.next) : null;
  if (!t.entry) {
    $app.innerHTML = `<div class="fh-card"><div class="fh-name">Welcome, ${esc(S.me.name.split(' ')[0])}!</div><p>Pick 15 players to enter the game.</p>
      ${next ? `<div class="fh-deadline">${esc(next.name)} deadline: ${fmtDeadline(next.deadline)}</div>` : ''}<a class="fh-btn" href="#/create">${ICONS.fantasy} Pick your squad</a></div>${await lastSeasonCard()}${fantasyMenu()}${accountMenu()}`;
    bindLogout();
    return;
  }
  const e = t.entry;
  const lastNum = [...b.gameweeks].reverse().find((g) => new Date(g.deadline) <= Date.now() && g.number >= e.first_gw)?.number;
  const last = lastNum ? gwByNum(lastNum) : null;
  const [pts, st, leagues] = await Promise.all([last ? api(`/points/${S.me.id}/${last.number}`).catch(() => null) : null, playerStats(), api('/leagues')]);
  const top = last ? st.gwWinners.find((w) => w.gw === last.number) : null;
  const initials = e.team_name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  $app.innerHTML = `
    <div class="fh-card">
      <a class="fh-team" href="#/points"><span class="fh-crest">${esc(initials)}</span><span><span class="fh-name">${esc(e.team_name)}</span><br><span>🇲🇼 ${esc(S.me.name)}</span></span><span class="fh-arrow">→</span></a>
      ${last ? `<div class="fh-rule"></div><div class="fh-gw">${esc(last.name)}</div>
        <div class="fh-nums"><div><div class="n">${last.avg ?? '–'}</div><div>Average</div></div>
          <a href="#/points/${S.me.id}/${last.number}"><div class="n big">${pts ? pts.points : '–'}</div><div>Points →</div></a>
          ${top ? `<a href="#/points/${top.user_id}/${last.number}"><div class="n">${last.highest ?? top.points}</div><div>Highest →</div></a>` : `<div><div class="n">${last.highest ?? '–'}</div><div>Highest</div></div>`}</div>` : ''}
      <div class="fh-rule"></div>
      ${next ? `<div class="fh-gw">${esc(next.name)}</div><div class="fh-deadline">Deadline: ${fmtDeadline(next.deadline)}</div><div class="center" style="margin:.4rem 0">${countdownEl(next.deadline)}</div>
        <a class="fh-btn" href="#/team">${ICONS.fantasy} Pick Team</a><a class="fh-btn" href="#/transfers">${ICONS.transfers} Transfers</a>` : `<div class="fh-deadline">The season has finished</div>${b.seasonComplete ? '<a class="fh-btn wr-btn" href="#/wrapped">🎁 Open your Season Wrapped</a>' : ''}`}
      <div class="center small" style="margin-top:.8rem">Total ${e.total_points} pts · Overall rank ${e.overall_rank.toLocaleString()} of ${b.totalTeams.toLocaleString()}</div>
    </div>
    ${fantasyMenu()}
    <div class="menu-card"><h2>Leagues &amp; Cups</h2>
      <a href="#/league/overall"><span>Overall<span class="sub">Rank ${e.overall_rank.toLocaleString()} of ${b.totalTeams.toLocaleString()}</span></span></a>
      ${leagues.map((l) => `<a href="#/league/${l.id}"><span>${esc(l.name)}<span class="sub">Rank ${l.my_rank ?? '–'} of ${l.members}</span></span></a>`).join('')}
      <a href="#/leagues"><span>Create or join a league</span></a></div>
    ${accountMenu()}`;
  bindLogout();
}
function fantasyMenu() {
  return `<div class="menu-card">
    ${S.boot.seasonComplete || (S.me && S.me.is_admin) ? `<a href="#/wrapped"><span>🎁 Season Wrapped<span class="sub">${S.boot.seasonComplete ? 'Your season in review' : 'Admin preview — unlocks after Gameweek ' + S.boot.seasonGameweeks}</span></span></a>` : ''}
    <a href="#/fixtures">Fixtures</a><a href="#/prices">Price Changes</a><a href="#/fdr">Fixture Difficulty Rating</a><a href="#/stats/players">Player Statistics</a>
    <a href="#/stats/dream">Team of the Week</a>${S.team && S.team.entry ? '<a href="#/history">Gameweek history</a>' : ''}<a href="#/rules">Rules &amp; scoring</a><a href="#/about">About this app</a></div>`;
}
// Always the last card on the Fantasy page, just above the footer. Admin is reached only by its own link (/admin).
function accountMenu() {
  return `<div class="menu-card"><a href="#/profile"><span>My account<span class="sub">${esc(S.me.email)}</span></span></a><a href="#" data-logout>Log out</a></div>`;
}
function bindLogout() {
  $app.querySelectorAll('[data-logout]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); await api('/auth/logout', { method: 'POST' }); S.me = null; S.team = null; S.adminSession = false; location.hash = '#/'; });
}

/* ======================= Season, Explore, More, FDR ======================= */
async function pageSeason() {
  S.fixtures = await api('/fixtures');
  const live = S.fixtures.filter((f) => matchState(f) === 'live');
  $app.innerHTML = `<h1>Season</h1>
    <div class="card"><input id="xq" placeholder="Search players and clubs" autocomplete="off"><div id="xres"></div></div>
    ${live.length ? `<div class="card"><h2><span class="pill red">● Live</span> Matches now</h2>${live.map(fixtureRow).join('')}</div>` : ''}
    <div class="split">
      <div><div class="menu-card"><h2>League</h2><a href="#/table">Log table</a><a href="#/fixtures">Fixtures</a><a href="#/results">Results</a><a href="#/stats/league">League overview</a><a href="#/stats/clubs">Club stats</a><a href="#/seasons">Past seasons</a></div>
        <div class="menu-card"><h2>Stats</h2><a href="#/stats/leaders">Player leaders</a><a href="#/stats/players">All player statistics</a><a href="#/stats/dream">Team of the Week</a><a href="#/stats/fantasy">Fantasy game stats</a><a href="#/fdr">Fixture Difficulty Rating</a></div></div>
      <div>${miniTable() || '<div class="card muted">The table appears once matches have been played.</div>'}</div>
    </div>`;
  bindRowLinks();
  $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
  const inp = document.getElementById('xq');
  inp.oninput = debounce(() => {
    const el = document.getElementById('xres'); const q = inp.value.trim().toLowerCase();
    if (!q) { el.innerHTML = ''; return; }
    const pl = S.boot.players.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 12);
    const cl = S.boot.clubs.filter((c) => c.name.toLowerCase().includes(q) || c.short_name.toLowerCase() === q);
    el.innerHTML = `${cl.map((c) => `<div class="prow-item" style="cursor:pointer" data-href="#/results/club-${c.id}"><span class="club-dot" style="background:${c.color}"></span><div class="info"><b>${esc(c.name)}</b><span class="meta">Club · results & fixtures</span></div></div>`).join('')}
      ${pl.map((p) => playerRow(p, `<b>${p.total_points} pts</b>`)).join('') || (cl.length ? '' : '<p class="muted small">No players or clubs found.</p>')}`;
    el.querySelectorAll('[data-href]').forEach((r) => r.onclick = () => { location.hash = r.dataset.href; });
    bindPlayerInfo(el);
  }, 200);
}

async function pageExplore(qArg) {
  const q0 = qArg ? decodeURIComponent(qArg) : '';
  $app.innerHTML = `<h1>Explore</h1>
    <div class="card"><input id="xq" placeholder="Search players and clubs" value="${esc(q0)}" autocomplete="off"></div>
    <div id="xres"></div>
    <div class="menu-card"><a href="#/stats/leaders">Stats centre</a><a href="#/stats/players">All player statistics</a><a href="#/stats/dream">Team of the Week</a><a href="#/fdr">Fixture Difficulty Rating</a><a href="#/table">Log table</a></div>`;
  const run = (q) => {
    const el = document.getElementById('xres');
    if (!q.trim()) { el.innerHTML = ''; return; }
    const n = q.toLowerCase();
    const pl = S.boot.players.filter((p) => p.name.toLowerCase().includes(n)).slice(0, 20);
    const cl = S.boot.clubs.filter((c) => c.name.toLowerCase().includes(n) || c.short_name.toLowerCase() === n);
    el.innerHTML = `${cl.length ? `<div class="menu-card">${cl.map((c) => `<a href="#/results/club-${c.id}"><span><span class="club-dot" style="background:${c.color}"></span>${esc(c.name)}</span></a>`).join('')}</div>` : ''}
      <div class="card flush">${pl.map((p) => playerRow(p, `<b>${p.total_points} pts</b>`)).join('') || '<p class="empty-state">No players found.</p>'}</div>`;
    bindPlayerInfo(el);
  };
  const inp = document.getElementById('xq');
  inp.oninput = debounce(() => run(inp.value), 200);
  inp.focus(); run(q0);
}

function pageMore() {
  $app.innerHTML = `<h1>More</h1>
    <div class="menu-card">${S.me ? `<a href="#/profile"><span>My account<span class="sub">${esc(S.me.email)}</span></span></a>` : '<a href="#/login">Log in</a><a href="#/register">Create account</a>'}
      <a href="#/rules">Rules &amp; scoring</a><a href="#/leagues">Leagues</a><a href="#/stats/leaders">Stats centre</a>
</div>
    ${S.me ? '<button class="btn ghost block" id="lo">Log out</button>' : ''}
    <p class="footer">Maravvi Fantasy · fantasy football for the FDH Bank Premiership</p>`;
  const lo = document.getElementById('lo');
  if (lo) lo.onclick = async () => { await api('/auth/logout', { method: 'POST' }); S.me = null; S.team = null; S.adminSession = false; location.hash = '#/'; };
}

async function pageFdr() {
  S.fixtures = await api('/fixtures');
  const start = S.boot.next || S.boot.current || 1;
  const gws = S.boot.gameweeks.map((g) => g.number).filter((n) => n >= start).slice(0, 6);
  const rows = S.boot.clubs.map((c) => {
    const cells = gws.map((g) => S.fixtures.filter((f) => f.gw === g && (f.home_club_id === c.id || f.away_club_id === c.id)).map((f) => {
      const home = f.home_club_id === c.id; const o = home ? f.away_club_id : f.home_club_id;
      return { label: `${C(o).short_name} (${home ? 'H' : 'A'})`, d: difficulty(o, home) };
    }));
    const all = cells.flat(); const avg = all.length ? all.reduce((t, x) => t + x.d, 0) / all.length : 3;
    return { c, cells, avg };
  }).sort((a, b) => a.avg - b.avg);
  $app.innerHTML = `<h1>Fixture Difficulty Rating</h1><p class="muted small">Next ${gws.length} gameweeks. Difficulty is the opponent's club rating: 4 clubs are rated 5, then 3 each rated 4, 3, 2 and 1, following the log table after every gameweek. Clubs with the easiest run are at the top.</p>
    <div class="card flush"><div class="table-wrap"><table class="fdr-grid"><tr><th>Club</th>${gws.map((g) => `<th class="center">GW${g}</th>`).join('')}<th class="num">Avg</th></tr>
    ${rows.map((r) => `<tr><td><span class="club-dot" style="background:${r.c.color}"></span><b>${esc(r.c.short_name)}</b></td>${r.cells.map((cs) => `<td>${cs.map((x) => `<div class="fdr fdr${x.d}">${esc(x.label)}</div>`).join('') || '<span class="muted">–</span>'}</td>`).join('')}<td class="num">${r.avg.toFixed(1)}</td></tr>`).join('')}</table></div></div>
    <div class="legend-row" style="margin-top:.6rem">${[1, 2, 3, 4, 5].map((d) => `<span><i class="fdr${d}"></i>${d}</span>`).join('')}</div>`;
}

async function topPlayersOfGw(gwNum) {
  const fx = S.fixtures.filter((f) => f.gw === gwNum && f.started);
  const totals = {};
  for (const f of fx.slice(0, 8)) {
    const d = await api(`/fixtures/${f.id}`);
    d.stats.forEach((s) => { totals[s.player_id] = (totals[s.player_id] || 0) + s.points; });
  }
  return Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, pts]) => ({ ...P(id), gw_points: pts })).filter((p) => p.id);
}

function miniTable() {
  if (!S.fixtures || !S.fixtures.some((f) => f.finished || f.started)) return '';
  return `<div class="card"><div class="card-head"><h2>Log table</h2><a class="small" href="#/table">Full table →</a></div>${tableHTML(computeTable(S.fixtures).slice(0, 8), { compact: true })}</div>`;
}

function fixturesCard(gw, fixtures) {
  if (!gw) return '';
  return `<div class="card"><div class="card-head"><h2>${esc(gw.name)} fixtures</h2><a class="small" href="#/fixtures">All fixtures →</a></div>
    ${fixtures.length ? fixtures.map(fixtureRow).join('') : '<p class="muted">No fixtures yet.</p>'}</div>`;
}
/** upcoming | live | awaiting (kicked off, no result yet) | ft */
function matchState(f) {
  if (f.finished) return 'ft';
  if (f.started) return 'live';
  if (new Date(f.kickoff) <= Date.now()) return 'awaiting';
  return 'upcoming';
}
const anyLive = () => (S.fixtures || []).some((f) => ['live', 'awaiting'].includes(matchState(f)));

function fixtureRow(f) {
  const h = C(f.home_club_id), a = C(f.away_club_id);
  const st = matchState(f);
  const sc = f.home_score != null && f.started
    ? `<span class="sc ${st === 'live' ? 'live' : ''}">${f.home_score} – ${f.away_score}${st === 'live' ? `<small>${f.status === 'HT' ? 'HT' : f.elapsed ? `${f.elapsed}'` : 'LIVE'}</small>` : ''}</span>`
    : st === 'awaiting' ? '<span class="sc t">Awaiting</span>'
      : `<span class="sc t">${new Date(f.kickoff).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}</span>`;
  return `<div class="fx" data-fixture="${f.id}"><span class="h">${esc(h.name)} <span class="club-dot" style="background:${h.color}"></span></span>${sc}<span class="a"><span class="club-dot" style="background:${a.color}"></span> ${esc(a.name)}</span></div>`;
}
function bindRowLinks() { $app.querySelectorAll('[data-href]').forEach((r) => r.addEventListener('click', () => { location.hash = r.dataset.href; })); }

function playerRow(p, right = '') {
  const c = C(p.club_id);
  return `<div class="prow-item" data-info="${p.id}" style="cursor:pointer"><span class="pos ${p.position}">${p.position}</span>
    <div class="info"><b>${esc(p.name)}</b><span class="meta"><span class="club-dot" style="background:${c.color}"></span>${esc(c.short_name)} · K${money(p.price)}m</span></div>${right}</div>`;
}

/* ======================= Player info modal ======================= */
function bindPlayerInfo(root) {
  root.querySelectorAll('[data-info]').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    showPlayer(Number(el.dataset.info));
  }));
  root.querySelectorAll('[data-fixture]').forEach((el) => el.addEventListener('click', () => showFixture(Number(el.dataset.fixture))));
}

/* ---------- Player page (full screen) ---------- */
/** Fixture difficulty 1 (easy) – 5 (hard) from the opponent's league position. */
function difficulty(oppId) {
  const c = S.boot && S.boot.clubs.find((x) => x.id === oppId);
  return (c && c.rating) || 3;
}
async function playerStats() {
  if (!S.statsCache || Date.now() - S.statsCache.at > 60000) S.statsCache = { at: Date.now(), data: await api('/stats') };
  return S.statsCache.data;
}

async function showPlayer(id) {
  if (!S.priceCache || Date.now() - (S.priceAt || 0) > 60000) { S.priceCache = await api('/prices').catch(() => []); S.priceAt = Date.now(); }
  const [d, st] = await Promise.all([api(`/players/${id}`), playerStats(), S.fixtures ? null : api('/fixtures').then((f) => { S.fixtures = f; })]);
  const p = { ...P(id), ...d.player };
  const c = C(p.club_id);
  const agg = Object.fromEntries(st.players.map((x) => [x.id, x]));
  const a = agg[id] || {};
  // Rankings among players in the same position
  const peers = S.boot.players.filter((x) => x.position === p.position).map((x) => {
    const g = agg[x.id] || {};
    return { id: x.id, ppm: g.apps ? g.points / g.apps : 0, form: Number(x.form) || 0, sel: x.selected_by || 0, pts: g.points || 0 };
  });
  const rank = (k) => 1 + peers.filter((x) => x[k] > (peers.find((y) => y.id === id) || {})[k]).length;
  const ptsMatch = a.apps ? (a.points / a.apps).toFixed(1) : '0.0';
  // Team fixtures: results (with this player's points) and upcoming
  const byFixture = {}; d.history.forEach((h) => { byFixture[h.fixture_id] = h; });
  const teamFx = S.fixtures.filter((f) => f.home_club_id === p.club_id || f.away_club_id === p.club_id);
  const results = teamFx.filter((f) => f.finished && f.home_score != null).sort((x, y) => y.gw - x.gw || new Date(y.kickoff) - new Date(x.kickoff));
  const upcoming = teamFx.filter((f) => !f.finished && !f.started).sort((x, y) => new Date(x.kickoff) - new Date(y.kickoff));
  const opp = (f) => { const home = f.home_club_id === p.club_id; return { home, club: C(home ? f.away_club_id : f.home_club_id), id: home ? f.away_club_id : f.home_club_id }; };
  const ourScore = (f) => { const o = opp(f); return o.home ? [f.home_score, f.away_score] : [f.away_score, f.home_score]; };
  const resCls = (f) => { const [x, y] = ourScore(f); return x > y ? 'w' : x < y ? 'l' : 'd'; };
  const ptsOf = (f) => (byFixture[f.id] ? byFixture[f.id].points : 0);
  const fxLabel = (f) => { const o = opp(f); return `${esc(o.club.short_name)} (${o.home ? 'H' : 'A'})`; };
  const form3 = results.slice(0, 3).reverse();
  const next3 = upcoming.slice(0, 3);
  const crest = (club) => `<span class="crest">${shirt(club)}</span>`;
  const strip = `<div class="pp-strip">
      <div class="pp-col-h">Form</div><div class="pp-col-h right">Fixtures</div>
      <div class="pp-cells">${form3.map((f) => `<div class="pp-cell"><div class="tiny muted">GW${f.gw}</div>${crest(opp(f).club)}<div class="small">${fxLabel(f)}</div><div class="pp-pts">${ptsOf(f)} pt${ptsOf(f) === 1 ? '' : 's'}</div></div>`).join('') || '<div class="pp-cell muted small">No matches yet</div>'}
        ${next3.map((f) => { const o = opp(f); const dd = difficulty(o.id, o.home); return `<div class="pp-cell"><div class="tiny muted">GW${f.gw}</div>${crest(o.club)}<div class="small">${fxLabel(f)}</div><div class="fdr fdr${dd}">${dd}</div></div>`; }).join('')}</div></div>`;
  const breakdown = (h) => scoreLocal(h, p.position).map((x) => `<tr><td>${x.label}</td><td class="num">${x.value}</td><td class="num">${x.points}</td></tr>`).join('');
  const resultsTab = `<table class="pp-table"><tr><th>GW</th><th>Opponent</th><th class="center">Result</th><th class="center">Points</th><th class="center">More</th></tr>
    ${results.map((f) => { const [x, y] = ourScore(f); const h = byFixture[f.id]; return `<tr><td>${f.gw}</td><td>${crest(opp(f).club)} ${fxLabel(f)}</td><td class="center"><span class="res ${resCls(f)}">${x} - ${y}</span></td>
      <td class="center"><b>${ptsOf(f)} pt${ptsOf(f) === 1 ? '' : 's'}</b></td><td class="center"><button class="more" data-more="${f.id}">+</button></td></tr>
      <tr class="pp-more hidden" id="more-${f.id}"><td colspan="5">${h ? `<table class="breakdown"><tr><th>Statistic</th><th class="num">Value</th><th class="num">Pts</th></tr>${breakdown(h)}<tr><td><b>Total</b></td><td></td><td class="num"><b>${h.points}</b></td></tr></table>` : '<span class="muted small">Did not play.</span>'}
        <a class="small" style="cursor:pointer" data-fixture="${f.id}">Match details →</a></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">No results yet.</td></tr>'}</table>`;
  const fixturesTab = `<table class="pp-table"><tr><th>Date</th><th>GW</th><th>Opponent</th><th class="center">Difficulty</th></tr>
    ${upcoming.map((f) => { const o = opp(f); const dd = difficulty(o.id, o.home); return `<tr data-fixture="${f.id}" style="cursor:pointer"><td class="small">${new Date(f.kickoff).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' })}</td><td>${f.gw}</td><td>${crest(o.club)} ${fxLabel(f)}</td><td class="center"><span class="fdr fdr${dd}">${dd}</span></td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">No fixtures left.</td></tr>'}</table>`;
  const statRow = (label, v, k) => `<tr><td>${label}</td><td class="num"><b>${v}</b></td><td class="num tiny muted">${k ? `${rankOf(k)} of ${peers.length}` : ''}</td></tr>`;
  const statPeers = S.boot.players.filter((x) => x.position === p.position).map((x) => ({ id: x.id, ...(agg[x.id] || {}) }));
  const rankOf = (k) => 1 + statPeers.filter((x) => (x[k] || 0) > (a[k] || 0)).length;
  const per90 = a.minutes ? (((a.goals || 0) + (a.assists || 0)) / a.minutes * 90).toFixed(2) : '0.00';
  const statsTab = `<table class="pp-table">
    ${statRow('Total points', a.points || 0, 'points')}${statRow('Appearances', a.apps || 0, 'apps')}${statRow('Minutes', a.minutes || 0, 'minutes')}
    ${statRow('Goals', a.goals || 0, 'goals')}${statRow('Assists', a.assists || 0, 'assists')}${statRow('Goals + assists per 90', per90)}
    ${['GK', 'DEF', 'MID'].includes(p.position) ? statRow('Clean sheets', a.clean_sheets || 0, 'clean_sheets') : ''}
    ${['GK', 'DEF'].includes(p.position) ? statRow('Goals conceded', a.goals_conceded || 0) : ''}
    ${p.position === 'GK' ? statRow('Saves', a.saves || 0, 'saves') + statRow('Penalties saved', a.pens_saved || 0, 'pens_saved') : ''}
    ${statRow('Penalties missed', a.pens_missed || 0)}${statRow('Yellow cards', a.yellow || 0)}${statRow('Red cards', a.red || 0)}${statRow('Own goals', a.own_goals || 0)}
    ${statRow('Bonus points', a.bonus || 0, 'bonus')}${statRow('Points per million', p.price ? ((a.points || 0) / p.price).toFixed(1) : '0.0')}
    ${statRow('Selected by', `${p.selected_by || 0}%`)}</table>`;
  const gwPts = {}; d.history.forEach((h) => { gwPts[h.gw] = (gwPts[h.gw] || 0) + h.points; });
  let run = 0;
  const histRows = Object.entries(gwPts).map(([g, v]) => { run += v; return { g, v, run, mins: d.history.filter((h) => String(h.gw) === g).reduce((t, h) => t + h.minutes, 0) }; });
  const historyTab = `${vbarsHTML(histRows.map((r) => ({ label: r.g, title: `Gameweek ${r.g}`, value: r.v })))}
    <table class="pp-table"><tr><th>GW</th><th class="num">Minutes</th><th class="num">Points</th><th class="num">Season total</th></tr>
    ${histRows.slice().reverse().map((r) => `<tr><td>${r.g}</td><td class="num">${r.mins}</td><td class="num"><b>${r.v}</b></td><td class="num">${r.run}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No matches yet.</td></tr>'}</table>`;
  const inSquad = S.team && S.team.squad && S.team.squad.some((x) => x.player_id === id);
  const names = p.name.split(' '); const last = names.pop(); const first = names.join(' ');
  const posName = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' }[p.position];
  const m = modal(`<div class="pp">
    <div class="pp-hero" style="--c1:${c.color};--c2:${c.color2}">
      <button class="pp-back" data-close aria-label="Back">←</button>
      <div class="pp-shirt">${shirt(c, p.position === 'GK')}</div>
      <div class="pp-id"><div class="pp-pos">${posName}</div><div class="pp-first">${esc(first)}</div><div class="pp-last">${esc(last)}</div><div class="pp-club">${esc(c.name)}</div>
        ${p.status !== 'a' ? `<span class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}${p.news && p.news !== 'Sample player' ? ` — ${esc(p.news)}` : ''}</span>` : ''}</div>
    </div>
    <div class="pp-actions"><button class="btn ghost" data-go-club="${c.id}">Club results ↗</button>
      ${S.me ? `<button class="btn ghost" data-go-transfers>${inSquad ? 'In your squad ✓' : 'Transfer in ↗'}</button>` : ''}</div>
    <div class="pp-box pp-price"><span>Price: <b>K${money(p.price)}m</b>${(() => { const ch = (S.priceCache || []).find((x) => x.id === id); if (!ch) return ''; const d = Math.round((ch.new_price - ch.old_price) * 10) / 10; return ` <span class="chg ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} after GW${ch.gw}</span>`; })()}</span><span class="muted small">${p.total_points} pts this season</span></div>
    <div class="pp-box"><div class="pp-ranks">
      <div><div class="tiny muted">Pnts/Match</div><div class="pp-big">${ptsMatch}</div><div class="tiny">${rank('ppm')} of ${peers.length}</div></div>
      <div><div class="tiny muted">Form</div><div class="pp-big">${p.form || 0}</div><div class="tiny">${rank('form')} of ${peers.length}</div></div>
      <div><div class="tiny muted">Selected</div><div class="pp-big">${p.selected_by || 0}%</div><div class="tiny">${rank('sel')} of ${peers.length}</div></div></div>
      <div class="center" style="font-weight:800;margin-top:.4rem">Ranking for ${POS_NAME[p.position]}</div></div>
    <div class="pp-box">${strip}</div>
    <div class="pp-tabs"><button class="on" data-ptab="matches">Matches</button><button data-ptab="stats">Stats</button><button data-ptab="history">History</button></div>
    <div data-pane="matches"><div class="pp-seg"><button class="on" data-seg="results">Results</button><button data-seg="fixtures">Fixtures</button></div>
      <div class="pp-box" data-segpane="results">${resultsTab}</div><div class="pp-box hidden" data-segpane="fixtures">${fixturesTab}</div></div>
    <div data-pane="stats" class="hidden"><div class="pp-box">${statsTab}<p class="tiny muted">Rank is among all ${POS_NAME[p.position].toLowerCase()}.</p></div></div>
    <div data-pane="history" class="hidden"><div class="pp-box"><h3>Points per gameweek</h3>${historyTab}</div></div>
  </div>`, { wide: true });
  m.el.parentElement.classList.add('sheet');
  const el = m.el;
  el.querySelectorAll('[data-ptab]').forEach((b) => b.onclick = () => {
    el.querySelectorAll('[data-ptab]').forEach((x) => x.classList.toggle('on', x === b));
    el.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('hidden', x.dataset.pane !== b.dataset.ptab));
  });
  el.querySelectorAll('[data-seg]').forEach((b) => b.onclick = () => {
    el.querySelectorAll('[data-seg]').forEach((x) => x.classList.toggle('on', x === b));
    el.querySelectorAll('[data-segpane]').forEach((x) => x.classList.toggle('hidden', x.dataset.segpane !== b.dataset.seg));
  });
  el.querySelectorAll('[data-more]').forEach((b) => b.onclick = () => {
    const row = el.querySelector(`#more-${b.dataset.more}`); row.classList.toggle('hidden'); b.textContent = row.classList.contains('hidden') ? '+' : '−';
  });
  el.querySelectorAll('[data-fixture]').forEach((x) => x.onclick = () => { m.close(); showFixture(Number(x.dataset.fixture)); });
  el.querySelector('[data-go-club]').onclick = () => { m.close(); location.hash = `#/results/club-${c.id}`; };
  const gt = el.querySelector('[data-go-transfers]'); if (gt) gt.onclick = () => { m.close(); location.hash = inSquad ? '#/team' : '#/transfers'; };
}

function showFixture(id) {
  document.querySelectorAll('.modal-bg').forEach((m) => m.remove());
  location.hash = `#/match/${id}`;
}

/* ======================= Pitch ======================= */
/**
 * cells: [{p (player|null), pos, sub, badge, flagEmpty, cls, key}]
 * rows: array of arrays of cells; bench: array of cells
 */
function pitchHTML(rows, bench = null, opts = {}) {
  return `<div class="pitch-wrap">${pitchInner(rows, bench, opts)}</div>`; // one piece, so it can be shared as a picture
}
function pitchInner(rows, bench = null, { benchLabels = false } = {}) {
  const cell = (c) => {
    if (!c.p) return `<div class="pl empty ${c.cls || ''}" data-key="${c.key ?? ''}"><div class="shirt"><span class="plus">+</span></div><div class="nm">${c.pos}</div><div class="sub">Add</div></div>`;
    const club = C(c.p.club_id);
    return `<div class="pl ${c.cls || ''} st-${c.p.status}" data-key="${c.key ?? c.p.id}" title="${c.p.status !== 'a' && c.p.news ? esc(c.p.news) : ''}">
      ${c.badge ? `<span class="badge ${c.badge === 'V' ? 'v' : ''}">${c.badge}</span>` : ''}
      ${c.remove ? '<span class="x">×</span>' : c.p.status !== 'a' ? `<span class="flag ${c.p.status}">!</span>` : ''}
      <div class="shirt">${c.top ? `<span class="top">${c.top}</span>` : ''}${shirt(club, c.p.position === 'GK')}</div>
      <div class="nm">${esc(c.p.name.split(' ').slice(-1)[0])}</div><div class="sub">${c.sub ?? esc(club.short_name)}</div></div>`;
  };
  return `<div class="pitch"><svg class="pitch-lines" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true"><rect x="3" y="2" width="94" height="136" fill="none"/><rect x="22" y="2" width="56" height="24" fill="none"/><rect x="36" y="2" width="28" height="9" fill="none"/><path d="M40 26 A12 9 0 0 0 60 26" fill="none"/><line x1="3" y1="96" x2="97" y2="96"/><circle cx="50" cy="96" r="13" fill="none"/></svg>${rows.map((r) => `<div class="prow">${r.map(cell).join('')}</div>`).join('')}</div>
    ${bench ? `<div class="bench">${benchLabels ? '' : '<div class="bench-title">Substitutes</div>'}<div class="prow">${bench.map((b) => (benchLabels && b.p ? `<div class="bench-slot"><div class="bench-pos">${b.p.position}</div>${cell(b)}</div>` : cell(b))).join('')}</div></div>` : ''}`;
}

/* ======================= Player data shown on cards ======================= */
const DATA_OPTS = [['opponent', 'Opponent'], ['fdr', 'FDR'], ['price', 'Current price'], ['selling', 'Selling price'], ['form', 'Form'], ['ownership', 'Ownership'], ['points', 'Total points']];
function getDataView(dflt) { try { return localStorage.getItem('mf_dataview') || dflt; } catch { return dflt; } }
function setDataView(v) { try { localStorage.setItem('mf_dataview', v); } catch { /* ignore */ } }
function nextFixtures(clubId, fromGw, n = 3) {
  return (S.fixtures || []).filter((f) => f.gw >= fromGw && !f.finished && (f.home_club_id === clubId || f.away_club_id === clubId))
    .sort((a, b) => a.gw - b.gw || new Date(a.kickoff) - new Date(b.kickoff)).slice(0, n)
    .map((f) => { const home = f.home_club_id === clubId; const o = home ? f.away_club_id : f.home_club_id; return { gw: f.gw, label: `${C(o).short_name} (${home ? 'H' : 'A'})`, d: difficulty(o, home) }; });
}
/** HTML for the bottom bar of a player card. */
function dataSub(p, view, { gw, sell } = {}) {
  switch (view) {
    case 'fdr': { const n = nextFixtures(p.club_id, gw, 3); return `<span class="mini-fdr">${n.map((x) => `<i class="fdr${x.d}" title="GW${x.gw} ${esc(x.label)}">${x.d}</i>`).join('') || '–'}</span>`; }
    case 'price': return `K${money(p.price)}m`;
    case 'selling': return `K${money(sell && sell[p.id] != null ? sell[p.id] : p.price)}m`;
    case 'form': return String(p.form ?? 0);
    case 'ownership': return `${p.selected_by ?? 0}%`;
    case 'points': return `${p.total_points ?? 0} pts`;
    default: { const n = nextFixtures(p.club_id, gw, 2).filter((x) => x.gw === gw); return n.length ? n.map((x) => esc(x.label)).join(', ') : '–'; }
  }
}
function dataPicker(view, onSave) {
  const m = modal(`<div class="sheet-handle"></div><h2 style="font-size:1.6rem;margin:.6rem 0 1rem">Player Data</h2>
    <div class="radio-list">${DATA_OPTS.map(([k, l]) => `<label class="radio-row"><span>${l}</span><input type="radio" name="dv" value="${k}" ${k === view ? 'checked' : ''}></label>`).join('')}</div>
    <button class="btn block save-btn" id="dvSave">Save</button>`);
  m.el.parentElement.classList.add('bottom-sheet');
  m.el.querySelector('#dvSave').onclick = () => { const v = m.el.querySelector('input[name=dv]:checked').value; setDataView(v); m.close(); onSave(v); };
}
const dataLabel = (v) => (DATA_OPTS.find(([k]) => k === v) || DATA_OPTS[0])[1];
const viewBar = (mode, view) => `<div class="pts-bar"><div class="pp-seg" style="margin:0"><button class="${mode === 'pitch' ? 'on' : ''}" data-mode="pitch">Pitch</button><button class="${mode === 'list' ? 'on' : ''}" data-mode="list">List</button></div>
  <button class="btn ghost data-btn" id="dataBtn"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 5v14M3 9h3v6H3M21 9h-3v6h3"/></svg> ${dataLabel(view)} ▾</button></div>`;

/* ======================= Chips ======================= */
const chipName = (c) => ({ wildcard: 'Wildcard', bench_boost: 'Bench Boost', triple_captain: 'Triple Captain' }[c]);
const chipDesc = { wildcard: 'Unlimited free transfers this gameweek', bench_boost: 'Points from your bench count too', triple_captain: 'Captain scores triple points' };
const CHIP_ICON = {
  bench_boost: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><path d="M8 13l4-4 4 4M12 9v7"/></svg>',
  triple_captain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><text x="12" y="14.5" text-anchor="middle" font-size="7" fill="currentColor" stroke="none" font-weight="900">3C</text></svg>',
  wildcard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><path d="M12 7l1.4 2.9 3.1.4-2.3 2.2.6 3.1L12 14l-2.8 1.6.6-3.1-2.3-2.2 3.1-.4z" fill="currentColor" stroke="none"/></svg>',
};
function chipsRow(list, t) {
  const e = t.entry, active = t.gw.chip;
  return `<div class="chip-row">${list.map((c) => {
    const played = (t.chipHistory || []).find((h) => h.chip === c && h.gw !== (t.next && t.next.number));
    let st;
    if (active === c) st = c === 'wildcard' ? '<span class="chip-st on">Active</span>' : `<button class="chip-st on" data-chip="${c}" data-act="cancel">Active · Cancel</button>`;
    else if (played || e[`${c}_used`]) st = `<span class="chip-st used">Played${played ? ` GW${played.gw}` : ''}</span>`;
    else if (active) st = '<span class="chip-st used">Unavailable</span>';
    else if (c === 'wildcard' && e.unlimited_transfers) st = '<span class="chip-st used">Not needed yet</span>';
    else st = `<button class="chip-st avail" data-chip="${c}" data-act="play">Available</button>`;
    return `<div class="chip2 ${active === c ? 'active' : ''}" title="${chipDesc[c]}"><span class="ci">${CHIP_ICON[c]}</span><b>${chipName(c)}</b>${st}</div>`;
  }).join('')}</div>`;
}
function bindChips() {
  $app.querySelectorAll('[data-chip]').forEach((b) => b.onclick = async () => {
    const c = b.dataset.chip, act = b.dataset.act;
    if (act === 'play' && !await ask(`Play ${chipName(c)} this gameweek?\n\n${chipDesc[c]}.${c === 'wildcard' ? ' A wildcard cannot be cancelled.' : ''}`, { ok: `Play ${chipName(c)}`, danger: false })) return;
    try {
      await api('/my-team/chip', { method: 'POST', body: { chip: c, action: act } });
      await refreshTeam(); toast(act === 'play' ? `${chipName(c)} activated.` : `${chipName(c)} cancelled.`, 'ok');
      render(true);
    } catch (x) { toast(x.message, 'err'); }
  });
}
const gwLine = (next) => `<div class="gw-line">${esc(next.name)} <span>•</span> <b>Deadline: ${new Date(next.deadline).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></div><div class="center">${countdownEl(next.deadline)}</div>`;
const pageHead = (title, back = '#/fantasy') => `<div class="pts-head"><a class="pp-back" href="${back}" aria-label="Back">←</a><div class="pts-team">${title}</div><span></span></div>`;

/* ======================= Squad builder (create + transfers) ======================= */
/**
 * Pitch of 15 slots. Tap a player to remove them; "Add Player" opens the player list for an empty slot.
 * opts: { initialIds, original, budgetFn, title, statsHTML(ids, remaining), onConfirm(ids), autoPick, confirmLabel, chips }
 */
function squadBuilder(opts) {
  const { initialIds, budgetFn, title, onConfirm, original = null, autoPick = false } = opts;
  const rules = S.boot.rules;
  const slots = {};
  Object.keys(rules.squad).forEach((pos) => { slots[pos] = Array(rules.squad[pos]).fill(null); });
  initialIds.forEach((id) => { const p = P(id); if (p) { const i = slots[p.position].indexOf(null); if (i > -1) slots[p.position][i] = p.id; } });
  const st = { mode: 'pitch', view: getDataView('opponent') };
  const gw = S.boot.next;
  const ids = () => Object.values(slots).flat().filter(Boolean);
  const clubCount = () => { const c = {}; ids().forEach((id) => { const p = P(id); c[p.club_id] = (c[p.club_id] || 0) + 1; }); return c; };
  const sell = opts.sell || {};

  function draw() {
    const sel = ids();
    const { remaining } = budgetFn(sel);
    const cc = clubCount();
    const overClub = Object.values(cc).some((n) => n > rules.maxPerClub);
    const changes = original ? sel.filter((id) => !original.includes(id)).length : 0;
    const valid = sel.length === 15 && remaining >= 0 && !overClub && (!original || changes > 0);
    const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => slots[pos].map((id, i) => (id ? {
      p: P(id), key: `${pos}:${i}`, top: `K${money(original && original.includes(id) && sell[id] != null ? sell[id] : P(id).price)}m`,
      sub: dataSub(P(id), st.view, { gw, sell }), cls: original && !original.includes(id) ? 'new-in' : '',
    } : { p: null, pos, key: `${pos}:${i}` })));
    const listView = `<div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th class="num">Price</th><th class="num">Form</th><th class="num">Pts</th><th>${dataLabel(st.view)}</th><th></th></tr>
      ${['GK', 'DEF', 'MID', 'FWD'].map((pos) => slots[pos].map((id, i) => (id ? `<tr><td><span class="pos ${pos}">${pos}</span> <b>${esc(P(id).name)}</b> <span class="tiny muted">${esc(C(P(id).club_id).short_name)}</span></td>
        <td class="num">K${money(original && original.includes(id) && sell[id] != null ? sell[id] : P(id).price)}m</td><td class="num">${P(id).form}</td><td class="num">${P(id).total_points}</td><td>${dataSub(P(id), st.view, { gw, sell })}</td>
        <td><button class="btn sm ghost" data-rm="${pos}:${i}">Remove</button></td></tr>` : `<tr><td colspan="5" class="muted"><span class="pos ${pos}">${pos}</span> Empty</td><td><button class="btn sm" data-addslot="${pos}">Add</button></td></tr>`)).join('')).join('')}</table></div></div>`;
    $app.innerHTML = `${pageHead(title, opts.back || '#/fantasy')}
      ${gw ? gwLine(gwByNum(gw)) : ''}
      <div class="tr-stats">${opts.statsHTML(sel, remaining, changes)}</div>
      ${autoPick ? '<div class="inline" style="justify-content:center;margin-bottom:.6rem"><button class="btn ghost sm" id="auto">Auto pick</button><button class="btn ghost sm" id="reset">Reset</button></div>' : ''}
      ${viewBar(st.mode, st.view)}
      ${overClub ? `<p class="err">Max ${rules.maxPerClub} players from one club.</p>` : ''}
      ${st.mode === 'pitch' ? pitchHTML(rows) : listView}
      <div class="bottom-bar"><button class="btn white" id="addP" ${sel.length < 15 ? '' : 'disabled'}>Add Player</button>
        <button class="btn outline" id="confirm" ${valid ? '' : 'disabled'}>${opts.confirmLabel || 'Next'}</button></div>`;
    $app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { st.mode = b.dataset.mode; draw(); });
    document.getElementById('dataBtn').onclick = () => dataPicker(st.view, (v) => { st.view = v; draw(); });
    $app.querySelectorAll('.pl').forEach((el) => el.onclick = () => {
      const [pos, i] = el.dataset.key.split(':');
      const id = slots[pos][i];
      if (!id) { openList(pos); return; }
      const p = P(id);
      const m = modal(`${modalHead(esc(p.name), `<span class="pos ${p.position}">${p.position}</span> ${esc(C(p.club_id).name)} · K${money(p.price)}m`)}
        <div class="menu-list"><button class="btn red" data-a="rm">Remove</button><button class="btn ghost" data-a="info">Player information</button></div>`);
      m.el.querySelector('[data-a=rm]').onclick = () => { m.close(); slots[pos][i] = null; draw(); };
      m.el.querySelector('[data-a=info]').onclick = () => { m.close(); showPlayer(id); };
    });
    $app.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { const [pos, i] = b.dataset.rm.split(':'); slots[pos][i] = null; draw(); });
    $app.querySelectorAll('[data-addslot]').forEach((b) => b.onclick = () => openList(b.dataset.addslot));
    document.getElementById('addP').onclick = () => { const pos = ['GK', 'DEF', 'MID', 'FWD'].find((x) => slots[x].includes(null)); if (pos) openList(pos); };
    document.getElementById('confirm').onclick = () => onConfirm(ids());
    const auto = document.getElementById('auto'); if (auto) auto.onclick = () => { autoFill(slots, budgetFn); draw(); };
    const reset = document.getElementById('reset'); if (reset) reset.onclick = () => { Object.keys(slots).forEach((pos) => slots[pos].fill(null)); draw(); };
    bindChips();
  }

  function openList(pos) {
    const f = { pos, club: '', q: '', sort: 'total_points', max: '' };
    const m = modal('<div id="pl-list"></div>', { wide: true });
    const el = m.el.querySelector('#pl-list');
    const drawList = () => {
      const sel = ids(); const cc = clubCount(); const { remaining } = budgetFn(sel);
      let list = S.boot.players.filter((p) => (f.pos === 'ALL' || p.position === f.pos) && !sel.includes(p.id)
        && (!f.club || p.club_id === Number(f.club)) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())) && (!f.max || p.price <= Number(f.max)));
      list.sort((a, b) => (b[f.sort] - a[f.sort]) || (b.price - a.price));
      list = list.slice(0, 150);
      el.innerHTML = `${modalHead(`Add ${f.pos === 'ALL' ? 'a player' : POS_NAME[f.pos].toLowerCase().replace(/s$/, '')}`, `Money remaining: <b>K${money(remaining)}m</b>`)}
        <div class="tabs" style="margin-bottom:.5rem">${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<button data-p="${x}" class="${f.pos === x ? 'on' : ''}" ${slots[x].includes(null) ? '' : 'disabled'}>${x}</button>`).join('')}</div>
        <div class="inline" style="flex-wrap:nowrap"><input id="lq" placeholder="Search player" value="${esc(f.q)}" style="flex:2"><select id="lc" style="flex:1"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.short_name)}</option>`).join('')}</select></div>
        <div class="inline" style="flex-wrap:nowrap;margin:.4rem 0"><select id="ls" style="flex:1">${[['total_points', 'Total points'], ['price', 'Price'], ['form', 'Form'], ['selected_by', 'Selected by']].map(([k, l]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
          <select id="lm" style="flex:1"><option value="">Any price</option>${[4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9].map((v) => `<option ${String(v) === f.max ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="plist">${list.map((p) => {
          const c = C(p.club_id);
          const can = slots[p.position].includes(null) && (cc[p.club_id] || 0) < S.boot.rules.maxPerClub;
          const afford = p.price <= remaining + 1e-9;
          return `<div class="prow-item"><span class="pos ${p.position}">${p.position}</span>
            <div class="info" data-pinfo="${p.id}" style="cursor:pointer"><b>${esc(p.name)} ${p.status !== 'a' ? `<span class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}</span>` : ''}</b>
            <span class="meta"><span class="club-dot" style="background:${c.color}"></span>${esc(c.short_name)} · ${dataSub(p, 'opponent', { gw })} · ${p.total_points} pts · ${p.selected_by}%</span></div>
            <span class="price ${afford ? '' : 'over'}">${money(p.price)}</span>
            <button class="add" data-add="${p.id}" ${can ? '' : 'disabled'} title="${can ? (afford ? 'Add' : 'Over budget') : 'Max 3 from this club'}">+</button></div>`;
        }).join('') || '<p class="empty-state">No players match.</p>'}</div>`;
      el.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { f.pos = b.dataset.p; drawList(); });
      const q = el.querySelector('#lq'); q.oninput = debounce(() => { f.q = q.value; drawList(); const n = el.querySelector('#lq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
      el.querySelector('#lc').onchange = (e) => { f.club = e.target.value; drawList(); };
      el.querySelector('#ls').onchange = (e) => { f.sort = e.target.value; drawList(); };
      el.querySelector('#lm').onchange = (e) => { f.max = e.target.value; drawList(); };
      el.querySelectorAll('[data-pinfo]').forEach((x) => x.onclick = () => showPlayer(Number(x.dataset.pinfo)));
      el.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
        const p = P(Number(b.dataset.add)); const i = slots[p.position].indexOf(null);
        if (i < 0) return;
        slots[p.position][i] = p.id; draw();
        const nextPos = ['GK', 'DEF', 'MID', 'FWD'].find((x) => slots[x].includes(null));
        if (!nextPos) { m.close(); return; }
        if (!slots[f.pos].includes(null)) f.pos = nextPos;
        drawList();
      });
    };
    drawList();
  }
  draw();
}

function autoFill(slots, budgetFn) {
  const rules = S.boot.rules;
  for (let attempt = 0; attempt < 300; attempt++) {
    const trial = JSON.parse(JSON.stringify(slots));
    const ids = () => Object.values(trial).flat().filter(Boolean);
    let ok = true;
    for (const pos of ['FWD', 'MID', 'DEF', 'GK']) {
      for (let i = 0; i < trial[pos].length; i++) {
        if (trial[pos][i]) continue;
        const cc = {}; ids().forEach((id) => { cc[P(id).club_id] = (cc[P(id).club_id] || 0) + 1; });
        const emptyAfter = Object.values(trial).flat().filter((x) => !x).length - 1;
        const left = budgetFn(ids()).remaining - emptyAfter * 4.0;
        const options = S.boot.players.filter((p) => p.position === pos && p.status === 'a' && !ids().includes(p.id)
          && (cc[p.club_id] || 0) < rules.maxPerClub && p.price <= left);
        if (!options.length) { ok = false; break; }
        const top = options.sort((a, b) => b.price - a.price).slice(0, Math.max(6, Math.floor(options.length / 2)));
        trial[pos][i] = top[Math.floor(Math.random() * top.length)].id;
      }
      if (!ok) break;
    }
    if (ok && budgetFn(ids()).remaining >= 0) { Object.assign(slots, trial); return; }
  }
  toast('Could not auto-complete within budget — remove some expensive players.', 'err');
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ======================= Create team ======================= */
async function pageCreate() {
  await refreshTeam();
  if (S.team.entry) { location.hash = '#/team'; return; }
  if (!S.boot.next) { $app.innerHTML = '<div class="card empty-state"><h2>Registration is closed</h2><p>The season has finished or no gameweeks are set up yet.</p></div>'; return; }
  await ensureFixtures();
  const budget = S.boot.rules.budget;
  squadBuilder({
    initialIds: [], title: 'Pick your squad', autoPick: true, confirmLabel: 'Enter squad',
    budgetFn: (ids) => ({ remaining: Math.round((budget - ids.reduce((t, id) => t + P(id).price, 0)) * 10) / 10 }),
    statsHTML: (ids, remaining) => `<div><div class="n">${ids.length}/15</div><div>Players</div></div><div><div class="n">0 pts</div><div>Cost</div></div>
      <div><div class="budget ${remaining < 0 ? 'neg' : ''}">K${money(remaining)}m</div><div>Budget</div></div>`,
    onConfirm: (ids) => {
      const m = modal(`${modalHead('Name your team')}<form id="nf"><label>Team name</label><input name="team_name" maxlength="30" required placeholder="e.g. Lilongwe Legends">
        <div class="err"></div><button class="btn green block" type="submit" style="margin-top:1rem">Enter squad</button></form>`);
      m.el.querySelector('input').focus();
      m.el.querySelector('#nf').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/my-team', { method: 'POST', body: { team_name: new FormData(e.target).get('team_name'), player_ids: ids } });
          m.close(); toast('Squad entered! Now set your line-up.', 'ok');
          await refreshBoot(); location.hash = pendingJoin() ? `#/join/${pendingJoin()}` : '#/team';
        } catch (x) { m.el.querySelector('.err').textContent = x.message; }
      };
    },
  });
}

/* ======================= Pick team ======================= */
async function pageTeam() {
  await refreshTeam();
  const t = S.team;
  if (!t.entry) { location.hash = '#/create'; return; }
  if (!t.next) { $app.innerHTML = '<div class="card empty-state"><h2>The season is over</h2><a class="btn" href="#/points">See your points</a></div>'; return; }
  await ensureFixtures();
  const next = gwByNum(t.next.number);
  const order = t.picks.slice().sort((a, b) => a.slot - b.slot).map((p) => p.player_id);
  let captain = (t.picks.find((p) => p.is_captain) || {}).player_id;
  let vice = (t.picks.find((p) => p.is_vice) || {}).player_id;
  let swapFrom = null;
  let dirty = false;
  const st = { mode: 'pitch', view: getDataView('opponent') };
  const sell = Object.fromEntries(t.squad.map((x) => [x.player_id, x.selling_price]));

  const validXI = (ids) => {
    const c = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    ids.forEach((id) => c[P(id).position]++);
    return Object.entries(S.boot.rules.starting).every(([pos, [mn, mx]]) => c[pos] >= mn && c[pos] <= mx);
  };
  const canSwap = (a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (a === b) return false;
    const pa = P(a), pb = P(b);
    if ((pa.position === 'GK') !== (pb.position === 'GK')) return false;
    if (ia >= 11 && ib >= 11) return pa.position !== 'GK' && pb.position !== 'GK';
    if (ia < 11 && ib < 11) return false;
    const trial = order.slice(); trial[ia] = b; trial[ib] = a;
    return validXI(trial.slice(0, 11));
  };

  function draw() {
    const starters = order.slice(0, 11), bench = order.slice(11);
    const cell = (id) => ({
      p: P(id), key: id, badge: id === captain ? (t.gw.chip === 'triple_captain' ? 'TC' : 'C') : id === vice ? 'V' : '',
      sub: dataSub(P(id), st.view, { gw: t.next.number, sell }),
      cls: swapFrom ? (id === swapFrom ? 'selected' : canSwap(swapFrom, id) ? 'swap-target' : 'dim') : '',
    });
    const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => starters.filter((id) => P(id).position === pos).map(cell));
    const listView = `<div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th>${dataLabel(st.view)}</th><th class="num">Form</th><th class="num">Pts</th></tr>
      ${order.map((id, i) => `${i === 11 ? '<tr><td colspan="4" class="tiny muted">Substitutes</td></tr>' : ''}<tr class="click" data-pick="${id}"><td><span class="pos ${P(id).position}">${P(id).position}</span> <b>${esc(P(id).name)}</b>
        ${id === captain ? '<span class="pill">C</span>' : id === vice ? '<span class="pill">V</span>' : ''} <span class="tiny muted">${esc(C(P(id).club_id).short_name)}</span></td><td>${dataSub(P(id), st.view, { gw: t.next.number, sell })}</td><td class="num">${P(id).form}</td><td class="num">${P(id).total_points}</td></tr>`).join('')}</table></div></div>`;
    $app.innerHTML = `${pageHead('Pick Team')}
      ${gwLine(next)}
      ${chipsRow(['bench_boost', 'triple_captain', 'wildcard'], t)}
      ${viewBar(st.mode, st.view)}
      ${swapFrom ? `<p class="pill amber" style="margin-bottom:.5rem">Tap a highlighted player to swap with ${esc(P(swapFrom).name)} · <a href="#" id="cancelSwap">cancel</a></p>` : ''}
      ${st.mode === 'pitch' ? pitchHTML(rows, bench.map(cell), { benchLabels: true }) : listView}
      <div class="bottom-bar"><button class="btn white" id="save" ${dirty ? '' : 'disabled'}>Save your team</button></div>`;
    const cs = document.getElementById('cancelSwap');
    if (cs) cs.onclick = (ev) => { ev.preventDefault(); swapFrom = null; draw(); };
    $app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { st.mode = b.dataset.mode; draw(); });
    document.getElementById('dataBtn').onclick = () => dataPicker(st.view, (v) => { st.view = v; draw(); });
    $app.querySelectorAll('.pl, [data-pick]').forEach((el) => el.onclick = () => {
      const id = Number(el.dataset.key || el.dataset.pick);
      if (swapFrom) {
        if (id === swapFrom) { swapFrom = null; draw(); return; }
        if (!canSwap(swapFrom, id)) { toast('That swap breaks the formation rules.', 'err'); return; }
        const ia = order.indexOf(swapFrom), ib = order.indexOf(id);
        order[ia] = id; order[ib] = swapFrom;
        if (order.indexOf(captain) >= 11) { captain = order.slice(0, 11).find((x) => x !== vice); }
        if (order.indexOf(vice) >= 11) { vice = order.slice(0, 11).find((x) => x !== captain); }
        swapFrom = null; dirty = true; draw(); return;
      }
      const p = P(id);
      const starting = order.indexOf(id) < 11;
      const m = modal(`${modalHead(esc(p.name), `<span class="pos ${p.position}">${p.position}</span> ${esc(C(p.club_id).name)} · K${money(p.price)}m`)}
        <div class="menu-list">
          ${starting && id !== captain ? '<button class="btn" data-act="c">Make captain</button>' : ''}
          ${starting && id !== vice ? '<button class="btn ghost" data-act="v">Make vice-captain</button>' : ''}
          <button class="btn ghost" data-act="s">Substitute</button>
          <button class="btn ghost" data-act="i">Player information</button></div>`);
      m.el.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
        m.close();
        const act = b.dataset.act;
        if (act === 'c') { if (vice === id) vice = captain; captain = id; dirty = true; draw(); }
        if (act === 'v') { if (captain === id) captain = vice; vice = id; dirty = true; draw(); }
        if (act === 's') { swapFrom = id; draw(); }
        if (act === 'i') showPlayer(id);
      });
    });
    bindChips();
    document.getElementById('save').onclick = async () => {
      try {
        await api('/my-team/lineup', { method: 'POST', body: { ids: order, captain, vice } });
        dirty = false; toast('Your team has been saved.', 'ok'); draw();
      } catch (x) { toast(x.message, 'err'); }
    };
  }
  draw();
}

/* ======================= Transfers ======================= */
async function pageTransfers() {
  await refreshTeam();
  const t = S.team;
  if (!t.entry) { location.hash = '#/create'; return; }
  if (!t.next) { $app.innerHTML = '<div class="card empty-state"><h2>The season is over</h2></div>'; return; }
  await ensureFixtures();
  const e = t.entry;
  const original = t.squad.map((s) => s.player_id);
  const sell = Object.fromEntries(t.squad.map((s) => [s.player_id, s.selling_price]));
  const budget = Number(e.bank) + Object.values(sell).reduce((a, b) => a + b, 0);
  const free = e.unlimited_transfers || t.gw.chip === 'wildcard';
  const costOf = (n) => (free ? 0 : Math.max(0, n - e.free_transfers) * S.boot.rules.transferCost);
  squadBuilder({
    initialIds: original, original, sell, title: 'Transfers',
    budgetFn: (ids) => ({ remaining: Math.round((budget - ids.reduce((s, id) => s + (original.includes(id) ? sell[id] : P(id).price), 0)) * 10) / 10 }),
    statsHTML: (ids, remaining, changes) => `<div><div class="n">${free ? '∞' : Math.max(0, e.free_transfers - changes)}</div><div>Free Transfers</div></div>
      <div><div class="n">${costOf(changes)} pts</div><div>Cost</div></div>
      <div><div class="budget ${remaining < 0 ? 'neg' : ''}">K${money(remaining)}m</div><div>Budget</div></div>
      ${chipsRow(['wildcard'], t)}`,
    onConfirm: (ids) => {
      const ins = ids.filter((id) => !original.includes(id));
      const outs = original.filter((id) => !ids.includes(id));
      const cost = costOf(outs.length);
      const m = modal(`${modalHead('Confirm transfers', `${t.gw.transfers_made ? `${t.gw.transfers_made} already made this gameweek · ` : ''}${free ? 'Free transfers this gameweek' : `${e.free_transfers} free transfer${e.free_transfers === 1 ? '' : 's'}`}`)}
        <table><tr><th>Out</th><th></th><th>In</th></tr>${outs.map((o, k) => {
          const i = ins.filter((x) => P(x).position === P(o).position)[outs.filter((x, j) => j < k && P(x).position === P(o).position).length];
          return `<tr><td>${esc(P(o).name)}<div class="tiny muted">K${money(sell[o])}m</div></td><td>→</td><td>${esc(P(i).name)}<div class="tiny muted">K${money(P(i).price)}m</div></td></tr>`;
        }).join('')}</table>
        <p>Points cost: <b class="${cost ? 'err' : ''}">${cost ? `−${cost} pts` : 'Free'}</b></p>
        <div class="inline"><button class="btn green" id="go">Confirm transfers</button><button class="btn ghost" data-close>Back</button></div>`);
      m.el.querySelector('#go').onclick = async () => {
        try {
          await api('/my-team/transfers', { method: 'POST', body: { out: outs, in: ins } });
          m.close(); toast('Transfers made.', 'ok'); await refreshBoot(); location.hash = '#/team';
        } catch (x) { toast(x.message, 'err'); }
      };
    },
  });
}

/* ======================= Points ======================= */
async function pagePoints(uidArg, gwArg, viewArg) {
  const uid = Number(uidArg) || (S.me && S.me.id);
  if (!uid) { location.hash = '#/login'; return; }
  const hist = await api(`/entry/${uid}`).catch(() => null);
  if (!hist) { $app.innerHTML = `<div class="card empty-state"><h2>No team yet this season</h2><a class="btn" href="#/create">Pick your squad</a></div>${uid === (S.me && S.me.id) ? await lastSeasonCard() : ''}`; return; }
  const played = hist.history.map((h) => h.number);
  const gwNum = Number(gwArg) || played[played.length - 1];
  if (!gwNum) {
    $app.innerHTML = `<div class="card empty-state"><h2>${esc(hist.entry.team_name)}</h2><p>Points will show here after the first deadline.</p><a class="btn" href="#/team">Pick team</a></div>${uid === (S.me && S.me.id) ? await lastSeasonCard() : ''}`;
    return;
  }
  await ensureFixtures();
  const [d, st] = await Promise.all([api(`/points/${uid}/${gwNum}`), playerStats()]);
  const gw = gwByNum(gwNum);
  const view = viewArg === 'list' ? 'list' : 'pitch';
  const top = st.gwWinners.find((w) => w.gw === gwNum);
  const starters = d.picks.filter((p) => (p.slot <= 11 && !p.autoSubOut) || p.autoSubIn);
  const benchList = d.picks.filter((p) => !starters.includes(p)).sort((a, b) => a.slot - b.slot);
  const shown = (pk) => pk.points * Math.max(1, pk.multiplier);
  const cell = (pk) => ({
    p: P(pk.player_id), key: pk.player_id, badge: pk.is_captain ? (d.chip === 'triple_captain' ? 'TC' : 'C') : pk.is_vice ? 'V' : '',
    sub: `${pk.multiplier === 0 && d.chip !== 'bench_boost' ? pk.points : shown(pk)}${pk.autoSubIn ? ' ↑' : pk.autoSubOut ? ' ↓' : ''}`,
    cls: pk.autoSubIn ? 'subbed-in' : pk.autoSubOut ? 'subbed-out' : '', label: true,
  });
  const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => starters.filter((p) => p.position === pos).map(cell));
  const prev = played.filter((n) => n < gwNum).pop(), next = played.find((n) => n > gwNum);
  const h = hist.history.find((x) => x.number === gwNum) || {};
  const base = `#/points/${uid}`;
  const list = `<div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th class="num">Minutes</th><th class="num">Points</th></tr>
    ${[...starters, ...benchList].map((pk, i) => `${i === starters.length ? '<tr><td colspan="3" class="tiny muted">Substitutes</td></tr>' : ''}<tr class="click" data-pk="${pk.player_id}">
      <td><span class="pos ${pk.position}">${pk.position}</span> <b>${esc(pk.name)}</b> ${pk.is_captain ? '<span class="pill">C</span>' : pk.is_vice ? '<span class="pill">V</span>' : ''}${pk.autoSubIn ? ' <span class="pill green">Auto-sub in</span>' : pk.autoSubOut ? ' <span class="pill">Subbed out</span>' : ''} <span class="tiny muted">${esc(pk.club)}</span></td>
      <td class="num">${pk.minutes}</td><td class="num"><b>${i < starters.length || d.chip === 'bench_boost' ? shown(pk) : pk.points}</b></td></tr>`).join('')}</table></div></div>`;
  $app.innerHTML = `<div class="pts-page">
    <div class="pts-head">
      <a class="pp-back" href="${uid === (S.me && S.me.id) ? '#/fantasy' : 'javascript:history.back()'}">←</a>
      <div class="pts-team">${esc(hist.entry.team_name)}<div class="tiny">${esc(hist.entry.manager)} · <a href="#/history/${uid}">History</a></div></div><span></span>
    </div>
    <div class="pts-gw">${prev ? `<a href="${base}/${prev}/${view}" aria-label="Previous gameweek">‹</a>` : '<span></span>'}<b>${esc(gw.name)}</b>${next ? `<a href="${base}/${next}/${view}" aria-label="Next gameweek">›</a>` : '<span></span>'}</div>
    <div class="pts-sum">
      <div><div class="pts-n">${gw.avg ?? '–'}</div><div>Average</div></div>
      <div class="pts-card"><div class="pts-main"><div class="pts-n">${d.points}</div><div>Total Pts</div></div><div class="pts-chip">${d.chip ? chipName(d.chip) : d.transferCost ? `−${d.transferCost} pts transfers` : `GW rank ${h.rank ?? '–'}`}</div></div>
      <div>${top ? `<a href="#/points/${top.user_id}/${gwNum}" class="pts-hi"><div class="pts-n">${gw.highest ?? top.points}</div><div>Highest →</div></a>` : `<div class="pts-n">${gw.highest ?? '–'}</div><div>Highest</div>`}</div>
    </div>
    <div class="pts-bar"><div class="pp-seg" style="margin:0"><button class="${view === 'pitch' ? 'on' : ''}" data-go="${base}/${gwNum}/pitch">Pitch</button><button class="${view === 'list' ? 'on' : ''}" data-go="${base}/${gwNum}/list">List</button></div>
      <span class="small">Transfers ${d.transfersMade}${d.transferCost ? ` (−${d.transferCost})` : ''} · Bench ${d.benchPoints} pts</span></div>
    </div>
    ${view === 'pitch' ? `<div class="pts-pitch">${pitchHTML(rows, benchList.map(cell), { benchLabels: true })}</div><p class="tiny muted">↑ auto-sub in · ↓ auto-sub out. Tap a player for the points breakdown.</p>` : list}
    <div class="card"><h2>${esc(gw.name)} results</h2>${S.fixtures.filter((f) => f.gw === gwNum).map(fixtureRow).join('')}</div>`;
  bindGo();
  $app.querySelectorAll('.pl[data-key], [data-pk]').forEach((el) => el.onclick = () => showPickPoints(d, Number(el.dataset.key || el.dataset.pk), gwNum));
  $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
}

async function showPickPoints(d, playerId, gwNum) {
  const pk = d.picks.find((p) => p.player_id === playerId);
  const info = await api(`/players/${playerId}`);
  const rows = info.history.filter((h) => h.gw === gwNum);
  const breakdown = rows.map((r) => ({ r, b: scoreLocal(r, info.player.position) }));
  modal(`${modalHead(esc(pk.name), `${pk.club} · ${pk.position}${pk.is_captain ? ' · Captain' : pk.is_vice ? ' · Vice-captain' : ''}`)}
    ${breakdown.length ? breakdown.map(({ r, b }) => `<table class="breakdown"><tr><th>Statistic</th><th class="num">Value</th><th class="num">Pts</th></tr>
      ${b.map((x) => `<tr><td>${x.label}</td><td class="num">${x.value}</td><td class="num">${x.points}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td></td><td class="num"><b>${r.points}</b></td></tr></table>`).join('') : '<p class="muted">Did not play.</p>'}
    ${pk.multiplier > 1 ? `<p>× ${pk.multiplier} (${pk.multiplier === 3 ? 'triple captain' : 'captain'}) = <b>${pk.points * pk.multiplier} pts</b></p>` : ''}
    <button class="btn ghost" id="more">Full player profile</button>`).el.querySelector('#more').onclick = (e) => { e.target.closest('.modal-bg').remove(); showPlayer(playerId); };
}
function scoreLocal(s, pos) {
  const P2 = S.boot.rules.points; const b = [];
  const add = (label, value, pts) => { if (pts) b.push({ label, value, points: pts }); };
  if (!s.minutes) return b;
  add('Minutes played', s.minutes, s.minutes >= 60 ? P2.minutes60 : P2.minutesUnder60);
  add('Goals scored', s.goals, s.goals * P2.goal[pos]);
  add('Assists', s.assists, s.assists * P2.assist);
  if (s.minutes >= 60 && s.goals_conceded === 0) add('Clean sheet', 1, P2.cleanSheet[pos]);
  if (pos === 'GK') add('Saves', s.saves, Math.floor(s.saves / P2.savesPerPoint));
  add('Penalties saved', s.pens_saved, s.pens_saved * P2.penSaved);
  add('Penalties missed', s.pens_missed, s.pens_missed * P2.penMissed);
  if (pos === 'GK' || pos === 'DEF') add('Goals conceded', s.goals_conceded, -Math.floor(s.goals_conceded / P2.concededPerMinus));
  add('Yellow cards', s.yellow, s.yellow * P2.yellow);
  add('Red cards', s.red, s.red * P2.red);
  add('Own goals', s.own_goals, s.own_goals * P2.ownGoal);
  add('Bonus', s.bonus, s.bonus);
  return b;
}

async function pageHistory(uidArg) {
  const uid = Number(uidArg) || S.me.id;
  const d = await api(`/entry/${uid}`);
  const transfers = uid === S.me.id ? await api('/my-team/transfers') : [];
  $app.innerHTML = `<div class="card-head"><div><h1>${esc(d.entry.team_name)}</h1><div class="muted small">${esc(d.entry.manager)} · ${d.entry.total_points} pts · Overall rank ${d.entry.overall_rank}</div></div></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>GW</th><th class="num">Pts</th><th class="num">Bench</th><th class="num">GW rank</th><th class="num">Transfers</th><th>Chip</th><th class="num">Total</th></tr>
    ${d.history.map((h) => `<tr class="click" data-href="#/points/${uid}/${h.number}"><td>${h.number}</td><td class="num"><b>${h.points}</b></td><td class="num">${h.bench_points}</td><td class="num">${h.rank ?? '–'}</td><td class="num">${h.transfers_made}${h.transfer_cost ? ` (−${h.transfer_cost})` : ''}</td><td>${h.chip ? chipName(h.chip) : ''}</td><td class="num">${h.total}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No gameweeks played yet.</td></tr>'}
    </table></div></div>
    ${transfers.length ? `<div class="card flush"><div style="padding:1rem 1rem 0"><h2>Transfer history</h2></div><div class="table-wrap"><table><tr><th>GW</th><th>Out</th><th>In</th><th>Date</th></tr>
      ${transfers.map((x) => `<tr><td>${x.gw}</td><td>${esc(x.out_name)} (${money(x.price_out)})</td><td>${esc(x.in_name)} (${money(x.price_in)})</td><td>${fmtDate(x.created_at)}</td></tr>`).join('')}</table></div></div>` : ''}`;
  bindRowLinks();
}

/* ======================= Leagues ======================= */
async function pageLeagues() {
  await refreshTeam();
  const leagues = await api('/leagues');
  $app.innerHTML = `<h1>Leagues</h1>
    <div class="split">
      <div class="card flush"><div class="table-wrap"><table><tr><th>League</th><th class="num">Teams</th><th class="num">Your rank</th></tr>
        <tr class="click" data-href="#/league/overall"><td><b>Overall</b><div class="tiny muted">Everyone playing</div></td><td class="num">${S.boot.totalTeams}</td><td class="num">${S.team.entry ? S.team.entry.overall_rank : '–'}</td></tr>
        ${leagues.map((l) => `<tr class="click" data-href="#/league/${l.id}"><td><b>${esc(l.name)}</b>${l.code ? `<div class="tiny muted">Code: ${l.code}</div>` : ''}</td><td class="num">${l.members}</td><td class="num">${l.my_rank ?? '–'}</td></tr>`).join('')}
      </table></div></div>
      <div>
        <div class="card"><h2>Join a league</h2><form id="jf" class="inline" style="flex-wrap:nowrap"><input name="code" placeholder="League code" required style="flex:1;text-transform:uppercase"><button class="btn" type="submit">Join</button></form></div>
        <div class="card"><h2>Create a league</h2><p class="muted small">Invite friends with the code you'll get.</p>
          <form id="cf"><input name="name" placeholder="League name" maxlength="40" required>
          <label>Scoring starts from</label><select name="start_gw">${S.boot.gameweeks.filter((g) => !g.is_finished).map((g) => `<option value="${g.number}">${esc(g.name)}</option>`).join('')}<option value="1">Gameweek 1 (whole season)</option></select>
          <button class="btn green block" type="submit" style="margin-top:.8rem">Create league</button></form></div>
      </div>
    </div>`;
  bindRowLinks();
  document.getElementById('jf').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/leagues/join', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(`Joined ${r.league.name}.`, 'ok'); location.hash = `#/league/${r.league.id}`; } catch (x) { toast(x.message, 'err'); }
  };
  document.getElementById('cf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const l = await api('/leagues', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      modal(`${modalHead('League created')}<p>Share this code so friends can join <b>${esc(l.name)}</b>:</p><div class="pts-big center" style="letter-spacing:.2em">${l.code}</div>
        <div class="inline" style="margin-top:1rem"><button class="btn" id="share">Share invite</button><a class="btn ghost" href="#/league/${l.id}" data-close>Open league</a></div>`)
        .el.querySelector('#share').onclick = () => shareCode(l);
      pageLeagues();
    } catch (x) { toast(x.message, 'err'); }
  };
}
function shareCode(l) {
  const url = `${location.origin}/join/${l.code}`;
  const text = `Join my Maravvi Fantasy league "${l.name}" — code ${l.code}. Tap to join: ${url}`;
  if (navigator.share) navigator.share({ title: 'Maravvi Fantasy', text }).catch(() => {});
  else { navigator.clipboard.writeText(text); toast('Invite copied.', 'ok'); }
}

async function overallOverview() {
  const st = await api('/stats');
  const m = st.managers;
  const played = S.boot.gameweeks.filter((g) => new Date(g.deadline) <= Date.now() && g.avg != null);
  if (!m.teams) return '';
  const best = st.gwWinners.slice().sort((a, b) => b.points - a.points)[0];
  const wins = {}; st.gwWinners.forEach((w) => { wins[w.user_id] = wins[w.user_id] || { ...w, n: 0 }; wins[w.user_id].n++; });
  const most = Object.values(wins).sort((a, b) => b.n - a.n)[0];
  const tile = (v, l) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  return `<div class="grid g4" style="margin-bottom:1rem">${tile(m.teams, 'Managers')}${tile(m.top_total ?? 0, 'Leader\'s points')}${tile(m.avg_total ?? 0, 'Average total')}${tile(best ? best.points : '–', 'Best gameweek score')}</div>
    <div class="grid g2">
      <div class="card"><h2>Points per gameweek</h2>${lineChart('ovChart', played.map((g) => g.number), [{ name: 'Average', values: played.map((g) => g.avg) }, { name: 'Highest', values: played.map((g) => g.highest) }].concat(st.myHistory.length ? [{ name: 'You', values: played.map((g) => (st.myHistory.find((h) => h.gw === g.number) || {}).points ?? null) }] : []))}</div>
      <div class="card"><h2>Gameweek winners</h2>${st.gwWinners.length ? `<div class="table-wrap" style="max-height:260px"><table><tr><th>GW</th><th>Team</th><th class="num">Pts</th></tr>
        ${st.gwWinners.slice().reverse().map((w) => `<tr class="click" data-href="#/points/${w.user_id}/${w.gw}"><td>${w.gw}</td><td><b>${esc(w.team_name)}</b><div class="tiny muted">${esc(w.manager)}</div></td><td class="num"><b>${w.points}</b></td></tr>`).join('')}</table></div>
        ${most && most.n > 1 ? `<p class="small">Most gameweek wins: <b>${esc(most.team_name)}</b> (${most.n})</p>` : ''}` : '<p class="muted small">No gameweeks played yet.</p>'}</div>
    </div>`;
}

/* Invite link: #/join/CODE → prompt with league details */
const JOIN_KEY = 'mf_join';
function pendingJoin() { try { return localStorage.getItem(JOIN_KEY); } catch { return null; } }
function setPendingJoin(c) { try { c ? localStorage.setItem(JOIN_KEY, c) : localStorage.removeItem(JOIN_KEY); } catch {} }
/** After logging in or signing up: go to the next page, or redraw this one if the address is already there
 * (the login form also appears on pages such as #/fantasy, and setting the same address changes nothing). */
function goAfterAuth() {
  const next = afterAuthRoute();
  renderChrome();
  if (location.hash === next) render(); else location.hash = next;
}
function afterAuthRoute() { const c = pendingJoin(); return c ? `#/join/${c}` : (S.team && S.team.entry ? '#/fantasy' : '#/create'); }

async function pageJoin(code) {
  code = String(code || '').toUpperCase();
  let l;
  try { l = await api(`/leagues/invite/${encodeURIComponent(code)}`); }
  catch (x) { setPendingJoin(null); $app.innerHTML = `<div class="card empty-state"><h2>Invite not found</h2><p>${esc(x.message)}</p><a class="btn" href="#/leagues">My leagues</a></div>`; return; }
  if (l.member) { setPendingJoin(null); toast(`You're already in ${l.name}.`, 'ok'); location.hash = `#/league/${l.id}`; return; }
  setPendingJoin(code);
  await pageHome().catch(() => {});
  const startGw = l.start_gw > 1 ? `Scoring starts from Gameweek ${l.start_gw}` : 'Scoring from Gameweek 1';
  const action = !S.me
    ? `<p class="small muted">Log in or create a free account to join. You'll come straight back to this invite.</p>
       <div class="inline"><a class="btn" href="#/register" data-close>Create account</a><a class="btn ghost" href="#/login" data-close>Log in</a></div>`
    : !l.hasTeam
      ? `<p class="small muted">Pick your 15-player squad first, then you'll join ${esc(l.name)} automatically.</p>
         <div class="inline"><a class="btn" href="#/create" data-close>Pick your squad</a><button class="btn ghost" data-close data-nojoin>Not now</button></div>`
      : `<div class="inline"><button class="btn" id="doJoin">Join league</button><button class="btn ghost" data-close data-nojoin>Not now</button></div>`;
  const m = modal(`${modalHead('League invite', 'You\'ve been invited to join')}
    <div class="inv-card"><div class="inv-ic">🏆</div><div><div class="inv-name">${esc(l.name)}</div>
      <div class="small muted">Created by ${esc(l.owner || 'a manager')}</div></div></div>
    <dl class="kv"><dt>League code</dt><dd><b style="letter-spacing:.15em">${esc(l.code)}</b></dd>
      <dt>Managers</dt><dd>${l.members}</dd><dt>Type</dt><dd>Classic, private</dd><dt>Scoring</dt><dd>${startGw}</dd></dl>
    ${l.top.length ? `<h3>Top of the table</h3>${l.top.map((t, i) => `<div class="inv-row"><span>${['🥇', '🥈', '🥉'][i]} <b>${esc(t.team_name)}</b> <span class="tiny muted">${esc(t.manager)}</span></span><b>${t.total_points}</b></div>`).join('')}` : ''}
    <div style="margin-top:1rem">${action}</div>`);
  m.el.querySelectorAll('[data-nojoin]').forEach((b) => b.addEventListener('click', () => setPendingJoin(null)));
  const j = m.el.querySelector('#doJoin');
  if (j) j.onclick = async () => {
    j.disabled = true;
    try { const r = await api('/leagues/join', { method: 'POST', body: { code } }); setPendingJoin(null); m.close(); toast(`Welcome to ${r.league.name}!`, 'ok'); location.hash = `#/league/${r.league.id}`; }
    catch (x) { toast(x.message, 'err'); j.disabled = false; }
  };
}

async function pageLeague(id, pageArg) {
  const page = Number(pageArg) || 1;
  const d = await api(id === 'overall' ? `/leagues/overall?page=${page}` : `/leagues/${id}?page=${page}`);
  const overview = id === 'overall' && page === 1 ? await overallOverview() : '';
  const l = d.league;
  const isOwner = S.me && l.owner_id === S.me.id;
  $app.innerHTML = `<div class="card-head"><div><h1>${esc(l.name)}</h1><div class="muted small">Scoring from Gameweek ${l.start_gw}${l.code ? ` · Code <b>${l.code}</b>` : ''}</div></div>
      <div class="inline">${l.code ? '<button class="btn ghost sm" id="share">Invite</button>' : ''}${id !== 'overall' && !isOwner ? '<button class="btn ghost sm" id="leave">Leave</button>' : ''}${isOwner ? '<button class="btn red sm" id="del">Delete</button>' : ''}</div></div>
    ${overview}${overview ? '<h2>Standings</h2>' : ''}
    <div class="card flush"><div class="table-wrap"><table><tr><th class="num">Rank</th><th>Team & manager</th><th class="num">GW</th><th class="num">Total</th>${isOwner ? '<th></th>' : ''}</tr>
      ${d.standings.map((s) => `<tr class="click ${S.me && s.user_id === S.me.id ? 'me' : ''}" data-href="#/points/${s.user_id}"><td class="num">${s.rank}</td><td><b>${esc(s.team_name)}</b><div class="tiny muted">${esc(s.manager)}</div></td><td class="num">${s.gw_points}</td><td class="num"><b>${s.total}</b></td>
        ${isOwner ? `<td>${s.user_id !== S.me.id ? `<button class="btn ghost sm" data-kick="${s.user_id}">Remove</button>` : ''}</td>` : ''}</tr>`).join('') || '<tr><td colspan="4" class="muted">No teams yet.</td></tr>'}
    </table></div></div>
    <div class="inline">${page > 1 ? `<a class="btn ghost sm" href="#/league/${id}/${page - 1}">‹ Previous</a>` : ''}${d.standings.length === 50 ? `<a class="btn ghost sm" href="#/league/${id}/${page + 1}">Next ›</a>` : ''}</div>`;
  $app.querySelectorAll('[data-href]').forEach((r) => r.addEventListener('click', (e) => { if (!e.target.closest('button')) location.hash = r.dataset.href; }));
  const sh = document.getElementById('share'); if (sh) sh.onclick = () => shareCode(l);
  const lv = document.getElementById('leave');
  if (lv) lv.onclick = async () => { if (await ask('Leave this league?')) { await api(`/leagues/${id}/leave`, { method: 'POST' }); location.hash = '#/leagues'; } };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => { if (await ask('Delete this league?\n\nIt is removed for every member.')) { await api(`/leagues/${id}`, { method: 'DELETE' }); location.hash = '#/leagues'; } };
  $app.querySelectorAll('[data-kick]').forEach((b) => b.onclick = async () => {
    if (await ask('Remove this team from the league?')) { await api(`/leagues/${id}/members/${b.dataset.kick}`, { method: 'DELETE' }); pageLeague(id, page); }
  });
}

/* ======================= Fixtures, results, table, match ======================= */
function computeTable(fixtures, { includeLive = true } = {}) {
  const rows = {};
  S.boot.clubs.forEach((c) => { rows[c.id] = { club: c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] }; });
  const played = fixtures.filter((f) => f.home_score != null && (f.finished || (includeLive && f.started)))
    .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
  for (const f of played) {
    const h = rows[f.home_club_id], a = rows[f.away_club_id];
    if (!h || !a) continue;
    h.p++; a.p++; h.gf += f.home_score; h.ga += f.away_score; a.gf += f.away_score; a.ga += f.home_score;
    const res = f.home_score > f.away_score ? ['W', 'L'] : f.home_score < f.away_score ? ['L', 'W'] : ['D', 'D'];
    [[h, res[0]], [a, res[1]]].forEach(([r, x]) => { r[x === 'W' ? 'w' : x === 'D' ? 'd' : 'l']++; r.pts += x === 'W' ? 3 : x === 'D' ? 1 : 0; r.form.push({ x, f }); });
  }
  const list = Object.values(rows).map((r) => ({ ...r, gd: r.gf - r.ga, form: r.form.slice(-5) }));
  list.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.club.name.localeCompare(b.club.name));
  list.forEach((r, i) => { r.pos = i + 1; });
  return list;
}
const formPill = ({ x, f }) => `<span class="form ${x}" title="${esc(C(f.home_club_id).short_name)} ${f.home_score}-${f.away_score} ${esc(C(f.away_club_id).short_name)}">${x}</span>`;

// Top 3 qualify for CAF competitions, bottom 3 are relegated. Counted from the whole league, so a shortened table
// (the home page shows the top 8) doesn't mark its last rows as relegation.
const CAF_PLACES = 3, RELEGATED = 3;
function tableHTML(list, { compact = false, highlight = [] } = {}) {
  // Number 1: champions once every match is played, leaders until then
  const over = !!(S.fixtures && S.fixtures.length && S.fixtures.every((f) => f.finished));
  const n = S.fixtures && S.fixtures.length ? new Set(S.fixtures.flatMap((f) => [f.home_club_id, f.away_club_id])).size : list.length;
  return `<div class="table-wrap"><table class="logtable"><tr><th class="num">#</th><th>Club</th><th class="num">P</th>${compact ? '' : '<th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">GF</th><th class="num">GA</th>'}<th class="num">GD</th><th class="num">Pts</th>${compact ? '' : '<th>Form</th>'}</tr>
    ${list.map((r) => `<tr class="click ${highlight.includes(r.club.id) ? 'me' : ''} ${r.pos <= CAF_PLACES ? 'zone-top' : r.pos > n - RELEGATED ? 'zone-rel' : ''}" data-href="#/results/club-${r.club.id}">
      <td class="num">${r.pos}</td><td><span class="club-dot" style="background:${r.club.color}"></span><b>${esc(compact ? r.club.short_name : r.club.name)}</b>${r.pos === 1 && r.p ? `<span class="champ">🏆 ${over ? 'Champions' : 'Leaders'}</span>` : ''}</td>
      <td class="num">${r.p}</td>${compact ? '' : `<td class="num">${r.w}</td><td class="num">${r.d}</td><td class="num">${r.l}</td><td class="num">${r.gf}</td><td class="num">${r.ga}</td>`}
      <td class="num">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="num"><b>${r.pts}</b></td>${compact ? '' : `<td>${r.form.map(formPill).join('')}</td>`}</tr>`).join('')}
    </table></div>`;
}

/** Which clubs play twice (double) or not at all (blank) in a gameweek. */
function gwShape(gwNum) {
  const cnt = {}; S.boot.clubs.forEach((c) => { cnt[c.id] = 0; });
  (S.fixtures || []).filter((f) => f.gw === gwNum).forEach((f) => { cnt[f.home_club_id]++; cnt[f.away_club_id]++; });
  const dbl = S.boot.clubs.filter((c) => cnt[c.id] > 1), blank = S.boot.clubs.filter((c) => cnt[c.id] === 0);
  const html = (dbl.length ? `<p class="small"><span class="pill green">Double gameweek</span> ${dbl.map((c) => esc(c.name)).join(', ')}</p>` : '')
    + (blank.length ? `<p class="small"><span class="pill">Blank</span> ${blank.map((c) => esc(c.name)).join(', ')}</p>` : '');
  return { dbl, blank, cnt, html };
}

async function pageMatches(tab, arg) {
  S.fixtures = await api('/fixtures');
  const gws = S.boot.gameweeks;
  const clubFilter = arg && arg.startsWith('club-') ? Number(arg.slice(5)) : null;
  const tabs = `<div class="tabs">${[['fixtures', 'Fixtures'], ['results', 'Results'], ['table', 'Log table']].map(([k, l]) => `<button data-go="#/${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const clubSel = `<select id="clubSel" style="width:auto"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${c.id === clubFilter ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
  const live = anyLive() ? '<span class="pill red">● Live — updates every 30 seconds</span>' : '';
  let body = '';

  if (tab === 'table') {
    const list = computeTable(S.fixtures);
    const played = S.fixtures.filter((f) => f.finished).length;
    body = `<div class="card flush">${tableHTML(list)}</div>
      <p class="tiny muted">${played} of ${S.fixtures.length} matches played. Win 3 pts, draw 1. Sorted by points, then goal difference, then goals scored.
      🏆 1st: champions &nbsp; <span class="legend top"></span> Top 3: CAF qualification &nbsp; <span class="legend rel"></span> Bottom 3: relegation. Tap a club to see its results.</p>`;
  } else if (tab === 'results' || clubFilter) {
    const list = S.fixtures.filter((f) => (f.finished || f.started) && (!clubFilter || f.home_club_id === clubFilter || f.away_club_id === clubFilter))
      .sort((a, b) => new Date(b.kickoff) - new Date(a.kickoff));
    const upcoming = clubFilter ? S.fixtures.filter((f) => !f.finished && !f.started && (f.home_club_id === clubFilter || f.away_club_id === clubFilter)) : [];
    const byGw = {};
    list.forEach((f) => { (byGw[f.gw] ||= []).push(f); });
    if (clubFilter) {
      const row = computeTable(S.fixtures).find((r) => r.club.id === clubFilter);
      body = `<div class="card"><div class="inline" style="justify-content:space-between"><h2 style="margin:0"><span class="club-dot" style="background:${C(clubFilter).color}"></span>${esc(C(clubFilter).name)}</h2>
        <span>Position <b>${row.pos}</b> · ${row.p} played · <b>${row.pts} pts</b> · ${row.w}W ${row.d}D ${row.l}L · ${row.form.map(formPill).join('')}</span></div></div>`;
      if (upcoming.length) body += `<div class="card"><h2>Upcoming</h2>${upcoming.slice(0, 5).map((f) => `<div class="tiny muted">GW${f.gw} · ${fmtDate(f.kickoff)}</div>${fixtureRow(f)}`).join('')}</div>`;
    }
    body += Object.keys(byGw).sort((a, b) => b - a).map((g) => `<div class="card"><h3>${esc(gwByNum(Number(g))?.name || `Gameweek ${g}`)}</h3>${byGw[g].map(fixtureRow).join('')}</div>`).join('')
      || '<div class="card empty-state">No results yet.</div>';
  } else {
    if (!gws.length) { $app.innerHTML = `<h1>Fixtures</h1>${tabs}<div class="card empty-state"><h2>No fixtures yet</h2></div>`; bindGo(); return; }
    const gwNum = Number(arg) || S.boot.next || S.boot.current || 1;
    const gw = gwByNum(gwNum) || gws[0];
    const list = S.fixtures.filter((f) => f.gw === gw.number);
    const days = {};
    list.forEach((f) => { (days[fmtDay(f.kickoff)] ||= []).push(f); });
    const i = gws.indexOf(gw);
    const open = new Date(gw.deadline) > Date.now();
    body = `<div class="card"><div class="card-head"><div class="inline">${i > 0 ? `<a class="btn ghost sm" href="#/fixtures/${gws[i - 1].number}">‹</a>` : ''}
        <select id="gwSel" style="width:auto">${gws.map((g) => `<option value="${g.number}" ${g === gw ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
        ${i < gws.length - 1 ? `<a class="btn ghost sm" href="#/fixtures/${gws[i + 1].number}">›</a>` : ''}</div>
        <div class="small">${open ? `Deadline ${fmtDate(gw.deadline)} ${countdownEl(gw.deadline)}` : `<span class="muted">Deadline passed · ${fmtDate(gw.deadline)}</span>`}</div></div>
      ${gwShape(gw.number).html}
      ${Object.entries(days).map(([day, fx]) => `<h3 style="margin-top:.8rem">${day}</h3>${fx.map(fixtureRow).join('')}`).join('') || '<p class="muted">No fixtures in this gameweek.</p>'}</div>`;
  }
  $app.innerHTML = `<div class="card-head"><h1>${tab === 'table' ? 'FDH Bank Premiership table' : tab === 'results' || clubFilter ? 'Results' : 'Fixtures'}</h1><div class="inline">${live}${tab !== 'table' ? clubSel : ''}</div></div>${tabs}${body}`;
  bindGo();
  bindRowLinks();
  const gs = document.getElementById('gwSel'); if (gs) gs.onchange = (e) => { location.hash = `#/fixtures/${e.target.value}`; };
  const cs = document.getElementById('clubSel'); if (cs) cs.onchange = (e) => { location.hash = e.target.value ? `#/results/club-${e.target.value}` : `#/${tab}`; };
  $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
}
function bindGo() { $app.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { location.hash = b.dataset.go; }); }

async function pageMatch(id) {
  if (!S.fixtures) S.fixtures = await api('/fixtures');
  const d = await api(`/fixtures/${id}`);
  const f = d.fixture, h = C(f.home_club_id), a = C(f.away_club_id);
  const st = matchState(f);
  const side = (clubId) => d.stats.filter((s) => s.club_id === clubId);
  const table = computeTable(S.fixtures);
  const rowOf = (cid) => table.find((r) => r.club.id === cid);
  const lineup = (clubId) => {
    const list = side(clubId).filter((s) => s.minutes > 0).sort((x, y) => y.minutes - x.minutes);
    const xi = list.slice(0, 11).sort((x, y) => POS_ORDER[x.position] - POS_ORDER[y.position]);
    const subs = list.slice(11);
    const line = (s) => `<div class="lu" data-info="${s.player_id}"><span class="pos ${s.position}">${s.position}</span> <span class="nm">${esc(s.name)}</span>
      <span class="ev">${'⚽'.repeat(s.goals)}${s.own_goals ? '<span title="Own goal">⚽OG</span>' : ''}${s.assists ? `<span title="Assists">🅰${s.assists > 1 ? s.assists : ''}</span>` : ''}${s.yellow ? '<span class="card-y"></span>' : ''}${s.red ? '<span class="card-r"></span>' : ''}</span>
      <span class="tiny muted">${s.minutes}'</span><b class="pts">${s.points}</b></div>`;
    return `${xi.map(line).join('')}${subs.length ? `<div class="tiny muted" style="margin:.5rem 0 .2rem">Substitutes used</div>${subs.map(line).join('')}` : ''}` || '<p class="muted small">Line-up not available yet.</p>';
  };
  const events = (clubId) => {
    const s = side(clubId);
    const items = [];
    s.filter((x) => x.goals).forEach((x) => items.push(`⚽ ${esc(x.name)}${x.goals > 1 ? ` ×${x.goals}` : ''}`));
    // own goals by the other side count for this club
    d.stats.filter((x) => x.club_id !== clubId && x.own_goals).forEach((x) => items.push(`⚽ ${esc(x.name)} (OG)`));
    s.filter((x) => x.pens_missed).forEach((x) => items.push(`✖ ${esc(x.name)} (pen missed)`));
    s.filter((x) => x.red).forEach((x) => items.push(`<span class="card-r"></span> ${esc(x.name)}`));
    return items.join('<br>') || '';
  };
  const sum = (clubId, k) => side(clubId).reduce((t, x) => t + x[k], 0);
  const statRow = (label, k) => { const x = sum(h.id, k), y = sum(a.id, k); return (x || y) ? `<tr><td class="num">${x}</td><td class="center muted">${label}</td><td>${y}</td></tr>` : ''; };
  const prev = S.fixtures.filter((x) => x.id !== f.id && x.finished && ((x.home_club_id === h.id && x.away_club_id === a.id) || (x.home_club_id === a.id && x.away_club_id === h.id)));
  const others = S.fixtures.filter((x) => x.gw === f.gw && x.id !== f.id);
  const top = d.stats.slice(0, 5);
  const status = st === 'ft' ? '<span class="pill green">Full time</span>' : st === 'live' ? `<span class="pill red">● ${f.status === 'HT' ? 'Half time' : f.elapsed ? `Live ${f.elapsed}'` : 'Live'}</span>` : st === 'awaiting' ? '<span class="pill amber">Kicked off — awaiting result</span>' : '<span class="pill">Upcoming</span>';
  const clubHead = (c) => { const r = rowOf(c.id); return `<div class="mt-club" data-go="#/results/club-${c.id}"><div class="shirt">${shirt(c)}</div><b>${esc(c.name)}</b><div class="tiny muted">${r.pos}${['th', 'st', 'nd', 'rd'][(r.pos % 100 > 10 && r.pos % 100 < 14) ? 0 : Math.min(r.pos % 10, 4) % 4] || 'th'} · ${r.pts} pts</div><div>${r.form.map(formPill).join('')}</div></div>`; };

  $app.innerHTML = `<a href="#/fixtures/${f.gw}" class="small">‹ Gameweek ${f.gw} fixtures</a>
    <div class="card match-head">
      <div class="center small muted">FDH Bank Premiership · Gameweek ${f.gw} · ${fmtDate(f.kickoff)}${f.venue ? ` · ${esc(f.venue)}` : ''}</div>
      <div class="mt-grid">${clubHead(h)}
        <div class="mt-score">${f.home_score != null && f.started ? `${f.home_score}<span>–</span>${f.away_score}` : `<span class="kick">${new Date(f.kickoff).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}</span>`}<div>${status}</div></div>
        ${clubHead(a)}</div>
      <div class="mt-grid ev-row"><div class="right small">${events(h.id)}</div><div></div><div class="small">${events(a.id)}</div></div>
      ${st === 'upcoming' ? `<div class="center small" style="margin-top:.6rem">Kick-off in ${countdownEl(f.kickoff)}</div>` : ''}
      ${f.status === 'PST' ? '<div class="center"><span class="pill amber">Postponed</span></div>' : ''}
    </div>
    ${Array.isArray(f.events) && f.events.length ? `<div class="card"><h2>Timeline</h2>${f.events.map((e) => {
      const icon = /goal/i.test(e.type) ? (/missed/i.test(e.detail) ? '✖' : '⚽') : /card/i.test(e.type) ? (/red|second/i.test(e.detail) ? '<span class="card-r"></span>' : '<span class="card-y"></span>') : /subst/i.test(e.type) ? '⇄' : '•';
      const text = `${icon} <b>${esc(e.player || '')}</b>${e.assist ? ` <span class="muted">(${/subst/i.test(e.type) ? '' : 'assist '}${esc(e.assist)})</span>` : ''} <span class="tiny muted">${esc(e.detail || '')}</span>`;
      return `<div class="tl ${e.club}"><span class="tl-min">${e.min}${e.extra ? `+${e.extra}` : ''}'</span><div>${text}</div></div>`;
    }).join('')}</div>` : ''}
    ${d.stats.length ? `<div class="split">
      <div><div class="card"><h2>Line-ups & fantasy points</h2><div class="grid g2"><div><h3>${esc(h.short_name)}</h3>${lineup(h.id)}</div><div><h3>${esc(a.short_name)}</h3>${lineup(a.id)}</div></div>
        <p class="tiny muted">Starting XI shown as the 11 players with most minutes. ⚽ goal · 🅰 assist · yellow/red cards · number = fantasy points.</p></div></div>
      <div>
        <div class="card"><h2>Match stats</h2><table class="mstats">${statRow('Goals', 'goals')}${statRow('Assists', 'assists')}${statRow('Saves', 'saves')}${statRow('Yellow cards', 'yellow')}${statRow('Red cards', 'red')}${statRow('Penalties saved', 'pens_saved')}${statRow('Penalties missed', 'pens_missed')}${statRow('Own goals', 'own_goals')}</table></div>
        <div class="card"><h2>Top fantasy performers</h2>${top.map((s) => playerRow({ ...P(s.player_id), ...s, id: s.player_id }, `<b>${s.points} pts${s.bonus ? ` <span class="pill green">+${s.bonus} bonus</span>` : ''}</b>`)).join('')}</div>
      </div></div>` : `<div class="card"><p class="muted">${st === 'upcoming' ? 'Line-ups, scorers and fantasy points appear here once the match is played.' : 'The result and player stats will appear here shortly.'}</p></div>`}
    <div class="grid g2">
      <div class="card"><h2>Table</h2>${tableHTML(table, { compact: true, highlight: [h.id, a.id] })}</div>
      <div>${prev.length ? `<div class="card"><h2>Head to head this season</h2>${prev.map(fixtureRow).join('')}</div>` : ''}
        <div class="card"><h2>Other Gameweek ${f.gw} matches</h2>${others.map(fixtureRow).join('')}</div></div>
    </div>`;
  bindGo(); bindRowLinks(); bindPlayerInfo($app);
  $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
}

/* ======================= Stats centre ======================= */
const SERIES = ['#257de0', '#f47230', '#00b894']; // validated categorical slots 1-3

/** Horizontal bar list: one hue, value labels, hover title. */
function hbars(items, { fmt = (v) => v, onClick = 'info' } = {}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return `<div class="hbars">${items.map((i) => `<div class="hb" ${i.id ? `data-${onClick}="${i.id}"` : ''} title="${esc(i.label)}: ${fmt(i.value)}">
    <div class="hb-l"><b>${esc(i.label)}</b>${i.sub ? `<span class="tiny muted"> ${esc(i.sub)}</span>` : ''}</div>
    <div class="hb-track"><div class="hb-bar" style="width:${Math.max(2, (i.value / max) * 100)}%"></div></div>
    <div class="hb-v">${fmt(i.value)}</div></div>`).join('') || '<p class="muted small">No data yet.</p>'}</div>`;
}

/** Line chart with crosshair tooltip. series: [{name, values:[...]}], labels: [...] */
function lineChart(id, labels, series, { height = 220 } = {}) {
  if (!labels.length) return '<p class="muted small">No gameweeks played yet.</p>';
  const W = 640, H = height, L = 34, R = 12, T = 12, B = 26;
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const max = Math.max(10, Math.ceil(Math.max(...all) / 10) * 10);
  const x = (i) => L + (labels.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (labels.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => { const v = Math.round(max * f); return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${v}</text>`; }).join('');
  const step = Math.ceil(labels.length / 12);
  const xl = labels.map((l, i) => (i % step === 0 || i === labels.length - 1 ? `<text x="${x(i)}" y="${H - 6}" class="ax" text-anchor="middle">${l}</text>` : '')).join('');
  const lines = series.map((s, k) => {
    const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
    return `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${SERIES[k]}" stroke-width="2" stroke-linejoin="round"/>
      ${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${SERIES[k]}" stroke="var(--card)" stroke-width="2"/>`).join('')}`;
  }).join('');
  const legend = series.length > 1 ? `<div class="legend-row">${series.map((s, k) => `<span><i style="background:${SERIES[k]}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  setTimeout(() => {
    const el = document.getElementById(id); if (!el) return;
    const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cross = el.querySelector('.cross');
    svg.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
      let i = Math.round(((px - L) / (W - L - R)) * (labels.length - 1)); i = Math.max(0, Math.min(labels.length - 1, i));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.display = '';
      tip.innerHTML = `<b>GW ${labels[i]}</b>${series.map((s, k) => `<div><i style="background:${SERIES[k]}"></i>${esc(s.name)}: <b>${s.values[i] ?? '–'}</b></div>`).join('')}`;
      tip.style.display = 'block'; tip.style.left = `${Math.min(r.width - 150, Math.max(0, (x(i) / W) * r.width + 10))}px`;
    });
    svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; cross.style.display = 'none'; });
  });
  return `<div class="chart" id="${id}">${legend}<div style="position:relative"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.name).join(', '))} by gameweek">${grid}${xl}
    <line class="cross" y1="${T}" y2="${H - B}" style="display:none"/>${lines}</svg><div class="tip"></div></div></div>`;
}

/** Vertical bars for a series over gameweeks. */
function vbarsHTML(items, { fmt = (v) => v } = {}) {
  if (!items.length) return '<p class="muted small">No data yet.</p>';
  const mx = Math.max(1, ...items.map((i) => i.value));
  return `<div class="vbars">${items.map((i) => `<div class="vb" style="height:${Math.max(2, (i.value / mx) * 100)}%" title="${esc(i.title || i.label)}: ${fmt(i.value)}"><b>${fmt(i.value)}</b><span>${esc(i.label)}</span></div>`).join('')}</div>`;
}

/** Season overview of the real league, from results and player stats. */
function leagueOverview(players) {
  const fx = S.fixtures;
  const done = fx.filter((f) => f.finished && f.home_score != null);
  const n = done.length;
  const goals = done.reduce((t, f) => t + f.home_score + f.away_score, 0);
  const homeW = done.filter((f) => f.home_score > f.away_score).length;
  const awayW = done.filter((f) => f.home_score < f.away_score).length;
  const draws = n - homeW - awayW;
  const pct = (x) => (n ? Math.round((x / n) * 100) : 0);
  const sum = (k) => players.reduce((t, p) => t + (p[k] || 0), 0);
  const cs = done.reduce((t, f) => t + (f.home_score === 0 ? 1 : 0) + (f.away_score === 0 ? 1 : 0), 0);
  const btts = done.filter((f) => f.home_score > 0 && f.away_score > 0).length;
  const over25 = done.filter((f) => f.home_score + f.away_score > 2).length;
  const goalless = done.filter((f) => f.home_score + f.away_score === 0).length;
  const name = (f) => `${C(f.home_club_id).name} ${f.home_score}–${f.away_score} ${C(f.away_club_id).name}`;
  const biggest = done.slice().sort((a, b) => Math.abs(b.home_score - b.away_score) - Math.abs(a.home_score - a.away_score) || (b.home_score + b.away_score) - (a.home_score + a.away_score))[0];
  const highest = done.slice().sort((a, b) => (b.home_score + b.away_score) - (a.home_score + a.away_score))[0];
  const byGw = {};
  done.forEach((f) => { (byGw[f.gw] ||= { goals: 0, n: 0 }); byGw[f.gw].goals += f.home_score + f.away_score; byGw[f.gw].n++; });
  const gwItems = Object.entries(byGw).sort((a, b) => a[0] - b[0]).map(([g, v]) => ({ label: g, title: `Gameweek ${g}`, value: v.goals }));
  const bestGw = gwItems.slice().sort((a, b) => b.value - a.value)[0];
  const table = computeTable(fx);
  const att = table.slice().sort((a, b) => b.gf - a.gf)[0], def = table.slice().sort((a, b) => a.ga - b.ga)[0];
  // Longest unbeaten run (current) per club
  const runs = S.boot.clubs.map((c) => {
    const res = done.filter((f) => f.home_club_id === c.id || f.away_club_id === c.id).sort((a, b) => new Date(b.kickoff) - new Date(a.kickoff));
    let k = 0; for (const f of res) { const gf = f.home_club_id === c.id ? f.home_score : f.away_score, ga = f.home_club_id === c.id ? f.away_score : f.home_score; if (gf >= ga) k++; else break; }
    return { c, k };
  }).sort((a, b) => b.k - a.k)[0];
  const tile = (v, l) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  const ts = (k) => players.filter((p) => p[k] > 0).sort((a, b) => b[k] - a[k])[0];
  const topG = ts('goals'), topA = ts('assists'), topC = players.filter((p) => p.position === 'GK' && p.clean_sheets).sort((a, b) => b.clean_sheets - a.clean_sheets)[0];
  if (!n) return '<div class="card empty-state">League stats appear once matches have been played.</div>';
  return `<div class="grid g4" style="margin-bottom:1rem">
      ${tile(`${n}<span class="small muted"> / ${fx.length}</span>`, 'Matches played')}
      ${tile(goals, 'Goals')}${tile((goals / n).toFixed(2), 'Goals per match')}${tile(cs, 'Clean sheets')}
      ${tile(sum('yellow'), `Yellow cards · ${(sum('yellow') / n).toFixed(2)} per match`)}${tile(sum('red'), 'Red cards')}
      ${tile(sum('pens_missed') + sum('pens_saved'), 'Penalties missed or saved')}${tile(sum('own_goals'), 'Own goals')}</div>
    <div class="grid g2">
      <div class="card"><h2>Results</h2>
        <div class="split-bar"><div style="width:${pct(homeW)}%" class="sb-h" title="Home wins ${homeW}"></div><div style="width:${pct(draws)}%" class="sb-d" title="Draws ${draws}"></div><div style="width:${pct(awayW)}%" class="sb-a" title="Away wins ${awayW}"></div></div>
        <div class="legend-row" style="margin-top:.5rem"><span><i class="sb-h"></i>Home wins ${homeW} (${pct(homeW)}%)</span><span><i class="sb-d"></i>Draws ${draws} (${pct(draws)}%)</span><span><i class="sb-a"></i>Away wins ${awayW} (${pct(awayW)}%)</span></div>
        <dl class="kv" style="margin-top:.8rem"><dt>Both teams scored</dt><dd>${btts} (${pct(btts)}%)</dd><dt>Over 2.5 goals</dt><dd>${over25} (${pct(over25)}%)</dd><dt>Goalless draws</dt><dd>${goalless} (${pct(goalless)}%)</dd></dl></div>
      <div class="card"><h2>Records</h2><dl class="kv">
        <dt>Biggest win</dt><dd><a href="#/match/${biggest.id}">${esc(name(biggest))}</a></dd>
        <dt>Highest scoring</dt><dd><a href="#/match/${highest.id}">${esc(name(highest))}</a></dd>
        <dt>Most goals in a gameweek</dt><dd>${bestGw ? `${bestGw.value} (Gameweek ${bestGw.label})` : '–'}</dd>
        <dt>Best attack</dt><dd>${esc(att.club.name)} (${att.gf} scored)</dd>
        <dt>Best defence</dt><dd>${esc(def.club.name)} (${def.ga} conceded)</dd>
        <dt>Longest unbeaten run now</dt><dd>${runs && runs.k ? `${esc(runs.c.name)} (${runs.k} games)` : '–'}</dd>
        <dt>Top scorer</dt><dd>${topG ? `<a style="cursor:pointer" data-info="${topG.id}">${esc(topG.name)}</a> (${topG.goals})` : '–'}</dd>
        <dt>Most assists</dt><dd>${topA ? `<a style="cursor:pointer" data-info="${topA.id}">${esc(topA.name)}</a> (${topA.assists})` : '–'}</dd>
        <dt>Most clean sheets (GK)</dt><dd>${topC ? `<a style="cursor:pointer" data-info="${topC.id}">${esc(topC.name)}</a> (${topC.clean_sheets})` : '–'}</dd></dl></div>
    </div>
    <div class="card"><h2>Goals per gameweek</h2>${vbarsHTML(gwItems)}</div>`;
}

async function pageStats(tab = 'leaders', arg) {
  const st = await api('/stats');
  if (!S.fixtures) S.fixtures = await api('/fixtures');
  const agg = Object.fromEntries(st.players.map((p) => [p.id, p]));
  const players = S.boot.players.map((p) => {
    const a = agg[p.id] || {};
    const z = (k) => a[k] || 0;
    return { ...p, apps: z('apps'), minutes: z('minutes'), goals: z('goals'), assists: z('assists'), clean_sheets: z('clean_sheets'),
      goals_conceded: z('goals_conceded'), saves: z('saves'), pens_saved: z('pens_saved'), pens_missed: z('pens_missed'),
      yellow: z('yellow'), red: z('red'), own_goals: z('own_goals'), bonus: z('bonus'), total_points: z('points'),
      involvements: z('goals') + z('assists'), ppm: p.price ? Math.round((z('points') / p.price) * 10) / 10 : 0,
      per90: z('minutes') ? Math.round(((z('goals') + z('assists')) / z('minutes')) * 900) / 10 : 0 };
  });
  const tabs = [['leaders', 'Leaders'], ['league', 'League overview'], ['players', 'All players'], ['clubs', 'Clubs'], ['fantasy', 'Fantasy game'], ['dream', 'Team of the Week']];
  const head = `<h1>Stats centre</h1><div class="tabs">${tabs.map(([k, l]) => `<button data-go="#/stats/${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const sub = (p) => `${C(p.club_id).short_name} · ${p.position}`;
  const top = (key, n = 5, filter = () => true) => players.filter((p) => p[key] > 0 && filter(p)).sort((a, b) => b[key] - a[key] || b.total_points - a.total_points).slice(0, n)
    .map((p) => ({ id: p.id, label: p.name, sub: sub(p), value: p[key] }));
  let body = '';

  if (tab === 'leaders') {
    const card = (title, items, fmt) => `<div class="card" data-shot data-shot-rows=".hb" data-shot-title="${esc(title.replace(/<[^>]+>/g, ''))}"><h3>${title}</h3>${hbars(items, { fmt })}</div>`;
    body = `<div class="grid g3">
      ${card('Fantasy points', top('total_points'))}
      ${card('Goals', top('goals'))}
      ${card('Assists', top('assists'))}
      ${card('Goal involvements', top('involvements'))}
      ${card('Clean sheets (GK & DEF)', top('clean_sheets', 5, (p) => p.position === 'GK' || p.position === 'DEF'))}
      ${card('Saves', top('saves', 5, (p) => p.position === 'GK'))}
      ${card('Bonus points', top('bonus'))}
      ${card('Form (avg last 3 GWs)', top('form'))}
      ${card('Points per million', top('ppm'), (v) => v.toFixed(1))}
      ${card('Goals + assists per 90 (450+ min)', top('per90', 5, (p) => p.minutes >= 450), (v) => v.toFixed(1))}
      ${card('Most selected', top('selected_by'), (v) => `${v}%`)}
      ${card('Minutes played', top('minutes'))}
      ${card('Yellow cards', top('yellow'))}
      ${card('Red cards', top('red'))}
      ${card('Penalties saved', top('pens_saved'))}
      ${card('Penalties missed', top('pens_missed'))}
      ${card('Own goals', top('own_goals'))}
      ${card('Most expensive', top('price'), (v) => `K${money(v)}m`)}
    </div>`;
  } else if (tab === 'league') {
    body = leagueOverview(players);
  } else if (tab === 'players') {
    const f = S.statF || (S.statF = { pos: 'ALL', club: '', sort: 'total_points', q: '' });
    const cols = [['price', 'Price'], ['total_points', 'Pts'], ['form', 'Form'], ['ppm', 'Pts/£m'], ['selected_by', 'Sel%'], ['apps', 'Apps'], ['minutes', 'Min'],
      ['goals', 'G'], ['assists', 'A'], ['clean_sheets', 'CS'], ['goals_conceded', 'GC'], ['saves', 'Sv'], ['pens_saved', 'PS'], ['pens_missed', 'PM'],
      ['yellow', 'YC'], ['red', 'RC'], ['own_goals', 'OG'], ['bonus', 'Bon']];
    let list = players.filter((p) => (f.pos === 'ALL' || p.position === f.pos) && (!f.club || p.club_id === Number(f.club)) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())));
    list.sort((a, b) => (b[f.sort] - a[f.sort]) || (b.total_points - a.total_points));
    S.statList = list;
    body = `<div class="card"><div class="tabs" style="margin-bottom:.5rem">${['ALL', 'GK', 'DEF', 'MID', 'FWD'].map((p) => `<button data-pos="${p}" class="${f.pos === p ? 'on' : ''}">${p === 'ALL' ? 'All' : POS_NAME[p]}</button>`).join('')}</div>
      <div class="inline" style="flex-wrap:nowrap"><input id="q" placeholder="Search player" value="${esc(f.q)}" style="flex:2"><select id="club" style="flex:1;min-width:0"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button class="btn ghost sm" id="csv">Download CSV</button></div></div>
      <div class="card flush"><div class="table-wrap" data-shot-rows="tr.click" data-shot-title="Player statistics" style="max-height:70vh"><table><tr><th>Player</th>${cols.map(([k, l]) => `<th class="num" data-sort="${k}" style="cursor:pointer" title="Sort by ${l}">${l}${f.sort === k ? ' ▼' : ''}</th>`).join('')}</tr>
      ${list.slice(0, 300).map((p) => `<tr class="click" data-info="${p.id}"><td><span class="pos ${p.position}">${p.position}</span> <b>${esc(p.name)}</b> <span class="tiny muted">${esc(C(p.club_id).short_name)}</span></td>
        ${cols.map(([k]) => `<td class="num">${k === 'price' ? money(p[k]) : p[k]}</td>`).join('')}</tr>`).join('')}</table></div></div>
      <p class="tiny muted">${list.length} players. Tap a column to sort. CS = clean sheets, GC = goals conceded, Sv = saves, PS/PM = penalties saved/missed, OG = own goals.</p>`;
  } else if (tab === 'clubs') {
    const table = computeTable(S.fixtures);
    const byClub = {};
    S.boot.clubs.forEach((c) => { byClub[c.id] = { club: c, cs: 0, home: { w: 0, d: 0, l: 0 }, away: { w: 0, d: 0, l: 0 }, yellow: 0, red: 0, fpts: 0, scorers: {} }; });
    S.fixtures.filter((f) => f.finished && f.home_score != null).forEach((f) => {
      const h = byClub[f.home_club_id], a = byClub[f.away_club_id]; if (!h || !a) return;
      if (f.away_score === 0) h.cs++; if (f.home_score === 0) a.cs++;
      const r = f.home_score > f.away_score ? ['w', 'l'] : f.home_score < f.away_score ? ['l', 'w'] : ['d', 'd'];
      h.home[r[0]]++; a.away[r[1]]++;
    });
    players.forEach((p) => { const c = byClub[p.club_id]; if (!c) return; c.yellow += p.yellow; c.red += p.red; c.fpts += p.total_points; });
    const rows = table.map((t) => ({ ...t, ...byClub[t.club.id] }));
    const barItems = (fn) => rows.map((r) => ({ label: r.club.name, value: fn(r) })).sort((a, b) => b.value - a.value);
    const topScorer = (cid) => players.filter((p) => p.club_id === cid && p.goals).sort((a, b) => b.goals - a.goals)[0];
    body = `<div class="card flush"><div class="table-wrap"><table><tr><th class="num">#</th><th>Club</th><th class="num">P</th><th class="num">GF</th><th class="num">GA</th><th class="num">GF/game</th><th class="num">Clean sheets</th><th>Home W-D-L</th><th>Away W-D-L</th><th class="num">YC</th><th class="num">RC</th><th class="num">Fantasy pts</th><th>Top scorer</th></tr>
      ${rows.map((r) => { const ts = topScorer(r.club.id); return `<tr class="click" data-href="#/results/club-${r.club.id}"><td class="num">${r.pos}</td><td><span class="club-dot" style="background:${r.club.color}"></span><b>${esc(r.club.name)}</b></td><td class="num">${r.p}</td><td class="num">${r.gf}</td><td class="num">${r.ga}</td>
        <td class="num">${r.p ? (r.gf / r.p).toFixed(2) : '–'}</td><td class="num">${r.cs}</td><td>${r.home.w}-${r.home.d}-${r.home.l}</td><td>${r.away.w}-${r.away.d}-${r.away.l}</td><td class="num">${r.yellow}</td><td class="num">${r.red}</td><td class="num">${r.fpts}</td>
        <td class="small">${ts ? `${esc(ts.name)} (${ts.goals})` : '–'}</td></tr>`; }).join('')}</table></div></div>
      <div class="grid g3">
        <div class="card"><h3>Goals scored</h3>${hbars(barItems((r) => r.gf))}</div>
        <div class="card"><h3>Goals conceded</h3>${hbars(barItems((r) => r.ga))}</div>
        <div class="card"><h3>Clean sheets</h3>${hbars(barItems((r) => r.cs))}</div>
        <div class="card"><h3>Points</h3>${hbars(barItems((r) => r.pts))}</div>
        <div class="card"><h3>Fantasy points earned</h3>${hbars(barItems((r) => r.fpts))}</div>
        <div class="card"><h3>Yellow cards</h3>${hbars(barItems((r) => r.yellow))}</div>
      </div>`;
  } else if (tab === 'fantasy') {
    const played = S.boot.gameweeks.filter((g) => new Date(g.deadline) <= Date.now() && g.avg != null);
    const labels = played.map((g) => g.number);
    const mine = Object.fromEntries(st.myHistory.map((h) => [h.gw, h.points]));
    const series = [{ name: 'Average', values: played.map((g) => g.avg) }, { name: 'Highest', values: played.map((g) => g.highest) }];
    if (st.myHistory.length) series.push({ name: 'You', values: played.map((g) => mine[g.number] ?? null) });
    const lastGw = played.length ? played[played.length - 1].number : null;
    const caps = st.captains.filter((c) => c.gw === lastGw).sort((a, b) => b.n - a.n).slice(0, 8)
      .map((c) => ({ id: c.id, label: P(c.id)?.name || '?', sub: P(c.id) ? sub(P(c.id)) : '', value: c.n }));
    const chipsBy = {}; st.chips.forEach((c) => { chipsBy[c.chip] = (chipsBy[c.chip] || 0) + c.n; });
    const moves = (list) => list.map((m) => ({ id: m.id, label: P(m.id)?.name || '?', sub: P(m.id) ? sub(P(m.id)) : '', value: m.n }));
    const tr = st.transfers.map((t) => ({ label: `Gameweek ${t.gw}`, value: t.n }));
    const m = st.managers;
    body = `<div class="grid g4" style="margin-bottom:1rem">
        <div class="stat"><div class="v">${m.teams}</div><div class="l">Teams playing</div></div>
        <div class="stat"><div class="v">${m.avg_total ?? 0}</div><div class="l">Average total points</div></div>
        <div class="stat"><div class="v">${m.top_total ?? 0}</div><div class="l">Top total points</div></div>
        <div class="stat"><div class="v">${m.avg_value ? `K${m.avg_value}m` : '–'}</div><div class="l">Average team value</div></div></div>
      <div class="card"><h2>Points per gameweek</h2>${lineChart('gwChart', labels, series)}</div>
      <div class="grid g3">
        <div class="card"><h3>Most captained${lastGw ? ` · GW${lastGw}` : ''}</h3>${hbars(caps)}</div>
        <div class="card"><h3>Most transferred in${S.boot.next ? ` · GW${S.boot.next}` : ''}</h3>${hbars(moves(st.moves.in))}</div>
        <div class="card"><h3>Most transferred out${S.boot.next ? ` · GW${S.boot.next}` : ''}</h3>${hbars(moves(st.moves.out))}</div>
        <div class="card"><h3>Chips played</h3>${hbars(['wildcard', 'bench_boost', 'triple_captain'].map((c) => ({ label: chipName(c), value: chipsBy[c] || 0 })))}</div>
        <div class="card"><h3>Transfers made</h3>${hbars(tr)}</div>
        <div class="card"><h3>Most selected</h3>${hbars(top('selected_by', 8), { fmt: (v) => `${v}%` })}</div>
      </div>`;
  } else if (tab === 'dream') {
    const gws = [...new Set(st.gwPlayers.map((g) => g.gw))].sort((a, b) => a - b);
    const gw = Number(arg) || gws[gws.length - 1];
    const pts = st.gwPlayers.filter((g) => g.gw === gw).map((g) => ({ ...P(g.id), points: g.points })).filter((p) => p.id);
    const pick = (list) => {
      const by = (pos) => list.filter((p) => p.position === pos).sort((a, b) => b.points - a.points);
      const xi = [...by('GK').slice(0, 1), ...by('DEF').slice(0, 3), ...by('MID').slice(0, 2), ...by('FWD').slice(0, 1)];
      const limits = { DEF: 5, MID: 5, FWD: 3 };
      const rest = list.filter((p) => p.position !== 'GK' && !xi.includes(p)).sort((a, b) => b.points - a.points);
      for (const p of rest) { if (xi.length >= 11) break; if (xi.filter((x) => x.position === p.position).length < limits[p.position]) xi.push(p); }
      return xi;
    };
    const xi = pick(pts);
    const star = xi.slice().sort((a, b) => b.points - a.points)[0];
    const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => xi.filter((p) => p.position === pos).map((p) => ({ p, key: p.id, sub: `${p.points} pts`, badge: p === star ? '★' : '' })));
    const seasonXI = pick(players.filter((p) => p.total_points > 0).map((p) => ({ ...p, points: p.total_points })));
    const srows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => seasonXI.filter((p) => p.position === pos).map((p) => ({ p, key: p.id, sub: `${p.points} pts` })));
    body = gws.length ? `<div class="split"><div class="card"><div class="card-head"><h2>Team of the Week</h2><select id="dgw" style="width:auto">${gws.map((g) => `<option value="${g}" ${g === gw ? 'selected' : ''}>Gameweek ${g}</option>`).join('')}</select></div>
        ${pitchHTML(rows)}<p class="small" style="margin-top:.6rem">★ Player of the week: <b>${star ? `${esc(star.name)} (${C(star.club_id).short_name}) — ${star.points} pts` : '–'}</b> · Team total <b>${xi.reduce((t, p) => t + p.points, 0)} pts</b></p></div>
      <div class="card"><h2>Team of the Season</h2>${pitchHTML(srows)}<p class="small" style="margin-top:.6rem">Team total <b>${seasonXI.reduce((t, p) => t + p.points, 0)} pts</b></p></div></div>`
      : '<div class="card empty-state">The Team of the Week appears once a gameweek has been played.</div>';
  }
  $app.innerHTML = head + body;
  bindGo(); bindRowLinks(); bindPlayerInfo($app);
  $app.querySelectorAll('.pl[data-key]').forEach((el) => el.onclick = () => showPlayer(Number(el.dataset.key)));
  const dg = document.getElementById('dgw'); if (dg) dg.onchange = (e) => { location.hash = `#/stats/dream/${e.target.value}`; };
  if (tab === 'players') {
    const f = S.statF;
    $app.querySelectorAll('[data-pos]').forEach((b) => b.onclick = () => { f.pos = b.dataset.pos; pageStats('players'); });
    $app.querySelectorAll('[data-sort]').forEach((b) => b.onclick = () => { f.sort = b.dataset.sort; pageStats('players'); });
    document.getElementById('club').onchange = (e) => { f.club = e.target.value; pageStats('players'); };
    const q = document.getElementById('q');
    q.oninput = debounce(async () => { f.q = q.value; await pageStats('players'); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300);
    document.getElementById('csv').onclick = () => {
      const keys = ['name', 'position', 'club', 'price', 'total_points', 'form', 'ppm', 'selected_by', 'apps', 'minutes', 'goals', 'assists', 'clean_sheets', 'goals_conceded', 'saves', 'pens_saved', 'pens_missed', 'yellow', 'red', 'own_goals', 'bonus'];
      const lines = [keys.join(',')].concat(S.statList.map((p) => keys.map((k) => (k === 'club' ? C(p.club_id).name : p[k])).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = 'maravvi-fantasy-player-stats.csv'; a.click();
    };
  }
}

/* ======================= Season Wrapped ======================= */
async function pageWrapped() {
  let d;
  try { d = await api('/wrapped'); } catch (e) {
    $app.innerHTML = `${pageHead('Season Wrapped')}<div class="fh-card center"><div style="font-size:3rem">🎁</div><div class="fh-name">Season Wrapped</div><p>${esc(e.message)}</p>
      <p class="small">Gameweeks finished: ${S.boot.gameweeks.filter((g) => g.is_finished).length} of ${S.boot.seasonGameweeks}</p></div>`;
    return;
  }
  const a = d.awards, me = d.me;
  const ord = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4) % 4] || 'th'}`;
  const big = (v) => `<div class="wr-big">${v}</div>`;
  const pl = (x, extra = '') => (x ? `<div class="wr-player"><b>${esc(x.name)}</b><span>${esc(x.club || x.short_name || '')}${extra}</span></div>` : '<p>–</p>');
  const slides = [];
  const S_ = (bg, html) => slides.push({ bg, html });
  S_('g1', `<div class="wr-kicker">Maravvi Fantasy</div><h1 class="wr-h">Your ${new Date().getFullYear()} Season Wrapped</h1>${me ? `<p class="wr-p">${esc(me.team)} · ${esc(me.manager)}</p>` : '<p class="wr-p">The FDH Bank Premiership season in review</p>'}<p class="wr-tap">Tap to begin →</p>`);
  if (me) {
    S_('g2', `<div class="wr-kicker">This season you scored</div>${big(me.total.toLocaleString())}<p class="wr-p">points over ${me.gameweeks} gameweeks</p><p class="wr-p">That's <b>${me.average}</b> a week on average.</p>`);
    const pct = Math.max(1, Math.ceil((me.rank / Math.max(1, me.teams)) * 100));
    S_('g3', `<div class="wr-kicker">You finished</div>${big(ord(me.rank))}<p class="wr-p">out of ${me.teams.toLocaleString()} managers</p><div class="wr-badge">Top ${pct}%</div>${me.gwWins ? `<p class="wr-p">and won <b>${me.gwWins}</b> gameweek${me.gwWins === 1 ? '' : 's'} outright 🥇</p>` : ''}`);
    const mx = Math.max(1, ...me.history.map((h) => h.points));
    S_('g4', `<div class="wr-kicker">Your best week</div>${me.best ? `${big(`${me.best.points}`)}<p class="wr-p">points in Gameweek ${me.best.number}</p>` : ''}
      <div class="wr-bars">${me.history.map((h) => `<i style="height:${Math.max(3, (Math.max(0, h.points) / mx) * 100)}%" class="${me.best && h.gw === me.best.number ? 'hi' : me.worst && h.gw === me.worst.number ? 'lo' : ''}" title="GW${h.gw}: ${h.points}"></i>`).join('')}</div>
      ${me.worst ? `<p class="wr-p small">Toughest: Gameweek ${me.worst.number} with ${me.worst.points} points.</p>` : ''}`);
    if (me.mvp.length) S_('g5', `<div class="wr-kicker">Your MVP</div><h1 class="wr-h">${esc(me.mvp[0].name)}</h1><p class="wr-p">${esc(me.mvp[0].club)} · earned you <b>${me.mvp[0].pts}</b> points</p>
      ${me.mvp.slice(1).map((x, i) => `<div class="wr-row"><span>${i + 2}</span><b>${esc(x.name)}</b><span>${x.pts} pts</span></div>`).join('')}`);
    S_('g6', `<div class="wr-kicker">Captain's armband</div>${big(me.captainPoints)}<p class="wr-p">points from your captains</p>${me.bestCaptain ? `<p class="wr-p">Best call: <b>${esc(me.bestCaptain.name)}</b> in Gameweek ${me.bestCaptain.gw} — ${me.bestCaptain.pts} points</p>` : ''}`);
    S_('g7', `<div class="wr-kicker">Wheeling and dealing</div>${big(me.transfers)}<p class="wr-p">transfer${me.transfers === 1 ? '' : 's'} made${me.hits ? ` · ${me.hits} points spent on hits` : ' · no points spent on hits 👏'}</p>
      ${me.chips.length ? `<div class="wr-list">${me.chips.map((c) => `<div class="wr-row"><span>⚡</span><b>${chipName(c.chip)}</b><span>GW${c.gw} · ${c.points} pts</span></div>`).join('')}</div>` : '<p class="wr-p">You kept all your chips in the bag.</p>'}`);
    S_('g8', `<div class="wr-kicker">Left on the bench</div>${big(me.bench)}<p class="wr-p">points sat on your bench this season</p><p class="wr-p small">${me.bench > 100 ? 'Ouch. Bench Boost next time? 😅' : me.bench > 40 ? 'Tough calls every week.' : 'Sharp team selection! 🎯'}</p>`);
    if (me.leagues.length) S_('g9', `<div class="wr-kicker">Your leagues</div><div class="wr-list">${me.leagues.map((l) => `<div class="wr-row"><span>${l.rank === 1 ? '🏆' : l.rank === 2 ? '🥈' : l.rank === 3 ? '🥉' : ord(l.rank)}</span><b>${esc(l.name)}</b><span>${ord(l.rank)} of ${l.size}</span></div>`).join('')}</div>`);
  }
  if (a.champions) S_('gold', `<div class="wr-kicker">FDH Bank Premiership champions</div><div class="wr-trophy">🏆</div><h1 class="wr-h">${esc(a.champions.name)}</h1>
    <p class="wr-p">${a.champions.pts} points · ${a.champions.w}W ${a.champions.d}D ${a.champions.l}L · ${a.champions.gf} goals</p>
    ${a.relegated.length ? `<p class="wr-p small">Relegated: ${a.relegated.map((c) => esc(c.name)).join(', ')}</p>` : ''}`);
  S_('g2', `<div class="wr-kicker">Season awards</div>
    <div class="wr-award"><span>👟</span><div><small>Golden Boot</small>${pl(a.goldenBoot[0], ` · ${a.goldenBoot[0]?.goals ?? 0} goals`)}</div></div>
    <div class="wr-award"><span>🎯</span><div><small>Playmaker</small>${pl(a.playmaker[0], ` · ${a.playmaker[0]?.assists ?? 0} assists`)}</div></div>
    <div class="wr-award"><span>🧤</span><div><small>Golden Glove</small>${pl(a.goldenGlove[0], ` · ${a.goldenGlove[0]?.cs ?? 0} clean sheets`)}</div></div>`);
  if (a.playerOfSeason[0]) S_('g5', `<div class="wr-kicker">Fantasy Player of the Season</div><div class="wr-trophy">⭐</div><h1 class="wr-h">${esc(a.playerOfSeason[0].name)}</h1><p class="wr-p">${esc(a.playerOfSeason[0].club)} · <b>${a.playerOfSeason[0].pts}</b> points</p>
    ${a.playerOfSeason.slice(1).map((x, i) => `<div class="wr-row"><span>${i + 2}</span><b>${esc(x.name)}</b><span>${x.pts} pts</span></div>`).join('')}`);
  if (a.teamOfSeason.length) S_('g3', `<div class="wr-kicker">Team of the Season</div><div class="wr-tos">${['GK', 'DEF', 'MID', 'FWD'].map((pos) => `<div>${a.teamOfSeason.filter((x) => x.position === pos).map((x) => `<span><b>${esc(x.name.split(' ').slice(-1)[0])}</b><small>${x.pts}</small></span>`).join('')}</div>`).join('')}</div>
    <p class="wr-p small">${a.teamOfSeason.reduce((t, x) => t + x.pts, 0)} points between them</p>`);
  if (a.managers.length) S_('g6', `<div class="wr-kicker">Manager of the Season</div><div class="wr-trophy">🥇</div><h1 class="wr-h">${esc(a.managers[0].team_name)}</h1><p class="wr-p">${esc(a.managers[0].manager)} · ${a.managers[0].total_points} points</p>
    ${a.managers.slice(1).map((x, i) => `<div class="wr-row"><span>${i === 0 ? '🥈' : '🥉'}</span><b>${esc(x.team_name)}</b><span>${x.total_points} pts</span></div>`).join('')}`);
  S_('g7', `<div class="wr-kicker">The season in numbers</div><div class="wr-nums">
    <div><b>${a.totalGoals}</b><span>goals in ${a.matches} matches</span></div><div><b>${a.teamCount}</b><span>fantasy managers</span></div>
    ${a.mostCaptained ? `<div><b>${esc(a.mostCaptained.name)}</b><span>most captained (${a.mostCaptained.n}×)</span></div>` : ''}
    ${a.mostTransferredIn ? `<div><b>${esc(a.mostTransferredIn.name)}</b><span>most transferred in (${a.mostTransferredIn.n}×)</span></div>` : ''}
    ${a.biggestRiser && Number(a.biggestRiser.rise) > 0 ? `<div><b>${esc(a.biggestRiser.name)}</b><span>biggest riser: K${money(a.biggestRiser.start_price)}m → K${money(a.biggestRiser.price)}m</span></div>` : ''}</div>`);
  S_('g1', `<div class="wr-trophy">🎉</div><h1 class="wr-h">That's a wrap!</h1><p class="wr-p">Thanks for playing Maravvi Fantasy. See you next season.</p>
    <button class="btn white wr-share" id="wrShare">Share my Wrapped</button><a class="btn outline wr-share" href="#/fantasy">Done</a>`);

  let i = 0;
  const ov = document.createElement('div');
  ov.className = 'wr';
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener('keydown', key); if (location.hash.startsWith('#/wrapped')) location.hash = '#/fantasy'; };
  const draw = () => {
    const sl = slides[i];
    ov.className = `wr ${sl.bg}`;
    ov.innerHTML = `<div class="wr-prog">${slides.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join('')}</div>
      <button class="wr-x" aria-label="Close">×</button>
      <div class="wr-slide">${sl.html}</div>
      <button class="wr-nav prev" aria-label="Previous"></button><button class="wr-nav next" aria-label="Next"></button>`;
    ov.querySelector('.wr-x').onclick = close;
    ov.querySelector('.prev').onclick = () => { if (i > 0) { i--; draw(); } };
    ov.querySelector('.next').onclick = () => { if (i < slides.length - 1) { i++; draw(); } };
    const sh = ov.querySelector('#wrShare');
    if (sh) {
      ov.querySelector('.next').style.display = 'none';
      sh.onclick = () => {
        const text = me ? `My Maravvi Fantasy Season Wrapped: ${me.total} points, finished ${ord(me.rank)} of ${me.teams}${me.mvp[0] ? `, MVP ${me.mvp[0].name}` : ''}. ${location.origin}` : `Maravvi Fantasy Season Wrapped — ${location.origin}`;
        if (navigator.share) navigator.share({ title: 'Maravvi Fantasy — Season Wrapped', text }).catch(() => {});
        else { navigator.clipboard.writeText(text); toast('Copied — paste it anywhere.', 'ok'); }
      };
    }
  };
  const key = (e) => { if (e.key === 'ArrowRight' && i < slides.length - 1) { i++; draw(); } if (e.key === 'ArrowLeft' && i > 0) { i--; draw(); } if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  window.addEventListener('hashchange', () => ov.remove(), { once: true });
  draw();
  $app.innerHTML = `${pageHead('Season Wrapped')}<div class="fh-card center"><div style="font-size:3rem">🎁</div><div class="fh-name">Season Wrapped</div><p>Your season in review.</p><button class="fh-btn" id="wrOpen" style="border:0;width:100%;cursor:pointer">Play again</button></div>`;
  document.getElementById('wrOpen').onclick = () => { i = 0; document.body.appendChild(ov); document.addEventListener('keydown', key); draw(); };
}

/* ======================= Price changes ======================= */
async function pagePrices(gwArg) {
  const all = await api('/prices');
  const gws = [...new Set(all.map((x) => x.gw))].sort((a, b) => b - a);
  const gw = Number(gwArg) || gws[0];
  const list = all.filter((x) => x.gw === gw && P(x.id));
  const row = (x) => { const p = P(x.id); const d = Math.round((x.new_price - x.old_price) * 10) / 10;
    return `<tr class="click" data-info="${x.id}"><td><span class="pos ${p.position}">${p.position}</span> <b>${esc(p.name)}</b> <span class="tiny muted">${esc(C(p.club_id).short_name)}</span></td>
      <td class="num">K${money(x.old_price)}m</td><td class="num"><b>K${money(x.new_price)}m</b></td><td class="num"><span class="chg ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}</span></td><td class="num">${x.form}</td></tr>`; };
  const up = list.filter((x) => x.new_price > x.old_price), down = list.filter((x) => x.new_price < x.old_price).reverse();
  const tbl = (rows, empty) => `<div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th class="num">Was</th><th class="num">Now</th><th class="num">Change</th><th class="num">Form</th></tr>${rows.map(row).join('') || `<tr><td colspan="5" class="muted">${empty}</td></tr>`}</table></div></div>`;
  $app.innerHTML = `${pageHead('Price Changes')}
    <p class="muted small center">Prices move automatically when each gameweek ends, based on average points over the last 3 gameweeks:
      8+ ▲0.3 · 6+ ▲0.2 · 4.5+ ▲0.1 · 1.5–4.4 no change · 0.5–1.4 ▼0.1 · under 0.5 ▼0.2 (falls for form apply to players who featured in 2+ of the 3) · no minutes in 3 gameweeks ▼0.1 (players above K4.5m only). Prices stay between K3.5m and K15.0m.
      When you sell, you keep half of any rise since you bought.</p>
    ${gws.length ? `<div class="inline" style="justify-content:center;margin:.6rem 0"><select id="pgw" style="width:auto">${gws.map((g) => `<option value="${g}" ${g === gw ? 'selected' : ''}>After Gameweek ${g}</option>`).join('')}</select></div>
      <div class="grid g2"><div><h2>Risers <span class="chg up">${up.length}</span></h2>${tbl(up, 'No rises.')}</div><div><h2>Fallers <span class="chg down">${down.length}</span></h2>${tbl(down, 'No falls.')}</div></div>`
      : '<div class="card empty-state">Price changes appear after the first gameweek is finalized.</div>'}`;
  const sel = document.getElementById('pgw'); if (sel) sel.onchange = (e) => { location.hash = `#/prices/${e.target.value}`; };
  bindPlayerInfo($app);
}

/* ======================= About ======================= */
function pageAbout() {
  const v = (document.querySelector('meta[name=app-version]') || {}).content || '';
  $app.innerHTML = `<div class="about">
    <div class="fh-card about-hero"><img class="fh-crest-img" src="/img/logo-128.png" alt=""><div><div class="fh-name">Maravvi Fantasy</div><div>Fantasy football for the FDH Bank Premiership</div></div></div>
    <div class="card"><h2>About this app</h2>
      <p>Maravvi Fantasy lets you pick 15 players from Malawi's top flight, choose a captain each gameweek and score points from real match performances. Compete in the overall table and in private leagues with friends.</p>
      <ul class="about-list">
        <li>Pick Team, Transfers and chips (Wildcard, Bench Boost, Triple Captain)</li>
        <li>Live scores, match timelines and automatic fantasy points</li>
        <li>Log table, fixtures, results and fixture difficulty</li>
        <li>Stats centre, Team of the Week and private leagues</li>
        <li>League and fantasy news with highlights</li>
      </ul></div>
    <div class="card"><h2>Created by</h2>
      <a class="creator" href="https://noel.easytechlimited.com" target="_blank" rel="noopener"><span class="fh-crest">NK</span><span><b>Noel Owen Kakhobwe</b><span class="muted small">Designed and coded this app · noel.easytechlimited.com ↗</span></span></a></div>
    <div class="card"><h2>Use it like an app</h2>
      <p class="small">On your phone, open the browser menu and choose <b>Add to Home screen</b> (Android) or <b>Share → Add to Home Screen</b> (iPhone). Maravvi Fantasy then opens full screen like any other app.</p></div>
    <p class="center tiny muted">© 2026 Maravvi Fantasy${v ? ` · version ${esc(v)}` : ''}</p></div>`;
}

/* ======================= Rules ======================= */
function pageRules() {
  const r = S.boot.rules, p = r.points;
  $app.innerHTML = `<h1>Rules & scoring</h1>
    <div class="grid g2">
      <div class="card"><h2>Your squad</h2><ul>
        <li>15 players: ${r.squad.GK} goalkeepers, ${r.squad.DEF} defenders, ${r.squad.MID} midfielders, ${r.squad.FWD} forwards.</li>
        <li>Budget of K${r.budget}m. No more than ${r.maxPerClub} players from one club.</li>
        <li>Each gameweek pick 11 starters: 1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD. Changes lock at the deadline (90 minutes before the first match).</li>
        <li>Your captain scores double points. If the captain doesn't play, the vice-captain does.</li>
        <li>If a starter doesn't play, a bench player who did comes in automatically, in bench order, keeping a valid formation.</li></ul></div>
      <div class="card"><h2>Transfers & chips</h2><ul>
        <li>Unlimited free transfers before your first deadline.</li>
        <li>After that you get 1 free transfer each gameweek; unused ones roll over (max ${r.maxFreeTransfers}). Each extra transfer costs ${r.transferCost} points.</li>
        <li>When a player's price rises you keep half the rise when selling.</li>
        <li><b>Wildcard</b> — unlimited free transfers for one gameweek.<br><b>Bench Boost</b> — your bench players' points count.<br><b>Triple Captain</b> — your captain scores triple. Each chip once per season, one per gameweek.</li></ul></div>
      <div class="card" style="grid-column:1/-1"><h2>Scoring</h2><div class="table-wrap"><table>
        <tr><th>Action</th><th class="num">GK</th><th class="num">DEF</th><th class="num">MID</th><th class="num">FWD</th></tr>
        <tr><td>Playing up to 60 minutes</td>${'<td class="num">1</td>'.repeat(4)}</tr>
        <tr><td>Playing 60 minutes or more</td>${'<td class="num">2</td>'.repeat(4)}</tr>
        <tr><td>Goal scored</td>${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<td class="num">${p.goal[x]}</td>`).join('')}</tr>
        <tr><td>Assist</td>${`<td class="num">${p.assist}</td>`.repeat(4)}</tr>
        <tr><td>Clean sheet (60+ min)</td>${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<td class="num">${p.cleanSheet[x]}</td>`).join('')}</tr>
        <tr><td>Every ${p.savesPerPoint} saves</td><td class="num">1</td><td class="num">–</td><td class="num">–</td><td class="num">–</td></tr>
        <tr><td>Penalty saved</td><td class="num">${p.penSaved}</td><td class="num">–</td><td class="num">–</td><td class="num">–</td></tr>
        <tr><td>Penalty missed</td>${`<td class="num">${p.penMissed}</td>`.repeat(4)}</tr>
        <tr><td>Every ${p.concededPerMinus} goals conceded</td><td class="num">-1</td><td class="num">-1</td><td class="num">–</td><td class="num">–</td></tr>
        <tr><td>Yellow card</td>${`<td class="num">${p.yellow}</td>`.repeat(4)}</tr>
        <tr><td>Red card</td>${`<td class="num">${p.red}</td>`.repeat(4)}</tr>
        <tr><td>Own goal</td>${`<td class="num">${p.ownGoal}</td>`.repeat(4)}</tr>
        <tr><td>Bonus (best players of the match)</td>${'<td class="num">1–3</td>'.repeat(4)}</tr></table></div></div>
    </div>`;
}

/* ======================= Profile ======================= */
async function pageProfile() {
  await refreshTeam();
  $app.innerHTML = `<h1>My account</h1><div class="grid g2">
    <div class="card"><h2>Details</h2><form id="pf"><label>Name</label><input name="name" value="${esc(S.me.name)}" required>
      <label>Phone</label><input name="phone" value="${esc(S.me.phone || '')}"><label>Email</label><input value="${esc(S.me.email)}" disabled>
      <button class="btn" type="submit" style="margin-top:.8rem">Save</button></form></div>
    <div>${S.team.entry ? `<div class="card"><h2>Team name</h2><form id="tf" class="inline" style="flex-wrap:nowrap"><input name="team_name" value="${esc(S.team.entry.team_name)}" maxlength="30" style="flex:1"><button class="btn" type="submit">Save</button></form></div>` : ''}
    <div class="card"><h2>Emails</h2><label style="margin:0"><input type="checkbox" id="gwMail" style="width:auto" disabled> Email me when a gameweek is final</label></div>
    <div class="card"><h2>Change password</h2><form id="cp"><label>Current password</label><input name="current_password" type="password" required>
      <label>New password</label><input name="new_password" type="password" minlength="8" required><button class="btn" type="submit" style="margin-top:.8rem">Change password</button></form></div>
    <button class="btn red block" id="logout">Log out</button></div></div>`;
  document.getElementById('pf').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/profile', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); S.me = (await api('/auth/me')).user; toast('Saved.', 'ok'); renderChrome(); } catch (x) { toast(x.message, 'err'); } };
  const gm = document.getElementById('gwMail');
  api('/my-emails').then((r) => { gm.checked = r.gameweek; gm.disabled = false; }).catch(() => {});
  gm.onchange = async () => { try { await api('/my-emails', { method: 'PUT', body: { gameweek: gm.checked } }); toast('Saved.', 'ok'); } catch (x) { gm.checked = !gm.checked; toast(x.message, 'err'); } };
  const tf = document.getElementById('tf');
  if (tf) tf.onsubmit = async (e) => { e.preventDefault(); try { await api('/my-team/name', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Team renamed.', 'ok'); } catch (x) { toast(x.message, 'err'); } };
  document.getElementById('cp').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/profile', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast('Password changed.', 'ok'); } catch (x) { toast(x.message, 'err'); } };
  document.getElementById('logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); S.me = null; S.team = null; S.adminSession = false; location.hash = '#/'; };
}

/* ======================= Admin ======================= */
/* Admin console login: separate from the manager login */
function pageAdminLogin() {
  document.body.classList.add('adm-mode');
  $app.innerHTML = `<div class="auth-wrap adm-login"><div class="center"><img class="auth-logo" src="/img/logo-128.png" alt="Maravvi">
      <div class="adm-badge">ADMIN CONSOLE</div><h1>Admin sign in</h1><p class="muted">For Maravvi Fantasy administrators only</p></div>
    <div class="card"><form id="al">
      <label>Admin email</label><input name="email" type="email" autocomplete="username" required ${S.me && S.me.is_admin ? `value="${esc(S.me.email)}"` : ''}>
      <label>Password</label><input name="password" type="password" autocomplete="current-password" required>
      <button class="btn block adm-btn" type="submit">Sign in to admin</button></form>
      <p class="tiny muted center" style="margin:1rem 0 0">Admin sessions end after 12 hours. Managers log in <a href="#/login">here</a>.</p></div></div>`;
  document.getElementById('al').onsubmit = async (e) => {
    e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
    try {
      const r = await api('/auth/admin/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      S.me = r.user; S.adminSession = true; await refreshTeam(); render();
    } catch (x) { toast(x.message, 'err'); b.disabled = false; }
  };
}

async function pageAdmin(tab = 'overview') {
  if (!S.adminSession) { pageAdminLogin(); return; }
  document.body.classList.add('adm-mode');
  const tabs = [['overview', 'Overview'], ['seasons', 'Seasons'], ['users', 'Users'], ['teams', 'Teams'], ['leagues', 'Leagues'], ['news', 'News'], ['feed', 'Data feed'], ['results', 'Results & stats'], ['gameweeks', 'Gameweeks'], ['fixtures', 'Fixtures'], ['players', 'Players'], ['clubs', 'Clubs']];
  $app.innerHTML = `<div class="adm-top"><div><div class="adm-badge">ADMIN CONSOLE</div><h1>Admin</h1></div><div class="tiny muted right">${esc(S.me.name)}<br><button class="btn sm ghost" id="admOut" style="margin-top:.3rem">Leave admin</button></div></div><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="adm"></div>`;
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { location.hash = `#/admin/${b.dataset.tab}`; });
  document.getElementById('admOut').onclick = async () => { await api('/auth/admin/logout', { method: 'POST' }); S.adminSession = false; toast('Signed out of admin.', 'ok'); location.hash = '#/'; };
  const el = document.getElementById('adm');
  new MutationObserver(() => sortableTables(el)).observe(el, { childList: true, subtree: true });
  await ({ overview: admOverview, seasons: admSeasons, news: admNews, feed: admFeed, results: admResults, gameweeks: admGameweeks, fixtures: admFixtures, players: admPlayers, clubs: admClubs, users: admUsers, teams: admTeams, leagues: admLeagues }[tab] || admOverview)(el);
}
/* Click any column header in admin to sort; click again to reverse */
function sortableTables(root) {
  const val = (td) => {
    if (!td) return '';
    const t = (td.dataset.sort ?? td.textContent).trim();
    const n = t.replace(/^K|m$|,|%|pts$/gi, '').trim();
    if (n !== '' && n !== '–' && !isNaN(Number(n))) return Number(n);
    const d = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t); if (d) return Number(`${d[3]}${d[2]}${d[1]}`);
    return t.toLowerCase();
  };
  if (!S.admSort) { try { S.admSort = JSON.parse(localStorage.getItem('mf_adm_sort')) || {}; } catch { S.admSort = {}; } }
  root.querySelectorAll('table').forEach((tbl, ti) => {
    if (tbl.dataset.sorted) return;
    tbl.dataset.sorted = '1';
    const head = tbl.querySelector('tr'); if (!head || !head.querySelector('th')) return;
    const key = `${(location.hash.split('/')[2] || 'overview')}:${ti}`;
    const apply = (th, i, dir, save) => {
        head.querySelectorAll('th').forEach((h) => { delete h.dataset.dir; });
        th.dataset.dir = dir;
        if (save) { S.admSort[key] = { col: th.textContent.trim(), dir }; try { localStorage.setItem('mf_adm_sort', JSON.stringify(S.admSort)); } catch { /* */ } }
        const rows = [...tbl.querySelectorAll('tr')].filter((r) => r !== head && r.querySelector('td') && r.children.length > 1);
        rows.sort((a, b) => { const x = val(a.children[i]), y = val(b.children[i]);
          const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
          return dir === 'asc' ? c : -c; });
        if (rows.length) rows.forEach((r) => rows[0].parentNode.appendChild(r));
    };
    const ths = [...head.children];
    ths.forEach((th, i) => {
      if (!th.textContent.trim()) return;
      th.classList.add('sortable');
      th.onclick = () => apply(th, i, th.dataset.dir === 'asc' ? 'desc' : 'asc', true);
    });
    // Keep the heading sort the admin picked when filters change or the tab reloads
    const saved = S.admSort[key];
    if (saved) { const i = ths.findIndex((t) => t.textContent.trim() === saved.col); if (i >= 0) apply(ths[i], i, saved.dir, false); }
  });
}

const reloadAdmin = async () => { await refreshBoot(); S.fixtures = null; render(); };

async function admOverview(el) {
  const [o, se] = await Promise.all([api('/admin/overview'), api('/admin/seasons')]);
  const c = se.current;
  const goto = { users: 'users', teams: 'teams', leagues: 'leagues', clubs: 'clubs', players: 'players', fixtures: 'fixtures', results: 'results' };
  el.innerHTML = `<div class="grid g4">${Object.entries(o).map(([k, v]) => `<a class="stat stat-link" href="#/admin/${goto[k] || 'overview'}"><div class="v">${v}</div><div class="l">${k} <span class="chev">›</span></div></a>`).join('')}</div>
    <div class="card" style="margin-top:1rem"><div class="card-head"><h2>Season</h2><a class="btn ghost sm" href="#/admin/seasons">Manage seasons</a></div>
      <p>${c.status === 'none' ? 'No season yet.' : `<b>${esc(c.name || 'Current season')}</b> — ${{ upcoming: 'scheduled', running: `running, ${c.finished} of ${S.boot.seasonGameweeks} gameweeks finished`, closed: 'closed' }[c.status]}.`} ${se.past.length} past season${se.past.length === 1 ? '' : 's'} archived.</p></div>
    <div class="card"><h2>Weekly routine</h2><ol class="small">
      <li>Before the deadline: update player prices, injuries and news under <b>Players</b>.</li>
      <li>After each match: open <b>Results & stats</b>, enter the score and player stats. Points update live for every team.</li>
      <li>Gameweeks finalize automatically 2 hours after their last match (or use <b>Gameweeks → Finalize</b>).</li></ol></div>`;
}

async function admSeasons(el) {
  const se = await api('/admin/seasons');
  const c = se.current;
  const statusPill = { none: '<span class="pill">No season</span>', upcoming: '<span class="pill amber">Scheduled</span>', running: '<span class="pill green">Running</span>', closed: '<span class="pill">Closed</span>' }[c.status];
  const canAdd = c.status === 'none' || c.status === 'closed';
  const nGw = S.boot.seasonGameweeks;
  const allRows = [...(c.status === 'none' ? [] : [`<tr class="me"><td><b>${esc(c.name || 'Current season')}</b></td><td>${statusPill}</td><td class="num">${c.finished}/${nGw}</td><td>–</td><td>–</td><td class="small">${fmtDate(c.startedAt)}</td><td>–</td><td class="tiny muted">current</td></tr>`]),
    ...se.past.map((p) => `<tr><td><a href="#/seasons">${esc(p.name)}</a></td><td><span class="pill">Archived</span></td><td class="num">${nGw}/${nGw}</td><td>${esc(p.champions || '–')}</td><td>${esc(p.top_team || '–')}</td><td class="small">${p.started_at ? new Date(p.started_at).toLocaleDateString('en-GB') : '–'}</td><td class="small">${new Date(p.closed_at).toLocaleDateString('en-GB')}</td>
        <td><button class="btn sm red" data-delpast="${p.id}" data-name="${esc(p.name)}">Delete</button></td></tr>`)];
  el.innerHTML = `<div class="card"><h2>All seasons</h2>${allRows.length ? `<div class="table-wrap"><table><tr><th>Season</th><th>Status</th><th class="num">GWs</th><th>Champions</th><th>Top manager</th><th>Started</th><th>Closed</th><th></th></tr>${allRows.join('')}</table></div>` : '<p class="muted small">No seasons yet.</p>'}</div>
    <div class="card"><h2>Current season</h2>
      ${c.status === 'none' ? '<p class="muted">There is no season yet. Add one below.</p>' : `<dl class="kv"><dt>Season</dt><dd>${esc(c.name || 'Current season')} ${statusPill}</dd>
        <dt>Gameweeks finished</dt><dd>${c.finished} of ${nGw}</dd><dt>Started</dt><dd>${fmtDate(c.startedAt)}</dd></dl>
        <div class="inline" style="margin-top:.8rem">${c.status === 'closed' ? '<button class="btn ghost sm" id="archSeason">Archive season</button>' : ''}<button class="btn sm red" id="delSeason">Delete season</button></div>
        <p class="tiny muted">${c.status === 'closed' ? 'Closed seasons are archived automatically (final table, awards and every manager\'s finish) when you add the next season. Delete removes it without archiving.' : 'Deleting removes all gameweeks, fixtures, results and managers\' teams for this season. Accounts, leagues, clubs and players stay.'}</p>`}
    </div>
    <div class="card"><h2>Add new season</h2>
      ${canAdd ? `<p class="muted small">Creates ${nGw} gameweeks for all ${S.boot.clubs.length} clubs (home and away, ${Math.floor(S.boot.clubs.length / 2)} matches a gameweek). Each gameweek runs Friday night to Sunday with kick-offs between 13:00 and 21:00 (Malawi time); the deadline is before the Friday game.
        ${c.status === 'closed' ? `<b>${esc(c.name || 'The closed season')} will be archived first</b> and managers pick new squads for the new season.` : ''}</p>
      <form id="gen" class="grid g4"><div><label>Season name</label><input name="name" placeholder="e.g. 2027 season" maxlength="40"></div>
      <div><label>First match weekend</label><input type="date" name="start_date" required></div>
      <div><label>Gameweeks</label><select name="days_between"><option value="7">Every weekend</option><option value="14">Every other weekend</option></select></div>
      <div><label>Deadline (minutes before)</label><input type="number" name="deadline_minutes" value="90"></div>
      <div><button class="btn" type="submit">Add season</button></div></form>`
      : `<p class="muted"><span class="pill amber">Not available</span> ${esc(c.name || 'The current season')} is still ${c.status === 'running' ? `running — ${c.finished} of ${nGw} gameweeks finished` : 'scheduled'}. A new season can be added once it has closed (all ${nGw} gameweeks finished) or been deleted.</p>`}
    </div>`;
  const gen = document.getElementById('gen');
  if (gen) gen.onsubmit = async (e) => {
    e.preventDefault();
    if (c.status === 'closed' && !(await ask(`Start a new season?\n\n${c.name || 'The closed season'} will be archived (final table, awards and every manager's finish) and managers will pick new squads.`, { ok: 'Add season', danger: false }))) return;
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      const r = await api('/admin/generate-season', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      toast(`${r.name}: ${r.gameweeks} gameweeks created${r.archived ? `, ${r.archived.name} archived` : ''}.`, 'ok'); reloadAdmin();
    } catch (x) { toast(x.message, 'err'); btn.disabled = false; btn.textContent = 'Add season'; }
  };
  const del = document.getElementById('delSeason');
  if (del) del.onclick = async () => {
    if (!(await ask(`Delete ${c.name || 'the current season'}?\n\nAll gameweeks, fixtures, results and managers' teams for this season are removed${c.status === 'closed' ? ' without archiving' : ''}. Accounts, leagues, clubs and players stay.`, { typeToConfirm: 'DELETE' }))) return;
    try { await api('/admin/season', { method: 'DELETE' }); toast('Season deleted.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  };
  const arch = document.getElementById('archSeason');
  if (arch) arch.onclick = async () => {
    if (!(await ask(`Archive ${c.name || 'this season'}?\n\nIts final table, awards and every manager's finish are saved to Past seasons, then the season is cleared so a new one can be added.`, { ok: 'Archive', danger: false }))) return;
    try { const r = await api('/admin/season/archive', { method: 'POST' }); toast(`${r.name} archived.`, 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  };
  el.querySelectorAll('[data-delpast]').forEach((b) => b.onclick = async () => {
    if (!(await ask(`Delete ${b.dataset.name}?\n\nIts archived table, awards and results are removed permanently.`, { typeToConfirm: 'DELETE' }))) return;
    try { await api(`/admin/seasons/${b.dataset.delpast}`, { method: 'DELETE' }); toast('Past season deleted.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  });
}


/* Your finish in the most recent archived season (shown once a new season has started) */
async function lastSeasonCard() {
  if (!S.me) return '';
  const list = await api('/seasons').catch(() => []);
  const s0 = list.find((x) => x.mine);
  if (!s0) return '';
  const m = s0.mine;
  return `<a class="card last-season" href="#/seasons/${s0.id}"><div class="tiny muted">LAST SEASON · ${esc(s0.name)}</div>
    <div class="ls-row"><div><div class="ls-v">${m.points}</div><div class="tiny muted">Points</div></div>
    <div><div class="ls-v">${m.rank}<small>/${s0.managers}</small></div><div class="tiny muted">Final rank</div></div>
    ${m.best_points != null ? `<div><div class="ls-v">${m.best_points}</div><div class="tiny muted">Best GW${m.best_gw ? ` (GW${m.best_gw})` : ''}</div></div>` : ''}</div>
    <div class="small">${esc(m.team_name)} · View your points by gameweek ›</div></a>`;
}

/* ======================= Past seasons (public) ======================= */
async function pageSeasons(idArg) {
  let list = await api('/seasons');
  if (idArg) list = list.filter((x) => String(x.id) === String(idArg)).concat(list.filter((x) => String(x.id) !== String(idArg)));
  const award = (icon, label, x, extra) => (x ? `<div class="wr-award ps-award"><span>${icon}</span><div><small>${label}</small><div><b>${esc(x.name)}</b> <span class="muted small">${esc(x.club || '')}${extra ? ` · ${extra}` : ''}</span></div></div></div>` : '');
  $app.innerHTML = `${pageHead('Past seasons', '#/season')}
    ${list.length ? list.map((s0) => { const a = s0.summary || {};
      return `<div class="card"><div class="card-head"><h2>${esc(s0.name)}</h2><span class="muted small">${s0.started_at ? new Date(s0.started_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : ''} – ${new Date(s0.closed_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span></div>
        ${s0.mine ? `<p class="pill green">You finished ${s0.mine.rank} of ${s0.managers} with ${s0.mine.points} pts (${esc(s0.mine.team_name)})</p>
          ${s0.mine.history && s0.mine.history.length ? (() => { const h = s0.mine.history; const mx = Math.max(...h.map((x) => x.points || 0), 1);
            return `<h3>Your points by gameweek</h3><div class="ls-bars">${h.map((x) => `<div class="ls-bar" title="GW${x.gw}: ${x.points} pts${x.chip ? ' · ' + x.chip.replace('_', ' ') : ''}"><span style="height:${Math.round((x.points || 0) / mx * 100)}%" class="${x.gw === s0.mine.best_gw ? 'best' : ''}"></span><small>${x.gw}</small></div>`).join('')}</div>
            <details style="margin-top:.6rem"><summary class="small">Gameweek by gameweek</summary><div class="table-wrap"><table><tr><th>GW</th><th class="num">Pts</th><th class="num">Rank</th><th>Chip</th></tr>${h.map((x) => `<tr class="${x.gw === s0.mine.best_gw ? 'me' : ''}"><td>${x.gw}</td><td class="num">${x.points}</td><td class="num">${x.rank ?? '–'}</td><td class="small">${x.chip ? esc(x.chip.replace('_', ' ')) : ''}</td></tr>`).join('')}</table></div></details>`; })() : ''}` : ''}
        <div class="grid g2">
          <div>${a.champions ? `<div class="wr-award ps-award gold"><span>🏆</span><div><small>Champions</small><div><b>${esc(a.champions.name)}</b> <span class="small">${a.champions.pts} pts · ${a.champions.w}W ${a.champions.d}D ${a.champions.l}L</span></div></div></div>` : ''}
            ${award('👟', 'Golden Boot', a.goldenBoot && a.goldenBoot[0], a.goldenBoot && a.goldenBoot[0] ? `${a.goldenBoot[0].goals} goals` : '')}
            ${award('🎯', 'Playmaker', a.playmaker && a.playmaker[0], a.playmaker && a.playmaker[0] ? `${a.playmaker[0].assists} assists` : '')}
            ${award('🧤', 'Golden Glove', a.goldenGlove && a.goldenGlove[0], a.goldenGlove && a.goldenGlove[0] ? `${a.goldenGlove[0].cs} clean sheets` : '')}
            ${award('⭐', 'Fantasy Player of the Season', a.playerOfSeason && a.playerOfSeason[0], a.playerOfSeason && a.playerOfSeason[0] ? `${a.playerOfSeason[0].pts} pts` : '')}</div>
          <div><h3>Final fantasy standings</h3><div class="table-wrap"><table><tr><th class="num">#</th><th>Team</th><th class="num">Pts</th></tr>
            ${s0.top.map((r) => `<tr class="${S.me && r.user_id === S.me.id ? 'me' : ''}"><td class="num">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</td><td><b>${esc(r.team_name)}</b><div class="tiny muted">${esc(r.manager)}</div></td><td class="num">${r.points}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No managers.</td></tr>'}</table></div>
            ${a.table ? `<h3 style="margin-top:1rem">Final table (top 5)</h3>${a.table.slice(0, 5).map((t, i) => `<div class="small">${i + 1}. ${esc(t.name)} — ${t.pts} pts</div>`).join('')}` : ''}</div>
        </div></div>`; }).join('') : '<div class="card empty-state">Past seasons appear here once a season has closed and a new one begins.</div>'}`;
}

async function admNews(el, editId) {
  const list = await api('/news');
  const ed = list.find((n) => n.id === editId);
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Daily team news</h2><button class="btn sm ghost" id="tnNow">Update team news now</button></div>
      <p class="small muted">Every hour about 0.5% of available players pick up a status (doubtful, injured, suspended, not in squad or benched) and others recover. The Team news article is then rewritten with each club's out, doubtful and benched players and their next match difficulty, and every player's news line is refreshed.</p></div>
    <div class="card"><h2>${ed ? 'Edit article' : 'Publish news'}</h2><form id="nf">
      <label>Section</label><select name="category">${[['league', 'League news'], ['fantasy', 'Fantasy news'], ['highlight', 'Highlight (video)']].map(([k, l]) => `<option value="${k}" ${(ed?.category || 'league') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label>Title</label><input name="title" required maxlength="140" value="${esc(ed?.title || '')}">
      <label>Text</label><textarea name="body" style="min-height:200px;font-family:inherit;font-size:.95rem" placeholder="Leave a blank line between paragraphs.">${esc(ed?.body || '')}</textarea>
      <label>Picture link (optional)</label><input name="image_url" placeholder="https://…" value="${esc(ed?.image_url || '')}">
      <label>Video link (for highlights — YouTube works best)</label><input name="video_url" placeholder="https://www.youtube.com/watch?v=…" value="${esc(ed?.video_url || '')}">
      <div class="inline" style="margin-top:.8rem"><button class="btn" type="submit">${ed ? 'Save changes' : 'Publish'}</button>${ed ? '<button class="btn ghost" type="button" id="cancel">Cancel</button>' : ''}</div></form>
      <p class="tiny muted">League and fantasy news appear in their sections on the Latest page, mixed with automatic round-ups. Highlights show as video cards; the text is optional for them.</p></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>Published</th><th>Section</th><th>Title</th><th></th></tr>
      ${list.map((n) => `<tr><td class="small">${fmtDate(n.created_at)}</td><td class="small">${{ league: 'League', fantasy: 'Fantasy', highlight: 'Highlight' }[n.category] || ''}</td><td style="white-space:normal"><a href="#/news/${n.id}">${esc(n.title)}</a></td><td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-edit="${n.id}">Edit</button><button class="btn sm red" data-del="${n.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="3" class="muted">No articles yet.</td></tr>'}</table></div></div>`;
  el.querySelector('#nf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api(ed ? `/admin/news/${ed.id}` : '/admin/news', { method: ed ? 'PUT' : 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(ed ? 'Saved.' : 'Published.', 'ok'); admNews(el); } catch (x) { toast(x.message, 'err'); }
  };
  const c = el.querySelector('#cancel'); if (c) c.onclick = () => admNews(el);
  el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => admNews(el, Number(b.dataset.edit)));
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (await ask('Delete this article?')) { await api(`/admin/news/${b.dataset.del}`, { method: 'DELETE' }); admNews(el); } });
}

async function admFeed(el) {
  const st = await api('/admin/feed');
  const ago = (t) => (t ? `${fmtDate(t)}` : 'never');
  const cov = st.coverage && st.coverage.fixtures ? st.coverage.fixtures : null;
  const yes = (v) => (v ? '<span class="pill green">Yes</span>' : v === false ? '<span class="pill red">No</span>' : '<span class="pill">?</span>');
  el.innerHTML = `
    <div class="card"><h2>Automatic results</h2>
      ${st.keySet ? '' : `<div class="pill red" style="margin-bottom:.6rem">Not connected</div>
        <ol class="small"><li>Create a free account at <a href="https://dashboard.api-football.com/register" target="_blank" rel="noopener">api-football.com</a> and copy your API key.</li>
        <li>In Railway → <b>maravvi-fantansy</b> service → <b>Variables</b>, add <code>API_FOOTBALL_KEY</code> with that key.</li>
        <li>Come back here and click <b>Import season from feed</b>.</li></ol>`}
      <dl class="kv">
        <dt>Feed</dt><dd>API-Football ${st.keySet ? '<span class="pill green">Key set</span>' : ''}</dd>
        <dt>League</dt><dd>${st.league.name ? `${esc(st.league.name)} · season ${st.league.season}` : '–'}</dd>
        <dt>Auto updates</dt><dd>${st.auto ? '<span class="pill green">On</span>' : '<span class="pill">Off</span>'} <button class="btn sm ghost" id="autoT">${st.auto ? 'Turn off' : 'Turn on'}</button></dd>
        <dt>Last live check</dt><dd>${ago(st.lastLive)}</dd>
        <dt>Last full import</dt><dd>${ago(st.lastFull)}</dd>
        <dt>Requests today</dt><dd>${st.requestsToday} of ${st.dailyLimit}${st.remaining != null ? ` · plan reports ${st.remaining} left` : ''}</dd>
        <dt>Fixtures</dt><dd>${st.feed_fixtures} from feed · ${st.other_fixtures} not from feed · ${st.manual_fixtures} hand-entered</dd>
        <dt>Players from feed</dt><dd>${st.feed_players}</dd>
      </dl>
      ${cov ? `<h3 style="margin-top:1rem">What the feed covers for this league</h3><dl class="kv"><dt>Goals & cards (events)</dt><dd>${yes(cov.events)}</dd><dt>Line-ups</dt><dd>${yes(cov.lineups)}</dd><dt>Player statistics</dt><dd>${yes(cov.statistics_players)}</dd></dl>
        <p class="tiny muted">Without player statistics, minutes come from line-ups and substitutions, goals/assists/cards from match events; saves count as 0.</p>` : ''}
      <div class="inline" style="margin-top:1rem">
        <button class="btn" id="imp" ${st.keySet ? '' : 'disabled'}>Import season from feed</button>
        <button class="btn ghost" data-sync="live" ${st.keySet && st.league.id ? '' : 'disabled'}>Check live scores now</button>
        <button class="btn ghost" data-sync="fixtures" ${st.keySet && st.league.id ? '' : 'disabled'}>Update schedule</button>
        <button class="btn ghost" data-sync="squads" ${st.keySet && st.league.id ? '' : 'disabled'}>Update squads</button>
      </div>
      <p class="tiny muted">Import replaces the generated schedule with the real one, adds the real clubs and squads (new players start at GK/DEF 4.5, MID 5.5, FWD 6.0 — adjust prices under Players), removes unused sample players, and loads results already played.</p>
    </div>
    ${st.unmappedClubs.length && st.league.id ? `<div class="card"><h2>Clubs not linked to the feed</h2><p class="small muted">Their matches can't update automatically. Enter the feed's team id, or delete the club if it isn't in the league.</p>
      ${st.unmappedClubs.map((c) => `<div class="inline" style="margin:.3rem 0"><span style="min-width:200px">${esc(c.name)}</span><input data-ext="${c.id}" placeholder="Feed team id" style="width:140px"><button class="btn sm ghost" data-link="${c.id}">Link</button></div>`).join('')}</div>` : ''}
    <div class="card"><h2>Activity</h2><div class="table-wrap"><table><tr><th>When</th><th>What</th></tr>
      ${st.log.map((l) => `<tr><td class="small">${fmtDate(l.at)}</td><td class="small" style="white-space:normal">${l.level === 'error' ? '<span class="pill red">Error</span> ' : ''}${esc(l.message)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Nothing yet.</td></tr>'}</table></div></div>`;
  const busy = (b, t) => { b.disabled = true; b.textContent = t; };
  document.getElementById('autoT').onclick = async () => { await api('/admin/feed/auto', { method: 'PUT', body: { on: !st.auto } }); admFeed(el); };
  document.getElementById('imp').onclick = async (e) => {
    if (!await ask('Import the real season from the feed?\n\nThis replaces the generated schedule (and its test results) with the real fixtures, adds the real clubs and squads, and removes unused sample players. Managers keep their teams.', { ok: 'Import season' })) return;
    busy(e.target, 'Importing… this can take a few minutes');
    try { const r = await api('/admin/feed/import', { method: 'POST', body: { replace: true } }); toast(`Imported ${r.fixtures.fixtures} fixtures, ${r.teams.teams} clubs, ${r.squads.total} players.`, 'ok'); await refreshBoot(); S.fixtures = null; admFeed(el); } catch (x) { toast(x.message, 'err'); admFeed(el); }
  };
  el.querySelectorAll('[data-sync]').forEach((b) => b.onclick = async () => {
    busy(b, 'Working…');
    try { await api('/admin/feed/sync', { method: 'POST', body: { what: b.dataset.sync } }); toast('Done.', 'ok'); await refreshBoot(); S.fixtures = null; } catch (x) { toast(x.message, 'err'); }
    admFeed(el);
  });
  el.querySelectorAll('[data-link]').forEach((b) => b.onclick = async () => {
    await api(`/admin/clubs/${b.dataset.link}/ext`, { method: 'PUT', body: { ext_id: el.querySelector(`[data-ext="${b.dataset.link}"]`).value } });
    toast('Linked.', 'ok'); admFeed(el);
  });
}

async function admResults(el) {
  await ensureFixtures();
  const gws = S.boot.gameweeks;
  const sel = S.admGw || S.boot.current || S.boot.next || (gws[0] && gws[0].number);
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Enter results</h2><div class="inline"><button class="btn ghost sm" id="simGw">Simulate results</button><select id="g" style="width:auto">${gws.map((g) => `<option value="${g.number}" ${g.number === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div></div>
    ${S.fixtures.filter((f) => f.gw === sel).map((f) => `<div class="inline" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:.5rem 0">
      <span><b>${esc(C(f.home_club_id).name)}</b> ${f.home_score ?? ''} – ${f.away_score ?? ''} <b>${esc(C(f.away_club_id).name)}</b>
      <span class="tiny muted">${fmtDate(f.kickoff)}</span> ${f.finished ? '<span class="pill green">FT</span>' : f.started ? '<span class="pill amber">Live</span>' : ''}
      ${f.manual ? '<span class="pill amber" title="Entered by hand — the feed will not change it">Manual</span>' : f.ext_id ? '<span class="pill" title="Updated automatically">Auto</span>' : ''}</span>
      <span class="inline">${f.manual && f.ext_id ? `<button class="btn sm ghost" data-unlock="${f.id}">Use feed again</button>` : ''}<button class="btn sm" data-res="${f.id}">Enter result</button></span></div>`).join('') || '<p class="muted">No fixtures.</p>'}
    <p class="tiny muted">Matches marked <b>Auto</b> update by themselves from the data feed. Entering a result by hand marks it <b>Manual</b> so the feed leaves it alone.</p></div>`;
  document.getElementById('g').onchange = (e) => { S.admGw = Number(e.target.value); admResults(el); };
  document.getElementById('simGw').onclick = () => simulateGw(gwByNum(sel).id, async () => { await refreshBoot(); S.fixtures = null; admResults(el); });
  el.querySelectorAll('[data-res]').forEach((b) => b.onclick = () => resultForm(Number(b.dataset.res), () => admResults(el)));
  el.querySelectorAll('[data-unlock]').forEach((b) => b.onclick = async () => { await api(`/admin/fixtures/${b.dataset.unlock}/unlock`, { method: 'POST' }); toast('The feed will update this match again.', 'ok'); S.fixtures = null; admResults(el); });
}

async function simulateGw(gwId, done) {
  const gw = S.boot.gameweeks.find((g) => g.id === gwId);
  if (!await ask(`Simulate random results for every unplayed match in ${gw.name}?\n\nThis is for testing: it fills in scores and player stats and updates everyone's points.${new Date(gw.deadline) > new Date() ? ' The gameweek deadline will be moved to now, so teams lock.' : ''} Matches already marked full time are left as they are.`, { ok: 'Simulate results' })) return;
  toast('Simulating…');
  try { const r = await api(`/admin/gameweeks/${gwId}/simulate`, { method: 'POST' }); toast(`Simulated ${r.simulated} matches and updated points.`, 'ok'); await done(); } catch (x) { toast(x.message, 'err'); }
}

async function resultForm(fid, done) {
  const d = await api(`/fixtures/${fid}`);
  const f = d.fixture;
  const statsBy = Object.fromEntries(d.stats.map((s) => [s.player_id, s]));
  const fields = [['minutes', 'Min'], ['goals', 'G'], ['assists', 'A'], ['saves', 'Sv'], ['pens_saved', 'PS'], ['pens_missed', 'PM'], ['yellow', 'YC'], ['red', 'RC'], ['own_goals', 'OG'], ['bonus', 'Bon']];
  const sideTable = (clubId) => {
    const players = S.boot.players.filter((p) => p.club_id === clubId).sort((a, b) => POS_ORDER[a.position] - POS_ORDER[b.position]);
    return `<h3>${esc(C(clubId).name)}</h3><div class="table-wrap"><table><tr><th>Player</th>${fields.map(([, l]) => `<th class="num">${l}</th>`).join('')}</tr>
      ${players.map((p) => `<tr data-pid="${p.id}"><td><span class="pos ${p.position}">${p.position}</span> ${esc(p.name)}</td>${fields.map(([k]) => `<td><input data-k="${k}" type="number" min="0" style="width:52px;padding:.3rem" value="${statsBy[p.id] ? statsBy[p.id][k] : ''}"></td>`).join('')}</tr>`).join('')}</table></div>`;
  };
  const m = modal(`${modalHead(`${esc(C(f.home_club_id).name)} v ${esc(C(f.away_club_id).name)}`, `Gameweek ${f.gw} · ${fmtDate(f.kickoff)}`)}
    <div class="inline"><label style="margin:0">Score</label><input id="hs" type="number" min="0" style="width:70px" value="${f.home_score ?? ''}"> – <input id="as" type="number" min="0" style="width:70px" value="${f.away_score ?? ''}">
      <label style="margin:0"><input type="checkbox" id="started" ${f.started ? 'checked' : ''} style="width:auto"> Started</label>
      <label style="margin:0"><input type="checkbox" id="finished" ${f.finished ? 'checked' : ''} style="width:auto"> Full time</label></div>
    <p class="tiny muted">Min = minutes, G = goals, A = assists, Sv = saves, PS/PM = penalties saved/missed, YC/RC = cards, OG = own goals, Bon = bonus (0–3). Goals conceded are taken from the score. Leave rows blank for players who didn't feature.</p>
    ${sideTable(f.home_club_id)}${sideTable(f.away_club_id)}
    <button class="btn green block" id="saveRes" style="margin-top:1rem">Save result & update points</button>`, { wide: true });
  m.el.querySelector('#saveRes').onclick = async () => {
    const stats = [...m.el.querySelectorAll('tr[data-pid]')].map((tr) => {
      const s = { player_id: Number(tr.dataset.pid) };
      tr.querySelectorAll('input').forEach((i) => { s[i.dataset.k] = i.value; });
      return s;
    }).filter((s) => fields.some(([k]) => s[k] !== '' && Number(s[k]) > 0));
    try {
      await api(`/admin/fixtures/${fid}/result`, { method: 'PUT', body: { home_score: m.el.querySelector('#hs').value, away_score: m.el.querySelector('#as').value, started: m.el.querySelector('#started').checked, finished: m.el.querySelector('#finished').checked, stats } });
      m.close(); toast('Result saved and points updated.', 'ok'); await refreshBoot(); S.fixtures = null; done();
    } catch (x) { toast(x.message, 'err'); }
  };
}

async function admGameweeks(el) {
  const gws = S.boot.gameweeks;
  el.innerHTML = `<div class="card flush"><div class="table-wrap"><table><tr><th>#</th><th>Name</th><th>Deadline (Malawi time)</th><th>Status</th><th class="num">Avg</th><th></th></tr>
    ${gws.map((g) => `<tr><td>${g.number}</td><td><input data-name="${g.id}" value="${esc(g.name)}" style="min-width:140px"></td><td><input type="datetime-local" data-dl="${g.id}" value="${toLocalInput(g.deadline)}"></td>
      <td>${g.is_finished ? '<span class="pill green">Finished</span>' : new Date(g.deadline) < new Date() ? '<span class="pill amber">In play</span>' : '<span class="pill">Upcoming</span>'}</td><td class="num">${g.avg ?? '–'}</td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-save="${g.id}">Save</button><button class="btn sm ghost" data-sim="${g.id}">Simulate results</button><button class="btn sm ghost" data-recalc="${g.id}">Recalculate</button><button class="btn sm" data-final="${g.id}">Finalize</button><button class="btn sm red" data-del="${g.id}">×</button></td></tr>`).join('')}
    </table></div></div>
    <p class="tiny muted">The season has ${S.boot.seasonGameweeks} gameweeks (each club plays 30 matches, 8 per gameweek). Gameweeks finalize automatically 2 hours after their last match.</p>
    <div class="card" id="gwMails"></div>`;
  admGameweekEmails(el.querySelector('#gwMails')).catch((x) => toast(x.message, 'err'));
  el.querySelectorAll('[data-save]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.save;
    try { await api(`/admin/gameweeks/${id}`, { method: 'PUT', body: { name: el.querySelector(`[data-name="${id}"]`).value, deadline: fromLocalInput(el.querySelector(`[data-dl="${id}"]`).value) } }); toast('Saved.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  });
  el.querySelectorAll('[data-sim]').forEach((b) => b.onclick = () => simulateGw(Number(b.dataset.sim), () => reloadAdmin()));
  el.querySelectorAll('[data-recalc]').forEach((b) => b.onclick = async () => { const r = await api(`/admin/gameweeks/${b.dataset.recalc}/recalculate`, { method: 'POST' }); toast(`Recalculated ${r.teams} teams.`, 'ok'); reloadAdmin(); });
  el.querySelectorAll('[data-final]').forEach((b) => b.onclick = async () => { if (!await ask('Finalize this gameweek?\n\nMake sure all results are in first.', { ok: 'Finalize', danger: false })) return; await api(`/admin/gameweeks/${b.dataset.final}/finalize`, { method: 'POST' }); toast('Gameweek finalized.', 'ok'); reloadAdmin(); });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!await ask('Delete this gameweek?\n\nIts fixtures, results and everyone\'s picks for it are removed.')) return; await api(`/admin/gameweeks/${b.dataset.del}`, { method: 'DELETE' }); reloadAdmin(); });
}

/* Gameweek emails: is sending set up, what was sent, preview and test */
async function admGameweekEmails(el) {
  const st = await api('/admin/gameweek-emails');
  const last = S.boot.gameweeks.filter((g) => g.teams).pop();
  const byGw = {};
  st.rows.forEach((x) => { (byGw[x.number] ||= []).push(`${x.n} ${x.status}${x.error && x.status !== 'sent' ? ` (${esc(x.error)})` : ''}`); });
  el.innerHTML = `<h2>Gameweek emails</h2><p class="small">Every manager gets an email when a gameweek is finalized. ${st.provider ? `Sending is <b>on</b> (${st.provider}).` : '<b>Sending is off</b>: add RESEND_API_KEY and MAIL_FROM in Railway.'}</p>
    ${Object.keys(byGw).sort((a, b) => b - a).map((n) => `<p class="small">Gameweek ${n}: ${byGw[n].join(', ')}</p>`).join('')}
    ${last ? `<button class="btn sm ghost" data-prev>Preview Gameweek ${last.number}</button> <button class="btn sm" data-test ${st.provider ? '' : 'disabled'}>Send me a test</button>` : ''}`;
  if (!last) return;
  el.querySelector('[data-prev]').onclick = async () => { try { const r = await api(`/admin/gameweeks/${last.id}/email`); const m = modal(`${modalHead(esc(r.subject))}<iframe sandbox title="Email preview" style="width:100%;height:65vh;border:0"></iframe>`); m.el.querySelector('iframe').srcdoc = r.html; } catch (x) { toast(x.message, 'err'); } };
  el.querySelector('[data-test]').onclick = async (e) => { const b = e.target; b.disabled = true; try { const r = await api(`/admin/gameweeks/${last.id}/email-test`, { method: 'POST' }); toast(`Test sent to ${r.to}.`, 'ok'); } catch (x) { toast(x.message, 'err'); } b.disabled = false; };
}

async function admFixtures(el) {
  await ensureFixtures();
  const gws = S.boot.gameweeks;
  const sel = S.admGw || S.boot.next || S.boot.current || (gws[0] && gws[0].number);
  const gw = gwByNum(sel);
  const clubOpts = (v) => S.boot.clubs.map((c) => `<option value="${c.id}" ${c.id === v ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const gwOpts = (v) => gws.map((g) => `<option value="${g.id}" ${g.id === v ? 'selected' : ''}>GW${g.number}</option>`).join('');
  const dg = gwShape(sel);
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Fixtures</h2><select id="g" style="width:auto">${gws.map((g) => `<option value="${g.number}" ${g.number === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
    ${dg.html}
    <p class="tiny muted">Kick-offs must be between 13:00 and 21:00 (Malawi time). Change a match's gameweek to reschedule it — a club with two matches in one gameweek has a <b>double gameweek</b>, a club with none has a <b>blank</b>. The deadline follows the earliest kick-off.</p>
    <div class="table-wrap"><table><tr><th>GW</th><th>Home</th><th>Away</th><th>Kick-off</th><th>Venue</th><th></th></tr>
    ${S.fixtures.filter((f) => f.gw === sel).map((f) => `<tr data-f="${f.id}"><td><select data-k="gameweek_id">${gwOpts(f.gameweek_id)}</select></td><td><select data-k="home_club_id">${clubOpts(f.home_club_id)}</select></td><td><select data-k="away_club_id">${clubOpts(f.away_club_id)}</select></td>
      <td><input type="datetime-local" data-k="kickoff" value="${toLocalInput(f.kickoff)}"></td><td><input data-k="venue" value="${esc(f.venue || '')}"></td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-save>Save</button><button class="btn sm red" data-del>×</button></td></tr>`).join('')}
    </table></div></div>
    ${gw ? `<div class="card"><h2>Add fixture to ${esc(gw.name)}</h2><form id="af" class="grid g4"><div><label>Home</label><select name="home_club_id">${clubOpts()}</select></div><div><label>Away</label><select name="away_club_id">${clubOpts()}</select></div>
      <div><label>Kick-off</label><input type="datetime-local" name="kickoff" required></div><div><label>Venue</label><input name="venue"></div><div><button class="btn" type="submit">Add fixture</button></div></form></div>` : '<p>Add a gameweek first.</p>'}`;
  document.getElementById('g').onchange = (e) => { S.admGw = Number(e.target.value); admFixtures(el); };
  el.querySelectorAll('tr[data-f]').forEach((tr) => {
    const id = tr.dataset.f;
    tr.querySelector('[data-save]').onclick = async () => {
      const body = {}; tr.querySelectorAll('[data-k]').forEach((i) => { body[i.dataset.k] = i.value; });
      body.kickoff = fromLocalInput(body.kickoff);
      try { await api(`/admin/fixtures/${id}`, { method: 'PUT', body }); toast('Saved.', 'ok'); await refreshBoot(); S.fixtures = null; await ensureFixtures(); admFixtures(el); } catch (x) { toast(x.message, 'err'); }
    };
    tr.querySelector('[data-del]').onclick = async () => { if (await ask('Delete this fixture and its stats?')) { await api(`/admin/fixtures/${id}`, { method: 'DELETE' }); S.fixtures = null; admFixtures(el); } };
  });
  const af = document.getElementById('af');
  if (af) af.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.kickoff = fromLocalInput(d.kickoff); d.gameweek_id = gw.id;
    try { await api('/admin/fixtures', { method: 'POST', body: d }); S.fixtures = null; admFixtures(el); } catch (x) { toast(x.message, 'err'); }
  };
}

async function admPlayers(el) {
  if (!S.admPF) { try { S.admPF = JSON.parse(localStorage.getItem('mf_adm_pf')) || null; } catch { /* none */ } }
  const f = S.admPF || (S.admPF = { club: '', pos: '', status: '', q: '' });
  try { localStorage.setItem('mf_adm_pf', JSON.stringify(f)); } catch { /* private mode */ }
  const list = S.boot.players.filter((p) => (!f.club || p.club_id === Number(f.club)) && (!f.pos || p.position === f.pos) && (!f.status || p.status === f.status) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Players (${list.length})</h2><div class="inline"><button class="btn sm" id="addP">Add player</button><button class="btn sm ghost" id="imp">Import CSV</button></div></div>
    <div class="inline adm-filters"><select id="club" style="flex:1"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><select id="pos" style="flex:1"><option value="">All positions</option>${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<option ${f.pos === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <select id="st" style="flex:1"><option value="">Any status</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${esc(k === 'a' ? 'Available' : v)}</option>`).join('')}</select></div>
    <input id="q" placeholder="Search player name" value="${esc(f.q)}" style="margin-top:.5rem"></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th>Club</th><th class="num">Price</th><th>Status</th><th class="num">Pts</th><th class="num">Sel %</th><th></th></tr>
    ${list.map((p) => `<tr><td data-sort="${esc(p.name)}"><span class="pos ${p.position}">${p.position}</span> ${esc(p.name)}</td><td>${esc(C(p.club_id).short_name)}</td><td class="num">${money(p.price)}</td>
      <td>${p.status === 'a' ? '<span class="pill green">Available</span>' : `<span class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}</span>`}</td><td class="num">${p.total_points}</td><td class="num">${p.selected_by}</td>
      <td><button class="btn sm ghost" data-edit="${p.id}">Edit</button></td></tr>`).join('')}</table></div></div>`;
  document.getElementById('club').onchange = (e) => { f.club = e.target.value; admPlayers(el); };
  document.getElementById('pos').onchange = (e) => { f.pos = e.target.value; admPlayers(el); };
  document.getElementById('st').onchange = (e) => { f.status = e.target.value; admPlayers(el); };
  document.getElementById('q').onchange = (e) => { f.q = e.target.value; admPlayers(el); };
  document.getElementById('addP').onclick = () => playerForm(null, el);
  el.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => playerForm(P(Number(b.dataset.edit)), el));
  document.getElementById('imp').onclick = () => {
    const m = modal(`${modalHead('Import players from CSV', 'One player per line: club short name, player name, position, price')}
      <textarea id="csv" placeholder="club,name,position,price&#10;BUL,Patrick Mwaungulu,MID,8.5&#10;SIL,Charles Thom,GK,5.0"></textarea>
      <p class="tiny muted">Club short names: ${S.boot.clubs.map((c) => c.short_name).join(', ')}. Positions: GK, DEF, MID, FWD.</p>
      <button class="btn" id="go">Import</button><pre class="small" id="out"></pre>`);
    m.el.querySelector('#go').onclick = async () => {
      const r = await api('/admin/players/import', { method: 'POST', body: { csv: m.el.querySelector('#csv').value } });
      m.el.querySelector('#out').textContent = `Added ${r.added} players.\n${r.errors.join('\n')}`;
      await refreshBoot();
    };
  };
}

function playerForm(p, el) {
  const m = modal(`${modalHead(p ? 'Edit player' : 'Add player')}<form id="pf">
    <label>Name</label><input name="name" value="${esc(p?.name || '')}" required>
    <div class="grid g3"><div><label>Club</label><select name="club_id">${S.boot.clubs.map((c) => `<option value="${c.id}" ${c.id === (p?.club_id ?? Number(S.admPF?.club)) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label>Position</label><select name="position">${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<option ${x === p?.position ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div><label>Price (Km)</label><input name="price" type="number" step="0.1" min="3" max="15" value="${p?.price ?? 4.5}" required></div></div>
    <label>Status</label><select name="status">${Object.entries({ a: 'Available', d: 'Doubtful', i: 'Injured', s: 'Suspended', u: 'Not in squad' }).map(([k, v]) => `<option value="${k}" ${k === (p?.status || 'a') ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <div class="grid g2"><div><label>Reason</label><input name="news" value="${esc(p?.reason || '')}" placeholder="e.g. Hamstring strain"></div>
      <div><label>Chance of playing (doubtful)</label><select name="chance">${['', 25, 50, 75].map((x) => `<option value="${x}" ${String(p?.chance ?? '') === String(x) ? 'selected' : ''}>${x === '' ? '–' : x + '%'}</option>`).join('')}</select></div></div>
    ${p?.news ? `<p class="tiny muted">Today's news: ${esc(p.news)}</p>` : ''}
    <p class="tiny muted">Player news is rewritten automatically every hour from the status, reason and the next match difficulty.</p>
    <div class="err"></div><div class="inline" style="margin-top:1rem"><button class="btn" type="submit">Save</button>${p ? '<button class="btn red" type="button" id="delP">Delete</button>' : ''}</div></form>`);
  m.el.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target)); d.club_id = Number(d.club_id);
    try { await api(p ? `/admin/players/${p.id}` : '/admin/players', { method: p ? 'PUT' : 'POST', body: d }); m.close(); await refreshBoot(); admPlayers(el); toast('Saved.', 'ok'); } catch (x) { m.el.querySelector('.err').textContent = x.message; }
  };
  const del = m.el.querySelector('#delP');
  if (del) del.onclick = async () => { if (!await ask('Delete this player?')) return; try { await api(`/admin/players/${p.id}`, { method: 'DELETE' }); m.close(); await refreshBoot(); admPlayers(el); } catch (x) { m.el.querySelector('.err').textContent = x.message; } };
}

async function admClubs(el) {
  const cnt = [5, 4, 3, 2, 1].map((r) => `${S.boot.clubs.filter((c) => c.rating === r).length}× ${r}`).join(' · ');
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Club ratings</h2><button class="btn sm ghost" id="rerate">Re-rate all from table</button></div>
    <p class="small muted">Each club's rating (1 easy – 5 hard) is the difficulty of playing against it. Ratings follow the log table after every gameweek: 4 clubs rated 5, then 3 each rated 4, 3, 2 and 1. Pick a number to fix a club's rating; pick Auto to let the table decide.</p><p class="small"><b>Now:</b> ${cnt}</p></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>Name</th><th>Short</th><th class="num">Rating</th><th>Colours</th><th class="num">Players</th><th></th></tr>
    ${[...S.boot.clubs].sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name)).map((c) => `<tr data-c="${c.id}"><td data-sort="${esc(c.name)}"><input data-k="name" value="${esc(c.name)}"></td><td data-sort="${esc(c.short_name)}"><input data-k="short_name" value="${esc(c.short_name)}" style="width:70px" maxlength="4"></td>
      <td class="num" data-sort="${c.rating}"><select data-k="rating" style="width:auto"><option value="auto" ${c.rating_locked ? '' : 'selected'}>Auto (${c.rating})</option>${[5, 4, 3, 2, 1].map((r) => `<option value="${r}" ${c.rating_locked && c.rating === r ? 'selected' : ''}>${r}${c.rating_locked && c.rating === r ? ' (fixed)' : ''}</option>`).join('')}</select> <span class="fdr fdr${c.rating}" style="display:inline-block;min-width:1.6em">${c.rating}</span></td>
      <td class="inline" style="flex-wrap:nowrap"><input type="color" data-k="color" value="${c.color}" style="width:44px;padding:2px"><input type="color" data-k="color2" value="${c.color2}" style="width:44px;padding:2px"><span class="shirt" style="width:30px;height:28px;display:inline-block">${shirt(c)}</span></td>
      <td class="num">${S.boot.players.filter((p) => p.club_id === c.id).length}</td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-save>Save</button><button class="btn sm red" data-del>×</button></td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>Add club</h2><form id="ac" class="grid g4"><div><label>Name</label><input name="name" required></div><div><label>Short name</label><input name="short_name" maxlength="4" required></div>
      <div><label>Colours</label><div class="inline" style="flex-wrap:nowrap"><input type="color" name="color" value="#0059a6" style="width:50px"><input type="color" name="color2" value="#ffffff" style="width:50px"></div></div><div><label>&nbsp;</label><button class="btn" type="submit">Add club</button></div></form></div>`;
  el.querySelectorAll('tr[data-c]').forEach((tr) => {
    tr.querySelector('[data-save]').onclick = async () => { const b = {}; tr.querySelectorAll('[data-k]').forEach((i) => { b[i.dataset.k] = i.value; }); try { await api(`/admin/clubs/${tr.dataset.c}`, { method: 'PUT', body: b }); toast('Saved.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
    tr.querySelector('[data-del]').onclick = async () => { if (!await ask('Delete this club?\n\nIts players are removed too.')) return; try { await api(`/admin/clubs/${tr.dataset.c}`, { method: 'DELETE' }); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
  });
  document.getElementById('rerate').onclick = async () => {
    if (!(await ask('Re-rate every club from the log table?\n\nFixed ratings are cleared and all clubs go back to Auto.', { ok: 'Re-rate', danger: false }))) return;
    try { await api('/admin/clubs/rate', { method: 'POST', body: { unlock: true } }); toast('Ratings updated.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  };
  document.getElementById('ac').onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/clubs', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
}

async function admUsers(el) {
  const users = await api('/admin/users');
  el.innerHTML = `<div class="adm-bar"><input id="uq" placeholder="Search name, email or team" style="max-width:320px"><span class="small muted">${users.length} users · ${users.filter((u) => u.team_name).length} with a team · ${users.filter((u) => u.services.length).length} with a sign-in service</span></div>
    <div class="card flush"><div class="table-wrap"><table id="ut"><tr><th>Name</th><th>Email</th><th>Team</th><th class="num">Pts</th><th class="num">Leagues</th><th>Joined</th><th>Admin</th><th></th></tr>
    ${users.map((u) => `<tr class="click" data-u="${u.id}" data-s="${esc(`${u.name} ${u.email} ${u.team_name || ''}`.toLowerCase())}"><td><b>${esc(u.name)}</b>${u.services.map((x) => ` <span class="pill">${esc((SERVICES[x] || [x])[0])}</span>`).join('')}</td><td class="small">${esc(u.email)}</td><td>${esc(u.team_name || '–')}</td><td class="num">${u.total_points ?? ''}</td><td class="num">${u.leagues}</td><td class="small">${new Date(u.created_at).toLocaleDateString('en-GB')}</td>
      <td><input type="checkbox" data-admin="${u.id}" ${u.is_admin ? 'checked' : ''} ${u.id === S.me.id ? 'disabled' : ''} style="width:auto"></td>
      <td>${u.id !== S.me.id ? `<button class="btn sm red" data-del="${u.id}">Delete</button>` : ''}</td></tr>`).join('')}</table></div></div>`;
  el.querySelector('#uq').oninput = (e) => { const q = e.target.value.toLowerCase(); el.querySelectorAll('#ut tr[data-s]').forEach((r) => { r.style.display = r.dataset.s.includes(q) ? '' : 'none'; }); };
  el.querySelectorAll('[data-admin]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = async () => { await api(`/admin/users/${c.dataset.admin}/admin`, { method: 'PUT', body: { is_admin: c.checked } }); toast('Updated.', 'ok'); }; });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async (e) => { e.stopPropagation(); if (await ask('Delete this user?\n\nTheir fantasy team is removed too, and this email can never be registered again.', { typeToConfirm: 'DELETE' })) { await api(`/admin/users/${b.dataset.del}`, { method: 'DELETE' }); admUsers(el); } });
  el.querySelectorAll('tr[data-u]').forEach((r) => r.onclick = () => {
    const u = users.find((x) => x.id === Number(r.dataset.u));
    modal(`${modalHead(esc(u.name), esc(u.email))}<dl class="kv"><dt>Phone</dt><dd>${esc(u.phone || '–')}</dd><dt>Sign-in</dt><dd>${u.services.length ? `${esc(u.services.map((x) => (SERVICES[x] || [x])[0]).join(', '))} (and password if set)` : 'Email and password'}</dd>
      <dt>Role</dt><dd>${u.is_admin ? 'Admin' : 'Manager'}</dd><dt>Joined</dt><dd>${new Date(u.created_at).toLocaleString('en-GB')}</dd>
      <dt>Team</dt><dd>${esc(u.team_name || 'No team this season')}</dd><dt>Points</dt><dd>${u.total_points ?? '–'}</dd><dt>Leagues</dt><dd>${u.leagues}</dd></dl>
      ${u.team_name ? `<div class="inline" style="margin-top:1rem"><a class="btn" href="#/points/${u.id}" data-close>View points</a></div>` : ''}`);
  });
}

async function admTeams(el) {
  const teams = await api('/admin/teams');
  const chips = (t) => [t.wildcard_used && 'WC', t.bench_boost_used && 'BB', t.triple_captain_used && 'TC'].filter(Boolean).join(' ') || '–';
  el.innerHTML = `<div class="adm-bar"><input id="tq" placeholder="Search team or manager" style="max-width:320px"><span class="small muted">${teams.length} team${teams.length === 1 ? "" : "s"} this season</span></div>
    <div class="card flush"><div class="table-wrap"><table id="tt"><tr><th class="num">#</th><th>Team</th><th class="num">Pts</th><th class="num">Value</th><th class="num">Bank</th><th class="num">FT</th><th class="num">Transfers</th><th>Chips used</th><th class="num">Leagues</th><th>From</th></tr>
    ${teams.map((t) => `<tr class="click" data-href="#/points/${t.user_id}" data-s="${esc(`${t.team_name} ${t.manager} ${t.email}`.toLowerCase())}"><td class="num">${t.rank}</td><td><b>${esc(t.team_name)}</b><div class="tiny muted">${esc(t.manager)}</div></td><td class="num"><b>${t.total_points}</b></td>
      <td class="num">K${Number(t.value).toFixed(1)}m</td><td class="num">K${Number(t.bank).toFixed(1)}m</td><td class="num">${t.free_transfers}</td><td class="num">${t.transfers}</td><td class="small">${chips(t)}</td><td class="num">${t.leagues}</td><td class="small">GW${t.first_gw}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">No teams yet.</td></tr>'}</table></div></div>
    <p class="tiny muted">Tap a team to see its points and line-up.</p>`;
  el.querySelector('#tq').oninput = (e) => { const q = e.target.value.toLowerCase(); el.querySelectorAll('#tt tr[data-s]').forEach((r) => { r.style.display = r.dataset.s.includes(q) ? '' : 'none'; }); };
  el.querySelectorAll('tr[data-href]').forEach((r) => r.onclick = () => { location.hash = r.dataset.href; });
}

async function admLeagues(el) {
  const ls = await api('/admin/leagues');
  el.innerHTML = `<div class="adm-bar"><span class="small muted">${ls.length} private league${ls.length === 1 ? '' : 's'}</span></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>League</th><th>Code</th><th>Created by</th><th class="num">Managers</th><th>Leader</th><th>Starts</th><th>Created</th><th></th></tr>
    ${ls.map((l) => `<tr class="click" data-href="#/league/${l.id}"><td><b>${esc(l.name)}</b></td><td><b style="letter-spacing:.1em">${esc(l.code)}</b></td><td>${esc(l.owner || '–')}<div class="tiny muted">${esc(l.owner_email || '')}</div></td>
      <td class="num">${l.members}</td><td>${esc(l.leader || '–')}</td><td class="small">GW${l.start_gw}</td><td class="small">${new Date(l.created_at).toLocaleDateString('en-GB')}</td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-copy="${esc(l.code)}" data-name="${esc(l.name)}">Copy invite</button><button class="btn sm red" data-dell="${l.id}" data-name="${esc(l.name)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No leagues yet.</td></tr>'}</table></div></div>
    <p class="tiny muted">Tap a league to open its table.</p>`;
  el.querySelectorAll('tr[data-href]').forEach((r) => r.onclick = () => { location.hash = r.dataset.href; });
  el.querySelectorAll('[data-copy]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); shareCode({ name: b.dataset.name, code: b.dataset.copy }); });
  el.querySelectorAll('[data-dell]').forEach((b) => b.onclick = async (e) => {
    e.stopPropagation();
    if (!(await ask(`Delete ${b.dataset.name}?\n\nThe league and its table are removed for every member. Their teams and points stay.`, { typeToConfirm: 'DELETE' }))) return;
    try { await api(`/admin/leagues/${b.dataset.dell}`, { method: 'DELETE' }); toast('League deleted.', 'ok'); admLeagues(el); } catch (x) { toast(x.message, 'err'); }
  });
}

/* ======================= Start ======================= */
(async function start() {
  try {
    const [me] = await Promise.all([api('/auth/me'), refreshBoot()]);
    S.me = me.user; S.adminSession = !!me.adminSession; IDLE_MIN = me.idleMinutes || IDLE_MIN;
    if (me.sessionEnded) setTimeout(() => toast(`You were signed out after ${IDLE_MIN} minutes of inactivity.`, 'err'), 300);
    if (S.me) await refreshTeam();
  } catch (e) { $app.innerHTML = `<div class="card empty-state"><h2>Can't reach the server</h2><p>${esc(e.message)}</p></div>`; return; }
  render();
  // New version deployed? Reload quietly on the next page change, or right away when the tab comes back into view.
  const myVersion = (document.querySelector('meta[name=app-version]') || {}).content;
  let stale = false;
  const checkVersion = async () => {
    try { const { version } = await api('/version'); if (myVersion && version && version !== myVersion) stale = true; } catch { /* offline */ }
  };
  setInterval(checkVersion, 120000);
  // Sign out after IDLE_MIN minutes of inactivity (checked every 15s and when the tab comes back)
  const idleCheck = async () => {
    if (!S.me || Date.now() - lastActive < IDLE_MIN * 60000) return;
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* offline */ }
    S.me = null; S.team = null; S.adminSession = false;
    document.querySelectorAll('.modal-bg').forEach((m) => m.remove());
    location.hash = '#/login'; render();
    ask(`You were signed out after ${IDLE_MIN} minutes of inactivity.\n\nLog in again to continue.`, { ok: 'OK', cancel: false, danger: false });
  };
  setInterval(idleCheck, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') idleCheck(); });
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') { await checkVersion(); if (stale && !document.querySelector('.modal-bg')) location.reload(); } });
  window.addEventListener('hashchange', () => { if (stale) location.reload(); });
  setInterval(() => document.querySelectorAll('.countdown[data-deadline]').forEach((c) => {
    c.innerHTML = countdown(c.dataset.deadline);
    if (new Date(c.dataset.deadline) <= Date.now() && !c.dataset.done) { c.dataset.done = '1'; refreshBoot().then(() => render(true)); }
  }), 1000);
}());
