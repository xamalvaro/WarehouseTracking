// Our trucks and saved truck plans (TP:6): the sums and checks with no page and no Firebase, so they are unit-tested
// (tests/ourtrucks.test.js). A truck as the packer and the drawings use it is one of TRUCKS in src/packer.js with
// its own name and sizes: its id says what it is drawn as, a box truck, a trailer or a van. In the database that is its kind.
import { TRUCKS, LIMITS, WELL_L, goodTruck } from "./packer.js";
import { AXLES } from "./axles.js";

export const TRUCK_NAME_MAX = 40,
  TRUCKS_MAX = 50, // the same numbers in firestore.rules
  PLAN_NAME_MAX = 60,
  PLAN_ITEMS_MAX = 500;
// The usual truck of each kind: what the form starts with. There are two usual vans and one kind, so a van always says its
// own axle numbers, whichever of the two it was made from (truckDoc).
export const KINDS = { box: "box26", trailer: "trailer53", van: "sprinter2500" };
export const usualTruck = kind => TRUCKS[KINDS[kind]];
export const SIZE_KEYS = Object.keys(LIMITS);
const NAMES = {
  l: "Inside length",
  w: "Inside width",
  h: "Inside height",
  doorW: "Door width",
  doorH: "Door height",
  maxLbs: "Weight limit",
};

export const cleanName = (s, max) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
// Two trucks with the same one are alike, whatever the capitals.
export const nameKey = s => cleanName(s, TRUCK_NAME_MAX).toLowerCase().slice(0, 80);

export const kindOf = t => (t.between !== undefined ? "van" : t.id === KINDS.trailer ? "trailer" : "box");
const sizesOf = t => Object.fromEntries(SIZE_KEYS.map(k => [k, t[k]]));

// ---------- Weight on the axles (WD:2) ----------
// A truck's own axle numbers are `axles`, in the shape of an entry of AXLES (src/axles.js). One without them has the
// usual numbers of its kind; the same numbers typed are the usual ones too, so `axles` is there only when they differ.
export const AXLE_LIMITS = {
  max: [1000, 60000],
  empty: [500, 40000],
  maxTotal: [5000, 150000],
  // rear: where the rear point is; apart: the inches between the two points.
  box: { rear: [40, 600], apart: [100, 400] },
  trailer: { front: [0, 120], apart: [100, 700] },
  // All within the box truck's, so that an app from before vans still finds a saved plan's van a good truck (ADR 0030).
  van: { max: [1000, 12000], empty: [500, 12000], maxTotal: [5000, 20000], rear: [40, 200], apart: [100, 200] },
}; // the same numbers in firestore.rules
// The form's boxes, in its order: what a person can read off a sticker or measure. at: where the number goes in `axles`;
// apart and rear are worked out (axlesOf). A trailer's kingpin isn't asked for: it stays where it is on the usual one.
const lbsBox = (k, label, at, limits = AXLE_LIMITS) => ({ k, label, at, unit: "lbs", range: limits[at[0]] }),
  inBox = (k, label, range) => ({ k, label, unit: "in", range });
