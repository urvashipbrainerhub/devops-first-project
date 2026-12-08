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

  // 3: many users. The old single owner becomes the first user and keeps every entry.
  // Not backwards compatible: an app image older than this migration can't use the
  // database any more, so rolling back past it needs a database restore too.
  `CREATE TABLE users (
     id            uuid PRIMARY KEY,
     username      text NOT NULL,
     password_hash text NOT NULL,
     created_at    timestamptz NOT NULL DEFAULT now()
   );
   CREATE UNIQUE INDEX users_username ON users (lower(username));   -- "Neel" and "neel" are the same user
   INSERT INTO users (id, username, password_hash, created_at)
     SELECT gen_random_uuid(), username, password_hash, created_at FROM owner;

   ALTER TABLE entries ADD COLUMN user_id uuid REFERENCES users (id) ON DELETE CASCADE;
   UPDATE entries SET user_id = (SELECT id FROM users LIMIT 1);
   DELETE FROM entries WHERE user_id IS NULL;     -- only if there was no owner: nobody could sign in to see them
   ALTER TABLE entries ALTER COLUMN user_id SET NOT NULL;
   DROP INDEX entries_live_by_time;
   CREATE INDEX entries_live_by_user ON entries (user_id, entry_at DESC) WHERE deleted_at IS NULL;

   DELETE FROM sessions;                          -- everybody signs in once more
   ALTER TABLE sessions ADD COLUMN user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE;
   DROP TABLE owner;`,

  // 4: one-time recovery codes (only their SHA-256 is stored), for a forgotten password
  `CREATE TABLE recovery_codes (
     user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     code_hash  text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     used_at    timestamptz,
     PRIMARY KEY (user_id, code_hash)
   );`,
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

  // Applies the migrations not yet run (tests can stop at an older one with `to`).
  async function migrate({ to = MIGRATIONS.length } = {}) {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(727001)'); // two app copies never migrate at once
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const { rows } = await client.query('SELECT coalesce(max(version), 0) AS v FROM schema_migrations');
      for (let v = rows[0].v + 1; v <= to; v++) {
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
  const changed = async (sql, params) => (await pool.query(sql, params)).rowCount > 0;

  // Turns "100% _done_" into a LIKE pattern that matches those characters literally.
  const likePattern = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  // One user's journal. Every query starts with "user_id = $1", so no screen can
  // see or change another user's entries, even by guessing an entry id.
  function journal(userId) {
    const mine = 'user_id = $1 AND deleted_at IS NULL';
    return {
      createEntry: ({ entryAt, title, body, bodyRich, mood, tags }) => one(
        'INSERT INTO entries (id, user_id, entry_at, title, body, body_rich, mood, tags) VALUES ($2, $1, $3, $4, $5, $6, $7, $8) RETURNING id',
        [userId, crypto.randomUUID(), entryAt, title, body, JSON.stringify(bodyRich), mood, tags]),
      getEntry: (id) => one(
        `SELECT id, ${AT}, title, body, body_rich, mood, tags, created_at, updated_at, sync_status
         FROM entries WHERE ${mine} AND id = $2`, [userId, id]),
      updateEntry: (id, { entryAt, title, body, bodyRich, mood, tags }) => changed(
        `UPDATE entries SET entry_at = $3, title = $4, body = $5, body_rich = $6, mood = $7, tags = $8,
           updated_at = now(), sync_status = 'pending'
         WHERE ${mine} AND id = $2`, [userId, id, entryAt, title, body, JSON.stringify(bodyRich), mood, tags]),
      softDeleteEntry: (id) => changed(
        `UPDATE entries SET deleted_at = now(), updated_at = now(), sync_status = 'pending' WHERE ${mine} AND id = $2`, [userId, id]),
      restoreEntry: (id) => changed(
        `UPDATE entries SET deleted_at = NULL, updated_at = now(), sync_status = 'pending'
         WHERE user_id = $1 AND id = $2 AND deleted_at IS NOT NULL`, [userId, id]),
      listTrash: () => all(
        `SELECT ${LIST}, deleted_at FROM entries WHERE user_id = $1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100`, [userId]),

      // Search titles and text (and/or one tag), newest first, 20 per page.
      async listEntries({ q = '', tag = '', page = 1, perPage = 20 } = {}) {
        const params = [userId];
        let where = mine;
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
           WHERE ${mine} AND entry_at >= make_date($2, $3, 1) AND entry_at < make_date($2, $3, 1) + interval '1 month'
           GROUP BY 1`, [userId, year, month]);
        return Object.fromEntries(rows.map((r) => [r.day, { n: r.n, mood: r.mood }]));
      },
      entriesOnDay: (day) => all(
        `SELECT ${LIST} FROM entries
         WHERE ${mine} AND entry_at >= $2::date AND entry_at < $2::date + 1
         ORDER BY entry_at`, [userId, day]),

      // Same day and month in earlier years
      onThisDay: (today) => all(
        `SELECT ${LIST} FROM entries
         WHERE ${mine} AND to_char(entry_at, 'MM-DD') = to_char($2::date, 'MM-DD') AND entry_at < date_trunc('year', $2::date)
         ORDER BY entry_at DESC LIMIT 5`, [userId, today]),

      tagCounts: (limit = 20) => all(
        `SELECT t AS tag, count(*)::int AS n FROM entries, unnest(tags) AS t
         WHERE ${mine} GROUP BY t ORDER BY n DESC, t LIMIT $2`, [userId, limit]),

      // ----- insights -----
      totals: () => one(
        `SELECT count(*)::int AS entries,
                coalesce(sum(cardinality(regexp_split_to_array(nullif(btrim(body), ''), '\\s+'))), 0)::int AS words
         FROM entries WHERE ${mine}`, [userId]),
      activeDays: () => all(
        `SELECT to_char(entry_at, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM entries
         WHERE ${mine} GROUP BY 1 ORDER BY 1`, [userId]),
      moodCounts: (sinceDay) => all(
        `SELECT mood, count(*)::int AS n FROM entries
         WHERE ${mine} AND mood IS NOT NULL AND entry_at >= $2::date GROUP BY mood`, [userId, sinceDay]),

      // Everything of this user, including deleted entries, for the backup download
      exportAll: () => all(
        `SELECT id, ${AT}, title, body, body_rich, mood, tags, created_at, updated_at, deleted_at, sync_status
         FROM entries WHERE user_id = $1 ORDER BY entry_at, created_at`, [userId]),
    };
  }

  return {
    pool,
    migrate,
    journal,
    ping: () => pool.query('SELECT 1'),
    close: () => pool.end(),

    // ----- users -----
    findUser: (username) => one('SELECT id, username, password_hash FROM users WHERE lower(username) = lower($1)', [username]),
    getUser: (id) => one('SELECT id, username, password_hash, created_at FROM users WHERE id = $1', [id]),
    // null if the username is taken (the unique index makes this race-proof)
    createUser: (username, passwordHash) => one(
      'INSERT INTO users (id, username, password_hash) VALUES ($1, $2, $3) ON CONFLICT (lower(username)) DO NOTHING RETURNING id, username',
      [crypto.randomUUID(), username, passwordHash]),
    // New password; every other session of this user ends (other devices are signed out).
    async changePassword(userId, passwordHash, keepToken) {
      await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
      await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sha256(keepToken || '')]);
    },
    // ----- recovery codes (hashes in, never the codes themselves) -----
    async replaceRecoveryCodes(userId, codeHashes) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
        await client.query('INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])', [userId, codeHashes]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    recoveryCodesLeft: async (userId) => (await one(
      'SELECT count(*) FILTER (WHERE used_at IS NULL)::int AS left, count(*)::int AS total FROM recovery_codes WHERE user_id = $1', [userId])),
    // Uses up one code and sets the new password in one step; every session of the user ends.
    // false if the code is wrong or already used.
    async recoverAccount(userId, codeHash, passwordHash) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const used = await client.query(
          'UPDATE recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL', [userId, codeHash]);
        if (!used.rowCount) { await client.query('ROLLBACK'); return false; }
        await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
        await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    // Removes the user; their entries and sessions go with them (ON DELETE CASCADE).
    deleteUser: (userId) => changed('DELETE FROM users WHERE id = $1', [userId]),

    // ----- sessions -----
    async createSession(userId, ttlMs) {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query('DELETE FROM sessions WHERE expires_at < now()');
      await pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 millisecond')", [sha256(token), userId, ttlMs]);
      return token;
    },
    // The signed-in user for a cookie value, or null
    sessionUser: (token) => (token ? one(
      `SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]) : Promise.resolve(null)),
    endSession: (token) => pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token || '')]),
  };
}

module.exports = { createDb, MIGRATIONS };
