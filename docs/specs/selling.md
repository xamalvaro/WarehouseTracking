# Selling to other warehouses

Asked for by Alvaro on 2026-12-09, while grilling BA:5. **Ticketed and grilled 2026-12-11 (SU:1 to SU:5 below).** The suggested shape below is the first sketch; the tickets hold what was decided.

## The idea
Another warehouse, not ours, uses the same app. When it first sets up, it chooses to **measure** its warehouse (a **measured floor plan**, BA:5a, ADR 0012): then everything it adds to the floor plan, the warehouse walls included, needs its real size, so the app can give exact used and unused space. Or it chooses a **sketch floor plan** (shapes dragged to look right, square feet shown as "about").

## What the app is today (why this is a project, not a setting)
- Built for one company: one Firebase project, one database, one allowed list, one set of admins.
- GK's building is the built-in floor plan (`DEFAULT_LAYOUT`), with its racks (`DEFAULT_RACK_SETUP`), tenant areas and docks.
- Words, help text, labels and the "not authorized" page are written for GK.

## Suggested shape (to grill when it's picked up)
1. **One copy per customer**: the same code published to a separate Firebase project for each warehouse, so no warehouse can ever see another's data and no multi-company code is needed. Publishing stays deterministic (CI), one workflow per customer or one parameterised workflow. (ADR when decided.)
2. **"Set up your warehouse"**: a brand-new copy opens to a setup screen instead of GK's plan: the walls' real length and width; Measured or Sketch; then add racks (length, depth, levels, aisle letters), tenant areas, zones, floor storage, shelves and docks one at a time, each asking for its size in a measured plan. Ends on the overview with the Space card filled in.
3. **Nothing of GK's built in**: an empty starting plan; the company name typed at setup and shown in the header, labels and the "not authorized" page.
4. **First admin**: whoever sets the copy up becomes its first admin and adds the allowed list on screen (today it's done in the Firebase console).
5. **Later questions**: sign-up and billing; support and updates (every copy gets each new version); a customer's own domain; moving a customer's data out if they leave; terms and privacy policy (their customers' and jobsites' names are stored: coding standard 2).

## Already done toward it
- BA:5a's **measured floor plan** is the heart of step 2: Add asks for the size, sizes are typed and never dragged, nothing unmeasured is counted silently.

## Tickets: first setup for a new warehouse (asked for by Alvaro, 2026-12-11)
Alvaro: "an initial setup as if it were for a different warehouse I am selling to: a tutorial to walk you through, a choice between measured and unmeasured map, a way to import their items over to the map, and anything else they need for an initial setup. But first, a way to import items from an Excel or CSV sheet."

Order (Alvaro, 2026-12-11): SU:1, then **SU:2 copy and look, SU:5 people and sign-in, SU:3 setup screen, SU:4 setup checklist**: a real second copy exists early, so everything after it is tried on that copy, not on GK's. Each is about one session. SU:2 to SU:5 grilled 2026-12-11 (below); SU:6 merged into SU:4.

- [x] **SU:1 Import items from a CSV file.** Built 2026-12-11 (not merged yet). Grilled 2026-12-11 (four questions, each answered by Alvaro):
  - **CSV only** (Excel: File › Save As › CSV). Reading an .xlsx directly may come later.
  - **Admins only**: Import items is in Data and account, shown to admins.
  - **Everything goes to Needs a spot**; people put each item away with Find a spot or by scanning. No Where column.
  - **Labels printed after the import**: each imported item gets a new item label number (reserved from the database, so the import needs a connection); "Print their labels" opens Print labels on the new choice **Labels for the last import**.
  - Defaults chosen by Claude (say if any is wrong): columns are found by their heading, in any order, case and spacing ignored: **Customer, Job, PO, Item #, Type, Length, Width, Height, Weight, Notes**; the Excel export's own headings ("Length (in)", "Weight (lbs)") are read too, so an exported file saved as CSV comes back in; other columns are listed as "not read". Customer, Job, Type, Length, Width and Height are required, like Add item; sizes are rounded to whole inches (1 to 200), weight to whole pounds (1 to 10,000, or empty). Commas, semicolons or tabs between values; quotes as Excel writes them. At most 1,000 rows per file. A row that can't be imported is listed with its line number and why, never fixed silently; the rest can still be imported. A row whose customer, job, PO and item # match an item already on the map (one not shipped) is **skipped by default** as "may already be on the map" (a box to add them anyway), so a file imported twice doesn't double up. A **template CSV** to download shows the columns.
  - Shows a check of the file before anything is saved (**Import 240 items**, refused rows, skipped rows); Cancel saves nothing.
  - Module: `src/importcsv.js` (no page, no Firebase: reading the file and checking each row, unit-tested); `reserveItems` in `src/sync.js`; the screen in `src/app.js`.
- [ ] **SU:2 One copy per customer; company name, logo and themes.** (ADR 0015)
  - Each customer warehouse gets **its own copy**: its own website and database (a separate Firebase project), published from the same code. No warehouse can see another's data; no "which company" in the app's data or rules.
  - **Alvaro creates each copy** by hand with a written guide (`docs/new-customer.md`, about 20 minutes: Firebase project, web settings, the first admin's email, its site address), then adds it to one list in GitHub; every merge into `main` publishes to every copy on that list once the tests pass. No sign-up page or billing yet.
  - A copy setting says whether it has **GK's built-in plan** (GK's copy only) or starts with no plan (every other copy, which then opens SU:3's setup screen).
  - **Company name and logo** in the header (and the browser tab title; the name also on the "not authorized" page), set at setup and changed later by an admin. The logo is a small picture uploaded by an admin, shown at the top only.
  - **Themes**: a few ready-made looks (today's dark look, a light look for bright floors, and two or three accent colours), each checked for contrast and 44 px like today's. An **admin sets the company theme**; **anyone may switch their own phone** to another in Data and account.
  - To grill when picked up: where the logo is stored (Firebase Storage or a small picture saved in the database), its size limit.
- [ ] **SU:5 People on screen; email and password sign-in.**
  - **Admins add people on screen** (Data and account): a worker's email, Admin ticked or not; remove people and admins; **never the last admin**. Alvaro only types each copy's first admin when creating it. Database rules for the allowed list, with emulator tests that a stranger, a signed-out visitor and a non-admin can't change it (standard 8). One-way door.
  - Sign in with **Google**, or with **email and password**: an added worker chooses **Create a password** on first visit, confirms their email from the message Firebase sends (the verified-email rule stays), then signs in; **Forgot password?** resets it. Admins never set or see a password. Works on shared warehouse phones.
  - **Strangers**: anyone can create a sign-in account, but the allowed list stays the lock: the database refuses everything to an email not on it, and they land on "not authorized". Sign-up isn't blocked (that needs a paid Firebase plan and server code, for no extra protection). Deleting strangers' empty accounts would need a scheduled job: later, if ever.
- [ ] **SU:3 Set up your warehouse (first run).**
  - A copy with no floor plan opens a setup screen for its first admin: company name, logo, theme; the walls' real length and width; **Start with an empty plan** (only the walls) or **Start from a sample warehouse** (a made-up one: Rack 1 to 4, Dock 1 and 2, Floor A, an Office zone; no tenant areas, nothing of GK's); then **Sketch or Measured**.
  - **Sketch map: no square feet of the building, tenant areas or floor space anywhere** (no "about" numbers), to avoid confusion; the Space card shows **Rack space and Shelf space** (from each rack's typed length, depth and levels, exact either way) and one line: "Measure your map to see floor and building square feet." This changes GK's copy too only if its plan is a sketch (it is measured since PR 28).
  - **Sketch to measured** any time, as today, after a warning: "This redraws your map from the sizes you type. Each shape is marked check this until its size is typed. Continue?" Measured back to sketch isn't offered.
- [ ] **SU:4 Setup checklist (the tutorial).** (SU:6 merged in.)
  - A card on the overview for admins, in order: draw racks and shelves (or check the sample's), each rack's depth, measure every shape (measured map), shelves' levels checked, add people, import items (SU:1), print rack, shelf, floor storage and dock labels, print the items' labels, put the items away, a first scan.
  - Each step has **Show me**: opens the right screen and points at the button to press. A step **ticks itself** when the data shows it done (racks added, depths typed, labels printed…), not when clicked. Can be left and picked up later; hidden once every step is done (and reopened from Data and account).
- Later, not ticketed: sign-up and billing, a customer's own domain, moving a customer's data out, terms and privacy policy (suggested shape 5); reading .xlsx directly; a Where column in the import.
