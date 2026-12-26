# 2026-12-25: Undo with an item's details open
- Asked: Alvaro said to fix it. Found in the demo's error log (two "Cannot read properties of undefined (reading 'rack')" on a phone, 2026-12-21).
- Was: an item moved into the aisle on screen has its details open. Undo took it off the rack, then the app stopped while drawing the details of an item that was no longer there: the undo was saved, but "Undone" never showed and parts of the screen stayed old.
- Done: after any change made here, the details close when their item is no longer on a rack or shelf (`closeIfGone` in `src/app/data/redraw.js`). A change from another phone already did this; both now use the same lines.
- Evidence: the new browser check (Find a spot, Move here, Undo) gave the log's exact error before the fix, and passes with it. It has a line in `tests/sabotage.mjs`.
- Not fixed here: the log's two other errors are in Google's Firestore library, as the page was closing.
