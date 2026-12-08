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
7. Saves send only the fields that changed, never a whole record (two people editing one item must both keep their change). A form sends only what was changed in it since it was opened: a form held open must not overwrite a newer save by someone else with the values it started from. (Widened 2026-12-08 after BA:2's review: an open rack form could wipe another admin's depth.)
8. Deleting is a one-way door. Loosening any delete rule needs an emulator test that proves a stranger and a signed-out visitor still can't.

## Screens
9. Plain, short, sentence-case text. Buttons say exactly what they do. No technical words on screen ("sync", "Firestore", "cache").
10. Works on a phone held upright, a phone held sideways and a desktop. Tap targets at least 44 px.
11. Animate only `transform` and `opacity`. Whole-screen changes (a view appearing) use opacity only. `npm run test:fps` must pass.

## Tests
12. Every new thing a person can do gets a browser check that does it through the screen (`tests/e2e.mjs`), not through internal functions.
13. A bug fix starts with a test that fails because of the bug.
14. A new check must be shown to fail once (break the code on purpose) before it's trusted.
15. Before handing back: unit, rules and browser tests all pass, run after the last change.
16. In a browser check, a box that changes the screen while you type (names in the editor, search, the new-item forms) is typed into one letter at a time (`pressSequentially`), as a person types. Elsewhere `fill` is fine. (Added 2026-12-08: `fill` puts the whole value in at once and hid a bug that lost the cursor after one letter.)
17. `src/app.js`, `src/editor.js` and the GitHub workflow files are formatted by Prettier: run `npm run format` before committing; `npm run format:check` must pass (it also catches a workflow file GitHub couldn't read).
20. A check that something works offline is done by a phone that never used it online earlier in that test run. (Added 2026-12-08 after BA:2b: an export done online had already saved the file maker, so the offline check passed with it missing from the offline copy.) (Numbered 20 so the numbers older notes refer to stay the same.)
21. Words drawn on the floor plan or a rack stay inside the shape they name, measured on screen in a browser check on a desktop and a phone, at small, thin, turned and long-named sizes too, not only the built-in ones. (Added 2026-12-08 after BA:3's review: floor storage's words spilled out of small or turned floor storage, and the only check looked at Floor A.)

## Publishing
18. Publish by merging into `main` (GitHub publishes once every test passes). By hand: `npx firebase deploy` from an up-to-date `main` only; it builds first and refuses to publish without the Firebase settings.
