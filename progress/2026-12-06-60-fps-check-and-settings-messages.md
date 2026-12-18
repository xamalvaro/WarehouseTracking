# 2026-12-06: 60 fps check and settings messages

- Done: aisle view fades in instead of stretching (stretching missed frames on big screens); `tests/fps.mjs` added; the sign-in card now explains missing or wrong Firebase settings.
- Evidence: fps 98–100% of refreshes on desktop and phone; `--prove` mode fails 25 of 26 steps; browser 77/77.
- Merge danger: two-way door, all users see the new animation.
- Notes: the frame meter and the cache-header mutation check were both wrong at first and fixed (each now has a check that proves it can fail).
