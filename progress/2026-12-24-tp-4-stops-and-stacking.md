# 2026-12-24: Stops and stacking on the truck page (TP:4)

- Asked (Alvaro): the truck packer's next step (`docs/briefs/truck-packer-wave-3.md`), as in the pictures approved 2026-12-23. Usually a truck makes several stops, and the first stop's items are the ones that stay behind when it is too full.
- Done: a **Stops** list, by job or by customer, moved into delivery order with up and down; each stop has its colour in both drawings and in the loading order, and says in red what it is short of. **OK to stack on** for the picked item, and **Choose** for the whole list. All kept on this phone for this pick list only (`src/app/truck/kept.js`), and forgotten when an item or job leaves the list.
- `src/packer.js` changed: it kept the plan with the most on the truck overall, which in some mixed loads (7 of 300 made-up ones) left a last stop's item behind to fit more of the others. It now fills the last stop best first, then the one before it. A plan with one stop is the same as before.
- Read this way: a job goes by its name alone, as when adding to the pick list, so two customers' jobs of the same name are one stop (its line names both customers); By job and By customer stay in reach when one of them makes a single stop, or there would be no way back; an item on hold isn't counted in its stop.
- Different from the picture: the stops' colours are a little darker, so the white number on each is readable (4.5 to 1).
- Evidence: see the pull request.
- Merge danger: **two-way door** (nothing goes to the database).
- Retro, approved by Alvaro (2026-12-24): coding standard 44, what a phone keeps is tidied only once its data has come in; and 42 widened, scan with the cursor on a tick box.
