// Quick checks of the measured floor plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize, byId, turn, planProblems, spaceOf, feetPerUnit, measure, stretch, turnMeasured, unmeasured, overlaps,
  rackSizes, sizeLocked, goodSize, isMeasured, SIZED,
} from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";
import { DEFAULT_RACK_SETUP, buildRacks } from "../../src/racks.js";
import { spaceReport, shownSpace, freeFloorWords, floorUse, countedPlan, MEASURE_WORDS } from "../../src/space.js";
import { toXlsx } from "../../src/xlsx.js";
import { spaceSheet } from "../../src/export.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import { sketch, rounded, sketchRacks } from "./sketches.mjs";

// ---------- Measured floor plan (BA:5a, ADR 0012) ----------

// A small measured plan, sketched by hand before writing the code:
//   Walls x 0..100, y 0..20 as drawn, real size 200 × 100 ft: measured, they become 100 × 50 units (100 : 50 = 200 : 100),
//   and one unit is 2 ft both ways. Acme (tenant) 40 × 30 ft → 20 × 15 units. Shelf 6 × 2 ft → 3 × 1. A rack 240 in
//   (20 ft) long, 30 in deep, two sides: 5 ft across → 2.5 × 10 units.
const mplan = () => [
  { id: "W", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 100, h: 20, lengthFt: 200, widthFt: 100 },
  { id: "a1", kind: "area", name: "Acme", x: 10, y: 4, w: 30, h: 8, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "S1", kind: "shelf", name: "Shelf 1", x: 60, y: 10, w: 10, h: 2 },
  { id: "R1", kind: "rack", name: "Rack 1", x: 80, y: 2, w: 4, h: 6 },
  { id: "D1", kind: "dock", name: "Loading zone", x: 50, y: 19, w: 10, h: 1 },
];
const mracks = { R1: { len: 240, depth: 30, sides: 2 } };

