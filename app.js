/* Exam Countdown — CC0 1.0
 * Single-page app: a setup view and a full-screen display view.
 * All time math is derived from Date.now() each tick (no accumulated counters),
 * so the display stays correct after the tab is backgrounded or the device sleeps.
 */
'use strict';

const STORAGE_KEY = 'exam-countdown:v1';
const DEFAULTS = {
  start: '',          // "HH:MM" (24 h, as returned by <input type="time">)
  end: '',            // "HH:MM"
  thresholdMin: 5,    // show H:MM:SS when remaining time <= this many minutes
  messages: '',       // Markdown source
  showing: false,     // true while the display view is active (resume after reload)
  day: '',            // "YYYY-MM-DD" local date the times refer to
  fg: '#f2f2f2',      // display text color
  bg: '#000000',      // display background color
  timeScale: 100,     // countdown size, % of default
  textScale: 100,     // label, start/end line and messages size, % of default
  columnWidth: 75,    // message column width, % of the display width
};
const COLUMN_MIN = 20, COLUMN_MAX = 100;
const SCALE_MIN = 25, SCALE_MAX = 400;
const clamp = (v, lo, hi, dflt) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const clampScale = (v, dflt) => clamp(v, SCALE_MIN, SCALE_MAX, dflt);
const clampColumn = (v) => clamp(v, COLUMN_MIN, COLUMN_MAX, DEFAULTS.columnWidth);
const isHexColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
// Countdown digits never exceed this fraction of the viewport height (projected, so keep it modest).
const TIME_MAX_FONT_VH = 0.22;
// Board text never exceeds this fraction of the viewport height (keeps one-liners sane).
const BOARD_MAX_FONT_VH = 0.035;

const $ = (id) => document.getElementById(id);
const el = {
  setup: $('setup'), form: $('setup-form'),
  start: $('start'), end: $('end'), threshold: $('threshold'),
  fg: $('fg'), bg: $('bg'), resetColors: $('reset-colors'),
  timeScale: $('time-scale'), textScale: $('text-scale'), columnWidth: $('column-width'),
  messages: $('messages'), preview: $('preview'), error: $('error'),
  display: $('display'), label: $('label'),
  timeBox: $('time-box'), time: $('time'),
  spanStart: $('span-start'), spanEnd: $('span-end'), spanNow: $('span-now'),
  board: $('board'), boardInner: $('board-inner'),
  edit: $('edit'),
};

let state = load();
let startMs = 0, endMs = 0;
let tickTimer = null;
let lastFitKey = '';
let wakeLock = null;

/* ---------- Persistence ---------- */

function load() {
  let s;
  try {
    s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    s = { ...DEFAULTS };
  }
  if (!isHexColor(s.fg)) s.fg = DEFAULTS.fg;
  if (!isHexColor(s.bg)) s.bg = DEFAULTS.bg;
  s.timeScale = clampScale(s.timeScale, DEFAULTS.timeScale);
  s.textScale = clampScale(s.textScale, DEFAULTS.textScale);
  s.columnWidth = clampColumn(s.columnWidth);
  return s;
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode etc. */ }
}

/* ---------- Time helpers ---------- */

const pad = (n) => String(n).padStart(2, '0');

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Local wall-clock time on a given date -> epoch ms.
function toEpoch(day, hhmm) {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
}

const CLOCK_OPTS = { hour: 'numeric', minute: '2-digit' };

// "HH:MM" -> local clock time, e.g. "9:00 AM" or "09:00" depending on the device locale.
function fmtClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], CLOCK_OPTS);
}

// All formatters take whole seconds, rounded UP, so the display never reads 0 while time remains.
function fmtMMSS(sec) {
  return `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;          // minutes may exceed 59
}
function fmtHMM(sec) {
  const min = Math.ceil(sec / 60);
  return `${Math.floor(min / 60)}:${pad(min % 60)}`;            // hours unpadded: 0:51
}
function fmtHMMSS(sec) {
  return `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
}

// What the display should say at time `now`.
function status(now) {
  if (now < startMs) {
    return { label: 'Exam starts in', time: fmtMMSS(Math.ceil((startMs - now) / 1000)) };
  }
  if (now < endMs) {
    const sec = Math.ceil((endMs - now) / 1000);
    const thresholdSec = Math.max(0, Number(state.thresholdMin) || 0) * 60;
    return { label: 'Exam ends in', time: sec > thresholdSec ? fmtHMM(sec) : fmtHMMSS(sec) };
  }
  return { label: '', time: 'Exam over.' };
}

