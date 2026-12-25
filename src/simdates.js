// Simulated season only: results that were simulated ahead of their dates are moved into the past, so they read as
// matches already played. Played gameweeks sit in consecutive weeks in gameweek order, the newest ending before today;
// each moves by whole weeks, so weekdays and kick-off times stay. Matches not yet played keep their dates.
// Does nothing once real matches from the results feed exist.
const { pool } = require('./db');

const WEEK = 7 * 864e5;

async function moveIntoPast() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('LOCK TABLE fixtures IN SHARE ROW EXCLUSIVE MODE');
    const real = (await db.query('SELECT EXISTS (SELECT 1 FROM fixtures WHERE ext_id IS NOT NULL) AS r')).rows[0].r;
    // Played gameweeks, newest first: each gets its own week, one week apart, the newest ending before today.
    // Every match in a gameweek moves by the same whole number of weeks, so weekdays and kick-off times stay.
    const gws = (await db.query(`SELECT g.id, g.number, MAX(f.kickoff) AS last FROM gameweeks g JOIN fixtures f ON f.gameweek_id = g.id
      WHERE f.ext_id IS NULL GROUP BY g.id HAVING BOOL_AND(f.finished) ORDER BY g.number DESC`)).rows;
    const limit = Date.now() - 2 * 864e5; // latest result on or before the day before yesterday
    if (real || !gws.length) { await db.query('ROLLBACK'); return 0; }
    let moved = 0;
    for (let i = 0; i < gws.length; i++) {
      const weeks = Math.ceil((+gws[i].last - (limit - i * WEEK)) / WEEK);
      if (!weeks) continue;
      await db.query('UPDATE fixtures SET kickoff = kickoff - make_interval(weeks => $1) WHERE gameweek_id = $2', [weeks, gws[i].id]);
      moved++;
    }
    if (!moved) { await db.query('ROLLBACK'); return 0; }
    // A gameweek whose matches are all played: deadline 90 minutes before its first kick-off, as in the schedule
    await db.query(`UPDATE gameweeks g SET deadline = x.first - INTERVAL '90 minutes'
      FROM (SELECT gameweek_id, MIN(kickoff) AS first FROM fixtures GROUP BY gameweek_id HAVING BOOL_AND(finished)) x
      WHERE x.gameweek_id = g.id`);
    await db.query('COMMIT');
    console.log(`[simulated] placed ${gws.length} played gameweek(s) in the weeks before today (${moved} moved)`);
    return moved;
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
}
module.exports = { moveIntoPast };
