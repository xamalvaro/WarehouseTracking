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
4. ~~Floor pallet spot size: one standard spot or any size?~~ Answered 2026-12-08: **any size**, mixed loads (mostly oversize) are the norm. No fixed spots: **floor storage** holds as many loads of any size as fit, drawn any size, anywhere, as many as needed (also next to racks); known by a letter that never changes ("Floor A", ADR 0010). One-off places are "On the floor – other" with a note (BA:4).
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

- [x] **BA:3 Floor storage in the top right.** *Impact medium, work small.* Built 2026-12-08, as grilled with Alvaro (question 4: any size; ADR 0010):
  - A new kind of thing on the floor plan, **Floor storage** (`kind: "floor"`), added with Add › Floor storage and moved, resized, renamed, turned and deleted in Edit floor plan like the rest; any size, anywhere, as many as needed (at most 26). Not divided into spots.
  - Each has a letter that never changes ("Floor A"), shown on the plan and in the side panel.
  - The first, **Floor A**, in the top right: across from where JK ends to where Forklift charging starts, down from the back wall about a fifth of JK's depth, leaving a walkway before Racks 4 and 5 (Alvaro: one area, with a walkway; rough size, to be dragged to fit).
  - Floor space (BA:2), with its own square feet on the plan once the building's size is entered.
  - Checks: unit (Floor A's place and walkway, letters given and kept, A to Z, broken letters fixed, square feet); browser: Floor A on desktop and phone, Add › Floor storage gives Floor B and keeps the letter when renamed and turned, saved and seen on the other phone, its square feet.

- **BA:4 Pallets on the warehouse floor.** *Impact high, work medium to large.* Grilled with Alvaro 2026-12-08 and split into three tickets, built in this order, one session each:
  - Decided: a load on the floor can be marked **Stacked** (sitting on another load): it then doesn't count toward used floor. Floor storage that looks full **warns** ("Floor A looks full: 12 sq ft free, this needs 20") with **Put it there anyway**. Racks **refuse** what doesn't fit: a full section (as before) and now a too-tall item too (the "anyway" button goes); the app suggests a level or floor storage that fits. Items get an optional **Weight** and rack levels an optional **Weight limit** (the heaviest single load). Deleting a floor storage with loads on it is refused; deleting an empty one says "Take down the Floor C label", and its letter may be given again. **Nothing is drawn or tapped on the plan in BA:4** (BA:5): loads on the floor are found by search, the pick list, counts, the Space card and the export. Find a spot offers floor storage **only when no rack level fits**.

- [x] **BA:4a Racks refuse what doesn't fit; weight.** *Work small to medium.* Built 2026-12-08.
  - An item too tall for a level is refused there, like a full section, everywhere an item is put on a rack: scanning a rack label, dragging in the aisle view, Add item here. The "put it there anyway" button goes; the app suggests the nearest level and section that fits (as for a full section).
  - **Weight (lbs)**: optional on every item, whole pounds 1 to 10,000, typed when adding an item and in Edit details; shown in its details ("Weight not entered" when empty) and in the Excel export (a number column). Database: `weight` (standard 5).
  - **Weight limit (lbs)**: optional on each rack level, next to its height ("fits items up to"), whole pounds 1 to 10,000, in the rack form; empty means no limit. Saved as a map `maxWeight: { middle: 300 }` beside `levels` on the rack in `meta/racks` (an older app saving the levels list leaves a map alone); a form, and the save itself, send only what was changed (standard 7).
  - A load heavier than a level's weight limit is refused there (scan, drag, Add item here) and Find a spot skips that level. **An item with no weight is never refused by weight.**
  - Checks: unit (a level refuses too tall and too heavy, no weight passes, Find a spot skips both); rules (weight accepted 1–10,000 whole, refused otherwise); browser: a too-tall scan is refused and the suggestion works; an admin sets Middle to 300 lbs and a 350 lb load is refused on another phone; weight typed in Add and Edit details and seen on the other phone; the export's Weight column.

- [ ] **BA:4b Put on the floor.** *Work medium.* Needs BA:4a.
  - Each floor storage gets one **floor storage label** (`F-A`), printed from Print labels › Floor storage. Scanning an item then `F-A` puts it on Floor A. On screen: **Put on the floor** in an item's menu, then choose a floor storage from a list.
  - Stored as `floor: "A"` instead of rack, side, level and position; the status is Stored. Database rules, `FIELDS` and an emulator test change together (standard 5). A new ADR records the shape.
  - **Stacked**: right after a load is put on the floor, "Stacked on another load" marks it (`stacked: true`); also from its menu. Stacked loads don't count toward used.
  - Used sq ft of a floor storage = length × width of every load on it that isn't stacked; free = its own sq ft − used. Full → warning with **Put it there anyway**.
  - Where words ("Floor A"), search, the pick list, Needs a spot, the Space card (floor storage used and free; Floor space used) and the Excel export know about floor storage. Moving off the floor is a scan of a rack or dock label, as today.
  - Edit floor plan: Delete refused while loads are on it; deleting an empty one reminds to take its label down.
  - Checks: browser: scan an item then a floor storage label, seen on the other phone; the full warning and Put it there anyway; Stacked not counted; delete refused with loads on it.
  - **Clear out the old data** (Alvaro, 2026-12-08: "remove all the data from the old map, just keep the sign-in details and the map layout"). A **one-way door**: grill the exact list first, then a backup, a dry run that lists what would go, and Alvaro's yes before anything is deleted on the live site. Proposed, to confirm in BA:4b's grilling:
    - Delete: the old map's `boxes` and `meta/migrated` (this replaces ADR 0009's "kept untouched": write a new ADR); every test item in `items`; `meta/picklist`, `meta/counts`, `meta/cleanup`.
    - Keep: `allowed` (who can sign in, and who is an admin), `meta/layout` (the floor plan, with floor storage and the building's size).
    - To ask: is `meta/racks` (rack lengths, depths, weight limits) part of "the map layout"? (Recommended: keep.) Keep `meta/seq` (label numbers), or printed blank labels and new item labels could get the same code twice (recommended: keep). Is everything in `items` test data, or are some real loads already?
    - How: a script run from Alvaro's computer with admin access (the app's rules don't let anyone delete these, on purpose), with an export of the database taken first, and `docs/go-live-checklist.md` updated to match.

- [ ] **BA:4c On the floor – other; Find a spot; counting.** *Work small to medium.* Needs BA:4b.
  - **On the floor – other**: one printed label (`F-OTHER`); scan an item, then it, and type a short note ("by Dock 2", or tap one of the last notes used); the same from Put on the floor › Other. Not drawn; tracked, searchable, in the pick list and the export as "On the floor – other: by Dock 2".
  - Find a spot offers floor storage with enough free sq ft (most free first) only when no rack level fits (too tall, too heavy, no room).
  - Counting a floor storage (and On the floor – other) from the count screen, like a rack side.
  - Checks: browser: F-OTHER with a note seen on the other phone and found by search; a too-tall item gets floor storage from Find a spot; counting a floor storage.

- [ ] **BA:5 Floor pallets drawn on the map.** *Impact medium, work small once BA:4 is done.*
  - Each load on the floor is drawn inside its floor storage on the overview floor plan (no spots since BA:3, so they are laid out to fit, not where they really stand) (the same pallet drawing as on the racks, seen from above, with its job), and flagged ones get the attention mark. Tapping one opens its details.
  - Each floor storage shows how full it is (square feet used of total), like the rack fill per aisle.
  - Checks: browser: a load put on the floor appears in its floor storage on both phones; tapping it opens it; 60 fps still holds with a full floor storage.

- [ ] **BA:6 Shelving like racks.** *Impact medium, work large.*
  - Shelves (Shelf 1 to 5 on the plan) get the same setup as racks: real length, levels with height limits, sides, and labels. Walking into a shelf shows it drawn to scale like a rack side, and items can be added, moved, scanned and counted there.
  - Builds on the rack setup (`src/racks.js`, ADR 0006): a shelf is a rack with a `kind: "shelf"` and its own letters, so most of the rack view is reused rather than copied.
  - Shelf space joins the BA:2 space card as its own row.
  - Checks: unit (shelf setup builds like racks); browser: add an item on a shelf, scan it there, count a shelf.
