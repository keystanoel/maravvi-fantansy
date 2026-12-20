// Season schedule: double round-robin, each gameweek played Friday night to Sunday,
// kick-offs between 13:00 and 21:00 Malawi time (CAT, UTC+2).
const { RULES } = require('./rules');

const EARLIEST = 13 * 60, LATEST = 21 * 60; // minutes after midnight, Malawi time
// Weekend slot patterns: [dayOffsetFromFriday, 'HH:MM']; Friday games are evening games
const PATTERNS = [
  [[0, '19:00'], [1, '13:00'], [1, '15:00'], [1, '17:30'], [1, '20:00'], [2, '13:00'], [2, '15:30'], [2, '18:00']],
  [[0, '18:30'], [0, '21:00'], [1, '14:00'], [1, '16:30'], [1, '19:00'], [2, '13:00'], [2, '15:00'], [2, '17:30']],
  [[0, '20:00'], [1, '13:00'], [1, '15:30'], [1, '18:00'], [2, '13:00'], [2, '14:30'], [2, '16:00'], [2, '19:00']],
  [[0, '19:30'], [1, '13:30'], [1, '16:00'], [1, '18:30'], [1, '21:00'], [2, '13:00'], [2, '15:00'], [2, '17:00']],
];

/** Home-and-away round-robin: array of rounds, each an array of [homeId, awayId]. */
function buildRounds(clubIds) {
  const teams = clubIds.length % 2 ? [...clubIds, null] : [...clubIds];
  const n = teams.length;
  const arr = [...teams];
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i]; const b = arr[n - 1 - i];
      if (a && b) games.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(games);
    arr.splice(1, 0, arr.pop());
  }
  return [...rounds, ...rounds.map((g) => g.map(([h, a]) => [a, h]))].slice(0, RULES.seasonGameweeks);
}

/** The Friday of the weekend containing (or following) the given YYYY-MM-DD date. */
function fridayOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00+02:00`);
  const dow = d.getUTCDay(); // 0 Sun .. 6 Sat
  const shift = dow === 6 ? -1 : dow === 0 ? -2 : (5 - dow + 7) % 7;
  d.setUTCDate(d.getUTCDate() + shift);
  return d.toISOString().slice(0, 10);
}

/** Kick-off times for a round of `count` matches on the weekend starting `friday`. */
function kickoffs(friday, roundIndex, count) {
  const pattern = PATTERNS[roundIndex % PATTERNS.length];
  const base = new Date(`${friday}T00:00:00+02:00`);
  const slots = [];
  for (let i = 0; i < count; i++) {
    const [day, hm] = pattern[i % pattern.length];
    const [h, m] = hm.split(':').map(Number);
    slots.push(new Date(base.getTime() + day * 864e5 + (h * 60 + m) * 60000));
  }
  return slots.sort((a, b) => a - b);
}

/** Minutes after midnight in Malawi time. */
function malawiMinutes(date) {
  const d = new Date(new Date(date).getTime() + 2 * 3600e3);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
const kickoffAllowed = (date) => { const m = malawiMinutes(date); return m >= EARLIEST && m <= LATEST; };

function shuffle(a, seed) {
  const r = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Full season plan: [{ number, deadline, fixtures: [{home, away, kickoff}] }]
 * daysBetween: gap between gameweeks (7 = every weekend).
 */
function planSeason(clubIds, startDate, { daysBetween = 7, deadlineMinutes = 90 } = {}) {
  const rounds = buildRounds(clubIds);
  const firstFriday = fridayOf(startDate);
  return rounds.map((games, r) => {
    const fri = new Date(`${firstFriday}T12:00:00+02:00`);
    fri.setUTCDate(fri.getUTCDate() + r * Math.max(7, Number(daysBetween) || 7));
    const times = kickoffs(fri.toISOString().slice(0, 10), r, games.length);
    const order = shuffle(games.map((_, i) => i), r + 7);
    const fixtures = games.map(([home, away], i) => ({ home, away, kickoff: times[order[i]] }));
    const first = new Date(Math.min(...times));
    return { number: r + 1, deadline: new Date(first.getTime() - deadlineMinutes * 60000), fixtures };
  });
}

module.exports = { buildRounds, planSeason, fridayOf, kickoffAllowed, malawiMinutes, EARLIEST, LATEST };
