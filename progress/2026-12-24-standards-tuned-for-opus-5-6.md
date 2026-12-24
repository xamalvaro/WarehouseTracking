# 2026-12-24: standards.md tuned for Claude Opus 5.6

- Asked (Alvaro: was the `standards.md` from PR 146 overwritten by later merges, and optimize it for Opus 5.6).
- Checked: `standards.md` on `main` was identical to PR 146's. PRs 147 to 155 didn't touch it, and PR 155's edits to `coding-standards.md` only name the new test files.
- Done, against Anthropic's guide for Opus 5.6: rule 1 looks words up in the glossary instead of reading all of it first; rules 43 and 44 run the full suite when the work is finished instead of repeating it when nothing changed; rule 52 no longer asks for an edit to `PROGRESS.md` every session, which contradicted rule 53 and coding standard 39; rules 50 and 54 no longer say the same thing twice. The reading list in `PROGRESS.md` matches rule 1. Every number stays the same, and every "check with me first" rule is unchanged.
- Evidence: text only; no code, tests or build steps changed.
- Merge danger: two-way door. Only how agents work here changes.
- Still open: copy the file into Paper Nest, Glowy and car leads. `coding-standards.md` still carries the story behind most of its rules and repeats some of `standards.md` (rules 58 and "each rule lives in one place").
