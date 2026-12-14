// The warehouse floor plan as data, so racks, shelves and areas can be moved in the app
// instead of being changed in code. Everything here is pure (no Firebase, no page), so it is unit-tested.
//
// A floor plan is { v: PLAN_VERSION, items: [...] }. Every item is a rectangle: { id, kind, name, x, y, w, h, ... }.
// Kinds:
//   building  the outer walls (exactly one). Can carry the building's real size, lengthFt (left to right, along the
//             back wall) and widthFt (back wall to front), entered by an admin; square feet come from it (spaceOf).
//             measured: true makes it a measured floor plan (ADR 0012, below); otherwise it's a sketch floor plan.
//   area      a named space: tenant areas (filled, with a color) or zones like Office space (outlined)
//   rack      where a rack stands. Its length, levels and aisle letters are in the rack setup (src/racks.js);
//             in a sketch floor plan the drawing's size is separate from the rack's real length.
//   shelf     a shelf drawn on the floor
//   stage     a stage zone
//   floor     floor storage: where loads of any size are set down on the floor (BA:3). Known by its letter, `code`
//             ("A", shown as "Floor A"): given when it's added, never changed (ADR 0010). Its name can change.
//   dock      a loading door (Dock 1, 2, ... in the order they appear here)
//   label     free text on the floor ("Floor text" on screen: a label is also a printed sticker)
//
// A measured floor plan (BA:5a, ADR 0012): the walls take the building's real shape, so one foot is the same distance
// across and down (feetPerUnit). Areas, floor storage, shelves and stage zones (SIZED) store their real size,
// lengthFt (left to right) and widthFt (back wall to the front), and their drawn size comes from it (measure); racks
// take theirs from the rack setup (length, depth × sides). Those sizes are typed, never dragged; places are rough.
// ftGuess: true marks a size worked out from the drawing when the plan was turned measured ("check this").

import { DEFAULT_RACK_SETUP, buildRacks } from "./racks.js";
import { COPY } from "./copy.js";

export const KINDS = {
  rack: "Rack", shelf: "Shelf", stage: "Stage zone", area: "Area", floor: "Floor storage", dock: "Loading zone", label: "Floor text", building: "Warehouse walls"
};
export const MIN = 6, MAX_ITEMS = 400, LIMIT = 4000;
// The kinds that have a real size of their own in a measured floor plan.
export const SIZED = new Set(["area", "floor", "shelf", "stage"]);

// The floor plan's format. 2 since BA:3 (floor storage), 3 since BA:5a (measured floor plans: lengthFt, widthFt and
// ftGuess on shapes, measured on the walls). An app from before drops what it doesn't know when it reads the plan, so
// the database refuses its saves (firestore.rules, validPlan) instead of letting it wipe them without anyone knowing.
// Raise it, and the rule with it, whenever a new kind or field is added.
export const PLAN_VERSION = 3;

// The built-in plan is GK's, measured (Alvaro, 2026-12-09; docs/specs/boss-additions.md): the walls are 195 × 175 ft,
// drawn 950 units across, so one foot is 950 / 195 units both ways. Places are rough (from the old drawing, kept
// apart); sizes are real. 38 ft 1 in is 38.08. Racks are drawn 50 in deep a side; their real depth is in the rack setup.
const U = 950 / 195,
  WX = 78,
  WY = 52,
  r2 = v => Math.round(v * 100) / 100;
