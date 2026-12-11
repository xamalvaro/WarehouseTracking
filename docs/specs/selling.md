# Selling to other warehouses

Asked for by Alvaro on 2026-12-09, while grilling BA:5. **Ticketed 2026-12-11 (SU:1 to SU:6 below); SU:1 first.** Written down so today's choices don't block it. Nothing here is decided beyond what's marked.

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

Order: SU:1 first (useful to GK today as well), then SU:2 to SU:6. SU:2 to SU:6 are **not grilled yet**: grill them one at a time when picked up. Each is one session.

- [x] **SU:1 Import items from a CSV file.** Built 2026-12-11 (not merged yet). Grilled 2026-12-11 (four questions, each answered by Alvaro):
  - **CSV only** (Excel: File › Save As › CSV). Reading an .xlsx directly may come later.
  - **Admins only**: Import items is in Data and account, shown to admins.
  - **Everything goes to Needs a spot**; people put each item away with Find a spot or by scanning. No Where column.
  - **Labels printed after the import**: each imported item gets a new item label number (reserved from the database, so the import needs a connection); "Print their labels" opens Print labels on the new choice **Labels for the last import**.
  - Defaults chosen by Claude (say if any is wrong): columns are found by their heading, in any order, case and spacing ignored: **Customer, Job, PO, Item #, Type, Length, Width, Height, Weight, Notes**; the Excel export's own headings ("Length (in)", "Weight (lbs)") are read too, so an exported file saved as CSV comes back in; other columns are listed as "not read". Customer, Job, Type, Length, Width and Height are required, like Add item; sizes are rounded to whole inches (1 to 200), weight to whole pounds (1 to 10,000, or empty). Commas, semicolons or tabs between values; quotes as Excel writes them. At most 1,000 rows per file. A row that can't be imported is listed with its line number and why, never fixed silently; the rest can still be imported. A row whose customer, job, PO and item # match an item already on the map (one not shipped) is **skipped by default** as "may already be on the map" (a box to add them anyway), so a file imported twice doesn't double up. A **template CSV** to download shows the columns.
  - Shows a check of the file before anything is saved (**Import 240 items**, refused rows, skipped rows); Cancel saves nothing.
  - Module: `src/importcsv.js` (no page, no Firebase: reading the file and checking each row, unit-tested); `reserveItems` in `src/sync.js`; the screen in `src/app.js`.
- [ ] **SU:2 One copy per customer.** The same code published to a separate Firebase project for each warehouse (suggested shape 1); a parameterised publish workflow; the company name typed at setup instead of GK's in the header, labels and the "not authorized" page. ADR when decided.
- [ ] **SU:3 Set up your warehouse (first run).** A brand-new copy with no floor plan opens a setup screen instead of GK's plan (nothing of GK's built in): company name, the walls' real length and width, then **Measured or Sketch** (measured: every shape needs its real size; sketch: shapes dragged, sq ft shown as "about"). Ends on the overview with the Space card filled in.
- [ ] **SU:4 Guided tour (tutorial).** A step-by-step walk-through for the first admin that can be skipped and opened again later from Data and account: add racks (length, depth, levels, aisle letters), shelves, floor storage, tenant areas, zones and docks in Edit floor plan; import items (SU:1); print rack, shelf, floor storage and dock labels; print the imported items' labels; scan a first move. Built on the existing step-by-step guide (the print guide, `data-guide`). Each step shows done or not done from the real data (racks added, labels printed...).
- [ ] **SU:5 First admin and the allowed list on screen.** Whoever sets the copy up becomes its first admin; admins add and remove people and admins on screen (today in the Firebase console). One-way door: database rules for the allowed list (emulator tests for strangers, standard 8).
- [ ] **SU:6 Setup checklist.** A card on the overview until setup is done: building size, every rack's depth, every shape measured (measured plan), shelves' levels checked, labels printed, items imported and put away, people added. Each line opens where it is done. Reuses what the go-live checklist (`docs/go-live-checklist.md`) asks of GK.
- Later, not ticketed: sign-up and billing, a customer's own domain, moving a customer's data out, terms and privacy policy (suggested shape 5); reading .xlsx directly; a Where column in the import.
