# 2026-12-26: The scanner says when there is no signal, and what is in hand shows its label
- Asked: findings 14 and 22 from round 2 of the report "New worker and admin test: where they get stuck".
- Was: with no signal the scanner said only "✓ Moved", the same as with signal; "Offline · 2 waiting" was hidden behind it. Several items in hand of the same job looked alike.
- Done: with no signal the scanner has a line above the result: "No signal. Scans are saved on this phone and sent when the signal is back." It goes by itself once the connection is back. It also shows when the phone has a network but can't reach the warehouse data for over 4 seconds.
- Done: every item in hand shows its label's code after its place.
- Not done: the count and the pick list, opened on their own, don't have the line.
- Tests: one check added to the offline part, one existing check made stricter, two lines in `tests/sabotage.mjs`. No new test file.
- Evidence: see the pull request. Not tested: a real phone losing its signal.
- Merge danger: two-way door. Nothing saved changes; no change to `firestore.rules`.
