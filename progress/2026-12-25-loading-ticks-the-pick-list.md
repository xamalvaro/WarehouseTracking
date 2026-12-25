# 2026-12-25: Loading a truck ticks the pick list, and ships
- Asked: Alvaro's uncle said warehouses won't buy an app that feels like extra work. A 12-item truck was confirmed twice: 12 times **Loaded, next**, then 12 ticks on the pick list.
- Done: **Loaded, next** also ticks the item on the shared pick list, and adds it when only a saved plan had it. **Back**, **Start over** and coming off for a new plan take back only what loading it here did, never a tick made by hand. After the last item, **Ship** sends what is on this truck from the dock chosen, with Undo. **Saved truck plans** is always on the pick list, as loading one now puts items on it.
- Also here: the glossary, the guide and What's new for the two fixes built beside this one (Same as last, print every label) and the glossary for the shorter tour.
- Chosen: Ship on that screen sends only this truck's items, since the list may hold another truck's too. It never ships by itself, and a double press on the last item can't reach it.
- Left as it is: the pick list's own Ship still sends everything ticked, so pressed while a truck is being loaded it ships what is on that truck so far. Undo brings it back.
- Found by a check that failed once on GitHub: with the cursor on **Start loading** or another plain button, any change from elsewhere made the truck page jump, so a tap could land on the wrong thing. It was there before; the tick coming back made it common. Fixed (`holdStill` in `src/app/truck/truck-page.js`), with a check that fails without the fix.
- Evidence: see the pull request.
- Not tested: a real warehouse, gloves on a real phone.
