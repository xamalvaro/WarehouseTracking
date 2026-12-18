# 2026-12-06: T2 merged into `main`; T3 skipped; flaky browser check fixed

- Done: T2 merged into `main`. T3 ("publishing can't skip the build") skipped by Alvaro: run `npm run build` before `npx firebase deploy` by hand.
- Fixed: `main`'s first GitHub run failed in the browser job (clicking the map right after printing labels). Cause: printing hides the app until the browser says printing is done; the test's fake printer never said so, leaving only the app's 1.5 s backup timer. The fake printer now behaves like a real one, and a new check makes sure the map is back right after printing.
- Evidence: the new check failed with the old fake printer (reproduced) and passes with the new one; browser 78/78.
- Merge danger: two-way door; test-only change.
- Notes: retro: fakes in tests must send the same events the real thing sends.
