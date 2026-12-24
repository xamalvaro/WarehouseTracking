# Driver drop-off, wave 1: DR:1 The link and the driver's page
One thread, one branch, one pull request. No emails in this ticket: those are DR:2 and DR:3.

Read first: `docs/specs/driver-dropoff.md` (the rules, the saved data and the shape are settled there), `standards.md`, `coding-standards.md`, ADRs 0018, 0020, 0021 and 0030, `src/app/truck/plans.js`, `stops.js`, `panels.js`, `kept.js`, and `plans` and `meta/trucks` in `firestore.rules`.

**The look** (approved by Alvaro, 2026-12-24): project files, `driver-dropoff/mockup-driver-phone.png` (screens 1 to 4) and screen 5 of `mockup-office-and-customer.png`. The pages they were drawn from are beside them. Use the app's own styles, theme and both Lights.

## The driver's page (`/driver/#<id>`)
1. One stop at a time: its name, its number of items, **Drop-off done** filling the space left, **Report a delay** under it, then the next stop's name.
2. **After Drop-off done:** "Acme Steel is done", the time, and **Undo, pressed by mistake** for 1 minute, then the button goes. **Go to next stop**, or after the last one, a plain "All done. You can close this page." In this ticket don't promise messages that aren't sent yet: say "The warehouse can see it now." DR:2 and DR:3 put in the picture's words.
3. **Report a delay:** how late (30 minutes, 1 hour, 2 hours or more, Not sure), why (Traffic, Truck trouble, Waiting to unload, Nobody there), an optional note up to 200 characters, and "This goes to <company> only." How late and why are both needed. Afterwards the stop shows the delay it has, and it can be reported again.
4. **Another order:** the line with the next stop is a button (44 px) that lists the stops not done yet, to pick from.
5. **No signal:** as screen 4. Use the database's own offline queue, kept across a reload. Say "Saved on this phone" only until the write is confirmed; if it is refused, say so (spec, rule 4). iPhones can't send from a closed page, so the page says to keep it open.
6. The page opened again with no signal shows the trip as it was. The map's own worker isn't for this: it would save the whole map on a driver's phone. Give `/driver/` a small worker of its own that keeps only this page's files. On a staff phone, the map's worker must leave `/driver/` alone.
7. A link that is wrong, stopped or turned off: one plain sentence, nothing about the trip. Offline and never opened before: say that it needs signal once.
8. Give Firebase a named app, so a staff member who opens the link on their own phone doesn't use the map's sign-in or its saved copy. Don't load sign-in, the map or three.js here. Say in the pull request how big the page is.
9. Names people typed are escaped. Add `noindex` and a `no-referrer` policy to the page.

## The truck page
1. **Send to driver**, once the plan is saved with no changes waiting. Otherwise it says to save the plan first. With nothing on the truck it isn't offered.
2. Its panel: a QR code (`qrcode-generator` is already here), **Share link** (the phone's own share sheet; where there is none, copy it and say so), **Turn off link** (asked first), and **This trip**: each stop in its colour as Done with the time, how late and why, or Not yet. It changes live. Where a link has stopped, say when and offer **New link**.
3. If the plan was changed since: say that the driver still has the stops from before, with **New link**.
4. It must still open after the items have shipped, as they will have by the time the driver presses anything: the pick list is then empty and the plan's items are gone. Check how the truck page behaves then, before drawing the panel.
5. Offline: a link can't be made without signal, because the driver couldn't open it. Say so.

## Saved data (one-way door)
As in the spec. Also:
- The first rules that let in someone who isn't signed in. Keep them to exactly what the spec lists, and keep `trips` out of every other rule.
- Rules tests, by who: a worker makes a trip and turns it off; someone signed out with the id reads it, marks done, undoes in time, reports a delay; the same person can't list trips, read `staff/items`, change a name, mark a stop that isn't there, undo late, add a field, write once it is off, or read once it has stopped; a customer contact gets no more than anyone with the id.
- `BACKUP_COLLECTIONS`, the demo's nightly reset and the 60-day cleanup take trips and what is under them.

**Also:** an ADR (a link instead of an account; the driver's own database file), the glossary, standard 4 naming both files, a What's new file, a line in the guide's truck topic.

**Checks, lean**
- `tests/trips.test.js`: a trip from stops (one with nothing on the truck, one with no customer), which stop is next, a wrong phone clock, when a link has stopped, a changed plan.
- One new browser file, `tests/driver.mjs`, in CI like `tests/truck.mjs`. One walk with two browsers: staff send it, a driver who isn't signed in marks a stop, undoes, marks it again, reports a delay, loses signal, marks the next, gets it back; staff see each one. Then staff turn it off and the driver sees that. Check 320 px, a phone sideways and 44 px in the same walk.
- Show the new checks failing once.

**Hand back:** screenshots beside the pictures, a spec review and a security review in fresh contexts (this is open to the internet), a `progress/` entry, "Now" left alone, retro suggestions in the four-part format, and a message to the planner's thread when it merges. **Ask Alvaro before merging.** Couldn't be checked here: a real iPhone, with signal lost and back.
