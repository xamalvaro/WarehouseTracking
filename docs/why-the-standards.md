# Why the standards were added

The bug, review or correction behind each rule in `coding-standards.md`, under the rule's number. Read it when you wonder why a rule is there, or before changing or removing one; you don't need it to follow the rules. A rule that isn't listed was there from the start (2026-12-06) or needs no story.

A new rule's story goes here: the date, where it came from, and what went wrong.

## 2
- Changed 2026-12-07 (ADR 0002): customer and jobsite names are stored and shown, because they are how items are found.

## 7
- Widened 2026-12-08 after BA:2's review: an open rack form could wipe another admin's depth.
- Added 2026-12-09 after BA:4c's review: Change note put an older note back.
- Added 2026-12-17, What you track retro, from PR 83's review: an Edit details form drawn before PO was turned back on emptied it on save.

## 10
- Added 2026-12-09: two checks measured a pop-up still scaling in.

## 11
- Added 2026-12-16, QA 20 retro: the glide from the 3D view into a rack looked smooth on one machine and kept 94% of a phone's frames on time on another; only its own line showed it.

## 14
- Added 2026-12-10 after BA:6b: a hand-made sabotage didn't apply, unnoticed, and the run "proved" nothing; the unit test now refuses a sabotage line that isn't in its file exactly once.
- Added 2026-12-11 after BA:6c: a check that threw on a missing table hid four sabotages as "not caught".
- Added 2026-12-11 after FP:1: an Undo of Not found check passed in `test:prove` when Not found was never pressed.

## 16
- Added 2026-12-08: `fill` puts the whole value in at once and hid a bug that lost the cursor after one letter.
- Added 2026-12-10 after BA:5b.

## 20
- Added 2026-12-08 after BA:2b: an export done online had already saved the file maker, so the offline check passed with it missing from the offline copy.
- Numbered 20 so the numbers older notes refer to stay the same.

## 21
- Added 2026-12-08 after BA:3's review: floor storage's words spilled out of small or turned floor storage, and the only check looked at Floor A.
- Added 2026-12-10 after BA:5: a stacked load covered the job plate of the load under it, and the inside-its-shape check passed.
- Added 2026-12-10 after BA:5b: a stage zone's free floor shading lay over "Shelf 4".

## 22
- Added 2026-12-09 after BA:4c's review: the next item scanned was saved as where a load is.

## 23
- Added 2026-12-09 after BA:5a's review: a rack saved by another admin made a clean plan "changed" and took the cursor from Add's size boxes.
- Added the same day, for the SVG sizes: the walls were drawn at a negative height while "200" was typed.
- Widened 2026-12-10 after BA:5b's review: the filter bar was rebuilt on every change from another phone.

## 24
- Added 2026-12-10 after P6's review: Shorten anyway saved a length typed after the warning, and an earlier Shorten anyway skipped the next one.
- Widened 2026-12-11, SU:2 retro, from FP:2's review: Esc after a pin's spot was tapped kept the new spot.
- Widened 2026-12-13 after IW's review: Import re-checked how many rows had a place, so two rows swapping places went through.

## 25
- Added 2026-12-10 after BA:6a: a saved shelf kept the built-in "levels are a guess" flag, and the unit test passed because its data carried the flag.

## 26
- Added 2026-12-10 after BA:6a's review: the pick list crashed on an item on a shelf.
- Widened 2026-12-16 after Stored too long's review: a Needs a spot item would have been marked as needing attention but listed nowhere under it.

## 27
- Added 2026-12-10 after BA:6b's review: a count of a shelf deleted on another phone crashed the scan screen, and a label sheet switched to another shelf by itself.
- Widened 2026-12-11 after BA:6c's review: an open Find a spot kept offering a shelf turned around or deleted on another phone, and Move here stored the item on a side that was gone.

## 28
- Added 2026-12-11 after BA:6c: the new Shelf space table broke three checks written that way.

## 29
- Added 2026-12-11, SU:2 retro: after `--amber` became `--accent`, the guide's arrows kept the old name and lost their colour, and the offline pill's error colour `--bad` had never existed. No browser check sees a missing colour.

## 30
- Added 2026-12-12 after ST:1: three such checks passed whether Settings was open or not once the cards moved onto it.

## 31
- Added 2026-12-12 after ST:1: five separate paths left Settings over the map until each called `leaveSettings()`.
- Added 2026-12-12 after SU:4's review: two Esc listeners on the page run in the order they were added, so Show me's Esc also closed Settings; only a check with both open shows it.

## 32
- Added 2026-12-12 after SU:3a's review: printing rack labels wrote an admin-only document, so a worker's print was refused and lost, and no browser check saw it because the admin did the printing.

## 33
- Added 2026-12-12 after SU:3a's review: `rackSizes` knew only GK's racks, so a measured plan drew an added rack at its first size for good.

## 34
- Added 2026-12-14, II retro: moving real stock in, rows were refused for a length over 200 in, an Item # heading the import didn't know, and a missing customer or type.

## 35
- Added 2026-12-16, Storage report retro: the report first counted days stored on calendar dates while Stored too long counted whole 24-hour days, so the two disagreed.

## 36
- Added 2026-12-16, 3D fixes retro: the editor showed lifted loads and words, and the only check looked at the plan's lean.

## 37
- Added 2026-12-16, Customer requests retro: "Requested by" tags for items off the list were never deleted.

## 38
- Added 2026-12-16, Customer page polish retro: the customer page, the Storage report and "Not moved since" each wrote dates their own way, so only one showed the year when it was needed.

## 39
- Added 2026-12-18: every PR adding to the end of one shared log made any two open PRs clash there.

## 40
- Added 2026-12-18 with 39: every PR taking the next number at the top of one list made any two open PRs clash there.

## 41
- Added 2026-12-23, TP:1 retro: every plan kept the rules, but one heavy item used up the weight limit and twelve others stayed behind.

## 42
- Added 2026-12-23, TP:3 retro: with the truck page open, a dock label could have shipped what was in hand, out of sight.
- Widened 2026-12-24, TP:4 retro: a scan with the cursor on a tick box in Choose did nothing and said nothing.

## 43
- Added 2026-12-24, TP:2 retro: closing the truck page while its 3D was loading could leave it flat, with an old message, the next time it opened.

## 44
- Added 2026-12-24, TP:4 retro: reloading the map wiped the truck's stop order and ticks, because the pick list was empty for a moment.

## 45
- Added 2026-12-24, TP:6 retro, from its review: a truck plan saved offline was lost if someone else had saved it and the page was closed. Now it is kept beside theirs as "<name> (mine)". That still lost it when the map itself was closed or opened again before the signal came back, until PR 181 (2026-12-25): each save is written down on the phone until the database answers (`src/app/truck/waiting.js`, ADR 0030).

## 46
- Added 2026-12-24, TP:7 retro: the truck was built again at the start and end of every drag, and making its materials again froze a phone for about 0.2 seconds. The frame-rate check finds such a freeze; this keeps it from being made. The floor's 3D view (`src/floor3d.js`) still throws its materials away when it redraws.
