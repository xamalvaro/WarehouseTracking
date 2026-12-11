# Go-live checklist

Things Alvaro does once, just before real items go into the map, **in this order**. Tick each one off.
Collected on 2026-12-11 (go-live readiness pass) from the "for Alvaro" lines in `PROGRESS.md`; the live site then ran the
code of PR 26 (Too deep), published by GitHub after all five checks passed.

## Done
- [x] **Clear the test items.** Done by Alvaro on 2026-12-08: `items` and the old map's `boxes` deleted in the Firebase console (`meta/migrated` too). After T4 the rules only accept `needsSpot`, so a test item saved as `new` can't be edited or deleted from the app. The old map's `boxes` stay as they are (ADR 0009).
- [x] **Reset the counts and pick list.** Done 2026-12-08. Delete `meta/counts` and `meta/picklist` if they hold test data.

## 1. People and sign-in (Firebase console)
- [ ] **Only Google sign-in is turned on.** Firebase console › Authentication › Sign-in method: Google enabled, every other provider (Email/Password, Anonymous, …) **off**. The rules let in anyone whose sign-in email is on the allowed list and don't ask whether that email was proven, so an Email/Password account made with a listed person's address would get in. (A rules fix is proposed in PROGRESS, 2026-12-11.)
- [ ] **Check the allowed list.** Only real people in `allowed` (document ID = their Google email, all lower case), and `admin: true` only on those who should edit the floor plan, racks and shelves.
- [ ] **Choose the contact name** on the "not authorized" page: `CONTACT:` in `public/not-authorized.html` (still `______`; README says how).

## 2. Every phone on the newest version
- [ ] **Every phone and computer takes the new version** (the "new version is ready" prompt, or close and reopen the app) **before anything below**. Older apps break on an item on a shelf (BA:6a), have their changes refused on an item with a weight (BA:4a) or a floor plan save (format 3, BA:5a), and can't handle On the floor – other (BA:4c).

## 3. The floor plan (an admin, in Edit floor plan)
- [ ] **If the live site's saved floor plan is from before 2026-12-08**: add Floor A (Add › Floor storage, top right, JK's right edge to Forklift charging, a walkway before Racks 4 and 5), Forklift charging and Dock 4 loading (Add › Zone), and narrow JK.
- [ ] **Measured floor plan**: select the warehouse walls, choose Measured floor plan (195 × 175 ft), then type each shape's size from the table in `docs/specs/boss-additions.md` (BA:5a); every shape starts marked "check this" until typed or confirmed.
- [ ] **Racks 4 and 5**: if Edit rack shows 1,200 in, change to **568 in** (Rack 4) and **852 in** (Rack 5).
- [ ] **Each rack's depth of one side** (50 in, Edit rack). Note: an item deeper than the depth + 3 in then shows under Needs attention as **Too deep**.
- [ ] **Each shelf** (select it, Edit shelf): length, depth, the side it's reached from, and its **levels** (they start as a guess, 4 × 18 in, "check this"). Find a spot offers shelves first, so wrong guesses send items to the wrong place.
- [ ] **Check the floor plan matches the building** overall, then Save.

## 4. Labels (Print labels, after step 3)
- [ ] **Rack labels** for every aisle side.
- [ ] **Shelf labels**, only **after** each shelf's levels are checked (a label names a level; changing the levels later makes it out of date).
- [ ] **Floor storage labels** (`F-A`, …) and the **F-OTHER** label (stick it by the docks).

## 5. First checks on the live site (on a phone)
- [ ] Sign in, add one item, scan its label, then a rack label: it shows on a second phone.
- [ ] A Google account **not** on the allowed list lands on the "not authorized" page.
- [ ] Export to Excel and open the file in **real Microsoft Excel** (only LibreOffice and openpyxl were tried).

## Housekeeping (any time)
- [ ] Read the coding standards added or widened since 2026-12-09: 7, 10, 14, 22, 25, 26, 27, 28 (`coding-standards.md`).
- [ ] Delete leftover branches on GitHub (`claude/ci-proof-1796578828` and the merged `claude/…` / `ccr-…` branches).
