# The demo copy for buyers (9C)

A copy of the map that anyone can try with **Try the demo** on its sign-in screen: a sample warehouse with made-up
items, where every visitor is the same admin. Every night at 3 AM (Pacific) everything goes back to the sample, and
sign-ins made there are deleted. The tour ends with a small sample file to import (6 items, `src/demofile.js`), so a
visitor has items of their own to try things with. Under Try the demo, **Client**, **Driver** and **Billing** open those
views at once. No emails. How it works: ADR 0026. The sample itself: `src/demo.js`.

## Make it (about 20 minutes, on your computer)
Before you start: the three tools in `docs/new-customer.md` › "Before you start" (Node, gcloud, gh), signed in.

1. Pick a project id nobody else has, like `gk-warehouse-demo` (it is also the address: `gk-warehouse-demo.web.app`),
   and the name shown at the top, like `Sample Storage Co`.
2. See what the script will do (calls nothing):
   ```
   node scripts/new-copy.mjs --demo --id=demo --project=gk-warehouse-demo --name="Sample Storage Co" --location=us-west2 --dry-run
   ```
3. The same without `--dry-run`. Go through **"First real run" below while it runs**: this is the script's first run
   against real Google and GitHub accounts.
4. Blaze with a $1 budget alert: `docs/new-customer.md` step 3, items 1 and 2. Then **run the same command again**: it
   turns on what Try the demo needs (Functions, Scheduler, the IAM Credentials API) and gives the server's account its
   roles.
5. Commit the changed `copies.json` on a branch, open a pull request, merge it. The **Publish to Sample Storage Co** job
   publishes the site and the demo's server part.
6. Open `https://gk-warehouse-demo.web.app` and press **Try the demo**. The first press writes the sample (a few seconds).

## If Try the demo says "The demo couldn't open"
Google Cloud console › the demo project › **Logging › Logs Explorer**, search `Try the demo`. The usual causes:
- `iam.serviceAccounts.signBlob` / "Permission denied … signBlob": the server's account lacks **Service Account Token
  Creator**, or the **IAM Service Account Credentials API** is off. Run the script again (step 4).
- The function isn't there (Functions in Firebase console is empty): the publish job's last step failed, usually because
  Blaze wasn't on yet. Re-run the job on GitHub's Actions tab.
- "403 … not allowed to invoke": an organization policy blocks public functions. Use a personal Google account's
  project (no organization).

## Under a company Google Workspace (found on the first real run, 2026-12-17)
A project made with a Workspace account (not a plain Gmail one) has organization policies that a personal project
doesn't. In Google Cloud console, pick the organization, give yourself **Organization Policy Administrator** (IAM &
Admin › IAM), then pick the demo project › IAM & Admin › **Organization Policies** and override, for this project only:
- **Disable service account key creation** (and its "(managed)" twin if shown): Enforcement **Off**. Otherwise step 10
  stops with "Key creation is disabled".
- **Domain restricted sharing**: **Allow All**. Otherwise Try the demo is refused ("403 … not allowed to invoke").

The publish job's "Could not build the function due to a missing permission on the build service account" is the same
cause; the script now gives that account **Cloud Build Builder**, so run it again (or give the role by hand:
`gcloud projects add-iam-policy-binding <project> --member=serviceAccount:<project number>-compute@developer.gserviceaccount.com --role=roles/cloudbuild.builds.builder`)
and re-run the publish job.

## First real run of the setup script (PR 88, never run against real accounts)
Tick each as it goes; note anything that differs in the PR or the progress notes, so the script and
`docs/new-customer.md` can be fixed.

- [ ] **Signed in**: step 1 names your Google account and `xamalvaro/WarehouseTracking`. (`gh auth login` with the
      account that owns the repository; `gcloud auth login` with your own Google account, not a company one.)
- [ ] **Project created** (step 2). If it says the id is taken, pick another `--project` and change nothing else.
- [ ] **Services on** (step 3): can take a minute or two the first time.
- [ ] **Firebase project and web app** (steps 4 and 5): Firebase console shows the project and a web app named
      "Warehouse map".
- [ ] **Sign-in (step 6), the least sure step**: it uses a newer Firebase call (`provisionFirebaseApp`). Check in
      Firebase console › Authentication › Sign-in method that **Google** and **Email/Password** are both on (not "Email
      link"). If the step stops: turn both on by hand (`docs/new-customer.md` › "By hand" step 2) and run the script
      again; it sees they are on and goes on. Note the error it gave.
- [ ] **Database** (step 7) in the location given; **Hosting** (step 8) shows the site.
- [ ] **Publishing account and key** (steps 9 and 10): GitHub › Settings › Secrets › Actions shows
      `FIREBASE_WEB_CONFIG_DEMO` and `FIREBASE_SERVICE_ACCOUNT_DEMO`. No `key.json` left anywhere on your computer.
- [ ] **Run it a second time** with the same command: every step says "already" and nothing is made twice.
- [ ] **On Windows** (if that is the computer used): run it in PowerShell and in cmd. Watch for a step that fails with
      a quoting error around `--name` (the company name has a space) or `"(default)"` (the database step). gcloud on
      Windows is a `.cmd` file, so the script runs it through the shell there: that path has never run.
- [ ] **Blaze and the second run** (step 4 above): the last steps say "services on, roles given", not "skipped".
- [ ] **First publish**: "Publish to Sample Storage Co" is green, its last step publishing two functions (`demoSignIn`,
      `demoReset`), not the emails.
- [ ] **Try the demo** opens the map as "Demo visitor", with 269 items on racks and Settings › People listing the
      made-up staff.
- [ ] **The next morning**: change something in the demo the day before (add an item; the company and People are locked), and check it
      is back to the sample the next day. Firebase console › Functions › `demoReset` › Logs shows "Demo reset: …".
