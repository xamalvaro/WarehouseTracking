# 2026-12-25: A truck plan saved with no signal is never lost
- Asked: Alvaro said yes to fixing it with the "less extra work" fixes. It was found on 2026-12-24 (coding standard 45).
- Was: someone saves a truck plan with no signal and closes the map. Someone else saves the same plan. Back online, the first save was refused, and nobody was told: that work was gone.
- Done: each save of a plan is written down on the phone until the database answers. When the map opens it looks at what became of them. One that was refused is kept as a plan of its own, "<name> (mine)", beside theirs, and the person is told, as already happened with the map still open.
- Chosen: no change to the saved plans or to `firestore.rules`. A copy's id is picked when the save is made, so two tabs, or a copy cut off half way, never make two. When it can't tell for sure (the map closed in the same moment as the answer, and others saved twice since), it keeps a copy rather than nothing.
- Also here, found by a check that failed on `main` after the loading change merged: the map closed in the same moment as **Loaded, next** could lose that item's tick on the pick list, while the phone knew it was loaded. **Continue loading** now puts such ticks back (`startLoading` in `src/app/truck/loading.js`).
- Evidence: see the pull request. The new checks failed before the fix.
- Not tested: a real phone that loses its signal in a warehouse.
