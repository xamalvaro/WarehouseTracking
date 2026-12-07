// Pure helpers for the warehouse data: label codes, what an item looks like in the database,
// what changed since the last save, and turning boxes from the old map into items.
// No Firebase and no page here, so all of it is unit-tested (tests/unit.test.js).

// ---- label codes ----
// Item labels are I-XXXX. The mixing step is one-to-one on 0..1048575, so no two numbers share a code.
export const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function codeFor(n) {
  let v = (n * 48271 + 12345) % 1048576, s = "";
  for (let i = 0; i < 4; i++) { s = B32[v % 32] + s; v = Math.floor(v / 32); }
  return "I-" + s;
}
// Numbers handed out by the database (meta/seq): item labels count up from ITEM_START, blank labels from BLANK_START.
// Numbers from FALLBACK_START up are only used by a phone that is offline and has run out of reserved numbers.
export const ITEM_START = 5000, BLANK_START = 600000, FALLBACK_START = 400000;

// ---- items in the database ----
export const TYPES = ["pallet", "crate", "box", "unpal", "stock"];
export const FIELDS = ["code", "customer", "job", "po", "itemNo", "unknown", "note", "type", "l", "w", "h", "rack", "side", "level", "at", "flag",
  "by", "t", "hist", "addedAt", "shippedAt", "dock", "status"];
export const HIST_MAX = 50;

export const statusOf = it => it.shippedAt ? "shipped" : !it.rack ? "new" : "stored";

// The record saved for an item: only known fields, nothing undefined, with its status worked out.
export function toDoc(it) {
  const d = {};
  for (const k of FIELDS) if (k !== "status" && it[k] !== undefined) d[k] = it[k];
  if (!d.rack) { d.rack = null; delete d.side; delete d.level; delete d.at; }
  if (Array.isArray(d.hist)) d.hist = d.hist.slice(-HIST_MAX);
  d.status = statusOf(it);
  return d;
}

// Compares saved values. Key order doesn't matter: the database hands fields back in its own order.
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
export const stable = v => JSON.stringify(sorted(v));
export const same = (a, b) => a === b || stable(a) === stable(b);
// Which fields differ between two saved records. Fields that are gone come back as null in `removed`.
export function diffFields(before, after) {
  const set = {}, removed = [];
  for (const k of Object.keys(after)) if (!before || !same(before[k], after[k])) set[k] = after[k];
  if (before) for (const k of Object.keys(before)) if (!(k in after)) removed.push(k);
  return { set, removed, changed: Object.keys(set).length + removed.length > 0 };
}

// ---- racks ----
const num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
// Rack length and levels from the database, or null if they are unusable (the app then keeps its own).
export function cleanRack(r) {
  if (!r || !num(r.len, 100, 4000) || !Array.isArray(r.levels) || r.levels.length < 1 || r.levels.length > 6) return null;
  const levels = [];
  for (const l of r.levels) {
    if (!l || typeof l.id !== "string" || !l.id || typeof l.name !== "string" || !num(l.clear, 12, 200)) return null;
    levels.push({ id: l.id.slice(0, 20), name: l.name.slice(0, 20), clear: Math.round(l.clear) });
  }
  return { len: Math.round(r.len), levels };
}

// ---- boxes from the old map ----
// The old map stored a shape instead of a type, and no dimensions. Sizes here are typical ones,
// and every copied item says so in its notes so someone can measure it.
const OLD = {
  square: { type: "pallet", l: 40, w: 48, h: 48 },
  triangle: { type: "pallet", l: 40, w: 48, h: 48, flag: true },
  "tall box": { type: "pallet", l: 48, w: 52, h: 60 },
  circle: { type: "unpal", l: 36, w: 32, h: 30 },
  hexagon: { type: "box", l: 18, w: 16, h: 14 },
  diamond: { type: "stock", l: 36, w: 22, h: 20 }
};
const along = it => Math.min(it.l, it.w);
const t0 = (...v) => { for (const x of v) { const t = typeof x === "number" ? x : Date.parse(x || ""); if (Number.isFinite(t)) return t; } return 0; };

// Turns old boxes (status "stored") into items. `racks` is {R1:{len,levels}}, `faces` maps "R1e" to {rack, side},
// `existing` are items already on the racks, `codes` are reserved label codes (one per box), `id` makes new record ids.
// A box goes on its old rack side and level, near its old position, in the nearest gap that fits.
// Boxes on shelves, stage zones or the floor, or with no room left, become "new" items waiting for a spot,
// with a note saying where they were.
export function convertOld(boxes, { racks, faces, codes, id, layoutName = x => x, existing = [] }) {
  const out = [], free = {};
  const onLevel = (rack, side, level) => (free[rack + side + level] ||= []);
  existing.filter(i => i && i.rack && !i.shippedAt).forEach(i => onLevel(i.rack, i.side, i.level).push([i.at, i.at + along(i)]));
  const fits = (list, at, wd) => list.every(([a, b]) => at + wd + 2 <= a || at >= b + 2);
  boxes.filter(b => b && b.status !== "shipped").forEach((b, k) => {
    const base = OLD[b.shape] || OLD.square;
    const notes = [];
    if (typeof b.notes === "string" && b.notes.trim()) notes.push(b.notes.trim());
    if (typeof b.location === "string" && b.location.trim()) notes.push("Destination: " + b.location.trim());
    notes.push("Copied from the old map; size not measured yet");
    const it = {
      id: id(), code: codes[k], job: String(b.label || "Unnamed").slice(0, 80), po: String(b.po || "None").slice(0, 40),
      type: base.type, l: base.l, w: base.w, h: base.h, flag: !!base.flag, rack: null,
      by: String(b.movedBy || "Old map").slice(0, 60), t: t0(b.movedAt, b.addedAt) || Date.now(), addedAt: t0(b.addedAt, b.movedAt) || Date.now()
    };
    const face = Object.values(faces).find(f => f.rack === b.spot && f.side === b.side);
    const rack = face && racks[b.spot], level = rack && rack.levels.find(l => l.id === b.level);
    let placed = false;
    if (level) {
      const wd = along(it), list = onLevel(b.spot, b.side, level.id);
      const pos = typeof b.pos === "number" && b.pos >= 0 && b.pos <= 1 ? b.pos : .5;
      const want = Math.round(Math.max(0, Math.min(rack.len - wd, pos * rack.len - wd / 2)));
      // Search outward from the old position, 2 in at a time, for the nearest gap.
      for (let d = 0; d <= rack.len && !placed; d += 2) for (const at of d ? [want - d, want + d] : [want]) {
        if (at < 0 || at + wd > rack.len || !fits(list, at, wd)) continue;
        Object.assign(it, { rack: b.spot, side: b.side, level: level.id, at }); list.push([at, at + wd]); placed = true; break;
      }
    }
    if (!placed && b.spot) notes.push("Was on " + layoutName(b.spot) + (b.level ? ", " + b.level + " level" : ""));
    it.note = notes.join(". ").slice(0, 300);
    out.push(it);
  });
  return out;
}

// ---- 60-day cleanup ----
export const RETENTION_DAYS = 60;
// Items shipped more than `days` ago. Accepts shipped times as milliseconds or as date text.
export function pickExpiredItems(items, nowMs = Date.now(), days = RETENTION_DAYS) {
  const cut = nowMs - days * 86400000;
  return items.filter(i => i && i.status === "shipped" && Number.isFinite(t0(i.shippedAt)) && t0(i.shippedAt) > 0 && t0(i.shippedAt) < cut);
}
