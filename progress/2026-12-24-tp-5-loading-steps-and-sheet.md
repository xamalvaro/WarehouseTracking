# 2026-12-24: Loading steps and the loading sheet (TP:5)

- Asked (Alvaro): the truck packer's next step (`docs/briefs/truck-packer-wave-4.md`), as in the two approved pictures.
- Done: **Start loading** takes the plan one item at a time: where to get it, where to put it, which way round, its stop. The drawing (3D or flat) has what is loaded in its stop's colour, this item in the theme's, the rest as outlines. **Print loading sheet** prints the plan with a box to tick for each item. **Loaded, next** doesn't tick the pick list or ship.
- While loading, the plan stays as it started. A change from another phone is said once, by name, with **Start again with the new plan** or **Keep going**.
- Read this way: items keep the number they started with when one before them ships, so the steps still match a printed sheet. An item that comes back on the list after later ones are loaded isn't offered again (others may be in its way): it is listed as having no place. Start again keeps what is loaded and goes in the same place, and names what has to come off first.
- Added: **Start over** (asks first), as the phone keeps how far it got. It is forgotten once the list is cleared, or once it is loaded to the end and has shipped. A second press of Loaded, next within a third of a second is ignored: it would pass over an item.
- Different from the picture: the buttons stay at the bottom of the phone's screen, and the drawing takes what is left.
- A fresh review found twelve things, all fixed. The main one: with items loaded and then shipped, a new plan put others in their place. Start again isn't offered then, and a half-loaded truck is remembered until Start over. The sheet now prints the plan being loaded by, large text no longer makes labels, slips and the sheet print bigger, and a press just as another phone ships the item isn't counted.
- Retro, approved by Alvaro (2026-12-24): a check that a normal truck's sheet prints on one page, large text on or off.
- Evidence: see the pull request.
- Merge danger: **two-way door** (nothing goes to the database).
