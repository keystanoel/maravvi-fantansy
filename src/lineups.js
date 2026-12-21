// Line-ups for simulated matches (fixtures without a feed id). One hour before kick-off each club names its eleven:
// it starts from the club's last eleven, drops anyone injured, suspended, out or rested, and makes a few changes of its own,
// so line-ups differ from match to match and between clubs. Saved in fixtures.detail.lineups, the same place as
// real line-ups from the feed. The simulator then plays exactly these players. Maravvi Score shows them.
const { query } = require('./db');

const CONFIRM_MINUTES = 60;
// Formations by number of defenders, midfielders and forwards. The first choice for each club comes from its id.
const FORMS = ['4-4-2', '4-3-3', '3-5-2', '4-5-1', '5-3-2', '3-4-3'];
const counts = (f) => f.split('-').map(Number);
const preferred = (club) => FORMS[(club * 7) % FORMS.length];
function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The club's eleven in its most recent match before this one, if any. */
async function lastEleven(club, kickoff, fixtureId) {
  const f = (await query(`SELECT f.id, f.home_club_id, f.detail FROM fixtures f
    WHERE (f.home_club_id=$1 OR f.away_club_id=$1) AND f.kickoff < $2 AND f.id <> $3 AND (f.finished OR f.detail ? 'lineups')
    ORDER BY f.kickoff DESC LIMIT 1`, [club, kickoff, fixtureId])).rows[0];
  if (!f) return null;
  const l = ((f.detail && f.detail.lineups) || []).find((x) => x.side === (f.home_club_id === club ? 'home' : 'away'));
  if (l && l.xi.length && l.xi[0].id) return { ids: l.xi.map((p) => p.id), formation: l.formation };
  const ids = (await query(`SELECT s.player_id FROM player_stats s JOIN players p ON p.id=s.player_id
    WHERE s.fixture_id=$1 AND p.club_id=$2 AND s.minutes > 0 ORDER BY s.minutes DESC, p.price DESC LIMIT 11`, [f.id, club])).rows.map((r) => r.player_id);
  return ids.length ? { ids, formation: null } : null;
}

function pickEleven(squad, club, gw, prev, r) {
  const fit = squad.filter((p) => (p.status === 'a' && p.bench_gw !== gw) || (p.status === 'd' && r() * 100 < (p.chance ?? 50)));
  const byPos = (pos) => fit.filter((p) => p.position === pos);
  const can = (f) => { const [d, m, w] = counts(f); return byPos('GK').length >= 1 && byPos('DEF').length >= d && byPos('MID').length >= m && byPos('FWD').length >= w; };
  // Usually the same shape as last time; now and then the coach changes it
  let form = (prev && prev.formation) || preferred(club);
  if (r() < 0.15) form = r() < 0.5 ? preferred(club) : FORMS[Math.floor(r() * FORMS.length)];
  if (!can(form)) form = [preferred(club), ...FORMS].find(can) || '4-4-2';
  const [d, m, w] = counts(form), need = { GK: 1, DEF: d, MID: m, FWD: w };
  // Rotation: none, one, two or three changes from those still fit
  const changes = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3][Math.floor(r() * 10)];
  const kept = new Set((prev ? prev.ids : []).filter((id) => fit.some((p) => p.id === id)));
  const outfield = [...kept].filter((id) => fit.find((p) => p.id === id).position !== 'GK');
  const rested = new Set();
  for (let i = 0; i < changes && outfield.length; i++) { const id = outfield.splice(Math.floor(r() * outfield.length), 1)[0]; kept.delete(id); rested.add(id); }
  const xi = [];
  for (const pos of ['GK', 'DEF', 'MID', 'FWD']) {
    // Rested players start only if nobody else can play there
    const score = (p) => Number(p.price) + r() * 1.5 + (kept.has(p.id) ? 10 : 0) - (rested.has(p.id) ? 20 : 0);
    xi.push(...byPos(pos).map((p) => ({ p, k: score(p) })).sort((a, b) => b.k - a.k).slice(0, need[pos]).map((x) => x.p));
  }
  const rest = squad.filter((p) => !xi.includes(p) && (fit.includes(p) || (p.status === 'a' && p.bench_gw === gw))).sort((a, b) => Number(b.price) - Number(a.price));
  const gk = rest.find((p) => p.position === 'GK');
  const subs = [...(gk ? [gk] : []), ...rest.filter((p) => p !== gk)].slice(0, 9);
  let row = 0;
  const man = (p, i, list) => ({ id: p.id, name: p.name, pos: p.position[0], grid: `${row}:${i + 1}` });
  const rows = ['GK', 'DEF', 'MID', 'FWD'].map((pos) => { row++; return xi.filter((p) => p.position === pos).map(man); });
  return { formation: form, coach: null, xi: rows.flat(), subs: subs.map((p) => ({ id: p.id, name: p.name, pos: p.position[0], grid: null })) };
}

async function confirm(f) {
  const gw = (await query('SELECT number FROM gameweeks WHERE id=$1', [f.gameweek_id])).rows[0].number;
  const lineups = [];
  for (const [side, club] of [['home', f.home_club_id], ['away', f.away_club_id]]) {
    const squad = (await query('SELECT id, name, position, price, status, chance, bench_gw FROM players WHERE club_id=$1 ORDER BY id', [club])).rows;
    const prev = await lastEleven(club, f.kickoff, f.id);
    lineups.push({ side, ...pickEleven(squad, club, gw, prev, rng(f.id * 31 + club)) });
  }
  const r = await query(`UPDATE fixtures SET detail = COALESCE(detail, '{}'::jsonb) || jsonb_build_object('lineups', $1::jsonb, 'confirmed_at', NOW())
    WHERE id=$2 AND NOT COALESCE(detail ? 'lineups', FALSE)`, [JSON.stringify(lineups), f.id]);
  return r.rowCount;
}

const PENDING = `SELECT * FROM fixtures WHERE ext_id IS NULL AND NOT manual AND NOT started AND NOT COALESCE(detail ? 'lineups', FALSE)`;
/** Every minute: confirm line-ups for matches starting within the hour. */
async function maintain() {
  const due = (await query(`${PENDING} AND kickoff <= NOW() + INTERVAL '${CONFIRM_MINUTES} minutes' ORDER BY kickoff, id`)).rows;
  for (const f of due) await confirm(f);
  return due.length;
}
/** Before simulating a gameweek early: confirm every line-up in it now. */
async function confirmGameweek(gwId) {
  for (const f of (await query(`${PENDING} AND gameweek_id=$1 ORDER BY kickoff, id`, [gwId])).rows) await confirm(f);
}
module.exports = { maintain, confirmGameweek, pickEleven, preferred, FORMS, CONFIRM_MINUTES };
