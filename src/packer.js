// The truck packer (TP:1): where each item goes in a truck, a trailer or a van. The rules and the exact shape
// handed back are in docs/specs/truck-packer.md. No Firebase, no page and no 3D here, so it is unit-tested
// (tests/packer.test.js). Whole inches and pounds. x runs from the front wall to the doors, y from the left wall
// (facing the front wall), z up from the floor.
//
// How it works: the floor, and the top of every item marked OK to stack on, is a **deck**. A deck is filled from the
// front wall toward the doors by always filling the gap nearest the front wall. An item only ever goes in front of
// what is already there, so its way in from the doors is clear, and unloading in the opposite order is too. A few ways
// of choosing the next item are tried (`WAYS`) and the best plan is kept. When that plan puts too much on an axle, the
// whole load is slid toward the doors, or another of the plans is taken (`balanced`, WD:4). In a van, when a person asks
// for it, one or two items go in by the side door, in front of the wheel wells, and the rest is packed behind them
// (`withSide`, SV:4).
import { AXLES, overAtEnds } from "./axles.js";

export const TRUCKS = {
  box26: { id: "box26", name: "26 ft box truck", l: 311, w: 97, h: 99, doorW: 93, doorH: 82, maxLbs: 9700 },
  trailer53: { id: "trailer53", name: "53 ft trailer", l: 630, w: 98, h: 108, doorW: 98, doorH: 105, maxLbs: 42000 },
  // The vans (SV:1, docs/specs/van.md). between: inches between the wheel wells. A truck without it has none.
  sprinter2500: {
    id: "sprinter2500",
    name: "Sprinter 2500",
    l: 174,
    w: 70,
    h: 79,
    doorW: 61,
    doorH: 73,
    maxLbs: 3650,
    between: 53,
  },
  sprinter3500: {
    id: "sprinter3500",
    name: "Sprinter 3500",
    l: 174,
    w: 70,
    h: 79,
    doorW: 61,
    doorH: 73,
    maxLbs: 4090,
    between: 39,
  },
};

// Typed sizes: whole numbers a road truck could have, and a door no bigger than the inside.
export const LIMITS = {
  l: [60, 720],
  w: [36, 120],
  h: [36, 132],
  doorW: [24, 120],
  doorH: [24, 132],
  maxLbs: [1, 100000],
};
export const goodTruck = t =>
  !!t &&
  Object.entries(LIMITS).every(([k, [min, max]]) => Number.isInteger(t[k]) && t[k] >= min && t[k] <= max) &&
  t.doorW <= t.w &&
  t.doorH <= t.h;

const lbsOf = it => (it.weight > 0 ? it.weight : 0); // 0: no weight entered
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ---------- Wheel wells (SV:1): the boxes over a van's rear wheels, in the way on the floor ----------
export const WELL_L = 36;
const WELL_H = 12;
// The left one, then the right one, centred on the rear axle: [{ x, y, l, w, h }], or [] for a truck with none. An odd
// inch goes to the right one, so the room between them is exact.
export function wellsOf(t) {
  if (t.between === undefined) return [];
  const x = (t.axles || AXLES[t.id]).rear - WELL_L / 2,
    left = Math.floor((t.w - t.between) / 2),
    right = left + t.between;
  return [
    { x, y: 0, l: WELL_L, w: left, h: WELL_H },
    { x, y: right, l: WELL_L, w: t.w - right, h: WELL_H },
  ];
}
// A van's side door: { x, l, h } on its right wall, behind the partition. Used only with `sideDoor` on (SV:4).
// Smaller in a van with less room than the usual ones, and never higher than its rear doors: nobody typed its height, so
// what is too tall for the rear doors isn't taken to fit here. null: not a van.
export function sideDoorOf(t) {
  const [well] = wellsOf(t);
  return well ? { x: 6, l: Math.min(51, well.x - 6), h: Math.min(72, t.doorH) } : null;
}
// Why an item can't stand on the floor at p ({ x, y, l, w }), or null. "pass": it is wider than the room between the
// wells and not wholly behind them, and it couldn't be rolled past; "well": it would be on one.
export function wellWhy(wells, p) {
  if (!wells.length) return null;
  const [left, right] = wells;
  if (p.w > right.y - left.w && p.x < left.x + left.l) return "pass";
  return wells.some(q => over(p, q)) ? "well" : null;
}
// Whether p, in front of a wheel well, can be rolled there between the wells, past what stands between them already.
// before: what is loaded, any of it.
function rollsPast(wells, before, p) {
  const [left, right] = wells,
    from = left.w,
    to = right.y - p.w;
  if (p.x >= left.x || (p.y >= from && p.y <= to)) return true; // straight in, like in any truck
  const there = before.filter(q => q.on === null && q.x + q.l > left.x);
  return [from, ...there.map(q => q.y + q.w)].some(
    y => y >= from && y <= to && !there.some(q => q.y < y + p.w && y < q.y + q.w),
  );
}

