// Moving a truck's items by hand (TP:7): the sums. What may stay where is checkPlaces' to say (src/packer.js); this works
// out where a move ends up. No page and no Firebase, so it is unit-tested (tests/packer.test.js). Whole inches.
//
// load: { truck, items, stops, stackOn, sideDoor, places }, as checkPlaces takes it, with places that all hold.
// A move hands back { places, id } when it can be made, or { why, other } as checkPlaces says it when it can't.
import { checkPlaces, neverFits, sideDoorOf, wellWhy, wellsOf } from "./packer.js";

export const NEAR = 3; // inches: this close to a wall or an item, an item goes flush against it
// What each arrow does, in the truck: along it (x, toward the doors) or across it (y, toward the right wall).
export const WAYS = { front: ["x", -1], doors: ["x", 1], left: ["y", -1], right: ["y", 1] };

const placeOf = (load, id) => load.places.find(p => p.id === id);
// An item and everything on it, all the way up: they move together. What is under another comes first.
export function carried(places, id) {
  const out = [id];
  for (const on of out) for (const p of places) if (p.on === on && !out.includes(p.id)) out.push(p.id);
  return out;
}
// The floor, or the top of the item it is on.
const deckOf = (load, on) => (on === null ? { x: 0, y: 0, l: load.truck.l, w: load.truck.w } : placeOf(load, on));
const inside = (d, p) => p.x >= d.x && p.y >= d.y && p.x + p.l <= d.x + d.l && p.y + p.w <= d.y + d.w;
const across = (p, q, k, side, by = 0) => p[k] - by < q[k] + q[side] && q[k] < p[k] + p[side] + by;
const over = (p, q) => across(p, q, "x", "l") && across(p, q, "y", "w");
// What else stands on the same thing: on the floor of a van, its wheel wells too.
const besides = (load, p) => [
  ...load.places.filter(q => q.on === p.on && q.id !== p.id),
  ...(p.on === null ? wellsOf(load.truck) : []),
];
const SIDE = { x: "l", y: "w" };

// With these places changed: the moved ones are looked at last, so whatever is wrong is said of them.
function tried(load, changed, id) {
  const ids = changed.map(p => p.id),
    places = [...load.places.filter(p => !ids.includes(p.id)), ...changed],
    { placed, bad } = checkPlaces({ ...load, places });
  return bad.length ? bad.find(b => b.id === id) || bad[0] : { places: placed, id };
}
// The item at another place, what is on it with it.
function movedTo(load, id, to) {
  const p = placeOf(load, id),
    dx = to.x - p.x,
    dy = to.y - p.y;
  return carried(load.places, id)
    .map(k => placeOf(load, k))
    .map(q => (q.id === id ? { ...q, ...to } : { ...q, x: q.x + dx, y: q.y + dy }));
}

// Where an item dropped at p goes: flush against what is within `near` inches, as long as it is free there; else p.
// least: only as far as it has to, to be free (a turn), instead of flush against as much as it can.
function settled(load, p, near, least = false) {
  const deck = deckOf(load, p.on),
    others = besides(load, p),
    spots = (k, side, other, otherSide) => [
      p[k],
      ...[
        deck[k],
        deck[k] + deck[side] - p[side],
        ...others.filter(q => across(p, q, other, otherSide, near)).flatMap(q => [q[k] - p[side], q[k] + q[side]]),
      ].filter(v => v !== p[k] && Math.abs(v - p[k]) <= near),
    ],
    all = spots("x", "l", "y", "w").flatMap(x => spots("y", "w", "x", "l").map(y => ({ ...p, x, y }))),
    // Flush both ways first, then one way, then where it was dropped; the nearest of each.
    flush = q => (q.x !== p.x) + (q.y !== p.y),
    far = q => Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
  return (
    all
      .sort((a, b) => (least ? 0 : flush(b) - flush(a)) || far(a) - far(b))
      .find(q => inside(deck, q) && !others.some(o => over(q, o))) || p
  );
}

// Dropped with its corner at x, y. One on top of another stays on it while it is dropped there, else it goes to the floor.
export function dropAt(load, id, x, y) {
  const p = { ...placeOf(load, id), x: Math.round(x), y: Math.round(y) },
    up = p.on !== null && settled(load, p, NEAR),
    to = up && inside(deckOf(load, p.on), up) ? up : settled(load, { ...p, on: null }, NEAR);
  return tried(load, movedTo(load, id, { x: to.x, y: to.y, on: to.on }), id);
}

// An arrow: to the next thing it meets that way, or `by` inches. Against that thing already, it goes past it, to the next
// place where it is free. null when there is none.
export function stepTo(load, id, way, by = 0) {
  const p = placeOf(load, id),
    [k, dir] = WAYS[way],
    side = SIDE[k],
    [o, oSide] = k === "x" ? ["y", "w"] : ["x", "l"],
    deck = deckOf(load, p.on),
    end = dir > 0 ? deck[k] + deck[side] - p[side] : deck[k],
    lane = besides(load, p).filter(q => across(p, q, o, oSide)),
    ahead = v => (v - p[k]) * dir,
    // Against each thing in its lane: this side of it, and past it.
    stops = [end, ...lane.flatMap(q => [q[k] - p[side], q[k] + q[side]])]
      .filter(v => ahead(v) > 0 && ahead(v) <= ahead(end))
      .sort((a, b) => ahead(a) - ahead(b)),
    free = v => !lane.some(q => over({ ...p, [k]: v }, q)),
    meets = Math.min(
      ahead(end),
      ...lane.map(q => ahead(dir > 0 ? q[k] - p[side] : q[k] + q[side])).filter(n => n >= 0),
    ),
    to = by ? (meets > 0 ? p[k] + dir * Math.min(by, meets) : null) : meets > 0 ? p[k] + dir * meets : stops.find(free);
  return to == null ? null : tried(load, movedTo(load, id, { x: p.x, y: p.y, on: p.on, [k]: to }), id);
}

