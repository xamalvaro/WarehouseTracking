# Truck packer (TP)
Approved by Alvaro, 2026-12-22 (the Claude Doc "3D truck packer plan"); file names matched to ADR 0029 on 2026-12-23.

**Plan truck** on the Pick list opens a truck, drawn in 3D, with every listed item already placed in it. Trucks: a **26 ft box truck** and a **53 ft trailer**. The page shows what fits, what doesn't and why, the floor and space used, and the weight.

Not in this version: other kinds of truck (a Sprinter van is TP:8, on hold), legal axle weights, tying down, booking carriers, showing plans to customers.

## Words (into GLOSSARY.md with TP:1)
- **Truck**: what a load goes in: a 26 ft box truck or a 53 ft trailer. Never "vehicle" or "container".
- **Truck plan**: where each item goes in one truck. Never "load plan" (a load is an item on the floor).
- **Front wall** / **doors**: the truck's two ends. Loading starts at the front wall.
- **Stop**: one delivery on the truck's trip, a customer or a job. The first stop is unloaded first.
- **OK to stack on**: marked by a person, for this truck plan only: another item may sit on this one.

## Starting sizes (whole inches, pounds)
| | 26 ft box truck | 53 ft trailer |
|---|---|---|
| Inside length × width × height | 311 × 97 × 99 | 630 × 98 × 108 |
| Door width × height | 93 × 82 | 98 × 105 |
| Weight limit | 9,700 (10,000 until WD:2: 26,000 loaded less 16,300 empty) | 42,000 |

The smaller published figures (sources in the Claude Doc). A person can type their truck's real sizes.

## Rules
1. In: everything on the pick list that hasn't shipped. Items on hold are left out and listed.
2. An item may turn a quarter turn on the floor. It is never laid on its side.
3. Nothing is stacked unless the item below is marked OK to stack on.
4. A stacked item sits wholly on **one** item below, and both have a weight entered. Everything on an item, all the way up, together weighs no more than it does (Alvaro, 2026-12-23).
5. The last stop loads first, against the front wall, or farther back when an axle would be over (WD:4, `docs/specs/truck-weight.md`). No stops set: one stop. When not everything fits, the last stop's items get the room first and the first stop's are left out; the page names each stop that is short (Alvaro, 2026-12-23). Several stops is the usual trip.
6. An item goes in only if it fits through the door upright, one way round (its width or its length across the door) and its height under the door's.
7. The total weight never passes the limit: items that would are left out with that reason. Items with no weight are placed, and counted as "no weight entered".
8. The same items, truck and choices always give the same plan, whatever order they are handed over in. A good plan quickly, not a proven best one.
9. Anyone on staff can plan a truck. Customers never see it.
10. Until TP:6 a plan is on this phone only; no database change before then.

## The shape between the maths and the screens
`src/packer.js`: no page, no Firebase, no three.js (ADR 0029: sums with no page stay in `src/`).
```
TRUCKS: { box26: { id, name, l, w, h, doorW, doorH, maxLbs }, trailer53: {…} }
goodTruck(t) → whether typed sizes make sense
packTruck({ truck, items, stops = [], stackOn = [], sideDoor = false }) → {
  placed: [{ id, x, y, z, l, w, h, turned, on }],  // in loading order
  left:   [{ id, why }],                             // "door" | "size" | "weight" | "room", or in a van "between"
  totals: { floorPct, spacePct, lbs, noWeight, balance }
}
trucksNeeded({ truck, items, stops, stackOn }) → whole number (items no truck can take aren't counted)
```
- `items`: `{ id, l, w, h, weight?, stop? }`. `stops`: stop ids, first delivery first. `stackOn`: item ids.
- `x`: inches from the front wall toward the doors. `y`: inches from the left wall, facing the front wall. `z`: inches off the floor. `x, y, z` is the item's nearest-to-zero corner.
- A placed `l` is along the truck and `w` across it, **after** turning; `turned` is true when the item's own length runs across the truck.
- `on`: the id of the item it sits on, or null.
- `sideDoor`: a van's side door may be used too (SV:4, `docs/specs/van.md`). What goes in by it has `via: "side"` and is loaded last, after everything that goes in by the rear doors; nothing else has `via`.
- `balance`: the entered weight's middle, 0 at the front wall to 1 at the doors; null with no weights. A guide only.

`checkPlaces({ truck, items, places, stops, stackOn, sideDoor })` (TP:7) checks a whole set of places against the same rules and hands back `{ placed, bad: [{ id, why, other }], behind: [{ id, by }], totals }`: `placed` in loading order (from the front wall, each item with what is on it), `bad` the ones that can't stay there, `behind` the items a later stop's stand in the way of (a warning only). Where a move ends up (flush within 3 inches, the arrows, a turn, on top, the first free place) is in `src/moves.js`.

## Tickets
| Ticket | Main files | Waits on |
|---|---|---|
| TP:1 Packer | new `src/packer.js`, new `tests/packer.test.js` (added to `test:unit` in `package.json`), `GLOSSARY.md` | nothing |
| Mock-up (planner) | none; Alvaro approves it | nothing |
| TP:2 3D truck | new `src/truck3d.js`, `vite.config.js`, the hook-up in `src/app/truck/truck-page.js` | TP:1, mock-up |
| TP:3 Truck page, with a flat view | new `src/app/truck/truck-page.js`, `src/app.js` (its wire line), `src/app/lists/pick-list.js` (the button), `index.html`, new `src/truck.css`, new `tests/truck.mjs` | TP:1, mock-up |
| TP:4 Stops and stacking | `src/app/truck/`, `src/packer.js` | TP:2, TP:3 |
| TP:5 Loading steps and printed sheet | `src/app/truck/`, `src/truck.css` | TP:4 |
| TP:6 Saved plans and own truck sizes | `src/sync.js`, `firestore.rules`, `tests/emulator.test.js`, `src/app/truck/`, an ADR | TP:5 |
| TP:7 Move by hand | `src/app/truck/`, `src/truck3d.js`, `src/packer.js` | TP:6 |
| TP:9 Tours and Help | `src/tour.js`, `src/clips.js`, `index.html` | TP:7. Asked by Alvaro, 2026-12-23 |
| TP:10 Small phones | `src/truck.css` | QA sweep, findings 1 and 2 |
| TP:8 Sprinter van | to be planned | Off hold (Alvaro, 2026-12-24): planned in `docs/specs/van.md` |

The packer's tests and styles go in their own new files, so `tests/unit.test.js`, `tests/e2e.mjs` and `src/style.css` don't grow (Alvaro, 2026-12-23: those two test files are split after the packer).

TP:6, own truck sizes: not all trucks are the same (Alvaro, 2026-12-24). Every size can already be typed under Truck size, but there is one set of sizes for the box truck and one for the trailer, kept on that phone only. TP:6 lets a truck be saved under its own name ("Box truck 2") with its own length, width, height, door and weight limit, for everyone in the company to pick.

Waves: TP:1 with the mock-up · TP:2 with TP:3 (TP:3 merges first) · TP:4 · TP:5 · TP:6 alone · TP:7 · TP:9 · QA sweep · TP:10, then one real truck loaded from a plan · TP:8 when Alvaro takes it off hold.

Watch for in TP:2: `three` is then imported by two lazy files, so Vite may move it to a shared chunk that the service worker's `floor3d-` pattern misses. It must stay out of what is saved ahead (ADR 0019).
