// Search filters, and the empty space on the racks.
import { sectionSpan, sectionAt, bayOf, ownBays, levelsIn, allLevels } from "../../racks.js";
import { FACES, RK, FC } from "../base/racks-drawn.js";
import { TYPES, sizeOf, along, levelsAt, needsAttn, onFace } from "../base/items.js";
import { st } from "../base/state.js";

// Search filters. Several can be on at once; an item must pass all of them.
// Filters in the same group widen the list (Bottom or Top); filters in different groups narrow it (Oversize and Bottom).
// Bottom, Middle and Top go by the levels of the bay the item is in (4A).
export const lvIdx = i => levelsAt(i).findIndex(l => l.id === i.level),
  DAY = 864e5,
  today0 = () => new Date().setHours(0, 0, 0, 0);
export const FILTERS = {
  attn: { name: "Needs attention", g: "Status", test: needsAttn },
  stock: { name: "Stock items", g: "Items", test: i => i.type === "stock" },
  xl: { name: "Oversize", g: "Items", test: i => !!TYPES[i.type].sized && sizeOf(i) === "XL" },
  today: { name: "Moved today", g: "Moved", test: i => i.t >= today0() },
  old: { name: "Not moved in 30 days", g: "Moved", test: i => Date.now() - i.t > 30 * DAY },
  lb: { name: "Bottom level", g: "Level", test: i => lvIdx(i) === 0 },
  lm: {
    name: "Middle level",
    g: "Level",
    test: i => {
      const k = lvIdx(i);
      return k > 0 && k < levelsAt(i).length - 1;
    },
  },
  lt: { name: "Top level", g: "Level", test: i => lvIdx(i) === levelsAt(i).length - 1 },
  space: { name: "Empty space", g: "Space", space: true },
};
export const FGROUPS = ["Status", "Items", "Moved", "Level", "Space"];
const itemF = () => [...st.filters].filter(k => !FILTERS[k].space);
export const filtering = () => itemF().length > 0,
  spaceOn = () => st.filters.has("space");
export const matchF = i => {
  const by = {};
  itemF().forEach(k => (by[FILTERS[k].g] = by[FILTERS[k].g] || []).push(k));
  return Object.values(by).every(ks => ks.some(k => FILTERS[k].test(i)));
};
export function filterWords() {
  const f = itemF();
  if (!f.length) return spaceOn() ? "Empty space" : "";
  if (f.length === 2 && f.includes("attn") && f.includes("stock")) return "Stock items that need attention";
  return f.map(k => FILTERS[k].name).join(" · ");
}
// Free runs along one level of one rack side, wide enough for a small pallet (24 in), keeping 2 in from the neighbours.
export const GAPMIN = 24;
export function gapsOn(f, lvId) {
  const r = RK(FC(f).rack),
    its = onFace(f, lvId).sort((a, b) => a.at - b.at),
    out = [];
  let x = 0,
    first = true;
  for (const i of its) {
    const a = first ? 0 : x + 2,
      b = Math.min(i.at - 2, r.len); // empty space stops at the rack's end: never on the past-the-end stretch (P6)
    if (a >= r.len) break;
    if (b - a >= GAPMIN) out.push([a, b]);
    x = Math.max(x, i.at + along(i));
    first = false;
  }
  const a = first ? 0 : x + 2;
  if (r.len - a >= GAPMIN) out.push([a, r.len]);
  // Only in the bays that have this level (4A).
  const own = ownBays(r).length;
  return byBay(r, out).filter(
    ([a, b]) => b - a >= GAPMIN && (!own || levelsIn(r, sectionAt(r, a)).some(l => l.id === lvId)),
  );
}
// Runs [a, b] cut where a rack's uprights stand (4A), when its bay length is set: nothing stands across one.
export function byBay(r, runs) {
  if (!bayOf(r)) return runs;
  return runs.flatMap(([a, b]) => {
    const out = [];
    for (let n = sectionAt(r, a); n <= sectionAt(r, Math.max(a, b - 1)); n++) {
      const s = sectionSpan(r, n);
      out.push([Math.max(a, s.a), Math.min(b, s.b)]);
    }
    return out;
  });
}
export function gaps() {
  const out = [];
  Object.values(FACES).forEach(F =>
    allLevels(RK(F.rack)).forEach(lv =>
      gapsOn(F.id, lv.id).forEach(([a, b]) => {
        const l = levelsIn(RK(F.rack), sectionAt(RK(F.rack), a)).find(x => x.id === lv.id);
        out.push({ f: F.id, lv: l, a, b, w: b - a });
      }),
    ),
  );
  return out;
}
