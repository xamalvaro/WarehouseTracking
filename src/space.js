// Space in square feet (BA:2): rack space (the shelf area on every level of the racks) and floor space.
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js). The floor plan's part (tenant space,
// not usable, shelves) is spaceOf in src/layout.js.
import { spaceOf } from "./layout.js";

// Rack depth: how deep one side of a rack is, front to back, in whole inches. A rack with an aisle on both sides
// is two rows back to back, each this deep.
export const MIN_DEPTH = 12,
  MAX_DEPTH = 120;
export const goodDepth = d => Number.isInteger(d) && d >= MIN_DEPTH && d <= MAX_DEPTH;

const SQIN = 144; // square inches in a square foot

// racks: [{ id, name, len, depth, levels: [{ id, name, used: [inches items take along this level, one per side] }] }]
// A level's shelf area is len × depth × sides; used is each side's inches (capped at len: an item running past the
// end doesn't make more shelf) × depth. A rack with no depth gets total, used and free of null, is named in
// `missing`, and is left out of every total. `levels` adds up levels with the same name (capitals aside) across racks,
// in the order they first appear; levels with no name are left out. `floor` is the racks' floor: len × depth × sides. Square feet are not rounded here.
export function rackSpace(racks) {
  const out = { racks: [], levels: [], total: 0, used: 0, free: 0, floor: 0, missing: [] },
    byName = new Map();
  for (const r of racks) {
    if (!goodDepth(r.depth)) {
      out.missing.push(r.name);
      out.racks.push({ id: r.id, name: r.name, depth: null, total: null, used: null, free: null, levels: [] });
      continue;
    }
    const levels = r.levels.map(l => {
      const total = (r.len * r.depth * l.used.length) / SQIN,
        used = (l.used.reduce((t, u) => t + Math.min(r.len, Math.max(0, u)), 0) * r.depth) / SQIN;
      return { id: l.id, name: l.name, total, used, free: total - used };
    });
    const row = { id: r.id, name: r.name, depth: r.depth, levels, ...sums(levels) };
    out.racks.push(row);
    out.floor += (r.len * r.depth * (r.levels[0] ? r.levels[0].used.length : 0)) / SQIN;
    // Same name, whatever the capitals, is the same level; a level with no name isn't in the per-level lines.
    levels.forEach(l => {
      const name = String(l.name || "").trim(),
        k = name.toLowerCase();
      if (!name) return;
      if (!byName.has(k)) byName.set(k, { name, ls: [] });
      byName.get(k).ls.push(l);
    });
  }
  out.levels = [...byName.values()].map(({ name, ls }) => ({ name, ...sums(ls) }));
  Object.assign(out, sums(out.racks.filter(r => r.total !== null)));
  return out;
}
const sums = rows => {
  const total = rows.reduce((t, r) => t + r.total, 0),
    used = rows.reduce((t, r) => t + r.used, 0);
  return { total, used, free: total - used };
};

// Everything on the Space card. plan: spaceOf(planItems) (null until the building's size is entered).
// floor: the building minus the racks' floor, shelves, tenant space and not usable; walkways and stage zones are floor
// space. null until the building's size and every rack's depth are entered; never below 0 (a drawing far off scale).
export function spaceReport(planItems, racks) {
  const plan = spaceOf(planItems),
    rack = rackSpace(racks);
  const floor =
    plan && !rack.missing.length
      ? Math.max(0, plan.building - plan.tenantTotal - plan.notUsableTotal - plan.shelvesTotal - rack.floor)
      : null;
  return { plan, rack, floor };
}
