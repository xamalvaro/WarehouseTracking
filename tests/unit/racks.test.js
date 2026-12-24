// Quick checks of racks: the setup, items past the end, and racks added or deleted on screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { srcFiles } from "../app-source.mjs";
import { cleanRack } from "../../src/model.js";
import {
  DEFAULT_RACK_SETUP, buildRacks, pastStretch, PAST_MIN, PAST_ROOM, newShelf, nextShelfLetter, labelLetters, newRack,
  nextLetters, addedRacks, EMPTY_RACK_SETUP, GK_RACK_SETUP,
} from "../../src/racks.js";
import { RACK_IDS } from "../../src/floorplan.js";
import { readFileSync } from "node:fs";
import { measure, rackSizes } from "../../src/layout.js";
import { planItems } from "./sketches.mjs";

// ---------- Rack setup (src/racks.js) ----------

// The tables src/app.js had written by hand until 2026-12-06. The rack setup must keep producing exactly these
// for GK, because printed rack labels carry the aisle letters and items carry the rack ids.
const OLD_FACES = {
  R1e: ["R1", "e", "A", "AB"], R2w: ["R2", "w", "B", "AB"], R2e: ["R2", "e", "C", "CD"], R3w: ["R3", "w", "D", "CD"],
  R3e: ["R3", "e", "E", "E"], R4w: ["R4", "w", "F", "F"], R4e: ["R4", "e", "G", "GH"], R5w: ["R5", "w", "H", "GH"],
};
const OLD_WALKS = [
  { id: "AB", faces: ["R1e", "R2w"] }, { id: "CD", faces: ["R2e", "R3w"] }, { id: "E", faces: ["R3e"] },
  { id: "F", faces: ["R4w"] }, { id: "GH", faces: ["R4e", "R5w"] },
];

test("racks: the rack setup rebuilds the old hand-written tables exactly", () => {
  const plan = planItems(), BY = Object.fromEntries(plan.map(o => [o.id, o]));
  const { racks, faces, walks, letters } = buildRacks(DEFAULT_RACK_SETUP, plan);
  // racks: same ids, names from the floor plan, Rack 1 longer, same three levels from the floor up
  const levels = [{ id: "bottom", name: "Bottom", clear: 90 }, { id: "middle", name: "Middle", clear: 60 }, { id: "top", name: "Top", clear: 75 }];
  assert.deepEqual(racks, Object.fromEntries(["R1", "R2", "R3", "R4", "R5"].map(id => [id, { id, name: BY[id].name, len: { R1: 1440, R4: 568, R5: 852 }[id] || 1200, levels }])));
  // rack sides: same keys in the same order, same rack, side, letter and walkway
  assert.deepEqual(Object.keys(faces), Object.keys(OLD_FACES));
  for (const [k, [rack, side, letter, walk]] of Object.entries(OLD_FACES)) assert.deepEqual(faces[k], { id: k, rack, side, letter, walk });
  // walkways: same order, names and positions as the old code worked them out
  const old = OLD_WALKS.map(w => {
    const r = w.faces.map(f => BY[OLD_FACES[f][0]]), side0 = OLD_FACES[w.faces[0]][1];
    const x = w.faces.length === 2 ? (r[0].x + r[0].w + r[1].x) / 2 : side0 === "e" ? r[0].x + r[0].w + 22 : r[0].x - 22;
    return { ...w, name: w.faces.map(f => OLD_FACES[f][2]).join(" · "), x, y: r.reduce((a, b) => a + b.y + b.h / 2, 0) / r.length };
  });
  assert.deepEqual(walks, old);
  assert.deepEqual(letters, ["A", "B", "C", "D", "E", "F", "G", "H"]);
  assert.deepEqual(RACK_IDS, ["R1", "R2", "R3", "R4", "R5"]);
});

test("racks: each rack keeps its own copy of its levels", () => {
  const { racks } = buildRacks(DEFAULT_RACK_SETUP, planItems());
  racks.R1.levels[0].clear = 1;
  assert.equal(racks.R2.levels[0].clear, 90);
  assert.equal(DEFAULT_RACK_SETUP.racks[0].levels[0].clear, 90);
});

