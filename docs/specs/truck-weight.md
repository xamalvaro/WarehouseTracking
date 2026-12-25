# Weight on each axle (WD)
Approved by Alvaro, 2026-12-24 (the full plan). Findings, sources and Alvaro's answers: https://claude.ai/artifact/32NJi4PtZYgzoFtwEcHq2t. It builds on `docs/specs/truck-packer.md`, whose rules still hold.

**Why:** a scale checks each axle, not only the total. The packer fills from the front wall, so a heavy load that doesn't fill the truck puts too much on the front: 20 pallets of 2,000 lbs in the trailer make a legal 75,000 lbs, with about 38,300 on drive axles that may carry 34,000. At a weigh station an officer can make the driver reload or take cargo off.

## Words (into GLOSSARY.md with WD:1)
- **Axle weight**: what one axle, or a pair counted as one, carries: empty truck, driver and load. On screen by its name: Front axle, Rear axle (box truck); Steer axle, Drive axles, Trailer axles (trailer).
- **Axle limit**: the most an axle weight may be.
- **Trip leg**: the drive between two stops. A trip with 3 stops has 3 legs: full, after the first stop, after the second. (Empty after the last isn't checked.)

## The sums
The load rests on two points, like a plank. An item of weight `w` with its middle `x` inches from the front wall puts `w * (rear - x) / (rear - front)` on the front point and the rest on the rear one. Behind the rear point the front share is below zero: the item lifts the front. That is right, and must not be cut off at zero.
- **Box truck:** the points are the front and rear axles.
- **Trailer:** the points are the kingpin (the pin that hooks it to the tractor) and the middle of the trailer axles. Of what rests on the kingpin, 5% goes to the steer axle and 95% to the drive axles.

## Starting numbers (whole inches from the front wall, pounds; estimates, and the page says so)
| | Front point | Rear point | Empty, with driver | Limits | Total |
|---|---|---|---|---|---|
| 26 ft box truck | -71 | 200 | front 7,300 · rear 9,000 | 10,000 · 19,000 | 26,000 |
| 53 ft trailer | 36 (kingpin) | 491 (trailer axles, rearmost 40 ft behind the kingpin, California's most) | steer 11,000 · drive 14,000 · trailer 10,000 | 12,000 · 34,000 · 34,000 | 80,000 |

The box truck has a liftgate in these numbers. Alvaro works with two regular drivers, and now and then others who go long distance to no fixed states (2026-12-24): use standard numbers, let an admin type a truck's own, and keep to the federal limits. State rules aren't modelled; the page says a state can be stricter.

## Rules
1. An axle is **OK**, **close** (from 95% of its limit) or **over**. So is the total.
2. Every leg is checked, not only the full truck: taking off items behind a box truck's rear axle adds weight to its front one.
3. **Never "OK" while a weight is missing.** With items that have no weight it says how many, and "can't tell". What is already over is still shown as over.
4. Dimensional weight is never used as a weight: it comes from an item's size, and is about twice the real weight for an ATOSA fridge.
5. Over is a strong warning, not a block, for places set by hand: the person may know the truck better. The packer itself (WD:4) never makes a plan that is over when it can be avoided.
   - **How it balances (WD:4):** a plan with no axle over stays as it is. Otherwise the whole load slides toward the doors, by the fewest inches that leave no axle over on any leg. If that isn't enough, another plan the packer tried is taken, only if it leaves no more behind; and if none does it, the one over by the least.
   - A load that starts away from the front wall can slide forward when braking, so the page and the sheet always say to hold it with a load bar or straps (WD:5: **Hold it in place**, with where the bars go and what the straps must be rated for).
   - Started again part way (**Start again with the new plan**), the load still starts where it did, unless that is worse for an axle: what is loaded doesn't come off for an inch.
6. It is an estimate. The page and the sheet say to weigh a heavy load before the highway.
7. The same items, truck and choices always give the same numbers.

## The shape between the sums and the screens
`src/axles.js`: no page, no Firebase (ADR 0029).
```
AXLES: { box26: {…}, trailer53: {…} }   // the starting numbers above
legWeights({ truck, placed, items, stops }) → {
  legs: [{ after,                         // null for the full truck, or the stop just delivered
           axles: [{ key, lbs, max, state }],   // key: front | rear, or steer | drive | trailer
           total: { lbs, max, state } }],
  noWeight,                               // how many placed items have no weight
  worst: { leg, key, over } | null        // the most over its limit, in pounds
}
```
- `placed`, `items`, `stops`: as `packTruck` takes and hands back. `state`: "ok" | "close" | "over". Pounds are rounded to whole pounds only at the end.
- An item whose stop isn't in `stops` stays on to the end.
- A truck with no axle numbers of its own uses its kind's starting numbers.

## Tickets
| Ticket | Main files | Waits on |
|---|---|---|
| WD:1 Axle sums | new `src/axles.js`, new `tests/axles.test.js`, `GLOSSARY.md` | nothing |
| Mock-up (planner) | none; Alvaro approves it | nothing |
| WD:2 Axle numbers on each truck | `src/ourtrucks.js`, `src/sync.js`, `firestore.rules`, `tests/emulator.test.js`, `src/app/truck/panels.js`, `index.html` | WD:1, mock-up |
| WD:3 Show it on the page and the sheet | `src/app/truck/`, `src/truck.css`, `tests/truck.mjs` | WD:2 |
| WD:4 Pack for balance | `src/packer.js`, `tests/packer.test.js` | WD:3 |
| WD:5 Straps, load bars and liftgate | `src/app/truck/holding.js`, `hold-list.js`, the loading sheet, `src/ourtrucks.js`, `firestore.rules` | WD:4 |
| TP:8 Sprinter van | wheel wells, side door, its own limits | Off hold (Alvaro, 2026-12-24): planned in `docs/specs/van.md` |

One at a time: they share files. **Each one asks Alvaro before it merges** (2026-12-24).

The look for WD:2 and WD:3 is approved (Alvaro, 2026-12-24): project files, `truck-weight/`. Briefs: `docs/briefs/truck-weight-wave-1.md` to `-wave-3.md`.