// A shape placed at (x, y) feet from the back-left corner, l × w feet.
const at = (x, y, l, w) => ({ x: r2(WX + x * U), y: r2(WY + y * U), w: r2(l * U), h: r2(w * U) });
const sized = (x, y, l, w) => ({ ...at(x, y, l, w), lengthFt: l, widthFt: w });
const zone = { fill: false, color: "#8a9499" };
const DOCK_Y = r2(WY + 132.4 * U - 7); // the docks stand at the top edge of Truck pickup, as drawn before
export const GK_LAYOUT = {
  v: PLAN_VERSION,
  items: [
    { id: "WALL", kind: "building", name: "Warehouse walls", x: WX, y: WY, w: 950, h: r2(175 * U), lengthFt: 195, widthFt: 175, measured: true },
    { id: "OFF", kind: "area", name: "Office space", ...sized(0.2, 132.4, 62.7, 42.5), ...zone },
    { id: "TRK", kind: "area", name: "Truck pickup", ...sized(134.7, 132.4, 60, 42.5), ...zone, ly: .9 },
    { id: "t1", kind: "area", name: "JK", ...sized(103.17, 0.6, 45.5, 110), fill: true, color: "#3d49cc" },
    { id: "t3", kind: "area", name: "24hrOffice", ...sized(80.67, 0.6, 22.5, 44.5), fill: true, color: "#00a2e8" },
    // HumRo's upper part is 22.5 × 21 ft and 22.5 × 44.5 ft, one above the other: one rectangle 22.5 × 65.5.
    { id: "t2a", kind: "area", name: "HumRo", ...sized(80.67, 45.1, 22.5, 65.5), fill: true, color: "#ff7f27" },
    { id: "t2b", kind: "area", name: "HumRo", ...sized(62.9, 132.4, 47.5, 42.5), fill: true, color: "#ff7f27" },
    // The forklift charger in the top-right corner (marked by Alvaro 2026-12-08), from the right wall to Floor A.
    { id: "FC", kind: "area", name: "Forklift charging", ...sized(185.5, 0.6, 9, 38.08), ...zone },
    // Floor storage in the top right (BA:3, Alvaro 2026-12-08): from JK to Forklift charging, from the back wall
    // toward Racks 4 and 5, leaving a walkway in front of them.
    { id: "F1", kind: "floor", name: "Floor storage", code: "A", ...sized(148.67, 0.6, 36.83, 38.08) },
    { id: "D1", kind: "dock", name: "Loading zone", x: r2(WX + 135.5 * U), y: DOCK_Y, w: 55, h: 7 },
    { id: "D2", kind: "dock", name: "Loading zone", x: r2(WX + 148 * U), y: DOCK_Y, w: 55, h: 7 },
    { id: "D3", kind: "dock", name: "Loading zone", x: r2(WX + 172 * U), y: DOCK_Y, w: 55, h: 7 },
    { id: "D4", kind: "dock", name: "Loading zone", x: 1024, y: r2(WY + 5 * U), w: 6, h: 62 },
    { id: "L1", kind: "label", name: "Loading zones", x: r2(WX + 145 * U), y: DOCK_Y + 19, w: 120, h: 20 },
    { id: "L2", kind: "label", name: "Loading zone", x: 1034, y: r2(WY + 1 * U), w: 16, h: 84 },
    { id: "R1", kind: "rack", name: "Rack 1", ...at(0.6, 0.6, 50 / 12, 120) },
    { id: "R2", kind: "rack", name: "Rack 2", ...at(27.9, 0.6, 100 / 12, 100) },
    { id: "R3", kind: "rack", name: "Rack 3", ...at(53.8, 0.6, 100 / 12, 100) },
    { id: "R4", kind: "rack", name: "Rack 4", ...at(160, 42, 100 / 12, 568 / 12) },
    { id: "R5", kind: "rack", name: "Rack 5", ...at(190.3, 42, 50 / 12, 852 / 12) },
    // Shelves are units of 72.5 × 24 in side by side: Shelf 1, 2 and 5 one unit, Shelf 3 two, Shelf 4 six.
    { id: "S1", kind: "shelf", name: "Shelf 1", ...sized(8, 128, 6.04, 2) },
    { id: "S2", kind: "shelf", name: "Shelf 2", ...sized(27.9, 103, 6.04, 2) },
    { id: "S3", kind: "shelf", name: "Shelf 3", ...sized(53.8, 103, 12.08, 2) },
    { id: "S5", kind: "shelf", name: "Shelf 5", ...sized(45, 128, 6.04, 2) },
    { id: "TS", kind: "shelf", name: "Shelf 4", ...sized(132.5, 134.9, 2, 36.25), ls: "e" },
    { id: "SZ1", kind: "stage", name: "Stage zone 1", ...sized(80.67, 112, 24, 7.83) },
    { id: "SZ2", kind: "stage", name: "Stage zone 2", ...sized(110.4, 134.9, 22, 40) }
  ]
};
// A new copy's starting plan (ADR 0015): the walls only, a sketch with no size yet; set up on screen (SU:3).
export const EMPTY_LAYOUT = {
  v: PLAN_VERSION,
  items: [{ id: "WALL", kind: "building", name: "Warehouse walls", x: WX, y: WY, w: 950, h: r2(175 * U) }]
};
// The plan this copy starts with, and falls back to when a saved one is unusable: GK's built-in plan on GK's copy only.
export const DEFAULT_LAYOUT = COPY.builtInPlan ? GK_LAYOUT : EMPTY_LAYOUT;

export const clone = o => JSON.parse(JSON.stringify(o));
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const str = (v, d = "") => (typeof v === "string" ? v.slice(0, 60) : d);
const COLOR = /^#[0-9a-f]{6}$/i;

