# 2026-12-24: One freeze no longer fails the frame-rate check

- Asked (Alvaro: fix the frame-rate check). It failed once on `main` (225415f) on "gliding from 3D into a rack side": one freeze of 384 ms on the phone, then a rerun with every frame on time. The next run on `main` passed.
- Where that freeze came from: **not known**. It never came back in 52 recorded runs of the whole check (42 on six GitHub machines, 10 here) or 249 repeats of the 3D steps on GitHub.
- Shown by experiment: pausing the test browser's graphics process for 300 ms gives the same pattern, one long task as long as the pause. With no graphics chip the page waits for each 3D frame's picture (`ReadPixels`).
- Why it failed the check: all runs' frames were judged together, so one freeze that long sank a step even with a perfect rerun (87%, and 91% had there been a third run).
- Done: `tests/fps.mjs` runs a device twice more when a step misses and judges each step on its middle run. The 95% limit is unchanged. A step that misses in one run only is named in the log with its worst frame.
- What it gives up: a real freeze that shows in only one run of three passes, with that line in the log.
- Merge danger: **two-way door** (the check only, nothing in the app).
