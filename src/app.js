const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const auth = require('./auth');
const views = require('./views');
const { cleanDelta, plainText, DeltaError } = require('./delta');
const { createDb } = require('./db');
const insights = require('./insights');

const startedAt = new Date();
const version = process.env.APP_VERSION || require('../package.json').version;

// Static files: our own, plus the Quill editor served from node_modules (no CDN).
const PUBLIC = path.join(__dirname, 'public');
const QUILL = path.join(__dirname, '..', 'node_modules', 'quill', 'dist');
const STATIC = {
  '/app.css': [PUBLIC, 'app.css', 'text/css'],
  '/editor.js': [PUBLIC, 'editor.js', 'text/javascript'],
  '/viewer.js': [PUBLIC, 'viewer.js', 'text/javascript'],
  '/vendor/quill/quill.js': [QUILL, 'quill.js', 'text/javascript'],
  '/vendor/quill/quill.snow.css': [QUILL, 'quill.snow.css', 'text/css'],
};
const staticCache = new Map();
function staticFile(pathname) {
  if (!staticCache.has(pathname)) {
    const [dir, file] = STATIC[pathname];
    staticCache.set(pathname, fs.readFileSync(path.join(dir, file)));
  }
  return staticCache.get(pathname);
}

const COOKIE = 'session';
const SESSION_MS = 8 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Sent with every HTML page. Scripts only from this site; Quill sets colours with
// style attributes, which is why style-src-attr allows inline styles (not scripts).
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'no-store',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
function sendHtml(res, status, html, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS, ...extra });
  res.end(html);
}
function redirect(res, location, extra = {}) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...extra });
  res.end();
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// Render ends HTTPS at its proxy and says so in X-Forwarded-Proto.
const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https';
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;

// Every form post must come from our own pages (blocks cross-site request forgery).
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // older browsers; the SameSite=Lax cookie still protects us
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

