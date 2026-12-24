# 2026-12-24: The first tap in 3D no longer freezes

- Follows "One freeze no longer fails the frame-rate check". On `main` the phone's glide out of 3D missed again in one run of three (one frame of 117 ms), so it wasn't only a one-off.
- Cause found: the first tap on a load or rack side draws the pin for the first time, and the browser has to prepare that shape. Measured: 50 to 90 ms on 9 of 9 first taps before, none of 9 with the pin drawn in advance. The check didn't measure that tap, and started measuring the glide right after it.
- Done: the pin is drawn once with the 3D view's first frame, out of sight under the floor (`src/floor3d.js`). `tests/fps.mjs` measures the tap as its own step: 88 to 94% on the version before, 97% (desktop) and 100% (phone) now.
- **Not proven:** that this wait made the 384 ms and 117 ms freezes on GitHub. It sat right before that step, and now can't run into it. The 285 ms freeze while turning on the desktop is not explained.
- Merge danger: **two-way door** (the 3D view's drawing and the check, no data or rules changed).
