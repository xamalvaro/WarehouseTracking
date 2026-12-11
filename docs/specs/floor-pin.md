# Floor pin and Still here? (FP)

Asked for by Alvaro on 2026-12-11: "Add the pin feature as optional but notes required and the followup after a couple of days of 'still here'". Grilled 2026-12-11 (three questions, each answered by Alvaro; the rest are Claude's defaults, agreed with "yes"). The trade-offs page is `design/floor-pin-tradeoffs.html`.

## Why
A load **On the floor – other** (BA:4c) has only a typed **floor note** ("by Dock 2"); the map says "not on the map". People searching for it must know where "by Dock 2" is, and nothing tells anyone when the note has gone stale because the load was moved.

## What is decided

### Still here? (FP:1)
- Covers **every load On the floor – other**, pinned or not. Loads in floor storage (Floor A…) are not covered.
- A load is **due** when **2 days (48 hours)** have passed since it was **last seen**: put there, or confirmed since. Weekends count (Alvaro: "2 days").
- Shown **under Needs attention** (Alvaro), as a problem line: "Still here? Put down 3 days ago · by Dock 2" ("Last seen 3 days ago" once it has been confirmed). No card of its own, no setting.
- The load's pop-up then offers:
  - **Still here**: last seen becomes now; a history entry ("Still here, by Dock 2").
  - **Move it**: the pop-up's usual move choices (put on a rack, Put on the floor, Find a spot).
  - **Not found**: flags it with the existing flag, reason "Not found by Dock 2 on Dec 13" (the same `flag(id, why)` Count uses).
- Last seen is also set by: putting it On the floor – other, **Change note**, a **Count** of On the floor – other that finds it, and (FP:2) placing or moving its pin.
- Loads already On the floor – other from before FP:1 have no last seen: their time put there (`t`) counts instead.
- The app has **no notifications**: Still here? is seen only by someone who opens the app. Not in scope.

### Pin (FP:2)
- **Optional. The floor note stays required.** The note box and Enter work exactly as now (a scanner gun's flow is unchanged, coding standard 22); **Add pin** sits beside it, and in the load's pop-up (**Move pin**, **Remove pin** once placed).
- Placing: on a **phone**, two taps: tap the rough area, the plan zooms in (like walking into floor storage), tap the spot. On a **computer**: one click, then drag to adjust. Esc / Cancel keeps the old pin (or none).
- **Allowed:** walkways, stage zones, open floor, in front of docks.
- **Refused** (Alvaro: not in Not usable zones), each saying why: on a rack or shelf; outside the walls; on a tenant area or a **Not usable** zone (Office space, Truck pickup, Forklift charging, Dock 4 loading, any zone); inside floor storage: "That's Floor A. Put it in Floor A instead?" (puts it there, note and pin dropped).
- Drawn as the load **from above at its real size** on a measured floor plan (like a load in floor storage, BA:5), with a **marker** big enough to see and tap on a phone (44 px target, coding standard 10). Tapping opens its pop-up. **Search** (and its result's "show on the map") zooms to it.
- **Free floor** (Empty space view) takes the load's square feet off at its spot; the "Less N sq ft … (not on the map)" line counts only loads without a pin.
- A pin a later floor plan edit leaves on a rack, shelf, zone, tenant area, floor storage or outside the walls: **Needs attention**: "Its pin is on Rack 3: move the pin".
- The pin is **cleared** when the load leaves On the floor – other (to a rack, floor storage, Needs a spot) or ships. A stacked load may have its own pin.
- History: "Pin placed", "Pin moved", "Pin removed", with who and when.
- **Count** of On the floor – other shows the pinned loads on the plan beside its list.
- Export: an **On the map** column (Yes / blank) for On the floor – other loads.

### Not in scope
Phone notifications; Still here? for floor storage loads; a setting for the 2 days; named landmarks to pick from; pins for loads in floor storage.

## Data (ADR 0014)
Two new item fields, **both added in FP:1** so phones reload only once:
- `seenAt`: ms since 1970, only On the floor – other; null once the load leaves, never deleted.
- `pin`: `{ x, y }` in floor plan units (like every shape), only On the floor – other; null when removed or the load leaves, never deleted.
Each goes in `FIELDS` (`src/model.js`), `validItem` (`firestore.rules`) and a test in `tests/emulator.test.js` (coding standard 5), with a `keepsSeenAt` / `keepsPin` rule like `keepsFloorNote`: an older app deletes fields it doesn't know, so a change that drops either while it is set is refused and that phone is told to reload. `toDoc` clears both when the load isn't On the floor – other.

## Tickets
Order: FP:1, then FP:2. Each is one session, started fresh with this spec, `GLOSSARY.md`, `coding-standards.md` and ADRs 0011, 0012, 0014.

- [x] **FP:1 Still here? (and both new fields).** (Built 2026-12-11.) `seenAt` and `pin` in `FIELDS`, `validItem`, `keepsSeenAt`, `keepsPin`, `toDoc`, emulator tests (a stranger and an older app's change refused; `pin` accepted but nothing on screen sets it yet). Due-ness as a pure function in `src/model.js` (unit-tested at 47:59 and 48:01 hours, with and without `seenAt`). The problem line in `problems(it)`; Still here / Move it / Not found in the pop-up; last seen set by put there, Change note and Count. History words. Browser checks through the screen (standard 12), including another phone seeing Still here clear the line; standard 26's list if it applies; `test:prove` sabotage lines (standard 14). Help section 7, README, glossary, go-live checklist line: **every phone reloads before FP:1 is used**.
- [x] **FP:2 Pin.** (Built 2026-12-11; pins follow the nearest shape on whole-plan tools, ADR 0014 amended.) Add pin / Move pin / Remove pin; two-tap placing on a phone, click and drag on a computer; the refusals above; drawing (to scale, marker, 44 px, words inside shapes per standard 21); tap opens the pop-up; search zooms to it; free floor at its spot; "Its pin is on …" under Needs attention; Count shows pins; export column; history. Check what **Measured floor plan** and **Use GK's measured sizes** (`useBuiltIn`) do to a pin (shapes move then; a pin should stay by the same rack: move pins with them, or list them under Needs attention) and amend ADR 0014 with the answer. Browser checks on phone upright, sideways and desktop (standard 10), another phone seeing a pin placed and moved; `test:fps` for the pin drawing.
