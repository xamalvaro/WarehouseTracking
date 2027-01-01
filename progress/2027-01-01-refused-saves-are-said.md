# 2027-01-01: Refused saves are never silent (ticket 3, Q2, Q3, Q5)
- Done: a save the database refuses says what wasn't saved, by name, and stays until **Close**. For a ship: the items that didn't ship are named, go back in stock, and come off the packing slip and the customer's page; the rest ship. Said at the next visit when the map was closed first (ships only). Customers' pages waiting to be saved are saved when the map is hidden or closed. Messages use a phone's full width.
- How: each item is still saved on its own; the record goes with them and is put right once every answer is in (ADR 0023, update). Measured in the emulator, with a hold saved: 1 to 249 full items in one group are accepted, so its step limit is for each item. The real database's limits on a whole group couldn't be tried, so nothing relies on them.
- Evidence: `tests/e2e/refused-saves.mjs` and a 100-item ship with one refused in `tests/emulator.test.js`.
- Merge danger: every ship goes through `recordShipments` and `push` in `src/sync.js`. Two-way door: no rule and no saved shape changed.
- After publishing: every phone reloads. Alvaro tries one shipment on the Test copy before GK gets it.
- Still open: a change other than a ship, refused after the map was closed, still isn't said at the next visit (the item itself goes back). Not tested: a real copy's database, a real iPhone.
