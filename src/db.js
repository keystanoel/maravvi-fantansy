const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// Return NUMERIC as JS numbers (prices like 6.5)
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

const connectionString = process.env.DATABASE_URL || 'postgres://fantasy:fantasy@localhost:5432/fantasy';
const useSSL = process.env.PGSSL === 'true';

const pool = new Pool({
  connectionString,
  ssl: useSSL ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

// A dropped database connection must not crash the app; the pool reconnects on the next query
pool.on('error', (err) => console.error('Database connection error:', err.message));

const query = (text, params) => pool.query(text, params);

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

module.exports = { pool, query, tx, migrate };
