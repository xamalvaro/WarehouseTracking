# 0021: A server part for emails and the nightly backup, published by GitHub like the site
Status: proposed (2026-12-16, QA wave 4 task 4C; Alvaro chose "option 1": Cloud Functions in this repository)
Context: Alvaro wants admins emailed when a customer sends a request (ADR 0020) and each morning about what needs
attention. Until now nothing ran on a server (ADR 0001). A per-copy script (Google Sheets and Apps Script) would mean
hand work for every warehouse he sells to (ADR 0015). The nightly backup (ADR 0017) is a console step per copy, and
restoring it makes a new database.
Decision: `functions/` holds Firebase Cloud Functions (2nd gen, Node 22), published by the same publish job as the site,
to every copy whose GitHub secret `RESEND_API_KEY_<ID>` (GK: `RESEND_API_KEY`) is set; a copy without it is published
as before and has no server part. Three functions: `requestAlert` (a request is created: one email), `morningSummary`
(7 am in `ALERTS_TIME_ZONE`) and `nightlyBackup` (2 am: Firestore's export of every collection to
`gs://<project>-backups/<date>/`; the bucket is made on the first run next to the database, with a rule deleting
anything over 30 days old). Emails go through Resend (free plan: 3,000 a month, 100 a day per Resend account), plain
text, from `<company name> <ALERTS_FROM>`, to the emails in `meta/alerts.to` that are admins now. Admins tick who gets
them in Settings › Email alerts; the functions note when they last sent or backed up (or why not) in the same document,
which that card shows. The summary reuses `src/model.js` (copied into `functions/shared/` before each deploy and test by
`scripts/functions-shared.mjs`), so it words Stored too long and Still here? exactly as the map does.
Consequences: Easy: a new warehouse needs no script of its own, only the hand steps in docs/new-customer.md steps 3 and 4;
every merge updates every copy's server part; a backup can be put back into the same database
(`gcloud firestore import`). Hard: each copy must be on Blaze (a $1 budget alert is part of the setup) and its
`github-publish` key needs more roles (deploying functions, schedules and secrets); one Resend account shared by many
copies shares its 100-a-day limit; the summary lists only what the server can tell from an item alone (flagged,
unknown, Stored too long, Still here?, Needs a spot, open requests), not what depends on the floor plan (too tall, too
deep, past the end), and says the map has the full list; `npx firebase deploy` by hand now publishes the server part too
(it asks for the Resend key if the copy has none: use `--only hosting,firestore:rules` there).
