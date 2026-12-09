# Selling to other warehouses

Asked for by Alvaro on 2026-12-09, while grilling BA:5. **For later: not planned into a batch yet.** Written down so today's choices don't block it. Nothing here is decided beyond what's marked.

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
