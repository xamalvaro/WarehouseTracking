### 2027-01-02: Ask stays under the top bar on a customer's page
- Asked (Alvaro, 2027-01-01): scrolled down a long answer, the Ask panel covered the top bar.
- Done: the panel on a customer's page no longer has the map's stacking order (`z-index`), which counts there because its row is a flex box.
- Evidence: a check in tests/demo.mjs scrolls a long answer on a computer and a phone; it failed before the fix. My earlier look at Ask never scrolled an answer.
- Merge danger: two-way door. One style, on copies with Ask only (the demo).
