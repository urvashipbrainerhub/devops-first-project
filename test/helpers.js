const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createApp } = require('../src/app');
const { createDb } = require('../src/db');

// Database tests need PostgreSQL. Locally: `docker compose up -d db`, then
//   $env:TEST_DATABASE_URL = "postgres://journal:journal@localhost:5433/journal"; npm test
// In CI the workflow starts Postgres and sets TEST_DATABASE_URL, so the tests can never be skipped there.
const DB_URL = process.env.TEST_DATABASE_URL;
if (!DB_URL && process.env.CI) throw new Error('TEST_DATABASE_URL must be set in CI');
const skipDb = DB_URL ? false : 'set TEST_DATABASE_URL to run database tests';

// Each test file gets its own empty schema, dropped afterwards.
async function testDb({ migrate = true } = {}) {
  const schema = `t_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Pool({ connectionString: DB_URL });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createDb(DB_URL, { schema });
  if (migrate) await db.migrate();
  return {
    db,
    // the raw row (any user), for checking what was stored; null once deleted
    getEntry: async (id) => (await db.pool.query('SELECT * FROM entries WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0] || null,
    async drop() {
      await db.close();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}

// Starts an app on a random port and returns helpers to call it.
async function start(options = {}) {
  const server = createApp({ migrateOnStart: false, ...options }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const post = (path, form = {}, headers = {}) => fetch(base + path, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString(),
  });
  return { base, get, post, close: () => new Promise((r) => server.close(r)) };
}

const cookieFrom = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

const OWNER = { username: 'owner', password: 'correct horse battery' };

// Creates an account through /signup and returns the signed-in cookie.
// Each call uses its own made-up IP, so the 5-accounts-per-hour limit never gets in the way.
let signups = 0;
async function signUp(app, user = OWNER) {
  const res = await app.post('/signup', { ...user, confirm: user.password }, { 'x-forwarded-for': `10.9.${Math.floor(signups / 250)}.${(signups++ % 250) + 1}` });
  if (res.status !== 303) throw new Error(`sign up failed: ${res.status}`);
  return cookieFrom(res);
}

// A Quill Delta with one line of text
const delta = (text, attributes) => JSON.stringify({ ops: [{ insert: text, ...(attributes ? { attributes } : {}) }, { insert: '\n' }] });

module.exports = { skipDb, testDb, start, cookieFrom, OWNER, signUp, delta };
