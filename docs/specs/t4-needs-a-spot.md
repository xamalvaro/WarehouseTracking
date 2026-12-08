# T4: Settle "Needs a spot"

Agreed with Alvaro on 2026-12-08 (grilling in the session that wrote this file). Words are from `GLOSSARY.md`. Decisions and reasons: ADR 0009. From the architecture survey, spot 4.

## Why
An item with a label that isn't on a rack yet had four names (database `new`, code `NEWBIES`, screen "new, not on a rack yet" and "waiting for a spot", glossary "Needs a spot"), and "new" also meant an unlinked blank label on the Scan screen. Anyone on the allowed list could delete such an item, and the app deleted any `new` item that dropped out of a phone's own list, not only the one being undone. And nobody could find one on screen: search, Needs attention and the floor plan only look at items on racks.

Nothing real is stored on the site yet, so the stored value changes now, with no transition period.

## What gets built
1. **One name.** Database `status: "needsSpot"`, code `needsSpot` (`NEWBIES` → `needsSpot`, `where: "new"` → `where: "needsSpot"`, `statusOf` in `src/model.js`), screen **"Needs a spot"** everywhere (details: "Needs a spot" instead of "new, not on a rack yet"). The rules accept only `stored`, `needsSpot`, `shipped`: `new` is refused.
2. **Who linked it.** New item field `addedBy`: the email of whoever linked it (or added it on a rack). Set once, never changed. `by` stays as it is (the display name of whoever last moved it). Coding standard 5: `FIELDS` in `src/model.js`, `validItem` in `firestore.rules`, and an emulator test change together.
   - On create: `addedBy` must equal the signed-in email; `addedAt` must be a number no later than the database's clock plus 5 minutes (a phone's clock can be a little fast; a later time would stretch the 2 hours).
   - On update: `addedBy` and `addedAt` can't change.
3. **Safe deleting.** The rules allow deleting an item that needs a spot only by:
   - the person who linked it (`addedBy` is their email), within **2 hours** of `addedAt`, by the database's clock; or
   - an admin, any time.
   Shipped items: unchanged (anyone allowed, for the 60-day cleanup). Stored items: never.
   The app deletes **only the item being undone** (the `link` step in Undo), never "every `needsSpot` item this phone can't see" (today's loop in `src/sync.js` `push`). If the database refuses the delete (after 2 hours, or sent late from offline), the item comes back on screen and the person is told plainly: "That item was linked over 2 hours ago, so it can't be undone. An admin can delete it."
4. **"Needs a spot" card** on the overview, next to Needs attention. One row per item: "Customer · Job" (or "Unknown item"), its type and size, and how long ago it was linked ("linked 25 min ago"). Hidden when there are none. Tapping a row offers:
   - **Find a spot** (the existing Find a spot, which already handles an item that needs a spot);
   - **Delete**, shown only to someone the rules allow (the person who linked it within 2 hours, or an admin), asking first.
   Search also finds items that need a spot, marked "Needs a spot" in the results.
5. **Bring over removed.** The button, `convertOld` and its helpers in `src/model.js`, the boxes code in `src/sync.js`, and their tests go. The old `boxes` collection and `meta/migrated` stay untouched in the database and in the rules (comment updated: "kept as it was; the map no longer reads it"). Deleting the old boxes is a separate one-way door, not part of T4.
6. **Blank label wording.** The Scan screen for an unlinked blank item label says "Blank label 7KQ2" instead of "New label 7KQ2". The code's `SC.view.type "new"` becomes `"blank"`.
7. **Paperwork.** ADR 0009 (written with this spec). Glossary: Needs a spot, Blank item label, Old box (written with this spec; update any wording the build changes). `docs/go-live-checklist.md` (written with this spec). README if it mentions Bring over. Survey spot 4 marked done.

## Checks (each shown failing once, coding standard 14)
- **Rules** (`tests/emulator.test.js`): status `new` refused; `needsSpot` accepted. Delete of a `needsSpot` item: the person who linked it within 2 hours yes; the same person after 2 hours no; a coworker no; an admin yes, also after 2 hours; a stranger and a signed-out visitor no (standard 8). Create with `addedBy` someone else's email refused; `addedAt` more than 5 minutes ahead refused; changing `addedBy` or `addedAt` on update refused. Stored items still can't be deleted.
  - The emulator can't move its clock: make "over 2 hours ago" with an item whose `addedAt` is 3 hours back, created through the emulator's rules-off admin path.
- **Unit**: `statusOf` gives `needsSpot`; the old `convertOld` tests removed with it.
- **Browser** (`tests/e2e.mjs`): link a blank label and walk away → the card shows it, and search finds it; Find a spot from the card places it, and it leaves the card; Undo right after linking deletes it (gone from the card and from a second phone); a coworker sees no Delete on someone else's item; an admin sees Delete and it works; a refused delete brings the item back with the message (make the item's `addedAt` 3 hours old in the seed); the Scan screen says "Blank label"; Bring over is gone. Typing into search uses `pressSequentially` (standard 16).
- Unit, rules, browser, frame rate and format check all pass after the last change (standard 15).

## Not in T4
Edit details for an item that needs a spot (place it first, as in P1); deleting the old `boxes`; clearing the test items on the live site (Alvaro, at go-live: `docs/go-live-checklist.md`); Batch 4 step 3 (on hold).

## Merge danger
**One-way door** for the stored status value and the new `addedBy` rule: once merged and published, items saved as `new` can't be edited or deleted from the app, and an older app still open on a phone gets its writes of `new` refused (no real users yet). Bring over is gone from the app (the old boxes stay in the database). Blast radius today: test data only. Rules and app go out together (merge to `main`).

## Size
One ticket, one fresh session. Read this file, ADR 0009, the glossary and coding standards first. Starting points: `src/model.js` (`statusOf`, `FIELDS`, `convertOld`), `src/sync.js` (`push` delete loop, boxes code), `src/app.js` (`NEWBIES`, `whereText`, `search`, the Scan `"new"` view, `bringOver`, the overview cards near Needs attention), `firestore.rules` (`validItem`, items delete), `tests/emulator.test.js`, `tests/e2e.mjs`, `tests/seed.mjs`.

## Built (2026-12-08)
- [x] All seven parts above. Small choices made while building: the card sits under Recently moved and Needs attention, full width; tapping an item that needs a spot in search opens Find a spot for it; the rules also refuse `needsSpot` on an item that has a rack; a refused Undo or Delete is said on the Scan screen when it's open, otherwise in the toast.
- Fixed along the way: Export to Excel and Needs attention crashed on any item that needs a spot (`problems()` read its rack).
- The app no longer puts a refused delete back itself: Firestore hands the item back to the listener, and the emulator test checks it comes back.
