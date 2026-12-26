# 2026-12-26: A new item typed in is never lost, and slips are caught
- Asked: fixes 4 and 6 and one of the "Smaller things" from the report "New worker and admin test: where they get stuck".
- Was: scanning the rack before **Save and pick it up** took the new item form away with no warning. "Habor Glass" became a new customer beside "Harbor Glass". A mistyped 4-character code opened the new item form.
- Done: with anything filled in, the form stays through any scan and says "Save this item first, then scan where it goes." **Cancel** leaves it. Another phone's change, or the camera reading the same label again, no longer empties it either. An empty form still gives way to the next scan, since nothing is lost.
- Done: a customer spelled almost like one on the map asks "Did you mean Harbor Glass?" once, on the new item form, Add item here and Edit details (only when the customer was changed). Close means one letter off, two in names of 10 letters or more, and never a different number.
- Done: 4 characters typed by hand that nobody has been given a label for say "No label 7KQ2 found". **It's a new blank label** goes on anyway, for a sheet printed since this phone lost signal. Scanned labels never ask.
- Not done: closing the scanner (Close, Esc) still drops a form that isn't saved, as before. Import items doesn't ask about close customer names.
- Tests: three checks added to the receiving part of `tests/e2e/rack-limits.mjs`, two short unit tests, four lines in `tests/sabotage.mjs`. No new test file.
- Evidence: see the pull request. Not tested: a real phone's camera or a real scanner gun.
- Merge danger: two-way door. Nothing saved changes shape; no change to `firestore.rules`.
