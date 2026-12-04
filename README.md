# Warehouse map

Plain JavaScript and SVG, built with Vite, hosted on Firebase (Firestore, Google sign-in, Hosting).

## One-time setup
1. Create a Firebase project at console.firebase.google.com.
2. Build > Authentication > Get started > turn on the Google provider.
3. Build > Firestore Database > Create database (production mode).
4. Project settings > Your apps > add a Web app. Copy its config into `src/firebase.js`.
5. In Firestore, create a collection `allowed`. Add one document per coworker, using their Google email address as the document ID (the fields can be empty). Only these people can open the map.
6. Install tools: `npm install` and `npm install -g firebase-tools`, then `firebase login` and `firebase use --add`.

## Run and deploy
- Try it locally: `npm run dev`
- Publish: `npm run build`, then `firebase deploy`

## Changing the floor plan (racks, shelves, areas)
You don't need code changes when the warehouse changes. Press **Edit layout** above the map.
- Click anything to select it and drag it to move it. Drag the yellow square to resize it. Arrow keys nudge the selected item (hold Shift for 10 at a time).
- **Add** puts a new rack, shelf, stage zone, area (tenant or zone), loading zone or label in the middle of the map.
- The side panel edits the selected item: name, aisle names on each side of a rack, area color, exact position and size, Turn 90°, Duplicate and Delete.
- Boxes on racks, shelves and stage zones move with them. A rack or shelf that still holds boxes can't be deleted until they are moved.
- Nothing changes for anyone else until you press **Save layout**. If someone else saved first, you choose whose version to keep.
- **Undo** steps back while editing. After saving, "Load the layout from before the last save" brings the previous version back; "Load the original map" goes back to the built-in one.
- Best done on a computer or tablet; it works on a phone but the map is small.

The layout is one document, `meta/layout`, in Firestore. Until someone saves, the app shows the built-in layout from `src/layout.js`.

## Updating an existing install
Replace these files in your project with the ones in the update: `index.html`, `firestore.rules`, `firebase.json`, `package.json`, `src/main.js`, `src/style.css`, `src/data.js`, `src/retention.js`, `tests/emulator.test.js`, and add the new `src/csv.js` and `tests/unit.test.js`. **Delete `src/photos.js`.** **Do not replace `src/firebase.js`** (it holds your own project settings).

Then run `npm run build` and `firebase deploy`. That publishes the site and the new `firestore.rules`.

**Delete the old photos** (after deploying): Firebase console > Firestore Database > Data > the `photos` collection > the three dots > Delete collection. The new version no longer reads or writes photos, so nothing breaks if you do this later. Boxes keep an unused `photoIds` field, which is harmless.

## What changed in this version
- **Photos are removed** (privacy). No photo buttons, no photo storage, no photo rules.
- **Box types.** The shape on the map now has a meaning, shown in the form, the box details, search and the map legend: Square = Pallet, Circle = Un-palletized, Triangle = Needs attention, Tall box = Oversize, Hexagon = Box, Diamond = Stock items. New boxes start as Square (Pallet).
- **Export to Excel (CSV)** button: downloads every box currently in the warehouse (not shipped ones) as `warehouse-YYYY-MM-DD.csv`, with job, PO, destination city, position, type, notes, added date, last moved by, last moved, and the inventory-log link. Text that starts with `=`, `+`, `-` or `@` gets a leading apostrophe so Excel cannot run it as a formula. The file contains the same data as the map, so treat it as a copy that does not follow the 60-day delete.
- **60-day cleanup**: a shipped box is deleted 60 days after the shipped date. Boxes still in the warehouse are never deleted. It runs when someone opens the app, at most about once a day.
- Faster load: the map loads only boxes in the warehouse. Shipped boxes load when you tick "Show shipped", use the month filter, or open the Shipped report.
- Job, PO and Location (city) fields, all searchable. Month filter (added or shipped in a month). Shipped report with "Print or save as PDF".

## Storage limits (Firestore free plan)
Free: 1 GiB stored, 50,000 reads and 20,000 writes per day. Boxes are small text records, so a warehouse with hundreds of boxes uses a tiny fraction of that. Watch **Firestore > Usage** in the Firebase console now and then. Firestore is not backed up unless you turn on Firestore backups, which needs the paid Blaze plan.

## Testing against the Firebase emulators
The emulators are a pretend Firebase that runs on your computer. The test uses the real `src/data.js` and the real `firestore.rules`, with three pretend people: one on the allowed list, one signed in but not on it, and one signed out. It never touches your live project (the project name starts with `demo-`).

One-time setup:
1. Install Java 21 or newer (Windows: `winget install EclipseAdoptium.Temurin.21.JDK`, then close and reopen PowerShell). Check with `java -version`.
2. In the project folder: `npm install` and `npm install --save-dev firebase-tools`.

Run the tests: `npm run test:rules` (emulator tests). `npm run test:unit` runs the quick checks. Every line should say `ok`. A failing line names the rule that is wrong.

To click around the app against the emulators instead of your live data, run `npm run emulators` and open http://localhost:4000 to see the pretend database. (Pointing the app itself at the emulators needs a small change in `src/firebase.js`; ask before doing this.)

What the tests check: strangers and signed-out visitors can read or change nothing; layouts save, keep the previous version, refuse a stale save and reject broken data; nobody can edit the allowed list from the app; boxes need a label and a name for who added them; the old photos collection is closed; the 60-day cleanup removes only shipped boxes older than 60 days, and runs at most once a day.

## Where things are
- `src/main.js`: map, search, box panel and the layout editor.
- `src/layout.js`: the floor plan as data (the built-in layout, placing boxes on racks and shelves, cleaning up saved layouts).
- `src/firebase.js`: Firebase settings and Google sign-in. `src/data.js`: all reading and writing of boxes. `src/csv.js`: builds the CSV export. `src/retention.js`: the 60-day rule. `tests/emulator.test.js`: the emulator tests. `tests/unit.test.js`: quick checks that need no emulator (`npm run test:unit`).
- `firestore.rules`: who can read and write. Redeploy rules with `firebase deploy --only firestore:rules`.

## Not done yet
- The emulator tests cover the rules and the database code. Click through the live site once after each deploy (add, move, ship, restore, export) and repeat the "stranger" test: a Google account that is not on the allowed list must see "Couldn't load boxes".
- No automatic backup. In the Firebase console you can set up Firestore backups, which needs the paid Blaze plan.
