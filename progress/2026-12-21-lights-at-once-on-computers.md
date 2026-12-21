# 2026-12-21: Night and day switch at once on computers (the demo publishes again)

- Asked (Alvaro): are the updates live on the demo. Not yet: after PR 125 the frame-rate check ran to the end for the first time since PR 124, and failed on the desktop's "switching the lights" (77% of frames on time, twice; 95% needed). The code before PR 125 fails the same way here (70%).
- Done: the circle wipe (PR 124) runs on phones only (up to 700 px wide). A wider screen switches at once, as before PR 124. A fade instead was tried: 86 to 95% here, still short.
- Evidence: fps here: desktop lights 100% over 2 runs, phone 96%, "ok: 60 fps held on desktop and phone".
- Merge danger: **two-way door** (one animation on wider screens).
