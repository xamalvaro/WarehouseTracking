# Truck packer, wave 2: TP:2 3D truck and TP:3 Truck page
Two threads side by side, each one branch and one pull request. **TP:3 merges first**, with the flat view; TP:2 then pulls in main, hooks the 3D in and merges.

Read first: `docs/specs/truck-packer.md`, `coding-standards.md`, ADR 0029, ADR 0019, and `src/packer.js`.

**The look is approved** (Alvaro, 2026-12-23). Project files, `truck-packer/`: `mockup-desktop-night.png`, `mockup-phone-3d-and-flat.png`; how they were drawn is in `mockup-source/` (throwaway code: copy its measurements and colours, not its packing). Match the pictures. Anything the pictures don't show follows the map's existing buttons, lists and spacing.

## Between the two
`src/truck3d.js` (TP:2) exports:
```
openTruck(host, { truck, loads }, { colors, still, onPick(id), onLost() }) → { update({ truck, loads }), pick(id or null), home(), lookDown(), close() }
```
`loads`: packTruck's `placed`, each with its colour `c` added (the item type's, `TOP` in `src/app/map/floor-plan.js`). TP:3 writes everything else on the page, 3D | Flat included, and keeps the 3D button hidden until TP:2 hooks it up.

## TP:3 Truck page
**Problem:** staff find out what fits while loading. **Files:** new `src/app/truck/truck-page.js` (more files there if it grows), its wire line in `src/app.js`, the button in `src/app/lists/pick-list.js`, `index.html`, new `src/truck.css`, new `tests/truck.mjs`, a What's new file.

- **Plan truck** sits with Scan to pick and Print pick list, only when the list has something to pick. It opens the page over the map; Close and Esc go back to the pick list as it was (standard 31).
- The list: everything on the pick list not yet shipped. On hold: left out, under Not on this truck with why.
- 26 ft box truck | 53 ft trailer, the last one chosen remembered on this phone.
- **Truck size** (Size on a phone): inside length, width and height, door width and height, weight limit, checked with `goodTruck`; **Use the usual size** puts the starting figures back. Kept on this phone, per truck.
- Items fit, floor used, weight of the limit with its bar, how many have no weight entered. Not on this truck: "door" and "size" one by one with the figures; "room" and "weight" grouped, with Show, and how many trucks it would take (`trucksNeeded`).
- Load in this order, numbered as in the flat view. Tapping an item in the list or the drawing picks it in both, and the bar says what it is; **Open it** opens the item as search does.
- Flat view: From above and From the side, in SVG. Words stay inside their shapes (standard 21). It is what a phone without 3D gets, and opens alone there.
- Live: an item changed, shipped or taken off the list on another phone plans the truck again, without losing the item picked, a box being typed in or the scroll (standard 23).
- Nothing is saved to the database. No stops, stacking, printing or moving by hand: later tickets.
- An empty truck (everything left out) says why, rather than showing a bare box.

**Checks:** `tests/truck.mjs`, one path as a worker on a phone (standard 12): add a job, Plan truck, see the counts, change truck, type a lower door and see an item left out with that reason, pick an item, another phone ships one and it goes, Close. Add it to the workflow's Browser job. The page goes into `tests/layout.mjs` as one more screen, and the workflow's "only on a visual change" line in the Layout check must also name `src/truck.css`. Don't add to `tests/e2e.mjs` or `tests/unit.test.js`.

## TP:2 3D truck
**Files:** new `src/truck3d.js`, `vite.config.js`, then the hook-up in `src/app/truck/truck-page.js` and `src/truck.css`.

- The truck as in the pictures: floor boards, see-through walls, wheels, the box truck's cab, the trailer's legs, tags Front wall and Doors. The picked item is in the theme's colour.
- Turn, zoom, tap to pick, Reset view, Look down. The whole truck is in view when it opens, on a phone and a computer.
- Kept fast as ADR 0019 says: drawn only when something changes, boxes in batches, at most 1.5 pixels, everything freed on close. Share code with `src/floor3d.js` only where it is a plain lift-out, not a rewrite of the 3D view.
- Loaded with `import()` when first shown. `three` is now used by two lazy files, so Vite may move it to a shared chunk that the service worker's `floor3d-` pattern misses: it, and the truck's own file, must stay out of what is saved ahead. Check the built `sw.js`, and add the check to the build test if one covers it already.
- Not on a device that can't draw 3D or has under 4 GB (`can3d` in `src/app/map/view-3d.js`), or when the first load fails offline: the flat view, with a line saying so.

**Checks:** one 3D step in `tests/truck.mjs` (tap an item, the bar names it), and one `measure` line in `tests/fps.mjs` for turning it on a phone.

## Both
- Real screenshots beside the mock-up in the pull request, phone and computer, day and night.
- Review the diff in a fresh context before handing back.
- A `progress/` entry. Leave "Now" in `PROGRESS.md` alone (the planner's).
- Retro suggestions: value 1 to 10, whether we have it, how it differs, benefit against drawback.
- Tell the planner's thread and the other wave 2 thread when the pull request merges.
