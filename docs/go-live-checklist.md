# Go-live checklist

Things Alvaro does once, just before real items go into the map, **in this order**. Tick each one off.
Collected on 2026-12-11 (go-live readiness pass) from the "for Alvaro" lines in `PROGRESS.md`; the live site then ran the
code of PR 26 (Too deep), published by GitHub after all five checks passed.

## Done
- [x] **Clear the test items.** Done by Alvaro on 2026-12-08: `items` and the old map's `boxes` deleted in the Firebase console (`meta/migrated` too). After T4 the rules only accept `needsSpot`, so a test item saved as `new` can't be edited or deleted from the app. The old map's `boxes` stay as they are (ADR 0009).
- [x] **Reset the counts and pick list.** Done 2026-12-08. Delete `meta/counts` and `meta/picklist` if they hold test data.

- [x] **Blaze plan and nightly backup** (ADR 0017). Done by Alvaro on 2026-12-15 for GK's copy: the project is on Blaze, and Google Cloud console › Firestore › Disaster Recovery › Edit › **Daily**, kept **30 days**.

## 1. People and sign-in (Firebase console)
- [ ] **Google and Email/Password sign-in are turned on, nothing else** (SU:5b). Firebase console › Authentication › Sign-in method: **Google** enabled, **Email/Password** enabled (the first switch only; leave "Email link (passwordless sign-in)" off), every other provider (Anonymous, …) **off**. Until Email/Password is on, Create a password and Sign in with a password say "isn't switched on for this map yet". Under Authentication › Settings › User actions, leave **Email enumeration protection** on. The rules refuse any sign-in whose email isn't confirmed, so a password made with someone else's address gets nothing.
- [ ] **Tell each new person** (when adding them in People): create your password right away, and open a "confirm your email" message only if you just created one yourself. If Create a password says the email already has a password and you never made one, use Forgot password? (see the known gap in ADR 0001).
- [ ] **Optional: the emails' sender name.** Authentication › Templates: the confirm-your-email and reset-password emails come from `noreply@<project>.firebaseapp.com`; set the sender name to the company's name so people trust it (and tell them to check spam the first time).
- [ ] **Check the allowed list.** Only real people in `allowed` (document ID = the email they sign in with, Google or password, all lower case), and `admin: true` only on those who should edit the floor plan, racks, shelves and (since SU:5a) the allowed list itself. An entry with capital letters in its ID never matches anyone: remove it and add the person again in Settings › People.
- [ ] **Choose who to contact** on the "not authorized" page: an admin types a name (and a phone or email if you like) in Settings › Company › **Who to contact if someone isn't on the list**, then **Save contact**. Anyone who isn't on the list sees it, so put only what they may see.

## 2. Every phone on the newest version
- [ ] **Every phone and computer takes the new version** (the "new version is ready" prompt, or close and reopen the app) **before anything below**. Older apps break on an item on a shelf (BA:6a), have their changes refused on an item with a weight (BA:4a) or a floor plan save (format 3, BA:5a), and can't handle On the floor – other (BA:4c). **Since FP:1 (Still here?) every phone reloads before anyone uses it**: an older app's change to a load on the floor – other that has a last seen is refused (it says to reload).

## 3. The floor plan (an admin, in Edit floor plan)
- [ ] **If the live site's saved floor plan is from before 2026-12-08**: add Floor A (Add › Floor storage, top right, JK's right edge to Forklift charging, a walkway before Racks 4 and 5), Forklift charging and Dock 4 loading (Add › Zone), and narrow JK.
- [ ] **Measured floor plan**: select the warehouse walls and press **Use GK's measured sizes**, then **Save**. This puts in every size from the table in `docs/specs/boss-additions.md` (BA:5a) in one step (walls 195 × 175 ft, JK 45.5 × 110 ft = 5,005 sq ft, and so on); names and colours stay, Dock 4 loading goes. Square feet on the map then lose "about". A shape added since is kept, marked "check this": type its size. (Or type each size by hand: choose Measured floor plan, then each shape's Length and Width.)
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
- [ ] **Password sign-in** (SU:5b): on a phone, First time? Create a password with an email on the list, open the link in the email, press I've confirmed it: the map opens with that name. Then Forgot password? on the sign-in screen sends a link that works.
- [ ] Export to Excel and open the file in **real Microsoft Excel** (only LibreOffice and openpyxl were tried).
- [ ] **Download everything** (Settings, as an admin): unzip it and open `warehouse.xlsx` in real Excel.

## Housekeeping (any time)
- [ ] Read the coding standards added or widened since 2026-12-09: 7, 10, 14, 22, 25, 26, 27, 28 (`coding-standards.md`).
- [ ] Delete leftover branches on GitHub (`claude/ci-proof-1796578828` and the merged `claude/…` / `ccr-…` branches).
