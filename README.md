# Warehouse map

The GK Logistics warehouse map: racks drawn to scale, items placed by scanning their labels, a pick list and rack counts. Several phones can use it at once and see each other's changes within a second or two. It keeps working without signal, and can be installed on a phone like an app.

Plain JavaScript and SVG, built with Vite, hosted on Firebase (Firestore, Google sign-in, Hosting).

## One-time setup
1. In the Firebase console (project `warehousepackagetracking`): Authentication has the Google and Email/Password providers turned on, and Firestore is created.
2. Copy `src/firebase.example.js` to `src/firebase.js` and paste in the web app settings from Project settings > Your apps. **`src/firebase.js` is never committed** (it is in `.gitignore`).
3. In Firestore, the `allowed` collection has one document per coworker, with their Google email address as the document ID. Only these people can open the map. To make someone an **admin** (can change rack sizes and the floor plan with **Edit floor plan**), add a field `admin` (boolean) set to `true` in their document. Changes take effect within seconds. Since SU:5a admins add, change and remove people on screen (Settings › **People**), so the console is needed only for a copy's first admin; nobody can change or remove their own entry, so there's always an admin left. People sign in with **Google**, or with an **email and password** they create themselves on the sign-in screen (SU:5b: First time? Create a password, then confirm the email from the link Firebase sends; Forgot password? resets it). Turn on both Google and Email/Password in Firebase › Authentication › Sign-in method, nothing else. Only a **verified** (confirmed) email gets in: every Google account's is, and a password account's once its link is opened.
4. `npm install`, then `npx firebase login` and `npx firebase use warehousepackagetracking`.

**Company name and logo:** an admin sets them in Settings › Company (tap your account at the top right › Settings; saved in `meta/company`, readable by anyone signed in; the logo is shrunk on the phone to at most 100 KB). Until then the copy's starting name from `copies.json` shows. **Themes:** the company's theme (Amber, Blue, Teal, Purple, Indigo, Pink or Yellow) is set there too; anyone may pick another for their own phone in Settings › Theme on this phone. Lights (night or day) stays each phone's own.

**What you track:** every item has a customer and a job. An admin chooses the rest when setting up the warehouse (5. What you track) or later in Settings › **What you track**: PO and Item # each on or off, and up to 5 fields of the company's own, like BOL (optional text on every item form, its details, search, Export and Import). Unticking hides a field and keeps what items hold; a field is removed only while no item has a value for it (ADR 0022).

**Not on the list:** anyone who signs in with an account that isn't on the allowed list (or is taken off it while using the map) is signed out and sent to `/not-authorized.html`, which shows the company's name and who to contact. An admin types the contact (a name, and a phone or email if they like) in Settings › Company › **Who to contact if someone isn't on the list**; until then the page says to ask whoever runs the map.

## Run and deploy
- Try it on your computer: `npm run dev`
- Usually you don't publish by hand: merging into `main` publishes by itself (below).
- By hand, from an up-to-date `main` (`git pull` first, or older rules go live): `npx firebase deploy` publishes the site **and** the database rules. It builds the site first and **stops before uploading anything** if `src/firebase.js` is missing, has a mistake in it, has no real apiKey, or belongs to another Firebase project (`scripts/build-live.mjs`). On a new computer, create `src/firebase.js` first (One-time setup, step 2).
- Only the rules: `npx firebase deploy --only firestore:rules`
- `npx firebase deploy` also publishes the server part (emails and the nightly backup, below). For a copy that doesn't have it set up, publish only the site and rules: `npx firebase deploy --only hosting,firestore:rules` (otherwise it asks for the Resend key).

After a deploy, phones that already have the map show **"A new version is ready. Tap to update."** at the bottom. Tapping it reloads into the new version. Nobody is pulled out mid-scan.

## Publishing by itself
Pull requests and every push to `main` run the tests on GitHub (the frame-rate check runs on `main` only). Publishing comes in **two stages**, so a mistake the tests miss never reaches every client at once (ADR 0015):

