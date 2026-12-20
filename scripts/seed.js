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
          await query("INSERT INTO players (club_id, name, position, price, news) VALUES ($1,$2,$3,$4,'Sample player')",
            [c.id, name, pos, price]);
        }
      }
    }
    console.log('Added sample players.');
  }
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
      // Reuse the admin generator logic via a tiny inline copy
      const clubs = (await query('SELECT id FROM clubs ORDER BY id')).rows.map((c) => c.id);
      const arr = clubs.length % 2 ? [...clubs, null] : [...clubs];
      const n = arr.length; const rounds = [];
      for (let r = 0; r < n - 1; r++) {
        const g = [];
        for (let k = 0; k < n / 2; k++) { const a = arr[k], b = arr[n - 1 - k]; if (a && b) g.push(r % 2 ? [b, a] : [a, b]); }
        rounds.push(g); arr.splice(1, 0, arr.pop());
      }
      const all = [...rounds, ...rounds.map((g) => g.map(([h, a]) => [a, h]))];
      for (let r = 0; r < all.length; r++) {
        const kickoff = new Date(`${start}T14:30:00+02:00`);
        kickoff.setUTCDate(kickoff.getUTCDate() + r * 7);
        const deadline = new Date(kickoff.getTime() - 90 * 60000);
        const gw = (await query('INSERT INTO gameweeks (number, name, deadline) VALUES ($1,$2,$3) RETURNING id',
          [r + 1, `Gameweek ${r + 1}`, deadline])).rows[0];
        for (const [h, a] of all[r]) {
          await query('INSERT INTO fixtures (gameweek_id, home_club_id, away_club_id, kickoff) VALUES ($1,$2,$3,$4)', [gw.id, h, a, kickoff]);
        }
      }
      console.log(`Created ${all.length} gameweeks.`);
    }
  }
  await pool.end();
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

module.exports = { seedBasics };
