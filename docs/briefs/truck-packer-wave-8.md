# Truck packer, wave 8: TP:10 Small phones
One thread, one branch, one pull request. Read `docs/specs/truck-packer.md`, `coding-standards.md` and `progress/2026-12-24-truck-packer-qa-sweep.md` (findings 1 and 2) first. Finding 3 (Pack again on the page) was added to this ticket after the brief was written.

## 1. Loading in Flat view hides where the item goes
While loading in Flat on a short phone, the two drawings (From above, From the side) take the screen, and the step (`#tkStep`) is behind the buttons (`#tkFoot`). Only the item's name shows at 375 x 667, 360 x 640 and 390 x 664.
- Wanted: at 360 x 640 and up, in Flat and in 3D, the whole step shows without scrolling: name, Get it from, Put it, Which way, Stop.
- Suggested: on a short upright screen while loading, show only From above, which is where the item to load is marked, or make the drawings smaller. Pick what reads best in a screenshot. From the side must still be reachable by scrolling or in 3D.
- Leave tall phones (390 x 844, 412 x 915), sideways phones, tablets and computers as they are. They match the pictures Alvaro approved (`/mnt/project-files/truck-packer/mockup-loading-steps-phone.png`).

## 2. The top bar cuts the title at 320 px wide
When `#tkSub` wraps to two lines, `#truckTitle` starts 2 px above `.tkhead`. Let the bar grow or keep the line to one row. Nothing else in the bar changes.

## Files
`src/truck.css`, and `src/app/truck/` only if CSS can't do it.

## Checks
Lean: add one check to `tests/truck.mjs`, that every line of the step ends above the buttons at 375 x 667 in Flat. No new test file. Check the other sizes by hand with screenshots in day and night colours.

## Done
Merged once its checks pass (Alvaro's standing permission, 2026-12-23). Add a log entry in `progress/`, leave "Now" in `PROGRESS.md` alone, and tell the planner's thread when it merges.
