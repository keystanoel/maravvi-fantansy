/* Club ratings (fixture difficulty) and daily team news for every player. */
const { query } = require('./db');

// 16 clubs: four rated 5, three each rated 4, 3, 2 and 1
const SPLIT16 = [5, 5, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1];
function split(n) { return Array.from({ length: n }, (_, i) => SPLIT16[Math.min(15, Math.floor((i * 16) / n))]); }
// Starting strength order before any match is played (best first)
const DEFAULT_ORDER = ['BUL', 'SIL', 'WAN', 'CSU', 'MAF', 'MOY', 'KB', 'BLE', 'KAR', 'CRE', 'TIG', 'EKH', 'MAS', 'RLI', 'LUA', 'DED'];

const TZ_MS = 2 * 3600 * 1000; // Malawi, UTC+2
const malawiDate = (d = new Date()) => new Date(d.getTime() + TZ_MS).toISOString().slice(0, 10);

async function getSetting(key) { const r = await query('SELECT value FROM settings WHERE key=$1', [key]); return r.rows.length ? r.rows[0].value : null; }
async function setSetting(key, value) { await query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, JSON.stringify(value)]); }

/** Rate clubs from the log table (or the default order before kick-off). Locked ratings stay. */
async function rateClubs() {
  const clubs = (await query('SELECT id, name, short_name, rating, rating_locked FROM clubs')).rows;
  const t = (await query(`SELECT c.id,
      COALESCE(SUM(CASE WHEN f.id IS NULL THEN 0 WHEN gf>ga THEN 3 WHEN gf=ga THEN 1 ELSE 0 END),0)::int pts,
      COALESCE(SUM(gf-ga),0)::int gd, COALESCE(SUM(gf),0)::int g, COUNT(f.id)::int pl
    FROM clubs c LEFT JOIN LATERAL (
      SELECT f.id, CASE WHEN f.home_club_id=c.id THEN f.home_score ELSE f.away_score END gf,
                   CASE WHEN f.home_club_id=c.id THEN f.away_score ELSE f.home_score END ga
        FROM fixtures f WHERE f.finished AND f.home_score IS NOT NULL AND (f.home_club_id=c.id OR f.away_club_id=c.id)) f ON TRUE
    GROUP BY c.id`)).rows;
  const byId = Object.fromEntries(t.map((r) => [r.id, r]));
  const played = t.some((r) => r.pl > 0);
  const def = (c) => { const i = DEFAULT_ORDER.indexOf(c.short_name); return i < 0 ? 99 : i; };
  const order = [...clubs].sort((a, b) => (played
    ? byId[b.id].pts - byId[a.id].pts || byId[b.id].gd - byId[a.id].gd || byId[b.id].g - byId[a.id].g || def(a) - def(b)
    : def(a) - def(b) || a.name.localeCompare(b.name)));
  // Remove the slots taken by locked clubs, then hand out the rest in table order
  const slots = split(clubs.length);
  for (const c of clubs.filter((x) => x.rating_locked)) { const i = slots.indexOf(c.rating); if (i >= 0) slots.splice(i, 1); }
  const changes = [];
  for (const c of order.filter((x) => !x.rating_locked)) {
    const r = slots.shift() ?? 3;
    if (r !== c.rating) changes.push([c.id, r]);
  }
  for (const [id, r] of changes) await query('UPDATE clubs SET rating=$1 WHERE id=$2', [r, id]);
  return { changed: changes.length };
}

