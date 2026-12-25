// The truck packer (src/packer.js), against the rules in docs/specs/truck-packer.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRUCKS, checkPlaces, goodTruck, packTruck, sideDoorOf, trucksNeeded, wellsOf } from "../src/packer.js";
import { AXLES, legWeights } from "../src/axles.js";
import { dropAt, placeIt, putOn, stepTo, turned } from "../src/moves.js";
import { sameStart } from "../src/app/truck/steps.js";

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
    assert.ok(p.via ? sideWay(truck, p, plan.placed.slice(0, k)) : p.w <= truck.doorW && p.h <= truck.doorH, `${p.id} came through the door`);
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
      assert.ok(!p.via || q.via || at.get(q.id) < k, "the side door last");
      if (p.via !== q.via) continue; // each door has its own way out (SV:4)
      assert.ok(p.via || beside || q.x < p.x + p.l, `${q.id}, loaded first, isn't in the way of ${p.id}`);
      assert.ok(stops.indexOf(item.get(q.id).stop) >= stops.indexOf(it.stop) || !stops.includes(item.get(q.id).stop), `${q.id} isn't for an earlier stop than ${p.id}`);
    }
  });
  assert.ok(plan.totals.lbs <= truck.maxLbs, "under the weight limit");
  // Held as it is, the plan stays as it is: every place passes, and nobody is in an earlier stop's way (TP:7).
  const held = checkPlaces({ ...input, places: plan.placed });
  assert.deepEqual([held.bad, held.behind], [[], []]);
  assert.deepEqual(new Map(held.placed.map(p => [p.id, p])), new Map(plan.placed.map(p => [p.id, p])));
  return plan;
}

