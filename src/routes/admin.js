const express = require('express');
const { query, tx } = require('../db');
const { requireAdmin } = require('../auth');
const { RuleError } = require('../rules');
const G = require('../game');
const feed = require('../feed');

const r = express.Router();
r.use(requireAdmin);
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const POS = ['GK', 'DEF', 'MID', 'FWD'];

/* ---------- Overview ---------- */
r.get('/overview', wrap(async (req, res) => {
  const n = async (sql) => (await query(sql)).rows[0].n;
  res.json({
    users: await n('SELECT COUNT(*)::int n FROM users'),
    teams: await n('SELECT COUNT(*)::int n FROM entries'),
    leagues: await n('SELECT COUNT(*)::int n FROM leagues'),
    clubs: await n('SELECT COUNT(*)::int n FROM clubs'),
    players: await n('SELECT COUNT(*)::int n FROM players'),
    fixtures: await n('SELECT COUNT(*)::int n FROM fixtures'),
    results: await n('SELECT COUNT(*)::int n FROM fixtures WHERE finished'),
  });
}));

/* ---------- Clubs ---------- */
r.post('/clubs', wrap(async (req, res) => {
  const { name, short_name, color, color2 } = req.body;
  if (!name || !short_name) throw new RuleError('Name and short name are required.');
  const { rows } = await query('INSERT INTO clubs (name, short_name, color, color2) VALUES ($1,$2,$3,$4) RETURNING *',
    [name.trim(), short_name.trim().toUpperCase(), color || '#0059a6', color2 || '#ffffff']);
  res.json(rows[0]);
}));
r.put('/clubs/:id', wrap(async (req, res) => {
  const { name, short_name, color, color2 } = req.body;
  const { rows } = await query('UPDATE clubs SET name=$1, short_name=$2, color=$3, color2=$4 WHERE id=$5 RETURNING *',
    [name, String(short_name).toUpperCase(), color, color2, req.params.id]);
  res.json(rows[0]);
}));
r.delete('/clubs/:id', wrap(async (req, res) => {
  const used = await query('SELECT 1 FROM fixtures WHERE home_club_id=$1 OR away_club_id=$1 LIMIT 1', [req.params.id]);
  if (used.rowCount) throw new RuleError('This club has fixtures; delete those first.');
  await query('DELETE FROM clubs WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

/* ---------- Players ---------- */
function checkPlayer(b) {
  if (!b.name || !b.club_id) throw new RuleError('Name and club are required.');
  if (!POS.includes(b.position)) throw new RuleError('Position must be GK, DEF, MID or FWD.');
  const price = Number(b.price);
  if (!(price >= 3 && price <= 15)) throw new RuleError('Price must be between 3.0 and 15.0.');
  return price;
}
r.post('/players', wrap(async (req, res) => {
  const price = checkPlayer(req.body);
  const { rows } = await query('INSERT INTO players (club_id, name, position, price, status, news) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [req.body.club_id, req.body.name.trim(), req.body.position, price, req.body.status || 'a', req.body.news || null]);
  res.json(rows[0]);
}));
r.put('/players/:id', wrap(async (req, res) => {
  const price = checkPlayer(req.body);
  const { rows } = await query(
    'UPDATE players SET club_id=$1, name=$2, position=$3, price=$4, status=$5, news=$6 WHERE id=$7 RETURNING *',
    [req.body.club_id, req.body.name.trim(), req.body.position, price, req.body.status || 'a', req.body.news || null, req.params.id]);
  res.json(rows[0]);
}));
r.delete('/players/:id', wrap(async (req, res) => {
  const used = await query('SELECT 1 FROM squad_players WHERE player_id=$1 UNION SELECT 1 FROM picks WHERE player_id=$1 LIMIT 1', [req.params.id]);
  if (used.rowCount) throw new RuleError('Managers have picked this player. Mark them unavailable instead of deleting.');
  await query('DELETE FROM players WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));
// CSV: club_short_name,name,position,price
r.post('/players/import', wrap(async (req, res) => {
  const lines = String(req.body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const clubs = Object.fromEntries((await query('SELECT id, short_name FROM clubs')).rows.map((c) => [c.short_name.toUpperCase(), c.id]));
  let added = 0; const errors = [];
  for (const [i, line] of lines.entries()) {
    const [club, name, position, price] = line.split(',').map((s) => (s || '').trim());
    if (i === 0 && /club/i.test(club)) continue; // header row
    const clubId = clubs[(club || '').toUpperCase()];
    try {
      if (!clubId) throw new RuleError(`unknown club "${club}"`);
      checkPlayer({ name, club_id: clubId, position: (position || '').toUpperCase(), price });
      await query('INSERT INTO players (club_id, name, position, price) VALUES ($1,$2,$3,$4)', [clubId, name, position.toUpperCase(), Number(price)]);
      added++;
    } catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  }
  res.json({ added, errors });
}));

/* ---------- Gameweeks ---------- */
r.post('/gameweeks', wrap(async (req, res) => {
  const { number, name, deadline } = req.body;
  const { rows } = await query('INSERT INTO gameweeks (number, name, deadline) VALUES ($1,$2,$3) RETURNING *',
    [number, name || `Gameweek ${number}`, deadline]);
  res.json(rows[0]);
}));
r.put('/gameweeks/:id', wrap(async (req, res) => {
  const { name, deadline } = req.body;
  const { rows } = await query('UPDATE gameweeks SET name=$1, deadline=$2 WHERE id=$3 RETURNING *', [name, deadline, req.params.id]);
  res.json(rows[0]);
}));
r.delete('/gameweeks/:id', wrap(async (req, res) => {
  await query('DELETE FROM gameweeks WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));
r.post('/gameweeks/:id/recalculate', wrap(async (req, res) => res.json(await G.computeGameweek(Number(req.params.id)))));
r.post('/gameweeks/:id/finalize', wrap(async (req, res) => res.json(await G.computeGameweek(Number(req.params.id), { finalize: true }))));

/** Build a double round-robin season: one gameweek per round. */
r.post('/generate-season', wrap(async (req, res) => {
  const { start_date, days_between = 7, kickoff_time = '14:30', deadline_minutes = 90 } = req.body;
  if (!start_date) throw new RuleError('Choose the first matchday date.');
  const clubs = (await query('SELECT id FROM clubs ORDER BY id')).rows.map((c) => c.id);
  if (clubs.length < 2) throw new RuleError('Add clubs first.');
  const teams = clubs.length % 2 ? [...clubs, null] : [...clubs];
  const rounds = [];
  const n = teams.length;
  const arr = [...teams];
  for (let r = 0; r < n - 1; r++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i]; const b = arr[n - 1 - i];
      if (a && b) games.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(games);
    arr.splice(1, 0, arr.pop()); // rotate all but the first
  }
  const second = rounds.map((g) => g.map(([h, a]) => [a, h]));
  const all = [...rounds, ...second];
  await tx(async (db) => {
    // One season build at a time; the check runs inside the lock so repeat clicks can't duplicate
    await db.query('SELECT pg_advisory_xact_lock(424242)');
    const existing = (await db.query('SELECT COUNT(*)::int n FROM fixtures')).rows[0].n;
    if (existing) throw new RuleError('The season already has fixtures. Delete the season first to regenerate it.');
    const [hh, mm] = kickoff_time.split(':').map(Number);
    for (let i = 0; i < all.length; i++) {
      const day = new Date(`${start_date}T00:00:00+02:00`); // Malawi time (CAT)
      day.setUTCDate(day.getUTCDate() + i * Number(days_between));
      const kickoff = new Date(day.getTime() + (hh * 60 + mm) * 60000);
      const deadline = new Date(kickoff.getTime() - deadline_minutes * 60000);
      const gw = (await db.query(
        `INSERT INTO gameweeks (number, name, deadline) VALUES ($1,$2,$3)
         ON CONFLICT (number) DO UPDATE SET deadline=EXCLUDED.deadline RETURNING id`,
        [i + 1, `Gameweek ${i + 1}`, deadline])).rows[0];
      // All of the round's matches in one statement
      const vals = []; const params = [];
      all[i].forEach(([h, a], k) => { vals.push(`($1,$${k * 2 + 3},$${k * 2 + 4},$2)`); params.push(h, a); });
      await db.query(`INSERT INTO fixtures (gameweek_id, home_club_id, away_club_id, kickoff) VALUES ${vals.join(',')}`,
        [gw.id, kickoff, ...params]);
    }
  });
  res.json({ ok: true, gameweeks: all.length });
}));

/** Remove every gameweek and fixture (teams and squads stay; line-ups are rebuilt from squads). */
r.delete('/season', wrap(async (req, res) => {
  await tx(async (db) => {
    await db.query('DELETE FROM gameweeks');
    await db.query('UPDATE entries SET first_gw = 1, ft_gw = 1, free_transfers = 0, total_points = 0');
  });
  res.json({ ok: true });
}));

/* ---------- Fixtures & results ---------- */
r.post('/fixtures', wrap(async (req, res) => {
  const { gameweek_id, home_club_id, away_club_id, kickoff, venue } = req.body;
  if (home_club_id === away_club_id) throw new RuleError('A club cannot play itself.');
  const { rows } = await query(
    'INSERT INTO fixtures (gameweek_id, home_club_id, away_club_id, kickoff, venue) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [gameweek_id, home_club_id, away_club_id, kickoff, venue || null]);
  res.json(rows[0]);
}));
r.put('/fixtures/:id', wrap(async (req, res) => {
  const { gameweek_id, home_club_id, away_club_id, kickoff, venue } = req.body;
  const { rows } = await query(
    'UPDATE fixtures SET gameweek_id=$1, home_club_id=$2, away_club_id=$3, kickoff=$4, venue=$5 WHERE id=$6 RETURNING *',
    [gameweek_id, home_club_id, away_club_id, kickoff, venue || null, req.params.id]);
  res.json(rows[0]);
}));
r.delete('/fixtures/:id', wrap(async (req, res) => {
  await query('DELETE FROM fixtures WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

/**
 * Save a result and player stats. Body:
 * { home_score, away_score, started, finished, stats: [{player_id, minutes, goals, assists, saves, pens_saved,
 *   pens_missed, yellow, red, own_goals, bonus, goals_conceded?}] }
 * goals_conceded defaults to the opponent's score for players who played.
 */
r.put('/fixtures/:id/result', wrap(async (req, res) => {
  const gwId = await tx(async (db) => {
    const id = await G.saveResult(db, req.params.id, req.body);
    await db.query('UPDATE fixtures SET manual = TRUE WHERE id=$1', [req.params.id]); // feed won't overwrite hand-entered results
    return id;
  });
  await G.computeGameweek(gwId); // live points update
  res.json({ ok: true });
}));

/* ---------- Simulated results (for testing) ---------- */
const rnd = (n) => Math.floor(Math.random() * n);
function poisson(mean) { let k = 0, p = 1; const L = Math.exp(-mean); do { k++; p *= Math.random(); } while (p > L); return k - 1; }
function weighted(list, w) {
  const total = list.reduce((t, x) => t + w(x), 0); let r = Math.random() * total;
  for (const x of list) { r -= w(x); if (r <= 0) return x; } return list[list.length - 1];
}
/** Pick a plausible XI + subs for a club and play a match for it. */
function simulateSide(players, goalsFor, goalsAgainst) {
  const avail = players.filter((p) => p.status === 'a' || (p.status === 'd' && Math.random() * 100 < (p.chance ?? 50)));
  const pick = (pos, n) => avail.filter((p) => p.position === pos)
    .map((p) => ({ p, k: Number(p.price) + Math.random() * 3 })).sort((a, b) => b.k - a.k).slice(0, n).map((x) => x.p);
  const xi = [...pick('GK', 1), ...pick('DEF', 4), ...pick('MID', 4), ...pick('FWD', 2)];
  const bench = avail.filter((p) => !xi.includes(p) && p.position !== 'GK').sort(() => Math.random() - 0.5);
  const stats = new Map();
  const row = (p) => { if (!stats.has(p.id)) stats.set(p.id, { player_id: p.id, position: p.position, minutes: 0, goals: 0, assists: 0, saves: 0, pens_saved: 0, pens_missed: 0, yellow: 0, red: 0, own_goals: 0, bonus: 0 }); return stats.get(p.id); };
  xi.forEach((p) => { row(p).minutes = 90; });
  // up to 3 substitutions
  const outfield = xi.filter((p) => p.position !== 'GK');
  for (let i = 0; i < Math.min(3, bench.length); i++) {
    const off = outfield.splice(rnd(outfield.length), 1)[0];
    const minute = 55 + rnd(30);
    row(off).minutes = minute; row(bench[i]).minutes = 90 - minute;
  }
  const played = [...stats.values()].filter((s) => s.minutes > 0);
  const wGoal = (s) => ({ FWD: 6, MID: 3, DEF: 1, GK: 0 }[s.position] * (s.minutes / 90));
  const wAssist = (s) => ({ FWD: 2, MID: 4, DEF: 1.5, GK: 0.1 }[s.position] * (s.minutes / 90));
  for (let g = 0; g < goalsFor; g++) {
    if (Math.random() < 0.04) continue; // left for an opponent own goal
    const scorer = weighted(played, wGoal); scorer.goals++;
    if (Math.random() < 0.7) { const a = weighted(played.filter((s) => s !== scorer), wAssist); if (a) a.assists++; }
  }
  played.forEach((s) => {
    if (Math.random() < 0.12) s.yellow = 1;
    if (Math.random() < 0.01) s.red = 1;
  });
  const gk = played.find((s) => s.position === 'GK');
  if (gk) { gk.saves = rnd(4) + goalsAgainst + rnd(2); if (Math.random() < 0.05) gk.pens_saved = 1; }
  if (Math.random() < 0.05) { const t = played.filter((s) => s.position !== 'GK'); if (t.length) t[rnd(t.length)].pens_missed = 1; }
  return played;
}

const INJURIES = ['Hamstring injury', 'Ankle injury', 'Knee injury', 'Groin strain', 'Calf strain', 'Thigh injury', 'Back problem', 'Illness', 'Concussion', 'Shoulder injury'];
/** After simulated matches: a few players pick up knocks (injured or doubtful). */
async function simulateKnocks(gw) {
  const played = (await query(`SELECT DISTINCT ps.player_id FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id
    JOIN players p ON p.id=ps.player_id WHERE f.gameweek_id=$1 AND ps.minutes > 0 AND p.status='a'`, [gw.id])).rows.map((r) => r.player_id);
  let injured = 0, doubtful = 0;
  for (const id of played) {
    const r = Math.random();
    const what = INJURIES[rnd(INJURIES.length)];
    if (r < 0.025) {
      const weeks = 1 + rnd(4); // out for 1-4 gameweeks
      await query(`UPDATE players SET status='i', chance=0, return_gw=$1, news=$2 WHERE id=$3`,
        [gw.number + 1 + weeks, `${what} — expected back Gameweek ${gw.number + 1 + weeks}`, id]);
      injured++;
    } else if (r < 0.06) {
      const chance = [25, 50, 75][rnd(3)];
      await query(`UPDATE players SET status='d', chance=$1, return_gw=$2, news=$3 WHERE id=$4`,
        [chance, gw.number + 2, `${what} — ${chance}% chance of playing`, id]);
      doubtful++;
    }
  }
  return { injured, doubtful };
}

r.post('/gameweeks/:id/simulate', wrap(async (req, res) => {
  const gw = (await query('SELECT * FROM gameweeks WHERE id=$1', [req.params.id])).rows[0];
  if (!gw) throw new RuleError('Gameweek not found.');
  const players = (await query('SELECT * FROM players')).rows;
  let done = 0;
  await tx(async (db) => {
    // Results mean the gameweek has started: lock it if its deadline is still in the future
    if (new Date(gw.deadline) > new Date()) await db.query("UPDATE gameweeks SET deadline = NOW() - INTERVAL '1 minute' WHERE id=$1", [gw.id]);
    const fixtures = (await db.query('SELECT * FROM fixtures WHERE gameweek_id=$1 AND NOT finished', [gw.id])).rows;
    for (const f of fixtures) {
      const hs = poisson(1.35), as = poisson(1.05);
      const home = simulateSide(players.filter((p) => p.club_id === f.home_club_id), hs, as);
      const away = simulateSide(players.filter((p) => p.club_id === f.away_club_id), as, hs);
      // Bonus 3-2-1 to the best performers of the match
      const all = [...home, ...away].map((s) => {
        const conceded = home.includes(s) ? as : hs;
        return { s, pts: G.scoreStats({ ...s, goals_conceded: conceded }, s.position).total + s.goals + Math.random() };
      }).sort((a, b) => b.pts - a.pts);
      [3, 2, 1].forEach((b, i) => { if (all[i]) all[i].s.bonus = b; });
      await G.saveResult(db, f.id, { home_score: hs, away_score: as, started: true, finished: true, stats: [...home, ...away] });
      done++;
    }
  });
  const knocks = await simulateKnocks(gw);
  await G.computeGameweek(gw.id);
  res.json({ ok: true, simulated: done, ...knocks });
}));

/* ---------- Automatic data feed ---------- */
r.get('/feed', wrap(async (req, res) => res.json(await feed.status())));
r.post('/feed/import', wrap(async (req, res) => {
  const out = await feed.importSeason({ replace: req.body.replace !== false });
  res.json({ ok: true, ...out });
}));
r.post('/feed/sync', wrap(async (req, res) => {
  const what = req.body.what || 'live';
  const out = what === 'fixtures' ? await feed.syncFixtures() : what === 'squads' ? await feed.syncSquads() : await feed.syncLive();
  res.json({ ok: true, ...out });
}));
r.put('/feed/auto', wrap(async (req, res) => { await feed.setSetting('auto', !!req.body.on); res.json({ ok: true }); }));
r.put('/clubs/:id/ext', wrap(async (req, res) => {
  const ext = req.body.ext_id === '' || req.body.ext_id == null ? null : Number(req.body.ext_id);
  await query('UPDATE clubs SET ext_id=$1 WHERE id=$2', [ext, req.params.id]);
  res.json({ ok: true });
}));
r.post('/fixtures/:id/unlock', wrap(async (req, res) => {
  await query('UPDATE fixtures SET manual=FALSE, synced_at=NULL WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

/* ---------- News ---------- */
function checkNews(b) {
  if (!b.title || !b.title.trim()) throw new RuleError('Give the article a title.');
  if (b.category !== 'highlight' && (!b.body || !b.body.trim())) throw new RuleError('Write the article text.');
  b.body = b.body || '';
  if (b.image_url && !/^https:\/\//i.test(b.image_url)) throw new RuleError('Image link must start with https://');
  if (b.video_url && !/^https:\/\//i.test(b.video_url)) throw new RuleError('Video link must start with https://');
  if (!['league', 'fantasy', 'highlight'].includes(b.category || 'league')) throw new RuleError('Unknown news section.');
  if (b.category === 'highlight' && !b.video_url) throw new RuleError('A highlight needs a video link.');
}
r.post('/news', wrap(async (req, res) => {
  checkNews(req.body);
  const { rows } = await query('INSERT INTO news (title, body, image_url, author_id, category, video_url) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [req.body.title.trim(), req.body.body.trim(), req.body.image_url || null, req.user.id, req.body.category || 'league', req.body.video_url || null]);
  res.json(rows[0]);
}));
r.put('/news/:id', wrap(async (req, res) => {
  checkNews(req.body);
  await query('UPDATE news SET title=$1, body=$2, image_url=$3, category=$4, video_url=$5 WHERE id=$6',
    [req.body.title.trim(), req.body.body.trim(), req.body.image_url || null, req.body.category || 'league', req.body.video_url || null, req.params.id]);
  res.json({ ok: true });
}));
r.delete('/news/:id', wrap(async (req, res) => { await query('DELETE FROM news WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

/* ---------- Users ---------- */
r.get('/users', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.phone, u.is_admin, u.created_at, e.team_name, e.total_points
       FROM users u LEFT JOIN entries e ON e.user_id=u.id ORDER BY u.created_at DESC`);
  res.json(rows);
}));
r.put('/users/:id/admin', wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new RuleError('You cannot change your own admin rights.');
  await query('UPDATE users SET is_admin=$1 WHERE id=$2', [!!req.body.is_admin, req.params.id]);
  res.json({ ok: true });
}));
r.delete('/users/:id', wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new RuleError('You cannot delete your own account here.');
  await query('DELETE FROM users WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

module.exports = r;
