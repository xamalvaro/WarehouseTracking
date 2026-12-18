# 2026-12-11: Rules: only a verified email gets in

- Done (Alvaro: "add the sign-in fix"): `verified()` in `firestore.rules` (the sign-in's `email_verified` is true; every Google account's is); `allowed()` and the read of your own allowed-list entry use it. An account made some other way (Email/Password) with a listed person's address gets nothing, admin or not, and the app sends it to the "not authorized" page (its access check reads the floor plan and is refused). README and go-live checklist step 1 say so; keeping Google as the only sign-in method is still on the checklist.
- Evidence: rules **26/26** (new: "an unverified account with a listed person's email gets nothing, not even as an admin"), unit 124/124, browser **643 passed, 0 failed** (run after the rules change), format check.
- Shown failing: the new rules test failed on the old rules ("Missing expected rejection": the unverified account read its allowed-list entry).
- Merge danger: two-way (rules only; revert to undo). Blast radius: **everyone's access**: if anyone signs in with a Google account whose email isn't verified, they would be locked out (not expected: Google accounts are verified). After it publishes, sign in on a phone once to confirm (go-live checklist step 5).
- Not tested: the real Google sign-in (the tests use the emulator's pretend Google accounts, verified).
