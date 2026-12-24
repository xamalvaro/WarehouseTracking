# 2026-12-24: WD:1, the weight on each axle (the sums only)
- Asked (Alvaro, 2026-12-24): add weight distribution to the truck planner; he approved the full plan the same day (`docs/specs/truck-weight.md`, `docs/briefs/truck-weight-wave-1.md`). This is its first ticket; nothing changes on screen.
- Done: `legWeights` in `src/axles.js` works out what each axle and the whole truck weigh, on every leg of the trip, against the limits; `AXLES` holds the starting numbers for the box truck and the trailer. Glossary: Axle weight, Axle limit, Trip leg.
- Chosen where the spec left it open, for the next tickets: `worst.leg` is the place in `legs`; `worst.key` can be `"total"` (a box truck can be too heavy in all with each axle fine); a truck's own numbers are read from `truck.axles`, in the shape of an `AXLES` entry; exactly at a limit is "close", not "over".
- Found:
  1. The usual box truck lets the packer load 10,000 lbs (`maxLbs` in `src/packer.js`), but with these numbers (16,300 lbs empty, 26,000 at most) only 9,700 are left. A full load can be 300 lbs over in all. For WD:2 or WD:4.
  2. In the spec's example (20 pallets of 2,000 lbs in the trailer) the steer axle is over too: 12,279 of 12,000 lbs, besides the drive axles' 38,303 of 34,000.
- Evidence: unit 245/245, 7 of them new; the sums broken in 18 ways on purpose, each caught. A review in a fresh context found no wrong result, and that no check had three stops or a worst leg other than the first: a check for both was added.
- Not tested: a real scale. The numbers are estimates until a truck is weighed.
- Merge danger: two-way door. No screen uses the new file yet, and no database rules change.
