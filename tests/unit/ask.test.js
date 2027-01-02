// Ask (ADR 0035): the AI's answer checked, the items it asks for found, and what was understood said in words.
import test from "node:test";
import assert from "node:assert/strict";
import { askedFor, askPrompt, byName, cleanLookup, dayOf, narrow, notOnRecords } from "../../src/ask.js";
import { lookUp } from "../../src/askpanel.js";

const TODAY = "2027-01-15",
  NOW = new Date(`${TODAY}T10:00:00`).getTime(),
  ago = d => NOW - d * 864e5;
const raw = o => ({ kind: "items", page: null, find: [], type: null, place: null, list: "here", only: null, over_days: null, under_days: null, shipped_from: null, shipped_to: null, longest_first: false, ...o });
const look = o => cleanLookup(raw(o), TODAY);
const row = (id, customer, job, o = {}) => ({ id, names: [customer, job, `job ${job}`, "I-" + id], texts: [], customer, type: "pallet", places: ["Aisle D · level 3 · bay 2", "Rack 4"], hold: false, damaged: false, spot: false, since: ago(5), ...o });
const ROWS = [
  row("0AAA", "Cedar Ridge Cabinets", "4100", { since: ago(141) }),
  row("0BBB", "Cedar Ridge Cabinets", "41", { since: ago(91), type: "crate" }),
  row("0CCC", "Harbor Glass Co", "5210", { damaged: true, places: ["Aisle A · level 1 · bay 1"] }),
  row("0DDD", "O'Neil's Tile", "77", { spot: true, places: ["Needs a spot"], since: ago(0), type: "unpal" }),
  row("0EEE", "Ridgeview Elementary", "900", { hold: true, places: ["Floor A"], since: null }),
];
const ids = l => narrow(l, byName(ROWS, l.find).rows, NOW).map(r => r.id);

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
  assert.equal(look({ shipped_from: "2027-02-01", shipped_to: "2027-02-01" }).from, "2026-02-01", "a later month is last year's");
  assert.equal(cleanLookup(raw({ shipped_from: "2027-03-31" }), "2027-03-05").kind, "unsure", "there was no Feb 31");
  assert.match(askPrompt(TODAY), /Today is 2027-01-15, a Friday\./);
  assert.equal(dayOf(NOW), TODAY);
});
test("ask: names match whole words first, then parts, then a near spelling", () => {
  assert.deepEqual(ids(look({ find: ["41"] })), ["0BBB"], "41 isn't 4100 while a job 41 is here");
  assert.deepEqual(ids(look({ find: ["41"], over_days: 100 })), [], "…nor when job 41 isn't as old as asked");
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
  assert.deepEqual(ids(look({ place: "rack 4" })), ["0AAA", "0BBB"]);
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
  const gone = (id, c, job, o = {}) => ({ ...row(id, c, job), at: ago(3), dock: 2, ...o }),
    SHIPS = [gone("0FFF", "Pine Valley", "88"), gone("0GGG", "Pine Valley", "410", { type: "crate" })],
    o = (more = false, ships = SHIPS) => ({ here: () => ROWS, shipped: async () => ({ rows: ships, more }) }),
    run = async (l, ...a) => { const r = await lookUp(look(l), o(...a), NOW); return [r.look?.list, r.rows?.map(x => x.id).join(), r.head || r.cant || "", r.note || ""]; };
  assert.deepEqual(await run({ find: ["88"] }), ["shipped", "0FFF", "Not in the warehouse now. It shipped:", ""]);
  assert.deepEqual((await run({ find: ["410"] })).slice(0, 2), ["shipped", "0GGG"], "job 410 left: never job 4100 in its place");
  assert.deepEqual(await run({ list: "shipped", find: ["4100"] }), ["here", "0AAA", "Not shipped. Still here:", ""]);
  assert.match((await run({ list: "shipped", find: ["4100"] }, true))[2], /^Not in the newest shipments/, "older ones weren't read: never Not shipped");
  // It shipped, but not as asked: nothing found, saying so, and never "not shipped".
  const both = [...SHIPS, gone("0HHH", "Cedar Ridge Cabinets", "4100")];
  assert.deepEqual(await run({ list: "shipped", find: ["4100"], place: "dock 3" }, false, both), ["shipped", "", "", "1 item has that name, but not the rest of what you asked."]);
  assert.deepEqual((await run({ find: ["4100"], over_days: 200 })).slice(0, 2), ["here", ""]);
  assert.deepEqual((await run({ find: ["88"], type: "crate" })).slice(0, 2), ["here", ""], "a pallet isn't listed as the crates asked for");
  assert.match((await run({ find: ["Nobody"] }, true))[3], /^Only the newest shipments/);
  assert.match((await run({ list: "shipped", only: "damaged" }))[2], /^Shipping records don't say which were damaged/);
});
test("ask: a name found only in an item's notes says so", async () => {
  const rows = [...ROWS, row("0JJJ", "Acme", "1", { texts: ["deliver with Summit load"] })],
    r = await lookUp(look({ find: ["Summit"] }), { here: () => rows, shipped: async () => ({ rows: [], more: false }) }, NOW);
  assert.deepEqual(r.rows.map(x => x.id), ["0JJJ"]);
  assert.match(r.head, /^Nothing has that as its customer, job, PO or label/);
});
