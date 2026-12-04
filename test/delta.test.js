const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cleanDelta, plainText, DeltaError } = require('../src/delta');

test('keeps toolbar formats and plain text', () => {
  const d = cleanDelta({ ops: [
    { insert: 'Title' }, { insert: '\n', attributes: { header: 1 } },
    { insert: 'bold', attributes: { bold: true, color: '#e60000' } }, { insert: ' and done' },
    { insert: '\n', attributes: { list: 'checked', align: 'center' } },
  ] });
  assert.deepEqual(d.ops[1].attributes, { header: 1 });
  assert.deepEqual(d.ops[2].attributes, { bold: true, color: '#e60000' });
  assert.deepEqual(d.ops[4].attributes, { list: 'checked', align: 'center' });
  assert.equal(plainText(d), 'Title\nbold and done');
});

test('drops embeds, unknown formats and unsafe values', () => {
  const d = cleanDelta(JSON.stringify({ ops: [
    { insert: { image: 'https://evil.example/x.png' } },
    { insert: 'hi', attributes: { link: 'javascript:alert(1)', color: 'red;background:url(x)', script: 'sub', bold: 'yes' } },
  ] }));
  assert.deepEqual(d.ops, [{ insert: 'hi' }, { insert: '\n' }]);
});

test('rejects things that are not a Delta', () => {
  assert.throws(() => cleanDelta('not json'), DeltaError);
  assert.throws(() => cleanDelta({ nope: [] }), DeltaError);
  assert.throws(() => cleanDelta({ ops: Array(20001).fill({ insert: 'x' }) }), DeltaError);
});
