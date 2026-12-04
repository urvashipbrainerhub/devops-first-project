// Mood, #tags, On this day, trash, insights and backup.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { streaks, heatmap, extractTags, greeting } = require('../src/insights');
const { skipDb, testDb, start, setupOwner, delta } = require('./helpers');

test('tags are found in text, lower-cased, without duplicates', () => {
  assert.deepEqual(extractTags('Trip with #Family to #goa-2026. #family again, mail a#b, url x.com/#anchor'), ['family', 'goa-2026']);
  assert.deepEqual(extractTags('#नमस्ते #café #ગુજરાતી'), ['नमस्ते', 'café', 'ગુજરાતી']);
});

test('streaks count days in a row, and today can still continue yesterday\'s', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-30', '2026-12-01', '2026-12-02'];
  assert.deepEqual(streaks(days, '2026-12-03'), { current: 3, longest: 3, wroteToday: false });
  assert.deepEqual(streaks([...days, '2026-12-03'], '2026-12-03'), { current: 4, longest: 4, wroteToday: true });
  assert.equal(streaks(days, '2026-12-05').current, 0);
});

test('heatmap has 53 weeks starting on a Monday, with nothing after today', () => {
  const h = heatmap({ '2026-12-01': 1, '2026-12-02': 5 }, '2026-12-03');
  assert.equal(h.cells.length, 53 * 7);
  assert.equal(new Date(`${h.cells[0].day}T00:00:00Z`).getUTCDay(), 1);
  assert.equal(h.cells.find((c) => c.day === '2026-12-02').level, 4);
  assert.ok(h.cells.filter((c) => c.future).every((c) => c.day > '2026-12-03'));
  assert.equal(greeting(8), 'Good morning');
});

describe('journal features', { skip: skipDb }, () => {
  let t;
  let app;
  let cookie;
  before(async () => {
    t = await testDb();
    app = await start({ db: t.db, timeZone: 'UTC', now: () => Date.parse('2026-12-03T08:00:00Z') });
    cookie = await setupOwner(app);
  });
  after(async () => { await app.close(); await t.drop(); });

  const save = async (form) => {
    const res = await app.post('/entries', form, { cookie });
    assert.equal(res.status, 303);
    return res.headers.get('location').match(/\/entries\/([0-9a-f-]{36})/)[1];
  };

  test('mood and #tags are saved and shown', async () => {
    const id = await save({ entry_at: '2026-12-02T20:00', title: 'Beach day', mood: '5', body_rich: delta('Swam with #Family at #goa') });
    const row = await t.db.getEntry(id);
    assert.equal(row.mood, 5);
    assert.deepEqual(row.tags, ['family', 'goa']);
    const html = await (await app.get(`/entries/${id}`, cookie)).text();
    assert.match(html, /😄 Great/);
    assert.match(html, /href="\/\?tag=family"/);
    // a bad mood value is ignored, not stored
    const id2 = await save({ entry_at: '2026-12-01T20:00', title: 'Odd', mood: '9', body_rich: delta('x') });
    assert.equal((await t.db.getEntry(id2)).mood, null);
  });

  test('filter by tag, and the tag list counts entries', async () => {
    await save({ entry_at: '2026-11-28T09:00', title: 'Work', mood: '2', body_rich: delta('Long #work day') });
    const html = await (await app.get('/?tag=work', cookie)).text();
    assert.match(html, /1 entry/);
    assert.match(html, /Long #work day/);
    assert.doesNotMatch(html, /Beach day/);
    const home = await (await app.get('/', cookie)).text();
    assert.match(home, /#family <span class="muted">1<\/span>/);
  });

  test('home shows a greeting and the writing streak', async () => {
    const html = await (await app.get('/', cookie)).text();
    assert.match(html, /Good morning\./);
    assert.match(html, /<strong>2<\/strong> day streak/); // 1 and 2 December
  });

  test('On this day shows the same date in earlier years', async () => {
    await save({ entry_at: '2025-12-03T10:00', title: 'A year ago', body_rich: delta('old memory') });
    await save({ entry_at: '2026-12-03T07:00', title: 'Today itself', body_rich: delta('now') });
    const html = await (await app.get('/', cookie)).text();
    const side = html.slice(html.indexOf('On this day'));
    assert.match(side, /A year ago/);
    assert.doesNotMatch(side.slice(0, side.indexOf('</section>')), /Today itself/);
  });

  test('calendar colours days by mood', async () => {
    const html = await (await app.get('/calendar?month=2026-12', cookie)).text();
    assert.match(html, /mood-bg-5[^>]*aria-label="Wednesday, 2 December 2026, 1 entry, mood Great"/);
  });

  test('trash: deleted entries can be restored', async () => {
    const id = await save({ entry_at: '2026-11-20T09:00', title: 'Oops', body_rich: delta('keep me') });
    await app.post(`/entries/${id}/delete`, {}, { cookie });
    let html = await (await app.get('/trash', cookie)).text();
    assert.match(html, /Oops/);
    const res = await app.post(`/entries/${id}/restore`, {}, { cookie });
    assert.equal(res.status, 303);
    assert.equal((await t.db.getEntry(id)).title, 'Oops');
    html = await (await app.get('/trash', cookie)).text();
    assert.match(html, /The trash is empty/);
    assert.equal((await app.post(`/entries/${id}/restore`, {}, { cookie })).status, 404);
  });

  test('insights add up words, streaks and moods', async () => {
    const html = await (await app.get('/insights', cookie)).text();
    assert.match(html, /Current streak/);
    assert.match(html, /3 days/); // 1, 2 and 3 December
    assert.match(html, /Words written/);
    assert.match(html, /class="hm hm-1" title="Thursday, 3 December 2026: 1 entry"/);
    assert.match(html, /#work/);
  });

  test('backup downloads every entry as JSON, including deleted ones', async () => {
    const id = await save({ entry_at: '2026-10-01T09:00', title: 'Gone', body_rich: delta('bye') });
    await app.post(`/entries/${id}/delete`, {}, { cookie });
    const res = await app.get('/export.json', cookie);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="journal-2026-12-03\.json"/);
    const data = await res.json();
    assert.equal(data.app, 'journal');
    const gone = data.entries.find((e) => e.id === id);
    assert.ok(gone.deleted_at);
    assert.deepEqual(Object.keys(gone).sort(), ['body', 'body_rich', 'created_at', 'deleted_at', 'entry_at', 'id', 'mood', 'sync_status', 'tags', 'title', 'updated_at']);
    assert.equal((await app.get('/export.json')).status, 303, 'needs login');
  });
});
