# Priority fixes (before Batch 4 continues)

Asked for by Alvaro on 2026-12-07, to be done **before** Batch 4 step 2 tickets 2 and 3. Each ticket is its own branch-sized piece of work: tests first (coding standard 13), then the change, then the progress log.

Order: P1 → P2 → P3 → P4 → P5. P2 is documents only and can go any time. P1 is the biggest; the others are small and don't depend on it.

## Tickets

- [x] **P1. Edit an item's details; PO optional; "unknown item".** (Done 2026-12-07. Edit details is in the rack view's item panel; an item still waiting for a spot is edited once it is on a rack.)
  - **Edit details:** the item details panel gets an **Edit details** button. It opens a form with Customer, Job, PO, Item #, Type, Length, Width, Height and Notes, filled in with what's saved. **Save** sends only the fields that changed (standard 7); **Cancel** leaves it alone. The change goes into the item's history ("Details changed by Sam R."). Anyone on the allowed list can edit (not admins only), unless Alvaro says otherwise.
  - **PO optional:** PO is no longer required in Add item here or when linking a blank label. Left empty, it saves as empty and shows "None" on screen (no more saving the word "None"). Customer and Job stay required, except for an unknown item.
  - **Unknown item:** both new-item forms get a **"Don't know yet"** choice (a checkbox: "Unknown item: fill in later"). Ticked, nothing is required except the size (sizes keep their defaults). It saves with `unknown: true`, shows on screen as "Unknown item" with the attention flag colour, appears under the overview's "Needs attention" list, and can be found by searching "unknown". Saving the details with customer and job filled in clears `unknown`.
  - **Old items** (no customer, from before 2026-12-07) are edited the same way; "Not set" goes away once a customer is saved.
  - Database: `unknown` (bool, optional) added to `FIELDS`, `validItem` and the emulator tests (standard 5). Rules keep `customer` optional; `job` may be empty only when `unknown == true`.
  - Checks: unit (toDoc keeps `unknown`); rules (job empty refused unless unknown; `unknown` must be a bool); browser: edit an item's customer and PO and see it on the other phone; add an unknown item, find it under Needs attention, fill it in, see the flag go; Cancel changes nothing; editing on two phones at once keeps both changes when they're different fields.
  - Glossary: **Unknown item**; PO line back to "Optional".

- [x] **P2. Coding standards allow customer names.** (Done 2026-12-07; README had nothing to change.)
  - Rewrite `coding-standards.md` rule 2: customer and jobsite names *are* stored and shown on the map (it's how items are found). Still never: addresses, photos or people's personal details; test data and screenshots use made-up companies and jobsites ("Test Builders", "Ridgeview Elementary") and `@example.com` people.
  - Check `README.md`, ADR 0002 (privacy) and `GLOSSARY.md` for the same old wording and bring them in line. ADR 0002 gets an "Amended 2026-12-…" note rather than a rewrite.
  - Alvaro reads the new wording before it's merged (it's his file).

- [x] **P3. Online and offline shown clearly.** (Done 2026-12-07; the flaky check couldn't be made to fail again, see the progress log.)
  - Today the pill in the header shows only while offline or sending, and a browser check ("back online: the pill goes away") fails about 1 run in 4.
  - Change: going offline shows **"Offline"** (amber) right away, from the browser's offline event as well as the database's. Coming back shows **"Back online"** (green) for about 3 seconds, then "Sending 2…" if changes are waiting, then hides. A short toast says the same for screen readers ("You're back online. 2 changes sent.").
  - Find out first why the flaky check fails (the pill waiting on the database to report no pending writes?) and write the fix as a test that fails before it (standard 13).
  - Checks: browser: go offline → Offline shows within 1 s; make a move; go online → Back online shows, then the pill hides and the move is on the other phone. Run the whole browser suite 5 times in a row with no failures.

- [x] **P4. Show who is signed in.** (Done 2026-12-07.)
  - Today "Signed in as …" is only in the Data and account section at the bottom of the page.
  - Change: the header shows the signed-in account: a small button with the person's first name and initial (e.g. "Sam R."), and the full email on desktop. Tapping it opens a small menu: the full email, "Sign out", "Switch account". On a phone held upright it shows initials only so it fits next to Scan (tap targets 44 px, standard 10).
  - Checks: browser: the email shown is the one signed in, on desktop, phone and sideways; Sign out from the menu goes back to the sign-in screen; nothing in the header overlaps (screenshots at the three sizes).

- [x] **P5. "Not authorized" page.** (Done 2026-12-07; served at `/not-authorized.html`. Also covers someone taken off the list while using the map.)
  - Today a Google account not on the allowed list sees the "No access yet" card on the sign-in screen.
  - Change: send them to a separate page, `not-authorized.html` (served as `/not-authorized`), that says: "You are not authorized to use this site. If there was a mistake, please contact ______." The contact is left **blank on purpose**: one place in the page (a clearly marked spot in the HTML, mentioned in the README) to fill in later once Alvaro decides who it is. The page shows which account was refused, and has **Sign out and try another account**. It loads no warehouse data.
  - The person is signed out of the map before the page shows, so going back doesn't show anything. Offline with a phone that never opened the map keeps its "No connection" message (that isn't a refusal).
  - Checks: browser: a signed-in account not on the list lands on the page and sees its email; the page has the blank contact spot; Sign out and try another returns to the sign-in screen; an allowed account never sees the page. Emulator rules unchanged.

## Added 2026-12-08 (before the next batch)

Asked for by Alvaro on 2026-12-08: fix **before the next batch starts**; the Boss Additions batch (BA:4 to BA:6) can be finished first. **Moved up 2026-12-09 (Alvaro):** P6 comes next, before BA:5, BA:5b and BA:6.

- [x] **P6. Items past the end of a shortened rack can't be reached on the rack.** Built 2026-12-10. Grilled with Alvaro (three questions, each the recommended choice): (1) a **past-the-end stretch**: the aisle view grows past the end post onto a dashed "Past the end of the rack" stretch of floor, only while something is past the end of that side, where items are drawn at their place with the attention mark and can be tapped, opened and moved (never moved onto it); the strip above the rack includes it; (2) **Save rack warns once** when a shorter length would leave items past the new end, naming them, with **Shorten anyway** and **Keep the old length** (Edit rack and Edit floor plan); (3) the overview's attention dot is drawn **at the rack's end**, not off it, and stays a mark (no tap of its own); the Needs attention list already opens the item, and now lands on it. Where words say "past the end of the rack".
  - What happens: items are on a rack; an admin makes the rack's length shorter (Edit rack, or the rack form in Edit floor plan). Items now beyond the new end are flagged "Runs past the end of the rack" (needs attention: correct), but in the aisle view they **can't be seen or tapped**, so they can't be opened or moved from the rack.
  - Where to look first: the aisle view's drawing (`elevSvg` in `src/app.js`) draws the rack and its width from the rack's length, so an item whose `at` is past the end is drawn outside the picture (or clipped); its tap target goes with it. The overview already marks them (`p-attn`).
  - To settle in the grilling: (1) how they show: drawn past the end on a dashed "past the end" stretch of floor beside the rack, still tappable, with the needs-attention mark; (2) whether shortening a rack should first warn "3 items would run past the new end: move them first, or shorten anyway" (and list them); (3) whether the overview's attention mark, or the needs-attention list, opens the item straight away.
  - Checks: browser (bug fix: shown failing first, standard 13): put an item near the end of a rack, shorten the rack, walk into the aisle: the item is seen, tapped, opened and moved to a free place, after which it no longer needs attention; on a phone too. Unit if the layout of items past the end is worked out in a pure function.

