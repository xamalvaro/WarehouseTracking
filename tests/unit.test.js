// Quick checks that need no emulator: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { cell, toCsv } from "../src/csv.js";

test("csv: plain text, commas, quotes and line breaks", () => {
  assert.equal(cell("Job 1"), "Job 1");
  assert.equal(cell("Reno, NV"), '"Reno, NV"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell("line1\nline2"), '"line1\nline2"');
  assert.equal(cell(null), "");
  assert.equal(cell(undefined), "");
  assert.equal(cell(0), "0");
});
test("csv: text that Excel would run as a formula is neutralized", () => {
  for (const bad of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "=HYPERLINK(\"http://x\")"]) {
    assert.ok(cell(bad).replace(/^"/, "").startsWith("'"), bad);
  }
  assert.equal(cell("2026-10-20"), "2026-10-20");
});
test("csv: header, rows, byte-order mark and Windows line endings", () => {
  const out = toCsv(["Job", "PO"], [["A", "1"], ["B,2", ""]]);
  assert.equal(out, "﻿Job,PO\r\nA,1\r\n\"B,2\",\r\n");
});
// ---------- Items, label codes and old boxes (src/model.js) ----------
import { codeFor, toDoc, diffFields, cleanRack, convertOld, pickExpiredItems, ITEM_START, BLANK_START, FALLBACK_START } from "../src/model.js";

test("retention: picks only items shipped more than 60 days ago (milliseconds or date text)", () => {
  const now = Date.parse("2026-10-20T12:00:00Z"), d = n => now - n * 86400000;
  const bs = [{ id: 1, status: "shipped", shippedAt: d(61) }, { id: 2, status: "shipped", shippedAt: d(59) }, { id: 3, status: "stored", shippedAt: d(90) },
    { id: 4, status: "shipped", shippedAt: "" }, { id: 5, status: "shipped" }, { id: 6, status: "shipped", shippedAt: "garbage" }, null,
    { id: 7, status: "shipped", shippedAt: new Date(d(70)).toISOString() }];
  assert.deepEqual(pickExpiredItems(bs, now).map(b => b.id), [1, 7]);
});

test("codes: every number gets its own 4-character code, in every range that is handed out", () => {
  const seen = new Set();
  for (let n = 0; n < 1048576; n++) seen.add(codeFor(n));
  assert.equal(seen.size, 1048576);
  for (const n of [0, ITEM_START, FALLBACK_START, BLANK_START, 1048575]) assert.match(codeFor(n), /^I-[0-9A-HJKMNP-TV-Z]{4}$/);
});

test("items: the saved record has only known fields, a worked-out status and short history", () => {
  const it = { id: "x", code: "I-7F3K", job: "Job 1", po: "None", type: "pallet", l: 40, w: 48, h: 50, rack: "R2", side: "w", level: "top", at: 10,
    flag: false, by: "Sam R.", t: 1, junk: "no", hist: Array.from({ length: 80 }, (_, k) => ({ t: k })) };
  const d = toDoc(it);
  assert.equal(d.status, "stored"); assert.equal(d.junk, undefined); assert.equal(d.id, undefined); assert.equal(d.hist.length, 50); assert.equal(d.hist[0].t, 30);
  assert.equal(toDoc({ ...it, shippedAt: 5, dock: 1 }).status, "shipped");
  const c = toDoc({ ...it, customer: "Test Builders", itemNo: "12", unknown: true });
  assert.equal(c.customer, "Test Builders"); assert.equal(c.itemNo, "12"); assert.equal(c.unknown, true);
  const n = toDoc({ ...it, rack: null });
  assert.equal(n.status, "new"); assert.equal(n.rack, null); assert.ok(!("level" in n) && !("at" in n) && !("side" in n));
});

test("items: only changed fields are sent, and removed fields are deleted", () => {
  assert.deepEqual(diffFields(null, { a: 1 }), { set: { a: 1 }, removed: [], changed: true });
  assert.equal(diffFields({ a: 1, h: [{ t: 1 }] }, { a: 1, h: [{ t: 1 }] }).changed, false);
  const d = diffFields({ a: 1, b: 2, shippedAt: 9 }, { a: 1, b: 3, h: [] });
  assert.deepEqual(d.set, { b: 3, h: [] }); assert.deepEqual(d.removed, ["shippedAt"]);
});

test("racks: good sizes pass, broken ones are ignored", () => {
  const ok = { len: 1200, levels: [{ id: "bottom", name: "Bottom", clear: 90 }] };
  assert.deepEqual(cleanRack(ok), ok);
  for (const bad of [null, {}, { ...ok, len: 50 }, { ...ok, levels: [] }, { ...ok, levels: [{ id: "x", name: "X", clear: 5 }] }, { ...ok, levels: Array(7).fill(ok.levels[0]) }])
    assert.equal(cleanRack(bad), null);
});

test("old boxes: rack boxes keep their side, level and rough position without overlapping; others wait for a spot", () => {
  const lv = [{ id: "bottom", name: "Bottom", clear: 90 }, { id: "middle", name: "Middle", clear: 60 }, { id: "top", name: "Top", clear: 75 }];
  const racks = { R2: { len: 1200, levels: lv } }, faces = { R2w: { rack: "R2", side: "w" }, R2e: { rack: "R2", side: "e" } };
  let n = 0; const id = () => "n" + n++;
  const boxes = [
    { label: "Job 1", shape: "square", spot: "R2", side: "w", level: "top", pos: .5, status: "stored", movedBy: "Sam", movedAt: "2026-01-02T00:00:00Z", notes: "fragile", location: "Reno" },
    { label: "Job 2", shape: "tall box", spot: "R2", side: "w", level: "top", pos: .5, status: "stored" },
    { label: "Job 3", shape: "hexagon", spot: "S1", side: "c", level: "middle", pos: .5, status: "stored" },
    { label: "Job 4", shape: "triangle", spot: "R2", side: "e", level: "gone", status: "stored" },
    { label: "Job 5", shape: "square", spot: "R2", side: "w", level: "top", status: "shipped" }
  ];
  const out = convertOld(boxes, { racks, faces, codes: ["I-AAAA", "I-BBBB", "I-CCCC", "I-DDDD"], id, layoutName: s => ({ S1: "Shelf 1", R2: "Rack 2" })[s],
    existing: [{ rack: "R2", side: "w", level: "top", at: 600, l: 40, w: 48 }] });
  assert.equal(out.length, 4);
  const [a, b, c, d] = out;
  assert.equal(a.rack, "R2"); assert.equal(a.side, "w"); assert.equal(a.level, "top"); assert.equal(a.code, "I-AAAA"); assert.equal(a.by, "Sam");
  assert.equal(a.t, Date.parse("2026-01-02T00:00:00Z")); assert.match(a.note, /fragile\. Destination: Reno\. Copied from the old map/);
  // Nothing overlaps: the existing item at 600-640 and the two copied boxes.
  const spans = [[600, 640], [a.at, a.at + 40], [b.at, b.at + 48]].sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] >= spans[i - 1][1] + 2, "overlap " + JSON.stringify(spans));
  assert.ok(Math.abs(a.at - 580) < 80 && Math.abs(b.at - 576) < 140, "near the old middle position");
  assert.equal(b.type, "pallet"); assert.ok(Math.max(b.l, b.w) > 50, "tall box becomes an oversize pallet");
  assert.equal(c.rack, null); assert.equal(c.type, "box"); assert.match(c.note, /Was on Shelf 1/);
  assert.equal(d.rack, null); assert.equal(d.flag, true); assert.match(d.note, /Was on Rack 2/);
  for (const it of out) assert.equal(toDoc(it).status, it.rack ? "stored" : "new");
});

