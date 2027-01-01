# 2027-01-01: Shipping works again with holds on
- Asked (Alvaro, QA plan ticket 1, Q1): shipping was refused once a customer or a job had been put on hold, for items that weren't on hold.
- Cause: the database allows 1,000 checking steps a save, and shipping an item went over. The fullest items went over with no holds at all.
- Done, in `firestore.rules` only: a change that leaves alone what an item is (customer, sizes, own fields and the rest) no longer checks all of that again; anything else that changes still gets every check. The customer and job are tidied once, not several times. Who and what may ship is the same (ADR 0033, update).
- Evidence: a new test in `tests/emulator.test.js` ships the fullest item on a rack, damaged, and pinned on the floor, with holds saved for others. It fails on the old rules. Held items are still refused by their own hold, their customer's and their job's, in other capitals and spaces. About half the steps are free now (measured in the emulator).
- Merge danger: **two-way door**, but it decides what may leave the building. After **Publish to clients** it changes the database's rules only, so no phone needs a reload for it.
- Review (fresh context, old and new rules side by side): the first version refused to clear a weight or an own field on some everyday items. Fixed, with a check in the own fields test; `tests/unit/items.test.js` now also checks that each guard against older apps is really reached.
- Still open: Edit details, or putting on a hold, can still go over and be refused on an item with most of its fields filled in, sooner when it is damaged or pinned. That was so before; fewer are refused now.
- Not tested: a real copy's database.
