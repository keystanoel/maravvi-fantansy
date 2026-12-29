# Maravvi Fantasy — FDH Bank Premiership fantasy football

A complete fantasy football game for the Malawi top flight: pick a 15-player squad, set your line-up and captain, make transfers, play chips, score points from real matches and compete in private leagues.

**Stack:** Node.js + Express, PostgreSQL, plain HTML/CSS/JS (no build step). Works on phones (bottom nav, installable as a home-screen app).

## Features

**Players (managers)**
- Sign up / log in / forgot password (reset link by email)
- **Pick your squad** — 15 players, MK 100m budget, 2 GK / 5 DEF / 5 MID / 3 FWD, max 3 per club; filters, search, sort and *Auto pick*
- **Pick Team** — pitch view, captain & vice-captain, substitutions with formation checks (1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD), next-fixture under each player
- **Transfers** — unlimited before your first deadline, then 1 free per gameweek (rolls over to max 5), −4 points per extra; sell price keeps half of any price rise
- **Chips** — Wildcard, Bench Boost, Triple Captain (once each per season, one per gameweek)
- **Points** — per-gameweek pitch view with automatic substitutions, captaincy, points breakdown per player, gameweek average/highest/rank; full gameweek and transfer history
- **Leagues** — overall table, create private leagues with a join code (share via WhatsApp etc.), choose the starting gameweek, owner can remove teams
- **Fixtures & results**, match details (scorers, assists, cards, bonus), **player stats** table, player profiles, rules & scoring page
- Deadline countdown, dashboard with ranks and top players

**Admin** (the first account to register becomes admin; more can be added in *Admin → Users*)
- Generate a full home-and-away season in one click (one gameweek per round, deadlines before kick-off)
- Manage clubs (names, colours), players (price, status, injury news) and CSV import
- Edit gameweeks and fixtures
- Enter results and player stats per match — points update live for every team
- Recalculate / finalize gameweeks; manage users

### Scoring
Minutes 1 (<60) / 2 (60+), goal GK 10 · DEF 6 · MID 5 · FWD 4, assist 3, clean sheet GK/DEF 4 · MID 1, every 3 saves 1, penalty save 5, penalty miss −2, every 2 conceded (GK/DEF) −1, yellow −1, red −3, own goal −2, bonus 1–3. Change values in `src/rules.js`.

## Automatic results (data feed)
Match data comes from **API-Football** (api-sports.io), which covers the Malawi Super League.
1. Create an account at https://dashboard.api-football.com/register and copy the API key.
2. In Railway → service → Variables add `API_FOOTBALL_KEY`.
3. In the app: **Admin → Data feed → Import season from feed**. This brings in the real clubs, squads and schedule
   (replacing the generated one), and the results already played.

From then on it runs by itself:
- **Live:** during matches the score, minute, goals, assists, cards and substitutions update every 5 minutes
  (every minute on a paid plan); fantasy points, the log table and match pages follow.
- **Full time:** minutes per player come from line-ups and substitutions; goals conceded are counted while each player
  was on the pitch; detailed player statistics (saves etc.) are used if the feed has them for the league; 3-2-1 bonus is
  awarded automatically.
- **Gameweeks** take their deadline from the first kick-off (90 minutes before) and finalize 2 hours after the last match.
- **Schedule** changes (postponements) are checked daily, **squads** weekly (new players are added at a default price).
- A result entered by hand is marked *Manual* and the feed leaves it alone (*Use feed again* undoes that).

Optional variables: `FEED_DAILY_LIMIT` (default 100 = free plan; set e.g. 7500 on Pro for faster live updates),
`FEED_LIVE_SECONDS`, `API_FOOTBALL_LEAGUE`, `API_FOOTBALL_SEASON` (normally discovered automatically), `DEADLINE_MINUTES` (90).

