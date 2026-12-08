// Recovery codes: made with the password, shown once, stored hashed, each works once.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipDb, testDb, start, signUp, cookieFrom } = require('./helpers');
const { newRecoveryCodes, normalizeCode, codeHash } = require('../src/auth');

test('codes are 16 easy-to-read characters in groups of 4, all different', () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) assert.match(c, /^[A-HJKMNP-TV-Z2-9]{4}(-[A-HJKMNP-TV-Z2-9]{4}){3}$/);
  assert.equal(normalizeCode(' k7qm 2xpa-9trd wh4c '), 'K7QM2XPA9TRDWH4C');
  assert.equal(codeHash('k7qm-2xpa-9trd-wh4c'), codeHash('K7QM2XPA9TRDWH4C'));
});

describe('recovery codes', { skip: skipDb }, () => {
  let t;
  let app;
  let cookie;
  let codes;
  const USER = { username: 'forgetful', password: 'first password 1' };
  const from = (ip) => ({ 'x-forwarded-for': ip });
  const recover = (code, password, ip = '10.5.0.1', username = USER.username) =>
    app.post('/recover', { username, code, password, confirm: password }, from(ip));

  before(async () => {
    t = await testDb();
    app = await start({ db: t.db });
    const res = await app.post('/signup', { ...USER, confirm: USER.password }, from('10.5.9.9'));
    assert.equal(res.headers.get('location'), '/account/recovery?new=1', 'sign up leads to recovery codes');
    cookie = cookieFrom(res);
  });
  after(async () => { await app.close(); await t.drop(); });

  test('without codes, the home page reminds you to make them', async () => {
    assert.match(await (await app.get('/', cookie)).text(), /Set up recovery codes/);
    assert.match(await (await app.get('/account/recovery?new=1', cookie)).text(), /Welcome!/);
  });

  test('making codes needs the password; they are shown once and stored only hashed', async () => {
    assert.equal((await app.post('/account/recovery', { password: 'wrong' }, { cookie })).status, 403);
    const res = await app.post('/account/recovery', { password: USER.password }, { cookie });
    assert.equal(res.status, 200);
    const html = await res.text();
    codes = [...html.matchAll(/<code>([A-Z0-9-]{19})<\/code>/g)].map((m) => m[1]);
    assert.equal(codes.length, 8);
    assert.match(html, /shown only this once/);

    const { rows } = await t.db.pool.query('SELECT code_hash FROM recovery_codes');
    assert.equal(rows.length, 8);
    for (const r of rows) assert.ok(!codes.some((c) => r.code_hash.includes(c.replace(/-/g, ''))), 'no plain code stored');
    assert.doesNotMatch(await (await app.get('/account/recovery', cookie)).text(), /<code>[A-Z0-9]{4}-/, 'not shown again');
    assert.doesNotMatch(await (await app.get('/', cookie)).text(), /Set up recovery codes/);
    assert.match(await (await app.get('/account', cookie)).text(), /8 of 8/);
  });

  test('the login page links to recovery', async () => {
    assert.match(await (await app.get('/login')).text(), /href="\/recover"/);
  });

  test('a code sets a new password, signs out every device, and works only once', async () => {
    const code = codes[0].toLowerCase().replace(/-/g, ' '); // typed sloppily
    const res = await recover(code, 'brand new password');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/account/recovery?recovered=1');
    assert.equal((await app.get('/', cookie)).status, 303, 'the old session ended');
    const fresh = cookieFrom(res);
    assert.match(await (await app.get('/account/recovery?recovered=1', fresh)).text(), /7 codes left/);

    assert.equal((await app.post('/login', USER, from('10.5.0.2'))).status, 401, 'old password is gone');
    assert.equal((await app.post('/login', { ...USER, password: 'brand new password' }, from('10.5.0.2'))).status, 303);
    assert.equal((await recover(codes[0], 'another new password')).status, 401, 'same code twice');
  });

  test('a wrong code, or a code of another user, is refused', async () => {
    await signUp(app, { username: 'other', password: 'other password 1' });
    assert.equal((await recover('AAAA-BBBB-CCCC-DDDD', 'some new password', '10.5.0.3')).status, 401);
    assert.equal((await recover(codes[1], 'some new password', '10.5.0.3', 'other')).status, 401);
    assert.equal((await recover(codes[1], 'short', '10.5.0.3')).status, 400, 'password rules still apply');
  });

  test('wrong codes count towards the same lockout as wrong passwords', async () => {
    const ip = '10.5.0.4';
    for (let i = 0; i < 4; i++) assert.equal((await recover('AAAA-BBBB-CCCC-DDDD', 'some new password', ip)).status, 401);
    assert.equal((await recover('AAAA-BBBB-CCCC-DDDD', 'some new password', ip)).status, 429);
    assert.equal((await recover(codes[1], 'some new password', ip)).status, 429, 'even a right code waits');
    assert.equal((await app.post('/login', { ...USER, password: 'brand new password' }, from(ip))).status, 429);
  });

  test('making new codes replaces the old ones', async () => {
    const login = await app.post('/login', { ...USER, password: 'brand new password' }, from('10.5.0.5'));
    const c = cookieFrom(login);
    await app.post('/account/recovery', { password: 'brand new password' }, { cookie: c });
    assert.equal((await recover(codes[2], 'yet another password', '10.5.0.6')).status, 401, 'old codes stop working');
  });
});
