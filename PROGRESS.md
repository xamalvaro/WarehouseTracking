# Progress

New session? Read this file, then `GLOSSARY.md`, then `coding-standards.md` and `docs/adr/`.

## Now
- In progress: T4 "Settle Needs a spot" built, in a pull request for Alvaro to merge (one-way door for the stored status: run `docs/go-live-checklist.md` before real items go in).
- Next up: **last: Boss Additions BA:1–BA:6** (`docs/specs/boss-additions.md`). BA:1 needs the building's real size from Alvaro first (questions at the top of that file). Batch 4 step 3 is **on hold** (see the 2026-12-08 entry below).
- Blocked / waiting on: Alvaro to run `docs/go-live-checklist.md` before real items go in (clear the test items: after T4 they can't be edited or deleted from the app). Alvaro to choose the contact name for the "not authorized" page (blank; `CONTACT:` in `public/not-authorized.html`). Alvaro to read and correct `coding-standards.md` (rule 2 rewritten for customer names; rule 17 covers `src/editor.js`; rule 18 rewritten for T3; new rule 16 on typing in browser checks, the middle option Alvaro chose 2026-12-08: numbers after it moved down one). Alvaro to delete the leftover branch `claude/ci-proof-1796578828` on GitHub. Alvaro to answer the five Boss Additions questions before BA:1.

## Log
### 2026-12-08: T4 "Settle Needs a spot" built
- Done: one name. Database `status: "needsSpot"`, code `needsSpot`, "Needs a spot" on screen; the rules refuse `new`, and also refuse `needsSpot` on an item that has a rack. New field **`addedBy`** (email of whoever linked or added it): on create it must be your own email and `addedAt` no more than 5 minutes ahead of the database's clock; neither can change afterwards. **Deleting** an item that needs a spot: whoever linked it within 2 hours, or an admin any time; stored items never; shipped as before. The app deletes **only the item being undone** (`Sync.deleteItem`); the old "delete every `new` item that dropped out of this phone's list" loop is gone. A refused Undo says "That item was linked over 2 hours ago, so it can't be undone. An admin can delete it." and the item comes back.
- **Needs a spot card** on the overview (under Recently moved and Needs attention, full width, hidden when empty): "Customer · Job", type and size, "linked 25 min ago", label. Tap a row: **Find a spot**, and **Delete** (asks first) for whoever may. Search finds them ("Needs a spot" in the result; tapping opens Find a spot). The Scan screen says **Blank label 7KQ2**. **Bring over removed** (button, `importOld`, `oldBoxCount`, `convertOld`, their tests); `boxes` and `meta/migrated` stay untouched in the database and rules. README, glossary, survey spot 4, spec, ADR 0009 status updated.
- Fixed along the way: **Export to Excel crashed (nothing downloaded) whenever any item needed a spot**, and so would Needs attention: `problems()` read the item's rack before checking it had one. Found by the new browser checks.
- Evidence: unit 36/36, rules 21/21, browser 198/198 in 2 of 3 final runs (the third failed only P5's "taken off the allowed list" check, below), 60 fps, format check. Rules checks shown failing against 8 deliberate breaks (anyone deletes, no 2-hour limit, admins refused, addedBy anyone's, future addedAt, addedBy changeable, `new` accepted, the old delete loop back). Browser: 12 of 13 deliberate breaks caught, one per run (Scan saying New label, card never shown, search skipping them, Delete for everyone, no Delete for admins, Undo keeping the item, no refusal message, card Find a spot and Delete doing nothing, search result doing nothing, Bring over back, addedBy hard-coded). Not caught: removing the 44 px minimum on the card's rows (they are two lines, so already taller); that line was taken out. One line taken out because its check passed without it: the app putting a refused delete back itself (Firestore already hands it back to the listener; the emulator test checks it comes back). Screenshots of the card on desktop and phone looked at.
- Flaky, not caused by T4 as far as I can tell: "someone taken off the allowed list is sent to the not-authorized page" failed in 2 of about 16 runs today (one during the break runs, one in the final runs). Its diagnostics now show why: the page was already moving to the not-authorized page when the 15 s wait ran out, so the redirect is late, not missing (the database's 403 is in the log). Possibly a busy test machine. If it shows on GitHub, lengthen the wait or make the redirect faster.
- Not tested: real finger taps on a phone; the live site; a delete sent late from offline (same database rule as the refused Undo, which is tested).
- Merge danger: **one-way door** for the stored status: once published, items saved as `new` can't be edited or deleted from the app, and an old app version still open on a phone has its writes of `new` refused. Test data only today: **Alvaro, run `docs/go-live-checklist.md` before real items go in.** Rules and app go out together (merge to `main`).

### 2026-12-08: T4 "Settle Needs a spot" grilled and specced
- Decided with Alvaro: one name, `needsSpot` in database and code, "Needs a spot" on screen; the stored value changes now, before any real data, with no period where `new` is also accepted. New field `addedBy` (email of whoever linked it). Deleting an item that needs a spot: the person who linked it within 2 hours, or an admin; the app deletes only the item being undone. A Needs a spot card on the overview (Find a spot, Delete), and search finds them. Bring over removed: the old boxes are real but Alvaro wants a fresh start; they stay in the database untouched. Test items are cleared at go-live. The Scan screen says "Blank label" for a blank item label.
- Written: `docs/specs/t4-needs-a-spot.md`, ADR 0009, `docs/go-live-checklist.md`, glossary (Needs a spot, Old box, Blank item label, Link), survey spot 4 note.
- Merge danger: none yet (documents only). The build is a one-way door for the stored status (test data only today).

### 2026-12-08: Batch 4 step 3 (add/remove racks) on hold
- Decided with Alvaro: step 3 was meant for other warehouses setting up for the first time, not for a change at GK. On hold until a buyer is real. Reasons: (1) the map serves one warehouse; how warehouses are kept apart (a site and database each, or one shared database) is a one-way door to settle first, with an ADR; (2) setting up a new, empty warehouse (no items, no labels printed) is a different and simpler job than adding or removing racks in a live one; (3) with no buyer, their building (one-sided racks, over 26 aisle sides, several buildings) would be guesswork; (4) until then a new warehouse's racks are one edit to `DEFAULT_RACK_SETUP` (racks are data since step 1), and everything else is drawn in Edit floor plan.
- When it comes back: grill with the buyer's real building; decide how warehouses are kept apart first; build "set up a new warehouse" (freer until the first label is printed); add/remove in a live warehouse only if asked. A rack change at GK would also bring it back.
- Merge danger: none (documents only).

### 2026-12-08: Batch 4 step 2 ticket 3: Add, rename, turn, delete
- Done: in **Edit floor plan**, **Add** opens a short menu: Shelf, Stage zone, Tenant area, Zone, Floor text, Dock. The new one lands in the middle of the warehouse, selected, with keyboard focus on it. A **side panel** (top of the right column on a computer, under the plan on a phone) shows what's selected: **Name**, for areas "Shown as" Tenant area (filled, with a **Colour**) or Zone (outlined), **Turn a quarter turn**, **Delete**. Racks show their length and levels form (the same one as Edit rack; **Save rack** saves straight away, as before). Docks and the walls only say what can be done with them. Undo takes back a typed name in one step.
- Docks: a new dock goes last, so it is the next number (Dock 5). Never renamed, turned or deleted; Add › Dock is turned off at 9. **Save refuses a plan with fewer docks than the floor plan has now**, so going back to the version before a dock was added, or Keep mine against an admin who added one, can't drop a dock. Dock labels and Ship from list only saved docks.
- Save also refuses a blank name. On screen the floor-plan "label" kind is now **Floor text** (a label is a printed sticker); code and data still say `label`.
- Fixed along the way: after a redraw, keyboard focus jumped from the name box back to the plan, so only one letter could be typed (found by typing letter by letter in the test). Turning twice now gives back exactly where it was (odd sizes crept 1 unit). The rack form's ✕ (remove level) is 44 px wide everywhere (was 38). The rack form no longer depends on which aisle is open.
- Evidence: unit 36/36, rules 20/20, browser 180/180 twice in a row, 60 fps, format check. Every new browser check shown failing: 13 deliberate breaks, one per run (Undo per letter, docks changeable, dock limit off, Save rack not saved, panel fields under 44 px, colour ignored, no focus after Add, fewer docks allowed, admin-lost message dropped, ✕ at 38 px, blank name allowed, Delete and Turn doing nothing), plus the new checks run against the code before the review fixes (8 failed). Screenshots of the side panel on desktop and phone looked at.
- Fresh-context review: 10 findings, all handled: docks could be dropped (above); a name ending in a space swallowed the next press of Save; Undo wiped a half-filled rack form; an admin taken off mid-edit kept the rack form and the warning vanished at the next change; ✕ 38 px; glossary words missing and "Label" clashing; Ctrl+Z and Escape dead on panel buttons; unsaved docks in the dock label list; Save rack left the fill gauges stale; turning crept. One not kept: blurring the name box when the plan is tapped (a mouse tap already moves focus; the check passed without it, so the line was taken out). Not tested on a real touch screen.
- Not tested: real finger taps on a phone (the test uses a mouse on a phone-sized screen), the live site. An admin who gets the flag back mid-edit still sees "no longer an admin" until they leave the editor.
- Merge danger: **two-way door**, app only (no rules change). Blast radius: the floor plan for every phone, only when an admin saves. A deleted shelf, area or floor text can be brought back with Go back to the version before the last save (one step).
- Notes: glossary: Side panel, Shelf, Stage zone, Area (Tenant area, Zone), Floor text, Dock (numbering and the 9-dock limit). Spec ticket 3 ticked; README updated. The browser test now records which write the database emulator refused when the stray "400 on commit" console error comes back (seen once this session, in a check unrelated to the change). Retro: (1) Playwright's `fill` sends one input event, so it hides bugs that only show while typing: tests of typing use `pressSequentially`. **Alvaro: want that as a coding standard?** (2) A deliberate break that makes a condition always false can be removed by the build as dead code, and then nothing runs: break with a value only known at run time.

### 2026-12-07: T3 merged, but main's run failed one browser check (not published)
- PR 5 (T3) merged; GitHub's run on `main` failed "someone taken off the allowed list is sent to the not-authorized page" (P5's check; T3 changed no app code; the same check passed on the pull request and every run before). **Publish was skipped**, so T3's deploy step hasn't had its first real run yet, and the live site is whatever was last deployed by hand.
- Couldn't reproduce: that scenario run alone 12 times redirected every time (300–400 ms), and 10 more tries taking Carl off the list at different moments during his start-up also redirected. Theory ruled out: the change arriving inside the page's start-up.
- Done: the check now prints what Carl's page was doing when it fails (page, connection state, whether the change reached it), shown working with the redirect turned off on purpose. If it fails again, that output names the cause.

### 2026-12-07: T3 publishing can't skip the build; Actions working again; editor live
- GitHub Actions starts runs again (the earlier stall cleared by itself). PR 4 (Edit floor plan) passed all four jobs and was merged by Alvaro; **the publish job put it live with P4 and P5** ("Deploy complete!", rules released, 22:05 UTC).
- Then a hand deploy from a fresh clone on another computer (no `src/firebase.js`: it's never in git) replaced it with a "Settings missing" site. Alvaro is fixing it by adding the file and deploying again.
- Done (T3, from the architecture survey): `npx firebase deploy` now builds first (`firebase.json` predeploy → `scripts/build-live.mjs`) and stops before uploading anything when `src/firebase.js` is missing, has a mistake in it (like the name written twice), has no real apiKey, belongs to another Firebase project than the deploy's, or the built site lacks the key. `npm run build` alone still builds without settings (GitHub's quick check relies on that). The publish job's own build and key check went away (the deploy does both now). README, coding standard 17 and the survey updated.
- Evidence: 6 new checks in `tests/publish.test.js` (part of `npm run test:unit`), all failing before the script existed; two of them shown failing again with their check removed. A full build with made-up settings passes; with mismatched settings it refuses after building. Not checked: a real `firebase deploy` running the step (no Firebase login here): the first publish after merging is the real test.
- Merge danger: two-way door. If the step were wrong, deploys (by hand and from GitHub) would stop with a message; nothing bad would be published.
- Notes: retro: a new computer has no `src/firebase.js`; the deploy now says so instead of publishing a broken site.

### 2026-12-07: Batch 4 step 2 ticket 2: Edit floor plan (move, resize, save)
- Done: admins get **Edit floor plan** under the floor plan. Select anything (tap or click; Tab works too), drag to move, drag a corner handle to resize (handles and tap targets 44 px), arrow keys nudge (Shift = 10), Escape lets go. **Undo** (and Ctrl+Z), **Cancel** (asks first if anything changed), **Save**. Only the admin sees changes until Save; walking into an aisle waits until they save or cancel. New module `src/editor.js`.
- The floor plan is **live**: every phone redraws within seconds of a save, no reload, walkways worked out again (moving Rack 4 away splits "G · H" into G and H). Open aisle views update their walkway tabs.
- **Someone else saved**: the editor says so as soon as it happens; Save then asks **Keep mine** / **Keep Lee K.'s**. Saving is a transaction from the revision editing started from, and the rules require the revision to go up by exactly one, so a save from an old copy is refused even by the database. **Go back to the version before the last save** loads the previous version (kept in `prev`) into the editor; Save makes it the plan again. ADR 0008 (saved whole: a deliberate exception to standard 7).
- Refused with a plain reason: a rack made wider than it is long (racks can't be turned), a plan missing a rack. Saving needs a connection: offline it says so and keeps the changes; if a save can't get through it says so, and after 15 s of trying Cancel works again.
- Review notes from ticket 1 done: turned racks refused; the aisle view's rack form mode renamed `"edit"` → `"rack"`.
- Evidence: unit 23/23, rules 20/20, browser 144/144 (twice in a row), 60 fps, format check. Every new check shown failing: unit (corner clamp, turned rack), rules (revision rule loosened, conflict check removed), browser (12 deliberate breaks: Edit floor plan shown to non-admins, Shift ignored, Cancel not restoring, turned-rack check off, 20 px handles, live redraw off, Undo not popping, aisle guard removed, conflict check removed, drag not moving, Escape, offline message, a failed save leaving "Saving…"). Screenshots of the editor on desktop and phone looked at.
- Fresh-context review: fixed a save that timed out but still went through (no time limit now; Firestore fails on its own), your own save briefly shown as "someone else saved", a misleading refusal message, tap targets under 44 px, arrow keys dead after pressing a bar button, a second finger losing an Undo step, the admin flag lost mid-edit (now says so). Added the missing checks it named (offline save, Escape).
- Not tested: real finger drags on a phone (the test drives a phone-sized screen with a mouse), dragging docks, labels and walls (same code as shelves and racks), the 15 s "Still trying to save" note (in tests Firestore gives up first), the live site.
- Merge danger: **two-way door, but rules and app go together** (`npx firebase deploy`, or merge to `main` once GitHub Actions works). Blast radius: the floor plan for every phone, only when an admin saves; Go back to the version before the last save undoes one bad save. An old saved plan whose `rev` isn't a whole number couldn't be saved over (not expected; the old rules already required one).
- Notes: glossary: Edit floor plan, Version before the last save. Coding standard 16 now also covers `src/editor.js` (`npm run format` includes it): **Alvaro, please check that edit** (your file). README updated. Retro: (1) breaking several things in one browser run hid some checks, because an early failure crashed the run before later checks; break one thing per run when proving checks. (2) A save with a time limit can still land after the limit: never race a write against a timer; say "still trying" instead.

### 2026-12-07: PR 2 merged, not published (GitHub Actions not starting)
- PR 2 (P4 account button, P5 not-authorized page) merged by Alvaro at 19:32 before GitHub could test it: Actions refused to start (see Blocked). Tested here only: unit 18/18, rules 17/17, browser 115/115. Not live yet.
- The Boss Additions commit came after the PR was merged, so it goes to `main` in a follow-up PR together with this log update.
- Offline/online shown to Alvaro with two phone screenshots from the local test run ("Offline · 1 waiting", then "Back online"); not checked on the live site (this session can't reach it).

### 2026-12-07: Boss Additions written up
- Six tickets, BA:1 to BA:6, in `docs/specs/boss-additions.md`, after all planned batches, ordered most impact for least work first. Five questions for Alvaro at the top (building size, the third metric, rack depth, floor spot size, whether tenant space counts as unavailable). No code changed.

### 2026-12-07: P5 "not authorized" page
- Done: anyone signed in with an account not on the allowed list is signed out and sent to `/not-authorized.html`: "You are not authorized to use this site. If there was some type of mistake, please contact ______." It shows which account was refused and has **Sign in with another account**. No Firebase and no warehouse data on that page. The contact is blank on purpose: `CONTACT:` note in `public/not-authorized.html` (README says how). Also covers someone **taken off the list while using the map** (the database refuses their reads; a normal sign-out doesn't count). Replaces the old "No access yet" card.
- Fixed along the way: the offline helper (`src/sw-template.js`) saved *every* page opened as the offline copy of the map, so visiting the new page would have made an offline phone open "not authorized" instead of the map. Now only the map itself is saved.
- Evidence: unit 18/18, rules 17/17, browser 115/115 (three runs in a row after one stray failure, below), format check. New checks shown failing: with the old offline helper (saved copy became the wrong page) and with no redirect when taken off the list. Screenshot looked at.
- Not explained: one run failed "phone: no errors in the console" on a 400 from the database emulator's commit (a write the emulator refused as malformed); it didn't repeat in the next 3 runs. Nothing in P5 writes there. If it comes back, log which write it was.
- Merge danger: two-way door. Someone not on the list now gets a separate page instead of the card; going back to `/` shows the sign-in screen.

### 2026-12-07: PR 1 merged; P4 who is signed in
- PR 1 (customer/job/PO, P1–P3, publishing from `main`) merged by Alvaro after GitHub's tests went green; secrets added. **First automatic publish worked** (run 47898555032): all four test jobs green, then "Deploy complete!": site files uploaded and released, `firestore.rules` released. No extra service-account role was needed.
- P4 done: an **account button** at the right of the header: initials circle plus name and email on a wide screen, name only below 1180 px wide, initials only on an upright phone (44 px tall). It opens a menu with the full email, **Switch account** (Google's account chooser straight from the tap; if the popup is blocked it signs out so the sign-in screen offers the chooser) and **Sign out**. The map restarts when a different account signs in. "Signed in as" in Data and account now includes the email.
- Evidence: unit 18/18, rules 17/17, browser 111/111, format check. New checks shown failing: with the phone rule turned off (name shown, menu off screen) and with Sign out doing nothing. Screenshots of the desktop header and the phone menu looked at. Not tested: Switch account's real Google popup (the test sign-in has no popup).
- Merge danger: two-way door; header only.

### 2026-12-07: P3 follow-up: screen-reader message race on GitHub
- GitHub's browser job failed "…and a screen reader hears it": its faster machine confirmed the waiting change within a moment of coming back online, so "1 change sent." replaced "You're back online." before anyone (or the check) could hear it. Now, when changes are sent while "Back online" still shows, both are said together ("You're back online. 1 change sent.").
- Evidence: browser 101/101 here; couldn't make this machine fail it (too slow to hit the race); the GitHub run on this commit is the proof.

### 2026-12-07: Publishing by itself from `main`
- Done: a **Publish to the live site** job in `.github/workflows/tests.yml`. Runs only on a push to `main`, only after all four test jobs pass; builds with `src/firebase.js` written from a secret and publishes the site and the database rules (`firebase deploy --only hosting,firestore:rules`). One publish at a time. Refuses to publish a build with no real apiKey. README: how to make the two secrets (a service account with only the four roles it needs), and how to roll back.
- Evidence: workflow reads correctly (Prettier and a YAML read); the apiKey guard checked both ways on local builds (blocks without settings, allows with a test key; the first version of the guard passed without settings because the app's own error message contains "AIza", fixed); the project name is read from the settings file. **Not checked: a real publish** (no secrets here); the first push to `main` after the secrets are added is the real test. Watch that run.
- Merge danger: **one-way-ish**: from now on, anything merged into `main` goes live within ~15 minutes when the tests pass, rules included. Coding standard 17 ("publish from `main` only") still holds; Alvaro may want to add "merging into `main` publishes".

### 2026-12-07: P3 online and offline shown clearly
- Done: the header pill now says **Offline** (amber) the moment the phone loses its connection, **Back online** (green) for 3 seconds when it returns, then "Sending 2…" while waiting changes go out, then hides. **Connecting…** shows only if the phone is online but hasn't reached the warehouse data for over 4 seconds (Wi-Fi with no internet). Screen readers hear "You're back online." and "1 change sent." (hidden live line `#netLive`; not a toast, so it doesn't cover the screen).
- The flaky "back online: the pill goes away" check: could not make it fail again in 8 runs before the change, 3 of them with the CPU kept busy. Most likely cause: the waiting count came only from list updates, which can arrive after the server has confirmed the change, and "offline" was also worked out from those lists. Now "offline" comes from the phone's own connection state, and the app also asks Firestore directly when everything sent has been confirmed (`waitForPendingWrites`). The check now prints the pill's text and the sync state if it ever fails again.
- Evidence: unit 18/18, rules 17/17, browser 101/101 five runs in a row, 60 fps, format check. The 4 new checks: 3 fail with the old pill code (Back online, both screen-reader lines); "Offline within a second" already passed before (the old code showed it in time too). Screenshot of Back online on a phone looked at.
- Not proven: "Connecting…" has no browser check (the test can't make Firestore unreachable while the browser stays online).
- Merge danger: two-way door; only what the pill says changes.
- Notes: one busy-CPU run failed "no errors in the console" on a Firestore connection probe to google.com (`cleardot.gif`) that the test machine can't reach. If it shows up on GitHub, add it to the test's list of expected offline noise.

### 2026-12-07: P2 customer names allowed in the rules we write by
- Done: `coding-standards.md` rule 2 rewritten (customer and jobsite names allowed; addresses, photos and personal details still never; test data uses made-up names). ADR 0002 amended, not rewritten. README had nothing about it; the glossary already matched.
- Evidence: documents only; no code changed.
- Merge danger: none.

### 2026-12-07: P1 edit item details; PO optional; unknown item
- Done: **Edit details** button in the item panel (rack view): customer, job, PO, item #, type, size, notes. Save sends only the fields you changed since opening the form (another phone's change to another field stays); Cancel changes nothing; the form isn't wiped by live updates; history gets "Details changed" with what changed (not counted as a move in the weekly chart). A bigger size is refused if it would overlap the next item or run past the end. Old items can be saved without a customer; "Not set" goes once one is filled in.
- PO optional in both new-item forms; saved empty, shown as "None".
- **Unknown item**: a checkbox in both new-item forms ("Unknown item: fill in later"); only the size is needed. Saved with `unknown: true`, drawn with "Unknown" and the attention mark, listed under Needs attention, found by searching "unknown". Filling in customer and job clears it.
- Rules: `unknown` must be true/false; job may be empty only on an unknown item.
- Fixed along the way: clearing the Notes box would have deleted the field and crashed search (found by a deliberate break; now a check).
- Not done: editing an item that is still waiting for a spot (no details panel for it yet); place it on a rack first.
- Evidence: unit 18/18, rules 17/17, browser 97/97, format check. Shown failing first: rules without the `unknown` bool check and with job always allowed empty; browser with the form re-drawn on live updates, with saving compared to the live item instead of the opened form (loses the other phone's note), and with unknown not counted as needing attention. Screenshots of the form and an unknown item looked at.
- Frame rate: **fails on this machine today for the build before P1 too** (80–94% of frames on time when walking into a rack and back; it passed here earlier today), so it's the test machine, not P1. Re-run on GitHub or another machine before merging.
- Merge danger: two-way door. Rules and app go out together (`npx firebase deploy`), or unknown items and empty jobs are refused.

### 2026-12-07: Priority fixes written up as tickets
- Alvaro asked for five things before Batch 4 continues; written as tickets P1–P5 in `docs/specs/priority-fixes.md`. Coding-standards rule 2 (customer names) is now ticket P2. No code changed.

### 2026-12-07: Add item form fixed; items get customer, job, PO and item number
- Alvaro confirmed: the admin flag works on the live site (Edit rack shows for him), so that blocker is gone.
- Fixed: the "Add item here" form ran off the right edge of its panel (inputs in a grid kept their natural width). Inputs now fill their column and shrink with it. Job names on the rack drawing are cut short with "…" instead of spilling past the item.
- Done: every item has **Customer** (the company), **Job** (the jobsite), **PO**, and an optional **Item #** (`customer`, `job`, `po`, `itemNo`). Customer, job and PO are required in both new-item forms (Add item here, and scanning a blank label); the box left empty is pointed out. Job is now any text, no longer digits only, and no longer saved with "Job " in front. On screen items are named "Customer · Job"; details show all four; search, CSV export (new Customer and Item # columns) and item labels (customer on the top line) use them; the pick list takes jobs by name or number, separated by commas.
- Rules: `customer` (1–80) and `itemNo` (0–40) checked when present; not required, because older items have neither. There is no way to edit an item's customer yet.
- Evidence: unit 18/18, rules 17/17, browser 86/86 (twice in a row), 60 fps, format check. New checks shown failing first: rules without the change (and with only the customer check removed); the form-fits browser check with the old CSS (12 parts spilled). Screenshot of the form and a placed item looked at.
- Merge danger: two-way door. Rules must be deployed with the app (`npx firebase deploy` does both), or saving an item with a customer is refused.
- Notes: one run of 4 failed "back online: the pill goes away" (offline section, untouched); passed on the next three. Watch it.

### 2026-12-07: Batch 4 step 2 planned; ticket 1: admins, walkways from the floor plan
- Grilled with Alvaro: admins only edit (the floor plan and rack sizes); drawing size separate from real rack length; docks move, resize and add (never deleted or renumbered); edit mode with Save, Undo and a "someone else saved" choice; walkways worked out from the plan. Spec and 3 tickets in `docs/specs/batch4-step2-editor.md`.
- Done (ticket 1): admins (`admin: true` in the allowed-list entry; rules guard `meta/racks` and `meta/layout`; Edit rack shown to admins only), ADR 0007. Walkways worked out from where racks stand; aisle names only in the rack setup; old box functions removed from `src/layout.js`. Step-1 leftovers done: size check uses every rack, screen-reader label from data, browser tests take letters from the setup. Glossary: Admin, Walkway, Rack setup.
- Evidence: unit 18/18, rules 17/17, browser 81/81, 60 fps, format check; each new check shown failing first (rules before `admin()`; browser checks with Edit rack always shown, never shown, and the Rack-2-only size check; walkway tests on the old one-pass pairing and on the reviewed code). Fresh-context review: fixed touching racks making a walkway (negative width), racks not in the setup not blocking, a rack with no aisle crashing, ADR 0006 half amended; other notes went into the spec.
- Merge danger: **one-way-ish for people**: after deploy, only admins can change rack sizes, so Alvaro must set his admin flag first (see Now). Rules change is easy to roll back. Walkways for GK unchanged (pinned by a test).
- Notes: retro: twice I wrote walkway test expectations by hand that were wrong (the code was right); for geometry tests, sketch the plan's numbers in the test comment first.

### 2026-12-06: Batch 4 step 1: racks are data (no visible change)
- Done: `src/racks.js` holds the rack setup (racks, lengths, levels, aisle letters, walkways); `src/app.js` builds its tables from it instead of writing them by hand; the label-code reader takes its aisle letters from the setup. ADR 0006. Glossary: Rack setup.
- Plan agreed with Alvaro: step 1 racks as data → step 2 editor (option A scope plus rack sizes) → step 3 add/remove racks (admin only) → multiple warehouses only when a buyer is real (selling is a someday idea).
- Evidence: unit 21/21 incl. a test that the setup rebuilds the old tables exactly (fails when two aisle letters are swapped); browser 78/78 twice; rules 14/14; 60 fps; screenshots of old and new builds identical on desktop, phone and sideways except 12 pixels of a clock time. Fresh-context review: no behavior change found; its notes applied (patterns built once, glossary) or listed for step 2.
- Merge danger: two-way door; the scanning code reader changed shape (same patterns, proven by tests).

### 2026-12-06: T2 merged into `main`; T3 skipped; flaky browser check fixed
- Done: T2 merged into `main`. T3 ("publishing can't skip the build") skipped by Alvaro: run `npm run build` before `npx firebase deploy` by hand.
- Fixed: `main`'s first GitHub run failed in the browser job (clicking the map right after printing labels). Cause: printing hides the app until the browser says printing is done; the test's fake printer never said so, leaving only the app's 1.5 s backup timer. The fake printer now behaves like a real one, and a new check makes sure the map is back right after printing.
- Evidence: the new check failed with the old fake printer (reproduced) and passes with the new one; browser 78/78.
- Merge danger: two-way door; test-only change.
- Notes: retro: fakes in tests must send the same events the real thing sends.

### 2026-12-06: T2 tests run on every push
- Done: `.github/workflows/tests.yml` runs four jobs on every push and pull request: quick checks (format, unit, production build), database rules, browser, frame rate. Browser screenshots are attached when that job fails. Playwright pinned in `package.json` (1.63.0). README updated.
- Evidence: run 47680145376 all four jobs green; a throwaway branch with the delete rule loosened turned the rules job red (run 47680546890); browser tests 77/77 locally on the pinned Playwright.
- Merge danger: two-way door; nothing users see.
- Notes: retro: the first workflow run failed before starting because GitHub couldn't read the file (`${{ }}` inside one-line `{ }` maps). Fixed, and `npm run format:check` now reads the workflow files with Prettier, which rejects the old file at the same line (checked). Security advisories looked into: none reach the live site (survey spot 8).

### 2026-12-06: T1 finished: `src/app.js` reformatted; two flaky checks fixed
- Done: Prettier added as a dev tool (`.prettierrc.json`, `npm run format`, `npm run format:check`); `src/app.js` reformatted from 1,045 dense lines to 4,153 readable ones. Everything merged into `main`.
- Fixed two checks that failed by chance in the full run: (1) the browser test checked "printed once" the instant the label counter changed, but the page prints a moment later, so it now waits for both; (2) the frame-rate test reruns a device (up to 3 runs, frames combined) when a step misses, so a one-off stall on a busy machine averages out while jank in every run still fails.
- Evidence: minified `src/app.js` byte-identical before and after (a one-number change makes it differ); built site byte-identical (11 files); unit 18/18, rules 14/14, browser 77/77 (3 runs before the fix + 1 after), 60 fps (passed with combined runs; `--prove` still fails 18 steps); `format:check` catches a badly formatted line.
- Merge danger: two-way door. Built site unchanged, so nothing users see changes.
- Notes: retro: "the page did X" checks must wait for X, not for a database change that comes before it. The 33 lines still over 300 characters are long HTML strings; they go away as Batch 4 and the survey's spot 5 split `src/app.js` into modules.

### 2026-12-06: T1 one source for the app code (most of it)
- Done: ADR 0005 accepted: `index.html`, `src/style.css`, `src/app.js` are edited directly. The generator script and final prototype saved to `design/archive/`; the script now stops with a message instead of overwriting work. README points at the right files and at this log.
- Not done: reformatting `src/app.js` into readable lines. Installing the formatter was blocked by the session's permission check; waiting on Alvaro.
- Evidence: archived script exits with the "Archived" message (exit 1); `git diff` shows no change to any app file.
- Merge danger: two-way door, documents and archive only; nothing users see.
- Notes: retro: the generator living outside the repo is the kind of thing a check can catch; T2's CI makes the repo the only place a build can come from.

### 2026-12-06: Starting point
- **Built (live at warehousepackagetracking.web.app, deployed by Alvaro today):**
  - Overview with the floor plan, fill per level, counts and recent moves; walk into any aisle to see a rack side drawn to scale.
  - Items (pallet, crate, box, un-palletized, stock) with job, PO, size; search; ship and undo; history per item.
  - Labels and scanning: rack, dock, item and blank item labels on Avery sheets; move = scan item label, then rack label; camera or typed code; step-by-step scanning guide.
  - Pick list, rack-side counts, Export to Excel (CSV), 60-day delete of shipped items.
  - Shared live between phones (Firestore), works without signal, installable, "new version is ready" prompt.
  - Allowed list (Google sign-in), database rules checking every item field.
  - Bring over boxes from the old map (one-time button).
- **Half-done:** the floor-plan editor from the old map is not in the new app yet (`src/layout.js` is the old editor's data module; the saved floor plan is still used).
- **Not yet checked on the live site:** sign-in and camera on a real phone, a Google account not on the allowed list sees "No access yet", installing, bringing over old boxes.
- **Known problems** (ranked in `docs/architecture-survey.md`):
  1. `src/app.js` is generated by a script and prototype that exist only in Claude's temporary workspace, not in the repo.
  2. Tests exist but nothing runs them automatically; Playwright isn't in `package.json`.
  3. Publishing depends on remembering `npm run build` first (missed once today, which published a site with no Firebase key).
  4. `src/app.js` is one 1,045-line file with long one-line functions; most features share its global state.
  5. One idea, four names: an item that isn't on a rack is status `new` in the database, `NEWBIES` in code, "needs a spot" on screen and "a label linked by mistake" in the rules comment and README. Any coworker can delete those, including real stock brought over from the old map.
- **Evidence:** unit 18/18, database rules 14/14, browser 77/77, frame rate 60 fps on desktop and phone (`npm run test:fps`). Last full run 2026-12-06.
- **Merge danger:** none (documents only).
- **Notes:** glossary, coding standards draft and ADRs 0001–0005 written today.

### 2026-12-06: 60 fps check and settings messages
- Done: aisle view fades in instead of stretching (stretching missed frames on big screens); `tests/fps.mjs` added; the sign-in card now explains missing or wrong Firebase settings.
- Evidence: fps 98–100% of refreshes on desktop and phone; `--prove` mode fails 25 of 26 steps; browser 77/77.
- Merge danger: two-way door, all users see the new animation.
- Notes: the frame meter and the cache-header mutation check were both wrong at first and fixed (each now has a check that proves it can fail).

### 2026-12-05: Batch 3
- Done: prototype moved into the real app on Firestore: live updates, offline use and install, windowed rack drawing.
- Evidence: see commit 3caf893.
- Merge danger: one-way door (new database layout and rules); old `boxes` left untouched and read-only.
