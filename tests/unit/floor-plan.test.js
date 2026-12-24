// Quick checks of the floor plan and Edit floor plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LAYOUT, normalize, byId, makeItem, turn, bounds, moveItem, resizeItem, planProblems, viewBox, MIN, MAX_DOCKS,
  CHANGEABLE, PLAN_VERSION, KINDS,
} from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";
import { readFileSync } from "node:fs";
import { planItems } from "./sketches.mjs";

// ---------- Floor plan (src/layout.js) ----------

test("layout: the built-in floor plan keeps the ids items and old boxes point at", () => {
  const L = normalize(null);
  for (const id of ["R1", "R2", "R3", "R4", "R5", "S1", "S2", "S3", "S5", "TS", "SZ1", "SZ2", "D1", "D2", "D3", "D4"]) assert.ok(byId(L, id), id);
  assert.equal(L.items[0].kind, "building");
});
test("layout: bad saved data is cleaned up and can never blank the map", () => {
  assert.equal(normalize({ items: "nope" }).items.length, DEFAULT_LAYOUT.items.length);
  const L = normalize({ items: [{ id: "R9", kind: "rack", x: "a", y: 5, w: -3, h: 99, sides: { e: "Aisle Q" } }, { id: "R9", kind: "rack" }, { kind: "shelf" }, { id: "Z", kind: "evil" }, { id: "A", kind: "area", color: "red;x" }] });
  assert.equal(L.items[0].kind, "building");
  const r = byId(L, "R9");
  assert.equal(r.x, 0); assert.ok(r.w >= 6);
  assert.ok(!("sides" in r)); // aisle letters live in the rack setup only (an old saved floor plan still has names here)
  assert.equal(L.items.filter(i => i.id === "R9").length, 1);
  assert.equal(byId(L, "A").color, "#8a9499");
  assert.ok(!byId(L, "Z"));
});
test("layout: new items get unused ids and names; turning keeps the middle in place", () => {
  const L = normalize(null), s = makeItem("shelf", L), r = makeItem("rack", L);
  assert.equal(s.id, "S4"); assert.equal(s.name, "Shelf 6");
  assert.equal(r.id, "R6");
  const t = turn({ id: "S1", x: 100, y: 100, w: 60, h: 10 });
  assert.deepEqual([t.x, t.y, t.w, t.h], [125, 75, 10, 60]);
});
test("layout: the shown part of the map holds every item", () => {
  const L = normalize(null), b = bounds(L);
  for (const i of L.items) assert.ok(i.x >= b.x && i.y >= b.y && i.x + i.w <= b.x + b.w && i.y + i.h <= b.y + b.h, i.id);
});

// ---------- Edit floor plan: moving, resizing and the checks before saving ----------

test("edit floor plan: moving keeps the size and lands on whole units", () => {
  const m = moveItem({ id: "S1", kind: "shelf", x: 100, y: 50, w: 60, h: 10 }, 12.6, -3.2);
  assert.deepEqual([m.x, m.y, m.w, m.h], [113, 47, 60, 10]);
});
test("edit floor plan: a corner handle resizes with the opposite corner held still", () => {
  const s = { id: "S1", kind: "shelf", x: 100, y: 50, w: 60, h: 20 };
  // Sketch: the box runs x 100..160, y 50..70.
  let r = resizeItem(s, "se", 10, 5); // bottom-right out: 100..170, 50..75
  assert.deepEqual([r.x, r.y, r.w, r.h], [100, 50, 70, 25]);
  r = resizeItem(s, "nw", 10, 5); // top-left in: 110..160, 55..70
  assert.deepEqual([r.x, r.y, r.w, r.h], [110, 55, 50, 15]);
  r = resizeItem(s, "ne", -10, -5); // top-right: 100..150, 45..70
  assert.deepEqual([r.x, r.y, r.w, r.h], [100, 45, 50, 25]);
  r = resizeItem(s, "sw", -10, 5); // bottom-left: 90..160, 50..75
  assert.deepEqual([r.x, r.y, r.w, r.h], [90, 50, 70, 25]);
});
test("edit floor plan: a corner dragged past the other side stops at the smallest size", () => {
  const s = { id: "S1", kind: "shelf", x: 100, y: 50, w: 60, h: 20 };
  const r = resizeItem(s, "nw", 500, 500); // the far corner (160, 70) stays put
  assert.deepEqual([r.x, r.y, r.w, r.h], [160 - MIN, 70 - MIN, MIN, MIN]);
  const d = resizeItem({ id: "D1", kind: "dock", x: 0, y: 0, w: 60, h: 7 }, "se", 0, -50); // docks can be thinner
  assert.equal(d.h, 3);
});
test("edit floor plan: GK's plan passes the checks; a missing or turned rack doesn't", () => {
  const items = normalize(null).items;
  assert.deepEqual(planProblems(items), []);
  assert.match(planProblems(items.filter(i => i.id !== "R3")).join(" "), /Rack 3|R3/);
  const turned = planItems().map(i => (i.id === "R2" ? turn(i) : i)); // sketch: 260 long, 46 wide → 46 long, 260 wide
  assert.match(planProblems(turned).join(" "), /Rack 2 is wider than it is long/);
});
test("edit floor plan: the shown part of the map grows to hold anything moved outside it", () => {
  const items = normalize(SKETCH_LAYOUT).items;
  assert.deepEqual(viewBox(items), { x: 64, y: 34, w: 996, h: 600 }); // GK's plan: the map as drawn before
  const far = items.map(i => (i.id === "S1" ? { ...i, x: 1200, y: 700 } : i));
  const b = viewBox(far);
  assert.ok(b.x <= 64 && b.y <= 34 && b.x + b.w >= 1200 + 68 && b.y + b.h >= 700 + 14, JSON.stringify(b));
});

