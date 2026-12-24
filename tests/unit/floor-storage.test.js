// Quick checks of floor storage, on the floor – other, the floor view and pins.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LAYOUT, normalize, byId, makeItem, turn, planProblems, spaceOf, MAX_FLOOR, floorWords,
  useBuiltIn as useBuiltInSync,
} from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";
import { spaceReport, shownSpace, floorUse } from "../../src/space.js";
import { toXlsx } from "../../src/xlsx.js";
import { spaceSheet } from "../../src/export.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import { floorLayout, floorLayouts, FLOOR_GAP } from "../../src/floorview.js";
import { pinRefusal, pinProblem, pinBox, followPins } from "../../src/pin.js";
import { sketch, sketchRacks } from "./sketches.mjs";

// ---------- Floor storage (BA:3) ----------

test("floor storage: the built-in plan has Floor A in the top right, with a walkway before Racks 4 and 5", () => {
  const L = normalize(null), f = L.items.filter(i => i.kind === "floor");
  assert.equal(f.length, 1);
  const [A] = f, JK = byId(L, "t1"), FC = byId(L, "FC"), W = L.items[0], near = (a, b) => Math.abs(a - b) < 0.02;
  assert.deepEqual([A.code, A.name], ["A", "Floor storage"]);
  // Measured (BA:5a): 36 ft 10 in × 38 ft 1 in, from where JK ends to where Forklift charging starts, at the back wall.
  assert.deepEqual([A.lengthFt, A.widthFt], [36.83, 38.08]);
  assert.ok(near(A.x, JK.x + JK.w) && near(A.x + A.w, FC.x) && near(A.y, JK.y), JSON.stringify([A, JK, FC]));
  assert.ok(A.y - W.y < 5);
  // A walkway (at least 15 units, about 3 ft) is left above the rack ends.
  for (const id of ["R4", "R5"]) {
    const R = byId(L, id);
    assert.ok(R.y - (A.y + A.h) >= 15, id);
  }
  // It's drawn inside the walls and over no rack, area or other thing.
  assert.ok(A.x >= W.x && A.x + A.w <= W.x + W.w);
  for (const o of L.items.filter(i => i !== A && i.kind !== "building" && i.kind !== "label"))
    assert.ok(o.x >= A.x + A.w || o.x + o.w <= A.x || o.y >= A.y + A.h || o.y + o.h <= A.y, o.id);
  assert.deepEqual(planProblems(L.items), []);
});
test("floor storage: a new one gets the first letter not used, and keeps it through a save and a load", () => {
  const L = normalize(null), b = makeItem("floor", L);
  assert.deepEqual([b.kind, b.name, b.code, b.id], ["floor", "Floor storage", "B", "F2"]);
  const c = makeItem("floor", { items: [...L.items, b] });
  assert.equal(c.code, "C");
  // Floor A deleted: the next one added takes A (nothing is stored on floor storage yet, so no label carries it).
  assert.equal(makeItem("floor", { items: [...L.items.filter(i => i.kind !== "floor"), b] }).code, "A");
  const back = normalize({ items: [...L.items, b, c] }).items;
  assert.deepEqual(byId({ items: back }, b.id), b);
  // Renamed, moved and turned: the letter stays.
  const t = turn({ ...b, name: "By Rack 2", x: 100 });
  assert.equal(normalize({ items: [...L.items, t] }).items.find(i => i.id === "F2").code, "B");
});
test("floor storage: Floor A to Floor Z, then no more", () => {
  let L = normalize(null);
  while (L.items.filter(i => i.kind === "floor").length < MAX_FLOOR) L = { items: [...L.items, makeItem("floor", L)] };
  const codes = L.items.filter(i => i.kind === "floor").map(i => i.code);
  assert.equal(codes.join(""), "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  assert.equal(makeItem("floor", L), null);
  assert.deepEqual(planProblems(L.items), []);
  assert.deepEqual(normalize(L).items.filter(i => i.kind === "floor").map(i => i.code), codes);
});
test("floor storage: a letter that's missing, broken or used twice is fixed on loading; good letters never change", () => {
  const base = normalize(null).items.filter(i => i.kind !== "floor");
  const f = (id, code) => ({ id, kind: "floor", name: "Floor storage", x: 0, y: 0, w: 50, h: 50, ...(code === undefined ? {} : { code }) });
  const got = normalize({ items: [...base, f("F1", "B"), f("F2", "B"), f("F3"), f("F4", "a"), f("F5", "AB"), f("F6", "A")] }).items
    .filter(i => i.kind === "floor").map(i => i.id + i.code);
  // B and A are kept where they were; the others get the first free letters, in plan order.
  assert.deepEqual(got, ["F1B", "F2C", "F3D", "F4E", "F5F", "F6A"]);
  // Saving can't get around it either.
  assert.match(planProblems([...base, f("F1", "B"), f("F2", "B")]).join(" "), /own letter/);
  assert.match(planProblems([...base, f("F1", "b")]).join(" "), /own letter/);
});
test("floor storage: counted as floor space, with its own square feet inside the walls and outside areas", () => {
  // The BA:1 sketch (1 square unit = 4 sq ft) with floor storage at x 30..60, y 40..55: inside the walls
  // x 30..60, y 40..50 = 300 sq units; x 30..40 of that is under Acme (tenant, 0..40) = 100. Left 200 → 800 sq ft.
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 };
  const s = spaceOf([...sketch(), f]), s0 = spaceOf(sketch());
  assert.equal(Math.round(s.floorById.F1), 800);
  // Nothing else changes: it's floor space, so not taken off the building like tenant space or not usable.
  for (const k of ["tenantTotal", "notUsableTotal", "shelvesTotal", "building"]) assert.equal(s[k], s0[k], k);
  const racks = sketchRacks(null).slice(0, 2);
  assert.equal(spaceReport([...sketch(), f], racks).floor, spaceReport(sketch(), racks).floor);
  // Wholly outside the walls: no square feet.
  assert.equal(spaceOf([...sketch(), { ...f, x: 200 }]).floorById.F1, undefined);
});
test("floor storage used and free (BA:4b): loads take length × width, stacked ones nothing; worked out by hand", () => {
  // The sketch: 1 plan unit = 2 ft, so 1 square unit = 4 sq ft. Floor A (F1) has 800 sq ft (the test above).
  // Floor B (F2): x 80..90, y 10..20 = 100 square units, under nothing = 400 sq ft. Floor C isn't on the plan.
  // Loads on A: 48 × 40 in = 1,920 sq in = 13.33 sq ft; 60 × 60 in = 25 sq ft; a stacked 48 × 40 = nothing.
  // A: used 38.33 → shown 38, free 800 − 38 = 762, 4.8% used. B: one 100 × 144 in = 100 sq ft, free 300, 25%.
  // A load on C counts nowhere. Floor space used: 38 + 100 = 138 sq ft, of 20,000 sq ft = 0.69%.
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 },
    g = { id: "F2", kind: "floor", name: "By Rack 2", code: "B", x: 80, y: 10, w: 10, h: 10 },
    loads = [{ floor: "A", l: 48, w: 40 }, { floor: "A", l: 60, w: 60 }, { floor: "A", l: 48, w: 40, stacked: true },
      { floor: "B", l: 100, w: 144 }, { floor: "C", l: 48, w: 40 }];
  const plan = [...sketch(), g, f], u = floorUse(plan, loads);
  assert.deepEqual(u.storage.map(r => [r.code, r.name, Math.round(r.sqft), +r.used.toFixed(2), Math.round(r.free), r.loads]),
    [["A", "Floor storage", 800, 38.33, 762, 3], ["B", "By Rack 2", 400, 100, 300, 1]]);
  assert.equal(+u.used.toFixed(2), 138.33);
  const S = shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), loads));
  assert.deepEqual(S.storage.map(r => [r.code, r.sqft, r.used, r.free, +r.usedOf.toFixed(3)]), [["A", 800, 38, 762, 0.048], ["B", 400, 100, 300, 0.25]]);
  assert.deepEqual([S.floorUsed.sqft, +S.floorUsed.of.toFixed(4)], [138, 0.0069]);
  // No building size: used is still known, square feet and free aren't.
  const N = shownSpace(spaceReport([...sketch({}), g, f], sketchRacks(null).slice(0, 2), loads));
  assert.deepEqual(N.storage.map(r => [r.code, r.sqft, r.used, r.free, r.usedOf]), [["A", null, 38, null, null], ["B", null, 100, null, null]]);
  assert.deepEqual(N.floorUsed, { sqft: 138, of: null });
  // The Excel file's Space sheet has the same rows.
  const v = values(readXlsx(toXlsx([spaceSheet(S)])).sheets[0]), a = v.findIndex(r => r[0] === "Floor storage");
  assert.deepEqual(v.slice(a, a + 3), [["Floor storage", "Name", "Sq ft", "Used", "Free", "Used %"],
    ["Floor A", "Floor storage", 800, 38, 762, (48 * 40 + 60 * 60) / 144 / 800], ["Floor B", "By Rack 2", 400, 100, 300, 0.25]]);
  assert.deepEqual(v.find(r => r[0] === "Floor space used"), ["Floor space used", 138, 138 / 20000]);
  const vn = values(readXlsx(toXlsx([spaceSheet(N)])).sheets[0]);
  assert.deepEqual(vn.find(r => r[0] === "Floor B"), ["Floor B", "By Rack 2", "Not known", 100]);
  // Overfull: free goes below 0.
  assert.equal(shownSpace(spaceReport(plan, [], [{ floor: "B", l: 300, w: 300 }])).storage[1].free, 400 - 625);
});
test("on the floor – other (BA:4c): counted in floor space used, in no floor storage; worked out by hand", () => {
  // The sketch and Floor A (800 sq ft) of the test above. Loads on A: 48 × 40 in = 13.33 sq ft.
  // On the floor – other: 72 × 48 in = 3,456 sq in = 24 sq ft; 30 × 30 = 6.25 sq ft; a stacked 48 × 40 = nothing.
  // Other: used 30.25 → shown 30, 3 loads. Floor space used: 13 + 30 = 43 sq ft, of 20,000 = 0.215%.
  const f = { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 30, y: 40, w: 30, h: 15 },
    loads = [{ floor: "A", l: 48, w: 40 }, { floor: "OTHER", l: 72, w: 48 }, { floor: "OTHER", l: 30, w: 30 },
      { floor: "OTHER", l: 48, w: 40, stacked: true }];
  const plan = [...sketch(), f], u = floorUse(plan, loads);
  assert.deepEqual(u.storage.map(r => [r.code, +r.used.toFixed(2), r.loads]), [["A", 13.33, 1]]);
  assert.deepEqual([+u.other.used.toFixed(2), u.other.loads], [30.25, 3]);
  assert.equal(+u.used.toFixed(2), 43.58);
  const S = shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), loads));
  assert.deepEqual(S.other, { used: 30, loads: 3, awayUsed: 30, away: 3 });
  // A pinned one (FP:2) is still used floor, but on the map: only the others are "away" (not on the map).
  const pinned = loads.map((l, n) => (n === 1 ? { ...l, pinned: true } : l));
  assert.deepEqual(shownSpace(spaceReport(plan, sketchRacks(null).slice(0, 2), pinned)).other, { used: 30, loads: 3, awayUsed: 6, away: 2 });
  assert.deepEqual([S.floorUsed.sqft, +S.floorUsed.of.toFixed(5)], [43, 0.00215]);
  // None there: no row.
  assert.equal(shownSpace(spaceReport(plan, [], loads.slice(0, 1))).other, null);
  // The Space sheet: a row after the floor storage, used only; the table shows with no floor storage on the plan too.
  const v = values(readXlsx(toXlsx([spaceSheet(S)])).sheets[0]), a = v.findIndex(r => r[0] === "Floor storage");
  assert.deepEqual(v[a + 2], ["On the floor – other", "", "", 30]);
  const vo = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch(), [], loads.slice(1))))])).sheets[0]);
  assert.deepEqual(vo[vo.findIndex(r => r[0] === "Floor storage") + 1], ["On the floor – other", "", "", 30]);
});

