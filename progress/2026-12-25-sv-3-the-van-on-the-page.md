# 2026-12-25: SV:3, Sprinter vans on the truck page
- Asked (Alvaro, 2026-12-24: "build for both"; look approved the same day, rear doors only): the third ticket of the Sprinter van plan (`docs/specs/van.md`).
- Done: **Which truck?** lists Sprinter 2500 and Sprinter 3500, and the form has **Van**. The van is drawn in 3D, flat and on the loading sheet with its wheel wells and side door. **Side to side** is under the axles, on the sheet and in Move items. What is said about a van says "van" and "partition".
- Chosen:
  1. One function decides the words, `wordsFor` in `src/app/truck/van-words.js`; it is only given the app's own words, so a job called "Truck parts" keeps its name.
  2. The page's own names keep "truck", as in the pictures: Plan truck, Which truck?, Our trucks, Add a truck.
  3. Too heavy on one side is a warning in bold, not red, and doesn't ask before loading: it shows for about 1 load in 7. On another leg than the one on screen, it is named ("After stop 1: too heavy on the left").
  4. `VANS` is gone: all four usual trucks are in `TRUCKS`.
  5. While loading on a phone the flat view of a van is drawn smaller, or where the item goes would be under the buttons.
- Fixed on the way: a stop short because of the wheel wells said "without a place"; it says "too big to go past the wheel wells" now.
- Evidence: see the pull request.
- Not tested: a real van, a real iPhone, a real printer.
- Merge danger: **one-way door**. Once this is out vans can be saved, and a phone still on an older app leaves them out of its list and shows a saved van plan as a box truck without wheel wells (its save over it is refused; ADR 0030, point 7).
- Open: SV:4, loading through the side door, needs its own mock-up first.
