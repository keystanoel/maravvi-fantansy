// Core game logic: gameweek state, picks, transfers, scoring
const { query, tx } = require('./db');
const { RULES, RuleError, validFormation } = require('./rules');

/* ---------------- Gameweeks ---------------- */

async function gameweekState(db = { query }) {
  const { rows } = await db.query('SELECT * FROM gameweeks ORDER BY number');
  const now = Date.now();
  const started = rows.filter((g) => new Date(g.deadline).getTime() <= now);
  const current = started.length ? started[started.length - 1] : null; // being played / last played
  const next = rows.find((g) => new Date(g.deadline).getTime() > now) || null; // open for changes
  return { all: rows, current, next };
}

async function requireNextGw(db) {
  const { next } = await gameweekState(db);
  if (!next) throw new RuleError('The season has ended — no more changes can be made.');
  return next;
}

/* ---------------- Scoring ---------------- */

function scoreStats(s, position) {
  const P = RULES.points;
  if (!s || !s.minutes) return { total: 0, breakdown: [] };
  const b = [];
  const add = (label, value, pts) => { if (pts) b.push({ label, value, points: pts }); };
  add('Minutes played', s.minutes, s.minutes >= 60 ? P.minutes60 : P.minutesUnder60);
  add('Goals scored', s.goals, s.goals * P.goal[position]);
  add('Assists', s.assists, s.assists * P.assist);
  if (s.minutes >= 60 && s.goals_conceded === 0) add('Clean sheet', 1, P.cleanSheet[position]);
  if (position === 'GK') add('Saves', s.saves, Math.floor(s.saves / P.savesPerPoint));
  add('Penalties saved', s.pens_saved, s.pens_saved * P.penSaved);
  add('Penalties missed', s.pens_missed, s.pens_missed * P.penMissed);
  if (position === 'GK' || position === 'DEF') add('Goals conceded', s.goals_conceded, -Math.floor(s.goals_conceded / P.concededPerMinus));
  add('Yellow cards', s.yellow, s.yellow * P.yellow);
  add('Red cards', s.red, s.red * P.red);
  add('Own goals', s.own_goals, s.own_goals * P.ownGoal);
  add('Bonus', s.bonus, s.bonus);
  return { total: b.reduce((t, x) => t + x.points, 0), breakdown: b };
}

/** Re-score every player_stats row of a gameweek. */
async function rescorePlayers(db, gwId) {
  const { rows } = await db.query(
    `SELECT ps.*, p.position FROM player_stats ps
       JOIN players p ON p.id = ps.player_id
       JOIN fixtures f ON f.id = ps.fixture_id
      WHERE f.gameweek_id = $1`, [gwId]);
  const changed = rows.map((r) => [r.id, scoreStats(r, r.position).total, r.points]).filter(([, t, old]) => t !== old);
  if (!changed.length) return;
  const vals = changed.map((_, i) => `($${i * 2 + 1}::int, $${i * 2 + 2}::int)`).join(',');
  await db.query(`UPDATE player_stats ps SET points = v.pts FROM (VALUES ${vals}) AS v(id, pts) WHERE ps.id = v.id`,
    changed.flatMap(([id, t]) => [id, t]));
}

/* ---------------- Picks ---------------- */

/** Make sure a user has picks stored for a gameweek, copying their latest earlier line-up. */
async function ensurePicks(db, userId, gw) {
  const have = await db.query('SELECT 1 FROM picks WHERE user_id=$1 AND gameweek_id=$2 LIMIT 1', [userId, gw.id]);
  if (have.rowCount) return;
  const prev = await db.query(
    `SELECT pk.* FROM picks pk JOIN gameweeks g ON g.id = pk.gameweek_id
      WHERE pk.user_id=$1 AND g.number < $2
        AND g.number = (SELECT MAX(g2.number) FROM picks p2 JOIN gameweeks g2 ON g2.id=p2.gameweek_id
                         WHERE p2.user_id=$1 AND g2.number < $2)`, [userId, gw.number]);
  if (prev.rowCount) {
    for (const p of prev.rows) {
      await db.query(
        'INSERT INTO picks (user_id, gameweek_id, player_id, slot, is_captain, is_vice) VALUES ($1,$2,$3,$4,$5,$6)',
        [userId, gw.id, p.player_id, p.slot, p.is_captain, p.is_vice]);
    }
    return;
  }
  // No earlier picks: build a default line-up from the squad
  const squad = await db.query(
    `SELECT p.id, p.position, p.price FROM squad_players sp JOIN players p ON p.id = sp.player_id
      WHERE sp.user_id=$1`, [userId]);
  if (squad.rowCount) await writeLineup(db, userId, gw.id, defaultLineup(squad.rows));
}

