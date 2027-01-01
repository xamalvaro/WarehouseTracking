# 2027-01-01: Client, Driver and Billing open from the demo's first screen
- Asked (Alvaro): make the client, driver and billing views reachable right from the start on the demo, not only through the normal work.
- Done: three buttons under **Try the demo**. Client: Harbor Glass Co's own page, with last month's bill. Driver: a trip of three stops, a new one for each visitor, with **Back to the demo**. Billing: the Bills page. The sample now has customers' lists, prices, charges and a closed month (ADR 0026, update).
- Found and fixed: the Bills page stayed on "Loading…" when opened by its address on a browser new to the map (every copy).
- Evidence: demo test 27/27, unit and driver tests pass; see the pull request.
- Merge danger: **two-way door**. Merging publishes the demo; the first press after that puts the new sample in place, so what visitors did that day goes.
- Not tested: the live demo site, a real iPhone.
- Also fixed: a check in `tests/driver.mjs` named a date in 2026 without its year, so it failed for everyone from January 1, 2027.
