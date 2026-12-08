// The warehouse floor plan as data, so racks, shelves and areas can be moved in the app
// instead of being changed in code. Everything here is pure (no Firebase, no page), so it is unit-tested.
//
// A floor plan is { v: PLAN_VERSION, items: [...] }. Every item is a rectangle: { id, kind, name, x, y, w, h, ... }.
// Kinds:
//   building  the outer walls (exactly one). Can carry the building's real size, lengthFt (left to right, along the
//             back wall) and widthFt (back wall to front), entered by an admin; square feet come from it (spaceOf).
//   area      a named space: tenant areas (filled, with a color) or zones like Office space (outlined)
//   rack      where a rack stands. Its length, levels and aisle letters are in the rack setup (src/racks.js);
//             the drawing's size is separate from the rack's real length.
//   shelf     a shelf drawn on the floor
//   stage     a stage zone
//   floor     floor storage: where loads of any size are set down on the floor (BA:3). Known by its letter, `code`
//             ("A", shown as "Floor A"): given when it's added, never changed (ADR 0010). Its name can change.
//   dock      a loading door (Dock 1, 2, ... in the order they appear here)
//   label     free text on the floor ("Floor text" on screen: a label is also a printed sticker)

import { DEFAULT_RACK_SETUP, buildRacks } from "./racks.js";

export const KINDS = {
  rack: "Rack", shelf: "Shelf", stage: "Stage zone", area: "Area", floor: "Floor storage", dock: "Loading zone", label: "Floor text", building: "Warehouse walls"
};
export const MIN = 6, MAX_ITEMS = 400, LIMIT = 4000;

// The floor plan's format. 2 since BA:3 (floor storage): an app from before it drops floor storage when it reads the
// plan, so the database refuses its saves (firestore.rules, validPlan) instead of letting it delete floor storage
// without anyone knowing. Raise it, and the rule with it, whenever a new kind is added.
export const PLAN_VERSION = 2;

// The map as it was built by hand, used until someone saves their own layout.
export const DEFAULT_LAYOUT = {
  v: PLAN_VERSION,
  items: [
    { id: "WALL", kind: "building", name: "Warehouse walls", x: 78, y: 52, w: 950, h: 576 },
    { id: "OFF", kind: "area", name: "Office space", x: 82, y: 455, w: 345, h: 168, fill: false, color: "#8a9499" },
    { id: "TRK", kind: "area", name: "Truck pickup", x: 718, y: 452, w: 310, h: 175, fill: false, color: "#8a9499", ly: .9 },
    { id: "t1", kind: "area", name: "JK", x: 537, y: 55, w: 179, h: 263, fill: true, color: "#3d49cc" },
    { id: "t3", kind: "area", name: "24hrOffice", x: 430, y: 55, w: 107, h: 131, fill: true, color: "#00a2e8" },
    { id: "t2a", kind: "area", name: "HumRo", x: 430, y: 186, w: 107, h: 132, fill: true, color: "#ff7f27" },
    { id: "t2b", kind: "area", name: "HumRo", x: 427, y: 451, w: 239, h: 172, fill: true, color: "#ff7f27" },
    // Rough places, to be dragged to their real size in Edit floor plan: the forklift charger in the top-right
    // corner (marked by Alvaro 2026-12-08), and the rest of the strip in front of Dock 4.
    { id: "FC", kind: "area", name: "Forklift charging", x: 966, y: 55, w: 58, h: 45, fill: false, color: "#8a9499" },
    { id: "LZ4", kind: "area", name: "Dock 4 loading", x: 966, y: 100, w: 58, h: 30, fill: false, color: "#8a9499" },
    // Floor storage in the top right (BA:3, Alvaro 2026-12-08): from JK to Forklift charging, from the back wall
    // toward Racks 4 and 5, leaving a walkway in front of them. A rough size, to be dragged to fit in Edit floor plan.
    { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 716, y: 55, w: 250, h: 55 },
    { id: "D1", kind: "dock", name: "Loading zone", x: 768, y: 447, w: 62, h: 7 },
    { id: "D2", kind: "dock", name: "Loading zone", x: 860, y: 444, w: 62, h: 7 },
    { id: "D3", kind: "dock", name: "Loading zone", x: 950, y: 445, w: 60, h: 7 },
    { id: "D4", kind: "dock", name: "Loading zone", x: 1024, y: 70, w: 6, h: 42 },
    { id: "L1", kind: "label", name: "Loading zones", x: 852, y: 466, w: 120, h: 20 },
    { id: "L2", kind: "label", name: "Loading zone", x: 1034, y: 50, w: 16, h: 84 },
    { id: "R1", kind: "rack", name: "Rack 1", x: 82, y: 57, w: 48, h: 310 },
    { id: "R2", kind: "rack", name: "Rack 2", x: 214, y: 57, w: 46, h: 260 },
    { id: "R3", kind: "rack", name: "Rack 3", x: 340, y: 58, w: 46, h: 258 },
    { id: "R4", kind: "rack", name: "Rack 4", x: 803, y: 135, w: 48, h: 182 },
    { id: "R5", kind: "rack", name: "Rack 5", x: 966, y: 132, w: 58, h: 184 },
    { id: "S1", kind: "shelf", name: "Shelf 1", x: 153, y: 437, w: 68, h: 14 },
    { id: "S2", kind: "shelf", name: "Shelf 2", x: 215, y: 334, w: 42, h: 12 },
    { id: "S3", kind: "shelf", name: "Shelf 3", x: 340, y: 334, w: 45, h: 12 },
    { id: "S5", kind: "shelf", name: "Shelf 5", x: 311, y: 432, w: 68, h: 14 },
    { id: "TS", kind: "shelf", name: "Shelf 4", x: 697, y: 453, w: 16, h: 170, ls: "e" },
    { id: "SZ1", kind: "stage", name: "Stage zone 1", x: 430, y: 318, w: 212, h: 28 },
    { id: "SZ2", kind: "stage", name: "Stage zone 2", x: 666, y: 451, w: 31, h: 172 }
  ]
};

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
export function newId(kind, L) {
  const p = PREFIX[kind] || "X", used = new Set(L.items.map(i => i.id));
  for (let n = 1; ; n++) if (!used.has(p + n)) return p + n;
}