// ---------- The side door (SV:4): only with `sideDoor` on, as it takes a forklift on that side ----------
const SIDE_MOST = 2; // items on the floor that go in by it
// Whether an item can go in by the side door and stand on the floor at p: turned as it stands, in front of the wells.
const bySide = (door, wells, p) => !!door && p.l <= door.l && p.h <= door.h && p.x + p.l <= wells[0].x;
// Whether it couldn't have come to p by the rear doors.
const needsSide = (t, wells, p) => p.w > t.doorW || p.h > t.doorH || wellWhy(wells, p) === "pass";
// What of `others` is in the way between the side door and p: in through the door, along the van, then across it. Of
// going along it at its own place across or right inside the door, the way with the fewest.
function inSideWay(t, door, p, others) {
  const x = Math.min(Math.max(p.x, door.x), door.x + door.l - p.l),
    along = y => {
      const way = [
        { x, y, l: p.l, w: t.w - y },
        { x: Math.min(x, p.x), y, l: Math.abs(x - p.x) + p.l, w: p.w },
        { x: p.x, y: Math.min(y, p.y), l: p.l, w: Math.abs(y - p.y) + p.w },
      ];
      return others.filter(q => way.some(r => over(q, r)));
    },
    [own, inside] = [along(p.y), along(t.w - p.w)];
  return inside.length < own.length ? inside : own;
}
// The order in which `side` (some of the places on the floor) can go in by the side door once everything else is in: the
// later stop first, where that works. null: they can't.
function sideOrder(t, door, floor, side, last) {
  if (side.length > SIDE_MOST) return null;
  const rest = floor.filter(p => !side.includes(p)),
    first = [...side].sort((p, q) => last(q.id) - last(p.id) || q.x - p.x || p.y - q.y);
  return (
    [first, [...first].reverse()].find(order =>
      order.every((p, k) => !inSideWay(t, door, p, [...rest, ...order.slice(0, k)]).length),
    ) || null
  );
}
// The order for what only the side door can take to its place; with another item that would else shut it in, if need be.
function mustSide(t, wells, floor, last) {
  const door = sideDoorOf(t),
    must = floor.filter(p => needsSide(t, wells, p)),
    order = sideOrder(t, door, floor, must, last);
  if (order || must.length >= SIDE_MOST) return order;
  for (const p of floor) {
    const both = !must.includes(p) && bySide(door, wells, p) && sideOrder(t, door, floor, [...must, p], last);
    if (both) return both;
  }
  return null;
}
// Which of the places on the floor go in by the side door, in that order: what can't come in by the rear doors, and what
// an item of a later stop would shut in there. The rest goes by the rear doors. Worked out from the places alone, so a
// plan held or saved needs nothing more. null: some can't get in at all.
// last(id): the item's stop, 0 for the first; Infinity for one that stays on.
function throughSide(t, wells, floor, last) {
  const door = sideDoorOf(t),
    across = [...floor].sort((a, b) => a.x - b.x || a.y - b.y);
  let order = mustSide(t, wells, across, last);
  if (!order) return null;
  for (const p of across) {
    if (order.includes(p) || !bySide(door, wells, p)) continue;
    const later = floor.filter(q => last(q.id) > last(p.id));
    if (!later.some(q => inRearWay(p, q)) && rollsPast(wells, later, p)) continue;
    if (inSideWay(t, door, p, later).length) continue; // no better there
    order = sideOrder(t, door, floor, [...order, p], last) || order;
  }
  return order;
}
const lastOf = (items, stops) => {
  const at = new Map(items.map(it => [it.id, stops.indexOf(it.stop)]));
  return id => (at.get(id) < 0 ? Infinity : at.get(id));
};

// The ways an item can stand in this truck: `along` it and `across` it. It keeps the way round it came through the
// door: one too wide for the door that way couldn't be turned to it inside either.
const waysRound = (it, t) =>
  [
    { along: it.l, across: it.w, turned: false },
    { along: it.w, across: it.l, turned: true },
  ].filter((o, k) => (!k || it.l !== it.w) && o.across <= t.doorW && o.across <= t.w && o.along <= t.l);

