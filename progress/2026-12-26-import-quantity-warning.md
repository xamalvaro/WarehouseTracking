# 2026-12-26: Import items warns about a quantity
- Asked: Alvaro, fix 7 of the new worker and admin test. A row with quantity 3 became one item, and the only hint was "Columns not read: Qty" in small gray text.
- Done: the check now has a warning box with each such row ("Row 2: Qty says 3, but it adds 1 item"), before anything is saved, and says what to do about it. A row with no quantity, or 1, isn't mentioned.
- Chosen: it only warns. It doesn't offer to make 3 items, because a quantity can mean pieces on one pallet. A company's own field named "Qty" is kept on the item as before, so it gives no warning.
- Evidence: see the pull request.
- Merge danger: **two-way door** (words in the check before an import; what is saved is the same).