1. **Early copies, by themselves.** When every test passes on a push to `main`, the **Publish to …** job publishes the site and the database rules to the **early copies** only: Test Storage and the demo (`"early": true`, or `"demo": true`, in `copies.json`).
2. **Clients, when you say so.** Look over the Test copy (`https://test-2faf8.web.app`), then on GitHub: **Actions › Tests › Run workflow**, branch **main**, tick **Publish to clients**, **Run workflow**. Every test runs again on `main` (about 15 minutes), then every copy on the list is published: GK and each client. Once a week on a fixed day is a good habit; a fix a client is waiting for can go any time.

A new client's line in `copies.json` has no `early`, so it waits for step 2 like GK. Pushes to other branches never publish. If any test fails, nothing is published, with one exception: when only the frame-rate check fails, the demo (`"demo": true`) is still published. GK, Test and every copy added later wait for it to pass. GK's copy uses the two secrets below; every other copy has its own two, named after its id (`FIREBASE_WEB_CONFIG_ACME`). Publishing by hand (above) still works.

It needs two secrets, set once on GitHub: the repository > **Settings > Secrets and variables > Actions > New repository secret**.

1. **`FIREBASE_WEB_CONFIG`**: the whole text of your `src/firebase.js` (the `export const firebaseConfig = { ... };` file). The project name to publish to is read from its `projectId`.
2. **`FIREBASE_SERVICE_ACCOUNT`**: a key that lets GitHub publish, as the whole JSON file:
   - Google Cloud console (console.cloud.google.com), pick the project > **IAM & Admin > Service accounts > Create service account**, name it `github-publish`.
   - Give it these roles: **Firebase Hosting Admin**, **Firebase Rules Admin**, **API Keys Viewer**, **Service Usage Consumer**.
   - Open it > **Keys > Add key > Create new key > JSON**. Paste the downloaded file's whole text into the secret, then delete the file from your computer.
   - (Quicker but much more powerful: Firebase console > Project settings > Service accounts > Generate new private key. That key can change everything in the project, so prefer the one above.)

Until both secrets are set, the publish job shows a red ✗ saying which ones are missing; the tests themselves are unaffected. The deploy also refuses to publish a build without a real Firebase apiKey (that put a "Settings missing" site live twice).

After a publish, phones show "A new version is ready" as with a hand publish. To undo a bad publish: Firebase console > Hosting > release history > **Roll back** on the previous version (the rules are rolled back by pushing the old `firestore.rules`, or in Firestore > Rules > history).

## Emails and nightly backup
The **server part** (`functions/`, ADR 0021) runs on Google's servers, one per copy: an email to the admins ticked in Settings › **Email alerts** when a customer asks for items (at most 10 a customer in 24 hours), one when a driver marks a drop-off done (90 seconds later, unless it was undone) or reports a delay, one to each of the customer's contacts about their own items when a drop-off is done (and a correction if staff mark it not done; an admin unticks a contact in Settings › **Customer access**), a **morning summary** at 7 (what needs attention, what needs a spot, requests not answered yet; no email on a day with nothing to say), and a **nightly backup** at 2 (the whole database exported to the bucket `<project>-backups`, kept 30 days). Emails are sent through Resend, from `ALERTS_FROM` in `functions/.env`, with the company's name.

GitHub publishes it, after the site, only to a copy whose secret **`RESEND_API_KEY`** (GK) or **`RESEND_API_KEY_<ID>`** is set. A copy without it is published as before and has no emails or nightly backup; its publish job says so in a note. The hand steps for each copy (Blaze with a $1 budget alert, the Resend key) are in `docs/new-customer.md` steps 3 and 4; the setup script gives a new copy the publishing and backup roles. GK's copy, set up before the script, needs those two steps and the email roles from "By hand" steps 5 and 6 once too.

