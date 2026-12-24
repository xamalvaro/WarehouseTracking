// Quick checks of square feet: the building, racks, shelves and free floor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRack } from "../../src/model.js";
import { normalize, planProblems, spaceOf, MAX_FT } from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";
import {
  rackSpace, spaceReport, goodDepth, MAX_DEPTH, shownSpace, freeFloorWords, storageFreeWords,
} from "../../src/space.js";
import { toXlsx } from "../../src/xlsx.js";
import { spaceSheet } from "../../src/export.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import { rankSpots, shelfRun } from "../../src/racks.js";
import { sketch, rounded, sketchRacks, sqftRow } from "./sketches.mjs";

// ---------- Real size and space in square feet (BA:1) ----------

test("space: no square feet until both of the building's real length and width are entered", () => {
  assert.equal(spaceOf(sketch({})), null);
  assert.equal(spaceOf(sketch({ lengthFt: 200 })), null);
  assert.equal(spaceOf(normalize(SKETCH_LAYOUT).items), null); // GK's plan before BA:5a: no size entered
});
test("space: square feet come from the drawing's share of the real building", () => {
  const s = spaceOf(sketch());
  assert.equal(s.building, 20000);
  assert.equal(Math.round(s.byId.b2), 400);
});
test("space: a tenant area drawn on top of another takes that space; same names add up", () => {
  const s = spaceOf(sketch());
  assert.deepEqual(rounded(s.tenant), [["Acme", 6000], ["Beta", 2400]]);
  assert.equal(Math.round(s.tenantTotal), 8400);
  assert.equal(Math.round(s.byId.a1), 6000);
});
test("space: zones are not usable; only the part inside the walls counts", () => {
  const s = spaceOf(sketch());
  assert.deepEqual(rounded(s.notUsable), [["Office", 2800], ["Charging", 400]]);
  // Dragged wholly outside the walls: not part of the building, so no row and no square feet.
  const out = spaceOf([...sketch(), { id: "x", kind: "area", name: "Yard", x: 200, y: 0, w: 10, h: 10, fill: false, color: "#8a9499", lx: .5, ly: .5 }]);
  assert.ok(!out.notUsable.some(r => r.name === "Yard") && !("x" in out.byId));
  assert.equal(Math.round(s.notUsableTotal), 3200);
});
test("space: the real size is kept with the walls; a broken one is dropped", () => {
  const W = items => normalize({ items }).items[0];
  assert.deepEqual([W(sketch()).lengthFt, W(sketch()).widthFt], [200, 100]);
  for (const bad of [0, 0.5, -5, MAX_FT + 1, "200", NaN]) assert.ok(!("lengthFt" in W(sketch({ lengthFt: bad, widthFt: 100 }))), String(bad));
});
test("space: half a size, or one out of range, can't be saved", () => {
  const items = normalize(SKETCH_LAYOUT).items, walls = extra => items.map(i => (i.kind === "building" ? { ...i, ...extra } : i));
  assert.deepEqual(planProblems(walls({ lengthFt: 300, widthFt: 180 })), []);
  assert.match(planProblems(walls({ lengthFt: 300 })).join(" "), /both the real length and width/);
  assert.match(planProblems(walls({ lengthFt: 300, widthFt: 0 })).join(" "), /between 1 and/);
  assert.match(planProblems(walls({ lengthFt: 0.5, widthFt: 180 })).join(" "), /between 1 and/);
  // Something a number box can't read ("1e") is kept as NaN, so Save says what's wrong instead of dropping it.
  assert.match(planProblems(walls({ lengthFt: NaN })).join(" "), /between 1 and/);
});
test("space: GK's sketch plan: JK is only its own rectangle; the four zones are not usable", () => {
  const items = normalize(SKETCH_LAYOUT).items.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
  const s = spaceOf(items), JK = items.find(i => i.name === "JK");
  assert.deepEqual(s.tenant.map(r => r.name), ["JK", "24hrOffice", "HumRo"]);
  assert.deepEqual(s.notUsable.map(r => r.name), ["Office space", "Truck pickup", "Forklift charging", "Dock 4 loading"]);
  // Nothing is drawn on top of JK any more, so all of its rectangle counts.
  assert.equal(Math.round(s.byId[JK.id]), Math.round((JK.w * JK.h * 300 * 180) / (950 * 576)));
});

// ---- BA:2 rack space and floor space ----

