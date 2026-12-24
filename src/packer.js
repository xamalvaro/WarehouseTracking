// The truck packer (TP:1): where each item goes in a 26 ft box truck or a 53 ft trailer. The rules and the exact shape
// handed back are in docs/specs/truck-packer.md. No Firebase, no page and no 3D here, so it is unit-tested
// (tests/packer.test.js). Whole inches and pounds. x runs from the front wall to the doors, y from the left wall
// (facing the front wall), z up from the floor.
//
// How it works: the floor, and the top of every item marked OK to stack on, is a **deck**. A deck is filled from the
// front wall toward the doors by always filling the gap nearest the front wall. An item only ever goes in front of
// what is already there, so its way in from the doors is clear, and unloading in the opposite order is too. A few ways
// of choosing the next item are tried (`WAYS`) and the best plan is kept.

export const TRUCKS = {
  box26: { id: "box26", name: "26 ft box truck", l: 311, w: 97, h: 99, doorW: 93, doorH: 82, maxLbs: 10000 },
  trailer53: { id: "trailer53", name: "53 ft trailer", l: 630, w: 98, h: 108, doorW: 98, doorH: 105, maxLbs: 42000 },
};

// Typed sizes: whole numbers a road truck could have, and a door no bigger than the inside.
export const LIMITS = { l: [60, 720], w: [36, 120], h: [36, 132], doorW: [24, 120], doorH: [24, 132], maxLbs: [1, 100000] };
export const goodTruck = t =>
  !!t &&
  Object.entries(LIMITS).every(([k, [min, max]]) => Number.isInteger(t[k]) && t[k] >= min && t[k] <= max) &&
  t.doorW <= t.w &&
  t.doorH <= t.h;

const lbsOf = it => (it.weight > 0 ? it.weight : 0); // 0: no weight entered
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// The ways an item can stand in this truck: `along` it and `across` it. It keeps the way round it came through the
// door: one too wide for the door that way couldn't be turned to it inside either.
const waysRound = (it, t) =>
  [
    { along: it.l, across: it.w, turned: false },
    { along: it.w, across: it.l, turned: true },
  ].filter((o, k) => (!k || it.l !== it.w) && o.across <= t.doorW && o.across <= t.w && o.along <= t.l);

// Why no truck of this kind can take the item, or null: no size, too big for the inside, for the door, or too heavy by itself.
function neverFits(it, t) {
  const inside = (l, w) => l <= t.l && w <= t.w && it.h <= t.h;
  if (!(it.l > 0 && it.w > 0 && it.h > 0)) return "size"; // a size missing
  if (!inside(it.l, it.w) && !inside(it.w, it.l)) return "size";
  if (it.h > t.doorH || !waysRound(it, t).length) return "door";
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

// groups: the items by stop, the last stop first, each in the order ties are settled.
function onePlan(t, groups, marked, { pick, first }) {
  const placed = [],
    decks = [{ x: 0, y: 0, z: 0, l: t.l, w: t.w, edge: [{ y: 0, w: t.w, x: 0 }], base: null, under: null }];
  let lbs = 0;

  // The best item for a gap on this deck, or null.
  const choose = (deck, gap, items) => {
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
        best = { it, o, a, b, c };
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
      const best = choose(deck, gap, items),
        left = at ? edge[at - 1].x : Infinity,
        right = at < edge.length - 1 ? edge[at + 1].x : Infinity;
      if (!best) {
        edge = fillTo(edge, gap.y, gap.w, Math.min(left, right, deck.x + deck.l));
        continue;
      }
      const { it, o } = best,
        // Against whichever side of the gap reaches farther, so what is left of the gap is in one piece.
        y = right > left ? gap.y + gap.w - o.across : gap.y,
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
  return { placed, lbs, used, score: [...byStop, -end] };
}

// More of the last stop in by volume, then more of its items, then the same for the stop before it, and so on: what is
// left behind is the first stop's (rule 5). Then less of the truck's length.
function better(a, b) {
  const k = a.score.findIndex((n, i) => n !== b.score[i]);
  return k >= 0 && a.score[k] > b.score[k];
}

// items: [{ id, l, w, h, weight?, stop? }]; stops: stop ids, first delivery first; stackOn: ids of the items marked OK
// to stack on. An item whose stop isn't in `stops` is loaded first, against the front wall, where it is in nobody's way.
export function packTruck({ truck, items, stops = [], stackOn = [] }) {
  const marked = new Set(stackOn),
    left = [],
    fits = [];
  for (const it of items) {
    const why = neverFits(it, truck);
    if (why) left.push({ id: it.id, why });
    else fits.push({ id: it.id, h: it.h, lbs: lbsOf(it), stop: stops.indexOf(it.stop), ways: waysRound(it, truck) });
  }
  // Ties go to what can carry others, then the heavier, then the taller; the id last, so the order handed over never matters.
  fits.sort((a, b) => marked.has(b.id) - marked.has(a.id) || b.lbs - a.lbs || b.h - a.h || byId(a, b));
  const groups = [-1, ...stops.map((_, k) => stops.length - 1 - k)].map(s => fits.filter(it => it.stop === s));

  let plan = null;
  for (const way of WAYS) {
    if (way.first && !marked.size) continue;
    const p = onePlan(truck, groups, marked, way);
    if (!plan || better(p, plan)) plan = p;
  }

  const inTruck = new Set(plan.placed.map(p => p.id));
  for (const it of fits)
    if (!inTruck.has(it.id)) left.push({ id: it.id, why: plan.lbs + it.lbs > truck.maxLbs ? "weight" : "room" });
  return {
    placed: plan.placed.map(({ lbs, ...p }) => p),
    left: left.sort(byId),
    totals: totals(truck, plan),
  };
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

// How many trucks of this kind the items need, each packed with what the one before left. Items no truck can take
// aren't counted.
export function trucksNeeded({ truck, items, stops, stackOn }) {
  let rest = items.filter(it => !neverFits(it, truck)),
    n = 0;
  while (rest.length) {
    const left = new Set(packTruck({ truck, items: rest, stops, stackOn }).left.map(x => x.id));
    rest = rest.filter(it => left.has(it.id));
    n++;
  }
  return n;
}