When the app breaks: errors on phones are sent to the server part (`reportError`) and written to the copy's logs; one log alert per copy emails you about those and about any function that fails (`docs/error-alerts.md`, ADR 0028).

Tests: `npm run test:functions` runs the emails against the emulators with a stand-in for Resend (the backup is Google's own export and can't run there). Never try an email on a real contact: on the **Test** copy, give an address of your own access in Settings › Customer access.

## Ask
**Ask** (ADR 0035) answers questions in people's own words, on a copy with `"ask": true` in `copies.json` (the demo only). It needs a Claude API key of its own, saved as the GitHub secret **`ASK_KEY_<ID>`** (the demo's: `ASK_KEY_DEMO`); without it that copy isn't published. The publish job puts the key in Google's Secret Manager. Keep auto-reload off on the Claude account, so a fault can only spend what was bought. To stop it: take `"ask": true` out and publish. The AI's instructions are in `src/ask.js`: after changing them, ask the real AI the made-up questions again (`tests/ask/`, about $0.13).

## The demo copy for buyers
A copy marked `"demo": true` in `copies.json` is a **demo** (ADR 0026): its sign-in screen offers **Try the demo**, which signs anyone in as one shared admin (`demo@example.com`) on a sample warehouse of made-up items (`src/demo.js`). Every night at 3 its server part puts the sample back and deletes other sign-ins; it sends no emails. It needs Blaze, and no Resend key. Making one with the setup script (`--demo`) and its first-run checklist: `docs/demo.md`. Tests: `npm run test:demo` (emulators, with the Functions emulator).

## The old map's boxes
The old map kept boxes in the `boxes` collection. They are real stock, but they are **not brought over**: the new map starts fresh (ADR 0009), and the Bring over button is gone. The `boxes` collection (and `meta/migrated`) stay in the database as they were; the map doesn't read them. Deleting them is a separate decision.

## Hold, and packing slips
An admin can put an item **on hold** (unpaid, damaged, the customer asked to wait): **Put on hold** under **More** in the item's details, or in a load's pop-up, with a reason. Choose what to hold: only that item (the message names its label), everything for its job, or everything for its customer. The last two cover items that arrive later too, and are also released at the top of the **Storage report** (ADR 0033). Until an admin taps **Release hold**, the pick list can't tick it, **Ship** and a dock label leave it where it is, and the database refuses to save it as shipped (ADR 0024).

Every ship prints as **packing slips**, one per customer: right after **Ship** on the pick list (**Print packing slips**) or a dock label in the scanner (**Print packing slip**), and later by scanning a shipped item's label (**Print its packing slip**). A slip is a letter page with the company's logo, the slip number (PS-date-count, like PS-20261217-014, also on the shipping record), the items, and lines for the Shipper's, Consignee's and Driver's signatures and the Carrier / truck #.

## Bills
Admins set how storage is charged in Settings › **Billing**: by the pound (the other methods come later), the rate ($ per lb a month), the dimensional weight divisor (194 for GK) and whether part of a month is charged in full or by the days stored. Until it's saved, bills use placeholder rates ($0.05, 194, full month) and say so.

Account menu › **Bills** (admins) shows every customer's bill for a month: storage for every item that was in the warehouse any day of it, shipped ones too, billed at its **billable weight** (the higher of its actual weight and its dimensional weight, L × W × H ÷ the divisor rounded up; the dimensional weight when no weight was entered), plus **Other charges** typed on the bill (an amount and what it's for). Each line says which weight was used; **Download Excel** gives the same lines. Once a month is over, **Close** it (within 60 days, before its shipped items are deleted): its bills are saved as they are, so a later rate change never changes them. **Reopen** puts it back to being worked out (ADR 0027).

