// The truck packer (src/packer.js), against the rules in docs/specs/truck-packer.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRUCKS, goodTruck, packTruck, trucksNeeded } from "../src/packer.js";

const { box26, trailer53 } = TRUCKS;
const pallets = (n, more = {}) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, l: 48, w: 40, h: 48, ...more }));
const whys = plan => Object.fromEntries(plan.left.map(x => [x.id, x.why]));

// Packs, and checks everything that is true of every plan: each item in once, whole, inside, on the floor or wholly on
// one item it may sit on (rule 4), touching nothing else, and loadable in the order given, the last stop first.
function pack(input) {
  const plan = packTruck(input),
    { truck, items, stops = [], stackOn = [] } = input,
    item = new Map(items.map(it => [it.id, it])),
    at = new Map(plan.placed.map((p, k) => [p.id, k])),
    lbsOn = {},
    apart = (a, al, b, bl) => a + al <= b || b + bl <= a;
  assert.deepEqual([...plan.placed, ...plan.left].map(x => x.id).sort(), items.map(it => it.id).sort(), "each item placed or left, once");
  plan.placed.forEach((p, k) => {
    const it = item.get(p.id);
    assert.deepEqual([p.l, p.w, p.h], p.turned ? [it.w, it.l, it.h] : [it.l, it.w, it.h], `${p.id} keeps its size, upright`);
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.l <= truck.l && p.y + p.w <= truck.w && p.z + p.h <= truck.h, `${p.id} is inside`);
    assert.ok(p.w <= truck.doorW && p.h <= truck.doorH, `${p.id} came through the door`);
    if (p.on === null) assert.equal(p.z, 0, `${p.id} doesn't float`);
    else {
      const b = plan.placed[at.get(p.on)];
      assert.ok(at.get(p.on) < k, `${p.id} is loaded after the one under it`);
      assert.ok(stackOn.includes(p.on), `${p.on} is OK to stack on`);
      assert.ok(it.weight > 0, `${p.id} is weighed`);
      for (let u = b; u; u = plan.placed[at.get(u.on)]) {
        lbsOn[u.id] = (lbsOn[u.id] || 0) + it.weight;
        assert.ok(item.get(u.id).weight >= lbsOn[u.id], `all that is on ${u.id} isn't heavier than it, both weighed`);
      }
      assert.equal(p.z, b.z + b.h, `${p.id} doesn't float`);
      assert.ok(p.x >= b.x && p.y >= b.y && p.x + p.l <= b.x + b.l && p.y + p.w <= b.y + b.w, `${p.id} is wholly on ${p.on}`);
    }
    for (const q of plan.placed.slice(0, k)) {
      const beside = apart(p.y, p.w, q.y, q.w);
      assert.ok(beside || apart(p.x, p.l, q.x, q.l) || apart(p.z, p.h, q.z, q.h), `${p.id} and ${q.id} don't overlap`);
      assert.ok(beside || q.x < p.x + p.l, `${q.id}, loaded first, isn't in the way of ${p.id}`);
      assert.ok(stops.indexOf(item.get(q.id).stop) >= stops.indexOf(it.stop) || !stops.includes(item.get(q.id).stop), `${q.id} isn't for an earlier stop than ${p.id}`);
    }
  });
  assert.ok(plan.totals.lbs <= truck.maxLbs, "under the weight limit");
  return plan;
}

// A few hundred made-up items: the same ones every run.
let seed = 7;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
const SIZES = [[48, 40, 48], [60, 48, 40], [36, 30, 30], [24, 24, 20], [96, 40, 50], [120, 16, 14], [18, 12, 10], [57, 45, 70]];
const mixed = Array.from({ length: 300 }, (_, k) => {
  const [l, w, h] = SIZES[rnd(SIZES.length)],
    it = { id: `m${k}`, l: l + rnd(7), w: w + rnd(5), h: h + rnd(9), stop: ["a", "b", "c"][rnd(3)] };
  return rnd(8) ? { ...it, weight: 20 + rnd(900) } : it;
});
// …and some no truck here can take.
mixed.push(...pallets(3, { h: 106 }).map(it => ({ ...it, id: `tall-${it.id}` })));
const okToStack = mixed.filter((_, k) => k % 2).map(it => it.id);

test("packer: one layer of 48 × 40 pallets is 14 in the box truck and 30 in the trailer, the rest left for room", () => {
  for (const [truck, n] of [[box26, 14], [trailer53, 30]]) {
    const plan = pack({ truck, items: pallets(35) });
    assert.equal(plan.placed.length, n);
    assert.ok(plan.left.every(x => x.why === "room"));
    assert.deepEqual(packTruck({ truck, items: pallets(35).reverse() }), plan, "alike but for their ids: still the same plan");
  }
});

