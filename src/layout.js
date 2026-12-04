// The warehouse floor plan as data, so racks, shelves and areas can be moved in the app
// instead of being changed in code. Everything here is pure (no Firebase, no page), so it is unit-tested.
//
// A layout is { v: 1, items: [...] }. Every item is a rectangle: { id, kind, name, x, y, w, h, ... }.
// Kinds:
//   building  the outer walls (exactly one)
//   area      a named space: tenants (filled, with a color) or zones like Office space (outlined)
//   rack      a big rack with bottom/middle/top columns and an aisle name on each long side
//   shelf     holds many boxes, listed in the side panel
//   stage     a stage zone; behaves like a shelf
//   dock      a loading-zone marker bar
//   label     free text on the floor
// Boxes on racks, shelves and stage zones store the item id ("spot") and a position along it,
// so moving or resizing the item moves its boxes with it.

export const LEVELS = ["bottom", "middle", "top"];
export const KINDS = {
  rack: "Rack", shelf: "Shelf", stage: "Stage zone", area: "Area", dock: "Loading zone", label: "Label", building: "Warehouse walls"
};
const SPOT_KINDS = new Set(["rack", "shelf", "stage"]);
export const MIN = 6, MAX_ITEMS = 400, LIMIT = 4000;

// The map as it was built by hand, used until someone saves their own layout.
export const DEFAULT_LAYOUT = {
  v: 1,
  items: [
    { id: "WALL", kind: "building", name: "Warehouse walls", x: 78, y: 52, w: 950, h: 576 },
    { id: "OFF", kind: "area", name: "Office space", x: 82, y: 455, w: 345, h: 168, fill: false, color: "#8a9499" },
    { id: "TRK", kind: "area", name: "Truck pickup", x: 718, y: 452, w: 310, h: 175, fill: false, color: "#8a9499", ly: .9 },
    { id: "t1", kind: "area", name: "JK", x: 430, y: 55, w: 286, h: 263, fill: true, color: "#3d49cc", lx: .689 },
    { id: "t3", kind: "area", name: "24hrOffice", x: 430, y: 55, w: 107, h: 131, fill: true, color: "#00a2e8" },
    { id: "t2a", kind: "area", name: "HumRo", x: 430, y: 186, w: 107, h: 132, fill: true, color: "#ff7f27" },
    { id: "t2b", kind: "area", name: "HumRo", x: 427, y: 451, w: 239, h: 172, fill: true, color: "#ff7f27" },
    { id: "D1", kind: "dock", name: "Loading zone", x: 768, y: 447, w: 62, h: 7 },
    { id: "D2", kind: "dock", name: "Loading zone", x: 860, y: 444, w: 62, h: 7 },
    { id: "D3", kind: "dock", name: "Loading zone", x: 950, y: 445, w: 60, h: 7 },
    { id: "D4", kind: "dock", name: "Loading zone", x: 1024, y: 70, w: 6, h: 42 },
    { id: "L1", kind: "label", name: "Loading zones", x: 852, y: 466, w: 120, h: 20 },
    { id: "L2", kind: "label", name: "Loading zone", x: 1034, y: 50, w: 16, h: 84 },
    { id: "R1", kind: "rack", name: "Rack 1", x: 82, y: 57, w: 48, h: 310, sides: { e: "Aisle A" } },
    { id: "R2", kind: "rack", name: "Rack 2", x: 214, y: 57, w: 46, h: 260, sides: { w: "Aisle B", e: "Aisle C" } },
    { id: "R3", kind: "rack", name: "Rack 3", x: 340, y: 58, w: 46, h: 258, sides: { w: "Aisle D", e: "Aisle E" } },
    { id: "R4", kind: "rack", name: "Rack 4", x: 803, y: 135, w: 48, h: 182, sides: { w: "Aisle F", e: "Aisle G" } },
    { id: "R5", kind: "rack", name: "Rack 5", x: 966, y: 132, w: 58, h: 184, sides: { w: "Aisle H" } },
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
  const seen = new Set(), items = [];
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
    if (it.kind === "rack") {
      const s = r.sides && typeof r.sides === "object" ? r.sides : {};
      it.sides = {};
      if (typeof s.w === "string" && s.w.trim()) it.sides.w = str(s.w);
      if (typeof s.e === "string" && s.e.trim()) it.sides.e = str(s.e);
      if (!it.sides.w && !it.sides.e) it.sides.e = "Aisle";
    }
    if (it.kind === "shelf" && (r.ls === "e" || r.ls === "w")) it.ls = r.ls;
    if (it.kind === "building") { if (building) continue; building = it; }
    seen.add(it.id); items.push(it);
  }
  if (!building) items.unshift(clone(DEFAULT_LAYOUT.items[0]));
  else if (items[0] !== building) { items.splice(items.indexOf(building), 1); items.unshift(building); }
  return { v: 1, items };
}

