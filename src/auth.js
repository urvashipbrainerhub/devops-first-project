// Password hashing (bcrypt) and the login rate limit.
// The account itself and the sessions live in the database (see db.js).
const bcrypt = require('bcryptjs');

const COST = 12; // ~250 ms per hash: fine for one login, slow for someone guessing

const hashPassword = (password) => bcrypt.hash(String(password), COST);

async function verifyPassword(password, hash) {
  if (!hash) return false;
  try { return await bcrypt.compare(String(password), hash); } catch { return false; }
}

// A hash of a random password, compared against when the username is wrong,
// so a wrong username takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync(require('node:crypto').randomBytes(16).toString('hex'), COST);

// 5 wrong passwords from one IP = locked for 15 minutes (kept in memory).
function createLoginLimiter({ max = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const failures = new Map(); // key -> { count, until }
  return {
    secondsLocked(key) {
      const f = failures.get(key);
      if (!f || f.count < max) return 0;
      const left = f.until - now();
      if (left <= 0) { failures.delete(key); return 0; }
      return Math.ceil(left / 1000);
    },
    fail(key) {
      if (failures.size > 10000) failures.clear(); // never grow without limit
      const f = failures.get(key);
      const count = !f || f.until <= now() ? 1 : f.count + 1;
      failures.set(key, { count, until: now() + windowMs });
      return max - count; // attempts left
    },
    reset(key) { failures.delete(key); },
  };
}

// ----- recovery codes -----
// 16 characters from 30 easy-to-read ones (no 0/O, 1/I/L, U) = about 78 bits of chance,
// far too many to guess, so a plain SHA-256 is enough to store them (unlike passwords).
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const crypto = require('node:crypto');

function newRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () => {
    const raw = Array.from({ length: 16 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    return raw.match(/.{4}/g).join('-');
  });
}
// "k7qm 2xpa-9trd wh4c" and "K7QM-2XPA-9TRD-WH4C" are the same code
const normalizeCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeHash = (code) => crypto.createHash('sha256').update(`recovery:${normalizeCode(code)}`).digest('hex');

module.exports = { hashPassword, verifyPassword, DUMMY_HASH, createLoginLimiter, COST, newRecoveryCodes, normalizeCode, codeHash };
