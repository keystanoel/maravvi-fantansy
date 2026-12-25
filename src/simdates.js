// Simulated season only: simulated results are dated in the past, with 3 days between a club's games.
// Played matches are laid out in gameweek order: each gameweek over 2 days, the next one starting 3 days later, with at
// least 3 days between a club's games (a new gameweek every 4 days). Every match keeps its kick-off time.
// When a newly simulated match is still dated today or later, the latest played day becomes yesterday; otherwise the
// latest played day stays where it is, so dates don't drift from one day to the next.
// Does nothing once real matches from the results feed exist. Matches not yet played keep their dates.
const { pool } = require('./db');

const DAY = 864e5, GAP = 3, CYCLE = 4; // at least 3 days between a club's games; a new gameweek every 4 days
const dayOf = (d) => Math.floor(+d / DAY);

async function moveIntoPast() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('LOCK TABLE fixtures IN SHARE ROW EXCLUSIVE MODE');
    const real = (await db.query('SELECT EXISTS (SELECT 1 FROM fixtures WHERE ext_id IS NOT NULL) AS r')).rows[0].r;
    const played = (await db.query(`SELECT f.id, f.kickoff, g.number AS gw, f.home_club_id AS h, f.away_club_id AS a FROM fixtures f JOIN gameweeks g ON g.id = f.gameweek_id
      WHERE f.finished AND f.ext_id IS NULL AND NOT f.manual ORDER BY g.number, f.id`)).rows; // fixed order, so laying out again gives the same dates
    if (real || !played.length) { await db.query('ROLLBACK'); return 0; }
    // Day offsets from the first played day. Each gameweek plays over 2 days and starts 4 days after the previous one,
    // so every club has 3 to 5 days between games. Matches fill the two days evenly; one that would come too soon
    // after a club's last game (a double gameweek) moves later.
    const gwOf = new Map(played.map((f) => [f.id, f.gw]));
    const last = {}, offset = new Map();
    let start = null, prevGw = null, count = [0, 0];
    for (const f of played) {
      if (gwOf.get(f.id) !== prevGw) { start = start === null ? 0 : start + CYCLE; prevGw = gwOf.get(f.id); count = [0, 0]; }
      const need = Math.max(start, ...[f.h, f.a].filter((c) => c in last).map((c) => last[c] + GAP));
      let d = need > start ? need : count[0] <= count[1] ? start : start + 1;
      if (d - start < 2) count[d - start]++;
      offset.set(f.id, d); last[f.h] = d; last[f.a] = d;
    }
    const maxOff = Math.max(...offset.values()), today = dayOf(Date.now());
    const anyNew = played.some((f) => dayOf(f.kickoff) >= today);
    const anchor = anyNew ? today - 1 : Math.max(...played.map((f) => dayOf(f.kickoff)));
    let moved = 0;
    for (const f of played) {
      const k = new Date(f.kickoff), timeOfDay = +k - dayOf(k) * DAY;
      const want = new Date((anchor - maxOff + offset.get(f.id)) * DAY + timeOfDay);
      if (+want !== +k) { await db.query('UPDATE fixtures SET kickoff = $1 WHERE id = $2', [want, f.id]); moved++; }
    }
    if (!moved) { await db.query('ROLLBACK'); return 0; }
    // A gameweek whose matches are all played: deadline 90 minutes before its first kick-off
    await db.query(`UPDATE gameweeks g SET deadline = x.first - INTERVAL '90 minutes'
      FROM (SELECT gameweek_id, MIN(kickoff) AS first FROM fixtures GROUP BY gameweek_id HAVING BOOL_AND(finished)) x WHERE x.gameweek_id = g.id`);
    await db.query('COMMIT');
    console.log(`[simulated] dated ${played.length} played match(es) in the past, ${GAP} days apart per club (${moved} moved)`);
    return moved;
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
}
module.exports = { moveIntoPast };
