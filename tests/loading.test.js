// Loading step by step and the loading sheet (src/app/truck/steps.js, sheet.js): npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { legWeights } from "../src/axles.js";
import { TRUCKS } from "../src/packer.js";
import { carryOver, feetWords, numbersAbove, putWords, sameStart, stepsOf, wayWords } from "../src/app/truck/steps.js";
import { sheetHtml } from "../src/app/truck/sheet.js";

const truck = TRUCKS.box26; // 97 in wide
const at = (x, y, l, w, more = {}) => ({ id: "a", x, y, z: 0, l, w, h: 40, on: null, ...more });

test("where an item goes, in words", () => {
  assert.deepEqual([0, 9, 12, 126, 120].map(feetWords), ["0 in", "9 in", "1 ft", "10 ft 6 in", "10 ft"]);
  assert.equal(putWords(at(126, 0, 40, 48), truck), "Left side, 10 ft 6 in from the front wall");
  assert.equal(putWords(at(126, 0, 40, 48), truck, 0, true), "Left side, 10 ft 6 in from front");
  assert.equal(putWords(at(0, 49, 40, 48), truck), "Right side, against the front wall");
  assert.equal(putWords(at(0, 30, 30, 30), truck), "Middle, against the front wall");
  assert.equal(putWords(at(0, 0, 48, 90), truck), "Left side, against the front wall", "nearly as wide as the truck, against the left wall");
  assert.equal(putWords(at(42, 60, 30, 30), truck), "Right side, 3 ft 6 in from the front wall", "the third of three, near the right wall");
  assert.equal(putWords(at(126, 0, 40, 48, { on: "b" }), truck, 9), "On top of 9");
  // In a van the front wall is the partition (SV:3).
  const van = TRUCKS.sprinter2500;
  assert.deepEqual([putWords(at(126, 0, 40, 40), van), putWords(at(126, 0, 40, 40), van, 0, true), putWords(at(0, 0, 40, 40), van), wayWords(at(0, 0, 48, 40), van)], ["Left side, 10 ft 6 in from the partition", "Left side, 10 ft 6 in from partition", "Left side, against the partition", "Long side along the van"]);
  // By the side door (SV:4) only the sheet says so here: the page has a line of its own for it.
  const via = at(54, 22, 40, 48, { via: "side" });
  assert.deepEqual([putWords(via, van), putWords(via, van, 0, true), putWords({ ...via, on: "b" }, van, 4, true)], ["Right side, 4 ft 6 in from the partition", "Side door: right side, 4 ft 6 in from partition", "Side door: on top of 4"]);
  assert.deepEqual([at(0, 0, 40, 48), at(0, 0, 48, 40), at(0, 0, 40, 40)].map(p => wayWords(p, truck)), ["Long side across the truck", "Long side along the truck", ""]);
});

const loads = [["a"], ["b", "a"], ["c"], ["d", "c"], ["e"]].map(([id, on = null], k) => ({ id, on, n: k + 1, x: k, y: 0, z: 0, l: 1, w: 1, h: 1 }));
const ids = a => a.map(p => p.id).join("");
const steps = (done, gone = "") => {
  const s = stepsOf(loads, [...done], id => gone.includes(id));
  return [ids(s.steps), s.now?.id ?? "", ids(s.noPlace)];
};
test("the steps go on without what is gone, and never back behind what is loaded", () => {
  assert.deepEqual(steps(""), ["abcde", "a", ""]);
  assert.deepEqual(steps("ab"), ["abcde", "c", ""]);
  assert.deepEqual(steps("abcde"), ["abcde", "", ""]);
  assert.deepEqual(steps("ab", "c"), ["abe", "e", "d"], "what was to go on top of it needs a place");
  assert.deepEqual(steps("ab", "a"), ["abcde", "c", ""], "a loaded one stays, shipped or not");
  assert.deepEqual(steps("abe"), ["abe", "", "cd"], "back on the list once a later one is loaded: no place");
});
test("a new plan keeps what is loaded in the same place, as far as the first that isn't", () => {
  const moved = loads.map(p => (p.id === "c" ? { ...p, x: 99 } : p));
  assert.deepEqual(carryOver(loads, ["a", "b", "c", "d"], moved), { done: ["a", "b"], off: ["c", "d"] });
  assert.deepEqual(carryOver(loads, ["a", "b"], loads), { done: ["a", "b"], off: [] });
  assert.deepEqual(carryOver(loads, [], loads), { done: [], off: [] });
});
test("started again part way, the load still starts where it did, unless that is worse for an axle or has no room", () => {
  const one = (weight, x) => ({ truck, items: [{ id: "a", weight }], placed: [{ id: "a", x, l: 48 }] }),
    from = (x, trip) => sameStart([{ x }, { x: x + 48 }], trip)[0].x;
  assert.equal(from(30, one(5000, 12)), 30, "lighter now, and packed nearer the front wall");
  assert.equal(from(0, one(9000, 60)), 60, "too much on the front axle there");
  assert.equal(from(270, one(500, 0)), 0, "past the doors");
});
test("a stack's numbers are on what is on top", () => {
  assert.deepEqual([...numbersAbove(loads)], [["b", "1+2"], ["d", "3+4"], ["e", "5"]]);
});

test("the loading sheet has every item once, a heading per stop with the last first, and none for one stop", () => {
  const rows = loads.map((p, k) => ({ ...p, x: k * 50, l: 48, w: 40, h: 40, label: `0A0${k}`, type: "Crate", size: "48×40×40", weight: k ? 500 : 0, from: "Floor A", put: "Left side", stop: k < 2 ? 1 : 0 })),
    stops = [{ name: "Lobby <2>", who: "Northside Demo" }, { key: "suite 410", name: "Suite 410", who: "" }],
    left = [{ why: "Over the weight limit", names: ["0B01 Suite 410 box"] }],
    sheet = o => sheetHtml({ truck, weights: legWeights({ truck, placed: rows, items: rows, stops: [0, 1] }), rows, stops, left, totals: { lbs: 2000, noWeight: 1 }, name: "GK & Co", ...o }),
    h = sheet();
  for (const r of rows) assert.equal(h.split(r.label).length, 2, `${r.label} once`);
  assert.ok(h.indexOf("Stop 2 · Suite 410<") < h.indexOf("Stop 1 · Lobby &lt;2&gt; · Northside Demo"));
  for (const w of ["5 items", "2,000 lbs of 9,700", "1 not weighed", "Can't tell: 1 item has no weight", "Not on this truck (1):", "0B01 Suite 410 box. Over the weight limit.", "GK &amp; Co", "Loaded by"]) assert.ok(h.includes(w), w);
  // Items moved by hand (TP:7): one stop's between another's is still in loading order, with its own heading.
  const mixed = sheet({ rows: rows.map((r, k) => ({ ...r, stop: k === 2 ? 1 : k === 1 ? 0 : r.stop })) });
  assert.deepEqual([...mixed.matchAll(/colgroup">Stop (\d)|>(0A0\d) /g)].map(m => m[1] || m[2]), ["2", "0A00", "1", "0A01", "2", "0A02", "1", "0A03", "0A04"]);
  const one = sheet({ stops: stops.slice(1), rows: rows.map(r => ({ ...r, stop: 0 })), left: [] });
  assert.ok(!/Stop \d/.test(one) && !one.includes("Not on this truck") && one.includes("Suite 410"));
});
