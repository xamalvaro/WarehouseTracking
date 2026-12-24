# 2026-12-24: DR:2, emails to the company and Mark not done
- Asked (Alvaro, 2026-12-24): "Approve step 2" on the picture in the project files (`driver-dropoff/mockup-step-2.png`). Spec `docs/specs/driver-dropoff.md`, brief `docs/briefs/driver-dropoff-wave-2.md`.
- Done: the admins ticked in Settings › Email alerts get an email when a driver marks a drop-off done (90 seconds later, only if it still stands) or reports a delay (at once). **Mark not done** under **This trip** on the truck page. No emails to customers (DR:3).
- Saved data: `trips/{id}/staff/told`, written by the server part only. New rules: staff may set a mark's `done` and the trip's `doneAt` back to null.
- Chosen:
  1. A stop done with an earlier link and then marked not done was in no link once its items had shipped, which the brief didn't foresee: the truck page now says so, and **New link** has it.
  2. A new link is refused when a stop was marked not done while it was being made, or that stop would be left out of every link.
  3. The 40th email about a trip says it is the last one, as the third about a delay does. Delays leave one of the 40 for each stop's drop-off (up to 30).
  4. An email that fails to send isn't tried again: the failure shows in Settings › Email alerts.
- Reviews in fresh contexts: no way to more than the one trip, no header or HTML injection. Fixed from them: pressing and undoing without end on one link could hold up every trip's emails; delays could use up a trip's 40; a delay skipped because of a wrong press was never emailed; "make a new link" could promise a stop that is no longer on the plan; the driver's page went on saying a stop was marked done after staff had fixed it.
- Evidence: see the pull request.
- Not tested: a real email, and the 90 seconds on Google's servers (the emulator waits 3).
- Merge danger: sends real emails to the ticked admins of every copy with email set up, but only once someone sends a trip and its driver presses. The rules must be published with the app.
- Open: DR:3, emails to customers.
