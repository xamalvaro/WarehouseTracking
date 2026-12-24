# 2026-12-24: WD:2, axle numbers on each truck
- Asked (Alvaro, 2026-12-24): the second ticket of the weight distribution plan (`docs/specs/truck-weight.md`, `docs/briefs/truck-weight-wave-2.md`), with the look he approved (project files, `truck-weight/mockup-axles-phone.png`, third picture).
- Done: the Add a truck and Change form has **Weight on the axles**, filled in with the usual numbers for its kind: limits, empty weights, the loaded truck limit and the distances (box truck: front to rear wheels, front wall to rear wheels; trailer: kingpin to trailer axles). The usual box truck takes 9,700 lbs, not 10,000. The numbers are saved and checked; showing the weight on each axle is WD:3.
- Chosen:
  1. A truck has `axles` only when its numbers differ from the usual ones. Typed back to the usual ones, the field goes.
  2. A saved plan's copy of the truck always has them. So a save without them, over a plan that has them, is from an app that doesn't know them, and the rules refuse it: that app says the database refused it (ADR 0030, point 5).
  3. An older app's change to a truck leaves the numbers there; turning a box truck that has its own into a trailer is refused.
  4. The kingpin's distance from the front wall (36 in) isn't asked for.
  5. The loaded truck limit has a line of its own on the box truck's form, so the two distances are side by side.
- Also fixed: the truck form's boxes were under 44 px tall and a wrong one wasn't outlined in red (its styles named a class the form doesn't have).
- Accepted: an older app can still make a **new** plan of a truck with its own numbers, with the usual ones in the plan's copy; and its Undo, after deleting such a truck, puts it back without them. Two admins changing the same truck's axle numbers at the same moment, or offline, can lose one of the changes. All in ADR 0030.
- Once, on the day this is published: a loading already begun with the usual box truck says the truck was changed (its limit went from 10,000 to 9,700). Keep going carries on.
- Evidence: unit 247/247, database rules 82/82, truck page 121/121, each new rule broken on purpose and caught. The full browser run was stopped by a 10-minute limit while the tours were running, with 1,192 checks passed; the one failure was in the tours as it stopped, and that part and the last one passed when run again (27/27). A spec and a security review in fresh contexts found nothing serious; what they added is under Accepted.
- Not tested: a real iPhone, and the numbers against a real truck's sticker.
- Merge danger: one-way door for the saved field; the rules change with it. An app from before this can't save over a plan saved by the new one, until it reloads.