test("floor storage: a letter that isn't text (a list holding \"A\") is fixed on loading and refused on saving", () => {
  const base = normalize(null).items.filter(i => i.kind !== "floor");
  const f = (id, code) => ({ id, kind: "floor", name: "Floor storage", x: 0, y: 0, w: 50, h: 50, code });
  const got = normalize({ items: [...base, f("F1", ["A"]), f("F2", "A")] }).items.filter(i => i.kind === "floor");
  assert.deepEqual(got.map(i => i.id + i.code), ["F1B", "F2A"]);
  assert.match(planProblems([...base, f("F1", ["A"]), f("F2", "A")]).join(" "), /own letter/);
});
test("floor storage: its words fit inside it; with less room the square feet go first, then the name, never the letter", () => {
  const f = (w, h, name = "Floor storage") => ({ id: "F1", kind: "floor", name, code: "A", x: 0, y: 0, w, h });
  const kinds = (o, sq = "1,357 sq ft") => floorWords(o, sq).lines.map(l => l.kind).join();
  // Every line fits across (a letter ~0.55 of its size), and the lines fit top to bottom, around the middle.
  const inside = (o, sq = "1,357 sq ft") => {
    const { turned, lines } = floorWords(o, sq), long = turned ? o.h : o.w, short = turned ? o.w : o.h;
    return lines.every(l => l.text.length * l.size * 0.55 <= long - 10 + 0.01 && l.dy - l.size * 0.82 >= -short / 2 && l.dy + l.size * 0.18 <= short / 2 + 0.01);
  };
  assert.equal(kinds(f(250, 55)), "name,code,sqft"); // GK's Floor A
  assert.equal(kinds(f(250, 55), ""), "name,code"); // no size entered yet
  assert.equal(kinds(f(250, 30)), "name,code");
  assert.equal(kinds(f(250, 16)), "code");
  assert.equal(kinds(f(40, 20)), "code");
  const thin = floorWords(f(30, 160));
  assert.equal(thin.turned, true);
  assert.equal(kinds(f(30, 160)), "name,code");
  const longName = floorWords(f(120, 60, "Overflow for the oversize crates from the Harbor Clinic job"));
  assert.match(longName.lines[0].text, /…$/);
  assert.equal(longName.lines[0].size, 8);
  for (const o of [f(250, 55), f(250, 30), f(250, 16), f(40, 20), f(30, 160), f(120, 60, "x".repeat(60)), f(250, 8), f(6, 6), f(400, 300)])
    assert.ok(o.w < 20 || inside(o), JSON.stringify(o));
  // Far too small for anything: still the letter, as big as fits.
  assert.deepEqual(floorWords(f(6, 6)).lines.map(l => l.text), ["Floor A"]);
});

