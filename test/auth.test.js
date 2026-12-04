// First-visit setup, sign in, lockout and sign out, against a real PostgreSQL.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipDb, testDb, start, cookieFrom, OWNER, setupOwner } = require('./helpers');

describe('owner account', { skip: skipDb }, () => {
  let t;
  let app;
  before(async () => {
    t = await testDb();
    app = await start({ environment: 'staging', db: t.db });
  });
  after(async () => { await app.close(); await t.drop(); });

  const from = (ip) => ({ 'x-forwarded-for': ip }); // separate IPs so lockouts don't mix

  test('before setup, every page leads to /setup', async () => {
    for (const path of ['/', '/login', '/calendar']) {
      const res = await app.get(path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/setup');
    }
    const page = await app.get('/setup');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Create your account/);
  });

  test('setup checks the password', async () => {
    let res = await app.post('/setup', { username: 'owner', password: 'short', confirm: 'short' });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /at least 12/);
    res = await app.post('/setup', { username: 'owner', password: 'long enough pw 1', confirm: 'long enough pw 2' });
    assert.match(await res.text(), /not the same/);
  });

  test('setup creates the one account, stores only a bcrypt hash, and signs in', async () => {
    const cookie = await setupOwner(app);
    const owner = await t.db.getOwner();
    assert.equal(owner.username, 'owner');
    assert.match(owner.password_hash, /^\$2[aby]\$12\$/);
    assert.doesNotMatch(owner.password_hash, /correct horse/);
    assert.equal((await app.get('/', cookie)).status, 200);
  });

  test('after setup, /setup is closed for good', async () => {
    assert.equal((await app.get('/setup')).status, 303);
    const res = await app.post('/setup', { username: 'intruder', password: 'another long one', confirm: 'another long one' });
    assert.equal(res.status, 303);
    assert.equal((await t.db.getOwner()).username, 'owner');
  });

  test('screens redirect to /login when signed out', async () => {
    for (const path of ['/', '/calendar', '/entries/new', '/insights', '/trash', '/export.json']) {
      const res = await app.get(path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/login');
    }
  });

  test('wrong password is refused; right one signs in with a safe cookie', async () => {
    const bad = await app.post('/login', { username: 'owner', password: 'nope' }, from('10.0.0.1'));
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /Wrong username or password/);
    assert.equal(bad.headers.get('set-cookie'), null);

    const ok = await app.post('/login', OWNER, { ...from('10.0.0.2'), 'x-forwarded-proto': 'https' });
    assert.equal(ok.status, 303);
    const setCookie = ok.headers.get('set-cookie');
    for (const flag of ['HttpOnly', 'SameSite=Lax', 'Secure']) assert.match(setCookie, new RegExp(flag));
    assert.equal((await app.get('/', cookieFrom(ok))).status, 200);
  });

  test('a made-up session cookie is not accepted', async () => {
    assert.equal((await app.get('/', 'session=made-up-token')).status, 303);
  });

  test('5 wrong passwords lock that IP for a while', async () => {
    const ip = from('10.0.0.5');
    for (let i = 0; i < 4; i++) assert.equal((await app.post('/login', { username: 'owner', password: 'x' }, ip)).status, 401);
    assert.equal((await app.post('/login', { username: 'owner', password: 'x' }, ip)).status, 429);
    const locked = await app.post('/login', OWNER, ip);
    assert.equal(locked.status, 429);
    assert.match(await locked.text(), /Too many wrong passwords/);
    assert.equal((await app.post('/login', OWNER, from('10.0.0.6'))).status, 303);
  });

  test('forms posted from another site are blocked', async () => {
    const res = await app.post('/login', OWNER, { ...from('10.0.0.7'), origin: 'https://evil.example' });
    assert.equal(res.status, 403);
  });

  test('logout ends the session on the server too', async () => {
    const cookie = cookieFrom(await app.post('/login', OWNER, from('10.0.0.8')));
    const res = await app.post('/logout', {}, { cookie });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await app.get('/', cookie)).status, 303, 'old cookie no longer works');
  });
});

describe('setup code', { skip: skipDb }, () => {
  let t;
  let app;
  before(async () => {
    t = await testDb();
    app = await start({ db: t.db, setupCode: 'let-me-in-123' });
  });
  after(async () => { await app.close(); await t.drop(); });

  test('when SETUP_CODE is set, /setup needs it', async () => {
    assert.match(await (await app.get('/setup')).text(), /Setup code/);
    const wrong = await app.post('/setup', { setup_code: 'guess', ...OWNER, confirm: OWNER.password });
    assert.equal(wrong.status, 403);
    assert.equal(await t.db.getOwner(), null);
    const right = await app.post('/setup', { setup_code: 'let-me-in-123', ...OWNER, confirm: OWNER.password });
    assert.equal(right.status, 303);
  });
});
