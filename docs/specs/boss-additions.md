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

- [x] **BA:4b Put on the floor.** *Work medium.* Needs BA:4a. Built 2026-12-09 (ADR 0011). Decided with Alvaro: a load on the floor has **no card of its own on the overview**: search finds it ("On the floor · Floor B") and tapping it opens its **pop-up** (Stacked on another load, Pick up to scan, Put on another floor storage, Find a spot on a rack, Add to pick list, Flag needs attention, Print label). Defaults taken: Put on the floor is also on the aisle item menu and the Needs a spot card; until the building's size is entered floor storage has no sq ft, so nothing warns; a load whose letter is no longer on the plan needs attention. Not built: Edit details for a load on the floor (move it to a rack first).
  - Each floor storage gets one **floor storage label** (`F-A`), printed from Print labels › Floor storage. Scanning an item then `F-A` puts it on Floor A. On screen: **Put on the floor** in an item's menu, then choose a floor storage from a list.
  - Stored as `floor: "A"` instead of rack, side, level and position; the status is Stored. Database rules, `FIELDS` and an emulator test change together (standard 5). A new ADR records the shape.
  - **Stacked**: right after a load is put on the floor, "Stacked on another load" marks it (`stacked: true`); also from its menu. Stacked loads don't count toward used.
  - Used sq ft of a floor storage = length × width of every load on it that isn't stacked; free = its own sq ft − used. Full → warning with **Put it there anyway**.
  - Where words ("Floor A"), search, the pick list, Needs a spot, the Space card (floor storage used and free; Floor space used) and the Excel export know about floor storage. Moving off the floor is a scan of a rack or dock label, as today.
  - Edit floor plan: Delete refused while loads are on it; deleting an empty one reminds to take its label down.
  - Checks: browser: scan an item then a floor storage label, seen on the other phone; the full warning and Put it there anyway; Stacked not counted; delete refused with loads on it.

- [x] **BA:4c On the floor – other; Find a spot; counting.** *Work small to medium.* Needs BA:4b. Built 2026-12-09. Decided with Alvaro: Other's loads **count toward Floor space used** (a Space card row, used only); the note is **required and changeable** (Change note), the last 5 notes on loads there are one-tap buttons; Find a spot with no floor storage with room (or no building size) **lists them all** as looking full (or "size not known yet") with the usual warning, and On the floor – other last; a count of Other lists loads by note and **Move it here on the map asks for the note**.
  - **On the floor – other**: one printed label (`F-OTHER`); scan an item, then it, and type a short note ("by Dock 2", or tap one of the last notes used); the same from Put on the floor › Other. Not drawn; tracked, searchable, in the pick list and the export as "On the floor – other: by Dock 2".
  - Find a spot offers floor storage with enough free sq ft (most free first) only when no rack level fits (too tall, too heavy, no room).
  - Counting a floor storage (and On the floor – other) from the count screen, like a rack side.
  - Checks: browser: F-OTHER with a note seen on the other phone and found by search; a too-tall item gets floor storage from Find a spot; counting a floor storage.

