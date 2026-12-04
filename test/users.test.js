// Many users: nobody can see or change another user's journal, and the move
// from the old one-owner database keeps every entry.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipDb, testDb, start, signUp, delta } = require('./helpers');

describe('each user has a private journal', { skip: skipDb }, () => {
  let t;
  let app;
  let alice;
  let bob;
  let aliceEntry;
  before(async () => {
    t = await testDb();
    app = await start({ db: t.db, timeZone: 'UTC', now: () => Date.parse('2026-12-04T09:00:00Z') });
    alice = await signUp(app, { username: 'alice', password: 'alice password 1' });
    bob = await signUp(app, { username: 'bob', password: 'bob password 12' });
    const res = await app.post('/entries', { entry_at: '2026-12-03T09:00', title: 'Alice secret', mood: '4', body_rich: delta('only for #alice eyes') }, { cookie: alice });
    aliceEntry = res.headers.get('location').match(/\/entries\/([0-9a-f-]{36})/)[1];
  });
  after(async () => { await app.close(); await t.drop(); });

  test('lists, search, tags, calendar and insights only show your own entries', async () => {
    assert.match(await (await app.get('/', alice)).text(), /Alice secret/);
    for (const path of ['/', '/?q=secret', '/?tag=alice', '/calendar?month=2026-12&day=2026-12-03', '/insights']) {
      const html = await (await app.get(path, bob)).text();
      assert.doesNotMatch(html, /Alice secret|only for/, path);
    }
    const bobHome = await (await app.get('/', bob)).text();
    assert.match(bobHome, /Your journal is empty/);
  });

  test('guessing the id of someone else\'s entry gives 404, for reading and for changing', async () => {
    for (const path of ['', '/edit', '/delete']) assert.equal((await app.get(`/entries/${aliceEntry}${path}`, bob)).status, 404, path);
    const edit = await app.post(`/entries/${aliceEntry}`, { entry_at: '2026-12-03T09:00', title: 'Hacked', body_rich: delta('x') }, { cookie: bob });
    assert.equal(edit.status, 404);
    assert.equal((await app.post(`/entries/${aliceEntry}/delete`, {}, { cookie: bob })).status, 404);
    assert.equal((await app.post(`/entries/${aliceEntry}/restore`, {}, { cookie: bob })).status, 404);
    const html = await (await app.get(`/entries/${aliceEntry}`, alice)).text();
    assert.match(html, /Alice secret/, 'still there, unchanged');
  });

  test('trash and backup only hold your own entries', async () => {
    await app.post(`/entries/${aliceEntry}/delete`, {}, { cookie: alice });
    assert.doesNotMatch(await (await app.get('/trash', bob)).text(), /Alice secret/);
    assert.match(await (await app.get('/trash', alice)).text(), /Alice secret/);
    assert.deepEqual((await (await app.get('/export.json', bob)).json()).entries, []);
    assert.equal((await (await app.get('/export.json', alice)).json()).entries.length, 1);
    await app.post(`/entries/${aliceEntry}/restore`, {}, { cookie: alice });
  });

  test('deleting an account removes its entries, and only its own', async () => {
    const carol = await signUp(app, { username: 'carol', password: 'carol password 1' });
    await app.post('/entries', { entry_at: '2026-12-03T10:00', title: 'Carol note', body_rich: delta('bye') }, { cookie: carol });
    let res = await app.post('/account/delete', { confirm_username: 'carol', password: 'wrong' }, { cookie: carol });
    assert.equal(res.status, 403);
    res = await app.post('/account/delete', { confirm_username: 'carol', password: 'carol password 1' }, { cookie: carol });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/login?deleted=1');
    assert.equal(await t.db.findUser('carol'), null);
    const { rows } = await t.db.pool.query("SELECT count(*)::int AS n FROM entries WHERE title = 'Carol note'");
    assert.equal(rows[0].n, 0);
    assert.equal((await app.get('/', carol)).status, 303, 'signed out');
    assert.match(await (await app.get('/', alice)).text(), /Alice secret/, 'other users are untouched');
  });
});

describe('upgrading a one-owner database', { skip: skipDb }, () => {
  let t;
  before(async () => { t = await testDb({ migrate: false }); });
  after(async () => { await t.drop(); });

  test('the owner becomes the first user and keeps every entry and password', async () => {
    await t.db.migrate({ to: 2 });
    const hash = await require('../src/auth').hashPassword('old owner password');
    await t.db.pool.query("INSERT INTO owner (username, password_hash) VALUES ('neel', $1)", [hash]);
    await t.db.pool.query("INSERT INTO entries (id, entry_at, title, body_rich) VALUES (gen_random_uuid(), '2026-12-01 08:00', 'Old entry', '{\"ops\":[{\"insert\":\"x\\n\"}]}')");
    await t.db.pool.query("INSERT INTO sessions (token_hash, expires_at) VALUES ('old', now() + interval '1 hour')");

    await t.db.migrate();

    const user = await t.db.findUser('neel');
    assert.equal(user.password_hash, hash, 'same password still works');
    const { rows } = await t.db.pool.query('SELECT title FROM entries WHERE user_id = $1', [user.id]);
    assert.deepEqual(rows, [{ title: 'Old entry' }]);
    const sessions = await t.db.pool.query('SELECT count(*)::int AS n FROM sessions');
    assert.equal(sessions.rows[0].n, 0, 'old sessions end; sign in once more');

    const app = await start({ db: t.db });
    try {
      assert.equal((await app.post('/login', { username: 'neel', password: 'old owner password' })).status, 303);
    } finally { await app.close(); }
  });
});