// The same through a van's side door, standing against the partition.
function sideWays(it, t) {
  const door = sideDoorOf(t),
    wells = wellsOf(t);
  return [
    { along: it.l, across: it.w, turned: false },
    { along: it.w, across: it.l, turned: true },
  ].filter((o, k) => (!k || it.l !== it.w) && o.across <= t.w && bySide(door, wells, { x: 0, l: o.along, h: it.h }));
}

// Why no truck of this kind can take the item, or null: no size, too big for the inside, for the door, to go past the
// wheel wells ("between": nor is there room for it behind them), or too heavy by itself. sideDoor: as in packTruck.
export function neverFits(it, t, sideDoor = false) {
  const inside = (l, w) => l <= t.l && w <= t.w && it.h <= t.h;
  if (!(it.l > 0 && it.w > 0 && it.h > 0)) return "size"; // a size missing
  if (!inside(it.l, it.w) && !inside(it.w, it.l)) return "size";
  const ways = waysRound(it, t),
    wells = wellsOf(t);
  if (sideDoor && sideWays(it, t).length) return lbsOf(it) > t.maxLbs ? "weight" : null;
  if (it.h > t.doorH || !ways.length) return "door";
  if (wells.length && !ways.some(o => o.across <= t.between || wells[0].x + wells[0].l + o.along <= t.l))
    return "between";
  return lbsOf(it) > t.maxLbs ? "weight" : null;
}

// ---------- A deck's edge: how far toward the doors it is filled, as strips across it [{ y, w, x }], left to right ----------
// The strip from y, w wide, is now filled as far as x.
function fillTo(edge, y, w, x) {
  const out = [];
  let added = false;
  const add = s => {
    const last = out[out.length - 1];
    if (last && last.x === s.x) last.w += s.w;
    else out.push({ ...s });
  };
  for (const s of edge) {
    const end = s.y + s.w;
    if (s.y < y) add({ y: s.y, w: Math.min(end, y) - s.y, x: s.x });
    if (!added && end > y) {
      add({ y, w, x });
      added = true;
    }
    if (end > y + w) add({ y: Math.max(s.y, y + w), w: end - Math.max(s.y, y + w), x: s.x });
  }
  return out;
}
const farthest = (edge, y, w) => Math.max(...edge.filter(s => s.y < y + w && s.y + s.w > y).map(s => s.x));

// The way in to a deck is clear when nothing stands between it and the doors, on its own item's deck and those below.
function clearWay(deck) {
  for (let d = deck; d.under; d = d.under)
    if (farthest(d.under.edge, d.base.y, d.base.w) > d.base.x + d.base.l) return false;
  return true;
}

// What may still go on a deck, in pounds: everything on an item, all the way up, together weighs no more than it does.
function spareLbs(deck) {
  let spare = Infinity;
  for (let d = deck; d.base; d = d.under) spare = Math.min(spare, d.base.lbs - d.lbsOn);
  return spare;
}

const volume = placed => placed.reduce((n, p) => n + p.l * p.w * p.h, 0);

// ---------- One plan ----------
// Which item goes in a gap: the one with the biggest first number, then the second.
const PICKS = [
  (along, across) => [across, along],
  (along, across) => [along * across, across],
  (along, across) => [along, across],
  (along, across, h) => [along * across * h, across],
  (along, across, h, lbs) => [-lbs, along * across * h], // lightest first: one heavy item may not cost many others
];
// On top of another item, what counts before that: nothing; one not marked OK to stack on (the marked ones are kept for
// the floor); or one that leaves half of what may still go there (`spare`, pounds) for more.
const TOPS = [null, (it, spare, marked) => (marked ? 0 : 1), (it, spare) => (it.lbs * 2 <= spare ? 1 : 0)];
const WAYS = TOPS.flatMap(first => PICKS.map(pick => ({ pick, first })));