// Whether an item can be brought from the side door to its place past what is there: every inch it could be moved to is
// tried, not worked out as the packer does it.
function sideWay(truck, p, there) {
  const door = sideDoorOf(truck),
    end = wellsOf(truck)[0].x,
    free = (x, y) => x >= 0 && y >= 0 && x + p.l <= end && y + p.w <= truck.w && !there.some(q => q.on === null && x < q.x + q.l && q.x < x + p.l && y < q.y + q.w && q.y < y + p.w),
    seen = new Set(),
    todo = [];
  const go = (x, y) => { if (free(x, y) && !seen.has(x * 1000 + y)) { seen.add(x * 1000 + y); todo.push([x, y]); } };
  if (p.h <= door.h) for (let x = door.x; x + p.l <= door.x + door.l; x++) go(x, truck.w - p.w);
  while (todo.length) {
    const [x, y] = todo.pop();
    if (x === p.x && y === p.y) return true;
    go(x + 1, y); go(x - 1, y); go(x, y + 1); go(x, y - 1);
  }
  return false;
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
    { id: "heavy", l: 40, w: 40, h: 40, weight: 9701 },
    { id: "unmeasured", l: 40, w: 40, h: null },
    { id: "ok", l: 95, w: 40, h: 82, weight: 6000 },
    { id: "over", l: 40, w: 40, h: 40, weight: 3701 },
    { id: "light", l: 40, w: 40, h: 40, weight: 3700 },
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
    top = Array.from({ length: 14 }, (_, k) => ({ id: `t${k}`, l: 40, w: 36, h: 56, weight: 290 }));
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

// ---------- Balance (WD:4) ----------
const worst = (input, placed) => legWeights({ ...input, placed }).worst,
  slid = (placed, by) => placed.map(p => ({ ...p, x: p.x + by })),
  // The same truck with axles that carry anything: how a load is packed when no axle matters.
  anyLoad = t => ({ ...t, axles: { ...AXLES[t.id], max: { front: 1e6, rear: 1e6, steer: 1e6, drive: 1e6, trailer: 1e6 } } });

test("balance: too much on the front by the wall: the whole load is slid back, by the fewest inches", () => {
  for (const [truck, n, weight] of [[trailer53, 20, 2000], [box26, 8, 1200]]) {
    const input = { truck, items: pallets(n, { weight }) },
      wall = packTruck({ ...input, truck: anyLoad(truck) }).placed,
      plan = pack(input),
      by = plan.placed[0].x;
    assert.ok(worst(input, wall)?.over > 1000 && wall[0].x === 0, "over by the front wall");
    assert.deepEqual(plan.placed, slid(wall, by), "nothing changed but how far back it all is");
    assert.deepEqual([plan.placed.length, worst(input, plan.placed)], [n, null]);
    assert.ok(worst(input, slid(plan.placed, -1)), "an inch less is over");
    assert.deepEqual(packTruck({ ...input, items: [...input.items].reverse() }), plan);
  }
});

test("balance: a load no axle minds is packed as before, to the inch, and a full trailer that can't be helped keeps every item", () => {
  for (const [truck, stackOn] of [[box26, []], [box26, okToStack], [trailer53, okToStack]]) {
    const input = { truck, items: mixed.slice(0, 20).map(it => ({ ...it, weight: 150 })), stops: ["a", "b", "c"], stackOn };
    assert.deepEqual(pack(input), packTruck({ ...input, truck: anyLoad(truck) }));
  }
  const full = { truck: trailer53, items: pallets(30, { weight: 1400 }) },
    plan = pack(full);
  assert.deepEqual([plan.left, worst(full, plan.placed).key], [[], "trailer"]);
});

// A truck 100 in long and 50 wide, with nothing on its axles when empty: the front one at the front wall, the rear one
// `rear` inches from it. A load's middle halfway between them is half on each.
const plain = (max, rear = 100, more = {}) => ({ ...box26, l: 100, w: 50, doorW: 50, ...more, axles: { front: 0, rear, empty: { front: 0, rear: 0 }, max, maxTotal: 1e6 } }),
  thing = (id, l, weight, more = {}) => ({ id, l, w: 48, h: 40, weight, ...more }),
  starts = plan => Object.fromEntries(plan.placed.map(p => [p.id, p.x]));

test("balance: each leg counts, over at both ends is shared, and another way of packing never costs an item", () => {
  // `near` lifts the front from behind the rear axle; once it is delivered `far` alone is 600 on the front, 5 in too far.
  const trip = { truck: plain({ front: 500, rear: 5000 }, 50), items: [thing("far", 40, 1000), thing("near", 40, 1000, { stop: "a" })].map(it => ({ stop: "b", ...it })), stops: ["a", "b"] };
  assert.deepEqual(starts(pack(trip)), { far: 5, near: 45 });
  // 1,000 lbs on limits of 395 and 500: with its middle at 55 in the front is over by 55, an inch farther the rear by 60.
  assert.deepEqual(starts(pack({ truck: plain({ front: 395, rear: 500 }), items: [thing("one", 48, 1000)] })), { one: 31 });
  // No floor left to slide on: the light one goes in first.
  const two = [thing("heavy", 60, 2000), thing("light", 40, 100)];
  assert.deepEqual(starts(pack({ truck: plain({ front: 5000, rear: 5000 }), items: two })), { heavy: 0, light: 60 });
  assert.deepEqual(starts(pack({ truck: plain({ front: 1200, rear: 5000 }), items: two })), { light: 0, heavy: 40 });
  // With a small box in too, light ones first would leave the heavy one behind: it stays, over.
  const three = pack({ truck: plain({ front: 1200, rear: 5000 }, 100, { maxLbs: 2150 }), items: [...two, { id: "box", l: 10, w: 10, h: 10, weight: 60 }] });
  assert.deepEqual([starts(three), whys(three)], [{ heavy: 0, light: 60 }, { box: "weight" }]);
});

// ---------- Places held by hand (TP:7) ----------
// A small truck, 100 long and 80 wide, with two 40 × 40 boxes by the front wall and one on top of the first.
const small = { ...box26, l: 100, w: 80, h: 60, doorW: 60, doorH: 50, maxLbs: 1000 },
  box = (id, more = {}) => ({ id, l: 40, w: 40, h: 30, weight: 100, ...more }),
  spot = (id, x, y, more = {}) => ({ id, x, y, l: 40, w: 40, turned: false, on: null, ...more }),
  load = (o = {}) => ({
    truck: small,
    items: [box("a"), box("b"), box("up", { l: 20, w: 20, h: 20, weight: 50 }), box("long", { l: 60, w: 20 })],
    places: [spot("a", 0, 0), spot("b", 0, 40), spot("up", 10, 10, { l: 20, w: 20, on: "a" })],
    stackOn: ["a"],
    ...o,
  }),
  at = (r, id) => { const p = r.places?.find(q => q.id === id); return p ? [p.x, p.y, p.on] : r?.why; };

test("places: each way one can't stay, once, the rest staying", () => {
  const bad = (o, items = {}) => {
    const L = load(o);
    L.items = L.items.map(it => ({ ...it, ...items[it.id] }));
    return checkPlaces(L).bad.map(b => `${b.id} ${b.why} ${b.other ?? ""}`.trim()).join(", ");
  };
  const move = (id, to) => ({ places: load().places.map(p => (p.id === id ? { ...p, ...to } : p)) });
  assert.equal(bad(), "");
  assert.equal(bad(move("b", { x: 39, y: 30 })), "b overlap a");
  assert.equal(bad(move("b", { x: 61 })), "b out");
  assert.equal(bad(move("up", { x: 25 })), "up off a");
  assert.equal(bad({ stackOn: [] }), "up mark a");
  assert.equal(bad({}, { up: { weight: 0 } }), "up noweight up");
  assert.equal(bad({}, { a: { weight: 0 } }), "up noweight a");
  assert.equal(bad({}, { up: { weight: 101 } }), "up heavy a");
  assert.equal(bad({}, { up: { h: 31 } }), "up tall");
  assert.equal(bad({}, { b: { h: 51 } }), "b door");
  assert.equal(bad({}, { b: { l: 0 } }), "b size");
  assert.equal(bad({ truck: { ...small, maxLbs: 249 } }), "up weight");
  assert.equal(bad({ truck: { ...small, doorW: 39 }, ...move("b", {}) }, { b: { l: 30 } }), "a door, up under a, b turn");
  assert.equal(bad({ items: load().items.filter(it => it.id !== "a") }), "up under a", "a shipped: its place is empty, b stays");
  // The one measured again gives way, not the one after it.
  assert.equal(bad({}, { a: { w: 41 } }), "a overlap b, up under a");
});

test("places: loaded from the front wall, below before on top, nobody shut in, and a later stop in the way is said", () => {
  const items = ["p", "q", "r", "s"].map((id, k) => box(id, { stop: k % 2 ? "first" : "last" })),
    L = { truck: small, items, stops: ["first", "last"], stackOn: ["q"], places: [spot("s", 60, 40), spot("r", 45, 0), spot("p", 0, 40, { on: "q", x: 0 }), spot("q", 0, 40)] },
    c = checkPlaces({ ...L, items: items.map(it => ({ ...it, h: 20 })) });
  assert.deepEqual(c.placed.map(p => p.id), ["q", "p", "r", "s"]);
  assert.deepEqual(c.behind, [{ id: "q", by: ["p"] }], "p, for the last stop, is on top of the first stop's q");
  const side = checkPlaces({ ...L, places: [spot("q", 0, 0), spot("r", 45, 0), spot("s", 0, 40)] });
  assert.deepEqual(side.behind, [{ id: "q", by: ["r"] }], "nearer the doors and across from it; s is beside it");
});

test("moves: dropped near a wall or an item it goes flush, what is on it with it; dropped over another it is refused", () => {
  assert.deepEqual(at(dropAt(load(), "b", 42, 2), "b"), [40, 0, null]);
  assert.deepEqual(at(dropAt(load(), "b", 50, 30), "b"), [50, 30, null], "near nothing: where it was dropped");
  assert.deepEqual(at(dropAt(load(), "a", 58, 3), "a"), [60, 0, null]);
  assert.deepEqual(at(dropAt(load(), "a", 58, 3), "up"), [70, 10, "a"]);
  assert.equal(at(dropAt(load(), "b", 20, 20), "b"), "overlap");
  assert.equal(at(dropAt(load(), "b", 70, 40), "b"), "out");
  assert.deepEqual(at(dropAt(load(), "up", 18, 2), "up"), [20, 0, "a"], "still on top");
  assert.deepEqual(at(dropAt(load(), "up", 60, 30), "up"), [60, 30, null], "off it, on the floor");
});

test("moves: an arrow goes to the next thing it meets, one inch, or past what it is against", () => {
  const L = load({ places: [spot("a", 0, 0), spot("b", 60, 0)], items: [box("a"), box("b"), box("c", { l: 20, w: 20 })] }),
    go = (l, id, way, by) => { const r = stepTo(l, id, way, by); return r && at(r, id); };
  assert.deepEqual(go(L, "a", "doors"), [20, 0, null]);
  assert.deepEqual(go(L, "a", "doors", 1), [1, 0, null]);
  assert.deepEqual(go(L, "a", "right"), [0, 40, null]);
  assert.equal(go(L, "a", "front"), null);
  assert.equal(go({ ...L, places: [spot("a", 20, 0), spot("b", 60, 0)] }, "a", "doors"), null, "no place past it");
  const small3 = { ...L, places: [spot("c", 0, 0, { l: 20, w: 20 }), spot("a", 20, 0)] };
  assert.deepEqual(go(small3, "c", "doors"), [60, 0, null], "past the one it is against");
});

test("moves: a turn against the wall, onto another, and the first free place", () => {
  const long = load({ places: [spot("long", 0, 0, { l: 60, w: 20 }), spot("b", 0, 40)] });
  const t = turned(long, "long");
  assert.equal(at(turned({ ...long, truck: { ...small, doorW: 59 } }, "long"), "long"), "turn");
  assert.deepEqual([at(t, "long"), t.places.find(p => p.id === "long").w], [[40, 0, null], 60]);
  assert.equal(at(putOn(load(), "b", "a"), "b"), "heavy");
  assert.equal(at(putOn(load({ items: load().items.map(it => (it.id === "b" ? { ...it, weight: 40 } : it)) }), "b", "a"), "b"), "full");
  const tall = load({ truck: { ...small, h: 99 } });
  assert.deepEqual(at(putOn({ ...tall, places: tall.places.slice(0, 2) }, "b", "a"), "b"), [0, 0, "a"]);
  assert.equal(at(putOn({ ...tall, places: tall.places.slice(0, 2) }, "a", "b"), "a"), "mark");
  assert.deepEqual(at(putOn({ ...tall, places: tall.places.slice(0, 2) }, "a", "b", true), "a"), [0, 40, "b"]);
  assert.equal(at(putOn(tall, "a", "up"), "a"), "itself");
  // The way it stands before a turned place nearer the front wall, as what is on it can't stay when it turns alone.
  const wide = { truck: { ...small, l: 200, h: 99, maxLbs: 5000 }, stackOn: ["b", "x"], items: [box("b", { l: 96, w: 48, weight: 900 }), box("a", { w: 20 }), box("x", { l: 24 }), box("t", { l: 10, w: 10, h: 10, weight: 9 })],
    places: [spot("b", 0, 0, { l: 96, w: 48 }), spot("a", 0, 0, { w: 20, on: "b" }), spot("x", 100, 0, { l: 24 }), spot("t", 100, 0, { l: 10, w: 10, on: "x" })] };
  assert.deepEqual([at(putOn(wide, "x", "b"), "x"), at(putOn(wide, "x", "b"), "t")], [[40, 0, "b"], [40, 0, "x"]]);
  assert.deepEqual(at(placeIt(load(), "long"), "long"), [40, 0, null]);
  assert.equal(at(placeIt(load({ truck: { ...small, maxLbs: 300 } }), "long"), "long"), "weight");
  assert.equal(at(placeIt(load({ truck: { ...small, l: 59 } }), "long"), "long"), "room");
  // Turned with something on it: that turns too, about the same middle.
  const stack = turned(load({ places: [spot("long", 20, 10, { l: 60, w: 20 }), spot("up", 20, 10, { l: 20, w: 20, on: "long" })], stackOn: ["long"] }), "long");
  assert.deepEqual([at(stack, "long"), at(stack, "up")], [[40, 0, null], [40, 0, "long"]]);
});

// ---------- Vans (SV:1): wheel wells ----------
const { sprinter2500, sprinter3500 } = TRUCKS;
// Nothing on a wheel well, and what stands in front of one was rolled there through what was still free between them.
// Each inch across is looked at, not worked out as the packer does it.
function packVan(input) {
  const plan = pack(input),
    [left, right] = wellsOf(input.truck),
    on = [];
  for (const p of plan.placed.filter(q => q.on === null)) {
    const across = Array.from({ length: p.w }, (_, k) => p.y + k),
      hits = (q, y) => y >= q.y && y < q.y + q.w,
      beside = p.x < left.x + left.l && p.x + p.l > left.x;
    assert.ok(!beside || !across.some(y => hits(left, y) || hits(right, y)), `${p.id} isn't on a wheel well`);
    // Anything else goes straight in, and pack looked at that.
    if (!p.via && p.x < left.x && across.some(y => hits(left, y) || hits(right, y))) {
      const taken = y => hits(left, y) || hits(right, y) || on.some(q => q.x + q.l > left.x && hits(q, y));
      let free = 0,
        most = 0;
      for (let y = 0; y < input.truck.w; y++) most = Math.max(most, (free = taken(y) ? 0 : free + 1));
      assert.ok(most >= p.w, `${p.id}, ${p.w} in wide, had ${most} in to pass the wheel wells`);
    }
    on.push(p);
  }
  return plan;
}
const widths = (...ws) => ws.map((w, k) => ({ id: `w${k}`, l: 60, w, h: 40 }));

test("vans: the wells follow from the room between them, the width and the rear axle", () => {
  assert.deepEqual(wellsOf(sprinter2500), [{ x: 94, y: 0, l: 36, w: 8, h: 12 }, { x: 94, y: 61, l: 36, w: 9, h: 12 }]);
  assert.deepEqual(wellsOf(sprinter3500).map(q => [q.y, q.w]), [[0, 15], [54, 16]]);
  assert.equal(wellsOf({ ...sprinter2500, axles: { ...AXLES.sprinter2500, rear: 120 } })[0].x, 102, "a van's own rear axle");
  assert.deepEqual([wellsOf(box26), wellsOf(trailer53)], [[], []]);
  assert.ok(Object.values(TRUCKS).every(goodTruck));
  // The side door ends before the wells, also in a van with its wheels far forward; a truck has none.
  assert.deepEqual([sideDoorOf(sprinter2500), sideDoorOf({ ...sprinter2500, h: 60, doorH: 60, axles: { rear: 60 } }), sideDoorOf(box26)], [{ x: 6, l: 51, h: 72 }, { x: 6, l: 36, h: 60 }, null]);
});

test("vans: a few hundred made-up loads keep every rule, none on a well or shut out by the wells", () => {
  let stacked = 0,
    front = 0;
  for (let k = 0; k < 300; k++) {
    const items = mixed.slice(k % 260, (k % 260) + 8 + rnd(32)).map(it => (it.weight ? { ...it, weight: 20 + rnd(250) } : it)),
      truck = k % 2 ? sprinter2500 : sprinter3500,
      plan = packVan({ truck, items, stops: k % 3 ? ["a", "b", "c"] : [], stackOn: k % 5 ? okToStack : [] });
    stacked += plan.placed.some(p => p.on !== null);
    front += plan.placed.some(p => p.on === null && p.x < 94);
  }
  assert.ok(stacked > 100 && front > 250, `the loads try something: ${stacked} stacked, ${front} in front of the wells`);
});

test("vans: exactly as wide as the room passes, an inch more doesn't; pallets: 4 in the 2500, 1 in the 3500", () => {
  assert.deepEqual(whys(packVan({ truck: sprinter2500, items: widths(53) })), {});
  assert.deepEqual(whys(packVan({ truck: sprinter2500, items: widths(54) })), { w0: "between" });
  // Short enough to stand behind the wells, it goes there.
  assert.deepEqual(packVan({ truck: sprinter2500, items: [{ id: "a", l: 44, w: 54, h: 40 }] }).placed.map(p => [p.x, p.turned]), [[0, true]]);
  assert.deepEqual(packVan({ truck: sprinter2500, items: [{ id: "a", l: 54, w: 54, h: 40 }] }).placed, []);
  assert.deepEqual([sprinter2500, sprinter3500].map(truck => packVan({ truck, items: pallets(6) }).placed.length), [4, 1]);
  assert.equal(trucksNeeded({ truck: sprinter3500, items: [...pallets(2), ...widths(54)] }), 2, "one no van takes isn't counted");
});

test("vans: the room between, beside and behind the wells is used", () => {
  // End to end they take the whole 174 in; the 54 in wide one can only be the one behind.
  const long = [[80, 53], [50, 53], [44, 54]].map(([l, w], k) => ({ id: `l${k}`, l, w, h: 40 }));
  assert.deepEqual(packVan({ truck: sprinter2500, items: long }).left, []);
});

test("vans: a load slid for balance ends off the wells, on whichever free side is over by less", () => {
  // Its middle has to be 79 in back for the front to carry 300 of its 1,000 lbs: 59 in, onto a well. Free: up to 54, or from 130.
  const start = rear => {
    const axles = { front: 0, rear: 112, empty: { front: 0, rear: 0 }, max: { front: 300, rear }, maxTotal: 1e6 };
    return packVan({ truck: { ...sprinter2500, axles }, items: [{ id: "a", l: 40, w: 40, h: 40, weight: 1000 }] }).placed[0].x;
  };
  assert.deepEqual([start(2000), start(1200)], [130, 54]);
});

test("vans: places by hand: refused on a well or in front of the wells, flush against one, and Place it finds a free one", () => {
  const items = [{ id: "a", l: 30, w: 30, h: 30 }, { id: "wide", l: 40, w: 54, h: 30 }],
    L = (...places) => ({ truck: sprinter2500, items, places }),
    a = (x, y) => ({ id: "a", x, y, l: 30, w: 30, turned: false, on: null }),
    wide = x => ({ id: "wide", x, y: 0, l: 40, w: 54, turned: false, on: null });
  const why = (...places) => checkPlaces(L(...places)).bad.map(b => b.why);
  assert.deepEqual([why(a(94, 8)), why(a(94, 7)), why(a(94, 32)), why(a(65, 0)), why(a(64, 0)), why(a(130, 0))], [[], ["well"], ["well"], ["well"], [], []]);
  assert.deepEqual([why(wide(0)), why(wide(129)), why(wide(130))], [["pass"], ["pass"], []]);
  assert.deepEqual([at(dropAt(L(a(0, 0)), "a", 100, 10), "a"), at(dropAt(L(a(0, 0)), "a", 100, 2), "a")], [[100, 8, null], "well"]);
  assert.deepEqual(at(stepTo(L(a(0, 0)), "a", "doors"), "a"), [64, 0, null]);
  // Too wide for the 3500's 39 in either way round: behind the wells. The small one goes in front of them.
  assert.deepEqual(["wide", "a"].map(id => at(placeIt({ ...L(), truck: sprinter3500 }, id), id)), [[130, 0, null], [0, 0, null]]);
  // Started again part way: not where it would stand on a well.
  const trip = { truck: sprinter2500, items, placed: [a(0, 0)] };
  assert.deepEqual([64, 70].map(x => sameStart([a(x, 0)], trip)[0].x), [64, 0]);
});

test("vans: each new reason has its words, on the page and in Move items", () => {
  // Read as text: these two files need the page.
  const [page, moving] = ["left-out", "moving"].map(f => readFileSync(new URL(`../src/app/truck/${f}.js`, import.meta.url), "utf8"));
  for (const why of ["well", "pass", "side", "inway"]) assert.match(page, new RegExp(`\\["${why}", "Needs a place: `));
  assert.match(page, /why === "between"/);
  for (const why of ["well", "pass", "between", "side", "inway"]) assert.match(moving, new RegExp(`^ +${why}: ["\`]`, "m"));
});

// ---------- The side door (SV:4) ----------
const doors = plan => plan.placed.map(p => [p.id, p.x, p.via]);

test("side door: 3 pallets in the 3500 instead of 1, still 4 in the 2500; the earlier stop by the partition comes out first", () => {
  assert.deepEqual([sprinter3500, sprinter2500].map(truck => packVan({ truck, items: pallets(6), sideDoor: true }).placed.length), [3, 4]);
  const items = pallets(3).map((it, k) => ({ ...it, stop: ["a", "b", "c"][k] }));
  assert.deepEqual(doors(packVan({ truck: sprinter3500, items, stops: ["a", "b", "c"], sideDoor: true })), [["p2", 130, undefined], ["p1", 54, "side"], ["p0", 0, "side"]]);
  // Only as many in front as the front axle takes.
  const front = max => ({ ...sprinter3500, axles: { ...AXLES.sprinter3500, max: { front: max, rear: 7710 } } });
  assert.deepEqual([3150, 3300, 3400].map(max => packVan({ truck: front(max), items: pallets(3, { weight: 600 }), sideDoor: true }).placed.length), [1, 2, 3]);
  // One that would be too much there goes on all the same when the van is else empty: the page says the axle is over.
  assert.equal(trucksNeeded({ truck: sprinter3500, items: [{ id: "a", l: 48, w: 66, h: 40, weight: 3000 }], sideDoor: true }), 1);
  // One that only the side door takes, and one it doesn't take: 52 in long whichever way round.
  const only = [{ id: "a", l: 48, w: 66, h: 40 }, { id: "b", l: 52, w: 66, h: 40 }];
  assert.deepEqual(whys(packVan({ truck: sprinter3500, items: only })), { a: "between", b: "between" });
  assert.deepEqual(whys(packVan({ truck: sprinter3500, items: only, sideDoor: true })), { b: "between" });
  assert.equal(trucksNeeded({ truck: sprinter3500, items: [...only, ...pallets(4)], sideDoor: true }), 2);
});

test("side door: it is no higher than a van's rear doors, so what is too tall for them stays off", () => {
  const low = { ...sprinter2500, h: 67, doorH: 61, axles: AXLES.sprinter2500 };
  assert.deepEqual(whys(packVan({ truck: low, items: pallets(2, { h: 65 }), sideDoor: true })), { p0: "door", p1: "door" });
});

test("side door: a truck with none is packed as before, and so is a van whose every item fits", () => {
  for (const [truck, items] of [[box26, mixed.slice(0, 60)], [trailer53, mixed.slice(0, 60)], [sprinter2500, pallets(4)]]) {
    const load = { truck, items, stops: ["a", "b"], stackOn: okToStack };
    assert.deepEqual(packTruck({ ...load, sideDoor: true }), packTruck(load), truck.name);
  }
});

test("side door: a few hundred made-up loads keep every rule, the stop order at both doors, and no axle is over by more", () => {
  const over = (load, plan) => legWeights({ ...load, placed: plan.placed }).legs.flatMap(leg => leg.axles).reduce((n, a) => Math.max(n, a.lbs - a.max), 0);
  const lowVan = { ...sprinter3500, h: 67, doorH: 61, axles: AXLES.sprinter3500 };
  let used = 0,
    more = 0;
  for (let k = 0; k < 240; k++) {
    const items = mixed.slice(k, k + 4 + rnd(16)).map(it => (it.weight ? { ...it, weight: 20 + rnd(500) } : it)),
      load = { truck: k % 2 ? sprinter2500 : k % 7 ? sprinter3500 : lowVan, items, stops: k % 3 ? ["a", "b", "c"] : [], stackOn: k % 5 ? [] : okToStack },
      rear = packTruck(load),
      plan = packVan({ ...load, sideDoor: true });
    assert.ok(over(load, plan) <= over(load, rear), `load ${k}`);
    used += plan.placed.some(p => p.via);
    more += plan.placed.length > rear.placed.length;
  }
  assert.ok(used > 60 && more > 40, `the loads try something: ${used} use it, ${more} with more items`);
});

test("side door: places by hand hold with it on, each reason once, and Place it finds a place by it", () => {
  const items = [...pallets(3), { id: "s", l: 20, w: 20, h: 20 }].map((it, k) => ({ ...it, stop: k ? "b" : "a" })),
    p = (id, x, y, turned = false) => ({ id, x, y, l: turned ? 40 : 48, w: turned ? 48 : 40, turned, on: null }),
    s = (x, y) => ({ id: "s", x, y, l: 20, w: 20, turned: false, on: null }),
    L = (...places) => ({ truck: sprinter3500, items, places, sideDoor: true }),
    why = (...places) => checkPlaces(L(...places)).bad.map(b => [b.id, b.why, b.other]);
  const both = [p("p1", 54, 22, true), p("p0", 0, 0)];
  assert.deepEqual([why(...both), checkPlaces({ ...L(...both), sideDoor: false }).bad.map(b => b.why)], [[], ["pass", "pass"]]);
  // The one behind stands too near for the first to go in by the door, whichever is first.
  assert.deepEqual(why(p("p1", 50, 22, true), p("p0", 0, 0)), [["p0", "side", undefined]]);
  assert.deepEqual(why(p("p1", 54, 0, true), p("p0", 0, 0), s(48, 48)), [["s", "inway", "p1"]]);
  // Two go in by it at most, also where there is room for a third.
  const wide = [0, 26, 46].map((x, k) => ({ id: `w${k}`, x, y: 0, l: 20, w: 50, turned: false, on: null })),
    threeWide = { ...L(...wide), items: wide.map(q => ({ ...q, h: 40 })) };
  assert.deepEqual(checkPlaces(threeWide).bad.map(b => [b.id, b.why]), [["w2", "side"]]);
  // Not beside a well: it would be by the rear doors.
  assert.deepEqual(why(p("p0", 47, 0)), [["p0", "pass", undefined]]);
  // Its own way out: the later stop behind it, nearer the rear doors, isn't in its way; one in the door's way is.
  const stops = ["a", "b"];
  assert.deepEqual(checkPlaces({ ...L(p("p2", 130, 0, true), ...both), stops }).behind, []);
  assert.deepEqual(checkPlaces({ ...L(p("p1", 0, 0), p("p2", 54, 22, true)), stops: ["b", "a"] }).behind, []);
  assert.deepEqual(checkPlaces({ ...L(s(54, 50), p("p0", 0, 30)), stops }).behind, []);
  assert.deepEqual(checkPlaces({ ...L(p("p1", 0, 0), p("p0", 54, 22, true)), stops: ["b", "a"], stackOn: [] }).behind, []);
  const next = placeIt(L(p("p2", 130, 0, true), p("p0", 0, 0)), "p1");
  assert.deepEqual([next.places?.find(q => q.id === "p1")?.x, next.places?.find(q => q.id === "p1")?.via], [54, "side"]);
  // Started again part way: moved to start where it did, only where the side door still takes them there.
  const placed = checkPlaces(L(p("p0", 0, 0))).placed;
  assert.deepEqual([46, 47].map(x => sameStart([s(x, 0)], { truck: sprinter3500, items, placed })[0].x), [46, 0]);
});
