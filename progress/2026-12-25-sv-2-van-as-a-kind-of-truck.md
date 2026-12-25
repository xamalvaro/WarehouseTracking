# 2026-12-25: SV:2, a van can be saved as one of our trucks
- Asked (Alvaro, 2026-12-24: "build for both"): the second ticket of the Sprinter van plan (`docs/specs/van.md`, `docs/briefs/van.md`).
- Done: `kind: "van"` in `src/ourtrucks.js`, `firestore.rules` and the truck form, for our trucks and a saved plan's copy. The form has "Between the wheel wells (in)" in place of the liftgate limit and starts with the Sprinter 2500's numbers. Its Van button is hidden until SV:3, so nobody can add one yet.
- Chosen:
  1. A van always says its own axle numbers, also the usual ones: two usual vans share one kind.
  2. An app from before this leaves a van out of its list (a van says `liftgate: false`, which that app takes for a broken truck). In a saved plan it shows a box truck with the van's sizes and axles, and its save over the van is refused. ADR 0030, point 7.
  3. Beyond the brief: the wheel wells must be inside the van, so the rear wheels are at most the inside length less 18 in from the partition.
- Fixed on the way: the database stops checking a save after 1,000 steps, and a trailer plan with items moved by hand took more when it was saved again, so it was refused ("the database refused it"). The same checks take fewer steps now (`whole` in `firestore.rules`), and a test saves the plans that take the most.
- Evidence: see the pull request.
- Not tested: a real van. The Van button on a phone at 320 px (SV:3).
- Merge danger: one-way door once a van is saved, which nobody can do on screen before SV:3.
- Open: SV:3 waits for this. The rules' 1,000 steps are close for a trailer's plan: a new check there needs the "take the rules the longest" test in `tests/emulator.test.js`.
