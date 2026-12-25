# 2026-12-25: The checklist's label step no longer flickers

- Why: "every place's labels printed ticks it" failed once in the new copy test, on PR 159, which changes documents only.
- Cause, measured: printing every label sends a note for each rack added on screen and one for the rest. The phone hears each back before the next is in its copy, so the step ticked, unticked for about 0.2 seconds, then ticked again. The check looked twice and the second look fell in between. Nothing was lost: every note was saved.
- Done: notes still on their way are counted in with what is heard (`withNotes` in `src/sync.js`); one the database refuses is taken back.
- Evidence: a new check watches the step tick once and stay ticked, shown failing without the fix (also in `tests/sabotage.mjs`).
- Merge danger: **two-way door** (nothing saved in a new shape, no rules changed).
