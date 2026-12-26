// A trip (DR:1, docs/specs/driver-dropoff.md): one truck plan sent to a driver as a link, and what the driver pressed.
// The truck page, the driver's page and the server part (DR:2) all use this. No page and no Firebase here, so it is
// unit-tested (tests/trips.test.js). Times are ms. The same numbers are in firestore.rules.
import { timeWords } from "./dates.js";

const MINUTE = 60000,
  DAY = 864e5;
export const LINK_DAYS = 3, // a link works this long after it was made…
  DONE_DAYS = 1, // …or this long after its last stop was done
  TRIP_KEEP_DAYS = 60,
  STOP_NAME_MAX = 80,
  NOTE_MAX = 200,
  UNDO_MS = MINUTE, // the rules allow 15 seconds more, for a slow connection
  CUSTOMER_EMAILS = 3; // to one customer about one stop, corrections counted (DR:3)
const CLOCK_OFF = 5 * MINUTE; // how far off a phone's clock may be before the database's time is shown instead

// What a driver can say of a delay: how late (minutes, null: not sure) and why.
export const LATE_MIN = [
  [30, "30 minutes"],
  [60, "1 hour"],
  [120, "2 hours or more"],
  [null, "Not sure"],
];
export const LATE_WHY = {
  traffic: "Traffic",
  truck: "Truck trouble",
  waiting: "Waiting to unload",
  nobody: "Nobody there",
};
export const LATE_SHOWN = 12 * 60 * MINUTE; // how long a delay stays on the overview after the driver said it
const LATE_WORDS = { 30: "30 minutes late", 60: "1 hour late", 120: "2+ hours late" };
export const lateWords = late => LATE_WORDS[late.min] || "Late, not sure how long";
export const whyWords = late => [LATE_WHY[late.why], late.note].filter(Boolean).join(" · ");

// The stops of a truck plan (stopsOf in src/app/truck/stops.js) with only the items that are on the truck:
// [{ name, items }]. A stop with none on it isn't in the trip.
export const loadedStops = (stops, onTruck) =>
  stops
    .map(s => ({ name: s.name.slice(0, STOP_NAME_MAX), items: s.its.filter(it => onTruck.has(it.id)) }))
    .filter(s => s.items.length);

// ---------- One trip: { stops: [{ name, n }], made, off, doneAt, marks: { "0": { done, late, at } } } ----------
export const markOf = (trip, k) => trip.marks[k] || { done: null, late: null, at: null };
export const isDone = (trip, k) => markOf(trip, k).done !== null;
export const doneCount = trip => trip.stops.filter((s, k) => isDone(trip, k)).length;
// The customers emailed that this stop is dropped off, as it stands now (DR:3): [{ name, at, more }]. at: when they were;
// more: they can still get the correction. trip.told: { "0": [{ name, at, done, people, more }] }, done: the mark told about.
export const emailedNow = (trip, k) =>
  isDone(trip, k) ? (trip.told?.[k] || []).filter(c => c.people > 0 && c.done === markOf(trip, k).at) : [];
export const allDone = trip => doneCount(trip) === trip.stops.length;
// The stops of these trips the driver says will be late and that aren't done, newest said first: [{ trip, name, late, at }].
export const lateNow = (trips, now = Date.now()) =>
  trips
    .filter(t => linkWorks(t, now))
    .flatMap(t => t.stops.map((s, k) => ({ trip: t, name: s.name, ...markOf(t, k) })))
    .filter(s => s.late && s.done === null && now - s.at < LATE_SHOWN)
    .map(({ trip, name, late, at }) => ({ trip, name, late, at }))
    .sort((a, b) => b.at - a.at);
// The next stop not done after k, starting over at the first; -1 when every one is done.
export function nextStop(trip, k = -1) {
  const n = trip.stops.length;
  for (let i = 1; i <= n; i++) if (!isDone(trip, (k + i) % n)) return (k + i) % n;
  return -1;
}
// When a stop was done: the driver's own time (it may have been sent hours later), unless their clock can't be right.
export const doneTime = ({ done, at }, made) => (done >= made - CLOCK_OFF && done <= at + CLOCK_OFF ? done : at);
export const linkEnds = trip =>
  Math.min(trip.made + LINK_DAYS * DAY, trip.doneAt ? trip.doneAt + DONE_DAYS * DAY : Infinity);
