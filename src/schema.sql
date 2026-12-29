-- Maravvi Fantasy schema (safe to run on every start)

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  phone         TEXT,
  is_admin      BOOLEAN NOT NULL DEFAULT FALSE,
  reset_token   TEXT,
  reset_expires TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clubs (
  id         SERIAL PRIMARY KEY,
  name       TEXT UNIQUE NOT NULL,
  short_name TEXT UNIQUE NOT NULL,
  color      TEXT NOT NULL DEFAULT '#0059a6',
  color2     TEXT NOT NULL DEFAULT '#ffffff'
);

CREATE TABLE IF NOT EXISTS players (
  id        SERIAL PRIMARY KEY,
  club_id   INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  position  TEXT NOT NULL CHECK (position IN ('GK','DEF','MID','FWD')),
  price     NUMERIC(4,1) NOT NULL CHECK (price > 0),
  status    TEXT NOT NULL DEFAULT 'a' CHECK (status IN ('a','d','i','s','u')), -- available, doubtful, injured, suspended, unavailable
  news      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gameweeks (
  id          SERIAL PRIMARY KEY,
  number      INT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  deadline    TIMESTAMPTZ NOT NULL,
  is_finished BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS fixtures (
  id           SERIAL PRIMARY KEY,
  gameweek_id  INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  home_club_id INT NOT NULL REFERENCES clubs(id),
  away_club_id INT NOT NULL REFERENCES clubs(id),
  kickoff      TIMESTAMPTZ NOT NULL,
  venue        TEXT,
  home_score   INT,
  away_score   INT,
  started      BOOLEAN NOT NULL DEFAULT FALSE,
  finished     BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS player_stats (
  id             SERIAL PRIMARY KEY,
  player_id      INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  fixture_id     INT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  minutes        INT NOT NULL DEFAULT 0,
  goals          INT NOT NULL DEFAULT 0,
  assists        INT NOT NULL DEFAULT 0,
  goals_conceded INT NOT NULL DEFAULT 0,
  saves          INT NOT NULL DEFAULT 0,
  pens_saved     INT NOT NULL DEFAULT 0,
  pens_missed    INT NOT NULL DEFAULT 0,
  yellow         INT NOT NULL DEFAULT 0,
  red            INT NOT NULL DEFAULT 0,
  own_goals      INT NOT NULL DEFAULT 0,
  bonus          INT NOT NULL DEFAULT 0,
  points         INT NOT NULL DEFAULT 0,
  UNIQUE (player_id, fixture_id)
);

-- A user's fantasy team
CREATE TABLE IF NOT EXISTS entries (
  user_id        INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  team_name      TEXT NOT NULL,
  bank           NUMERIC(5,1) NOT NULL DEFAULT 0,
  free_transfers INT NOT NULL DEFAULT 0,
  ft_gw          INT NOT NULL,            -- gameweek number free_transfers applies to
  first_gw       INT NOT NULL,            -- gameweek number the team started in
  total_points   INT NOT NULL DEFAULT 0,
  wildcard_used  BOOLEAN NOT NULL DEFAULT FALSE,
  bench_boost_used BOOLEAN NOT NULL DEFAULT FALSE,
  triple_captain_used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Current 15-man squad
CREATE TABLE IF NOT EXISTS squad_players (
  user_id        INT NOT NULL REFERENCES entries(user_id) ON DELETE CASCADE,
  player_id      INT NOT NULL REFERENCES players(id),
  purchase_price NUMERIC(4,1) NOT NULL,
  PRIMARY KEY (user_id, player_id)
);

-- Line-up for a gameweek (slot 1-11 starting, 12-15 bench in order)
CREATE TABLE IF NOT EXISTS picks (
  user_id     INT NOT NULL REFERENCES entries(user_id) ON DELETE CASCADE,
  gameweek_id INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  player_id   INT NOT NULL REFERENCES players(id),
  slot        INT NOT NULL CHECK (slot BETWEEN 1 AND 15),
  is_captain  BOOLEAN NOT NULL DEFAULT FALSE,
  is_vice     BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (user_id, gameweek_id, player_id)
);

-- Per-gameweek result for each team
CREATE TABLE IF NOT EXISTS gw_entries (
  user_id        INT NOT NULL REFERENCES entries(user_id) ON DELETE CASCADE,
  gameweek_id    INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  transfers_made INT NOT NULL DEFAULT 0,
  transfer_cost  INT NOT NULL DEFAULT 0,
  chip           TEXT CHECK (chip IN ('wildcard','bench_boost','triple_captain')),
  points         INT NOT NULL DEFAULT 0,   -- after transfer cost
  bench_points   INT NOT NULL DEFAULT 0,
  rank           INT,
  PRIMARY KEY (user_id, gameweek_id)
);

CREATE TABLE IF NOT EXISTS transfers (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES entries(user_id) ON DELETE CASCADE,
  gameweek_id INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  player_in   INT NOT NULL REFERENCES players(id),
  player_out  INT NOT NULL REFERENCES players(id),
  price_in    NUMERIC(4,1) NOT NULL,
  price_out   NUMERIC(4,1) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS leagues (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  code       TEXT UNIQUE NOT NULL,
  owner_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_gw   INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS league_members (
  league_id INT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (league_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_stats_fixture ON player_stats(fixture_id);
CREATE INDEX IF NOT EXISTS idx_fixtures_gw ON fixtures(gameweek_id);
CREATE INDEX IF NOT EXISTS idx_picks_gw ON picks(gameweek_id);
CREATE INDEX IF NOT EXISTS idx_players_club ON players(club_id);

-- Remove duplicate fixtures (same gameweek and clubs), keeping the newest, then prevent them
DELETE FROM fixtures a USING fixtures b
 WHERE a.gameweek_id = b.gameweek_id AND a.home_club_id = b.home_club_id
   AND a.away_club_id = b.away_club_id AND a.id < b.id;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fixture ON fixtures(gameweek_id, home_club_id, away_club_id);

-- ---------- Automatic data feed ----------
ALTER TABLE clubs    ADD COLUMN IF NOT EXISTS ext_id INT UNIQUE;
ALTER TABLE clubs    ADD COLUMN IF NOT EXISTS logo TEXT;
ALTER TABLE players  ADD COLUMN IF NOT EXISTS ext_id INT UNIQUE;
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS ext_id INT UNIQUE;
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS status TEXT;          -- feed status: NS, 1H, HT, 2H, FT, PST...
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS elapsed INT;          -- match minute while live
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS events JSONB;         -- goals, cards, subs timeline
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS manual BOOLEAN NOT NULL DEFAULT FALSE; -- hand-entered: feed leaves it alone
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ;
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB
);

CREATE TABLE IF NOT EXISTS feed_log (
  id      SERIAL PRIMARY KEY,
  at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  level   TEXT NOT NULL DEFAULT 'info',
  message TEXT NOT NULL
);

-- ---------- News ----------
CREATE TABLE IF NOT EXISTS news (
  id         SERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  image_url  TEXT,
  author_id  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE news ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'league'; -- league | fantasy | highlight
ALTER TABLE news ADD COLUMN IF NOT EXISTS video_url TEXT;

-- ---------- Automatic prices & availability ----------
ALTER TABLE players ADD COLUMN IF NOT EXISTS return_gw INT;      -- gameweek the player is expected back
ALTER TABLE players ADD COLUMN IF NOT EXISTS chance INT;         -- chance of playing (%) when doubtful
CREATE TABLE IF NOT EXISTS price_changes (
  id          SERIAL PRIMARY KEY,
  player_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gameweek_id INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  old_price   NUMERIC(4,1) NOT NULL,
  new_price   NUMERIC(4,1) NOT NULL,
  form        NUMERIC(4,1) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (player_id, gameweek_id)
);

-- ---------- Seasons (archive of closed seasons) ----------
CREATE TABLE IF NOT EXISTS seasons (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  closed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  summary    JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS season_results (
  season_id INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id   INT REFERENCES users(id) ON DELETE SET NULL,
  team_name TEXT NOT NULL,
  manager   TEXT NOT NULL,
  points    INT NOT NULL,
  rank      INT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_season_results ON season_results(season_id, rank);
ALTER TABLE season_results ADD COLUMN IF NOT EXISTS history JSONB;      -- [{gw, points, rank, chip}]
ALTER TABLE season_results ADD COLUMN IF NOT EXISTS best_gw INT;
ALTER TABLE season_results ADD COLUMN IF NOT EXISTS best_points INT;
-- One account per email, for good: case-insensitive, and never reusable after deletion
DO $$ BEGIN
  UPDATE users SET email = lower(trim(email)) WHERE email <> lower(trim(email))
    AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.email = lower(trim(users.email)));
  CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (lower(email));
EXCEPTION WHEN others THEN RAISE NOTICE 'email index skipped: %', SQLERRM; END $$;
CREATE TABLE IF NOT EXISTS retired_emails (
  email      TEXT PRIMARY KEY,
  retired_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL;
-- Sign-in services connected to an account (google, facebook, x, apple, whatsapp, telegram)
CREATE TABLE IF NOT EXISTS user_identities (
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,              -- the person's ID at that service
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
-- TRUE once the person proved the address is theirs (by a service that checked it, or a password-reset link)
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
-- Move accounts from the first Google sign-in
INSERT INTO user_identities (provider, subject, user_id) SELECT 'google', google_sub, id FROM users WHERE google_sub IS NOT NULL ON CONFLICT DO NOTHING;
UPDATE users SET email_verified=TRUE, google_sub=NULL WHERE google_sub IS NOT NULL;
-- Sign-ins under way; rows last a few minutes
CREATE TABLE IF NOT EXISTS sign_ins (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  data       JSONB NOT NULL,
  tries      INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL
);
-- Club strength rating 1 (easiest opponent) – 5 (hardest); drives fixture difficulty
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS rating INT NOT NULL DEFAULT 3;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS rating_locked BOOLEAN NOT NULL DEFAULT FALSE;
-- Why a player is out/doubtful (shown with their next match in daily news); benched for a gameweek
ALTER TABLE players ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS bench_gw INT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS status_until TIMESTAMPTZ; -- hourly team-news status ends at this time

-- Invented practice players from the seed. (Their news line can't mark them: team news rewrites it.) NULL = not checked yet
ALTER TABLE players ADD COLUMN IF NOT EXISTS is_sample BOOLEAN;
-- Line-ups, coaches, match statistics and player match figures from the feed; read by Maravvi Score
ALTER TABLE fixtures ADD COLUMN IF NOT EXISTS detail JSONB;

-- ---------- Gameweek emails ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS gameweek_emails BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS gw_emails (
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gameweek_id INT NOT NULL REFERENCES gameweeks(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'queued', -- queued, sending, sent, skipped, failed, expired
  attempts    INT NOT NULL DEFAULT 0,
  error       TEXT,
  queued_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  next_try    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at     TIMESTAMPTZ,
  PRIMARY KEY (user_id, gameweek_id)
);