/** Next unplayed fixture for each club with its opponent's rating. */
async function nextFixtures() {
  const rows = (await query(`SELECT f.id, f.kickoff, f.home_club_id, f.away_club_id, g.number gw
      FROM fixtures f JOIN gameweeks g ON g.id=f.gameweek_id
     WHERE NOT f.finished AND f.kickoff > NOW() - INTERVAL '2 hours' ORDER BY f.kickoff`)).rows;
  const clubs = Object.fromEntries((await query('SELECT id, short_name, name, rating FROM clubs')).rows.map((c) => [c.id, c]));
  const next = {};
  for (const f of rows) {
    for (const [me, op, home] of [[f.home_club_id, f.away_club_id, true], [f.away_club_id, f.home_club_id, false]]) {
      if (next[me]) continue;
      const o = clubs[op];
      const day = new Date(new Date(f.kickoff).getTime() + TZ_MS).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
      next[me] = { gw: f.gw, opp: o, home, label: `${o.short_name} (${home ? 'H' : 'A'})`, day, rating: o.rating };
    }
  }
  return { next, clubs };
}

const diffWord = (r) => ['', 'very easy', 'easy', 'medium', 'hard', 'very hard'][r] || 'medium';

function playerLine(p, nx) {
  const m = nx ? `vs ${nx.label}, ${nx.day} · difficulty ${nx.rating}/5 (${diffWord(nx.rating)})` : 'no match scheduled';
  const why = p.reason ? `${p.reason} — ` : '';
  const until = p.status_until ? new Date(new Date(p.status_until).getTime() + TZ_MS).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) : null;
  switch (p.status) {
    case 'i': return `${why}injured${until ? `, expected back ${until}` : p.return_gw ? `, expected back Gameweek ${p.return_gw}` : ''}. Misses next match ${m}.`;
    case 'd': return `${why}doubtful, ${p.chance ?? 50}% chance of playing next match ${m}.`;
    case 's': return `${p.reason ? `${p.reason} — s` : 'S'}uspended for the next match ${m}${until ? `. Back ${until}` : p.return_gw ? `. Back for Gameweek ${p.return_gw}` : ''}.`;
    case 'u': return `${p.reason || 'Not in the squad'}${until ? ` — out until ${until}` : p.return_gw ? ` — out until Gameweek ${p.return_gw}` : ''}. Misses next match ${m}.`;
    default:
      if (nx && p.bench_gw && p.bench_gw === nx.gw) return `Fit but expected on the bench for next match ${m}.`;
      return `Ready for next match ${m}.`;
  }
}

/** Update every player's news line with their status and next match difficulty. */
async function refreshPlayerNews() {
  const { next } = await nextFixtures();
  const players = (await query('SELECT id, club_id, status, chance, return_gw, reason, bench_gw, status_until FROM players')).rows;
  const vals = []; const params = [];
  players.forEach((p, i) => { vals.push(`($${i * 2 + 1}::int, $${i * 2 + 2}::text)`); params.push(p.id, playerLine(p, next[p.club_id])); });
  if (vals.length) await query(`UPDATE players p SET news=v.n FROM (VALUES ${vals.join(',')}) AS v(id, n) WHERE p.id=v.id`, params);
  return players.length;
}

