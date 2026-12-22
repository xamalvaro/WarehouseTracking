# 2026-12-22: The demo's tour ends with importing a sample file

- Asked (Alvaro): "a part of the tutorial should include importing sample data for only the demo website so they have something to play around with, don't include too much data though, it can feel overwhelming".
- Done: on a demo copy the admin's tour (and Just the admin part) has two more stops: **Import a few items to try** (Settings › Import items, **Use a sample file**, then **Import 6 items**, through the real import and its check) and **Now try things with them** (search Blue Heron; two are on Needs a spot). `src/demofile.js` has the 6 rows. Visitors share one warehouse, so each file gets its own PO and free bays; the demo reset takes the items off. The button is made only when `COPY.demo`, so no other copy has it, nor the stops. The tour now scrolls to a stop's place when it changes while the stop shows.
- Not in What's new: it would show on every copy.
- Not changed: the demo still opens with its 283 sample items.
- Evidence: unit **215/215** (1 new), demo **15/15** (1 new, on a phone, shown failing with the button taken out). e2e's import check also asserts GK has no sample button. e2e and new copy: run by GitHub on the pull request.
- Merge danger: **two-way door** (demo copies only, but for the tour's scroll).