// A quarter turn about its middle, what is on it turning with it. The turn itself makes a long item stick out into what it
// stood against, so it may settle that much farther away than a drop does.
export function turned(load, id) {
  const p = placeOf(load, id),
    out = Math.ceil(Math.abs(p.l - p.w) / 2),
    q = {
      ...p,
      x: Math.round(p.x + (p.l - p.w) / 2),
      y: Math.round(p.y + (p.w - p.l) / 2),
      l: p.w,
      w: p.l,
      turned: !p.turned,
    },
    near = settled(load, q, NEAR),
    ok = r => inside(deckOf(load, r.on), r) && !besides(load, r).some(o => over(r, o)),
    to = ok(near) ? near : settled(load, q, NEAR + out, true),
    rest = carried(load.places, id)
      .slice(1)
      .map(k => placeOf(load, k))
      .map(c => ({
        ...c,
        x: to.x + p.y + p.w - c.y - c.w,
        y: to.y + c.x - p.x,
        l: c.w,
        w: c.l,
        turned: !c.turned,
      }));
  return tried(load, [to, ...rest], id);
}

// The first free place from the front wall on the floor, or on an item, that takes it: { x, y, l, w, turned }, or null.
// round: only the way round it is (false) or turned (true); both when left out.
function firstPlace(load, it, on, round) {
  const deck = deckOf(load, on),
    others = besides(load, { id: it.id, on }),
    wells = on === null ? wellsOf(load.truck) : [],
    door = on === null && load.sideDoor ? sideDoorOf(load.truck) : null,
    ways = [
      { l: it.l, w: it.w, turned: false },
      { l: it.w, w: it.l, turned: true },
    ].filter((o, k) => (!k || it.l !== it.w) && (o.w <= load.truck.doorW || door) && (round === undefined || o.turned === round)),
    starts = (list, k) => [...new Set(list)].sort((a, b) => a - b).map(v => ({ [k]: v }));
  // Against a side wall (or edge) before beside another item, as the packer does: what is left free is in one piece.
  // A place only the side door can take it to is tried, as others may be in the way there.
  const canStand = p => {
    const rear = p.w <= load.truck.doorW && it.h <= load.truck.doorH && !wellWhy(wells, p);
    return rear || (!!door && !!tried(load, [{ id: it.id, ...p, on }], it.id).places);
  };
  const midway = p => p.y > deck.y && p.y + p.w < deck.y + deck.w;
  for (const { x } of starts([deck.x, ...others.flatMap(q => [q.x + q.l, ...(door ? [q.x + q.l + door.x] : [])])], "x")) {
    const at = ways
      .flatMap(o => {
        const here = others.filter(q => across({ x, l: o.l }, q, "x", "l"));
        return starts([deck.y, deck.y + deck.w - o.w, ...here.map(q => q.y + q.w)], "y")
          .map(({ y }) => ({ ...o, x, y }))
          .filter(p => inside(deck, p) && !here.some(q => over(p, q)) && canStand(p));
      })
      .sort((a, b) => midway(a) - midway(b) || a.y - b.y || a.turned - b.turned)[0];
    if (at) return at;
  }
  return null;
}
// On top of another item, at the first place free there. mark: it is marked OK to stack on with it.
export function putOn(load, id, under, mark = false) {
  if (carried(load.places, id).includes(under)) return { why: "itself", other: under };
  const it = load.items.find(x => x.id === id),
    p = placeOf(load, id),
    base = placeOf(load, under),
    here = mark ? { ...load, stackOn: [...load.stackOn, under] } : load,
    // The way round it stands now, if that fits: what is on it needn't turn. Else the other way, when nothing is on it.
    now = { ...it, l: p.l, w: p.w },
    same = firstPlace(here, now, under, false),
    other = !same && !load.places.some(q => q.on === id) && firstPlace(here, now, under, true);
  if (same) return tried(here, movedTo(here, id, { x: same.x, y: same.y, on: under }), id);
  if (other) return tried(here, [{ ...p, x: other.x, y: other.y, l: p.w, w: p.l, turned: !p.turned, on: under }], id);
  // Said by checkPlaces when it is the mark or a weight; else there is no room on it.
  const to = tried(here, movedTo(here, id, { x: base.x, y: base.y, on: under }), id);
  return ["overlap", "off"].includes(to.why) ? { why: "full", other: under } : to;
}
// An item that isn't on the truck: the first free place on the floor.
export function placeIt(load, id) {
  const it = load.items.find(x => x.id === id),
    never = neverFits(it, load.truck, load.sideDoor);
  if (never) return { why: never };
  const at = firstPlace(load, it, null);
  return at ? tried(load, [{ id, ...at, on: null }], id) : { why: "room" };
}