// Cleans up a layout read from the database: drops broken items, fixes sizes, keeps exactly one building.
// Anything unusable falls back to the default, so a bad save can never blank the map.
export function normalize(raw) {
  if (!raw || !Array.isArray(raw.items)) raw = DEFAULT_LAYOUT;
  const seen = new Set(), items = [], codes = new Set(), noCode = [];
  let building = null;
  for (const r of raw.items.slice(0, MAX_ITEMS)) {
    if (!r || typeof r !== "object" || !KINDS[r.kind] || typeof r.id !== "string" || !r.id || seen.has(r.id)) continue;
    const it = {
      id: r.id.slice(0, 40), kind: r.kind, name: str(r.name, KINDS[r.kind]),
      x: clamp(num(r.x, 0), -LIMIT, LIMIT), y: clamp(num(r.y, 0), -LIMIT, LIMIT),
      w: clamp(num(r.w, 40), r.kind === "dock" ? 3 : MIN, LIMIT), h: clamp(num(r.h, 40), r.kind === "dock" ? 3 : MIN, LIMIT)
    };
    if (it.kind === "area") {
      it.fill = r.fill !== false;
      it.color = COLOR.test(r.color || "") ? r.color : "#8a9499";
      it.lx = clamp(num(r.lx, .5), 0, 1); it.ly = clamp(num(r.ly, .5), 0, 1);
    }
    if (it.kind === "floor") {
      if (goodCode(r.code) && !codes.has(r.code)) codes.add((it.code = r.code));
      else noCode.push(it); // broken or taken twice: gets a free letter below
    }
    if (it.kind === "shelf" && (r.ls === "e" || r.ls === "w")) it.ls = r.ls;
    if (it.kind === "building") {
      if (building) continue;
      building = it;
      for (const k of ["lengthFt", "widthFt"]) if (goodFt(r[k])) it[k] = r[k];
      if (r.measured === true) it.measured = true;
    }
    // A shape's real size (BA:5a): both or neither; "check this" only on a size.
    if (SIZED.has(it.kind) && goodSize(r.lengthFt) && goodSize(r.widthFt)) {
      it.lengthFt = r.lengthFt;
      it.widthFt = r.widthFt;
      if (r.ftGuess === true) it.ftGuess = true;
    }
    seen.add(it.id); items.push(it);
  }
  for (const it of noCode) {
    const c = freeCode(codes);
    if (c) codes.add((it.code = c));
    else items.splice(items.indexOf(it), 1);
  }
  if (!building) items.unshift(clone(DEFAULT_LAYOUT.items[0]));
  else if (items[0] !== building) { items.splice(items.indexOf(building), 1); items.unshift(building); }
  return { v: PLAN_VERSION, items };
}

// The building's real length or width, in feet: 1 to MAX_FT. Not whole feet: 182.5 is fine.
export const MAX_FT = 5000;
const goodFt = v => typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= MAX_FT;
// A shape's real length or width (BA:5a): 0.1 to MAX_FT feet, to two decimal places (38 ft 1 in is 38.08; one decimal
// isn't enough for inches: 72.5 in is 6.04 ft).
export const MIN_SIZE = 0.1;
export const goodSize = v =>
  typeof v === "number" && Number.isFinite(v) && v >= MIN_SIZE && v <= MAX_FT && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const hasSize = i => goodSize(i.lengthFt) && goodSize(i.widthFt);

// Inches typed in a rack's or shelf's length or depth, read back in feet under the box ("= 116 ft 8 in"), so 1400 in
// isn't taken for 1400 ft or 117 typed meaning feet. Empty below 1 ft or when it isn't a number.
export function inFeet(v) {
  const n = Math.round(Number(v));
  if (v === "" || v == null || !Number.isFinite(n) || n < 12) return "";
  const ft = Math.floor(n / 12),
    inch = n % 12;
  return `= ${ft.toLocaleString("en-US")} ft${inch ? ` ${inch} in` : ""}`;
}

// ---- measured floor plan (BA:5a, ADR 0012) ----
const wallsOf = items => items.find(i => i.kind === "building");
// A measured floor plan with the building's real size: feet per plan unit, the same across and down. null otherwise
// (a sketch floor plan, or a measured one whose size has been emptied while typing).
export function feetPerUnit(items) {
  const W = wallsOf(items);
  return W && W.measured && goodFt(W.lengthFt) && goodFt(W.widthFt) && W.w > 0 ? W.lengthFt / W.w : null;
}
export const isMeasured = items => !!(wallsOf(items) || {}).measured;
// What a measured plan can't resize by dragging: the walls (their shape is the building's), every sized shape and
// racks. Docks and floor text still can.
export const sizeLocked = (it, items) => isMeasured(items) && (SIZED.has(it.kind) || it.kind === "rack" || it.kind === "building");

// The rack sizes a measured plan draws racks at: { R1: { len (in), depth (in, or null), sides (1 or 2) } }.
export function rackSizes(racks, setup = DEFAULT_RACK_SETUP) {
  const out = {};
  // built-in only: their sides are in the code; racks added on screen follow, from their own entries (SU:3a).
  for (const r of setup.racks) {
    const cur = racks && racks[r.id];
    out[r.id] = { len: cur ? cur.len : r.len, depth: cur ? (cur.depth ?? null) : (r.depth ?? null), sides: Object.values(r.sides || {}).filter(Boolean).length };
  }
  // Racks added on screen (SU:3a) are drawn from their own length, depth and sides too.
  for (const r of Object.values(racks || {}))
    if (r && r.added) out[r.id] = { len: r.len, depth: r.depth ?? null, sides: Object.values(r.sides || {}).filter(Boolean).length };
  return out;
}

