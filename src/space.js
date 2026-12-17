// Space in square feet (BA:2): rack space (the shelf area on every level of the racks) and floor space.
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js). The floor plan's part (tenant space,
// not usable, shelves) is spaceOf in src/layout.js.
import { spaceOf, isMeasured } from "./layout.js";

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
    // A level only some bays have (4A, levels per bay) gives its own length (len); others run the whole rack.
    const levels = r.levels.map(l => {
      const len = l.len ?? r.len,
        total = (len * r.depth * l.used.length) / SQIN,
        used = (l.used.reduce((t, u) => t + Math.min(len, Math.max(0, u)), 0) * r.depth) / SQIN;
      return { id: l.id, name: l.name, total, used, free: total - used };
    });
    const row = { id: r.id, name: r.name, depth: r.depth, levels, ...sums(levels), ...(r.guess ? { guess: true } : {}) };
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

// Floor storage, used and free (BA:4b). loads: the items on the floor, [{ floor: "A", l, w, stacked }] (inches).
// A load takes its length × width of floor; a stacked one (sitting on another load) takes none. Per floor storage on the
// plan, by letter: its own square feet (`sqft`, from spaceOf; null until the building's size is entered, or in a
// measured plan until its own size is, and then
// `free` is null too), used, free (below 0 when loads take more than it has), and how many loads (stacked ones too).
// `used` adds up every floor storage's used and On the floor – other's (`other`, BA:4c): Floor space used. Loads on a
// letter not on the plan count nowhere.
export function floorUse(planItems, loads, plan = spaceOf(planItems)) {
  const storage = planItems
    .filter(i => i.kind === "floor")
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .map(f => {
      const on = loads.filter(l => l.floor === f.code),
        used = on.filter(l => !l.stacked).reduce((t, l) => t + l.l * l.w, 0) / SQIN,
        // A measured plan's floor storage with no size yet (BA:5a): not known, rather than 0 and overfull.
        sqft = !plan || (plan.measured && plan.floorById[f.id] === undefined) ? null : plan.floorById[f.id] || 0;
      return { code: f.code, name: f.name, sqft, used, free: sqft === null ? null : sqft - used, loads: on.length };
    });
  // On the floor – other (BA:4c): loads set down anywhere else on the floor. In no floor storage, but they take floor.
  // A pinned one (FP:2) is on the map at its pin; `away` and `awayUsed` count only the loads without a pin.
  const on = loads.filter(l => l.floor === "OTHER"),
    sq = ls => ls.filter(l => !l.stacked).reduce((t, l) => t + l.l * l.w, 0) / SQIN,
    off = on.filter(l => !l.pinned),
    other = { used: sq(on), loads: on.length, awayUsed: sq(off), away: off.length };
  return { storage, other, used: storage.reduce((t, f) => t + f.used, 0) + other.used };
}

// Everything on the Space card. plan: spaceOf(planItems) (null until the building's size is entered).
// floor: the building minus the racks' floor, shelves, tenant space and not usable; walkways and stage zones are floor
// space. null until the building's size and every rack's depth are entered, and, in a measured floor plan (BA:5a),
// every shape's size; never below 0 (a drawing far off scale).
// floorStorage: floorUse(...) for the items on the floor (loads).
// shelf (BA:6c): shelf space, rackSpace(...) of the shelves (one side each; `guess` while their levels are a guess). It
// is apart from rack space: the building split's Shelves row is the shelves' floor, from the floor plan, as before.
export function spaceReport(planItems, racks, loads = [], shelves = []) {
  const plan = spaceOf(planItems),
    rack = rackSpace(racks),
    shelf = rackSpace(shelves),
    floorStorage = floorUse(planItems, loads, plan);
  const floor =
    plan && !rack.missing.length && !plan.missing.length
      ? Math.max(0, plan.building - plan.tenantTotal - plan.notUsableTotal - plan.shelvesTotal - rack.floor)
      : null;
  return { plan, rack, floor, floorStorage, shelf };
}

