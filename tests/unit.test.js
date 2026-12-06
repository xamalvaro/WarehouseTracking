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
import { DEFAULT_LAYOUT, normalize, boxPoint, placeAt, byId, makeItem, boxesOn, turn, aisleLabels, areaName, clone } from "../src/layout.js";

test("layout: the built-in map keeps the ids boxes already point at", () => {
  const L = normalize(null);
  for (const id of ["R1", "R2", "R3", "R4", "R5", "S1", "S2", "S3", "S5", "TS", "SZ1", "SZ2"]) assert.ok(byId(L, id), id);
  assert.equal(L.items[0].kind, "building");
});
test("layout: a box on a rack moves and stretches with the rack", () => {
  const L = normalize(null), box = { spot: "R2", side: "w", level: "middle", pos: .5 };
  const a = boxPoint(box, L);
  const r = byId(L, "R2"); r.x += 100; r.y += 10; r.h *= 2;
  const b = boxPoint(box, L);
  assert.equal(b.x - a.x, 100);
  assert.equal(b.y, r.y + r.h / 2 - 4);
});
test("layout: boxes on shelves and stage zones are listed, not drawn; a removed spot is not drawn", () => {
  const L = normalize(null);
  assert.equal(boxPoint({ spot: "S1" }, L).shelf, 1);
  assert.equal(boxPoint({ spot: "GONE" }, L), null);
  assert.deepEqual(boxPoint({ spot: "", x: 300, y: 400 }, L), { x: 300, y: 400, k: 10 });
});
test("layout: clicking a rack column sets the level and asks which aisle when it has two", () => {
  const L = normalize(null), r = byId(L, "R2");
  const p = placeAt({ x: r.x + r.w * 5 / 6, y: r.y + r.h / 4 }, "middle", L);
  assert.equal(p.spot, "R2"); assert.equal(p.level, "top"); assert.equal(p.ask, true); assert.equal(p.pos, .25);
  const one = placeAt({ x: byId(L, "R1").x + 2, y: 100 }, "middle", L);
  assert.equal(one.level, "bottom"); assert.equal(one.ask, false); assert.equal(one.side, "e");
  const floor = placeAt({ x: 600, y: 420 }, "top", L);
  assert.equal(floor.spot, ""); assert.equal(floor.x, 600);
  assert.equal(placeAt({ x: 450, y: 330 }, "top", L).spot, "SZ1");
});
test("layout: a turned (horizontal) rack still places and draws boxes", () => {
  const L = normalize(null), i = L.items.findIndex(x => x.id === "R2");
  L.items[i] = turn(L.items[i]);
  const r = L.items[i];
  assert.ok(r.w > r.h);
  const p = placeAt({ x: r.x + r.w * .75, y: r.y + 2 }, "middle", L);
  assert.equal(p.level, "bottom"); assert.equal(p.pos, .75);
  const q = boxPoint({ ...p, side: "w" }, L);
  assert.ok(q.x > r.x && q.x < r.x + r.w && q.y > r.y && q.y < r.y + r.h);
  assert.equal(aisleLabels(L).filter(a => a.rack === "R2").length, 2);
});
test("layout: bad saved data is cleaned up and can never blank the map", () => {
  assert.equal(normalize({ items: "nope" }).items.length, DEFAULT_LAYOUT.items.length);
  const L = normalize({ items: [{ id: "R9", kind: "rack", x: "a", y: 5, w: -3, h: 99, sides: {} }, { id: "R9", kind: "rack" }, { kind: "shelf" }, { id: "Z", kind: "evil" }, { id: "A", kind: "area", color: "red;x" }] });
  assert.equal(L.items[0].kind, "building");
  const r = byId(L, "R9");
  assert.equal(r.x, 0); assert.ok(r.w >= 6); assert.deepEqual(r.sides, { e: "Aisle" });
  assert.equal(L.items.filter(i => i.id === "R9").length, 1);
  assert.equal(byId(L, "A").color, "#8a9499");
  assert.ok(!byId(L, "Z"));
});
test("layout: new items get unused ids and names; boxes block deleting", () => {
  const L = normalize(null), s = makeItem("shelf", L), r = makeItem("rack", L);
  assert.equal(s.id, "S4"); assert.equal(s.name, "Shelf 6");
  assert.equal(r.id, "R6");
  assert.equal(boxesOn("S1", [{ spot: "S1", status: "stored" }, { spot: "S1", status: "shipped" }, { spot: "S2" }]).length, 1);
});
test("layout: describes floor spots by area or nearest aisle", () => {
  const L = normalize(null);
  assert.equal(areaName({ x: 600, y: 200 }, L), "JK");
  assert.equal(areaName({ x: 480, y: 100 }, L), "24hrOffice");
  assert.match(areaName({ x: 300, y: 400 }, clone(L)), /^Open floor near /);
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
  assert.throws(() => buildRacks({ ...base, walkways: [...base.walkways, ["R3e"]] }, plan), /in two walkways/);
  assert.throws(() => buildRacks({ ...base, walkways: base.walkways.slice(1) }, plan), /isn't in any walkway/);
  assert.throws(() => buildRacks({ ...base, walkways: [...base.walkways, ["R9e"]] }, plan), /isn't in the rack setup/);
  assert.throws(() => buildRacks(base, plan.filter(o => o.id !== "R5")), /not on the floor plan/);
});
