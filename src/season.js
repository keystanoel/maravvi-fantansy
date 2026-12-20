// Season lifecycle: state, awards summary, archiving a closed season, starting a new one.
const { query, tx } = require('./db');
const { RULES } = require('./rules');

/** Awards and records for the season currently in the database. */
async function seasonAwards() {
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
  awards.table = standings;
  return awards;

}

/** none | upcoming (generated, not started) | running | closed */
async function seasonState() {
  const gws = (await query('SELECT number, deadline, is_finished FROM gameweeks WHERE number <= $1 ORDER BY number', [RULES.seasonGameweeks])).rows;
  const name = (await query("SELECT value FROM settings WHERE key='season_name'")).rows[0]?.value || null;
  if (!gws.length) return { status: 'none', name, gameweeks: 0, finished: 0 };
  const finished = gws.filter((g) => g.is_finished).length;
  const started = gws.some((g) => new Date(g.deadline) <= new Date());
  const closed = finished === gws.length && gws.length >= RULES.seasonGameweeks;
  return { status: closed ? 'closed' : started ? 'running' : 'upcoming', name, gameweeks: gws.length, finished,
    startedAt: gws[0].deadline, current: gws.filter((g) => new Date(g.deadline) <= new Date()).length };
}

/** Remove the current season's games and fantasy teams (accounts, leagues, clubs, players and news stay). */
async function clearCurrent(db) {
  await db.query('DELETE FROM gameweeks');          // fixtures, stats, picks, gw results, transfers, price changes cascade
  await db.query('DELETE FROM entries');            // squads cascade; managers pick a new team
  await db.query("UPDATE players SET status = CASE WHEN status='u' THEN 'u' ELSE 'a' END, news = CASE WHEN status='u' THEN news ELSE NULL END, return_gw=NULL, chance=NULL");
  await db.query("DELETE FROM settings WHERE key='season_name'");
}

/** Archive a closed season (summary + every manager's final position), then clear it. */
async function archiveCurrent() {
  const st = await seasonState();
  if (st.status !== 'closed') throw Object.assign(new Error('Only a closed season can be archived.'), { status: 400 });
  const awards = await seasonAwards();
  return tx(async (db) => {
    const name = st.name || `Season ${new Date(st.startedAt).getFullYear()}`;
    const s0 = (await db.query('INSERT INTO seasons (name, started_at, summary) VALUES ($1,$2,$3) RETURNING id', [name, st.startedAt, JSON.stringify(awards)])).rows[0];
    await db.query(`INSERT INTO season_results (season_id, user_id, team_name, manager, points, rank, history, best_gw, best_points)
      SELECT $1, e.user_id, e.team_name, u.name, e.total_points, RANK() OVER (ORDER BY e.total_points DESC),
        (SELECT json_agg(json_build_object('gw', g.number, 'points', ge.points, 'rank', ge.rank, 'chip', ge.chip, 'bench', ge.bench_points) ORDER BY g.number)
           FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id WHERE ge.user_id=e.user_id AND g.deadline <= NOW()),
        (SELECT g.number FROM gw_entries ge JOIN gameweeks g ON g.id=ge.gameweek_id WHERE ge.user_id=e.user_id ORDER BY ge.points DESC LIMIT 1),
        (SELECT MAX(ge.points) FROM gw_entries ge WHERE ge.user_id=e.user_id)
        FROM entries e JOIN users u ON u.id=e.user_id`, [s0.id]);
    await clearCurrent(db);
    return { id: s0.id, name };
  });
}

module.exports = { seasonAwards, seasonState, clearCurrent, archiveCurrent };
