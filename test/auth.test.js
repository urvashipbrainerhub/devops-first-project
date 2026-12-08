// Sign up, sign in, lockout, sign out and the account page, against a real PostgreSQL.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipDb, testDb, start, cookieFrom, OWNER, signUp } = require('./helpers');

describe('accounts', { skip: skipDb }, () => {
  let t;
  let app;
  before(async () => {
    t = await testDb();
    app = await start({ environment: 'staging', db: t.db });
  });
  after(async () => { await app.close(); await t.drop(); });

  const from = (ip) => ({ 'x-forwarded-for': ip }); // separate IPs so lockouts don't mix
  const form = (username, password, confirm = password) => ({ username, password, confirm });

  test('signed out, every journal page leads to /login, which links to sign up', async () => {
    for (const path of ['/', '/calendar', '/entries/new', '/insights', '/trash', '/export.json', '/account']) {
      const res = await app.get(path);
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/login');
    }
    assert.match(await (await app.get('/login')).text(), /href="\/signup"/);
    assert.equal((await app.get('/setup')).headers.get('location'), '/signup', 'old setup links still work');
  });

  test('password fields have a show/hide eye button', async () => {
    for (const path of ['/login', '/signup', '/recover']) {
      const html = await (await app.get(path)).text();
      assert.match(html, /<span class="pw-wrap"><input id="password"[^>]*type="password"[^>]*><button class="pw-toggle" type="button" aria-label="Show password"/, path);
      assert.match(html, /<script src="\/password\.js\?v=[0-9a-f]{10}" defer>/, path);
    }
    assert.doesNotMatch(await (await app.get('/login')).text(), /id="username"[^>]*><button/, 'not on the username');
    const js = await app.get('/password.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
  });

  test('sign up checks the username and password', async () => {
    let res = await app.post('/signup', form('owner', 'short'), from('10.1.0.1'));
    assert.equal(res.status, 400);
    assert.match(await res.text(), /at least 12/);
    res = await app.post('/signup', form('owner', 'long enough pw 1', 'long enough pw 2'), from('10.1.0.1'));
    assert.match(await res.text(), /not the same/);
    res = await app.post('/signup', form('a b', 'long enough pw 1'), from('10.1.0.1'));
    assert.match(await res.text(), /3–32 letters/);
  });

  test('sign up creates an account, stores only a bcrypt hash, and signs in', async () => {
    const cookie = await signUp(app);
    const user = await t.db.findUser('owner');
    assert.match(user.password_hash, /^\$2[aby]\$12\$/);
    assert.doesNotMatch(user.password_hash, /correct horse/);
    const home = await (await app.get('/', cookie)).text();
    assert.match(home, /Signed in as <strong>owner<\/strong>/);
  });

  test('usernames are unique, whatever the capitals', async () => {
    const res = await app.post('/signup', form('OWNER', 'another long one'), from('10.1.0.2'));
    assert.equal(res.status, 409);
    assert.match(await res.text(), /taken/);
  });

  test('many people can have accounts', async () => {
    await signUp(app, { username: 'second.user', password: 'second user pw' });
    const res = await app.post('/login', { username: 'Second.User', password: 'second user pw' }, from('10.0.0.3'));
    assert.equal(res.status, 303, 'login ignores capitals in the username');
  });

  test('5 new accounts per network per hour', async () => {
    const ip = from('10.2.0.1');
    for (let i = 1; i <= 5; i++) assert.equal((await app.post('/signup', form(`bulk${i}`, 'bulk password 1'), ip)).status, 303);
    const res = await app.post('/signup', form('bulk6', 'bulk password 1'), ip);
    assert.equal(res.status, 429);
    assert.equal(await t.db.findUser('bulk6'), null);
  });

  test('wrong password is refused; right one signs in with a safe cookie', async () => {
    const bad = await app.post('/login', { username: 'owner', password: 'nope' }, from('10.0.0.1'));
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /Wrong username or password/);
    assert.equal(bad.headers.get('set-cookie'), null);
    const unknown = await app.post('/login', { username: 'nobody', password: 'nope' }, from('10.0.0.1'));
    assert.match(await unknown.text(), /Wrong username or password/, 'same message: no hint which usernames exist');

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

  test('changing the password needs the current one and signs out other devices', async () => {
    const user = { username: 'mover', password: 'first password 1' };
    const laptop = await signUp(app, user);
    const phone = cookieFrom(await app.post('/login', user, from('10.0.0.9')));
    const change = (current) => app.post('/account/password', { current, password: 'second password 2', confirm: 'second password 2' }, { cookie: laptop });

    assert.equal((await change('wrong one')).status, 403);
    const res = await change(user.password);
    assert.equal(res.status, 303);
    assert.match(await (await app.get('/account?done=password', laptop)).text(), /Password changed/);
    assert.equal((await app.get('/', phone)).status, 303, 'the phone was signed out');
    assert.equal((await app.post('/login', user, from('10.0.0.10'))).status, 401, 'old password no longer works');
    assert.equal((await app.post('/login', { ...user, password: 'second password 2' }, from('10.0.0.10'))).status, 303);
  });
});

describe('closed sign up', { skip: skipDb }, () => {
  let t;
  let app;
  before(async () => {
    t = await testDb();
    app = await start({ db: t.db, signups: false });
  });
  after(async () => { await app.close(); await t.drop(); });

  test('SIGNUPS=closed stops new accounts', async () => {
    assert.match(await (await app.get('/signup')).text(), /Sign up is closed/);
    const res = await app.post('/signup', { ...OWNER, confirm: OWNER.password });
    assert.equal(res.status, 403);
    assert.equal(await t.db.findUser(OWNER.username), null);
    assert.doesNotMatch(await (await app.get('/login')).text(), /href="\/signup"/);
  });
});
