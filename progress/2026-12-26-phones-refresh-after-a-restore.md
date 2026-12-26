# 2026-12-26: Phones show a restored backup by themselves
- Asked: Alvaro said yes to fixing it, after the restore tried on Test (`progress/2026-12-25-backup-restore-tried-on-test.md`).
- Was: after a restore, phones that had used the map kept showing old places, or not the items that came back, for up to 7 days, unless each phone's data was cleared.
- Done: `src/sync.js` hears `meta/restored`, which whoever restores writes by hand as the last step. A phone that hears a new value reads everything again, once. The restore guide's step to clear every phone is gone; ADR 0016 has an update.
- Chosen: one step by hand in the console, not something automatic, because Firestore doesn't tell functions about an import. It also works for a backup made before this version and for the daily backup.
- Evidence: see the pull request. The new checks failed before the fix.
- Not tested: a restore with real items on a real phone.
- Merge danger: **two-way door**. A phone reads everything once more the first time only if `meta/restored` is there.
