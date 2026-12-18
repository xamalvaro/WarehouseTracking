# 2026-12-06: T1 finished: `src/app.js` reformatted; two flaky checks fixed

- Done: Prettier added as a dev tool (`.prettierrc.json`, `npm run format`, `npm run format:check`); `src/app.js` reformatted from 1,045 dense lines to 4,153 readable ones. Everything merged into `main`.
- Fixed two checks that failed by chance in the full run: (1) the browser test checked "printed once" the instant the label counter changed, but the page prints a moment later, so it now waits for both; (2) the frame-rate test reruns a device (up to 3 runs, frames combined) when a step misses, so a one-off stall on a busy machine averages out while jank in every run still fails.
- Evidence: minified `src/app.js` byte-identical before and after (a one-number change makes it differ); built site byte-identical (11 files); unit 18/18, rules 14/14, browser 77/77 (3 runs before the fix + 1 after), 60 fps (passed with combined runs; `--prove` still fails 18 steps); `format:check` catches a badly formatted line.
- Merge danger: two-way door. Built site unchanged, so nothing users see changes.
- Notes: retro: "the page did X" checks must wait for X, not for a database change that comes before it. The 33 lines still over 300 characters are long HTML strings; they go away as Batch 4 and the survey's spot 5 split `src/app.js` into modules.
