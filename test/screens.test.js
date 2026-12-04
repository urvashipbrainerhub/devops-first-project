// Journal entries, search and calendar, against a real PostgreSQL.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipDb, testDb, start, setupOwner, delta } = require('./helpers');

const UUID_PATH = /^\/entries\/([0-9a-f-]{36})\?saved=1$/;

describe('journal', { skip: skipDb }, () => {
  let t;
  let app;
  let cookie;
  before(async () => {
    t = await testDb();
    app = await start({
      environment: 'staging',
      db: t.db,
      timeZone: 'Asia/Kolkata',
      now: () => Date.parse('2026-12-03T06:00:00Z'), // 11:30 in India
    });
    cookie = await setupOwner(app);
  });
  after(async () => { await app.close(); await t.drop(); });

  const save = (form, path = '/entries') => app.post(path, form, { cookie });

  test('empty journal invites the first entry', async () => {
    assert.match(await (await app.get('/', cookie)).text(), /Write your first entry/);
  });

  test('new entry form defaults to now in the journal time zone, or the picked day', async () => {
    let html = await (await app.get('/entries/new', cookie)).text();
    assert.match(html, /value="2026-12-03T11:30"/);
    assert.match(html, /\/vendor\/quill\/quill\.js/);
    html = await (await app.get('/entries/new?date=2026-11-20', cookie)).text();
    assert.match(html, /value="2026-11-20T11:30"/);
  });

  test('create, read, edit and soft-delete an entry', async () => {
    const created = await save({ entry_at: '2026-12-03T09:15', title: 'First day', body_rich: delta('Shipped the journal', { bold: true }) });
    assert.equal(created.status, 303);
    const [, id] = created.headers.get('location').match(UUID_PATH);

    const page = await (await app.get(`/entries/${id}?saved=1`, cookie)).text();
    assert.match(page, /First day/);
    assert.match(page, /Saved\./);
    assert.match(page, /"bold":true/, 'the Delta is embedded for the viewer');
    assert.match(page, /Thu, 3 Dec 2026/);

    const row = await t.db.getEntry(id);
    assert.equal(row.body, 'Shipped the journal');
    assert.equal(row.sync_status, 'pending');

    assert.match(await (await app.get(`/entries/${id}/edit`, cookie)).text(), /Save changes/);
    assert.equal((await save({ entry_at: '2026-12-03T10:00', title: 'First day (edited)', body_rich: delta('More text') }, `/entries/${id}`)).status, 303);
    assert.equal((await t.db.getEntry(id)).title, 'First day (edited)');

    assert.match(await (await app.get(`/entries/${id}/delete`, cookie)).text(), /Move this entry to the trash\?/);
    assert.equal((await save({}, `/entries/${id}/delete`)).status, 303);
    assert.equal((await app.get(`/entries/${id}`, cookie)).status, 404);
    const { rows } = await t.db.pool.query('SELECT deleted_at, sync_status FROM entries WHERE id = $1', [id]);
    assert.ok(rows[0].deleted_at, 'row is kept with deleted_at set');
  });

  test('bad input is refused and the form keeps what was typed', async () => {
    let res = await save({ entry_at: '2026-02-30T10:00', title: 'Bad date', body_rich: delta('x') });
    assert.equal(res.status, 400);
    const html = await res.text();
    assert.match(html, /valid date/);
    assert.match(html, /value="Bad date"/);
    res = await save({ entry_at: '2026-12-01T10:00', title: '', body_rich: JSON.stringify({ ops: [{ insert: '\n' }] }) });
    assert.match(await res.text(), /title or some text/);
    res = await save({ entry_at: '2026-12-01T10:00', title: 'x', body_rich: 'not json' });
    assert.equal(res.status, 400);
    assert.equal((await app.get('/entries/not-a-uuid', cookie)).status, 404);
  });

  test('titles and text are escaped, never run', async () => {
    const res = await save({ entry_at: '2026-12-02T08:00', title: '<img src=x onerror=alert(1)>', body_rich: delta('</script><script>alert(1)</script>') });
    const [, id] = res.headers.get('location').match(UUID_PATH);
    const html = await (await app.get(`/entries/${id}`, cookie)).text();
    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /<\/script><script>alert/);
    assert.match(html, /\\u003c\/script>/);
  });

  test('search titles and text, 20 per page', async () => {
    for (let i = 1; i <= 23; i++) {
      await save({ entry_at: `2026-10-${String(i).padStart(2, '0')}T07:00`, title: `Run ${i}`, body_rich: delta(i === 7 ? 'went to the beach' : 'morning run 5 km') });
    }
    let html = await (await app.get('/?q=beach', cookie)).text();
    assert.match(html, /1 entry matching/);
    assert.match(html, /Run 7/);
    html = await (await app.get('/?q=morning', cookie)).text();
    assert.match(html, /22 entries matching/);
    assert.match(html, /Page 1 of 2/);
    assert.equal((html.match(/class="entry-card"/g) || []).length, 20);
    html = await (await app.get('/?q=morning&page=2', cookie)).text();
    assert.equal((html.match(/class="entry-card"/g) || []).length, 2);
    html = await (await app.get('/?q=100%25', cookie)).text();
    assert.match(html, /No entries match/, '% is searched literally, not as a wildcard');
  });

  test('calendar marks days with entries and lists a picked day', async () => {
    let html = await (await app.get('/calendar?month=2026-10', cookie)).text();
    assert.match(html, /October 2026/);
    assert.match(html, /aria-label="Wednesday, 7 October 2026, 1 entry"/);
    assert.equal((html.match(/has-entries/g) || []).length, 23);
    html = await (await app.get('/calendar?month=2026-10&day=2026-10-07', cookie)).text();
    assert.match(html, /Run 7/);
    assert.match(html, /\/entries\/new\?date=2026-10-07/);
    html = await (await app.get('/calendar', cookie)).text();
    assert.match(html, /December 2026/);
    assert.match(html, /is-today/);
  });

  test('the removed ops screens are gone', async () => {
    for (const path of ['/system', '/pipeline', '/environments']) assert.equal((await app.get(path, cookie)).status, 404, path);
    const html = await (await app.get('/', cookie)).text();
    assert.doesNotMatch(html, /href="\/(system|pipeline|environments)"/);
  });

  test('/ready says ready when the database works', async () => {
    const res = await app.get('/ready');
    assert.equal(res.status, 200);
  });
});
