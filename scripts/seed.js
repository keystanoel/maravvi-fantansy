// Seeds clubs and SAMPLE players so the game can be tried out.
// Replace the sample players with real squads from Admin → Players (CSV import) before launch.
//   npm run seed            -> clubs + sample players (skips if players exist)
//   npm run seed -- --season 2027-01-10   -> also builds a double round-robin season from that date
const { query, migrate, pool } = require('../src/db');

// 16 FDH Bank Premiership clubs — check against the official SULOM list for the season.
const CLUBS = [
  ['Nyasa Big Bullets', 'BUL', '#c8102e', '#ffffff'],
  ['Silver Strikers', 'SIL', '#7a7a7a', '#ffffff'],
  ['Mighty Mukuru Wanderers', 'WAN', '#0050a0', '#ffffff'],
  ['Civil Service United', 'CSU', '#1b5e20', '#ffffff'],
  ['MAFCO FC', 'MAF', '#0d47a1', '#ffeb3b'],
  ['Moyale Barracks', 'MOY', '#2e7d32', '#ffffff'],
  ['Kamuzu Barracks', 'KB', '#1a237e', '#ffffff'],
  ['Blue Eagles', 'BLE', '#1565c0', '#ffffff'],
  ['Karonga United', 'KAR', '#f57f17', '#000000'],
  ['Creck Sporting Club', 'CRE', '#6a1b9a', '#ffffff'],
  ['Mighty Tigers', 'TIG', '#ff8f00', '#000000'],
  ['Ekhaya FC', 'EKH', '#00897b', '#ffffff'],
  ['Masters FC', 'MAS', '#212121', '#ffd600'],
  ['Red Lions', 'RLI', '#b71c1c', '#ffffff'],
  ['Luanar Mitundu FC', 'LUA', '#33691e', '#ffffff'],
  ['Dedza Dynamos', 'DED', '#4e342e', '#ffffff'],
];

const FIRST = ['Chikondi', 'Gift', 'Patrick', 'Yamikani', 'Precious', 'Limbikani', 'Charles', 'Francis', 'Stain', 'Gomezgani',
  'Chimwemwe', 'Blessings', 'Mphatso', 'Hassan', 'Peter', 'Lloyd', 'Wisdom', 'Clever', 'Babatunde', 'Lanjesi', 'Ernest',
  'Frank', 'Stanley', 'Righteous', 'Felix', 'Zeliat', 'Kesten', 'Ephraim', 'Uchizi', 'Thom', 'Alick', 'Tawonga'];
const LAST = ['Phiri', 'Banda', 'Mwale', 'Chirwa', 'Kumwenda', 'Nyirenda', 'Mhango', 'Gondwe', 'Msiska', 'Kanyenda',
  'Mbewe', 'Lungu', 'Chitsulo', 'Kaunda', 'Mkandawire', 'Chiwaya', 'Mahowe', 'Nkhoma', 'Sambani', 'Chaziya', 'Kumbatira',
  'Mlenga', 'Zimba', 'Jere', 'Ngwira', 'Moyo', 'Tembo', 'Chimaliro', 'Mussa', 'Kamanga'];

let seed = 7;
const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

async function seedBasics() {
  for (const [name, short, c1, c2] of CLUBS) {
    await query('INSERT INTO clubs (name, short_name, color, color2) VALUES ($1,$2,$3,$4) ON CONFLICT (name) DO NOTHING', [name, short, c1, c2]);
  }
  const have = (await query('SELECT COUNT(*)::int n FROM players')).rows[0].n;
  if (!have) {
    const clubs = (await query('SELECT id FROM clubs ORDER BY id')).rows;
    const shape = [['GK', 2, [4.0, 5.5]], ['DEF', 6, [4.0, 6.0]], ['MID', 6, [4.5, 8.5]], ['FWD', 4, [4.5, 9.5]]];
    const used = new Set();
    for (const c of clubs) {
      for (const [pos, n, [lo, hi]] of shape) {
        for (let i = 0; i < n; i++) {
          let name;
          do { name = `${pick(FIRST)} ${pick(LAST)}`; } while (used.has(name));
          used.add(name);
          const price = Math.round((lo + rnd() * (hi - lo)) * 2) / 2;
          await query("INSERT INTO players (club_id, name, position, price, news, is_sample) VALUES ($1,$2,$3,$4,'Sample player',TRUE)",
            [c.id, name, pos, price]);
        }
      }
    }
    console.log('Added sample players.');
  }
}

/**
 * Mark sample players created before is_sample existed. Only players made in the first seeding run
 * (within 10 minutes of the oldest player) with a name from the lists above, and unknown to the feed, count.
 */
async function markSamples() {
  const { rowCount } = await query(`UPDATE players p SET is_sample = (p.ext_id IS NULL
      AND p.created_at < (SELECT MIN(created_at) FROM players) + INTERVAL '10 minutes'
      AND split_part(p.name, ' ', 1) = ANY($1) AND split_part(p.name, ' ', 2) = ANY($2) AND split_part(p.name, ' ', 3) = '')
    WHERE p.is_sample IS NULL`, [FIRST, LAST]);
  return rowCount;
}

async function main() {
  await migrate();
  await seedBasics();
  const i = process.argv.indexOf('--season');
  if (i > -1) {
    const start = process.argv[i + 1];
    const fx = (await query('SELECT COUNT(*)::int n FROM fixtures')).rows[0].n;
    if (fx) console.log('Fixtures already exist; skipping season.');
    else {
      const plan = require('../src/schedule').planSeason((await query('SELECT id FROM clubs ORDER BY id')).rows.map((c) => c.id), start);
      for (const g of plan) {
        const gw = (await query('INSERT INTO gameweeks (number, name, deadline) VALUES ($1,$2,$3) RETURNING id', [g.number, `Gameweek ${g.number}`, g.deadline])).rows[0];
        for (const f of g.fixtures) await query('INSERT INTO fixtures (gameweek_id, home_club_id, away_club_id, kickoff) VALUES ($1,$2,$3,$4)', [gw.id, f.home, f.away, f.kickoff]);
      }
      const all = plan;
      console.log(`Created ${all.length} gameweeks.`);
    }
  }
  await pool.end();
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

module.exports = { seedBasics, markSamples };
