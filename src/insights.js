// Small date helpers for streaks, the year heatmap and greetings.
// Days are "YYYY-MM-DD" strings in the journal's time zone.
const DAY_MS = 86400000;
const parseDay = (s) => new Date(`${s}T00:00:00Z`);
const toDay = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => toDay(new Date(parseDay(s).getTime() + n * DAY_MS));

// days: sorted, unique. A streak may still continue today if you wrote yesterday.
function streaks(days, today) {
  const set = new Set(days);
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = d;
  }
  let day = set.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (set.has(day)) { current += 1; day = addDays(day, -1); }
  return { current, longest, wroteToday: set.has(today) };
}

// A GitHub-style grid: one column per week (Monday first), ending this week.
function heatmap(counts, today, weeks = 53) {
  const weekday = (parseDay(today).getUTCDay() + 6) % 7;
  const start = addDays(today, -weekday - (weeks - 1) * 7);
  const level = (n) => (n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4);
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = addDays(start, i);
    const n = counts[day] || 0;
    cells.push({ day, n, level: level(n), future: day > today });
  }
  // label a column when its week starts a new month
  const months = [];
  let last = '';
  for (let w = 0; w < weeks; w++) {
    const m = cells[w * 7].day.slice(0, 7);
    months.push(m !== last ? parseDay(`${m}-01`).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }) : '');
    last = m;
  }
  return { cells, months, weeks };
}

function greeting(hour) {
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Good night';
}

// "#Work, #travel-2026" → ["work", "travel-2026"]
function extractTags(text) {
  const found = new Set();
  // \p{M} keeps vowel signs, so Gujarati/Hindi tags like #ગુજરાતી stay whole
  for (const m of String(text).matchAll(/(?:^|[^\p{L}\p{M}\p{N}_&/])#([\p{L}\p{M}\p{N}_-]{1,40})/gu)) {
    found.add(m[1].toLowerCase());
    if (found.size >= 20) break;
  }
  return [...found];
}

module.exports = { streaks, heatmap, greeting, extractTags, addDays };
