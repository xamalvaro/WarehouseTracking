# 0017: Backups: Firestore's nightly backup, and Download everything when a customer wants a copy
Status: accepted (2026-12-15, Alvaro)
Context: There was no automatic backup; Export to Excel (items only, by hand) was the only copy. Every Firebase backup
and file storage needs the Blaze plan (Cloud Storage buckets since 3 February 2026). The repository is public, so
backups can never be GitHub files or Actions artifacts: they would show customer names and jobs (ADR 0002). Customers
want their own copy now and then (monthly, every 6 months), not every day. Costs were worked out in the plan "Nightly
backups: plan and Blaze costs" (15 December 2026): all options are well under $1 a copy a month at 10,000 items.
Decision: Every copy is on Blaze with Firestore's built-in daily backup, kept 30 days, turned on once in the Google
Cloud console (docs/new-customer.md step 4b). No nightly job of ours, no bucket, no extra key. Admins have **Download
everything** on Settings: a .zip with warehouse.xlsx to read and data.json, every document exactly as the database
holds it (`{ "$timestamp": "…Z" }` for database times, to the millisecond), read fresh from the database on each
press. The Excel file's Shipped sheet comes from that read too (a phone keeps only 8 days of shipped items).
Consequences: Easy: nothing of ours runs at night or can break the backup; a customer's own copy costs one read per
document per press and is theirs to keep. Hard: restoring the nightly backup makes a new database that the copy must
be pointed at (or items copied back); putting data.json back needs a Restore tool we haven't built; a new collection
or meta document must be added to `BACKUP_COLLECTIONS` / `BACKUP_META` in `src/backup.js` (a unit test compares them
with `firestore.rules`). The .zip is stored, not compressed: about 2 KB an item. Everything is built in the browser's
memory in one go: fine for thousands of items, untried past about 20,000 (a phone may run out of memory, and History
passes Excel's 1,048,576 rows near 20,000 items with 50 moves each); a big copy would need it read and written in parts.
Update (2026-12-16, ADR 0021): a copy with the server part set up also exports its whole database every night to its
own bucket, kept 30 days, which can be put back into the same database. The Disaster Recovery backup (step 4b) can stay
on beside it.
