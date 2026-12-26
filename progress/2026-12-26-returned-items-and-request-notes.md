# 2026-12-26: Returned items leave the pick list, and request notes stay
- Asked: findings 9, 12 and 15 from Round 2 of the report "New worker and admin test: where they get stuck".
- Was: an item that shipped and came back was still ticked on the pick list, so the next dock label shipped it again. A customer's note ("Tuesday before 10") vanished once the request was added. A request still said everything was on the pick list after staff took an item off.
- Done: **It came back: pick it up** also takes the item off the pick list and says so. To send it again, add it again.
- Done: the note stays under **Requested by** on the pick list and on the printed list. On screen it is written out on the request's first item and cut to one line on the others.
- Done: the customer's request marks each item that isn't on the pick list now and says what to do (tick it and ask again, or call). An item asked for again in a newer request is left to that one.
- Not done: the scanner doesn't show the note while picking. Undo of a ship still puts items back ticked, as before: that undoes a mistake, not a return.
- Tests: three checks added and two made stricter in existing browser tests, three lines in `tests/sabotage.mjs`. No new test file.
- Evidence: see the pull request.
- Merge danger: two-way door. No change to `firestore.rules`.