## Run locally
```bash
npm install
cp .env.example .env   # set DATABASE_URL to a local Postgres
export $(grep -v '^#' .env | xargs)
npm run seed           # 16 clubs + SAMPLE players
npm start              # http://localhost:3000
```
Register — the first account is the admin. Go to **Admin → Overview → Generate season**.

## Deploy on Railway
1. Push this repo to GitHub.
2. In Railway: **New project → Deploy from GitHub repo** → pick this repo.
3. Add a **PostgreSQL** database to the project. In the app service's *Variables*, add  
   `DATABASE_URL = ${{Postgres.DATABASE_URL}}`, `JWT_SECRET = <long random string>`, `NODE_ENV = production`, `APP_URL = https://your-domain`.
4. Deploy. Tables are created automatically on start.
5. Seed clubs: in the service shell run `npm run seed` (or add clubs by hand in Admin).
6. Settings → Networking → add your custom domain (e.g. `fantasy.maravvi.com`) and point the DNS CNAME to Railway.

## Before launch
- The seeded players are **sample names** (news = "Sample player"). Delete them (or start with an empty players table) and import the real squads via *Admin → Players → Import CSV*: `club_short_name,name,position,price`.
- Check the 16 clubs against the official SULOM list for the season.
- Set up email (below) so password-reset and gameweek emails are sent.

## Project layout
```
src/server.js       Express app
src/schema.sql      Database tables (run on every start)
src/rules.js        Squad/formation rules, scoring values
src/game.js         Gameweeks, picks, auto-subs, points
src/routes/         auth, game (player-facing), admin APIs
public/             index.html, app.js, styles.css
scripts/seed.js     Clubs + sample players (+ optional season)
```

## Sign in with Google, Facebook, X, Apple, WhatsApp and Telegram

A button appears on the Log in and Create account pages, and in the Android app, once all of a service's Railway variables are set.
Never put these values in this repository: it is public.

| Service | Variables | Address to register with the service |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `https://fantasy.maravvi.com/api/auth/social/google/callback` |
| Facebook | `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | `https://fantasy.maravvi.com/api/auth/social/facebook/callback` |
| X | `X_CLIENT_ID`, `X_CLIENT_SECRET` (OAuth 2.0) | `https://fantasy.maravvi.com/api/auth/social/x/callback` |
| Apple | `APPLE_SERVICE_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the whole .p8 text) | `https://fantasy.maravvi.com/api/auth/social/apple/callback` |
| Telegram | `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET` (BotFather, Login Widget) | `https://fantasy.maravvi.com/api/auth/social/telegram/callback` |
| WhatsApp | `WHATSAPP_NUMBER`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TOKEN` (permanent), `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any word) | webhook `https://fantasy.maravvi.com/api/auth/whatsapp/webhook`, field `messages` |

- `APP_URL` must be `https://fantasy.maravvi.com`: the addresses above are made from it.
- One account per email. A service that proved the email opens the existing account by itself only if that account's email was
  proved too; otherwise the person enters the account's password once. Services that give no email (WhatsApp, Telegram) ask for one.
- WhatsApp: the person sends us a message and we answer with a code. A reply needs no approved template or business verification.
- Code: `src/providers.js` (the services), `src/routes/social.js` (accounts). Test: `npm test` with `DATABASE_URL` set to an empty test database.

## Email (password resets and gameweek emails)

Railway blocks SMTP below its Pro plan, so the app can send through [Resend](https://resend.com) over HTTPS.
1. In Resend, add the domain `maravvi.com` and the DNS records it shows, then create an API key.
2. In Railway → service → Variables set `RESEND_API_KEY` and `MAIL_FROM` (`Maravvi Fantasy <no-reply@maravvi.com>`). `APP_URL` must be the public address.
3. In the app: **Admin → Gameweeks → Gameweek emails → Send me a test**.

On Railway Pro, the `SMTP_*` variables work instead. The first time a gameweek is finalized, each manager gets one email
(queue: table `gw_emails`). Gameweeks whose last match was over 7 days ago are not emailed. Managers can turn the email off
in My account or with the link in the email.
