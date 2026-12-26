# A new customer's copy (about 15 minutes)

Each customer warehouse gets its own copy of the map: its own website and database (a Firebase project of its own),
published from this repository with every merge into `main` (ADR 0015). Nothing of GK's is in a new copy: it starts
with the walls only, and its first admin sets it up on screen. Use the customer's short name wherever it says
**acme** below.

One command does most of it (`scripts/new-copy.mjs`): the Firebase project, Google and email sign-in, the database,
the website, the publishing key, the copy's two GitHub secrets, the first admin, the nightly backup and the
`copies.json` line. Billing (Blaze and its $1 budget alert) and the emails' Resend key stay hand steps, below. If the
script stops on something it can't do, "By hand, without the script" at the end has the same steps in the consoles.

A **demo copy for buyers** (Try the demo, the sample put back every night) is made the same way with `--demo`:
see `docs/demo.md`.

## Before you start (once, 10 minutes)
On your own computer, in this repository's folder:
1. **Node** (nodejs.org, version 22) and `npm ci`.
2. **gcloud** (cloud.google.com/sdk/docs/install), then `gcloud auth login` with **your own** Google account. (A Google
   account that belongs to a company may be blocked from making the publishing key.)
3. **gh** (cli.github.com), then `gh auth login` with the GitHub account that owns this repository.

## 1. Pick the copy's details (1 minute)
- **Id**: 2 to 20 small letters or digits, starting with a letter: `acme`. It names the copy's GitHub secrets
  (`..._ACME`) and never changes.
- **Firebase project id**: `acme-warehouse` (6 to 30 small letters, digits and dashes). It is also the site's address:
  `acme-warehouse.web.app`, and it can't be used by anyone else's project.
- **Name**: the company's starting name, shown at the top of the map, in the browser tab and on the "not authorized"
  page (at most 60 characters) until an admin saves one in Settings › Company.