/* ---------- Markdown + math ---------- */

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// TeX -> HTML via KaTeX; if KaTeX failed to load, show the source in a code span.
function renderTex(tex, displayMode) {
  if (window.katex && typeof window.katex.renderToString === 'function') {
    return window.katex.renderToString(tex, { displayMode, throwOnError: false });
  }
  const delim = displayMode ? '$$' : '$';
  return `<code>${escapeHtml(delim + tex + delim)}</code>`;
}

// marked extensions: math is tokenized before Markdown, so `_`, `*` and `\` inside
// equations are untouched, and `$` inside code spans/blocks is left alone.
//   Display: $$...$$ or \[...\]   Inline: $...$ or \(...\)
// Inline $...$ follows the Pandoc rule (no space just inside the $, no digit right after
// the closing $), so "costs $5 and $10" is not treated as math.
const mathExtension = {
  extensions: [
    {
      name: 'blockMath',
      level: 'block',
      start(src) { const m = src.match(/\$\$|\\\[/); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n+|$)/.exec(src);
        if (m) return { type: 'blockMath', raw: m[0], text: (m[1] ?? m[2]).trim() };
      },
      renderer(token) { return renderTex(token.text, true) + '\n'; },
    },
    {
      name: 'inlineMath',
      level: 'inline',
      start(src) { const m = src.match(/\$|\\\(/); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^(?:\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\))/.exec(src);
        if (!m) return;
        const display = m[1] !== undefined;
        return { type: 'inlineMath', raw: m[0], text: (m[1] ?? m[2] ?? m[3]).trim(), display };
      },
      renderer(token) { return renderTex(token.text, token.display); },
    },
  ],
};

if (window.marked && typeof window.marked.use === 'function') {
  window.marked.use(mathExtension);
}

function renderMarkdown(src) {
  if (!src.trim()) return '';
  if (window.marked && typeof window.marked.parse === 'function') {
    return window.marked.parse(src, { breaks: true, gfm: true });
  }
  // Fallback if the CDN script failed to load: show the raw text, escaped.
  return `<pre class="plain">${escapeHtml(src)}</pre>`;
}

/* ---------- Auto-fit text ---------- */

// Largest integer font size (px) in [min, max] for which `node` fits inside `box`.
function fit(node, box, max, min = 8) {
  // Content-box size (clientWidth/Height include padding).
  const cs = getComputedStyle(box);
  const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (!w || !h) return;
  let lo = min, hi = Math.max(min, Math.floor(max));
  node.style.fontSize = hi + 'px';
  if (node.scrollWidth <= w && node.scrollHeight <= h) return;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    node.style.fontSize = mid + 'px';
    if (node.scrollWidth <= w && node.scrollHeight <= h) lo = mid; else hi = mid;
  }
  node.style.fontSize = lo + 'px';
}

function fitTime() {
  fit(el.time, el.timeBox, Math.min(el.timeBox.clientHeight, window.innerHeight * TIME_MAX_FONT_VH * state.timeScale / 100));
}

function fitBoard() {
  if (el.display.classList.contains('no-messages')) return;
  fit(el.boardInner, el.board, window.innerHeight * BOARD_MAX_FONT_VH * state.textScale / 100);
}

function fitAll() {
  fitTime();
  fitBoard();
}

/* ---------- Display loop ---------- */

function tick() {
  clearTimeout(tickTimer);
  if (!state.showing) return;

  const now = Date.now();
  const s = status(now);
  const clock = `Current time ${new Date(now).toLocaleTimeString([], CLOCK_OPTS)}`;
  if (el.spanNow.textContent !== clock) el.spanNow.textContent = clock;
  if (el.label.textContent !== s.label) el.label.textContent = s.label;
  if (el.time.textContent !== s.time) el.time.textContent = s.time;

  // Refit only when the shape of the text changes, so digits don't jitter in size.
  const key = `${s.label}|${s.time.length}`;
  if (key !== lastFitKey) {
    lastFitKey = key;
    fitTime();
  }

  // Wake just after the next whole-second boundary (start/end are whole minutes).
  tickTimer = setTimeout(tick, 1000 - (Date.now() % 1000) + 10);
}

/* ---------- Screen wake / full screen ---------- */

