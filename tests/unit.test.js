// Quick checks that need no emulator: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
// ---------- Items and label codes (src/model.js) ----------
import { codeFor, toDoc, diffFields, cleanRack, statusOf, FIELDS, pickExpiredItems, ITEM_START, BLANK_START, FALLBACK_START, misfit, OVERHANG, alongOf, deepOf, goodWeight, MAX_LBS, MAX_ITEM_NO, itemCodes, tidyItemNo, NOTE_MAX, cleanNote, onOther, onFloor, stillHereDue, stillHereWords, lastSeen, SEEN_MS, storedTooLong, storedTooLongWords, TOO_LONG_DAYS } from "../src/model.js";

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
  assert.equal(toDoc({ ...it, addedBy: "sam@example.com" }).addedBy, "sam@example.com");
  const n = toDoc({ ...it, rack: null });
  assert.equal(n.status, "needsSpot"); assert.equal(n.rack, null); assert.ok(!("level" in n) && !("at" in n) && !("side" in n));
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
  for (const bad of [null, {}, { ...ok, len: 11 }, { ...ok, len: 10001 }, { ...ok, levels: [] }, { ...ok, levels: [{ id: "x", name: "X", clear: 5 }] }, { ...ok, levels: Array(7).fill(ok.levels[0]) }])
    assert.equal(cleanRack(bad), null);
});

test("items: one name for an item that isn't on a rack yet: needsSpot", () => {
  assert.equal(statusOf({ rack: null }), "needsSpot");
  assert.equal(statusOf({ rack: "R2" }), "stored");
  assert.equal(statusOf({ rack: null, shippedAt: 5 }), "shipped");
  // On the floor (BA:4b): stored, with no rack; a broken letter isn't the floor.
  assert.equal(statusOf({ rack: null, floor: "A" }), "stored");
  assert.equal(statusOf({ rack: null, floor: "a" }), "needsSpot");
  assert.equal(statusOf({ rack: null, floor: null }), "needsSpot");
  assert.equal(statusOf({ rack: null, floor: "A", shippedAt: 5 }), "shipped");
  // On the floor – other (BA:4c) is on the floor too; only "OTHER" in capitals.
  assert.equal(statusOf({ rack: null, floor: "OTHER", floorNote: "by Dock 2" }), "stored");
  assert.equal(statusOf({ rack: null, floor: "Other" }), "needsSpot");
  assert.ok(FIELDS.includes("addedBy"));
});

// ---------- Weight and what a level refuses (BA:4a) ----------
test("weight: whole pounds from 1 to 10,000; anything else isn't a weight", () => {
  assert.equal(MAX_LBS, 10000);
  for (const ok of [1, 350, 10000]) assert.ok(goodWeight(ok), String(ok));
  for (const bad of [0, -5, 10001, 2.5, "300", null, undefined, NaN, Infinity]) assert.ok(!goodWeight(bad), String(bad));
  assert.ok(FIELDS.includes("weight"));
  const d = { code: "I-7F3K", job: "J", po: "", type: "pallet", l: 40, w: 48, h: 50, rack: null, flag: false, by: "Sam R.", t: 1 };
  assert.equal(toDoc({ ...d, weight: 350 }).weight, 350);
  assert.ok(!("weight" in toDoc(d)));
});
test("a level refuses an item too tall for it or heavier than its weight limit; no weight entered is never refused by weight", () => {
  // Middle: fits items up to 60 in, takes loads up to 300 lbs. Top: 75 in, no weight limit.
  const middle = { id: "middle", name: "Middle", clear: 60, maxWeight: 300 }, top = { id: "top", name: "Top", clear: 75 };
  const it = (h, weight) => ({ l: 40, w: 48, h, ...(weight === undefined ? {} : { weight }) });
  assert.equal(misfit(it(60, 300), middle), "");     // exactly at both limits: fits
  assert.equal(misfit(it(61, 100), middle), "tall");
  assert.equal(misfit(it(50, 301), middle), "heavy");
  assert.equal(misfit(it(70, 900), middle), "tall"); // both: too tall is said first
  assert.equal(misfit(it(50), middle), "");          // weight not entered
  assert.equal(misfit(it(50, 9000), top), "");       // no weight limit on Top
});
test("too deep: an item goes in if either side fits the depth + OVERHANG (turned if need be); no depth entered is never refused by depth", () => {
  const lv = { id: "1", name: "Level 1", clear: 60, maxWeight: 300 };
  const it = (l, w, h = 20, weight) => ({ l, w, h, ...(weight === undefined ? {} : { weight }) });
  assert.equal(OVERHANG, 3);
  assert.equal(misfit(it(48, 40), lv, 50), "");         // a pallet on a 50 in rack side, longer side in
  assert.equal(misfit(it(96, 40), lv, 50), "");         // longer side too deep: turned, it still goes on
  assert.equal(misfit(it(40, 96), lv, 50), "");         // whichever side it is
  assert.equal(misfit(it(53, 60), lv, 50), "");         // shorter side exactly at the limit (50 + 3): fits
  assert.equal(misfit(it(54, 60), lv, 50), "deep");     // both sides over: too deep
  // Along the rack: the shorter side, or the longer one once turned; into it, the other.
  assert.deepEqual([alongOf(it(48, 40), 50), deepOf(it(48, 40), 50)], [40, 48]);
  assert.deepEqual([alongOf(it(40, 96), 50), deepOf(it(40, 96), 50)], [96, 40]);
  assert.deepEqual([alongOf(it(40, 96)), deepOf(it(40, 96))], [40, 96]); // no depth: never turned
  assert.equal(misfit(it(36, 30), lv), "");             // no depth entered
  assert.equal(misfit(it(36, 30), lv, null), "");
  assert.equal(misfit(it(36, 30, 70, 900), lv, 24), "deep"); // too deep is said first (no level of it will do)
  assert.equal(misfit(it(20, 20, 70, 900), lv, 24), "tall");  // then too tall, then too heavy
  assert.equal(misfit(it(20, 20, 20, 900), lv, 24), "heavy");
});
test("every misfit( in the app is given the rack's or shelf's depth (a forgotten one would let a too-deep item on)", () => {
  const src = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  // The top-level arguments of each call: commas inside (), {} or [] don't count.
  const args = at => {
    let depth = 0, n = 1;
    for (let i = at; i < src.length; i++) {
      const c = src[i];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) { if (depth-- === 0) return n; }
      else if (c === "," && depth === 0) n++;
    }
    return n;
  };
  const calls = [...src.matchAll(/\bmisfit(Words)?\(/g)].map(m => ({ at: m.index, n: args(m.index + m[0].length) }));
  assert.ok(calls.length >= 8, `found ${calls.length} calls`);
  const bad = calls.filter(c => c.n < 3).map(c => src.slice(c.at, c.at + 60));
  assert.deepEqual(bad, [], "misfit( calls without a depth");
});
test("weight limits: read back per level from the rack's map; broken ones or ones for a removed level are dropped", () => {
  const levels = [{ id: "bottom", name: "Bottom", clear: 90 }, { id: "middle", name: "Middle", clear: 60 }];
  const r = cleanRack({ len: 1200, levels, maxWeight: { middle: 300, bottom: 2.5, gone: 100 } });
  assert.deepEqual(r.levels, [{ id: "bottom", name: "Bottom", clear: 90 }, { id: "middle", name: "Middle", clear: 60, maxWeight: 300 }]);
  for (const bad of [null, "300", [300], { middle: "300" }, { middle: 0 }, { middle: 10001 }])
    assert.ok(cleanRack({ len: 1200, levels, maxWeight: bad }).levels.every(l => !("maxWeight" in l)), JSON.stringify(bad));
});

// ---------- Floor plan (src/layout.js) ----------
import { DEFAULT_LAYOUT, normalize, byId, makeItem, turn, bounds } from "../src/layout.js";
import { SKETCH_LAYOUT } from "./sketch-plan.mjs";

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
// GK's plan as drawn by eye before BA:5a (a sketch floor plan): the walkway checks below move racks by plan units on it.
const planItems = () => normalize(SKETCH_LAYOUT).items;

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

// ---------- Real size and space in square feet (BA:1) ----------
import { spaceOf, MAX_FT } from "../src/layout.js";

// A small plan, sketched by hand before writing the code:
//   Warehouse walls x 0..100, y 0..50, real size 200 ft × 100 ft = 20,000 sq ft.
//   One plan unit across is 2 ft and one unit down is 2 ft, so 1 square unit = 4 sq ft.
//   Acme   (tenant) x 0..40,  y 0..50  = 2,000 sq units, but Beta is drawn on top of its corner:
//   Beta   (tenant) x 0..20,  y 0..25  =   500 sq units → 2,000 sq ft. Acme keeps 1,500 → 6,000 sq ft.
//   Beta   (tenant) x 60..70, y 0..10  =   100 sq units →   400 sq ft (same name: Beta adds up to 2,400).
//   Office (zone)   x 60..100, y 30..50 =  800 sq units, but Charging is drawn on top of its corner.
//   Charging (zone) x 90..110, y 40..60: only x 90..100, y 40..50 is inside the walls = 100 → 400 sq ft.
//                   Office keeps 700 → 2,800 sq ft.
//   Tenant space 6,000 + 2,400 = 8,400. Not usable 2,800 + 400 = 3,200.
const sketch = (size = { lengthFt: 200, widthFt: 100 }) => [
  { id: "W", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 100, h: 50, ...size },
  { id: "a1", kind: "area", name: "Acme", x: 0, y: 0, w: 40, h: 50, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "b1", kind: "area", name: "Beta", x: 0, y: 0, w: 20, h: 25, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "b2", kind: "area", name: "Beta ", x: 60, y: 0, w: 10, h: 10, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "o", kind: "area", name: "Office", x: 60, y: 30, w: 40, h: 20, fill: false, color: "#8a9499", lx: .5, ly: .5 },
  { id: "c", kind: "area", name: "Charging", x: 90, y: 40, w: 20, h: 20, fill: false, color: "#8a9499", lx: .5, ly: .5 },
  { id: "S1", kind: "shelf", name: "Shelf 1", x: 50, y: 20, w: 10, h: 5 }
];
const rounded = rows => rows.map(r => [r.name, Math.round(r.sqft)]);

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
import { rackSpace, spaceReport, goodDepth, MAX_DEPTH } from "../src/space.js";

// Racks sketched by hand before writing the code (lengths and depths in inches; 144 sq in = 1 sq ft):
//   X: 120 long (10 ft), depth 24 (2 ft), two sides, levels Bottom and Top.
//      Floor: 10 × 2 × 2 sides = 40 sq ft. Shelf area: 40 × 2 levels = 80 sq ft.
//      Bottom: west side 60 in used, east side 150 in (runs past the end: counts as the whole 120) → (60 + 120) × 24 / 144 = 30.
//      Top: nothing. X: total 80, used 30, free 50.
//   Y: 144 long (12 ft), depth 36 (3 ft), one side, one level "Top". Floor 36 sq ft = shelf area 36.
//      Top: 72 in used → 72 × 36 / 144 = 18. Y: total 36, used 18, free 18.
//   Z: 120 long, no depth yet, one side, level "Top" with 10 in used: listed as missing, left out of every total.
//   Totals: 80 + 36 = 116, used 48, free 68. Racks' floor 40 + 36 = 76.
//   By level name across racks: Bottom 40 total, 30 used. Top 40 + 36 = 76 total, 0 + 18 = 18 used.
//   Floor space with BA:1's sketch plan (building 20,000; tenant 8,400; not usable 3,200; Shelf 1 x 50..60, y 20..25 =
//   50 square units × 4 = 200 sq ft): 20,000 − 8,400 − 3,200 − 200 − 76 = 8,124.
const sketchRacks = (zDepth) => [
  { id: "X", name: "Rack X", len: 120, depth: 24, levels: [
    { id: "b", name: "Bottom", used: [60, 150] },
    { id: "t", name: "Top", used: [0, 0] }] },
  { id: "Y", name: "Rack Y", len: 144, depth: 36, levels: [{ id: "t", name: "Top", used: [72] }] },
  { id: "Z", name: "Rack Z", len: 120, depth: zDepth, levels: [{ id: "t", name: "Top", used: [10] }] }
];
const sqftRow = r => [r.name, Math.round(r.total), Math.round(r.used), Math.round(r.free)];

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

// ---------- Export to Excel (src/xlsx.js, src/export.js; BA:2b) ----------
import { toXlsx, colName, excelDay } from "../src/xlsx.js";
import { itemsSheet, spaceSheet, workbook } from "../src/export.js";
import { shownSpace, freeFloorWords, storageFreeWords } from "../src/space.js";
import { readXlsx, values } from "./xlsx-read.mjs";

test("excel: text stays text exactly as typed; numbers are numbers; empty cells are left out", () => {
  const odd = ["00123", "A_x0041_B", "_x005F_", "=1+1", "+SUM(A1)", "2026-10-20", "1e5", "  two spaces ", "a < b & c > \"d\"", "line1\nline2", "café ☕ 🙂"];
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [odd, [1, 2.5, 0, -3, null, "", undefined, 7]] }]));
  assert.deepEqual(sheets[0].rows[0].map(c => [c.t, c.v]), odd.map(v => ["s", v]));
  assert.deepEqual(values(sheets[0])[1], [1, 2.5, 0, -3, "", "", "", 7]);
  assert.equal(sheets[0].rows[1].filter(Boolean).length, 5);
});
test("excel: characters a file can't hold are dropped, not the whole file broken", () => {
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [["bell\u0007 nul\u0000 ok", "half \ud83d emoji", NaN, Infinity]] }]));
  assert.deepEqual(values(sheets[0])[0], ["bell nul ok", "half  emoji"]);
});
test("excel: dates are Excel day numbers in this phone's time; formats and bold are kept", t => {
  // In a time zone that isn't UTC, so a file written in UTC time would be caught here (test machines run in UTC).
  const tz = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  // 1 Jan 2025 is day 45,658 in Excel; 8 Dec 2026 is 341 days after 1 Jan 2026 (day 46,023): day 46,364.
  const at = new Date(2026, 11, 8, 14, 5).getTime();
  assert.ok(Math.abs(excelDay(at) - (46364 + (14 * 60 + 5) / 1440)) < 1e-9);
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [[{ v: at, f: "datetime" }, { v: at, f: "date", b: true }, { v: 1234, f: "int" }, { v: 0.6, f: "pct" }, { v: "Total", b: true }]] }]));
  assert.deepEqual(sheets[0].rows[0].map(c => [c.fmt, c.bold]), [[22, false], [14, true], [3, false], [9, false], [0, true]]);
  assert.ok(Math.abs(sheets[0].rows[0][0].v - excelDay(at)) < 1e-9);
});
test("excel: a cell format that doesn't exist is refused, not written into a file Excel would repair", () => {
  assert.throws(() => toXlsx([{ name: "T", rows: [[{ v: 1, f: "money" }]] }]), /No such cell format: money/);
});
test("excel: column letters, sheet names, frozen first row and column widths", () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(colName), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  const { sheets } = readXlsx(toXlsx([
    { name: "Items", rows: [["a"]], freeze: true, widths: [10, 20] },
    { name: "items", rows: [] },
    { name: "a:b/c?d*e[f]g\\h and a very long name past 31", rows: [] }
  ]));
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Sheet 2", "a b c d e f g h and a very long"]);
  assert.deepEqual(sheets.map(s => s.frozen), [true, false, false]);
  assert.deepEqual(sheets[0].widths, [10, 20]);
});

// Two items, made up for the test. Expected Items sheet, written before the code:
//   Customer | Job | PO | Item # | Label | Type | Size | Length (in) | Width (in) | Height (in) | Aisle | Level |
//   Section | Where | Needs attention | Notes | Last moved by | Last moved | Added
//   Test Builders | Ridgeview Elementary | 00123 | 7 | I-7KQ2 | Pallet | Medium | 48 | 40 | 36 | B | Top | 3 |
//     Aisle B · Rack 2, Top level | Yes | wet on one side | Sam | (date and time) | (date)
//   (no customer) | 2026-10-20 | (no PO) | | I-ABCD | Box | | 12 | 12 | 12 | | | | Needs a spot | | | | |
const ITEM_ROWS = () => [
  { customer: "Test Builders", job: "Ridgeview Elementary", po: "00123", itemNo: "7", label: "I-7KQ2", type: "Pallet", size: "Medium",
    l: 48, w: 40, h: 36, weight: 350, aisle: "B", level: "Top", section: 3, where: "Aisle B · Rack 2, Top level", attention: "Yes", damaged: "Corner crushed",
    notes: "wet on one side", by: "Sam", movedAt: new Date(2026, 11, 8, 14, 5).getTime(), addedAt: new Date(2026, 11, 1, 9, 0).getTime() },
  { customer: "", job: "2026-10-20", po: undefined, itemNo: "", label: "I-ABCD", type: "Box", size: "", l: 12, w: 12, h: 12, weight: null,
    aisle: "", level: "", section: null, where: "Needs a spot", attention: "", notes: "", by: "", movedAt: null, addedAt: null }
];
test("excel: the Items sheet, cell by cell", () => {
  const s = readXlsx(toXlsx([itemsSheet(ITEM_ROWS())])).sheets[0], v = values(s);
  assert.equal(s.name, "Items");
  assert.deepEqual(v[0], ["Customer", "Job", "PO", "Item #", "Label", "Type", "Size", "Length (in)", "Width (in)", "Height (in)", "Weight (lbs)", "Aisle", "Level",
    "Section", "Where", "Needs attention", "Damaged on arrival", "Notes", "Last moved by", "Last moved", "Added", "On the map", "On hold"]);
  assert.ok(s.rows[0].every(c => c.bold), "header is bold");
  assert.ok(s.frozen, "header stays in view");
  assert.equal(s.widths.length, 23);
  assert.deepEqual(v[1].slice(0, 19), ["Test Builders", "Ridgeview Elementary", "00123", "7", "I-7KQ2", "Pallet", "Medium", 48, 40, 36, 350, "B", "Top", 3,
    "Aisle B · Rack 2, Top level", "Yes", "Corner crushed", "wet on one side", "Sam"]);
  assert.deepEqual(s.rows[1].slice(0, 14).map(c => c.t).join(""), "sssssssnnnnssn", "sizes, weight and section are numbers, the rest text");
  assert.deepEqual([s.rows[1][19].fmt, s.rows[1][20].fmt], [22, 14]);
  assert.ok(Math.abs(s.rows[1][19].v - (46364 + (14 * 60 + 5) / 1440)) < 1e-9, "last moved: 8 Dec 2026 14:05");
  assert.ok(Math.abs(s.rows[1][20].v - (46357 + 9 / 24)) < 1e-9, "added: 1 Dec 2026 9:00, shown as the date");
  assert.deepEqual(v[2], ["", "2026-10-20", "", "", "I-ABCD", "Box", "", 12, 12, 12, "", "", "", "", "Needs a spot"]);
  assert.equal(s.rows[2][1].t, "s", "a job that looks like a date stays text");
  assert.equal(v.length, 3);
});