// Each shelf's real size from its setup (BA:6): { S1: { len, depth, shelf: true } } (shelfSetup in src/racks.js).
export function shelfSizes(setup) {
  const out = {};
  for (const [id, s] of Object.entries(setup || {})) out[id] = { len: s.len, depth: s.depth ?? null, shelf: true };
  return out;
}

// Drawn sizes from real sizes, in a measured plan with the building's size: the walls take the building's shape
// (height = width × widthFt / lengthFt), every shape with a size is drawn at it, and every rack at its length (down) and
// depth × sides (across; kept as drawn while its depth isn't entered). Places (x, y) never change here. A sketch plan
// comes back as it is. racks: rackSizes(...).
export function measure(items, racks = {}) {
  const W = wallsOf(items),
    fpu = feetPerUnit(items);
  if (!fpu) return items;
  const H = r2((W.w * W.widthFt) / W.lengthFt);
  return items.map(i => {
    if (i === W) return i.h === H ? i : { ...i, h: H };
    let w = i.w,
      h = i.h;
    // A shelf with its setup (BA:6) is drawn from its length and depth, like a rack: its real size gives way to them,
    // its longer side staying the way it is drawn.
    const sh = i.kind === "shelf" && racks[i.id];
    if (sh && sh.len > 0 && sh.depth > 0) {
      const a = r2(sh.len / 12),
        b = r2(sh.depth / 12),
        [lengthFt, widthFt] = i.w >= i.h ? [a, b] : [b, a];
      const out = { ...i, lengthFt, widthFt, w: clamp(r2(lengthFt / fpu), 0.01, LIMIT), h: clamp(r2(widthFt / fpu), 0.01, LIMIT) };
      delete out.ftGuess;
      return ["lengthFt", "widthFt", "w", "h", "ftGuess"].every(k => out[k] === i[k]) ? i : out;
    }
    if (SIZED.has(i.kind) && hasSize(i)) [w, h] = [i.lengthFt / fpu, i.widthFt / fpu];
    const r = i.kind === "rack" && racks[i.id];
    if (r) {
      if (r.len > 0) h = r.len / 12 / fpu;
      if (r.depth > 0 && r.sides > 0) w = (r.depth * r.sides) / 12 / fpu;
    }
    w = clamp(r2(w), 0.01, LIMIT);
    h = clamp(r2(h), 0.01, LIMIT);
    return w === i.w && h === i.h ? i : { ...i, w, h };
  });
}

// The walls of a measured plan take the building's real shape: their height is set from the real length and width,
// and everything inside stretches with them once, down from the back wall (each item's y and height), so nothing
// moves relative to the walls. Then drawn sizes come from real sizes (measure). Used when a plan is turned measured
// and when the walls' real size is changed. A sketch plan, or no real size yet, comes back as it is.
export function stretch(items, racks = {}) {
  const W = wallsOf(items);
  if (!feetPerUnit(items)) return items;
  const H = r2((W.w * W.widthFt) / W.lengthFt),
    k = H / W.h;
  if (Math.abs(k - 1) < 1e-9) return measure(items, racks);
  const out = items.map(i =>
    i === W ? { ...i, h: H } : { ...i, y: r2(W.y + (i.y - W.y) * k), h: clamp(r2(i.h * k), i.kind === "dock" ? 3 : 0.01, LIMIT) },
  );
  return measure(out, racks);
}

// A sketch plan turned into a measured one (it needs the building's real size first): the walls take the building's
// shape, everything stretches with them once, and every shape with no size gets its drawn size in feet as a starting
// value, marked "check this" (ftGuess) until it's typed or confirmed. Racks are drawn at their real size.
export function turnMeasured(items, racks = {}) {
  const on = items.map(i => (i.kind === "building" ? { ...i, measured: true } : i));
  if (!feetPerUnit(on)) return null;
  const W = wallsOf(on),
    H = (W.w * W.widthFt) / W.lengthFt,
    k = H / W.h,
    fpu = feetPerUnit(on);
  // The size each shape will have once stretched: across as drawn, down × k.
  const guessed = on.map(i =>
    SIZED.has(i.kind) && !hasSize(i)
      ? { ...i, lengthFt: clamp(r2(i.w * fpu), MIN_SIZE, MAX_FT), widthFt: clamp(r2(i.h * k * fpu), MIN_SIZE, MAX_FT), ftGuess: true }
      : i,
  );
  return stretch(guessed, racks);
}

// GK's measurements put onto a plan saved before BA:5a (the live site's sketch plan): the walls take the building's
// real size (195 × 175 ft) and the plan turns measured; every shape that is also in the built-in plan (by id) takes its
// place and real size from it, no longer "check this". Names, colours and letters stay as saved. Shapes added since
// keep their place, stretched, with their drawn size as a "check this" start; one deleted since stays deleted. Dock 4
// loading isn't real (BA:5a) and goes. Racks and shelves are then drawn at their length and depth. racks: rackSizes(...).
export function useBuiltIn(items, racks = {}) {
  const ref = new Map(GK_LAYOUT.items.map(i => [i.id, i])),
    RW = ref.get("WALL"),
    kept = items.filter(i => i.id !== "LZ4").map(i => (i.kind === "building" ? { ...i, lengthFt: RW.lengthFt, widthFt: RW.widthFt } : i)),
    on = turnMeasured(kept, racks);
  const out = on.map(i => {
    const b = ref.get(i.id);
    if (!b || b.kind !== i.kind) return i;
    const next = { ...i, x: b.x, y: b.y, w: b.w, h: b.h };
    if (b.lengthFt !== undefined) {
      next.lengthFt = b.lengthFt;
      next.widthFt = b.widthFt;
      delete next.ftGuess;
    }
    return next;
  });
  return measure(out, racks);
}

