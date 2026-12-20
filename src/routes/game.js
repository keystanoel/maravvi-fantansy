const express = require('express');
const crypto = require('crypto');
const { query, tx } = require('../db');
const { requireUser } = require('../auth');
const { RULES, RuleError, validateSquad, sellingPrice } = require('../rules');
const G = require('../game');

const r = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const round1 = (n) => Math.round(n * 10) / 10;

/* ---------- Everything the app needs to start ---------- */
r.get('/bootstrap', wrap(async (req, res) => {
  const st = await G.gameweekState();
  const clubs = (await query('SELECT * FROM clubs ORDER BY name')).rows;
  const entryCount = (await query('SELECT COUNT(*)::int n FROM entries')).rows[0].n;
  const players = (await query(`
    SELECT p.*,
      COALESCE((SELECT SUM(ps.points) FROM player_stats ps WHERE ps.player_id=p.id),0)::int AS total_points,
      COALESCE((SELECT SUM(ps.goals) FROM player_stats ps WHERE ps.player_id=p.id),0)::int AS goals,
      COALESCE((SELECT SUM(ps.assists) FROM player_stats ps WHERE ps.player_id=p.id),0)::int AS assists,
      COALESCE((SELECT SUM(ps.minutes) FROM player_stats ps WHERE ps.player_id=p.id),0)::int AS minutes,
      COALESCE((SELECT SUM(ps.bonus) FROM player_stats ps WHERE ps.player_id=p.id),0)::int AS bonus,
      COALESCE((SELECT COUNT(*) FROM player_stats ps WHERE ps.player_id=p.id AND ps.minutes>=60 AND ps.goals_conceded=0),0)::int AS clean_sheets,
      (SELECT COUNT(*) FROM squad_players sp WHERE sp.player_id=p.id)::int AS selected,
      COALESCE((SELECT ROUND(AVG(x.pts)::numeric,1) FROM (
          SELECT SUM(ps.points) pts FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id
            JOIN gameweeks g ON g.id=f.gameweek_id
           WHERE ps.player_id=p.id AND g.deadline <= NOW()
           GROUP BY g.number ORDER BY g.number DESC LIMIT 3) x),0) AS form
    FROM players p ORDER BY p.price DESC, p.name`)).rows;
  players.forEach((p) => { p.selected_by = entryCount ? round1((p.selected / entryCount) * 100) : 0; });
  const gwStats = (await query(`
    SELECT gameweek_id, ROUND(AVG(points))::int avg, MAX(points)::int highest, COUNT(*)::int teams
      FROM gw_entries GROUP BY gameweek_id`)).rows;
  const byGw = Object.fromEntries(gwStats.map((s) => [s.gameweek_id, s]));
  const gameweeks = st.all.map((g) => ({ ...g, ...(byGw[g.id] || { avg: null, highest: null, teams: 0 }) }));
  res.json({
    rules: RULES,
    clubs,
    players,
    gameweeks,
    current: st.current ? st.current.number : null,
    next: st.next ? st.next.number : null,
    totalTeams: entryCount,
    seasonGameweeks: RULES.seasonGameweeks,
    seasonComplete: st.all.length > 0 && st.all.filter((g) => g.number <= RULES.seasonGameweeks).every((g) => g.is_finished),
    serverTime: new Date().toISOString(),
  });
}));

