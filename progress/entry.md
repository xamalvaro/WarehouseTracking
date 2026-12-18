# 2026-12-18: The first-time tour on the demo (9C follow-up)

- Asked (Alvaro: should the demo get the worker and admin tour). It does by itself: seen is kept per browser, so every buyer's computer gets it once, after the demo card; the shared account and the nightly reset don't skip it.
- Done: on a demo copy the welcome says "Hi there" (it said "Hi Demo", from the shared "Demo visitor"). `tests/demo.mjs`: the phone visitor comes with the tour due, one check that it starts after the demo card with its admin part.
- Evidence: demo **14/14** (the new check shown failing without the fix: "Hi Demo, welcome…"), unit 210/210.
- Merge danger: **two-way door** (one greeting, demo copies only).
