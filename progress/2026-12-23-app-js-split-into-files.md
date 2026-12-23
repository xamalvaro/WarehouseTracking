# 2026-12-23: src/app.js split into files (architecture survey spot 5)

- Asked (Alvaro): 11,000 lines in one file is too hard to maintain; make the files smaller before the truck packer.
- Done: `src/app.js` (11,538 lines) is now 137 lines that put the map together, and about 65 files in `src/app/`, the longest about 540 lines. The code was moved, not rewritten: nothing changes on screen, so there is no What's new entry. Rules and why: ADR 0029. The unit tests that read the code, and the lines in `tests/sabotage.mjs`, follow it to its new files.
- Two helpers nothing used (`$$`, `blankCode`) are gone.
- Evidence: the browser test on the version before passed 1211 of 1211; on this one, see the pull request. Unit 215/215, database rules 76/76, demo 15/15. New copy 134 of 136 here, with the same 2 failing before the change (checklist on a phone; this machine). A script compared every top-level statement with the old file: 840 of 842 the same but for the `set…` calls, the other 2 are the helpers taken out.
- Merge danger: **two-way door** (code only, no data or rules changed). Any branch started before this one that changes `src/app.js` has to make its change again in the new file.
