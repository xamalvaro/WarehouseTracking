# Go-live checklist

Things Alvaro does once, just before real items go into the map. Tick each one off.

- [x] **Clear the test items.** Done by Alvaro on 2026-12-08: `items` and the old map's `boxes` deleted in the Firebase console (`meta/migrated` too). Firebase console → Firestore → `items`: delete every document (all test data). After T4 the rules only accept `needsSpot`, so a test item saved as `new` can't be edited or deleted from the app. The old map's `boxes` stay as they are (they aren't brought over: ADR 0009).
- [x] **Reset the counts and pick list.** Done 2026-12-08. Delete `meta/counts` and `meta/picklist` if they hold test data.
- [ ] **Choose the contact name** on the "not authorized" page (`CONTACT:` in `public/not-authorized.html`; README says how).
- [ ] **Check the allowed list.** Only real people in `allowed`, and `admin: true` only on those who should edit the floor plan and racks.
- [ ] **Check the floor plan** matches the building (Edit floor plan).
