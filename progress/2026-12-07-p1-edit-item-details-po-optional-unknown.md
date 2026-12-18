# 2026-12-07: P1 edit item details; PO optional; unknown item

- Done: **Edit details** button in the item panel (rack view): customer, job, PO, item #, type, size, notes. Save sends only the fields you changed since opening the form (another phone's change to another field stays); Cancel changes nothing; the form isn't wiped by live updates; history gets "Details changed" with what changed (not counted as a move in the weekly chart). A bigger size is refused if it would overlap the next item or run past the end. Old items can be saved without a customer; "Not set" goes once one is filled in.
- PO optional in both new-item forms; saved empty, shown as "None".
- **Unknown item**: a checkbox in both new-item forms ("Unknown item: fill in later"); only the size is needed. Saved with `unknown: true`, drawn with "Unknown" and the attention mark, listed under Needs attention, found by searching "unknown". Filling in customer and job clears it.
- Rules: `unknown` must be true/false; job may be empty only on an unknown item.
- Fixed along the way: clearing the Notes box would have deleted the field and crashed search (found by a deliberate break; now a check).
- Not done: editing an item that is still waiting for a spot (no details panel for it yet); place it on a rack first.
- Evidence: unit 18/18, rules 17/17, browser 97/97, format check. Shown failing first: rules without the `unknown` bool check and with job always allowed empty; browser with the form re-drawn on live updates, with saving compared to the live item instead of the opened form (loses the other phone's note), and with unknown not counted as needing attention. Screenshots of the form and an unknown item looked at.
- Frame rate: **fails on this machine today for the build before P1 too** (80–94% of frames on time when walking into a rack and back; it passed here earlier today), so it's the test machine, not P1. Re-run on GitHub or another machine before merging.
- Merge danger: two-way door. Rules and app go out together (`npx firebase deploy`), or unknown items and empty jobs are refused.
