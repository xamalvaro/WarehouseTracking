# 2026-12-06: T1 one source for the app code (most of it)

- Done: ADR 0005 accepted: `index.html`, `src/style.css`, `src/app.js` are edited directly. The generator script and final prototype saved to `design/archive/`; the script now stops with a message instead of overwriting work. README points at the right files and at this log.
- Not done: reformatting `src/app.js` into readable lines. Installing the formatter was blocked by the session's permission check; waiting on Alvaro.
- Evidence: archived script exits with the "Archived" message (exit 1); `git diff` shows no change to any app file.
- Merge danger: two-way door, documents and archive only; nothing users see.
- Notes: retro: the generator living outside the repo is the kind of thing a check can catch; T2's CI makes the repo the only place a build can come from.
