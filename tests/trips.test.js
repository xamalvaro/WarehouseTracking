// A trip (DR:1, src/trips.js): what is sent to a driver, what a press means, and when a plan is no longer what was sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { doneTime, leftOut, linkEnds, linkWorks, loadedStops, nextStop, nextStops, notShipped, planChanged } from "../src/trips.js";

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 24, 16);
const it = id => ({ id });
const stop = (name, ...ids) => ({ name, items: ids.map(it) });
// A trip of those stops; done: the places marked done.
const trip = (stops, done = [], o = {}) => ({
  stops: stops.map(s => ({ name: s.name, n: s.items.length })), items: stops.map(s => s.items), made: T0, off: false, doneAt: null,
  marks: Object.fromEntries(done.map(k => [k, { done: T0 + HOUR, late: null, at: T0 + HOUR }])), ...o,
});
const names = l => l.map(s => `${s.name}: ${s.items.map(i => i.id)}`);
const here = () => "here", left = () => "shipped";

test("only what is on the truck is sent: a stop with nothing on it is left out, one with no customer is kept", () => {
  const stops = [{ name: "Acme Steel", its: [it("a"), it("b")] }, { name: "Harbor Library", its: [it("c")] }, { name: "No customer", its: [it("d")] }];
  assert.deepEqual(names(loadedStops(stops, new Set(["a", "d"]))), ["Acme Steel: a", "No customer: d"]);
});

test("the next stop is the next one not done, starting over at the first", () => {
  const t = trip([stop("A", "a"), stop("B", "b"), stop("C", "c")], [1]);
  assert.deepEqual([nextStop(t), nextStop(t, 0), nextStop(t, 2)], [0, 2, 0]);
  assert.equal(nextStop(trip([stop("A", "a")], [0])), -1);
});

test("a press sent late keeps the time it was pressed; a phone clock that can't be right gives the database's time", () => {
  const at = T0 + 6 * HOUR;
  assert.equal(doneTime({ done: T0 + HOUR, at }, T0), T0 + HOUR);
  assert.equal(doneTime({ done: T0 - 6 * MIN, at }, T0), at, "before the trip was made");
  assert.equal(doneTime({ done: at + 6 * MIN, at }, T0), at, "after it was sent");
});

test("a link stops 3 days after it was made, a day after its last stop, or when it is turned off", () => {
  const t = trip([stop("A", "a")]);
  assert.deepEqual([linkWorks(t, T0 + 3 * DAY - 1), linkWorks(t, T0 + 3 * DAY), linkWorks({ ...t, off: true }, T0)], [true, false, false]);
  assert.equal(linkEnds({ ...t, doneAt: T0 + HOUR }), T0 + HOUR + DAY);
  assert.equal(linkEnds({ ...t, doneAt: T0 + 5 * DAY }), T0 + 3 * DAY);
});

test("a changed plan: another order or another item is one; what has shipped is not", () => {
  const sent = [stop("A", "a1", "a2"), stop("B", "b")], t = [trip(sent)];
  assert.equal(planChanged([stop("A", "a2", "a1"), stop("B", "b")], t, here), false, "packed in another order");
  assert.equal(planChanged([stop("B", "b"), stop("A", "a1", "a2")], t, here), true, "the stops the other way round");
  assert.equal(planChanged([stop("A", "a1", "a2", "a3"), stop("B", "b")], t, here), true, "one more item");
  const gone = id => (id === "a2" ? "gone" : "here");
  assert.equal(planChanged([stop("B", "b"), stop("A", "a1")], t, gone), true, "one deleted, and turned round");
  assert.deepEqual(names(nextStops([stop("B", "b"), stop("A", "a1")], t, gone)), ["B: b", "A: a1"], "…and the plan's stops are sent");
  // The truck's items ship, and an item there was no room for is packed for the next truck.
  assert.equal(planChanged([stop("C", "c")], t, left), false);
  // It left without a2 and b: the driver has a stop with nothing on the truck for it, and one count too high.
  const some = id => (id === "a1" ? "shipped" : "here");
  assert.deepEqual([names(notShipped(t, here)), names(notShipped(t, left)), names(notShipped(t, some))], [[], [], ["A: a2", "B: b"]]);
  assert.deepEqual(names(nextStops([stop("C", "c")], t, some)), ["A: a1"], "a new link has what shipped, and nothing of the next truck's");
});

test("a new link: the plan's stops without those done already, or the truck's own once its items have shipped", () => {
  const sent = [stop("A", "a"), stop("B", "b")], first = trip(sent, [0]);
  assert.deepEqual(names(nextStops([...sent, stop("C", "c")], [first], here)), ["B: b", "C: c"]);
  assert.equal(planChanged(sent, [first], here), false, "a stop done isn't a change");
  assert.deepEqual(names(nextStops([stop("C", "c")], [first], left)), ["B: b"], "shipped");
  // Done with the first link, left out of the second, and still left out of the third.
  const second = trip([stop("B", "b")]);
  assert.deepEqual(names(nextStops(sent, [second, first], here)), ["B: b"]);
  // All done: what the plan has left is for another truck.
  assert.deepEqual(names(nextStops([stop("C", "c")], [trip(sent, [0, 1])], left)), ["C: c"]);
});

test("a stop staff mark not done after a newer link was made is in no link: a new one has it again, also once everything has shipped", () => {
  const [A, B] = [stop("A", "a"), stop("B", "b")],
    marked = at => ({ 0: { done: null, late: null, at } }),
    old = at => trip([A, B], [], { off: true, marks: marked(at) }),
    newer = (done = []) => trip([B], done, { made: T0 + HOUR });
  assert.deepEqual(names(leftOut([], [newer(), old(T0 + 2 * HOUR)], left)), ["A: a"]);
  assert.deepEqual(names(leftOut([B], [newer(), old(T0 + 2 * HOUR)], here)), [], "taken off the plan before it left: a new link wouldn't have it");
  assert.deepEqual(names(leftOut([], [newer(), old(T0 + HOUR / 2)], left)), [], "undone before the newer link was made, which left it out for another reason");
  for (const done of [[], [0]]) assert.deepEqual(names(nextStops([], [newer(done), old(T0 + 2 * HOUR)], left)), done.length ? ["A: a"] : ["A: a", "B: b"]);
  assert.equal(planChanged([A, B], [newer(), old(T0 + 2 * HOUR)], here), true, "still in the warehouse: the plan has it, the link doesn't");
  assert.deepEqual(names(nextStops([B], [newer(), old(T0 + 2 * HOUR)], id => (id === "a" ? "shipped" : "here"))), ["A: a", "B: b"], "only that stop's items have shipped");
  const more = trip([stop("A", "a2"), B], [], { made: T0 + HOUR });
  assert.deepEqual(names(nextStops([], [more, old(T0 + 2 * HOUR)], left)), ["A: a,a2", "B: b"], "more for the same stop on the newer link: one stop");
});
