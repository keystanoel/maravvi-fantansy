// Usage: npm run make-admin -- someone@example.com
const { query, pool } = require('../src/db');

(async () => {
  const email = process.argv[2];
  if (!email) { console.log('Usage: npm run make-admin -- email@example.com'); process.exit(1); }
  const { rowCount } = await query('UPDATE users SET is_admin=TRUE WHERE lower(email)=lower($1)', [email]);
  console.log(rowCount ? `${email} is now an admin.` : `No user with email ${email}.`);
  await pool.end();
})();
