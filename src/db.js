// PostgreSQL storage. Connection comes from DATABASE_URL (Neon on Render,
// the "db" container locally). Schema changes are numbered migrations that run
// once each, inside a transaction, at startup. Never edit an old migration:
// add a new one, because live databases have already run the old ones.
const crypto = require('node:crypto');
const { Pool } = require('pg');

const MIGRATIONS = [
  // 1: owner account, sessions, journal entries
  `CREATE TABLE owner (
     id            integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),   -- at most one account, enforced by the database
     username      text NOT NULL,
     password_hash text NOT NULL,
     created_at    timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE sessions (
     token_hash  text PRIMARY KEY,                 -- SHA-256 of the cookie value, never the value itself
     expires_at  timestamptz NOT NULL,
     created_at  timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE entries (
     id          uuid PRIMARY KEY,
     entry_at    timestamp NOT NULL,               -- date and time the entry is about (wall-clock, like the phone app)
     title       text NOT NULL DEFAULT '',
     body        text NOT NULL DEFAULT '',         -- plain text: search and previews
     body_rich   jsonb NOT NULL,                   -- Quill Delta: what gets rendered
     created_at  timestamptz NOT NULL DEFAULT now(),
     updated_at  timestamptz NOT NULL DEFAULT now(),
     deleted_at  timestamptz,                      -- soft delete
     sync_status text NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'synced'))
   );
   CREATE INDEX entries_live_by_time ON entries (entry_at DESC) WHERE deleted_at IS NULL;`,

  // 2: mood (1 awful … 5 great) and #tags taken from the text
  `ALTER TABLE entries ADD COLUMN mood smallint CHECK (mood BETWEEN 1 AND 5);
   ALTER TABLE entries ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
   CREATE INDEX entries_tags ON entries USING gin (tags);`,
];

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const AT = `to_char(entry_at, 'YYYY-MM-DD"T"HH24:MI') AS entry_at`;
const LIST = `id, ${AT}, title, mood, tags, left(body, 240) AS preview`;

