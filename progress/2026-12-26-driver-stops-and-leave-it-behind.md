# 2026-12-26: Driver stops after shipping, and Leave it behind (blind test round 2: 10, 11, 19, 20)

- Asked (Alvaro): apply what the second round of blind tests found. This is four of those findings.
- Done:
  - **10**: once some of the link's items have shipped, This trip compares the stops left to do with what shipped. It names the stops that are short and offers **New link**, which has only what shipped. With nothing left to deliver it says to turn the link off instead. Items that were never on the link (for a second truck) are left alone (`notShipped`, `nextStops` in `src/trips.js`).
  - **11**: **Leave it behind** on each loading step. The item stays on the pick list, unticked, isn't shipped with this truck, and is listed under Not on this truck. **Back** takes it back.
  - **19**: on a phone held upright the truck page's message shows over the title, beside Close. Opening This trip clears an earlier message.
  - **20**: **Drivers running late** on the overview, for 12 hours or until the stop is done; a tap opens the trip. Every phone on the list listens to the trips of the last 3 days, and to the marks of those still under way.
- Assumed: nobody tells the app when the truck leaves, so while items ship in parts the line says "If the truck has left".
- What was left behind is known on the phone that loads, as how far the loading got is. Another phone sees it once the rest has shipped.
- Tests: assertions in one unit test, two checks and a wider one in `tests/driver.mjs`, two checks in `tests/truck.mjs`.
- Merge danger: **two-way door**. No new database field or rule.