/* ---------- My team ---------- */
r.get('/my-team', requireUser, wrap(async (req, res) => {
  const data = await tx(async (db) => {
    const entry = (await db.query('SELECT * FROM entries WHERE user_id=$1', [req.user.id])).rows[0];
    if (!entry) return { entry: null };
    const { next, current } = await G.gameweekState(db);
    let picks = [];
    let ge = null;
    if (next) {
      entry.free_transfers = await G.syncFreeTransfers(db, req.user.id, next.number);
      if (current && current.number >= entry.first_gw) await G.ensurePicks(db, req.user.id, current);
      await G.ensurePicks(db, req.user.id, next);
      picks = (await db.query('SELECT player_id, slot, is_captain, is_vice FROM picks WHERE user_id=$1 AND gameweek_id=$2 ORDER BY slot',
        [req.user.id, next.id])).rows;
      ge = (await db.query('SELECT * FROM gw_entries WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id])).rows[0] || null;
    }
    const squad = (await db.query(
      `SELECT sp.player_id, sp.purchase_price, p.price FROM squad_players sp JOIN players p ON p.id=sp.player_id WHERE sp.user_id=$1`,
      [req.user.id])).rows.map((s) => ({ ...s, selling_price: sellingPrice(s.purchase_price, s.price) }));
    const value = round1(squad.reduce((t, s) => t + s.selling_price, 0));
    const rank = (await db.query('SELECT COUNT(*)::int + 1 AS r FROM entries WHERE total_points > $1', [entry.total_points])).rows[0].r;
    const chipHistory = (await db.query(`SELECT g.number AS gw, ge.chip FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
       WHERE ge.user_id=$1 AND ge.chip IS NOT NULL ORDER BY g.number`, [req.user.id])).rows;
    return {
      chipHistory,
      entry: { ...entry, overall_rank: rank, team_value: value, unlimited_transfers: next ? next.number === entry.first_gw : false },
      squad, picks,
      next: next ? { number: next.number, deadline: next.deadline } : null,
      gw: ge ? { transfers_made: ge.transfers_made, transfer_cost: ge.transfer_cost, chip: ge.chip } : { transfers_made: 0, transfer_cost: 0, chip: null },
    };
  });
  res.json(data);
}));

r.post('/my-team', requireUser, wrap(async (req, res) => {
  const { team_name, player_ids } = req.body || {};
  if (!team_name || !team_name.trim()) throw new RuleError('Give your team a name.');
  if (team_name.trim().length > 30) throw new RuleError('Team name must be 30 characters or fewer.');
  await tx(async (db) => {
    const next = await G.requireNextGw(db);
    const exists = await db.query('SELECT 1 FROM entries WHERE user_id=$1', [req.user.id]);
    if (exists.rowCount) throw new RuleError('You already have a team.');
    const players = (await db.query('SELECT id, position, club_id, price FROM players WHERE id = ANY($1)', [player_ids || []])).rows;
    if (players.length !== (player_ids || []).length) throw new RuleError('Some players were not found.');
    const cost = validateSquad(players);
    await db.query(
      `INSERT INTO entries (user_id, team_name, bank, free_transfers, ft_gw, first_gw) VALUES ($1,$2,$3,0,$4,$4)`,
      [req.user.id, team_name.trim(), round1(RULES.budget - cost), next.number]);
    for (const p of players) {
      await db.query('INSERT INTO squad_players (user_id, player_id, purchase_price) VALUES ($1,$2,$3)', [req.user.id, p.id, p.price]);
    }
    await G.writeLineup(db, req.user.id, next.id, G.defaultLineup(players));
  });
  res.json({ ok: true });
}));

r.put('/my-team/name', requireUser, wrap(async (req, res) => {
  const name = (req.body.team_name || '').trim();
  if (!name || name.length > 30) throw new RuleError('Team name must be 1–30 characters.');
  await query('UPDATE entries SET team_name=$1 WHERE user_id=$2', [name, req.user.id]);
  res.json({ ok: true });
}));

r.post('/my-team/lineup', requireUser, wrap(async (req, res) => {
  res.json(await G.saveLineup(req.user.id, req.body || {}));
}));

/* ---------- Transfers ---------- */
r.post('/my-team/transfers', requireUser, wrap(async (req, res) => {
  const out = (req.body.out || []).map(Number);
  const inn = (req.body.in || []).map(Number);
  if (!out.length || out.length !== inn.length) throw new RuleError('Pick the same number of players in and out.');
  const result = await tx(async (db) => {
    const next = await G.requireNextGw(db);
    const entry = (await db.query('SELECT * FROM entries WHERE user_id=$1 FOR UPDATE', [req.user.id])).rows[0];
    if (!entry) throw new RuleError('Create your team first.');
    let ft = await G.syncFreeTransfers(db, req.user.id, next.number);
    const { current } = await G.gameweekState(db);
    if (current && current.number >= entry.first_gw) await G.ensurePicks(db, req.user.id, current);
    await G.ensurePicks(db, req.user.id, next);

    const squad = (await db.query(
      `SELECT sp.player_id, sp.purchase_price, p.id, p.position, p.club_id, p.price
         FROM squad_players sp JOIN players p ON p.id=sp.player_id WHERE sp.user_id=$1`, [req.user.id])).rows;
    const squadIds = new Set(squad.map((s) => s.id));
    if (!out.every((id) => squadIds.has(id))) throw new RuleError('You can only transfer out players in your squad.');
    if (inn.some((id) => squadIds.has(id) && !out.includes(id))) throw new RuleError('That player is already in your squad.');
    const incoming = (await db.query('SELECT id, position, club_id, price, status FROM players WHERE id = ANY($1)', [inn])).rows;
    if (incoming.length !== inn.length) throw new RuleError('Some players were not found.');

    const outRows = squad.filter((s) => out.includes(s.id));
    const sellTotal = outRows.reduce((t, s) => t + sellingPrice(s.purchase_price, s.price), 0);
    const buyTotal = incoming.reduce((t, p) => t + Number(p.price), 0);
    const newBank = round1(Number(entry.bank) + sellTotal - buyTotal);
    if (newBank < 0) throw new RuleError(`Not enough money: you'd be K${Math.abs(newBank).toFixed(1)}m short.`);
    const newSquad = squad.filter((s) => !out.includes(s.id)).concat(incoming);
    validateSquad(newSquad, Infinity);

    // Cost of these transfers
    const ge = (await db.query('SELECT * FROM gw_entries WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id])).rows[0];
    const free = next.number === entry.first_gw || (ge && ge.chip === 'wildcard');
    let cost = 0;
    if (!free) for (let i = 0; i < out.length; i++) { if (ft > 0) ft--; else cost += RULES.transferCost; }

    // Swap players in the squad and the line-up (incoming player takes the outgoing player's slot)
    const picks = (await db.query('SELECT * FROM picks WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id])).rows;
    const pool = [...incoming];
    for (const o of outRows) {
      const idx = pool.findIndex((p) => p.position === o.position);
      const p = pool.splice(idx, 1)[0];
      await db.query('DELETE FROM squad_players WHERE user_id=$1 AND player_id=$2', [req.user.id, o.id]);
      await db.query('INSERT INTO squad_players (user_id, player_id, purchase_price) VALUES ($1,$2,$3)', [req.user.id, p.id, p.price]);
      const pk = picks.find((x) => x.player_id === o.id);
      if (pk) await db.query('UPDATE picks SET player_id=$1 WHERE user_id=$2 AND gameweek_id=$3 AND player_id=$4', [p.id, req.user.id, next.id, o.id]);
      await db.query(
        'INSERT INTO transfers (user_id, gameweek_id, player_in, player_out, price_in, price_out) VALUES ($1,$2,$3,$4,$5,$6)',
        [req.user.id, next.id, p.id, o.id, p.price, sellingPrice(o.purchase_price, o.price)]);
    }
    await db.query('UPDATE entries SET bank=$1, free_transfers=$2 WHERE user_id=$3', [newBank, ft, req.user.id]);
    await db.query(
      `INSERT INTO gw_entries (user_id, gameweek_id, transfers_made, transfer_cost) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, gameweek_id) DO UPDATE
         SET transfers_made = gw_entries.transfers_made + EXCLUDED.transfers_made,
             transfer_cost  = gw_entries.transfer_cost + EXCLUDED.transfer_cost`,
      [req.user.id, next.id, out.length, cost]);
    return { ok: true, cost, bank: newBank, free_transfers: ft };
  });
  res.json(result);
}));

r.get('/my-team/transfers', requireUser, wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT t.*, g.number AS gw, pi.name AS in_name, po.name AS out_name
       FROM transfers t JOIN gameweeks g ON g.id=t.gameweek_id
       JOIN players pi ON pi.id=t.player_in JOIN players po ON po.id=t.player_out
      WHERE t.user_id=$1 ORDER BY t.created_at DESC`, [req.user.id]);
  res.json(rows);
}));

/* ---------- Chips ---------- */
const CHIP_FLAG = { wildcard: 'wildcard_used', bench_boost: 'bench_boost_used', triple_captain: 'triple_captain_used' };

r.post('/my-team/chip', requireUser, wrap(async (req, res) => {
  const { chip, action } = req.body || {};
  if (!CHIP_FLAG[chip]) throw new RuleError('Unknown chip.');
  await tx(async (db) => {
    const next = await G.requireNextGw(db);
    const entry = (await db.query('SELECT * FROM entries WHERE user_id=$1 FOR UPDATE', [req.user.id])).rows[0];
    if (!entry) throw new RuleError('Create your team first.');
    await db.query('INSERT INTO gw_entries (user_id, gameweek_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, next.id]);
    const ge = (await db.query('SELECT * FROM gw_entries WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id])).rows[0];
    if (action === 'cancel') {
      if (ge.chip !== chip) throw new RuleError('That chip is not active this gameweek.');
      if (chip === 'wildcard') throw new RuleError('A wildcard cannot be cancelled once played.');
      await db.query('UPDATE gw_entries SET chip=NULL WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id]);
      await db.query(`UPDATE entries SET ${CHIP_FLAG[chip]}=FALSE WHERE user_id=$1`, [req.user.id]);
      return;
    }
    if (entry[CHIP_FLAG[chip]]) throw new RuleError('You have already used this chip this season.');
    if (ge.chip) throw new RuleError('Only one chip can be played per gameweek.');
    if (chip === 'wildcard' && next.number === entry.first_gw) throw new RuleError('Transfers are already unlimited before your first deadline.');
    await db.query('UPDATE gw_entries SET chip=$1 WHERE user_id=$2 AND gameweek_id=$3', [chip, req.user.id, next.id]);
    if (chip === 'wildcard') await db.query('UPDATE gw_entries SET transfer_cost=0 WHERE user_id=$1 AND gameweek_id=$2', [req.user.id, next.id]);
    await db.query(`UPDATE entries SET ${CHIP_FLAG[chip]}=TRUE WHERE user_id=$1`, [req.user.id]);
  });
  res.json({ ok: true });
}));

/* ---------- Points & history ---------- */
r.get('/entry/:userId', requireUser, wrap(async (req, res) => {
  const uid = Number(req.params.userId);
  const entry = (await query(
    `SELECT e.user_id, e.team_name, e.total_points, e.first_gw, e.bank, u.name AS manager
       FROM entries e JOIN users u ON u.id=e.user_id WHERE e.user_id=$1`, [uid])).rows[0];
  if (!entry) return res.status(404).json({ error: 'Team not found.' });
  entry.overall_rank = (await query('SELECT COUNT(*)::int + 1 r FROM entries WHERE total_points > $1', [entry.total_points])).rows[0].r;
  const history = (await query(
    `SELECT g.number, g.name, ge.points, ge.bench_points, ge.rank, ge.transfers_made, ge.transfer_cost, ge.chip
       FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
      WHERE ge.user_id=$1 AND g.deadline <= NOW() ORDER BY g.number`, [uid])).rows;
  let running = 0;
  history.forEach((h) => { running += h.points; h.total = running; });
  if (uid !== req.user.id) delete entry.bank;
  res.json({ entry, history });
}));

r.get('/points/:userId/:gw', requireUser, wrap(async (req, res) => {
  const uid = Number(req.params.userId);
  const gw = (await query('SELECT * FROM gameweeks WHERE number=$1', [Number(req.params.gw)])).rows[0];
  if (!gw) return res.status(404).json({ error: 'Gameweek not found.' });
  const started = new Date(gw.deadline) <= new Date();
  if (!started && uid !== req.user.id) return res.status(403).json({ error: 'Teams are hidden until the deadline.' });
  const result = await tx(async (db) => {
    const entry = (await db.query('SELECT first_gw FROM entries WHERE user_id=$1', [uid])).rows[0];
    if (!entry || entry.first_gw > gw.number) return null;
    await G.ensurePicks(db, uid, gw);
    return G.teamGameweek(db, uid, gw);
  });
  if (!result) return res.status(404).json({ error: 'No team for this gameweek.' });
  const fixtures = (await query('SELECT * FROM fixtures WHERE gameweek_id=$1', [gw.id])).rows;
  res.json({ gameweek: gw, ...result, fixtures });
}));

/* ---------- Fixtures & players ---------- */
r.get('/fixtures', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT f.*, g.number AS gw FROM fixtures f JOIN gameweeks g ON g.id=f.gameweek_id ORDER BY f.kickoff, f.id`);
  rows.forEach((r) => { delete r.events; });
  res.json(rows);
}));

r.get('/fixtures/:id', wrap(async (req, res) => {
  const f = (await query('SELECT f.*, g.number AS gw FROM fixtures f JOIN gameweeks g ON g.id=f.gameweek_id WHERE f.id=$1', [req.params.id])).rows[0];
  if (!f) return res.status(404).json({ error: 'Fixture not found.' });
  const stats = (await query(
    `SELECT ps.*, p.name, p.position, p.club_id FROM player_stats ps JOIN players p ON p.id=ps.player_id
      WHERE ps.fixture_id=$1 ORDER BY ps.points DESC`, [f.id])).rows;
  res.json({ fixture: f, stats });
}));

r.get('/players/:id', wrap(async (req, res) => {
  const p = (await query('SELECT * FROM players WHERE id=$1', [req.params.id])).rows[0];
  if (!p) return res.status(404).json({ error: 'Player not found.' });
  const history = (await query(
    `SELECT ps.*, f.home_club_id, f.away_club_id, f.home_score, f.away_score, f.kickoff, g.number AS gw
       FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id JOIN gameweeks g ON g.id=f.gameweek_id
      WHERE ps.player_id=$1 ORDER BY g.number`, [p.id])).rows;
  const upcoming = (await query(
    `SELECT f.*, g.number AS gw FROM fixtures f JOIN gameweeks g ON g.id=f.gameweek_id
      WHERE (f.home_club_id=$1 OR f.away_club_id=$1) AND NOT f.finished ORDER BY f.kickoff`, [p.club_id])).rows;
  res.json({ player: p, history, upcoming });
}));

/* ---------- Season Wrapped ---------- */
r.get('/wrapped', wrap(async (req, res) => {
  const { all } = await G.gameweekState();
  const season = all.filter((g) => g.number <= RULES.seasonGameweeks);
  const complete = season.length > 0 && season.every((g) => g.is_finished);
  if (!complete && !(req.user && req.user.is_admin)) return res.status(403).json({ error: `Season Wrapped unlocks when Gameweek ${RULES.seasonGameweeks} is finished.` });

  // ---- League awards
  const top = async (sql) => (await query(sql)).rows;
  const agg = `SELECT p.id, p.name, p.position, c.name AS club, c.short_name, SUM(ps.points)::int pts, SUM(ps.goals)::int goals, SUM(ps.assists)::int assists,
      COUNT(*) FILTER (WHERE ps.minutes >= 60 AND ps.goals_conceded = 0)::int cs, SUM(ps.saves)::int saves, SUM(ps.minutes)::int mins
    FROM player_stats ps JOIN players p ON p.id=ps.player_id JOIN clubs c ON c.id=p.club_id GROUP BY p.id, c.name, c.short_name`;
  const fx = (await query('SELECT * FROM fixtures WHERE finished')).rows;
  const clubs = (await query('SELECT id, name, short_name, color FROM clubs')).rows;
  const table = Object.fromEntries(clubs.map((c) => [c.id, { ...c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const f of fx) {
    const h = table[f.home_club_id], a = table[f.away_club_id]; if (!h || !a) continue;
    h.p++; a.p++; h.gf += f.home_score; h.ga += f.away_score; a.gf += f.away_score; a.ga += f.home_score;
    if (f.home_score > f.away_score) { h.w++; a.l++; h.pts += 3; } else if (f.home_score < f.away_score) { a.w++; h.l++; a.pts += 3; } else { h.d++; a.d++; h.pts++; a.pts++; }
  }
  const standings = Object.values(table).sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf);
  const awards = {
    champions: standings[0] || null,
    relegated: standings.slice(-3).reverse(),
    goldenBoot: (await top(`SELECT * FROM (${agg}) x ORDER BY goals DESC, assists DESC LIMIT 3`)),
    playmaker: (await top(`SELECT * FROM (${agg}) x ORDER BY assists DESC, goals DESC LIMIT 3`)),
    goldenGlove: (await top(`SELECT * FROM (${agg}) x WHERE position='GK' ORDER BY cs DESC, saves DESC LIMIT 3`)),
    playerOfSeason: (await top(`SELECT * FROM (${agg}) x ORDER BY pts DESC LIMIT 3`)),
    totalGoals: fx.reduce((t, f) => t + f.home_score + f.away_score, 0), matches: fx.length,
    managers: (await top(`SELECT e.user_id, e.team_name, u.name AS manager, e.total_points FROM entries e JOIN users u ON u.id=e.user_id ORDER BY e.total_points DESC LIMIT 3`)),
    teamCount: (await query('SELECT COUNT(*)::int n FROM entries')).rows[0].n,
    mostCaptained: (await top(`SELECT p.id, p.name, COUNT(*)::int n FROM picks pk JOIN players p ON p.id=pk.player_id WHERE pk.is_captain GROUP BY p.id ORDER BY n DESC LIMIT 1`))[0] || null,
    mostTransferredIn: (await top(`SELECT p.id, p.name, COUNT(*)::int n FROM transfers t JOIN players p ON p.id=t.player_in GROUP BY p.id ORDER BY n DESC LIMIT 1`))[0] || null,
    biggestRiser: (await top(`SELECT p.id, p.name, MIN(pc.old_price) AS start_price, p.price, (p.price - MIN(pc.old_price)) AS rise FROM price_changes pc JOIN players p ON p.id=pc.player_id GROUP BY p.id ORDER BY rise DESC LIMIT 1`))[0] || null,
  };
  // Team of the season: best XI by points (1 GK, 3+ DEF, 2+ MID, 1+ FWD)
  const allP = await top(`SELECT * FROM (${agg}) x ORDER BY pts DESC`);
  const by = (pos) => allP.filter((p) => p.position === pos);
  const xi = [...by('GK').slice(0, 1), ...by('DEF').slice(0, 3), ...by('MID').slice(0, 2), ...by('FWD').slice(0, 1)];
  const lim = { DEF: 5, MID: 5, FWD: 3 };
  for (const p of allP) { if (xi.length >= 11) break; if (p.position !== 'GK' && !xi.includes(p) && xi.filter((x) => x.position === p.position).length < lim[p.position]) xi.push(p); }
  awards.teamOfSeason = xi;

  // ---- The manager's own season
  let me = null;
  const entry = req.user && (await query('SELECT * FROM entries WHERE user_id=$1', [req.user.id])).rows[0];
  if (entry) {
    const hist = (await query(`SELECT g.number, ge.points, ge.rank, ge.bench_points, ge.chip, ge.transfer_cost FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
      WHERE ge.user_id=$1 AND g.deadline <= NOW() ORDER BY g.number`, [req.user.id])).rows;
    const rank = (await query('SELECT COUNT(*)::int + 1 r FROM entries WHERE total_points > $1', [entry.total_points])).rows[0].r;
    const contrib = {}; let capPts = 0; let bestCap = null;
    for (const g of season) {
      if (g.number < entry.first_gw) continue;
      const t = await G.teamGameweek({ query }, req.user.id, g);
      if (!t) continue;
      for (const pk of t.picks) {
        if (pk.multiplier > 0) contrib[pk.player_id] = { name: pk.name, club: pk.club, position: pk.position, pts: (contrib[pk.player_id]?.pts || 0) + pk.points * pk.multiplier };
        if (pk.multiplier > 1) { capPts += pk.points * pk.multiplier; if (!bestCap || pk.points * pk.multiplier > bestCap.pts) bestCap = { name: pk.name, gw: g.number, pts: pk.points * pk.multiplier }; }
      }
    }
    const mvp = Object.entries(contrib).map(([id, v]) => ({ id: Number(id), ...v })).sort((a, b) => b.pts - a.pts);
    const played = hist.filter((h) => h.number >= entry.first_gw);
    const best = played.slice().sort((a, b) => b.points - a.points)[0] || null;
    const worst = played.slice().sort((a, b) => a.points - b.points)[0] || null;
    const transfers = (await query('SELECT COUNT(*)::int n FROM transfers WHERE user_id=$1', [req.user.id])).rows[0].n;
    const leagues = (await query(`SELECT l.id, l.name, l.start_gw FROM leagues l JOIN league_members m ON m.league_id=l.id WHERE m.user_id=$1`, [req.user.id])).rows;
    for (const l of leagues) {
      const rows = (await query(`SELECT m.user_id, COALESCE(SUM(ge.points),0)::int t FROM league_members m
        LEFT JOIN gw_entries ge ON ge.user_id=m.user_id LEFT JOIN gameweeks g ON g.id=ge.gameweek_id AND g.number >= $2
        WHERE m.league_id=$1 GROUP BY m.user_id ORDER BY t DESC`, [l.id, l.start_gw])).rows;
      l.rank = rows.findIndex((x) => x.user_id === req.user.id) + 1; l.size = rows.length;
    }
    me = {
      team: entry.team_name, manager: req.user.name, total: entry.total_points, rank, teams: awards.teamCount,
      gameweeks: played.length, average: played.length ? Math.round(entry.total_points / played.length) : 0,
      best, worst, gwWins: played.filter((h) => h.rank === 1).length,
      bench: played.reduce((t, h) => t + h.bench_points, 0), hits: played.reduce((t, h) => t + h.transfer_cost, 0), transfers,
      chips: played.filter((h) => h.chip).map((h) => ({ chip: h.chip, gw: h.number, points: h.points })),
      mvp: mvp.slice(0, 3), captainPoints: capPts, bestCaptain: bestCap, leagues,
      history: played.map((h) => ({ gw: h.number, points: h.points })),
    };
  }
  res.json({ complete, gameweeks: RULES.seasonGameweeks, awards, me });
}));

/* ---------- Price changes ---------- */
r.get('/prices', wrap(async (req, res) => {
  const { rows } = await query(`SELECT pc.player_id AS id, pc.old_price, pc.new_price, pc.form, g.number AS gw, pc.created_at
    FROM price_changes pc JOIN gameweeks g ON g.id=pc.gameweek_id ORDER BY g.number DESC, pc.new_price - pc.old_price DESC`);
  res.json(rows);
}));

/* ---------- News ---------- */
r.get('/news', wrap(async (req, res) => {
  const { rows } = await query(`SELECT n.id, n.title, n.body, n.image_url, n.video_url, n.category, n.created_at, u.name AS author
    FROM news n LEFT JOIN users u ON u.id=n.author_id ORDER BY n.created_at DESC LIMIT 50`);
  res.json(rows);
}));

/* ---------- Stats centre ---------- */
r.get('/stats', wrap(async (req, res) => {
  const players = (await query(`
    SELECT ps.player_id AS id,
      COUNT(*) FILTER (WHERE ps.minutes > 0)::int AS apps,
      SUM(ps.minutes)::int AS minutes, SUM(ps.goals)::int AS goals, SUM(ps.assists)::int AS assists,
      COUNT(*) FILTER (WHERE ps.minutes >= 60 AND ps.goals_conceded = 0)::int AS clean_sheets,
      SUM(ps.goals_conceded)::int AS goals_conceded, SUM(ps.saves)::int AS saves,
      SUM(ps.pens_saved)::int AS pens_saved, SUM(ps.pens_missed)::int AS pens_missed,
      SUM(ps.yellow)::int AS yellow, SUM(ps.red)::int AS red, SUM(ps.own_goals)::int AS own_goals,
      SUM(ps.bonus)::int AS bonus, SUM(ps.points)::int AS points
    FROM player_stats ps GROUP BY ps.player_id`)).rows;
  const gwPlayers = (await query(`
    SELECT g.number AS gw, ps.player_id AS id, SUM(ps.points)::int AS points
      FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id JOIN gameweeks g ON g.id=f.gameweek_id
     GROUP BY g.number, ps.player_id`)).rows;
  const captains = (await query(`
    SELECT g.number AS gw, pk.player_id AS id, COUNT(*)::int AS n
      FROM picks pk JOIN gameweeks g ON g.id=pk.gameweek_id
     WHERE pk.is_captain AND g.deadline <= NOW() GROUP BY g.number, pk.player_id`)).rows;
  const chips = (await query(`
    SELECT g.number AS gw, ge.chip, COUNT(*)::int AS n FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
     WHERE ge.chip IS NOT NULL AND g.deadline <= NOW() GROUP BY g.number, ge.chip`)).rows;
  const transfers = (await query(`
    SELECT g.number AS gw, COUNT(*)::int AS n FROM transfers t JOIN gameweeks g ON g.id=t.gameweek_id GROUP BY g.number`)).rows;
  const next = (await query('SELECT id FROM gameweeks WHERE deadline > NOW() ORDER BY number LIMIT 1')).rows[0];
  let moves = { in: [], out: [] };
  if (next) {
    moves.in = (await query('SELECT player_in AS id, COUNT(*)::int n FROM transfers WHERE gameweek_id=$1 GROUP BY 1 ORDER BY 2 DESC LIMIT 10', [next.id])).rows;
    moves.out = (await query('SELECT player_out AS id, COUNT(*)::int n FROM transfers WHERE gameweek_id=$1 GROUP BY 1 ORDER BY 2 DESC LIMIT 10', [next.id])).rows;
  }
  const managers = (await query(`SELECT COUNT(*)::int AS teams, ROUND(AVG(total_points))::int AS avg_total, MAX(total_points)::int AS top_total,
      (SELECT ROUND(AVG(v),1) FROM (SELECT SUM(p.price) + MAX(e2.bank) v FROM squad_players sp JOIN players p ON p.id=sp.player_id
         JOIN entries e2 ON e2.user_id=sp.user_id GROUP BY sp.user_id) x) AS avg_value
    FROM entries`)).rows[0];
  const myHistory = req.user ? (await query(`
    SELECT g.number AS gw, ge.points FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
     WHERE ge.user_id=$1 AND g.deadline <= NOW() ORDER BY g.number`, [req.user.id])).rows : [];
  const gwWinners = (await query(`
    SELECT g.number AS gw, ge.points, ge.user_id, e.team_name, u.name AS manager
      FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id JOIN entries e ON e.user_id=ge.user_id JOIN users u ON u.id=ge.user_id
     WHERE ge.rank = 1 AND g.deadline <= NOW() ORDER BY g.number, e.created_at`)).rows;
  res.json({ players, gwPlayers, captains, chips, transfers, moves, managers, myHistory, gwWinners });
}));

/* ---------- Leagues ---------- */
async function standings(leagueId, startGw, page = 1) {
  const limit = 50;
  const offset = (page - 1) * limit;
  const filter = leagueId ? 'JOIN league_members lm ON lm.user_id=e.user_id AND lm.league_id=$3' : '';
  const params = [startGw, limit];
  if (leagueId) params.push(leagueId);
  const { rows } = await query(`
    WITH cur AS (SELECT id FROM gameweeks WHERE deadline <= NOW() ORDER BY number DESC LIMIT 1)
    SELECT e.user_id, e.team_name, u.name AS manager,
      COALESCE((SELECT SUM(ge.points) FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
                 WHERE ge.user_id=e.user_id AND g.number >= $1 AND g.deadline <= NOW()),0)::int AS total,
      COALESCE((SELECT ge.points FROM gw_entries ge WHERE ge.user_id=e.user_id AND ge.gameweek_id=(SELECT id FROM cur)),0)::int AS gw_points
    FROM entries e JOIN users u ON u.id=e.user_id ${filter}
    ORDER BY total DESC, gw_points DESC, e.created_at
    LIMIT $2 OFFSET ${offset}`, params);
  rows.forEach((r, i) => { r.rank = offset + i + 1; });
  return rows;
}

r.get('/leagues', requireUser, wrap(async (req, res) => {
  const mine = (await query(
    `SELECT l.*, (SELECT COUNT(*)::int FROM league_members m WHERE m.league_id=l.id) members
       FROM leagues l JOIN league_members lm ON lm.league_id=l.id WHERE lm.user_id=$1 ORDER BY l.created_at`, [req.user.id])).rows;
  for (const l of mine) {
    const all = await standings(l.id, l.start_gw, 1);
    const me = all.find((x) => x.user_id === req.user.id);
    l.my_rank = me ? me.rank : null;
    if (l.owner_id !== req.user.id) delete l.code;
  }
  res.json(mine);
}));

r.post('/leagues', requireUser, wrap(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name || name.length > 40) throw new RuleError('League name must be 1–40 characters.');
  const st = await G.gameweekState();
  const start = Number(req.body.start_gw) || (st.next ? st.next.number : 1);
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const l = (await query('INSERT INTO leagues (name, code, owner_id, start_gw) VALUES ($1,$2,$3,$4) RETURNING *',
    [name, code, req.user.id, start])).rows[0];
  await query('INSERT INTO league_members (league_id, user_id) VALUES ($1,$2)', [l.id, req.user.id]);
  res.json(l);
}));

r.post('/leagues/join', requireUser, wrap(async (req, res) => {
  const code = (req.body.code || '').trim().toUpperCase();
  const l = (await query('SELECT * FROM leagues WHERE code=$1', [code])).rows[0];
  if (!l) throw new RuleError('No league has that code.');
  const hasTeam = await query('SELECT 1 FROM entries WHERE user_id=$1', [req.user.id]);
  if (!hasTeam.rowCount) throw new RuleError('Create your team before joining a league.');
  await query('INSERT INTO league_members (league_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [l.id, req.user.id]);
  res.json({ ok: true, league: { id: l.id, name: l.name } });
}));

r.get('/leagues/overall', wrap(async (req, res) => {
  res.json({ league: { id: 'overall', name: 'Overall', start_gw: 1 }, standings: await standings(null, 1, Number(req.query.page) || 1) });
}));

r.get('/leagues/:id', requireUser, wrap(async (req, res) => {
  const l = (await query('SELECT * FROM leagues WHERE id=$1', [Number(req.params.id)])).rows[0];
  if (!l) return res.status(404).json({ error: 'League not found.' });
  const member = await query('SELECT 1 FROM league_members WHERE league_id=$1 AND user_id=$2', [l.id, req.user.id]);
  if (!member.rowCount && !req.user.is_admin) return res.status(403).json({ error: 'Join this league to see it.' });
  if (l.owner_id !== req.user.id) delete l.code;
  res.json({ league: l, standings: await standings(l.id, l.start_gw, Number(req.query.page) || 1) });
}));

r.post('/leagues/:id/leave', requireUser, wrap(async (req, res) => {
  await query('DELETE FROM league_members WHERE league_id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
}));

r.delete('/leagues/:id', requireUser, wrap(async (req, res) => {
  const { rowCount } = await query('DELETE FROM leagues WHERE id=$1 AND owner_id=$2', [Number(req.params.id), req.user.id]);
  if (!rowCount) return res.status(403).json({ error: 'Only the league owner can delete it.' });
  res.json({ ok: true });
}));

r.delete('/leagues/:id/members/:userId', requireUser, wrap(async (req, res) => {
  const l = (await query('SELECT * FROM leagues WHERE id=$1', [Number(req.params.id)])).rows[0];
  if (!l || l.owner_id !== req.user.id) return res.status(403).json({ error: 'Only the league owner can remove teams.' });
  await query('DELETE FROM league_members WHERE league_id=$1 AND user_id=$2 AND user_id<>$3', [l.id, Number(req.params.userId), l.owner_id]);
  res.json({ ok: true });
}));

module.exports = r;