export const isVert = s => s.h >= s.w;
export const isSpot = s => SPOT_KINDS.has(s.kind);
export const holdsMany = s => s.kind === "shelf" || s.kind === "stage";
export const spots = L => L.items.filter(isSpot);
export const byId = (L, id) => L.items.find(s => s.id === id);

// The aisle name a box is on, given the side key it stored ("w" = left or top side, "e" = right or bottom side).
export const sideName = (s, side) => (s.sides && (s.sides[side] || Object.values(s.sides)[0])) || s.name;

// Where to draw each aisle name: just past the end of the rack, on its side.
export function aisleLabels(L) {
  const out = [];
  for (const r of L.items) {
    if (r.kind !== "rack") continue;
    for (const k of ["w", "e"]) {
      if (!r.sides[k]) continue;
      if (isVert(r)) out.push({ text: r.sides[k], x: k === "w" ? r.x - 10 : r.x + r.w + 10, y: r.y + r.h + 12, rack: r.id });
      else out.push({ text: r.sides[k], x: r.x + r.w + 26, y: k === "w" ? r.y - 4 : r.y + r.h + 12, rack: r.id });
    }
  }
  return out;
}

// Drawing position of a box. Boxes on shelves and stage zones are listed, not drawn.
// Returns null for a box whose rack or shelf no longer exists.
export function boxPoint(it, L) {
  if (!it.spot) return { x: num(it.x, 0), y: num(it.y, 0), k: 10 };
  const s = byId(L, it.spot);
  if (!s || !isSpot(s)) return null;
  if (holdsMany(s)) return { x: 0, y: 0, k: 0, shelf: 1 };
  const i = Math.max(0, LEVELS.indexOf(it.level)), pos = clamp(num(it.pos, .5), 0, 1);
  const off = it.side === "e" ? 4 : it.side === "w" ? -4 : 0;
  return isVert(s)
    ? { x: s.x + (i + .5) * s.w / 3, y: s.y + pos * s.h + off, k: 5 }
    : { x: s.x + pos * s.w + off, y: s.y + (i + .5) * s.h / 3, k: 5 };
}

// The rack, shelf or stage zone a click lands on or near. Stage zones need a click inside them.
export function nearestSpot(p, L, reach = 36) {
  let best = null, bd = Infinity;
  for (const s of spots(L)) {
    const d = Math.hypot(Math.max(s.x - p.x, 0, p.x - s.x - s.w), Math.max(s.y - p.y, 0, p.y - s.y - s.h));
    if (d < bd && d <= (s.kind === "stage" ? 0 : reach)) { bd = d; best = s; }
  }
  return best;
}

