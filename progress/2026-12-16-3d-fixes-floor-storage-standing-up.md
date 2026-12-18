# 2026-12-16: 3D fixes, floor storage standing up

- Asked (Alvaro, with a screenshot): the Back wall word and a package overlapping or too far apart, walls clipping through racks, "any other visual bugs", floor storage 3D too. Then: why the left side leans more than the right; the dashed lines on top of boxes; a look for loads placed elsewhere.
- Done: words above the back wall rise only over what pokes above it there (`overWall`); walls drawn under what stands up in 3D (flat unchanged); loads in floor storage and pinned loads stand up (`loadSides`), stacked ones on the one below, no dashes in 3D; narrow racks' plates as wide as their number; each top leans away from the building's middle (`leanAt`), so both halves lean evenly and the side facing the middle shows (Rack 2 now shows Aisle C).
- Review (fresh context): the editor showed lifted loads and words in 3D, tall stacks could draw out of order, words lifted in zoomed plans, load sides missing from the word check. All fixed.
- Evidence: unit **182/182**, browser **963/963** (2 new checks: floor loads standing, walls under racks / Back wall word on the wall), layout **320/320**, 2 sabotage lines. Screenshots OKed by Alvaro.
- Merge danger: **two-way door** (drawing only, CSS and SVG; no data). Blast radius: the map's look in 3D on every phone.
