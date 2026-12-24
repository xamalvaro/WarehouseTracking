# 2026-12-23: The truck page (TP:3)

- Asked (Alvaro): a 3D truck packer; this is its page, with the flat view (`docs/briefs/truck-packer-wave-2.md`). The 3D view (TP:2) hooks in next.
- Done: **Plan truck** on the pick list opens a page over it: 26 ft box truck or 53 ft trailer, Truck size (kept on this phone), items that fit, floor used, weight, Not on this truck with why, Load in this order, and the truck from above and from the side. Live, and nothing is saved to the database.
- Choices the brief left open: an item heavier than the truck's whole limit is listed on its own with the figures; a changed truck size is saved with **Save size**; Esc closes Truck size first, then the page; a number too small to read (under 7 px) is left off its item.
- Different from the picture: from above, the left wall (facing the front wall) is at the bottom, as the spec measures it. The mock-up had it mirrored. TP:2 draws it the same way.
- `LIMITS` in `src/packer.js` is now exported, so the page says which sizes are allowed from the same numbers.
- Evidence: see the pull request.
- Merge danger: **two-way door** (a new page; no database change).
- Retro, approved by Alvaro (2026-12-23): coding standard 42, a new full-screen page is tried with a scanner gun.
