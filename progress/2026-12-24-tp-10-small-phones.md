# 2026-12-24: Truck loading on small phones, and Pack again on the page (TP:10)

- Asked (Alvaro): "you have permission to go on auto and keep going until this is finished, merge everything when they pass their individual checks"; built from `docs/briefs/truck-packer-wave-8.md` and finding 3 of the truck packer QA sweep.
- Done: loading in Flat on a short upright phone (under 800 px tall) shows only From above, so where the item goes, which way and its stop are above the buttons from 320 x 640 up. From the side is in 3D there. Taller phones, sideways phones, tablets and computers are as they were.
- Done: the truck page's top bar grows when the line under the title wraps, as at 320 px wide or with a long plan name; it cut the title.
- Done: when an item needs a place (a smaller truck was picked after moving items by hand), **Pack again** is also beside Not on this truck. It says Undo is in Move items, and that Undo brings the moves back. The coordinator chose to add it; Alvaro can change it.
- Not done: at 320 x 568 the last lines still need a scroll, in Flat and in 3D.
- Evidence: see the pull request.
- Merge danger: **two-way door**, styles, one button and words (no data, no rules). Blast radius: the truck page.
