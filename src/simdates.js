// Simulated season only: results that were simulated ahead of their dates are moved into the past, so they read as
// matches already played. All simulated results move back together by whole weeks, keeping their order, weekdays and
// kick-off times, until the latest one falls before today. Matches not yet played keep their dates.
// Does nothing once real matches from the results feed exist.
const { pool } = require('./db');

const WEEK = 7 * 864e5;

async function moveIntoPast() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('LOCK TABLE fixtures IN SHARE ROW EXCLUSIVE MODE');
    const real = (await db.query('SELECT EXISTS (SELECT 1 FROM fixtures WHERE ext_id IS NOT NULL) AS r')).rows[0].r;
    const last = (await db.query('SELECT MAX(kickoff) AS k FROM fixtures WHERE finished AND ext_id IS NULL')).rows[0].k;
    // Latest result on or before the day before yesterday
    const limit = Date.now() - 2 * 864e5;
    if (real || !last || +last <= limit) { await db.query('ROLLBACK'); return 0; }
    const weeks = Math.ceil((+last - limit) / WEEK);
    await db.query(`UPDATE fixtures SET kickoff = kickoff - make_interval(weeks => $1) WHERE finished AND ext_id IS NULL`, [weeks]);
    // A gameweek whose matches are all played: deadline 90 minutes before its first kick-off, as in the schedule
    await db.query(`UPDATE gameweeks g SET deadline = x.first - INTERVAL '90 minutes'
      FROM (SELECT gameweek_id, MIN(kickoff) AS first FROM fixtures GROUP BY gameweek_id HAVING BOOL_AND(finished)) x
      WHERE x.gameweek_id = g.id`);
    await db.query('COMMIT');
    console.log(`[simulated] moved simulated results back ${weeks} week(s)`);
    return weeks;
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
}
module.exports = { moveIntoPast };
