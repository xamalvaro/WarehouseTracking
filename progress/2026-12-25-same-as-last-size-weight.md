# 2026-12-25: Same as last fills size and weight
- Asked: when a blank label is scanned, **Same as last** also fills the type, size and weight of the last item linked, not only Customer and Job (part of the "less extra work" plan).
- Done: the phone keeps type, size and weight beside customer and job. The button shows them on a second line, for example `Pallet · 40×48×48 in · 125 lb` or `no weight`, so the weight is seen before pressing. Damage, PO and notes are never kept. Everything stays editable. A value saved by an older app (customer and job only) still works and fills only those.
- Evidence: the receiving check in `tests/e2e/rack-limits.mjs` now links a 42×44×50 in, 125 lb, damaged arrival, then checks the next label's button text, the filled fields, and that damage stays unticked.
- Merge danger: two-way door, one phone's own saved value only.
