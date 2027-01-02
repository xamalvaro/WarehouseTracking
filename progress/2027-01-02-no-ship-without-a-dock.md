# 2027-01-02: Nothing ships without a dock

- Asked (Alvaro, 2027-01-01 Pacific: "fix that bug please"): on the Test copy, whose floor plan had no dock, the pick list shipped items from "Dock 0". The database took the items but refused their packing slip, so they never showed on the Shipped page.
- Done: with no dock on the plan, the pick list says an admin adds one in Edit floor plan, in place of Ship. Every way to ship also refuses a dock the plan doesn't have.
- Evidence: three checks in `tests/e2e/refused-saves.mjs`, the middle one shown failing before the fix, and a line in `tests/sabotage.mjs`.
- Not changed: items shipped from "Dock 0" before this keep no Shipped record.
- Merge danger: **two-way door**. Copies with a dock see no change.
