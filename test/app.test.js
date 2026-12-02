const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

test('GET / returns a greeting', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match((await res.json()).message, /DevOps/);
});

test('GET /health reports ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('GET /version returns a version string', async () => {
  const body = await (await fetch(`${base}/version`)).json();
  assert.equal(typeof body.version, 'string');
});

test('unknown route returns 404', async () => {
  const res = await fetch(`${base}/nope`);
  assert.equal(res.status, 404);
});

test('POST is rejected with 405', async () => {
  const res = await fetch(`${base}/`, { method: 'POST' });
  assert.equal(res.status, 405);
});

test('GET /version says "local" when APP_ENV is not set', async () => {
  const saved = process.env.APP_ENV;
  delete process.env.APP_ENV;
  try {
    const app = createApp().listen(0);
    await new Promise((r) => app.once('listening', r));
    const body = await (await fetch(`http://localhost:${app.address().port}/version`)).json();
    app.close();
    assert.equal(body.environment, 'local');
  } finally {
    if (saved !== undefined) process.env.APP_ENV = saved;
  }
});

test('GET /version and / report the environment they run in', async () => {
  const app = createApp({ environment: 'staging' }).listen(0);
  await new Promise((r) => app.once('listening', r));
  const port = app.address().port;
  const version = await (await fetch(`http://localhost:${port}/version`)).json();
  const home = await (await fetch(`http://localhost:${port}/`)).json();
  app.close();
  assert.equal(version.environment, 'staging');
  assert.equal(home.environment, 'staging');
});
