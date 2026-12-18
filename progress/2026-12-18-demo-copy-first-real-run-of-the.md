# 2026-12-18: Demo copy, first real run of the setup script (9C follow-up)

- Alvaro ran `new-copy.mjs --demo` on Windows (PowerShell) with a Workspace Google account: steps 1 to 9 worked, a second run said "already" everywhere. Found: the Workspace's organization policies block publishing keys (step 10) and public functions, and keep the Cloud Build role from the compute account, so the demo's functions failed to build in the publish job.
- Fixed: the script now gives the compute account **Cloud Build Builder** with the demo and backup roles; step 10's message names the policy override; `docs/demo.md` has "Under a company Google Workspace". Unit tests pass; no new checks (a role in a list).