// In a measured plan: what isn't measured yet, in plan order. size: shapes with no real size (left out of every
// total); depth: racks with no depth (racks: rackSizes(...)); guess: sizes worked out from the drawing, not yet checked.
export function unmeasured(items, racks = {}) {
  const out = { size: [], depth: [], guess: [] };
  if (!isMeasured(items)) return out;
  for (const i of items) {
    if (SIZED.has(i.kind) && !hasSize(i)) out.size.push(i);
    else if (SIZED.has(i.kind) && i.ftGuess) out.guess.push(i);
    if (i.kind === "rack" && racks[i.id] && !(racks[i.id].depth > 0)) out.depth.push(i);
  }
  return out;
}

// Shapes that overlap in a measured plan: every one counts its whole size, so two drawn over each other count the
// same floor twice. Areas, floor storage, shelves, stage zones and racks; touching isn't overlapping. [[a, b], ...]
export function overlaps(items) {
  if (!isMeasured(items)) return [];
  const s = items.filter(i => SIZED.has(i.kind) || i.kind === "rack"),
    E = 0.05,
    out = [];
  for (let n = 0; n < s.length; n++)
    for (let m = n + 1; m < s.length; m++) {
      const a = s[n],
        b = s[m];
      if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > E && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > E)
        out.push([a, b]);
    }
  return out;
}

// Floor storage letters: one capital letter each, A to Z, never two the same (ADR 0010).
export const MAX_FLOOR = 26;
const goodCode = c => typeof c === "string" && /^[A-Z]$/.test(c); // a regex alone would pass ["A"]
const freeCode = used => [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(c => !used.has(c)) || null;
export const nextFloorCode = L => freeCode(new Set(L.items.filter(i => i.kind === "floor").map(i => i.code)));

export const byId = (L, id) => L.items.find(s => s.id === id);

// The part of the map to show: every item, plus a margin (room for the walkway letters under the racks).
export function bounds(L, pad = 36) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of L.items) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.w); y1 = Math.max(y1, s.y + s.h); }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1000, h: 600 };
  return { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + pad * 2), h: Math.ceil(y1 - y0 + pad * 2) };
}

// A short id that is not used yet, like "R7" or "S6".
const PREFIX = { rack: "R", shelf: "S", stage: "SZ", area: "A", floor: "F", dock: "D", label: "L" };
// taken: ids to skip as well (a deleted shelf's id keeps its letter in meta/racks, so a new shelf never reuses it, BA:6).
export function newId(kind, L, taken = []) {
  const p = PREFIX[kind] || "X", used = new Set([...L.items.map(i => i.id), ...taken]);
  for (let n = 1; ; n++) if (!used.has(p + n)) return p + n;
}

// A new item of a kind, centred on the given point, with an id and name that aren't used yet.
// An area is a tenant area (filled, coloured, shown as leased) unless opts.fill is false: then it's a zone (outlined).
// New floor storage gets the first letter no other floor storage has; null when all 26 are taken.
// A new dock goes last in the plan, so the docks before it keep their numbers (Dock 1 is D-1 on the dock labels).
export function makeItem(kind, L, at = { x: 500, y: 300 }, opts = {}) {
  const id = newId(kind, L, opts.taken);
  const size = { rack: [46, 200], shelf: [68, 14], stage: [120, 28], area: [160, 110], floor: [160, 80], dock: [60, 7], label: [100, 20] }[kind] || [100, 20];
  const base = { id, kind, x: Math.round(at.x - size[0] / 2), y: Math.round(at.y - size[1] / 2), w: size[0], h: size[1] };
  if (kind === "rack") return { ...base, name: "Rack " + nextNumber(L, "rack", "Rack") };
  if (kind === "shelf") return { ...base, name: "Shelf " + nextNumber(L, "shelf", "Shelf") };
  if (kind === "stage") return { ...base, name: "Stage zone " + nextNumber(L, "stage", "Stage zone") };
  if (kind === "area")
    return opts.fill === false
      ? { ...base, name: "New zone", fill: false, color: "#8a9499", lx: .5, ly: .5 }
      : { ...base, name: "New tenant area", fill: true, color: "#5b7f95", lx: .5, ly: .5 };
  if (kind === "floor") {
    const code = nextFloorCode(L);
    return code ? { ...base, name: "Floor storage", code } : null;
  }
  if (kind === "dock") return { ...base, name: "Loading zone" };
  return { ...base, name: "Floor text" };
}
// What can be renamed, turned a quarter turn and deleted in the editor. Racks and docks can't (ADR 0006, dock labels),
// and the warehouse walls only move and resize.
// Floor storage is renamed, turned and deleted too; only its letter stays (ADR 0010).
export const CHANGEABLE = new Set(["shelf", "stage", "area", "floor", "label"]);
// A dock label holds one digit (D-1 to D-9).
export const MAX_DOCKS = 9;
function nextNumber(L, kind, word) {
  let n = 0;
  for (const i of L.items) if (i.kind === kind) { const m = new RegExp("^" + word + " (\\d+)$").exec(i.name); if (m) n = Math.max(n, +m[1]); }
  return n + 1;
}