test("Use GK's measured sizes: the live site's sketch plan becomes the built-in measured plan, names kept", async () => {
  const { useBuiltIn, DEFAULT_LAYOUT } = await import("../../src/layout.js");
  const R = rackSizes({});
  // GK's plan as saved before BA:5a, with the building's size typed (as on the live site), JK renamed by an admin, and
  // a zone added since.
  const live = normalize(SKETCH_LAYOUT).items.map(i =>
    i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i.id === "t1" ? { ...i, name: "JK Inc" } : i);
  live.push({ id: "A1", kind: "area", name: "Pallet return", x: 600, y: 360, w: 40, h: 40, fill: false, color: "#8a9499", lx: .5, ly: .5 });
  const out = useBuiltIn(live, R), byId = id => out.find(i => i.id === id);
  assert.equal(isMeasured(out), true);
  // JK: 45.5 × 110 ft = 5,005 sq ft (its lease is about 5,000), not the sketch's 2,936; the name stays.
  assert.deepEqual([byId("t1").lengthFt, byId("t1").widthFt, byId("t1").name, byId("t1").ftGuess], [45.5, 110, "JK Inc", undefined]);
  // Dock 4 loading isn't real (BA:5a): gone. The added zone stays, its size a "check this" start.
  assert.equal(byId("LZ4"), undefined);
  assert.equal(byId("A1").ftGuess, true);
  assert.deepEqual(unmeasured(out, R).guess.map(i => i.id), ["A1"]);
  // Everything else is exactly the built-in plan.
  const want = measure(normalize(DEFAULT_LAYOUT).items, R);
  for (const b of want) {
    const a = byId(b.id);
    assert.deepEqual({ ...a, name: b.name }, b, b.id);
  }
});
test("measured plan: turning it on stretches the walls to the building's shape and keeps every place relative to them", () => {
  const before = mplan(), after = turnMeasured(before, mracks), W = after[0];
  assert.equal(W.measured, true);
  assert.deepEqual([W.x, W.y, W.w, W.h], [0, 0, 100, 50]);
  assert.equal(feetPerUnit(after), 2);
  // Each item's top stays the same share of the way down the walls; across nothing moves.
  for (const b of before.slice(1)) {
    const a = after.find(i => i.id === b.id);
    assert.equal(a.x, b.x, b.id);
    assert.ok(Math.abs((a.y - W.y) / W.h - (b.y - 0) / 20) < 1e-3, b.id);
  }
  // The dock (no size) stretches with the walls: 1 unit → 2.5.
  assert.equal(after.find(i => i.id === "D1").h, 3); // never thinner than a dock can be (3)
  // No size yet: needs the building's size first.
  assert.equal(turnMeasured(mplan().map(i => (i.id === "W" ? { ...i, widthFt: undefined } : i)), mracks), null);
});
test("measured plan: shapes with no size get their drawn size in feet, marked check this", () => {
  const after = turnMeasured(mplan(), mracks), a = after.find(i => i.id === "a1"), s = after.find(i => i.id === "S1");
  // Acme 30 × 8 units drawn; stretched 8 → 20 down; 2 ft a unit: 60 × 40 ft.
  assert.deepEqual([a.lengthFt, a.widthFt, a.ftGuess], [60, 40, true]);
  assert.deepEqual([s.lengthFt, s.widthFt, s.ftGuess], [20, 10, true]);
  assert.deepEqual(unmeasured(after, mracks).guess.map(i => i.id), ["a1", "S1"]);
  // A sketch plan has nothing to measure.
  assert.deepEqual(unmeasured(mplan(), mracks), { size: [], depth: [], guess: [] });
});
test("measured plan: feet and plan units both ways; a shape is drawn at its real size", () => {
  const items = measure(mplan().map(i => (i.id === "W" ? { ...i, measured: true } : i.id === "a1" ? { ...i, lengthFt: 40, widthFt: 30 } : i.id === "S1" ? { ...i, lengthFt: 6, widthFt: 2 } : i)), mracks);
  const fpu = feetPerUnit(items), a = items.find(i => i.id === "a1"), s = items.find(i => i.id === "S1");
  assert.equal(fpu, 2);
  assert.deepEqual([a.w, a.h], [20, 15]);
  assert.deepEqual([s.w, s.h], [3, 1]);
  assert.deepEqual([a.w * fpu, a.h * fpu], [a.lengthFt, a.widthFt]);
  assert.deepEqual([a.x, a.y], [10, 4]); // its place doesn't change
  // A sketch plan isn't measured: drawn as dragged, whatever sizes it holds.
  assert.equal(feetPerUnit(mplan()), null);
  assert.equal(measure(mplan(), mracks)[1].w, 30);
});
test("measured plan: a rack is drawn from its length, depth and sides; with no depth it keeps its width", () => {
  const on = mplan().map(i => (i.id === "W" ? { ...i, measured: true, h: 50 } : i));
  const r = measure(on, mracks).find(i => i.id === "R1");
  assert.deepEqual([r.w, r.h], [2.5, 10]); // 30 in × 2 sides = 5 ft across; 240 in = 20 ft down; 2 ft a unit
  const one = measure(on, { R1: { len: 240, depth: 30, sides: 1 } }).find(i => i.id === "R1");
  assert.equal(one.w, 1.25);
  const none = measure(on, { R1: { len: 240, depth: null, sides: 2 } }).find(i => i.id === "R1");
  assert.deepEqual([none.w, none.h], [4, 10]);
  assert.deepEqual(unmeasured(on, { R1: { len: 240, depth: null, sides: 2 } }).depth.map(i => i.id), ["R1"]);
  // From the rack setup and the racks as saved: GK's Rack 1 has one side, Rack 2 two.
  const rs = rackSizes({ R1: { len: 1440, depth: 50 }, R2: { len: 1200 } });
  assert.deepEqual(rs.R1, { len: 1440, depth: 50, sides: 1 });
  assert.deepEqual(rs.R2, { len: 1200, depth: null, sides: 2 });
});
test("measured plan: every area counts its whole size; overlaps are pointed out, not taken off", () => {
  // Two tenant areas 40 × 30 ft (Acme) and 20 × 20 ft (Beta) drawn over each other: 1,200 + 400 = 1,600 sq ft.
  const items = measure([
    { ...mplan()[0], measured: true },
    { ...mplan()[1], lengthFt: 40, widthFt: 30 },
    { id: "b1", kind: "area", name: "Beta", x: 12, y: 6, w: 1, h: 1, fill: true, color: "#112233", lx: .5, ly: .5, lengthFt: 20, widthFt: 20 },
    { id: "o", kind: "area", name: "Office", x: 300, y: 0, w: 1, h: 1, fill: false, color: "#8a9499", lx: .5, ly: .5, lengthFt: 10, widthFt: 10 },
  ]);
  const s = spaceOf(items);
  assert.deepEqual(rounded(s.tenant), [["Acme", 1200], ["Beta", 400]]);
  assert.equal(s.tenantTotal, 1600);
  assert.equal(s.notUsableTotal, 100); // drawn outside the walls: places are rough, so it still counts
  assert.deepEqual(overlaps(items).map(([a, b]) => [a.id, b.id]), [["a1", "b1"]]);
  // Touching isn't overlapping. A sketch plan points nothing out (the one on top takes the space there).
  assert.deepEqual(overlaps(measure([{ ...mplan()[0], measured: true }, { ...mplan()[1], x: 0, y: 0, lengthFt: 40, widthFt: 30 }, { ...mplan()[1], id: "a2", x: 20, y: 0, lengthFt: 40, widthFt: 30 }])), []);
  assert.deepEqual(overlaps(sketch()), []);
});
test("measured plan: shapes with no size are listed and floor space waits for them", () => {
  const items = measure([{ ...mplan()[0], measured: true }, mplan()[1], { ...mplan()[2], lengthFt: 6, widthFt: 2 },
    { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 0, y: 0, w: 5, h: 5 }]);
  const s = spaceOf(items);
  assert.deepEqual(s.missing, ["Acme", "Floor A"]);
  // Two parts with one name (GK's HumRo) are named once.
  assert.deepEqual(spaceOf([...items, { ...mplan()[1], id: "a2" }]).missing, ["Acme", "Floor A"]);
  assert.equal(s.tenantTotal, 0);
  assert.equal(s.shelvesTotal, 12);
  assert.equal(spaceReport(items, []).floor, null);
  assert.deepEqual(unmeasured(items).size.map(i => i.id), ["a1", "F1"]);
  const shown = shownSpace(spaceReport(items, []));
  assert.deepEqual([shown.measured, shown.notMeasured, shown.split[0].sqft], [true, ["Acme", "Floor A"], null]);
  // Measured: floor space is there.
  const all = measure(items.map(i => (i.id === "a1" ? { ...i, lengthFt: 40, widthFt: 30 } : i.id === "F1" ? { ...i, lengthFt: 10, widthFt: 10 } : i)));
  assert.equal(spaceReport(all, []).floor, 20000 - 1200 - 12);
  assert.equal(spaceOf(all).floorById.F1, 100);
});
test("measured plan: GK's built-in plan reads the measured table (spec BA:5a)", () => {
  const items = normalize(null).items;
  assert.ok(isMeasured(items));
  // Every rack 50 in deep a side; Rack 1 is 120 ft with one side, Racks 2 and 3 100 ft, Rack 4 47.33 ft and Rack 5 71 ft
  // (4 and 6 bays of 142 in; Rack 5 one side).
  const racks = Object.values(rackSizes(Object.fromEntries(DEFAULT_RACK_SETUP.racks.map(r => [r.id, { len: r.len, depth: 50 }])))).map((r, n) => ({
    id: "R" + (n + 1), name: "Rack " + (n + 1), len: r.len, depth: 50, levels: [{ id: "b", name: "Bottom", used: Array(r.sides).fill(0) }],
  }));
  const R = spaceReport(items, racks),
    exact = { "Tenant space": R.plan.tenantTotal, "Not usable": R.plan.notUsableTotal, Racks: R.rack.floor, Shelves: R.plan.shelvesTotal, "Floor space": R.floor };
  // The table: tenant 9,498.75, not usable 5,557.5, racks 2,856.94, shelves 132.92, floor space 16,078.89 (38 ft 1 in is
  // typed 38.08 and 72.5 in 6.04 ft, so a few hundredths off).
  const table = { "Tenant space": 9498.75, "Not usable": 5557.5, Racks: 2856.94, Shelves: 132.92, "Floor space": 16078.89 };
  for (const [k, want] of Object.entries(table)) assert.ok(Math.abs(exact[k] - want) < 0.1, `${k}: ${exact[k]}`);
  const S = shownSpace(R);
  assert.equal(S.building.sqft, 34125);
  assert.equal(S.split.reduce((t, r) => t + r.sqft, 0), 34125); // as shown, the split still adds up to the building
  assert.deepEqual(S.notMeasured, []);
  assert.ok(Math.abs(spaceOf(items).floorById.F1 - 1402.7) < 1);
  assert.ok(!items.some(i => i.name === "Dock 4 loading"));
  // The walkways are as before.
  assert.deepEqual(buildRacks(DEFAULT_RACK_SETUP, measure(items, rackSizes(null))).walks.map(w => w.id), ["AB", "CD", "E", "F", "GH"]);
  // Drawn at the real sizes: the walls 950 × 852.56 units (195 × 175 ft), JK 45.5 × 110 ft.
  const W = items[0], JK = byId({ items }, "t1"), fpu = feetPerUnit(items);
  assert.ok(Math.abs(W.h / W.w - 175 / 195) < 1e-4);
  assert.ok(Math.abs(JK.w * fpu - 45.5) < 0.01 && Math.abs(JK.h * fpu - 110) < 0.01);
  assert.equal(measure(items, rackSizes(null)).find(i => i.id === "t1").w, JK.w);
});
test("measured plan: a real size is two decimal places of a foot, 0.1 to 5,000; both or neither are kept", () => {
  for (const ok of [0.1, 38.08, 45.5, 5000]) assert.ok(goodSize(ok), String(ok));
  for (const bad of [0, 0.09, 38.083, 5000.01, "45", NaN, null, undefined, -1]) assert.ok(!goodSize(bad), String(bad));
  const n = extra => normalize({ items: [mplan()[0], { ...mplan()[1], ...extra }] }).items[1];
  assert.deepEqual([n({ lengthFt: 40, widthFt: 30 }).lengthFt, n({ lengthFt: 40, widthFt: 30 }).widthFt], [40, 30]);
  assert.ok(!("lengthFt" in n({ lengthFt: 40 })) && !("widthFt" in n({ lengthFt: 40 })));
  assert.ok(!("lengthFt" in n({ lengthFt: 40, widthFt: "30" })));
  assert.equal(n({ lengthFt: 40, widthFt: 30, ftGuess: true }).ftGuess, true);
  assert.ok(!("ftGuess" in n({ ftGuess: true }))); // only on a size
  assert.ok(!("ftGuess" in n({ lengthFt: 40, widthFt: 30, ftGuess: "yes" })));
  assert.equal(normalize({ items: [{ ...mplan()[0], measured: true }] }).items[0].measured, true);
  assert.ok(!("measured" in normalize({ items: [{ ...mplan()[0], measured: "yes" }] }).items[0]));
  assert.ok(!("lengthFt" in normalize({ items: [mplan()[0], { ...mplan()[4], lengthFt: 4, widthFt: 4 }] }).items[1])); // a dock has no size
});
test("measured plan: turning swaps length and width; sizes typed wrong or a missing building size can't be saved", () => {
  const t = turn({ id: "S1", kind: "shelf", x: 0, y: 0, w: 30, h: 10, lengthFt: 6, widthFt: 2, ftGuess: true });
  assert.deepEqual([t.lengthFt, t.widthFt, t.w, t.h, t.ftGuess], [2, 6, 10, 30, true]);
  assert.ok(!("lengthFt" in turn({ id: "S1", kind: "shelf", x: 0, y: 0, w: 30, h: 10 })));
  const on = [{ ...mplan()[0], measured: true }, { ...mplan()[1], lengthFt: 40, widthFt: NaN }];
  assert.match(planProblems(on, { racks: [] }).join(" "), /Acme: length and width must each be between 0.1 and 5,000 feet/);
  assert.deepEqual(planProblems([on[0], { ...mplan()[1] }], { racks: [] }), []); // no size: listed on Save, not refused
  const noSize = [{ ...mplan()[0], measured: true, lengthFt: undefined, widthFt: undefined }];
  assert.match(planProblems(noSize, { racks: [] }).join(" "), /measured floor plan needs the building's real length and width/);
});
test("measured plan: sized shapes, racks and the walls can't be resized by dragging; docks and floor text can", () => {
  const on = [{ ...mplan()[0], measured: true }];
  for (const kind of ["area", "floor", "shelf", "stage", "rack", "building"]) assert.ok(sizeLocked({ kind }, on), kind);
  for (const kind of ["dock", "label"]) assert.ok(!sizeLocked({ kind }, on), kind);
  assert.ok(!sizeLocked({ kind: "area" }, mplan())); // a sketch plan: everything is dragged
  assert.deepEqual([...SIZED].sort(), ["area", "floor", "shelf", "stage"]);
});
test("measured plan: changing the walls' real size stretches the plan again, and back", () => {
  const on = turnMeasured(mplan(), mracks);
  const wider = stretch(on.map(i => (i.kind === "building" ? { ...i, widthFt: 200 } : i)), mracks); // 200 × 200 ft
  assert.equal(wider[0].h, 100);
  const back = stretch(wider.map(i => (i.kind === "building" ? { ...i, widthFt: 100 } : i)), mracks);
  for (const b of on) {
    const a = back.find(i => i.id === b.id);
    assert.ok(Math.abs(a.y - b.y) < 0.02 && Math.abs(a.h - b.h) < 0.02, b.id);
  }
});
test("excel: a measured plan's Space sheet says what isn't measured yet and what to check, like the card", () => {
  const items = measure([{ ...mplan()[0], measured: true }, mplan()[1], { ...mplan()[2], lengthFt: 6, widthFt: 2, ftGuess: true }]);
  const v = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(items, [])))])).sheets[0]);
  assert.ok(v.some(r => r[0] === "Floor space" && r[1] === "Needs every size"), JSON.stringify(v));
  assert.ok(v.some(r => r[0] === "Not measured yet: Acme."));
  assert.ok(v.some(r => r[0] === "Sizes worked out from the drawing, not checked yet: Shelf 1."));
  assert.match(v[v.length - 1][0], /From the real sizes typed/);
  const sk = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch(), [])))])).sheets[0]);
  assert.ok(sk.some(r => /^Sketch floor plan: square feet are about right/.test(r[0])));
});
// SU:3b: a sketch floor plan shows no square feet of the building, tenant areas or floor space, only rack and shelf space.
test("sketch floor plan (SU:3b): no building, tenant or floor square feet anywhere; rack space stays", () => {
  // BA:1's sketch has its real size typed (200 × 100 ft), two tenant areas, zones and a shelf; Floor A is added.
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 },
    plan = [...sketch(), f],
    racks = sketchRacks(null).slice(0, 2),
    counted = countedPlan(plan);
  assert.equal(spaceOf(counted), null, "nothing counts the building's square feet");
  assert.equal(counted.find(i => i.kind === "building").lengthFt, undefined);
  assert.equal(plan.find(i => i.kind === "building").lengthFt, 200, "the plan itself keeps the size typed");
  assert.equal(floorUse(counted, [{ floor: "A", l: 48, w: 40 }]).storage[0].sqft, null, "floor storage has no size, so nothing looks full");
  const S = { ...shownSpace(spaceReport(counted, racks, [], [])), sketch: true };
  assert.equal(S.building, null);
  assert.equal(S.rackTotal.total, 116, "rack space is still there");
  assert.equal(freeFloorWords(S).total, "Free floor: measure your map to see it");
  const v = values(readXlsx(toXlsx([spaceSheet(S)])).sheets[0]);
  assert.deepEqual(v[0], [MEASURE_WORDS]);
  assert.ok(!v.some(r => /^(Building|The building|Tenant space|Not usable|Floor storage)$/.test(r[0])), JSON.stringify(v));
  assert.ok(v.some(r => r[0] === "Rack space"));
  assert.match(v[v.length - 1][0], /^Rack space is the shelf area on every level/);
  // A measured plan comes back as it is.
  const m = [{ ...mplan()[0], measured: true }, ...mplan().slice(1)];
  assert.equal(countedPlan(m), m);
});
test("measured plan: a rack's real size never makes it unsaveable; floor storage with no size isn't shown as 0 and overfull", () => {
  // Two sides 120 in deep (240 in across) on a 200 in rack: drawn wider than long, and it can't be dragged, so Save can't refuse it.
  const on = measure([{ ...mplan()[0], measured: true, h: 50 }, mplan()[3]], { R1: { len: 200, depth: 120, sides: 2 } });
  assert.ok(on[1].w > on[1].h);
  assert.deepEqual(planProblems(on, { racks: [{ id: "R1", len: 200, levels: [], sides: { w: "A", e: "B" } }] }).filter(p => /wider/.test(p)), []);
  const items = measure([{ ...mplan()[0], measured: true }, { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 0, y: 0, w: 5, h: 5 }]);
  const f = floorUse(items, [{ floor: "A", l: 48, w: 40 }]).storage[0];
  assert.deepEqual([f.sqft, f.free], [null, null]);
});
test("measured plan: GK's built-in plan has nothing drawn over anything else", () => {
  // Racks 4 and 5 are 4 and 6 bays of 142 in (47.33 and 71 ft): with Floor A (38.08 ft) and a walkway behind them they
  // end well before the front row (42.5 ft deep). At 100 ft they ran into Truck pickup.
  const items = measure(normalize(null).items, rackSizes(null));
  assert.deepEqual(overlaps(items).map(([a, b]) => [a.id, b.id].sort().join("+")), []);
  const R4 = items.find(i => i.id === "R4"), R5 = items.find(i => i.id === "R5"), fpu = feetPerUnit(items);
  assert.ok(Math.abs(R4.h * fpu - 568 / 12) < 0.05 && Math.abs(R5.h * fpu - 71) < 0.05, JSON.stringify([R4.h * fpu, R5.h * fpu]));
});
