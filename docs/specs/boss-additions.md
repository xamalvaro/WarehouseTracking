# Boss Additions

Asked for by Alvaro on 2026-12-07. **These come last**: after the planned batches (Batch 4 step 2 tickets 2 and 3, step 3, and T4). Ordered by most impact for the least work first.

## What the map knows today (why the order is what it is)
- The floor plan (`src/layout.js`) is drawn in screen units, **not feet**. Square feet need the building's real size first, so that comes in BA:1.
- Racks know their real **length** (inches, rack setup) but not their **depth**; rack square feet need the depth (BA:2).
- Tenant spaces are already drawn as filled areas (JK, 24hrOffice, HumRo), so their square feet are cheap once the scale is known.
- Items can only be on a rack, waiting for a spot, or shipped. Pallets on the floor are a new kind of place (BA:4).

## Questions for Alvaro
1. ~~The building's real inside length and width in feet.~~ Answered 2026-12-08: not measured yet; admins type it in Edit floor plan later.
2. ~~"Three different metrics": tenant space or shelf space as the third?~~ Answered 2026-12-08: tenant space (BA:1), next to floor space and rack space; shelf space joins with BA:6.
3. ~~Rack depth: are all racks the same depth?~~ Answered 2026-12-08: not measured yet; admins type each rack's **depth of one side** in the rack form. Racks with an aisle on both sides are two rows back to back, so their floor is length × depth × 2.
4. Floor pallet spot size: one standard spot (e.g. 4 × 4 ft, one 40 × 48 pallet plus room to walk) or any size?
5. Does tenant space count as "not available" in the totals? (Assumed yes.) Also decided 2026-12-08: every zone (Office space, Truck pickup, Forklift charging, Dock 4 loading) is **not usable**.

## Tickets (in this order)

- [x] **BA:1 Real size of the building; tenant space in sq ft.** *Impact high, work small.* Built 2026-12-08, as grilled with Alvaro: the size is typed on the warehouse walls in Edit floor plan (`lengthFt`, `widthFt`); the **Space card** shows Tenant space and **Not usable** (every zone); tenant areas show their sq ft on the plan; where areas overlap the one on top gets the space. JK was drawn under 24hrOffice and HumRo: now only its own rectangle. New zones **Forklift charging** and **Dock 4 loading** (rough places, to be dragged to size).
  - Admins enter the building's real length and width once (stored with the floor plan); everything on the plan gets a real size from it.
  - Each tenant area shows its square feet on the floor plan and in a small "Tenant space" table (JK 12,400 sq ft, HumRo …, total). Areas with the same name (HumRo has two) are added together.
  - Checks: unit (sq ft worked out from the scale, two same-name areas add up); browser (admin sets the size, the table shows on another phone).