// ---------- Floor view: loads drawn in their floor storage (src/floorview.js, BA:5) ----------

test("floor view: loads go in rows, oldest first, to scale; a stacked one sits on the one before, offset", () => {
  // Worked out by hand first. A floor storage 20 × 10 units at 1 ft a unit, so 1/12 unit an inch; gap 6 in = 0.5.
  // A 48 × 40 (t1) at (0.5, 0.5), 4 × 3.33; B 40 × 48 (t2) turned the same way, at (5, 0.5); C 60 × 24 (t3) stacked on
  // B: offset a fifth of B's shorter side (0.67) to (5.67, 1.17), 5 × 2; D 120 × 96 (t4) still fits the row: 9.5 + 10
  // = 19.5, the edge less the gap, at (9.5, 0.5), 10 × 8; the row ends at 8.5, inside 9.5.
  const loads = [{ id: "d", l: 120, w: 96, t: 4 }, { id: "c", l: 60, w: 24, t: 3, stacked: true }, { id: "a", l: 48, w: 40, t: 1 }, { id: "b", l: 40, w: 48, t: 2 }];
  const L = floorLayout({ w: 20, h: 10 }, loads, 1), r = v => +v.toFixed(2);
  assert.equal(L.toScale, true);
  assert.deepEqual(L.spots.map(s => [s.id, r(s.x), r(s.y), r(s.w), r(s.h), s.on]), [
    ["a", 0.5, 0.5, 4, 3.33, null], ["b", 5, 0.5, 4, 3.33, null], ["c", 5.67, 1.17, 5, 2, "b"], ["d", 9.5, 0.5, 10, 8, null]]);
  // One unit narrower and D goes to the next row: y = 0.5 + 3.33 + 0.5, which needs 3.83 + 8 + 0.5 > 10: shrunk to fit.
  const S = floorLayout({ w: 19, h: 10 }, loads, 1);
  assert.equal(S.toScale, false); assert.ok(S.k < 1 / 12 && S.k > 0.06, `shrunk a little, ${S.k}`);
  // A floor storage taller than wide: the longer side runs down.
  const T = floorLayout({ w: 10, h: 20 }, [{ id: "a", l: 48, w: 40, t: 1 }], 1);
  assert.deepEqual([r(T.spots[0].w), r(T.spots[0].h)], [3.33, 4]);
  // A stacked load with nothing before it is set down like any other.
  const F = floorLayout({ w: 20, h: 10 }, [{ id: "s", l: 48, w: 40, t: 1, stacked: true }], 1);
  assert.deepEqual([F.spots[0].x, F.spots[0].on, F.spots[0].stacked], [0.5, null, true]);
  assert.deepEqual(floorLayout({ w: 20, h: 10 }, [], 1).spots, []);
});

