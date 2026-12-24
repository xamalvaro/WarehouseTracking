# 2026-12-24: The new customer's copy test failing now and then

- Main's tests failed once after PR 139 on "no errors on the admin's phone": a 400 from the database emulator, in `tests/new-copy.mjs`. The same code had passed on the pull request.
- Done: `tests/e2e.mjs` already leaves out two of the emulator's 400 answers that lose nothing. Those two are now in `tests/emulator-400s.mjs`, used by both tests. Any other refused write still fails, now saying which one, and every error says its address.
- Not proven: the failed run didn't record the address, and it didn't happen again here. If the cause is another one, the next failure names it.
- Merge danger: **two-way door** (tests only).