// groups: the items by stop, the last stop first, each in the order ties are settled. from: where on the floor to start,
// and on: the pounds in the truck already (what goes in by the side door).
function onePlan(t, groups, marked, { pick, first }, { from = 0, on = 0 } = {}) {
  const wells = wellsOf(t),
    placed = [],
    decks = [{ x: 0, y: 0, z: 0, l: t.l, w: t.w, edge: [{ y: 0, w: t.w, x: from }], base: null, under: null }];
  let lbs = on;

  // Where across a gap an item goes: against its `right` side or its left one, so that what is left of the gap is in one
  // piece; on the floor of a van, else against a wheel well, and only where it can stand and be rolled to. undefined:
  // nowhere.
  const acrossGap = (deck, gap, o, right) => {
    const from = gap.y,
      to = gap.y + gap.w - o.across,
      sides = right ? [to, from] : [from, to];
    if (deck.base || !wells.length) return sides[0];
    return [...sides, wells[0].w, wells[1].y - o.across].find(y => {
      const p = { x: gap.x, y, l: o.along, w: o.across };
      return y >= from && y <= to && !wellWhy(wells, p) && rollsPast(wells, placed, p);
    });
  };
  // The best item for a gap on this deck and where across it goes (y), or null.
  const choose = (deck, gap, items, right) => {
    const spare = spareLbs(deck);
    let best = null;
    for (const it of items) {
      if (it.h > t.h - deck.z || lbs + it.lbs > t.maxLbs) continue;
      if (deck.base && !(it.lbs && it.lbs <= spare)) continue;
      for (const o of it.ways) {
        if (o.across > gap.w || gap.x + o.along > deck.x + deck.l) continue;
        const [a, b] = pick(o.along, o.across, it.h, it.lbs),
          c = deck.base && first ? first(it, spare, marked.has(it.id)) : 0;
        if (best && (c - best.c || a - best.a || b - best.b) <= 0) continue;
        const y = acrossGap(deck, gap, o, right);
        if (y !== undefined) best = { it, o, a, b, c, y };
      }
    }
    return best;
  };

  // Fills a deck with what it can take of `items` (taken out of the list as they go in).
  const fill = (deck, items) => {
    // The working edge: a gap nothing fits is given up for these items, but stays free for the next stop's.
    let edge = deck.edge;
    while (items.length) {
      const at = edge.reduce((m, s, k) => (s.x < edge[m].x ? k : m), 0),
        gap = edge[at];
      if (gap.x >= deck.x + deck.l) return;
      const left = at ? edge[at - 1].x : Infinity,
        right = at < edge.length - 1 ? edge[at + 1].x : Infinity,
        // Against whichever side of the gap reaches farther.
        best = choose(deck, gap, items, right > left);
      if (!best) {
        // Behind the wheel wells there may be room again.
        const past = deck.base ? [] : wells.map(q => q.x + q.l).filter(x => x > gap.x);
        edge = fillTo(edge, gap.y, gap.w, Math.min(left, right, deck.x + deck.l, ...past));
        continue;
      }
      const { it, o, y } = best,
        p = { id: it.id, x: gap.x, y, z: deck.z, l: o.along, w: o.across, h: it.h, turned: o.turned };
      placed.push({ ...p, on: deck.base ? deck.base.id : null, lbs: it.lbs });
      lbs += it.lbs;
      for (let d = deck; d.base; d = d.under) d.lbsOn += it.lbs;
      items.splice(items.indexOf(it), 1);
      deck.edge = fillTo(deck.edge, y, o.across, gap.x + o.along);
      edge = fillTo(edge, y, o.across, gap.x + o.along);
      if (marked.has(it.id)) {
        const top = { x: p.x, y, z: p.z + p.h, l: p.l, w: p.w, base: { ...p, lbs: it.lbs }, under: deck, lbsOn: 0 };
        top.edge = [{ y, w: p.w, x: p.x }];
        decks.push(top);
        fill(top, items); // now, while nothing is in the way
      }
    }
  };

  const byStop = []; // for each stop, the last first: the volume of what is on, then how many items
  for (const group of groups) {
    const items = [...group],
      before = placed.length;
    // First what an earlier-loaded stop left free on top, highest decks first; then the floor.
    for (const deck of [...decks].reverse()) if (clearWay(deck)) fill(deck, items);
    byStop.push(volume(placed.slice(before)), placed.length - before);
  }
  const used = volume(placed),
    end = Math.max(0, ...placed.map(p => p.x + p.l));
  return { placed, lbs, used, end, byStop, score: [...byStop, -end] };
}

// More of the last stop in by volume, then more of its items, then the same for the stop before it, and so on: what is
// left behind is the first stop's (rule 5). Then less of the truck's length.
function better(a, b) {
  const k = a.score.findIndex((n, i) => n !== b.score[i]);
  return k >= 0 && a.score[k] > b.score[k];
}

