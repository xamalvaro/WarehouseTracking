// Weight on each axle (src/axles.js), against docs/specs/truck-weight.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { AXLES, legWeights } from "../src/axles.js";
import { TRUCKS, packTruck } from "../src/packer.js";
import { estimateWords, linesOf, overBox, shortLine, sideAdvice, sideLine } from "../src/app/truck/axle-words.js";

const { box26, trailer53 } = TRUCKS;
// A box truck whose limit somebody typed too high for its axles.
const typed = { ...box26, maxLbs: 10000 };
const pallets = (n, weight, stop = () => undefined) =>
  Array.from({ length: n }, (_, k) => ({ id: `p${k}`, l: 48, w: 40, h: 48, weight, stop: stop(k) }));
// One item 40 in long with its middle x inches from the front wall.
const one = (truck, x, weight) => legWeights({ truck, items: [{ id: "a", weight }], placed: [{ id: "a", x: x - 20, l: 40 }] });
const lbs = leg => Object.fromEntries(leg.axles.map(a => [a.key, a.lbs]));
const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, expected about ${want}`);
// Packed, then put against the front wall: the packer itself slides a load that is too heavy there (WD:4).
const packed = input => {
  const plan = packTruck(input),
    from = Math.min(...plan.placed.map(p => p.x)),
    placed = plan.placed.map(p => ({ ...p, x: p.x - from }));
  assert.deepEqual(plan.left, [], "all of it is on the truck");
  return { ...legWeights({ ...input, placed }), placed };
};
// The axles together carry the empty truck and what is still on it, on every leg (each is rounded by itself).
const addsUp = (w, empty, loads) =>
  assert.ok(
    w.legs.length === loads.length &&
      w.legs.every((leg, k) => leg.total.lbs === empty + loads[k] && Math.abs(leg.axles.reduce((n, a) => n + a.lbs, 0) - leg.total.lbs) <= 1),
    JSON.stringify(w.legs),
  );

test("axles: over the rear axle, halfway and behind it, where it lifts the front one", () => {
  assert.deepEqual(lbs(one(box26, 200, 1000).legs[0]), { front: 7300, rear: 10000 });
  assert.deepEqual(lbs(one(box26, 64.5, 1000).legs[0]), { front: 7800, rear: 9500 });
  assert.deepEqual(lbs(one(box26, 281.3, 1000).legs[0]), { front: 7000, rear: 10300 });
  // Over a trailer's kingpin: 5% on the steer axle, 95% on the drive axles.
  assert.deepEqual(lbs(one(trailer53, 36, 1000).legs[0]), { steer: 11050, drive: 14950, trailer: 10000 });
});

test("axles: 20 pallets of 2,000 lbs in the trailer: a fine total, too much on the drive axles", () => {
  const w = packed({ truck: trailer53, items: pallets(20, 2000) }),
    [, drive] = w.legs[0].axles;
  near(drive.lbs, 38300, 100, "drive axles");
  assert.equal(drive.state, "over");
  assert.deepEqual(w.legs[0].total, { lbs: 75000, max: 80000, state: "ok" });
  assert.deepEqual(w.worst, { leg: 0, key: "drive", over: drive.lbs - 34000 });
  addsUp(w, 35000, [40000]);
});

test("axles: 8 pallets of 1,250 lbs in the box truck: too much on the front axle", () => {
  const w = packed({ truck: typed, items: pallets(8, 1250) }),
    [front] = w.legs[0].axles;
  near(front.lbs, 11700, 100, "front axle");
  assert.equal(front.state, "over");
  assert.equal(w.worst.key, "front");
});

test("axles: taking off the pallets nearest the doors puts weight on the front axle; one with no stop stays on", () => {
  const w = packed({ truck: typed, items: pallets(14, 700, k => ["first", "last", "last", undefined][k % 4]), stops: ["first", "last"] });
  assert.deepEqual(w.legs.map(leg => leg.after), [null, "first"]);
  assert.ok(lbs(w.legs[1]).front > lbs(w.legs[0]).front, JSON.stringify(w.legs));
  addsUp(w, 16300, [9800, 7000]); // 4 of the 14 are for the first stop
});

test("axles: three stops are three legs, and the worst can be one in the middle of the trip", () => {
  // Middle, in inches from the front wall, and pounds: the first stop's item is behind the rear axle.
  const load = { a: [290, 3000], b: [64.5, 1000], c: [64.5, 5500] },
    w = legWeights({
      truck: box26,
      stops: ["a", "b", "c"],
      items: Object.entries(load).map(([id, [, weight]]) => ({ id, weight, stop: id })),
      placed: Object.entries(load).map(([id, [x]]) => ({ id, x: x - 20, l: 40 })),
    });
  assert.deepEqual(w.legs.map(leg => [leg.after, lbs(leg).front]), [[null, 9554], ["a", 10550], ["b", 10050]]);
  assert.deepEqual(w.worst, { leg: 1, key: "front", over: 550 });
  addsUp(w, 16300, [9500, 6500, 5500]);
});

test("axles: OK, close from 95%, over only past the limit, judged before rounding", () => {
  // Over the rear axle, so all of it is on that one: 9,000 empty, 19,000 at most.
  const rear = weight => one(box26, 200, weight).legs[0].axles[1];
  assert.deepEqual([9049, 9050, 10000, 10001].map(n => rear(n).state), ["ok", "close", "close", "over"]);
  // A quarter pound over the front axle's limit.
  const front = one(box26, -71, 2700.25);
  assert.deepEqual([front.legs[0].axles[0].lbs, front.legs[0].axles[0].state], [10000, "over"]);
  assert.equal(one(box26, 200, 9700).worst, null, "26,000 in all: exactly at the limit");
  // Each axle under its limit, the whole truck over.
  assert.deepEqual(one(box26, 150, 9701).worst, { leg: 0, key: "total", over: 1 });
});

test("axles: a missing weight is counted, and a truck's own numbers win over its kind's", () => {
  const items = pallets(3, 500);
  delete items[1].weight;
  const w = packed({ truck: box26, items });
  assert.equal(w.noWeight, 1);
  addsUp(w, 16300, [1000]);
  const own = { ...AXLES.box26, empty: { front: 7000, rear: 8000 } };
  assert.deepEqual(lbs(one({ ...box26, axles: own }, 200, 1000).legs[0]), { front: 7000, rear: 9000 });
});

test("axles: a van, side to side: OK up to 52% of the whole weight, past it the side is named; a missing weight can't tell", () => {
  // 40 in wide against a wall: its middle is 15 in off the van's. 538 lbs is 51.9986% on that side, 539 is 52.002%.
  const van = TRUCKS.sprinter2500,
    side = (y, weight, more = []) =>
      legWeights({
        truck: van,
        stops: ["a", "b"],
        items: [{ id: "a", weight, stop: "b" }, ...more],
        placed: [{ id: "a", x: 0, y, l: 40, w: 40 }, ...more.map(it => ({ id: it.id, x: 0, y: 40, l: 30, w: 30 }))],
      }).legs.map(leg => leg.side);
  near(side(0, 538)[0].left, 51.9986, 0.0001, "left share");
  near(side(30, 538)[0].left, 48.0014, 0.0001, "left share");
  assert.deepEqual([side(0, 538), side(0, 539), side(30, 538), side(30, 539)].map(s => s[0].state), ["ok", "left", "ok", "right"]);
  // Evened out until the first stop's item comes off.
  assert.deepEqual(side(0, 700, [{ id: "b", weight: 500, stop: "a" }]).map(s => s.state), ["ok", "left"]);
  assert.ok(side(0, 700, [{ id: "b", stop: "a" }]).every(s => s.state === "unknown"));
  assert.ok(!("side" in one(box26, 200, 1000).legs[0]), "for vans only");
});

test("axle words: a van's side to side (SV:3): the percent never disagrees with the words, and what to move; a truck has none", () => {
  const w = (...sides) => ({ truck: TRUCKS.sprinter2500, legs: sides.map(([left, state]) => ({ side: { left, state } })) }),
    line = (left, state) => sideLine(w([left, state]), 0).words;
  assert.deepEqual([line(51.99, "ok"), line(52.01, "left"), line(47.9, "right"), line(60, "unknown")], ["left 52% · right 48% · OK", "left 53% · right 47% · too heavy on the left", "left 47% · right 53% · too heavy on the right", "left 60% · right 40% · can't tell"]);
  assert.deepEqual([[50, "ok"], [55, "left"]].map((s, k) => sideAdvice(w([50, "ok"], [55, "left"]), k)), ["After stop 1: too heavy on the left. Move something heavy to the right.", "Move something heavy to the right."]);
  assert.equal(sideAdvice(w([50, "ok"]), 0), "");
  assert.equal(sideLine(one(box26, 200, 1000), 0), null);
});
test("an estimate says when the numbers are the usual ones: a van always has its own copy of them", () => {
  const usual = t => /with the usual numbers for this (van|truck)/.exec(estimateWords(t))?.[1],
    { sprinter2500, sprinter3500 } = TRUCKS;
  assert.deepEqual([box26, sprinter2500, { ...sprinter2500, axles: AXLES.sprinter3500 }, { ...sprinter3500, axles: { ...AXLES.sprinter3500, maxTotal: 9000 } }].map(usual), ["truck", "van", "van", undefined]);
});

// ---- The words on the page and the sheet (WD:3) ----
// A leg as legWeights hands it back, from [pounds, limit] for each axle and the total.
const said = (noWeight, ...legs) => {
  const check = ([lbs, max]) => ({ lbs, max, state: lbs > max ? "over" : lbs >= max * 0.95 ? "close" : "ok" }),
    all = legs.map((l, k) => ({ after: k ? `s${k}` : null, axles: ["front", "rear"].map(key => ({ key, ...check(l[key]) })), total: check(l.total) })),
    overs = all.flatMap((l, leg) => [...l.axles, { key: "total", ...l.total }].map(c => ({ leg, key: c.key, over: c.lbs - c.max }))).filter(o => o.over > 0);
  return { legs: all, noWeight, worst: overs.sort((a, b) => b.over - a.over)[0] || null };
};
const good = { front: [8000, 10000], rear: [12000, 19000], total: [20000, 26000] };

test("axle words: only a later leg is over: it is named, with which way to move", () => {
  const w = said(0, good, { ...good, front: [10804, 10000] });
  assert.deepEqual(overBox(w, 0), { heads: ["After stop 1: front axle over by 800 lbs"], say: "A weigh station can make you reload. Move heavy items toward the doors." });
  assert.equal(shortLine(w).at(-1).words, "After stop 1: front axle over by 800 lbs");
  assert.deepEqual(overBox(said(0, { ...good, front: [10804, 10000] }, good), 1).heads, ["Full truck: front axle over by 800 lbs"], "looking at a leg that is fine");
  assert.equal(overBox(said(0, good, good), 1), null);
});
test("axle words: the rear goes toward the front wall; the whole truck, or both ends, take something off", () => {
  const say = o => overBox(said(0, { ...good, ...o }), 0).say.replace("A weigh station can make you reload. ", "");
  assert.equal(say({ rear: [20000, 19000] }), "Move heavy items toward the front wall.");
  assert.equal(say({ total: [26500, 26000] }), "Take something off.");
  assert.equal(say({ front: [10500, 10000], rear: [20000, 19000] }), "Take something off.");
  assert.equal(say({ front: [10500, 10000], total: [26500, 26000] }), "Take something off, and move heavy items toward the doors.");
});
test("axle words: with a weight missing nothing is OK or close, and what is over still is; rounding never hides it", () => {
  const lines = linesOf(said(2, { front: [10003, 10000], rear: [18990, 19000], total: [20000, 26000] }), 0).map(l => l.words);
  assert.deepEqual(lines, ["10,010 of 10,000 lbs · over", "18,990 of 19,000 lbs · can't tell", "20,000 of 26,000 lbs · can't tell"]);
});
