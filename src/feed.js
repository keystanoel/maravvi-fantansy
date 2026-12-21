// Automatic match data from API-Football (api-sports.io).
// Set API_FOOTBALL_KEY in the environment. Everything else is discovered or kept in the settings table.
const { query, tx } = require('./db');
const G = require('./game');
const { RULES } = require('./rules');

const BASE = process.env.API_FOOTBALL_BASE || 'https://v3.football.api-sports.io';
const KEY = () => process.env.API_FOOTBALL_KEY || '';
const FINISHED = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);
const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
const DEFAULT_PRICE = { GK: 4.5, DEF: 4.5, MID: 5.5, FWD: 6.0 };
const PALETTE = ['#c8102e', '#0050a0', '#1b5e20', '#f57f17', '#6a1b9a', '#00897b', '#212121', '#b71c1c', '#1565c0', '#2e7d32', '#ff8f00', '#4e342e', '#7a7a7a', '#1a237e', '#33691e', '#0d47a1', '#ad1457', '#5d4037'];

/* ---------------- settings & log ---------------- */
async function getSetting(key, dflt = null) {
  const { rows } = await query('SELECT value FROM settings WHERE key=$1', [key]);
  return rows.length ? rows[0].value : dflt;
}
async function setSetting(key, value) {
  await query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [key, JSON.stringify(value)]);
}
async function log(message, level = 'info') {
  console.log(`[feed] ${level}: ${message}`);
  await query('INSERT INTO feed_log (level, message) VALUES ($1,$2)', [level, String(message).slice(0, 1000)]);
  await query('DELETE FROM feed_log WHERE id < (SELECT MAX(id) - 300 FROM feed_log)');
}

/* ---------------- HTTP ---------------- */
const DAILY_LIMIT = () => Number(process.env.FEED_DAILY_LIMIT || 100); // free plan: 100 requests a day
async function requestsToday() {
  const usage = (await getSetting('usage')) || {};
  return usage[new Date().toISOString().slice(0, 10)] || 0;
}
async function api(path, params = {}) {
  if (!KEY()) throw new Error('API_FOOTBALL_KEY is not set.');
  if ((await requestsToday()) >= DAILY_LIMIT()) throw new Error(`Daily request limit reached (${DAILY_LIMIT()}). Updates resume tomorrow, or raise FEED_DAILY_LIMIT after upgrading the plan.`);
  const url = new URL(BASE + path);
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && url.searchParams.set(k, v));
  const res = await fetch(url, { headers: { 'x-apisports-key': KEY() } });
  // Count requests per day (UTC) to stay within the plan
  const day = new Date().toISOString().slice(0, 10);
  const usage = (await getSetting('usage')) || {};
  usage[day] = (usage[day] || 0) + 1;
  Object.keys(usage).filter((d) => d < day).forEach((d) => delete usage[d]);
  const remaining = res.headers.get('x-ratelimit-requests-remaining');
  if (remaining !== null) usage.remaining = Number(remaining);
  await setSetting('usage', usage);
  if (!res.ok) throw new Error(`Feed ${path} failed: HTTP ${res.status}`);
  const body = await res.json();
  const errs = body.errors && (Array.isArray(body.errors) ? body.errors : Object.values(body.errors));
  if (errs && errs.length) throw new Error(`Feed ${path}: ${errs.join('; ')}`);
  return body.response || [];
}

/* ---------------- helpers ---------------- */
const STOP = new Set(['fc', 'f', 'c', 'fcb', 'football', 'club', 'the', 'be', 'forward', 'united', 'utd']);
const ALIAS = { mafco: 'malawi armed forces college', bullets: 'nyasa big bullets', wanderers: 'mighty mukuru wanderers' };
function norm(s) {
  let t = String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  Object.entries(ALIAS).forEach(([k, v]) => { if (t.split(' ').includes(k)) t += ` ${v}`; });
  return t;
}
const tokens = (s) => new Set(norm(s).split(' ').filter((w) => w && !STOP.has(w)));
function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / Math.min(A.size, B.size);
}
const posFromLetter = (p) => ({ G: 'GK', D: 'DEF', M: 'MID', F: 'FWD' }[String(p || '').toUpperCase()[0]] || 'MID');
const posFromWord = (p) => ({ Goalkeeper: 'GK', Defender: 'DEF', Midfielder: 'MID', Attacker: 'FWD' }[p] || 'MID');
const roundNumber = (round) => { const m = String(round || '').match(/(\d+)\s*$/); return m ? Number(m[1]) : null; };

