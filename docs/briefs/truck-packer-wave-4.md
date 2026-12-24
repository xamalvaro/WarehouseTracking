# Truck packer, wave 4: TP:5 Loading steps and the printed sheet
One thread, one branch, one pull request. It starts once TP:4 (Stops and stacking) is merged.

Read first: `docs/specs/truck-packer.md`, `coding-standards.md`, `src/app/truck/`, and `src/slip.js` for how a printed page is made here.

**The look:** project files, `truck-packer/`: `mockup-loading-steps-phone.png`, `mockup-loading-sheet.png` (made-up items and places).

**Problem:** the plan says where everything goes, but the person loading has to work it out from a list and a drawing.

**Files:** new files in `src/app/truck/` for the steps and the sheet (its HTML with no page or Firebase, as `slipHtml`), `src/truck3d.js` (loaded, now and later items), `src/truck.css`, `index.html`, `tests/truck.mjs`, a What's new file.

## Start loading
- **Start loading** and **Print loading sheet** sit by "Load in this order".
- One item at a time, in the plan's order: its number, name, label, size and weight; **Get it from** (`placeText`, where it is in the warehouse now); **Put it** ("Left side, 10 ft 6 in from the front wall", "against the front wall", "On top of 9"); **Which way** (long side along or across the truck, left out for a square one); its stop.
- Left and right are as seen facing the front wall from the doors, which is how a loader stands. `y` counts from the left wall. The distance is to the item's near-front edge (`x`), in feet and inches.
- The drawing, 3D or flat: loaded items in their stop's colour, this one in the theme's, later ones as outlines only.
- **Loaded, next** and **Back**, big enough for gloves. After the last: "All 17 items are loaded", what isn't on the truck, and Close. **Stop loading** goes back to the plan.
- How far it got is kept on this phone, by item and not by number. **Loaded, next doesn't tick the pick list and doesn't ship anything**: picking and shipping stay where they are.
- Live: loaded items never move. If another phone's change alters the plan while loading (an item shipped, taken off or added), say so once, naming what changed, and offer **Start again with the new plan**; until it is pressed the steps go on with the plan they started with, without items that are gone (and without anything meant to go on top of one: that one is listed as needing a place).
- Truck size, truck choice, stops and stacking can't be changed while loading.
- A computer shows the same, with the steps in the side panel.

## The sheet
- As in the picture: one table, a heading per stop, the drawing from above, what isn't on the truck and why, Loaded by and Date. The company's name or logo at the top right, as on a packing slip.
- Black on white only: stops told apart by number and by at most four greys, the numbers readable on each.
- One truck of 17 items fits one letter page. A longer list goes on to more pages with the table's heading repeated, and no row split across two.

**Checks:** add to the one path in `tests/truck.mjs`: start, two steps on, back, the drawing's counts of loaded and later items; another phone ships a later item and it is said; stop and start again picks up where it was. The words for Put it get a small unit test in `tests/packer.test.js` or a new file beside it (left, right, middle, front wall, on top, feet and inches). The sheet: one check that every item is on it once, and a printed page looked at by eye.

**Hand back:** screenshots beside the mock-up (phone and computer, day and night, 3D and flat) and the sheet as a PDF, a fresh-context review of the diff, a `progress/` entry, "Now" left alone, retro suggestions as before, and a message to the planner's thread when it merges.
