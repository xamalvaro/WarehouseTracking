// The truck packer (src/packer.js), against the rules in docs/specs/truck-packer.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRUCKS, checkPlaces, goodTruck, packTruck, trucksNeeded } from "../src/packer.js";
import { dropAt, placeIt, putOn, stepTo, turned } from "../src/moves.js";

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
  // Held as it is, the plan stays as it is: every place passes, and nobody is in an earlier stop's way (TP:7).
  const held = checkPlaces({ ...input, places: plan.placed });
  assert.deepEqual([held.bad, held.behind], [[], []]);
  assert.deepEqual(new Map(held.placed.map(p => [p.id, p])), new Map(plan.placed.map(p => [p.id, p])));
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