test("racks: a broken rack setup is refused with a plain reason", () => {
  const plan = planItems(), base = DEFAULT_RACK_SETUP;
  const withRacks = f => ({ ...base, racks: base.racks.map(r => f(r) || r) });
  assert.throws(() => buildRacks(withRacks(r => r.id === "R2" && { ...r, sides: { w: "A", e: "C" } }), plan), /each used once/);
  assert.throws(() => buildRacks(withRacks(r => r.id === "R2" && { ...r, sides: { w: "b", e: "C" } }), plan), /single capital letters/);
  assert.throws(() => buildRacks(base, plan.filter(o => o.id !== "R5")), /not on the floor plan/);
});

test("racks: walkways are worked out from where the racks stand on the floor plan", () => {
  const walksOf = plan => buildRacks(DEFAULT_RACK_SETUP, plan).walks.map(w => w.id);
  const moved = (id, f) => planItems().map(o => (o.id === id ? { ...o, ...f(o) } : o));
  assert.deepEqual(walksOf(planItems()), ["AB", "CD", "E", "F", "GH"]);
  // Rack 4 moved next to Rack 3: E and F now face each other, and G is now far from H.
  assert.deepEqual(walksOf(moved("R4", () => ({ x: 470 }))), ["AB", "CD", "EF", "G", "H"]);
  // Racks in a different order: Rack 3 moved west of Rack 2 (Rack 1 out of the way) pairs E with B.
  const swapped = moved("R1", () => ({ x: 900 })).map(o => (o.id === "R3" ? { ...o, x: 214 - 46 - 80 } : o));
  assert.deepEqual(walksOf(swapped).slice(0, 3), ["D", "EB", "C"]);
  // A side across from a rack side with no aisle (Rack 1's west side) has a walkway of its own.
  assert.deepEqual(walksOf(moved("R2", () => ({ x: 82 - 46 - 80 }))).slice(0, 3), ["B", "C", "A"]);
  // Too far apart (more than 160 across), or not alongside each other (lengths don't overlap): a walkway each.
  assert.deepEqual(walksOf(moved("R1", () => ({ x: 214 - 48 - 161 }))).slice(0, 3), ["A", "B", "CD"]);
  assert.deepEqual(walksOf(moved("R1", () => ({ x: 214 - 48 - 160 }))).slice(0, 2), ["AB", "CD"]);
  assert.deepEqual(walksOf(moved("R2", () => ({ y: 57 + 310 + 5 }))).slice(0, 4), ["A", "B", "C", "D"]);
  // A rack in between blocks the view: Rack 5 moved between Rack 3 and Rack 4.
  const p = moved("R4", () => ({ x: 470 })).map(o => (o.id === "R5" ? { ...o, x: 400, y: 132 } : o));
  assert.ok(!walksOf(p).includes("EF"));
  // Racks touching (or nearly): no room to walk, so no shared walkway.
  assert.deepEqual(walksOf(moved("R2", () => ({ x: 130 + 23 }))).slice(0, 2).sort(), ["A", "B"]);
  assert.deepEqual(walksOf(moved("R2", () => ({ x: 130 + 24 }))).slice(0, 1), ["AB"]);
  // Any rack on the floor plan blocks the view, even one the rack setup doesn't list yet.
  const extra = [...planItems(), { id: "R6", kind: "rack", name: "Rack 6", x: 160, y: 57, w: 20, h: 200 }];
  assert.deepEqual(walksOf(extra).slice(0, 2).sort(), ["A", "B"]);
  // A rack with no aisle on either side is refused with a plain reason, not a crash.
  const noSides = { racks: DEFAULT_RACK_SETUP.racks.map(r => (r.id === "R3" ? { ...r, sides: undefined } : r)) };
  assert.throws(() => buildRacks(noSides, planItems()), /Rack R3 has no aisle/);
  // Each rack side is in exactly one walkway, whatever the plan.
  for (const plan of [planItems(), p, moved("R1", () => ({ x: 900 }))]) {
    const { faces, walks } = buildRacks(DEFAULT_RACK_SETUP, plan);
    assert.deepEqual(walks.flatMap(w => w.faces).sort(), Object.keys(faces).sort());
  }
});

