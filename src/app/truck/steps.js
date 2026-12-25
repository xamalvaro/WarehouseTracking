// Loading step by step (TP:5), the sums and the words: which item is next, and where it goes, as a person says it.
// No page and no Firebase here, so tests/loading.test.js checks it, and the printed sheet (sheet.js) uses the same words.

import { overAtEnds } from "../../axles.js";
import { clearOfWells } from "../../packer.js";
import { wordsFor } from "./van-words.js";

// "10 ft 6 in", "9 in", "10 ft".
export function feetWords(inches) {
  const n = Math.round(inches),
    ft = Math.floor(n / 12),
    left = n % 12;
  return [ft && `${ft} ft`, (left || !ft) && `${left} in`].filter(Boolean).join(" ");
}
// How far from the front wall a load starts, in inches. placed: as packTruck hands them back.
export const startOf = placed => (placed.length ? Math.min(...placed.map(p => p.x)) : 0);
// Left and right are as seen facing the front wall from the doors, which is how a loader stands: y counts from the left
// wall. An item against a wall is on that side; any other is in the middle when it is nearly as far from both walls.
function sideWords(p, truck) {
  const left = p.y,
    right = truck.w - p.y - p.w;
  if (left > 0 && right > 0 && Math.abs(left - right) < truck.w / 4) return "Middle";
  return left <= right ? "Left side" : "Right side";
}
// Where an item goes. p: a placed item (src/packer.js). under: the number of the item it goes on, when it goes on one.
// short: for the printed sheet, where a line has less room, and says when it goes in by the side door (SV:4).
export function putWords(p, truck, under, short = false) {
  const door = short && p.via,
    said = words => (door ? `Side door: ${words[0].toLowerCase()}${words.slice(1)}` : words);
  if (p.on !== null) return said(`On top of ${under}`);
  const wall = wordsFor(truck, "front wall"),
    from = p.x ? `${feetWords(p.x)} from ${short ? wall.replace(" wall", "") : `the ${wall}`}` : `against the ${wall}`;
  return said(`${sideWords(p, truck)}, ${from}`);
}
// Which way round it stands; "" for a square one, which has no long side.
export const wayWords = (p, truck) =>
  p.l === p.w ? "" : wordsFor(truck, `Long side ${p.l > p.w ? "along" : "across"} the truck`);

// Where the loading is. loads: the plan's items in loading order. done: the ids loaded. gone: whether an item can't be
// loaded any more (shipped, off the list, on hold).
// What is loaded stays where it is, so the steps only ever go on from the last item loaded: one that couldn't be loaded
// when its turn came isn't offered again later, when others may stand in its way. Nor is one meant to go on top of an
// item that isn't on the truck.
// Returns the items there are steps for, the one to load now (null when all are loaded), and the ones not gone that
// have no place in this plan any more.
export function stepsOf(loads, done, gone) {
  const isDone = new Set(done),
    last = loads.findLastIndex(p => isDone.has(p.id)),
    ok = new Set(),
    steps = [],
    noPlace = [];
  loads.forEach((p, k) => {
    const here = isDone.has(p.id) || !gone(p.id);
    if (isDone.has(p.id) || (here && k > last && (p.on === null || ok.has(p.on)))) {
      ok.add(p.id);
      steps.push(p);
    } else if (here) noPlace.push(p);
  });
  return { steps, now: steps.find(p => !isDone.has(p.id)) || null, noPlace };
}

// A new plan taken up part way: what is loaded and goes in the same place in it counts as loaded, as far as the first
// item that doesn't. Returns those (`done`) and the loaded items that go somewhere else now or nowhere (`off`), which
// have to come off first.
export function carryOver(was, done, loads) {
  const old = new Map(was.filter(p => done.includes(p.id)).map(p => [p.id, p])),
    same = p => old.has(p.id) && ["x", "y", "z", "l", "w", "h"].every(k => old.get(p.id)[k] === p[k]),
    end = loads.findIndex(p => !same(p)),
    keep = (end < 0 ? loads : loads.slice(0, end)).map(p => p.id);
  return { done: keep, off: done.filter(id => !keep.includes(id)) };
}

// A new plan packed part way, moved to start where the one being loaded does (WD:4): how far a load is slid changes with
// its weight, and an inch of difference would have everything loaded come off. Only where it fits, off the wheel wells, and no axle is over
// by more than in the plan as packed.
// was: the places of the plan being loaded. trip: { truck, placed, items, stops }, the new plan. Returns its places.
export function sameStart(was, trip) {
  const { truck, placed } = trip,
    by = startOf(was) - startOf(placed),
    ends = overAtEnds(trip),
    over = slide => Math.max(0, ...Object.values(ends(slide))),
    fits = placed.every(p => p.x + by + p.l <= truck.l) && clearOfWells(truck, placed, by);
  return fits && over(by) <= over(0) ? placed.map(p => ({ ...p, x: p.x + by })) : placed;
}

// The numbers of the items that go in by the side door, said beside it in the drawings from above; "" when none does.
export const doorNumbers = loads => {
  const via = loads.filter(p => p.via).map(p => p.n);
  return via.sort((a, b) => a - b).join(", ");
};

// ---------- The numbers in the drawings from above, on the page and on the sheet ----------
const LEAST = 7; // pixels: smaller than this a number can't be read, and is left off
// A number's size in the drawing's inches, small enough to stay inside its item (standard 21); 0 when too small to
// read. px: pixels on screen per inch. word: its size in pixels where there is room.
export function numberSize(n, w, h, px, word) {
  const size = Math.min(word / px, (w * 0.8) / (String(n).length * 0.68), h * 0.7);
  return size * px < LEAST ? 0 : size;
}
// What each item's number says from above, by id. A stack's numbers go on what is on top, the bottom one first
// ("4+5"): whatever is under it is covered there, and says nothing. loads: { id, n, on }.
export function numbersAbove(loads) {
  const at = new Map(loads.map(p => [p.id, p])),
    under = new Set(loads.map(p => p.on)),
    all = p => (at.has(p.on) ? `${all(at.get(p.on))}+${p.n}` : `${p.n}`);
  return new Map(loads.filter(p => !under.has(p.id)).map(p => [p.id, all(p)]));
}
