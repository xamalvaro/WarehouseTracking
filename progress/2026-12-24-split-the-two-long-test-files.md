# 2026-12-24: The two long test files split by area

- Asked (Alvaro, 2026-12-23: split the two long test files once the truck packer is done).
- Done: `tests/e2e.mjs` (5,730 lines) is now a short list of parts; the checks are in `tests/e2e/` (24 files, the longest 553 lines), run in the same order on one database. `tests/unit.test.js` (2,995 lines) is now `tests/unit/` (16 files, the longest 295 lines). The tests were moved, not rewritten; the tests that read the browser test's text read every part. Comments and `coding-standards.md` name the new places.
- Adding tests: a new area gets its own file. A browser one also gets a line in the list in `tests/e2e.mjs`; `npm run test:unit` finds new unit files by itself.
- Evidence: browser 1,211/1,211, the same names in the same order as `main`'s last run; unit 238/238, the same names as before; `--mutate=swcache` still fails its 4 checks; the checks on the browser test still refuse a bad line put in a part.
- Merge danger: **two-way door** (tests, comments and one line of `package.json`; nothing in the app changes).