// ---------- Past the end of the rack (P6) ----------
test("the past-the-end stretch is long enough for the item furthest past the end, and absent when none is", () => {
  assert.equal(pastStretch(1000, []), 0);
  assert.equal(pastStretch(1000, [{ at: 900, run: 100 }]), 0, "ending exactly at the end isn't past it");
  assert.equal(pastStretch(1000, [{ at: 980, run: 40 }]), PAST_MIN, "a little past: the stretch is still wide enough for its words");
  assert.equal(pastStretch(1000, [{ at: 1090, run: 40 }, { at: 990, run: 40 }]), 130 + PAST_ROOM, "the furthest one decides, with room to spare");
  assert.equal(pastStretch(1000, [{ at: 1200.5, run: 40 }]), 241 + PAST_ROOM, "whole inches, rounded up");
});

// ---------- Racks added and deleted on screen (SU:3a) ----------

const rackItem = (id, x) => ({ id, kind: "rack", name: "Rack " + id.slice(1), x, y: 60, w: 40, h: 400 });
test("added racks: built from meta/racks like the built-in ones, letters left side first; never throws", () => {
  const plan = [rackItem("R1", 100), rackItem("R2", 240)];
  const saved = { R1: newRack({ e: "A" }, 1200, 3), R2: newRack({ w: "B", e: "C" }, 960, 4) };
  const b = buildRacks(EMPTY_RACK_SETUP, plan, saved);
  assert.deepEqual(Object.keys(b.racks), ["R1", "R2"]);
  assert.deepEqual(b.letters, ["A", "B", "C"]);
  assert.equal(b.racks.R2.len, 960);
  assert.deepEqual(b.racks.R2.levels.map(l => [l.name, l.clear]), [["Level 1", 60], ["Level 2", 60], ["Level 3", 60], ["Level 4", 60]]);
  assert.equal(b.racks.R2.levelsGuess, true);
  assert.deepEqual(b.walks.map(w => w.id), ["AB", "C"], "walkways worked out from where they stand, as for GK's");
  // Not on the plan (deleted): not built. A clash (two admins at once) or a broken entry: left out, never a throw.
  assert.ok(!buildRacks(EMPTY_RACK_SETUP, [plan[0]], saved).racks.R2);
  const clash = buildRacks(EMPTY_RACK_SETUP, plan, { ...saved, R2: newRack({ w: "A" }, 960, 3) });
  assert.ok(clash.racks.R1 && !clash.racks.R2);
  assert.ok(!buildRacks(EMPTY_RACK_SETUP, plan, { ...saved, R2: { ...saved.R2, sides: {} } }).racks.R2);
  assert.ok(!buildRacks(EMPTY_RACK_SETUP, plan, { ...saved, R2: { ...saved.R2, sides: { w: "b" } } }).racks.R2);
  // GK's built-in racks: an entry without kind "rack" is only their sizes, never a new rack.
  assert.deepEqual(Object.keys(addedRacks({ R1: { len: 900, levels: [] }, S1: newShelf("J"), R7: newRack({ w: "Q" }, 960, 3) })), ["R7"]);
});

test("added racks: the next letters skip I, L, O, every shelf's, and racks on the plan or with printed labels", () => {
  const none = new Set();
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, {}, 2, none), ["A", "B"]);
  const saved = { R1: newRack({ e: "A" }, 1200, 3), S1: newShelf("B"), R2: newRack({ w: "C", e: "D" }, 1200, 3) };
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, saved, 2, new Set(["R1", "R2", "S1"])), ["E", "F"]);
  // Rack 2 deleted before its labels were printed: C and D are given back. Printed: never given again.
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, saved, 2, new Set(["R1"])), ["C", "D"]);
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, { ...saved, R2: { ...saved.R2, printed: true } }, 2, new Set(["R1"])), ["E", "F"]);
  // A deleted shelf keeps its letter (ADR 0013) whether on the plan or not.
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, { S1: newShelf("A") }, 1, none), ["B"]);
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, {}, 3, none).concat(nextLetters({ racks: [], shelves: [] }, Object.fromEntries("ABCDEFGHJK".split("").map(x => [x, newShelf(x)])), 3, none)).filter(c => "ILO".includes(c)), []);
  // A new shelf doesn't take a rack's letters either.
  assert.equal(nextShelfLetter(EMPTY_RACK_SETUP, saved, new Set(["R1", "R2", "S1"])), "E");
  // Not enough left: null.
  const full = Object.fromEntries("ABCDEFGHJKMNPQRSTUVWXY".split("").map((c, i) => ["S" + i, newShelf(c)]));
  assert.equal(nextLetters(EMPTY_RACK_SETUP, full, 2, none), null);
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, full, 1, none), ["Z"]);
  // GK's built-in racks and shelves keep their letters.
  assert.deepEqual(nextLetters(GK_RACK_SETUP, {}, 1, none), ["Q"]); // after GK's racks A to H and shelves J to P
  // A label of a deleted rack whose labels were printed is still read (it says to take them down).
  assert.ok(labelLetters(EMPTY_RACK_SETUP, { R2: { ...saved.R2, printed: true } }).includes("C"));
});

