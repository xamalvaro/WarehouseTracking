# 2026-12-06: T2 tests run on every push

- Done: `.github/workflows/tests.yml` runs four jobs on every push and pull request: quick checks (format, unit, production build), database rules, browser, frame rate. Browser screenshots are attached when that job fails. Playwright pinned in `package.json` (1.63.0). README updated.
- Evidence: run 47680145376 all four jobs green; a throwaway branch with the delete rule loosened turned the rules job red (run 47680546890); browser tests 77/77 locally on the pinned Playwright.
- Merge danger: two-way door; nothing users see.
- Notes: retro: the first workflow run failed before starting because GitHub couldn't read the file (`${{ }}` inside one-line `{ }` maps). Fixed, and `npm run format:check` now reads the workflow files with Prettier, which rejects the old file at the same line (checked). Security advisories looked into: none reach the live site (survey spot 8).
