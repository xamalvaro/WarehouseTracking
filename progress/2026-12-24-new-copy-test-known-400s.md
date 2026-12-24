# 2026-12-24: The new customer's copy test failing now and then

- Main's tests failed once after PR 139 on "no errors on the admin's phone": a 400 from the database emulator, in `tests/new-copy.mjs`. The same code had passed on the pull request.
- Cause, caught 3 times by repeating that step: when a phone opens, it reserves 20 label numbers. Now and then the test browser sends that one save twice, 1.6 ms apart (seen in the recorded network traffic). The first is saved; the second is refused because the first just changed the record.
- Harmless: made to happen on purpose, the phone reads the record again and takes the next 20. No number is given twice; 20 are skipped.
- Done: `tests/e2e.mjs` already left this answer out. It is now in `tests/emulator-400s.mjs`, used by both tests, with the same refusal for a brand-new record (409), which failed another run here. Any other refused write still fails, now saying which one, and every error says its address.
- Seen once, not looked into: "Show me (away) rings an item in Needs a spot" failed in one run with three copies of the test running at once.
- Merge danger: **two-way door** (tests only).