// The Space card's numbers as shown (BA:2b): whole square feet, rounded so every table adds up, the same numbers on
// the card and in the Excel file's Space sheet. report: spaceReport(...).
// - Every row is rounded; a total adds up the rounded rows above it, and floor space is what's left of the rounded
//   building after the rounded rows below it, so the split adds up to the building.
// - A rack level's free is its rounded total minus its rounded used; a rack adds up its levels' rounded numbers, and
//   the rack Total adds up the racks'.
// - Shares (`of`: of the building, `usedOf`: of the shelf area) are fractions (0.6 is 60%). `of` is over the exact
//   building: from the exact square feet for a tenant or not usable area, and from the shown square feet for the
//   split rows and the totals (what they are worked out from). `usedOf` is from the exact numbers.
// building, split, tenant and notUsable are null until the building's size is entered. A split row's sqft is null
// while some rack's depth is missing (floor space and racks can't be worked out). A rack with no depth has
// `missing: true` and no numbers. `over`: the rows other than floor space add up to more than the building.
// - Floor storage (BA:4b): a row per floor storage (sqft and free null until the building's size is entered; free is
//   its rounded sqft minus its rounded used, below 0 when overfull) and floorUsed, Floor space used, adding up the
//   rows' rounded used, with its share of the building (null without the size). `other` (BA:4c): On the floor –
//   other's rounded used and how many loads, null when none is there; its used is in floorUsed too.
// - freeFloor (BA:5b): see below.
// - Shelf space (BA:6c): `shelves` and `shelfTotal`, rounded as the racks are; a shelf whose levels are still a guess
//   has `guess: true`.
export function shownSpace({
  plan: sp,
  rack: rk,
  floor,
  floorStorage = { storage: [], other: { used: 0, loads: 0 }, used: 0 },
  shelf: sh = rackSpace([]),
}) {
  const R = Math.round,
    of = n => (n === null ? null : sp.building > 0 ? n / sp.building : 0),
    usedOf = r => (r.total > 0 ? r.used / r.total : 0),
    table = rows => {
      const shown = rows.map(r => ({ name: r.name, sqft: R(r.sqft), of: of(r.sqft) })),
        total = shown.reduce((t, r) => t + r.sqft, 0);
      return { rows: shown, total, of: of(total) };
    };
  // measured: a measured floor plan (BA:5a); notMeasured: its shapes with no size yet (floor space waits for them);
  // toCheck: sizes worked out from the drawing, not checked yet.
  const out = { building: null, split: null, over: false, tenant: null, notUsable: null, measured: false, notMeasured: [], toCheck: [] };
  if (sp) {
    out.measured = !!sp.measured;
    out.notMeasured = sp.missing || [];
    out.toCheck = sp.guess || [];
    out.building = { lengthFt: sp.lengthFt, widthFt: sp.widthFt, sqft: R(sp.building) };
    out.tenant = table(sp.tenant);
    out.notUsable = table(sp.notUsable);
    const rest = [
      { name: "Racks", sqft: rk.missing.length ? null : R(rk.floor) },
      { name: "Shelves", sqft: R(sp.shelvesTotal) },
      { name: "Tenant space", sqft: out.tenant.total },
      { name: "Not usable", sqft: out.notUsable.total },
    ];
    const left = floor === null ? null : R(sp.building) - rest.reduce((t, r) => t + r.sqft, 0);
    out.over = left !== null && left < 0;
    out.split = [{ name: "Floor space", sqft: left === null ? null : Math.max(0, left) }, ...rest].map(r => ({
      ...r,
      of: of(r.sqft),
    }));
  }
  const level = l => {
      const total = R(l.total),
        used = R(l.used);
      return { id: l.id, name: l.name, total, used, free: total - used, usedOf: usedOf(l) };
    },
    // A row per rack (or shelf), adding up its levels' rounded numbers; the Total adds up the rows'.
    rows = space => {
      const list = space.racks.map(r => {
          if (r.total === null) return { id: r.id, name: r.name, missing: true };
          const levels = r.levels.map(level),
            total = levels.reduce((t, l) => t + l.total, 0),
            used = levels.reduce((t, l) => t + l.used, 0);
          return {
            id: r.id, name: r.name, missing: false, total, used, free: total - used, usedOf: usedOf(r), levels,
            ...(r.guess ? { guess: true } : {}),
          };
        }),
        shown = list.filter(r => !r.missing),
        total = shown.reduce((t, r) => t + r.total, 0),
        used = shown.reduce((t, r) => t + r.used, 0);
      return { list, total: shown.length ? { total, used, free: total - used, usedOf: usedOf(space) } : null };
    };
  const rr = rows(rk),
    ss = rows(sh);
  out.racks = rr.list;
  out.rackTotal = rr.total;
  out.shelves = ss.list;
  out.shelfTotal = ss.total;
  out.levels = rk.levels.map(l => ({ name: l.name, usedOf: usedOf(l) }));
  out.missing = rk.missing;
  out.storage = floorStorage.storage.map(f => {
    const sqft = f.sqft === null ? null : R(f.sqft),
      used = R(f.used);
    return {
      code: f.code, name: f.name, sqft, used, free: sqft === null ? null : sqft - used, loads: f.loads,
      usedOf: sqft === null ? null : f.sqft > 0 ? f.used / f.sqft : 0,
    };
  });
  const ot = floorStorage.other || { used: 0, loads: 0 };
  out.other = ot.loads
    ? { used: R(ot.used), loads: ot.loads, awayUsed: R(ot.awayUsed ?? ot.used), away: ot.away ?? ot.loads }
    : null;
  const fu = out.storage.reduce((t, f) => t + f.used, 0) + (out.other ? out.other.used : 0);
  out.floorUsed = { sqft: fu, of: sp ? of(fu) : null };
  // Free floor (BA:5b): floor space less floor space used, never below 0; null while floor space isn't known, with why
  // (the Space card's reason): "building" (its size not entered), "sizes" (a measured plan's shape with no size), "depth"
  // (a rack's depth). other: On the floor – other's used and loads (taken off, but on no place on the plan), or null.
  const fs = out.split && out.split[0].sqft;
  out.freeFloor = {
    sqft: fs === null || fs === undefined ? null : Math.max(0, fs - fu),
    why: !sp ? "building" : fs !== null ? null : out.notMeasured.length ? "sizes" : "depth",
    other: out.other,
  };
  return out;
}

