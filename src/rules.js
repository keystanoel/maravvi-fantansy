// Game rules shared by the API (and sent to the browser in /api/bootstrap)

const RULES = {
  seasonGameweeks: Number(process.env.SEASON_GAMEWEEKS || 30),
  budget: 100.0,
  squadSize: 15,
  maxPerClub: 3,
  squad: { GK: 2, DEF: 5, MID: 5, FWD: 3 },
  starting: { GK: [1, 1], DEF: [3, 5], MID: [2, 5], FWD: [1, 3] },
  transferCost: 4,
  maxFreeTransfers: 5,
  points: {
    minutesUnder60: 1,
    minutes60: 2,
    goal: { GK: 10, DEF: 6, MID: 5, FWD: 4 },
    assist: 3,
    cleanSheet: { GK: 4, DEF: 4, MID: 1, FWD: 0 },
    savesPerPoint: 3,
    penSaved: 5,
    penMissed: -2,
    concededPerMinus: 2, // GK/DEF lose 1 per 2 goals conceded
    yellow: -1,
    red: -3,
    ownGoal: -2,
  },
};

class RuleError extends Error {
  constructor(msg) { super(msg); this.status = 400; }
}

/** players: [{id, position, club_id, price}] */
function validateSquad(players, budget = RULES.budget) {
  if (players.length !== RULES.squadSize) throw new RuleError(`Pick exactly ${RULES.squadSize} players.`);
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length) throw new RuleError('A player can only be picked once.');
  const byPos = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  const byClub = {};
  let cost = 0;
  for (const p of players) {
    byPos[p.position]++;
    byClub[p.club_id] = (byClub[p.club_id] || 0) + 1;
    cost += Number(p.price);
  }
  for (const [pos, n] of Object.entries(RULES.squad)) {
    if (byPos[pos] !== n) throw new RuleError(`You need exactly ${n} ${pos} players (you have ${byPos[pos]}).`);
  }
  if (Object.values(byClub).some((n) => n > RULES.maxPerClub)) {
    throw new RuleError(`No more than ${RULES.maxPerClub} players from one club.`);
  }
  cost = Math.round(cost * 10) / 10;
  if (cost > budget + 1e-9) throw new RuleError(`Squad costs K${cost.toFixed(1)}m, over your budget of ${budget.toFixed(1)}m.`);
  return cost;
}

/** starters: [{position}] — 11 players */
function validFormation(starters) {
  if (starters.length !== 11) return false;
  const c = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  starters.forEach((p) => c[p.position]++);
  return Object.entries(RULES.starting).every(([pos, [min, max]]) => c[pos] >= min && c[pos] <= max);
}

/** Price a player sells for: you keep half of any rise (rounded down to 0.1). */
function sellingPrice(purchase, current) {
  purchase = Number(purchase); current = Number(current);
  if (current <= purchase) return current;
  return Math.round((purchase + Math.floor(((current - purchase) / 2) * 10) / 10) * 10) / 10;
}

module.exports = { RULES, RuleError, validateSquad, validFormation, sellingPrice };