export const AXLE_BOXES = {
  box: [
    lbsBox("frontMax", "Front axle limit", ["max", "front"]),
    lbsBox("rearMax", "Rear axle limit", ["max", "rear"]),
    lbsBox("frontEmpty", "Front axle, empty", ["empty", "front"]),
    lbsBox("rearEmpty", "Rear axle, empty", ["empty", "rear"]),
    lbsBox("boxTotal", "Loaded truck limit", ["maxTotal"]),
    inBox("boxApart", "Front to rear wheels", AXLE_LIMITS.box.apart),
    inBox("boxRear", "Front wall to rear wheels", AXLE_LIMITS.box.rear),
  ],
  trailer: [
    lbsBox("steerMax", "Steer axle limit", ["max", "steer"]),
    lbsBox("steerEmpty", "Steer axle, empty", ["empty", "steer"]),
    lbsBox("driveMax", "Drive axles limit", ["max", "drive"]),
    lbsBox("driveEmpty", "Drive axles, empty", ["empty", "drive"]),
    lbsBox("trailerMax", "Trailer axles limit", ["max", "trailer"]),
    lbsBox("trailerEmpty", "Trailer axles, empty", ["empty", "trailer"]),
    lbsBox("trailerTotal", "Loaded truck limit", ["maxTotal"]),
    inBox("trailerApart", "Kingpin to trailer axles", AXLE_LIMITS.trailer.apart),
  ],
  van: [
    lbsBox("vanFrontMax", "Front axle limit", ["max", "front"], AXLE_LIMITS.van),
    lbsBox("vanRearMax", "Rear axle limit", ["max", "rear"], AXLE_LIMITS.van),
    lbsBox("vanFrontEmpty", "Front axle, empty", ["empty", "front"], AXLE_LIMITS.van),
    lbsBox("vanRearEmpty", "Rear axle, empty", ["empty", "rear"], AXLE_LIMITS.van),
    lbsBox("vanTotal", "Loaded van limit", ["maxTotal"], AXLE_LIMITS.van),
    inBox("vanApart", "Front to rear wheels", AXLE_LIMITS.van.apart),
    inBox("vanRear", "Partition to rear wheels", AXLE_LIMITS.van.rear),
  ],
};
const usualAxles = kind => AXLES[KINDS[kind]];
// Axle numbers (none: the usual ones) as the form's boxes show them, and back.
export function axleBoxes(kind, axles) {
  const ax = axles || usualAxles(kind);
  return Object.fromEntries(
    AXLE_BOXES[kind].map(({ k, at }) => [k, at ? at.reduce((o, key) => o[key], ax) : k.endsWith("Rear") ? ax.rear : ax.rear - ax.front]),
  );
}
export function axlesOf(kind, v, was) {
  const rear = v[`${kind}Rear`], // not asked for on a trailer
    front = rear === undefined ? (was || usualAxles(kind)).front : rear - v[`${kind}Apart`],
    out = { front, rear: rear ?? front + v[`${kind}Apart`], empty: {}, max: {} };
  for (const { k, at } of AXLE_BOXES[kind])
    if (at?.length === 2) out[at[0]][at[1]] = v[k];
    else if (at) out[at[0]] = v[k];
  return ownAxles(kind, out);
}
// The same numbers in the usual ones' order, so that two alike are written alike; undefined when they are the usual ones.
function ownAxles(kind, ax) {
  const u = usualAxles(kind),
    inOrder = (o, like) => Object.fromEntries(Object.keys(like).map(k => [k, typeof like[k] === "object" ? inOrder(o?.[k], like[k]) : o?.[k]])),
    own = inOrder(ax, u);
  return JSON.stringify(own) === JSON.stringify(u) ? undefined : own;
}
// Whether these are the usual numbers of the kind (none: they are). A van's are the 2500's or the 3500's, and it always
// says them (truckDoc).
export const usualNumbers = (kind, axles) =>
  !axles || (kind === "van" && [AXLES.sprinter2500, AXLES.sprinter3500].some(u => JSON.stringify(u) === JSON.stringify(axles)));
// What is wrong with the numbers in the boxes, or null: { bad: the boxes to mark, words }, as sizeProblem.
export function axleProblem(kind, v) {
  const n = x => x.toLocaleString("en-US"),
    boxes = AXLE_BOXES[kind],
    bad = boxes.filter(({ k, range: [min, max] }) => !(Number.isInteger(v[k]) && v[k] >= min && v[k] <= max));
  if (bad.length) {
    const [{ label, unit, range }] = bad;
    return { bad: bad.map(b => b.k), words: `${label}: whole ${unit === "lbs" ? "pounds" : "inches"} from ${n(range[0])} to ${n(range[1])}.` };
  }
  const heavy = boxes.find(b => b.at?.[0] === "empty" && v[b.k] >= v[b.k.replace("Empty", "Max")]);
  return heavy ? { bad: [heavy.k], words: `${heavy.label}: this must be less than its limit.` } : null;
}
// What to send so that the saved `was` becomes `now`: only what differs (standard 7), null for what goes. undefined: nothing.
export function changesTo(was, now) {
  const isMap = v => !!v && typeof v === "object";
  if (!isMap(now)) return now === was ? undefined : (now ?? null);
  const from = isMap(was) ? was : {},
    out = Object.entries({ ...from, ...now })
      .map(([k]) => [k, changesTo(from[k], now[k])])
      .filter(([, v]) => v !== undefined);
  return out.length ? Object.fromEntries(out) : undefined;
}

