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
  })
  .then(() => app.listen(PORT, () => {
    console.log(`Maravvi Fantasy running on port ${PORT}`);
    require('./feed').startScheduler();
  }))
  .catch((err) => { console.error('Database setup failed:', err); process.exit(1); });
