# 2026-12-07: Add item form fixed; items get customer, job, PO and item number

- Alvaro confirmed: the admin flag works on the live site (Edit rack shows for him), so that blocker is gone.
- Fixed: the "Add item here" form ran off the right edge of its panel (inputs in a grid kept their natural width). Inputs now fill their column and shrink with it. Job names on the rack drawing are cut short with "…" instead of spilling past the item.
- Done: every item has **Customer** (the company), **Job** (the jobsite), **PO**, and an optional **Item #** (`customer`, `job`, `po`, `itemNo`). Customer, job and PO are required in both new-item forms (Add item here, and scanning a blank label); the box left empty is pointed out. Job is now any text, no longer digits only, and no longer saved with "Job " in front. On screen items are named "Customer · Job"; details show all four; search, CSV export (new Customer and Item # columns) and item labels (customer on the top line) use them; the pick list takes jobs by name or number, separated by commas.
- Rules: `customer` (1–80) and `itemNo` (0–40) checked when present; not required, because older items have neither. There is no way to edit an item's customer yet.
- Evidence: unit 18/18, rules 17/17, browser 86/86 (twice in a row), 60 fps, format check. New checks shown failing first: rules without the change (and with only the customer check removed); the form-fits browser check with the old CSS (12 parts spilled). Screenshot of the form and a placed item looked at.
- Merge danger: two-way door. Rules must be deployed with the app (`npx firebase deploy` does both), or saving an item with a customer is refused.
- Notes: one run of 4 failed "back online: the pill goes away" (offline section, untouched); passed on the next three. Watch it.
