// Simulated season only: simulated results are dated in the past, with 3 days between a club's games.
// Played matches are laid out in gameweek order: each match goes on the first day at least 3 days after both clubs'
// previous match (so a normal gameweek plays on one day, the next one 3 days later) and keeps its kick-off time.
// When a newly simulated match is still dated today or later, the latest played day becomes yesterday; otherwise the
// latest played day stays where it is, so dates don't drift from one day to the next.
// Does nothing once real matches from the results feed exist. Matches not yet played keep their dates.
const { pool } = require('./db');

const DAY = 864e5, GAP = 3;
const dayOf = (d) => Math.floor(+d / DAY);

async function moveIntoPast() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('LOCK TABLE fixtures IN SHARE ROW EXCLUSIVE MODE');
    const real = (await db.query('SELECT EXISTS (SELECT 1 FROM fixtures WHERE ext_id IS NOT NULL) AS r')).rows[0].r;
    const played = (await db.query(`SELECT f.id, f.kickoff, f.home_club_id AS h, f.away_club_id AS a FROM fixtures f JOIN gameweeks g ON g.id = f.gameweek_id
      WHERE f.finished AND f.ext_id IS NULL AND NOT f.manual ORDER BY g.number, f.kickoff, f.id`)).rows;
    if (real || !played.length) { await db.query('ROLLBACK'); return 0; }
    // Day offsets, counted forward from the first played day
    const last = {}, offset = new Map();
    for (const f of played) {
      const d = Math.max(0, ...[f.h, f.a].filter((c) => c in last).map((c) => last[c] + GAP));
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