// The words drawn on floor storage, fitted inside it (sizes in plan units; a letter is about 0.55 of its font size
// wide). Its name, its letter ("Floor A") and its square feet when there's room; with less room the square feet go
// first, then the name: the letter is what tells it apart, so it always stays. A name too long for one line is cut
// short with "…". Floor storage much taller than it is wide (turned) has its words written along it, turned.
// sqftText: "1,357 sq ft", or "" for none. Returns { turned, lines: [{ text, kind: "name" | "code" | "sqft", size, dy }] }:
// dy is each line's baseline from the middle of the floor storage.
export function floorWords(f, sqftText = "") {
  const turned = f.h > f.w * 1.5,
    long = (turned ? f.h : f.w) - 10,
    room = (turned ? f.w : f.h) - 6,
    fits = (t, size) => t.length * size * 0.55 <= long,
    TAG = 10,
    GAP = 3;
  const code = "Floor " + f.code;
  let name = String(f.name || "").trim(),
    nameSize = Math.min(14, long / (Math.max(1, name.length) * 0.55));
  if (nameSize < 8) {
    nameSize = 8;
    const n = Math.max(1, Math.floor(long / (8 * 0.55)) - 1);
    name = name.length > n ? name.slice(0, n).trimEnd() + "…" : name;
  }
  // Each try: the lines it would draw, or null when they can't fit. The name may get smaller to fit the height, to 8.
  const tryLines = kinds => {
    const tags = kinds.filter(k => k !== "name").map(k => (k === "code" ? ["code", code, TAG] : ["sqft", sqftText, TAG]));
    let c = tags;
    if (kinds.includes("name")) {
      const size = Math.min(nameSize, room - tags.reduce((h, [, , sz]) => h + sz + GAP, 0));
      if (size < 8 || !name) return null;
      c = [["name", name, size], ...tags];
    }
    return c.reduce((h, [, , sz]) => h + sz, 0) + GAP * (c.length - 1) <= room && c.every(([, t, sz]) => fits(t, sz)) ? c : null;
  };
  let pick = [sqftText ? ["name", "code", "sqft"] : null, ["name", "code"], ["code"]]
    .filter(Boolean)
    .map(tryLines)
    .find(Boolean);
  if (!pick) {
    // Not even "Floor A" fits at 10: as big as fits, down to 5.
    const size = Math.max(5, Math.min(TAG, room, long / (code.length * 0.55)));
    pick = [["code", code, size]];
  }
  const height = pick.reduce((h, [, , s]) => h + s, 0) + GAP * (pick.length - 1);
  let top = -height / 2;
  const lines = pick.map(([kind, text, exact]) => {
    const size = Math.floor(exact * 10) / 10; // rounded down, so it still fits
    top += size;
    const line = { kind, text, size, dy: +(top - size * 0.18).toFixed(1) };
    top += GAP;
    return line;
  });
  return { turned, lines };
}

// ---- edit floor plan: moving and resizing (src/editor.js) ----
const minSize = it => (it.kind === "dock" ? 3 : MIN);
const whole = v => clamp(Math.round(v), -LIMIT, LIMIT);

// Moved by (dx, dy) plan units, landing on whole units. The size doesn't change.
export function moveItem(it, dx, dy) {
  return { ...it, x: whole(it.x + dx), y: whole(it.y + dy) };
}

// Resized by dragging one corner ("nw", "ne", "sw" or "se") by (dx, dy); the opposite corner stays where it is.
// Dragged past the other side, it stops at the smallest size instead of flipping over.
export function resizeItem(it, corner, dx, dy) {
  const m = minSize(it);
  let x0 = it.x, y0 = it.y, x1 = it.x + it.w, y1 = it.y + it.h;
  if (corner.includes("w")) x0 = Math.min(whole(x0 + dx), x1 - m); else x1 = Math.max(whole(x1 + dx), x0 + m);
  if (corner.includes("n")) y0 = Math.min(whole(y0 + dy), y1 - m); else y1 = Math.max(whole(y1 + dy), y0 + m);
  return { ...it, x: x0, y: y0, w: Math.min(LIMIT, x1 - x0), h: Math.min(LIMIT, y1 - y0) };
}

