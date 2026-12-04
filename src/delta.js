// Quill Delta checks. The browser sends the editor's Delta; the server never trusts it:
// only text inserts and the formats our toolbar offers are kept, and the plain-text
// body (for search and previews) is rebuilt here from the Delta.

const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v);
const ALLOWED = {
  // inline
  bold: (v) => v === true,
  italic: (v) => v === true,
  underline: (v) => v === true,
  strike: (v) => v === true,
  color: hex,
  background: hex,
  link: (v) => typeof v === 'string' && /^(https?:|mailto:)/i.test(v) && v.length < 2000,
  // whole line
  header: (v) => [1, 2, 3].includes(v),
  list: (v) => ['ordered', 'bullet', 'checked', 'unchecked'].includes(v),
  blockquote: (v) => v === true,
  align: (v) => ['center', 'right', 'justify'].includes(v),
  indent: (v) => Number.isInteger(v) && v >= 1 && v <= 8,
};

class DeltaError extends Error {}

// Returns a clean Delta { ops: [...] } or throws DeltaError.
function cleanDelta(input) {
  let delta = input;
  if (typeof delta === 'string') {
    try { delta = JSON.parse(delta); } catch { throw new DeltaError('The entry text could not be read.'); }
  }
  if (!delta || !Array.isArray(delta.ops)) throw new DeltaError('The entry text could not be read.');
  if (delta.ops.length > 20000) throw new DeltaError('The entry is too long.');
  const ops = [];
  for (const op of delta.ops) {
    if (!op || typeof op.insert !== 'string') continue; // images, videos and other embeds are dropped
    const clean = { insert: op.insert };
    if (op.attributes && typeof op.attributes === 'object') {
      const attrs = {};
      for (const [k, v] of Object.entries(op.attributes)) if (ALLOWED[k] && ALLOWED[k](v)) attrs[k] = v;
      if (Object.keys(attrs).length) clean.attributes = attrs;
    }
    ops.push(clean);
  }
  // a Quill document always ends with a newline
  if (!ops.length || !ops[ops.length - 1].insert.endsWith('\n')) ops.push({ insert: '\n' });
  return { ops };
}

const plainText = (delta) => delta.ops.map((op) => op.insert).join('').replace(/\n{3,}/g, '\n\n').trim();

module.exports = { cleanDelta, plainText, DeltaError };
