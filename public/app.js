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
const STATUS = { a: '', d: 'Doubtful', i: 'Injured', s: 'Suspended', u: 'Unavailable' };
const fmtDate = (d, opts = {}) => new Date(d).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...opts });
const fmtDay = (d) => new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const toLocalInput = (iso) => (iso ? new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(0, 16) : '');
const fromLocalInput = (v) => (v ? new Date(`${v}:00+02:00`).toISOString() : null);
const gwByNum = (n) => S.boot.gameweeks.find((g) => g.number === n);

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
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
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  team: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3L3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-1 2-2.5 3-4 3S9 5 8 3z"/></svg>',
  transfers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg>',
  points: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  leagues: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg>',
};

function renderChrome() {
  let route = location.hash.split('/')[1] || '';
  if (route === 'results' || route === 'match') route = 'fixtures';
  const links = S.me
    ? [['', 'Home'], ['team', 'Pick Team'], ['transfers', 'Transfers'], ['points', 'Points'], ['leagues', 'Leagues'], ['fixtures', 'Fixtures'], ['table', 'Table'], ['stats', 'Stats'], ['rules', 'Rules']]
        .concat(S.me.is_admin ? [['admin', 'Admin']] : [])
    : [['', 'Home'], ['fixtures', 'Fixtures'], ['results', 'Results'], ['table', 'Table'], ['stats', 'Stats'], ['rules', 'Rules'], ['login', 'Log in']];
  document.getElementById('topbar').innerHTML = `
    <a class="brand" href="#/"><span class="logo">M</span><span>Maravvi Fantasy<small>FDH Bank Premiership</small></span></a>
    <nav class="nav">${links.map(([r, l]) => `<a href="#/${r}" class="${route === r ? 'active' : ''}">${l}</a>`).join('')}</nav>
    ${S.me ? `<a class="userchip" href="#/profile">👤 ${esc(S.me.name.split(' ')[0])}</a>` : ''}
    <button class="menu-btn" id="menuBtn" aria-label="Menu">☰</button>`;
  document.getElementById('menuBtn').onclick = () => {
    const m = modal(`${modalHead('Menu')}<div class="menu-list">${links.map(([r, l]) => `<a class="btn ghost block" href="#/${r}" data-close>${l}</a>`).join('')}
      ${S.me ? '<a class="btn ghost block" href="#/profile" data-close>My account</a>' : '<a class="btn block" href="#/register" data-close>Create account</a>'}</div>`);
    m.el.querySelectorAll('a').forEach((a) => a.addEventListener('click', m.close));
  };
  const bn = document.getElementById('bottomnav');
  bn.innerHTML = S.me
    ? [['', 'Home', 'home'], ['team', 'Pick Team', 'team'], ['transfers', 'Transfers', 'transfers'], ['points', 'Points', 'points'], ['leagues', 'Leagues', 'leagues']]
        .map(([r, l, i]) => `<a href="#/${r}" class="${route === r ? 'active' : ''}">${ICONS[i]}${l}</a>`).join('')
    : '';
  bn.classList.toggle('hidden', !S.me);
}

/* ======================= Router ======================= */
const routes = {
  '': pageHome, login: pageLogin, register: pageRegister, forgot: pageForgot, reset: pageReset,
  create: pageCreate, team: pageTeam, transfers: pageTransfers, points: pagePoints, history: pageHistory,
  leagues: pageLeagues, league: pageLeague, fixtures: (gw) => pageMatches('fixtures', gw),
  stats: (tab, arg) => pageStats(tab || 'leaders', arg), results: (gw) => pageMatches('results', gw),
  table: () => pageMatches('table'), match: pageMatch, rules: pageRules,
  profile: pageProfile, admin: pageAdmin,
};
const LIVE_PAGES = new Set(['', 'fixtures', 'results', 'table', 'match', 'points', 'league']);
const needsLogin = new Set(['create', 'team', 'transfers', 'points', 'history', 'leagues', 'league', 'profile', 'admin']);