test("packer: a mixed load keeps every rule, with and without stacking and stops, and any order gives the same plan", () => {
  const shuffled = [...mixed].map(it => [rnd(1e6), it]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  assert.notDeepEqual(shuffled, mixed);
  for (const truck of [box26, trailer53])
    for (const stops of [[], ["a", "b"], ["c", "a", "b"]])
      for (const stackOn of [[], okToStack]) {
        const plan = pack({ truck, items: mixed, stops, stackOn });
        assert.equal(plan.placed.some(p => p.on !== null), stackOn.length > 0, "stacked only when marked");
        assert.ok(plan.totals.floorPct > 75, `a good plan: ${plan.totals.floorPct}% of the floor`);
        assert.deepEqual(packTruck({ truck, items: shuffled, stops, stackOn: [...stackOn].reverse() }), plan);
      }
});

test("packer: too tall for the door, too big, too heavy: each left with its reason", () => {
  const items = [
    { id: "tall", l: 40, w: 40, h: 84 },
    { id: "wide", l: 100, w: 95, h: 40 },
    { id: "long", l: 312, w: 20, h: 20 },
    { id: "heavy", l: 40, w: 40, h: 40, weight: 10001 },
    { id: "unmeasured", l: 40, w: 40, h: null },
    { id: "ok", l: 95, w: 40, h: 82, weight: 6000 },
    { id: "over", l: 40, w: 40, h: 40, weight: 4001 },
    { id: "light", l: 40, w: 40, h: 40, weight: 4000 },
  ];
  assert.deepEqual(whys(pack({ truck: box26, items })), { tall: "door", wide: "door", long: "size", heavy: "weight", over: "weight", unmeasured: "size" });
  assert.equal(whys(pack({ truck: trailer53, items })).tall, undefined);
  assert.deepEqual(whys(pack({ truck: { ...box26, doorW: 60 }, items: [{ id: "x", l: 70, w: 65, h: 40 }] })), { x: "door" });
});

test("packer: stacking needs the mark, both weights, and nothing heavier on top", () => {
  // A truck with floor for one pallet, so the second goes on the first or nowhere.
  const truck = { ...box26, l: 60, w: 50, doorW: 50 },
    two = (a, b, stackOn) => pack({ truck, items: [{ ...pallets(1)[0], id: "a", ...a }, { ...pallets(1)[0], id: "b", ...b }], stackOn }).placed.map(p => p.id);
  assert.deepEqual(two({ weight: 500 }, { weight: 500 }, ["a"]), ["a", "b"]);
  assert.equal(two({ weight: 500 }, { weight: 500 }, []).length, 1);
  assert.equal(two({ weight: 500 }, {}, ["a", "b"]).length, 1);
  assert.equal(two({}, { weight: 500 }, ["a", "b"]).length, 1);
  assert.equal(two({ weight: 500 }, { weight: 501 }, ["a"]).length, 1);
  // All that is on an item counts together: side by side, and up a stack.
  const boxes = [0, 1].map(k => ({ id: `box${k}`, l: 24, w: 20, h: 20, weight: 60 })),
    onCrate = weight => pack({ truck: { ...truck, l: 48, w: 48, doorW: 48 }, items: [...pallets(1, { weight }), ...boxes], stackOn: ["p0"] }).placed.length,
    stack = (...lbs) => pack({ truck, items: pallets(3, { h: 30 }).map((it, k) => ({ ...it, weight: lbs[k] })), stackOn: ["p0", "p1", "p2"] }).placed.length;
  assert.deepEqual([onCrate(120), onCrate(119)], [3, 2]);
  const tiers = pallets(2, { h: 30 }).map((it, k) => ({ ...it, weight: [300, 200][k] }));
  assert.equal(pack({ truck: { ...truck, l: 48, w: 48, doorW: 48 }, items: [...tiers, ...boxes], stackOn: ["p0", "p1"] }).placed.length, 3, "300 lb holds 200 and one 60");
  assert.deepEqual([stack(300, 200, 100), stack(100, 100, 100)], [3, 2]);
});

test("packer: a stop loaded later goes on top of an earlier one only where nothing is in the way", () => {
  const last = pallets(14, { weight: 500, stop: "last", h: 60 }),
    first = pallets(14, { weight: 100, stop: "first", h: 30 }).map(it => ({ ...it, id: `first-${it.id}` })),
    plan = pack({ truck: box26, items: [...last, ...first], stops: ["first", "last"], stackOn: last.map(it => it.id) });
  // The 14 fill the floor in rows of two: only the two at the doors can be reached.
  assert.deepEqual(plan.placed.slice(14).map(p => [p.on !== null, p.x, p.z]), [[true, 240, 60], [true, 240, 60]]);
});

test("packer: nothing is left behind that a better choice would take", () => {
  // Marked ones stay on the floor, each with an unmarked one on top.
  const under = pallets(14, { weight: 400, h: 40 }),
    top = Array.from({ length: 14 }, (_, k) => ({ id: `t${k}`, l: 40, w: 36, h: 56, weight: 300 }));
  assert.deepEqual(pack({ truck: box26, items: [...under, ...top], stackOn: under.map(it => it.id) }).left, []);
  // What may go on top isn't used up by one heavy box, or by the first of a stack.
  const small = { ...box26, l: 60, w: 48, doorW: 48 },
    crate = { id: "crate", l: 48, w: 48, h: 40, weight: 500 },
    boxes = Array.from({ length: 12 }, (_, k) => ({ id: `b${k}`, l: 12, w: 16, h: 20, weight: 40 })),
    flat = [300, 290, 150, 140].map((weight, k) => ({ id: `f${k}`, l: 48, w: 48, h: 20, weight }));
  assert.deepEqual(whys(pack({ truck: small, items: [crate, { id: "dense", l: 24, w: 24, h: 20, weight: 490 }, ...boxes], stackOn: ["crate"] })), { dense: "room" });
  assert.equal(pack({ truck: small, items: flat, stackOn: flat.map(it => it.id) }).placed.length, 3);
  // One heavy item doesn't use up the weight limit of twelve others.
  const heavy = { id: "heavy", l: 60, w: 48, h: 40, weight: 6000 };
  assert.deepEqual(whys(pack({ truck: box26, items: [heavy, ...pallets(12, { weight: 800 })] })), { heavy: "weight" });
});

test("packer: a full truck leaves the first stop's items behind, never a later stop's that would have gone in", () => {
  // The last stop's three fit by themselves; filling the most space overall would leave its long one out.
  const truck = { ...box26, l: 120, w: 60, doorW: 60 },
    load = [[60, 40, "last"], [60, 20, "last"], [80, 40, "last"], [60, 40, "first"], [60, 20, "first"]].map(([l, w, stop], k) => ({ id: `i${k}`, l, w, h: 48, stop }));
  assert.deepEqual(whys(pack({ truck, items: load, stops: ["first", "last"] })), { i3: "room", i4: "room" });
  // Alike in size and weight: whoever is delivered first is short.
  const items = pallets(20, { weight: 400 }).map((it, k) => ({ ...it, stop: ["a", "b", "c"][k % 3] })),
    stopOf = new Map(items.map(it => [it.id, it.stop]));
  for (const stops of [["a", "b", "c"], ["c", "a", "b"]])
    assert.deepEqual(pack({ truck: box26, items, stops }).left.map(x => stopOf.get(x.id)), Array(6).fill(stops[0]));
});

test("packer: totals, trucks needed, typed sizes, and an empty or one-item list", () => {
  const none = { placed: [], left: [], totals: { floorPct: 0, spacePct: 0, lbs: 0, noWeight: 0, balance: null } };
  assert.deepEqual(pack({ truck: box26, items: [] }), none);
  const one = pack({ truck: { ...box26, l: 96, w: 80, doorW: 80, h: 96 }, items: pallets(1, { weight: 100 }) });
  assert.deepEqual(one.placed, [{ id: "p0", x: 0, y: 0, z: 0, l: 40, w: 48, h: 48, turned: true, on: null }]);
  assert.deepEqual(one.totals, { floorPct: 25, spacePct: 12.5, lbs: 100, noWeight: 0, balance: 20 / 96 });
  assert.equal(pack({ truck: box26, items: pallets(3) }).totals.noWeight, 3);

  assert.equal(trucksNeeded({ truck: box26, items: [] }), 0);
  assert.equal(trucksNeeded({ truck: box26, items: pallets(14) }), 1);
  assert.equal(trucksNeeded({ truck: box26, items: [...pallets(29), { id: "tall", l: 40, w: 40, h: 90 }] }), 3);
  assert.equal(trucksNeeded({ truck: box26, items: pallets(4, { weight: 6000 }) }), 4);

  assert.ok(Object.values(TRUCKS).every(goodTruck));
  for (const bad of [null, {}, { ...box26, l: 0 }, { ...box26, w: 97.5 }, { ...box26, doorH: 100 }, { ...box26, doorW: 98 }, { ...box26, maxLbs: "10000" }])
    assert.equal(goodTruck(bad), false);
});
