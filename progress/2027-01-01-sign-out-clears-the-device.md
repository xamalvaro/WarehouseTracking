### 2027-01-01: Sign out clears the device (QA and security ticket 7)
- Done: Sign out, Switch account and being removed from People delete the device's saved copy of the map and what the person's work left there; unsent changes are sent first, and lost only on a second press (ADR 0034). Also on the customer's page.
- Evidence: `tests/e2e/sign-out.mjs`, one sabotage line. A fresh review found seven ways it could lose work or stick; all fixed.
- Merge danger: two-way door. Wrong, it could lose unsent changes or leave someone unable to sign out; every user of the map.
- Still open: a sign-in the server ends by itself (account disabled) and copies left by sign-outs before this change aren't cleared until the next Sign out.
- Notes: Google's account chooser itself is stood in for in the browser test (this machine can't reach Google). After publishing, every phone reloads; the first sign-in after a sign-out needs a signal. Try on Test: Switch account with a real Google account, on an iPhone too.