// ---------- Balance (WD:4, docs/specs/truck-weight.md) ----------
// The fewest inches to slide the whole load toward the doors so that no axle is over its limit on any leg, or is over by
// the least. Everything moves together, so what is on what, the order and the way out stay as they are.
// In a van nothing slides onto a wheel well: then the nearest inches either way that are free, whichever is over by less.
// load: { truck, items, stops }. Returns { slide, over: pounds, 0 when no axle is over }.
function slideFor(load, { placed, end }) {
  const at = overAtEnds({ ...load, placed }),
    // Every inch takes weight off the front end and puts it on the rear one: this turns true once and stays so.
    enough = s => {
      const { front, rear } = at(s);
      return front <= Math.max(0, rear);
    },
    over = s => Math.max(0, ...Object.values(at(s)));
  if (enough(0)) return { slide: 0, over: over(0) }; // most loads; only the rear end can be over
  let low = 0,
    high = load.truck.l - end; // the first inch that is enough is after low and, if there is one, not after high
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (enough(mid)) high = mid;
    else low = mid;
  }
  // There the rear end may be over instead: then an inch less may be over by less.
  const room = load.truck.l - end;
  while (low && !clearOfWells(load.truck, placed, low)) low--;
  while (high <= room && !clearOfWells(load.truck, placed, high)) high++;
  return high <= room && over(high) < over(low) ? { slide: high, over: over(high) } : { slide: low, over: over(low) };
}

// Whether a whole load, in loading order, can stand `slide` inches nearer the doors as far as the wheel wells, and the way
// in by the side door, go.
export function clearOfWells(truck, placed, slide) {
  const wells = wellsOf(truck);
  if (!wells.length) return true;
  const moved = placed.filter(p => p.on === null).map(p => ({ ...p, x: p.x + slide })),
    door = sideDoorOf(truck);
  return moved.every((p, k) => {
    const before = moved.slice(0, k);
    if (p.via) return bySide(door, wells, p) && !inSideWay(truck, door, p, before).length;
    return !wellWhy(wells, p) && rollsPast(wells, before, p);
  });
}

// The best plan, slid when an axle is over. When sliding isn't enough, another one that leaves no more behind (rule 5):
// balance never costs a customer an item.
function balanced(load, plans) {
  const best = plans.reduce((a, b) => (better(b, a) ? b : a)),
    slid = plan => ({ plan, ...slideFor(load, plan) });
  let pick = slid(best);
  if (pick.over)
    for (const p of plans) {
      if (p === best || !p.byStop.every((n, k) => n === best.byStop[k])) continue;
      const other = slid(p);
      if (other.over < pick.over || (other.over === pick.over && better(p, pick.plan))) pick = other;
    }
  const { plan, slide } = pick;
  return slide ? { ...plan, placed: plan.placed.map(p => ({ ...p, x: p.x + slide })) } : plan;
}

// items: [{ id, l, w, h, weight?, stop? }]; stops: stop ids, first delivery first; stackOn: ids of the items marked OK
// to stack on. An item whose stop isn't in `stops` is loaded first, against the front wall, where it is in nobody's way.
// sideDoor: a van's side door may be used too (SV:4). What goes in by it has `via: "side"`, and is loaded last.
// tries: how many ways to fill the front of the van are looked at with it.
export function packTruck({ truck, items, stops = [], stackOn = [], sideDoor = false, tries = ROWS_MOST }) {
  const marked = new Set(stackOn),
    left = [],
    fits = [];
  sideDoor = sideDoor && !!sideDoorOf(truck);
  for (const it of items) {
    const why = neverFits(it, truck, sideDoor);
    if (why) left.push({ id: it.id, why });
    else fits.push({ id: it.id, h: it.h, lbs: lbsOf(it), stop: stops.indexOf(it.stop), ways: waysRound(it, truck) });
  }
  // Ties go to what can carry others, then the heavier, then the taller; the id last, so the order handed over never matters.
  fits.sort((a, b) => marked.has(b.id) - marked.has(a.id) || b.lbs - a.lbs || b.h - a.h || byId(a, b));
  const groups = [-1, ...stops.map((_, k) => stops.length - 1 - k)].map(s => fits.filter(it => it.stop === s));

  const ways = WAYS.filter(way => marked.size || !way.first),
    load = { truck, items, stops },
    rear = balanced(
      load,
      ways.map(way => onePlan(truck, groups, marked, way)),
    ),
    plan = sideDoor ? withSide(load, groups, marked, ways, rear, tries) : rear;

  const inTruck = new Set(plan.placed.map(p => p.id));
  for (const it of fits)
    if (!inTruck.has(it.id)) left.push({ id: it.id, why: plan.lbs + it.lbs > truck.maxLbs ? "weight" : "room" });
  return {
    placed: plan.placed.map(({ lbs, ...p }) => p),
    left: left.sort(byId),
    totals: totals(truck, plan),
  };
}

// Not every pair is tried: a long list would take seconds. Trying them all did better for 2 of 30 loads of 20 to 40
// items, and for none of 150 smaller ones.
const CAN_MOST = 80, // items, by the way round they stand
  ROWS_MOST = 150, // ones or pairs of them
  ROWS_COUNT = 12, // only to count the vans a list needs, as each of them is packed
  ROWS_ITEMS = 6000; // and fewer when there are many items to pack behind them