// Why a floor plan can't be saved, in plain words ([] = fine). Every rack in the rack setup must still be on it,
// racks stand lengthwise (racks can't be turned: their sides would swap), everything that has a name keeps one,
// no dock is taken away, there are no more docks than a dock label can number, and the walkways must work out.
// minDocks: how many docks the floor plan has now. Docks are never taken away (dock labels and shipped items carry
// the number), so a plan with fewer, like the version before a dock was added, can't be saved.
export function planProblems(items, setup = DEFAULT_RACK_SETUP, minDocks = 0) {
  const out = [];
  // built-in only: they can never leave the plan (racks added on screen can, SU:3a).
  for (const r of setup.racks)
    if (!items.some(i => i.id === r.id && i.kind === "rack")) out.push(`Rack ${r.id} is missing from the floor plan.`);
  // In a measured plan a rack's drawn size is its real length and depth (it can't be dragged), so this can't apply.
  for (const i of isMeasured(items) ? [] : items)
    if (i.kind === "rack" && i.w > i.h) out.push(`${i.name} is wider than it is long. Racks can't be turned: make it longer than it is wide.`);
  for (const i of items)
    if (CHANGEABLE.has(i.kind) && !String(i.name || "").trim()) out.push(`A ${KINDS[i.kind].toLowerCase()} needs a name.`);
  const W = items.find(i => i.kind === "building");
  if (W) {
    const has = ["lengthFt", "widthFt"].filter(k => W[k] !== undefined && W[k] !== null);
    if (!has.every(k => goodFt(W[k])))
      out.push(`The building's real length and width must each be between 1 and ${MAX_FT.toLocaleString("en-US")} feet.`);
    else if (has.length === 1) out.push("Enter both the real length and width of the building (in feet), or leave both empty.");
    else if (W.measured && !has.length) out.push("A measured floor plan needs the building's real length and width.");
  }
  // A real size typed wrong (BA:5a). Emptied is fine: Save lists it as not measured yet.
  for (const i of items)
    if (SIZED.has(i.kind) && (("lengthFt" in i && !goodSize(i.lengthFt)) || ("widthFt" in i && !goodSize(i.widthFt))))
      out.push(`${i.kind === "floor" ? `Floor ${i.code}` : String(i.name || "").trim() || KINDS[i.kind]}: length and width must each be between ${MIN_SIZE} and ${MAX_FT.toLocaleString("en-US")} feet, to two decimal places.`);
  const codes = items.filter(i => i.kind === "floor").map(i => i.code);
  if (codes.length > MAX_FLOOR) out.push(`There can be at most ${MAX_FLOOR} floor storage areas, Floor A to Floor Z.`);
  else if (codes.some((c, n) => !goodCode(c) || codes.indexOf(c) !== n))
    out.push("Every floor storage area needs its own letter, A to Z.");
  const nDocks = items.filter(i => i.kind === "dock").length;
  if (nDocks < minDocks)
    out.push(`Docks can't be taken away: the floor plan has ${minDocks} docks now, and dock labels and shipped items carry their numbers. This version has ${nDocks}.`);
  if (nDocks > MAX_DOCKS)
    out.push(`There can be at most ${MAX_DOCKS} docks: a dock label holds one number, D-1 to D-${MAX_DOCKS}.`);
  if (!out.length) {
    try { buildRacks(setup, items); } catch (e) { out.push(e.message); }
  }
  return out;
}

// The part of the plan the map shows: the map as first drawn, grown to hold anything moved outside it.
export const VIEW = { x: 64, y: 34, w: 996, h: 600 };
export function viewBox(items) {
  const b = bounds({ items }, 4);
  const x = Math.min(VIEW.x, b.x), y = Math.min(VIEW.y, b.y);
  return { x, y, w: Math.max(VIEW.x + VIEW.w, b.x + b.w) - x, h: Math.max(VIEW.y + VIEW.h, b.y + b.h) - y };
}

// Turning a shelf, stage zone, area, floor storage or floor text a quarter turn around its middle. Rounded toward the old corner,
// so turning twice gives back exactly where it was (rounding the same way both times would creep a unit).
// A real size turns with it: length and width swap (BA:5a).
export function turn(it) {
  const t = { ...it, w: it.h, h: it.w, x: it.x + Math.trunc((it.w - it.h) / 2), y: it.y + Math.trunc((it.h - it.w) / 2) };
  if ("lengthFt" in it || "widthFt" in it) [t.lengthFt, t.widthFt] = [it.widthFt, it.lengthFt];
  for (const k of ["lengthFt", "widthFt"]) if (t[k] === undefined) delete t[k];
  return t;
}

