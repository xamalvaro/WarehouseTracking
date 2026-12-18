# 2026-12-16: Today's activity (TA)

- Asked (coordinator, for Alvaro): one list of everything moved, added or shipped today across the warehouse, grouped by person, built from the history already on each item, no extra Firestore reads.
- Done: **Today's activity** (glossary): a button on the Recently moved card opens it (a pop-up like the pick list). `src/today.js` works it out from the items already on the phone: no new reads, no new fields, no rules change. Redrawn when another phone's change arrives; tapping a row opens the item.
- Evidence: see the PR. Screenshots in `today/` (project files).
- Merge danger: **two-way door** (screen only, no data or rules). Runs alongside the storage report and Excel import threads: bring in `main` and run the tests again before merging.
