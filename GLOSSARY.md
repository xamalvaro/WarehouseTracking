# Glossary

Use these exact words on screen, in code, comments, tests and docs. Where the code still uses an older name, it's listed as *code:* so it can be found; new code uses the glossary word.

## Things in the warehouse
- **Item**: one thing stored in the warehouse, with an item label. Database: `items/{id}`. Never call it a "box" (that's a type, or an old box).
- **Type**: what kind of item: Pallet, Crate, Box, Un-palletized, Stock items. *Code:* `pallet`, `crate`, `box`, `unpal`, `stock`.
- **Weight**: how heavy an item is, in whole pounds (lbs), 1 to 10,000. Optional: "Weight not entered" when empty, and then never refused by a weight limit. Database: `weight`; removed only by an Edit details save that writes "weight" in the item's history (the rules refuse an older app's change that would drop it).
- **Size**: Small, Medium, Large or Oversize, worked out from the item's length, width and height. All sizes are whole inches.
- **Customer**: the company we are working with. Required on new items (not on an unknown item). Database: `customer`. Items from before 2026-12-07 have none and show "Not set".
- **Job**: the jobsite we were given by the customer, like "Ridgeview Elementary" (older items have a number like "Job 4521"). Required, except on an unknown item. On screen an item is named "Customer · Job".
- **PO**: purchase order number. Optional; saved empty and shown as "None" (older items may have the word "None" saved).
- **Unknown item**: an item saved before anyone knows what it is ("Unknown item: fill in later"). Database: `unknown: true`. Needs attention until its customer and job are filled in with **Edit details**.
- **Edit details**: changing an item's customer, job, PO, item number, type, size or notes from its details. Written in its history as "Details changed".
- **Item number**: the item number on the PO. Optional. Database: `itemNo`. On screen "Item #".
- **Old box**: a record from the previous map, in `boxes`. Real stock, but not brought over: the new map starts fresh (ADR 0009). Kept in the database, untouched; the map doesn't read it. (**Bring over** is removed in T4.)