// ---- space in square feet (BA:1) ----
// Every area gets the same share of the real building as it takes up of the drawing: one plan unit across is
// lengthFt / (walls' width) feet, one unit down is widthFt / (walls' height) feet. Only the part inside the walls counts.
// Where areas overlap, the space goes to the one drawn on top (later in the plan), so nothing is counted twice.
// Tenant areas are tenant space; zones (outlined: Office space, Truck pickup, ...) are not usable.
// Areas with the same name (HumRo has two) are added together, in the order they first appear.
// Floor storage (BA:3) is floor space, so it is never taken off; floorById gives each one's own square feet: its
// drawn size inside the walls, minus any part under an area (tenant space or not usable, counted there).
// Shelves (BA:2): their drawn size inside the walls, minus any part under an area (already counted there); two
// overlapping shelves count once.
// Returns null until both the real length and width are entered. Square feet are not rounded here.
// A measured floor plan (BA:5a, ADR 0012) works differently: every area, floor storage and shelf counts its whole real
// size (lengthFt × widthFt), wherever it's drawn and whatever it overlaps (overlaps() points those out). A shape with
// no size is counted nowhere and named in `missing`; sizes still to check are named in `guess`. A sketch plan has
// measured false and both lists empty.
export function spaceOf(items) {
  const W = items.find(i => i.kind === "building");
  if (!W || !goodFt(W.lengthFt) || !goodFt(W.widthFt)) return null;
  if (W.measured) return measuredSpace(items, W);
  const perUnit = (W.lengthFt / W.w) * (W.widthFt / W.h),
    areas = items.filter(i => i.kind === "area").map(a => ({ a, r: cut(a, W) })),
    byId = {},
    rows = { tenant: new Map(), notUsable: new Map() };
  areas.forEach(({ a, r }, n) => {
    if (!r) return; // wholly outside the walls: not part of the building, so no square feet and no row
    const above = areas.slice(n + 1).map(o => o.r && cut(o.r, r)).filter(Boolean);
    const sqft = (r.w * r.h - unionArea(above)) * perUnit, name = String(a.name || "").trim();
    byId[a.id] = sqft;
    const m = a.fill ? rows.tenant : rows.notUsable;
    m.set(name, (m.get(name) || 0) + sqft);
  });
  const list = m => [...m].map(([name, sqft]) => ({ name, sqft })),
    sum = l => l.reduce((t, r) => t + r.sqft, 0),
    tenant = list(rows.tenant),
    notUsable = list(rows.notUsable),
    inside = areas.map(o => o.r).filter(Boolean),
    shelves = items.filter(i => i.kind === "shelf").map(i => cut(i, W)).filter(Boolean),
    shelvesTotal = (unionArea([...inside, ...shelves]) - unionArea(inside)) * perUnit,
    floorById = {};
  for (const f of items.filter(i => i.kind === "floor")) {
    const r = cut(f, W);
    if (r) floorById[f.id] = (unionArea([...inside, r]) - unionArea(inside)) * perUnit;
  }
  return {
    lengthFt: W.lengthFt, widthFt: W.widthFt, building: W.lengthFt * W.widthFt, byId, measured: false, missing: [], guess: [],
    tenant, tenantTotal: sum(tenant), notUsable, notUsableTotal: sum(notUsable), shelvesTotal, floorById
  };
}
function measuredSpace(items, W) {
  const byId = {},
    floorById = {},
    rows = { tenant: new Map(), notUsable: new Map() },
    missing = [],
    guess = [];
  let shelvesTotal = 0;
  for (const i of items) {
    if (!SIZED.has(i.kind)) continue;
    const name = String(i.name || "").trim();
    if (!hasSize(i)) {
      missing.push(i.kind === "floor" ? `Floor ${i.code}` : name);
      continue;
    }
    if (i.ftGuess) guess.push(i.kind === "floor" ? `Floor ${i.code}` : name);
    const sqft = i.lengthFt * i.widthFt;
    if (i.kind === "area") {
      byId[i.id] = sqft;
      const m = i.fill ? rows.tenant : rows.notUsable;
      m.set(name, (m.get(name) || 0) + sqft);
    } else if (i.kind === "shelf") shelvesTotal += sqft;
    else if (i.kind === "floor") floorById[i.id] = sqft;
  }
  const list = m => [...m].map(([name, sqft]) => ({ name, sqft })),
    sum = l => l.reduce((t, r) => t + r.sqft, 0),
    tenant = list(rows.tenant),
    notUsable = list(rows.notUsable);
  return {
    lengthFt: W.lengthFt, widthFt: W.widthFt, building: W.lengthFt * W.widthFt, byId, measured: true, missing: [...new Set(missing)], guess: [...new Set(guess)], // HumRo's two parts: named once
    tenant, tenantTotal: sum(tenant), notUsable, notUsableTotal: sum(notUsable), shelvesTotal, floorById
  };
}
// The part of rectangle a inside rectangle b, or null if they don't overlap.
function cut(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}
// The area covered by any of the rectangles, overlaps counted once: the plane is cut into cells along every edge.
function unionArea(rs) {
  if (!rs.length) return 0;
  const xs = [...new Set(rs.flatMap(r => [r.x, r.x + r.w]))].sort((a, b) => a - b),
    ys = [...new Set(rs.flatMap(r => [r.y, r.y + r.h]))].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
      if (rs.some(r => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h)) total += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
  return total;
}
