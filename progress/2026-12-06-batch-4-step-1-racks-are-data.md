# 2026-12-06: Batch 4 step 1: racks are data (no visible change)

- Done: `src/racks.js` holds the rack setup (racks, lengths, levels, aisle letters, walkways); `src/app.js` builds its tables from it instead of writing them by hand; the label-code reader takes its aisle letters from the setup. ADR 0006. Glossary: Rack setup.
- Plan agreed with Alvaro: step 1 racks as data → step 2 editor (option A scope plus rack sizes) → step 3 add/remove racks (admin only) → multiple warehouses only when a buyer is real (selling is a someday idea).
- Evidence: unit 21/21 incl. a test that the setup rebuilds the old tables exactly (fails when two aisle letters are swapped); browser 78/78 twice; rules 14/14; 60 fps; screenshots of old and new builds identical on desktop, phone and sideways except 12 pixels of a clock time. Fresh-context review: no behavior change found; its notes applied (patterns built once, glossary) or listed for step 2.
- Merge danger: two-way door; the scanning code reader changed shape (same patterns, proven by tests).
