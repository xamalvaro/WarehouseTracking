# 2026-12-24: Our own trucks and saved truck plans (TP:6)

- Asked (Alvaro): "make the width and height editable since i know not all trucks are made the same"; built from `docs/briefs/truck-packer-wave-5.md`, as in the two approved pictures.
- Done: **Our trucks**: admins add, change and delete trucks with a name, a kind and six sizes; everyone picks them. A size typed on a phone before is still there as "your size", and an admin can save it as one of ours.
- Done: **Saved plans**: Save plan keeps the plan for everyone, by name; anyone on the list opens, renames or deletes it. It is packed again from the items as they are now. If someone else saved it meanwhile, the page says who and asks which to keep (ADR 0030).
- Added: **Saved truck plans** on the pick list when it has nothing to plan, as Plan truck isn't there then.
- A security review and a spec review, both fresh, found about fifteen things. Fixed: a plan saved offline could be lost if someone else had saved it and the page was closed; an item someone unticked as OK to stack on came back with the next save; deleting one of our trucks changed the truck of a saved plan open on another phone; loading progress of a reopened plan wasn't kept; saving "your size" as one of ours could lose it when refused. What is left as it is, and why, is in ADR 0030.
- Evidence: see the pull request.
- Merge danger: adds two places to the database rules (`meta/trucks`, `plans`), nothing there changed. **Two-way door**: an older app ignores both.