test("rack space: shelf area on every level; used is length used × depth, each side capped at the rack's length", () => {
  const s = rackSpace(sketchRacks());
  assert.deepEqual(s.racks.filter(r => r.depth).map(sqftRow), [["Rack X", 80, 30, 50], ["Rack Y", 36, 18, 18]]);
  assert.deepEqual(s.racks[0].levels.map(sqftRow), [["Bottom", 40, 30, 10], ["Top", 40, 0, 40]]);
  assert.deepEqual([Math.round(s.total), Math.round(s.used), Math.round(s.free)], [116, 48, 68]);
  assert.equal(Math.round(s.floor), 76);
});
test("rack space: levels with the same name add up across racks, in the order they first appear", () => {
  assert.deepEqual(rackSpace(sketchRacks()).levels.map(sqftRow), [["Bottom", 40, 30, 10], ["Top", 76, 18, 58]]);
});
test("rack space: a rack with no depth is listed as missing and left out of the totals", () => {
  const s = rackSpace(sketchRacks());
  assert.deepEqual(s.missing, ["Rack Z"]);
  assert.equal(s.racks[2].total, null);
  // With a depth of 12 in (1 ft) it counts: 10 ft × 1 ft = 10 sq ft, 10 in used → 10 × 12 / 144.
  const t = rackSpace(sketchRacks(12));
  assert.deepEqual(t.missing, []);
  assert.equal(Math.round(t.total), 126);
  assert.equal(t.used, 48 + (10 * 12) / 144);
});
test("rack depth: whole inches from 12 to the most a rack can be", () => {
  for (const ok of [12, 42, MAX_DEPTH]) assert.ok(goodDepth(ok), String(ok));
  for (const bad of [0, 11, 42.5, MAX_DEPTH + 1, "42", NaN, null, undefined]) assert.ok(!goodDepth(bad), String(bad));
});
test("floor space: the building minus racks' floor, shelves, tenant space and not usable", () => {
  const r = spaceReport(sketch(), sketchRacks(null).slice(0, 2));
  assert.equal(Math.round(r.plan.shelvesTotal), 200);
  assert.equal(Math.round(r.floor), 8124);
});
test("floor space: unknown until the building's size and every rack's depth are in; never below 0", () => {
  assert.equal(spaceReport(sketch({}), sketchRacks(null).slice(0, 2)).floor, null);
  assert.equal(spaceReport(sketch(), sketchRacks(null)).floor, null); // Rack Z has no depth
  const huge = [{ id: "H", name: "Rack H", len: 4000, depth: 120, levels: [{ id: "t", name: "Top", used: [0] }] }];
  assert.equal(spaceReport([{ ...sketch()[0], lengthFt: 10, widthFt: 10 }], huge).floor, 0);
});
test("floor space: a shelf under an area, or two overlapping shelves, aren't counted twice", () => {
  // Shelf under Acme (x 0..40): already tenant space. Shelf 2 overlaps Shelf 1 by x 55..60, y 20..25 (25 units).
  const items = [...sketch(),
    { id: "S9", kind: "shelf", name: "Shelf 9", x: 10, y: 40, w: 10, h: 5 },
    { id: "S2", kind: "shelf", name: "Shelf 2", x: 55, y: 20, w: 10, h: 5 }];
  // Shelf 1 (50) + Shelf 2 (50) − overlap (25) = 75 square units → 300 sq ft.
  assert.equal(Math.round(spaceOf(items).shelvesTotal), 300);
});
test("rack depth: read back from the database when good; broken or missing means not entered", () => {
  const r = extra => cleanRack({ len: 1200, levels: [{ id: "top", name: "Top", clear: 75 }], ...extra });
  assert.equal(r({ depth: 42 }).depth, 42);
  for (const bad of [undefined, null, 0, 42.5, MAX_DEPTH + 1, "42"]) assert.ok(!("depth" in r({ depth: bad })), String(bad));
});
test("rack space: per-level lines ignore capitals and leave out levels with no name", () => {
  const s = rackSpace([
    { id: "A", name: "Rack A", len: 144, depth: 12, levels: [{ id: "t", name: "Top", used: [0] }, { id: "x", name: " ", used: [0] }] },
    { id: "B", name: "Rack B", len: 144, depth: 12, levels: [{ id: "t", name: "top ", used: [144] }] }
  ]);
  assert.deepEqual(s.levels.map(sqftRow), [["Top", 24, 12, 12]]);
  assert.equal(Math.round(s.total), 36); // the unnamed level still counts in its rack and the total
});

