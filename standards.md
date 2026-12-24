# Standards for every agent on my code

Written by Claude with Alvaro on 2026-12-24. **Alvaro owns this file:** change what you disagree with, add what's missing. The same file is in each of my repos, so a change goes into every copy.

These are the rules every agent follows on every project of mine: my apps (Paper Nest, Glowy, the warehouse map, car leads) and client websites. Each repo also has its own `coding-standards.md` with rules for that codebase. **Where the two disagree, the repo's file wins**, because it knows the code. Where this file asks you to check with me first, that still holds.

Each rule lives in one place: a rule that belongs to every project goes here, and a repo's file keeps only what's particular to that repo. Rules are numbered so notes and reviews can point to them; add new ones at the end of their section with the next free number.

## Before you start

1. Read `PROGRESS.md` (where things stand), this file and the repo's `coding-standards.md`. Look up the rest as the work needs it: the `GLOSSARY.md` lines for the things you're changing, and the ADRs in `docs/adr/` that touch your area. If one of these files is missing, say so and offer to start it, without holding the work up for it.
2. Do things the way the project already does them (build, tests, file layout, text, naming). A second way of doing the same thing doubles what the next agent has to learn.
3. Treat old notes, other agents' warnings and your own earlier plans as things to check against the code, not as rules.
4. Finish what I asked for. Report minor side effects instead of stopping over them, and put other improvements you notice in your summary rather than in the diff, so the change stays easy to review.

## Words

5. Use `GLOSSARY.md` words everywhere: screen text, function names, database fields, tests, docs, PR text. One thing gets one name, because three names for one thing mislead every later session. A new idea gets a glossary line first.
6. Where the code still uses an older name, the glossary lists it as **Code:**. Leave it where renaming would break saved data, and use the glossary word in new code.

## Code shape

7. One module talks to each outside service (the database, a payment or SMS provider, the Sheet), and screens go through it. Then a change to that service touches one file.
8. A data field lives in the code, the database rules and a test. Add or change all three in the same change, or the rules refuse the new field in production.
9. Before writing a new calculation (days, money, sizes, dates on screen), look for one to reuse, so two screens never count the same thing two ways.
10. Strict types: TypeScript `strict: true` with no `any` (use `unknown` and narrow); Python `mypy --strict` and `ruff` clean, every function typed.
11. Lint with zero warnings. Delete a variable or function nothing uses.
12. Comments say *why*, in plain words. The code already says what.
13. Build and test scripts work on Windows, my machine: run tools through `node` or `npx` rather than `node_modules/.bin` paths, and read and write files as UTF-8.

## Data

14. Money is a whole number (cents, or whole dollars where the repo says so), because floats round wrong. The unit is in the name (`costCents`).
15. Times are stored one way per project (UTC ISO strings or `Date.now()` milliseconds). "Today", "this week" and "this month" are worked out in `America/Los_Angeles` unless the project says otherwise.
16. Data from outside (an API reply, a form, a webhook, a file someone uploads) is checked at the edge, with a schema where the language has one (zod in TypeScript), before the rest of the code uses it.
17. Where more than one person can edit the same thing, a save sends only what changed, so two people editing at once both keep their change.
18. Deleting or migrating real data can't be undone, so it waits for my yes and is tried on a copy first.

## Security and privacy

19. Secrets stay out of the repo, tests, logs and the browser bundle. Keys live in the host's settings (Vercel, Firebase, GitHub secrets, Apps Script properties). A config file that holds project settings is git-ignored, with an `.example` file beside it.
20. Who can read or write what is enforced on the server or in the database rules, because a hidden button stops nobody. Each rule has a test for who must be able to and for who must not (a stranger, a signed-out visitor).
21. Every server route checks who is signed in before it does anything else.
22. Anything a person typed is escaped before it goes into a page's HTML.
23. Logs hold ids, counts and times, not names, emails, phone numbers or what someone said or wrote.
24. Test data is made up: `@example.com` emails, 555 phone numbers, invented companies and people. Real customers, clients, family and students stay out of tests and screenshots.
25. Store only what the project needs. Sensitive things (Social Security numbers, credit scores, bank details, home addresses, photos of people) stay out unless the project's own standards say otherwise.

## Text and languages

26. Every piece of text a person sees goes through the project's translation helper, with `{name}` placeholders and a plural helper for counts, because joined-up strings can't be translated. This covers buttons, `aria-label`, `title`, placeholders and generated text too.
27. On a bilingual project, every new phrase gets its Spanish in the same change, and a missing one fails the build. Spanish is Latin American; check the repo for formal or informal and for the words our users use.
28. Names people gave things (their pets, their house, their business) are never translated.
29. Screen text is plain, short and in sentence case, with no technical words ("sync", "cache", "Firestore", "API"), because the people using these apps aren't programmers. Buttons say exactly what they do.

## Look and motion

