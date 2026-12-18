# When the app breaks: an email to you (about 5 minutes per copy)

What reaches you (ADR 0028):
- **An error on a phone** that the app didn't catch. The phone sends it to its copy's server part (`reportError`,
  `functions/index.js`), which writes it to that copy's Google Cloud logs as an error: "Phone error: …", with where in
  the code, which page, the browser and the account's id (never an email address or what was on the screen). A phone
  that's offline keeps up to 5 and sends them once it's back online; a phone sends at most 5 a visit.
- **A function that failed** on that copy: the nightly backup, the morning summary, a customer request's email, or a
  demo copy's sign-in and nightly reset. Google writes those to the same logs as errors by itself.

One alert per copy watches that copy's logs and emails you. At most one email every 5 minutes per copy, however many
errors come in; the email links to the log, which lists them all.

Needs: the copy's server part (`docs/new-customer.md` step 4, or a demo copy), since `reportError` is part of it. A copy
without it still works; its phones' errors aren't sent.

Cost: the logs are free up to 50 GiB a month per copy (an error is under 3 KB). Alerts are free until at least
September 2027; then $0.35 a month per alert (one per copy).

## Set it up (once per copy)
Do this for GK's copy, the demo, and each customer's copy, once its server part is published.

1. Open the Google Cloud console's **Logs Explorer** for the copy:
   `https://console.cloud.google.com/logs/query?project=<project id>` (GK: `warehousepackagetracking`).
2. Turn on **Show query** and paste this into the query box, then press **Run query**:
   ```
   severity>=ERROR
   (resource.type="cloud_run_revision" OR resource.type="cloud_function" OR resource.type="cloud_scheduler_job")
   ```
   (The functions run on Cloud Run; Cloud Scheduler also notes a nightly or morning job that failed.)
3. **Actions › Create log alert**.
   - **Alert policy name**: `<Company name>: the app broke` (for example `GK Logistics: the app broke`).
   - **Documentation** (optional): `An error on a phone or a function failed. Open the log for which.`
   - **Next** (the query is already filled in) › **Next**.
   - **Time between notifications**: **5 min**. **Incident autoclose duration**: **30 min**.
4. **Who should be notified** › **Manage notification channels** › **Email › Add new** › your email, display name
   `Alvaro` › **Save**. Back on the alert, press the refresh icon next to the list, tick that email. (The channel is
   per copy: add it once on each copy.)
5. **Save**.

## Try it (1 minute)
1. Open the copy's site, sign in, and open the browser's developer tools (F12 › **Console**).
2. Type `setTimeout(() => { throw new Error("Test the alert") })` and press Enter.
3. Within about 5 minutes you get an email from Google Cloud Alerting naming the alert. Its **View incident** link
   shows "Phone error: Test the alert". **Close incident** there (or let it close itself after 30 minutes).

If no email comes: Logs Explorer with the query from step 2 should list the test. If it isn't there, the copy's server
part isn't published (the publish job's note says so) or the phone was signed in with an account not on the list (the
server refuses those, so strangers can't set off the alert).

## Reading an error
Open the log entry and expand **jsonPayload**: `message` ("Phone error: " and what the error said), `stack` (where in the code: the file
names are the built ones, like `assets/app-1a2b3c.js`, so look for the function names), `page`, `agent` (the browser
and phone), `online` (false: it happened offline and was sent later), `at` (when, on the phone), `uid` (the account:
Firebase console › Authentication, search by User UID).
