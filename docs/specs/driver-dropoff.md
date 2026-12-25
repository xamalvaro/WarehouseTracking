# Driver drop-off (DR)
Approved by Alvaro, 2026-12-24: the plan (https://claude.ai/artifact/7YzhmNUJ3CHTuCNen9Me5j) and its look (project files, `driver-dropoff/mockup-driver-phone.png` and `mockup-office-and-customer.png`; names and items in them are made up). **Delays go to the company only** (Alvaro, 2026-12-24).

**Send to driver** on a saved truck plan makes a link for that one trip. The driver opens it on their phone, with no account, and sees one big button, **Drop-off done**, and a smaller **Report a delay**. A drop-off tells the company and that stop's customer; a delay tells the company.

## Words (into GLOSSARY.md with DR:1)
- **Trip**: one truck plan sent to a driver: its stops as they were when it was sent. Never "route" or "delivery" in code.
- **Driver**: whoever holds the trip's link. No account, never on the allowed list.
- **Driver's page**: what the link opens.
- **Drop-off**: a stop the driver marked done.
- **Delay**: how late a stop will be and why, as the driver reported it.

## Rules
1. Anyone with the link can open it, so it holds only: the company's name and theme, the plan's name, each stop's name and its number of items, and what the driver pressed. Never prices, weights, item labels, addresses, notes, contacts, the map or another trip.
2. The link's id can't be guessed (at least 128 random bits, from `crypto`), can't be listed, and sits after the `#`, so it is never in a server's log.
3. The link stops: a day after the last stop is done; 3 days after it was made; or at once with **Turn off link**. A stopped link says so in plain words and shows nothing about the trip.
4. A press made with no signal is never lost to a clock: it is kept on the phone with the time it was pressed and sent when signal is back, up to 7 days after the trip was made, unless the link was turned off. If the database refuses it, the page says it didn't send and to call the warehouse.
5. **Undo** for 1 minute after Drop-off done. Nothing is emailed before that minute is over (DR:2, DR:3).
6. Only the items **on the truck** count. A stop with none on the truck isn't in the trip.
7. A trip doesn't change when its plan does. The truck page says when they differ and offers a new link, which turns the old one off. At most one working link per plan.
8. Anyone on the staff can send a trip and turn it off. Customers never read one.
9. A drop-off doesn't ship items, tick the pick list or change an item. Shipping stays as it is.
10. The driver can do the stops in another order, or the wrong customer would be told.

## Saved data
```
trips/{id}               // read by anyone who has the id, while the link works (get only); listed by staff only
  { company, theme, name, plan, who?, stops: [{ name, n }], made, off, doneAt }
trips/{id}/marks/{k}     // k: the stop's place in stops, "0"…; what the driver pressed
  { done: ms | null, late: { min: 30 | 60 | 120 | null, why: "traffic" | "truck" | "waiting" | "nobody", note } | null, at }
trips/{id}/staff/items   // staff only, saved in the same batch: what the emails need
  { stops: [{ items: [{ id, code, job, customer, view }] }], who }
```
- `made` and `at` are the database's time. `off`: staff turned it off. `doneAt`: the database's time when the driver marked the last stop left; null again after Undo. `who` (the staff member) is in `staff/items`, never in the open part.
- `done` is the phone's time when it was pressed. A phone's clock can be wrong, so the rules take any whole number, and what is shown is `done` only when it lies between `made` and `at` (5 minutes allowed), otherwise `at`.
- Without signing in, a driver writes only `marks/{k}` (`done`, `late`, `at`, for a `k` below the number of stops) and `doneAt`. Undo (`done` back to null) is taken for 75 seconds after the `at` of the press.
- `trips/{id}/staff/told` (DR:2), written by the server only: what was emailed about each stop, so nothing is sent twice: `{ total, waits, stops: { "0": { done: the `at` of the drop-off emailed, late: the last delay emailed, lates: how many, customers, ships } } }`. DR:3's `customers` (by view key: what each was told, when, and which contacts, as hashes) and `ships` are described in `functions/driver-alerts.js`.
- Staff mark a stop not done at any time (**Mark not done**, DR:2), for a press the driver didn't undo within the minute: `done` back to null, the delay kept, `doneAt` null. It never turns a link back on. A stop done with an earlier link is then in no working link: the truck page says so, and **New link** has it (`leftOut` in `src/trips.js`).
- Trips are deleted 60 days after they were made, marks and staff part with them, by the same cleanup as plans.

## The shape
- `src/trips.js`: no page, no Firebase. A trip from a plan's stops, what a mark means, which stop is next, when a link has stopped, the words for a delay, whether a plan has changed since. Unit-tested. The driver's page, the truck page and the server part (DR:2) all use it.
- `src/sync.js` stays the only file staff screens use for the database. The driver's page must not load the map, so it has its own small one, `src/driver/link.js`: standard 4 then names both (an ADR says why).
- The driver's page is a page of its own at `/driver/` (the link: `/driver/#<id>`).

## Tickets
| Ticket | Main files | Waits on |
|---|---|---|
| DR:1 The link and the driver's page | new `src/trips.js`, `src/driver/`, `driver/index.html`; `src/app/truck/`, `src/sync.js`, `firestore.rules`, `src/backup.js`, `functions/demo.js` | nothing |
| DR:2 Emails to the company | `functions/`, `src/trips.js` | DR:1 |
| DR:3 Emails to the customer, and their page | `functions/`, Settings › Customer access, `src/customer.js`, `firestore.rules`, `privacy.html` | DR:2 |

One at a time, since each builds on the last. Each asks Alvaro before it merges: database rules are open to someone who isn't signed in for the first time, and DR:3 sends real emails to customers.

**DR:2:** `docs/briefs/driver-dropoff-wave-2.md`: a drop-off is emailed to the ticked admins 90 seconds after the press if it still stands, a delay at once, with a limit per stop and per trip; staff can mark a stop not done.
**DR:3:** each customer with items on the stop gets an email about their own items only, to their contacts, unless that contact's tick for these emails is off. Their Shipped tab says "Dropped off today 2:14 PM" on the shipment those items left in. A customer with nobody in Customer access is named in the company's email: "Nobody at Acme Steel gets emails: call them, or add a contact in Settings › Customer access." Marked not done after they were emailed: they get a correction. `docs/briefs/driver-dropoff-wave-3.md`, ADR 0032 (10 to 12).

## Left out for now
Photo, customer signature, live location, text messages, a Spanish driver's page.
