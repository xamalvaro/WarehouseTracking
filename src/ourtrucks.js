// Our trucks and saved truck plans (TP:6): the sums and checks with no page and no Firebase, so they are unit-tested
// (tests/ourtrucks.test.js). A truck as the packer and the drawings use it is one of TRUCKS in src/packer.js with its own
// name and sizes: its id says what it is drawn as, a box truck or a trailer. In the database that is its kind.
import { TRUCKS, LIMITS, goodTruck } from "./packer.js";

export const TRUCK_NAME_MAX = 40,
  TRUCKS_MAX = 50, // the same numbers in firestore.rules
  PLAN_NAME_MAX = 60,
  PLAN_ITEMS_MAX = 500;
export const KINDS = { box: "box26", trailer: "trailer53" };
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

const sizesOf = t => Object.fromEntries(SIZE_KEYS.map(k => [k, t[k]]));
// A truck as it is saved, and back: null for one with sizes no truck has (nothing the rules let in).
export const truckDoc = t => ({ name: t.name, kind: t.id === KINDS.trailer ? "trailer" : "box", ...sizesOf(t) });
export function truckFrom(d) {
  const t = d && { ...TRUCKS[KINDS[d.kind] || KINDS.box], name: cleanName(d.name, TRUCK_NAME_MAX), ...sizesOf(d) };
  return t && t.name && goodTruck(t) ? t : null;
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
    words: `The door can't be ${door[0] === "doorW" ? "wider" : "taller"} than the inside of the truck.`,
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

// Whether a person's choices are the same in two plans: { truck, by, order, stackOn, held }. Only what is still there counts
// (keys: the stops there now, ids: the items): one that shipped since, or a job renamed, isn't a change someone made.
export function samePlan(a, b, keys, ids) {
  const both = (x, y, now) => x.filter(k => y.includes(k) && now.includes(k)),
    ticked = p => p.stackOn.filter(id => ids.includes(id)).sort();
  return (
    sameTruck(a.truck, b.truck) &&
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
