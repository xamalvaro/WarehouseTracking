// Our trucks and saved plans (TP:6): the sums in src/ourtrucks.js. Run with:  npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRUCKS, LIMITS } from "../src/packer.js";
import { PLAN_ITEMS_MAX, PLAN_NAME_MAX, TRUCKS_MAX, TRUCK_NAME_MAX, goneSince, nameKey, placesDoc, placesFrom, samePlan, truckDoc, truckFrom } from "../src/ourtrucks.js";

const plan = (o = {}) => ({ truck: TRUCKS.box26, by: "job", order: ["a", "b", "c"], stackOn: ["1", "2"], ...o });

test("a truck goes to the database and comes back the same; one with sizes no truck has is left out", () => {
  const t = { ...TRUCKS.trailer53, name: "Reefer 1", l: 600 };
  assert.deepEqual(truckFrom(truckDoc(t)), t);
  for (const bad of [null, {}, { ...truckDoc(t), doorH: 200 }, { ...truckDoc(t), name: " " }]) assert.equal(truckFrom(bad), null);
  assert.equal(nameKey("  Box  Truck 2 "), nameKey("box truck 2"));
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
    assert.ok(rules.includes(`t.${k} is int && num(t.${k}, ${LIMITS[k][0]}, ${max})`), k);
  assert.deepEqual([LIMITS.l[1], LIMITS.w[1], LIMITS.h[1], LIMITS.maxLbs[1]], [720, 120, 132, 100000]);
  for (const w of [`str(t.name, 1, ${TRUCK_NAME_MAX})`, `d.trucks.size() <= ${TRUCKS_MAX}`, `str(d.name, 1, ${PLAN_NAME_MAX})`, `d.ids.size() <= ${PLAN_ITEMS_MAX}`]) assert.ok(rules.includes(w), w);
});
