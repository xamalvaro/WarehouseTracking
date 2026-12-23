# Truck packer, wave 1: TP:1 Packer
Model: Sonnet, medium effort. One thread, one branch, one pull request.

Read first: `docs/specs/truck-packer.md` (rules and the exact shape), `coding-standards.md`, ADR 0029.

**Build** `src/packer.js` as the spec's shape says, and nothing on screen. No new dependency, no database change.

Its tests go in a new file, `tests/packer.test.js`, added to `test:unit` in `package.json` so the Quick checks run it. Don't add to `tests/unit.test.js`: it is to be split later.

**Done when** `tests/packer.test.js` shows:
- 48 × 40 × 48 in pallets, one layer: exactly 14 fit the 26 ft box truck and 30 the 53 ft trailer; the rest are left with "room".
- A mixed load (fixed made-up sizes, a few hundred items): nothing overlaps, sticks out, or floats; every item is either placed or left, once.
- The same items shuffled give the same plan.
- 84 in tall is left with "door" in the 26 ft box truck; longer than the truck is "size"; past the weight limit is "weight".
- Without `stackOn` nothing is stacked. With it, rule 4 holds, including no weight entered and heavier on top.
- With two stops, the first stop can be unloaded without moving anything of the second. In loading order, no item is blocked by one placed before it, and a stacked item comes after the one under it.
- An empty list and one item don't fail.

Time 500 mixed items and put the figure in the pull request (goal: under a second on a phone, so well under 250 ms on a computer). Don't add a timing test: it would fail at random.

Keep the tests lean: one overlap/edges/support helper used by all of them, not a test per rule per truck. No browser check: there is no screen yet. No What's new entry: nothing a person can see.

Also: the spec's words into `GLOSSARY.md`; a `progress/` entry. Leave "Now" in `PROGRESS.md` alone (the planner's).

Retro suggestions: value 1 to 10, whether we have it, how it differs, benefit against drawback.
