# 2026-12-22: iPhones answer taps sooner; Fastest

- Asked (Alvaro): the app runs about a quarter of a second slower on an iPhone 13 Pro than on a Pixel 11 Pro; make it at least 10 times faster.
- Why it was slow:
  - Search's writing was 15 px. An iPhone zooms the page in on a box under 16 px and leaves it zoomed, and Safari holds every tap on a zoomed page for 350 ms in case a second one follows (webkit.org, "More Responsive Tapping on iOS").
  - Safari redraws each part of the page that starts to move, so the first frame of every zoom, slide or fade came late, then the move itself ran (up to 1.3 s into a rack).
  - Soft card shadows took about a third of the time to draw a screen; holding the page still behind a pop-up, or putting the map out of reach under Settings, redrew the whole page first.
- Done: every box on a touch screen has 16 px writing; `touch-action: manipulation` on the page (pinching still zooms); the map's mouse-over marks are for a mouse only. **Fastest** in Settings › Animations on this phone, where iPhones and iPads start: no moves, no soft shadows, and work nobody sees waits until the new screen shows (`afterPaint` in `src/motion.js`). Other phones keep Always on, and can pick Fastest.
- Evidence: Safari's engine (WebKitGTK 2.52, no graphics chip, 447 px wide), tap to finished, before and after: into a rack 1,358 to 86 ms, Floor A 1,406 to 96, back to the map 751 to 99, turn around 315 to 61, Settings 231 to 78 (leaving 233 to 57), Flat 527 to 65, lights 754 to 130, pick list 200 to 68, a filter 215 to 96, an item 97 to 62, a letter in search 75 to 51. Doing nothing reads 33 on the same clock (two frames), so the short ones can't get 10 times faster. Unit 214, browser 1,210, layout 364 and new copy 136 checks pass; `test:prove --only="iPhone speed"` caught 4 of 4.
- Not tested: a real iPhone. The 350 ms wait only exists there, so it isn't in the numbers above.
- Merge danger: **two-way door** (one phone setting and styles; tests).
