# Architecture survey: 2026-12-06

Report only. Nothing below has been changed yet. Each fix becomes one ticket, done one at a time while the map keeps working.

## Safety net: flows that must never break

| Flow | Guarded by |
|---|---|
| Strangers and signed-out visitors can't read or change anything | `tests/emulator.test.js` (rules) and `tests/e2e.mjs` (gate) |
| Sign in, see the map | e2e |
| Move an item: scan item label, then rack label; undo | e2e |
| Link a blank item label, Add item here | e2e |
| Ship and undo | e2e |
| Two phones at once see each other's changes; typing isn't wiped | e2e + emulator |
| Works offline, sends changes when back | e2e |
| New version reaches phones (cache headers, update prompt) | e2e |
| Pick list, counts, CSV export | e2e |
| 60 fps on desktop and phone | `tests/fps.mjs` |
| 60-day delete removes only old shipped items | unit + emulator |

Since 2026-12-06 all of these run on GitHub on every push (`.github/workflows/tests.yml`).

## Trouble spots, ranked by risk × payoff

| # | Trouble spot | Risk | Payoff | Size |
|---|---|---|---|---|
| 1 | **The source of `src/app.js` is outside the repo.** The script and latest prototype that produced it exist only in a temporary workspace; the README points readers there. | High: can vanish any day; the next person (or agent) edits the wrong place | High | Small |
| 2 | **Tests don't run on every push.** | High: a broken change can reach `main` unnoticed | High | Small–medium |
| 3 | **Publishing depends on remembering to build.** Happened 2026-12-06: the site went live with no Firebase key. | Medium: whole site down until noticed | High | Small |
| 4 | *(Done 2026-12-08, T4.)* **"Needs a spot" has four names**, and any coworker can delete such an item, including real stock brought over from the old map. | Medium: one-way door (deletion) | Medium | Small–medium |
| 5 | *(Done 2026-12-23, ADR 0029: files in `src/app/`.)* **`src/app.js` is one 1,045-line file**: drawing, scanning, labels, pick list, counts and forms share one set of globals; 55 lines are over 300 characters. Batch 4 would make it bigger. | Medium: slow, error-prone changes for people and agents | High | Large: done in slices, one module per ticket |
| 6 | **No type checking or linter.** | Low–medium | Medium | Small to start (the small modules first) |
| 7 | **Clutter:** two old update `.zip` files in the root; old design pages next to the live prototype. | Low | Low | Tiny |
| 8 | **Known security advisories in packages** (`npm audit`: 19, 4 high, all in `@grpc/grpc-js`). Checked 2026-12-06: the built site contains no grpc code; the flagged copy (1.9.16) comes with Firebase's database library and is only used when that library runs in Node (our tests), not on phones. | Low for the live map | Low | Small: take the fix when Firebase updates; never `npm audit fix --force` |

## Proposed tickets (in order)

**T1: One source for the app code** (spot 1). *Done 2026-12-06.* Decide ADR 0005. If accepted: commit the script and latest prototype to `design/archive/`, remove the README instruction, reformat `src/app.js` once with no behavior change. Done when: full test suite passes on the reformatted file, and the README tells the truth. Two-way door.

**T2: Tests run on every push** (spot 2). *Done 2026-12-06.* Add Playwright to `package.json`; a GitHub Actions workflow runs unit, rules, browser and frame-rate tests on every push to any branch. Done when: a deliberately broken commit on a test branch shows a red check. Two-way door.

**T3: Publishing can't skip the build** (spot 3). *Skipped by Alvaro 2026-12-06; done 2026-12-07 after a deploy from a fresh clone (no `src/firebase.js`) put "Settings missing" live: `scripts/build-live.mjs`, run by `firebase deploy`.* `firebase deploy` builds first (a `predeploy` step in `firebase.json`), and the build stops with a clear message if `src/firebase.js` is missing or has no key. Done when: deploying with an empty key fails before anything is uploaded. Two-way door.

**T4: Settle "Needs a spot"** (spot 4). *Grilled 2026-12-08: spec `docs/specs/t4-needs-a-spot.md`, ADR 0009 (`needsSpot` everywhere; Bring over removed). Done 2026-12-08: no migration needed (test data only; cleared at go-live, `docs/go-live-checklist.md`).* Pick one name for code and database (proposal: status `unplaced`, shown as "Needs a spot"), migrate existing records, and decide who may delete one. One-way door (data migration): test on the emulators with a copy of live data first.

Then Batch 4 (floor-plan editor), built as its own module rather than added to `src/app.js`, and spot 5 slices as Batch 4 touches each area. *Batch 4 step 1 (racks as data, `src/racks.js`) done 2026-12-06.*
