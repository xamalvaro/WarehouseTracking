# 2026-12-24: WD:4, the packer balances the load
- Asked (Alvaro, 2026-12-24): the fourth ticket of the weight distribution plan (`docs/specs/truck-weight.md`, `docs/briefs/truck-weight-wave-4.md`).
- Done: when a plan puts too much on an axle, on any leg, the whole load now starts farther from the front wall, by the fewest inches that help. If that isn't enough, another way of packing is taken, only if it leaves no more behind. Plans with no axle over are the same as before, to the inch. The page and the loading sheet say how far from the front wall, why, and to hold it with a load bar or straps; the loading steps say the distance.
- Chosen:
  1. The line is there for any load that starts away from the front wall, one moved by hand too: it can slide forward just the same. It names the axle only when that axle would be over with the load against the wall.
  2. **Start again with the new plan**, part way through loading, keeps the start the load has, unless that is worse for an axle or has no room. Otherwise an inch of difference would have everything loaded come off.
  3. The brief's 8 pallets of 1,250 lbs no longer fit the box truck's 9,700 lbs; the check has 8 of 1,200.
- Evidence: see the pull request.
- Not tested: a real iPhone, a real printer, and the numbers against a real scale.
- Merge danger: two-way door. No new saved fields and no change to the database rules.
- Open: WD:5 (straps, load bars and liftgate) waits for this.