// A new item of a kind, centred on the given point, with an id and name that aren't used yet.
// An area is a tenant area (filled, coloured, shown as leased) unless opts.fill is false: then it's a zone (outlined).
// New floor storage gets the first letter no other floor storage has; null when all 26 are taken.
// A new dock goes last in the plan, so the docks before it keep their numbers (Dock 1 is D-1 on the dock labels).
export function makeItem(kind, L, at = { x: 500, y: 300 }, opts = {}) {
  const id = newId(kind, L), count = L.items.filter(i => i.kind === kind).length + 1;
  const size = { rack: [46, 200], shelf: [68, 14], stage: [120, 28], area: [160, 110], floor: [160, 80], dock: [60, 7], label: [100, 20] }[kind] || [100, 20];
  const base = { id, kind, x: Math.round(at.x - size[0] / 2), y: Math.round(at.y - size[1] / 2), w: size[0], h: size[1] };
  if (kind === "rack") return { ...base, name: "Rack " + count };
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
  for (const r of setup.racks)
    if (!items.some(i => i.id === r.id && i.kind === "rack")) out.push(`Rack ${r.id} is missing from the floor plan.`);
  for (const i of items)
    if (i.kind === "rack" && i.w > i.h) out.push(`${i.name} is wider than it is long. Racks can't be turned: make it longer than it is wide.`);
  for (const i of items)
    if (CHANGEABLE.has(i.kind) && !String(i.name || "").trim()) out.push(`A ${KINDS[i.kind].toLowerCase()} needs a name.`);
  const W = items.find(i => i.kind === "building");
  if (W) {
    const has = ["lengthFt", "widthFt"].filter(k => W[k] !== undefined && W[k] !== null);
    if (!has.every(k => goodFt(W[k])))
      out.push(`The building's real length and width must each be between 1 and ${MAX_FT.toLocaleString("en-US")} feet.`);
    else if (has.length === 1) out.push("Enter both the real length and width of the building (in feet), or leave both empty.");
  }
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
export function turn(it) {
  return { ...it, w: it.h, h: it.w, x: it.x + Math.trunc((it.w - it.h) / 2), y: it.y + Math.trunc((it.h - it.w) / 2) };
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
export function spaceOf(items) {
  const W = items.find(i => i.kind === "building");
  if (!W || !goodFt(W.lengthFt) || !goodFt(W.widthFt)) return null;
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
    lengthFt: W.lengthFt, widthFt: W.widthFt, building: W.lengthFt * W.widthFt, byId,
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
