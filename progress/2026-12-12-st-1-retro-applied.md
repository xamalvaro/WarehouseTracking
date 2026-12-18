# 2026-12-12: ST:1 retro applied

- Alvaro: add the retro checks to PR 38, without running the tests again (everything had passed). Done: `npm run test:prove -- --only=<tag>` (breaks only the sabotage lines with that text in their name; `sabotaged(read, list)` takes a list); **coding standard 30** (a "doesn't see" check first proves its page or card is showing) and **31** (a screen covering the map leaves through one function every "show it on the map" path calls). Not run: `--only` itself (syntax checked only); no app code changed.
