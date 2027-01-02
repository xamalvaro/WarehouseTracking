// Quick checks of a new copy: Set up your warehouse, the checklist, the tours and the demo's sample file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planProblems, feetPerUnit, SIZED, EMPTY_LAYOUT } from "../../src/layout.js";
import { readItems } from "../../src/importcsv.js";
import { setupPlan, setupSizes, SAMPLE_LEVELS } from "../../src/setup.js";
import { checklist, someNames } from "../../src/checklist.js";
import { tourStops, tourDue, WORKER_STOPS, ADMIN_STOPS, DEMO_STOPS, ASK_STOP } from "../../src/tour.js";
import { sampleCsv, SAMPLE_COUNT, SAMPLE_CUSTOMER } from "../../src/demofile.js";

// ---- Set up your warehouse (SU:3b): the sample warehouse and the sizes typed ----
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

// SU:4 retro: every setup checklist step has a Show me in src/app/setup/show-me.js and a browser check "SU:4: Show me (<id>)" in
// tests/new-copy.mjs (the review found five steps' Show me with no check; standard 12).
test("setup checklist (SU:4): every step has a Show me and a browser check for it", async () => {
  const { STEPS } = await import("../../src/checklist.js");
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../../src/app/setup/show-me.js", import.meta.url), "utf8"),
    copy = fs.readFileSync(new URL("../new-copy.mjs", import.meta.url), "utf8"),
    start = app.indexOf("async function showMe(id) {"),
    body = app.slice(start, app.indexOf("\n}\n", start));
  assert.ok(start > 0, "showMe not found in src/app/setup/show-me.js");
  for (const { id } of STEPS) {
    assert.ok(body.includes(`"${id}"`), `Step "${id}" has no Show me in showMe (src/app/setup/show-me.js)`);
    assert.ok(copy.includes(`ok("SU:4: Show me (${id})`), `Step "${id}" has no browser check named "SU:4: Show me (${id}) …" in tests/new-copy.mjs`);
  }
});

// ---------- First-time tours (TR, src/tour.js) ----------
test("first-time tours (TR): a worker gets no admin stop, each ring has a place and each Watch a clip", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  // src/clips.js needs a page to load: its clip ids are read from its text.
  const clips = [...readFileSync(new URL("../../src/clips.js", import.meta.url), "utf8").matchAll(/^ {4}id: "(\w+)",$/gm)].map(m => m[1]);
  assert.ok(clips.length >= 5, "the how-to clips' ids were read");
  assert.ok(!tourStops(false).some(s => s.admin), "a worker's tour has no admin stop");
  assert.deepEqual(tourStops(false, "admin"), [], "a worker has no admin part");
  assert.deepEqual(tourStops(true).map(s => s.id), [...WORKER_STOPS, ...ADMIN_STOPS].map(s => s.id), "an admin's tour: the worker's, then the admin part");
  assert.deepEqual(tourStops(true, "admin").map(s => s.id), ADMIN_STOPS.map(s => s.id));
  // On a copy with Ask only, its stop comes right after Find (ADR 0035).
  assert.deepEqual(tourStops(false, "all", false, true).map(s => s.id), ["hi", "scan", "find", "ask", "pick"]);
  for (const s of [...WORKER_STOPS, ASK_STOP, ...ADMIN_STOPS]) {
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
