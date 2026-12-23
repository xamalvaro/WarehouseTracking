# 2026-12-23: The frame-rate check passes again

- Asked (Alvaro: yes, fix it). The check had failed on every run on `main` since 2026-12-19, so only the demo was published: Test and the clients' copies got nothing.
- Cause: no single change. Versions from before it began failing measure the same with two processor cores; the zooms were always at the limit, because the browser drew the whole floor plan again during them.
- Done, what held up the frames taken out:
  - The end of the zoom back to the overview: the plan's animation stays in its end position until the next movement (`rest` in `src/app/aisle/open-views.js`).
  - The walkway, rack side and arrow light up at once instead of fading over 0.15 to 0.2 s.
  - The floor view no longer carries its own copy of the page's patterns (`#defs`) under the same ids; closing it redrew everything that uses them.
  - The soft shadow under the raised racks is plain see-through shapes (`softShade` in `src/app/map/raised-map.js`), not a blur filter, which was worked out again on every redraw. The largest saving.
  - Going back, the aisle fades out before the plan shows, so two large fades no longer run at once.
  - The 3D view moves at half a pixel per CSS pixel on a device that was late at 0.75, and is sharp again at rest.
  - Opening Scan asks the server for packing slip numbers 0.4 s later, after the sheet has opened.
- The first run on GitHub's machine failed: its machines differ in speed, and that one was slow (like 2026-12-22's).
- The 95% limit is unchanged. A view that needs the patterns uses the page's: never a second copy of `DEFS`.
- Evidence: the pull request has the numbers. Screenshots before and after look the same; the racks' shadow differs slightly, pixel for pixel.
- Merge danger: **two-way door** (movement only, no data or rules changed).
