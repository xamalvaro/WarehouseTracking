# A new customer's copy (about 20 minutes)

Each customer warehouse gets its own copy of the map: its own website and database (a Firebase project of its own),
published from this repository with every merge into `main` (ADR 0015). Nothing of GK's is in a new copy: it starts
with the walls only, and its first admin sets it up on screen. Do these steps in order. Use the customer's short
name wherever it says **acme** below.

## 1. Pick the copy's id and project name (1 minute)
- **Id**: 2 to 20 small letters or digits, starting with a letter: `acme`. It names the copy's two GitHub secrets
  (`..._ACME`) and never changes.
- **Firebase project id**: `acme-warehouse` (6 to 30 small letters, digits and dashes). It is also the site's address:
  `acme-warehouse.web.app`.

## 2. Create the Firebase project (5 minutes)
In the Firebase console (console.firebase.google.com), signed in with your own Google account:
1. **Add project** › name it, check the **project id** is the one from step 1 (edit it under the name) › turn off Google
   Analytics › Create. Then switch it to the **Blaze** plan (bottom left › Upgrade, your billing account): the nightly
   backup in step 4b needs it. It has no monthly fee; small copies stay in the free allowance.
2. **Build › Authentication › Get started › Google** › Enable › choose your email as the support email › Save. Then
   **Add new provider › Email/Password** › turn on the first switch only (not "Email link") › Save, so people without
   a Google account can create a password (SU:5b). Optional: **Templates** › set the sender name to the company's name.
3. **Build › Firestore Database › Create database** › Standard edition › a location near the customer (it can't be
   changed later) › **Start in production mode** › Create. (The real rules are published from this repository.)
4. **Build › Hosting › Get started**: click through the steps without running anything (GitHub publishes for you).

## 3. The web app's settings: secret 1 (3 minutes)
1. **Project settings** (the cog) › **Your apps** › the **web** icon `</>` › nickname `Warehouse map` › leave Hosting
   unticked › Register app.
2. Copy the `firebaseConfig = { ... }` part it shows into a text file shaped like `src/firebase.example.js`:
   ```
   export const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "acme-warehouse.firebaseapp.com",
     projectId: "acme-warehouse",
     storageBucket: "acme-warehouse.firebasestorage.app",
     messagingSenderId: "...",
     appId: "..."
   };
   ```
3. On GitHub: the repository › **Settings › Secrets and variables › Actions › New repository secret**. Name:
   **`FIREBASE_WEB_CONFIG_ACME`** (the copy's id in capitals). Value: the whole text above. (Pasting the console's whole snippet, with
   `initializeApp` and `getAnalytics`, works too: the publish job keeps only the settings.)

## 4. A key that lets GitHub publish: secret 2 (5 minutes)
1. Google Cloud console (console.cloud.google.com), pick **acme-warehouse** at the top › **IAM & Admin › Service
   accounts › Create service account**, name it `github-publish`.
2. Give it these roles: **Firebase Hosting Admin**, **Firebase Rules Admin**, **API Keys Viewer**, **Service Usage
   Consumer**.
3. Open it › **Keys › Add key › Create new key › JSON**.
4. New repository secret on GitHub: **`FIREBASE_SERVICE_ACCOUNT_ACME`**, the downloaded file's whole text. Then delete
   the file from your computer.

## 4b. Nightly backup (1 minute)
Google Cloud console › pick **acme-warehouse** › **Firestore** › **Disaster Recovery** › **Edit** › tick **Daily**,
retention **30 days** › Save. Firestore then keeps a copy of the whole database every night (ADR 0017). Costs about
a cent a month for 10,000 items.

## 5. The first admin (2 minutes)
Firebase console › **Firestore Database › Start collection** › Collection ID `allowed` › Document ID: the admin's
Google email, exactly (for example `boss@acme.com`) › field `admin`, type **boolean**, value **true** › Save.
The email must be all lower case. Everyone else is added on screen by that admin: tap your account at the top right › **Settings** › **People**.

## 6. Add the copy to the list (2 minutes)
Add one line to `copies.json` in this repository, after GK's:
```
{ "id": "acme", "project": "acme-warehouse", "name": "Acme Storage", "builtInPlan": false }
```
- `name` is the company's starting name, shown at the top of the map, in the browser tab and on the "not authorized"
  page (at most 60 characters) until an admin saves one in Settings › Company, where the logo and the company's theme are chosen too.
- `builtInPlan` is **false** for every copy but GK's.

Merge it into `main` (through a pull request: the tests check the list). Once every test passes, GitHub publishes
to every copy on the list, this one too: the **Publish to Acme Storage** job turns green.

## 7. Check it (2 minutes)
Open `https://acme-warehouse.web.app` and sign in with the admin's Google account (or First time? Create a password with
the admin's email, then open the link in the email it sends). The top says **Acme Storage**, and
**Set up your warehouse** covers the map: the company's name, logo and theme, the building's real size (optional),
a sample warehouse or an empty plan, and a sketch or measured floor plan. **Set up the map** saves it and opens Edit
floor plan (nothing of GK's anywhere). Until then everyone else sees the walls only. A Google account not on the
allowed list lands on the "not authorized" page.

Once the map is saved, the admin's overview shows the **Setup checklist**: the next steps (depths, sizes, levels,
people, items, labels, putting items away, a first scan), each ticked by itself once done, with **Show me** to point at
where to do it. Tell the customer's admin it's there; Settings › Setup checklist brings it back if it's hidden.

## When something goes wrong
- **Publish to Acme Storage is red, saying which secrets to add**: step 3 or 4's secret is missing or misnamed.
- **"isn't a copy in copies.json"**: the `project` in step 6 doesn't match the web app's `projectId`.
- **"is for the project …, but copies.json says …"**: the secret from step 3 belongs to another project.
- **A permission error naming an API or `datastore`** on the first publish: in Google Cloud console › APIs & Services,
  enable the API it names, or add the role **Cloud Datastore Viewer** to `github-publish` (step 4), then re-run the job.
  (These roles publish GK's copy; a brand new project hasn't been tried yet.)
- **"Key creation is disabled"** in step 4: a Google account that belongs to a company may be blocked from making keys.
  Use your own Google account for the customer's project.
- One copy's publish failing never stops the others; fix it and push again (or re-run the job on GitHub).

## Every copy, from now on
- Every merge into `main` publishes to **every copy** together, so a change that needs every phone updated first (the
  go-live checklist's "every phone reloads") now concerns every customer.
- A database change (new rules, a one-way data step) is published to every copy; a data step run by hand must be run
  on each copy.
