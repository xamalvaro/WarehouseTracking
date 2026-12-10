# Coding standards

Draft written by Claude on 2026-12-06. **Alvaro owns this file:** read it, cross out what you disagree with, add what's missing. Rules nobody reads don't count.

## Words and privacy
1. Use `GLOSSARY.md` words everywhere: screen text, function names, database fields, tests, docs. New idea → new glossary line first.
2. Customer and jobsite names are stored and shown on the map: they are how items are found (changed 2026-12-07, ADR 0002). Still never stored: addresses, photos, or anyone's phone number or personal details. Test data and screenshots use made-up companies and jobsites ("Test Builders", "Ridgeview Elementary"), never real customers. Test people use `@example.com`.
3. `src/firebase.js` (the project settings) is never committed. `src/firebase.example.js` is the template.

## Data
4. Only `src/sync.js` talks to the database. Screens never import Firebase.
5. An item field exists in three places that change together: `FIELDS` in `src/model.js`, `validItem` in `firestore.rules`, and a test in `tests/emulator.test.js`.
6. Lengths are whole inches. Times are milliseconds since 1970 (`Date.now()`).
7. Saves send only the fields that changed, never a whole record (two people editing one item must both keep their change). A form sends only what was changed in it since it was opened: a form held open must not overwrite a newer save by someone else with the values it started from. (Widened 2026-12-08 after BA:2's review: an open rack form could wipe another admin's depth.) A new or changed form that edits shared data gets a browser check that a save made on another phone while it is open isn't overwritten when the form is saved as opened; older forms get one when they are next changed. (Added 2026-12-09 after BA:4c's review: Change note put an older note back.)
8. Deleting is a one-way door. Loosening any delete rule needs an emulator test that proves a stranger and a signed-out visitor still can't.

## Screens
9. Plain, short, sentence-case text. Buttons say exactly what they do. No technical words on screen ("sync", "Firestore", "cache").
10. Works on a phone held upright, a phone held sideways and a desktop. Tap targets at least 44 px, checked in the browser test with `tapSizes` (measured once animations have finished) and `tall44` / `big44`; a unit test refuses a 44 px check that measures on its own. (Added 2026-12-09: two checks measured a pop-up still scaling in.)
11. Animate only `transform` and `opacity`. Whole-screen changes (a view appearing) use opacity only. `npm run test:fps` must pass.

## Tests
12. Every new thing a person can do gets a browser check that does it through the screen (`tests/e2e.mjs`), not through internal functions.
13. A bug fix starts with a test that fails because of the bug.
14. A new check must be shown to fail once (break the code on purpose) before it's trusted.
15. Before handing back: unit, rules and browser tests all pass, run after the last change.
16. In a browser check, a box that changes the screen while you type (names in the editor, search, the new-item forms) is typed into one letter at a time (`pressSequentially`), as a person types. Elsewhere `fill` is fine. (Added 2026-12-08: `fill` puts the whole value in at once and hid a bug that lost the cursor after one letter.) The search list is opened through `openList`, never by tapping the box on its own (Escape leaves the cursor in it, so a second tap opens nothing; `tests/unit.test.js` refuses one). (Added 2026-12-10 after BA:5b.)
17. `src/app.js`, `src/editor.js`, `src/labels.js` and the GitHub workflow files are formatted by Prettier: run `npm run format` before committing; `npm run format:check` must pass (it also catches a workflow file GitHub couldn't read).
20. A check that something works offline is done by a phone that never used it online earlier in that test run. (Added 2026-12-08 after BA:2b: an export done online had already saved the file maker, so the offline check passed with it missing from the offline copy.) (Numbered 20 so the numbers older notes refer to stay the same.)
21. Words drawn on the floor plan or a rack stay inside the shape they name, measured on screen in a browser check on a desktop and a phone, at small, thin, turned and long-named sizes too, not only the built-in ones. (Added 2026-12-08 after BA:3's review: floor storage's words spilled out of small or turned floor storage, and the only check looked at Floor A.) They are also never hidden by anything drawn after them: the check reads what is on screen at the middle of each word (`elementFromPoint`) and finds that word's own mark. (Added 2026-12-10 after BA:5: a stacked load covered the job plate of the load under it, and the inside-its-shape check passed.) They are never under see-through shading drawn after them either (free floor, empty space): shading ignores taps, so the middle-of-the-word check can't see it; `wordsUnderShading` in `tests/e2e.mjs` checks it instead. (Added 2026-12-10 after BA:5b: a stage zone's free floor shading lay over "Shelf 4".)

22. A box the app gives the cursor while someone is scanning (like the note box after F-OTHER) refuses a label's code: a scanner gun types into whatever has the cursor and presses Enter. Each such box has a browser check using `refusesLabel`; every box the app puts the cursor in is listed in `CURSOR_BOXES` (`tests/unit.test.js`), which fails until a new one is listed. (Added 2026-12-09 after BA:4c's review: the next item scanned was saved as where a load is.)

23. A shared change arriving from another phone (a rack saved, a floor plan saved) may redraw an open form or editor, but leaves this person's work alone: a draft they haven't changed stays unchanged (Cancel doesn't ask), the cursor stays in the box it was in, and what they typed stays. Checked in the browser for the floor-plan editor ("another admin's rack save redraws the open plan…"). (Added 2026-12-09 after BA:5a's review: a rack saved by another admin made a clean plan "changed" and took the cursor from Add's size boxes.) The browser test also fails a section on any SVG size that goes negative or isn't a number, even for a moment, and on an invalid-attribute warning in the console (same day: the walls were drawn at a negative height while "200" was typed). This holds for anything redrawn when another phone's change arrives, not only forms: a bar, list or card redraws its words, never the buttons someone may be on (the filter bar keeps "Clear filters" focused while its count changes; checked in "free floor (BA:5b)"). (Widened 2026-12-10 after BA:5b's review: the filter bar was rebuilt on every change from another phone.)

24. A button that goes ahead anyway after a warning (like Shorten anyway) confirms only what its warning named. If anything it depends on changed since (a box retyped, the list it named), it warns again instead, and an earlier "anyway" never carries over to a new warning. Its browser check changes the value after the warning, presses the button, and sees the warning again with nothing saved. Older ones (Put it there anyway, BA:4b) get the check when next changed. (Added 2026-12-10 after P6's review: Shorten anyway saved a length typed after the warning, and an earlier Shorten anyway skipped the next one.)

25. Test data read back from the database is written in the shape the database gives back: a field that isn't saved is left out, never set to `undefined` or `null`, and a saved entry is checked against the built-in one it replaces (a flag the built-in one has and the saved one doesn't). (Added 2026-12-10 after BA:6a: a saved shelf kept the built-in "levels are a guess" flag, and the unit test passed because its data carried the flag.)
26. A new kind of item (where it can be: on a rack, on a shelf, lost, on the floor, needing a spot, shipped) gets a line in "every list takes every kind of item" in `tests/e2e.mjs`: search, Recently moved, Needs attention, Needs a spot, the pick list and export must all take it. (Added 2026-12-10 after BA:6a's review: the pick list crashed on an item on a shelf.)

## Publishing
18. Publish by merging into `main` (GitHub publishes once every test passes). By hand: `npx firebase deploy` from an up-to-date `main` only; it builds first and refuses to publish without the Firebase settings.