function readForm(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

const sameText = (a, b) => {
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

// Wall-clock "now" in the journal's time zone, as "YYYY-MM-DDTHH:MM".
function localNow(timeZone, now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const validDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const validDateTime = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && validDay(s.slice(0, 10)) && +s.slice(11, 13) < 24 && +s.slice(14) < 60;

function createApp(options = {}) {
  const env = process.env;
  const now = options.now || Date.now;
  const timeZone = options.timeZone || env.APP_TIMEZONE || 'UTC';
  const setupCode = options.setupCode ?? env.SETUP_CODE ?? '';
  const info = {
    version,
    environment: options.environment || env.APP_ENV || 'local',
    repo: options.repo || env.APP_REPO || 'urvashipbrainerhub/devops-first-project',
    startedAt,
  };

  const db = options.db !== undefined ? options.db : env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
  const limiter = auth.createLoginLimiter({ now });

  // Migrations run once; if the database is down, the next request tries again (at most every 10 s).
  let ready = null;
  let failedAt = 0;
  function dbReady() {
    if (!db) return Promise.reject(new HttpError(503, 'No database is configured. Set DATABASE_URL.'));
    if (!ready || (failedAt && now() - failedAt > 10000)) {
      failedAt = 0;
      ready = db.migrate().catch((err) => {
        failedAt = now();
        console.error('database not ready:', err.message);
        throw new HttpError(503, 'The database is not reachable right now. Try again in a moment.');
      });
    }
    return ready;
  }
  if (db && options.migrateOnStart !== false) dbReady().catch(() => {});

  const cookie = (req, value, maxAge) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

  async function signIn(req, res) {
    const token = await db.createSession(SESSION_MS);
    return redirect(res, '/', { 'Set-Cookie': cookie(req, token, SESSION_MS / 1000) });
  }

  // ---------- entries ----------
  function entryFromForm(form) {
    const entryAt = (form.get('entry_at') || '').trim();
    const title = (form.get('title') || '').trim().slice(0, 200);
    const raw = form.get('body_rich') || '';
    const moodRaw = form.get('mood') || '';
    const mood = /^[1-5]$/.test(moodRaw) ? Number(moodRaw) : null;
    const draft = { entry_at: entryAt, title, mood, body_rich: null };
    if (!raw) return { draft, error: 'The editor did not send any text. Is JavaScript turned on?' };
    let bodyRich;
    try { bodyRich = cleanDelta(raw); } catch (err) {
      if (err instanceof DeltaError) return { draft, error: err.message };
      throw err;
    }
    draft.body_rich = bodyRich;
    if (!validDateTime(entryAt)) return { draft, error: 'Pick a valid date and time.' };
    const body = plainText(bodyRich);
    if (!title && !body) return { draft, error: 'Write a title or some text.' };
    const tags = insights.extractTags(`${title}\n${body}`);
    return { draft, entry: { entryAt, title, body, bodyRich, mood, tags } };
  }

  async function entryOr404(id) {
    const entry = UUID.test(id) ? await db.getEntry(id) : null;
    if (!entry) throw new HttpError(404, 'That entry does not exist or was deleted.');
    return entry;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    const method = req.method;

    // ----- public: Docker, Render and the deploy pipeline use these -----
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
    }
    if (method === 'GET' && pathname === '/version') {
      return sendJson(res, 200, { version: info.version, environment: info.environment });
    }
    // Readiness: can this copy serve the journal? (database reachable and migrated)
    if (method === 'GET' && pathname === '/ready') {
      try { await dbReady(); await db.ping(); return sendJson(res, 200, { status: 'ready' }); } catch (err) {
        return sendJson(res, 503, { status: 'not ready', reason: err.message });
      }
    }
    if (method === 'GET' && STATIC[pathname]) {
      res.writeHead(200, { 'Content-Type': `${STATIC[pathname][2]}; charset=utf-8`, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      return res.end(staticFile(pathname));
    }
    if (method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

    if (method !== 'GET' && method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (method === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'This form was sent from another site.');

    // Everything below needs the database.
    await dbReady();
    const owner = await db.getOwner();
    const token = readCookie(req, COOKIE);
    const signedIn = Boolean(owner && token && (await db.sessionValid(token)));

    // ----- first visit: create the one owner account -----
    if (pathname === '/setup') {
      if (owner) return redirect(res, signedIn ? '/' : '/login');
      const needsCode = Boolean(setupCode);
      if (method === 'GET') return sendHtml(res, 200, views.setupPage({ info, needsCode }));
      const form = await readForm(req, 4096);
      const username = (form.get('username') || '').trim();
      const password = form.get('password') || '';
      const fail = (error, status = 400) => sendHtml(res, status, views.setupPage({ info, needsCode, username, error }));
      if (needsCode && !sameText(form.get('setup_code') || '', setupCode)) return fail('Wrong setup code.', 403);
      if (!/^[\w.@-]{1,64}$/.test(username)) return fail('Username: 1–64 letters, numbers, dots, dashes or @.');
      if (password.length < 12) return fail('Use a password of at least 12 characters.');
      if (password.length > 72) return fail('Use at most 72 characters (a bcrypt limit).');
      if (password !== form.get('confirm')) return fail('The two passwords are not the same.');
      if (!(await db.createOwner(username, await auth.hashPassword(password)))) return redirect(res, '/login');
      console.log('owner account created');
      return signIn(req, res);
    }
    if (!owner) return redirect(res, '/setup');

    // ----- sign in / out -----
    if (pathname === '/login') {
      if (method === 'GET') {
        if (signedIn) return redirect(res, '/');
        return sendHtml(res, 200, views.loginPage({ info, locked: limiter.secondsLocked(clientIp(req)) }));
      }
      const ip = clientIp(req);
      const locked = limiter.secondsLocked(ip);
      if (locked) return sendHtml(res, 429, views.loginPage({ info, locked }), { 'Retry-After': String(locked) });
      const form = await readForm(req, 4096);
      const username = (form.get('username') || '').trim();
      const userOk = sameText(username, owner.username);
      // Always run bcrypt, even for a wrong username, so the timing gives nothing away.
      const passOk = await auth.verifyPassword(form.get('password') || '', userOk ? owner.password_hash : auth.DUMMY_HASH);
      if (userOk && passOk) {
        limiter.reset(ip);
        return signIn(req, res);
      }
      const left = limiter.fail(ip);
      const lockedNow = limiter.secondsLocked(ip);
      return sendHtml(res, lockedNow ? 429 : 401, views.loginPage({
        info, username, locked: lockedNow,
        error: `Wrong username or password.${left > 0 && left < 3 ? ` ${left} attempt${left === 1 ? '' : 's'} left.` : ''}`,
      }));
    }
    if (pathname === '/logout') {
      if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      if (token) await db.endSession(token);
      return redirect(res, '/login', { 'Set-Cookie': cookie(req, '', 0) });
    }

    // ----- everything else: owner only -----
    if (!signedIn) return method === 'GET' ? redirect(res, '/login') : sendJson(res, 401, { error: 'Sign in first' });
    const page = (status, html) => sendHtml(res, status, html);

    const localNowStr = localNow(timeZone, now());
    const today = localNowStr.slice(0, 10);

    if (pathname === '/' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
      const tagParam = (url.searchParams.get('tag') || '').trim().toLowerCase();
      const tag = /^[\p{L}\p{M}\p{N}_-]{1,40}$/u.test(tagParam) ? tagParam : '';
      const pageNo = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
      const [result, onThisDay, tags, days] = await Promise.all([
        db.listEntries({ q, tag, page: pageNo }),
        db.onThisDay(today),
        db.tagCounts(20),
        db.activeDays(),
      ]);
      const streak = insights.streaks(days.map((d) => d.day), today);
      const hero = { today, greeting: insights.greeting(Number(localNowStr.slice(11, 13))), ...streak };
      return page(200, views.journalPage({ info, q, tag, result, hero, onThisDay, tags }));
    }

    if (pathname === '/insights' && method === 'GET') {
      const since = insights.addDays(today, -29);
      const [totals, days, moods, tags] = await Promise.all([db.totals(), db.activeDays(), db.moodCounts(since), db.tagCounts(30)]);
      const counts = Object.fromEntries(days.map((d) => [d.day, d.n]));
      const moodTotal = moods.reduce((s, m) => s + m.n, 0);
      const avgMood = moodTotal ? moods.reduce((s, m) => s + m.mood * m.n, 0) / moodTotal : 0;
      return page(200, views.insightsPage({
        info, totals, moods, tags, avgMood,
        activeDays: days.length,
        streak: insights.streaks(days.map((d) => d.day), today),
        heat: insights.heatmap(counts, today),
      }));
    }

    if (pathname === '/trash' && method === 'GET') {
      return page(200, views.trashPage({ info, now: now(), rows: await db.listTrash() }));
    }

    // Backup: every entry (deleted ones too) as JSON, downloaded as a file
    if (pathname === '/export.json' && method === 'GET') {
      const entries = await db.exportAll();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="journal-${today}.json"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(JSON.stringify({ app: 'journal', exportedAt: new Date(now()).toISOString(), environment: info.environment, version: 2, entries }, null, 2));
    }

    const restore = pathname.match(/^\/entries\/([^/]+)\/restore$/);
    if (restore && method === 'POST') {
      if (!UUID.test(restore[1]) || !(await db.restoreEntry(restore[1]))) throw new HttpError(404, 'That entry is not in the trash.');
      return redirect(res, `/entries/${restore[1]}?saved=1`);
    }

    if (pathname === '/entries/new' && method === 'GET') {
      const day = url.searchParams.get('date');
      const entryAt = day && validDay(day) ? `${day}T${localNowStr.slice(11)}` : localNowStr;
      return page(200, views.entryFormPage({ info, mode: 'new', entry: { entry_at: entryAt, title: '' } }));
    }
    if (pathname === '/entries' && method === 'POST') {
      const { draft, entry, error } = entryFromForm(await readForm(req, 1024 * 1024));
      if (error) return page(400, views.entryFormPage({ info, mode: 'new', entry: draft, error }));
      const { id } = await db.createEntry(entry);
      return redirect(res, `/entries/${id}?saved=1`);
    }

    const m = pathname.match(/^\/entries\/([^/]+)(\/edit|\/delete)?$/);
    if (m) {
      const [, id, action = ''] = m;
      const entry = await entryOr404(id);
      if (method === 'GET' && action === '') return page(200, views.entryPage({ info, entry, saved: url.searchParams.has('saved') }));
      if (method === 'GET' && action === '/edit') return page(200, views.entryFormPage({ info, mode: 'edit', entry }));
      if (method === 'GET' && action === '/delete') return page(200, views.deletePage({ info, entry }));
      if (method === 'POST' && action === '') {
        const { draft, entry: changes, error } = entryFromForm(await readForm(req, 1024 * 1024));
        if (error) return page(400, views.entryFormPage({ info, mode: 'edit', entry: { ...draft, id }, error }));
        await db.updateEntry(id, changes);
        return redirect(res, `/entries/${id}?saved=1`);
      }
      if (method === 'POST' && action === '/delete') {
        await db.softDeleteEntry(id);
        return redirect(res, '/');
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });

    if (pathname === '/calendar') {
      const dayParam = url.searchParams.get('day');
      const selected = dayParam && validDay(dayParam) ? dayParam : null;
      const monthParam = url.searchParams.get('month');
      const monthKey = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : (selected || today).slice(0, 7);
      const [year, month] = monthKey.split('-').map(Number);
      const [days, dayEntries] = await Promise.all([
        db.daysWithEntries(year, month),
        selected ? db.entriesOnDay(selected) : [],
      ]);
      return page(200, views.calendarPage({ info, year, month, days, selected, dayEntries, today }));
    }

    throw new HttpError(404, `There is nothing at ${pathname}.`);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.destroy();
      if (err instanceof HttpError) {
        const titles = { 403: 'Blocked', 404: 'Not found', 413: 'Too large', 503: 'Journal unavailable' };
        return sendHtml(res, err.status, views.messagePage({ info, title: titles[err.status] || 'Error', text: err.message }));
      }
      console.error(err);
      sendHtml(res, 500, views.messagePage({ info, title: 'Something went wrong', text: 'The error was logged on the server.' }));
    });
  });
  server.on('close', () => { if (db && options.db === undefined) db.close().catch(() => {}); });
  return server;
}

module.exports = { createApp, localNow };