async function shortName(name) {
  const used = new Set((await query('SELECT short_name FROM clubs')).rows.map((r) => r.short_name));
  const words = norm(name).split(' ').filter((w) => !STOP.has(w));
  const cands = [
    words.map((w) => w[0]).join('').slice(0, 3).toUpperCase(),
    (words[0] || 'CLB').slice(0, 3).toUpperCase(),
    ((words[0] || 'C').slice(0, 2) + (words[1] || 'X')[0]).toUpperCase(),
  ];
  for (const c of cands) if (c.length >= 2 && !used.has(c)) return c;
  let i = 1; while (used.has(`C${i}`)) i++; return `C${i}`;
}

/* ---------------- league discovery ---------------- */
async function config() {
  return {
    leagueId: Number(process.env.API_FOOTBALL_LEAGUE) || (await getSetting('league_id')),
    season: Number(process.env.API_FOOTBALL_SEASON) || (await getSetting('season')),
  };
}

async function discoverLeague() {
  const leagues = await api('/leagues', { country: 'Malawi', type: 'league' });
  if (!leagues.length) throw new Error('The feed has no Malawi league.');
  const top = leagues.find((l) => /super|premier/i.test(l.league.name)) || leagues[0];
  const seasons = top.seasons || [];
  const current = seasons.find((s) => s.current) || seasons[seasons.length - 1];
  await setSetting('league_id', top.league.id);
  await setSetting('league_name', top.league.name);
  await setSetting('season', current.year);
  await setSetting('coverage', current.coverage || null);
  await log(`Found ${top.league.name} (id ${top.league.id}), season ${current.year}.`);
  return { leagueId: top.league.id, season: current.year, coverage: current.coverage };
}

/* ---------------- clubs & squads ---------------- */
async function syncTeams({ removeMissing = false } = {}) {
  const { leagueId, season } = await config();
  const teams = await api('/teams', { league: leagueId, season });
  const clubs = (await query('SELECT * FROM clubs')).rows;
  const taken = new Set(clubs.filter((c) => c.ext_id).map((c) => c.id));
  let created = 0, matched = 0;
  for (const { team } of teams) {
    let club = clubs.find((c) => c.ext_id === team.id);
    if (club) await renameClub(club, team.name);
    if (!club) {
      const best = clubs.filter((c) => !c.ext_id && !taken.has(c.id))
        .map((c) => ({ c, s: Math.max(similarity(c.name, team.name), similarity(c.short_name, team.code || '')) }))
        .sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 0.5) {
        club = best.c; taken.add(club.id); matched++;
        await query('UPDATE clubs SET ext_id=$1, logo=$2 WHERE id=$3', [team.id, team.logo || null, club.id]);
        club.ext_id = team.id;
        await renameClub(club, team.name);
      }
    }
    if (!club) {
      const sn = team.code && !(await query('SELECT 1 FROM clubs WHERE short_name=$1', [team.code.toUpperCase()])).rowCount
        ? team.code.toUpperCase() : await shortName(team.name);
      const color = PALETTE[(await query('SELECT COUNT(*)::int n FROM clubs')).rows[0].n % PALETTE.length];
      const r = await query(
        `INSERT INTO clubs (name, short_name, color, ext_id, logo) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (name) DO UPDATE SET ext_id=EXCLUDED.ext_id, logo=EXCLUDED.logo RETURNING *`,
        [team.name, sn, color, team.id, team.logo || null]);
      clubs.push(r.rows[0]); taken.add(r.rows[0].id); created++;
    }
  }
  let removed = 0;
  if (removeMissing) {
    // Remove clubs the feed doesn't have, if nobody has picked their players and they have no fixtures
    const { rows } = await query(`
      DELETE FROM clubs c WHERE c.ext_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM players p JOIN squad_players sp ON sp.player_id=p.id WHERE p.club_id=c.id)
        AND NOT EXISTS (SELECT 1 FROM players p JOIN picks pk ON pk.player_id=p.id WHERE p.club_id=c.id)
        AND NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.home_club_id=c.id OR f.away_club_id=c.id)
      RETURNING id`);
    removed = rows.length;
  }
  await log(`Clubs: ${teams.length} in feed, ${matched} matched to existing, ${created} added${removed ? `, ${removed} removed` : ''}.`);
  return { teams: teams.length, matched, created, removed };
}

