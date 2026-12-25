# Weight on each axle, wave 3: WD:3 Show it on the page and the sheet
One thread, one branch, one pull request. It starts once WD:2 is merged.

Read first: `docs/specs/truck-weight.md`, `standards.md`, `coding-standards.md`, `src/axles.js`, `src/app/truck/truck-page.js`, `moving.js`, `loading.js`.

**The look** (approved by Alvaro, 2026-12-24): project files, `truck-weight/`: `mockup-axles-desktop.png` and the first two pictures in `mockup-axles-phone.png`.

**What it does**
- **Weight on each axle**, under the tiles: a bar for each axle and for the whole truck, with "11,090 of 10,000 lbs · over". The state is a word, never only a colour. Pounds are shown to the nearest 10.
- **Full truck · After stop 1 · After stop 2**, with several stops only. It opens on the full truck. A leg that is over is marked on its button, so nobody has to look for it. With many stops the row scrolls or becomes a menu; it never squeezes.
- **When something is over:** a box says which axle, by how much and which way to move heavy items. The front, steer or drive axles are over: toward the doors. The rear or trailer axles: toward the front wall. The whole truck: take something off. If only a later leg is over, it names the leg.
- **Weights missing:** "Can't tell: 2 items have no weight", with those items one tap away to enter it. Never "OK" then. What is already over is still shown.
- Moving items by hand updates it as the item lands. It stays in sight while moving, small, on a phone too.
- An estimate line: "An estimate with the usual numbers for this truck. Weigh a heavy load before the highway. A state can be stricter." For a truck with its own numbers it drops "with the usual numbers for this truck".
- **The loading sheet** gets the same numbers for the full truck, any leg that is over, and how many weights are missing. Readable in black and white, and the sheet stays one page when it was one.
- Starting to load while an axle is over asks once: "Front axle over by 1,090 lbs. Load it anyway?" It doesn't stop anyone.

**Files:** a new file in `src/app/truck/`, `truck-page.js`, `moving.js`, the sheet, `src/truck.css`, `index.html`, `tests/truck.mjs`, the guide's truck topic and a What's new file.

**Checks, lean**, on the existing path in `tests/truck.mjs`: over on the full truck with its words; a leg after a stop; a missing weight says "can't tell"; moving an item back makes it OK; the sheet has it. The long test files don't grow.

**Hand back:** as in wave 2, with screenshots on a phone and a computer, day and night. **Ask Alvaro before merging.**