test("space as shown: an area's share of the building is from its exact square feet, as on the card before BA:2b", () => {
  // Walls 100 × 10 units, real size 100 × 10 ft = 1,000 sq ft, 1 unit = 1 sq ft. Tenant area 24.6 × 1 = 24.6 sq ft:
  //   shown 25 sq ft, but 2.46% of the building (the card says 2%, not 3%). The Total row: 25 of 1,000 = 2.5%.
  const plan = [{ id: "W", kind: "building", name: "W", x: 0, y: 0, w: 100, h: 10, lengthFt: 100, widthFt: 10 },
    { id: "a", kind: "area", name: "Acme", x: 0, y: 0, w: 24.6, h: 1, fill: true }];
  const S = shownSpace(spaceReport(plan, []));
  assert.deepEqual(S.tenant.rows.map(r => [r.name, r.sqft, +r.of.toFixed(6)]), [["Acme", 25, 0.0246]]);
  assert.deepEqual([S.tenant.total, S.tenant.of], [25, 0.025]);
});
test("space as shown: rounded once, so a rack adds up its levels and free is sq ft minus used", () => {
  // One rack 100 in long, 13 in deep, one side, three levels, 50 in used on each:
  //   each level 100 × 13 / 144 = 9.03 → 9; used 50 × 13 / 144 = 4.51 → 5; free 4.
  //   Rack: 27 sq ft, used 15 (5 + 5 + 5; rounding the exact 13.54 would say 14), free 12.
  const lv = id => ({ id, name: id, used: [50] });
  const S = shownSpace(spaceReport([], [{ id: "Q", name: "Rack Q", len: 100, depth: 13, levels: [lv("Bottom"), lv("Middle"), lv("Top")] }]));
  assert.deepEqual(S.racks[0].levels.map(l => [l.total, l.used, l.free]), [[9, 5, 4], [9, 5, 4], [9, 5, 4]]);
  assert.deepEqual([S.racks[0].total, S.racks[0].used, S.racks[0].free], [27, 15, 12]);
  assert.deepEqual([S.rackTotal.total, S.rackTotal.used, S.rackTotal.free], [27, 15, 12]);
  assert.equal(S.building, null);
});