- Grilled BA:5 with Alvaro 2026-12-09 (five questions). The boss wants **unused space shown as accurately as possible**, so the floor plan itself becomes **to scale** first (BA:5a), then loads on the floor are drawn and tapped through a **floor view** (BA:5), then **free floor** is shown on the plan (BA:5b). Found while grilling: JK reads ~3,500 sq ft though its lease says ~5,000, because square feet come from the drawing (its share of the walls × the building's real size) and JK is drawn about 30% too small; the walls are also drawn at 950 × 576 whatever the building's real shape. Typing real sizes beside a rough drawing was considered and turned down (right numbers, wrong picture). A traced background image of the landlord's plan was set aside (coding standard 2 stores no images; only if measuring by hand is too much). ADR 0012.

- **Measurements** (Alvaro, 2026-12-09, from the building's leasing plan, his marked-up plan and a tape; length is left to right along the back wall, width back wall to the front). Positions don't matter (Alvaro: "as long as their space is taken from the total"): only sizes are measured.

  | Shape | Size | Sq ft | Counts as |
  |---|---|---|---|
  | Warehouse walls | 195 × 175 ft | 34,125 | (leasing plan: ±33,541 after its cut-outs) |
  | JK | 45.5 × 110 ft | 5,005 | Tenant |
  | 24hrOffice | 22.5 × 44.5 ft | 1,001.25 | Tenant |
  | HumRo, upper | 22.5 × 21 ft + 22.5 × 44.5 ft | 1,473.75 | Tenant |
  | HumRo, bottom | 47.5 × 42.5 ft | 2,018.75 | Tenant |
  | Office space | 62.7 × 42.5 ft | 2,664.75 | Not usable |
  | Truck pickup | 60 × 42.5 ft | 2,550 | Not usable |
  | Forklift charging | 9 ft × 38 ft 1 in (right wall to Floor A) | 342.75 | Not usable |
  | Floor A | 36 ft 10 in × 38 ft 1 in (JK to Forklift charging) | 1,402.7 | Floor storage |
  | Stage zone 1 | 94 in × 24 ft | 188 | Floor space |
  | Stage zone 2 | 22 × 40 ft (next to HumRo bottom; ours) | 880 | Floor space |
  | Shelves | units of 72.5 × 24 in, side by side: Shelf 1, 2 and 5 one unit (72.5 × 24 in), Shelf 3 two (145 × 24 in), Shelf 4 six (435 × 24 in); 11 units | 132.92 | Shelves |
  | Racks | depth 50 in a side, all five; lengths as in rack setup (confirmed): R1 120 ft, R2–R5 100 ft | 3,416.7 floor | Racks |

  Expected Space card once typed in: tenant 9,498.75 (28%), not usable 5,557.5 (16%), racks 3,416.7 (10%), shelves 132.92 (0.4%), floor space 15,519.2 (45%). **Dock 4 loading isn't real** (it is Truck pickup): removed. The front row cross-checks: Office 62.7 + HumRo bottom 47.5 + Stage zone 2 22 + Truck pickup 60 = 192.2 of 195 ft. Data IT on the marked-up plan is ignored (Alvaro).

- [ ] **BA:5a Floor plan to scale.** *Impact high, work medium.* Needs the building's real size typed (BA:1) to do anything. Decided with Alvaro 2026-12-09: **sizes are real, places are rough** ("it doesn't matter where they sit as long as their space is taken from the total"), and **every area counts its full real size**.
  - **The walls take the building's real shape.** Once the real length and width are typed (or changed), the walls' drawn height is set so height : width = width ft : length ft, and **everything inside stretches with them** (each item's y and height scaled by the same factor, from the back wall), so nothing moves relative to the walls. From then on one foot is the same distance across and down: **feet per unit** = length ft ÷ the walls' drawn width. A toast says "Floor plan stretched to the building's real shape: check the sizes". Undo and Cancel take it back like any edit.
  - **Sizes in feet.** In Edit floor plan the side panel of a selected area, floor storage, shelf or stage zone shows its real size, **Length (ft)** (left to right) × **Width (ft)** (back wall to the front), and its square feet ("45.5 × 110 ft · 5,005 sq ft"); both are boxes (one decimal place, so 38 ft 1 in is typed 38.1): typing one resizes the shape from its top-left corner. While dragging a corner the panel updates live and the size snaps to whole feet. Places are dragged roughly, no feet shown or snapped for them.
  - **Full sizes, overlaps pointed out.** Square feet no longer go to the shape drawn on top: every area, floor storage and shelf counts its **whole** size inside the walls (two overlapping pieces of the same tenant still count once each). Where two shapes overlap, Edit floor plan outlines both and the side panel says "Overlaps 24hrOffice: drag them apart"; Save still works. The Space card's existing "adds up to more than the building" warning stays. (Changes BA:1's rule "where areas overlap, the space goes to the one drawn on top".)
  - **Racks drawn at their real size.** A rack's drawn length comes from its rack-setup length and its drawn width from depth × sides (once its depth is typed in the rack form); its corners can't be dragged then (the panel says "Its size comes from the rack form"), only moved. Before its depth is known it keeps its drawn size. Walkways are still worked out from where racks stand.
  - **The built-in plan** (`DEFAULT_LAYOUT`) gets the measured sizes above (and loses Dock 4 loading), so tests and a fresh site start right. The live site's saved plan is changed by an admin typing the sizes (a checklist in PROGRESS).
  - No new fields: the plan still stores x, y, w, h in units, so an older app reads and saves it as before (no format change). Before the building's size is typed nothing snaps or stretches, and the panel says "Type the building's real size first (select the warehouse walls)".
  - Checks: unit (the stretch keeps every item's place relative to the walls; feet ↔ units both ways; snapping; a rack's drawn size from length, depth and sides; full sizes with overlaps; the built-in plan's Space numbers equal the measurements table: tenant 9,498.75, not usable 5,557.5, racks 3,416.7, shelves 132.92, floor 15,519.2); browser: type the walls' size, see the plan's shape change and Undo take it back; type JK 45.5 × 110 and its sq ft reads 5,005 on the plan and the Space card on the other phone; a dragged corner snaps to whole feet; two overlapping areas are pointed out and both keep their full size; a rack with a depth can't be resized; words still fit (standard 21) after the stretch.

- [ ] **BA:5 Floor view: loads on the floor drawn on the map.** *Impact medium, work medium.* Needs BA:5a.
  - **On the overview plan** each load on the floor is drawn inside its floor storage, seen from above (the item's type colours, like the racks' loads), **to scale** (its length × width in feet against the plan's feet per unit); laid out in rows in the order they were put there (oldest first), since the map knows which floor storage a load is in, not where. If they don't all fit to scale, or the building's size isn't known yet, they're **shrunk to fit** together. **Stacked** loads are drawn on top of the load put down just before them, offset, with a "Stacked" tag. Loads that need attention get the attention mark. On the floor – other isn't drawn (no place on the plan).
  - **Floor view**: tapping a floor storage on the plan zooms into it (the same zoom as walking into an aisle) and the floor view fades in: that floor storage filling the view at its real proportions, its loads drawn larger the same way, each with its job on a plate when it fits; header "‹ Overview", "Floor A · name", "3 loads · 120 of 400 sq ft used" (or "size not known yet"). Tapping a load opens its **pop-up**. A list of its loads under the drawing (phone) or beside it (desktop) keeps every tap target 44 px. **Count this floor storage** and **Find a spot** buttons. ‹ Overview zooms back out.
  - **Fill card**: "Rack fill by aisle" becomes **"Fill by aisle and floor storage"**: after the aisles a row per floor storage ("Floor A · 3 loads · 120 of 400 sq ft", a one-bar gauge, %, amber over 85%); tapping it opens its floor view.
  - Checks: browser: a load put on the floor appears in its floor storage on both phones; a stacked one drawn on top; tapping Floor A zooms in and tapping a load opens its pop-up; the list's tap targets 44 px (`tapSizes`); the fill row and its %; 60 fps still holds with a full floor storage, zooming in and out.

- [ ] **BA:5b Show free floor.** *Impact high, work small.* Needs BA:5.
  - The overview's **Empty space** view (today: free rack space) also shades **free floor**: floor space (walkways, stage zones, floor storage) that nothing is drawn on, and inside floor storage the part no load covers. A total on the plan: "8,400 sq ft free floor" (floor space less floor used, as on the Space card).
  - Checks: unit (free floor equals floor space less floor used); browser: turn on Empty space and see floor shaded and the total, matching the Space card.

- [ ] **BA:6 Shelving like racks.** *Impact medium, work large.*
  - Shelves (Shelf 1 to 5 on the plan) get the same setup as racks: real length, levels with height limits, sides, and labels. Walking into a shelf shows it drawn to scale like a rack side, and items can be added, moved, scanned and counted there.
  - Builds on the rack setup (`src/racks.js`, ADR 0006): a shelf is a rack with a `kind: "shelf"` and its own letters, so most of the rack view is reused rather than copied.
  - Shelf space joins the BA:2 space card as its own row.
  - Checks: unit (shelf setup builds like racks); browser: add an item on a shelf, scan it there, count a shelf.