async function render(keepScroll = false) {
  const [, name = '', ...args] = location.hash.replace(/^#/, '').split('/');
  clearTimeout(S.liveTimer);
  const y = window.scrollY;
  renderChrome();
  if (!keepScroll) window.scrollTo(0, 0);
  if (needsLogin.has(name) && !S.me) { location.hash = '#/login'; return; }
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
  $app.innerHTML = `<div class="auth-wrap"><div class="center"><div class="auth-icon">M</div><h1>${title}</h1><p class="muted">${sub}</p></div><div class="card">${body}</div></div>`;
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

function pageLogin() {
  if (S.me) { location.hash = '#/'; return; }
  authShell('Welcome back', 'Log in to your account', `
    <form id="f">
      <label>Email</label><input name="email" type="email" placeholder="you@example.com" required autocomplete="email">
      <div class="inline" style="justify-content:space-between"><label>Password</label><a class="small" href="#/forgot">Forgot password?</a></div>
      <input name="password" type="password" placeholder="••••••••" required autocomplete="current-password">
      <div class="err"></div>
      <button class="btn block" type="submit">Log in</button>
    </form>
    <p class="center small" style="margin-bottom:0">Don't have an account? <a href="#/register">Create one</a></p>`);
  bindForm('f', async (d) => {
    S.me = (await api('/auth/login', { method: 'POST', body: d })).user;
    await refreshTeam();
    location.hash = S.team && S.team.entry ? '#/' : '#/create';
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
    </form>
    <p class="center small" style="margin-bottom:0">Already have an account? <a href="#/login">Log in</a></p>`);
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
async function pageHome() {
  S.fixtures = await api('/fixtures');
  const b = S.boot;
  const next = b.next ? gwByNum(b.next) : null;
  const cur = b.current ? gwByNum(b.current) : null;
  const upcoming = next ? S.fixtures.filter((f) => f.gw === next.number) : [];

  if (!S.me) {
    $app.innerHTML = `
      <div class="hero"><h1>Malawi's fantasy football game</h1>
        <p style="max-width:560px;opacity:.95">Pick 15 players from the FDH Bank Premiership, captain your stars every gameweek and beat your friends in private leagues.</p>
        ${next ? `<div class="lbl" style="margin-top:1rem">${esc(next.name)} deadline</div>${countdownEl(next.deadline)}` : ''}
        <div class="inline" style="margin-top:1.2rem"><a class="btn green" href="#/register">Play now — it's free</a><a class="btn ghost" href="#/login">Log in</a></div></div>
      <div class="grid g3">
        <div class="card"><h3>1. Pick your squad</h3><p class="muted small">Choose 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards with a MK ${b.rules.budget}m budget — max 3 from one club.</p></div>
        <div class="card"><h3>2. Set your line-up</h3><p class="muted small">Start 11 players each gameweek and pick a captain who scores double points.</p></div>
        <div class="card"><h3>3. Compete</h3><p class="muted small">Score points from real match performances. Climb the overall table and create leagues with friends.</p></div>
      </div>
      <div class="grid g2">${fixturesCard(next, upcoming)}${miniTable()}</div>`;
    return;
  }

  await refreshTeam();
  const t = S.team;
  if (!t.entry) {
    $app.innerHTML = `<div class="hero"><h1>Welcome, ${esc(S.me.name.split(' ')[0])}!</h1><p>You haven't picked a squad yet. Choose 15 players to enter the game.</p>
      ${next ? `<div class="lbl">${esc(next.name)} deadline · ${fmtDate(next.deadline)}</div>${countdownEl(next.deadline)}` : ''}
      <div style="margin-top:1rem"><a class="btn green" href="#/create">Pick your squad</a></div></div>${fixturesCard(next, upcoming)}`;
    return;
  }
  const e = t.entry;
  let curPts = null;
  if (cur && cur.number >= e.first_gw) {
    try { curPts = await api(`/points/${S.me.id}/${cur.number}`); } catch { /* none */ }
  }
  const topThisGw = cur ? await topPlayersOfGw(cur.number) : [];
  const leagues = await api('/leagues');
  $app.innerHTML = `
    <div class="hero">
      <div class="lbl">${esc(S.me.name)}</div><h1>${esc(e.team_name)}</h1>
      <div class="row">
        ${curPts ? `<div><div class="big">${curPts.points}</div><div class="lbl">${esc(cur.name)} points</div></div>` : ''}
        <div><div class="big">${e.total_points}</div><div class="lbl">Total points</div></div>
        <div><div class="big">${e.overall_rank.toLocaleString()}</div><div class="lbl">Overall rank of ${b.totalTeams.toLocaleString()}</div></div>
        ${cur && cur.avg != null ? `<div><div class="big">${cur.avg}</div><div class="lbl">Average</div></div><div><div class="big">${cur.highest}</div><div class="lbl">Highest</div></div>` : ''}
      </div>
      ${next ? `<div style="margin-top:1rem"><div class="lbl">${esc(next.name)} deadline · ${fmtDate(next.deadline)}</div>${countdownEl(next.deadline)}</div>` : '<p>The season has finished.</p>'}
      <div class="inline" style="margin-top:1rem">
        ${next ? '<a class="btn green" href="#/team">Pick team</a><a class="btn ghost" href="#/transfers">Transfers</a>' : ''}
        ${curPts ? '<a class="btn ghost" href="#/points">View points</a>' : ''}
      </div>
    </div>
    <div class="split">
      <div>${fixturesCard(next, upcoming)}
        <div class="card"><div class="card-head"><h2>Leagues</h2><a href="#/leagues" class="small">All leagues →</a></div>
          <div class="table-wrap"><table><tr><th>League</th><th class="num">Rank</th></tr>
          <tr class="click" data-href="#/league/overall"><td>Overall</td><td class="num">${e.overall_rank}</td></tr>
          ${leagues.map((l) => `<tr class="click" data-href="#/league/${l.id}"><td>${esc(l.name)}</td><td class="num">${l.my_rank ?? '–'}</td></tr>`).join('')}
          </table></div></div>
      </div>
      <div>
        <div class="card"><h2>Your team</h2><dl class="kv">
          <dt>Squad value</dt><dd>MK ${money(e.team_value)}m</dd><dt>In the bank</dt><dd>MK ${money(e.bank)}m</dd>
          <dt>Free transfers</dt><dd>${e.unlimited_transfers ? 'Unlimited' : e.free_transfers}</dd>
          <dt>Chips</dt><dd>${['wildcard', 'bench_boost', 'triple_captain'].filter((c) => !e[`${c}_used`]).map(chipName).join(', ') || 'All used'}</dd></dl></div>
        ${miniTable()}
        ${topThisGw.length ? `<div class="card"><h2>Top players · ${esc(cur.name)}</h2>${topThisGw.map((p) => playerRow(p, `<b>${p.gw_points} pts</b>`)).join('')}</div>` : ''}
      </div>
    </div>`;
  bindRowLinks();
  bindPlayerInfo($app);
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
    <div class="info"><b>${esc(p.name)}</b><span class="meta"><span class="club-dot" style="background:${c.color}"></span>${esc(c.short_name)} · MK ${money(p.price)}m</span></div>${right}</div>`;
}

/* ======================= Player info modal ======================= */
function bindPlayerInfo(root) {
  root.querySelectorAll('[data-info]').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    showPlayer(Number(el.dataset.info));
  }));
  root.querySelectorAll('[data-fixture]').forEach((el) => el.addEventListener('click', () => showFixture(Number(el.dataset.fixture))));
}

async function showPlayer(id) {
  const d = await api(`/players/${id}`);
  const p = { ...P(id), ...d.player };
  const c = C(p.club_id);
  modal(`${modalHead(esc(p.name), `<span class="pos ${p.position}">${p.position}</span> ${esc(c.name)}`)}
    ${p.status !== 'a' ? `<p class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}${p.news ? ` — ${esc(p.news)}` : ''}</p>` : ''}
    <div class="grid g4" style="margin-bottom:1rem">
      <div class="stat"><div class="v">${money(p.price)}</div><div class="l">Price (MK m)</div></div>
      <div class="stat"><div class="v">${S.players[id]?.total_points ?? 0}</div><div class="l">Total pts</div></div>
      <div class="stat"><div class="v">${S.players[id]?.form ?? 0}</div><div class="l">Form</div></div>
      <div class="stat"><div class="v">${S.players[id]?.selected_by ?? 0}%</div><div class="l">Selected by</div></div></div>
    <h3>Upcoming</h3>${d.upcoming.length ? d.upcoming.map((f) => `<div class="small">GW${f.gw} · ${f.home_club_id === p.club_id ? `${esc(C(f.away_club_id).name)} (H)` : `${esc(C(f.home_club_id).name)} (A)`} · ${fmtDate(f.kickoff)}</div>`).join('') : '<p class="muted small">No upcoming fixtures.</p>'}
    ${d.history.length ? (() => { const byGw = {}; d.history.forEach((h) => { byGw[h.gw] = (byGw[h.gw] || 0) + h.points; }); const e = Object.entries(byGw); const mx = Math.max(1, ...e.map(([, v]) => v));
      return `<h3 style="margin-top:1rem">Points per gameweek</h3><div class="vbars">${e.map(([g, v]) => `<div class="vb" style="height:${Math.max(2, (Math.max(0, v) / mx) * 100)}%" title="GW${g}: ${v} pts"><b>${v}</b><span>${g}</span></div>`).join('')}</div>`; })() : ''}
    <h3 style="margin-top:1rem">This season</h3>
    ${d.history.length ? `<div class="table-wrap"><table><tr><th>GW</th><th>Opp</th><th class="num">Min</th><th class="num">G</th><th class="num">A</th><th class="num">CS</th><th class="num">Bonus</th><th class="num">Pts</th></tr>
      ${d.history.map((h) => { const home = h.home_club_id === p.club_id; return `<tr><td>${h.gw}</td><td>${esc(C(home ? h.away_club_id : h.home_club_id).short_name)} ${home ? '(H)' : '(A)'} ${h.home_score ?? ''}-${h.away_score ?? ''}</td><td class="num">${h.minutes}</td><td class="num">${h.goals}</td><td class="num">${h.assists}</td><td class="num">${h.minutes >= 60 && h.goals_conceded === 0 ? 1 : 0}</td><td class="num">${h.bonus}</td><td class="num"><b>${h.points}</b></td></tr>`; }).join('')}</table></div>`
      : '<p class="muted small">No matches played yet.</p>'}`);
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
function pitchHTML(rows, bench = null) {
  const cell = (c) => {
    if (!c.p) return `<div class="pl empty ${c.cls || ''}" data-key="${c.key ?? ''}"><div class="shirt">${shirt({ color: '#ffffff', color2: '#cccccc' })}</div><div class="nm">${c.pos}</div><div class="sub">&nbsp;</div></div>`;
    const club = C(c.p.club_id);
    return `<div class="pl ${c.cls || ''}" data-key="${c.key ?? c.p.id}">
      ${c.badge ? `<span class="badge ${c.badge === 'V' ? 'v' : ''}">${c.badge}</span>` : ''}
      ${c.remove ? '<span class="x">×</span>' : c.p.status !== 'a' ? `<span class="flag ${c.p.status}">!</span>` : ''}
      <div class="shirt">${shirt(club, c.p.position === 'GK')}</div>
      <div class="nm">${esc(c.p.name.split(' ').slice(-1)[0])}</div><div class="sub">${c.sub ?? esc(club.short_name)}</div></div>`;
  };
  return `<div class="pitch">${rows.map((r) => `<div class="prow">${r.map(cell).join('')}</div>`).join('')}</div>
    ${bench ? `<div class="bench"><div class="bench-title">Substitutes</div><div class="prow">${bench.map(cell).join('')}</div></div>` : ''}`;
}

/* ======================= Squad builder (create + transfers) ======================= */
function squadBuilder({ initialIds, budgetFn, title, onConfirm, original = null, info = '', autoPick = false }) {
  const rules = S.boot.rules;
  const slots = { GK: [], DEF: [], MID: [], FWD: [] };
  Object.keys(slots).forEach((pos) => { slots[pos] = Array(rules.squad[pos]).fill(null); });
  initialIds.forEach((id) => { const p = P(id); if (p) { const i = slots[p.position].indexOf(null); if (i > -1) slots[p.position][i] = p.id; } });
  const filt = { pos: 'ALL', club: '', q: '', sort: 'total_points', max: '' };
  const selectedIds = () => Object.values(slots).flat().filter(Boolean);
  const clubCount = () => { const c = {}; selectedIds().forEach((id) => { const p = P(id); c[p.club_id] = (c[p.club_id] || 0) + 1; }); return c; };

  function draw() {
    const ids = selectedIds();
    const { remaining } = budgetFn(ids);
    const cc = clubCount();
    const overClub = Object.values(cc).some((n) => n > rules.maxPerClub);
    const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => slots[pos].map((id, i) => ({
      p: id ? P(id) : null, pos, key: `${pos}:${i}`, remove: !!id,
      cls: original && id && !original.includes(id) ? 'selected' : '',
      sub: id ? `MK ${money(P(id).price)}m` : undefined,
    })));
    let list = S.boot.players.filter((p) => (filt.pos === 'ALL' || p.position === filt.pos)
      && (!filt.club || p.club_id === Number(filt.club))
      && (!filt.q || p.name.toLowerCase().includes(filt.q.toLowerCase()))
      && (!filt.max || p.price <= Number(filt.max)));
    list.sort((a, b) => (b[filt.sort] - a[filt.sort]) || (b.price - a.price));
    list = list.slice(0, 120);
    const changes = original ? ids.filter((id) => !original.includes(id)).length : 0;
    $app.innerHTML = `
      <div class="card-head"><h1>${title}</h1>${autoPick ? '<div class="inline"><button class="btn ghost sm" id="auto">Auto pick</button><button class="btn ghost sm" id="reset">Reset</button></div>' : original ? '<button class="btn ghost sm" id="reset">Reset</button>' : ''}</div>
      ${info}
      <div class="summary-bar">
        <div class="stat"><div class="v">${ids.length}/15</div><div class="l">Players selected</div></div>
        <div class="stat ${remaining < 0 ? 'bad' : ''}"><div class="v">MK ${money(remaining)}m</div><div class="l">Money remaining</div></div>
        ${original ? `<div class="stat"><div class="v">${changes}</div><div class="l">Transfers</div></div>` : ''}
      </div>
      <div class="split">
        <div>${pitchHTML(rows)}
          ${overClub ? `<p class="err">Max ${rules.maxPerClub} players from one club.</p>` : ''}
          <div style="margin-top:.8rem"><button class="btn green block" id="confirm" ${ids.length !== 15 || remaining < 0 || overClub || (original && !changes) ? 'disabled' : ''}>${original ? 'Make transfers' : 'Enter squad'}</button></div>
        </div>
        <div class="card flush">
          <div style="padding:.8rem">
            <div class="tabs" style="margin-bottom:.5rem">${['ALL', 'GK', 'DEF', 'MID', 'FWD'].map((p) => `<button data-pos="${p}" class="${filt.pos === p ? 'on' : ''}">${p === 'ALL' ? 'All' : p}</button>`).join('')}</div>
            <div class="inline" style="flex-wrap:nowrap">
              <input id="q" placeholder="Search player" value="${esc(filt.q)}" style="flex:2">
              <select id="club" style="flex:1"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === filt.club ? 'selected' : ''}>${esc(c.short_name)}</option>`).join('')}</select>
            </div>
            <div class="inline" style="flex-wrap:nowrap;margin-top:.4rem">
              <select id="sort" style="flex:1"><option value="total_points">Sort: Total points</option><option value="price">Sort: Price</option><option value="form">Sort: Form</option><option value="selected_by">Sort: Selected by</option></select>
              <select id="max" style="flex:1"><option value="">Any price</option>${[5, 5.5, 6, 6.5, 7, 7.5, 8, 9].map((v) => `<option ${String(v) === filt.max ? 'selected' : ''}>${v}</option>`).join('')}</select>
            </div>
          </div>
          <div class="plist">${list.map((p) => {
            const c = C(p.club_id);
            const picked = ids.includes(p.id);
            const canAdd = !picked && slots[p.position].includes(null) && (cc[p.club_id] || 0) < rules.maxPerClub;
            return `<div class="prow-item ${picked ? 'picked' : ''}" data-info="${p.id}"><span class="pos ${p.position}">${p.position}</span>
              <div class="info"><b>${esc(p.name)} ${p.status !== 'a' ? `<span class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}</span>` : ''}</b>
              <span class="meta"><span class="club-dot" style="background:${c.color}"></span>${esc(c.short_name)} · ${p.total_points} pts · ${p.selected_by}%</span></div>
              <span class="price">${money(p.price)}</span>
              <button class="add" data-add="${p.id}" ${canAdd ? '' : 'disabled'} title="Add">${picked ? '✓' : '+'}</button></div>`;
          }).join('') || '<p class="empty-state">No players match.</p>'}</div>
        </div>
      </div>`;
    document.getElementById('sort').value = filt.sort;
    $app.querySelectorAll('[data-pos]').forEach((b) => b.onclick = () => { filt.pos = b.dataset.pos; draw(); });
    const q = document.getElementById('q');
    q.oninput = debounce(() => { filt.q = q.value; draw(); const nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }, 250);
    document.getElementById('club').onchange = (e) => { filt.club = e.target.value; draw(); };
    document.getElementById('sort').onchange = (e) => { filt.sort = e.target.value; draw(); };
    document.getElementById('max').onchange = (e) => { filt.max = e.target.value; draw(); };
    $app.querySelectorAll('[data-add]').forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      const p = P(Number(b.dataset.add));
      const i = slots[p.position].indexOf(null);
      if (i > -1) { slots[p.position][i] = p.id; draw(); }
    });
    $app.querySelectorAll('.pl').forEach((el) => el.onclick = () => {
      const [pos, i] = el.dataset.key.split(':');
      if (slots[pos][i]) { slots[pos][i] = null; } else { filt.pos = pos; }
      draw();
    });
    $app.querySelectorAll('.prow-item[data-info]').forEach((el) => el.addEventListener('click', (e) => { if (!e.target.closest('button')) showPlayer(Number(el.dataset.info)); }));
    const reset = document.getElementById('reset');
    if (reset) reset.onclick = () => {
      Object.keys(slots).forEach((pos) => slots[pos].fill(null));
      (original || []).forEach((id) => { const p = P(id); slots[p.position][slots[p.position].indexOf(null)] = id; });
      draw();
    };
    const auto = document.getElementById('auto');
    if (auto) auto.onclick = () => { autoFill(slots, budgetFn); draw(); };
    document.getElementById('confirm').onclick = () => onConfirm(selectedIds());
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
    initialIds: [], title: 'Pick your squad', autoPick: true,
    info: `<p class="muted small">Choose 15 players with a MK ${budget}m budget: 2 GK, 5 DEF, 5 MID, 3 FWD, max ${S.boot.rules.maxPerClub} from one club. Tap a shirt to remove a player.</p>`,
    budgetFn: (ids) => ({ remaining: Math.round((budget - ids.reduce((t, id) => t + P(id).price, 0)) * 10) / 10 }),
    onConfirm: (ids) => {
      const m = modal(`${modalHead('Name your team')}<form id="nf"><label>Team name</label><input name="team_name" maxlength="30" required placeholder="e.g. Lilongwe Legends">
        <div class="err"></div><button class="btn green block" type="submit" style="margin-top:1rem">Enter squad</button></form>`);
      m.el.querySelector('input').focus();
      m.el.querySelector('#nf').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/my-team', { method: 'POST', body: { team_name: new FormData(e.target).get('team_name'), player_ids: ids } });
          m.close(); toast('Squad entered! Now set your line-up.', 'ok');
          await refreshBoot(); location.hash = '#/team';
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
    const nextGw = t.next.number;
    const cell = (id) => ({
      p: P(id), key: id, badge: id === captain ? 'C' : id === vice ? 'V' : '',
      sub: nextFixtureFor(P(id).club_id, nextGw)[0] || '–',
      cls: swapFrom ? (id === swapFrom ? 'selected' : canSwap(swapFrom, id) ? 'swap-target' : 'dim') : '',
    });
    const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => starters.filter((id) => P(id).position === pos).map(cell));
    const chip = t.gw.chip;
    const e = t.entry;
    $app.innerHTML = `
      <div class="card-head"><div><h1>Pick Team</h1><div class="muted small">${esc(e.team_name)} · ${esc(next.name)} deadline: <b>${fmtDate(next.deadline)}</b></div>${countdownEl(next.deadline)}</div>
        <button class="btn green" id="save" ${dirty ? '' : 'disabled'}>Save your team</button></div>
      ${swapFrom ? `<p class="pill amber">Tap a highlighted player to swap with ${esc(P(swapFrom).name)} · <a href="#" id="cancelSwap">cancel</a></p>` : '<p class="muted small">Tap a player to set captain or make a substitution.</p>'}
      <div class="split">
        <div>${pitchHTML(rows, bench.map(cell))}</div>
        <div>
          <div class="card"><h2>Chips</h2><p class="muted small">One chip per gameweek. Bench Boost and Triple Captain can be cancelled before the deadline.</p>
            <div class="chips">${['bench_boost', 'triple_captain', 'wildcard'].map((c) => chipCard(c, e, chip)).join('')}</div></div>
          <div class="card"><h2>Gameweek ${t.next.number} fixtures</h2>${S.fixtures.filter((f) => f.gw === t.next.number).map(fixtureRow).join('') || '<p class="muted">None yet.</p>'}</div>
        </div>
      </div>`;
    const cs = document.getElementById('cancelSwap');
    if (cs) cs.onclick = (ev) => { ev.preventDefault(); swapFrom = null; draw(); };
    $app.querySelectorAll('.pl').forEach((el) => el.onclick = () => {
      const id = Number(el.dataset.key);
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
      const m = modal(`${modalHead(esc(p.name), `<span class="pos ${p.position}">${p.position}</span> ${esc(C(p.club_id).name)} · MK ${money(p.price)}m`)}
        <div class="menu-list">
          ${starting && id !== captain ? '<button class="btn" data-act="c">Make captain</button>' : ''}
          ${starting && id !== vice ? '<button class="btn ghost" data-act="v">Make vice-captain</button>' : ''}
          <button class="btn ghost" data-act="s">Substitute</button>
          <button class="btn ghost" data-act="i">View information</button></div>`);
      m.el.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
        m.close();
        const act = b.dataset.act;
        if (act === 'c') { if (vice === id) vice = captain; captain = id; dirty = true; draw(); }
        if (act === 'v') { if (captain === id) captain = vice; vice = id; dirty = true; draw(); }
        if (act === 's') { swapFrom = id; draw(); }
        if (act === 'i') showPlayer(id);
      });
    });
    bindChips(draw);
    $app.querySelectorAll('[data-fixture]').forEach((el) => el.onclick = () => showFixture(Number(el.dataset.fixture)));
    document.getElementById('save').onclick = async () => {
      try {
        await api('/my-team/lineup', { method: 'POST', body: { ids: order, captain, vice } });
        dirty = false; toast('Your team has been saved.', 'ok'); draw();
      } catch (x) { toast(x.message, 'err'); }
    };
  }
  draw();
}

const chipName = (c) => ({ wildcard: 'Wildcard', bench_boost: 'Bench Boost', triple_captain: 'Triple Captain' }[c]);
const chipDesc = { wildcard: 'Unlimited free transfers this gameweek', bench_boost: 'Points from your bench count too', triple_captain: 'Captain scores triple points' };
function chipCard(c, e, active) {
  const used = e[`${c}_used`] && active !== c;
  const on = active === c;
  return `<div class="chip ${on ? 'active' : ''} ${used ? 'used' : ''}"><b>${chipName(c)}</b><div class="tiny muted">${chipDesc[c]}</div>
    <div style="margin-top:.4rem">${on ? (c === 'wildcard' ? '<span class="pill green">Active</span>' : `<button class="btn sm red" data-chip="${c}" data-act="cancel">Cancel</button>`)
      : used ? '<span class="pill">Played</span>' : active ? '<span class="tiny muted">Another chip active</span>'
        : `<button class="btn sm" data-chip="${c}" data-act="play">Play</button>`}</div></div>`;
}
function bindChips(redraw) {
  $app.querySelectorAll('[data-chip]').forEach((b) => b.onclick = async () => {
    const c = b.dataset.chip, act = b.dataset.act;
    if (act === 'play' && !confirm(`Play ${chipName(c)} this gameweek?${c === 'wildcard' ? ' A wildcard cannot be cancelled.' : ''}`)) return;
    try {
      await api('/my-team/chip', { method: 'POST', body: { chip: c, action: act } });
      await refreshTeam(); toast(act === 'play' ? `${chipName(c)} activated.` : `${chipName(c)} cancelled.`, 'ok');
      render();
    } catch (x) { toast(x.message, 'err'); }
  });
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
  const next = gwByNum(t.next.number);
  squadBuilder({
    initialIds: original, original, title: 'Transfers',
    info: `${countdownEl(next.deadline)}<p class="muted small">${esc(next.name)} deadline: <b>${fmtDate(next.deadline)}</b> · Free transfers: <b>${free ? 'Unlimited' : e.free_transfers}</b>
      ${t.gw.transfers_made ? ` · Made this week: ${t.gw.transfers_made}${t.gw.transfer_cost ? ` (−${t.gw.transfer_cost} pts)` : ''}` : ''}
      · Each extra transfer costs ${S.boot.rules.transferCost} points. Tap a shirt to sell, then add a replacement.</p>
      ${!e.unlimited_transfers ? `<div class="chips" style="margin-bottom:.8rem">${chipCard('wildcard', e, t.gw.chip)}</div>` : ''}`,
    budgetFn: (ids) => ({ remaining: Math.round((budget - ids.reduce((s, id) => s + (original.includes(id) ? sell[id] : P(id).price), 0)) * 10) / 10 }),
    onConfirm: (ids) => {
      const ins = ids.filter((id) => !original.includes(id));
      const outs = original.filter((id) => !ids.includes(id));
      const cost = free ? 0 : Math.max(0, outs.length - e.free_transfers) * S.boot.rules.transferCost;
      const m = modal(`${modalHead('Confirm transfers')}
        <table><tr><th>Out</th><th></th><th>In</th></tr>${outs.map((o, k) => {
          const i = ins.filter((x) => P(x).position === P(o).position)[outs.filter((x, j) => j < k && P(x).position === P(o).position).length];
          return `<tr><td>${esc(P(o).name)}<div class="tiny muted">MK ${money(sell[o])}m</div></td><td>→</td><td>${esc(P(i).name)}<div class="tiny muted">MK ${money(P(i).price)}m</div></td></tr>`;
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
  bindChips();
}

/* ======================= Points ======================= */
async function pagePoints(uidArg, gwArg) {
  const uid = Number(uidArg) || S.me.id;
  const hist = await api(`/entry/${uid}`).catch(() => null);
  if (!hist) { $app.innerHTML = '<div class="card empty-state"><h2>No team yet</h2><a class="btn" href="#/create">Pick your squad</a></div>'; return; }
  const played = hist.history.map((h) => h.number);
  const gwNum = Number(gwArg) || played[played.length - 1];
  if (!gwNum) {
    $app.innerHTML = `<div class="card empty-state"><h2>${esc(hist.entry.team_name)}</h2><p>Points will show here after the first deadline.</p><a class="btn" href="#/team">Pick team</a></div>`;
    return;
  }
  await ensureFixtures();
  const d = await api(`/points/${uid}/${gwNum}`);
  const gw = gwByNum(gwNum);
  const starters = d.picks.filter((p) => (p.slot <= 11 && !p.autoSubOut) || p.autoSubIn);
  const benchList = d.picks.filter((p) => !starters.includes(p)).sort((a, b) => a.slot - b.slot);
  const cell = (pk) => ({
    p: P(pk.player_id), key: pk.player_id, badge: pk.is_captain ? 'C' : pk.is_vice ? 'V' : '',
    sub: `${pk.points * Math.max(1, pk.multiplier)}${pk.autoSubIn ? ' ↑' : pk.autoSubOut ? ' ↓' : ''}`,
  });
  const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => starters.filter((p) => p.position === pos).map(cell));
  const prev = played.filter((n) => n < gwNum).pop(), next = played.find((n) => n > gwNum);
  const h = hist.history.find((x) => x.number === gwNum) || {};
  $app.innerHTML = `
    <div class="card-head"><div><h1>${esc(hist.entry.team_name)}</h1><div class="muted small">${esc(hist.entry.manager)} · <a href="#/history/${uid}">Gameweek history</a></div></div>
      <div class="inline">${prev ? `<a class="btn ghost sm" href="#/points/${uid}/${prev}">‹ GW${prev}</a>` : ''}<b>${esc(gw.name)}</b>${next ? `<a class="btn ghost sm" href="#/points/${uid}/${next}">GW${next} ›</a>` : ''}</div></div>
    <div class="summary-bar">
      <div class="stat"><div class="v">${d.points}</div><div class="l">Points</div></div>
      <div class="stat"><div class="v">${gw.avg ?? '–'}</div><div class="l">Average</div></div>
      <div class="stat"><div class="v">${gw.highest ?? '–'}</div><div class="l">Highest</div></div>
      <div class="stat"><div class="v">${h.rank ?? '–'}</div><div class="l">GW rank</div></div>
      <div class="stat"><div class="v">${d.transfersMade}${d.transferCost ? ` (−${d.transferCost})` : ''}</div><div class="l">Transfers</div></div>
      ${d.chip ? `<div class="stat"><div class="v" style="font-size:.95rem">${chipName(d.chip)}</div><div class="l">Chip</div></div>` : ''}
    </div>
    <div class="split"><div>${pitchHTML(rows, benchList.map(cell))}<p class="tiny muted">↑ auto-sub in · ↓ auto-sub out · Bench points: ${d.benchPoints}</p></div>
      <div class="card"><h2>${esc(gw.name)} results</h2>${S.fixtures.filter((f) => f.gw === gwNum).map(fixtureRow).join('')}</div></div>`;
  $app.querySelectorAll('.pl').forEach((el) => el.onclick = () => showPickPoints(d, Number(el.dataset.key), gwNum));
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
  const text = `Join my Maravvi Fantasy league "${l.name}" — code ${l.code}. ${location.origin}`;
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
  if (lv) lv.onclick = async () => { if (confirm('Leave this league?')) { await api(`/leagues/${id}/leave`, { method: 'POST' }); location.hash = '#/leagues'; } };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => { if (confirm('Delete this league for everyone?')) { await api(`/leagues/${id}`, { method: 'DELETE' }); location.hash = '#/leagues'; } };
  $app.querySelectorAll('[data-kick]').forEach((b) => b.onclick = async () => {
    if (confirm('Remove this team from the league?')) { await api(`/leagues/${id}/members/${b.dataset.kick}`, { method: 'DELETE' }); pageLeague(id, page); }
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

function tableHTML(list, { compact = false, highlight = [] } = {}) {
  const n = list.length;
  return `<div class="table-wrap"><table class="logtable"><tr><th class="num">#</th><th>Club</th><th class="num">P</th>${compact ? '' : '<th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">GF</th><th class="num">GA</th>'}<th class="num">GD</th><th class="num">Pts</th>${compact ? '' : '<th>Form</th>'}</tr>
    ${list.map((r) => `<tr class="click ${highlight.includes(r.club.id) ? 'me' : ''} ${r.pos === 1 ? 'zone-top' : r.pos > n - 3 ? 'zone-rel' : ''}" data-href="#/results/club-${r.club.id}">
      <td class="num">${r.pos}</td><td><span class="club-dot" style="background:${r.club.color}"></span><b>${esc(compact ? r.club.short_name : r.club.name)}</b></td>
      <td class="num">${r.p}</td>${compact ? '' : `<td class="num">${r.w}</td><td class="num">${r.d}</td><td class="num">${r.l}</td><td class="num">${r.gf}</td><td class="num">${r.ga}</td>`}
      <td class="num">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="num"><b>${r.pts}</b></td>${compact ? '' : `<td>${r.form.map(formPill).join('')}</td>`}</tr>`).join('')}
    </table></div>`;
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
      <span class="legend top"></span> Champions (CAF Champions League) &nbsp; <span class="legend rel"></span> Relegation. Tap a club to see its results.</p>`;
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
    const card = (title, items, fmt) => `<div class="card"><h3>${title}</h3>${hbars(items, { fmt })}</div>`;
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
      ${card('Most expensive', top('price'), (v) => `MK ${money(v)}m`)}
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
      <div class="inline" style="flex-wrap:nowrap"><input id="q" placeholder="Search player" value="${esc(f.q)}" style="flex:2"><select id="club" style="flex:1"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button class="btn ghost sm" id="csv">Download CSV</button></div></div>
      <div class="card flush"><div class="table-wrap" style="max-height:70vh"><table><tr><th>Player</th>${cols.map(([k, l]) => `<th class="num" data-sort="${k}" style="cursor:pointer" title="Sort by ${l}">${l}${f.sort === k ? ' ▼' : ''}</th>`).join('')}</tr>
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
        <div class="stat"><div class="v">${m.avg_value ? `MK ${m.avg_value}m` : '–'}</div><div class="l">Average team value</div></div></div>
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

/* ======================= Rules ======================= */
function pageRules() {
  const r = S.boot.rules, p = r.points;
  $app.innerHTML = `<h1>Rules & scoring</h1>
    <div class="grid g2">
      <div class="card"><h2>Your squad</h2><ul>
        <li>15 players: ${r.squad.GK} goalkeepers, ${r.squad.DEF} defenders, ${r.squad.MID} midfielders, ${r.squad.FWD} forwards.</li>
        <li>Budget of MK ${r.budget}m. No more than ${r.maxPerClub} players from one club.</li>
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
    <div class="card"><h2>Change password</h2><form id="cp"><label>Current password</label><input name="current_password" type="password" required>
      <label>New password</label><input name="new_password" type="password" minlength="8" required><button class="btn" type="submit" style="margin-top:.8rem">Change password</button></form></div>
    <button class="btn red block" id="logout">Log out</button></div></div>`;
  document.getElementById('pf').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/profile', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); S.me = (await api('/auth/me')).user; toast('Saved.', 'ok'); renderChrome(); } catch (x) { toast(x.message, 'err'); } };
  const tf = document.getElementById('tf');
  if (tf) tf.onsubmit = async (e) => { e.preventDefault(); try { await api('/my-team/name', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Team renamed.', 'ok'); } catch (x) { toast(x.message, 'err'); } };
  document.getElementById('cp').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/profile', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast('Password changed.', 'ok'); } catch (x) { toast(x.message, 'err'); } };
  document.getElementById('logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); S.me = null; S.team = null; location.hash = '#/'; };
}

/* ======================= Admin ======================= */
async function pageAdmin(tab = 'overview') {
  if (!S.me.is_admin) { pageNotFound(); return; }
  const tabs = [['overview', 'Overview'], ['feed', 'Data feed'], ['results', 'Results & stats'], ['gameweeks', 'Gameweeks'], ['fixtures', 'Fixtures'], ['players', 'Players'], ['clubs', 'Clubs'], ['users', 'Users']];
  $app.innerHTML = `<h1>Admin</h1><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="adm"></div>`;
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { location.hash = `#/admin/${b.dataset.tab}`; });
  const el = document.getElementById('adm');
  await ({ overview: admOverview, feed: admFeed, results: admResults, gameweeks: admGameweeks, fixtures: admFixtures, players: admPlayers, clubs: admClubs, users: admUsers }[tab] || admOverview)(el);
}
const reloadAdmin = async () => { await refreshBoot(); S.fixtures = null; render(); };

async function admOverview(el) {
  const o = await api('/admin/overview');
  el.innerHTML = `<div class="grid g4">${Object.entries(o).map(([k, v]) => `<div class="stat"><div class="v">${v}</div><div class="l">${k}</div></div>`).join('')}</div>
    <div class="card" style="margin-top:1rem"><h2>Build the season</h2><p class="muted small">Creates a home-and-away round-robin for all ${S.boot.clubs.length} clubs: ${Math.max(0, (S.boot.clubs.length - 1) * 2)} gameweeks of ${Math.floor(S.boot.clubs.length / 2)} matches, ${Math.max(0, (S.boot.clubs.length - 1) * 2)} games per club. Deadlines are set before kick-off. Only works when there are no fixtures yet — you can edit dates afterwards.</p>
      <form id="gen" class="grid g4"><div><label>First matchday</label><input type="date" name="start_date" required></div>
      <div><label>Days between rounds</label><input type="number" name="days_between" value="7" min="1"></div>
      <div><label>Kick-off (Malawi time)</label><input type="time" name="kickoff_time" value="14:30"></div>
      <div><label>Deadline (minutes before)</label><input type="number" name="deadline_minutes" value="90"></div>
      <div><button class="btn" type="submit">Generate season</button></div></form>
      <p class="small" style="margin-top:1rem">${S.boot.gameweeks.length ? `Current season: <b>${S.boot.gameweeks.length} gameweeks</b>. ` : ''}<button class="btn sm red" id="delSeason" type="button" ${S.boot.gameweeks.length ? '' : 'disabled'}>Delete season</button></p></div>
    <div class="card"><h2>Weekly routine</h2><ol class="small">
      <li>Before the deadline: update player prices, injuries and news under <b>Players</b>.</li>
      <li>After each match: open <b>Results & stats</b>, enter the score and player stats. Points update live for every team.</li>
      <li>When all matches are done: <b>Gameweeks → Finalize</b>.</li></ol></div>`;
  document.getElementById('gen').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Generating…';
    try { const r = await api('/admin/generate-season', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(`Created ${r.gameweeks} gameweeks of ${S.boot.clubs.length / 2} matches.`, 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); btn.disabled = false; btn.textContent = 'Generate season'; }
  };
  document.getElementById('delSeason').onclick = async () => {
    if (!confirm('Delete ALL gameweeks, fixtures and results? Managers keep their squads.')) return;
    if (prompt('Type DELETE to confirm') !== 'DELETE') return;
    try { await api('/admin/season', { method: 'DELETE' }); toast('Season deleted.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  };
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
    if (!confirm('Import the real season from the feed?\n\nThis replaces the generated schedule (and its test results) with the real fixtures, adds the real clubs and squads, and removes unused sample players. Managers keep their teams.')) return;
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
  if (!confirm(`Simulate random results for every unplayed match in ${gw.name}?\n\nThis is for testing: it fills in scores and player stats and updates everyone's points.${new Date(gw.deadline) > new Date() ? ' The gameweek deadline will be moved to now, so teams lock.' : ''} Matches already marked full time are left as they are.`)) return;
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
    <div class="card"><h2>Add gameweek</h2><form id="ag" class="grid g4"><div><label>Number</label><input name="number" type="number" value="${(gws.at(-1)?.number || 0) + 1}" required></div>
      <div><label>Name</label><input name="name" placeholder="Gameweek N"></div><div><label>Deadline</label><input name="deadline" type="datetime-local" required></div><div><label>&nbsp;</label><button class="btn" type="submit">Add</button></div></form></div>`;
  el.querySelectorAll('[data-save]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.save;
    try { await api(`/admin/gameweeks/${id}`, { method: 'PUT', body: { name: el.querySelector(`[data-name="${id}"]`).value, deadline: fromLocalInput(el.querySelector(`[data-dl="${id}"]`).value) } }); toast('Saved.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  });
  el.querySelectorAll('[data-sim]').forEach((b) => b.onclick = () => simulateGw(Number(b.dataset.sim), () => reloadAdmin()));
  el.querySelectorAll('[data-recalc]').forEach((b) => b.onclick = async () => { const r = await api(`/admin/gameweeks/${b.dataset.recalc}/recalculate`, { method: 'POST' }); toast(`Recalculated ${r.teams} teams.`, 'ok'); reloadAdmin(); });
  el.querySelectorAll('[data-final]').forEach((b) => b.onclick = async () => { if (!confirm('Finalize this gameweek? Make sure all results are in.')) return; await api(`/admin/gameweeks/${b.dataset.final}/finalize`, { method: 'POST' }); toast('Gameweek finalized.', 'ok'); reloadAdmin(); });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Delete this gameweek, its fixtures and all picks for it?')) return; await api(`/admin/gameweeks/${b.dataset.del}`, { method: 'DELETE' }); reloadAdmin(); });
  document.getElementById('ag').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.deadline = fromLocalInput(d.deadline);
    try { await api('/admin/gameweeks', { method: 'POST', body: d }); reloadAdmin(); } catch (x) { toast(x.message, 'err'); }
  };
}

async function admFixtures(el) {
  await ensureFixtures();
  const gws = S.boot.gameweeks;
  const sel = S.admGw || S.boot.next || S.boot.current || (gws[0] && gws[0].number);
  const gw = gwByNum(sel);
  const clubOpts = (v) => S.boot.clubs.map((c) => `<option value="${c.id}" ${c.id === v ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Fixtures</h2><select id="g" style="width:auto">${gws.map((g) => `<option value="${g.number}" ${g.number === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
    <div class="table-wrap"><table><tr><th>Home</th><th>Away</th><th>Kick-off</th><th>Venue</th><th></th></tr>
    ${S.fixtures.filter((f) => f.gw === sel).map((f) => `<tr data-f="${f.id}"><td><select data-k="home_club_id">${clubOpts(f.home_club_id)}</select></td><td><select data-k="away_club_id">${clubOpts(f.away_club_id)}</select></td>
      <td><input type="datetime-local" data-k="kickoff" value="${toLocalInput(f.kickoff)}"></td><td><input data-k="venue" value="${esc(f.venue || '')}"></td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-save>Save</button><button class="btn sm red" data-del>×</button></td></tr>`).join('')}
    </table></div></div>
    ${gw ? `<div class="card"><h2>Add fixture to ${esc(gw.name)}</h2><form id="af" class="grid g4"><div><label>Home</label><select name="home_club_id">${clubOpts()}</select></div><div><label>Away</label><select name="away_club_id">${clubOpts()}</select></div>
      <div><label>Kick-off</label><input type="datetime-local" name="kickoff" required></div><div><label>Venue</label><input name="venue"></div><div><button class="btn" type="submit">Add fixture</button></div></form></div>` : '<p>Add a gameweek first.</p>'}`;
  document.getElementById('g').onchange = (e) => { S.admGw = Number(e.target.value); admFixtures(el); };
  el.querySelectorAll('tr[data-f]').forEach((tr) => {
    const id = tr.dataset.f;
    tr.querySelector('[data-save]').onclick = async () => {
      const body = { gameweek_id: gw.id }; tr.querySelectorAll('[data-k]').forEach((i) => { body[i.dataset.k] = i.value; });
      body.kickoff = fromLocalInput(body.kickoff);
      try { await api(`/admin/fixtures/${id}`, { method: 'PUT', body }); toast('Saved.', 'ok'); S.fixtures = null; } catch (x) { toast(x.message, 'err'); }
    };
    tr.querySelector('[data-del]').onclick = async () => { if (confirm('Delete this fixture and its stats?')) { await api(`/admin/fixtures/${id}`, { method: 'DELETE' }); S.fixtures = null; admFixtures(el); } };
  });
  const af = document.getElementById('af');
  if (af) af.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.kickoff = fromLocalInput(d.kickoff); d.gameweek_id = gw.id;
    try { await api('/admin/fixtures', { method: 'POST', body: d }); S.fixtures = null; admFixtures(el); } catch (x) { toast(x.message, 'err'); }
  };
}

async function admPlayers(el) {
  const f = S.admPF || (S.admPF = { club: String(S.boot.clubs[0]?.id || ''), q: '' });
  const list = S.boot.players.filter((p) => (!f.club || p.club_id === Number(f.club)) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => POS_ORDER[a.position] - POS_ORDER[b.position] || b.price - a.price);
  el.innerHTML = `<div class="card"><div class="card-head"><h2>Players (${list.length})</h2><div class="inline"><button class="btn sm" id="addP">Add player</button><button class="btn sm ghost" id="imp">Import CSV</button></div></div>
    <div class="inline" style="flex-wrap:nowrap"><select id="club" style="flex:1"><option value="">All clubs</option>${S.boot.clubs.map((c) => `<option value="${c.id}" ${String(c.id) === f.club ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><input id="q" placeholder="Search" value="${esc(f.q)}" style="flex:1"></div></div>
    <div class="card flush"><div class="table-wrap"><table><tr><th>Player</th><th>Club</th><th class="num">Price</th><th>Status</th><th class="num">Pts</th><th class="num">Sel %</th><th></th></tr>
    ${list.map((p) => `<tr><td><span class="pos ${p.position}">${p.position}</span> ${esc(p.name)}</td><td>${esc(C(p.club_id).short_name)}</td><td class="num">${money(p.price)}</td>
      <td>${p.status === 'a' ? '<span class="pill green">Available</span>' : `<span class="pill ${p.status === 'd' ? 'amber' : 'red'}">${STATUS[p.status]}</span>`}</td><td class="num">${p.total_points}</td><td class="num">${p.selected_by}</td>
      <td><button class="btn sm ghost" data-edit="${p.id}">Edit</button></td></tr>`).join('')}</table></div></div>`;
  document.getElementById('club').onchange = (e) => { f.club = e.target.value; admPlayers(el); };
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
      <div><label>Price (MK m)</label><input name="price" type="number" step="0.1" min="3" max="15" value="${p?.price ?? 4.5}" required></div></div>
    <label>Status</label><select name="status">${Object.entries({ a: 'Available', d: 'Doubtful', i: 'Injured', s: 'Suspended', u: 'Unavailable / left club' }).map(([k, v]) => `<option value="${k}" ${k === (p?.status || 'a') ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label>News</label><input name="news" value="${esc(p?.news || '')}" placeholder="e.g. Hamstring — expected back GW12">
    <div class="err"></div><div class="inline" style="margin-top:1rem"><button class="btn" type="submit">Save</button>${p ? '<button class="btn red" type="button" id="delP">Delete</button>' : ''}</div></form>`);
  m.el.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target)); d.club_id = Number(d.club_id);
    try { await api(p ? `/admin/players/${p.id}` : '/admin/players', { method: p ? 'PUT' : 'POST', body: d }); m.close(); await refreshBoot(); admPlayers(el); toast('Saved.', 'ok'); } catch (x) { m.el.querySelector('.err').textContent = x.message; }
  };
  const del = m.el.querySelector('#delP');
  if (del) del.onclick = async () => { if (!confirm('Delete this player?')) return; try { await api(`/admin/players/${p.id}`, { method: 'DELETE' }); m.close(); await refreshBoot(); admPlayers(el); } catch (x) { m.el.querySelector('.err').textContent = x.message; } };
}

async function admClubs(el) {
  el.innerHTML = `<div class="card flush"><div class="table-wrap"><table><tr><th>Name</th><th>Short</th><th>Colours</th><th class="num">Players</th><th></th></tr>
    ${S.boot.clubs.map((c) => `<tr data-c="${c.id}"><td><input data-k="name" value="${esc(c.name)}"></td><td><input data-k="short_name" value="${esc(c.short_name)}" style="width:70px" maxlength="4"></td>
      <td class="inline" style="flex-wrap:nowrap"><input type="color" data-k="color" value="${c.color}" style="width:44px;padding:2px"><input type="color" data-k="color2" value="${c.color2}" style="width:44px;padding:2px"><span class="shirt" style="width:30px;height:28px;display:inline-block">${shirt(c)}</span></td>
      <td class="num">${S.boot.players.filter((p) => p.club_id === c.id).length}</td>
      <td class="inline" style="flex-wrap:nowrap"><button class="btn sm ghost" data-save>Save</button><button class="btn sm red" data-del>×</button></td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>Add club</h2><form id="ac" class="grid g4"><div><label>Name</label><input name="name" required></div><div><label>Short name</label><input name="short_name" maxlength="4" required></div>
      <div><label>Colours</label><div class="inline" style="flex-wrap:nowrap"><input type="color" name="color" value="#0059a6" style="width:50px"><input type="color" name="color2" value="#ffffff" style="width:50px"></div></div><div><label>&nbsp;</label><button class="btn" type="submit">Add club</button></div></form></div>`;
  el.querySelectorAll('tr[data-c]').forEach((tr) => {
    tr.querySelector('[data-save]').onclick = async () => { const b = {}; tr.querySelectorAll('[data-k]').forEach((i) => { b[i.dataset.k] = i.value; }); try { await api(`/admin/clubs/${tr.dataset.c}`, { method: 'PUT', body: b }); toast('Saved.', 'ok'); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
    tr.querySelector('[data-del]').onclick = async () => { if (!confirm('Delete this club and its players?')) return; try { await api(`/admin/clubs/${tr.dataset.c}`, { method: 'DELETE' }); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
  });
  document.getElementById('ac').onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/clubs', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); reloadAdmin(); } catch (x) { toast(x.message, 'err'); } };
}

async function admUsers(el) {
  const users = await api('/admin/users');
  el.innerHTML = `<div class="card flush"><div class="table-wrap"><table><tr><th>Name</th><th>Email</th><th>Phone</th><th>Team</th><th class="num">Pts</th><th>Joined</th><th>Admin</th><th></th></tr>
    ${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.phone || '')}</td><td>${esc(u.team_name || '–')}</td><td class="num">${u.total_points ?? ''}</td><td>${new Date(u.created_at).toLocaleDateString('en-GB')}</td>
      <td><input type="checkbox" data-admin="${u.id}" ${u.is_admin ? 'checked' : ''} ${u.id === S.me.id ? 'disabled' : ''} style="width:auto"></td>
      <td>${u.id !== S.me.id ? `<button class="btn sm red" data-del="${u.id}">Delete</button>` : ''}</td></tr>`).join('')}</table></div></div>`;
  el.querySelectorAll('[data-admin]').forEach((c) => c.onchange = async () => { await api(`/admin/users/${c.dataset.admin}/admin`, { method: 'PUT', body: { is_admin: c.checked } }); toast('Updated.', 'ok'); });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (confirm('Delete this user and their team?')) { await api(`/admin/users/${b.dataset.del}`, { method: 'DELETE' }); admUsers(el); } });
}

/* ======================= Start ======================= */
(async function start() {
  try {
    const [me] = await Promise.all([api('/auth/me'), refreshBoot()]);
    S.me = me.user;
    if (S.me) await refreshTeam();
  } catch (e) { $app.innerHTML = `<div class="card empty-state"><h2>Can't reach the server</h2><p>${esc(e.message)}</p></div>`; return; }
  render();
  setInterval(() => document.querySelectorAll('.countdown[data-deadline]').forEach((c) => {
    c.innerHTML = countdown(c.dataset.deadline);
    if (new Date(c.dataset.deadline) <= Date.now() && !c.dataset.done) { c.dataset.done = '1'; refreshBoot().then(() => render(true)); }
  }), 1000);
}());