test("free floor (BA:5b): floor space less floor space used, as on the Space card; why it isn't known; never below 0", () => {
  // The sketch and the two racks with a depth, Floor A (800 sq ft) and one load of 60 × 60 in (25 sq ft) on it, and On the
  // floor – other 72 × 48 in (24 sq ft). Floor space used: 25 + 24 = 49 sq ft.
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 },
    loads = [{ floor: "A", l: 60, w: 60 }, { floor: "OTHER", l: 72, w: 48 }, { floor: "OTHER", l: 48, w: 40, stacked: true }],
    plan = [...sketch(), f],
    S = shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), loads)),
    floor = S.split.find(r => r.name === "Floor space").sqft;
  assert.ok(floor > 1000);
  assert.deepEqual(S.freeFloor, { sqft: floor - 49, why: null, other: { used: 24, loads: 2, awayUsed: 24, away: 2 } });
  // No loads anywhere: all of floor space is free, and no On the floor – other line.
  assert.deepEqual(shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2))).freeFloor, { sqft: floor, why: null, other: null });
  // Not known: the building's size not entered; a rack's depth missing (Rack Z); in a measured plan, a shape's size missing.
  assert.deepEqual(shownSpace(spaceReport([...sketch({}), f], sketchRacks(null).slice(0, 2), loads)).freeFloor,
    { sqft: null, why: "building", other: { used: 24, loads: 2, awayUsed: 24, away: 2 } });
  assert.equal(shownSpace(spaceReport(plan, sketchRacks(null), loads)).freeFloor.why, "depth");
  const m = plan.map(i => (i.kind === "building" ? { ...i, measured: true } : i));
  assert.equal(shownSpace(spaceReport(m, sketchRacks(null).slice(0, 2), loads)).freeFloor.why, "sizes");
  // More used than there is floor space: 0, never below.
  const big = [{ floor: "OTHER", l: 12 * 400, w: 12 * 400 }];
  assert.equal(shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), big)).freeFloor.sqft, 0);
});
test("free floor's words (BA:5b): the total, about on a sketch plan, why it isn't known, and the On the floor – other line", () => {
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 },
    other = [{ floor: "OTHER", l: 72, w: 48 }, { floor: "OTHER", l: 144, w: 120 }],
    plan = [...sketch(), f],
    words = (items, racks, loads) => freeFloorWords(shownSpace(spaceReport(items, racks, loads))),
    S = shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), other)),
    n = S.freeFloor.sqft.toLocaleString("en-US");
  // A sketch plan: about. Two loads on the floor – other: 24 + 120 sq ft.
  assert.deepEqual(freeFloorWords(S), { total: `about ${n} sq ft free floor`, other: "Less 144 sq ft for 2 loads on the floor – other (not on the map)" });
  assert.equal(words(plan, sketchRacks(null).slice(0, 2), other.slice(0, 1)).other, "Less 24 sq ft for 1 load on the floor – other (not on the map)");
  // Pinned (FP:2): on the map, so left out of the line; every one pinned: no line.
  assert.equal(words(plan, sketchRacks(null).slice(0, 2), [{ ...other[0], pinned: true }, other[1]]).other, "Less 120 sq ft for 1 load on the floor – other (not on the map)");
  assert.equal(words(plan, sketchRacks(null).slice(0, 2), other.map(l => ({ ...l, pinned: true }))).other, "");
  // None there: no line. A measured plan: no "about".
  assert.equal(words(plan, sketchRacks(null).slice(0, 2), []).other, "");
  const m = plan.map(i => (i.kind === "building" ? { ...i, measured: true } : { ...i, lengthFt: 10, widthFt: 10 }));
  assert.match(words(m, sketchRacks(null).slice(0, 2), []).total, /^[\d,]+ sq ft free floor$/);
  // Not known: why, and no Other line (there's no total to take it from).
  assert.deepEqual(words([...sketch({}), f], [], other), { total: "Free floor: building size not entered", other: "" });
  assert.deepEqual(words(plan, sketchRacks(null), other), { total: "Free floor needs every rack's depth", other: "" });
  assert.equal(words(plan.map(i => (i.kind === "building" ? { ...i, measured: true } : i)), [], other).total, "Free floor needs every size");
  // A floor storage's row in the list: free, about on a sketch plan, overfull by how much, size not known.
  assert.equal(storageFreeWords({ sqft: 1402, free: 1313 }, true), "1,313 sq ft free");
  assert.equal(storageFreeWords({ sqft: 800, free: 762 }, false), "about 762 sq ft free");
  assert.equal(storageFreeWords({ sqft: 400, free: -225 }, true), "overfull by 225 sq ft");
  assert.equal(storageFreeWords({ sqft: null, free: null }, true), "size not known yet");
});