/** One "Team news" article a day, plus fresh news on every player. */
async function publishDailyNews({ force = false } = {}) {
  const now = new Date(Date.now() + TZ_MS);
  const hourKey = now.toISOString().slice(0, 13); // one update per hour
  if (!force && (await getSetting('team_news_hour')) === hourKey) return null;
  const hasClubs = (await query('SELECT COUNT(*)::int n FROM clubs')).rows[0].n;
  if (!hasClubs) return null;
  await refreshPlayerNews();
  const { next, clubs } = await nextFixtures();
  const players = (await query("SELECT name, position, club_id, status, chance, return_gw, reason, bench_gw FROM players ORDER BY name")).rows;
  const lines = [];
  for (const c of Object.values(clubs).sort((a, b) => a.name.localeCompare(b.name))) {
    const nx = next[c.id];
    const sq = players.filter((p) => p.club_id === c.id);
    const out = sq.filter((p) => p.status === 'i' || p.status === 's' || p.status === 'u');
    const dbt = sq.filter((p) => p.status === 'd');
    const bench = nx ? sq.filter((p) => p.status === 'a' && p.bench_gw === nx.gw) : [];
    const ready = sq.length - out.length - dbt.length - bench.length;
    const bits = [];
    if (out.length) bits.push(`Out: ${out.map((p) => `${p.name} (${p.status === 's' ? 'suspended' : p.status === 'u' ? 'not in squad' : 'injured'})`).join(', ')}`);
    if (dbt.length) bits.push(`Doubtful: ${dbt.map((p) => `${p.name} (${p.chance ?? 50}%)`).join(', ')}`);
    if (bench.length) bits.push(`Expected on the bench: ${bench.map((p) => p.name).join(', ')}`);
    bits.push(`${ready} player${ready === 1 ? '' : 's'} ready`);
    lines.push(`${c.name}${nx ? ` — next: ${nx.opp.name} (${nx.home ? 'H' : 'A'}), ${nx.day}, difficulty ${nx.rating}/5` : ''}\n${bits.join('. ')}.`);
  }
  const outN = players.filter((p) => ['i', 's', 'u'].includes(p.status)).length;
  const dN = players.filter((p) => p.status === 'd').length;
  const title = `Team news, ${now.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}, ${String(now.getUTCHours()).padStart(2, '0')}:00`;
  const body = `${players.length - outN - dN} players are ready for their next match, ${dN} doubtful and ${outN} out. Club by club, with each club's next opponent and how hard that match is (1 easy – 5 hard):\n\n${lines.join('\n\n')}`;
  // Keep only the latest team news article (it is rewritten every hour)
  await query("DELETE FROM news WHERE category='fantasy' AND title LIKE 'Team news, %'");
  await query("INSERT INTO news (title, body, category) VALUES ($1,$2,'fantasy')", [title, body]);
  await setSetting('team_news_hour', hourKey);
  return { title };
}

