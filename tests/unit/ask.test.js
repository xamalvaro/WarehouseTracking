// Ask (ADR 0035): the AI's answer checked, the items it asks for found, and what was understood said in words.
import test from "node:test";
import assert from "node:assert/strict";
import { askedFor, askPrompt, cleanLookup, dayOf, findRows, notOnRecords } from "../../src/ask.js";
import { lookUp } from "../../src/askpanel.js";

const TODAY = "2027-01-15",
  NOW = new Date(`${TODAY}T10:00:00`).getTime(),
  ago = d => NOW - d * 864e5;
const raw = o => ({ kind: "items", page: null, find: [], type: null, place: null, list: "here", only: null, over_days: null, under_days: null, shipped_from: null, shipped_to: null, longest_first: false, ...o });
const look = o => cleanLookup(raw(o), TODAY);
const row = (id, customer, job, o = {}) => ({ id, texts: [customer, job, `job ${job}`, "I-" + id], customer, type: "pallet", where: "Aisle D · level 3 · bay 2", hold: false, damaged: false, spot: false, since: ago(5), ...o });
const ROWS = [
  row("0AAA", "Cedar Ridge Cabinets", "4100", { since: ago(141) }),
  row("0BBB", "Cedar Ridge Cabinets", "41", { since: ago(91), type: "crate" }),
  row("0CCC", "Harbor Glass Co", "5210", { damaged: true, where: "Aisle A · level 1 · bay 1" }),
  row("0DDD", "O'Neil's Tile", "77", { spot: true, where: "Needs a spot", since: ago(0), type: "unpal" }),
  row("0EEE", "Ridgeview Elementary", "900", { hold: true, where: "Floor A", since: null }),
];
const ids = l => findRows(l, ROWS, NOW).map(r => r.id);

test("ask: an answer that isn't as it should be is not sure, or loses only what's wrong", () => {
  for (const bad of [null, "x", {}, { kind: "delete" }]) assert.deepEqual(cleanLookup(bad, TODAY), { kind: "unsure", page: null });
  assert.deepEqual(cleanLookup(raw({ kind: "page", page: "bills" }), TODAY), { kind: "page", page: "bills" });
  assert.deepEqual(cleanLookup(raw({ kind: "page", page: "payroll" }), TODAY), { kind: "no" });
  const l = look({ find: ["  Cedar   Ridge ", 7, "", "a", "b", "c", "d", "e"], type: "car", only: "gone", over_days: -3, under_days: 1.5, shipped_from: "soon", place: " " });
  assert.deepEqual([l.find, l.type, l.only, l.over, l.under, l.from, l.place], [["Cedar Ridge", "a", "b", "c", "d"], null, null, null, null, null, null]);
});
test("ask: nothing ships in the future, so a later day is last month's; backwards dates are not sure", () => {
  const l = look({ list: "shipped", shipped_from: "2027-01-23", shipped_to: "2027-01-23" });
  assert.deepEqual([l.from, l.to], ["2026-12-23", "2026-12-23"]);
  assert.equal(look({ list: "shipped", shipped_from: "2027-01-10", shipped_to: "2027-01-31" }).to, TODAY);
  assert.equal(look({ shipped_from: "2027-01-10", shipped_to: "2027-01-02" }).kind, "unsure");
  assert.match(askPrompt(TODAY), /Today is 2027-01-15, a Friday\./);
  assert.equal(dayOf(NOW), TODAY);
});
test("ask: names match whole words first, then parts, then a near spelling", () => {
  assert.deepEqual(ids(look({ find: ["41"] })), ["0BBB"], "41 isn't 4100 while a job 41 is here");
  assert.deepEqual(ids(look({ find: ["410"] })), ["0AAA"]);
  assert.deepEqual(ids(look({ find: ["oneils tile"] })).concat(ids(look({ find: ["O'Neil's"] }))), ["0DDD", "0DDD"]);
  assert.deepEqual(ids(look({ find: ["Harber Glass Co"] })), ["0CCC"]);
  assert.deepEqual(ids(look({ find: ["job 4100", "job 5210"] })), ["0AAA", "0CCC"], "two jobs: either");
  assert.deepEqual(ids(look({ find: ["Harbor Glass", "Cedar Ridge"] })), ["0AAA", "0BBB", "0CCC"]);
  assert.deepEqual(ids(look({ find: ["Harbor Glass", "4100"] })), [], "4100 isn't Harbor Glass's");
  assert.deepEqual(ids(look({ find: ["Nobody Inc"] })), []);
});
test("ask: type, place, hold, damage, no spot and days each narrow the list; longest here first", () => {
  assert.deepEqual(ids(look({ over_days: 90 })), ["0AAA", "0BBB"]);
  assert.deepEqual(ids(look({ over_days: 91 })), ["0AAA"]);
  assert.deepEqual(ids(look({ under_days: 0 })), ["0DDD"]);
  assert.deepEqual(ids(look({ type: "unpalletized" })), ["0DDD"]);
  assert.deepEqual(ids(look({ place: "aisle a" })), ["0CCC"]);
  assert.deepEqual(ids(look({ place: "Aisle D level 3" })), ["0AAA", "0BBB"]);
  assert.deepEqual(["hold", "damaged", "needs_spot"].map(only => ids(look({ only }))), [["0EEE"], ["0CCC"], ["0DDD"]]);
  assert.equal(ids(look({})).at(-1), "0EEE", "no date known: last");
});
test("ask: what was understood, and what shipping records can't say", () => {
  assert.equal(askedFor(look({ find: ["Cedar Ridge"], type: "crate", over_days: 90 }), NOW), "Cedar Ridge · crates · over 90 days");
  assert.equal(askedFor(look({}), NOW), "Everything in storage");
  assert.match(askedFor(look({ list: "shipped", shipped_from: "2027-01-10", shipped_to: "2027-01-12" }), NOW), /^Shipped Jan 10 to Jan 12$/);
  assert.equal(notOnRecords(look({ list: "shipped", only: "damaged", place: "Dock 2" })), "which were damaged on arrival");
  assert.equal(notOnRecords(look({ only: "damaged" })), "");
});
test("ask: not here any more is looked for in what shipped, and the other way round", async () => {
  const gone = { ...row("0FFF", "Pine Valley", "88"), at: ago(3), dock: 2 },
    o = { here: () => ROWS, shipped: async () => ({ rows: [gone], more: false }) };
  const a = await lookUp(look({ find: ["88"] }), o, NOW);
  assert.deepEqual([a.list, a.rows[0].id], ["shipped", "0FFF"]);
  assert.match(a.head, /^Not in the warehouse now/);
  const b = await lookUp(look({ list: "shipped", find: ["4100"] }), o, NOW);
  assert.deepEqual([b.list, b.rows[0].id, b.head], ["here", "0AAA", "Not shipped. Still here:"]);
  // Here, but not as asked: nothing found, never another list.
  const c = await lookUp(look({ find: ["4100"], over_days: 200 }), o, NOW);
  assert.deepEqual([c.list, c.rows.length], ["here", 0]);
  const d = await lookUp(look({ list: "shipped", place: "dock 3" }), o, NOW);
  assert.equal(d.rows.length, 0, "another dock");
});
