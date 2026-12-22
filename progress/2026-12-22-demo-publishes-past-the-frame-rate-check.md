# 2026-12-22: The demo publishes when only the frame-rate check fails

- Asked (Alvaro, picking "Yes" on publishing past a failed frame-rate check: "make sure these issues don't carry over to the production versions such as GK or test or any future ones"): the demo only; GK, Test and every copy added later still need the check to pass.
- Why: the frame-rate check failed on the last four merges, PR 127 (words only) twice, so nothing was published.
- Done: `copiesToPublish` takes whether the frame-rate check passed; anything but a pass leaves the demo copies. The workflow's list and publish jobs run on after a failed frame-rate check, never after a failed quick, rules or browser check. The check still shows red.
- Evidence: unit **214/214** (the copies check now covers a failed or missing result with GK, Test, a new client and a new early copy; shown failing without the rule); format check; the workflow's list step run by hand: pass gives test and demo, fail gives demo. The jobs' conditions only run on main, so the first merge is their first real run.
- Not done: why the frame rate falls short on GitHub's machines.
- Merge danger: **two-way door** (which copies a push publishes).
