# Sprinter van: SV:1, SV:2 and SV:3
Three threads one after the other, one branch and one pull request each. **None starts before the driver's drop-off page has merged**: it changes `src/app/truck/`, `src/sync.js` and `firestore.rules` too. Branch from the latest main.

Read first: `docs/specs/van.md` (numbers, rules, what was tried), `docs/specs/truck-packer.md`, `docs/specs/truck-weight.md`, `standards.md`, `coding-standards.md`, ADR 0030 and 0031.

**The look** (approved by Alvaro, 2026-12-24, rear doors only): project files, `van/mockup-van-phone.png`, `mockup-van-pick-and-form-phone.png`, `mockup-van-desktop-night.png`. `van/prototype-packer-wheel-wells.js` and `van/prototype-truck3d.js` are the planner's sketches: they show that it works, they aren't code to copy as is.

**Which vans:** two usual ones, the Sprinter 2500 and the Sprinter 3500 (Alvaro, 2026-12-24: "build for both"). They don't have one yet, so nobody can measure a real one: the numbers are the spec's.

**Every thread hands back:** screenshots beside the pictures where something shows, a spec review in a fresh context (and a security one for SV:2), a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging.** The box truck and the trailer pack to the inch as before in all three.

**Not in these three:** loading through the side door. That is SV:4, planned after SV:3, so don't build anything that takes for granted there is only one way in.

## SV:1 Van sums
**Problem:** the packer takes the floor for an empty rectangle, and nothing knows how the weight is shared from side to side.

**What it does**
- The two usual vans in `src/packer.js` and their axles in `src/axles.js`, with the spec's numbers. They must not show in the list of trucks yet: that list is drawn from `TRUCKS`, so keep them out until SV:3.
- One new number for a van, `between`: inches between the wheel wells. Where the wells are follows from it, the width and the rear axle (rule 1). One function hands them out, for the packer, `checkPlaces` and the drawings alike.
- `packTruck`: rules 1 and 2. A gap that a well blocks is still used beside and behind the well. The slide for balance (WD:4) never ends on a well: take the next number of inches that is free, or else another plan, as when no slide is enough.
- `checkPlaces`: a place on a well comes off with a new reason, `"well"`, and one too wide to pass the wells with `"pass"`. Give their words where the other reasons have theirs.
- `src/axles.js`: for a van, each leg also has the share of the whole weight on the left, and whether it is past 52% on a side (rule 5). An item with no weight: can't tell.

**Files:** `src/packer.js`, `src/axles.js`, `tests/packer.test.js`, `tests/axles.test.js`, the reasons' words in `src/app/truck/`.

**Checks, lean:** nothing on a well or too wide in front of them over a few hundred made-up loads, and every plan passes `checkPlaces`; an item exactly 53 in wide passes in the 2500 and 54 doesn't; a 48 × 40 pallet: 4 in the 2500, 1 in the 3500; a slid load ends off the wells; one load just inside and one just past 52%; a truck with no wells gives the same plans as before; 60 items pack as quickly, within a few milliseconds.

## What SV:1 left for the next two (merged, PR 167)
- The usual vans are `VANS` in `src/packer.js` (`sprinter2500`, `sprinter3500`), apart from `TRUCKS`; their axles are in `AXLES`. A truck is a van when it has `between`. `wellsOf(truck)` gives the wells, for the drawings too.
- A third reason beside `well` and `pass`: `between`, for an item no such van takes. All three have words, not yet seen on a screen: SV:3 looks at them there.
- The packer leaves out a place in front of the wells that can't be reached past what is loaded. `checkPlaces` doesn't check that for a place set by hand.
- `legWeights` gives each leg of a van `side: { left, state }`: `left` in percent, not rounded; `state` is `ok`, `left`, `right` or `unknown` (any weight missing). About 1 made-up van load in 7 is past 52% with the full van, so SV:3's warning is one people will see: keep it short and calm.

## SV:2 Van as a kind of truck
**Starts once DR:2 (emails to the company) has merged**, as both change `firestore.rules` and `index.html`.

**Problem:** a truck is saved as a box truck or a trailer.

**What it does**
- `kind: "van"` in `src/ourtrucks.js` and the rules, for `meta/trucks` and a saved plan's own copy. It has the box truck's two axles, with limits that suit a van, and `between`, a whole number (24 up to the inside width), required for a van and refused for the others. No liftgate limit.
- The form's third kind, **Van**, filled in with the 2500's numbers. Two usual vans share one kind, which `KINDS` (one usual truck for each kind) and an item's drawing don't expect: work that out here. "Between the wheel wells (in)" takes the place of the liftgate limit. The van's button stays hidden until SV:3.
- **Older apps (one-way door).** `truckFrom` takes a kind it doesn't know for a box truck, so an app from before this would show a van, or a plan made for one, as a box truck without wheel wells, and could save that. Work out each case (picking it, changing it, opening and saving a plan), make the rules refuse what would lose or spoil the van, and say in the pull request what an older app shows. A line in ADR 0030.

**Files:** `src/ourtrucks.js`, `firestore.rules`, `src/app/truck/our-trucks.js`, `src/sync.js` if needed, `index.html`, their tests.

**Checks, lean:** rules: a good van, one without `between`, a box truck with it, a worker refused, an older app's save. Unit: there and back. No browser step yet.

## SV:3 The van on the page
**What SV:2 left (merged, PR 169)**
- One of our own vans always has the id `sprinter2500` and its own `axles`, also when it was made from the 3500. So everything is drawn and worded from the truck's numbers (`between`, `wellsOf`), never from its id. `usualTruck(kind)` gives a kind's usual truck.
- To show the Van button: take `hidden` off it in `index.html`, and remove the marked rule under `.tkkind` in `src/truck.css`. **From then on vans can be saved: this is where the one-way door opens.**
- Today's 3D draws a van as a trailer, and the form still says "truck" for a van in places ("This truck's own numbers").
- An older app leaves vans out of its list and is refused when it saves over a plan's van (ADR 0030, point 7).
- No new check on plans in `firestore.rules`: the rules stop at 1,000 steps a save, and a trailer's plan is close to that.
- Also new since the brief: **Send to driver** and its panel (`src/app/truck/trip.js`) on the truck page. Try it once with a van's plan.

**What it does**
- The two usual vans in the list, after the trailer (the pictures show one, called Sprinter van: the names are Sprinter 2500 and Sprinter 3500), and the Van button in the form.
- **3D** (`src/truck3d.js`): the van's nose, the wells as boxes, the side door as an outline on the right wall. **Flat view and the printed sheet:** the wells in both drawings, "Side door" above its line; on the sheet readable in black and white.
- **Side to side** under the axles and on the sheet: "left 51% · right 49% · OK", or past 52%: "too heavy on the left. Move something heavy to the right." For each leg, like the axles.
- **Words:** "partition" for "front wall" and "van" for "truck" in everything said about a van: the list, the bars, the loading steps, the reasons an item is left off, the sheet, the buttons' names for screen readers. One place decides the word; look for every "front wall" and "truck". The page's own title stays "Plan truck".
- Moving by hand: a place on a well is refused with its reason.
- The guide's truck topic and the tour say in a sentence that vans can be planned. Glossary: partition, wheel well. A What's new file.

**Checks, lean:** one path in `tests/truck.mjs`: pick the van, the plan avoids the wells, the words say partition, side to side shows, the sheet has the wells. The layout check covers the three kinds in the form at 320 px. The frame rate stays as it is.