// The Space sheet for BA:1's sketch plan and BA:2's racks X and Y (numbers worked out in the comments above them).
// Written before the code:
//   Building     | Length (ft) | Width (ft) | Sq ft          ← bold
//   Real size    | 200         | 100        | 20,000
//   (blank)
//   The building | Sq ft  | Of building                    ← bold
//   Floor space  | 8,124  | 41%      (8,124 / 20,000 = 0.4062)
//   Racks        | 76     | 0%       (0.0038; the card says "under 1%")
//   Shelves      | 200    | 1%
//   Tenant space | 8,400  | 42%
//   Not usable   | 3,200  | 16%
//   (the floor space note) (blank)
//   Rack space | Level      | Sq ft | Used | Free | Used %   ← bold
//   Rack X     | All levels | 80    | 30   | 50   | 37.5%    ← bold
//   Rack X     | Top        | 40    | 0    | 40   | 0%
//   Rack X     | Bottom     | 40    | 30   | 10   | 75%
//   Rack Y     | All levels | 36    | 18   | 18   | 50%      ← bold
//   Rack Y     | Top        | 36    | 18   | 18   | 50%
//   Total      |            | 116   | 48   | 68   | 48/116   ← bold
//   (blank)  Level, all racks | Used %: Top 18/76, Bottom 75%
//   (blank)  Tenant space | Sq ft | Of building: Acme 6,000 30%; Beta 2,400 12%; Total 8,400 42%
//   (blank)  Not usable: Office 2,800 14%; Charging 400 2%; Total 3,200 16%
//   (blank)  (the drawing note)
test("excel: the Space sheet, cell by cell: the same numbers as the Space card", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2))),
    s = readXlsx(toXlsx([spaceSheet(S)])).sheets[0],
    v = values(s), at = t => v.findIndex((r, i) => r[0] === t && s.rows[i][0].bold); // a heading row
  assert.equal(s.name, "Space");
  assert.deepEqual(v.slice(0, 2), [["Building", "Length (ft)", "Width (ft)", "Sq ft"], ["Real size", 200, 100, 20000]]);
  const b = at("The building");
  assert.deepEqual(v.slice(b, b + 6), [["The building", "Sq ft", "Of building"], ["Floor space", 8124, 0.4062], ["Racks", 76, 0.0038],
    ["Shelves", 200, 0.01], ["Tenant space", 8400, 0.42], ["Not usable", 3200, 0.16]]);
  assert.deepEqual(v[b + 6], ["Floor space used", 0, 0]); // no loads on the floor in this sketch
  assert.match(v[b + 7][0], /loads in floor storage/);
  assert.equal(at("Floor storage"), -1, "no floor storage on the sketch: no table");
  const r = at("Rack space");
  assert.deepEqual(v.slice(r, r + 7), [["Rack space", "Level", "Sq ft", "Used", "Free", "Used %"],
    ["Rack X", "All levels", 80, 30, 50, 0.375], ["Rack X", "Top", 40, 0, 40, 0], ["Rack X", "Bottom", 40, 30, 10, 0.75],
    ["Rack Y", "All levels", 36, 18, 18, 0.5], ["Rack Y", "Top", 36, 18, 18, 0.5], ["Total", "", 116, 48, 68, 48 / 116]]);
  assert.deepEqual(s.rows.slice(r, r + 7).map(row => row[0].bold), [true, true, false, false, true, false, true], "headings, racks and total bold");
  assert.deepEqual([s.rows[r + 1][2].fmt, s.rows[r + 1][5].fmt], [3, 9], "sq ft as 1,234 and used as a percentage");
  const l = at("Level, all racks");
  assert.deepEqual(v.slice(l, l + 3), [["Level, all racks", "Used %"], ["Top", 18 / 76], ["Bottom", 0.75]]);
  const t = at("Tenant space");
  assert.deepEqual(v.slice(t, t + 4), [["Tenant space", "Sq ft", "Of building"], ["Acme", 6000, 0.3], ["Beta", 2400, 0.12], ["Total", 8400, 0.42]]);
  const n = at("Not usable");
  assert.deepEqual(v.slice(n, n + 4), [["Not usable", "Sq ft", "Of building"], ["Office", 2800, 0.14], ["Charging", 400, 0.02], ["Total", 3200, 0.16]]);
  assert.match(v[v.length - 1][0], /Worked out from the floor plan drawing/);
});
test("excel: the Space sheet before the size and a rack's depth are entered says so, like the card", () => {
  const v = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch({}), sketchRacks(null))))])).sheets[0]);
  assert.match(v[0][0], /once its real length and width are entered/);
  assert.ok(v.some(r => r[0] === "Rack Z" && r[2] === "Depth not entered"));
  assert.ok(v.some(r => /No depth yet for Rack Z:/.test(r[0])));
  const two = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch({}), [...sketchRacks(null), { ...sketchRacks(null)[2], id: "Z2", name: "Rack W" }])))])).sheets[0]);
  assert.ok(two.some(r => /No depth yet for Rack Z and Rack W:/.test(r[0])), "named as on the card");
  assert.ok(!v.some(r => r[0] === "Tenant space" || r[0] === "The building"), "no square feet of the plan without the size");
  const w = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch(), sketchRacks(null))))])).sheets[0]);
  assert.deepEqual(w.find(r => r[0] === "Floor space"), ["Floor space", "Needs every rack's depth"]);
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
test("excel: the whole file has an Items sheet then a Space sheet", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2)));
  const { sheets, files } = readXlsx(workbook(ITEM_ROWS(), S));
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Space"]);
  assert.equal(values(sheets[0]).length, 3);
  assert.ok(/<fills count="2">/.test(files["xl/styles.xml"]), "Excel needs the two standard fills");
});

// ---------- Download everything (src/backup.js) ----------
import { BACKUP_COLLECTIONS, BACKUP_META, backupJson, backupName, backupZip } from "../src/backup.js";
import { everythingWorkbook } from "../src/export.js";
import { unzip } from "./xlsx-read.mjs";