/** Use the feed's official club name (the feed is the source of truth once linked). */
async function renameClub(club, name) {
  if (!name || club.name === name) return;
  const clash = await query('SELECT 1 FROM clubs WHERE name=$1 AND id<>$2', [name, club.id]);
  if (clash.rowCount) return;
  const sn = await shortName(name);
  await query('UPDATE clubs SET name=$1, short_name=$2 WHERE id=$3', [name, sn, club.id]);
  club.name = name; club.short_name = sn;
}

async function upsertPlayer(ext, name, clubId, position) {
  const byExt = (await query('SELECT * FROM players WHERE ext_id=$1', [ext])).rows[0];
  if (byExt) {
    if (byExt.club_id !== clubId) await query('UPDATE players SET club_id=$1 WHERE id=$2', [clubId, byExt.id]); // transferred
    return byExt.id;
  }
  // Same name at the same club without a feed id (e.g. imported by CSV): link it
  const same = (await query('SELECT * FROM players WHERE club_id=$1 AND ext_id IS NULL', [clubId])).rows
    .find((p) => norm(p.name) === norm(name) || similarity(p.name, name) === 1);
  if (same) { await query('UPDATE players SET ext_id=$1 WHERE id=$2', [ext, same.id]); return same.id; }
  const r = await query('INSERT INTO players (club_id, name, position, price, ext_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [clubId, name, position, DEFAULT_PRICE[position], ext]);
  return r.rows[0].id;
}

async function syncSquads({ removeSamples = false } = {}) {
  const clubs = (await query('SELECT * FROM clubs WHERE ext_id IS NOT NULL')).rows;
  let added = 0, total = 0;
  for (const c of clubs) {
    const res = await api('/players/squads', { team: c.ext_id });
    const players = (res[0] && res[0].players) || [];
    for (const p of players) {
      const before = (await query('SELECT COUNT(*)::int n FROM players')).rows[0].n;
      await upsertPlayer(p.id, p.name, c.id, posFromWord(p.position));
      if ((await query('SELECT COUNT(*)::int n FROM players')).rows[0].n > before) added++;
      total++;
    }
  }
  let removed = 0;
  if (removeSamples) {
    const { rows } = await query(`
      DELETE FROM players p WHERE p.is_sample AND p.ext_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM squad_players sp WHERE sp.player_id=p.id)
        AND NOT EXISTS (SELECT 1 FROM picks pk WHERE pk.player_id=p.id)
        AND NOT EXISTS (SELECT 1 FROM player_stats ps WHERE ps.player_id=p.id)
      RETURNING id`);
    removed = rows.length;
  }
  await log(`Squads: ${total} players in feed, ${added} new${removed ? `, ${removed} sample players removed` : ''}.`);
  return { total, added, removed };
}

/* ---------------- fixtures ---------------- */
async function clubByExt() {
  return Object.fromEntries((await query('SELECT id, ext_id FROM clubs WHERE ext_id IS NOT NULL')).rows.map((c) => [c.ext_id, c.id]));
}

async function ensureGameweek(db, number, firstKickoff) {
  const deadline = new Date(new Date(firstKickoff).getTime() - Number(process.env.DEADLINE_MINUTES || 90) * 60000);
  const gw = (await db.query('SELECT * FROM gameweeks WHERE number=$1', [number])).rows[0];
  if (!gw) {
    return (await db.query('INSERT INTO gameweeks (number, name, deadline) VALUES ($1,$2,$3) RETURNING *', [number, `Gameweek ${number}`, deadline])).rows[0];
  }
  // Move the deadline only while it is still in the future (never reopen a locked gameweek)
  if (new Date(gw.deadline) > new Date() && +deadline !== +new Date(gw.deadline)) {
    await db.query('UPDATE gameweeks SET deadline=$1 WHERE id=$2', [deadline, gw.id]);
  }
  return gw;
}

/** Import or update the whole schedule. replace=true removes generated fixtures the feed doesn't know. */
async function syncFixtures({ replace = false } = {}) {
  const { leagueId, season } = await config();
  const list = await api('/fixtures', { league: leagueId, season });
  const clubs = await clubByExt();
  const rounds = {};
  for (const item of list) {
    const n = roundNumber(item.league.round);
    if (!n || n > RULES.seasonGameweeks) continue; // the season has 30 gameweeks; ignore play-offs/extra rounds
    (rounds[n] ||= []).push(item);
  }
  let upserted = 0, skipped = 0;
  await tx(async (db) => {
    if (replace) {
      await db.query('DELETE FROM fixtures WHERE ext_id IS NULL');
    }
    for (const [n, items] of Object.entries(rounds)) {
      const first = items.map((i) => i.fixture.date).filter(Boolean).sort()[0];
      const gw = await ensureGameweek(db, Number(n), first);
      for (const it of items) {
        const h = clubs[it.teams.home.id], a = clubs[it.teams.away.id];
        if (!h || !a) { skipped++; continue; }
        const st = it.fixture.status.short;
        const fin = FINISHED.has(st), started = fin || LIVE.has(st);
        // A generated fixture for the same clubs in this gameweek becomes this feed fixture
        await db.query(`UPDATE fixtures SET ext_id=$1 WHERE ext_id IS NULL AND gameweek_id=$2 AND home_club_id=$3 AND away_club_id=$4
                          AND NOT EXISTS (SELECT 1 FROM fixtures WHERE ext_id=$1)`, [it.fixture.id, gw.id, h, a]);
        await db.query(
          `INSERT INTO fixtures (gameweek_id, home_club_id, away_club_id, kickoff, venue, ext_id, status, home_score, away_score, started, finished, finished_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, CASE WHEN $11 THEN NOW() END)
           ON CONFLICT (ext_id) DO UPDATE SET gameweek_id=EXCLUDED.gameweek_id, home_club_id=EXCLUDED.home_club_id,
             away_club_id=EXCLUDED.away_club_id, kickoff=EXCLUDED.kickoff, venue=COALESCE(EXCLUDED.venue, fixtures.venue),
             status = CASE WHEN fixtures.manual THEN fixtures.status ELSE EXCLUDED.status END,
             home_score = CASE WHEN fixtures.manual OR NOT EXCLUDED.finished THEN fixtures.home_score ELSE EXCLUDED.home_score END,
             away_score = CASE WHEN fixtures.manual OR NOT EXCLUDED.finished THEN fixtures.away_score ELSE EXCLUDED.away_score END,
             started = fixtures.started OR (EXCLUDED.finished AND NOT fixtures.manual),
             finished = fixtures.finished OR (EXCLUDED.finished AND NOT fixtures.manual),
             finished_at = COALESCE(fixtures.finished_at, EXCLUDED.finished_at)`,
          [gw.id, h, a, it.fixture.date, (it.fixture.venue && it.fixture.venue.name) || null, it.fixture.id, st,
            fin ? it.goals.home : null, fin ? it.goals.away : null, started && fin, fin]);
        upserted++;
      }
    }
    if (replace) {
      // Gameweeks without fixtures that the feed doesn't use
      await db.query('DELETE FROM gameweeks g WHERE NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.gameweek_id=g.id) AND NOT EXISTS (SELECT 1 FROM gw_entries ge WHERE ge.gameweek_id=g.id)');
    }
  });
  await log(`Fixtures: ${upserted} imported/updated across ${Object.keys(rounds).length} rounds${skipped ? `, ${skipped} skipped (club not mapped)` : ''}.`);
  const done = list.filter((i) => FINISHED.has(i.fixture.status.short)).length;
  return { fixtures: upserted, rounds: Object.keys(rounds).length, skipped, finished: done };
}

/* ---------------- match stats ---------------- */
/**
 * Turn feed line-ups, events and (if available) player statistics into our per-player stat rows.
 */
async function buildStats(f, item, events, lineups, playerStats) {
  const home = f.home_club_id, away = f.away_club_id;
  const extToClub = { [item.teams.home.id]: home, [item.teams.away.id]: away };
  const done = FINISHED.has(item.fixture.status.short);
  // While live, players have played up to the current minute; at full time, the whole match
  const end = done
    ? Math.max(90, ...events.map((e) => (e.time.elapsed || 0) + (e.time.extra || 0)), item.fixture.status.elapsed || 0)
    : Math.max(1, item.fixture.status.elapsed || 1);
  const rows = new Map(); // ext player id -> row
  const row = (ext, name, club, pos) => {
    if (!rows.has(ext)) rows.set(ext, { ext, name, club, position: pos, on: null, off: null, goals: 0, assists: 0, saves: 0, pens_saved: 0, pens_missed: 0, yellow: 0, red: 0, own_goals: 0, minutes: 0, conceded: null });
    const r = rows.get(ext); if (pos && !r.position) r.position = pos; return r;
  };
  for (const l of lineups) {
    const club = extToClub[l.team.id];
    (l.startXI || []).forEach(({ player }) => { if (player && player.id) { const r = row(player.id, player.name, club, posFromLetter(player.pos)); r.on = 0; r.off = end; } });
    (l.substitutes || []).forEach(({ player }) => { if (player && player.id) row(player.id, player.name, club, posFromLetter(player.pos)); });
  }
  const minute = (e) => Math.min(end, (e.time.elapsed || 0) + (e.time.extra || 0));
  const sorted = [...events].sort((a, b) => minute(a) - minute(b));
  const goalsAt = { [home]: [], [away]: [] }; // minutes each club conceded
  for (const e of sorted) {
    const club = extToClub[e.team && e.team.id];
    const type = String(e.type || '').toLowerCase(), detail = String(e.detail || '').toLowerCase();
    const p = e.player && e.player.id ? row(e.player.id, e.player.name, club) : null;
    const as = e.assist && e.assist.id ? row(e.assist.id, e.assist.name, club) : null;
    if (type === 'subst') {
      // Which of the two was on the pitch? That one went off.
      const [outP, inP] = p && p.on !== null && p.off === end && !(as && as.on !== null && as.off === end) ? [p, as] : [as, p];
      if (outP) outP.off = minute(e);
      if (inP) { inP.on = minute(e); inP.off = end; }
    } else if (type === 'goal') {
      if (detail.includes('missed')) { if (p) p.pens_missed++; continue; }
      if (detail.includes('own')) {
        if (p) { p.own_goals++; if (!p.club) p.club = club; }
        const conceding = (p && p.club) || club; // the own-goal scorer's own side concedes
        goalsAt[conceding].push(minute(e));
      } else {
        if (p) p.goals++;
        if (as) as.assists++;
        goalsAt[club === home ? away : home].push(minute(e));
      }
    } else if (type === 'card') {
      if (!p) continue;
      if (detail.includes('yellow') && !detail.includes('second')) p.yellow = 1;
      if (detail.includes('red') || detail.includes('second')) { p.red = 1; if (p.on !== null) p.off = Math.min(p.off ?? end, minute(e)); }
    }
  }
  for (const r of rows.values()) {
    if (r.on !== null) {
      r.minutes = Math.max(1, Math.round((r.off ?? end) - r.on));
      r.conceded = (goalsAt[r.club] || []).filter((m) => m >= r.on && m <= (r.off ?? end)).length;
    }
  }
  // Detailed player statistics, when the feed has them for this league
  for (const team of playerStats || []) {
    const club = extToClub[team.team.id];
    for (const { player, statistics } of team.players || []) {
      const st = (statistics && statistics[0]) || {};
      const r = row(player.id, player.name, club, posFromLetter(st.games && st.games.position));
      const mins = st.games && st.games.minutes;
      if (mins) r.minutes = mins;
      if (st.goals) {
        if (st.goals.total != null) r.goals = st.goals.total;
        if (st.goals.assists != null) r.assists = st.goals.assists;
        if (st.goals.saves != null) r.saves = st.goals.saves;
      }
      if (st.penalty) { if (st.penalty.saved != null) r.pens_saved = st.penalty.saved; if (st.penalty.missed != null) r.pens_missed = st.penalty.missed; }
      if (st.cards) { if (st.cards.yellow != null) r.yellow = Math.min(1, st.cards.yellow); if (st.cards.red != null) r.red = Math.min(1, st.cards.red); }
    }
  }
  // Map to our players (create any we haven't seen)
  const out = [];
  for (const r of rows.values()) {
    if (!r.club) continue;
    const played = r.minutes > 0;
    if (!played && !r.goals && !r.yellow && !r.red) continue;
    const pid = await upsertPlayer(r.ext, r.name, r.club, r.position || 'MID');
    const pos = (await query('SELECT position FROM players WHERE id=$1', [pid])).rows[0].position;
    out.push({ player_id: pid, position: pos, minutes: r.minutes, goals: r.goals, assists: r.assists, saves: r.saves, pens_saved: r.pens_saved,
      pens_missed: r.pens_missed, yellow: r.yellow, red: r.red, own_goals: r.own_goals, bonus: 0,
      goals_conceded: r.conceded ?? (played ? (r.club === home ? item.goals.away : item.goals.home) || 0 : 0) });
  }
  return out;
}

function awardBonus(stats) {
  const ranked = stats.filter((s) => s.minutes > 0)
    .map((s) => ({ s, pts: G.scoreStats(s, s.position).total + s.goals * 2 + s.assists }))
    .sort((a, b) => b.pts - a.pts);
  [3, 2, 1].forEach((b, i) => { if (ranked[i]) ranked[i].s.bonus = b; });
}

/** What Maravvi Score shows on its match page. Players carry the feed's ids (players.ext_id). */
function matchDetail(item, lineups, playerStats, teamStats) {
  const side = (t) => (t && t.id === item.teams.home.id ? 'home' : 'away');
  const man = ({ player: p }) => ({ ext: p.id, name: p.name, num: p.number, pos: p.pos, grid: p.grid });
  return {
    lineups: lineups.map((l) => ({ side: side(l.team), formation: l.formation || null, coach: (l.coach && l.coach.name) || null,
      xi: (l.startXI || []).filter((x) => x.player).map(man), subs: (l.substitutes || []).filter((x) => x.player).map(man) })),
    stats: teamStats.map((t) => ({ side: side(t.team), items: Object.fromEntries((t.statistics || []).map((s) => [s.type, s.value])) })),
    players: playerStats.flatMap((t) => (t.players || []).map((p) => ({ ext: p.player.id, side: side(t.team), stats: (p.statistics && p.statistics[0]) || {} }))),
  };
}

/** Update one fixture from the feed. detail=true fetches events/line-ups/player stats. */
async function updateFixture(item, { detail = false } = {}) {
  const f = (await query('SELECT * FROM fixtures WHERE ext_id=$1', [item.fixture.id])).rows[0];
  if (!f || f.manual) return false;
  const st = item.fixture.status.short;
  const finished = FINISHED.has(st);
  const started = finished || LIVE.has(st);
  const hs = item.goals.home, as = item.goals.away;
  const scoreChanged = hs !== f.home_score || as !== f.away_score;
  await query(
    `UPDATE fixtures SET status=$1, elapsed=$2, kickoff=$3, home_score=$4, away_score=$5, started=$6, finished=$7, synced_at=NOW(),
       finished_at = CASE WHEN $7 AND finished_at IS NULL THEN NOW() ELSE finished_at END WHERE id=$8`,
    [st, item.fixture.status.elapsed, item.fixture.date, started ? hs : null, started ? as : null, started, finished, f.id]);
  if (!started || !(detail || scoreChanged || (finished && !f.finished))) return scoreChanged;

  const coverage = (await getSetting('coverage')) || {};
  const fx = (coverage.fixtures) || {};
  const [events, lineups] = await Promise.all([
    fx.events === false ? [] : api('/fixtures/events', { fixture: item.fixture.id }),
    fx.lineups === false ? [] : api('/fixtures/lineups', { fixture: item.fixture.id }),
  ]);
  const playerStats = finished && fx.statistics_players !== false ? await api('/fixtures/players', { fixture: item.fixture.id }).catch(() => []) : [];
  const teamStats = finished && fx.statistics_fixtures !== false ? await api('/fixtures/statistics', { fixture: item.fixture.id }).catch(() => []) : [];
  const stats = await buildStats(f, item, events, lineups, playerStats);
  if (finished) awardBonus(stats);
  const timeline = events.map((e) => ({
    min: e.time.elapsed, extra: e.time.extra, club: e.team && e.team.id === item.teams.home.id ? 'home' : 'away',
    type: e.type, detail: e.detail, player: e.player && e.player.name, assist: e.assist && e.assist.name,
  }));
  await tx(async (db) => {
    await G.saveResult(db, f.id, { home_score: hs, away_score: as, started, finished, stats });
    await db.query('UPDATE fixtures SET events=$1, detail=$2 WHERE id=$3', [JSON.stringify(timeline), JSON.stringify(matchDetail(item, lineups, playerStats, teamStats)), f.id]);
  });
  await G.computeGameweek(f.gameweek_id);
  if (finished && !f.finished) await log(`Full time: ${item.teams.home.name} ${hs}-${as} ${item.teams.away.name} — ${stats.length} player stats saved.`);
  return true;
}

/* ---------------- live loop ---------------- */
async function syncLive() {
  const { leagueId, season } = await config();
  if (!leagueId) return { skipped: 'no league' };
  const day = (d) => d.toISOString().slice(0, 10);
  const now = new Date();
  const list = await api('/fixtures', { league: leagueId, season, from: day(new Date(now - 864e5)), to: day(new Date(+now + 864e5)) });
  let changed = 0;
  for (const item of list) {
    const live = LIVE.has(item.fixture.status.short);
    const f = (await query('SELECT finished, synced_at FROM fixtures WHERE ext_id=$1', [item.fixture.id])).rows[0];
    // Score changes and full time always fetch goals/cards/line-ups. On bigger plans live matches
    // are also refreshed every 10 minutes (cards and substitutions between goals).
    const stale = DAILY_LIMIT() > 1000 && f && (!f.synced_at || Date.now() - new Date(f.synced_at) > 10 * 60000);
    if (await updateFixture(item, { detail: live && stale })) changed++;
  }
  await autoFinalize();
  await setSetting('last_live_sync', new Date().toISOString());
  return { checked: list.length, changed };
}

/** Finalize a gameweek two hours after its last match ends. */
async function autoFinalize() {
  const { rows } = await query(`
    SELECT g.id, g.name FROM gameweeks g
     WHERE NOT g.is_finished AND g.deadline < NOW()
       AND EXISTS (SELECT 1 FROM fixtures f WHERE f.gameweek_id=g.id)
       AND NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.gameweek_id=g.id AND NOT f.finished
                        AND COALESCE(f.status, '') NOT IN ('PST','CANC','ABD'))
       AND COALESCE((SELECT MAX(finished_at) FROM fixtures f WHERE f.gameweek_id=g.id), NOW()) < NOW() - INTERVAL '2 hours'`);
  for (const g of rows) {
    await G.computeGameweek(g.id, { finalize: true });
    await log(`${g.name} finalized automatically.`);
  }
}

/** Full set-up from the feed: league, clubs, squads, schedule, past results. */
async function importSeason({ replace = true } = {}) {
  const lg = await discoverLeague();
  const teams = await syncTeams({ removeMissing: replace });
  const fixtures = await syncFixtures({ replace });
  if (replace) await syncTeams({ removeMissing: true }); // now that generated fixtures are gone
  const squads = await syncSquads({ removeSamples: replace });
  await setSetting('last_full_sync', new Date().toISOString());
  return { league: lg, teams, squads, fixtures };
}

/* ---------------- scheduler ---------------- */
let running = false;
async function tick() {
  if (running || !KEY()) return;
  if ((await getSetting('auto', true)) === false) return;
  if (!(await config()).leagueId) return;
  running = true;
  try {
    // Matchday window: a match kicked off in the last 3 hours (or is about to) and isn't finished
    const { rows } = await query(`SELECT COUNT(*)::int n FROM fixtures WHERE ext_id IS NOT NULL AND NOT manual AND NOT finished
       AND kickoff BETWEEN NOW() - INTERVAL '4 hours' AND NOW() + INTERVAL '10 minutes'`);
    const last = await getSetting('last_live_sync');
    const since = last ? Date.now() - new Date(last) : Infinity;
    // Free plan (100/day): check every 5 minutes during matches. Paid plans: every minute.
    const liveEvery = Number(process.env.FEED_LIVE_SECONDS || (DAILY_LIMIT() > 1000 ? 60 : 300)) * 1000;
    if (rows[0].n && since >= liveEvery) await syncLive();
    else if (!rows[0].n && since >= 3 * 3600e3) await syncLive(); // quiet days: catch late results 8x a day
    await autoFinalize(); // database only, no API requests
    // Schedule changes (postponements, new dates) once a day; squads once a week
    const lastFix = await getSetting('last_fixture_sync');
    if (!lastFix || Date.now() - new Date(lastFix) > 24 * 3600e3) { await syncFixtures(); await setSetting('last_fixture_sync', new Date().toISOString()); }
    const lastSquad = await getSetting('last_squad_sync');
    if (!lastSquad || Date.now() - new Date(lastSquad) > 7 * 24 * 3600e3) { await syncSquads(); await setSetting('last_squad_sync', new Date().toISOString()); }
  } catch (e) {
    await log(e.message, 'error').catch(() => {});
  } finally { running = false; }
}

function startScheduler() {
  // Finalizing (and the price changes that follow) runs with or without the data feed
  setInterval(() => autoFinalize().catch((e) => console.error('[finalize]', e.message)), 60000);
  // Simulated matches: confirmed line-ups one hour before kick-off
  setInterval(() => require('./lineups').maintain().catch((e) => console.error('[lineups]', e.message)), 60000);
  // Club ratings after each gameweek, and daily team news for every player
  const TN = require('./teamnews');
  setTimeout(() => TN.maintain().catch((e) => console.error('[teamnews]', e.message)), 8000);
  setInterval(() => TN.maintain().catch((e) => console.error('[teamnews]', e.message)), 60000);
  if (!KEY()) { console.log('[feed] API_FOOTBALL_KEY not set — automatic results are off.'); return; }
  console.log('[feed] automatic results on.');
  setTimeout(tick, 15000);
  setInterval(tick, 60000);
}

async function status() {
  const s = async (k) => getSetting(k);
  const day = new Date().toISOString().slice(0, 10);
  const usage = (await s('usage')) || {};
  const unmapped = (await query('SELECT id, name FROM clubs WHERE ext_id IS NULL ORDER BY name')).rows;
  const counts = (await query(`SELECT
      (SELECT COUNT(*)::int FROM fixtures WHERE ext_id IS NOT NULL) feed_fixtures,
      (SELECT COUNT(*)::int FROM fixtures WHERE ext_id IS NULL) other_fixtures,
      (SELECT COUNT(*)::int FROM fixtures WHERE manual) manual_fixtures,
      (SELECT COUNT(*)::int FROM players WHERE ext_id IS NOT NULL) feed_players`)).rows[0];
  const log_ = (await query('SELECT at, level, message FROM feed_log ORDER BY id DESC LIMIT 30')).rows;
  return {
    keySet: !!KEY(), auto: (await s('auto')) !== false,
    league: { id: await s('league_id'), name: await s('league_name'), season: await s('season') },
    coverage: await s('coverage'),
    lastLive: await s('last_live_sync'), lastFull: await s('last_full_sync'), lastFixtures: await s('last_fixture_sync'),
    requestsToday: usage[day] || 0, remaining: usage.remaining ?? null,
    dailyLimit: DAILY_LIMIT(),
    unmappedClubs: unmapped, ...counts, log: log_,
  };
}

module.exports = { importSeason, syncLive, syncFixtures, syncSquads, syncTeams, discoverLeague, updateFixture, startScheduler, status, setSetting, getSetting, log, buildStats };