// ---------- Floor plan (src/layout.js) ----------
import { DEFAULT_LAYOUT, normalize, byId, makeItem, turn, bounds } from "../src/layout.js";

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
import { moveItem, resizeItem, planProblems, viewBox, MIN } from "../src/layout.js";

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
  const turned = items.map(i => (i.id === "R2" ? turn(i) : i)); // 260 long, 46 wide → 46 long, 260 wide
  assert.match(planProblems(turned).join(" "), /Rack 2 is wider than it is long/);
});
test("edit floor plan: the shown part of the map grows to hold anything moved outside it", () => {
  const items = normalize(null).items;
  assert.deepEqual(viewBox(items), { x: 64, y: 34, w: 996, h: 600 }); // GK's plan: the map as drawn before
  const far = items.map(i => (i.id === "S1" ? { ...i, x: 1200, y: 700 } : i));
  const b = viewBox(far);
  assert.ok(b.x <= 64 && b.y <= 34 && b.x + b.w >= 1200 + 68 && b.y + b.h >= 700 + 14, JSON.stringify(b));
});

test("items: field order from the database doesn't count as a change", () => {
  const a = { hist: [{ from: "x", to: "y", by: "S", t: 1, how: "scan" }], job: "Job 1" };
  const b = { job: "Job 1", hist: [{ how: "scan", t: 1, by: "S", to: "y", from: "x" }] };
  assert.equal(diffFields(a, b).changed, false);
  assert.equal(diffFields(a, { ...b, hist: [] }).changed, true);
});

// ---------- Rack setup (src/racks.js) ----------
import { DEFAULT_RACK_SETUP, buildRacks } from "../src/racks.js";
import { RACK_IDS } from "../src/floorplan.js";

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
const planItems = () => normalize(DEFAULT_LAYOUT).items;

test("racks: the rack setup rebuilds the old hand-written tables exactly", () => {
  const plan = planItems(), BY = Object.fromEntries(plan.map(o => [o.id, o]));
  const { racks, faces, walks, letters } = buildRacks(DEFAULT_RACK_SETUP, plan);
  // racks: same ids, names from the floor plan, Rack 1 longer, same three levels from the floor up
  const levels = [{ id: "bottom", name: "Bottom", clear: 90 }, { id: "middle", name: "Middle", clear: 60 }, { id: "top", name: "Top", clear: 75 }];
  assert.deepEqual(racks, Object.fromEntries(["R1", "R2", "R3", "R4", "R5"].map(id => [id, { id, name: BY[id].name, len: id === "R1" ? 1440 : 1200, levels }])));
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

// ---------- Edit floor plan: adding, renaming, turning, deleting (ticket 3) ----------
import { MAX_DOCKS, CHANGEABLE } from "../src/layout.js";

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
test("edit floor plan: only shelves, stage zones, areas and labels are renamed, turned or deleted", () => {
  assert.deepEqual([...CHANGEABLE].sort(), ["area", "label", "shelf", "stage"]);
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