// The same for a truck's axle numbers, liftgate and room between the wheel wells. Made another kind, its liftgate is always sent: one an older app left
// there can be the usual one of the kind it was, which truckFrom doesn't show.
export function numbersTo(was, now) {
  const axles = changesTo(was?.axles, now.axles),
    liftgate = was && was.kind !== now.kind ? (now.liftgate ?? null) : changesTo(was?.liftgate, now.liftgate),
    between = changesTo(was?.between, now.between);
  return { ...(axles !== undefined && { axles }), ...(liftgate !== undefined && { liftgate }), ...(between !== undefined && { between }) };
}

// ---------- The liftgate (WD:5) ----------
// The most it takes, in pounds; 0: the truck has none. A truck's own is `liftgate`, there only when it isn't the usual one
// of its kind, as `axles`.
export const LIFTGATE_MAX = 10000; // the same number in firestore.rules
const usualLiftgate = { box: 3000, trailer: 0, van: 0 };
export const liftgateOf = t => t.liftgate ?? usualLiftgate[kindOf(t)];
export const ownLiftgate = (kind, lbs) => (lbs === usualLiftgate[kind] ? undefined : lbs);
const goodLiftgate = n => Number.isInteger(n) && n >= 0 && n <= LIFTGATE_MAX;
export const liftgateProblem = n =>
  goodLiftgate(n) ? "" : `Liftgate limit: whole pounds from 0 to ${LIFTGATE_MAX.toLocaleString("en-US")}. 0 means no liftgate.`;

// ---------- The wheel wells (SV:2) ----------
export const BETWEEN_MIN = 24; // the same number in firestore.rules
// What is wrong with a van's wheel wells, or null, as sizeProblem. t: { l, w, between }; rear: inches from the partition to
// the rear wheels, which the wells are over: they can't reach past the doors.
export function wellsProblem({ l, w, between }, rear) {
  if (!(Number.isInteger(between) && between >= BETWEEN_MIN && between <= w))
    return { bad: ["between"], words: `Between the wheel wells: whole inches from ${BETWEEN_MIN} to ${w}, the inside width.` };
  const most = l - WELL_L / 2;
  return rear <= most ? null : { bad: ["vanRear"], words: `Partition to rear wheels: ${most} inches at most in a van ${l} inches long inside.` };
}

// A truck as it is saved, and back: null for one with numbers no truck has (nothing the rules let in).
// A van says `liftgate: false`: it has none. An app from before vans takes a kind it doesn't know for a box truck, but no
// truck has a liftgate like that, so it leaves the van out of its list (ADR 0030).
export function truckDoc(t) {
  const kind = kindOf(t),
    van = kind === "van",
    axles = t.axles || (van && AXLES[t.id]);
  return {
    name: t.name,
    kind,
    ...sizesOf(t),
    ...(axles && { axles }),
    ...(van ? { liftgate: false, between: t.between } : t.liftgate !== undefined && { liftgate: t.liftgate }),
  };
}
// A plan's own copy always says its axle numbers and liftgate, the usual ones too. So a copy without them, over one that has them, can
// only be from an app that doesn't know them, and the rules refuse it (ADR 0030). A van's copy says nothing of a liftgate:
// left out, an app from before vans would put the usual box truck in the plan instead, and save that.
// sideDoor (SV:4): whether the plan uses a van's side door. A van's copy always says, so that a copy that doesn't, over
// one that uses it, can only be from an app from before it (ADR 0030, point 8).
export function planTruckDoc(t, sideDoor = false) {
  const { liftgate, ...d } = truckDoc(t);
  return d.kind === "van" ? { ...d, sideDoor } : { ...d, axles: t.axles || AXLES[t.id], liftgate: liftgateOf(t) };
}
export function truckFrom(d) {
  if (!d) return null;
  const kind = Object.hasOwn(KINDS, d.kind) ? d.kind : "box",
    van = kind === "van",
    t = { ...usualTruck(kind), name: cleanName(d.name, TRUCK_NAME_MAX), ...sizesOf(d), ...(van && { between: d.between }) },
    axles = d.axles && ownAxles(kind, d.axles),
    liftgate = van ? undefined : ownLiftgate(kind, d.liftgate ?? undefined);
  if (!t.name || !goodTruck(t) || (axles && axleProblem(kind, axleBoxes(kind, axles)))) return null;
  if (liftgate !== undefined && !goodLiftgate(liftgate)) return null;
  if (van && wellsProblem(t, (axles || usualAxles(kind)).rear)) return null;
  return { ...t, ...(axles && { axles }), ...(liftgate !== undefined && { liftgate }) };
}
export const sameTruck = (a, b) => JSON.stringify(truckDoc(a)) === JSON.stringify(truckDoc(b));

