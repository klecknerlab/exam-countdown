# exam-countdown

A full-screen exam countdown for projecting from an iPad or laptop. Static HTML/CSS/JS with no build step, hosted on GitHub Pages.

**Use it here:** https://klecknerlab.github.io/exam-countdown/ (nothing to download or install).

## Use

1. Open the page and enter the **start** time, the **end** time, the **switch threshold** (in minutes) and any **messages** in Markdown.
2. Press **Show countdown**. The display goes through these states:
   - Before the start: `Exam starts in MM:SS`
   - During the exam, when more time than the threshold remains: `Exam ends in HH:MM`
   - During the exam, at or below the threshold: `Exam ends in HH:MM:SS`
   - After the end: `Exam over.`
3. To change anything during the exam (for example, to post a correction), tap the faint **Edit** button in the bottom-right corner, make the change, and press **Show countdown** again.

Equations use LaTeX syntax and are rendered with KaTeX: inline math as `$v_0 = 2\,\mathrm{m/s}$` or `\(…\)`, and display math as `$$…$$` or `\[…\]`. Currency such as "$5 and $10" is not treated as math.

All times are local times on the current day. Settings are saved in the browser (`localStorage`), so if the page reloads during an exam it goes straight back to the countdown.

## Run locally

```
cd exam-countdown
python3 -m http.server 8000
```

Then open http://localhost:8000. An internet connection is still needed for the Markdown and math libraries.

## Deploy (GitHub Pages)

Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: `main`, folder `/ (root)`. The site is published at https://klecknerlab.github.io/exam-countdown/.

## iPad tips

- **Full screen:** in Safari, use Share → **Add to Home Screen** and launch the page from that icon. This removes the browser toolbar.
- **Screen sleep:** the page requests a screen wake lock (iPadOS 16.4 or later). As a backup, set Settings → Display & Brightness → Auto-Lock to **Never** for the exam.
- **Accidental taps:** Guided Access (Settings → Accessibility) locks the iPad to this page.
- **Network:** `marked` (Markdown) and KaTeX (math) load from jsDelivr. If they fail to load, messages are shown as plain text or TeX source.

## License

[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The libraries [marked](https://github.com/markedjs/marked) and [KaTeX](https://katex.org) (both MIT) are loaded from a CDN and are not part of this repository.