const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// Turns a click on the map into a stored position for a box.
export function placeAt(p, lvl, L) {
  const s = nearestSpot(p, L);
  if (!s) return { spot: "", side: "", level: lvl, pos: 0, x: Math.round(p.x), y: Math.round(p.y) };
  if (holdsMany(s)) return { spot: s.id, side: "c", level: lvl, pos: .5, x: 0, y: 0, ask: false };
  const v = isVert(s), keys = Object.keys(s.sides);
  let side = keys.length === 1 ? keys[0] : (v ? (p.x > s.x + s.w / 2 ? "e" : "w") : (p.y > s.y + s.h / 2 ? "e" : "w"));
  let level = lvl, ask = false;
  if (inside(p, s)) {
    const f = v ? (p.x - s.x) / (s.w / 3) : (p.y - s.y) / (s.h / 3);
    level = LEVELS[clamp(Math.floor(f), 0, 2)];
    ask = keys.length > 1;
  }
  const f = v ? (p.y - s.y) / s.h : (p.x - s.x) / s.w;
  return { spot: s.id, side, level, pos: clamp(+f.toFixed(3), .03, .97), x: 0, y: 0, ask };
}

// Plain-words description of a floor point: which area it is in, or what it is near.
export function areaName(p, L) {
  const areas = L.items.filter(a => a.kind === "area");
  for (const a of [...areas].reverse()) if (inside(p, a)) return a.name;
  let b = "", bd = Infinity;
  for (const s of spots(L)) {
    const d = Math.hypot(p.x - s.x - s.w / 2, p.y - s.y - s.h / 2);
    if (d < bd) { bd = d; b = s.kind === "rack" ? sideName(s, Object.keys(s.sides)[0]) : s.name; }
  }
  return b ? "Open floor near " + b : "Open floor";
}

// The part of the map to show: every item, plus a margin.
export function bounds(L, pad = 36) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of L.items) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.w); y1 = Math.max(y1, s.y + s.h); }
  for (const a of aisleLabels(L)) { x0 = Math.min(x0, a.x - 30); x1 = Math.max(x1, a.x + 30); y1 = Math.max(y1, a.y + 4); }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1000, h: 600 };
  return { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + pad * 2), h: Math.ceil(y1 - y0 + pad * 2) };
}

// A short id that is not used yet, like "R7" or "S6".
const PREFIX = { rack: "R", shelf: "S", stage: "SZ", area: "A", dock: "D", label: "L" };
export function newId(kind, L) {
  const p = PREFIX[kind] || "X", used = new Set(L.items.map(i => i.id));
  for (let n = 1; ; n++) if (!used.has(p + n)) return p + n;
}

// A new item of a kind, placed near the given point, with a name that is not used yet.
export function makeItem(kind, L, at = { x: 500, y: 300 }) {
  const id = newId(kind, L), count = L.items.filter(i => i.kind === kind).length + 1;
  const base = { id, kind, x: Math.round(at.x), y: Math.round(at.y) };
  if (kind === "rack") return { ...base, name: "Rack " + count, w: 46, h: 200, sides: { w: "New aisle", e: "" } };
  if (kind === "shelf") return { ...base, name: "Shelf " + nextNumber(L, "shelf", "Shelf"), w: 68, h: 14 };
  if (kind === "stage") return { ...base, name: "Stage zone " + nextNumber(L, "stage", "Stage zone"), w: 120, h: 28 };
  if (kind === "area") return { ...base, name: "New area", w: 160, h: 110, fill: true, color: "#5b7f95", lx: .5, ly: .5 };
  if (kind === "dock") return { ...base, name: "Loading zone", w: 60, h: 7 };
  return { ...base, name: "Label", w: 100, h: 20 };
}
function nextNumber(L, kind, word) {
  let n = 0;
  for (const i of L.items) if (i.kind === kind) { const m = new RegExp("^" + word + " (\\d+)$").exec(i.name); if (m) n = Math.max(n, +m[1]); }
  return n + 1;
}

// Stored boxes sitting on an item. An item that holds boxes cannot be deleted until they are moved.
export const boxesOn = (id, boxes) => boxes.filter(b => b.spot === id && b.status !== "shipped");

// Turning a rack, shelf or stage zone a quarter turn around its center.
export function turn(it) {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  return { ...it, w: it.h, h: it.w, x: Math.round(cx - it.h / 2), y: Math.round(cy - it.w / 2) };
}
