# Weight on each axle, wave 2: WD:2 Axle numbers on each truck
One thread, one branch, one pull request. It starts once WD:1 (`src/axles.js`) is merged.

Read first: `docs/specs/truck-weight.md`, `standards.md`, `coding-standards.md`, ADR 0030, `src/axles.js`, `src/ourtrucks.js`, `src/app/truck/our-trucks.js`, and `ourTruck` and `validTruckPlan` in `firestore.rules`.

**The look** (approved by Alvaro, 2026-12-24): project files, `truck-weight/mockup-axles-phone.png`, the third picture.

**Problem:** a truck knows its sizes and one weight limit, not what each axle may carry.

**What it does**
- The Add a truck and Change a truck form gets **Weight on the axles**, filled in with the usual numbers for its kind. Box truck: front and rear axle limit, front and rear axle empty, loaded truck limit, front to rear wheels. Trailer: the same for steer, drive and trailer axles; its two points are the kingpin and the trailer axles.
- The form asks for what a person can read or measure: the distance between the wheels, and for the box truck also the front wall to the rear wheels. Work the spec's front and rear points out from those. The picture shows only the first distance; add the second beside it.
- Whole numbers, each with a sensible range, and an empty axle under its limit. The two usual trucks can't be changed, as today.
- **The usual box truck's cargo limit goes from 10,000 to 9,700 lbs** (26,000 less 16,300 empty). A person who typed their own limit keeps it. A plan saved before keeps its own copy of the truck.

**Saved data (one-way door)**
- One optional new field for a truck, checked in the rules for `meta/trucks` and for a saved plan's own copy. A truck without it uses its kind's starting numbers and is as valid as before.
- An app from before this doesn't know the field. Work out what happens when it changes such a truck, or saves such a plan, and make sure numbers typed by an admin aren't lost without a word. Say in the pull request what you chose and why.
- A line in ADR 0030, or a new ADR if the choice above needs one.

**Checks, lean:** rules: one good save with the field, one without, one bad number, a worker refused. `tests/ourtrucks.test.js`: there and back, and a truck without the field. One step added to the truck form's path in `tests/truck.mjs`.

**Hand back:** screenshots beside the picture, a spec and a security review in fresh contexts, a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging** (2026-12-24: ask before each merge; this one also changes database rules).
