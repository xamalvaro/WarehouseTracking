# 2026-12-24: Moving the truck's items by hand (TP:7)

- Asked (Alvaro): "you have permission to go on auto and keep going until this is finished, merge everything when they pass their individual checks"; built from `docs/briefs/truck-packer-wave-6.md` and its two pictures.
- Done: **Move items** beside Start loading: drag an item in the view from above or in 3D, or use the arrows (hold for an inch), Turn, Put on top, Take off and Place it. What can't be is refused with why; a later stop's item in the way of an earlier one is only a warning. Undo, and Pack again.
- Done: from the first move every place is held, and a saved plan keeps the places (ADR 0031). The database refuses an older app's save that would leave them beside another truck, other items or other stops.
- Chosen here: an arrow pressed against something goes past it to the next free place, so everything can be reached without dragging; a turn may shift the item as far as the turn itself needs, or one against a wall could never turn; taking off an item leaves what was on it needing a place.
- Also: the loading sheet follows the loading order with a heading each time the stop changes, as moved items can mix the stops.
- Not done: tours and Help (TP:9, its own ticket).
- Evidence: see the pull request.
- Merge danger: changes the rules for `plans/{id}` (a new optional field, one more refusal). **Two-way door**: a plan with no moves is saved as before; going back to the app before, plans with moves are packed its own way.
