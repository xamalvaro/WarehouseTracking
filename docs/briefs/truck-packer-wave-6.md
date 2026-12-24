# Truck packer, wave 6: TP:7 Move items by hand
One thread, one branch, one pull request. It starts once TP:6 (Saved plans and our own trucks) is merged.

Read first: `docs/specs/truck-packer.md`, `coding-standards.md`, `src/packer.js`, `src/truck3d.js`, `src/app/truck/`, and the ADR TP:6 wrote.

**The look:** project files, `truck-packer/`: `mockup-move-phone.png` (a place that fits, and one that doesn't) and `mockup-move-desktop.png` (made-up items).

**Problem:** the packer doesn't know everything the loader does: this crate has to be by the doors, that one can't touch the wall. Today the plan can't be changed, only followed or ignored.

**Files:** `src/packer.js` (checking and settling places: sums only), `tests/packer.test.js`, `src/truck3d.js` (dragging), new files in `src/app/truck/`, `truck-page.js`, `kept.js`, `src/truck.css`, `index.html`, the saved plan's fields (`src/sync.js`, `firestore.rules`, `tests/emulator.test.js`), `tests/truck.mjs`, a What's new file.

## Moving
- **Move items** sits by Start loading. It opens the same page with the moving controls; **Done** goes back. Nothing moves by accident outside it.
- Tap an item to pick it, then drag it: in the view from above, or along the floor in 3D. In 3D a drag that starts on the picked item moves it; any other drag turns the truck as before.
- Dropped within 3 inches of a wall or another item, it goes flush against it.
- **The arrows** move the picked item to the next thing it meets that way (a wall or an item), or 1 inch with a long press. Everything can be done with them and the buttons, without dragging: gloves, a keyboard, a screen reader. On a keyboard the arrow keys do the same.
- Arrows point as the drawing does: left is toward the front wall in the view from above. In 3D they keep that meaning whichever way the truck is turned; the buttons' names say it in words ("Toward the front wall").
- **Turn**: a quarter turn, about its middle, then settled if that is within 3 inches. **Put on top**: then tap the item to go under it. **Take off**: goes to "Not on this truck", as "Taken off by hand".
- Items not on the truck get **Place it**: the first free place from the front wall that fits. When none does, or a rule stops it, it says which.
- An item with others on top moves with them.
- **Undo** steps back through every move since Move items was opened. **Pack again** drops all moves and packs as usual; it asks first, and Undo brings them back.

## What is refused, and what is only a warning
- **Refused**, saying why, and the item goes back: overlapping another; sticking out of the truck; higher than the inside; too big for the door; over the truck's weight limit; stacking against rules 3 and 4. On top of an item not marked OK to stack on: offer to mark it, never do it silently.
- **A warning only**: an item of a later stop in the way of an earlier one, by name and number, as in the picture. "In the way": it stands nearer the doors and overlaps it across the truck, or sits on it. The person may have a reason.
- One function in `src/packer.js` checks a whole set of places (`checkPlaces`), used for moves, for a saved plan opened, and to test `packTruck`'s own answer.

## After a move
- From the first move on, **every place is held**: nothing is packed again by itself. The page says "2 items moved by hand".
- An item that ships or leaves the list leaves its place empty; whatever was on it goes to "Not on this truck" as needing a place. A new item goes there too, as "Added since", with Place it.
- An item whose size changed, a smaller truck, or a changed stacking mark can break a place: those items come off with the reason, the rest stay. The order of stops changed: places stay, and the warning is worked out again.
- The loading order and its numbers are worked out from the places: front wall first, below before on top, and never an item that could not get past one already loaded. The steps and the sheet use it.
- Not while a loading is under way.
- Saved plans keep the places: a new optional field, items at most 500, each number checked. A plan without it is packed as before. Say in the pull request what a phone on the version before does with such a plan: it must not save over the places.

## Checks
- `tests/packer.test.js`: `checkPlaces` on each refusal once, `packTruck`'s plans all pass it, the loading order from moved places.
- `tests/truck.mjs`, on its one path: drag one item flat; one by arrows only; an overlap refused; Undo; another phone ships an item under another; save, open elsewhere, same places. One drag in 3D.
- Rules: one good save with places, one bad.
- Dragging is smooth in 3D with 60 items on the phone profile; nothing is drawn while still.

**Hand back:** screenshots beside the mock-up, a short clip of a drag on a phone, a spec and security review in fresh contexts, a `progress/` entry, "Now" left alone, retro suggestions as before, and a message to the planner's thread. **It changes database rules, so don't merge without Alvaro's yes.**
