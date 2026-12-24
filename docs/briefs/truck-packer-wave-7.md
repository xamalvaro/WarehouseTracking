# Truck packer, wave 7: TP:9 The truck packer in the tours and Help
One thread, one branch, one pull request. It starts once TP:7 (Move items by hand) is merged, so it shows the finished page. Asked by Alvaro, 2026-12-23: "remember to add it to the tutorial".

Read first: `docs/specs/truck-packer.md`, `GLOSSARY.md`, `coding-standards.md`, `standards.md`, `src/tour.js`, `src/clips.js`, the guide in `index.html` (`#guide`), and `progress/2026-12-18-first-time-tours-for-workers-and-admins.md`, `progress/2026-12-18-how-to-clips-slower-where-they-re.md`.

**Problem:** the truck page has grown five things to do (plan, stops, stack, load, move) and nothing in the app says it exists. Use the page itself, as a worker and as an admin, before writing a word: write what it does, not what the briefs said.

**Files:** `src/tour.js`, `src/clips.js`, `index.html`, their unit tests, a What's new file. No change to how the truck page works, no data, no rules.

## What to add
1. **The tour.** One new worker stop, **Plan a truck**, right after Pick and ship. The ring stays on the Pick list button: Plan truck is only there once something is on the list, which on a first visit may be nothing. About: put items on the pick list, press Plan truck, see how they fit in 3D, set the stops, then load item by item or print the sheet. Its Watch plays the first clip below. Add it to the welcome's list, and "one-minute" and "two-minute" stay true or change.
2. **The admin part.** Our trucks goes into the words of an existing admin stop or the welcome list, one line ("Add your own trucks and their sizes on the truck page"). No new stop.
3. **Two how-to clips**, in the look and the length of the others, drawn with made-up names:
   - **Plan a truck**: pick list, Plan truck, items fall into place, put the stops in order.
   - **Load a truck step by step**: Start loading, get it from, put it here, Loaded, next.
4. **The step-by-step guide.** One new topic, **Plan and load a truck**, after the pick list's: planning, which truck (and Our trucks, for admins), stops, OK to stack on, what is not on the truck and why, moving items by hand, saving a plan, loading, the printed sheet. Short lines, as the other topics. The clips play at its top.
5. **On the truck page**, one small **How it works** button that opens the guide at that topic, as other screens link to theirs (`data-guide`). It must not push anything off a phone's first screen, and it isn't there while loading.
6. **What's new**: one entry for the truck packer, with Watch or a link if entries can have one. People who already saw the tour won't get the new stop, so this is how they hear of it. If TP:2 to TP:7 each left an entry that nobody has been shown yet, say in the pull request whether they read well together; don't rewrite ones already shown.

Use the glossary's words (truck, truck plan, stop, front wall, doors, OK to stack on, Our trucks, saved plan).

**Checks:** the existing unit test on tour stops and clip ids covers the new ones; add to an existing check instead of a new one wherever it can be. The layout check covers Help and the guide. Look at each clip at its start, middle and end, on a phone and a computer, day and night, and with reduced motion.

**Hand back:** screenshots of the stop, the guide topic, the clips and the truck page's button (phone and computer), a fresh-context review of the words against the real page, a `progress/` entry, "Now" left alone, retro suggestions without waiting on an answer, and a message to the planner's thread. Alvaro has said to merge once its checks pass.