// What is wrong with typed sizes, or null: { bad: the boxes to mark, words }.
export function sizeProblem(t) {
  const bad = SIZE_KEYS.filter(k => !(Number.isInteger(t[k]) && t[k] >= LIMITS[k][0] && t[k] <= LIMITS[k][1])),
    n = v => v.toLocaleString("en-US");
  if (bad.length) {
    const [k] = bad;
    return {
      bad,
      words: `${NAMES[k]}: whole ${k === "maxLbs" ? "pounds" : "inches"} from ${n(LIMITS[k][0])} to ${n(LIMITS[k][1])}.`,
    };
  }
  const door = [t.doorW > t.w && "doorW", t.doorH > t.h && "doorH"].filter(Boolean);
  if (!door.length) return null;
  return {
    bad: door,
    words: `The door can't be ${door[0] === "doorW" ? "wider" : "taller"} than the inside of the ${t.kind === "van" ? "van" : "truck"}.`,
  };
}

// Places held by hand (TP:7) as a plan keeps them, and back. held: { at: [{ id, x, y, l, w, turned, on, hand }], off: { id:
// why } }: hand: a person moved it; off: why the others aren't on the truck (src/app/truck/moving.js). Each is one line
// of text, so the database rules can check every number; an id never has a "/" in it.
export const placesDoc = held => ({
  at: held.at.map(p => [p.x, p.y, p.l, p.w, p.turned ? 1 : 0, p.hand ? 1 : 0, p.on ?? "", p.id].join("/")),
  off: Object.entries(held.off).map(([id, why]) => `${why}/${id}`),
});
export function placesFrom(d) {
  if (!d) return null;
  const at = d.at.map(s => s.split("/")).filter(a => a.length === 8 && a[7] && a.slice(0, 6).every(n => /^\d{1,3}$/.test(n)));
  return {
    at: at.map(([x, y, l, w, turned, hand, on, id]) => ({ id, x: +x, y: +y, l: +l, w: +w, turned: turned === "1", on: on || null, hand: hand === "1" })),
    off: Object.fromEntries(d.off.map(s => s.split("/")).filter(a => a.length === 2 && a[1]).map(([why, id]) => [id, why])),
  };
}
// Where the items in `ids` were put, to tell whether two are the same: null when they are packed, not held.
const heldAs = (held, ids) =>
  held ? held.at.filter(p => ids.includes(p.id)).map(p => [p.id, p.x, p.y, p.turned, p.on].join("/")).sort() : null;
export const sameHeld = (a, b, ids) => JSON.stringify(heldAs(a, ids)) === JSON.stringify(heldAs(b, ids));

// Whether a person's choices are the same in two plans: { truck, by, order, stackOn, held, sideDoor }. Only what is still there counts
// (keys: the stops there now, ids: the items): one that shipped since, or a job renamed, isn't a change someone made.
export function samePlan(a, b, keys, ids) {
  const both = (x, y, now) => x.filter(k => y.includes(k) && now.includes(k)),
    ticked = p => p.stackOn.filter(id => ids.includes(id)).sort();
  return (
    sameTruck(a.truck, b.truck) &&
    !a.sideDoor === !b.sideDoor &&
    a.by === b.by &&
    JSON.stringify(both(a.order, b.order, keys)) === JSON.stringify(both(b.order, a.order, keys)) &&
    JSON.stringify(ticked(a)) === JSON.stringify(ticked(b)) &&
    sameHeld(a.held, b.held, ids)
  );
}

// "2 items have shipped since", or "" when every item of the plan is still here. An item the phone no longer has
// shipped over a week ago or was deleted, so then both are said. find: an item by its id.
export function goneSince(ids, find) {
  const its = ids.map(find),
    lost = its.filter(it => !it).length,
    n = lost + its.filter(it => it?.shippedAt).length;
  if (!n) return "";
  return `${n === 1 ? "1 item has" : `${n} items have`} shipped${lost ? " or been deleted" : ""} since`;
}
