# 2026-12-07: T3 merged, but main's run failed one browser check (not published)

- PR 5 (T3) merged; GitHub's run on `main` failed "someone taken off the allowed list is sent to the not-authorized page" (P5's check; T3 changed no app code; the same check passed on the pull request and every run before). **Publish was skipped**, so T3's deploy step hasn't had its first real run yet, and the live site is whatever was last deployed by hand.
- Couldn't reproduce: that scenario run alone 12 times redirected every time (300–400 ms), and 10 more tries taking Carl off the list at different moments during his start-up also redirected. Theory ruled out: the change arriving inside the page's start-up.
- Done: the check now prints what Carl's page was doing when it fails (page, connection state, whether the change reached it), shown working with the redirect turned off on purpose. If it fails again, that output names the cause.