30. Keep the project's look in every new element. A change to how something looks gets a mock-up or screenshots and my yes before it's built, because built styling and its tests are much harder to change than a mock-up.
31. Animate only `transform` and `opacity`, which don't make the browser redo the layout. Bake still drawings rather than redrawing them.
32. Motion is a setting in the app that the person controls, because many devices report reduced motion without the person knowing. With motion off, every screen still looks finished: nothing stuck halfway or skipped.
33. Works from 320 px wide to desktop with no sideways scrolling, on a phone held upright, a phone held sideways and a desktop. Tap targets are at least 44 px.
34. Decorations never cover a button, a label or the content, and nothing covers them.
35. Settings people have on without knowing it work too: dark mode, larger text, high contrast, reduced motion.

## Tests

36. Test behaviour from the outside, the way a person uses it: every new thing a person can do gets a browser check that does it through the screen. A test that restates a constant proves nothing.
37. A bug fix starts with a test that fails because of the bug.
38. A new check is shown to fail once (break the code on purpose) before it's trusted, because a check that can't fail proves nothing.
39. A check that something is hidden, gone or undone first checks that the page holding it is showing, or that it was there to begin with. Otherwise it passes when an earlier step never ran.
40. A check the run never reached is reported as "never ran", not as passing.
41. Tests use a pinned clock, or force the worst case (the longest text, the last day of the month), so they pass on any day at any time.
42. A browser run fails on any console error, page error or unhandled rejection.
43. Test the screens and modes the change can reach: phone upright, phone sideways, desktop, each language, light and dark, motion off. Where CI doesn't run the whole matrix, run it yourself before a release.
44. While you work, run the tests that cover what you're changing. Run the full suite once the work is finished, before the PR, and again after pulling in `main` if what came in touches code yours uses. A result stands until something it covers changes, and a change to documents alone needs no run. Run slow suites side by side when they don't share a port or a database. A flaky test is a bug in the test or the app; find which.
45. Look at the screenshots yourself before handing back, because automated checks miss ugliness.

## Handing back

46. Done means shown to work: tests passing after the last change, plus what you clicked through or a screenshot.
47. Your report names every change you made and anything that failed, that you assumed, or that you didn't read or test (a real iPhone, real keys, a paid service), with how I can check it. State as fact only what your test runs and tool output show.
48. Explain changes in plain words. I'm not always reading as a programmer.
49. When you estimate time, say whether it's your time or mine.
50. Work on a branch and open a pull request with the repo's template: what changed (in glossary words), evidence it works, and **merge danger**: one-way or two-way door, who breaks if it's wrong, and how closely I should review.
51. List anything I must do after merging (reload every phone, set a secret, redeploy a script), or say "nothing".
52. End every session that changed something with a log entry (rule 53): what was done, the evidence, the merge danger, and what's still open. Edit `PROGRESS.md` itself only when where things stand has changed.
53. Anything every PR adds to (a progress log, a "What's new" list) is one new file per entry, never an edit at the end of a shared file, so two open PRs don't clash.

## Releasing

54. Merging into `main` deploys, through CI, once every check passes, so changes reach `main` only through a merged PR. Deploy only what's committed.
55. After a deploy, open the live addresses and check that the new version and the right language are served.
56. A cached page or a service worker must never keep people on an old version.

## Learning from mistakes

57. After a review finding, a correction from me or a bug, ask how to stop it happening again, in this order: a check (test, lint rule, type, CI step), a line in the repo's `coding-standards.md`, a glossary line or ADR, a change to a skill.
58. A new rule states what must be true and why, in the present tense: "A form sends only the fields changed since it opened, because a form held open can overwrite someone else's newer save." The story of the bug that led to it goes in the repo's `docs/why-the-standards.md`, under the rule's number, not in the rule.
59. Before adding a rule, check that it would have helped most sessions, not just the one that hit the problem. If a check can enforce it, write the check instead.
60. A hard-to-reverse decision gets an ADR in `docs/adr/` (context, decision, consequences), so it isn't undone by someone who never saw the reason.

## Check with me first

61. These wait for my yes, even mid-task, because each one is hard to undo or reaches real people: deleting or migrating real data, sending real emails, texts or payments, changing a live domain or DNS, changing a public URL or API, merging, and a change to how something looks (rule 30). For anything else that's reversible, go ahead and tell me what you chose.

## Client websites

62. Use only real content: the client's own reviews, numbers, client logos and team. If the client doesn't have it, leave the section out or ask for it.
63. Use the client's real photos and logos, or lean on type, colour and layout. No AI images made to look like photos.
64. Every claim on the page (hours, response times, service area, years in business) comes from the client.
65. Settings like a form's destination or an analytics id are constants at the top, and empty means off, so previews never send real data.
66. A form is tested end to end: every path and error, the exact data it sends, and what arrives at the other end (the Sheet row, the email, the text).

## Stack notes

67. **Next.js:** read the version's own guide in `node_modules/next/dist/docs/` before writing code (the repo's `AGENTS.md` says so), because this version differs from what you were trained on.
68. **Firebase:** database rules are tested with the emulator, both who can and who can't. The web key is public by design; keep it limited to the project's own sites.
69. **Google Apps Script:** keep the logic in pure functions in `lib.js`, tested with Node; `Code.js` only wires them up. Reject any request without the shared secret. After a change, the web app needs a new deployment version, or the site keeps using the old one.
70. **Text messages (Twilio):** only the one module for codes sends them. Tests use a fake sender and 555 numbers, so a test never sends a real text.
