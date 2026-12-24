# Weight on each axle, wave 5: WD:5 Straps, load bars and the liftgate
One thread, one branch, one pull request. It starts once WD:4 (Pack for balance) is merged.

Read first: `docs/specs/truck-weight.md`, `standards.md`, `coding-standards.md`, ADR 0030, `src/ourtrucks.js`, `src/app/truck/axle-weights.js`, `sheet.js`, `our-trucks.js`, what WD:4 added to them, and `ourTruck`, `validTruckPlan` and `axlesKept` in `firestore.rules`.

**The look** (approved by Alvaro, 2026-12-24): project files, `truck-weight/mockup-holding-phone.png` (the list, the truck form) and `mockup-holding-sheet.png`. The items in it are made up, and its 1,250 lb liftgate is only an example.

**Problem:** a load moved back for balance doesn't lean on the front wall any more, and nothing says what to hold it with. Nor does anything say that an item is too heavy for the liftgate.

## Hold it in place: under the axle weights, and in a box on the sheet
1. **A bar in front**, only when the load doesn't start at the front wall: how far from the wall, and which items it is in front of. Add "to take weight off the front axle" (the trailer: "the drive axles") only when WD:4 moved the load, not when a person did. WD:4 already says to hold a load that starts away from the wall (`startHtml` in `src/app/truck/axle-words.js`): this list takes the place of that sentence, on the page and the sheet, so it is said once.
2. **A bar behind the last items**, when there is floor left between them and the doors: how far from the front wall, and which items. "Move it up after each stop" only with more than one stop.
3. **Straps rated for N lbs in all**: half of the weight on the truck, rounded up to 100. Items with no weight can't be counted: then "at least N", and how many aren't weighed. No weights at all: say that it can't be worked out, not 0.

The sheet's drawing shows both bars as dashed lines, readable in black and white. Nothing on the truck: no list.

**On the phone's first loading step** (a retro suggestion Alvaro picked, 2026-12-24): when the load starts away from the front wall, the step also says "Hold it with a load bar or straps", so the person loading sees it too. Use the same words as the list. No new test: add the words to the step's check in `tests/truck.mjs`. Look at it at 320 px.

The rule behind it: [49 CFR 393.106](https://www.law.cornell.edu/cfr/text/49/393.106): straps together are rated for at least half the cargo's weight. A strap from the truck to the cargo, or back to the same side, counts for half its rating, so N is what must count, and the guide says this in one sentence. It is advice for the loader, not proof that a load is legal: don't write "safe" or "legal" anywhere. A bar's own rating is on its label too.

## Too heavy for the liftgate
- A truck gets **Liftgate limit (lbs)** in its form, beside Weight limit. The usual box truck: **3,000**, a starting number (Penske lists up to 3,000 for its liftgates). The usual trailer: none. **0 means no liftgate**, and then nothing is said.
- An item on the truck that weighs more is listed in red words, like items alike together as in the picture: "This truck's liftgate takes 3,000. Use a dock or a forklift at both ends." On the sheet: its loading numbers. It is a warning: the item stays on the truck. An item with no weight isn't listed.

## Saved data (one-way door)
- One optional whole number for a truck (0 to 10,000), checked in the rules for `meta/trucks` and for a saved plan's own copy. A truck without it uses its kind's starting number and is as valid as before.
- An app from before this doesn't know the field. Do as ADR 0030 does for `axles`, so that a number an admin typed isn't lost without a word, and add a line there.

**Files:** a new small file for the sums with no page (which bars, straps, too heavy), its unit test, `src/app/truck/`, `src/ourtrucks.js`, `firestore.rules`, `src/truck.css`, the guide's truck topic, the glossary (load bar, liftgate limit), a What's new file.

**Checks, lean**
- Sums: a load at the wall has no front bar, a moved one has; a full truck has no back bar; half the weight with and without missing weights; an item at the liftgate limit is fine and one pound more isn't; 0 says nothing.
- Rules: one good save with the number, one without, one bad number, and the older app's save as for `axles`.
- One step added in `tests/truck.mjs`: the list for a moved load, and a limit typed in the form that then lists an item. Look at the list at 320 px and at the sheet on one page.

**Not in this ticket:** counting or choosing straps, tie-down points, anything for the Sprinter van.

**Hand back:** screenshots beside the pictures, a spec and a security review in fresh contexts, a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging:** this one changes database rules.
