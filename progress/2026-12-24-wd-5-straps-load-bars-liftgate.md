# 2026-12-24: WD:5, straps, load bars and the liftgate limit
- Asked (Alvaro, 2026-12-24): the last ticket of the weight distribution plan (`docs/specs/truck-weight.md`, `docs/briefs/truck-weight-wave-5.md`), with the retro suggestion that the phone's first loading step says to hold a load that was moved back.
- Done: **Hold it in place** on the truck page and the loading sheet: a bar in front when the load doesn't start at the front wall, a bar behind when there is floor left there, and what the straps must be rated for in all (half the weight, up to the next 100). It takes the place of WD:4's sentence. **Too heavy for the liftgate** lists what weighs more than the truck's new **Liftgate limit**, as a warning. The first loading step says to hold it.
- Saved data: `liftgate`, optional, on a truck in `meta/trucks` and always on a plan's copy, checked in `firestore.rules` (ADR 0030, 6).
- Chosen:
  1. The form keeps one box for each kind, as for the axles, so what was typed for one is still there after a look at the other.
  2. The front bar names the axle only until a person moves items: after that the load may start there because of the move.
  3. A bar is named against the items it touches: one that ends an inch short of the last isn't listed.
  4. The first step's line is under **Put it**, short: lower down, the buttons covered it on a phone.
  5. The sheet leaves out why the load starts there, as the approved picture does.
- Reviews in fresh contexts: security found nothing in the rules or the HTML. Two bugs found and fixed, both with a check: the bar could name an axle after items were taken off by hand, and a truck made the other kind could keep a liftgate limit an older app left.
- Evidence: see the pull request.
- Not tested: a real iPhone, a real printer, and a real liftgate or load.
- Merge danger: the saved number is a one-way door. Nothing changes for trucks and plans without it.
- Open: TP:8 (Sprinter van) can come off hold, as Alvaro likes.
