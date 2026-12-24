// Weight on each axle (src/axles.js), against docs/specs/truck-weight.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { AXLES, legWeights } from "../src/axles.js";
import { TRUCKS, packTruck } from "../src/packer.js";

const { box26, trailer53 } = TRUCKS;
// A box truck whose limit somebody typed too high for its axles.
const typed = { ...box26, maxLbs: 10000 };
const pallets = (n, weight, stop = () => undefined) =>
  Array.from({ length: n }, (_, k) => ({ id: `p${k}`, l: 48, w: 40, h: 48, weight, stop: stop(k) }));
// One item 40 in long with its middle x inches from the front wall.
const one = (truck, x, weight) => legWeights({ truck, items: [{ id: "a", weight }], placed: [{ id: "a", x: x - 20, l: 40 }] });
const lbs = leg => Object.fromEntries(leg.axles.map(a => [a.key, a.lbs]));
const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, expected about ${want}`);
const packed = input => {
  const plan = packTruck(input);
  assert.deepEqual(plan.left, [], "all of it is on the truck");
  return { ...legWeights({ ...input, placed: plan.placed }), placed: plan.placed };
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
