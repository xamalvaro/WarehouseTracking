# 2026-12-26: Hold everything for a customer or a job
- Asked: the second half of finding 13 from round 2 of the report "New worker and admin test: where they get stuck". In its own pull request, so Alvaro can turn it down alone.
- Was: a hold covered one item; an unpaid customer had 58.
- Done: **Put on hold** asks what to hold: only this item, everything for its job, or everything for its customer, with how many items that is now. Items that arrive later are held too.
- Done: one **Release** lets all of them go, on any of the items or at the top of the Storage report. An item's own hold stays.
- Done: the pick list, scanner, truck plan, search and Export to Excel all say "Unpaid, everything for Harbor Glass Co". The database refuses to ship them (ADR 0033).
- Not done: no history line on each item. A worker who changes an item's customer in Edit details takes it out of the hold.
- Tests: one browser part in `tests/e2e/on-the-floor.mjs`, one database rules test, one line in `tests/sabotage.mjs`. No new test file.
- Merge danger: two-way door. One new document, `meta/holds`, and a rule that reads it when an item ships. A mistake in that rule could stop shipping, so it is the part to review.
