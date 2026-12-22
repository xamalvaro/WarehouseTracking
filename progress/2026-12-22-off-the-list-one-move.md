# 2026-12-22: Taken off the list, the phone goes straight to the not-authorized page

- Why: after PR 130 merged, one browser check failed on `main` ("their phone is sent to the not-authorized page"), so the demo wasn't published. Taking someone off the list signed them out, which reloaded the page, while the same step was opening the not-authorized page: two moves at once.
- Done: `src/main.js` no longer reloads while it is sending someone away. Found while looking into the failure; it was there before PR 130.
- Evidence: 14 people taken off the list: the page also reloaded 14 of 14 times before, 0 of 14 after. CI's instant failure itself didn't come back here in those 14.
- Merge danger: **two-way door** (sign-out on the not-authorized path only; the database rules are what keep people out).