function createDb(connectionString, { schema } = {}) {
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    // tests run each file in its own schema
    ...(schema ? { options: `-c search_path=${schema}` } : {}),
  });
  pool.on('error', (err) => console.error('database pool error:', err.message));

  async function migrate() {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(727001)'); // two app copies never migrate at once
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const { rows } = await client.query('SELECT coalesce(max(version), 0) AS v FROM schema_migrations');
      for (let v = rows[0].v + 1; v <= MIGRATIONS.length; v++) {
        await client.query('BEGIN');
        try {
          await client.query(MIGRATIONS[v - 1]);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [v]);
          await client.query('COMMIT');
          console.log(`database: applied migration ${v}`);
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
      client.release();
    }
  }

  const one = async (sql, params) => (await pool.query(sql, params)).rows[0] || null;
  const all = async (sql, params) => (await pool.query(sql, params)).rows;

  // Turns "100% _done_" into a LIKE pattern that matches those characters literally.
  const likePattern = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  return {
    pool,
    migrate,
    ping: () => pool.query('SELECT 1'),
    close: () => pool.end(),

    // ----- owner -----
    getOwner: () => one('SELECT username, password_hash FROM owner WHERE id = 1'),
    // false if an account already exists (the primary key makes this race-proof)
    async createOwner(username, passwordHash) {
      const r = await pool.query('INSERT INTO owner (id, username, password_hash) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING', [username, passwordHash]);
      return r.rowCount === 1;
    },

    // ----- sessions -----
    async createSession(ttlMs) {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query('DELETE FROM sessions WHERE expires_at < now()');
      await pool.query("INSERT INTO sessions (token_hash, expires_at) VALUES ($1, now() + $2 * interval '1 millisecond')", [sha256(token), ttlMs]);
      return token;
    },
    async sessionValid(token) {
      if (!token) return false;
      return Boolean(await one('SELECT 1 AS ok FROM sessions WHERE token_hash = $1 AND expires_at > now()', [sha256(token)]));
    },
    endSession: (token) => pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token || '')]),

    // ----- entries -----
    createEntry: ({ entryAt, title, body, bodyRich, mood, tags }) => one(
      'INSERT INTO entries (id, entry_at, title, body, body_rich, mood, tags) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [crypto.randomUUID(), entryAt, title, body, JSON.stringify(bodyRich), mood, tags]),
    getEntry: (id) => one(
      `SELECT id, ${AT}, title, body, body_rich, mood, tags, created_at, updated_at, sync_status
       FROM entries WHERE id = $1 AND deleted_at IS NULL`, [id]),
    async updateEntry(id, { entryAt, title, body, bodyRich, mood, tags }) {
      const r = await pool.query(
        `UPDATE entries SET entry_at = $2, title = $3, body = $4, body_rich = $5, mood = $6, tags = $7,
           updated_at = now(), sync_status = 'pending'
         WHERE id = $1 AND deleted_at IS NULL`, [id, entryAt, title, body, JSON.stringify(bodyRich), mood, tags]);
      return r.rowCount === 1;
    },
    async softDeleteEntry(id) {
      const r = await pool.query(
        "UPDATE entries SET deleted_at = now(), updated_at = now(), sync_status = 'pending' WHERE id = $1 AND deleted_at IS NULL", [id]);
      return r.rowCount === 1;
    },
    async restoreEntry(id) {
      const r = await pool.query(
        "UPDATE entries SET deleted_at = NULL, updated_at = now(), sync_status = 'pending' WHERE id = $1 AND deleted_at IS NOT NULL", [id]);
      return r.rowCount === 1;
    },
    listTrash: () => all(`SELECT ${LIST}, deleted_at FROM entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100`),

    // Search titles and text (and/or one tag), newest first, 20 per page.
    async listEntries({ q = '', tag = '', page = 1, perPage = 20 } = {}) {
      const params = [];
      let where = 'deleted_at IS NULL';
      if (q) {
        params.push(likePattern(q));
        where += ` AND (title ILIKE $${params.length} OR body ILIKE $${params.length})`;
      }
      if (tag) {
        params.push(tag);
        where += ` AND $${params.length} = ANY (tags)`;
      }
      const { total } = await one(`SELECT count(*)::int AS total FROM entries WHERE ${where}`, params);
      const pages = Math.max(1, Math.ceil(total / perPage));
      const current = Math.min(Math.max(1, page), pages);
      params.push(perPage, (current - 1) * perPage);
      const rows = await all(
        `SELECT ${LIST} FROM entries WHERE ${where}
         ORDER BY entry_at DESC, created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
      return { rows, total, page: current, pages };
    },

    // Days of a month that have entries: { '2026-12-03': { n: 2, mood: 4 } } (mood = rounded average)
    async daysWithEntries(year, month) {
      const rows = await all(
        `SELECT to_char(entry_at, 'YYYY-MM-DD') AS day, count(*)::int AS n, round(avg(mood))::int AS mood FROM entries
         WHERE deleted_at IS NULL AND entry_at >= make_date($1, $2, 1) AND entry_at < make_date($1, $2, 1) + interval '1 month'
         GROUP BY 1`, [year, month]);
      return Object.fromEntries(rows.map((r) => [r.day, { n: r.n, mood: r.mood }]));
    },
    entriesOnDay: (day) => all(
      `SELECT ${LIST} FROM entries
       WHERE deleted_at IS NULL AND entry_at >= $1::date AND entry_at < $1::date + 1
       ORDER BY entry_at`, [day]),

    // Same day and month in earlier years
    onThisDay: (today) => all(
      `SELECT ${LIST} FROM entries
       WHERE deleted_at IS NULL AND to_char(entry_at, 'MM-DD') = to_char($1::date, 'MM-DD') AND entry_at < date_trunc('year', $1::date)
       ORDER BY entry_at DESC LIMIT 5`, [today]),

    tagCounts: (limit = 20) => all(
      `SELECT t AS tag, count(*)::int AS n FROM entries, unnest(tags) AS t
       WHERE deleted_at IS NULL GROUP BY t ORDER BY n DESC, t LIMIT $1`, [limit]),

    // ----- insights -----
    totals: () => one(
      `SELECT count(*)::int AS entries,
              coalesce(sum(cardinality(regexp_split_to_array(nullif(btrim(body), ''), '\\s+'))), 0)::int AS words
       FROM entries WHERE deleted_at IS NULL`),
    activeDays: () => all(
      `SELECT to_char(entry_at, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM entries
       WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 1`),
    moodCounts: (sinceDay) => all(
      `SELECT mood, count(*)::int AS n FROM entries
       WHERE deleted_at IS NULL AND mood IS NOT NULL AND entry_at >= $1::date GROUP BY mood`, [sinceDay]),

    // Everything, including deleted entries, for the backup download
    exportAll: () => all(
      `SELECT id, ${AT}, title, body, body_rich, mood, tags, created_at, updated_at, deleted_at, sync_status
       FROM entries ORDER BY entry_at, created_at`),
  };
}

module.exports = { createDb, MIGRATIONS };
