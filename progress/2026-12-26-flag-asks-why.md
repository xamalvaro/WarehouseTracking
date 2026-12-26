# 2026-12-26: Flag asks why, and damaged on arrival is listed
- Asked: finding 17, finding 21 and the message half of finding 13 from round 2 of the report "New worker and admin test: where they get stuck". Holding everything for a customer or job is its own pull request.
- Was: **Flag needs attention** only wrote "Flagged from the rack view" (and from an item's details, that note wasn't saved until the next change). An item damaged on arrival was marked on the item only. The hold message read as if the whole job was on hold.
- Done: the flag asks why, with three quick picks (one extra tap) or a few typed words. The reason shows under Needs attention and in the morning email, and the history says who flagged it. Clearing the flag takes the reason off the notes.
- Done: marking an item damaged on arrival flags it too. An admin clears the flag; the damage mark stays, for claims and for the customer's page. Unticking the mark takes its flag off.
- Done: hold messages start with the label: "Label 0C1S (Harbor Glass Co · Pier 9) is on hold: Unpaid."
- Not done: items already marked damaged before this aren't flagged. Only the screen keeps a worker from clearing a damaged item's flag; the database doesn't refuse it, since a worker may also untick the mark.
- Tests: the existing flag, hold and damage checks in `tests/e2e/` now cover these, plus one line in `tests/sabotage.mjs`. No new test file.
- Merge danger: two-way door. No new database fields; no change to `firestore.rules`.