async function requestWakeLock() {
  if (wakeLock || !('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { /* not allowed (e.g. not visible); retried on visibilitychange */ }
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// Must be called from a user gesture. Silently ignored where unsupported.
function enterFullscreen() {
  const de = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  const req = de.requestFullscreen || de.webkitRequestFullscreen;
  if (!req) return;
  try {
    const p = req.call(de);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { /* ignore */ }
}

/* ---------- Colors ---------- */

// Display colors apply to the display view and the setup preview; setup itself stays dark.
// The size scales are passed to CSS as unitless factors (1 = default).
function applyColors() {
  for (const node of [el.display, el.preview]) {
    node.style.setProperty('--fg', state.fg);
    node.style.setProperty('--bg', state.bg);
  }
  el.display.style.setProperty('--time-scale', state.timeScale / 100);
  el.display.style.setProperty('--text-scale', state.textScale / 100);
  el.display.style.setProperty('--column-width', state.columnWidth + '%');
}

/* ---------- Views ---------- */

function showSetup() {
  state.showing = false;
  save();
  clearTimeout(tickTimer);
  releaseWakeLock();

  el.start.value = state.start;
  el.end.value = state.end;
  el.threshold.value = state.thresholdMin;
  el.messages.value = state.messages;
  el.fg.value = state.fg;
  el.bg.value = state.bg;
  el.timeScale.value = state.timeScale;
  el.textScale.value = state.textScale;
  el.columnWidth.value = state.columnWidth;
  applyColors();
  document.documentElement.style.background = '';
  el.preview.innerHTML = renderMarkdown(state.messages);
  el.error.textContent = '';

  el.display.hidden = true;
  el.setup.hidden = false;
}

function showDisplay() {
  startMs = toEpoch(state.day, state.start);
  endMs = toEpoch(state.day, state.end);

  const html = renderMarkdown(state.messages);
  el.boardInner.innerHTML = html;
  el.display.classList.toggle('no-messages', !html);
  el.spanStart.textContent = `Start ${fmtClock(state.start)}`;
  el.spanEnd.textContent = `End ${fmtClock(state.end)}`;
  applyColors();
  document.documentElement.style.background = state.bg;   // also behind safe areas / overscroll

  el.setup.hidden = true;
  el.display.hidden = false;

  state.showing = true;
  save();

  lastFitKey = '';
  fitBoard();
  tick();
  requestWakeLock();
}

/* ---------- Setup form ---------- */

function readForm() {
  state.start = el.start.value;
  state.end = el.end.value;
  const t = parseFloat(el.threshold.value);
  state.thresholdMin = Number.isFinite(t) && t >= 0 ? t : DEFAULTS.thresholdMin;
  state.messages = el.messages.value;
  if (isHexColor(el.fg.value)) state.fg = el.fg.value;
  if (isHexColor(el.bg.value)) state.bg = el.bg.value;
  state.timeScale = clampScale(el.timeScale.value, DEFAULTS.timeScale);
  state.textScale = clampScale(el.textScale.value, DEFAULTS.textScale);
  state.columnWidth = clampColumn(el.columnWidth.value);
}

function validate() {
  if (!state.start || !state.end) return 'Enter both a start and an end time.';
  if (state.end <= state.start) return 'End time must be after start time (exams cannot cross midnight).';
  return '';
}

// Save drafts as you type, so an accidental reload doesn't lose edits.
el.form.addEventListener('input', () => {
  readForm();
  save();
  el.error.textContent = '';
  el.preview.innerHTML = renderMarkdown(state.messages);
  applyColors();
});

el.resetColors.addEventListener('click', () => {
  state.fg = el.fg.value = DEFAULTS.fg;
  state.bg = el.bg.value = DEFAULTS.bg;
  save();
  applyColors();
});

el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  readForm();
  const err = validate();
  el.error.textContent = err;
  if (err) return;
  state.day = todayISO();
  enterFullscreen();     // inside the submit gesture
  showDisplay();
});

el.edit.addEventListener('click', showSetup);

/* ---------- Global events ---------- */

let resizeQueued = false;
window.addEventListener('resize', () => {
  if (resizeQueued || el.display.hidden) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; fitAll(); });
});

// KaTeX fonts load asynchronously and change text metrics; refit when they arrive.
if (document.fonts) {
  document.fonts.addEventListener?.('loadingdone', () => { if (!el.display.hidden) fitAll(); });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.showing) {
    requestWakeLock();
    tick();
  }
});

/* ---------- Boot ---------- */

// Resume the display after a reload only if it was showing today; otherwise open setup.
if (state.showing && state.day === todayISO() && state.start && state.end) {
  showDisplay();
} else {
  showSetup();
}