// The best plan with one or two items in by the side door, one behind the other, and the rest behind them by the rear
// doors; or `rear`, the plan without it, when none is better. As between two plans without it: more of the last stop
// first (rule 5), and never more over on an axle than `rear`, unless that would leave the van empty.
function withSide(load, groups, marked, ways, rear, tries) {
  const { truck, items, stops } = load,
    door = sideDoorOf(truck),
    wells = wellsOf(truck),
    last = lastOf(items, stops),
    item = new Map(items.map(it => [it.id, it])),
    sizeOf = ({ id }) => volume([item.get(id)]),
    overOf = p => slideFor(load, { ...p, end: truck.l }).over; // where it stands
  // Of items alike two are enough, each way round it can stand.
  const alike = new Map(),
    stopAt = new Map(groups.flatMap((g, k) => g.map(it => [it.id, k]))),
    all = groups
      .flatMap(g => [...g].sort((a, b) => sizeOf(b) - sizeOf(a)))
      .flatMap(({ id, h, lbs }) => {
        const it = item.get(id),
          key = [it.l, it.w, h, lbs, last(id)].join();
        alike.set(key, (alike.get(key) || 0) + 1);
        if (alike.get(key) > SIDE_MOST) return [];
        return sideWays(it, truck).map(o => ({ id, h, lbs, l: o.along, w: o.across, turned: o.turned }));
      }),
    can = all.slice(0, CAN_MOST);
  const at = (o, x, y) => ({ ...o, x, y, z: 0, on: null }),
    rows = [];
  for (const a of can) {
    if (a.lbs > truck.maxLbs) continue;
    const one = at(a, 0, 0);
    rows.push([one]);
    // The one behind stands far enough back for the first to come out by the door before it.
    const x = door.x + a.l;
    for (const b of can)
      if (b.id !== a.id && last(b.id) >= last(a.id) && x + b.l <= wells[0].x && a.lbs + b.lbs <= truck.maxLbs)
        rows.push([one, at(b, x, truck.w - b.w)]);
  }

  // The likeliest first: those that take the most of the last stop, then of the one before it.
  const ranked = rows.map(row => ({
    row,
    score: groups.map((_, k) => volume(row.filter(p => stopAt.get(p.id) === k))),
  }));
  ranked.sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));

  // Of two alike, the one that is loaded with the last stop first, at both doors taken together.
  const breaks = placed => placed.filter((p, k) => k && last(p.id) > last(placed[k - 1].id)).length;
  let best = { ...rear, over: rear.placed.length ? overOf(rear) : Infinity, breaks: 0 };
  for (const { row } of ranked.slice(0, Math.min(tries, Math.ceil(ROWS_ITEMS / items.length)))) {
    const ids = new Set(row.map(p => p.id)),
      // What only the side door takes isn't for the rear doors.
      rest = groups.map(g => g.filter(it => !ids.has(it.id) && !neverFits(item.get(it.id), truck))),
      from = Math.max(door.x + row[0].l, ...row.map(p => p.x + p.l)), // the same room for one by itself
      on = row.reduce((n, p) => n + p.lbs, 0);
    for (const way of ways) {
      const back = onePlan(truck, rest, marked, way, { from, on }),
        both = [...row, ...back.placed],
        byStop = groups.flatMap(g => {
          const here = new Set(g.map(it => it.id)),
            its = both.filter(p => here.has(p.id));
          return [volume(its), its.length];
        }),
        end = Math.max(from, back.end),
        plan = { placed: both, lbs: back.lbs, used: volume(both), end, byStop, score: [...byStop, -end] },
        more = byStop.findIndex((n, k) => n !== best.byStop[k]);
      if (more < 0 ? !best.over && !best.breaks : byStop[more] < best.byStop[more]) continue;
      plan.placed = inOrder(truck, wells, groups, both, last);
      plan.breaks = breaks(plan.placed);
      const { slide, over: lbsOver } = slideFor(load, plan);
      if (lbsOver > best.over || (more < 0 && lbsOver === best.over && plan.breaks >= best.breaks)) continue;
      if (slide)
        plan.placed = inOrder(
          truck,
          wells,
          groups,
          both.map(p => ({ ...p, x: p.x + slide })),
          last,
        );
      best = { ...plan, over: lbsOver };
    }
  }
  return best;
}
// These places in the order to load them: by the rear doors, the last stop first, then by the side door.
function inOrder(t, wells, groups, placed, last) {
  const side = throughSide(
      t,
      wells,
      placed.filter(p => p.on === null),
      last,
    ),
    rest = placed.filter(p => !side.includes(p));
  return [
    ...groups.flatMap(g => {
      const here = new Set(g.map(it => it.id));
      return rest.filter(p => here.has(p.id));
    }),
    ...side.map(p => ({ ...p, via: "side" })),
  ];
}