test("floor view: with no scale, loads are shrunk to fit together, never bigger than a quarter of the floor storage", () => {
  // No feet per unit (a sketch plan, or no building size): one 120 in load in a 20 × 10 box is at most 2.5 long.
  const one = floorLayout({ w: 20, h: 10 }, [{ id: "a", l: 120, w: 96, t: 1 }], null);
  assert.equal(one.toScale, false); assert.ok(Math.abs(one.spots[0].w - 2.5) < 1e-9, one.spots[0].w);
  // Same scale for every load, so sizes still compare: 60 in is half of 120 in.
  const two = floorLayout({ w: 20, h: 10 }, [{ id: "a", l: 120, w: 96, t: 1 }, { id: "b", l: 60, w: 48, t: 2 }], null);
  assert.ok(Math.abs(two.spots[1].w * 2 - two.spots[0].w) < 1e-9);
});

test("floor view: however many loads, every one is inside its floor storage and none sits on another unless stacked", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let run = 0; run < 200; run++) {
    const box = { w: 5 + rnd() * 60, h: 5 + rnd() * 60 }, n = 1 + Math.floor(rnd() * 40),
      loads = Array.from({ length: n }, (_, k) => ({ id: "i" + k, l: 12 + Math.floor(rnd() * 200), w: 12 + Math.floor(rnd() * 200), t: Math.floor(rnd() * 5), stacked: rnd() < 0.2 })),
      L = floorLayout(box, loads, rnd() < 0.5 ? null : 0.5 + rnd() * 2);
    assert.equal(L.spots.length, n);
    for (const s of L.spots) assert.ok(s.x >= -1e-9 && s.y >= -1e-9 && s.x + s.w <= box.w + 1e-6 && s.y + s.h <= box.h + 1e-6, `run ${run}: ${JSON.stringify(s)} in ${JSON.stringify(box)}`);
    const flat = L.spots.filter(s => !s.on);
    for (let a = 0; a < flat.length; a++)
      for (let b = a + 1; b < flat.length; b++) {
        const p = flat[a], q = flat[b];
        assert.ok(Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) <= 1e-6 || Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) <= 1e-6, `run ${run}: ${p.id} and ${q.id} overlap`);
      }
  }
});

