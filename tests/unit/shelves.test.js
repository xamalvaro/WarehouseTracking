// Quick checks of shelves, sections, bays and shelf labels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRack } from "../../src/model.js";
import {
  DEFAULT_LAYOUT, normalize, makeItem, feetPerUnit, measure, rackSizes, shelfSizes, inFeet,
} from "../../src/layout.js";
import {
  DEFAULT_RACK_SETUP, buildRacks, newShelf, nextShelfLetter, shelfSetup, shelfSideWords, SHELF_UNIT, sectionCount,
  sectionSpan, sectionAt, labelLetters, RACK_SECTION, crossesUpright, bayWords, levelsIn, levelSpans, levelRoom,
  ownBays,
} from "../../src/racks.js";
import { readCode, readTyped, locCode } from "../../src/labels.js";

// ---------- Shelves stored on like one-sided racks (BA:6a, ADR 0013) ----------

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

test("inches typed for a rack or shelf read back in feet", () => {
  assert.equal(inFeet("1400"), "= 116 ft 8 in");
  assert.equal(inFeet(120), "= 10 ft");
  assert.equal(inFeet("50"), "= 4 ft 2 in");
  assert.equal(inFeet("143.6"), "= 12 ft"); // rounded to whole inches first, never "11 ft 12 in"
  assert.equal(inFeet("4000"), "= 333 ft 4 in");
  for (const v of ["", null, undefined, "abc", "11", "-24"]) assert.equal(inFeet(v), "");
});
