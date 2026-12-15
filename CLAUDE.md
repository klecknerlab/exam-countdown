# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

A static, single-page exam countdown for a projector, driven from an iPad (Safari, often launched as a Home Screen web app) or a laptop browser. It is hosted on GitHub Pages from the root of `main`. There is no build step, no bundler, no framework and no package.json.

## Files

- `index.html`: markup for both views (`#setup`, `#display`). Loads KaTeX (CSS and JS) and `marked` from jsDelivr (pinned versions plus SRI hashes), then `app.js`.
- `app.js`: all logic: state and persistence, Markdown and math rendering, time formatting, auto-fitting text, the display loop, wake lock and full screen.
- `style.css`: dark theme for both views and styles for rendered Markdown.
- `manifest.webmanifest`: lets the page run full screen as a Home Screen app.

## Licensing (hard constraint)

Everything committed here is **CC0 1.0**. Do not vendor or copy third-party code into the repo. External libraries must be loaded from a CDN, pinned to an exact version with an `integrity` (SRI) hash and `crossorigin="anonymous"`, and the page must degrade gracefully if the library fails to load (see the plain-text fallback in `renderMarkdown`). Any library used must have a permissive license (MIT, BSD, Apache-2.0, ISC). To bump `marked`, change the version in the URL and recompute the hash:
`curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A`

## Math

`mathExtension` in `app.js` adds `marked` tokenizers that run before Markdown parsing, so `_`, `*` and `\` inside equations are left untouched and `$` inside code is not treated as math. Display math is `$$…$$` or `\[…\]`; inline math is `$…$` or `\(…\)`. Inline `$…$` follows the Pandoc rule: no whitespace just inside the delimiters and no digit right after the closing `$`, so currency amounts are not parsed as math. KaTeX runs with `throwOnError: false`, so bad TeX is shown in red instead of breaking the page. If KaTeX fails to load, math is shown as TeX source in `<code>`. KaTeX fonts load asynchronously, so a `document.fonts` `loadingdone` listener refits the display when they arrive. Both CDN URLs (CSS and JS) must use the same KaTeX version.

## Behavior spec (keep these exact strings)

- Before the start: `Exam starts in` + `MM:SS`. The minute field may exceed 59, e.g. `75:00`.
- During the exam with remaining time > threshold: `Exam ends in` + `H:MM` (hours are not zero-padded, e.g. `0:51`).
- During the exam with remaining time ≤ threshold: `Exam ends in` + `H:MM:SS`, e.g. `0:04:59`. The threshold is in minutes and set by the user; the default is 5.
- At or after the end: `Exam over.`
- All displayed values are rounded **up** (ceil), so the display never shows zero while time remains. `H:MM` rounds up to the next whole minute.
- Below the countdown, a muted line shows `Start <time>`, `End <time>` and `Current time <time>` as spaced items (the current time updates on each tick), formatted in the device locale.
- Messages are shown in a centered column whose width is a setup option (`columnWidth`, percent of the display width, default 75, clamped to 20–100). The display has wide (6vh/6vw) margins so a misaligned projector does not clip anything.
- Setup has two size settings in percent (default 100, clamped to 25–400): `timeScale` scales the countdown digits; `textScale` scales the label, the start/end line and the messages.
- Text and background colors for the display (and the setup preview) are set in setup; defaults are `#f2f2f2` on `#000000`. The setup view itself always stays dark.
- The Edit button returns to setup, and Show countdown returns to the display. Edits take effect immediately.

## Design rules

- **Time is always derived from `Date.now()`** compared with `startMs`/`endMs`. Never count down by decrementing a counter: timers on iPad are throttled or suspended when the device is in the background or asleep.
- `tick()` is re-armed to fire just after the next whole-second boundary. Start and end are whole minutes, so displayed changes occur on whole seconds.
- Times are `"HH:MM"` strings plus a `day` (`YYYY-MM-DD`, local date) that is stamped when Show countdown is pressed. Exams that cross midnight are not supported, and validation rejects end ≤ start.
- State is kept in `localStorage` under `exam-countdown:v1`. If the schema changes incompatibly, bump the key version. On load, the display resumes only if `showing` is true and `day` is today; otherwise the setup view opens.
- **Auto-fit:** `fit()` binary-searches the font size in px. The time text is refit only when its label or string length changes, which avoids jitter; the digits use `tabular-nums`. Messages are refit on display and on resize, capped at `BOARD_MAX_FONT_VH` of the viewport height. The countdown digits are capped at `TIME_MAX_FONT_VH`; both caps are multiplied by the user's size settings; both caps are kept modest because the page is projected.
- `enterFullscreen()` must be called synchronously inside a user gesture (the submit handler). iPad Safari support is partial; the Home Screen app is the reliable route to full screen on iPad.
- Messages are trusted input (typed by the instructor on their own device) and inserted as HTML from `marked` without sanitizing. If messages ever come from another source, add sanitization (for example DOMPurify via CDN, following the licensing rule above).

## Testing

There is no test suite. Serve the folder locally (`python3 -m http.server`) and check:
1. Setup validation (missing times; end ≤ start).
2. All four display states. To test quickly, set the start 1–2 minutes from now, a short exam, and a threshold of 1.
3. Reload during the display: it should resume. Reload during setup: drafts should be kept.
4. Resize/rotate: the text refits and nothing overflows. Check with no messages and with a long message.
5. Blocking cdn.jsdelivr.net: messages render as plain text and nothing breaks. Blocking only KaTeX: math is shown as TeX source.
6. Math: inline, display, `\(…\)`/`\[…\]`, currency (`$5 and $10` stays text), `$` inside code spans, and invalid TeX (shown in red).
Check at iPad landscape (1180×820 / 1366×1024) and at a 16:9 projector size (1920×1080).
