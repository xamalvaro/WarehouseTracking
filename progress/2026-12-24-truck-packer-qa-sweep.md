# 2026-12-24: Truck packer QA sweep
- Done: used the whole truck packer on main (9e7cd3a) as a worker on a phone and an admin on a computer: Plan truck, How it works, stops, stacking, moving by hand, saving, opening the plan on the other device, adding a truck, and loading to the end. Nothing was fixed here.
- Findings:
  1. **Loading in Flat view on a short screen hides where to put the item.** At 375 x 667, 360 x 640 and 390 x 664 only the item's name shows above the buttons; Get it from, Put it, Which way and Stop need a scroll. At 360 x 740 only Stop is hidden. In 3D all of it shows at 360 x 640 and up, and in both views at 390 x 844 and 412 x 915. Small fix, worth it: it is the one thing the loader needs. TP:10.
  2. **The top bar cuts the title at 320 px wide** when the line under it wraps to two lines (the title starts 2 px above the bar). Tiny fix, rare phones. TP:10.
  3. **A smaller truck after moving items by hand leaves most items without a place.** Places are kept on purpose, so a 26 ft plan put in a 20 ft truck kept 4 of 17 items, and Pack again is only inside Move items. Offering Pack again next to the items without a place would help. Small; picked by the coordinator while Alvaro was away, easy to change. TP:10.
- All three fixed in PR 154. Left as is: at 320 x 568 the last lines of the step still need a scroll.
- Evidence: `npm run test:truck` 118 passed, 0 failed; no errors on either page in the sweep; the worker isn't offered Add a truck; the opened plan had the same numbers on both devices.
- Not tested: a real phone, Safari, printing from a phone, a real truck.
- Merge danger: two-way door, documents and one check; nothing on the site changes.
- Also fixed: the check "How it works opens the guide" failed once on GitHub (PR 153). It looked before the guide had scrolled, which happens a frame later. It now waits. Shown with that frame held back 400 ms: the old check fails, the new one passes.