## Items that need a spot
Scanning a blank item label for the first time links it to a new item that **needs a spot** (it has a label but isn't on a rack yet). These are listed on the overview's **Needs a spot** card and found by search; tap one for **Find a spot**. Only the person who linked it (within 2 hours: Undo) or an admin can delete one. Before real items go in, run `docs/go-live-checklist.md`.

## What a rack level takes
An admin can shorten a rack with items near its end: **Save rack** first lists the items that would run **past the end of the rack** (**Shorten anyway** or **Keep the old length**). Items past the end need attention; in the aisle view they stand on a dashed **Past the end** stretch beyond the end post, where they can be tapped and moved onto the rack.

Each level has a height limit and may have a **weight limit** (the heaviest single load it takes). An admin sets both in the rack form (**Edit rack** in an aisle, or select the rack in Edit floor plan): the second number box on each level row is the weight limit in pounds; empty means no limit. Items have an optional **Weight (lbs)**, typed when they are added or in Edit details. A rack **refuses** an item too tall or too heavy for a level, like a full section: scanning, dragging and Add item here say why and suggest a level that fits, and Find a spot leaves those levels out. An item with no weight entered is never refused for its weight. A rack or shelf also refuses an item **too deep** for it: its longer side more than 3 in over the rack side's or shelf's depth (a 24 in shelf takes up to 27 in); one already there is listed under Needs attention. With no depth entered, nothing is refused for it.

## On the floor
Loads that don't go on a rack are set down in **floor storage** (drawn on the floor plan, known by its letter: Floor A). Each floor storage has one **floor storage label** (`F-A`), printed from Labels and scanning › **Floor storage labels**.
- Scan the item, then the floor storage label: it's **on the floor** in that floor storage. Or open the item (press and hold it in an aisle, or tap it on the Needs a spot card) and tap **Put on the floor**, then choose one.
- Right after, tick **Stacked on another load** if it sits on top of another load: it then takes no floor space.
- A load takes its length × width of the floor storage. One that looks full warns ("Floor A looks full: 12 sq ft free, this needs 20") with **Put it there anyway**: it never refuses. Free space is known once the building's size is entered.
- Loads on the floor are drawn inside their floor storage on the plan, seen from above in their type's colour (BA:5): to scale on a measured floor plan, in rows in the order they were put there (the map knows which floor storage a load is in, not where in it), shrunk to fit when they don't fit or the scale isn't known. A stacked load is drawn on top of the one put down before it, dashed, with a "Stacked" tag; one that needs attention has the red mark. On the floor – other isn't drawn.
- **Floor view**: tap a floor storage on the plan (or its row on the **Fill by aisle, shelf and floor storage** card) to zoom into it, like walking into an aisle: its loads drawn large with their job on a plate, "3 loads · 120 of 400 sq ft used", a list of its loads, **Count this floor storage** and **Find a spot**. Tap a load (in the drawing or the list) for its pop-up (Stacked, Pick up to scan, Put on another floor storage, Find a spot on a rack, pick list, flag, print). Search finds loads too (by job, or "Floor A"). To move one, scan it, then a rack, floor storage or dock label.
- **Free floor**: turn on **Empty space** (in the search box's filters) and, besides the free rack space, the floor nothing is drawn or stored on is shaded in a light accent colour (walkways, stage zones, open floor, and floor storage around its loads), with the total above the walls: "8,400 sq ft free floor" (floor space less used, as on the Space card; "about" on a sketch plan). Loads on the floor – other are taken off too, with a line saying they aren't on the map. The list under the search box starts with each floor storage's free sq ft; tap one for its floor view.
- **On the floor – other** (anywhere that isn't floor storage: by a dock, in a walkway): scan the item, then the one **F-OTHER** label (printed with the floor storage labels; typed "other" works), or choose it last in Put on the floor, and type where it is ("by Dock 2"), or tap one of the last notes used. The note is required; **Change note** in the load's pop-up. Its loads count toward floor space used (a row on the Space card, used only) and are found by searching their note.
- **Still here?** (FP:1): a load On the floor – other not seen for 2 days (48 hours, weekends too) is listed under **Needs attention**: "Still here? Put down 3 days ago · by Dock 2" ("Last seen …" once confirmed). Its pop-up asks **Still here** (last seen becomes now, written in its history), **Move it** (the usual move choices) or **Not found** (flagged: "Not found by Dock 2 on Dec 13"). Putting it there, **Change note** and a **Count** of On the floor – other that finds it also set last seen. There are no phone notifications: it shows to whoever opens the map.
- **Pin** (FP:2, optional): a load On the floor – other can be pinned on the floor plan (**Put it here and add pin** beside the note box, or **Add pin** / **Move pin** / **Remove pin** / **Show on the map** in its pop-up). A phone taps the rough area, then the spot; a computer clicks, then drags to adjust. Refused, saying why, on racks, shelves, tenant areas, Not usable zones, floor storage (offered instead) and outside the walls. Drawn at its real size on a measured plan; search zooms to it; it takes its floor at its spot in free floor; a Count of On the floor – other shows the pins; the export has an **On the map** column. A floor plan edit that leaves a pin somewhere it can't be lists it under Needs attention ("Its pin is on Rack 3: move the pin"). When Measured floor plan, the walls' real size or Use GK's measured sizes moves every shape, each pin follows the shape it was nearest to when the plan is saved.
- **Find a spot** offers a shelf first when the item fits a shelf level (height, depth, and weight if set), then racks (BA:6c); floor storage only when no rack or shelf section takes the item (too tall, too heavy, too deep or no room): those with room, most free first, then On the floor – other.
- **Count** takes a floor storage or On the floor – other as well as an aisle side (no levels). Out of place loads are moved there on the map (On the floor – other asks where).
- Edit floor plan won't delete floor storage with loads on it; deleting an empty one reminds you to take its label down.
- Every phone must take the new version: an older app's change to a load on the floor (or on the floor – other) is refused (it says to reload). Since FP:1 that includes any load on the floor – other that has a last seen (every one put there or confirmed by the new version).

## Shelves
Shelves (Shelf 1 to 5 on the plan) hold items like a rack with one side (BA:6). Each has a **letter** after the racks' (Shelf 1 = J, Shelf 2 = K, Shelf 3 = M, Shelf 4 = N, Shelf 5 = P; never I, L or O), a length, a depth (24 in), levels, and is **Reached from** one side (front or back; left or right for a shelf standing the other way, like Shelf 4).
- **Shelf view**: tap a shelf on the plan and it zooms in, like walking into an aisle: "Shelf 1 · J", the side it's reached from, its items and how full; its levels bottom to top with posts every 72.5 in unit. Add, drag and move items there as on a rack side; a level refuses an item too tall or too heavy. Search and pop-ups say "Shelf 1, level 2".
- **Edit shelf**: in Edit floor plan, select a shelf: its length, depth, Reached from and levels (height and weight limit). Save shelf saves straight away. Levels start as a guess (4 levels of 18 in), marked **check this** until an admin saves them. Shortening under items warns first; the side it's reached from can't change while items are on it.
- **Add › Shelf** gives a new shelf the next free letter once the floor plan is saved (Q for GK). **Delete** is refused while a shelf holds items; an empty one can be deleted, and its letter is never given again (its labels may still be up).
- **Shelf labels** (BA:6b): Print labels › Shelf labels prints one per unit and level, like rack labels, with the shelf's letter (`L-J2-01`: Shelf 1, level 2, unit 1). Scan an item, then a shelf label, to put it there; scan one with nothing in hand to see what's there and open the shelf view. Typed by hand as `J2-1`. A deleted shelf's labels say to take them down.
- **Count this shelf** in the shelf view (or choose the shelf in Count's Where list): counted like an aisle side; its last count is kept under its letter.
- **Shelf space** (BA:6c): the Space card has a **Shelf space** table after Rack space (a row per shelf: sq ft, used, free, used %; tap a shelf for its levels; "check this" while its levels are a guess), and so does the Excel Space sheet. The **Fill by aisle, shelf and floor storage** card has a row per shelf (tap: its shelf view). With **Empty space** on, a shelf's free space is shaded on the plan like a rack's, and the list has a row per shelf ("Shelf 1 · 24 ft free": its empty space on every level added up; tap: its shelf view). **Find a spot** offers shelves first to an item that fits one.
- **Every phone must take the new version before anything is put on a shelf**: an app from before BA:6a breaks on an item stored on one.

## Space in square feet
The **Space** card on the overview splits the building into **Floor space**, racks, shelves, tenant space and **Not usable** (every zone, the outlined areas: Office space, Truck pickup, Forklift charging), in square feet, then shows **Rack space**: the shelf area on every level of each rack, used and free (tap a rack for its levels).
- The building's real size: an admin opens **Edit floor plan**, selects the warehouse walls (tap their edge) and types the real length (along the back wall) and width (back wall to the front) in feet, then **Save**.
- **Measured floor plan** or **Sketch floor plan** (chosen on the walls' panel, BA:5a). In a **measured** one every area, floor storage, shelf and stage zone has its real **Length** (left to right) and **Width** (back wall to the front) typed in feet, to two decimals (38 ft 1 in is 38.08), and is drawn at that size; racks are drawn at their length and depth. Sizes are typed, never dragged: shapes are only moved, roughly. Every shape counts its whole size; two drawn over each other are outlined in red ("Overlaps JK: drag them apart"). **Add** asks for the size first. Turning Measured on stretches the plan to the building's real shape (Undo takes it back) and gives every shape its drawn size as a start, marked **check this** until it's typed or **The size is right** is pressed. Save lists what has no size yet; the Space card says **Not measured yet** and leaves floor space blank until everything has a size. **Use GK's measured sizes** (on the walls' panel) puts GK's measurements in at once, for a plan saved as a sketch before they were built in: the walls become 195 × 175 ft and every shape that's in the built-in plan takes its real size and place (names and colours stay); Undo takes it back, Save keeps it.
- In a **sketch** floor plan square feet come from each area's share of the drawing, so they're shown as **about**; drag an area to its real size to correct it. Where areas overlap, the space goes to the one drawn on top.
- Once measured floor plans are published, every admin reloads before editing the plan: an older app's Save is refused (format 3), so it can't wipe the typed sizes.
- Each rack's depth: an admin types **Depth of one side (in)** in the rack form (**Edit rack** in an aisle, or select the rack in Edit floor plan) and presses **Save rack**. A rack with an aisle on both sides is two rows back to back, each that deep. Rack space uses the real length and depth, not the drawing. Empty the box to take a depth out again.
- Floor space (walkways, stage zones, floor storage, open floor) shows once the size and every rack's depth are in. **Used** is what loads in floor storage and on the floor – other take; a **Floor storage** table shows each one's square feet, used and free.
- **Export to Excel** (Settings) downloads an Excel file with an **Items** sheet and a **Space** sheet holding the Space card's numbers. PO, job and item numbers stay exactly as typed; sizes, the section and the square feet are numbers; Last moved and Added are dates Excel can sort. It works without signal too.

## Without signal, and installing
- The map keeps a copy of the warehouse on each phone. Without signal it opens, shows what the phone last saw, and lets you scan, move, ship and count. An **Offline** pill at the top shows how many changes are waiting; they are sent by themselves when the phone is back online. The scanner covers that pill, so it has its own line: "No signal. Scans are saved on this phone and sent when the signal is back."
- Signing in needs a connection the first time on each phone.
- Printing blank labels needs a connection (it reserves the label numbers so two phones never print the same one).
- Install on a phone: Chrome > menu > **Install app** (Android); Safari > Share > **Add to Home Screen** (iPhone).
- If two people change the same item while one is offline, each field keeps whichever change reached the database last. Changes to different fields of the same item are both kept.

## Testing
**GitHub runs every test on every pull request and every push to `main`** (`.github/workflows/tests.yml`): quick checks (format, unit, build), database rules, browser and frame rate. A red ✗ next to a commit on GitHub names the part that failed; for the browser tests the screenshots are attached to that run for 7 days. Merging into `main` publishes to the early copies once every test is green, and to clients with Publish to clients (see Publishing by itself).

To run them on your own computer:
Needs Java 21 or newer for the Firebase emulators (a pretend Firebase on your computer; project `demo-warehouse`, never your live data).

- `npm run test:unit`: quick checks, no emulator (labels, sizes, the Excel file, the 60-day rule, bringing over old boxes, the floor plan).
- `npm run test:rules`: the database rules and the syncing code, with pretend people on and off the allowed list, and two phones editing at once.
- `npm run test:e2e`: the whole app in a real browser against the emulators. Needs the test browser once per computer: `npx playwright install chromium`. It signs two people in at once and checks live updates, scanning, shipping and undo, blank labels, the pick list, counts, Export to Excel, editing the floor plan (two admins at once), offline use, installing and updating, cache headers from `firebase.json`, and the layout on desktop, phone and sideways phone. Screenshots go to `test-results/`.

- `npm run test:prove`: shows the browser checks that guard a fix really catch it (coding standard 14). Breaks the app on purpose in every way listed in `tests/sabotage.mjs`, runs the whole browser test once, puts the code back, and says which were caught ("NOT CAUGHT" fails it). Takes as long as `npm run test:e2e`.
- `npm run test:truck`: the truck page in a real browser, a worker on a phone and someone shipping from a computer (under a minute).
- `npm run test:driver`: a trip sent to a driver, staff on a computer and a driver who isn't signed in on a phone (under a minute).
- `npm run test:layout`: the layout check (about 5 minutes). Every screen (overview, account menu, search, Settings, Find a spot, Count, Pick list, the truck page, How to scan, Scan, an aisle, an item's menu, larger text, Edit floor plan) at 320, 360, 390, 412, 768, 1024 and 1280 px and sideways, light and dark, with a wide company logo. Fails on anything off the screen, cut by its box, spilling out of it, or covered where it's tapped (what floats on purpose, like the Scan button, is left out). Screenshots go to `test-results/layout/`. In CI it runs on pull requests that change `src/style.css`, `src/truck.css` or `index.html`, and on every 3rd push to main.
- `npm run test:fps`: frame rate. Uses real clicks, finger swipes and mouse-wheel scrolls on desktop, a phone screen, and a phone screen with the CPU slowed 4×, and times every frame. Fails if desktop or phone shows a fresh frame on fewer than 95% of 60 Hz screen refreshes in any step (walking into a rack, scrolling along it, going back, search, Scan, lights), or if a scroll didn't move. The slowed phone is reported, not judged. `node tests/fps.mjs --prove` adds a 60 ms freeze twice a second to show the check catches it.

Each test suite was checked by breaking the app on purpose (letting anyone delete stored items, sending whole records instead of changed fields, caching the page for 10 minutes) and confirming the tests fail. `node tests/e2e.mjs --mutate=swcache` repeats the last one.

## Where things are
Start with `PROGRESS.md` (where the work stands; its log is one file per entry in `progress/`), `GLOSSARY.md` (the words used everywhere), `coding-standards.md` and `docs/adr/` (why things are the way they are).

- `src/main.js`: sign-in, the allowed-list check, offline start, the connection pill, install and updates.
- `src/app.js` puts the map together and starts it. The screens are files in `src/app/`, one per screen or job, each saying what it is on its first line (`docs/adr/0029-app-in-files.md`):
  - `base/`: what every screen uses: the plan, racks and items as they are now, words for places, the message at the bottom, pop-ups.
  - `data/`: changes in from and out to `src/sync.js`, redrawing, Export to Excel.
  - `map/`: the overview, floor plan, 3D, pins, floor view, Needs a spot, today, trends. `aisle/`: the aisle view, moving items in it, Edit rack.
  - `items/`: search, item details, moving and shipping, Find a spot, loads on the floor. `scan/`: the scanner, camera, Print labels.
  - `lists/`: pick list, customer requests, counts, Shipped, Storage report, packing slips. `truck/`: the truck page, opened from the pick list (its look is `src/truck.css`). `settings/` and `setup/`: Settings and its cards, tours, Set up your warehouse and its checklist.
- `index.html` and `src/style.css`: the page and its look. Edit these and the files above directly (`docs/adr/0005-app-code-source.md`); `design/archive/` holds the prototype they came from, for history only.
- `src/sync.js`: all reading and writing to Firestore (live updates, changed-field saves, saving the floor plan, label numbers, the 60-day cleanup, bringing over old boxes).
- `src/model.js`: item types and sizes, label codes, comparing records, converting old boxes.
- `src/floorplan.js`, `src/layout.js`: the floor plan, and its space in square feet (`spaceOf`). `src/space.js`: rack space and floor space (`spaceReport`). `src/editor.js`: Edit floor plan (admins). `src/export.js` and `src/xlsx.js`: Export to Excel (a real .xlsx made in the app, loaded only when the button is pressed).
- `src/packer.js`: the truck packer, which works out where each item goes in a truck (`docs/specs/truck-packer.md`).
- `src/moves.js`: where an item moved by hand ends up in the truck (ADR 0031).
- `src/sw-template.js`, `vite.config.js`: the offline worker, built with a version fingerprint on each build.
- `firestore.rules`: who can read and write what. `firebase.json`: hosting and cache headers.

## Database
- `items/{id}`: one per item. Only items with status `new` (a label linked by mistake) or `shipped` can be deleted.
- `meta/racks`, `meta/picklist`, `meta/counts`: rack sizes, the shared pick list, the last counts (by rack side, shelf letter or floor storage). `meta/racks` also holds each shelf's setup (`kind: "shelf"`, `letter`, `reach`, `len`, `depth`, `levels`; ADR 0013); an entry is never removed. An item on a shelf has the shelf's id as `rack` and `f` or `b` (front, back) as `side`.
- `meta/seq`: the next label numbers. Each phone reserves 20 at a time, so it can label items offline.
- `meta/layout`: the floor plan, saved whole by admins with a revision number and the version before the last save (ADR 0008). Optional: the built-in one is used until saved. The warehouse walls item can carry the building's real size, `lengthFt` and `widthFt`.
- `meta/trucks`, `plans/{id}`: our trucks (changed by admins) and saved truck plans (anyone on the list), read only while the truck page is open; plans are deleted 60 days after their last change (ADR 0030).
- `meta/billing`, `charges/{id}`, `bills/{month}_{key}`: Settings › Billing, the ledger of charges, and closed months' bills (admins; ADR 0027).
- Shipped items are deleted 60 days after they ship. Items in the warehouse are never deleted automatically.

## Storage limits (Firestore free plan)
Free: 1 GiB stored, 50,000 reads and 20,000 writes per day. A few thousand items is a small fraction of that. Watch **Firestore > Usage** now and then. Backups (ADR 0017): each copy is on the Blaze plan with Firestore's nightly backup kept 30 days (Google Cloud console › Firestore › Disaster Recovery), plus the server part's nightly export where it is set up (ADR 0021), and admins can press **Download everything** on Settings for their own copy (Excel to read, data.json to put back).

## Not done yet
- Edit floor plan can't add or remove racks yet (Batch 4 step 3), and nothing is stored on shelves or stage zones.
- Not tested here: the real Google sign-in popup, real emails from Firebase (the emulator's outbox stands in for them), real phone cameras, and the live site. After the first deploy, sign in on a phone, scan one label, and check a Google account that is not on the allowed list lands on the "not authorized" page.
