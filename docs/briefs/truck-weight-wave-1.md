# Weight on each axle, wave 1: WD:1 Axle sums
One thread, one branch, one pull request. Nothing changes on screen.

Read first: `docs/specs/truck-weight.md` (the sums, the starting numbers, the rules and the exact shape handed back), `standards.md`, `coding-standards.md`, `src/packer.js`.

**Files:** new `src/axles.js`, new `tests/axles.test.js` (run by the same command as `tests/packer.test.js`), `GLOSSARY.md` (the spec's words). Don't change `src/packer.js`, a screen or the database.

**Watch for**
- An item behind the rear point lifts the front one. Don't cut it off at zero.
- The two points together always carry the whole load: the axle weights add up to the empty truck plus the items.
- A stacked item counts at its own `x`, like any other.
- `state` is worked out before rounding.

**Checks, lean**
- One item over the rear point: all of it is on the rear axle. One halfway: half each. One behind it: the front goes below its empty weight.
- 20 pallets of 2,000 lbs, 48 x 40 x 48 in, packed by `packTruck` in the trailer: drive axles about 38,300 lbs, "over", total 75,000 "ok".
- 8 pallets of 1,250 lbs in the box truck: front axle about 11,700, "over".
- 14 pallets of 700 lbs in the box truck, those nearest the doors for the first stop: the front axle weighs more after that stop than before it.
- The axle weights add up to the total on every leg, and a missing weight is counted.

**Ask Alvaro before merging** (2026-12-24: ask before each merge).

**Hand back:** a review in a fresh context, a `progress/` entry, "Now" in `PROGRESS.md` left alone, retro suggestions in the project's four-part format, and a message to the planner's thread when it merges.
