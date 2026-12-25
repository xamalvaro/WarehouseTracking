# Sprinter van: SV:4 Loading through the side door
One thread, one branch, one pull request. Starts when SV:3 is merged (it is, PR 172) **and Alvaro has approved the mock-up**. Read first: `docs/specs/van.md` (above all "The side door"), `docs/specs/truck-packer.md`, ADR 0030, `standards.md`, `coding-standards.md`.

**The look**, in the project files: `van/mockup-side-door-phone.png`, `mockup-side-door-desktop-night.png`, `mockup-side-door-sheet.png`. `van/prototype-side-door.diff` is the planner's sketch: it shows that it works, it isn't code to copy.

## Build
1. **Packer.** `packTruck({ ..., sideDoor: true })` for a van, by the spec's rules. A placed item that went in by it has `via: "side"`. Without `sideDoor`, and for a truck with no side door (`sideDoorOf`), every plan stays the same to the inch. The offer is a second plan with it on: make it only when something was left out.
2. **`checkPlaces`** knows the same: with it on, an item in front of the wells that couldn't be rolled past them holds its place if it can come in by the side door. `behind` looks at each item's own way out. Move items by hand works with it on.
3. **The page.** The "Side door" box under the tiles, only when more items fit with it ("4 of 4 items fit with the side door", **Use it**) or while it is on (which items, **Rear doors only**). The numbers by the door in the flat view, "Side door" in the loading list.
4. **Loading steps:** "Go in by", Side door or Rear doors, only in a plan that uses the side door. **Sheet:** "Side door:" before where it goes, and the numbers by the door.
5. **Kept** with the pick list's plan on this phone, and in a saved plan. Switching to a truck without a side door leaves it out.
6. The how-to guide gets one line.

## Take care
- **Saved plans: a one-way door.** An app from before this leaves out the items that came in by the side. Work out what it does when it then saves over the plan, and refuse that if it would lose their places (ADR 0030 gets a point).
- **The rules stop at 1,000 steps a save** and a trailer's plan is close to that: one optional true or nothing, for vans only, and run the test "the plans that take the rules the longest".
- What was loaded in "Loading" keeps its places when the plan changes: `clearOfWells` and `sameStart` take for granted that everything came in by the rear doors.
- Words: it is advice, never "safe" or "legal".

## Tests (lean)
The packer in `tests/packer.test.js`: 3 pallets in the 3500 and 1 without; the stop order at both doors; nothing on a well; box truck, trailer and van without it unchanged. One rules test for the field. In `tests/truck.mjs`, one pass: offer, use it, load, sheet, save, open again. 320 px.

**Hand back** screenshots beside the pictures, a spec review and a rules review in a fresh context, a `progress/` entry with "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging.**
