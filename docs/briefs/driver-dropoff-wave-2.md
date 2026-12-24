# Driver drop-off, wave 2: DR:2 Emails to the company, and Mark not done
One thread, one branch, one pull request. It starts once DR:1 (PR 166) is merged. No emails to customers: that is DR:3.

Read first: `docs/specs/driver-dropoff.md`, ADRs 0021 and 0032, `standards.md`, `coding-standards.md`, `functions/index.js`, `functions/alerts.js`, `src/trips.js`, `src/dates.js`, `src/app/truck/trip.js`, `trips` in `firestore.rules`, `tests/functions.test.mjs`.

**The look:** project files, `driver-dropoff/mockup-step-2.png` (the page it was drawn from is beside it). The names and items are made up.

## Emails (the server part)
Sent to the admins ticked in Settings › Email alerts, as `requestAlert` does, in plain text with the picture's words.
1. **Drop-off:** when a mark is written as done, wait until 90 seconds after its `at`, read it again, and send only if it is still done with the same `at`. Waiting inside the function is simplest; keep its memory and number of instances small.
2. **Delay:** sent at once, when `late` differs from the last one emailed for that stop. A write that changes only `done` sends nothing about the delay. Nothing for a stop that is done by then.
3. **Each once.** Google can hand over the same event twice. What was emailed is kept in `trips/{id}/staff/told`, written by the server only and claimed in a transaction before sending: per stop, the `at` of the drop-off and the last `late` with how many. This replaces `told` on the mark in the spec: the driver can read marks, and their rules would refuse a field they don't know.
4. **Limits**, because anyone with the link can press as often as they like, and all warehouses share one email allowance: 3 delay emails per stop, 40 emails of any kind per trip. The last delay email allowed for a stop says later changes show on the truck plan only.
5. A link turned off after the press doesn't stop its email: the drop-off happened.
6. Times are in the warehouse's time zone (`ALERTS_TIME_ZONE`), never the server's: `timeWords` uses the clock of the machine it runs on. The time is `doneTime` from `src/trips.js`. A press sent much later says both: when it was done and when it came in.
7. The driver's note and all names stay plain text on one line; line breaks become spaces, in the subject too. Logs hold the trip's place in the list or counts, never its id (the id is the link), a name or a note.
8. A copy with no email setup, and the demo, send nothing, as today. The driver's page goes on saying "The warehouse can see it now", which is true on every copy.

## Mark not done (the truck page)
1. Each done stop in **This trip** has **Mark not done**, those done with an earlier link too. It is asked first, as in the picture. With no signal it says it needs a connection.
2. Anyone on the staff can. It clears `done` and keeps the delay, and clears the trip's `doneAt` in the same save. It works after the link has stopped or was turned off, but doesn't bring a link back that is off.
3. The confirmation names what it was about (standard 24): if the driver changed the stop meanwhile, ask again.
4. The driver's page then shows the stop as left to do, and a new link has it again (`nextStops` already works from what is done). Pressed done again, it is emailed again.
5. Rules: a new line for staff on `marks/{k}`, only `done` to null with `late` unchanged and `at` the database's time; staff may set `doneAt` to null. What a driver can write doesn't change.

**Also:** the 60-day cleanup deletes `staff/told` with its trip (it deletes only `staff/items` by name now). `src/trips.js` joins `SHARED` in `scripts/functions-shared.mjs`. Bring the spec and ADR 0032 up to date (what is emailed is in `staff/told`; staff can undo a stop). The glossary, a What's new file, and the README's list of what the server part sends.

**Checks, lean**
- Unit: the words of both emails, a note with a line break, the time zone, a press that came in hours later.
- `tests/functions.test.mjs`: a drop-off undone in time sends nothing; one left alone sends one email, also when the event comes twice; the fourth delay on a stop sends nothing. Make the 90 seconds a setting for tests, as `RESEND_API_URL` is.
- Rules: a worker marks a stop not done after 75 seconds; someone with only the link still can't; nobody can write `staff/told`; the cleanup takes it.
- One step added to the walk in `tests/driver.mjs`: staff mark a stop not done, and the driver sees it as left to do.
- Show the new checks failing once.

**Not in this ticket:** customer emails, the Shipped tab, a setting for which emails to get.

**Hand back:** screenshots beside the picture, a spec review and a security review in fresh contexts, a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread. **Ask Alvaro before merging:** it sends real emails to the ticked admins and changes database rules.
