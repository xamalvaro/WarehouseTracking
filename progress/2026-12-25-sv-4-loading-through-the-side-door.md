# 2026-12-25: SV:4, loading a van through its side door
- Asked: the last step of the Sprinter van plan (`docs/briefs/van-side-door.md`), built from the pictures Alvaro approved.
- Done: when more items fit in a van with its side door too, the truck page says so under **Side door**, with **Use it**. Then one or two items go in by it, in front of the wheel wells: 3 pallets in the Sprinter 3500 instead of 1. The page, the flat view, the loading list, the loading steps (**Go in by**) and the loading sheet say which. **Rear doors only** puts it back. It works with items moved by hand, and is kept in a saved plan.
- Saved data: `sideDoor`, yes or no, on a van's copy in a plan, checked in `firestore.rules` (ADR 0030, 8). Which items go in by it isn't saved: it follows from where they stand.
- Chosen:
  1. The yes or no sits on the plan's copy of the truck, not beside it: an older app sends that copy whole, without it, so the rules can tell its save apart and refuse it before places are lost.
  2. An item goes by the side door only when it has to, so the forklift is needed for as few as possible.
  3. Of two plans that take the same, the one loaded with the last stop first at both doors together.
  4. With the side door on and nothing going in by it, the box stays, so nobody forgets it is on.
  5. While loading such a plan on a phone the flat view is a little smaller: each step has a line more.
- Reviewed first by the thread that built it (found: a van that only a too heavy item could go in made the page count vans forever), then twice in a fresh context, for the spec and for the rules and saved field. Those found the field and rules right, and, fixed since: in a van with rear doors lower than its side door, items too tall for the rear doors were planned in through them (the side door is now never taken to be higher); counting the vans for a long list was slow; the side door stayed on for the next truck; and the test that an older app can't turn a van into a box truck had stopped proving it. Left as it is: once items are moved by hand the side door isn't offered for those left out, until **Pack again**.
- Evidence: see the pull request.
- Not tested: a real van, a real forklift at the side door, a real iPhone, a real printer. Where the side door starts (6 in from the partition) is a guess.
- Merge danger: **one-way door**. A phone still on an older app shows such a plan without the items that only fit through the side door, and its save over the plan is refused. Its rename and delete work.
- Retro, agreed by Alvaro: the truck page test says a page error where it happens, above the check it breaks.
