# 2026-12-24: WD:3, the weight on each axle on the truck page and the loading sheet
- Asked (Alvaro, 2026-12-24): the third ticket of the weight distribution plan (`docs/specs/truck-weight.md`, `docs/briefs/truck-weight-wave-3.md`), with the look he approved (project files, `truck-weight/`).
- Done: Plan truck has **Weight on each axle**: a bar for each axle and the whole truck, for the full truck and after each stop. When one is over it says by how much and which way to move heavy items. While a weight is missing it says **can't tell**, never OK. One short line of it stays in sight in Move items. The loading sheet has the same numbers. Start loading asks once when something is over.
- Chosen:
  1. **Enter weights** lists the items with no weight, each with its box, on the page itself. It is saved as Edit details saves it, with a line in the item's history.
  2. A leg that is over has the word "over" on its button, the selected one too. With many stops the row scrolls sideways.
  3. With both ends over, moving only passes the weight along, so it says to take something off.
  4. Start over, and Start again with the new plan, ask about an axle that is over too.
  5. To make room, the sheet's rows are a little closer, its drawing a little smaller and its signature lines nearer. One more item fits on a page than before.
- Evidence: see the pull request. The five new checks on the truck page and the new unit tests each failed with the code broken on purpose.
- Review in a fresh context (spec and security): three small findings, all fixed (the box now names the full truck while another leg is on screen; a weight too heavy for its level says so; a test that didn't redraw the list now does). Nothing on security.
- Not tested: a real iPhone, a real printer, and the numbers against a real scale.
- Merge danger: two-way door. No new saved fields and no change to the database rules.
- Open: WD:4 (pack for balance) waits for this. Until then the packer can still make a plan that is over.
