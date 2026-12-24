# 2026-12-24: DR:1, the driver's page, the link and the stop list
- Asked (Alvaro, 2026-12-24): a screen for the truck driver with one button to say a drop-off is done, and a way to say it is late. They approved the plan and the look, with delays going to the company only (`docs/specs/driver-dropoff.md`, `docs/briefs/driver-dropoff-wave-1.md`).
- Done: **Send to driver** on a saved plan makes a link, as a code to point a camera at or to share. **The driver's page** (`/driver/`) needs no account: one stop at a time, **Drop-off done** with a minute to undo, **Report a delay**, and presses made with no signal are kept and sent later. **This trip** on the truck page shows each stop live, with **New link** and **Turn off link**. No emails yet (DR:2, DR:3).
- Saved data: `trips/{id}` with `marks` and `staff/items` (ADR 0032), in `firestore.rules`, the backup, the demo's reset and the 60-day cleanup.
- Chosen:
  1. The page sends the site's address with its requests, not nothing as the brief says: a Firebase key limited to the company's sites refuses a request without it (not tried on the live site).
  2. A new link leaves out the stops already done, or a customer would be told twice.
  3. A plan whose link works can't be deleted, and the 60-day cleanup leaves it too: nobody could turn the link off.
  4. A turned-off link says it is off, not when: the time isn't saved.
- Reviews in fresh contexts: no way past the one trip a link is for, and no HTML injection. Fixed from them: a phone clock set back made every tap do nothing; a weak signal wiped a half-filled delay; a press that was sent could be reported as not sent; a deleted item hid a changed plan; a new link could send a stop done a moment before; a plan could be deleted before its link had loaded; and what a screen reader hears. What was left is in ADR 0032.
- Evidence: see the pull request.
- Not tested: a real iPhone, with signal lost and back.
- Merge danger: the saved trip is a one-way door, and the rules now let someone who isn't signed in read and write one trip. Nothing changes until someone presses **Send to driver**. The rules must be published with the app.
- Open: a way for staff to undo a stop wrongly marked done (before DR:3); a limit on delay emails (with DR:2).