test("added racks: read back from meta/racks with their letters and printed; broken sides refused", () => {
  const r = { ...newRack({ w: "A", e: "B" }, 1200, 3), printed: true, depth: 42 };
  assert.deepEqual(cleanRack(r), r);
  const { printed, levelsGuess, ...plain } = r;
  assert.deepEqual(cleanRack(plain), plain, "nothing added that wasn't saved (standard 25)");
  assert.deepEqual(cleanRack({ ...r, sides: { w: "a", e: "B", x: "C" } }).sides, { e: "B" });
  assert.equal(cleanRack({ ...r, sides: {} }), null);
  assert.equal(cleanRack({ ...r, sides: "AB" }), null);
});

test("added racks: a deleted rack whose letters went to another (gone) is never built and holds nothing", () => {
  const plan = [rackItem("R1", 100), rackItem("R3", 240)];
  const saved = { R1: { ...newRack({ w: "A", e: "B" }, 1200, 3), gone: true }, R3: newRack({ w: "A", e: "B" }, 1200, 3) };
  const b = buildRacks(EMPTY_RACK_SETUP, plan, saved);
  assert.ok(!b.racks.R1 && b.racks.R3, "the rack that has the letters now is built, the gone one isn't (going back to an older plan)");
  assert.deepEqual(nextLetters(EMPTY_RACK_SETUP, { R1: saved.R1 }, 1, new Set(["R1"])), ["A"]);
  assert.equal(cleanRack(saved.R1).gone, true);
});

test("added racks on a measured plan: drawn from their own length, depth and sides (review of SU:3a)", () => {
  const plan = [
    { id: "WALL", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 1000, h: 500, lengthFt: 100, widthFt: 50, measured: true },
    rackItem("R1", 100),
  ];
  const { racks } = buildRacks(EMPTY_RACK_SETUP, plan, { R1: { ...newRack({ w: "A", e: "B" }, 600, 3), depth: 42 } });
  const sizes = rackSizes(racks, EMPTY_RACK_SETUP);
  assert.deepEqual(sizes.R1, { len: 600, depth: 42, sides: 2 });
  const r = measure(plan, sizes).find(i => i.id === "R1");
  // 10 units a foot: 600 in = 50 ft = 500 units long; 2 × 42 in = 7 ft = 70 units wide.
  assert.equal(r.h, 500);
  assert.equal(r.w, 70);
});

// ---- Retro 2026-12-12 (SU:3a): racks come from the built tables ----
// Racks are added on screen on a new copy, so code that lists racks from the built-in setup (DEFAULT_RACK_SETUP.racks)
// misses them (SU:3a's review: rackSizes did, and a measured plan drew added racks at their first size for good).
// Outside src/racks.js, reading a setup's racks list needs a "built-in only:" comment on the line or the one above it.
test("the built-in rack list is read outside src/racks.js only where marked built-in only", () => {
  const files = srcFiles().filter(f => f !== "src/racks.js");
  let seen = 0;
  for (const f of files) {
    const lines = readFileSync(new URL("../../" + f, import.meta.url), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/\b(?:DEFAULT_RACK_SETUP|GK_RACK_SETUP|EMPTY_RACK_SETUP|setup)\.racks\b/.test(l)) return;
      seen++;
      assert.ok(/built-in only/.test(l) || /built-in only/.test(lines[i - 1] || ""), `${f}:${i + 1} reads the built-in racks without "built-in only:": ${l.trim()}`);
    });
  }
  assert.ok(seen >= 5, "found the places that read it");
});
