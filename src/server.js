const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { migrate } = require('./db');
const { loadUser } = require('./auth');

// Version = deployed commit (Railway) or start time; used for cache-busting and "new version" detection
const fs = require('fs');
const VERSION = (process.env.RAILWAY_GIT_COMMIT_SHA || String(Date.now())).slice(0, 12);
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8')
  .replace('/styles.css', `/styles.css?v=${VERSION}`).replace('/app.js', `/app.js?v=${VERSION}`)
  .replace('<head>', `<head>\n  <meta name="app-version" content="${VERSION}" />`);
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(loadUser);

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/game'));
app.get('/api/version', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ version: VERSION }); });
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const sendIndex = (req, res) => { res.set('Cache-Control', 'no-cache'); res.type('html').send(indexHtml); };
app.get(['/', '/index.html'], sendIndex);
app.get('/admin', (req, res) => res.redirect('/#/admin'));
// Short invite link with a link preview (WhatsApp etc.), then opens the join prompt in the app
app.get('/join/:code', async (req, res) => {
  const code = String(req.params.code).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
  let name = 'a Maravvi Fantasy league';
  try { const r = await require('./db').query('SELECT name FROM leagues WHERE code=$1', [code]); if (r.rows[0]) name = r.rows[0].name; } catch {}
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const title = `Join “${esc(name)}” on Maravvi Fantasy`;
  res.set('Cache-Control', 'no-cache').type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<meta property="og:title" content="${title}"><meta property="og:description" content="Fantasy football for the FDH Bank Premiership. League code ${code}. Tap to join.">
<meta property="og:site_name" content="Maravvi Fantasy"><meta property="og:image" content="https://fantasy.maravvi.com/img/og.png"><meta name="twitter:card" content="summary_large_image"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=/#/join/${code}"><script>location.replace('/#/join/${code}')</script></head>
<body style="background:#0b1530;color:#fff;font-family:sans-serif;padding:2rem"><a style="color:#2fd17a" href="/#/join/${code}">Open the invite</a></body></html>`);
});
app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders: (res, file) => { if (/\.(js|css)$/.test(file)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); },
}));
app.get('*', sendIndex);

// Error handler: rule errors become friendly 400s
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.code === '23505' ? 409 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === '23505' ? 'That already exists.' : status >= 500 ? 'Something went wrong. Please try again.' : err.message;
  res.status(status).json({ error: message });
});

const PORT = process.env.PORT || 3000;
migrate()
  .then(async () => {
    // First start on an empty database: load clubs (+ sample players unless SEED_SAMPLE=false)
    const { query } = require('./db');
    const n = (await query('SELECT COUNT(*)::int n FROM clubs')).rows[0].n;
    if (!n && process.env.SEED_SAMPLE !== 'false') {
      await require('../scripts/seed').seedBasics();
      console.log('Seeded clubs and sample players.');
    }
    await require('../scripts/seed').markSamples();
  })
  .then(() => app.listen(PORT, () => {
    console.log(`Maravvi Fantasy running on port ${PORT}`);
    require('./feed').startScheduler();
  }))
  .catch((err) => { console.error('Database setup failed:', err); process.exit(1); });