/** Pick a valid default XI: 1 GK, 4 DEF, 4 MID, 2 FWD (most expensive first). */
function defaultLineup(players) {
  const want = { GK: 1, DEF: 4, MID: 4, FWD: 2 };
  const sorted = [...players].sort((a, b) => b.price - a.price);
  const starters = [];
  const bench = [];
  for (const p of sorted) {
    if (want[p.position] > 0) { starters.push(p); want[p.position]--; } else bench.push(p);
  }
  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  starters.sort((a, b) => order[a.position] - order[b.position]);
  bench.sort((a, b) => (a.position === 'GK' ? -1 : b.position === 'GK' ? 1 : 0)); // bench GK first
  const ids = [...starters, ...bench].map((p) => p.id);
  return { ids, captain: starters.slice().sort((a, b) => b.price - a.price)[0].id, vice: starters.slice().sort((a, b) => b.price - a.price)[1].id };
}

async function writeLineup(db, userId, gwId, { ids, captain, vice }) {
  await db.query('DELETE FROM picks WHERE user_id=$1 AND gameweek_id=$2', [userId, gwId]);
  for (let i = 0; i < ids.length; i++) {
    await db.query(
      'INSERT INTO picks (user_id, gameweek_id, player_id, slot, is_captain, is_vice) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, gwId, ids[i], i + 1, ids[i] === captain, ids[i] === vice]);
  }
}

/** Validate and save a line-up: ids = 15 player ids, first 11 start, the rest bench in order. */
async function saveLineup(userId, { ids, captain, vice }) {
  return tx(async (db) => {
    const gw = await requireNextGw(db);
    const squad = await db.query(
      `SELECT p.id, p.position FROM squad_players sp JOIN players p ON p.id=sp.player_id WHERE sp.user_id=$1`, [userId]);
    const byId = Object.fromEntries(squad.rows.map((p) => [p.id, p]));
    if (!Array.isArray(ids) || ids.length !== 15 || new Set(ids).size !== 15 || !ids.every((id) => byId[id])) {
      throw new RuleError('The line-up must contain your 15 squad players.');
    }
    const starters = ids.slice(0, 11).map((id) => byId[id]);
    if (!validFormation(starters)) throw new RuleError('Invalid formation: 1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD.');
    if (byId[ids[11]].position !== 'GK') throw new RuleError('The first bench spot must be your substitute goalkeeper.');
    const startIds = ids.slice(0, 11);
    if (!startIds.includes(captain) || !startIds.includes(vice) || captain === vice) {
      throw new RuleError('Choose a captain and a different vice-captain from your starting XI.');
    }
    await writeLineup(db, userId, gw.id, { ids, captain, vice });
    return { ok: true };
  });
}

/* ---------------- Free transfers ---------------- */

/** Roll free transfers forward to the given gameweek number (one extra per gameweek, max 5). */
async function syncFreeTransfers(db, userId, gwNumber) {
  const { rows } = await db.query('SELECT free_transfers, ft_gw FROM entries WHERE user_id=$1 FOR UPDATE', [userId]);
  if (!rows.length) return null;
  let { free_transfers: ft, ft_gw: at } = rows[0];
  if (at >= gwNumber) return ft;
  while (at < gwNumber) { ft = Math.min(RULES.maxFreeTransfers, ft + 1); at++; }
  await db.query('UPDATE entries SET free_transfers=$1, ft_gw=$2 WHERE user_id=$3', [ft, at, userId]);
  return ft;
}

/* ---------------- Gameweek points for one team ---------------- */

/**
 * Work out a team's points for a gameweek with auto-subs and captaincy.
 * Returns the picks with per-player points and the totals; doesn't write anything.
 */
async function teamGameweek(db, userId, gw) {
  const picks = (await db.query(
    `SELECT pk.player_id, pk.slot, pk.is_captain, pk.is_vice, p.name, p.position, p.club_id, c.short_name AS club
       FROM picks pk JOIN players p ON p.id=pk.player_id JOIN clubs c ON c.id=p.club_id
      WHERE pk.user_id=$1 AND pk.gameweek_id=$2 ORDER BY pk.slot`, [userId, gw.id])).rows;
  if (!picks.length) return null;

  const stats = (await db.query(
    `SELECT ps.* FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id
      WHERE f.gameweek_id=$1 AND ps.player_id = ANY($2)`, [gw.id, picks.map((p) => p.player_id)])).rows;
  const fixtures = (await db.query('SELECT * FROM fixtures WHERE gameweek_id=$1', [gw.id])).rows;
  const ge = (await db.query('SELECT * FROM gw_entries WHERE user_id=$1 AND gameweek_id=$2', [userId, gw.id])).rows[0];
  const chip = ge ? ge.chip : null;

  const statsBy = {};
  for (const s of stats) (statsBy[s.player_id] ||= []).push(s);
  const clubDone = (clubId) => {
    const fx = fixtures.filter((f) => f.home_club_id === clubId || f.away_club_id === clubId);
    return fx.every((f) => f.finished); // blank gameweek counts as done
  };

  for (const p of picks) {
    const list = statsBy[p.player_id] || [];
    p.minutes = list.reduce((t, s) => t + s.minutes, 0);
    p.points = list.reduce((t, s) => t + s.points, 0);
    p.done = clubDone(p.club_id);
    p.didNotPlay = p.done && p.minutes === 0;
    p.multiplier = p.slot <= 11 ? 1 : 0;
    p.autoSubIn = false; p.autoSubOut = false;
  }

  // Automatic substitutions (not with Bench Boost)
  if (chip !== 'bench_boost') {
    const starters = () => picks.filter((p) => p.multiplier > 0);
    for (const out of picks.filter((p) => p.slot <= 11 && p.didNotPlay)) {
      const bench = picks.filter((p) => p.slot > 11 && p.multiplier === 0 && !p.autoSubIn).sort((a, b) => a.slot - b.slot);
      for (const sub of bench) {
        if (sub.minutes === 0) continue;
        if ((out.position === 'GK') !== (sub.position === 'GK')) continue;
        const trial = starters().filter((p) => p !== out).concat(sub);
        if (!validFormation(trial)) continue;
        out.multiplier = 0; out.autoSubOut = true;
        sub.multiplier = 1; sub.autoSubIn = true;
        break;
      }
    }
  } else {
    picks.forEach((p) => { p.multiplier = 1; });
  }

  // Captaincy
  const capMult = chip === 'triple_captain' ? 3 : 2;
  const cap = picks.find((p) => p.is_captain);
  const vice = picks.find((p) => p.is_vice);
  if (cap && !(cap.didNotPlay) && cap.multiplier > 0) cap.multiplier = capMult;
  else if (vice && !vice.didNotPlay && vice.multiplier > 0 && cap && cap.didNotPlay) vice.multiplier = capMult;
  else if (cap && cap.multiplier > 0) cap.multiplier = capMult; // captain's match not finished yet

  const gross = picks.reduce((t, p) => t + p.points * p.multiplier, 0);
  const benchPoints = picks.filter((p) => p.multiplier === 0).reduce((t, p) => t + p.points, 0);
  const cost = ge ? ge.transfer_cost : 0;
  return { picks, chip, gross, transferCost: cost, points: gross - cost, benchPoints, transfersMade: ge ? ge.transfers_made : 0 };
}

/** Recalculate a gameweek for every team; finalize marks it finished. */
async function computeGameweek(gwId, { finalize = false } = {}) {
  return tx(async (db) => {
    const gw = (await db.query('SELECT * FROM gameweeks WHERE id=$1', [gwId])).rows[0];
    if (!gw) throw new RuleError('Gameweek not found.');
    await rescorePlayers(db, gw.id);
    const entries = (await db.query('SELECT user_id FROM entries WHERE first_gw <= $1', [gw.number])).rows;
    for (const { user_id } of entries) {
      await ensurePicks(db, user_id, gw);
      const r = await teamGameweek(db, user_id, gw);
      if (!r) continue;
      await db.query(
        `INSERT INTO gw_entries (user_id, gameweek_id, points, bench_points) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, gameweek_id) DO UPDATE SET points=EXCLUDED.points, bench_points=EXCLUDED.bench_points`,
        [user_id, gw.id, r.points, r.benchPoints]);
    }
    // Gameweek ranks
    await db.query(
      `UPDATE gw_entries ge SET rank = r.rk FROM (
         SELECT user_id, RANK() OVER (ORDER BY points DESC) rk FROM gw_entries WHERE gameweek_id=$1) r
       WHERE ge.gameweek_id=$1 AND ge.user_id=r.user_id`, [gw.id]);
    // Season totals
    await db.query(
      `UPDATE entries e SET total_points = COALESCE((
         SELECT SUM(ge.points) FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id
          WHERE ge.user_id=e.user_id AND g.deadline <= NOW()), 0)`);
    if (finalize) {
      await db.query('UPDATE gameweeks SET is_finished=TRUE WHERE id=$1', [gw.id]);
      await endOfGameweek(db, gw);
      // First time only: finalizing again after a correction doesn't email everyone twice
      if (!gw.is_finished) await require('./gwmail').queueGameweek(db, gw);
    }
    return { ok: true, teams: entries.length };
  });
}

/* ---------------- End of gameweek: prices & availability ---------------- */
const PRICE_MIN = 3.5, PRICE_MAX = 15.0;
/** Price move from average points over the last 3 gameweeks. */
function priceStep(form, played, price, apps = 3) {
  if (!played) return Number(price) > 4.5 ? -0.1 : 0; // not getting minutes: only pricier players drift down
  if (form >= 8) return 0.3;
  if (form >= 6) return 0.2;
  if (form >= 4.5) return 0.1;
  if (form >= 1.5 || apps < 2) return 0; // poor form only counts for regulars (2+ of the last 3 gameweeks)
  if (form >= 0.5) return -0.1;
  return -0.2;
}

/**
 * Runs once when a gameweek is finalized:
 *  1. prices move by each player's form over the last 3 gameweeks (once per gameweek)
 *  2. red cards this gameweek suspend the player for the next gameweek
 *  3. players whose expected return has come are available again
 */
async function endOfGameweek(db, gw) {
  const done = await db.query('SELECT 1 FROM price_changes WHERE gameweek_id=$1 LIMIT 1', [gw.id]);
  if (!done.rowCount) {
    const last3 = (await db.query(`SELECT id FROM gameweeks WHERE number <= $1 AND EXISTS (SELECT 1 FROM fixtures f WHERE f.gameweek_id=gameweeks.id AND f.finished)
      ORDER BY number DESC LIMIT 3`, [gw.number])).rows.map((r) => r.id);
    if (last3.length) {
      const perf = (await db.query(`SELECT p.id, p.price,
          COALESCE(SUM(ps.points), 0)::int AS pts, COALESCE(SUM(ps.minutes), 0)::int AS mins,
          COUNT(DISTINCT f.gameweek_id) FILTER (WHERE ps.minutes > 0)::int AS apps
        FROM players p LEFT JOIN player_stats ps ON ps.player_id = p.id
          AND ps.fixture_id IN (SELECT id FROM fixtures WHERE gameweek_id = ANY($1))
          LEFT JOIN fixtures f ON f.id = ps.fixture_id
        GROUP BY p.id`, [last3])).rows;
      const ch = [];
      for (const r of perf) {
        const form = r.pts / last3.length;
        const step = priceStep(form, r.mins > 0, r.price, r.apps);
        const next = Math.min(PRICE_MAX, Math.max(PRICE_MIN, Math.round((Number(r.price) + step) * 10) / 10));
        if (next !== Number(r.price)) ch.push([r.id, Number(r.price), next, Math.round(form * 10) / 10]);
      }
      if (ch.length) {
        const vals = ch.map((_, i) => `($${i * 4 + 1}::int, $${i * 4 + 2}::numeric, $${i * 4 + 3}::numeric, $${i * 4 + 4}::numeric)`).join(',');
        const params = ch.flat();
        await db.query(`UPDATE players p SET price = v.np FROM (VALUES ${vals}) AS v(id, op, np, form) WHERE p.id = v.id`, params);
        await db.query(`INSERT INTO price_changes (player_id, gameweek_id, old_price, new_price, form)
          SELECT v.id, ${Number(gw.id)}, v.op, v.np, v.form FROM (VALUES ${vals}) AS v(id, op, np, form) ON CONFLICT DO NOTHING`, params);
      }
    }
  }
  // Red cards: suspended for the next gameweek
  await db.query(`UPDATE players p SET status='s', return_gw=$2, chance=0, news='Suspended (red card in Gameweek ' || $3 || ')'
    WHERE p.id IN (SELECT ps.player_id FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id WHERE f.gameweek_id=$1 AND ps.red > 0)
      AND p.status <> 'u'`, [gw.id, gw.number + 2, gw.number]);
  // Back from injury / suspension
  await db.query(`UPDATE players SET status='a', news=NULL, reason=NULL, return_gw=NULL, chance=NULL
    WHERE status IN ('i','d','s','u') AND return_gw IS NOT NULL AND return_gw <= $1`, [gw.number + 1]);
  await db.query('UPDATE players SET bench_gw=NULL WHERE bench_gw IS NOT NULL AND bench_gw <= $1', [gw.number]);
}

/** Save a fixture's score and per-player stats (replaces existing stats). Returns the gameweek id. */
async function saveResult(db, fixtureId, b) {
    const f = (await db.query('SELECT * FROM fixtures WHERE id=$1 FOR UPDATE', [fixtureId])).rows[0];
    if (!f) throw new RuleError('Fixture not found.');
    const hs = b.home_score === '' || b.home_score == null ? null : Number(b.home_score);
    const as = b.away_score === '' || b.away_score == null ? null : Number(b.away_score);
    await db.query(`UPDATE fixtures SET home_score=$1, away_score=$2, started=$3, finished=$4,
        finished_at = CASE WHEN $4 THEN COALESCE(finished_at, NOW()) ELSE NULL END WHERE id=$5`,
      [hs, as, !!b.started || !!b.finished, !!b.finished, f.id]);
    const clubOf = Object.fromEntries((await db.query('SELECT id, club_id FROM players WHERE club_id IN ($1,$2)',
      [f.home_club_id, f.away_club_id])).rows.map((p) => [p.id, p.club_id]));
    await db.query('DELETE FROM player_stats WHERE fixture_id=$1', [f.id]);
    const int = (v) => Math.max(0, parseInt(v, 10) || 0);
    const rows = [];
    for (const s of b.stats || []) {
      const club = clubOf[s.player_id];
      if (!club) continue;
      const minutes = Math.min(130, int(s.minutes));
      const row = {
        goals: int(s.goals), assists: int(s.assists), saves: int(s.saves), pens_saved: int(s.pens_saved),
        pens_missed: int(s.pens_missed), yellow: Math.min(1, int(s.yellow)), red: Math.min(1, int(s.red)),
        own_goals: int(s.own_goals), bonus: Math.min(3, int(s.bonus)),
      };
      const anything = minutes || Object.values(row).some(Boolean);
      if (!anything) continue;
      const conceded = s.goals_conceded !== undefined && s.goals_conceded !== ''
        ? int(s.goals_conceded) : (minutes ? (club === f.home_club_id ? as : hs) || 0 : 0);
      rows.push([s.player_id, f.id, minutes, row.goals, row.assists, conceded, row.saves, row.pens_saved, row.pens_missed,
        row.yellow, row.red, row.own_goals, row.bonus]);
    }
    if (rows.length) {
      // One statement for the whole match
      const vals = rows.map((r, i) => `(${r.map((_, k) => `$${i * 13 + k + 1}`).join(',')})`).join(',');
      await db.query(`INSERT INTO player_stats (player_id, fixture_id, minutes, goals, assists, goals_conceded, saves, pens_saved,
           pens_missed, yellow, red, own_goals, bonus) VALUES ${vals}`, rows.flat());
    }
    return f.gameweek_id;
}


module.exports = {
  saveResult, endOfGameweek, priceStep,
  gameweekState, requireNextGw, scoreStats, rescorePlayers, ensurePicks, defaultLineup, writeLineup,
  saveLineup, syncFreeTransfers, teamGameweek, computeGameweek,
};
