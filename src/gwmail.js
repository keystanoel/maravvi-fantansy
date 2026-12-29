// The "Gameweek N is final" email. Finalizing a gameweek queues one email per manager (table gw_emails);
// a timer sends them, so finalizing never waits for the mail provider and a restart loses nothing.
const crypto = require('crypto');
const { query } = require('./db');
const { sendMail, mailEnabled, mailProvider } = require('./mailer');

const BASE = (process.env.APP_URL || 'https://fantasy.maravvi.com').replace(/\/+$/, '');
const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
const RECENT_DAYS = 7;   // only gameweeks played this recently are emailed (importing a season finalizes many old ones)
const KEEP_DAYS = 4;     // unsent emails are dropped after this
const MAX_TRIES = 4;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Unsubscribe links (work without logging in) ---------- */
const sign = (uid) => crypto.createHmac('sha256', SECRET).update(`gw-email:${uid}`).digest('hex').slice(0, 32);
const unsubUrl = (uid) => `${BASE}/email/unsubscribe?u=${uid}&t=${sign(uid)}`;
function validUnsub(uid, token) {
  const a = Buffer.from(sign(Number(uid))), b = Buffer.from(String(token || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- Queue ---------- */
/** Called inside the finalize transaction, the first time a gameweek is finalized. */
async function queueGameweek(db, gw) {
  const { rowCount } = await db.query(`
    INSERT INTO gw_emails (user_id, gameweek_id)
    SELECT ge.user_id, ge.gameweek_id FROM gw_entries ge JOIN users u ON u.id = ge.user_id JOIN entries e ON e.user_id = u.id
     WHERE ge.gameweek_id = $1 AND e.first_gw <= $2 AND u.gameweek_emails
       AND u.email LIKE '%_@_%' AND u.email NOT LIKE '%.invalid'
       AND (SELECT MAX(kickoff) FROM fixtures WHERE gameweek_id = $1 AND finished) > NOW() - make_interval(days => $3)
    ON CONFLICT DO NOTHING`, [gw.id, gw.number, RECENT_DAYS]);
  return rowCount;
}

let running = false;
async function sendQueued() {
  if (running || !mailEnabled()) return 0;
  running = true;
  let sent = 0;
  try {
    await query(`UPDATE gw_emails SET status='expired' WHERE status IN ('queued','sending') AND queued_at < NOW() - make_interval(days => $1)`, [KEEP_DAYS]);
    for (;;) {
      // Claim one email; one left "sending" for 15 minutes belonged to a server that stopped
      const job = (await query(`
        UPDATE gw_emails SET status='sending', attempts=attempts+1, next_try=NOW() + INTERVAL '15 minutes'
         WHERE (user_id, gameweek_id) = (SELECT user_id, gameweek_id FROM gw_emails
            WHERE status IN ('queued','sending') AND next_try <= NOW() ORDER BY queued_at, user_id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`)).rows[0];
      if (!job) return sent;
      const set = (status, error = null, wait = 0, tries = job.attempts) => query(
        `UPDATE gw_emails SET status=$3, error=$4, attempts=$6, next_try=NOW() + make_interval(mins => $5),
           sent_at = CASE WHEN $3='sent' THEN NOW() END WHERE user_id=$1 AND gameweek_id=$2`, [job.user_id, job.gameweek_id, status, error, wait, tries]);
      try {
        const u = (await query('SELECT gameweek_emails FROM users WHERE id=$1', [job.user_id])).rows[0];
        const mail = u && u.gameweek_emails ? await buildEmail(job.user_id, job.gameweek_id) : null;
        if (!mail) { await set('skipped'); continue; }
        await sendMail({ ...mail, key: `gw-${job.gameweek_id}-${job.user_id}` });
        await set('sent'); sent++;
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        const msg = String(e.message).slice(0, 300);
        // Quota used up: keep this one and stop for now, without counting the try
        if (e.limited) { await set('queued', msg, 30, job.attempts - 1); return sent; }
        console.error('[gameweek email]', msg);
        await set(job.attempts >= MAX_TRIES ? 'failed' : 'queued', msg, 15 * job.attempts);
      }
    }
  } finally { running = false; }
}

/* ---------- The email ---------- */
async function buildEmail(userId, gwId) {
  const me = (await query(`SELECT u.id, u.name, u.email, e.team_name, g.number, g.name AS gw_name
      FROM gw_entries ge JOIN users u ON u.id=ge.user_id JOIN entries e ON e.user_id=ge.user_id JOIN gameweeks g ON g.id=ge.gameweek_id
     WHERE ge.user_id=$1 AND ge.gameweek_id=$2`, [userId, gwId])).rows[0];
  if (!me) return null;
  const st = (await query('SELECT ROUND(AVG(points))::int AS avg, MAX(points)::int AS high FROM gw_entries WHERE gameweek_id=$1', [gwId])).rows[0];
  const top = (await query(`SELECT p.name, p.position, c.id AS club_id, c.name AS club, SUM(ps.points)::int AS points
      FROM player_stats ps JOIN fixtures f ON f.id=ps.fixture_id JOIN players p ON p.id=ps.player_id JOIN clubs c ON c.id=p.club_id
     WHERE f.gameweek_id=$1 GROUP BY p.id, c.id ORDER BY points DESC, SUM(ps.goals) DESC, SUM(ps.assists) DESC, p.name LIMIT 1`, [gwId])).rows[0];
  const unsub = unsubUrl(me.id);
  const d = { ...me, ...st, top, unsub, points: `${BASE}/#/points/${me.id}/${me.number}`, leagues: `${BASE}/#/leagues` };
  return {
    to: me.email,
    subject: `Gameweek ${me.number} is final: see your points`,
    html: html(d),
    text: `${me.team_name}\nGameweek ${me.number} is final.\n\nAverage points: ${st.avg}\nHighest points: ${st.high}\nYour points: ${d.points}\n${top ? `\nGameweek highest scorer: ${top.name} (${top.club}), ${top.points} points\n` : ''}\nHave you climbed your leagues? ${d.leagues}\n\nStop these emails: ${unsub}`,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

function html(d) {
  const F = 'font-family:Roboto,Helvetica,Arial,sans-serif;';
  const box = (n, label) => `<td width="31%" valign="middle" align="center" bgcolor="#eaf1f9" style="${F}background:#eaf1f9;border-radius:12px;padding:22px 6px;color:#0b1530">
    <div style="font-size:40px;line-height:46px;font-weight:bold">${n}</div><div style="font-size:15px;line-height:20px;font-weight:bold;padding-top:10px">${label}</div></td>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gameweek ${d.number}</title></head>
<body style="margin:0;padding:0;background:#dfe6ef">
<div style="display:none;max-height:0;overflow:hidden">Average ${d.avg}, highest ${d.high}. Tap to reveal yours.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#dfe6ef"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td align="center" bgcolor="#0059a6" style="background:#0059a6;background-image:linear-gradient(90deg,#003f78,#0059a6 55%,#00b25d);padding:18px">
    <a href="${BASE}/" style="${F}color:#ffffff;font-size:26px;font-weight:bold;text-decoration:none"><img src="${BASE}/img/logo-128.png" width="40" height="40" alt="" style="vertical-align:middle;border:0;border-radius:8px">&nbsp; Maravvi Fantasy</a></td></tr>
  <tr><td align="center"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#0b1530" align="center" style="${F}background:#0b1530;border-radius:0 0 12px 12px;color:#2fd17a;font-size:20px;line-height:26px;font-weight:bold;padding:10px 18px">${esc(d.team_name)}</td></tr></table></td></tr>
  <tr><td align="center" style="${F}color:#0b1530;font-size:30px;line-height:36px;font-weight:bold;padding:24px 16px">Gameweek ${d.number}</td></tr>
  <tr><td style="padding:0 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${box(d.avg, 'Average<br>points')}<td width="3%"></td>
    <td width="32%" valign="middle" align="center" bgcolor="#0b1530" style="background:#0b1530;border-radius:12px"><a href="${esc(d.points)}" style="${F}display:block;padding:18px 6px;color:#ffffff;font-size:15px;line-height:20px;font-weight:bold;text-decoration:none">Your<br>points<span style="display:block;color:#2fd17a;font-size:30px;line-height:44px">&#9654;&#xFE0E;</span>Click to<br>reveal</a></td>
    <td width="3%"></td>${box(d.high, 'Highest<br>points')}
  </tr></table></td></tr>
  ${d.top ? `<tr><td style="padding:24px 20px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b1530" style="background:#0b1530;border-radius:12px"><tr>
    <td width="30%" align="center" style="padding:22px 0 22px 10px"><img src="${BASE}/img/shirt/${d.top.club_id}${d.top.position === 'GK' ? '-gk' : ''}.png" width="80" height="75" alt="" style="border:0;display:block"></td>
    <td align="center" style="${F}padding:22px 6px;color:#ffffff;font-size:14px;line-height:20px"><div style="color:#2fd17a;font-size:20px;line-height:25px;font-weight:bold">${esc(d.top.name)}</div>${esc(d.top.club)}<div style="padding-top:8px">Gameweek highest scorer</div></td>
    <td width="24%" align="center" style="${F}padding:22px 10px 22px 0;color:#ffffff;font-size:14px;line-height:20px;white-space:nowrap"><div style="color:#2fd17a;font-size:40px;line-height:46px;font-weight:bold">${d.top.points}</div>Points</td>
  </tr></table></td></tr>` : ''}
  <tr><td align="center" style="${F}color:#0b1530;font-size:17px;line-height:26px;padding:24px 28px">Have you climbed your leagues? <a href="${esc(d.leagues)}" style="color:#0059a6;text-decoration:underline">Take a look here</a> to find out.</td></tr>
  <tr><td align="center" style="${F}color:#5b6577;font-size:12px;line-height:18px;padding:16px 24px 22px;border-top:1px solid #e3e7ee">You get this because you have a team on Maravvi Fantasy.<br><a href="${esc(d.unsub)}" style="color:#5b6577;text-decoration:underline">Stop gameweek emails</a></td></tr>
</table></td></tr></table></body></html>`;
}

/* ---------- Admin ---------- */
async function status() {
  const rows = (await query(`SELECT g.number, q.status, COUNT(*)::int AS n, MAX(q.error) AS error FROM gw_emails q JOIN gameweeks g ON g.id=q.gameweek_id
    WHERE g.number > (SELECT MAX(g2.number) - 3 FROM gw_emails q2 JOIN gameweeks g2 ON g2.id=q2.gameweek_id) GROUP BY g.number, q.status ORDER BY g.number DESC`)).rows;
  return { provider: mailProvider(), rows };
}
/** The email for this user, or for the gameweek's top team when the user has none that week. */
async function sample(userId, gwId) {
  const own = await buildEmail(userId, gwId);
  if (own) return own;
  const top = (await query('SELECT user_id FROM gw_entries WHERE gameweek_id=$1 ORDER BY points DESC LIMIT 1', [gwId])).rows[0];
  const mail = top && await buildEmail(top.user_id, gwId);
  // Not the admin's own email: its stop link must not switch off that manager's emails
  return mail && { ...mail, html: mail.html.replaceAll(esc(unsubUrl(top.user_id)), `${BASE}/#/profile`), text: mail.text.replaceAll(unsubUrl(top.user_id), `${BASE}/#/profile`) };
}

/* ---------- Public pages: unsubscribe, shirt pictures ---------- */
function mount(app) {
  const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Gameweek emails</title></head>
<body style="margin:0;background:#0b1530;color:#fff;font-family:Roboto,Helvetica,Arial,sans-serif;text-align:center;padding:3rem 1rem"><img src="/img/logo-128.png" width="72" height="72" alt="">${body}<p><a style="color:#2fd17a" href="/">Open Maravvi Fantasy</a></p></body></html>`;
  app.get('/email/unsubscribe', (req, res) => {
    if (!validUnsub(req.query.u, req.query.t)) return res.status(400).type('html').send(page('<h1>This link is not valid</h1><p>Turn gameweek emails off under My account instead.</p>'));
    // A button, because mail scanners open every link in an email
    res.type('html').send(page('<h1>Stop gameweek emails?</h1><form method="post"><button style="background:#00b25d;color:#fff;border:0;border-radius:10px;padding:.9rem 1.6rem;font-size:1.05rem;font-weight:bold">Stop these emails</button></form>'));
  });
  app.post('/email/unsubscribe', async (req, res, next) => {
    try {
      if (!validUnsub(req.query.u, req.query.t)) return res.status(400).type('html').send(page('<h1>This link is not valid</h1>'));
      await query('UPDATE users SET gameweek_emails=FALSE WHERE id=$1', [Number(req.query.u)]);
      res.type('html').send(page('<h1>Gameweek emails are off</h1><p>You can turn them on again under My account.</p>'));
    } catch (e) { next(e); }
  });
  app.get(/^\/img\/shirt\/(\d{1,9})(-gk)?\.png$/, async (req, res, next) => {
    try {
      const c = (await query('SELECT color, color2 FROM clubs WHERE id=$1', [Number(req.params[0])])).rows[0];
      if (!c) return res.status(404).end();
      res.set('Cache-Control', 'public, max-age=86400').type('png').send(require('./shirtpng').shirtPng(c.color, c.color2, !!req.params[1]));
    } catch (e) { next(e); }
  });
}
function start() {
  if (!mailEnabled()) console.log('[gameweek email] off: set RESEND_API_KEY (or SMTP_HOST) and MAIL_FROM.');
  setInterval(() => sendQueued().catch((e) => console.error('[gameweek email]', e.message)), 60000);
}

module.exports = { queueGameweek, sendQueued, buildEmail, sample, status, mount, start };