// ---- BA:6c: shelf space, Find a spot's order, free shelf space on the plan ----
// Shelves worked out by hand (144 sq in = 1 sq ft; a shelf has one side):
//   Shelf 1: 73 in long, 24 deep, 4 levels (still a guess). Each level 73 × 24 / 144 = 12.17 → 12; total 48.
//     Level 1: 40 in used → 40 × 24 / 144 = 6.67 → 7, free 5. Level 2: 100 in used, capped at 73 → 12, free 0.
//     Levels 3 and 4: nothing. Shelf 1: 48, used 19, free 29; used % from the exact numbers: 18.83 / 48.67.
//   Shelf 3: 145 in long, 24 deep, 2 levels, nothing on it: each 145 × 24 / 144 = 24.17 → 24; total 48, free 48.
//   Shelf space total: 96, used 19, free 77. Racks, the building split and floor space don't change.
const sketchShelves = () => [
  { id: "S1", name: "Shelf 1", len: 73, depth: 24, guess: true, levels: [
    { id: "l1", name: "Level 1", used: [40] }, { id: "l2", name: "Level 2", used: [100] },
    { id: "l3", name: "Level 3", used: [0] }, { id: "l4", name: "Level 4", used: [0] }] },
  { id: "S3", name: "Shelf 3", len: 145, depth: 24, levels: [
    { id: "l1", name: "Level 1", used: [0] }, { id: "l2", name: "Level 2", used: [0] }] },
];
test("shelf space (BA:6c): length × depth on every level, used capped at the shelf's length; worked out by hand", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(24).slice(0, 2), [], sketchShelves()));
  assert.deepEqual(S.shelves.map(s => [s.name, s.total, s.used, s.free, !!s.guess]), [["Shelf 1", 48, 19, 29, true], ["Shelf 3", 48, 0, 48, false]]);
  assert.deepEqual(S.shelves[0].levels.map(l => [l.name, l.total, l.used, l.free]), [["Level 1", 12, 7, 5], ["Level 2", 12, 12, 0], ["Level 3", 12, 0, 12], ["Level 4", 12, 0, 12]]);
  assert.ok(Math.abs(S.shelves[0].usedOf - (40 * 24 + 73 * 24) / 144 / ((73 * 24 * 4) / 144)) < 1e-9);
  assert.deepEqual([S.shelfTotal.total, S.shelfTotal.used, S.shelfTotal.free], [96, 19, 77]);
});
test("shelf space (BA:6c): shelves change nothing in rack space, the levels across racks or the building split", () => {
  const without = shownSpace(spaceReport(sketch(), sketchRacks(24).slice(0, 2))),
    withS = shownSpace(spaceReport(sketch(), sketchRacks(24).slice(0, 2), [], sketchShelves()));
  assert.deepEqual([withS.racks, withS.rackTotal, withS.levels, withS.split], [without.racks, without.rackTotal, without.levels, without.split]);
  assert.deepEqual([without.shelves, without.shelfTotal], [[], null]);
});
test("excel (BA:6c): the Space sheet has a Shelf space table after rack space, with the card's numbers", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(24).slice(0, 2), [], sketchShelves()));
  const v = values(readXlsx(toXlsx([spaceSheet(S)])).sheets[0]);
  const at = v.findIndex(r => r[0] === "Shelf space"),
    rack = v.findIndex(r => r[0] === "Rack space");
  assert.ok(at > rack && rack >= 0, "Shelf space comes after Rack space");
  assert.deepEqual(v[at], ["Shelf space", "Level", "Sq ft", "Used", "Free", "Used %"]);
  assert.deepEqual(v[at + 1].slice(0, 5), ["Shelf 1", "All levels (levels: check this)", 48, 19, 29]);
  assert.deepEqual(v[at + 2].slice(0, 5), ["Shelf 1", "Level 4", 12, 0, 12]);
  const tot = v.findIndex((r, i) => i > at && r[0] === "Total");
  assert.deepEqual(v[tot].slice(0, 5), ["Total", "", 96, 19, 77]);
});
test("find a spot (BA:6c): shelves first, then racks; best first in each; at most 2 per rack side or shelf", () => {
  const s = (face, shelf, score) => ({ F: { id: face, shelf }, score });
  const all = [s("R1e", false, 0), s("R1e", false, 1), s("R1e", false, 2), s("S1f", true, 9), s("S3f", true, 5), s("R2w", false, 3), s("S1f", true, 8), s("S1f", true, 7)];
  assert.deepEqual(rankSpots(all, 6).map(x => [x.F.id, x.score]), [["S3f", 5], ["S1f", 7], ["S1f", 8], ["R1e", 0], ["R1e", 1], ["R2w", 3]]);
  assert.deepEqual(rankSpots(all, 2).map(x => x.F.id), ["S3f", "S1f"]);
  assert.deepEqual(rankSpots([s("R1e", false, 4), s("R1e", false, 2)], 6).map(x => x.score), [2, 4]);
});
test("free shelf space on the plan (BA:6c): inches along, as seen by someone standing on the side it is reached from", () => {
  const wide = { x: 100, y: 50, w: 80, h: 10 },
    tall = { x: 0, y: 0, w: 10, h: 80 };
  // 160 in long drawn 80 units long: half a unit an inch. From the front, inch 0 is at the left; from the back, right.
  assert.deepEqual(shelfRun(wide, "f", 160, 20, 60), { x: 110, y: 50, w: 20, h: 10 });
  assert.deepEqual(shelfRun(wide, "b", 160, 20, 60), { x: 150, y: 50, w: 20, h: 10 });
  // Drawn taller than wide: reached from the left, inch 0 at the top; from the right, at the bottom.
  assert.deepEqual(shelfRun(tall, "f", 160, 20, 60), { x: 0, y: 10, w: 10, h: 20 });
  assert.deepEqual(shelfRun(tall, "b", 160, 20, 60), { x: 0, y: 50, w: 10, h: 20 });
});
