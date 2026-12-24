# Truck packer, wave 5: TP:6 Saved plans and our own trucks
One thread, one branch, one pull request, with nothing else running: it adds to the database rules. It starts once TP:5 (Loading steps and the printed sheet) is merged.

Read first: `docs/specs/truck-packer.md`, `coding-standards.md`, `src/app/truck/` (`kept.js` above all), `src/sync.js`, `firestore.rules`, and ADRs 0016, 0026 and 0029.

**The look:** project files, `truck-packer/`: `mockup-trucks-desktop.png`, `mockup-trucks-and-plans-phone.png` (made-up trucks, plans and people).

**Problem:** a plan is gone from every other phone, and from this one once the pick list changes. And not all trucks are the same (Alvaro, 2026-12-24): there is one typed size for the box truck and one for the trailer, on one phone only, so two box trucks of different sizes can't both be kept.

**Files:** `firestore.rules`, `src/sync.js`, `tests/emulator.test.js`, an ADR (next free number), new files in `src/app/truck/`, `truck-page.js`, `kept.js`, `src/truck.css`, `index.html`, `tests/truck.mjs`, `GLOSSARY.md` (Our trucks, Saved plan), a What's new file. Anything a backup or "delete everything" lists by collection gets the new ones too: search for how `shipments` or `requests` is handled.

## Our trucks
- One button, **Truck: name**, takes the place of the two truck buttons and Truck size. It opens **Which truck?**: Our trucks first, then the two usual sizes.
- A truck: a name (1 to 40 characters, not only spaces, no two alike whatever the capitals), its kind (box truck or trailer: what the 3D draws), and the six sizes checked by `goodTruck`. Up to 50.
- **Admins add, change and delete trucks; everyone picks them**, as with racks. A worker doesn't see Add a truck or Change. The rules check all of it, the door against the inside too.
- Two admins at once: only the truck changed is sent, never the whole list (standard 7).
- A size already typed on a phone isn't lost: while one is kept there, the picker lists it as "26 ft box truck, your size", for that phone only. An admin gets **Save as one of our trucks** on it. No new sizes are typed that way.
- A truck deleted while a phone or a saved plan uses it: a saved plan carries its own copy of the sizes, so it still opens the same. A phone that had it picked goes back to the usual box truck and says so once.

## Saved plans
- **Save plan** asks for a name (starting with the stops' names, 1 to 60 characters). Anyone on the list may save, open, rename and delete; Delete has Undo, as elsewhere.
- One record per plan, saving what it is worked out **from**, not the places: name, the truck (its name, kind and sizes), item ids (at most 500), stops by job or customer, their order, what is OK to stack on, who and when. Opened, it is packed again from the items as they are now. TP:7 will add items placed by hand: leave room for it in the rules' list of fields only if it costs nothing.
- Opening one shows its items **without changing the pick list**. The line under the title says which plan it is and whether it is saved. Close then Plan truck again goes back to the pick list's plan.
- Changes to an open plan aren't saved until **Save plan** is pressed; the button reads "Saved" while nothing has changed. Leaving with changes unsaved asks first.
- Someone else saved the same plan meanwhile: say who, and offer theirs or saving yours as a new plan. Never overwrite silently.
- An item that has shipped or been deleted since leaves the plan, and the list says "2 items have shipped since".
- The list: newest change first, name, truck, stops, how many fit, who and when. How many fit is saved with the plan, not worked out for every row.
- The 60-day cleanup deletes plans 60 days after their last change.
- Loading steps' progress (TP:5) is kept per plan, still on the phone.

## The database
- Two new places only (for example `meta/trucks` and a `plans` collection). **Nothing that exists changes**, so an older app goes on working and no phone has to reload; if that turns out not to hold, stop and tell the planner.
- Plans are listened to only while the truck page is open: opening the map must not read them.
- Works offline as the rest does. Customers' accounts can read neither.
- The demo's shared admin (`demoVisitor`) may use both.
- Rules tests: a worker can't change a truck; a customer reads neither; a bad size, a door bigger than the truck, a too long name, too many items and an extra field are each refused; one good save of each. No more than that.

**Checks in `tests/truck.mjs`**, on its one path: an admin adds a truck and a worker's phone can pick it; the worker saves a plan, the pick list is cleared, the other person opens the plan and sees the same number of items; one ships and it says so.

**Merge danger to put in the pull request:** adds database rules, so say plainly how and when they are published to each copy, and that the page says something useful if a copy has the new app but not yet the new rules.

**Hand back:** screenshots beside the mock-up, a security review and a spec review of the diff in fresh contexts, a `progress/` entry, "Now" left alone, retro suggestions as before, and a message to the planner's thread. **Don't merge without Alvaro's yes.**
