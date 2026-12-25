// Our trucks and saved plans (TP:6): the sums in src/ourtrucks.js. Run with:  npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRUCKS, LIMITS, WELL_L } from "../src/packer.js";
import { AXLES } from "../src/axles.js";
import { AXLE_LIMITS, BETWEEN_MIN, PLAN_ITEMS_MAX, PLAN_NAME_MAX, TRUCKS_MAX, TRUCK_NAME_MAX, axleBoxes, axleProblem, axlesOf, changesTo, goneSince, liftgateOf, liftgateProblem, LIFTGATE_MAX, nameKey, numbersTo, ownLiftgate, placesDoc, placesFrom, planTruckDoc, samePlan, truckDoc, truckFrom, wellsProblem } from "../src/ourtrucks.js";

const plan = (o = {}) => ({ truck: TRUCKS.box26, by: "job", order: ["a", "b", "c"], stackOn: ["1", "2"], ...o });

test("a truck goes to the database and comes back the same; one with sizes no truck has is left out", () => {
  const t = { ...TRUCKS.trailer53, name: "Reefer 1", l: 600 };
  assert.deepEqual(truckFrom(truckDoc(t)), t);
  for (const bad of [null, {}, { ...truckDoc(t), doorH: 200 }, { ...truckDoc(t), name: " " }]) assert.equal(truckFrom(bad), null);
  assert.equal(nameKey("  Box  Truck 2 "), nameKey("box truck 2"));
});
test("axle numbers: typed, saved and back the same; the usual ones aren't a truck's own, but a plan's copy says them", () => {
  assert.deepEqual([axleBoxes("box").boxApart, axleBoxes("box").boxRear, axleBoxes("trailer").trailerApart], [271, 200, 455]);
  for (const [kind, id, typed, want] of [
    ["box", "box26", { frontMax: 12000, boxApart: 250, boxRear: 190 }, { front: -60, rear: 190, max: { front: 12000, rear: 19000 } }],
    ["trailer", "trailer53", { driveEmpty: 15000, trailerApart: 400 }, { rear: 436, empty: { steer: 11000, drive: 15000, trailer: 10000 } }],
  ]) {
    const boxes = { ...axleBoxes(kind), ...typed }, t = { ...TRUCKS[id], axles: axlesOf(kind, boxes) };
    assert.deepEqual(t.axles, { ...AXLES[id], ...want });
    assert.deepEqual(axleBoxes(kind, t.axles), boxes);
    // The database gives a map's keys back in the alphabet's order.
    const back = JSON.parse(JSON.stringify(truckDoc(t)), (_, v) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort()) : v));
    assert.equal(JSON.stringify(truckFrom(back)), JSON.stringify(t));
    assert.ok(!samePlan(plan({ truck: t }), plan({ truck: TRUCKS[id] }), [], []));
    assert.equal(axlesOf(kind, axleBoxes(kind)), undefined);
    assert.deepEqual(planTruckDoc(TRUCKS[id]).axles, AXLES[id]);
    assert.deepEqual(truckFrom(planTruckDoc(TRUCKS[id])), TRUCKS[id]);
  }
  assert.equal(truckFrom({ ...truckDoc(TRUCKS.trailer53), axles: AXLES.box26 }), null, "the other kind's axles");
});
test("axle numbers no truck has are refused in words, and only what changed is sent", () => {
  const say = o => axleProblem("box", { ...axleBoxes("box"), ...o });
  assert.equal(say({}), null);
  assert.deepEqual(say({ frontMax: 999 }), { bad: ["frontMax"], words: "Front axle limit: whole pounds from 1,000 to 60,000." });
  assert.deepEqual(say({ boxApart: 270.5 }), { bad: ["boxApart"], words: "Front to rear wheels: whole inches from 100 to 400." });
  assert.deepEqual(say({ rearEmpty: 19000 }), { bad: ["rearEmpty"], words: "Rear axle, empty: this must be less than its limit." });
  const { box26, trailer53 } = AXLES, more = { ...box26, max: { ...box26.max, rear: 20000 } };
  assert.deepEqual([changesTo(more, more), changesTo(undefined, more), changesTo(box26, more), changesTo(more, undefined)], [undefined, more, { max: { rear: 20000 } }, null]);
  assert.deepEqual(changesTo(box26, trailer53).max, { front: null, rear: null, ...trailer53.max });
});
test("a liftgate limit goes to the database and back; the usual one isn't a truck's own, but a plan's copy says it", () => {
  const t = { ...TRUCKS.box26, liftgate: 1250 };
  assert.deepEqual(truckFrom(truckDoc(t)), t);
  assert.deepEqual(truckFrom(truckDoc({ ...t, liftgate: 0 })), { ...t, liftgate: 0 });
  assert.ok(!samePlan(plan({ truck: t }), plan(), [], []));
  assert.deepEqual([ownLiftgate("box", 3000), ownLiftgate("box", 0), ownLiftgate("trailer", 0)], [undefined, 0, undefined]);
  assert.deepEqual([planTruckDoc(TRUCKS.box26).liftgate, planTruckDoc(TRUCKS.trailer53).liftgate, liftgateOf(t)], [3000, 0, 1250]);
  assert.deepEqual(truckFrom(planTruckDoc(t)), t);
  assert.equal(truckFrom({ ...truckDoc(t), liftgate: 10001 }), null);
  // An older app made a trailer with a limit of 3,000 a box truck, where that is the usual one: a trailer again, it goes.
  const box = truckDoc(truckFrom({ ...truckDoc(TRUCKS.box26), liftgate: 3000 }));
  assert.deepEqual([numbersTo(box, box), numbersTo(box, { ...box, kind: "trailer" }), numbersTo(null, box), numbersTo(box, { ...box, liftgate: 0 })], [{}, { liftgate: null }, {}, { liftgate: 0 }]);
  assert.deepEqual([0, 10000].map(liftgateProblem), ["", ""]);
  for (const n of [NaN, -1, 10001, 99.5]) assert.equal(liftgateProblem(n), "Liftgate limit: whole pounds from 0 to 10,000. 0 means no liftgate.");
});
test("a van (SV:2) goes to the database and back; it always says its axles and the room between its wheel wells", () => {
  const { sprinter2500, sprinter3500 } = TRUCKS,
    own = { ...sprinter2500, name: "White Sprinter", between: 50, axles: axlesOf("van", { ...axleBoxes("van"), vanRear: 110, vanFrontMax: 4000 }) };
  assert.deepEqual([own.axles.front, own.axles.rear, own.axles.max.front], [-60, 110, 4000]);
  for (const t of [own, sprinter2500]) for (const doc of [truckDoc, planTruckDoc]) assert.deepEqual(truckFrom(doc(t)), t);
  // Whether a plan uses its side door (SV:4) is on the plan's copy only, always, and is a change to save.
  assert.deepEqual([planTruckDoc(own).sideDoor, planTruckDoc(own, true).sideDoor, "sideDoor" in truckDoc(own), "sideDoor" in planTruckDoc(TRUCKS.box26, true)], [false, true, false, false]);
  assert.ok(samePlan(plan({ sideDoor: false }), plan(), [], []) && !samePlan(plan({ sideDoor: true }), plan(), [], []));
  // Two usual vans, one kind: the 3500 comes back with its own axle numbers, not the 2500's.
  const back = truckFrom(planTruckDoc(sprinter3500));
  assert.deepEqual([back.axles, back.between, truckDoc(back)], [AXLES.sprinter3500, 39, truckDoc(sprinter3500)]);
  assert.ok(samePlan(plan({ truck: back }), plan({ truck: sprinter3500 }), [], []) && !samePlan(plan({ truck: { ...own, between: 49 } }), plan({ truck: own }), [], []));
  assert.equal(liftgateOf(own), 0);
  // An older app leaves out a truck with no whole number for its liftgate. It must still see one in a plan.
  assert.deepEqual([truckDoc(own).liftgate, "liftgate" in planTruckDoc(own)], [false, false]);
  const doc = truckDoc(own), box = truckDoc({ ...TRUCKS.box26, name: own.name });
  for (const bad of [{ between: undefined }, { between: 23 }, { between: 71 }, { l: 120 }, { axles: { ...doc.axles, rear: 210 } }]) assert.equal(truckFrom({ ...doc, ...bad }), null, JSON.stringify(bad));
  assert.deepEqual([wellsProblem({ ...own, between: 70 }, 156), wellsProblem({ ...own, between: 71 }, 110).bad, wellsProblem(own, 157).bad], [null, ["between"], ["vanRear"]]);
  assert.deepEqual(numbersTo(box, doc), { axles: doc.axles, liftgate: false, between: 50 });
  assert.deepEqual(numbersTo(doc, box), { axles: null, liftgate: null, between: null });
  assert.deepEqual(numbersTo(doc, { ...doc, between: 49 }), { between: 49 });
});
test("a plan has changed when a person changed it, not when an item shipped or a stop went or came", () => {
  const same = (o, keys = ["a", "b", "c"], ids = ["1", "2", "3"]) => samePlan(plan(), plan(o), keys, ids);
  assert.ok(same({}));
  assert.ok(same({ stackOn: ["2", "1"] }));
  assert.ok(same({ order: ["a", "c", "d"] }, ["a", "c", "d"]), "b went and d came");
  assert.ok(same({ stackOn: ["1"] }, undefined, ["1", "3"]), "2 shipped");
  for (const o of [{ order: ["b", "a", "c"] }, { stackOn: ["1"] }, { stackOn: ["1", "2", "3"] }, { order: ["c", "a", "b"] }, { by: "customer" }, { truck: TRUCKS.trailer53 }, { truck: { ...TRUCKS.box26, h: 90 } }])
    assert.ok(!same(o), JSON.stringify(o));
});
test("places held by hand go to the database and come back the same, and moving one is a change", () => {
  const held = { at: [{ id: "1", x: 0, y: 12, l: 48, w: 40, turned: true, on: null, hand: true }, { id: "2", x: 0, y: 12, l: 48, w: 40, turned: false, on: "1", hand: false }], off: { 3: "hand" } },
    same = (a, b, ids = ["1", "2", "3"]) => samePlan(plan({ held: a }), plan({ held: b }), ["a", "b", "c"], ids),
    moved = { ...held, at: [held.at[0], { ...held.at[1], x: 3 }] };
  assert.deepEqual(placesFrom(placesDoc(held)), held);
  assert.deepEqual(placesFrom({ at: ["1/2", "a/0/1/1/0/0//x"], off: ["hand"] }), { at: [], off: {} });
  assert.ok(same(held, structuredClone(held)) && same(null, undefined) && !same(held, null) && !same(held, moved));
  assert.ok(same(held, moved, ["1", "3"]), "2 shipped");
});
test("what has left a plan is said: shipped, or no longer on this phone at all", () => {
  const its = { a: {}, b: { shippedAt: 1 }, c: { shippedAt: 2 } }, say = ids => goneSince(ids, id => its[id]);
  assert.equal(say(["a"]), "");
  assert.equal(say(["a", "b"]), "1 item has shipped since");
  assert.equal(say(["a", "b", "c"]), "2 items have shipped since");
  assert.equal(say(["b", "x"]), "2 items have shipped or been deleted since");
});
test("firestore.rules has the same limits", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  for (const [k, max] of [["l", "720"], ["w", "120"], ["h", "132"], ["doorW", "t.w"], ["doorH", "t.h"], ["maxLbs", "100000"]])
    assert.ok(rules.includes(`whole(t.${k}, ${LIMITS[k][0]}, ${max})`), k);
  const { max, empty, maxTotal, box, trailer, van } = AXLE_LIMITS;
  for (const [what, range] of [["a.max[k]", max], ["a.empty[k]", empty], ["a.maxTotal", maxTotal], ["a.rear", box.rear], ["a.rear - a.front", box.apart], ["a.front", trailer.front], ["a.rear - a.front", trailer.apart], ["a.max.front", van.max], ["a.max.rear", van.max], ["a.maxTotal", van.maxTotal], ["a.rear", van.rear], ["a.rear - a.front", van.apart]])
    assert.ok(["num", "whole"].some(f => rules.includes(`${f}(${what}, ${range.join(", ")})`)), what);
  assert.deepEqual([LIMITS.l[1], LIMITS.w[1], LIMITS.h[1], LIMITS.maxLbs[1]], [720, 120, 132, 100000]);
  for (const [k, [min, max]] of Object.entries(van)) assert.ok(min >= (box[k] || AXLE_LIMITS[k])[0] && max <= (box[k] || AXLE_LIMITS[k])[1], `an older app takes a van for a box truck: ${k}`);
  for (const w of [`whole(t.between, ${BETWEEN_MIN}, t.w)`, `t.axles.rear + ${WELL_L / 2} <= t.l`, `whole(t.liftgate, 0, ${LIFTGATE_MAX})`, `str(t.name, 1, ${TRUCK_NAME_MAX})`, `d.trucks.size() <= ${TRUCKS_MAX}`, `str(d.name, 1, ${PLAN_NAME_MAX})`, `d.ids.size() <= ${PLAN_ITEMS_MAX}`]) assert.ok(rules.includes(w), w);
});
