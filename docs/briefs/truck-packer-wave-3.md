# Truck packer, wave 3: TP:4 Stops and stacking
One thread, one branch, one pull request. It starts once TP:2 (3D truck) is merged.

Read first: `docs/specs/truck-packer.md` (rules 3 to 5), `coding-standards.md` (42 above all), `src/packer.js`, `src/app/truck/`.

**The look:** project files, `truck-packer/`: `mockup-stops-desktop.png`, `mockup-stops-phone.png` (made-up items, placed by the real packer). Anything the pictures don't show follows the truck page as it is.

**Problem:** GK's trucks usually make several stops, and the page plans every truck as one. `packTruck` already takes `stops` and `stackOn`; nothing on screen sets them.

**Files:** `src/app/truck/` (a file of its own for stops, and one for stacking if it grows), `src/truck3d.js` (the stops' colours), `src/truck.css`, `index.html`, `tests/truck.mjs`, `src/packer.js` only if a rule isn't met, a What's new file.

## Stops
- One stop per **job** to start with, in the order the jobs were added to the pick list. **By customer** makes it one per customer. Items with neither are one stop, "No job" or "No customer".
- The list is in delivery order: stop 1 is delivered first and sits by the doors. Up and down buttons move one; the cursor stays on the button just used, or its neighbour at an end.
- With one stop only, no Stops list: the page looks as it does today, colours included.
- With two or more, items take their **stop's** colour in both drawings, in the list and on the stop's number. Six colours, each with white writing readable on it by day and night, none close to the theme's colour that marks the picked item; a seventh stop starts over (the number still tells them apart).
- When not everything fits, the first stop's items are the ones left out (rule 5). That stop says so in red: "Short 4 items: no room left", or "over the weight limit". An item no truck could take (door, size) counts too, with its own reason.
- Load in this order has a heading per stop, last stop first.

## Stacking
- **OK to stack on** in the picked item's bar, on or off. **Choose** opens the whole list to tick, grouped by type, with a tick for all of a type.
- An item with no weight entered can't be ticked, and says why (rule 4).
- The flat view from above shows a stack's numbers on its top item, bottom first ("4+5"), inside its shape (standard 21). A stack too tall for that to be read shows its top number. The list says "On top of 4".

## Kept
- On this phone, for this pick list: the stops' order, by job or customer, and what is OK to stack on. An item or job that leaves the list is forgotten; a new job goes last. Nothing goes to the database (TP:6).
- Live (standard 23): a new item from another phone joins its stop, without losing the order, the ticks, the picked item or the scroll.

**Checks:** add to the one path in `tests/truck.mjs`: two jobs, move a stop, see the order and the drawing change; tick a crate and see an item on it; fill the truck and see stop 1 short, by name; another phone adds a third job. In `tests/packer.test.js`, only what isn't covered: when a truck is full, no later stop's item is left out for room while an earlier stop's item of the same size and weight is on.

**Hand back:** screenshots beside the mock-up (phone and computer, day and night, 3D and flat), a fresh-context review of the diff, a `progress/` entry, "Now" left alone, retro suggestions as before, and a message to the planner's thread when it merges.
