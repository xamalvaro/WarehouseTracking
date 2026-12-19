# 2026-12-19: Overview and header tidy-up (UI review T5)

- Asked (Alvaro, 2026-12-18: "I honestly like all the changes, both UI and UX"; 2026-12-19: "R1-R4 is good drop R5"). Brief T5 in project files `ui-review/build-split.md`: visual 1, 2, 3, 4, 6, 10, 12, then the removals R1 to R4 that apply to the overview and header. Run beside T1 to T4 and T6 in their own threads.
- Done:
  - **1** On a phone the setup checklist is one line (bar, "Setup · 7 of 9 done" which opens every step, the next step, Show me); the floor plan's hint is hidden and its tools sit in one row that scrolls sideways.
  - **2** One **Flat · Tilted · 3D** switch beside "Floor plan" replaces the 3D toggle and the 3D view button (`#viewFlat`, `#tilt`, `#open3d` kept as ids). Flat or Tilted closes the 3D view. Glossary: the raised map is now **Tilted**. Tour step words changed.
  - **3** The tiles go first: above the checklist and floor plan on a phone, at the top of the right column on a desktop. Held sideways they stay after the floor plan (QA 12's "plan in the top 45%").
  - **4** Search's filters sit in one row that scrolls sideways on phones.
  - **6** Held sideways, an aisle's title, its buttons (scrolling) and the walkway chips share one row, the subtitle hidden. Rows that scroll sideways fade at the edge with more to see (`edgeFade`).
  - **10** The not-authorized page uses the phone's Lights and the company's theme as the map last showed them (the sign-in screen already did). Its theme lines are copied from `src/style.css`; the themes unit test checks they match.
  - **12** Desktop overview cards keep their own height.
  - **R1** The "1 customer request waiting" line is gone; the Pick list button's "· 1 request" stays.
  - **R2** The Space card's and Fill card's explanations fold under "How is this worked out?" (each kept open across redraws, `st.spaceHow`). Warnings (no depth, check this) stay visible.
  - **R3** One light button in the header (a moon while the lights are on, a sun at night). **Larger text** and **Lights follow this phone** are ticks in the account menu under "This phone".
  - **R4** The floor plan's hint says Tap on a touch screen and goes for good on this phone once an aisle or shelf is opened (`ns-hint`).
  - Not done here: R2 for Settings blurbs (T6) and the Count intro (left for Count's owner); R5 dropped by Alvaro.
- Tests changed, not added (project rule): the 3D and 3D view checks use the switch; the Lights checks use the button and the menu tick; the phone checklist check reads the one line (under 130 px, was about 290); the layout check now also clips a row that scrolls sideways at its sides (it flagged chips scrolled out of view as covered). The 3D view's Full screen check waits for the model to settle after the resize (it read the view mid-resize on this branch twice). One unit assertion added to the themes test (not-authorized page's colours); shown failing with one colour changed.
- Evidence, after the last change and a rebase on main: unit **213/213**, browser **1,182/1,182**, new copy **136/136**, layout **354/354** (every size, light and dark). Format check. Earlier run: the SU:4 phone Show me check failed once when the welcome tour opened first, then passed (timing, not this change).
- Merge danger: **two-way door** (layout and words only; no data or rules change).