test("floor view: each floor storage's loads are placed on the plan where the floor storage is", () => {
  const plan = [{ kind: "floor", code: "A", x: 100, y: 50, w: 20, h: 10 }, { kind: "floor", code: "B", x: 0, y: 0, w: 20, h: 10 }];
  const out = floorLayouts(plan, [{ id: "a", floor: "A", l: 48, w: 40, t: 1 }, { id: "o", floor: "OTHER", l: 48, w: 40, t: 1 }], 1);
  assert.deepEqual(Object.keys(out), ["A", "B"]); assert.equal(out.B.spots.length, 0);
  assert.deepEqual([out.A.spots[0].x, out.A.spots[0].y], [100 + FLOOR_GAP / 12, 50 + FLOOR_GAP / 12]);
});

// ---- the pin (FP:2, ADR 0014) ----
test("pin (FP:2): allowed on walkways, stage zones, open floor and in front of docks; refused elsewhere, saying why", () => {
  const plan = normalize(DEFAULT_LAYOUT).items, by = id => plan.find(i => i.id === id),
    mid = o => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
  // Refused, each saying why: a rack, a shelf, outside the walls, a tenant area, every Not usable zone, floor storage.
  assert.match(pinRefusal(plan, mid(by("R3"))).why, /^That's on Rack 3/);
  assert.match(pinRefusal(plan, mid(by("S1"))).why, /^That's on Shelf 1/);
  const W = by("WALL");
  assert.equal(pinRefusal(plan, { x: W.x - 5, y: W.y + 5 }).why, "That's outside the walls.");
  assert.equal(pinRefusal(plan, mid(by("t1"))).why, "That's JK's leased area.");
  for (const z of ["OFF", "TRK", "FC"]) assert.match(pinRefusal(plan, mid(by(z))).why, /a Not usable zone\.$/, z);
  assert.deepEqual(pinRefusal(plan, mid(by("F1"))), { why: "That's Floor A.", on: "Floor A", floor: "A" });
  // Allowed: a stage zone, in front of a dock, open floor between racks (a walkway).
  const stage = plan.find(i => i.kind === "stage");
  if (stage) assert.equal(pinRefusal(plan, mid(stage)), null);
  const d = by("D1");
  assert.equal(pinRefusal(plan, { x: d.x + d.w / 2, y: d.y - 10 }), null);
  const r2 = by("R2"), r3 = by("R3");
  assert.equal(pinRefusal(plan, { x: (r2.x + r2.w + r3.x) / 2, y: r3.y + 40 }), null);
  // Needs attention after a later plan edit: "Its pin is on Rack 3: move the pin"; fine or no pin: "".
  assert.equal(pinProblem(plan, mid(r3)), "Its pin is on Rack 3: move the pin");
  assert.equal(pinProblem(plan, { x: d.x + d.w / 2, y: d.y - 10 }), "");
  assert.equal(pinProblem(plan, null), "");
});
test("pin (FP:2): drawn at the load's real size on a measured plan, longer side across; none without a scale", () => {
  // 48 × 40 in at 0.2 ft a unit: 4 ft = 20 units by 3.33 ft = 16.67 units, centred on the pin.
  const b = pinBox({ l: 40, w: 48 }, { x: 100, y: 50 }, 0.2);
  assert.deepEqual([b.x, b.y, b.w, +b.h.toFixed(2)].map(v => +v.toFixed(2)), [90, 41.67, 20, 16.67]);
  assert.equal(pinBox({ l: 40, w: 48 }, { x: 100, y: 50 }, null), null);
});
test("pin (FP:2): a whole-plan tool moves each pin with the shape it was nearest to", () => {
  // The walls stretched down twice as far (a plan turned measured): a pin 10 units right of Rack 1's middle stays 10 × 1
  // to its right, at the middle of the rack as stretched; one below the rack keeps its share along it and its gap × 2.
  const before = [
      { id: "W", kind: "building", x: 0, y: 0, w: 200, h: 100 },
      { id: "R1", kind: "rack", name: "Rack 1", x: 50, y: 20, w: 10, h: 40 },
      { id: "A", kind: "area", name: "Office", x: 150, y: 0, w: 50, h: 30 },
    ],
    after = [
      { id: "W", kind: "building", x: 0, y: 0, w: 200, h: 200 },
      { id: "R1", kind: "rack", name: "Rack 1", x: 50, y: 40, w: 10, h: 80 },
      { id: "A", kind: "area", name: "Office", x: 150, y: 0, w: 50, h: 60 },
    ];
  const out = followPins(before, after, { a: { x: 70, y: 40 }, b: { x: 55, y: 65 }, c: { x: 175, y: 31 }, none: null });
  assert.deepEqual(out.a, { x: 70, y: 80 });
  assert.deepEqual(out.b, { x: 55, y: 130 });
  // Beside Office, 1 below it: still 2 (1 × 2) below it as stretched.
  assert.deepEqual(out.c, { x: 175, y: 62 });
  assert.equal("none" in out, false);
  // Nothing moved: no pin moves (only the pins that move come back).
  assert.deepEqual(followPins(before, before, { a: { x: 70, y: 40 } }), {});
  // Use GK's measured sizes on the live site's sketch plan: a pin just below Rack 3's foot, in its walkway, stays just
  // below Rack 3's foot, wherever the rack now is.
  const live = normalize(SKETCH_LAYOUT).items.map(i => (i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i)),
    R3 = live.find(i => i.id === "R3"),
    pin = { x: R3.x + R3.w / 2, y: R3.y + R3.h + 6 },
    built = useBuiltInSync(live),
    N3 = built.find(i => i.id === "R3"),
    moved = followPins(live, built, { p: pin }).p || pin,
    W0 = live.find(i => i.kind === "building"), W1 = built.find(i => i.kind === "building");
  assert.ok(Math.abs(moved.x - (N3.x + N3.w / 2)) < 0.01, "still at Rack 3's middle");
  assert.ok(Math.abs(moved.y - (N3.y + N3.h + 6 * (W1.h / W0.h))) < 0.01, "still just below its foot");
  assert.equal(pinRefusal(built, moved), null, "and still on open floor");
});
