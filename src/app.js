const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const auth = require('./auth');
const views = require('./views');
const { cleanDelta, plainText, DeltaError } = require('./delta');
const { createDb } = require('./db');
const insights = require('./insights');
const prompts = require('./prompts');

const startedAt = new Date();
const version = process.env.APP_VERSION || require('../package.json').version;

// Static files: our own, plus the Quill editor served from node_modules (no CDN).
const PUBLIC = path.join(__dirname, 'public');
const QUILL = path.join(__dirname, '..', 'node_modules', 'quill', 'dist');
const STATIC = {
  '/app.css': [PUBLIC, 'app.css', 'text/css'],
  '/editor.js': [PUBLIC, 'editor.js', 'text/javascript'],
  '/viewer.js': [PUBLIC, 'viewer.js', 'text/javascript'],
  '/password.js': [PUBLIC, 'password.js', 'text/javascript'],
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

// Fingerprint of all static files. Pages link "/app.css?v=<fingerprint>", so a deploy that
// changes a file also changes its URL, and browsers fetch the new one at once instead of
// using a stale copy from their cache. Versioned URLs can then be cached for a year.
const ASSET_VERSION = (() => {
  const hash = crypto.createHash('sha256');
  for (const p of Object.keys(STATIC)) hash.update(p).update(staticFile(p));
  return hash.digest('hex').slice(0, 10);
})();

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

// New accounts: 3–32 letters, digits, dot, dash or underscore. Passwords: 12–72 characters (72 is bcrypt's limit).
function checkNewAccount(username, password, confirm) {
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) return 'Username: 3–32 letters, numbers, dots, dashes or underscores.';
  return checkNewPassword(password, confirm);
}
function checkNewPassword(password, confirm) {
  if (password.length < 12) return 'Use a password of at least 12 characters.';
  if (password.length > 72) return 'Use at most 72 characters (a bcrypt limit).';
  if (password !== confirm) return 'The two passwords are not the same.';
  return null;
}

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
  // SIGNUPS=closed stops new accounts (for example during abuse); existing users can still sign in.
  const signupsOpen = options.signups ?? (env.SIGNUPS || 'open') !== 'closed';
  const appInfo = {
    assetVersion: ASSET_VERSION,
    version,
    environment: options.environment || env.APP_ENV || 'local',
    repo: options.repo || env.APP_REPO || 'urvashipbrainerhub/devops-first-project',
    startedAt,
  };

  const db = options.db !== undefined ? options.db : env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
  const limiter = auth.createLoginLimiter({ now });
  const signupLimiter = auth.createLoginLimiter({ max: 5, windowMs: 60 * 60 * 1000, now }); // 5 new accounts per IP per hour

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

  async function signIn(req, res, userId, to = '/') {
    const token = await db.createSession(userId, SESSION_MS);
    return redirect(res, to, { 'Set-Cookie': cookie(req, token, SESSION_MS / 1000) });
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

  async function entryOr404(j, id) {
    const entry = UUID.test(id) ? await j.getEntry(id) : null;
    if (!entry) throw new HttpError(404, 'That entry does not exist or was deleted.');
    return entry;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    const method = req.method;
    let info = appInfo; // gets the username once someone is signed in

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
      res.writeHead(200, { 'Content-Type': `${STATIC[pathname][2]}; charset=utf-8`, 'Cache-Control': url.searchParams.get('v') === ASSET_VERSION ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(staticFile(pathname));
    }
    if (method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

    if (method !== 'GET' && method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (method === 'POST' && !sameOrigin(req)) throw new HttpError(403, 'This form was sent from another site.');

    // Everything below needs the database.
    await dbReady();
    const token = readCookie(req, COOKIE);
    const user = await db.sessionUser(token);
    if (user) info = { ...appInfo, username: user.username };

    // The old one-owner setup page now leads to sign up.
    if (pathname === '/setup') return redirect(res, user ? '/' : '/signup');

    // ----- create an account -----
    if (pathname === '/signup') {
      if (user) return redirect(res, '/');
      const ip = clientIp(req);
      if (!signupsOpen) return sendHtml(res, method === 'GET' ? 200 : 403, views.signupPage({ info, closed: true }));
      if (method === 'GET') return sendHtml(res, 200, views.signupPage({ info }));
      const form = await readForm(req, 4096);
      const username = (form.get('username') || '').trim();
      const password = form.get('password') || '';
      const fail = (error, status = 400) => sendHtml(res, status, views.signupPage({ info, username, error }));
      const wait = signupLimiter.secondsLocked(ip);
      if (wait) return fail(`Too many new accounts from your network. Try again in ${Math.ceil(wait / 60)} min.`, 429);
      const problem = checkNewAccount(username, password, form.get('confirm') || '');
      if (problem) return fail(problem);
      const created = await db.createUser(username, await auth.hashPassword(password));
      if (!created) return fail('That username is taken. Pick another one.', 409);
      signupLimiter.fail(ip); // counts accounts made, not mistakes
      console.log('user account created');
      return signIn(req, res, created.id, '/account/recovery?new=1');
    }

    // ----- forgot password: a one-time recovery code sets a new one -----
    if (pathname === '/recover') {
      if (user) return redirect(res, '/account/recovery');
      const ip = clientIp(req);
      if (method === 'GET') return sendHtml(res, 200, views.recoverPage({ info, locked: limiter.secondsLocked(ip) }));
      const locked = limiter.secondsLocked(ip);
      if (locked) return sendHtml(res, 429, views.recoverPage({ info, locked }), { 'Retry-After': String(locked) });
      const form = await readForm(req, 4096);
      const username = (form.get('username') || '').trim();
      const fail = (error, status = 400) => sendHtml(res, status, views.recoverPage({ info, username, error, locked: limiter.secondsLocked(ip) }));
      const problem = checkNewPassword(form.get('password') || '', form.get('confirm') || '');
      if (problem) return fail(problem);
      const found = username ? await db.findUser(username) : null;
      const ok = found && auth.normalizeCode(form.get('code')).length === 16
        && (await db.recoverAccount(found.id, auth.codeHash(form.get('code')), await auth.hashPassword(form.get('password'))));
      if (!ok) {
        limiter.fail(ip); // shares the lockout with wrong passwords
        return fail("That username and recovery code don't match, or the code was already used.", limiter.secondsLocked(ip) ? 429 : 401);
      }
      limiter.reset(ip);
      console.log('account recovered with a recovery code');
      return signIn(req, res, found.id, '/account/recovery?recovered=1');
    }

    // ----- sign in / out -----
    if (pathname === '/login') {
      if (method === 'GET') {
        if (user) return redirect(res, '/');
        return sendHtml(res, 200, views.loginPage({ info, signupsOpen, deleted: url.searchParams.has('deleted'), locked: limiter.secondsLocked(clientIp(req)) }));
      }
      const ip = clientIp(req);
      const locked = limiter.secondsLocked(ip);
      if (locked) return sendHtml(res, 429, views.loginPage({ info, signupsOpen, locked }), { 'Retry-After': String(locked) });
      const form = await readForm(req, 4096);
      const username = (form.get('username') || '').trim();
      const found = username ? await db.findUser(username) : null;
      // Always run bcrypt, even for an unknown username, so the timing gives nothing away.
      const passOk = await auth.verifyPassword(form.get('password') || '', found ? found.password_hash : auth.DUMMY_HASH);
      if (found && passOk) {
        limiter.reset(ip);
        return signIn(req, res, found.id);
      }
      const left = limiter.fail(ip);
      const lockedNow = limiter.secondsLocked(ip);
      return sendHtml(res, lockedNow ? 429 : 401, views.loginPage({
        info, signupsOpen, username, locked: lockedNow,
        error: `Wrong username or password.${left > 0 && left < 3 ? ` ${left} attempt${left === 1 ? '' : 's'} left.` : ''}`,
      }));
    }
    if (pathname === '/logout') {
      if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      if (token) await db.endSession(token);
      return redirect(res, '/login', { 'Set-Cookie': cookie(req, '', 0) });
    }

    // ----- everything else: signed-in users, each in their own journal -----
    if (!user) return method === 'GET' ? redirect(res, '/login') : sendJson(res, 401, { error: 'Sign in first' });
    const page = (status, html) => sendHtml(res, status, html);
    const j = db.journal(user.id);

    // ----- account: change password, delete account -----
    if (pathname === '/account' && method === 'GET') {
      const [account, totals, codes] = await Promise.all([db.getUser(user.id), j.totals(), db.recoveryCodesLeft(user.id)]);
      return page(200, views.accountPage({ info, account, totals, codes, done: url.searchParams.get('done') }));
    }
    // Recovery codes: shown once, right after they are made. Making new ones needs the password,
    // so someone with a stolen session can't make codes for themselves.
    if (pathname === '/account/recovery') {
      const codes = await db.recoveryCodesLeft(user.id);
      const flags = { fresh: url.searchParams.has('new'), recovered: url.searchParams.has('recovered') };
      if (method === 'GET') return page(200, views.recoveryPage({ info, codes, ...flags }));
      const form = await readForm(req, 4096);
      const account = await db.getUser(user.id);
      if (!(await auth.verifyPassword(form.get('password') || '', account.password_hash))) {
        return page(403, views.recoveryPage({ info, codes, error: 'Your password is not right.' }));
      }
      const plain = auth.newRecoveryCodes();
      await db.replaceRecoveryCodes(user.id, plain.map(auth.codeHash));
      return page(200, views.recoveryPage({ info, codes: { left: plain.length, total: plain.length }, plain }));
    }

    if (pathname === '/account/password' && method === 'POST') {
      const form = await readForm(req, 4096);
      const account = await db.getUser(user.id);
      const fail = async (error, status = 400) => page(status, views.accountPage({ info, account, totals: await j.totals(), passwordError: error }));
      if (!(await auth.verifyPassword(form.get('current') || '', account.password_hash))) return fail('Your current password is not right.', 403);
      const problem = checkNewPassword(form.get('password') || '', form.get('confirm') || '');
      if (problem) return fail(problem);
      await db.changePassword(user.id, await auth.hashPassword(form.get('password')), token);
      return redirect(res, '/account?done=password');
    }
    if (pathname === '/account/delete' && method === 'POST') {
      const form = await readForm(req, 4096);
      const account = await db.getUser(user.id);
      const ok = form.get('confirm_username') === account.username
        && (await auth.verifyPassword(form.get('password') || '', account.password_hash));
      if (!ok) return page(403, views.accountPage({ info, account, totals: await j.totals(), deleteError: 'Type your username exactly and your current password.' }));
      await db.deleteUser(user.id);
      console.log('user account deleted');
      return redirect(res, '/login?deleted=1', { 'Set-Cookie': cookie(req, '', 0) });
    }

    const localNowStr = localNow(timeZone, now());
    const today = localNowStr.slice(0, 10);

    if (pathname === '/' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
      const tagParam = (url.searchParams.get('tag') || '').trim().toLowerCase();
      const tag = /^[\p{L}\p{M}\p{N}_-]{1,40}$/u.test(tagParam) ? tagParam : '';
      const pageNo = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
      const [result, onThisDay, tags, days, codes] = await Promise.all([
        j.listEntries({ q, tag, page: pageNo }),
        j.onThisDay(today),
        j.tagCounts(20),
        j.activeDays(),
        db.recoveryCodesLeft(user.id),
      ]);
      const streak = insights.streaks(days.map((d) => d.day), today);
      const promptNo = prompts.promptIndex(today);
      const hero = { today, greeting: insights.greeting(Number(localNowStr.slice(11, 13))), prompt: { n: promptNo, text: prompts.PROMPTS[promptNo] }, ...streak };
      return page(200, views.journalPage({ info, q, tag, result, hero, onThisDay, tags, needsCodes: codes.left === 0 }));
    }

    if (pathname === '/insights' && method === 'GET') {
      const since = insights.addDays(today, -29);
      const [totals, days, moods, tags] = await Promise.all([j.totals(), j.activeDays(), j.moodCounts(since), j.tagCounts(30)]);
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
      return page(200, views.trashPage({ info, now: now(), rows: await j.listTrash() }));
    }

    // Backup: every entry (deleted ones too) as JSON, downloaded as a file
    if (pathname === '/export.json' && method === 'GET') {
      const entries = await j.exportAll();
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
      if (!UUID.test(restore[1]) || !(await j.restoreEntry(restore[1]))) throw new HttpError(404, 'That entry is not in the trash.');
      return redirect(res, `/entries/${restore[1]}?saved=1`);
    }

    if (pathname === '/entries/new' && method === 'GET') {
      const day = url.searchParams.get('date');
      const date = day && validDay(day) ? day : null;
      const entryAt = date ? `${date}T${localNowStr.slice(11)}` : localNowStr;
      // ?template=gratitude or ?prompt=3 fills the editor with a starting point
      const start = prompts.starter({ template: url.searchParams.get('template'), prompt: url.searchParams.get('prompt') });
      const starters = {
        date, active: start.key, todayPrompt: prompts.promptIndex(today),
        templates: Object.entries(prompts.TEMPLATES).map(([id, t]) => ({ id, name: t.name, emoji: t.emoji })),
      };
      return page(200, views.entryFormPage({ info, mode: 'new', entry: { entry_at: entryAt, title: start.title, body_rich: start.body }, draftKey: start.key, starters }));
    }
    if (pathname === '/entries' && method === 'POST') {
      const form = await readForm(req, 1024 * 1024);
      const { draft, entry, error } = entryFromForm(form);
      if (error) {
        const draftKey = /^(t-[a-z]{1,20}|p-\d{1,3})$/.test(form.get('draft_key') || '') ? form.get('draft_key') : '';
        return page(400, views.entryFormPage({ info, mode: 'new', entry: draft, error, draftKey }));
      }
      const { id } = await j.createEntry(entry);
      return redirect(res, `/entries/${id}?saved=1`);
    }

    const m = pathname.match(/^\/entries\/([^/]+)(\/edit|\/delete)?$/);
    if (m) {
      const [, id, action = ''] = m;
      const entry = await entryOr404(j, id);
      if (method === 'GET' && action === '') return page(200, views.entryPage({ info, entry, saved: url.searchParams.has('saved') }));
      if (method === 'GET' && action === '/edit') return page(200, views.entryFormPage({ info, mode: 'edit', entry }));
      if (method === 'GET' && action === '/delete') return page(200, views.deletePage({ info, entry }));
      if (method === 'POST' && action === '') {
        const { draft, entry: changes, error } = entryFromForm(await readForm(req, 1024 * 1024));
        if (error) return page(400, views.entryFormPage({ info, mode: 'edit', entry: { ...draft, id }, error }));
        await j.updateEntry(id, changes);
        return redirect(res, `/entries/${id}?saved=1`);
      }
      if (method === 'POST' && action === '/delete') {
        await j.softDeleteEntry(id);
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
        j.daysWithEntries(year, month),
        selected ? j.entriesOnDay(selected) : [],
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
        return sendHtml(res, err.status, views.messagePage({ info: appInfo, title: titles[err.status] || 'Error', text: err.message }));
      }
      console.error(err);
      sendHtml(res, 500, views.messagePage({ info: appInfo, title: 'Something went wrong', text: 'The error was logged on the server.' }));
    });
  });
  server.on('close', () => { if (db && options.db === undefined) db.close().catch(() => {}); });
  return server;
}

module.exports = { createApp, localNow };
