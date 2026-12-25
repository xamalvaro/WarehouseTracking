# Sprinter van (SV, was TP:8)
Asked by Alvaro 2026-12-23, taken off hold 2026-12-24 ("Yes, plan and draw the van"). Plan and look approved by Alvaro the same day ("Approve, rear doors only"). Briefs: `docs/briefs/van.md`. The rules of `truck-packer.md` and `truck-weight.md` hold for the van too; this file says only what differs.

**The look:** project files, `van/mockup-van-phone.png`, `van/mockup-van-pick-and-form-phone.png`, `van/mockup-van-desktop-night.png`. Items and names in them are made up.

## The usual vans
Alvaro, 2026-12-24: "We don't personally use sprinter vans but do want to in the future, build for both". So the list has two usual vans, **Sprinter 2500** and **Sprinter 3500**: cargo vans with the 170 in wheelbase, high roof and rear-wheel drive. An admin types a real van's own numbers. The table is the 2500's; the next one has what differs.

| What | Number | From |
|---|---|---|
| Inside | 174 × 70 × 79 in | [Mercedes-Benz Vans](https://www.mbvans.com/en/sprinter/cargo-van) |
| Rear door | 61 × 73 in | the same page |
| Side door, on the right wall behind the partition | 51 × 72 in | the same page; where it starts (about 6 in) is a guess |
| Between the wheel wells | 53 in | the same page |
| A wheel well | 36 long, 12 high; together they take 70 − 53 = 17 in of the width: 8 on the left, 9 on the right, so the room between is exact | [Upfit Supply](https://upfitsupply.com/blogs/measurement-guides/mercedes-benz-sprinter-170wb-interior-cargo-measurements) |
| Whole van limit | 9,050 lbs | Mercedes-Benz Vans |
| Front and rear axle limits | 4,100 and 5,360 lbs | [Mercedes upfitter guide](https://www.mbvans.com/content/dam/mb-vans/us/upfitter/09112024_BEG_Sprinter_907.pdf), 4.0 t class: a near match, the sticker decides |
| Empty, driver in | front 3,000, rear 2,400 | 5,236 lbs from Mercedes, split as an [older chart](https://www.mercedesofindy.com/sprinter-resource-chart-2500-crew-van-6-cylinder.htm) does (55% in front), plus a driver: an estimate |
| Cargo limit | 3,650 lbs | 9,050 less 5,400 |
| Where the load rests | front axle 58 in before the partition, rear axle 112 in behind it | worked out from 274 long, 40 and 64 in overhangs, 170 wheelbase |

**The 3500**, the same inside, doors and wheelbase:

| What | Number | From |
|---|---|---|
| Between the wheel wells | 39 in (wells 15 and 16 in wide) | [Mercedes-Benz Vans](https://www.mbvans.com/en/sprinter/cargo-van) |
| Whole van limit | 9,990 lbs | the same page |
| Front and rear axle limits | 4,070 and 7,710 lbs | the upfitter guide, 5.0 t class, rounded down |
| Empty, driver in | front 3,050, rear 2,850 | 5,721 lbs from Mercedes plus a driver; the split is an estimate, with what it weighs over the 2500 mostly at the back |
| Cargo limit | 4,090 lbs | 9,990 less 5,900 |

Its wells are taken to be as long and high as the 2500's; wider wells for double rear wheels weren't found measured.

A van has no liftgate. "Partition" takes the place of "front wall" in every word about a van, and "van" the place of "truck".

## Rules that differ
1. **Wheel wells.** Nothing on the floor stands where a well is, and nothing rests on one. They are centred on the rear axle, 36 in long and 12 high; an item on another item, 12 in up or more, may reach over one.
2. **The way past them.** An item wider than the room between the wells, the way round it stands, goes only behind them (nearer the doors): it couldn't be rolled past. An item with no room behind them either way round is left out as `"between"`. The packer also leaves a place in front of a well alone when what is loaded already, between the wells, leaves too little width to roll the item there (SV:1; a place set by hand isn't checked for that).
3. **Rear doors only.** The packer loads and unloads through the rear doors. The side door is drawn, for the person's own judgment. SV:4 changes this rule.
4. **Balance front to back** as today: slid only when an axle is over, and never onto a well.
5. **Side to side.** The page and the sheet show how the whole van's weight is shared, left and right. Mercedes lets a loaded wheel go 4% over half its axle's load ([addendum](https://www.mbvans.com/content/dam/mb-vans/us/upfitter/addendum-sprinter-my19-cog.pdf)), so past 52% on one side it says so, as a warning. Share = half, plus the load's distance from the middle (its weighted middle, times its part of the whole weight) over the 68 in between the wheels. Whether the 4% is meant for the actual or the permitted axle load isn't clear from the text; this takes the stricter. For vans only.

## What the planner tried
400 made-up loads, 3 stops, 40 to 100% of the cargo limit:
- With today's packer, 393 of them put an item where a wheel well is: the wells can't be left out.
- A throwaway version that minds them (`van/prototype-packer-wheel-wells.js`, project files: a sketch, not code to copy as is) put none there, left no axle over, and packed as quickly. It left 1,850 items behind against 1,514 with no wells at all, so a real van holds less than its sizes say.
- Side to side: the middle of the whole van's weight was off by 0.8 in typically and 2.5 at most, where 52% is 1.4. So a warning will show now and then; moving items by hand fixes it.
- A full 3,650 lbs leaves only 18 in of play for the middle of the load (61 to 79 in from the partition). Filling the floor evenly would put the rear axle over.
- Upright fridges about 83 in tall don't go through the 73 in door. The page already says why.

- **The 3500 and pallets:** a 48 × 40 pallet can't be rolled between its wells (39 in). Through the rear doors it takes **1**, behind the wells; the 2500 takes 4. If pallets could also come in through the side door (51 in wide), the 3500 would take 3. Alvaro, 2026-12-24: add the side door as a fourth step (SV:4); the first three stay with the rear doors only.

## Tickets
| Ticket | Files | Waits for |
|---|---|---|
| SV:1 Van sums: wells in the packer and in places moved by hand, the van's axles, side to side | `src/packer.js`, `src/axles.js`, their tests | the driver's drop-off page |
| SV:2 Van as a kind of truck: the form, saved plans, database rules | `src/ourtrucks.js`, `firestore.rules`, `our-trucks.js`, `index.html` | SV:1 |
| SV:3 The van on the page: 3D, flat, words, loading steps, sheet, guide and tour | `src/truck3d.js`, `src/app/truck/`, `src/tour.js` | SV:2 |
| SV:4 Loading through the side door too | to be planned, with a mock-up for Alvaro's OK first | SV:3 |

The van shows in the list of trucks from SV:3 on, and from then on one can be saved. **SV:2 is a one-way door**: an app from before it takes a kind it doesn't know for a box truck (`truckFrom`), so work out what it does with a van and a saved plan of one. The form asks for one more number, between the wheel wells; where they are follows from the rear axle.

**Ask Alvaro before each merge**, as for the weight steps.
