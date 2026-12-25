// Weight on each axle (WD:1): what every axle carries on every leg of the trip. The rules, where the numbers come from
// and the shape handed back are in docs/specs/truck-weight.md. No Firebase and no page here, so it is unit-tested
// (tests/axles.test.js). Whole inches from the front wall toward the doors, and pounds.
//
// The load rests on two points, like a plank: a box truck's front and rear axles, or a trailer's kingpin (the pin that
// hooks it to the tractor) and the middle of its own axles.

// Estimates, for a truck with no numbers of its own. front and rear: where the two points are; empty: what each axle
// carries with no load, the driver in; max: its axle limit; maxTotal: the most the whole truck may weigh.
export const AXLES = {
  // With a liftgate.
  box26: {
    front: -71,
    rear: 200,
    empty: { front: 7300, rear: 9000 },
    max: { front: 10000, rear: 19000 },
    maxTotal: 26000,
  },
  // Its axles as far back as California allows: 40 ft behind the kingpin to the rearmost.
  trailer53: {
    front: 36,
    rear: 491,
    empty: { steer: 11000, drive: 14000, trailer: 10000 },
    max: { steer: 12000, drive: 34000, trailer: 34000 },
    maxTotal: 80000,
  },
  // The vans, with no liftgate (SV:1, docs/specs/van.md).
  sprinter2500: {
    front: -58,
    rear: 112,
    empty: { front: 3000, rear: 2400 },
    max: { front: 4100, rear: 5360 },
    maxTotal: 9050,
  },
  sprinter3500: {
    front: -58,
    rear: 112,
    empty: { front: 3050, rear: 2850 },
    max: { front: 4070, rear: 7710 },
    maxTotal: 9990,
  },
};

// Side to side, for vans only (SV:1): inches between the left and the right wheels, and the most of the whole van's
// weight one side may carry, in percent. The empty van counts as the same on both sides.
const TRACK = 68,
  SIDE_MAX = 52;

// Of what rests on the kingpin, 1/20 (5%) goes to the steer axle and the rest to the drive axles.
const STEER_PART = 20;

// Exactly at the limit is still allowed; "close" is from 95% of it.
const stateOf = (lbs, max) => (lbs > max ? "over" : lbs * 100 >= max * 95 ? "close" : "ok");

// The axles the front point rests on; the others are the rear point's.
export const FRONT_AXLES = ["front", "steer", "drive"];

// What the load alone puts on each axle. The sums stay whole until one division at the end, so the order of the items
// never changes the answer and a weight exactly at its limit isn't pushed over it by a fraction.
// slide: inches the whole load is moved toward the doors.
function loadOn(ax, load, slide = 0) {
  let lbs = 0,
    turn = 0; // pounds times twice the distance behind the front point: an item's middle can be on a half inch
  for (const p of load) {
    lbs += p.lbs;
    turn += p.lbs * (2 * (p.x + slide) + p.l - 2 * ax.front);
  }
  // An item behind the rear point puts more than its weight there and lifts the front, so `front` can be below zero.
  const rear = turn / (2 * (ax.rear - ax.front)),
    front = lbs - rear;
  if (!("steer" in ax.empty)) return { front, rear };
  const steer = front / STEER_PART;
  return { steer, drive: front - steer, trailer: rear };
}

// What is in the truck, and what of it is still on for each leg: one to each stop. An item whose stop isn't in `stops`
// (-1) stays on to the end.
function tripOf({ truck, placed, items, stops = [] }) {
  const item = new Map(items.map(it => [it.id, it])),
    load = placed.map(p => {
      const { weight, stop } = item.get(p.id);
      return { x: p.x, y: p.y, l: p.l, w: p.w, lbs: weight > 0 ? weight : 0, stop: stops.indexOf(stop) };
    });
  return {
    ax: truck.axles || AXLES[truck.id],
    load,
    legs: [null, ...stops.slice(0, -1)].map((after, leg) => ({ after, still: load.filter(p => p.stop < 0 || p.stop >= leg) })),
  };
}

// How the whole van's weight is shared, left and right, with this load. As in loadOn, the sums stay whole to the end.
function sideOf(truck, ax, load, noWeight) {
  let lbs = Object.values(ax.empty).reduce((n, e) => n + e, 0),
    turn = 0; // pounds times twice the distance left of the middle
  for (const p of load) {
    lbs += p.lbs;
    turn += p.lbs * (truck.w - 2 * p.y - p.w);
  }
  const tooMuch = Math.abs(turn) * 100 > 2 * TRACK * (SIDE_MAX - 50) * lbs;
  return { left: 50 + (100 * turn) / (2 * TRACK * lbs), state: noWeight ? "unknown" : !tooMuch ? "ok" : turn > 0 ? "left" : "right" };
}

// For the packer (WD:4): how far past its limit the worst axle at each end is, on any leg, with the whole load slid
// `slide` inches toward the doors. Takes what legWeights takes, and returns slide => ({ front, rear }): pounds, not
// rounded, below zero when no axle at that end is over. Sliding never raises `front` or lowers `rear`.
export function overAtEnds(plan) {
  const { ax, legs } = tripOf(plan),
    keys = Object.keys(ax.empty);
  return slide => {
    const worst = { front: -Infinity, rear: -Infinity };
    for (const { still } of legs) {
      const on = loadOn(ax, still, slide);
      for (const key of keys) {
        const end = FRONT_AXLES.includes(key) ? "front" : "rear";
        worst[end] = Math.max(worst[end], ax.empty[key] + on[key] - ax.max[key]);
      }
    }
    return worst;
  };
}

// truck, items and stops: as packTruck (src/packer.js) takes them; placed: as it hands them back. truck.axles: the
// truck's own numbers, in the shape of AXLES' entries; without them, its kind's.
// Returns { truck: the same one, for its words, legs: [{ after: null for the full truck or the stop just delivered, axles: [{ key, lbs, max, state }],
//   total: { lbs, max, state },
//   side, for a van only: { left: the percent of the whole weight on the left wheels, not rounded, state: "ok", the side
//     with too much, "left" or "right", or "unknown" while a placed item has no weight: it could tip it either way } }],
//   noWeight: how many placed items have no weight. They count as 0 lbs, so while there are any, "ok" and "close" only
//     mean "not over yet" and must not be shown as OK,
//   worst: { leg: its place in legs, key: an axle's or "total", over: pounds } for the most over its limit, or null }.
export function legWeights(plan) {
  const { ax, load, legs: trip } = tripOf(plan),
    noWeight = load.filter(p => !p.lbs).length;
  let worst = null;

  const legs = trip.map(({ after, still }, leg) => {
    const on = loadOn(ax, still),
      check = (key, lbs, max) => {
        if (lbs > max && (!worst || lbs - max > worst.over)) worst = { leg, key, over: lbs - max };
        return { lbs: Math.round(lbs), max, state: stateOf(lbs, max) };
      },
      keys = Object.keys(ax.empty),
      axles = keys.map(key => ({ key, ...check(key, ax.empty[key] + on[key], ax.max[key]) })),
      all = [...Object.values(ax.empty), ...still.map(p => p.lbs)].reduce((n, lbs) => n + lbs, 0);
    return { after, axles, total: check("total", all, ax.maxTotal), ...(plan.truck.between !== undefined && { side: sideOf(plan.truck, ax, still, noWeight) }) };
  });
  return {
    truck: plan.truck,
    legs,
    noWeight,
    worst: worst && { ...worst, over: Math.round(worst.over) },
  };
}