- **First admin**: their email (a Google account, or the email they'll make a password with).
- **Location** of the database, near the customer. It **can't be changed later**: `us-west2` (Los Angeles),
  `us-central1` (Iowa), `us-east1` (South Carolina), `nam5` (spread over the US). The full list:
  firebase.google.com/docs/firestore/locations

## 2. Run the setup script (5 minutes)
See what it will do first; this calls nothing and changes nothing:
```
node scripts/new-copy.mjs --id=acme --project=acme-warehouse --name="Acme Storage" --admin=boss@acme.com --location=us-west2 --dry-run
```
Then the same without `--dry-run`. It says each step as it goes:
1. Checks gcloud and gh are signed in, and that you can set this repository's secrets.
2. Creates the Google Cloud project and turns on the services it needs.
3. Makes it a Firebase project and registers the web app **Warehouse map**.
4. Turns on sign-in with **Google** and with **email and password** (not email links), so people without a Google
   account can create a password (SU:5b). The Google sign-in screen names the company, and your Google account is its
   support email.
5. Creates the database at the location (closed to everyone until the first publish brings the real rules) and turns
   on Hosting (the website).
6. Makes the publishing account `github-publish` with every role publishing needs, the emails' too, so turning emails
   on later needs no role clicks.
7. Adds the GitHub secrets **`FIREBASE_WEB_CONFIG_ACME`** (the web app's settings) and
   **`FIREBASE_SERVICE_ACCOUNT_ACME`** (a key for `github-publish`; the key file is deleted straight away).
8. Adds the first admin to the allowed list (`allowed/boss@acme.com`, `admin: true`), in lower case.
9. The nightly backup, only once the project is on Blaze (step 3 below); until then it says it skipped it.
10. Adds the line to `copies.json`: `{ "id": "acme", "project": "acme-warehouse", "name": "Acme Storage", "builtInPlan": false }`.

If it stops, it says why. Fix that and **run the same command again**: every step first looks whether it is done
and skips it, so nothing is made twice. (It won't make a second publishing key unless you add `--new-key`.) Running
it again changes nothing that's set up already, except the web settings secret, which it writes again.

## 3. By hand: Blaze and a $1 budget alert (5 minutes)
The nightly backup and the emails need the **Blaze** plan. It has no monthly fee; a small copy costs cents a month.
1. Firebase console (console.firebase.google.com) › **acme-warehouse** › bottom left **Upgrade** › Blaze › your billing
   account.
2. Google Cloud console (console.cloud.google.com) › pick **acme-warehouse** › **Billing › Budgets & alerts › Create
   budget**: this project only, amount **$1**, alerts at 50%, 90% and 100% to your email.
3. **Run the script again** (the same command): it adds the nightly backup (Firestore keeps a copy of the whole
   database every night for 30 days, ADR 0017, about a cent a month for 10,000 items) and gives the default compute
   account the roles the nightly export needs.

## 4. By hand, optional: emails (10 minutes)
The server part (ADR 0021): admins get an email when a customer asks for items and each morning a list of what needs
attention, and the database is exported every night (kept 30 days). Skip this step and the copy works as before,
without them. Steps 1 and 2 are once for all copies; step 3 needs Blaze (step 3 above).
1. **Once:** sign up at resend.com (free plan: 3,000 emails a month, 100 a day, for every copy sharing the account).
   **Domains › Add domain** with your own domain, add the DNS records it shows, wait for **Verified**. Put an address
   on it in `functions/.env` (`ALERTS_FROM=alerts@yourdomain.com`) and merge. Until then, emails only reach the email
   you signed up to Resend with.
2. **Once (optional):** a copy in another time zone than Los Angeles: a file `functions/.env.acme-warehouse` with
   `ALERTS_TIME_ZONE=America/Chicago` (the tz database name), merged.
3. **The key:** Resend › **API Keys › Create API key** › name `acme-warehouse`, permission **Sending access** › copy
   it. On GitHub: the repository › **Settings › Secrets and variables › Actions › New repository secret**:
   **`RESEND_API_KEY_ACME`**, the key. (GK's is `RESEND_API_KEY`.)
4. The next **Publish to clients** (README, Publishing by itself) publishes the server part too.
   Then on the map: Settings › **Email alerts** › tick the admins who get the emails. The card says when the last
   email and nightly backup were made, or why one didn't work.
5. **An email to you when it breaks** (5 minutes): the copy's log alert, `docs/error-alerts.md`. Then errors on its
   phones and any of its functions failing reach you.

Putting a nightly backup back: see **Put a backup back** below.

## 5. Publish it (2 minutes)
Commit the changed `copies.json` on a branch and open a pull request (the tests check the list), and merge it. A new
client's copy isn't early, so it waits for the next **Publish to clients**: GitHub › **Actions › Tests › Run workflow**,
branch **main**, tick **Publish to clients**. Once every test passes, the **Publish to Acme Storage** job turns green.
(`builtInPlan` is **false** for every copy but GK's; leave `early` out for a client.)

## 6. Check it (2 minutes)
Open `https://acme-warehouse.web.app` and sign in with the admin's Google account (or First time? Create a password with
the admin's email, then open the link in the email it sends). The top says **Acme Storage**, and
**Set up your warehouse** covers the map and asks four questions, one at a time: the company's name, logo and theme;
a sample warehouse or an empty plan; the building's real size (Yes makes a measured floor plan, Not yet a sketch); and
what you track. **Set up the map** saves it and opens Edit
floor plan (nothing of GK's anywhere). Until then everyone else sees the walls only. A Google account not on the
allowed list lands on the "not authorized" page. Everyone else is added on screen by that admin: tap your account at
the top right › **Settings** › **People**.

Once the map is saved, the admin's overview shows the **Setup checklist**: the next steps (depths, sizes, levels,
people, items, labels, putting items away, a first scan), each ticked by itself once done, with **Show me** to point at
where to do it. Tell the customer's admin it's there; Settings › Setup checklist brings it back if it's hidden.

Optional: Firebase console › **Authentication › Templates** › set the sender name of the sign-in emails to the
company's name.

## When something goes wrong
- **The script says "The project id … is taken"**: project ids are shared by everyone on Google; pick another
  `--project` (and change nothing else).
- **The script stops at "Turn on sign-in"**: that step uses a newer Firebase call. Turn sign-in on by hand ("By hand"
  step 2 below), then run the script again; it sees sign-in is on and goes on.
- **"Key creation is disabled"**: a Google account that belongs to a company may be blocked from making keys. Sign in
  to gcloud with your own Google account (`gcloud auth login`) and run the script again.
- **Publish to Acme Storage is red, saying which secrets to add**: a secret is missing or misnamed. Run the script
  again (it adds them) or see "By hand" steps 3 and 4.
- **"isn't a copy in copies.json"**: the `project` in `copies.json` doesn't match the web app's `projectId`.
- **"is for the project …, but copies.json says …"**: the web settings secret belongs to another project.
- **A permission error naming an API or `datastore`** on the first publish: in Google Cloud console › APIs & Services,
  enable the API it names, or add the role it names to `github-publish` (IAM & Admin › IAM), then re-run the job.
- **Publish to Acme Storage passes, with a note "has no emails or nightly backup"**: step 4 isn't done (or its secret
  is misnamed). That's fine for a copy that doesn't want them.
- One copy's publish failing never stops the others; fix it and push again (or re-run the job on GitHub).

## Every copy, from now on
- A merge into `main` reaches the early copies (Test and the demo; the demo alone when the frame-rate check fails)
  straight away and every client with the next
  **Publish to clients**, so a change that needs every phone updated first (the go-live checklist's "every phone
  reloads") concerns every customer from that publish on. Tell clients before a Publish to clients that needs it.
- A database change (new rules, a one-way data step) reaches every copy the same way; a data step run by hand must be
  run on each copy.

## Put a backup back (about 30 minutes)
A copy can have two backups, both kept 30 days: the **nightly export** to the `acme-warehouse-backups` bucket, and
Firestore's own **daily backup** if it was turned on (Disaster Recovery says **Disabled** if not). The nightly export
was tried on the **Test** copy on 2026-12-25: a tiny database took under a minute to save and a second to put back.

1. Tell the client's admin first: changes made since the backup are lost for the documents it puts back, and phones
   working offline send their changes again afterwards. Everyone gets their phone online until nothing is waiting to
   send, closes the map, and stays off it until step 4. To save how things are now before you start, make an export
   (Import/Export › Export to the backups bucket, a folder like `before-restore`).
2. **The whole database, from the daily backup** (the usual choice after a bad mistake): Google Cloud console › the
   project › **Firestore › Disaster Recovery** › pick the day › **Restore** › restore into a **new** database id
   (like `restore-1218`). Check it in Firestore's data viewer. To make it the live one, copy what you need back, or
   export it (Import/Export › Export to the backups bucket) and import that export into `(default)` (step 3).
3. **From a nightly export** (a few collections, or the daily backup is off): **Firestore › Import/Export ›
   Import** › **Browse** › the bucket › the night's folder (`2026-12-16`) › pick the **file** inside it that ends in
   `.overall_export_metadata` (a folder can't be picked) › **Select** › **Import**. It writes over documents with the
   same names and leaves the rest, so an item added since stays, and an item deleted since comes back. No emails are
   sent by it. Numbers go back too, so packing slip numbers given out since the backup can be given out again.
4. **Tell every phone to read everything again** (one step, here, not on the phones): **Firestore Studio** › `meta` ›
   the document `restored` (none yet: **Add document**, Document ID `restored`) › a field `at`, a string saying now, like
   `2026-12-16 8:05 PM`. It has to be different each time. Do it last, after the import says Completed. Phones with the
   map open show the restored items within seconds, the others the next time they open it online. Without it they show
   where items were before the restore for up to 7 days, because a phone asks only for items changed since it last
   looked, and a restored item carries its old time (ADR 0016).
   A phone still on a version from before 2026-12-26 doesn't know this step: reload it once online to take the new
   version.
   Then open the map: the items show where they were that night.
5. Write down in `progress/` how long it took and anything that surprised you, so these steps can be fixed.

## Give a client their own web address (about 30 minutes, plus waiting for DNS)
A copy's address is `acme-warehouse.web.app`. A client may want `map.acmestorage.com` instead.

1. Firebase console › the client's project › **Hosting › Add custom domain** › type `map.acmestorage.com` › Continue.
   Leave "Redirect" unticked.
2. Firebase shows one or two DNS records (usually a **TXT** to prove it's theirs and an **A** or **CNAME**). The client
   (or whoever runs their domain) adds them at their domain registrar. You can send them the records as shown.
3. Wait for Firebase to show **Connected** (minutes to a day). It sets up the HTTPS certificate by itself.
4. Sign-in on the new address: Firebase console › **Authentication › Settings › Authorized domains › Add domain** ›
   `map.acmestorage.com`. Without it, Google sign-in on the new address says the domain isn't authorized.
5. The `web.app` address keeps working, so nothing breaks: the alert emails still link to it
   (`functions/index.js`, `site`), and so do labels printed from it. Invites and labels printed from the new address
   use the new one. Ask people to install the map again from the new address when convenient.

## When a client leaves (offboarding)
What the service agreement promises: they get all their data, and their copy is deleted a set number of days later
(30 days unless agreed otherwise).

1. **Their data:** an admin of theirs presses **Settings › Download everything** (or you do, signed in as an admin)
   and keeps the zip: every item, shipment and bill, with `warehouse.xlsx`.
2. **Stop publishing to it:** delete its line from `copies.json` (a pull request, merged), then delete its three
   GitHub secrets (`FIREBASE_WEB_CONFIG_ACME`, `FIREBASE_SERVICE_ACCOUNT_ACME`, `RESEND_API_KEY_ACME`).
3. **Wait the agreed days**, in case they change their mind. Their site keeps working, but gets no new versions.
4. **Delete the copy:** Google Cloud console › IAM & Admin › **Settings** › **Shut down** the project
   (`acme-warehouse`). Google deletes it for good 30 days later; its backups and bucket go with it. Write the date in
   `progress/` and tell the client it's done.

**A buyout client** keeps their copy instead: in Google Cloud console › the project › IAM, add their Google account as
**Owner**, move the project's billing to their billing account, and remove yourself once they confirm. Keep its line
in `copies.json` only while they pay for updates.

## By hand, without the script
The same setup in the consoles, for when the script can't do a step (or for GK's copy, set up before it).

1. **The project.** Firebase console › **Add project** › name it, check the **project id** (edit it under the name) ›
   turn off Google Analytics › Create.
2. **Sign-in.** **Build › Authentication › Get started › Google** › Enable › choose your email as the support email ›
   Save. Then **Add new provider › Email/Password** › turn on the first switch only (not "Email link") › Save.
3. **Database and website.** **Build › Firestore Database › Create database** › Standard edition › the location ›
   **Start in production mode** › Create. **Build › Hosting › Get started**: click through without running anything.
4. **Secret 1, the web app's settings.** **Project settings** (the cog) › **Your apps** › the **web** icon `</>` ›
   nickname `Warehouse map` › leave Hosting unticked › Register app. Copy the `firebaseConfig = { ... }` part into a
   new repository secret on GitHub (Settings › Secrets and variables › Actions) named **`FIREBASE_WEB_CONFIG_ACME`**.
   (The console's whole snippet works too: the publish job keeps only the settings.)
5. **Secret 2, the publishing key.** Google Cloud console › pick the project › **IAM & Admin › Service accounts ›
   Create service account** `github-publish`, with the roles **Firebase Hosting Admin**, **Firebase Rules Admin**,
   **API Keys Viewer**, **Service Usage Consumer** and **Cloud Datastore Viewer**; for emails also **Cloud Functions
   Admin**, **Cloud Run Admin**, **Cloud Scheduler Admin**, **Eventarc Admin**, **Secret Manager Admin**, **Service
   Account User**, **Artifact Registry Administrator** and **Service Usage Admin**. Open it › **Keys › Add key ›
   Create new key › JSON**, put the file's whole text in the secret **`FIREBASE_SERVICE_ACCOUNT_ACME`**, then delete
   the file.
6. **Nightly backup** (Blaze first). **Firestore › Disaster Recovery › Edit** › tick **Daily**, retention **30 days** ›
   Save. For emails' nightly export: IAM & Admin › IAM (tick **Include Google-provided role grants**) › the **Default
   compute service account** (`<project number>-compute@developer.gserviceaccount.com`) gets **Cloud Datastore Import
   Export Admin** and **Storage Admin**.
7. **The first admin.** **Firestore Database › Start collection** › Collection ID `allowed` › Document ID: the
   admin's email, exactly, in lower case › field `admin`, type **boolean**, value **true** › Save.
8. **The list.** Add the copy's line to `copies.json` after GK's, as in step 2.10 above.