test("download everything: reads every collection and meta document firestore.rules lets anyone read", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    found = re => [...rules.matchAll(re)].map(m => m[1]).sort();
  // Top-level collections only: views/{key}/shipped (6B) is each shipping record's customer copy, made again from
  // shipments (customerCopyOf), so the file leaves it out.
  assert.deepEqual(found(/match \/(\w+)\/\{\w+\}\s*\{/g).filter(c => c !== "databases"), [...BACKUP_COLLECTIONS].sort(), "collections");
  assert.deepEqual(found(/match \/meta\/(\w+)\s*\{/g), [...BACKUP_META].sort(), "meta documents");
});
test("download everything: a zip of warehouse.xlsx (Items, Shipped, Shipping record, History, People, Space) and data.json, exactly as read", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2))),
    at = new Date(2026, 11, 8, 14, 5).getTime(),
    data = {
      items: { a1: { code: "I-5001", job: "Ridgeview Elementary", hist: [{ how: "move", from: "Needs a spot", to: "Aisle B", by: "Sam R.", t: at }], ch: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      deleted: { z9: { at: { $timestamp: "2026-12-01T00:00:00.000Z" } } },
      allowed: { "sam@example.com": { admin: true }, "jo@example.com": { admin: false } },
      boxes: {},
      customers: { "dana@example.com": { view: "c-test-builders-1", name: "Test Builders" } },
      views: { "c-test-builders-1": { name: "Test Builders", count: 0, sqft: 0, lbs: 0, noWeight: 0, items: [], at: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      requests: { r1: { view: "c-test-builders-1", name: "Test Builders", by: "dana@example.com", codes: ["I-5001"], note: "", status: "open", at: { $timestamp: "2026-12-08T22:06:00.000Z" } } },
      shipments: { s1: { at, dock: 2, by: "Sam R.", email: "sam@example.com", customer: "Test Builders", view: "c-test-builders-1", items: [{ id: "a3", code: "I-5003", job: "Test Builders", type: "pallet", from: "Aisle A" }], saved: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      charges: { k1: { month: "2026-12", key: "c-test-builders-1", customer: "Test Builders", kind: "manual", desc: "Forklift", qty: 1, unit: 8500, cents: 8500, at, by: "Sam R.", email: "sam@example.com" } },
      bills: {},
      sent: {},
      meta: { layout: { rev: 3, items: [{ id: "R1", kind: "rack" }] }, seq: { item: 5002 } },
    },
    xlsx = everythingWorkbook({
      items: ITEM_ROWS(),
      shipped: [{ job: "Test Builders", label: "I-5003", type: "Pallet", shippedAt: at, dock: "2", where: "Aisle A" }],
      history: [{ label: "I-5001", customer: "", job: "Ridgeview Elementary", t: at, by: "Sam R.", what: "Moved", from: "Needs a spot", to: "Aisle B" }],
      people: [{ email: "jo@example.com", admin: false }, { email: "sam@example.com", admin: true }],
      space: S,
    }),
    files = unzip(backupZip(xlsx, backupJson(data, { project: "demo-warehouse", madeAt: at, madeBy: "sam@example.com" })), true);
  assert.deepEqual(Object.keys(files), ["warehouse.xlsx", "data.json"]);
  const j = JSON.parse(files["data.json"].toString("utf8"));
  assert.deepEqual([j.format, j.version, j.project, j.madeBy], ["warehouse-backup", 1, "demo-warehouse", "sam@example.com"]);
  assert.deepEqual(j.collections, data, "every document, field for field");
  assert.deepEqual(j.counts, { items: 1, deleted: 1, allowed: 2, boxes: 0, customers: 1, views: 1, requests: 1, shipments: 1, charges: 1, bills: 0, sent: 0, meta: 2 });
  const { sheets } = readXlsx(files["warehouse.xlsx"]);
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Shipped", "Shipping record", "History", "People", "Space"]);
  const shipped = values(sheets[1]);
  assert.deepEqual(shipped[0].slice(-2), ["Shipped", "Dock"]);
  assert.deepEqual([shipped[1][1], shipped[1][4], shipped[1][14], shipped[1][23]], ["Test Builders", "I-5003", "Aisle A", "2"]);
  assert.equal(sheets[1].rows[1][22].fmt, 22, "shipped is a date and time");
  assert.deepEqual(values(sheets[3])[1].filter((v, i) => i !== 3), ["I-5001", "", "Ridgeview Elementary", "Sam R.", "Moved", "Needs a spot", "Aisle B"]);
  assert.deepEqual(values(sheets[4]), [["Email", "Role"], ["jo@example.com", "Worker"], ["sam@example.com", "Admin"]]);
  assert.equal(backupName(at), "warehouse-backup-2026-12-08.zip");
});

// ---------- The shipping record (5B, ADR 0023) ----------
import { shipmentsOf, customerCopyOf, SHIPMENT_ROW, SHIPMENT_MAX } from "../src/shipments.js";
import { shipmentsSheet } from "../src/export.js";

test("shipping record: one record per customer each time items ship, holding only a row's own fields", () => {
  const at = new Date(2026, 11, 17, 9, 30).getTime(),
    who = { at, dock: 2, by: "Ana T.", email: "ana@example.com" },
    it = (id, o) => ({ id, code: "I-" + id, job: "Job " + id, po: "PO-" + id, type: "pallet", l: 40, w: 48, h: 50, weight: 300, rack: "R1", side: "w", level: "top", at: 10, by: "Jo K.", note: "Fragile", hist: [{ how: "move" }], addedBy: "jo@example.com", ...o }),
    recs = shipmentsOf(
      [
        { it: it("5001", { customer: "Test Builders", c2: "BOL-9" }), from: "Aisle A, Top level, section 2" },
        { it: it("5002", { customer: "Cortez Flooring", po: "None", weight: undefined, itemNo: "" }), from: "Floor B" },
        { it: it("5003", { customer: " test  builders " }), from: "Aisle B, Middle level, section 1" },
        { it: it("5004", { customer: "" }), from: "Floor A" },
      ],
      who,
    );
  assert.deepEqual(recs.map(r => [r.customer, r.view, r.items.map(i => i.code)]), [
    ["Test Builders", viewKey("Test Builders"), ["I-5001", "I-5003"]],
    ["Cortez Flooring", viewKey("Cortez Flooring"), ["I-5002"]],
    ["", "", ["I-5004"]],
  ]);
  assert.ok(recs.every(r => r.at === at && r.dock === 2 && r.by === "Ana T." && r.email === "ana@example.com"));
  // A row: what the item was and where it left from. Never its notes, history, who moved it or its spot on the rack.
  assert.deepEqual(recs[0].items[0], { id: "5001", code: "I-5001", job: "Job 5001", po: "PO-5001", c2: "BOL-9", type: "pallet", l: 40, w: 48, h: 50, weight: 300, from: "Aisle A, Top level, section 2" });
  // Standard 25: a field the item doesn't have is left out, never "" or null; an older PO of "None" means none.
  assert.deepEqual(recs[1].items[0], { id: "5002", code: "I-5002", job: "Job 5002", type: "pallet", l: 40, w: 48, h: 50, from: "Floor B" });
  assert.ok(recs.flatMap(r => r.items).every(row => Object.keys(row).every(k => SHIPMENT_ROW.includes(k))));
  // Shipped history (6B): the customer's copy drops who shipped, own fields and where from, and keeps a slip number
  // (6A) when the record has one. No customer: no copy.
  assert.deepEqual(customerCopyOf({ ...recs[0], slip: "PS-20261217-014" }), {
    at, dock: 2, slip: "PS-20261217-014",
    items: [{ code: "I-5001", job: "Job 5001", po: "PO-5001", type: "pallet", l: 40, w: 48, h: 50, weight: 300 }, { code: "I-5003", job: "Job 5003", po: "PO-5003", type: "pallet", l: 40, w: 48, h: 50, weight: 300 }],
  });
  assert.equal("slip" in customerCopyOf(recs[1]), false);
  assert.equal(customerCopyOf(recs[2]), null);
  // More than SHIPMENT_MAX (the rules' limit) for one customer: more records, none over it.
  const many = shipmentsOf(Array.from({ length: SHIPMENT_MAX + 3 }, (_, i) => ({ it: it(String(6000 + i), { customer: "Test Builders" }), from: "Floor A" })), who);
  assert.deepEqual(many.map(r => r.items.length), [SHIPMENT_MAX, 3]);
  assert.deepEqual(shipmentsOf([], who), []);
});
test("shipping record: Download everything's Shipping record sheet, one row per item, the tracked fields after Job", () => {
  const at = new Date(2026, 11, 17, 9, 30).getTime(),
    sh = shipmentsSheet(
      [{ at, dock: 2, by: "Ana T.", customer: "Test Builders", job: "Job 5001", po: "PO-1", c2: "BOL-9", label: "I-5001", type: "Pallet", l: 40, w: 48, h: 50, from: "Floor B" }],
      [{ key: "po", name: "PO" }, { key: "c2", name: "BOL" }],
    ),
    read = readXlsx(toXlsx([sh])).sheets[0],
    v = values(read);
  assert.equal(read.name, "Shipping record");
  assert.deepEqual(v[0], ["Shipped", "Dock", "Shipped by", "Customer", "Job", "PO", "BOL", "Label", "Type", "Length (in)", "Width (in)", "Height (in)", "Weight (lbs)", "Left from"]);
  assert.deepEqual(v[1].slice(1), [2, "Ana T.", "Test Builders", "Job 5001", "PO-1", "BOL-9", "I-5001", "Pallet", 40, 48, 50, "", "Floor B"]);
  assert.equal(read.rows[1][0].fmt, 22, "shipped is a date and time");
});

import { shippedMatches } from "../src/shippedlist.js";
test("Shipped (9A): every word must be found; staff also search whose it is, its slip and who shipped it", () => {
  const ships = [
    { id: "a", customer: "Test Builders", slip: "PS-20261217-014", by: "Ana T.", items: [{ code: "I-0C1S", job: "Ridgeview Elementary", type: "pallet" }, { code: "I-0C1T", job: "Riverside Lofts", type: "box", po: "PO-77" }] },
    { id: "b", customer: "Oak Co", slip: "", by: "Sam R.", items: [{ code: "I-0C2A", job: "Ridgeview Elementary", type: "crate" }] },
  ];
  const ids = (q, staff = true, f = { po: true }) => shippedMatches(ships, q, f, staff).map(s => `${s.id}:${s.rows.length}`);
  assert.deepEqual(ids(""), ["a:2", "b:1"]);
  assert.deepEqual(ids("ridgeview elementary"), ["a:1", "b:1"], "words, not one phrase");
  assert.deepEqual(ids("oak ridgeview"), ["b:1"], "a customer word counts for each of its items");
  assert.deepEqual(ids("ps-20261217-014"), ["a:2"], "a slip number lists the whole shipment");
  assert.deepEqual(ids("0c1t po-77"), ["a:1"]);
  assert.deepEqual(ids("po-77", true, { po: false }), [], "PO only when the company tracks it");
  assert.deepEqual(ids("ana", false), [], "the customer page never searches who shipped");
});

// ---------- Floor storage (BA:3) ----------
import { MAX_FLOOR } from "../src/layout.js";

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
test("on the floor – other (BA:4c): its note is saved tidied, 1 to 40 characters, and only there", () => {
  const d = { code: "I-7F3K", job: "J", po: "", type: "pallet", l: 40, w: 48, h: 50, rack: null, flag: false, by: "Sam R.", t: 1 };
  assert.equal(NOTE_MAX, 40);
  assert.deepEqual(cleanNote("  by   Dock 2 "), "by Dock 2");
  assert.equal(cleanNote("x".repeat(50)).length, 40);
  for (const bad of ["", "   ", null, undefined, 5]) assert.equal(cleanNote(bad), "");
  const o = toDoc({ ...d, floor: "OTHER", floorNote: " by Dock 2 " });
  assert.deepEqual([o.floor, o.floorNote, o.status], ["OTHER", "by Dock 2", "stored"]);
  // Leaving Other: the note becomes null, never deleted (an older app deleting it is refused). Never on floor storage.
  assert.equal(toDoc({ ...d, floor: null, floorNote: "by Dock 2" }).floorNote, null);
  assert.equal(toDoc({ ...d, floor: "A", floorNote: "by Dock 2" }).floorNote, null);
  assert.ok(!("floorNote" in toDoc({ ...d, floor: "A" })));
  assert.ok(onOther({ floor: "OTHER" }) && !onOther({ floor: "A" }) && onFloor({ floor: "OTHER" }));
});
test("Still here? (FP:1): due 48 hours after a load on the floor – other was last seen, or put there", () => {
  const H = 3600000, M = 60000, T = 1_000_000_000_000;
  const load = { floor: "OTHER", floorNote: "by Dock 2", t: T, status: "stored" };
  assert.equal(SEEN_MS, 48 * H);
  // From before FP:1 (no seenAt): the time it was put there counts.
  assert.equal(stillHereDue(load, T + 47 * H + 59 * M), false);
  assert.equal(stillHereDue(load, T + 48 * H + M), true);
  // Confirmed since: from then.
  const seen = { ...load, seenAt: T + 24 * H };
  assert.equal(lastSeen(seen), T + 24 * H);
  assert.equal(stillHereDue(seen, T + 24 * H + 47 * H + 59 * M), false);
  assert.equal(stillHereDue(seen, T + 24 * H + 48 * H + M), true);
  // Only on the floor – other, and not shipped.
  for (const other of [{ ...load, floor: "A" }, { ...load, floor: null, rack: "R1" }, { ...load, shippedAt: T + H }])
    assert.equal(stillHereDue(other, T + 30 * 24 * H), false, JSON.stringify(other));
  // Its words: put down, or last seen once confirmed after it was put there.
  assert.equal(stillHereWords(load, T + 3 * 24 * H + H), "Still here? Put down 3 days ago · by Dock 2");
  assert.equal(stillHereWords({ ...load, seenAt: T }, T + 2 * 24 * H), "Still here? Put down 2 days ago · by Dock 2");
  assert.equal(stillHereWords(seen, T + 24 * H + 3 * 24 * H), "Still here? Last seen 3 days ago · by Dock 2");
});
test("last seen and the pin (FP:1, ADR 0014): saved only on the floor – other, null once it has left, never deleted", () => {
  const d = { code: "I-7F3K", job: "J", po: "", type: "pallet", l: 40, w: 48, h: 50, rack: null, flag: false, by: "Sam R.", t: 1, floor: "OTHER", floorNote: "by Dock 2" };
  const o = toDoc({ ...d, seenAt: 5, pin: { x: 120.5, y: 40, extra: 1 } });
  assert.deepEqual([o.seenAt, o.pin], [5, { x: 120.5, y: 40 }]);
  // From before FP:1: no fields at all.
  assert.ok(!("seenAt" in toDoc(d)) && !("pin" in toDoc(d)));
  // A broken pin isn't saved as one.
  assert.equal(toDoc({ ...d, pin: { x: "a", y: 1 } }).pin, null);
  // Leaving (floor storage, a rack, Needs a spot) or shipped: null, never deleted.
  for (const left of [{ floor: "A" }, { floor: null, rack: "R1", side: "w", level: "top", at: 0 }, { floor: null }, { shippedAt: 9, dock: 1 }]) {
    const x = toDoc({ ...d, seenAt: 5, pin: { x: 1, y: 2 }, ...left });
    assert.deepEqual([x.seenAt, x.pin], [null, null], JSON.stringify(left));
  }
  const before = toDoc({ ...d, seenAt: 5, pin: { x: 1, y: 2 } }), after = toDoc({ ...d, seenAt: 5, pin: { x: 1, y: 2 }, floor: "A" });
  assert.deepEqual(diffFields(before, after).removed, []);
});
import { floorWords, PLAN_VERSION, KINDS } from "../src/layout.js";
import { floorUse } from "../src/space.js";
import { readFileSync, readdirSync } from "node:fs";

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
test("floor plan format: the app saves the format the database rules ask for", () => {
  // An app from before floor storage would drop it on Save: the rules refuse any other format (BA:3).
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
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
test("on the floor: the saved record has the letter and no rack; leaving the floor keeps floor as null", () => {
  const it = { code: "I-7F3K", job: "Job 1", po: "", type: "pallet", l: 40, w: 48, h: 50, flag: false, by: "Sam R.", t: 1 };
  const f = toDoc({ ...it, rack: "R2", side: "w", level: "top", at: 4, floor: "B", stacked: true });
  // A rack spot wins over a stray letter: the record must never be on both.
  assert.equal(f.floor, null); assert.equal(f.rack, "R2"); assert.equal(f.stacked, undefined);
  const d = toDoc({ ...it, rack: null, floor: "B", stacked: true });
  assert.deepEqual([d.floor, d.rack, d.stacked, d.status, "side" in d, "at" in d], ["B", null, true, "stored", false, false]);
  // Left the floor: null, never deleted (an older app deleting it is what the rules refuse).
  const n = toDoc({ ...it, rack: null, floor: null, stacked: true });
  assert.deepEqual([n.floor, n.status, "stacked" in n], [null, "needsSpot", false]);
  assert.equal("floor" in toDoc({ ...it, rack: null }), false); // never on the floor: no field at all
  assert.equal("stacked" in toDoc({ ...it, rack: null, floor: "A", stacked: false }), false); // only true is saved
  assert.deepEqual(diffFields(d, n).removed, ["stacked"]);
});
test("weight: the database rules take the same pounds the app does", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, new RegExp(`d\\.weight is int && num\\(d\\.weight, 1, ${MAX_LBS}\\)`));
});
// Retro BA:4a (approved by Alvaro): an older app still open on a phone drops every item field it doesn't know from each
// change it saves (diffFields marks it removed). This happened three times (BA:1's size, BA:3's floor storage, BA:4a's
// weight). Every item field is listed here; a field added after BA:3 names the rules function that keeps an older app
// from wiping it and the emulator test that proves it. Adding a field to FIELDS fails here until both exist.
const KNOWN_TO_EVERY_APP = ["code", "customer", "job", "po", "itemNo", "unknown", "note", "type", "l", "w", "h", "rack", "side", "level", "at",
  "flag", "by", "t", "hist", "addedAt", "addedBy", "shippedAt", "dock", "status"];
const OLDER_APP_GUARD = {
  weight: { rule: "keepsWeight", test: "an item's weight is removed only by an Edit details save that says so; an older app's change is refused" },
  // An older app drops floor and stacked together; keepsFloor refuses any of its changes while the load is on the floor.
  floor: { rule: "keepsFloor", test: "a load on the floor keeps its floor field; an older app's change to it is refused" },
  stacked: { rule: "keepsFloor", test: "a load on the floor keeps its floor field; an older app's change to it is refused" },
  // A BA:4b app reads floor "OTHER" as no floor and drops floorNote: keepsFloorNote refuses its changes (BA:4c).
  floorNote: { rule: "keepsFloorNote", test: "a load on the floor – other keeps its note; an app from before BA:4c can't change it" },
  // FP:1 (ADR 0014): last seen and the pin, both added at once so phones reload only once.
  seenAt: { rule: "keepsSeenAt", test: "a load on the floor – other keeps its last seen and pin; an app from before FP:1 can't change it" },
  pin: { rule: "keepsPin", test: "a load on the floor – other keeps its last seen and pin; an app from before FP:1 can't change it" },
  // What you track (wave 5): the company's own fields, all five added at once.
  ...Object.fromEntries(["c1", "c2", "c3", "c4", "c5"].map(k => [k, { rule: "keepsOwn", test: "an own field's value is removed only by an Edit details save that clears it; an older app's change is refused" }])),
  // Damaged on arrival (7A): cleared to null, never deleted.
  damage: { rule: "keepsDamage", test: "damaged on arrival: a worker marks and clears it; an older app's change to a damaged item is refused" },  // Hold (6A): released to null, never deleted.
  hold: { rule: "keepsHold", test: "hold: an admin puts it on hold and releases it; a worker can't; a held item never ships" },
};
test("item fields: each new field has a guard against older apps wiping it, and a test of it", () => {
  assert.deepEqual([...FIELDS].sort(), [...KNOWN_TO_EVERY_APP, ...Object.keys(OLDER_APP_GUARD)].sort());
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  const emu = readFileSync(new URL("./emulator.test.js", import.meta.url), "utf8");
  for (const [f, g] of Object.entries(OLDER_APP_GUARD)) {
    assert.match(rules, new RegExp(`function ${g.rule}\\(`), `${f}: rules function ${g.rule}`);
    assert.match(rules, new RegExp(`allow update:[^;]*${g.rule}\\(`), `${f}: ${g.rule} is used on item updates`);
    assert.ok(emu.includes(`test("${g.test}"`), `${f}: emulator test "${g.test}"`);
  }
});

// ---- Retro 2026-12-09 (BA:4c): checks that keep checks honest ----
// Standard 22: a box the app gives the cursor while someone is scanning refuses a label's code (a scanner gun types into
// whatever has the cursor and presses Enter). Every box the app puts the cursor in is listed here: a scanning one names
// its browser check, which uses refusesLabel; null means it isn't opened while scanning. A new one fails this test
// until it's listed.
const CURSOR_BOXES = {
  '[name="floorNote"]': "…a label scanned into the note box isn't taken as the note (standard 22)", // after F-OTHER; a count; a pop-up
  '[name="len"]': null, // the rack form (admins, Edit rack)
  '[name="lvfor"]': null, // the rack form's Levels for (admins, Edit rack, 4A)
  '[name="n0"]': null, // the rack form's first level name, after Give Bay 3 its own levels (admins, 4A)
  "#side input": null, // Add item here
  "#detForm input": null, // Edit details
  '[name="hold"]': "hold: a label scanned into the reason box is refused", // Put on hold's reason (admins, 6A)
  // Edit floor plan (src/editor.js; admins, never while scanning):
  '[name="edFill"]': null, // tenant area or zone
  '[name="edMeasured"]': null, // measured or sketch floor plan (BA:5a)
  "#edNew": null, // Add's size boxes in a measured plan (BA:5a)
  "#edLen": null, // a shape's real size (BA:5a)
  "#edRack": null, // Add › Rack: length and levels (SU:3a)
  "#ppEmail": null, // People's email box (SU:5a; admins, on Settings)
  "[data-tkname]": null, // What you track's field names (wave 5; admins, setup screen and Settings)
};
test("every box the app puts the cursor in is listed; one opened while scanning has a check that it refuses a label", () => {
  // The editor gives boxes the cursor too (BA:5a): both files are read.
  const app = ["../src/app.js", "../src/editor.js"].map(f => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  const e2e = readFileSync(new URL("./e2e.mjs", import.meta.url), "utf8");
  const sels = [...app.matchAll(/(?:\$\(|querySelector\()\s*([`'"])(.*?)\1\s*\)\??\.focus\(/g)].map(m => m[2]).filter(s => /input|\[name=|^#ed|\[data-tkname/.test(s)); // #ed…: the editor's boxes
  assert.ok(sels.length >= 8, "found the focus calls");
  for (const s of sels) {
    const k = Object.keys(CURSOR_BOXES).find(k => s.includes(k));
    assert.ok(k, `a box gets the cursor but isn't in CURSOR_BOXES: ${s}`);
    if (CURSOR_BOXES[k]) assert.ok(e2e.includes(CURSOR_BOXES[k]), `no browser check "${CURSOR_BOXES[k]}"`);
  }
  assert.ok(/const refusesLabel = /.test(e2e) && (e2e.match(/await refusesLabel\(/g) || []).length >= 3, "the note box is checked in the scan sheet, a count and the pop-up");
});
// Standard 10: every 44 px browser check measures through tapSizes (after animations end), never on its own.
test("44 px browser checks all go through tapSizes", () => {
  const e2e = readFileSync(new URL("./e2e.mjs", import.meta.url), "utf8").split("\n");
  const own = e2e.filter(l => /(>=|>)\s*4[34](\.5)?\b/.test(l) && !/^const (tall44|big44) = /.test(l));
  assert.deepEqual(own, [], "a 44 px check measuring on its own: use tapSizes with tall44 or big44");
});

// Retro 2026-12-10 (P6): an "item in view" check measured a hidden screen and passed (a hidden item measures 0 × 0 inside
// a 0 × 0 scroller). Every check that measures where an item on a rack side is on screen goes through itemInView.
test("browser checks of an item in view all go through itemInView", () => {
  const e2e = readFileSync(new URL("./e2e.mjs", import.meta.url), "utf8").split("\n");
  const own = e2e.filter(l => /#scroller \.it\[data-id=/.test(l) && /getBoundingClientRect/.test(l));
  assert.deepEqual(own.map(l => l.trim().slice(0, 100)), [], "an item measured on screen on its own: use itemInView");
  assert.ok(e2e.some(l => /^const itemInView = /.test(l)), "the itemInView helper is there");
});

// Retro 2026-12-10 (BA:5b): a tap on the search box that already had the cursor opened nothing, twice. Every browser
// check opens the search list through openList; and words under shading are found through wordsUnderShading (standard 21).
test("browser checks open the search list through openList, and look for words under shading through wordsUnderShading", () => {
  const e2e = readFileSync(new URL("./e2e.mjs", import.meta.url), "utf8").split("\n");
  const own = e2e.filter(l => /\.click\(\s*["'`]#q["'`]/.test(l) && !/^const openList = /.test(l));
  assert.deepEqual(own.map(l => l.trim().slice(0, 100)), [], "a tap on the search box on its own: use openList");
  assert.ok(e2e.some(l => /^const openList = /.test(l)) && e2e.some(l => /^const wordsUnderShading = /.test(l)), "the helpers are there");
  // Every plan word compared with shading drawn after it: only inside wordsUnderShading.
  assert.equal(e2e.filter(l => /querySelectorAll\("#planwrap text"\)/.test(l) && /compareDocumentPosition|\.p-free|\.p-gap/.test(e2e.slice(e2e.indexOf(l) - 3, e2e.indexOf(l) + 3).join(" "))).length, 1, "words under shading measured on their own: use wordsUnderShading");
});

// ---------- Measured floor plan (BA:5a, ADR 0012) ----------
import { feetPerUnit, measure, stretch, turnMeasured, unmeasured, overlaps, rackSizes, sizeLocked, goodSize, isMeasured, SIZED } from "../src/layout.js";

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
  const { useBuiltIn, DEFAULT_LAYOUT } = await import("../src/layout.js");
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
import { countedPlan, MEASURE_WORDS } from "../src/space.js";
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

// ---------- Past the end of the rack (P6) ----------
import { pastStretch, PAST_MIN, PAST_ROOM } from "../src/racks.js";
test("the past-the-end stretch is long enough for the item furthest past the end, and absent when none is", () => {
  assert.equal(pastStretch(1000, []), 0);
  assert.equal(pastStretch(1000, [{ at: 900, run: 100 }]), 0, "ending exactly at the end isn't past it");
  assert.equal(pastStretch(1000, [{ at: 980, run: 40 }]), PAST_MIN, "a little past: the stretch is still wide enough for its words");
  assert.equal(pastStretch(1000, [{ at: 1090, run: 40 }, { at: 990, run: 40 }]), 130 + PAST_ROOM, "the furthest one decides, with room to spare");
  assert.equal(pastStretch(1000, [{ at: 1200.5, run: 40 }]), 241 + PAST_ROOM, "whole inches, rounded up");
});

// ---------- Floor view: loads drawn in their floor storage (src/floorview.js, BA:5) ----------
import { floorLayout, floorLayouts, FLOOR_GAP } from "../src/floorview.js";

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

// ---------- Shelves stored on like one-sided racks (BA:6a, ADR 0013) ----------
import { newShelf, nextShelfLetter, shelfSetup, shelfSideWords, SHELF_UNIT } from "../src/racks.js";
import { shelfSizes } from "../src/layout.js";

test("shelves: built like racks, one side each, with the letters J, K, M, N, P after the racks'", () => {
  const plan = normalize(DEFAULT_LAYOUT).items;
  const { racks, faces, shelves, shelfFaces, letters } = buildRacks(DEFAULT_RACK_SETUP, plan);
  assert.deepEqual(Object.keys(shelves).sort(), ["S1", "S2", "S3", "S5", "TS"]);
  assert.deepEqual(
    Object.fromEntries(Object.values(shelves).map(s => [s.name, s.letter])),
    { "Shelf 1": "J", "Shelf 2": "K", "Shelf 3": "M", "Shelf 4": "N", "Shelf 5": "P" },
  );
  // One side each: the side it's reached from; a rack's tables are unchanged by them.
  for (const s of Object.values(shelves)) {
    const own = Object.values(shelfFaces).filter(f => f.rack === s.id);
    assert.equal(own.length, 1);
    assert.equal(own[0].side, s.reach);
    assert.equal(own[0].id, s.id + s.reach);
    assert.ok(!faces[own[0].id] && !racks[s.id], "shelves stay out of the racks' tables");
    assert.ok(!letters.includes(s.letter));
    assert.equal(s.depth, 24);
    assert.deepEqual(s.levels.map(l => l.clear), [18, 18, 18, 18]);
    assert.equal(s.levelsGuess, true);
  }
  assert.equal(SHELF_UNIT, 72.5);
  assert.equal(shelves.S3.len, 145); // two units
});

test("shelves: a new shelf's letter skips I, L, O, the racks' and every letter ever given", () => {
  assert.equal(nextShelfLetter(DEFAULT_RACK_SETUP), "Q");
  // A deleted shelf's entry stays in meta/racks: its letter is still taken.
  assert.equal(nextShelfLetter(DEFAULT_RACK_SETUP, { S9: newShelf("Q") }), "R");
  const many = Object.fromEntries("QRSTUVWXYZ".split("").map((c, i) => ["N" + i, newShelf(c)]));
  assert.equal(nextShelfLetter(DEFAULT_RACK_SETUP, many), null, "none left: the letters ran out");
  for (const c of "ILO") assert.notEqual(nextShelfLetter({ racks: [], shelves: [] }, Object.fromEntries("ABCDEFGHJK".split("").map(x => [x, newShelf(x)]))), c);
  const letters = new Set();
  let set = {};
  for (let n = 0; n < 30; n++) {
    const c = nextShelfLetter(DEFAULT_RACK_SETUP, set);
    if (!c) break;
    assert.ok(!letters.has(c) && !"ILO".includes(c));
    letters.add(c);
    set = { ...set, ["X" + n]: newShelf(c) };
  }
});

test("shelves: setup from meta/racks over the built-in one; a shelf added on the plan, a deleted one and a clash", () => {
  const plan = normalize(DEFAULT_LAYOUT).items;
  const added = { ...plan.find(i => i.id === "S1"), id: "S9", name: "Shelf 9", y: 10 };
  const saved = { S9: { ...newShelf("Q"), reach: "b", len: 140 }, S1: { ...newShelf("J"), len: 80, levelsGuess: undefined } };
  const b = buildRacks(DEFAULT_RACK_SETUP, [...plan, added], saved);
  assert.equal(b.shelves.S9.letter, "Q");
  assert.ok(b.shelfFaces.S9b && !b.shelfFaces.S9f);
  assert.equal(b.shelves.S1.len, 80);
  assert.equal(b.shelves.S1.levelsGuess, false);
  // As read back from meta/racks, once its levels are saved: no levelsGuess at all. No longer a guess.
  const { levelsGuess, ...savedS1 } = newShelf("J");
  assert.equal(buildRacks(DEFAULT_RACK_SETUP, plan, { S1: savedS1 }).shelves.S1.levelsGuess, false);
  // Deleted from the plan: no shelf, no side, but its entry is still in the setup (its letter kept).
  const gone = buildRacks(DEFAULT_RACK_SETUP, plan.filter(i => i.id !== "S2"), saved);
  assert.ok(!gone.shelves.S2 && !gone.shelfFaces.S2f);
  assert.equal(shelfSetup(DEFAULT_RACK_SETUP, saved).S2.letter, "K");
  // Two admins gave the same letter at once: the later shelf is left out, never a throw.
  const clash = buildRacks(DEFAULT_RACK_SETUP, [...plan, added], { S9: newShelf("J") });
  assert.ok(clash.shelves.S1 && !clash.shelves.S9);
  // A letter a rack side has, or a broken entry: left out.
  assert.ok(!buildRacks(DEFAULT_RACK_SETUP, [...plan, added], { S9: newShelf("B") }).shelves.S9);
  assert.ok(!buildRacks(DEFAULT_RACK_SETUP, [...plan, added], { S9: { ...newShelf("Q"), reach: "w" } }).shelves.S9);
});

test("shelves: their side in words: front or back, left or right when drawn taller than wide", () => {
  assert.equal(shelfSideWords("f", { w: 68, h: 14 }), "front");
  assert.equal(shelfSideWords("b", { w: 68, h: 14 }), "back");
  assert.equal(shelfSideWords("f", { w: 16, h: 170 }), "left");
  assert.equal(shelfSideWords("b", { w: 16, h: 170 }), "right");
});

test("shelves: cleanRack reads a shelf's setup and refuses a broken one", () => {
  const S = { ...newShelf("Q"), maxWeight: { l2: 40 } };
  const c = cleanRack(S);
  assert.equal(c.kind, "shelf");
  assert.equal(c.letter, "Q");
  assert.equal(c.reach, "f");
  assert.equal(c.len, 73);
  assert.equal(c.depth, 24);
  assert.equal(c.levelsGuess, true);
  assert.equal(c.levels[1].maxWeight, 40);
  assert.equal(cleanRack({ ...S, levelsGuess: undefined }).levelsGuess, undefined);
  // Shorter than a rack, and lower levels, are fine on a shelf; not on a rack.
  assert.ok(cleanRack({ ...S, len: 24, levels: [{ id: "l1", name: "Level 1", clear: 6 }] }));
  assert.equal(cleanRack({ len: 11, levels: S.levels }), null);
  assert.equal(cleanRack({ len: 73, levels: [{ id: "l1", name: "Level 1", clear: 6 }] }), null);
  assert.ok(cleanRack({ len: 73, levels: S.levels })); // a short rack is fine now (no 100 in floor)
  for (const bad of [{ letter: "q" }, { letter: "QQ" }, { letter: 7 }, { reach: "w" }, { reach: null }, { len: 23 }])
    assert.equal(cleanRack({ ...S, ...bad }), null, JSON.stringify(bad));
});

test("shelves: a measured floor plan draws a shelf from its length and depth, keeping which way it stands", () => {
  const plan = normalize(DEFAULT_LAYOUT).items,
    fpu = feetPerUnit(plan),
    sizes = { ...rackSizes(null), ...shelfSizes(shelfSetup(DEFAULT_RACK_SETUP, { S1: { ...newShelf("J"), len: 146 } })) },
    m = Object.fromEntries(measure(plan, sizes).map(i => [i.id, i]));
  assert.ok(fpu > 0);
  // Shelf 1: wide, so its length runs across.
  assert.equal(m.S1.lengthFt, Math.round((146 / 12) * 100) / 100);
  assert.equal(m.S1.widthFt, 2);
  assert.ok(Math.abs(m.S1.w - m.S1.lengthFt / fpu) < 0.01 && Math.abs(m.S1.h - 2 / fpu) < 0.01);
  // Shelf 4 stands the other way: its length runs down.
  assert.equal(m.TS.widthFt, Math.round((435 / 12) * 100) / 100);
  assert.equal(m.TS.lengthFt, 2);
  assert.ok(m.TS.h > m.TS.w);
  assert.ok(!m.S1.ftGuess);
});

test("shelves: a new shelf never takes the id of a deleted one (its letter stays with that id)", () => {
  const L = { items: [{ id: "S1", kind: "shelf" }, { id: "S2", kind: "shelf" }] };
  assert.equal(makeItem("shelf", L).id, "S3");
  assert.equal(makeItem("shelf", L, undefined, { taken: ["S3", "S4"] }).id, "S5");
});

// ---------- Shelf labels: sections, letters and reading codes (BA:6b) ----------
import { sectionCount, sectionSpan, sectionAt, labelLetters, RACK_SECTION, crossesUpright, bayWords, levelsIn, levelSpans, levelRoom, ownBays } from "../src/racks.js";
import { readCode, readTyped, locCode } from "../src/labels.js";

test("sections: a rack's are 8 ft; a shelf's are 72.5 in units, as many as its length holds, edges in whole inches", () => {
  // Worked out by hand: Rack 2 is 1,200 in: 12 sections of 96 and a 13th of 48 (1,152 to 1,200).
  const rack = { len: 1200 };
  assert.equal(RACK_SECTION, 96);
  assert.equal(sectionCount(rack), 13);
  assert.deepEqual(sectionSpan(rack, 1), { a: 0, b: 96 });
  assert.deepEqual(sectionSpan(rack, 13), { a: 1152, b: 1200 });
  assert.equal(sectionAt(rack, 95), 1);
  assert.equal(sectionAt(rack, 96), 2);
  assert.equal(sectionAt(rack, 1250), 14, "past a rack's end the numbers go on, as before");
  // Shelf 1 (73 in) is one unit, not one and a sliver; Shelf 3 (145 in) two, the second from 73; Shelf 4 (435) six.
  const s1 = { shelf: true, len: 73 }, s3 = { shelf: true, len: 145 }, s4 = { kind: "shelf", len: 435 };
  assert.equal(sectionCount(s1), 1);
  assert.deepEqual(sectionSpan(s1, 1), { a: 0, b: 73 });
  assert.equal(sectionCount(s3), 2);
  assert.deepEqual(sectionSpan(s3, 1), { a: 0, b: 73 });
  assert.deepEqual(sectionSpan(s3, 2), { a: 73, b: 145 });
  assert.equal(sectionCount(s4), 6, "a shelf's setup as saved (kind: shelf) counts as a shelf too");
  assert.deepEqual(sectionSpan(s4, 6), { a: 363, b: 435 });
  assert.equal(sectionAt(s3, 72.9), 1);
  assert.equal(sectionAt(s3, 73), 2);
  assert.equal(sectionAt(s1, 90), 1, "past a shelf's end is its last unit");
  // A short shelf (24 in, the least) still has one unit; a 110 in one has two (1.52 units, to the nearest).
  assert.equal(sectionCount({ shelf: true, len: 24 }), 1);
  assert.equal(sectionCount({ shelf: true, len: 110 }), 2);
  // Every unit's edges are whole inches and the units cover the shelf with no gap.
  for (const len of [24, 73, 100, 145, 217, 435, 1000]) {
    const r = { shelf: true, len }, n = sectionCount(r);
    for (let k = 1; k <= n; k++) {
      const { a, b } = sectionSpan(r, k);
      assert.ok(Number.isInteger(a) && Number.isInteger(b) && b > a, `${len} in, unit ${k}`);
      if (k > 1) assert.equal(a, sectionSpan(r, k - 1).b);
    }
    assert.equal(sectionSpan(r, n).b, len);
  }
});

test("bays (4A): a rack's bay length sets its sections and uprights; R- labels; an item can't cross an upright", () => {
  // Worked out by hand: Rack 1 (1,440 in) in 142 in bays: 10 of 142 (to 1,420) and an 11th of 20.
  const r = { len: 1440, bay: 142 };
  assert.equal(sectionCount(r), 11);
  assert.deepEqual(sectionSpan(r, 3), { a: 284, b: 426 });
  assert.deepEqual(sectionSpan(r, 11), { a: 1420, b: 1440 });
  assert.equal(sectionAt(r, 283), 2);
  assert.equal(sectionAt(r, 284), 3);
  assert.equal(bayWords(1440, 142), "10 bays of 142 in and one of 20 in");
  assert.equal(bayWords(568, 142), "4 bays of 142 in");
  assert.equal(sectionCount({ len: 1440, bay: 7 }), 15, "a broken bay length is 8 ft sections");
  assert.ok(!crossesUpright(r, 0, 142) && !crossesUpright(r, 284, 40), "inside one bay");
  assert.ok(crossesUpright(r, 120, 40), "across the upright at 142 in");
  assert.ok(!crossesUpright({ len: 1440 }, 80, 40), "no bay length set: 8 ft sections were never uprights");
  assert.ok(!crossesUpright(r, 1430, 40), "past the end is said as that, not as this");
  const letters = labelLetters(DEFAULT_RACK_SETUP);
  assert.equal(locCode("A", 2, 3, "R"), "R-A2-03");
  assert.equal(readCode("R-A2-03", letters).pre, "R");
  assert.equal(readCode("L-A2-03", letters).pre, "L", "an old section label is read, so the screen can say it's out of date");
  assert.ok(readTyped("A2-3", letters).typed, "typed: what the label there says now");
  assert.ok(!readTyped("L-A2-03", letters).typed, "a whole code is what a scanner gun types: read as the label says");
});

test("levels per bay (4A): a bay's own levels, where each level is, and what cleanRack keeps", () => {
  // Worked out by hand: 1,440 in in 142 in bays (11 bays); bay 3 (284 to 426) has its own Bottom and Top, no Middle.
  const std = [{ id: "bottom", name: "Bottom", clear: 97 }, { id: "middle", name: "Middle", clear: 56 }, { id: "top", name: "Top", clear: 84 }],
    b3 = [{ id: "bottom", name: "Bottom", clear: 140, maxWeight: 2000 }, { id: "top", name: "Top", clear: 84 }],
    r = { len: 1440, bay: 142, levels: std, bayLevels: { 3: b3 } };
  assert.equal(levelsIn(r, 3), b3);
  assert.equal(levelsIn(r, 4), std);
  assert.deepEqual(levelSpans(r, "middle"), [{ a: 0, b: 284 }, { a: 426, b: 1440 }], "not in bay 3");
  assert.deepEqual(levelSpans(r, "top"), [{ a: 0, b: 1440 }], "side by side bays joined");
  assert.equal(levelRoom(r), 1440 * 3 - 142);
  assert.deepEqual(ownBays({ ...r, bay: undefined }), [], "only with a bay length");
  assert.deepEqual(ownBays({ ...r, len: 200 }), [], "a bay past the rack's end is left out");
  // Read back from the database: good bays kept (weight limits on their levels), broken ones dropped.
  const doc = { len: 1440, bay: 142, levels: std, bayLevels: { 3: b3, 5: [{ id: "x", name: "X", clear: 5 }], 0: b3, 7: [b3[0], b3[0]] } };
  assert.deepEqual(cleanRack(doc).bayLevels, { 3: b3 });
  assert.equal(cleanRack({ ...doc, bay: undefined }).bayLevels, undefined, "no bay length, no bay levels");
});

test("shelf labels: their letters are read, a deleted shelf's too; a letter nobody has is not", () => {
  const letters = labelLetters(DEFAULT_RACK_SETUP);
  assert.deepEqual(letters, ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "M", "N", "P"]);
  // A shelf added (Q), as read back from meta/racks: its letter is read at once; S2 (K) is deleted from the plan but its
  // entry stays, so K is still read (its labels may still be up).
  const { levelsGuess, ...q } = newShelf("Q");
  assert.ok(labelLetters(DEFAULT_RACK_SETUP, { S9: q }).includes("Q"));
  assert.ok(labelLetters(DEFAULT_RACK_SETUP, { S9: q }).includes("K"));
  assert.ok(!labelLetters(DEFAULT_RACK_SETUP, { S9: { ...q, letter: "q1" } }).includes("q1"), "a broken letter isn't read");
  const withQ = labelLetters(DEFAULT_RACK_SETUP, { S9: q });
  assert.deepEqual(readCode("L-J2-01", letters), { kind: "loc", code: "L-J2-01", pre: "L", letter: "J", lvl: 2, sec: 1 });
  assert.deepEqual(readCode("https://x.example.com/#s=L-N4-06", letters), { kind: "loc", code: "L-N4-06", pre: "L", letter: "N", lvl: 4, sec: 6 });
  assert.equal(readCode("L-Q1-01", letters), null, "Q is nobody's yet");
  assert.equal(readCode("L-Q1-01", withQ).letter, "Q");
  assert.equal(readCode("L-B2-03", letters).letter, "B", "rack labels as before");
  assert.deepEqual(readCode("i-7kq2", letters), { kind: "item", code: "I-7KQ2" });
  assert.deepEqual(readCode("F-OTHER", letters), { kind: "floor", code: "F-OTHER", letter: "OTHER" });
  assert.deepEqual(readCode("D-3", letters), { kind: "dock", code: "D-3", n: 3 });
  assert.equal(locCode("J", 2, 1), "L-J2-01");
});

test("shelf labels: typed by hand like a rack label (J2-1, j-2-01, J201); a code whose letter is nobody's is an item", () => {
  const letters = labelLetters(DEFAULT_RACK_SETUP);
  for (const t of ["J2-1", "j-2-01", "J 2 1", "L-J2-01", "J201", "j.2.1"]) assert.equal(readTyped(t, letters)?.code, "L-J2-01", t);
  assert.equal(readTyped("B2-3", letters).code, "L-B2-03");
  assert.equal(readTyped("B203", letters).code, "L-B2-03");
  // Q isn't a rack's or shelf's letter yet: Q201 is an item's code. Once a shelf has Q, it is that shelf's label.
  assert.deepEqual(readTyped("Q201", letters), { kind: "item", code: "I-Q201" });
  const { levelsGuess, ...q } = newShelf("Q");
  assert.equal(readTyped("Q201", labelLetters(DEFAULT_RACK_SETUP, { S9: q })).code, "L-Q2-01");
  assert.equal(readTyped("7KQ2", letters).code, "I-7KQ2");
  assert.equal(readTyped("Dock 2", letters).code, "D-2");
  assert.equal(readTyped("Floor A", letters).code, "F-A");
  assert.equal(readTyped("other", letters).code, "F-OTHER");
});

// ---------- The sabotage list for npm run test:prove (standard 14) ----------
import { SABOTAGE, sabotaged } from "./sabotage.mjs";
test("every sabotage's line is in its file exactly once, and every check it names exists in the browser test", () => {
  const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert.doesNotThrow(() => sabotaged(read));
  const suites = { e2e: read("tests/e2e.mjs"), copy: read("tests/new-copy.mjs") },
    files = { e2e: "tests/e2e.mjs", copy: "tests/new-copy.mjs" };
  for (const s of SABOTAGE) {
    assert.ok(s.fails.length, s.name);
    const k = s.suite || "e2e";
    assert.ok(suites[k], `"${s.name}": no suite "${k}"`);
    for (const n of s.fails) assert.ok(suites[k].includes(`ok(${JSON.stringify(n)}`), `"${n}" (${s.name}) isn't a check in ${files[k]}`);
  }
  assert.throws(() => sabotaged(() => ""), /is in src\/\S+ 0 times, not once/);
});

// ---- BA:6c: shelf space, Find a spot's order, free shelf space on the plan ----
import { rankSpots, shelfRun } from "../src/racks.js";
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

// ---- retro 2026-12-11 (BA:6c) ----
import { proveReport } from "./sabotage.mjs";
test("test:prove: a named check the browser test never printed is 'never ran', not 'still passing'", () => {
  const sab = [{ name: "x", fails: ["a", "b", "c"] }, { name: "y", fails: ["d"] }];
  const out = ["ok   a", "FAIL b  -> why", "FAIL d  -> why", "page.evaluate: TypeError: boom"].join("\n");
  assert.deepEqual(proveReport(out, sab), [
    { name: "x", caught: false, passing: ["a"], neverRan: ["c"] },
    { name: "y", caught: true, passing: [], neverRan: [] },
  ]);
});
test("browser checks pick Space card tables by their own class, never 'every table but…' (a new table broke three)", () => {
  const e2e = readFileSync(new URL("./e2e.mjs", import.meta.url), "utf8");
  assert.ok(!/\.sptbl:not\(/.test(e2e), "tests/e2e.mjs picks Space card tables with .sptbl:not(…): name the tables it means (.sptenant, .spnotuse…)");
});

// ---------- Import items (SU:1, src/importcsv.js) ----------
import { parseCsv, readItems, templateCsv, sameKey, decodeCsv, readWhere, MAX_ROWS } from "../src/importcsv.js";

test("import (SU:1): reads a CSV as Excel writes it: quotes, doubled quotes, line breaks in quotes, CRLF, BOM, ; or tabs", () => {
  const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","two\r\nlines"\r\n1,2,3');
  assert.deepEqual(rows.map(r => r.cells), [["a", "b", "c"], ["x, y", 'say "hi"', "two\r\nlines"], ["1", "2", "3"]]);
  assert.deepEqual(rows.map(r => r.line), [1, 2, 4], "a row is numbered by the line it starts on");
  assert.deepEqual(parseCsv("a;b\n1,5;2").map(r => r.cells), [["a", "b"], ["1,5", "2"]], "semicolons when the first line uses them");
  assert.deepEqual(parseCsv("a\tb\n1\t2\n").map(r => r.cells), [["a", "b"], ["1", "2"]], "tabs; no empty row for the last line break");
});

const HEAD = "Customer,Job,PO,Item #,Type,Length,Width,Height,Weight,Notes\n";
test("import (SU:1): a good row becomes an item, in the shape Add item saves (sizes and weight rounded, empty ones left out)", () => {
  const r = readItems(HEAD + "Test Builders, Ridgeview Elementary ,PO-1,12,pallet,40,48.4,50 in,\"1,200 lbs\",Fragile\nTest Builders,Ridgeview Elementary,,,Stock items,10,10,10,,\n");
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.ready.map(x => x.item), [
    { customer: "Test Builders", job: "Ridgeview Elementary", po: "PO-1", itemNo: "12", note: "Fragile", type: "pallet", l: 40, w: 48, h: 50, weight: 1200 },
    { customer: "Test Builders", job: "Ridgeview Elementary", po: "", note: "", type: "stock", l: 10, w: 10, h: 10 },
  ]);
  assert.deepEqual(r.ready.map(x => x.line), [2, 3]);
});

test("import (II): real stock sheets are read leniently, each change said in the row's warn; only sizes refuse a row", () => {
  const r = readItems(HEAD + ",,,,Skid-ish,0,1201,abc,0.2,\n\n,,,,,,,,,\nTest Builders,R,,,Box,1,1,1,10001,\nTest Builders,R,,,Crate,1,1,1,,\n" +
    "Test Builders,R,PO-9,AB-12/C,Drum,20 ft,3' 6\",48 1/2,550 kg,Long\n,,,,,0.4,120 cm,1,,\n");
  assert.deepEqual(r.refused, [
    { line: 2, why: 'Length must be more than 0 and at most 1,200 in (100 ft); Width must be more than 0 and at most 1,200 in (100 ft); Height "abc" isn\'t a size' },
  ]);
  assert.deepEqual(r.ready.map(x => [x.line, x.warn.length]), [[5, 1], [6, 0], [7, 1], [8, 3]]);
  assert.equal(r.ready[0].item.weight, undefined, "a weight that can't be stored is left out, the row kept");
  assert.deepEqual(r.ready[2].item, { customer: "Test Builders", job: "R", po: "PO-9", itemNo: "AB-12/C", type: "stock", note: "Long (type in file: Drum)", l: 240, w: 42, h: 49, weight: 1213 },
    "letters in item #, feet, feet and inches, fractions and kg; an unknown type is Stock items, its word kept in notes");
  assert.deepEqual(r.ready[3].item, { job: "", po: "", unknown: true, type: "stock", note: "", l: 1, w: 47, h: 1 }, "no customer or job: an unknown item; under 1 in is 1 in");
  assert.match(readItems(HEAD.replace("Customer", "Client") + `${"x".repeat(81)},J,,,Box,1,1,1,,\n`).refused[0].why, /Customer is over 80 characters/);
  const d = readItems("Part #,Item,Dimensions,Weight (kg)\nP-1,Bolt kit,40 x 48 x 50 in,10\nP-2,Pipe,10' x 1' x 1',\n").ready.map(x => x.item);
  assert.deepEqual(d.map(i => [i.itemNo, i.note, i.l, i.w, i.h, i.weight]), [["P-1", "Bolt kit", 40, 48, 50, 22], ["P-2", "Pipe", 120, 12, 12, undefined]],
    "other headings for item #, a plain Item column as notes, sizes in one Dimensions column, a unit in the heading");
});

test("import: an Item # cell may hold several codes separated by commas, one item known by each (2026-12-16)", () => {
  const r = readItems(HEAD + 'Test Builders,R,,"43,56C,23BND",Box,1,1,1,,\nTest Builders,R,,"12 , 7A",Box,1,1,1,,\nTest Builders,R,,007,Box,1,1,1,,\n' +
    'Test Builders,R,,"43,,56C,",Box,1,1,1,,\n');
  assert.deepEqual(r.ready.map(x => x.item.itemNo), ["43, 56C, 23BND", "12, 7A", "007", "43, 56C"], "one item per row, its codes tidied, leading zeros kept");
  assert.deepEqual(r.ready.map(x => x.warn.length), [0, 0, 0, 1], "spaces around commas are no change; an empty code is, and is said");
  assert.match(r.ready[3].warn[0], /comma with no code beside it: imported as "43, 56C"/);
  assert.deepEqual([itemCodes(" 43, 56C ,23BND "), tidyItemNo(",, "), itemCodes(undefined)], [["43", "56C", "23BND"], "", []]);
  // Up to MAX_ITEM_NO characters (room for several codes), the same number as firestore.rules; over it, the row is refused.
  const long = Array.from({ length: 20 }, (_, i) => "C" + i).join(",");
  assert.equal(readItems(HEAD + `T,J,,"${long}",Box,1,1,1,,\n`).ready[0].item.itemNo, itemCodes(long).join(", "));
  assert.match(readItems(HEAD + `T,J,,${"x".repeat(MAX_ITEM_NO + 1)},Box,1,1,1,,\n`).refused[0].why, new RegExp(`Item # is over ${MAX_ITEM_NO} characters`));
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, new RegExp(`str\\(d\\.itemNo, 0, ${MAX_ITEM_NO}\\)`));
  // Skipping: the same codes written with other spacing are the same item.
  assert.equal(sameKey({ customer: "A", job: "B", itemNo: "43,56C" }), sameKey({ customer: "A", job: "B", itemNo: "43, 56C" }));
});

test("import (SU:1): columns found by heading in any order; the Excel export's own file comes back in; other columns listed", () => {
  const r = readItems("Label,Height (in),TYPE,Weight (lbs),Width (in),Length (in),job,customer,Aisle\nI-7KQ2,50,Un-palletized,,48,40,Ridgeview Elementary,Test Builders,B\n");
  assert.deepEqual(r.ready[0].item, { customer: "Test Builders", job: "Ridgeview Elementary", po: "", note: "", type: "unpal", l: 40, w: 48, h: 50 });
  assert.deepEqual(r.ignored, ["Label", "Aisle"]);
});

test("import (SU:1): a file that can't be read at all says why", () => {
  assert.match(readItems("").err, /empty/);
  assert.match(readItems("a,b\n1,2\n").err, /column headings/);
  assert.match(readItems("Customer,Job\nT,J\n").err, /^No Length, Width and Height columns/, "sizes are the only columns needed");
  assert.match(readItems("Customer,Job,Type,Length,Width\n").err, /^No Height column/);
  assert.match(readItems("Customer,Job,Type\n").err, /^No Length, Width and Height columns/);
  assert.match(readItems(HEAD).err, /no items/);
  assert.match(readItems(HEAD + "T,J,,,Box,1,1,1,,\n".repeat(MAX_ROWS + 1)).err, /at most 1,000/);
  assert.equal(readItems(HEAD + "T,J,,,Box,1,1,1,,\n".repeat(MAX_ROWS)).ready.length, MAX_ROWS);
});

test("import (SU:1): rows like items already on the map are skipped, one for one, so a file imported twice doesn't double up", () => {
  const onMap = [{ customer: "Test Builders", job: "Ridgeview Elementary", po: "None", type: "box" }];
  const r = readItems(HEAD + "test builders,Ridgeview  Elementary,,,Box,1,1,1,,\nTest Builders,Ridgeview Elementary,,,Box,1,1,1,,\nTest Builders,Ridgeview Elementary,PO-2,,Box,1,1,1,,\n", onMap);
  assert.deepEqual(r.skipped.map(x => x.line), [2], "case, spacing and an older PO of 'None' don't matter; only as many as are on the map");
  assert.deepEqual(r.ready.map(x => x.line), [3, 4]);
  assert.notEqual(sameKey({ customer: "A", job: "B", itemNo: "1" }), sameKey({ customer: "A", job: "B", itemNo: "2" }));
});

test("import (SU:1): the template reads back as two good rows of made-up names", () => {
  const r = readItems(templateCsv());
  assert.ok(r.hasWhere && r.ready.every(x => x.where === ""), "the template has a Where column, empty: imported as downloaded, nothing lands on a real rack (IW)");
  assert.equal(r.ready.length, 2);
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.ignored, []);
  assert.ok(r.ready.every(x => x.item.customer === "Test Builders"));
});

test("import Where (IW): the Where column is read as typed, never on the item, and never refuses a row", () => {
  const r = readItems(HEAD.replace("Notes", "Notes,Location") + "T,J,,,Box,1,1,1,,, b2-3 \nT,J,,,Box,1,1,1,,,back corner\nT,J,,,Box,1,1,1,,,\n");
  assert.deepEqual(r.ready.map(x => x.where), ["b2-3", "back corner", ""]);
  assert.ok(r.hasWhere && r.ready.every(x => !("where" in x.item)), "Where stays beside the item, so it's never saved on it");
  assert.equal(readItems(HEAD + "T,J,,,Box,1,1,1,,\n").hasWhere, false, "a file with no Where column imports as before");
  // The Excel export's own file: its Where is read now; Aisle, Level and Section still aren't.
  const x = readItems("Customer,Job,Type,Length (in),Width (in),Height (in),Aisle,Level,Section,Where\nT,J,Box,1,1,1,B,Top,3,\"Aisle B, Top level, section 3\"\n");
  assert.equal(x.ready[0].where, "Aisle B, Top level, section 3");
  assert.deepEqual(x.ignored, ["Aisle", "Level", "Section"]);
});

test("import Where (IW): readWhere reads label codes and the export's Where, case and spaces ignored", () => {
  assert.equal(readWhere("  "), null, "empty: no Where");
  assert.deepEqual(readWhere("B2-3"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "typed as on a label");
  assert.deepEqual(readWhere("l-b2-03"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "the code in a rack label's QR code");
  assert.deepEqual(readWhere("J2-1"), { kind: "loc", letter: "J", lvl: 2, sec: 1 }, "a shelf label");
  assert.deepEqual(readWhere("F-A"), { kind: "floor", letter: "A" });
  assert.deepEqual(readWhere("Floor c, stacked"), { kind: "floor", letter: "C" }, "stacked isn't read: it lands on the floor");
  assert.deepEqual(readWhere("F-OTHER"), { kind: "other", note: "" }, "the label has no note of where");
  assert.deepEqual(readWhere("On the floor – other: By Dock 2"), { kind: "other", note: "By Dock 2" }, "the note keeps its capitals");
  assert.deepEqual(readWhere("on the floor - other: no note"), { kind: "other", note: "" }, "the export's 'no note' is none");
  assert.deepEqual(readWhere("Aisle B, Top level, section 3"), { kind: "aisle", letter: "B", level: "top", sec: 3 });
  assert.deepEqual(readWhere("aisle b,level 2,section 12"), { kind: "aisle", letter: "B", level: "level 2", sec: 12 }, "an added rack's levels");
  assert.deepEqual(readWhere("Shelf 1, level 2"), { kind: "shelf", name: "shelf 1", level: "level 2" });
  assert.deepEqual(readWhere("Aisle D · level 3 · bay 2 (near the back wall)"), { kind: "aisle", letter: "D", level: "level 3", sec: 2 }, "as the screen writes it (UX 5)");
  assert.deepEqual(readWhere("Shelf 1 · level 2 · unit 1"), { kind: "shelf", name: "shelf 1", level: "level 2" }, "a shelf as the screen writes it");
  assert.deepEqual(readWhere("On the floor – other: Bay 3 · by the door"), { kind: "other", note: "Bay 3 · by the door" }, "a note's dots stay");
  assert.deepEqual(readWhere("Aisle B, Top level, past the end of the rack"), { kind: "past" });
  assert.deepEqual(readWhere("Needs a spot"), { kind: "needs" });
  assert.deepEqual(readWhere("No longer on the map"), { kind: "gone" }, "the export's Where for an item on a deleted rack or shelf");
  assert.deepEqual(readWhere("B2\u20133"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "an en dash (Excel's autocorrect) is a hyphen");
  for (const bad of ["back corner", "I-7KQ2", "D-1", "B2-3x", "Aisle B"]) assert.deepEqual(readWhere(bad), { kind: "bad" }, bad);
  assert.deepEqual(readWhere("Q2-3"), { kind: "loc", letter: "Q", lvl: 2, sec: 3 }, "any letter, so the screen can say there's no aisle Q");
});

test("import (SU:1): a file saved by Excel as plain CSV on Windows (Windows-1252) keeps its accents; UTF-8 stays UTF-8", () => {
  assert.equal(decodeCsv(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9])), "José", "é as one Windows-1252 byte");
  assert.equal(decodeCsv(new TextEncoder().encode("\ufeffJosé, Peña")), "José, Peña", "the byte-order mark is dropped");
});

// ---- the pin (FP:2, ADR 0014) ----
import { pinRefusal, pinProblem, pinBox, followPins } from "../src/pin.js";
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
import { useBuiltIn as useBuiltInSync } from "../src/layout.js";

import { NAME_MAX, CONTACT_MAX, contactProblem, LOGO_MAX_BYTES, LOGO_MAX_CHARS, LOGO_H, LOGO_W, LOGO_SHOWN_H, cleanName, nameProblem, goodLogo, logoBytes, companyOf, tabTitle, logoSizes, THEMES, START_THEME, shownTheme, themeName } from "../src/company.js";
test("company (SU:2b): a name is 1 to 60 characters, not only spaces; a bad saved name or logo shows the starting name and no logo", () => {
  assert.equal(cleanName("  Acme   Storage "), "Acme Storage");
  assert.equal(nameProblem("   "), "Type the company's name.");
  assert.equal(nameProblem("x".repeat(NAME_MAX)), "");
  assert.match(nameProblem("x".repeat(NAME_MAX + 1)), /at most 60/);
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.deepEqual(companyOf({ name: " Acme  Storage ", logo: png, theme: "blue" }, "Start Co"), { name: "Acme Storage", logo: png, theme: "blue", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.deepEqual(companyOf(null, "Start Co"), { name: "Start Co", logo: null, theme: "amber", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.deepEqual(companyOf({ name: "  ", logo: "data:image/svg+xml;base64,PHN2Zz4=", theme: "red" }, "Start Co"), { name: "Start Co", logo: null, theme: "amber", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.equal(companyOf({ logo: "javascript:alert(1)" }, "S").logo, null);
  assert.equal(companyOf({ logo: "https://example.com/a.png" }, "S").logo, null);
  assert.equal(companyOf({ logo: "data:image/png;base64," + "A".repeat(LOGO_MAX_CHARS) }, "S").logo, null);
  assert.equal(tabTitle("Acme Storage"), "Warehouse map · Acme Storage");
  // Who to contact on the not-authorized page: tidied; only spaces, too long or not text is none.
  assert.equal(companyOf({ contact: "  Maria  L., 909-555-0100 " }, "S").contact, "Maria L., 909-555-0100");
  for (const c of ["   ", "x".repeat(CONTACT_MAX + 1), 5]) assert.equal(companyOf({ contact: c }, "S").contact, "");
  assert.equal(contactProblem("x".repeat(CONTACT_MAX)), "");
  assert.match(contactProblem("x".repeat(CONTACT_MAX + 1)), /at most 100/);
});
test("company (SU:2b): 100 KB of logo fits under the database's limit, and firestore.rules uses the same numbers", () => {
  const full = "data:image/jpeg;base64," + "A".repeat(Math.ceil(LOGO_MAX_BYTES / 3) * 4);
  assert.ok(full.length <= LOGO_MAX_CHARS && logoBytes(full) >= LOGO_MAX_BYTES, `${full.length} ${logoBytes(full)}`);
  assert.equal(logoBytes("data:image/png;base64,QUJD"), 3);
  assert.equal(logoBytes("data:image/png;base64,QUI="), 2);
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    block = rules.slice(rules.indexOf("function validCompany"), rules.indexOf("match /meta/company"));
  assert.match(block, new RegExp(`d\\.logo\\.size\\(\\) <= ${LOGO_MAX_CHARS}\\b`));
  assert.match(block, new RegExp(`str\\(d\\.name, 1, ${NAME_MAX}\\)`));
  assert.match(block, new RegExp(`str\\(d\\.contact, 1, ${CONTACT_MAX}\\)`));
  assert.ok(goodLogo("data:image/webp;base64,UklGRg==") && !goodLogo("data:image/gif;base64,R0lG"));
});
test("company (SU:2b): a logo is shrunk to at most 480 × 120, never made bigger, down to 40 px tall", () => {
  const s = logoSizes(4000, 1000);
  assert.deepEqual(s[0], [LOGO_W, LOGO_H]);
  assert.deepEqual(s[s.length - 1], [160, LOGO_SHOWN_H]);
  assert.ok(s.every(([w, h], i) => i === 0 || (w <= s[i - 1][0] && h <= s[i - 1][1])));
  assert.deepEqual(logoSizes(60, 30)[0], [60, 30]); // a small logo isn't made bigger
  assert.deepEqual(logoSizes(3000, 100)[0], [480, 16]); // a very wide one is held by its width
  assert.ok(logoSizes(3000, 3000).every(([w, h]) => w <= LOGO_W && h <= LOGO_H));
  assert.deepEqual(logoSizes(0, 10), []);
  // The smallest size always fits in 100 KB, even unpacked (4 bytes a pixel).
  const [w, h] = s[s.length - 1];
  assert.ok(w * h * 4 < LOGO_MAX_BYTES);
});

test("themes (SU:2c): THEMES, firestore.rules and src/style.css name the same themes; a phone's own choice goes first", () => {
  const ids = THEMES.map(t => t.id);
  assert.equal(START_THEME, "amber");
  assert.equal(new Set(ids).size, ids.length);
  ids.forEach(id => assert.match(id, /^[a-z]+$/, "index.html only takes plain lowercase ids"));
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    block = rules.slice(rules.indexOf("function validCompany"), rules.indexOf("match /meta/company")),
    listed = (block.match(/d\.theme in \[([^\]]*)\]/) || [, ""])[1].match(/'([a-z]+)'/g)?.map(x => x.slice(1, -1));
  assert.deepEqual(listed, ids, "firestore.rules' theme list");
  assert.match(block, /hasOnly\(\['name', 'logo', 'theme', 'tooLongDays', 'contact', 'fields'\]\)/);
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
  for (const id of ids) {
    const night = css.match(new RegExp(`\\[data-theme=${id}\\]\\{([^}]*)\\}`)), day = css.match(new RegExp(`\\[data-theme=${id}\\]\\[data-lights=day\\]\\{([^}]*)\\}`));
    assert.ok(night && /--accent:/.test(night[1]) && /--accentT:/.test(night[1]) && /--onAccent:/.test(night[1]), `${id}: night colours in src/style.css`);
    assert.ok(day && /--accentT:/.test(day[1]), `${id}: day writing colour in src/style.css`);
  }
  assert.ok(!/\[data-theme=(day|night)\]/.test(css), "Lights are data-lights, not data-theme");
  // The not-authorized page (UI review 10) can't load src/style.css: it carries the same theme lines.
  const na = readFileSync(new URL("../public/not-authorized.html", import.meta.url), "utf8");
  for (const line of css.split("\n").filter(l => l.startsWith("[data-theme="))) assert.ok(na.includes(line), `public/not-authorized.html: ${line}`);
  assert.equal(shownTheme("teal", "blue"), "teal");
  assert.equal(shownTheme(null, "blue"), "blue");
  assert.equal(shownTheme("orange", "red"), "amber");
  assert.equal(themeName("purple"), "Purple");
});

test("themes (SU:2c): no colour named amber is left in the app's code (it is --accent, which follows the theme)", () => {
  for (const f of ["src/style.css", "src/app.js", "src/editor.js", "index.html"]) {
    const t = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    // The Amber theme's own colours live only in src/style.css's theme lines.
    assert.ok(!/--amber/.test(t) && (f === "src/style.css" || !/#ffb547|rgba\(255, ?181, ?71/i.test(t)), f);
  }
});

// Retro SU:2 (2026-12-11): a colour renamed or mistyped is invisible to every browser check (the guide's arrows kept
// --amberT after it became --accentT, and .netpill.err used a --bad that never existed). Every var(--name) the app uses
// is set somewhere in src/style.css, or has a fallback.
test("every colour name the app uses (var(--name)) is set in src/style.css", () => {
  const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8"),
    css = read("src/style.css"),
    set = new Set([...css.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map(m => m[1])),
    files = ["src/style.css", "index.html", ...readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".js")).map(f => "src/" + f)],
    missing = files.flatMap(f => [...read(f).matchAll(/var\((--[\w-]+)\s*([,)])/g)].filter(m => m[2] === ")" && !set.has(m[1])).map(m => `${f}: ${m[1]}`));
  assert.deepEqual([...new Set(missing)], []);
});

import { cleanEmail, emailProblem, inviteLink, peopleInOrder, roleWords, EMAIL_MAX } from "../src/people.js";
test("people (SU:5a): a typed email is checked like the database rules check it", () => {
  // The rules' own pattern and length (firestore.rules, goodEmail), so the screen and the rules can't drift apart.
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    m = rules.match(/function goodEmail\(e\) \{\s*return e\.size\(\) <= (\d+) && e == e\.lower\(\) && e\.matches\('([^']+)'\);/);
  assert.ok(m, "goodEmail in firestore.rules");
  assert.equal(Number(m[1]), EMAIL_MAX);
  const ruleOk = e => e.length <= EMAIL_MAX && e === e.toLowerCase() && new RegExp("^(?:" + m[2].replace(/\\\\/g, "\\") + ")$").test(e);
  const tries = ["jo@example.com", "jo.park@acme.co.uk", "a+b@x.io", "nobody", "a@b", "@acme.com", "jo park@acme.com", "jo@acme.com.",
    "jo@@acme.com", "jo/x@acme.com", "x".repeat(250) + "@a.co", "x".repeat(245) + "@a.co"];
  for (const t of tries) assert.equal(emailProblem(t) === "", ruleOk(cleanEmail(t)), t);
  assert.equal(cleanEmail("  Jo.Park@ACME.com "), "jo.park@acme.com");
  assert.equal(emailProblem("  Jo.Park@ACME.com "), "");
  assert.equal(emailProblem("   "), "Type the person's email.");
  assert.match(emailProblem("jo"), /isn't an email/);
});
test("people (SU:5a): you first, then admins, then workers, each A to Z", () => {
  const l = [{ email: "zed@x.com", admin: false }, { email: "kim@x.com", admin: true }, { email: "me@x.com", admin: true }, { email: "abe@x.com", admin: false }, { email: "ann@x.com", admin: true }];
  assert.deepEqual(peopleInOrder(l, "me@x.com").map(p => p.email), ["me@x.com", "ann@x.com", "kim@x.com", "abe@x.com", "zed@x.com"]);
  assert.equal(roleWords(l[2], "me@x.com"), "Admin · You");
  assert.equal(roleWords(l[0], "me@x.com"), "Worker");
});
test("Send invite (8A): an email to the person with the map's address and how to sign in, every part encoded", () => {
  const open = h => { const u = new URL(h); return { to: decodeURIComponent(u.pathname), raw: u.pathname, subject: u.searchParams.get("subject"), body: u.searchParams.get("body") }; };
  const w = open(inviteLink({ to: "jo+yard&co@example.com", company: "Cedar & Sons", site: "https://map.example.com/", admin: true, from: "Sam R." }));
  assert.equal(w.raw, "jo%2Byard%26co@example.com", "the @ stays readable, the rest is encoded");
  assert.equal(w.to, "jo+yard&co@example.com");
  assert.equal(w.subject, "You're on the Cedar & Sons warehouse map");
  assert.match(w.body, /added you to the Cedar & Sons warehouse map as an admin\./);
  assert.match(w.body, /Open it here: https:\/\/map\.example\.com\/\n/);
  assert.match(w.body, /Sign in with this email, jo\+yard&co@example\.com:\n- If it's a Google account, press Sign in with Google\.\n- If not, press "First time\? Create a password"/);
  assert.match(w.body, /\n\nSam R\.$/);
  const c = open(inviteLink({ to: "dana@example.com", company: "Cedar", site: "https://m.example.com/", customer: "Acme Steel" }));
  assert.equal(c.subject, "See your goods stored at Cedar");
  assert.match(c.body, /see Acme Steel's goods stored at Cedar/);
  assert.doesNotMatch(c.body, /as an admin/);
});

// SU:5b: the sign-in screen's checks and words (src/signin.js); src/main.js does the signing in.
import * as SI from "../src/signin.js";
test("password sign-in (SU:5b): emails, passwords of at least 8 characters, and a name", () => {
  assert.equal(SI.signInEmailProblem(" Jo.Park@Example.com "), "");
  assert.match(SI.signInEmailProblem("  "), /Type your email/);
  assert.match(SI.signInEmailProblem("jo park"), /isn't an email/);
  assert.equal(SI.PASSWORD_MIN, 8);
  assert.match(SI.passwordProblem(""), /Type a password/);
  assert.match(SI.passwordProblem("1234567"), /at least 8/);
  assert.equal(SI.passwordProblem("12345678"), "");
  assert.equal(SI.passwordProblem("       x"), "", "spaces count: kept exactly as typed");
  assert.match(SI.passwordProblem("x".repeat(4097)), /too long/);
  assert.equal(SI.cleanName("  Jo   Park "), "Jo Park");
  assert.match(SI.nameProblem(" "), /Type your name/);
  assert.equal(SI.nameProblem("x".repeat(SI.NAME_MAX)), "");
  assert.match(SI.nameProblem("x".repeat(SI.NAME_MAX + 1)), /at most 60/);
  // A name the rules take as who moved an item ("by", 1 to 60 characters, firestore.rules) once shortened to "Jo P.".
  assert.ok(/str\(d\.by, 1, 60\)/.test(readFileSync(new URL("../firestore.rules", import.meta.url), "utf8")));
});
test("password sign-in (SU:5b): who must confirm their email, who has Google, and what each refusal says", () => {
  assert.equal(SI.needsConfirming({ emailVerified: false }), true);
  assert.equal(SI.needsConfirming({ emailVerified: true }), false);
  assert.equal(SI.needsConfirming(null), false);
  assert.equal(SI.hasGoogle({ providerData: [{ providerId: "password" }] }), false);
  assert.equal(SI.hasGoogle({ providerData: [{ providerId: "password" }, { providerId: "google.com" }] }), true);
  // Wrong password and no account read the same, so nobody learns who has one.
  for (const c of ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"]) assert.match(SI.authWords(c, "signIn"), /don't match/);
  assert.match(SI.authWords("auth/network-request-failed", "signIn"), /offline/);
  assert.match(SI.authWords("anything", "signIn", false), /offline/);
  assert.match(SI.authWords("auth/operation-not-allowed", "signIn"), /isn't switched on/);
  assert.match(SI.authWords("auth/email-already-in-use", "create"), /already has/);
  assert.match(SI.authWords("auth/too-many-requests", "reset"), /Too many tries/);
  assert.match(SI.authWords("auth/something-new", "create"), /Couldn't create/);
  assert.match(SI.authWords("auth/account-exists-with-different-credential", "google"), /signs in with a password/);
  assert.match(SI.authWords("auth/something-new", "google"), /with Google/);
  // No technical words on screen (standard 9).
  for (const c of ["auth/invalid-credential", "auth/email-already-in-use", "auth/weak-password", "auth/operation-not-allowed", "auth/account-exists-with-different-credential", "auth/x"])
    for (const step of ["signIn", "google", "create", "reset", "confirm"]) assert.doesNotMatch(SI.authWords(c, step), /auth\/|firebase|credential/i);
});

// ---------- Racks added and deleted on screen (SU:3a) ----------
import { newRack, nextLetters, addedRacks, EMPTY_RACK_SETUP, GK_RACK_SETUP } from "../src/racks.js";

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
  const files = readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".js") && f !== "racks.js");
  let seen = 0;
  for (const f of files) {
    const lines = readFileSync(new URL("../src/" + f, import.meta.url), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/\b(?:DEFAULT_RACK_SETUP|GK_RACK_SETUP|EMPTY_RACK_SETUP|setup)\.racks\b/.test(l)) return;
      seen++;
      assert.ok(/built-in only/.test(l) || /built-in only/.test(lines[i - 1] || ""), `src/${f}:${i + 1} reads the built-in racks without "built-in only:": ${l.trim()}`);
    });
  }
  assert.ok(seen >= 5, "found the places that read it");
});

// ---- Set up your warehouse (SU:3b): the sample warehouse and the sizes typed ----
import { setupPlan, setupSizes, SAMPLE_LEVELS } from "../src/setup.js";
import { EMPTY_LAYOUT } from "../src/layout.js";
const NO_RACKS = { racks: [] };
const WALLS = EMPTY_LAYOUT.items.find(i => i.kind === "building");
test("setup (SU:3b): the sizes typed: both, neither (not for a measured plan), or say what's wrong", () => {
  assert.deepEqual(setupSizes(" 200 ", "150.5", true), { lengthFt: 200, widthFt: 150.5 });
  assert.deepEqual(setupSizes("", "", false), { lengthFt: null, widthFt: null });
  assert.match(setupSizes("", "", true).problem, /real length and width, or choose Not yet/);
  assert.match(setupSizes("200", "", false).problem, /both/);
  for (const bad of ["0", "-5", "5001", "abc"]) assert.match(setupSizes(bad, "100", false).problem, /between 1 and 5,000/, bad);
});
test("setup (SU:3b): an empty plan is the walls only, with the size typed, a sketch unless measured", () => {
  const e = setupPlan(WALLS, {});
  assert.deepEqual(e.items, [WALLS]);
  assert.deepEqual(e.racks, {});
  const s = setupPlan(WALLS, { lengthFt: 200, widthFt: 150 }).items[0];
  assert.deepEqual([s.lengthFt, s.widthFt, s.measured, s.h], [200, 150, undefined, WALLS.h], "a sketch keeps the walls as drawn");
  const m = setupPlan(WALLS, { lengthFt: 200, widthFt: 150, measured: true }).items[0];
  assert.deepEqual([m.measured, m.h], [true, 712.5], "measured: the walls take the building's shape (950 × 150 / 200)");
});
test("setup (SU:3b): the sample warehouse: Rack 1 to 4 (aisles A to F once lettered), Dock 1 and 2, Floor A, an Office zone; nothing of GK's", () => {
  for (const o of [{}, { lengthFt: 200, widthFt: 150 }, { lengthFt: 120, widthFt: 300, measured: true }]) {
    const { items, racks } = setupPlan(WALLS, { ...o, sample: true }),
      W = items[0],
      tag = JSON.stringify(o);
    assert.deepEqual(items.map(i => `${i.kind} ${i.name}`), ["building Warehouse walls", "rack Rack 1", "rack Rack 2", "rack Rack 3", "rack Rack 4", "floor Floor storage", "area Office", "dock Loading zone", "dock Loading zone"], tag);
    assert.equal(items.find(i => i.kind === "floor").code, "A");
    assert.equal(items.find(i => i.kind === "area").fill, false, "Office is a zone");
    assert.ok(!items.some(i => /GK|JK|HumRo|Truck|Forklift/.test(i.name)), tag);
    // One side, both, both, one side: lettered left side first, that's A; B, C; D, E; F (giveRackLetters, SU:3a).
    assert.deepEqual(Object.values(racks).map(r => r.sides), ["e", "both", "both", "w"], tag);
    assert.ok(Object.values(racks).every(r => r.levels === SAMPLE_LEVELS && Number.isInteger(r.len) && r.len >= 12 && r.len <= 10000), tag);
    // Everything inside the walls, nothing drawn over anything else, and the plan saves.
    for (const i of items.slice(1)) assert.ok(i.x >= W.x && i.y >= W.y && i.x + i.w <= W.x + W.w + 0.01 && i.y + i.h <= W.y + W.h + 0.01, `${tag} ${i.id} inside`);
    const box = items.slice(1);
    for (const a of box) for (const b of box) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${tag} ${a.id} and ${b.id} apart`);
    assert.deepEqual(planProblems(items, NO_RACKS), [], tag);
    // Rack 1 against the left wall, Rack 4 against the right one.
    assert.ok(items[1].x - W.x < 0.02 * W.w && W.x + W.w - (items[4].x + items[4].w) < 0.02 * W.w, tag);
  }
});
test("setup (SU:3b): measured: every shape is check this, each rack's length is its drawn length; a sketch's at the walls' scale", () => {
  const { items, racks } = setupPlan(WALLS, { lengthFt: 200, widthFt: 150, sample: true, measured: true }),
    fpu = feetPerUnit(items);
  assert.ok(items.filter(i => SIZED.has(i.kind)).every(i => i.ftGuess === true && i.lengthFt > 0 && i.widthFt > 0));
  for (const r of items.filter(i => i.kind === "rack")) assert.ok(Math.abs(racks[r.id].len / 12 - r.h * fpu) < 0.1, r.id);
  // Rack 1 is 60% of the walls' 150 ft less the 3% it starts in from the back wall: 0.6 × 150 = 90 ft, 1,080 in.
  assert.equal(racks.R1.len, 1080);
  const s = setupPlan(WALLS, { lengthFt: 200, widthFt: 150, sample: true });
  // A sketch with a size: drawn length at 950 units for 200 ft (Rack 1 is 0.6 of 852.56 units: 107.7 ft).
  assert.equal(s.racks.R1.len, Math.round(0.6 * WALLS.h * (200 / 950) * 12));
  assert.ok(!s.items.some(i => i.ftGuess || i.measured));
  // A rack id a deleted rack still holds is never taken.
  assert.deepEqual(Object.keys(setupPlan(WALLS, { sample: true }, ["R1", "R3"]).racks), ["R2", "R4", "R5", "R6"]);
});

// ---------- Setup checklist (SU:4, src/checklist.js) ----------
import { checklist, someNames } from "../src/checklist.js";
const SU4_EMPTY = { racks: [], shelves: [], measured: false, unmeasured: [], floors: [], docks: 0, docksPrinted: 0, others: 0, items: {} };
const su4 = f => Object.fromEntries(checklist({ ...SU4_EMPTY, ...f }).steps.map(s => [s.id, s]));

test("setup checklist (SU:4): a new copy's empty plan ticks nothing; Measure every shape only on a measured plan", () => {
  const c = checklist(SU4_EMPTY);
  assert.equal(c.done, 0); assert.equal(c.total, 9); assert.equal(c.next.id, "draw"); assert.equal(c.finished, false);
  assert.ok(!c.steps.some(s => s.id === "measure"));
  assert.equal(checklist({ ...SU4_EMPTY, measured: true }).total, 10);
});

test("setup checklist (SU:4): each step ticks from the data and says what's left", () => {
  const R = (id, o = {}) => ({ id, name: `Rack ${id.slice(1)}`, depth: 50, levelsGuess: false, printed: true, ...o });
  // The sample warehouse just set up: four racks, no depths, levels a guess, nothing printed.
  let s = su4({ racks: [1, 2, 3, 4].map(n => R("R" + n, { depth: undefined, levelsGuess: true, printed: false })), measured: true, unmeasured: ["Floor A", "Office"], floors: [{ code: "A", printed: false }], docks: 2 });
  assert.equal(s.draw.done, true); assert.equal(s.draw.words, "4 racks");
  assert.equal(s.depth.done, false); assert.equal(s.depth.words, "Not entered yet: Rack 1, Rack 2, Rack 3 and 1 more");
  assert.equal(s.measure.done, false); assert.equal(s.measure.words, "Check this: Floor A, Office");
  assert.equal(s.levels.done, false);
  assert.equal(s.places.done, false); assert.equal(s.places.words, "Not printed yet: Rack 1, Rack 2, Rack 3 and 4 more");
  // A rack with its depth typed as 0 or missing still needs one; every depth typed ticks it.
  assert.equal(su4({ racks: [R("R1"), R("R2", { depth: 0 })] }).depth.done, false);
  assert.equal(su4({ racks: [R("R1")] }).depth.done, true);
  // Depth, levels and labels can't tick before anything is drawn.
  const e = su4({});
  assert.equal(e.depth.done, false); assert.equal(e.levels.done, false); assert.equal(e.places.done, false);
  // A shelf alone is drawn; its levels count; its labels count.
  s = su4({ shelves: [{ id: "S1", name: "Shelf 1", levelsGuess: true, printed: false }] });
  assert.equal(s.draw.done, true); assert.equal(s.draw.words, "1 shelf"); assert.equal(s.levels.words, "Check this: Shelf 1"); assert.equal(s.places.words, "Not printed yet: Shelf 1");
  // Docks are printed in order: 1 of 2 printed leaves Dock 2.
  s = su4({ racks: [R("R1")], docks: 2, docksPrinted: 1, floors: [{ code: "A", printed: true }] });
  assert.equal(s.places.done, false); assert.equal(s.places.words, "Not printed yet: Dock 2");
  assert.equal(su4({ racks: [R("R1")], docks: 2, docksPrinted: 2 }).places.done, true);
  // People: someone besides this admin; unknown until the list shows.
  assert.equal(su4({ others: 2 }).people.done, true); assert.equal(su4({ others: 2 }).people.words, "2 people added");
  assert.equal(su4({ others: null }).people.done, false); assert.equal(su4({ others: null }).people.words, "Who may use the map, and who's an admin");
  // Items, their labels, putting them away, a first scan.
  assert.equal(su4({ items: { count: 3 } }).items.done, true);
  assert.equal(su4({ items: { count: 3, importAt: 50 } }).itemlabels.done, false);
  assert.equal(su4({ items: { count: 3, importAt: 50, importPrintedAt: 40 } }).itemlabels.done, false); // an older import's
  assert.equal(su4({ items: { count: 3, importAt: 50, importPrintedAt: 50 } }).itemlabels.done, true);
  assert.equal(su4({ items: { count: 3, importAt: 0 } }).itemlabels.done, true); // added by hand or linked: labelled already
  assert.equal(su4({ items: {} }).itemlabels.done, false);
  assert.equal(su4({ items: { count: 3, stored: 2, needsSpot: 1 } }).away.done, false);
  assert.equal(su4({ items: { count: 3, stored: 2, needsSpot: 1 } }).away.words, "1 item needs a spot");
  assert.equal(su4({ items: { count: 3, stored: 3, needsSpot: 0 } }).away.done, true);
  assert.equal(su4({ items: { scanned: true } }).scan.done, true);
});

test("setup checklist (SU:4): every step done is finished; names are cut to three", () => {
  const all = checklist({ racks: [{ id: "R1", name: "Rack 1", depth: 50, printed: true }], shelves: [], measured: true, unmeasured: [], floors: [], docks: 1, docksPrinted: 1, others: 1, items: { count: 1, stored: 1, needsSpot: 0, scanned: true, importAt: 0 } });
  assert.equal(all.finished, true); assert.equal(all.next, null); assert.equal(all.done, 10);
  assert.equal(someNames(["a", "b", "c"]), "a, b, c"); assert.equal(someNames(["a", "b", "c", "d", "e"]), "a, b, c and 2 more");
});

// SU:4 retro: every setup checklist step has a Show me in src/app.js and a browser check "SU:4: Show me (<id>)" in
// tests/new-copy.mjs (the review found five steps' Show me with no check; standard 12).
test("setup checklist (SU:4): every step has a Show me and a browser check for it", async () => {
  const { STEPS } = await import("../src/checklist.js");
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8"),
    copy = fs.readFileSync(new URL("./new-copy.mjs", import.meta.url), "utf8"),
    start = app.indexOf("async function showMe(id) {"),
    body = app.slice(start, app.indexOf("\n}\n", start));
  assert.ok(start > 0, "showMe not found in src/app.js");
  for (const { id } of STEPS) {
    assert.ok(body.includes(`"${id}"`), `Step "${id}" has no Show me in showMe (src/app.js)`);
    assert.ok(copy.includes(`ok("SU:4: Show me (${id})`), `Step "${id}" has no browser check named "SU:4: Show me (${id}) …" in tests/new-copy.mjs`);
  }
});

import { inFeet } from "../src/layout.js";
test("inches typed for a rack or shelf read back in feet", () => {
  assert.equal(inFeet("1400"), "= 116 ft 8 in");
  assert.equal(inFeet(120), "= 10 ft");
  assert.equal(inFeet("50"), "= 4 ft 2 in");
  assert.equal(inFeet("143.6"), "= 12 ft"); // rounded to whole inches first, never "11 ft 12 in"
  assert.equal(inFeet("4000"), "= 333 ft 4 in");
  for (const v of ["", null, undefined, "abc", "11", "-24"]) assert.equal(inFeet(v), "");
});

// ---------- Today's activity (src/today.js) ----------
import { todayActivity, todayEvents, todaySpan, countWords } from "../src/today.js";

test("today's activity: moves, adds and ships today, by person; yesterday, details, pins and Still here left out", () => {
  const noon = new Date(2026, 11, 16, 12, 0).getTime(), h = n => noon + n * 3600000, yest = h(-14);
  const items = [
    // Moved twice today by Ana, once yesterday by Jo; details changed and a pin today aren't moves.
    { id: "a", by: "Ana T.", t: h(-1), addedAt: yest, addedBy: "jo@example.com", hist: [
      { from: "Needs a spot", to: "Rack 9", by: "Jo K.", t: yest, how: "screen" },
      { from: "Rack 9", to: "Floor A", by: "Ana T.", t: h(-2), how: "scan" },
      { how: "details", what: "PO", by: "Ana T.", t: h(-1.5), from: "", to: "" },
      { how: "pin", what: "placed", by: "Ana T.", t: h(-1.4), from: "", to: "" },
      { how: "seen", what: "by Dock 2", by: "Ana T.", t: h(-1.3), from: "", to: "" },
      { from: "Floor A", to: "Rack 1 · A, middle", by: "Ana T.", t: h(-1), how: "screen" }] },
    // Added today by Kim and never moved: Kim's name is on it, where it is now is where it was put.
    { id: "b", by: "Kim L.", t: h(-3), addedAt: h(-3), addedBy: "kim@example.com" },
    // Added today by Kim, moved since by Ana: Kim's name comes from her other item; added where its first move started.
    { id: "c", by: "Ana T.", t: h(-0.5), addedAt: h(-4), addedBy: "kim@example.com", hist: [{ from: "Needs a spot", to: "Rack 2", by: "Ana T.", t: h(-0.5), how: "screen" }] },
    // Imported today by Sam (its first history line), then shipped by Sam.
    { id: "d", by: "Sam R.", t: h(-6), addedAt: h(-6), addedBy: "sam@example.com", shippedAt: h(1), hist: [{ how: "import", from: "stock.xlsx", to: "Needs a spot", by: "Sam R.", t: h(-6) }, { from: "Needs a spot", to: "Shipped", by: "Sam R.", t: h(1), how: "ship" }] },
    // Added yesterday, untouched today. And an item whose adder's name nobody's item carries, but who is you.
    { id: "e", by: "Jo K.", t: yest, addedAt: yest, addedBy: "jo@example.com" },
    { id: "f", by: "Ana T.", t: h(-0.2), addedAt: h(-0.3), addedBy: "me@example.com", hist: [{ from: "Needs a spot", to: "Rack 3", by: "Ana T.", t: h(-0.2), how: "screen" }] },
    // Added today by someone nobody knows the name of: the part of the email before the @.
    { id: "g", by: "Ana T.", t: h(-0.1), addedAt: h(-0.15), addedBy: "lee@example.com", hist: [{ from: "Needs a spot", to: "Rack 4", by: "Ana T.", t: h(-0.1), how: "screen" }] },
    null,
  ];
  const A = todayActivity(items, { now: noon, where: it => `now:${it.id}`, you: { email: "me@example.com", name: "Me Y." } });
  const who = Object.fromEntries(A.people.map(p => [p.who, p]));
  assert.deepEqual(A.people.map(p => p.who), ["Ana T.", "Kim L.", "Sam R.", "Me Y.", "lee"]);
  assert.deepEqual(who["Ana T."].events.map(e => [e.id, e.kind, e.to]), [["g", "moved", "Rack 4"], ["f", "moved", "Rack 3"], ["c", "moved", "Rack 2"], ["a", "moved", "Rack 1 · A, middle"], ["a", "moved", "Floor A"]]);
  assert.deepEqual(who["Kim L."].events.map(e => [e.id, e.kind, e.to]), [["b", "added", "now:b"], ["c", "added", "Needs a spot"]]);
  assert.deepEqual(who["Sam R."].events.map(e => [e.id, e.kind, e.how]), [["d", "shipped", "ship"], ["d", "added", "import"]]);
  assert.equal(who["Me Y."].events[0].id, "f");
  assert.ok(!who["Jo K."], "yesterday's moves and adds aren't today's");
  assert.deepEqual(A.total, { moved: 5, added: 5, shipped: 1, all: 11 });
  assert.equal(countWords(who["Sam R."]), "1 added · 1 shipped");
  assert.equal(countWords({ moved: 0, added: 0, shipped: 0 }), "Nothing yet");
  assert.deepEqual(todayEvents([], { now: noon }), []);
});

test("today's activity: today starts at this phone's midnight, and a moment before it is yesterday", () => {
  const mid = new Date(2026, 11, 16, 0, 0).getTime(), { start, end } = todaySpan(mid + 5000);
  assert.equal(start, mid);
  assert.ok(end - start >= 23 * 3600000 && end - start <= 25 * 3600000);
  const ev = todayEvents([{ id: "x", hist: [{ from: "A", to: "B", by: "Jo K.", t: mid - 1, how: "screen" }, { from: "B", to: "C", by: "Jo K.", t: mid, how: "screen" }] }], { now: mid + 5000 });
  assert.deepEqual(ev.map(e => e.to), ["C"]);
});

// Retro 2026-12-15 (3D and the Lights slider): the sun stop carried data-lights="day", so the page's own
// [data-lights=day] colours (style.css) matched it and it went dark-on-dark at night. Only the page itself (<html>,
// set by script) carries the Lights, larger text and 3D markers; nothing in index.html or src/ writes one on an element.
test("only the page itself carries the Lights, larger text and 3D markers", () => {
  const files = ["index.html", ...readdirSync(new URL("../src/", import.meta.url)).filter(f => f.endsWith(".js")).map(f => "src/" + f)];
  const bad = files.flatMap(f =>
    readFileSync(new URL("../" + f, import.meta.url), "utf8")
      .split("\n")
      .filter(l => /[\s"'`]data-(lights|text|tilt|pref)=/.test(l))
      .map(l => f + ": " + l.trim().slice(0, 100)),
  );
  assert.deepEqual(bad, [], "a data-lights, data-text, data-tilt or data-pref on an element: the page's colour rules match it too");
});

// ---------- Storage report (src/storage.js) ----------
import { storageReport, daysStored, cameIn, dateWords, labelWords } from "../src/storage.js";

test("dates and labels: the year only when it isn't this year; labels without the I- (QA 11, 15)", () => {
  const now = new Date(2026, 11, 16).getTime();
  assert.equal(dateWords(new Date(2026, 7, 18).getTime(), now), "Aug 18");
  assert.equal(dateWords(new Date(2025, 7, 18).getTime(), now), "Aug 18, 2025");
  assert.equal(labelWords("I-0C1S"), "0C1S");
});
import { storageSheet } from "../src/export.js";

test("storage report: per customer, each item's own footprint, weight entered and days stored; shipped left out", () => {
  const now = new Date(2026, 11, 16, 9, 0).getTime(), day = (d, h = 12) => new Date(2026, 11, d, h).getTime();
  const R = storageReport(
    [
      { customer: "Acme", l: 48, w: 40, weight: 500, addedAt: day(1), rack: "R2" }, // a pallet: 13.33 sq ft, 14 days
      { customer: " acme ", l: 48, w: 40, stacked: true, floor: "A", addedAt: day(15, 16) }, // stacked still counts; 0 days
      { customer: "Acme", l: 12, w: 12, weight: 20, addedAt: day(16, 8), shippedAt: day(16, 8) }, // shipped: not counted
      { customer: "Bolt", l: 144, w: 24, weight: 100, hist: [{ t: day(10) }, { t: day(3) }], t: day(12) }, // no addedAt: oldest history
      { job: "Old job", l: 24, w: 24, t: day(14) }, // no customer: Not set, last; no history: its last move
    ],
    now,
  );
  assert.deepEqual(
    R.customers.map(c => [c.name, c.count, Math.round(c.sqft * 100) / 100, c.lbs, c.noWeight, c.longest, c.items.map(r => r.days)]),
    [
      ["Acme", 2, 26.67, 500, 1, 14, [14, 0]],
      ["Bolt", 1, 24, 100, 0, 12, [12]],
      ["Not set", 1, 4, 0, 1, 1, [1]],
    ],
  );
  assert.deepEqual([R.count, Math.round(R.sqft * 100) / 100, R.lbs, R.noWeight], [4, 54.67, 600, 2]);
  // Days are whole 24-hour days, as Stored too long counts them: 23 hours in is 0, 24 is 1; never below 0; nothing known, null.
  assert.equal(daysStored(now - 23 * 3600e3, now), 0);
  assert.equal(daysStored(now - 24 * 3600e3, now), 1);
  assert.equal(daysStored(now + 864e5, now), 0);
  assert.equal(cameIn({ l: 1, w: 1 }), null);
  assert.equal(storageReport([{ customer: "X", l: 1, w: 1 }], now).customers[0].longest, null);
});
test("storage report: the Excel Storage sheet has a row per customer, a total, then a row per item", () => {
  const now = new Date(2026, 11, 16, 9).getTime(),
    R = storageReport([{ customer: "Acme", code: "I-AB12", job: "Ridgeview", l: 48, w: 40, weight: 500, addedAt: new Date(2026, 11, 1, 10).getTime() }], now);
  R.customers[0].items.forEach(r => Object.assign(r, { label: r.it.code, job: r.it.job, type: "Pallet" }));
  const v = values(readXlsx(toXlsx([storageSheet(R)])).sheets[0]);
  assert.deepEqual(v[1], ["Acme", 1, 13.33, 500, 0, 14]);
  assert.deepEqual(v[2].slice(0, 5), ["Total", 1, 13.33, 500, 0]);
  assert.deepEqual(v[5].slice(0, 8).concat(v[5][9]), ["Acme", "Ridgeview", "I-AB12", "Pallet", 48, 40, 13.33, 500, 14]);
});

test("Stored too long: flagged once an item has been in more whole days than the limit; never shipped, with no addedAt, or with the limit off", () => {
  const D = 864e5, T = 1_800_000_000_000, it = { addedAt: T };
  assert.equal(storedTooLong(it, 90, T + 91 * D - 1), false);
  assert.equal(storedTooLong(it, 90, T + 91 * D), true);
  assert.equal(storedTooLongWords(it, 90, T + 124 * D + 5), "Stored too long: 124 days in the warehouse (limit 90)");
  assert.equal(storedTooLong({ ...it, shippedAt: T + D }, 90, T + 200 * D), false);
  assert.equal(storedTooLong({}, 90, T + 200 * D), false);
  assert.equal(storedTooLong(it, 0, T + 2000 * D), false);
  for (const v of [undefined, -1, 3651, 1.5, "90"]) assert.equal(companyOf({ tooLongDays: v }, "X").tooLongDays, TOO_LONG_DAYS, String(v));
  assert.equal(companyOf({ tooLongDays: 0 }, "X").tooLongDays, 0);
});

// ---------- Import from an Excel file (II, src/xlsxread.js) ----------
import { readXlsxRows, xlsxToCsv } from "../src/xlsxread.js";
import { deflateRawSync, crc32 as zcrc } from "node:zlib";
// A zip compressed as Excel writes it (deflate), with the sizes only in the list at the end, as some programs do.
function deflatedZip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, txt] of Object.entries(files)) {
    const n = Buffer.from(name), data = Buffer.from(txt), z = deflateRawSync(data),
      local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(zcrc(data), 16);
    entry.writeUInt32LE(z.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(off, 42);
    parts.push(local, n, z); central.push(entry, n);
    off += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

test("import from Excel (II): the app's own .xlsx imports from its first sheet, text kept as typed, numbers as numbers", async () => {
  const file = toXlsx([
    { name: "Stock", rows: [["Customer", "Job", "Part #", "Length (ft)", "Width", "Height", "Notes"], [], ["Test Builders", "Ridgeview Elementary", "00123", 20, 48.5, 0.1 + 0.2, 'Say "hi", twice']] },
    { name: "Other", rows: [["not read"]] },
  ]);
  const csv = await xlsxToCsv(file);
  assert.equal(csv.split("\r\n")[2], 'Test Builders,Ridgeview Elementary,00123,20,48.5,0.3,"Say ""hi"", twice"', "row 3 is line 3; 0.1 + 0.2 reads 0.3");
  const r = readItems(csv);
  assert.deepEqual(r.ready.map(x => [x.line, x.item.itemNo, x.item.l, x.item.w, x.item.h]), [[3, "00123", 240, 49, 1]]);
});

test("import from Excel (II): a file as Excel writes it: compressed, shared and rich text, dates, formulas; a broken one says so", async () => {
  const files = {
    "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Items" sheetId="1" r:id="rId9"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId9" Target="/xl/worksheets/sheet7.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<sst><si><t>Job</t></si><si><r><t>Ridge</t></r><r><rPr><b/></rPr><t xml:space="preserve">view &amp; Co</t></r><rPh><t>X</t></rPh></si></sst>',
    "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d-mmm-yy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet7.xml": '<x:worksheet xmlns:x="x"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>Day</x:t></x:is></x:c></x:row>' +
      '<x:row r="2"><x:c r="A2" t="s"><x:v>1</x:v></x:c><x:c t="b"><x:v>1</x:v></x:c><x:c s="1"><x:v>46372</x:v></x:c><x:c s="2"><x:v>46372.5</x:v></x:c><x:c t="e"><x:v>#N/A</x:v></x:c><x:c t="str" s="3"><x:f>A1&amp;1</x:f><x:v>Job1</x:v></x:c><x:c s="3"><x:v>1200</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  };
  assert.deepEqual(await readXlsxRows(deflatedZip(files)), [["Job", "", "Day"], ["Ridgeview & Co", "TRUE", "2026-12-16", "2026-12-16 12:00", "", "Job1", "1200"]]);
  await assert.rejects(readXlsxRows(new TextEncoder().encode("Customer,Job\n")), /couldn't be read. Save it again/);
});

// ---------- Customer views (CV, ADR 0018) ----------
import { viewsOf, viewKey, VIEW_FIELDS, VIEW_MAX, REQUEST_MAX, REQUEST_NOTE_MAX } from "../src/storage.js";

test("customer views: each row holds only the customer's fields (no person, note, history or place); one key per customer as the report groups them", () => {
  const now = Date.now(),
    staff = { by: "Ana P.", addedBy: "ana@example.com", hist: [{ t: now, by: "Ana P.", what: "Moved" }], note: "fragile", flag: true, rack: "R2", side: "w", level: "top", at: 10 };
  const V = viewsOf(
    [
      { ...staff, code: "I-7F3K", customer: "Acme Steel", job: "Riverside Lofts", po: "PO-1", damage: "Corner crushed", type: "pallet", l: 48, w: 40, h: 50, weight: 640, addedAt: now - 3 * 864e5, status: "stored" },
      { ...staff, code: "I-7F3M", customer: " acme  STEEL", job: "Harbor Point", po: "", type: "box", l: 24, w: 18, h: 18, addedAt: now, status: "needsSpot", rack: null, floor: "A", floorNote: "by the door", pin: { x: 1, y: 2 } },
      { ...staff, code: "I-7F3N", customer: "Cortez Flooring", job: "Oak St", po: "", type: "crate", l: 96, w: 48, h: 40, addedAt: now },
      { ...staff, code: "I-7F3P", customer: "Acme Steel", job: "Gone", po: "", type: "box", l: 10, w: 10, h: 10, addedAt: now, shippedAt: now, status: "shipped" },
      { ...staff, code: "I-7F3Q", job: "No customer", po: "", type: "box", l: 10, w: 10, h: 10, addedAt: now },
    ],
    now,
    ["I-7F3K"],
  );
  assert.deepEqual([...V.keys()].sort(), [viewKey("Acme Steel"), viewKey("Cortez Flooring")].sort());
  assert.equal(viewKey("  ACME   steel "), viewKey("Acme Steel"));
  assert.notEqual(viewKey("A&B"), viewKey("A B"));
  assert.match(viewKey("Ñandú Café / Co."), /^c-[a-z0-9-]+$/);
  assert.equal(viewKey(""), "");
  const a = V.get(viewKey("Acme Steel"));
  assert.deepEqual({ name: a.name, count: a.count, lbs: a.lbs, noWeight: a.noWeight, sqft: a.sqft }, { name: "Acme Steel", count: 2, lbs: 640, noWeight: 1, sqft: 16.3 });
  assert.deepEqual(a.items.map(r => [r.code, r.lbs, r.spot, r.pick]), [["I-7F3K", 640, false, true], ["I-7F3M", null, true, false]]);
  // damage (7A) only on a damaged item's row.
  for (const v of V.values()) for (const r of v.items) assert.deepEqual(Object.keys(r).sort(), VIEW_FIELDS.filter(k => k !== "damage" || r.code === "I-7F3K").sort());
  assert.equal(a.items[0].damage, "Corner crushed");
  // codes (CR): the rows' labels, which the rules check a customer's request against.
  for (const v of V.values()) assert.deepEqual(v.codes, v.items.map(r => r.code));
  const text = JSON.stringify([...V.values()]);
  for (const secret of ["ana@example.com", "Ana P.", "fragile", "R2", "by the door", "Moved"]) assert.ok(!text.includes(secret), secret);
  // At most VIEW_MAX rows (the rules refuse more); count is still all of them.
  const many = viewsOf(Array.from({ length: VIEW_MAX + 5 }, (_, i) => ({ code: "I-" + i, customer: "Big", job: "J", type: "box", l: 1, w: 1, h: 1, addedAt: now - i })), now).get(viewKey("Big"));
  assert.deepEqual([many.count, many.items.length, many.codes.length], [VIEW_MAX + 5, VIEW_MAX, VIEW_MAX]);
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.ok(rules.includes(`d.items.size() <= ${VIEW_MAX}`), "VIEW_MAX in firestore.rules");
  assert.ok(rules.includes(`d.codes.size() <= ${VIEW_MAX}`), "VIEW_MAX for codes in firestore.rules");
  // CR retro: a customer reads their requests, so staff answer one with its status alone, never who they are (ADR 0018).
  assert.match(rules.split("match /requests/")[1] || "", /allow update:[^;]*affectedKeys\(\)\.hasOnly\(\['status'\]\)/, "staff change only a request's status");
  assert.ok(rules.includes(`d.codes.size() <= ${REQUEST_MAX}`) && rules.includes(`str(d.note, 0, ${REQUEST_NOTE_MAX})`), "a request's limits in firestore.rules");
});

import { searchWords, matchesWords } from "../src/model.js";
test("search: every word must match, and a place keeps its letter or number (QA 4)", () => {
  assert.deepEqual(searchWords("  Acme 4100 "), ["acme", "4100"]);
  assert.deepEqual(searchWords("Aisle A pallet"), ["aisle a", "pallet"]);
  const it = ["Acme Builders · 4100", "Pallet · Large", "Aisle A, Top level, section 2", "Rack 1"];
  for (const q of ["acme 4100", "pallet large", "Aisle A", "rack 1", "large aisle a"]) assert.ok(matchesWords(searchWords(q), it), q);
  for (const q of ["acme 4200", "Aisle B", "rack 2", ""]) assert.ok(!matchesWords(searchWords(q), it), q);
});

// ---- What you track (wave 5) ----
import { fieldsOf, fieldBoxes, checkFields } from "../src/fields.js";
import { readItems as readOwn } from "../src/importcsv.js";
test("what you track: a saved choice is read safely, a field holding values can't be removed, new ones take a free slot; Import reads an own column", () => {
  assert.deepEqual(fieldsOf(null), { po: true, itemNo: true, own: [] });
  // Bad entries left out: a slot that doesn't exist, an empty name, a second c1.
  const F = fieldsOf({ po: false, own: [{ id: "c1", name: " BOL ", on: true }, { id: "c9", name: "X", on: true }, { id: "c2", name: " ", on: true }, { id: "c1", name: "Again", on: true }, { id: "c3", name: "Seal #", on: false }] });
  assert.deepEqual(F, { po: false, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }, { id: "c3", name: "Seal #", on: false }] });
  assert.deepEqual(fieldBoxes(F).map(b => b.key), ["itemNo", "c1"]);
  const items = [{ c1: "B-1" }, { c3: "" }];
  const rows = own => ({ po: true, itemNo: false, own });
  assert.match(checkFields(F, rows([{ id: "c1", name: "", on: true }]), items).problem, /1 item has a BOL, so it can't be removed/);
  assert.match(checkFields(F, rows([{ id: "", name: "item#", on: true }]), items).problem, /already has/);
  assert.match(checkFields(F, rows([{ id: "", name: "Seal", on: true }, { id: "", name: " seal ", on: true }]), items).problem, /can't both be called/);
  // Seal # (empty everywhere) removed, BOL renamed, a new field takes c2 (the first slot no field still has).
  assert.deepEqual(checkFields(F, rows([{ id: "c1", name: "Bill of lading", on: false }, { id: "c3", name: "", on: true }, { id: "", name: "Seal", on: true }, { id: "", name: "", on: true }]), items).fields,
    { po: true, itemNo: false, own: [{ id: "c1", name: "Bill of lading", on: false }, { id: "c2", name: "Seal", on: true }] });
  // A card drawn before another admin turned PO off and added Seal: saving only an untick of BOL keeps both of theirs.
  const drawn = rows([{ id: "c1", name: "BOL", on: true }]);
  const now = { po: false, itemNo: false, own: [{ id: "c1", name: "BOL", on: true }, { id: "c3", name: "Seal", on: true }] };
  assert.deepEqual(checkFields(now, { ...drawn, own: [{ id: "c1", name: "BOL", on: false }] }, items, { ...drawn, po: true }).fields,
    { po: false, itemNo: false, own: [{ id: "c1", name: "BOL", on: false }, { id: "c3", name: "Seal", on: true }] });
  const r = readOwn("Length,Width,Height,B O L\n10,10,10,BOL-1\n10,10,10,\n10,10,10," + "x".repeat(101), [], [{ id: "c1", name: "BOL" }]);
  assert.deepEqual([r.ready[0].item.c1, "c1" in r.ready[1].item, String(r.refused[0].why), r.ignored], ["BOL-1", false, "BOL is over 100 characters", []]);
});

// Packing slips (6A): one page per shipping record, from the record alone (the customer page reprints from its copy).
import { slipHtml, slipNo, slipDay, SLIP_RE } from "../src/slip.js";
test("a packing slip lists the record's items, totals their weight and has the signature lines", () => {
  assert.equal(slipNo("20261217", 14), "PS-20261217-014");
  assert.ok(SLIP_RE.test(slipNo(slipDay(Date.UTC(2026, 11, 17, 12)), 905)));
  const rec = { slip: "PS-20261217-014", at: Date.now(), dock: 2, by: "Ana T.", customer: "Test Builders", items: [
    { id: "a", code: "I-0C1S", job: "Ridgeview Elementary", po: "PO-24731", itemNo: "43, 56C", type: "box", l: 22, w: 20, h: 19, weight: 300 },
    { id: "b", code: "I-JVW1", job: "Ridgeview Elementary", po: "PO-24731", type: "unpal", l: 36, w: 32, h: 38, c1: "BOL-9" }] };
  const h = slipHtml(rec, { name: "GK <Logistics>", logo: null });
  for (const w of ["PS-20261217-014", "Test Builders", "Dock 2", "Ana T.", "0C1S", "Un-palletized", "22×20×19", "2 items", "300 lbs (1 not weighed)",
    "Shipper signature", "Consignee signature", "Driver signature", "Carrier / truck #", "GK &lt;Logistics&gt;"]) assert.ok(h.includes(w), w);
  assert.ok(!h.includes("I-0C1S") && !h.includes("BOL-9") && !h.includes("<img"), "no I-, no own fields, no logo when none");
  // A customer's copy has no `by`: no Shipped by line.
  assert.ok(!slipHtml({ ...rec, by: "" }).includes("Shipped by"));
});

// Retro (how-to clips, PR 80; Alvaro, 2026-12-17: "add the test to this PR"): an animation that loops forever has a
// Pause. The browser check covers the five how-to clips; this covers any later loop. A CSS rule that loops (infinite)
// needs a rule pausing it under its first class with .paused (".clip .a" → ".clip.paused …{animation-play-state:paused}"),
// and a script's animate() never loops (iterations: Infinity) without one written for it.
test("every looping animation has a Pause", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8").replace(/\/\*[^]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  const loops = rules.filter(r => /\binfinite\b/.test(r.body));
  assert.ok(loops.length >= 1, "found the how-to clips' loop");
  const pausers = rules.filter(r => /animation-play-state\s*:\s*paused/.test(r.body)).map(r => r.sel).join(",");
  for (const r of loops)
    for (const s of r.sel.split(",")) {
      const first = (s.trim().match(/^\.[\w-]+/) || [""])[0];
      assert.ok(first && pausers.includes(`${first}.paused`), `"${s.trim()}" loops forever with no ${first || "class"}.paused rule pausing it`);
    }
  const js = ["app.js", "clips.js", "editor.js", "floor3d.js", "customer.js"].map(f => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).join("\n");
  assert.ok(!/iterations\s*:\s*Infinity/.test(js), "an animate() loops forever: give it a Pause and a browser check like the how-to clips'");
});

// ---------- What's new (8C) ----------
import { newsToShow, NEWS_LINE_MAX, NEWS_SHOWN_MAX } from "../src/whats-new.js";
import { WHATS_NEW, WHATS_NEW_FILES } from "./whats-new-files.mjs";

test("what's new: each entry is a file named by when it was written (YYYYMMDDHHMM.json), one to three plain lines, nothing else", () => {
  for (const f of WHATS_NEW_FILES) assert.match(f, /^(\d|1[0-3]|20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d)\.json$/, `src/whats-new/${f}: name a new entry by the date and time, like 202612181930.json`);
  WHATS_NEW.forEach(e => {
    assert.deepEqual(Object.keys(e).filter(x => !["n", "map", "customer"].includes(x)), [], `entry ${e.n}: unknown key`);
    const lines = [...(e.map || []), ...(e.customer || [])];
    assert.ok(lines.length >= 1 && lines.length <= 3, `entry ${e.n}: one to three lines`);
    for (const l of lines) {
      assert.ok(typeof l === "string" && l.length <= NEWS_LINE_MAX && /^[A-Z0-9“"]/.test(l) && /[.!?]$/.test(l), `entry ${e.n}: "${l}" is a sentence of at most ${NEWS_LINE_MAX} characters`);
      assert.doesNotMatch(l, /\b(sync|firestore|firebase|cache|PR|commit|deploy|bug fix)\b/i, "no technical words on screen (standard 9)");
    }
  });
});

test("what's new: a new phone shows nothing; a phone shows what it hasn't seen, for its own page, newest first", () => {
  const L = [{ n: 3, map: ["C."], customer: ["Cc."] }, { n: 2, map: ["B."] }, { n: 1, map: ["A."] }];
  assert.deepEqual(newsToShow(null, "map", false, L), { lines: [], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(null, "map", true, L), { lines: ["C.", "B.", "A."], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(1, "map", false, L), { lines: ["C.", "B."], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(2, "customer", false, L).lines, ["Cc."]);
  assert.deepEqual(newsToShow(3, "map", true, L).lines, []);
  assert.deepEqual(newsToShow(1, "customer", false, [{ n: 2, map: ["B."] }, { n: 1, map: ["A."] }]), { lines: [], more: 0, mark: 2 });
  const many = Array.from({ length: 6 }, (_, k) => ({ n: 6 - k, map: ["L" + (6 - k) + "."] }));
  assert.deepEqual(newsToShow(0, "map", false, many), { lines: ["L6.", "L5.", "L4.", "L3."].slice(0, NEWS_SHOWN_MAX), more: 6 - NEWS_SHOWN_MAX, mark: 6 });
});

// ---- 3D view (2026-12-17): an item on a shelf stopped the whole 3D view from opening ("r is not defined": the
// shelf loop used the rack loop's bay levels). Shelves have no bays.
import { sceneOf } from "../src/scene3d.js";
test("3D view: an item on a shelf is drawn on its level, and the scene builds", () => {
  const sc = sceneOf({
    plan: [{ kind: "building", x: 0, y: 0, w: 400, h: 300 }],
    racks: [],
    shelves: [{ id: "S1", name: "Shelf 1", b: { x: 10, y: 10, w: 73, h: 24 }, len: 73, reach: "f", levels: [{ id: "l1", clear: 20 }, { id: "l2", clear: 20 }] }],
    items: [{ id: "a", rack: "S1", side: "f", level: "l2", at: 0, l: 20, w: 20, h: 10, type: "box" }],
    floor: [],
    pinned: [],
    fpu: 0.1,
    tone: { pallet: "#a00", box: "#0a0" },
  });
  const a = sc.loads.find(o => o.id === "a");
  assert.ok(a, "the shelf item is drawn");
  assert.ok(a.y > 0, "on the upper level, not the floor");
});

// ---------- Billing (ADR 0027, src/billing.js) ----------
import * as Bill from "../src/billing.js";
{
  const S = Bill.billingOf(null), // the starting values: $0.05 per lb a month, divisor 194, full month
    day = (m, d) => new Date(2026, m - 1, d, 10).getTime(),
    crate = (o = {}) => ({ id: "x", code: "I-7Z8Y", customer: "Test Builders", job: "Ridgeview Elementary", type: "crate", l: 40, w: 48, h: 50, addedAt: day(11, 2), status: "stored", ...o });
  test("billing: billable weight is the higher of the actual and the dimensional weight (L × W × H ÷ 194, rounded up), the dimensional one when no weight was entered", () => {
    assert.equal(Bill.dimWeight(crate(), 194), 495); // 96,000 ÷ 194 = 494.8 (the plan's example)
    assert.deepEqual(Bill.billableWeight(crate({ weight: 300 }), 194), { lbs: 300, dim: 495, billed: 495, used: "dim" });
    assert.deepEqual(Bill.billableWeight(crate({ weight: 700 }), 194), { lbs: 700, dim: 495, billed: 700, used: "actual" });
    assert.deepEqual(Bill.billableWeight(crate(), 194), { lbs: null, dim: 495, billed: 495, used: "dim" });
    assert.equal(Bill.billableWeight(crate({ weight: 495 }), 194).used, "actual", "equal: the actual weight");
    assert.equal(Bill.dimWeight(crate(), 139), 691, "another divisor"); // 690.6
    assert.equal(Bill.dimWeight({ l: 1, w: 1, h: 194 }, 194), 1, "a whole pound isn't rounded up again");
  });
  test("billing: a month's storage charge, full month or only the days stored (the day in and the day out both count)", () => {
    const now = day(12, 18);
    assert.equal(Bill.storageLine(crate({ weight: 300 }), S, "2026-12", now).cents, 2475);
    assert.equal(Bill.storageLine(crate({ weight: 700 }), S, "2026-12", now).cents, 3500);
    const xx76 = { ...crate({ code: "I-XX76", l: 36, w: 44, h: 40, weight: 307, addedAt: day(12, 12) }) },
      days = { ...S, partial: "days" };
    assert.equal(Bill.storageLine(xx76, S, "2026-12", day(1, 5) + 365 * 864e5).cents, 1635, "full month: 327 lb × $0.05");
    const l = Bill.storageLine(xx76, days, "2026-12", new Date(2027, 0, 5).getTime());
    assert.deepEqual([l.dim, l.days, l.cents], [327, 20, 1055], "Dec 12 to 31: 20 of 31 days, $10.55");
    assert.equal(Bill.daysInWarehouse(crate({ shippedAt: day(12, 9) }), "2026-12", now), 9, "shipped Dec 9: Dec 1 to 9");
    assert.equal(Bill.daysInWarehouse(crate(), "2026-12", now), 18, "this month: to today");
    assert.equal(Bill.daysInWarehouse(crate({ shippedAt: day(11, 30) }), "2026-12", now), 0, "shipped before the month");
    assert.equal(Bill.daysInWarehouse(crate({ addedAt: day(12, 19) }), "2026-12", now), 0, "came in after today");
    assert.equal(Bill.daysInWarehouse(crate({ addedAt: day(12, 18), shippedAt: day(12, 18) }), "2026-12", now), 1, "in and out the same day: 1");
    assert.equal(Bill.storageLine(crate({ shippedAt: day(11, 30) }), S, "2026-12", now), null);
  });
  test("billing: a customer's bill groups their items (names as the Storage report takes them), adds the ledger's charges, and leaves out items with no customer", () => {
    const now = day(12, 18),
      items = [
        crate({ id: "a", weight: 300 }),
        crate({ id: "b", code: "I-DERG", customer: " test  builders ", weight: 700 }),
        crate({ id: "c", code: "I-RDQM", customer: "Harbor Glass", l: 24, w: 20, h: 18, weight: 52, shippedAt: day(12, 9), status: "shipped" }),
        crate({ id: "c", code: "I-RDQM", customer: "Harbor Glass", l: 24, w: 20, h: 18, weight: 52, shippedAt: day(12, 9), status: "shipped" }),
        crate({ id: "d", customer: "" }),
        crate({ id: "e", customer: "Old Co", shippedAt: day(11, 3) }),
      ],
      tb = Bill.customerOf("Test Builders").key,
      charges = [
        { id: "k1", month: "2026-12", key: tb, customer: "Test Builders", kind: "manual", desc: "Forklift and two people for an hour", qty: 1, unit: 8500, cents: 8500, at: day(12, 11), by: "Alvaro" },
        { id: "k2", month: "2026-12", key: tb, customer: "Test Builders", kind: "manual", desc: "Credit", qty: 1, unit: -1000, cents: -1000, at: day(12, 12), by: "Alvaro" },
        { id: "k3", month: "2026-11", key: tb, customer: "Test Builders", kind: "manual", desc: "Last month", qty: 1, unit: 500, cents: 500, at: day(11, 12), by: "Alvaro" },
      ],
      R = Bill.billsFor({ items, charges, settings: S, month: "2026-12", now });
    assert.deepEqual(R.customers.map(c => [c.name, c.sections.storage?.cents, c.sections.manual?.cents, c.cents]), [
      ["Harbor Glass", 260, undefined, 260], // 52 lb actual (dimensional 45) × $0.05, shipped Dec 9: the full month
      ["Test Builders", 2475 + 3500, 7500, 2475 + 3500 + 7500],
    ]);
    assert.equal(R.items, 3, "each item once");
    assert.equal(R.noCustomer, 1);
    assert.equal(R.cents, 260 + 13475);
    assert.equal(R.customers[1].sections.storage.rate, 0.05, "the terms it was worked out with");
  });
  test("billing: a sent bill (the customer's copy) keeps every section and total but never who added a line; Check and send flags items billed by size", () => {
    const b = { key: "tb", name: "Test Builders", cents: 1000, sections: {
      storage: { cents: 500, rate: 0.05, divisor: 194, partial: "full", method: "lb", lines: [{ id: "a", code: "I-DERG", job: "J", type: "crate", lbs: null, dim: 10, billed: 10, used: "dim", days: 30, cents: 500 }] },
      supplies: { cents: 500, lines: [{ id: "k9", desc: "Blanket", qty: 1, unit: 500, cents: 500, at: 5, by: "Alvaro", email: "a@example.com", item: "I-DERG", slip: "" }] } } };
    const c = Bill.customerCopy("2026-11", b, 7);
    assert.deepEqual([c.cents, c.closedAt, c.sections.storage.rate, c.sections.supplies.cents], [1000, 7, 0.05, 500]);
    assert.deepEqual(c.sections.supplies.lines[0], { desc: "Blanket", qty: 1, unit: 500, cents: 500, at: 5, item: "I-DERG" }, "no by, email or id");
    assert.equal(c.sections.storage.lines[0].id, undefined);
    assert.deepEqual(Bill.billChecks(b, Bill.billingOf(null)).map(x => x.ok), [false, false], "placeholder rates; DERG has no weight");
  });
  test("billing: handling charges a type's in price the month an item came in and its out price the month it shipped; Close month saves it", () => {
    const now = day(12, 18),
      h = { ...S, handling: { ...S.handling, crate: { in: 5, out: 7.5 }, box: { in: 1.25, out: 0 } } },
      items = [
        crate({ id: "a", addedAt: day(12, 3) }), // in this month: $5
        crate({ id: "b", addedAt: day(12, 2), shippedAt: day(12, 9), status: "shipped" }), // in and out: $12.50
        crate({ id: "c", addedAt: day(11, 20), shippedAt: day(12, 10), status: "shipped" }), // out only: $7.50
        crate({ id: "d" }), // came in Nov 2, still here: storage only
        crate({ id: "e", type: "box", addedAt: day(12, 4) }), // box in: $1.25; no out price
        crate({ id: "f", type: "pallet", addedAt: day(12, 4) }), // no pallet prices: no line
      ],
      R = Bill.billsFor({ items, settings: h, month: "2026-12", now }),
      hs = R.customers[0].sections.handling;
    assert.deepEqual(hs.lines.map(l => [l.id, l.dir, l.cents]), [["b", "in", 500], ["a", "in", 500], ["e", "in", 125], ["b", "out", 750], ["c", "out", 750]]);
    assert.equal(hs.cents, 2625);
    assert.equal(R.customers[0].cents, R.customers[0].sections.storage.cents + 2625);
    assert.equal(Bill.billsFor({ items, settings: h, month: "2026-11", now }).customers[0].sections.handling.cents, 1000, "November: c and d came in");
    assert.deepEqual(Object.keys(Bill.closedBills(R)[0].sections), ["storage", "handling"]);
  });
  test("billing: a closed month is the saved bills, whatever the items or rates are now; Close month saves each customer's worked-out sections", () => {
    const now = day(12, 18),
      R = Bill.billsFor({ items: [crate({ weight: 300 })], settings: S, month: "2026-11", now }),
      docs = Bill.closedBills(R);
    assert.deepEqual(docs.map(d => [d.month, d.key, d.customer, d.cents, Object.keys(d.sections)]), [["2026-11", Bill.customerOf("Test Builders").key, "Test Builders", 2475, ["storage"]]]);
    const closed = new Map(docs.map(d => [d.key, { ...d, closedAt: now, by: "Alvaro" }])),
      later = Bill.billsFor({ items: [], settings: { ...S, rates: { lb: 1 } }, closed, month: "2026-11", now });
    assert.equal(later.closed, true);
    assert.deepEqual(later.customers.map(c => [c.name, c.cents, c.sections.storage.lines.length, c.sections.storage.rate]), [["Test Builders", 2475, 1, 0.05]]);
  });
  test("billing: Settings › Billing's starting values and what a box takes", () => {
    const none = Object.fromEntries(["pallet", "crate", "box", "unpal", "stock"].map(t => [t, { in: 0, out: 0 }]));
    assert.deepEqual(S, { method: "lb", rates: { lb: 0.05 }, divisor: 194, partial: "full", handling: none, supplies: [], send: false, placeholder: true });
    assert.deepEqual(Bill.billingOf({ rates: { lb: 0.035 }, divisor: 166, partial: "days" }), { method: "lb", rates: { lb: 0.035 }, divisor: 166, partial: "days", handling: none, supplies: [], send: false, placeholder: false });
    assert.deepEqual(Bill.billingOf({ handling: { box: { in: 2.5, out: -1 } } }).handling.box, { in: 2.5, out: 0 }, "a broken price is $0");
    assert.equal(Bill.billingOf({ supplies: [] }).placeholder, true, "only the supplies list saved: storage still on the starting values");
    assert.equal(Bill.billingOf({ divisor: 0, partial: "x", rates: { lb: -1 } }).divisor, 194, "a broken field takes the starting value");
    assert.deepEqual(["$0.05", ".05", "0.0350", "1,000", "0.12345", "abc", "", "-1"].map(Bill.readRate), [0.05, 0.05, 0.035, 1000, null, null, null, null]);
    assert.deepEqual(["85", "$1,200.50", "-20", "0", "1.234", "x", "100000.01"].map(Bill.readCents), [8500, 120050, -2000, null, null, null, null]);
    assert.deepEqual([Bill.money(123410), Bill.money(-2000), Bill.money(5)], ["$1,234.10", "-$20.00", "$0.05"]);
    assert.deepEqual([Bill.monthBefore("2026-01"), Bill.monthAfter("2026-12"), Bill.daysInMonth("2028-02")], ["2025-12", "2027-01", 29]);
    const by = new Date(Bill.closeBy("2026-12"));
    assert.deepEqual([by.getMonth(), by.getDate()], [0, 29], "close December by Jan 29: an item shipped Dec 1 is deleted 60 days later");
  });
  // Supplies (wave 2A): the price list as read, and the charge Add supplies saves.
  test("billing: the supplies price list leaves out broken or repeated entries; Add supplies charges quantity × price on this month's bill, with the label or slip", () => {
    assert.deepEqual(Bill.billingOf({ supplies: [{ name: " Blanket ", cents: 1500 }, { name: "blanket", cents: 900 }, { name: "", cents: 100 }, { name: "Wrap", cents: 2.5 }, { name: "Pallet", cents: 1200 }, null] }).supplies, [{ name: "Blanket", cents: 1500 }, { name: "Pallet", cents: 1200 }]);
    assert.deepEqual(["2", " 1000 ", "0", "1001", "1.5", "x"].map(Bill.readQty), [2, 1000, null, null, null, null]);
    assert.deepEqual(["15", "2.50", "0", "-3", "1000.01"].map(Bill.readPrice), [1500, 250, null, null, null]);
    const c = Bill.supplyCharge({ customer: "Test  Builders", supply: { name: "Blanket", cents: 1500 }, qty: 2, item: "I-7Z8Y", now: day(12, 18) });
    assert.deepEqual(c, { month: "2026-12", key: Bill.customerOf("Test Builders").key, customer: "Test Builders", kind: "supplies", desc: "Blanket", qty: 2, unit: 1500, cents: 3000, item: "I-7Z8Y" });
    assert.equal(Bill.supplyCharge({ customer: "", supply: { name: "Blanket", cents: 1500 }, qty: 1 }), null, "no customer: no bill");
    const R = Bill.billsFor({ items: [], charges: [{ id: "s1", ...c, at: day(12, 18), by: "Ana" }, { id: "s2", ...c, item: undefined, slip: "PS-20261218-001", at: day(12, 18), by: "Ana" }], settings: S, month: "2026-12", now: day(12, 18) });
    assert.deepEqual([R.customers[0].sections.supplies.cents, R.customers[0].cents], [6000, 6000]);
    assert.deepEqual(R.customers[0].sections.supplies.lines.map(Bill.usedOn), ["on 7Z8Y", "on packing slip PS-20261218-001"]);
  });
  test("billing: Download Excel has a summary sheet and a sheet per customer, money in dollars and cents", () => {
    const now = day(12, 18),
      R = Bill.billsFor({ items: [crate({ weight: 300 })], charges: [{ id: "k1", month: "2026-12", key: Bill.customerOf("Test Builders").key, customer: "Test Builders", kind: "manual", desc: "Forklift", qty: 1, unit: 8500, cents: 8500, at: day(12, 11), by: "Alvaro" }], settings: S, month: "2026-12", now }),
      { sheets } = readXlsx(toXlsx(Bill.billSheets(R, R.customers, l => l.type, true)));
    assert.deepEqual(sheets.map(s => s.name), ["Bills 2026-12", "Test Builders"]);
    const sum = values(sheets[0]);
    assert.deepEqual(sum[3], ["Customer", "Storage", "Other charges", "Total"]);
    assert.deepEqual(sum[4], ["Test Builders", 24.75, 85, 109.75]);
    const cust = values(sheets[1]),
      line = cust.find(r => r[0] === "I-7Z8Y");
    assert.deepEqual([line[6], line[7], line[8], line[9], line[13]], [300, 495, 495, "Dimensional", 24.75]);
    assert.ok(cust.some(r => r[1] === "Forklift" && r[5] === 85), "the charge");
    assert.deepEqual(cust[cust.length - 1].filter(v => v !== null && v !== ""), ["Total for December 2026", 109.75]);
  });
}

// ---------- First-time tours (TR, src/tour.js) ----------
import { tourStops, tourDue, WORKER_STOPS, ADMIN_STOPS, DEMO_STOPS } from "../src/tour.js";
import { sampleCsv, SAMPLE_COUNT, SAMPLE_CUSTOMER } from "../src/demofile.js";
test("first-time tours (TR): a worker gets no admin stop, each ring has a place and each Watch a clip", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  // src/clips.js needs a page to load: its clip ids are read from its text.
  const clips = [...readFileSync(new URL("../src/clips.js", import.meta.url), "utf8").matchAll(/^ {4}id: "(\w+)",$/gm)].map(m => m[1]);
  assert.ok(clips.length >= 5, "the how-to clips' ids were read");
  assert.ok(!tourStops(false).some(s => s.admin), "a worker's tour has no admin stop");
  assert.deepEqual(tourStops(false, "admin"), [], "a worker has no admin part");
  assert.deepEqual(tourStops(true).map(s => s.id), [...WORKER_STOPS, ...ADMIN_STOPS].map(s => s.id), "an admin's tour: the worker's, then the admin part");
  assert.deepEqual(tourStops(true, "admin").map(s => s.id), ADMIN_STOPS.map(s => s.id));
  for (const s of [...WORKER_STOPS, ...ADMIN_STOPS]) {
    for (const sel of s.at || []) {
      const m = /^([#.])([\w-]+)$/.exec(sel);
      assert.ok(m, `${s.id}: "${sel}" is one id or class`);
      const there = m[1] === "#" ? html.includes(`id="${m[2]}"`) : new RegExp(`class="([^"]* )?${m[2]}[ "]`).test(html);
      assert.ok(there, `${s.id}: "${sel}" isn't in index.html`);
    }
    if (s.clip) assert.ok(clips.includes(s.clip), `${s.id}: no how-to clip "${s.clip}"`);
  }
  assert.equal(tourDue(null, false), "all");
  assert.equal(tourDue(null, true), "all");
  assert.equal(tourDue("worker", false), null);
  assert.equal(tourDue("worker", true), "admin", "made an admin since: the admin part once");
  assert.equal(tourDue("admin", true), null);
  assert.equal(tourDue("admin", false), null);
});

// ---------- The demo's sample file (src/demofile.js, ADR 0026) ----------
test("the demo's sample file: only on a demo copy's admin tour, and every row is imported as written", () => {
  const ids = (...a) => tourStops(...a).map(s => s.id),
    demo = DEMO_STOPS.map(s => s.id);
  assert.deepEqual(ids(true, "all", true).slice(-demo.length), demo, "a demo's tour ends with it");
  assert.deepEqual(ids(true, "admin", true).slice(-demo.length), demo, "Just the admin part too");
  for (const a of [[true], [true, "admin"], [false], [false, "all", true]]) assert.ok(!ids(...a).some(id => demo.includes(id)), `not on ${a}`);
  assert.ok(!/sample/i.test(tourStops(true)[0].words), "the welcome on any other copy doesn't name it");
  const r = readItems(sampleCsv(), []);
  assert.equal(r.ready.length, SAMPLE_COUNT);
  assert.deepEqual([r.refused, r.skipped, r.ignored, r.ready.flatMap(x => x.warn)], [[], [], [], []]);
  assert.ok(r.ready.every(x => x.item.customer === SAMPLE_CUSTOMER));
  // The words name the number of items, how many need a spot, and the customer.
  const words = DEMO_STOPS.map(s => s.words).join(" ");
  assert.ok(words.includes(`Import ${SAMPLE_COUNT} items`) && words.includes("Blue Heron") && SAMPLE_CUSTOMER.startsWith("Blue Heron"));
  assert.equal(r.ready.filter(x => !x.where).length, 2, "two go to Needs a spot, as the tour says");
  // A second visitor's file isn't skipped as the first's.
  const seq = [0.1, 0.9].map(v => sampleCsv(() => v));
  assert.equal(readItems(seq[1], readItems(seq[0], []).ready.map(x => x.item)).skipped.length, 0);
});

// ---------- Errors on phones reach Alvaro (src/errors.js, docs/error-alerts.md) ----------
import { errorReport, cleanReport, sameError, ERROR_MAX } from "../src/errors.js";
test("error reports: only the app's own errors, only what they say, each cut to size", () => {
  const at = { origin: "https://x.web.app", page: "/", agent: "Phone", now: 5 };
  const e = new TypeError("Cannot read properties of undefined (reading 'rack')");
  const r = errorReport({ error: e, message: e.message, filename: "https://x.web.app/assets/app.js" }, at);
  assert.equal(r.message, "TypeError: Cannot read properties of undefined (reading 'rack')");
  assert.ok(r.stack.includes("unit.test.js") && r.page === "/" && r.at === 5);
  assert.equal(errorReport({ reason: new Error("Save failed") }, at).message, "Save failed", "a promise nobody caught");
  assert.equal(errorReport({ error: e, message: e.message, filename: "chrome-extension://abc/x.js" }, at), null, "an extension's error isn't ours");
  assert.equal(errorReport({ message: "Script error.", filename: "" }, at), null);
  assert.equal(errorReport({ message: "ResizeObserver loop completed with undelivered notifications." }, at), null);
  const big = cleanReport({ message: "m".repeat(999), stack: "s".repeat(9999), page: "/", email: "jo@example.com", name: "Jo" });
  assert.equal(big.message.length, ERROR_MAX.message);
  assert.equal(big.stack.length, ERROR_MAX.stack);
  assert.deepEqual(Object.keys(big).sort(), ["agent", "at", "message", "online", "page", "stack"], "nothing it doesn't know, like an email");
  assert.equal(cleanReport({ message: "  " }), null);
  assert.equal(cleanReport("boom"), null);
  assert.ok(sameError(r, { ...r, at: 9 }) && !sameError(r, { ...r, message: "other" }));
});

test("UX 5: a level is written by lvWords, never as its name plus \"level\" (\"Level 2 level\" on numbered levels)", () => {
  const src = readFileSync(new URL("../src/app.js", import.meta.url), "utf8"),
    bad = src.split("\n").filter(l => /\.name\)?\}\s+level\b/.test(l) && !/^\s*!lv \? "\? level"/.test(l));
  assert.deepEqual(bad, [], "write the level with lvWords(level) (\"Middle level\", \"level 2\")");
});
