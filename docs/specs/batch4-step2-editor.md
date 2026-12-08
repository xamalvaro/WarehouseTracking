# Batch 4 step 2: the floor-plan editor

Agreed with Alvaro on 2026-12-07 (grilling in the session that wrote this file). Words are from `GLOSSARY.md`.

## What admins can do
- **Admin**: an account on the allowed list whose entry has `admin: true` (`allowed/{email}`), set by Alvaro in the Firebase console. The database rules check it; the app only shows edit buttons to admins. Admins aren't managed from inside the app.
- **Edit floor plan** (admins, on a computer, tablet or phone):
  - Select anything on the floor plan; drag to move; drag a corner handle to resize; arrow keys nudge (Shift = 10). Works for racks, shelves, stage zones, areas, docks, labels and the warehouse walls.
  - Add, rename, turn a quarter turn and delete: shelves, stage zones, areas (tenant areas are filled and have a colour; zones are outlined) and labels.
  - Docks: move, resize, add. A new dock gets the next number (Dock 5); docks are never deleted or renumbered, because dock labels (`D-1`) and shipped items carry the number. At most 9 docks (the dock label holds one digit).
  - Racks: move and resize the drawing only. Not turned, added or deleted here (adding and removing racks is step 3). The drawing size is separate from the rack's real length.
  - Rack length and levels: the aisle view's **Edit rack** becomes admin only, and the same form opens when a rack is selected in the editor.
- **Saving**: changes show only on the admin's screen until **Save**. **Undo** steps back while editing; **Cancel** throws everything away. After Save every phone sees the new floor plan within seconds, with no reload. If another admin saved while you were editing, you choose whose version to keep. **Go back to the version before the last save** is kept.
- **Walkways are worked out from the floor plan**: a rack's east side and the next rack's west side share a walkway when they face each other (their lengths overlap), no rack is between them and the gap is at most 160 plan units. Otherwise a side has a walkway of its own. Closer than 24 there's no room to walk, so no shared walkway; any rack on the plan blocks the view. A side shares a walkway with at most one other side (two short racks side by side across from one long one: only one of them pairs). GK's plan gives today's walkways (A · B, C · D, E, F, G · H).

## Notes from the ticket 1 review
- An old saved floor plan with a turned rack (wider than long) still loads, and its walkways look wrong. Racks can't be turned in the editor, so this only comes from the old map; ticket 2 should refuse to save one.
- The size check lists level names from every rack ("Fits on: Top") without saying which rack; fine while GK's racks share level names.
- The aisle view's rack form uses `st.mode = "edit"`; rename it (e.g. `"rack"`) in ticket 2 so it isn't confused with edit floor plan mode.

## Not in this step
Adding or deleting racks (step 3, on hold since 2026-12-08 until a buyer is real: see `PROGRESS.md`), changing aisle letters or rack ids, deleting docks, turning racks, items on shelves or stage zones, managing admins in the app.

## Shape
- `src/racks.js`: the rack setup (racks with length, levels and aisle letter per side) and `buildRacks()`, which now works out walkways from the plan. It holds the only copy of the aisle letters: the floor plan's `sides` names go away.
- `src/layout.js`: the floor plan as data: `normalize`, ids, new items, turning, bounds. The old map's box-placing functions (boxes are gone) are removed.
- `src/editor.js` (new, ticket 2): edit mode: selection, drag, resize, Undo, the side panel. Own module, not more `src/app.js`.
- `src/sync.js`: still the only file that talks to the database: whether you're an admin, the live floor plan, saving it with the "someone else saved" check.
- `firestore.rules`: `admin()`; writes to `meta/racks` and `meta/layout` are admin only; you can read your own allowed-list entry.
- The floor plan document `meta/layout` is saved whole with a revision number (a deliberate exception to coding standard 7, because the admin chooses whose version wins): ADR 0008 in ticket 2.

## Tickets (blocking order 1 → 2 → 3)
- [x] **1. Admins, and racks read from one place.** (Done 2026-12-07.) `admin()` in the rules plus emulator tests (an admin can save racks and the floor plan; a non-admin on the allowed list, a stranger and a signed-out visitor can't; you can read your own allowed entry, not others'). The app learns whether you're an admin; **Edit rack** is shown only to admins. Walkways worked out from the plan; `sides` dropped from the floor plan; dead box functions removed from `src/layout.js`. Step-1 leftovers: the size checker no longer uses `RACKS.R2`; the plan's screen-reader label is built from the data; `tests/e2e.mjs` builds its letter table from the setup. ADR 0007 (admins). No visible change for admins.
- [x] **2. Edit mode: move, resize, save.** (Done 2026-12-07, ADR 0008; not merged yet.) Live floor plan (the map redraws when `meta/layout` changes, no reload). Edit floor plan button (admins); select, drag, resize corner, arrow keys; Undo, Cancel, Save; "someone else saved" choice; "version before the last save". Touch-friendly handles (44 px). Browser checks for each. ADR 0008.
- [x] **3. Add, rename, turn, delete.** (Done 2026-12-07; not merged yet.) On screen the "label" kind is **Floor text** (a label is a printed sticker). Save also refuses a plan with fewer docks than the last save (so going back to the version before a dock was added, or Keep mine, can't drop a dock), a blank name, and more than 9 docks. Add menu (shelf, stage zone, tenant area, zone, label, dock); side panel: name, area colour and filled/outlined, turn, delete (not racks or docks); a selected rack opens its length and levels form. Browser checks for each.
