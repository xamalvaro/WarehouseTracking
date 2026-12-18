# 2026-12-08: T4 "Settle Needs a spot" grilled and specced

- Decided with Alvaro: one name, `needsSpot` in database and code, "Needs a spot" on screen; the stored value changes now, before any real data, with no period where `new` is also accepted. New field `addedBy` (email of whoever linked it). Deleting an item that needs a spot: the person who linked it within 2 hours, or an admin; the app deletes only the item being undone. A Needs a spot card on the overview (Find a spot, Delete), and search finds them. Bring over removed: the old boxes are real but Alvaro wants a fresh start; they stay in the database untouched. Test items are cleared at go-live. The Scan screen says "Blank label" for a blank item label.
- Written: `docs/specs/t4-needs-a-spot.md`, ADR 0009, `docs/go-live-checklist.md`, glossary (Needs a spot, Old box, Blank item label, Link), survey spot 4 note.
- Merge danger: none yet (documents only). The build is a one-way door for the stored status (test data only today).