// floorPct and spacePct: 0 to 100, not rounded here.
function totals(t, { placed, lbs, used }) {
  const floor = placed.reduce((n, p) => n + (p.on === null ? p.l * p.w : 0), 0),
    turn = placed.reduce((n, p) => n + p.lbs * (p.x + p.l / 2), 0);
  return {
    floorPct: (100 * floor) / (t.l * t.w),
    spacePct: (100 * used) / (t.l * t.w * t.h),
    lbs,
    noWeight: placed.filter(p => !p.lbs).length,
    balance: lbs ? turn / lbs / t.l : null,
  };
}

// ---------- Places held as they are (TP:7) ----------
// Checks a whole set of places: the ones a person moved items to, a saved plan's, or packTruck's own.
// places: [{ id, x, y, l, w, turned, on }], in loading order, as packTruck hands them back; l and w are the size the item
// had then. An item takes the room of the size it has now, and one whose size changed is looked at after the others, so
// it is the one that gives way. Of two that can't both stay, the one later in `places` comes off.
// sideDoor: as in packTruck. An item in front of the wheel wells may then have come in by it, and says so (`via`).
// Returns { placed: the ones that hold, with z, l, w and h, in the order to load them,
//   bad: [{ id, why, other }]: "size" | "door" | "between" | "weight" as in packTruck, or
//     "turn": that way round it doesn't go through the door · "well" | "pass" as in wellWhy · "out": outside the truck ·
//     "off": over the edge of `other`, the item under it · "tall": higher than the inside · "overlap": where `other` is · "mark": `other` isn't OK to stack
//     on · "side": only the side door could take it there, and it can't · "inway": it would shut `other` in, which goes by
//     the side door · "noweight": `other` has no weight · "heavy": too much on `other` · "under": what it was on isn't there,
//   behind: [{ id, by }]: only a warning: the items (`by`) of later stops in the way of this one,
//   totals: as packTruck's }.
export function checkPlaces({ truck, items, places, stops = [], stackOn = [], sideDoor = false }) {
  const item = new Map(items.map(it => [it.id, it])),
    at = new Map(places.filter(p => item.has(p.id)).map(p => [p.id, p])),
    marked = new Set(stackOn),
    done = new Map(), // id → the place it holds
    bad = new Map(),
    onDeck = new Map(), // what is on the floor (null) or on an item: its id → the places there
    lbsOn = new Map(), // id → the pounds on it, all the way up
    wells = wellsOf(truck),
    door = sideDoor ? sideDoorOf(truck) : null,
    last = lastOf(items, stops);
  let lbs = 0;
  const resized = ({ id, l, w, turned }) => {
    const it = item.get(id);
    return l !== (turned ? it.w : it.l) || w !== (turned ? it.l : it.w);
  };
  // An item goes after what it stands on, so a stack waits for its changed item. steps: a ring of items can't loop here.
  const waits = (p, steps = 0) => !!p && steps <= at.size && (resized(p) || waits(at.get(p.on), steps + 1));
  const problem = p => {
    const it = item.get(p.id),
      never = neverFits(it, truck, !!door),
      base = p.on === null ? null : done.get(p.on);
    if (never) return { why: never };
    if (base === undefined) return { why: "under", other: p.on };
    const side = !base && bySide(door, wells, p);
    if (p.w > truck.doorW && !side) return { why: "turn" };
    const deck = base || { x: 0, y: 0, l: truck.l, w: truck.w };
    if (p.x < deck.x || p.y < deck.y || p.x + p.l > deck.x + deck.l || p.y + p.w > deck.y + deck.w)
      return base ? { why: "off", other: p.on } : { why: "out" };
    const well = base ? null : wellWhy(wells, p);
    if (well && !(well === "pass" && side)) return { why: well };
    if (base) {
      if (!lbsOf(it)) return { why: "noweight", other: p.id };
      if (!base.lbs) return { why: "noweight", other: p.on };
      if (!marked.has(p.on)) return { why: "mark", other: p.on };
      for (let b = base; b; b = done.get(b.on))
        if ((lbsOn.get(b.id) || 0) + p.lbs > b.lbs) return { why: "heavy", other: b.id };
    }
    if (p.z + p.h > truck.h) return { why: "tall" };
    // Only what stands on the same thing can be in its place: whatever is on top of an item is wholly on it.
    const hit = (onDeck.get(p.on) || []).find(q => over(p, q));
    if (hit) return { why: "overlap", other: hit.id };
    if (door && !base) {
      const floor = [...(onDeck.get(null) || []), p];
      if (!mustSide(truck, wells, floor, last)) {
        const shut =
          !needsSide(truck, wells, p) &&
          floor.find(q => needsSide(truck, wells, q) && inSideWay(truck, door, q, [p]).length);
        return shut ? { why: "inway", other: shut.id } : { why: "side" };
      }
    }
    return lbs + p.lbs > truck.maxLbs ? { why: "weight" } : null;
  };
  const seen = new Set();
  const settle = ({ id, x, y, turned, on = null }) => {
    if (seen.has(id)) return;
    seen.add(id);
    if (at.has(on)) settle(at.get(on));
    const it = item.get(id),
      base = done.get(on),
      z = base ? base.z + base.h : 0,
      p = {
        id,
        x,
        y,
        z,
        l: turned ? it.w : it.l,
        w: turned ? it.l : it.w,
        h: it.h,
        turned: !!turned,
        on,
        lbs: lbsOf(it),
      },
      no = problem(p);
    if (no) return bad.set(id, { id, ...no });
    done.set(id, p);
    onDeck.set(on, [...(onDeck.get(on) || []), p]);
    lbs += p.lbs;
    for (let b = base; b; b = done.get(b.on)) lbsOn.set(b.id, (lbsOn.get(b.id) || 0) + p.lbs);
  };
  const all = [...at.values()];
  for (const p of all) if (!waits(p)) settle(p);
  for (const p of all) settle(p);

  // The order to load them: from the front wall, each with what is on it before the next. Nothing loaded earlier is then
  // nearer the doors in an item's way, since whatever that is starts farther from the front wall.
  // What goes in by the side door comes after all of that, with what is on it.
  const placed = [],
    side = door ? throughSide(truck, wells, onDeck.get(null) || [], last) : [],
    put = (p, via) => {
      placed.push(via ? { ...p, via } : p);
      load(p.id, via);
    },
    load = (on, via) => {
      for (const p of [...(onDeck.get(on) || [])].sort((a, b) => a.x - b.x || a.y - b.y))
        if (!side.includes(p)) put(p, via);
    };
  load(null);
  for (const p of side) put(p, "side");
  return {
    placed: placed.map(({ lbs, ...p }) => p),
    bad: [...bad.values()],
    behind: stops.length > 1 ? behind(truck, placed, new Map(items.map(it => [it.id, stops.indexOf(it.stop)]))) : [],
    totals: totals(truck, { placed, lbs, used: volume(placed) }),
  };
}
const over = (p, q) => p.x < q.x + q.l && q.x < p.x + p.l && p.y < q.y + q.w && q.y < p.y + p.w;
// Whether q is between p and the rear doors.
const inRearWay = (p, q) => q.x >= p.x + p.l && q.y < p.y + p.w && p.y < q.y + q.w;
// Which items have one of a later stop in their way out: between them and the door they go by, or on top of them.
function behind(truck, placed, stopOf) {
  const at = new Map(placed.map(p => [p.id, p])),
    door = sideDoorOf(truck),
    isOn = (q, id) => q.on !== null && (q.on === id || isOn(at.get(q.on), id));
  return placed
    .map(p => {
      const later = placed.filter(q => stopOf.get(q.id) > stopOf.get(p.id) && stopOf.get(p.id) >= 0),
        inWay = p.via
          ? inSideWay(
              truck,
              door,
              p,
              later.filter(q => !isOn(p, q.id)),
            )
          : later.filter(q => inRearWay(p, q));
      return { id: p.id, by: later.filter(q => inWay.includes(q) || isOn(q, p.id)).map(q => q.id) };
    })
    .filter(x => x.by.length);
}

// How many trucks of this kind the items need, each packed with what the one before left. Items no truck can take
// aren't counted.
export function trucksNeeded({ truck, items, stops, stackOn, sideDoor }) {
  let rest = items.filter(it => !neverFits(it, truck, sideDoor)),
    n = 0;
  while (rest.length) {
    const left = new Set(
      packTruck({ truck, items: rest, stops, stackOn, sideDoor, tries: ROWS_COUNT }).left.map(x => x.id),
    );
    rest = rest.filter(it => left.has(it.id));
    n++;
  }
  return n;
}