- [x] **BA:2 Space in sq ft: floor and rack, used and free.** *Impact high, work small to medium.* Grilled with Alvaro 2026-12-08:
  - **Rack depth**: admins type each rack's depth of one side (whole inches, 12–120, may be left empty) in the rack form (Edit rack, and the side panel in Edit floor plan). Saved as `depth` next to `len` in `meta/racks`. A two-sided rack is two rows back to back.
  - **Rack space** is shelf area on every level: length × depth × sides × levels. Used = the length items take along each level (as "% full" in the aisle view, each side capped at the rack's length) × depth. Not a share of the building (it can be more than the floor). On the Space card: one row per rack (total, used, free, % used) and a Total row; tap a rack for its levels; one line per level across all racks ("Top: 60% used"). A rack with no depth says so and isn't in the totals. Doesn't need the building's size.
  - **Floor space**: the building minus the racks' floor (real length × depth × sides), shelves (drawn size), tenant space and Not usable. Walkways and stage zones count. Used: "Not tracked yet" until BA:4. Shown once the building size and every rack's depth are entered; never below 0.
  - The card's first table splits the building: Floor space, Racks, Shelves, Tenant space, Not usable; they add up to the building.
  - Not in BA:2: the Excel export (BA:2b), floor used (BA:4), shelf space (BA:6).
  - Checks: unit for each number against a small hand-sketched plan (numbers in the test comment first); browser: an admin types a depth and the other phone's card shows it; placing an item changes rack used; tapping a rack opens its levels; the card fits a phone.

- [x] **BA:2b Export to Excel as a real Excel file.** *Impact medium, work small to medium.* Decided 2026-12-08, right after BA:2. Built 2026-12-08. Also decided with Alvaro: the size as three number columns (Length, Width, Height in inches) plus a Size word (Small to Oversize, pallets and crates only); Last moved and Added as real Excel dates; the Space sheet holds the card's rounded numbers (shares as real percentages, so "under 1%" shows as 0%); the CSV export is replaced.
  - Export to Excel downloads a real `.xlsx` with an **Items** sheet (today's columns) and a **Space** sheet (every row of the Space card, each rack level too). Bold, frozen header; column widths; numbers as numbers; text kept exactly as typed (no lost leading zeros in a PO, no job turned into a date). No formula escaping needed.
  - Made in the app, no outside library (an .xlsx is a zip of a few XML files): loaded only when Export is pressed, works offline.
  - Checks: unit: open the produced file and check both sheets cell by cell; browser: Export downloads one .xlsx.

- [ ] **BA:3 Floor pallet zone in the top right.** *Impact medium, work small.*
  - A new kind of area on the floor plan, **Floor storage**, drawn in the top right of the warehouse (between the back wall and Racks 4 and 5, left of the Dock 4 loading zone; exact size from Alvaro, or moved with the floor-plan editor from Batch 4 step 2).
  - Divided into numbered **floor spots** (size from question 4), shown as a light grid, named by zone and number ("Floor A-07").
  - Counted as floor space in BA:2.
  - Checks: unit (spots fit inside the zone, numbered in order); browser: the zone and its spots show on desktop and phone.

- [ ] **BA:4 Pallets on the warehouse floor.** *Impact high, work medium to large.*
  - **Suggestion:** treat a floor zone like a rack with one level. Each floor spot gets a **floor spot label** (printed like rack labels, `F-A07`), so moving a pallet to the floor is the same two scans as today: the item, then the floor spot label. On the screen: "Put on the floor" in an item's menu, then tap a free spot on the plan.
  - An item on the floor is stored with `floor: "A"` and `spot: 7` instead of rack, side, level and position. "Needs a spot", Find a spot, search, the pick list, counts and the Excel export all learn about floor spots ("Floor A, spot 7").
  - Find a spot offers free floor spots when no rack level fits (too tall, oversize).
  - Database rules and `FIELDS` change together (standard 5); an emulator test for every new field; ADR for "floor spots are places like racks".
  - Checks: browser: scan an item then a floor spot label, see it on the other phone; a too-tall item gets a floor spot from Find a spot; counting a floor zone.

- [ ] **BA:5 Floor pallets drawn on the map.** *Impact medium, work small once BA:4 is done.*
  - Each pallet on the floor is drawn in its spot on the overview floor plan (the same pallet drawing as on the racks, seen from above, with its job), and flagged ones get the attention mark. Tapping one opens its details.
  - The floor zone shows how full it is (spots used of total), like the rack fill per aisle.
  - Checks: browser: a pallet put on the floor appears in its spot on both phones; tapping it opens it; 60 fps still holds with a full floor zone.

- [ ] **BA:6 Shelving like racks.** *Impact medium, work large.*
  - Shelves (Shelf 1 to 5 on the plan) get the same setup as racks: real length, levels with height limits, sides, and labels. Walking into a shelf shows it drawn to scale like a rack side, and items can be added, moved, scanned and counted there.
  - Builds on the rack setup (`src/racks.js`, ADR 0006): a shelf is a rack with a `kind: "shelf"` and its own letters, so most of the rack view is reused rather than copied.
  - Shelf space joins the BA:2 space card as its own row.
  - Checks: unit (shelf setup builds like racks); browser: add an item on a shelf, scan it there, count a shelf.
