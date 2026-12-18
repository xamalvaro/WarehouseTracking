# 2026-12-16: Import items with several codes

- Asked (Alvaro): an Item # cell like "43,56C,23BND" is one item with several codes; the next row may have two, or one as before.
- Done: the import splits the Item # cell on commas, trims each code, keeps leading zeros, and saves "43, 56C, 23BND" (`itemCodes`, `tidyItemNo` in `src/model.js`); an empty code ("43,,56C") is left out and said in the check. Search finds the item by any code. Item # is now up to 100 characters (`MAX_ITEM_NO`, forms and `firestore.rules`; was 40). The forms tidy the codes the same way; skipping compares codes, not spacing.
- Evidence: unit **183/183**, rules **51/51**, browser **982/982** (3 new checks), 1 sabotage line caught by `test:prove`.
- Merge danger: **two-way door** (the rules only accept a longer item number). Blast radius: Import items and the item forms on every copy.