/** Availability knocks after a gameweek, as shares of the whole player pool. */
const RATES = { injured: 0.01, doubtful: 0.02, notInSquad: 0.01, bench: 0.001 };
const INJURIES = ['Hamstring strain', 'Ankle injury', 'Knee injury', 'Groin strain', 'Calf strain', 'Thigh injury', 'Back spasm', 'Illness', 'Concussion', 'Foot injury'];
const OUT_REASONS = ['Left out of the squad', 'Not registered for the match', 'Personal reasons', 'Dropped by the coach', 'Disciplinary matter'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const howMany = (n, rate) => { const x = n * rate; return Math.floor(x) + (Math.random() < x - Math.floor(x) ? 1 : 0); };

async function simulateKnocks(gw) {
  const pool = (await query("SELECT id FROM players WHERE status='a' ORDER BY random()")).rows.map((r) => r.id);
  const take = (k) => pool.splice(0, k);
  const res = { injured: 0, doubtful: 0, notInSquad: 0, bench: 0 };
  for (const id of take(howMany(pool.length, RATES.injured))) {
    const back = gw.number + 2 + Math.floor(Math.random() * 3);
    await query("UPDATE players SET status='i', chance=0, return_gw=$1, reason=$2 WHERE id=$3", [back, pick(INJURIES), id]); res.injured++;
  }
  for (const id of take(howMany(pool.length, RATES.doubtful))) {
    await query("UPDATE players SET status='d', chance=$1, return_gw=$2, reason=$3 WHERE id=$4", [pick([25, 50, 75]), gw.number + 2, pick(INJURIES), id]); res.doubtful++;
  }
  for (const id of take(howMany(pool.length, RATES.notInSquad))) {
    await query("UPDATE players SET status='u', chance=0, return_gw=$1, reason=$2 WHERE id=$3", [gw.number + 2, pick(OUT_REASONS), id]); res.notInSquad++;
  }
  for (const id of take(howMany(pool.length, RATES.bench))) {
    await query('UPDATE players SET bench_gw=$1 WHERE id=$2', [gw.number + 1, id]); res.bench++;
  }
  return res;
}

/* Every hour 0.5% of available players pick up a new status; timed statuses then expire. */
const HOURLY_RATE = 0.005;
const HOURLY_MIX = [['d', 35], ['i', 25], ['u', 15], ['b', 15], ['s', 10]]; // doubtful, injured, out, benched, suspended (weights)
const SUSPEND_REASONS = ['Club disciplinary suspension', 'Accumulated yellow cards', 'Suspended after a disciplinary hearing'];
const hrs = (h) => new Date(Date.now() + h * 3600000);
function pickMix() { let r = Math.random() * 100; for (const [k, w] of HOURLY_MIX) { if ((r -= w) < 0) return k; } return 'd'; }

async function hourlyUpdate() {
  // 1) Timed statuses that have run out
  const back = await query(`UPDATE players SET status='a', chance=NULL, reason=NULL, return_gw=NULL, status_until=NULL
    WHERE status_until IS NOT NULL AND status_until <= NOW() AND status IN ('d','i','u','s') RETURNING id`);
  await query('UPDATE players SET bench_gw=NULL, status_until=NULL WHERE bench_gw IS NOT NULL AND status=\'a\' AND status_until IS NOT NULL AND status_until <= NOW()');
  // 2) New knocks only while there are matches to come
  const nextGw = (await query('SELECT g.number FROM fixtures f JOIN gameweeks g ON g.id=f.gameweek_id WHERE NOT f.finished AND f.kickoff > NOW() ORDER BY f.kickoff LIMIT 1')).rows[0];
  const res = { recovered: back.rowCount, d: 0, i: 0, u: 0, b: 0, s: 0 };
  if (nextGw) {
    const pool = (await query("SELECT id FROM players WHERE status='a' AND bench_gw IS NULL ORDER BY random()")).rows.map((r) => r.id);
    for (const id of pool.slice(0, howMany(pool.length, HOURLY_RATE))) {
      const k = pickMix(); res[k]++;
      if (k === 'd') await query("UPDATE players SET status='d', chance=$1, reason=$2, status_until=$3 WHERE id=$4", [pick([25, 50, 75]), pick(INJURIES), hrs(6 + Math.random() * 18), id]);
      else if (k === 'i') await query("UPDATE players SET status='i', chance=0, reason=$1, status_until=$2 WHERE id=$3", [pick(INJURIES), hrs(24 + Math.random() * 48), id]);
      else if (k === 'u') await query("UPDATE players SET status='u', chance=0, reason=$1, status_until=$2 WHERE id=$3", [pick(OUT_REASONS), hrs(6 + Math.random() * 18), id]);
      else if (k === 's') await query("UPDATE players SET status='s', chance=0, reason=$1, status_until=$2 WHERE id=$3", [pick(SUSPEND_REASONS), hrs(24 + Math.random() * 24), id]);
      else await query('UPDATE players SET bench_gw=$1, status_until=$2 WHERE id=$3', [nextGw.number, hrs(24), id]);
    }
  }
  return res;
}

/** Runs every minute: re-rate clubs after each finished gameweek; publish team news once a day (from 07:00). */
async function maintain() {
  const last = (await query('SELECT id FROM gameweeks WHERE is_finished ORDER BY number DESC LIMIT 1')).rows[0];
  const key = last ? last.id : 0;
  if ((await getSetting('rated_gw')) !== key) { await rateClubs(); await refreshPlayerNews(); await setSetting('rated_gw', key); }
  // Every hour: new knocks / recoveries, then fresh player news and the Team news article
  const hourKey = new Date(Date.now() + TZ_MS).toISOString().slice(0, 13);
  if ((await getSetting('team_news_hour')) !== hourKey) { await hourlyUpdate(); await publishDailyNews(); }
}

module.exports = { maintain, hourlyUpdate, rateClubs, refreshPlayerNews, publishDailyNews, simulateKnocks, malawiDate, RATES };
