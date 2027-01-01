# 2027-01-01: Three checks picked from the retro
- Asked (Alvaro, 2027-01-01): three of the six retro suggestions from the QA and security tickets.
- Done: every refusal in `tests/emulator.test.js` fails if the rules ran out of their 1,000 steps instead of saying no. `PARTS=sign-out,bills npm run test:e2e` runs only those parts of the browser test (`start`, `last` and the earlier parts it counts on run too; a merge still needs a full run). `tests/unit/device-saves.test.js` lists everything saved on a device as cleared or kept on sign out, and checks the list against what Sign out does.
- Evidence: rules tests 101 of 101; with the rules from before the shipping fix, a refusal for running out of steps fails. The list test fails on a new saved name, on one kept in a variable, and when Sign out stops clearing one.
- Merge danger: two-way door. Tests and notes only; nothing the app runs changes.
