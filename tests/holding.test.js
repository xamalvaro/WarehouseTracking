// What holds the load in place, and what is too heavy for the liftgate (src/app/truck/holding.js), against
// docs/specs/truck-weight.md: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRUCKS } from "../src/packer.js";
import { holdLines, holdSheetHtml, holdingOf } from "../src/app/truck/holding.js";

const { box26, trailer53 } = TRUCKS;
// Pallets two abreast from `x` inches on: [weight, stop] each.
const load = (truck, x, list, byHand) =>
  holdingOf({
    truck,
    placed: list.map((_, k) => ({ id: `p${k}`, x: x + 48 * (k >> 1), l: 48 })),
    items: list.map(([weight, stop], k) => ({ id: `p${k}`, weight, stop })),
    stops: [...new Set(list.map(([, stop]) => stop))].filter(Boolean),
  }, byHand);
const eight = Array.from({ length: 8 }, (_, k) => [1125, k < 4 ? "far" : "near"]);
const lines = h => holdLines(h).map(l => `${l.head} | ${l.say}`);

test("holding: a load at the front wall has no bar in front; one slid back has, and says for which axle", () => {
  assert.equal(load(box26, 0, eight).front, null);
  assert.deepEqual(lines(load(box26, 33, eight)), [
    "Bar at 2 ft 9 in from the front wall | In front of items 1 and 2: the load starts here, to take weight off the front axle.",
    "Bar at 18 ft 9 in from the front wall | Behind items 7 and 8. Move it up after each stop.",
    "Straps rated for 4,500 lbs in all | Half of the 9,000 lbs on the truck. The rating is on the strap's label.",
  ]);
  assert.equal(load(trailer53, 33, Array(20).fill([2000])).front.axle, "drive axles");
  // Items were moved by a person: the load may start there because of that, whatever the axles would be.
  assert.match(lines(load(box26, 33, eight, true))[0], /the load starts here\.$/);
  assert.match(lines(load(box26, 33, [[500]]))[0], /In front of item 1: the load starts here\.$/);
});
test("holding: a bar behind only with floor left there, moved up only with more than one stop on the truck", () => {
  const full = load({ ...box26, l: 240 }, 0, Array(10).fill([100]));
  assert.deepEqual([full.front, full.back], [null, null]);
  assert.deepEqual(load(box26, 0, [[500], [500], [500]]).back, { at: 96, items: [3], moves: false });
});
test("holding: straps for half the weight, up to the next 100; a missing weight is said, never counted as 0", () => {
  const strap = list => lines(load(box26, 0, list)).at(-1);
  assert.match(strap([[1000], [1001]]), /^Straps rated for 1,100 lbs in all/);
  assert.match(strap([[1000], [1000]]), /^Straps rated for 1,000 lbs in all/);
  assert.match(strap([[1000], [undefined]]), /^Straps rated for at least 500 lbs in all \| Half of the 1,000 lbs entered so far: 1 item has no weight\./);
  assert.equal(strap([[undefined], [undefined]]), "Straps: can't tell | The items have no weight entered.");
  assert.ok(!/0 lbs/.test(holdSheetHtml(load(box26, 0, [[undefined]]))));
  assert.equal(holdingOf({ truck: box26, placed: [], items: [] }), null);
});
test("holding: at the liftgate's limit is fine, a pound more isn't; 0, a trailer's usual one, says nothing", () => {
  const lift = (truck, list = [[3000], [3001], [undefined]]) => load(truck, 0, list).lift;
  assert.deepEqual(lift(box26), { max: 3000, ids: ["p1"], items: [2] });
  assert.deepEqual(lift({ ...box26, liftgate: 2999 }).items, [1, 2]);
  assert.deepEqual([lift({ ...box26, liftgate: 0 }), lift(trailer53)], [null, null]);
  assert.deepEqual(lift({ ...trailer53, liftgate: 2500 }).items, [1, 2]);
  assert.match(holdSheetHtml(load(box26, 0, [[3001], [3002]])), /Too heavy for the liftgate \(3,000 lbs\):<\/b> 1, 2\. Use a dock or a forklift\./);
});
