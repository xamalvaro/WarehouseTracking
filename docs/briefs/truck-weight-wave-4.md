# Weight on each axle, wave 4: WD:4 Pack for balance
One thread, one branch, one pull request. It starts once WD:3 is merged.

Read first: `docs/specs/truck-weight.md`, `docs/specs/truck-packer.md` (its rules still hold), `standards.md`, `coding-standards.md`, `src/packer.js`, `src/axles.js`, and how WD:3 shows an axle that is over.

**Problem:** the packer fills from the front wall, so a heavy load that doesn't fill the truck puts too much on the front axles. People can fix it by hand since WD:3, but the packer should not make such a plan by itself.

## What the planner tried (400 made-up loads for each truck, half to all of the weight limit, 1 to 4 stops, estimated axle numbers)
| Truck | Fine as packed | Fixed by sliding the whole load back | Still over |
|---|---|---|---|
| 26 ft box truck | 347 | 52 (14 inches usually, 44 at most) | 1 |
| 53 ft trailer | 386 | 1 | 13, nearly all with under 2 ft of floor left, most too heavy at the back |

Gaps between the stops fixed nothing that one slide didn't, so leave them out.

## What it does
1. Pack as today. If no axle is over on any leg, nothing changes: most plans stay exactly as they are.
2. Otherwise **slide the whole load toward the doors**, by the fewest inches that leave no axle over on any leg. What is stacked moves with what it is on. The order, the sides and what is on what don't change, so the stop order and the way out stay right.
3. If no slide does it, look at the other plans the packer already tries (`WAYS`), slid if need be. Take one that isn't over **only if it leaves behind no more than the best plan does**, by rule 5 of the packer's spec: balance never costs a customer an item.
4. Still over: the plan that is over by the least, and the page says so as in WD:3. It doesn't take items off by itself.
- **An item with no weight:** balance with the weights there are, and "can't tell" stays.
- **Places set by hand** (`checkPlaces`) are never moved.
- The whole truck being over isn't something a slide can fix: that is the cargo limit's job.
- A saved plan without places is packed again when it is opened, so it can now slide. Loading that has begun keeps its places. Say in the pull request what you checked here.

## On the page
- The empty floor by the front wall shows in both drawings as it is. One line by the axle weights, and on the loading sheet: "Starts 3 ft 10 in from the front wall, to take weight off the front axle. **Hold it with a load bar or straps:** nothing is in front of it." The second part is not optional: a load that isn't against the wall can slide forward when braking.
- The loading steps say where the first items go: "3 ft 10 in from the front wall" in place of "against the front wall". Check `steps.js` for every place that says it.

**Files:** `src/packer.js`, `tests/packer.test.js`, small changes in `src/app/truck/` (the line, `steps.js`, the sheet), `tests/truck.mjs`, the guide's truck topic, a What's new file.

**Checks, lean**
- 20 pallets of 2,000 lbs in the trailer, and 8 of 1,250 in the box truck: over before, not over now, the fewest inches (one inch less is over).
- A light load: the same plan as before, to the inch.
- Every plan still passes `checkPlaces`, and the same items in another order give the same plan.
- A full trailer that can't be fixed keeps all its items and says it is over.
- One step in `tests/truck.mjs`: the line is there and the first loading step says the distance.
- Packing 60 items stays as quick as it was, within a few milliseconds.

**Hand back:** as in wave 2, with a screenshot of a load that was slid, in 3D and on the sheet. **Ask Alvaro before merging.**