export const linkWorks = (trip, now = Date.now()) => !trip.off && now < linkEnds(trip);
export const stoppedWords = (trip, now = Date.now()) =>
  trip.off ? "This link is turned off." : `This link stopped working ${timeWords(linkEnds(trip), now)}.`;

// ---------- A plan and the trips made from it ----------
// now: the plan's loadedStops; trips: the plan's trips, newest first, each with items: [[item, …], …] by stop (null when
// they couldn't be read); where(id): "here", "shipped", or "gone" when the item was deleted.
const undone = (trip, where) =>
  trip.stops
    .map((s, k) => ({ name: s.name, items: (trip.items[k] || []).filter(it => where(it.id) !== "gone") }))
    .filter((s, k) => !isDone(trip, k) && s.items.length);
// From the first item shipped the truck is being loaded or has left. A deleted item says nothing about the truck.
const hasLeft = (trip, where) => trip.items.flat().some(it => where(it.id) === "shipped");
// Stops done with an earlier link that staff have marked not done since the newest one was made, so no link has them. An
// earlier link is off and takes nothing from a driver: a mark changed after the newest trip was made is staff's.
const putBack = (trips, where) =>
  trips
    .slice(1)
    .flatMap(t =>
      t.items
        ? undone({ ...t, items: t.items.map((its, k) => (markOf(t, k).at > trips[0].made ? its : [])) }, where)
        : [],
    );
// A stop put back and the newest link's stop of the same name are one stop.
const oneOfEach = stops =>
  [...new Set(stops.map(s => s.name))].map(name => ({
    name,
    items: stops.filter(s => s.name === name).flatMap(s => s.items),
  }));
// Those a new link would have: one whose items were taken off the plan has nowhere to come from.
export function leftOut(now, trips, where) {
  const ids = new Set(nextStops(now, trips, where).flatMap(s => s.items.map(it => it.id)));
  return putBack(trips, where).filter(s => s.items.some(it => ids.has(it.id)));
}
// The stops a new link would have. A stop already done isn't sent again, or its customer would be told twice. Once the
// newest trip's items have shipped they are on that truck and gone from the plan, so its own stops left to do are sent,
// with only what shipped: the rest was left behind.
export function nextStops(now, trips, where) {
  const last = trips[0];
  const back = putBack(trips, where);
  if (last?.items && (back.length || !allDone(last)) && [last, ...back].some(t => hasLeft(t, where)))
    return oneOfEach([...back, ...undone(last, where)])
      .map(s => ({ ...s, items: hasLeft(last, where) ? s.items.filter(it => where(it.id) === "shipped") : s.items }))
      .filter(s => s.items.length);
  const done = new Set(
    trips.flatMap(t => (t.items || []).flatMap((its, k) => (isDone(t, k) ? its.map(it => it.id) : []))),
  );
  return now.map(s => ({ ...s, items: s.items.filter(it => !done.has(it.id)) })).filter(s => s.items.length);
}
// What the driver's link has and the truck doesn't, once the truck's items have shipped: the stops left to do with items
// that haven't. Or they are still to ship: nobody says when the truck leaves. What was never on the link isn't in it.
export function notShipped(trips, where) {
  const last = trips[0];
  if (!last?.items || !hasLeft(last, where)) return [];
  return undone(last, where)
    .map(s => ({ ...s, items: s.items.filter(it => where(it.id) === "here") }))
    .filter(s => s.items.length);
}
// The plan's stops aren't the ones the driver has. Once the truck's items have shipped, what the plan has left is for
// another truck, and isn't a change.
export function planChanged(now, trips, where) {
  const last = trips[0];
  if (!last?.items || allDone(last) || hasLeft(last, where)) return false;
  // As sent, with a deleted item still in it: the driver's count is one too many.
  const sent = undone(last, () => "here"),
    as = stops => JSON.stringify(stops.map(s => [s.name, s.items.map(it => it.id).sort()]));
  return as(nextStops(now, trips, where)) !== as(sent);
}
