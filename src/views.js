// HTML for every screen. Plain template strings, no framework.
// Rule: every value that goes into the page passes through esc().

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// JSON inside <script type="application/json">: "<" escaped so "</script>" can't end the block
const jsonBlock = (id, value) => `<script type="application/json" id="${id}">${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`;

const isSha = (v) => /^[0-9a-f]{40}$/.test(String(v));
const short = (v) => (isSha(v) ? String(v).slice(0, 7) : String(v ?? ''));
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

function timeAgo(date, now) {
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${plural(Math.round(s / 86400), 'day')} ago`;
}

const utc = (date) => `${new Date(date).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

// Entry times are wall-clock "YYYY-MM-DDTHH:MM" strings; format them without time zones.
const asUtc = (local) => new Date(`${local.length === 10 ? `${local}T00:00` : local}:00Z`);
const fmt = (local, opts) => asUtc(local).toLocaleString('en-GB', { timeZone: 'UTC', ...opts });
const entryDate = (local) => fmt(local, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const entryTime = (local) => fmt(local, { hour: '2-digit', minute: '2-digit', hour12: false });
const longDay = (day) => fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const MOODS = [
  { v: 1, e: '😞', l: 'Awful' },
  { v: 2, e: '🙁', l: 'Low' },
  { v: 3, e: '😐', l: 'Okay' },
  { v: 4, e: '🙂', l: 'Good' },
  { v: 5, e: '😄', l: 'Great' },
];
const moodOf = (v) => MOODS.find((m) => m.v === v);
const moodChip = (v) => (moodOf(v) ? `<span class="mood-chip mood-${v}" title="Mood: ${moodOf(v).l}">${moodOf(v).e}</span>` : '');
const tagChips = (tags, linked = false) => (tags || []).map((t) => (linked
  ? `<a class="tag" href="/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`
  : `<span class="tag">#${esc(t)}</span>`)).join('');

// ---------- icons (inline SVG, no icon font or CDN) ----------
const ICONS = {
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  chart: '<path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  trash: '<path d="M3 6h18M9 6V4h6v2M6 6l1 14h10l1-14"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5.5.5 2 1.5 3 2.5 3.5 0-3-1-5.5 0-8z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  menu: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
};
const icon = (name) => `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

function envBadge(environment) {
  const known = ['staging', 'production', 'local'].includes(environment) ? environment : 'other';
  return `<span class="env env-${known}">${esc(environment)}</span>`;
}

function commitLink(repo, sha) {
  return isSha(sha)
    ? `<a href="https://github.com/${esc(repo)}/commit/${esc(sha)}"><code>${esc(short(sha))}</code></a>`
    : `<code>${esc(sha)}</code>`;
}

const NAV = [
  ['/', 'Journal', 'book'],
  ['/calendar', 'Calendar', 'calendar'],
  ['/insights', 'Insights', 'chart'],
];
const navLink = (active) => ([href, label, ic]) =>
  `<a href="${href}"${href === active ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;

const BRAND = '<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/></svg></span>';

function layout({ title, body, info, signedIn, active, bodyClass = '', editor = false, scripts = [] }) {
  const asset = (p) => `${p}?v=${esc(info.assetVersion)}`; // see ASSET_VERSION in app.js
  const header = signedIn
    ? `<header class="top"><div class="wrap bar">
  <a class="brand" href="/">${BRAND}<span>Journal</span></a>
  <nav class="nav" aria-label="Main">${NAV.map(navLink(active)).join('')}</nav>
  <div class="who">${envBadge(info.environment)}
    <a class="btn btn-primary btn-sm" href="/entries/new">${icon('plus')}<span>New entry</span></a>
    <details class="menu"><summary class="btn btn-quiet btn-sm" aria-label="More">${icon('menu')}</summary>
      <div class="menu-list">
        <p class="menu-who small muted">Signed in as <strong>${esc(info.username)}</strong></p>
        <a href="/account"${active === '/account' ? ' aria-current="page"' : ''}>${icon('user')}Account</a>
        <a href="/trash"${active === '/trash' ? ' aria-current="page"' : ''}>${icon('trash')}Trash</a>
        <a href="/export.json">${icon('download')}Download backup</a>
        <form method="post" action="/logout"><button type="submit">${icon('logout')}Log out</button></form>
      </div></details></div>
</div></header>`
    : '';
  const quillCss = editor ? `<link rel="stylesheet" href="${asset('/vendor/quill/quill.snow.css')}">` : '';
  const quillJs = editor ? `<script src="${asset('/vendor/quill/quill.js')}" defer></script>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)} · Journal</title>
${quillCss}<link rel="stylesheet" href="${asset('/app.css')}">
${quillJs}${['/password.js', ...scripts].map((s) => `<script src="${asset(s)}" defer></script>`).join('')}
</head>
<body class="${bodyClass}">
${header}
<main class="wrap">
${body}
</main>
<footer class="wrap foot"><span>${commitLink(info.repo, info.version)} on ${esc(info.environment)}</span>
<span><a href="/health">/health</a> · <a href="/ready">/ready</a> · <a href="/version">/version</a> · <a href="https://github.com/${esc(info.repo)}">GitHub</a></span></footer>
</body>
</html>`;
}

function pageHead(title, subtitle, right = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${subtitle ? `<p class="muted">${subtitle}</p>` : ''}</div>${right}</div>`;
}

const alert = (kind, html) => (html ? `<div class="alert alert-${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${html}</div>` : '');

// ---------- Sign up and sign in ----------
// Password fields get an eye button. It stays hidden until /password.js runs,
// so without scripts there is no button that does nothing.
const eyeButton = (off) => `<button class="pw-toggle" type="button" aria-label="Show password" aria-pressed="false" hidden${off}>${icon('eye')}${icon('eyeOff')}</button>`;
const formFields = (fields, off = '') => fields.map((f) => {
  const input = `<input id="${f.name}" name="${f.name}" type="${f.type || 'text'}" autocomplete="${f.auto}" required${f.min ? ` minlength="${f.min}"` : ''}${f.max ? ` maxlength="${f.max}"` : ''} value="${esc(f.value || '')}"${f.focus ? ' autofocus' : ''}${off}>`;
  const field = f.type === 'password' ? `<span class="pw-wrap">${input}${eyeButton(off)}</span>` : input;
  return `<label for="${f.name}">${f.label}</label>
    ${field}${f.hint ? `<span class="small muted">${f.hint}</span>` : ''}`;
}).join('\n    ');

function authCard({ info, heading, intro, notice, fields, button, foot, action, disabled }) {
  const off = disabled ? ' disabled' : '';
  const form = fields ? `<form method="post" action="${action}" class="form">
    ${formFields(fields, off)}
    <button class="btn btn-primary btn-block" type="submit"${off}>${button}</button>
  </form>` : '';
  const body = `<div class="login"><div class="login-card">
  <div class="login-brand">${BRAND}<span>Journal</span>${envBadge(info.environment)}</div>
  <h1>${heading}</h1>
  <p class="muted">${intro}</p>
  ${notice}
  ${form}
  <p class="small muted">${foot}</p>
</div></div>`;
  return layout({ title: heading, body, info, bodyClass: 'is-login' });
}

const NEW_PASSWORD = [
  { name: 'password', label: 'Password', type: 'password', auto: 'new-password', min: 12, max: 72, hint: 'At least 12 characters. A short sentence is easy to remember.' },
  { name: 'confirm', label: 'Password again', type: 'password', auto: 'new-password', min: 12, max: 72 },
];

function signupPage({ info, error, username = '', closed = false }) {
  if (closed) {
    return authCard({
      info, heading: 'Sign up is closed', intro: 'This journal is not taking new accounts right now.',
      notice: '', foot: 'Already have an account? <a href="/login">Sign in</a>',
    });
  }
  return authCard({
    info, action: '/signup', button: 'Create account', heading: 'Start your journal',
    intro: 'Your own private journal. Nobody else, not even other users of this site, can read it.',
    notice: alert('bad', error && esc(error)),
    fields: [
      { name: 'username', label: 'Username', auto: 'username', value: username, focus: true, min: 3, max: 32, hint: '3–32 letters, numbers, dots, dashes or underscores.' },
      ...NEW_PASSWORD,
    ],
    foot: '<strong>There is no password reset.</strong> Keep your password in a password manager.<br>Already have an account? <a href="/login">Sign in</a>',
  });
}

function loginPage({ info, error, username = '', locked = 0, signupsOpen = true, deleted = false }) {
  const notice = locked
    ? alert('bad', `Too many wrong passwords. Try again in ${Math.ceil(locked / 60)} min.`)
    : alert('bad', error && esc(error)) || (deleted ? alert('ok', 'Your account and all its entries were deleted.') : '');
  return authCard({
    info, action: '/login', button: 'Sign in', heading: 'Welcome back', disabled: Boolean(locked),
    intro: `Sign in to your <strong>${esc(info.environment)}</strong> journal.`,
    notice,
    fields: [
      { name: 'username', label: 'Username', auto: 'username', value: username, focus: !username },
      { name: 'password', label: 'Password', type: 'password', auto: 'current-password', focus: Boolean(username) },
    ],
    foot: `<a href="/recover">Forgot your password?</a>${signupsOpen ? ' · New here? <a href="/signup">Create an account</a>' : ''}`,
  });
}

// ---------- Account ----------
function accountPage({ info, account, totals, codes = { left: 0, total: 0 }, done, passwordError, deleteError }) {
  const joined = new Date(account.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const body = `${pageHead('Account', `Signed in as <strong>${esc(account.username)}</strong> · joined ${esc(joined)} · ${plural(totals.entries, 'entry', 'entries')}`)}
<div class="account-grid">
<section class="panel">
  <h2>${icon('key')}Recovery codes</h2>
  <p class="small muted">If you forget your password, one of these codes lets you set a new one.</p>
  <p>${codes.total ? `<strong>${codes.left} of ${codes.total}</strong> codes left.` : '<strong>You have no recovery codes yet.</strong> Without them a forgotten password means a lost journal.'}</p>
  <a class="btn${codes.left ? '' : ' btn-primary'}" href="/account/recovery">${codes.total ? 'Make new codes' : 'Create recovery codes'}</a>
</section>
<section class="panel">
  <h2>Change password</h2>
  <p class="small muted">Your other devices are signed out afterwards.</p>
  ${done === 'password' ? alert('ok', 'Password changed.') : ''}${alert('bad', passwordError && esc(passwordError))}
  <form method="post" action="/account/password" class="form">
    ${formFields([{ name: 'current', label: 'Current password', type: 'password', auto: 'current-password' }, ...NEW_PASSWORD.map((f) => ({ ...f, label: f.name === 'password' ? 'New password' : 'New password again' }))])}
    <button class="btn btn-primary" type="submit">Change password</button>
  </form>
</section>
<section class="panel danger">
  <h2>Delete account</h2>
  <p class="small muted">Deletes your account and <strong>all ${plural(totals.entries, 'entry', 'entries')}</strong>, including the trash. This can't be undone. <a href="/export.json">Download a backup</a> first.</p>
  ${alert('bad', deleteError && esc(deleteError))}
  <form method="post" action="/account/delete" class="form">
    ${formFields([
    { name: 'confirm_username', label: `Type your username (${esc(account.username)})`, auto: 'off' },
    { name: 'password', label: 'Password', type: 'password', auto: 'current-password' },
  ])}
    <button class="btn btn-danger" type="submit">Delete my account</button>
  </form>
</section>
</div>`;
  return layout({ title: 'Account', body, info, signedIn: true, active: '/account' });
}

// ---------- Forgot password ----------
function recoverPage({ info, error, username = '', locked = 0 }) {
  const notice = locked
    ? alert('bad', `Too many wrong tries. Try again in ${Math.ceil(locked / 60)} min.`)
    : alert('bad', error && esc(error));
  return authCard({
    info, action: '/recover', button: 'Set new password', heading: 'Forgot your password?', disabled: Boolean(locked),
    intro: 'Use one of the recovery codes you saved. Each code works once.',
    notice,
    fields: [
      { name: 'username', label: 'Username', auto: 'username', value: username, focus: !username },
      { name: 'code', label: 'Recovery code', auto: 'off', focus: Boolean(username), hint: 'Like K7QM-2XPA-9TRD-WH4C. Dashes and capitals don\'t matter.' },
      ...NEW_PASSWORD.map((f) => ({ ...f, label: f.name === 'password' ? 'New password' : 'New password again' })),
    ],
    foot: 'No codes? Then the account can\'t be recovered: there is no reset by email. <a href="/login">Back to sign in</a>',
  });
}

// Shows the new codes once (plain), or how many are left and a form to make new ones.
function recoveryPage({ info, codes, plain = null, fresh = false, recovered = false, error }) {
  let content;
  if (plain) {
    content = `${alert('warn', '<strong>Save these codes now.</strong> They are shown only this once. Put them in a password manager or print them. Your old codes no longer work.')}
<ol class="codes">${plain.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
<p class="small muted">Each code works once. When you run low, make new ones here.</p>
<a class="btn btn-primary" href="/account">I have saved them</a>`;
  } else {
    const intro = recovered
      ? alert('ok', `Password changed with a recovery code. That code is used up: ${plural(codes.left, 'code', 'codes')} left. Consider making new ones.`)
      : fresh
        ? alert('info', '<strong>Welcome!</strong> One last step: create recovery codes, so a forgotten password never locks you out.')
        : '';
    content = `${intro}
<p>${codes.total ? `You have <strong>${codes.left} of ${codes.total}</strong> codes left. Making new ones replaces all of them.` : 'You have no recovery codes yet.'}</p>
${alert('bad', error && esc(error))}
<form method="post" action="/account/recovery" class="form narrow">
  ${formFields([{ name: 'password', label: 'Your password', type: 'password', auto: 'current-password', focus: true }])}
  <button class="btn btn-primary" type="submit">${icon('key')}${codes.total ? 'Make new codes' : 'Create recovery codes'}</button>
</form>
${fresh ? '<p class="small"><a href="/">Skip for now</a></p>' : ''}`;
  }
  const body = `${pageHead('Recovery codes', 'The way back in if you forget your password.')}<section class="panel">${content}</section>`;
  return layout({ title: 'Recovery codes', body, info, signedIn: true, active: '/account' });
}

// ---------- Journal ----------
function entryCard(e) {
  const d = asUtc(e.entry_at);
  return `<li class="entry-card"><a href="/entries/${esc(e.id)}">
  <span class="date-chip"><span class="dc-day">${d.getUTCDate()}</span><span class="dc-mon">${esc(fmt(e.entry_at, { month: 'short' }))}</span></span>
  <span class="entry-text">
    <span class="entry-top"><strong class="entry-title">${esc(e.title || 'Untitled')}</strong>${moodChip(e.mood)}</span>
    ${e.preview ? `<span class="preview">${esc(e.preview)}</span>` : ''}
    <span class="entry-meta">${esc(fmt(e.entry_at, { weekday: 'short' }))} · ${esc(entryTime(e.entry_at))} · ${d.getUTCFullYear()}${(e.tags || []).length ? ` <span class="tags">${tagChips(e.tags)}</span>` : ''}</span>
  </span>
</a></li>`;
}

function journalPage({ info, result, q, tag, hero, onThisDay, tags, needsCodes = false }) {
  const filters = q || tag;
  const search = `<form class="search" method="get" action="/" role="search">
  <label class="search-box">${icon('search')}<input type="search" name="q" value="${esc(q)}" placeholder="Search titles and text" aria-label="Search entries"></label>
  ${tag ? `<input type="hidden" name="tag" value="${esc(tag)}">` : ''}
  <button class="btn" type="submit">Search</button>
</form>`;
  const active = filters ? `<p class="filter-line">${result.total ? plural(result.total, 'entry', 'entries') : 'No entries'}${q ? ` matching <strong>“${esc(q)}”</strong>` : ''}${tag ? ` tagged <span class="tag">#${esc(tag)}</span>` : ''} <a class="small" href="/">Clear</a></p>` : '';

  let list;
  if (!result.total) {
    list = filters
      ? '<div class="empty"><p>Nothing found. Try other words.</p></div>'
      : `<div class="empty"><div class="empty-art" aria-hidden="true">✍️</div><h2 class="empty-title">Your journal is empty</h2>
         <p class="muted">Write about today: what happened, how you felt, what you learned.</p>
         <a class="btn btn-primary" href="/entries/new">${icon('plus')}Write your first entry</a></div>`;
  } else {
    const link = (p) => `/?${new URLSearchParams({ ...(q ? { q } : {}), ...(tag ? { tag } : {}), ...(p > 1 ? { page: p } : {}) })}`.replace(/\?$/, '');
    const pager = result.pages > 1 ? `<nav class="pager" aria-label="Pages">
  ${result.page > 1 ? `<a class="btn" href="${esc(link(result.page - 1))}">← Newer</a>` : '<span></span>'}
  <span class="muted small">Page ${result.page} of ${result.pages}</span>
  ${result.page < result.pages ? `<a class="btn" href="${esc(link(result.page + 1))}">Older →</a>` : '<span></span>'}
</nav>` : '';
    list = `<ul class="entries">${result.rows.map((e) => entryCard(e)).join('')}</ul>${pager}`;
  }

  const heroHtml = `<section class="hero">
  <div><p class="hero-date">${esc(longDay(hero.today))}</p>
  <h1 class="hero-title">${esc(hero.greeting)}.</h1>
  <p class="muted">${hero.wroteToday ? 'You have written today. Nice.' : 'How was your day? Write it down.'}</p>
  ${hero.prompt ? `<p class="prompt"><span class="prompt-label">${icon('bulb')}Today's prompt</span> <a href="/entries/new?prompt=${hero.prompt.n}">${esc(hero.prompt.text)}</a></p>` : ''}</div>
  <div class="hero-side">
    <span class="streak${hero.current ? ' is-on' : ''}" title="Days in a row with an entry">${icon('flame')}<strong>${hero.current}</strong> day streak</span>
    <a class="btn btn-primary" href="/entries/new">${icon('plus')}${hero.wroteToday ? 'Write another' : "Write today's entry"}</a>
  </div>
</section>`;

  const side = `<aside class="side">
  ${onThisDay.length ? `<section class="panel"><h2>On this day</h2><ul class="mini-list">${onThisDay.map((e) => `<li><a href="/entries/${esc(e.id)}"><span class="muted small">${asUtc(e.entry_at).getUTCFullYear()}</span> ${esc(e.title || 'Untitled')} ${moodChip(e.mood)}</a></li>`).join('')}</ul></section>` : ''}
  <section class="panel"><h2>Tags</h2>${tags.length
    ? `<div class="tag-cloud">${tags.map((t) => `<a class="tag${t.tag === tag ? ' is-active' : ''}" href="/?tag=${encodeURIComponent(t.tag)}">#${esc(t.tag)} <span class="muted">${t.n}</span></a>`).join('')}</div>`
    : '<p class="muted small">Write <code>#work</code> or <code>#travel</code> anywhere in an entry to tag it.</p>'}</section>
</aside>`;

  const reminder = needsCodes && !filters
    ? alert('warn', `${icon('key')} <strong>Set up recovery codes.</strong> There is no password reset by email, so these codes are the only way back in if you forget your password. <a href="/account/recovery">Create them now</a>`)
    : '';
  const body = `${reminder}${filters ? '' : heroHtml}
<div class="home-grid">
  <div class="home-main">${search}${active}${list}</div>
  ${side}
</div>`;
  return layout({ title: 'Journal', body, info, signedIn: true, active: '/' });
}

function moodPicker(selected) {
  const opt = (v, e, l) => `<label class="mood-opt" title="${l}"><input type="radio" name="mood" value="${v}"${String(selected ?? '') === String(v) ? ' checked' : ''}><span>${e}<small>${l}</small></span></label>`;
  return `<fieldset class="mood-pick"><legend>Mood</legend>${opt('', '–', 'None')}${MOODS.map((m) => opt(m.v, m.e, m.l)).join('')}</fieldset>`;
}

// "Start from" row on a new entry: blank, today's prompt, or a template. Keeps a picked day.
function startersBar({ date, active, todayPrompt, templates }) {
  const href = (extra) => `/entries/new${(() => { const s = new URLSearchParams({ ...(date ? { date } : {}), ...extra }).toString(); return s ? `?${s}` : ''; })()}`;
  const chip = (key, extra, label) => `<a class="starter${key === active ? ' is-active' : ''}" href="${esc(href(extra))}"${key === active ? ' aria-current="true"' : ''}>${label}</a>`;
  return `<nav class="starters" aria-label="Start from">
  <span class="small muted">Start from:</span>
  ${chip('', {}, 'Blank')}
  ${chip(`p-${todayPrompt}`, { prompt: todayPrompt }, `${icon('bulb')}Today's prompt`)}
  ${templates.map((t) => chip(`t-${t.id}`, { template: t.id }, `${t.emoji} ${esc(t.name)}`)).join('\n  ')}
</nav>`;
}

function entryFormPage({ info, mode, entry, error, draftKey = '', starters = null }) {
  const isNew = mode === 'new';
  const action = isNew ? '/entries' : `/entries/${esc(entry.id)}`;
  // Each starting point keeps its own browser draft, so picking a template never overwrites one
  const key = isNew ? (draftKey ? `new:${draftKey}` : 'new') : entry.id;
  const body = `${pageHead(isNew ? 'New entry' : 'Edit entry', '')}
${alert('bad', error && esc(error))}
${isNew && starters && !error ? startersBar(starters) : ''}
<form id="entry-form" class="entry-form" method="post" action="${action}" data-draft-key="${esc(key)}">
  <div class="row">
    <label class="field field-when">When<input type="datetime-local" name="entry_at" required value="${esc(entry.entry_at)}"></label>
    <label class="field field-title">Title<input name="title" maxlength="200" value="${esc(entry.title)}" placeholder="Give it a title"></label>
  </div>
  ${moodPicker(entry.mood)}
  <div class="editor-wrap"><div id="editor"></div></div>
  <div class="editor-foot small muted"><span id="word-count">0 words</span><span id="draft-status"></span><span>Tip: add <code>#tags</code> in the text · <kbd>Ctrl</kbd>+<kbd>S</kbd> saves</span></div>
  <noscript><p class="alert alert-warn">The editor needs JavaScript turned on.</p></noscript>
  <input type="hidden" id="body_rich" name="body_rich">${isNew && draftKey ? `\n  <input type="hidden" name="draft_key" value="${esc(draftKey)}">` : ''}
  ${jsonBlock('delta-data', entry.body_rich || { ops: [{ insert: '\n' }] })}
  <div class="actions"><button class="btn btn-primary" type="submit">${isNew ? 'Save entry' : 'Save changes'}</button>
  <a class="btn btn-quiet" href="${isNew ? '/' : `/entries/${esc(entry.id)}`}">Cancel</a></div>
</form>`;
  return layout({ title: isNew ? 'New entry' : 'Edit entry', body, info, signedIn: true, editor: true, scripts: ['/editor.js'] });
}

function entryPage({ info, entry, saved }) {
  const m = moodOf(entry.mood);
  const body = `${alert('ok', saved && 'Saved.')}
<article class="entry">
  <header class="entry-head">
    <div><p class="entry-when muted"><a href="/calendar?${esc(new URLSearchParams({ month: entry.entry_at.slice(0, 7), day: entry.entry_at.slice(0, 10) }))}">${esc(entryDate(entry.entry_at))}</a> · ${esc(entryTime(entry.entry_at))}${m ? ` · <span class="mood-inline">${m.e} ${m.l}</span>` : ''}</p>
    <h1 class="entry-h1">${esc(entry.title || 'Untitled')}</h1>
    ${(entry.tags || []).length ? `<div class="tags">${tagChips(entry.tags, true)}</div>` : ''}</div>
    <div class="entry-actions"><a class="btn btn-sm" href="/entries/${esc(entry.id)}/edit">${icon('edit')}Edit</a><a class="btn btn-sm btn-danger-quiet" href="/entries/${esc(entry.id)}/delete">${icon('trash')}Delete</a></div>
  </header>
  <div id="viewer" class="viewer">${esc(entry.body)}</div>
  ${jsonBlock('delta-data', entry.body_rich)}
  <p class="small muted meta">Last changed ${esc(utc(entry.updated_at))} · sync: ${esc(entry.sync_status)}</p>
</article>
<p><a href="/">← All entries</a></p>`;
  return layout({ title: entry.title || 'Entry', body, info, signedIn: true, editor: true, scripts: ['/viewer.js'] });
}

function deletePage({ info, entry }) {
  const body = `<div class="message">
  <div class="empty-art" aria-hidden="true">🗑️</div>
  <h1>Move this entry to the trash?</h1>
  <p class="muted"><strong>${esc(entry.title || 'Untitled')}</strong> · ${esc(entryDate(entry.entry_at))}</p>
  <p class="muted small">You can restore it from the trash later.</p>
  <form method="post" action="/entries/${esc(entry.id)}/delete" class="actions center">
    <button class="btn btn-danger" type="submit">Move to trash</button>
    <a class="btn btn-quiet" href="/entries/${esc(entry.id)}">Cancel</a>
  </form>
</div>`;
  return layout({ title: 'Delete entry', body, info, signedIn: true });
}

function trashPage({ info, now, rows }) {
  const body = `${pageHead('Trash', 'Deleted entries stay in the database with a deleted date (soft delete), so they can come back.')}
${rows.length ? `<ul class="entries">${rows.map((e) => `<li class="trash-row">
  <div class="entry-text"><strong>${esc(e.title || 'Untitled')}</strong> ${moodChip(e.mood)}
    <span class="entry-meta">${esc(entryDate(e.entry_at))} · deleted ${esc(timeAgo(e.deleted_at, now))}</span></div>
  <form method="post" action="/entries/${esc(e.id)}/restore"><button class="btn btn-sm" type="submit">${icon('restore')}Restore</button></form>
</li>`).join('')}</ul>` : '<div class="empty"><p>The trash is empty.</p></div>'}`;
  return layout({ title: 'Trash', body, info, signedIn: true, active: '/trash' });
}

// ---------- Calendar ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

function calendarPage({ info, year, month, days, selected, dayEntries, today }) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const inMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // weeks start on Monday
  const prev = month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`;
  const next = month === 12 ? `${year + 1}-01` : `${year}-${pad(month + 1)}`;
  const monthKey = `${year}-${pad(month)}`;

  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="cal-cell cal-empty" aria-hidden="true"></span>');
  for (let d = 1; d <= inMonth; d++) {
    const day = `${monthKey}-${pad(d)}`;
    const info2 = days[day];
    const n = info2 ? info2.n : 0;
    const cls = ['cal-cell', n ? 'has-entries' : '', info2 && info2.mood ? `mood-bg-${info2.mood}` : '', day === selected ? 'is-selected' : '', day === today ? 'is-today' : ''].filter(Boolean).join(' ');
    const label = `${longDay(day)}${n ? `, ${plural(n, 'entry', 'entries')}` : ''}${info2 && info2.mood ? `, mood ${moodOf(info2.mood).l}` : ''}`;
    cells.push(`<a class="${cls}" href="/calendar?month=${monthKey}&amp;day=${day}" aria-label="${esc(label)}"${day === selected ? ' aria-current="date"' : ''}>
  <span class="cal-num">${d}</span>${n ? `<span class="cal-mark">${info2.mood ? moodOf(info2.mood).e : '•'}${n > 1 ? `<small>${n}</small>` : ''}</span>` : ''}</a>`);
  }

  const dayPanel = selected
    ? `<section class="panel day-panel"><div class="page-head"><h2 class="day-title">${esc(longDay(selected))}</h2>
  <a class="btn btn-primary btn-sm" href="/entries/new?date=${esc(selected)}">${icon('plus')}Write for this day</a></div>
  ${dayEntries.length ? `<ul class="entries">${dayEntries.map((e) => entryCard(e)).join('')}</ul>` : '<p class="muted">No entries on this day.</p>'}
</section>`
    : '<p class="muted small">Pick a day to see its entries or write one.</p>';

  const body = `${pageHead('Calendar', '', `<div class="cal-nav">
  <a class="btn btn-sm" href="/calendar?month=${prev}" aria-label="Previous month">←</a>
  <strong class="cal-month">${MONTHS[month - 1]} ${year}</strong>
  <a class="btn btn-sm" href="/calendar?month=${next}" aria-label="Next month">→</a>
  <a class="btn btn-quiet btn-sm" href="/calendar?day=${esc(today)}&amp;month=${esc(today.slice(0, 7))}">Today</a></div>`)}
<div class="calendar">
  <div class="cal-head">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span>${d}</span>`).join('')}</div>
  <div class="cal-grid">${cells.join('')}</div>
  <div class="cal-legend small muted">${MOODS.map((m) => `<span><i class="swatch mood-bg-${m.v}"></i>${m.l}</span>`).join('')}</div>
</div>
${dayPanel}`;
  return layout({ title: 'Calendar', body, info, signedIn: true, active: '/calendar' });
}

// ---------- Insights ----------
function insightsPage({ info, totals, streak, activeDays, avgMood, moods, heat, tags }) {
  const stat = (label, value, note = '') => `<article class="card stat"><h2>${label}</h2><p class="big">${value}</p>${note ? `<p class="small muted">${note}</p>` : ''}</article>`;
  const maxMood = Math.max(1, ...moods.map((m) => m.n));
  const totalMood = moods.reduce((s, m) => s + m.n, 0);
  const heatCells = heat.cells.map((c) => (c.future
    ? '<span class="hm hm-future"></span>'
    : `<span class="hm hm-${c.level}" title="${esc(longDay(c.day))}: ${plural(c.n, 'entry', 'entries')}"></span>`)).join('');
  const body = `${pageHead('Insights', 'Your writing habit at a glance.', `<a class="btn" href="/export.json">${icon('download')}Download backup</a>`)}
<section class="cards cards-stats">
  ${stat('Current streak', `${icon('flame')} ${plural(streak.current, 'day')}`, streak.wroteToday ? 'Including today' : streak.current ? 'Write today to keep it going' : 'Write today to start one')}
  ${stat('Longest streak', plural(streak.longest, 'day'))}
  ${stat('Entries', totals.entries.toLocaleString('en-GB'), `on ${plural(activeDays, 'day')}`)}
  ${stat('Words written', totals.words.toLocaleString('en-GB'), totals.entries ? `about ${Math.round(totals.words / totals.entries)} per entry` : '')}
  ${stat('Mood, last 30 days', avgMood ? `${moodOf(Math.round(avgMood)).e} ${avgMood.toFixed(1)}` : '–', avgMood ? `average of ${plural(totalMood, 'entry', 'entries')}` : 'No moods picked yet')}
</section>
<section class="panel">
  <h2>Last 12 months</h2>
  <div class="heat-scroll"><div class="heat" style="--weeks:${heat.weeks}">
    <div class="heat-months">${heat.months.map((m) => `<span>${m}</span>`).join('')}</div>
    <div class="heat-grid">${heatCells}</div>
  </div></div>
  <div class="heat-legend small muted">Less <span class="hm hm-0"></span><span class="hm hm-1"></span><span class="hm hm-2"></span><span class="hm hm-3"></span><span class="hm hm-4"></span> More</div>
</section>
<div class="two-col">
<section class="panel"><h2>Mood, last 30 days</h2>
  ${totalMood ? `<ul class="bars">${MOODS.slice().reverse().map((m) => {
    const n = (moods.find((x) => x.mood === m.v) || { n: 0 }).n;
    return `<li><span class="bar-label">${m.e} ${m.l}</span><span class="meter"><span class="meter-fill mood-bg-${m.v}" style="width:${Math.round((n / maxMood) * 100)}%"></span></span><span class="bar-n">${n}</span></li>`;
  }).join('')}</ul>` : '<p class="muted small">Pick a mood when you write an entry and it shows up here.</p>'}
</section>
<section class="panel"><h2>Top tags</h2>
  ${tags.length ? `<div class="tag-cloud">${tags.map((t) => `<a class="tag" href="/?tag=${encodeURIComponent(t.tag)}">#${esc(t.tag)} <span class="muted">${t.n}</span></a>`).join('')}</div>` : '<p class="muted small">No tags yet. Write <code>#something</code> in an entry.</p>'}
</section>
</div>`;
  return layout({ title: 'Insights', body, info, signedIn: true, active: '/insights' });
}

// ---------- Messages ----------
function messagePage({ info, signedIn = false, title, text }) {
  const body = `<div class="message"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p><a class="btn" href="/">Back to the journal</a></div>`;
  return layout({ title, body, info, signedIn });
}

module.exports = {
  esc, signupPage, loginPage, accountPage, recoverPage, recoveryPage, journalPage, entryFormPage, entryPage, deletePage, trashPage, calendarPage,
  insightsPage, messagePage,
};
