// Writing prompts and entry templates.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { PROMPTS, TEMPLATES, promptIndex, starter } = require('../src/prompts');
const { cleanDelta } = require('../src/delta');
const { skipDb, testDb, start, signUp, delta } = require('./helpers');

describe('prompts (no database)', () => {
  test('same prompt all day, the next one tomorrow, always in range', () => {
    assert.equal(promptIndex('2026-12-10'), promptIndex('2026-12-10'));
    assert.equal(promptIndex('2026-12-11'), (promptIndex('2026-12-10') + 1) % PROMPTS.length);
    for (const day of ['1970-01-01', '1969-12-31', '2026-02-28', '2099-12-31']) {
      const n = promptIndex(day);
      assert.ok(Number.isInteger(n) && n >= 0 && n < PROMPTS.length, `${day} -> ${n}`);
    }
  });

  test('every template survives the server-side Delta check unchanged', () => {
    for (const [id, t] of Object.entries(TEMPLATES)) {
      assert.deepEqual(cleanDelta({ ops: t.body }), { ops: t.body }, id);
    }
  });

  test('starter: template, prompt, or blank for anything unknown', () => {
    assert.equal(starter({ template: 'gratitude' }).title, 'Grateful for');
    assert.equal(starter({ template: 'gratitude' }).key, 't-gratitude');
    assert.equal(starter({ prompt: '0' }).body.ops[0].insert, PROMPTS[0]);
    assert.equal(starter({ prompt: '0' }).key, 'p-0');
    for (const bad of [{ template: 'nope' }, { template: '__proto__' }, { template: 'toString' }, { prompt: '-1' }, { prompt: String(PROMPTS.length) }, { prompt: '1e1' }, { prompt: '' }, {}]) {
      assert.deepEqual(starter(bad), { key: '', title: '', body: null }, JSON.stringify(bad));
    }
  });
});

describe('prompts and templates in the app', { skip: skipDb }, () => {
  let t;
  let app;
  let cookie;
  before(async () => {
    t = await testDb();
    app = await start({ db: t.db, timeZone: 'Asia/Kolkata', now: () => Date.parse('2026-12-10T06:00:00Z') });
    cookie = await signUp(app, { username: 'writer', password: 'correct horse battery' });
  });
  after(async () => { await app.close(); await t.drop(); });

  const n = promptIndex('2026-12-10');
  const html = async (path) => (await app.get(path, cookie)).text();

  test("home page shows today's prompt with a link to write about it", async () => {
    const page = await html('/');
    assert.match(page, /Today's prompt/);
    assert.ok(page.includes(`href="/entries/new?prompt=${n}"`));
    assert.ok(page.includes(PROMPTS[n].replace(/'/g, '&#39;')));
  });

  test('new entry offers starting points; blank is the default', async () => {
    const page = await html('/entries/new');
    assert.match(page, /aria-label="Start from"/);
    assert.match(page, /class="starter is-active" href="\/entries\/new"/);
    assert.match(page, /href="\/entries\/new\?template=gratitude"/);
    assert.match(page, /data-draft-key="new"/);
  });

  test('a template fills the title and editor, with its own draft key', async () => {
    const page = await html('/entries/new?template=review');
    assert.match(page, /name="title" maxlength="200" value="Daily review"/);
    assert.match(page, /What went well/);
    assert.match(page, /data-draft-key="new:t-review"/);
    assert.match(page, /name="draft_key" value="t-review"/);
  });

  test('a prompt starts the entry with the question as a quote', async () => {
    const page = await html(`/entries/new?prompt=${n}`);
    assert.match(page, /"blockquote":true/);
    assert.match(page, new RegExp(`data-draft-key="new:p-${n}"`));
  });

  test('a picked day is kept when switching starting points', async () => {
    const page = await html('/entries/new?date=2026-11-20&template=workout');
    assert.match(page, /value="2026-11-20T11:30"/);
    assert.match(page, /href="\/entries\/new\?date=2026-11-20&amp;template=gratitude"/);
    assert.match(page, /href="\/entries\/new\?date=2026-11-20"/);
  });

  test('unknown template or prompt gives a normal blank entry', async () => {
    for (const q of ['template=%3Cscript%3E', 'template=__proto__', 'prompt=999', 'prompt=abc']) {
      const page = await html(`/entries/new?${q}`);
      assert.equal((await app.get(`/entries/new?${q}`, cookie)).status, 200);
      assert.match(page, /data-draft-key="new"/, q);
      assert.doesNotMatch(page, /<script>/, q);
    }
  });

  test('a failed save keeps the draft key; a bad one is ignored', async () => {
    let res = await app.post('/entries', { entry_at: 'not a date', title: 'x', body_rich: delta('hi'), draft_key: 't-gratitude' }, { cookie });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /data-draft-key="new:t-gratitude"/);
    res = await app.post('/entries', { entry_at: 'not a date', title: 'x', body_rich: delta('hi'), draft_key: '"><b>' }, { cookie });
    assert.match(await res.text(), /data-draft-key="new"/);
  });

  test('an entry saved from a template gets its tags', async () => {
    const body = JSON.stringify({ ops: [...TEMPLATES.workout.body.slice(0, -1), { insert: 'Ran 5k #workout\n' }] });
    const res = await app.post('/entries', { entry_at: '2026-12-10T08:00', title: 'Workout', body_rich: body }, { cookie });
    assert.equal(res.status, 303);
    const id = res.headers.get('location').match(/entries\/([0-9a-f-]{36})/)[1];
    assert.deepEqual((await t.getEntry(id)).tags, ['workout']);
  });
});
