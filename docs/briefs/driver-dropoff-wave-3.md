# Driver drop-off, wave 3: DR:3 Emails to the customer, and their Shipped tab
One thread, one branch, one pull request. It starts once DR:2 is merged. **Approved by Alvaro, 2026-12-24**, with every contact starting ticked.

Read first: `docs/specs/driver-dropoff.md`, ADRs 0018, 0021, 0025 and 0032, `standards.md`, `coding-standards.md`, what DR:2 added to `functions/`, `src/app/truck/trip.js`, `src/app/settings/customer-access.js`, `src/shippedlist.js`, `src/customer.js`, `customers`, `views` and `trips` in `firestore.rules`.

**The look:** project files, `driver-dropoff/mockup-step-3.png` (the page it was drawn from is beside it). Names and items are made up.

## The customer's email
1. Sent with the company's, after the same 90 seconds and the same check. Each customer with items on that stop is told of their own items only, worked out from `staff/items` (its `view`), never from the stop's name: a stop can be a job with several customers.
2. To each contact of that customer in Customer access whose tick is on, each in an email of their own.
3. Up to 20 items, then "…and N more". Only label and job. Never the driver's note, a delay, the plan's name, other stops or who sent the trip.
4. Replies go to the admins ticked in Settings › Email alerts, so a customer sees those addresses once they reply. With nobody ticked, the email says who to contact from Settings › Company instead of "Reply to this email", and leaves that out if none is set.
5. **Each once**, claimed in `staff/told` before sending, per stop and customer, with when and how many contacts. At most 3 emails per customer and stop, corrections counted, apart from the company's 40 a trip.
6. The company's drop-off email gains a line for each customer: "Emailed: 2 people at Acme Steel", or "Nobody at Acme Steel gets emails: call them, or add a contact in Settings › Customer access." And when items of the stop aren't shipped on the map yet: "3 of these items aren't marked as shipped on the map."
7. **Correction:** when staff mark a stop not done after its customer was emailed, those customers get the second email. The question on the truck page says so first, from `staff/told`. Marked not done before any email: nothing is sent and the question stays as DR:2 has it.

8. **What DR:2 left for this ticket** (`driverPressed` in `functions/driver-alerts.js`):
   - It stops early when nobody is ticked in Email alerts, and when a trip has had its 40 company emails. Customers are told in both cases: their emails have limits of their own (5 above).
   - It claims in `staff/told` before sending and doesn't try again. For customers, claim each contact on its own, so one that fails doesn't stop the others. A failed one is named in the company's email if that goes after it: send the customers' emails first, then the company's.
   - It ignores a mark going from done to not done. That write is what sends the correction, and only to those `staff/told` says were emailed. The driver's own Undo comes before any email, so it never sends one.
   - A stop marked not done and sent again with **New link** is another trip, with its own `staff/told`: the customer is emailed again when it is really dropped off, as the correction promised.

## The tick (Settings › Customer access, admins)
1. **Email them drop-offs** on each contact's row, saved at once. It starts ticked for everyone, contacts from before this too (Alvaro, 2026-12-24).
2. One optional field on `customers/{email}`, true or false. A contact without it is ticked. Only admins change it; the contact can read it.
3. `addCustomer` writes the whole entry, so giving a contact another customer would lose the tick: keep it. An older app's save still may; say so in the ADR.

## The Shipped tab
1. "Dropped off today 2:14 PM" on the shipment the items left in; "3 of 5 items dropped off …" when only some were. Several drop-offs of one shipment: a line each.
2. The server writes it on the customer's copy, `views/{view}/shipped/{id}`, as `drops: [{ trip stop's key, at, codes }]`, finding the copies by their items' labels among that customer's newest 50. Marked not done: that entry goes. Never the trip's id there: it is the link.
3. Items not shipped yet have no copy, so no line. That is a known limit; the company's email says it (6 above).
4. The page shows nothing when the field is missing. Dates are written by `shippedWhen`.

**Also:** `privacy.html` (these emails, and that a driver's link shows stop names and item counts), ADRs 0025 and 0032, the glossary, the guide's truck topic, a What's new file with a line for customers, the README.

**Checks, lean**
- Unit: both emails' words; a stop with two customers, each told only of their own items; the "3 of 5" line.
- `tests/functions.test.mjs`: two customers on one stop with one contact unticked; marked not done after the email sends one correction; marked before sends nothing; the Shipped copy gains and loses its line.
- Rules: a worker and a contact can't change the tick; a contact can't write `drops`.
- One browser step: an admin unticks a contact and it stays after a reload.
- Show the new checks failing once.

**Before it reaches customers:** tests use only `@example.com` and the stand-in for Resend. Never send a trial email to a real contact. Tell Alvaro how to try it with their own address as a contact on the Test copy.

**Hand back:** screenshots beside the picture, a spec review and a security review in fresh contexts (can any customer be told of another's items?), a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging:** real customers get emails from then on.
