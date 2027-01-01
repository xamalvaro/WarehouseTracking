// Quick checks of items: codes, saved fields, weight, what a level refuses, and search.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appSource } from "../app-source.mjs";
import {
  codeFor, numberOf, toDoc, diffFields, cleanRack, statusOf, FIELDS, pickExpiredItems, ITEM_START, BLANK_START, FALLBACK_START,
  misfit, OVERHANG, alongOf, deepOf, goodWeight, MAX_LBS, NOTE_MAX, cleanNote, onOther, onFloor, stillHereDue,
  stillHereWords, lastSeen, SEEN_MS, searchWords, askedWords, matchesAsked, matchesWords,
} from "../../src/model.js";
import { readFileSync } from "node:fs";

// ---------- Items and label codes (src/model.js) ----------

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

test("codes: numberOf turns a code back into its number; letters no label uses give -1", () => {
  for (const n of [0, 1, 5000, 400000, 600000, 1048575]) assert.equal(numberOf(codeFor(n)), n);
  assert.equal(numberOf("I-7KO2"), -1);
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
  const src = appSource();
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

test("items: field order from the database doesn't count as a change", () => {
  const a = { hist: [{ from: "x", to: "y", by: "S", t: 1, how: "scan" }], job: "Job 1" };
  const b = { job: "Job 1", hist: [{ how: "scan", t: 1, by: "S", to: "y", from: "x" }] };
  assert.equal(diffFields(a, b).changed, false);
  assert.equal(diffFields(a, { ...b, hist: [] }).changed, true);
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
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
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
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const emu = readFileSync(new URL("../emulator.test.js", import.meta.url), "utf8");
  // The update rule's function: each guard, and its field on the list of those gone (stacked goes with floor; hold's always runs).
  assert.match(rules, /allow update:[^;]*validChange\(/);
  const change = rules.split("function validChange(")[1].split("\n    }")[0];
  for (const [f, g] of Object.entries(OLDER_APP_GUARD)) {
    assert.match(rules, new RegExp(`function ${g.rule}\\(`), `${f}: rules function ${g.rule}`);
    assert.ok(change.includes(`${g.rule}(`), `${f}: ${g.rule} is used on item updates`);
    assert.ok(g.rule === "keepsHold" || change.split("gone.size()")[1].includes(`'${f === "stacked" ? "floor" : f}'`), `${f}: on the list of fields gone`);
    assert.ok(emu.includes(`test("${g.test}"`), `${f}: emulator test "${g.test}"`);
  }
});

test("search: every word must match, and a place keeps its letter or number (QA 4)", () => {
  assert.deepEqual(searchWords("  Acme 4100 "), ["acme", "4100"]);
  assert.deepEqual(searchWords("Aisle A pallet"), ["aisle a", "pallet"]);
  const it = ["Acme Builders · 4100", "Pallet · Large", "Aisle A, Top level, section 2", "Rack 1"];
  for (const q of ["acme 4100", "pallet large", "Aisle A", "rack 1", "large aisle a"]) assert.ok(matchesWords(searchWords(q), it), q);
  for (const q of ["acme 4200", "Aisle B", "rack 2", ""]) assert.ok(!matchesWords(searchWords(q), it), q);
});

test("search as a question: the words that only ask are left out; one that changes the answer isn't", () => {
  const it = ["Acme Builders · 4100", "job 4100", "Pallet · Large", "Aisle A, Top level, section 2"];
  for (const q of ["where is job 4100", "Where’s Acme's pallet?", "pallets for acme", "how many pallets do we have for Acme?", "what's in aisle a"])
    assert.ok(matchesWords(askedWords(q), it), q);
  for (const q of ["where is job 4200?", "boxes for acme", "what's in aisle b", "pallets not for acme", "acme over 90 days", "did job 4100 ship?"])
    assert.ok(!matchesWords(askedWords(q), it), q);
  assert.deepEqual(askedWords("where is my stuff?"), [], "nothing to look for: never the whole warehouse");
  assert.deepEqual(askedWords("where is job #4100?"), ["job 4100"]);
  assert.deepEqual(askedWords("what is on hold"), ["on hold"], "never a customer named Holden");
  const po = q => matchesAsked(askedWords(q), ["4100", "PO-77"], "4100", "PO-77");
  assert.ok(po("where is PO 77?") && po("where is po-77") && !po("where is PO 4100?"), "a PO's number never finds a job's");
  assert.deepEqual(askedWords("did job 4100 ship yet?", true), ["job 4100"], "a list of what shipped");
});