// ---------- Edit floor plan: adding, renaming, turning, deleting (ticket 3) ----------

test("edit floor plan: a new thing is centred on the point it's added at", () => {
  const L = normalize(null);
  const s = makeItem("shelf", L, { x: 500, y: 300 }); // a shelf is 68 × 14: x 466..534, y 293..307
  assert.deepEqual([s.x, s.y, s.w, s.h], [466, 293, 68, 14]);
});
test("edit floor plan: a tenant area is filled and coloured; a zone is outlined", () => {
  const L = normalize(null);
  const t = makeItem("area", L), z = makeItem("area", { items: [...L.items, t] }, undefined, { fill: false });
  assert.equal(t.fill, true); assert.equal(t.name, "New tenant area"); assert.match(t.color, /^#[0-9a-f]{6}$/);
  assert.equal(z.fill, false); assert.equal(z.name, "New zone");
  // Both survive a save and a load unchanged.
  const back = normalize({ items: [...L.items, t, z] }).items;
  assert.deepEqual(byId({ items: back }, t.id), t); assert.deepEqual(byId({ items: back }, z.id), z);
  assert.notEqual(t.id, z.id);
});
test("edit floor plan: a new dock goes last, so the docks before it keep their numbers", () => {
  const L = normalize(null), d = makeItem("dock", L);
  assert.equal(d.id, "D5");
  const items = [...L.items, d], docks = items.filter(i => i.kind === "dock").map(i => i.id);
  assert.deepEqual(docks, ["D1", "D2", "D3", "D4", "D5"]);
});
test("edit floor plan: only shelves, stage zones, areas, floor storage and labels are renamed, turned or deleted", () => {
  assert.deepEqual([...CHANGEABLE].sort(), ["area", "floor", "label", "shelf", "stage"]);
});
test("edit floor plan: a blank name or more docks than a dock label can hold can't be saved", () => {
  const items = normalize(null).items;
  assert.match(planProblems(items.map(i => (i.id === "S1" ? { ...i, name: "  " } : i))).join(" "), /needs a name/);
  let L = { items: [...items] };
  while (L.items.filter(i => i.kind === "dock").length < MAX_DOCKS) L = { items: [...L.items, makeItem("dock", L)] };
  assert.equal(MAX_DOCKS, 9);
  assert.deepEqual(planProblems(L.items), []);
  assert.match(planProblems([...L.items, makeItem("dock", L)]).join(" "), /at most 9 docks/i);
});
test("edit floor plan: turning twice gives back exactly where it was, odd sizes too", () => {
  const s = { id: "S3", kind: "shelf", x: 340, y: 334, w: 45, h: 12 };
  const t = turn(s), back = turn(t);
  assert.deepEqual([back.x, back.y, back.w, back.h], [340, 334, 45, 12]);
  assert.deepEqual([t.w, t.h], [12, 45]);
});
test("edit floor plan: a dock can't be taken away", () => {
  const items = normalize(null).items; // 4 docks
  assert.deepEqual(planProblems(items, undefined, 4), []);
  assert.match(planProblems(items, undefined, 5).join(" "), /Docks can't be taken away: the floor plan has 5 docks now/);
});

test("floor plan format: the app saves the format the database rules ask for", () => {
  // An app from before floor storage would drop it on Save: the rules refuse any other format (BA:3).
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.equal(PLAN_VERSION, 3);
  assert.match(rules, new RegExp(`&& d\\.v == ${PLAN_VERSION}\\n`));
  assert.equal(normalize(null).v, PLAN_VERSION);
});
test("floor plan format: a new kind raises the format", () => {
  // The kinds each format knows. An app from before a kind drops it when it reads the plan, and its Save would then
  // delete it for everyone (BA:3). Adding a kind? Raise PLAN_VERSION and the rule's v in firestore.rules (the test
  // above checks they match), and list the kinds under the new number here.
  const KNOWN = {
    2: ["area", "building", "dock", "floor", "label", "rack", "shelf", "stage"],
    3: ["area", "building", "dock", "floor", "label", "rack", "shelf", "stage"],
  };
  assert.deepEqual(Object.keys(KINDS).sort(), KNOWN[PLAN_VERSION]);
});
test("floor plan format: a new field raises the format too", () => {
  // The fields each kind keeps, per format. An app from before a field drops it when it reads the plan (normalize
  // keeps only what it knows), so its Save would wipe it for everyone: BA:5a's typed sizes. Adding a field? Raise
  // PLAN_VERSION and the rule with it, and list the fields under the new number here.
  const base = ["h", "id", "kind", "name", "w", "x", "y"],
    sized = [...base, "ftGuess", "lengthFt", "widthFt"],
    KNOWN = {
      3: {
        building: [...base, "lengthFt", "measured", "widthFt"],
        area: [...sized, "color", "fill", "lx", "ly"],
        floor: [...sized, "code"],
        shelf: [...sized, "ls"],
        stage: sized,
        rack: base,
        dock: base,
        label: base,
      },
    };
  // Every field any kind could have, all set: what normalize keeps is what this format knows.
  const full = kind => ({ id: "X" + kind, kind, name: "n", x: 1, y: 1, w: 50, h: 50, lengthFt: 10, widthFt: 10, measured: true,
    ftGuess: true, fill: true, color: "#123456", lx: 0.5, ly: 0.5, code: "B", ls: "e", sides: { e: "A" }, extra: 1 });
  const items = normalize({ items: [full("building"), ...Object.keys(KINDS).filter(k => k !== "building").map(full)] }).items;
  for (const kind of Object.keys(KINDS))
    assert.deepEqual(Object.keys(items.find(i => i.kind === kind)).sort(), KNOWN[PLAN_VERSION][kind].sort(), kind);
});
