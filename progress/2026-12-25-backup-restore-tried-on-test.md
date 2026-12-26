# 2026-12-25: A backup put back on the Test copy, and the restore guide fixed

- Asked: Alvaro, from the to-do list: try restoring a backup on Test.
- Done on Test (`test-2faf8`): no backup existed yet, so its `nightlyBackup` job was run by hand (Cloud Scheduler, Force run). It made the bucket and saved 5 documents, 7:55:14 to 7:56:01 PM. A marker field was added to `meta/cleanup`, then the export was imported into `(default)`: 1 second, and the marker was gone.
- Surprises, now in `docs/new-customer.md` (Put a backup back):
  - Import wants the `.overall_export_metadata` file in the night's folder, not the folder.
  - **A reload doesn't show restored items.** Import keeps each item's old `ch`, and catch-up sync (ADR 0016) asks only for newer ones. Tried on the emulators with the real `src/sync.js`: a phone open during the restore and one reopened after it both kept the old place and didn't show an item that came back, until the phone's kept sync mark was cleared. Without that it lasts until the weekly full read.
  - Firestore's own daily backup is off on Test, so that way of restoring wasn't tried.
- Not tested: a restore with real items on a live copy (Test holds only the floor plan, racks, numbers and one allowed person), a big database, and clearing the data on a real phone.
- Proposed, not built: a restore marker every phone hears, which makes it read everything again by itself, so nobody has to clear a phone.
- Merge danger: **two-way door** (words only).