## The building
- **Floor plan**: the map of the building: racks, shelves, areas, docks. Database: `meta/layout`. *Code also:* layout.
- **Edit floor plan**: admins changing the floor plan on screen: select, drag to move, drag a corner handle to resize, arrow keys to nudge; **Add** a shelf, stage zone, tenant area, zone, floor storage, floor text or dock; rename, **Turn a quarter turn** and **Delete** in the side panel. Only they see the changes until **Save**; **Undo** steps back; **Cancel** throws the changes away. *Code:* `src/editor.js`.
- **Side panel**: the panel beside the floor plan while editing (under it on a phone) for what's selected: its name, an area's colour and tenant area or zone, Turn, Delete, or a rack's length and levels.
- **Shelf**: a shelf drawn on the floor plan ("Shelf 4"), stored on like a rack with one side (BA:6): it has a **letter** after the racks' (Shelf 1 = J; skipping I, L and O; never changed or given again), a length, a depth (24 in), levels, and is **Reached from** one side (front or back, or left or right for one drawn taller than wide). A section on a shelf is one 72.5 in unit. Its levels start as a guess (4 × 18 in, **check this**) until an admin saves them in **Edit shelf** (Edit floor plan, the shelf selected). *Code:* kind `shelf`; its setup in `meta/racks` with `kind: "shelf"`, `letter`, `reach` (`f` or `b`), `levelsGuess`; `SHELVES`, `SHELF_FACES`, `RK`, `FC` in `src/app.js`. An item on one: `rack` = the shelf's id, `side` = `f` or `b`.
- **Shelf view**: one shelf's side drawn to scale like a rack side (larger), opened by tapping the shelf on the plan (a zoom, like the floor view): "Shelf 1 · J", reached from, items, how full. The aisle view's own code (view `av`, a shelf's face such as `S1f`). Count this shelf comes with BA:6b.
- **Shelf space**: the area on every level of the shelves: length × depth × levels, in square feet, used and free like Rack space; its own table on the Space card (BA:6).
- **Stage zone**: a stage zone drawn on the floor plan ("Stage zone 1"). Nothing is stored on it yet. *Code:* kind `stage`.
- **Area**: a named space on the floor plan, either a **Tenant area** (leased space: filled with its colour and marked "Leased", like JK) or a **Zone** (outlined, like Office space or Truck pickup). *Code:* kind `area`, `fill: true` for a tenant area.
- **Floor storage**: a place on the floor where loads of any size are set down (pallets, oversize crates), drawn on the floor plan anywhere, at any size, as many as needed (the first is in the top right, from JK to Forklift charging). Known by its **letter**, shown as "Floor A": given when it's added (the first letter no other floor storage has), never changed by renaming, moving, resizing or turning; at most 26 (Floor A to Floor Z). Its name can change ("By Rack 2"). It is floor space, and shows its own square feet on the plan. Holds loads **on the floor** (BA:4b), with **used** (length × width of every load in it that isn't stacked) and **free** (its square feet less used; below 0 when overfull). Can't be deleted while loads are on it. Never call it a "spot" (that's a place on a rack) or a "zone" (that's not usable). *Code:* kind `floor`, letter `code` (ADR 0010).
- **Real size**: the building's real inside length (left to right, along the back wall) and width (back wall to the front), in feet, typed in by an admin on the warehouse walls in Edit floor plan. Square feet everywhere come from it. *Database:* `lengthFt`, `widthFt` on the `building` item in `meta/layout`.
- **Space card**: the card on the overview: the building split into **Floor space**, racks, shelves, **Tenant space** (every tenant area, same names added together) and **Not usable** (every zone), in square feet and as a share of the building; then **Rack space** per rack and level. Where areas overlap, the space goes to the one drawn on top. *Code:* `spaceOf` in `src/layout.js`.
- **Rack depth**: how deep one side of a rack is, front to back, in whole inches, typed by an admin in the rack form. A rack with an aisle on both sides is two rows back to back, each this deep. *Database:* `depth` next to `len` in `meta/racks`.
- **Rack space**: the shelf area on every level of the racks: length × rack depth × sides × levels, in square feet. **Used** is the length items take along each level × rack depth (the same as "% full"); **free** is the rest. On the Space card per rack, per level and in total.
- **Floor space**: the building minus the racks' floor, shelves, tenant space and Not usable. Walkways, stage zones and floor storage are floor space. **Used** is what loads on the floor take (BA:4b).
- **Measured floor plan**: a floor plan where every shape has its real size typed in feet (**Length**, left to right; **Width**, back wall to the front), drawn from it to one scale (**feet per unit** = the real length ÷ the walls' drawn width), and counted at its whole size; sizes are typed, never dragged; places are rough (BA:5a, ADR 0012). *Database:* `measured: true` on the walls; `lengthFt`, `widthFt` on each shape.
- **Check this** (a size): a measured floor plan's size worked out from the drawing when the plan was turned measured, not yet typed or confirmed (**The size is right**). Counted, and listed on the Space card as "not checked yet" (BA:5a). *Database:* `ftGuess: true` on the shape.
- **Overlaps** (measured floor plan): two shapes drawn over each other; each still counts its whole size, so Edit floor plan outlines both and says "drag them apart" (BA:5a).
- **Sketch floor plan**: a floor plan whose shapes are only dragged to look right; its square feet are worked out from the drawing and shown as "about".
- **Floor view**: one floor storage drawn large, its loads seen from above, opened by tapping it on the plan or its row on the fill card (a zoom, like walking into an aisle). Loads are laid out in rows in the order they were put there, oldest first (the map knows which floor storage a load is in, not where in it), **drawn to scale** on a measured floor plan when they fit, otherwise **shrunk to fit** together. Tap a load for its pop-up (BA:5). *Code:* view `fv`, `st.floor`; layout `floorLayout` in `src/floorview.js`.
- **Fill by aisle and floor storage** (card): each aisle side's fill by level, then a row per floor storage with its used of sq ft and one bar; amber over 85% (BA:5).
- **Free floor**: floor space nothing is drawn on or stored on: walkways, stage zones, open floor and the part of floor storage no load covers. Shaded light amber in the Empty space view, with its total above the walls: Floor space less Floor space used (On the floor – other's loads taken off too, though not on the map). Right in how much, roughly right in where (ADR 0012). *Code:* `freeFloor` in `shownSpace` (`src/space.js`), `p-free` on the plan (BA:5b).
- **Not usable**: floor where nothing can be stored: every zone (outlined area), like Office space, Truck pickup, Forklift charging and Dock 4 loading. A new zone drawn in Edit floor plan counts too.
- **Floor text**: words written on the floor plan, like "Loading zones". *Code:* kind `label` (never call it a label on screen: a label is a printed sticker).
- **Version before the last save**: the floor plan as it was before the most recent Save, kept so an admin can go back one step. Database: `prev` in `meta/layout`.
- **Rack**: a long shelving unit with levels, known by its id (GK has R1 to R5; see Rack setup).
- **Level**: Top, Middle or Bottom. Each has a height limit ("fits items up to") and may have a **weight limit**.
- **Weight limit**: the heaviest single load a level takes, in whole pounds, set by an admin in the rack form; empty means no limit. A load heavier than it is refused on that level (BA:4a). *Database:* a map `maxWeight: { middle: 300 }` (level id → lbs) beside `levels` on the rack in `meta/racks`, never inside a level: an older app saves the levels list whole and would drop it (ADR 0006).
- **Rack side**: one long side of a rack. *Code:* `face`, written like `R2w` (Rack 2, west side).
- **Aisle**: the letter a rack side is called by when you face it: "Aisle B · Rack 2".
- **Walkway**: the floor between two facing rack sides, named by both aisles: "Walkway A · B". Worked out from where the racks stand on the floor plan; a rack side with nothing close across from it has a walkway of its own ("E"). *Code:* `walk`.
- **Section**: the stretch between two rack posts. Numbered from the back wall (section 1) toward the docks.
- **Rack setup**: the racks as data: each rack's length, levels and aisle letter on each side. The only place aisle letters are kept. *Code:* `src/racks.js` (`DEFAULT_RACK_SETUP`, `buildRacks`). Aisle letters and rack ids are printed on labels and stored on items, so they never change once in use.
- **Past the end of the rack** / **past-the-end stretch**: an item further along than the rack is long, left there when an admin shortened the rack ("Runs past the end of the rack", needs attention; its where words say "past the end of the rack"). In the aisle view it stands on a dashed stretch of floor drawn beyond the end post, only while something is past the end, where it can be tapped, opened and moved; nothing can be moved onto it. Save rack warns first when a shorter length would leave items past the end (Shorten anyway, Keep the old length). *Code:* `pastStretch` in `src/racks.js`, `geo(rack, side).past` (P6).
- **Spot**: where an item sits: rack, side, level and inches along the rack. *Code:* `rack`, `side`, `level`, `at`.
- **Dock**: a loading door. Numbered in floor-plan order (Dock 1 is `D-1` on its dock label). Docks are added, never deleted or renumbered; at most 9 (the dock label holds one digit).

## Labels and scanning
- **Label**: a printed sticker with a QR code.
  - **Item label**: belongs to one item.
  - **Blank item label**: an item label printed ahead of time, not yet linked to an item. Scanning one shows "Blank label 7KQ2" (before T4: "New label").
  - **Rack label**: names one aisle, level and section.
  - **Dock label**: names one dock.
  - **Floor storage label**: names one floor storage: `F-A` for Floor A. One per floor storage, never per load. Take it down when its floor storage is deleted. Printed with them: the one **F-OTHER** label, for On the floor – other.
- **Code**: the text in an item label's QR code, like `I-7KQ2`. Made from a label number.
- **Label number**: the number behind a code. Handed out by `meta/seq`; each phone holds 20 so it can label items offline.
- **Link**: scanning a blank item label for the first time, which creates the item it belongs to. Who linked it is kept in `addedBy` (their email), never changed; Add item here keeps it too. Items from before T4 have none.
- **Move**: scan an item label, then a rack label (or a floor storage label, or a dock label).
- **Put on the floor**: putting an item in a floor storage by choosing it on screen (from an aisle's item menu, the Needs a spot card, or a load's pop-up), instead of scanning its label.

## Item states
- **Needs a spot**: has a label but isn't on a rack yet. Listed on the overview's **Needs a spot card** (tap one for **Find a spot**, or **Delete**) and found by search. Only the person who linked it (within 2 hours, by Undo or Delete) or an admin (any time) can delete one (ADR 0009). *Database:* status `needsSpot`. *Code:* `needsSpot`. (Before T4: status `new`, code `NEWBIES`, "new, not on a rack yet" on screen; never call it "new".)
- **Stored**: on a rack or on the floor. *Database:* status `stored`.
- **On the floor**: stored in a floor storage, not on a rack. Also called a **load** (on the floor). Drawn inside its floor storage on the plan and in its floor view (BA:5); found by search; tapping one opens its **pop-up**. *Database:* `floor: "A"` (the letter), `rack: null`; `floor` becomes null when it leaves the floor, never deleted (ADR 0011). *Code:* `onFloor`, list `FLOOR_LOADS`.
- **On the floor – other**: on the floor anywhere that isn't floor storage (by a dock, in a walkway), with a **floor note** of where ("by Dock 2"; required, up to 40 characters; **Change note** in its pop-up). Put there by scanning the item, then the one printed **F-OTHER** label, or by choosing it last in Put on the floor. No size of its own, so never looks full; its loads count toward Floor space used. *Database:* `floor: "OTHER"`, `floorNote`; floorNote becomes null when it leaves, never deleted (BA:4c, ADR 0011). *Code:* `onOther`, `OTHER`.
- **Stacked**: a load on the floor sitting on another load ("Stacked on another load"). It takes no floor space. *Database:* `stacked: true`, only on the floor.
- **Looks full**: floor storage whose free square feet are less than what a load needs. A warning, never a refusal: **Put it there anyway**.
- **Shipped**: has left the building. Deleted automatically 60 days after shipping.

## Working together
- **Export to Excel**: the button in Data and account that downloads a real Excel file (`warehouse-2026-12-08.xlsx`) with two sheets: **Items** (every item in the warehouse, not shipped ones) and **Space** (every row of the Space card, rack levels too, with the card's numbers). Made in the app, no outside library; works offline. *Code:* `src/export.js` (the sheets), `src/xlsx.js` (the file). The numbers both the card and the Space sheet show: `shownSpace` in `src/space.js`.
- **Pick list**: the shared list of items to pull. Database: `meta/picklist`.
- **Count**: checking one rack side, one floor storage or On the floor – other: items found against items expected. Database: `meta/counts`, keyed by the rack side (`R2w`), `F-A` or `F-OTHER`.
- **Allowed list**: the Google accounts that may open the map. Database: `allowed/{email}`. Anyone not on it is signed out and sent to the **Not authorized** page (`public/not-authorized.html`).
- **Admin**: someone on the allowed list who can also change rack sizes and the floor plan. Database: `admin: true` in their `allowed/{email}` entry, set in the Firebase console.
- **Overview** / **Aisle view**: the two main screens: the whole floor plan, and one rack side. *Code:* `ov`, `av`.
- **Offline**: no connection. Changes wait on the phone and are sent when it's back ("Offline · 2 waiting").
- **Back online**: shown for 3 seconds when the connection returns, then "Sending 2…" while waiting changes go out. **Connecting…**: online, but the map hasn't reached the warehouse data for over 4 seconds.
- **Account button**: the button at the right of the header showing who is signed in (name and email on a computer, initials on a phone). Opens a menu with the full email, **Switch account** and **Sign out**.
