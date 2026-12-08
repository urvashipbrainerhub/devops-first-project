// Public endpoints the pipeline depends on. They work without a login and
// without a database (the Docker smoke test in CI runs the image with no database).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

let app;
before(async () => { app = await start({ environment: 'staging', db: null }); });
after(() => app.close());

test('GET /health reports ok', async () => {
  const res = await app.get('/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('GET /version returns version and environment', async () => {
  const body = await (await app.get('/version')).json();
  assert.equal(typeof body.version, 'string');
  assert.equal(body.environment, 'staging');
});

test('environment is "local" when APP_ENV is not set', async () => {
  const saved = process.env.APP_ENV;
  delete process.env.APP_ENV;
  const local = await start({ db: null });
  try {
    assert.equal((await (await local.get('/version')).json()).environment, 'local');
  } finally {
    await local.close();
    if (saved !== undefined) process.env.APP_ENV = saved;
  }
});

test('GET /ready is 503 without a database', async () => {
  const res = await app.get('/ready');
  assert.equal(res.status, 503);
  assert.equal((await res.json()).status, 'not ready');
});

test('journal pages explain that the database is missing', async () => {
  const res = await app.get('/');
  assert.equal(res.status, 503);
  assert.match(await res.text(), /DATABASE_URL/);
});

test('stylesheet, scripts and the Quill editor are served from this site', async () => {
  for (const [path, type] of [['/app.css', 'text/css'], ['/editor.js', 'javascript'], ['/vendor/quill/quill.js', 'javascript'], ['/vendor/quill/quill.snow.css', 'text/css']]) {
    const res = await app.get(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), new RegExp(type), path);
  }
});

test('each top-level CSS class is defined once (a second ".bar" once broke the header)', async () => {
  const css = await (await app.get('/app.css')).text();
  for (const name of ['bar', 'meter', 'top', 'nav', 'entries']) {
    const rules = css.match(new RegExp(`^\\.${name} \\{`, 'gm')) || [];
    assert.equal(rules.length, 1, `.${name} defined ${rules.length} times`);
  }
});

test('PUT is rejected with 405', async () => {
  const res = await fetch(`${app.base}/`, { method: 'PUT' });
  assert.equal(res.status, 405);
});

test('pages link static files with a content fingerprint, so a deploy never leaves stale CSS in browsers', async () => {
  const html = await (await app.get('/')).text();
  const [, v] = html.match(/href="\/app\.css\?v=([0-9a-f]{10})"/);
  assert.ok(html.includes(`src="/password.js?v=${v}"`), 'scripts carry the same fingerprint');
  const versioned = await app.get(`/app.css?v=${v}`);
  assert.match(versioned.headers.get('cache-control'), /max-age=31536000, immutable/);
  assert.equal((await app.get('/app.css')).headers.get('cache-control'), 'no-cache', 'unversioned: always check');
  assert.equal((await app.get('/app.css?v=old')).headers.get('cache-control'), 'no-cache');
});