// A sketch floor plan shows no square feet of the building, tenant areas or floor space (SU:3b): its shapes are only
// dragged to look right, so numbers from them mislead. The plan everything square feet come from: on a sketch, the walls
// without their real size, so every one of those numbers is "not known" (spaceOf gives null, floor storage no size,
// and nothing looks full); rack and shelf space come from their own lengths and depths, and stay. A measured floor plan
// comes back as it is.
export const countedPlan = items =>
  isMeasured(items)
    ? items
    : items.map(i => (i.kind === "building" && ("lengthFt" in i || "widthFt" in i) ? (({ lengthFt, widthFt, ...w }) => w)(i) : i));
// The words a sketch floor plan shows where square feet would be (SU:3b).
export const MEASURE_WORDS = "Measure your map to see floor and building square feet.";

// Free floor's words (BA:5b), from shownSpace(...): `total`, "about" on a sketch plan, or why it isn't known; `other`,
// when loads are on the floor – other without a pin (FP:2) and the total is known: that they are taken off though not on
// the map ("" if not). A pinned load is taken off at its pin on the map.
export function freeFloorWords(S) {
  const F = S.freeFloor,
    n = v => v.toLocaleString("en-US");
  // A sketch floor plan (SU:3b; S.sketch is set by whoever made S from a sketch): no square feet.
  if (S.sketch) return { total: "Free floor: measure your map to see it", other: "" };
  return {
    total:
      F.sqft !== null
        ? `${S.measured ? "" : "about "}${n(F.sqft)} sq ft free floor`
        : F.why === "building"
          ? "Free floor: building size not entered"
          : F.why === "sizes"
            ? "Free floor needs every size"
            : "Free floor needs every rack's depth",
    other:
      F.other && F.other.away && F.sqft !== null
        ? `Less ${n(F.other.awayUsed)} sq ft for ${F.other.away === 1 ? "1 load" : `${n(F.other.away)} loads`} on the floor – other (not on the map)`
        : "",
  };
}
// A floor storage's row in the Empty space list (BA:5b): its free square feet, "about" on a sketch plan; overfull says
// by how much; null size: not known yet. row: one of shownSpace(...).storage.
export function storageFreeWords(row, measured) {
  if (row.sqft === null) return "size not known yet";
  const a = measured ? "" : "about ";
  return row.free < 0
    ? `overfull by ${a}${(-row.free).toLocaleString("en-US")} sq ft`
    : `${a}${row.free.toLocaleString("en-US")} sq ft free`;
}
