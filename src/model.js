// Pure helpers for the warehouse data: label codes, what an item looks like in the database,
// what changed since the last save, rack sizes and the 60-day cleanup.
// No Firebase and no page here, so all of it is unit-tested (tests/unit/).

import { goodDepth } from "./space.js";
import { RACK_LEN_MIN, RACK_LEN_MAX, goodBay } from "./racks.js";

// ---- label codes ----
// Item labels are I-XXXX. The mixing step is one-to-one on 0..1048575, so no two numbers share a code.
const UNMIX = 582255; // 48271 × this is 1 (mod 1048576)
export const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function codeFor(n) {
  let v = (n * 48271 + 12345) % 1048576, s = "";
  for (let i = 0; i < 4; i++) { s = B32[v % 32] + s; v = Math.floor(v / 32); }
  return "I-" + s;
}
// The number behind a code (codeFor turned around), or -1 for characters no label has (I, L, O, U).
export function numberOf(code) {
  let v = 0;
  for (const c of code.slice(2)) { const d = B32.indexOf(c); if (d < 0) return -1; v = v * 32 + d; }
  return ((v - 12345 + 1048576) * UNMIX) % 1048576;
}
// Numbers handed out by the database (meta/seq): item labels count up from ITEM_START, blank labels from BLANK_START.
// Numbers from FALLBACK_START up are only used by a phone that is offline and has run out of reserved numbers.
export const ITEM_START = 5000, BLANK_START = 600000, FALLBACK_START = 400000;

// ---- items in the database ----
export const TYPES = ["pallet", "crate", "box", "unpal", "stock"];
// The company's own fields' values (What you track, src/fields.js): optional text, one per field, by its slot.
export const SLOTS = ["c1", "c2", "c3", "c4", "c5"];
export const FIELDS = ["code", "customer", "job", "po", "itemNo", ...SLOTS, "unknown", "note", "type", "l", "w", "h", "weight", "rack", "side", "level", "at", "flag",
  "by", "t", "hist", "addedAt", "addedBy", "shippedAt", "dock", "status", "floor", "stacked", "floorNote",
  "seenAt", "pin", "damage", "hold"];
export const HIST_MAX = 50;
// Not in FIELDS on purpose: `ch`, the database's time of an item's last change (catch-up sync, ADR 0016). Only
// src/sync.js sets it (serverTimestamp) and takes it off what it reads, so the map never compares or sends it back.

// On the floor (BA:4b, ADR 0011): `floor` is the letter of the floor storage the load is in ("A" for Floor A). When a load
// leaves the floor for a rack or Needs a spot, floor becomes null (never deleted): an older app deletes fields it
// doesn't know, and the database refuses that while the item is on the floor (keepsFloor in firestore.rules).
// `stacked: true`: sitting on another load, so it takes no floor of its own. Only on the floor.
// On the floor – other (BA:4c): `floor: "OTHER"` (its label is F-OTHER) and `floorNote`, where it stands ("by Dock 2"),
// 1 to NOTE_MAX characters. floorNote, like floor, becomes null when the load leaves, never deleted (keepsFloorNote).
export const FLOOR_LETTER = /^[A-Z]$/;
export const OTHER = "OTHER";
export const NOTE_MAX = 40;
export const onFloor = it => !!it && typeof it.floor === "string" && (FLOOR_LETTER.test(it.floor) || it.floor === OTHER);
export const onOther = it => onFloor(it) && it.floor === OTHER;
// A floor note as typed: spaces tidied, at most NOTE_MAX characters; "" when there is nothing to keep.
export const cleanNote = v => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX).trim() : "");

// Still here? and the pin (FP:1, FP:2, ADR 0014): a load On the floor – other keeps `seenAt`, when it was last seen
// (put there, or confirmed since), and may have a `pin`, { x, y } in floor plan units. Both only there and not shipped;
// null once the load leaves, never deleted (keepsSeenAt, keepsPin in firestore.rules).
export const goodPin = p => !!p && typeof p === "object" && Number.isFinite(p.x) && Number.isFinite(p.y);
// A load is due for Still here? once 2 days (48 hours) have passed since it was last seen. Loads from before FP:1 have
// no seenAt: the time they were put there (t) counts instead.
export const SEEN_MS = 48 * 3600000;
export const lastSeen = it => (typeof it.seenAt === "number" ? it.seenAt : typeof it.t === "number" ? it.t : 0);
export const stillHereDue = (it, now = Date.now()) => onOther(it) && !it.shippedAt && now - lastSeen(it) >= SEEN_MS;
// Its line under Needs attention: "Still here? Put down 3 days ago · by Dock 2" ("Last seen …" once confirmed since it
// was put there: seenAt later than t).
export function stillHereWords(it, now = Date.now()) {
  const days = Math.floor((now - lastSeen(it)) / 86400000),
    seen = typeof it.seenAt === "number" && typeof it.t === "number" && it.seenAt > it.t;
  return `Still here? ${seen ? "Last seen" : "Put down"} ${days === 1 ? "1 day" : `${days} days`} ago · ${cleanNote(it.floorNote) || "no note"}`;
}

// Stored too long: an item that came in (linked, added or imported: addedAt) more than the company's limit of days
// ago and isn't shipped, listed under Needs attention like Still here?. The limit is meta/company.tooLongDays, set by an
// admin in Settings › Stored too long: TOO_LONG_MAX at most, 0 for off, TOO_LONG_DAYS until an admin saves one.
// An item with no addedAt (none older than 90 days: addedAt came in before any real item) is never flagged.
export const TOO_LONG_DAYS = 90, TOO_LONG_MAX = 3650;
export const goodTooLong = v => Number.isInteger(v) && v >= 0 && v <= TOO_LONG_MAX;
const DAY_MS = 86400000;
export const daysIn = (it, now = Date.now()) => Math.floor((now - it.addedAt) / DAY_MS);
// Flagged from the day after the limit: with 90, an item in for 91 whole days.
export const storedTooLong = (it, limit, now = Date.now()) =>
  limit > 0 && !it.shippedAt && typeof it.addedAt === "number" && daysIn(it, now) > limit;
// Its line under Needs attention: "Stored too long: 124 days in the warehouse (limit 90)".
export const storedTooLongWords = (it, limit, now = Date.now()) =>
  `Stored too long: ${daysIn(it, now)} days in the warehouse (limit ${limit})`;

// Damaged on arrival (7A): `damage`, what was damaged when it came in, in a few words ("Corner crushed"), 1 to
// DAMAGE_MAX characters. Set when a blank label is linked or in Edit details, shown in the item's details, its history
// and on the customer's page. Cleared to null, never deleted: an older app drops fields it doesn't know from every
// change it saves, and the database refuses that while it is set (keepsDamage in firestore.rules). A fact about how the
// item came in, so it stays when the item is moved or shipped.
export const DAMAGE_MAX = 100;
// The damage as typed: spaces tidied, at most DAMAGE_MAX characters; "" when there is nothing to keep.
export const cleanDamage = v => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, DAMAGE_MAX).trim() : "");

// Hold (6A): `hold`, why an admin stopped an item from shipping ("Unpaid", "Customer asked"), 1 to HOLD_MAX
// characters. Only admins put an item on hold or release it (firestore.rules, keepsHold); while it is set the pick
// list can't tick it, Ship and a dock label leave it where it is, and the database refuses to save it as shipped.
// Released to null, never deleted (keepsHold, as keepsDamage). Shown in the item's details, a load's pop-up, the pick
// list, search ("on hold") and Export to Excel; its own history lines say who put it on hold and who released it.
export const HOLD_MAX = 100;
export const HOLD_REASONS = ["Unpaid", "Damaged", "Customer asked"];
export const cleanHold = v => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, HOLD_MAX).trim() : "");
// Group holds (ADR 0033): everything of one customer, or of one of their jobs, on hold at once, items that arrive later
// too. Kept in meta/holds, { holds: { key: { customer, job?, why, by, t } }, last: the key a save is about }, not on the
// items. The key is the customer (and job) as compared: spaces tidied, small letters; heldAll in firestore.rules makes
// the same one, and refuses to ship an item it finds. The map asks through src/app/base/holds.js, which has both kinds.
const holdName = v => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
export const holdKey = (customer, job = "") => holdName(customer) + (holdName(job) ? `\n${holdName(job)}` : "");
// The group holds an item is under: its customer's, its job's, or both. An item with no customer is under none.
export const groupHolds = (holds, it) =>
  !it || it.shippedAt || !holdName(it.customer)
    ? []
    : [...new Set([holdKey(it.customer), holdKey(it.customer, it.job)])].filter(k => Object.hasOwn(holds, k)).map(k => holds[k]);
export const goodHold = h => !!h && typeof h === "object" && !!holdName(h.customer) && !!cleanHold(h.why);

// Flag needs attention: `flag`, and why at the start of its note ("Can't find it"), where the office reads it. The
// flag's history line keeps the reason too, so clearing the flag takes just that off the note.
export const FLAG_MAX = 100;
export const FLAG_REASONS = ["Can't find it", "We damaged it", "Label won't scan"];
export const cleanFlag = v => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, FLAG_MAX).trim() : "");
export const noteFlagged = (note, why) => (note ? `${why}. ${note}` : why).slice(0, 300);
export const noteUnflagged = (note, why) =>
  !why || !note ? note || "" : note === why ? "" : note.startsWith(`${why}. `) ? note.slice(why.length + 2) : note;
// Why a flagged item needs attention, in words. One damaged on arrival is flagged as it comes in.
export const flagWords = it =>
  [it.damage && `Damaged on arrival: ${it.damage}`, it.note].filter(Boolean).join(". ") || "Flagged";

// Stored (on a rack or on the floor), Needs a spot (has a label, not on a rack or the floor yet) or Shipped.
export const statusOf = it => it.shippedAt ? "shipped" : onFloor(it) ? "stored" : !it.rack ? "needsSpot" : "stored";

// The record saved for an item: only known fields, nothing undefined, with its status worked out.
export function toDoc(it) {
  const d = {};
  for (const k of FIELDS) if (k !== "status" && it[k] !== undefined) d[k] = it[k];
  if (onFloor(d) && !d.rack) d.rack = null; // on the floor: no spot on a rack
  else if (d.floor !== undefined) d.floor = null; // a load that has left the floor
  if (!d.rack) { d.rack = null; delete d.side; delete d.level; delete d.at; }
  if (d.stacked !== true || !onFloor(d)) delete d.stacked;
  if (onOther(d) && cleanNote(d.floorNote)) d.floorNote = cleanNote(d.floorNote);
  else if (d.floorNote !== undefined) d.floorNote = null; // not on the floor – other (any more)
  // Last seen and the pin (ADR 0014): only on the floor – other, not shipped; null once it has left, never deleted.
  const here = onOther(d) && !d.shippedAt;
  if (here && typeof d.seenAt === "number") d.seenAt = Math.round(d.seenAt);
  else if (d.seenAt !== undefined) d.seenAt = null;
  if (here && goodPin(d.pin)) d.pin = { x: d.pin.x, y: d.pin.y };
  else if (d.pin !== undefined) d.pin = null;
  if (d.damage !== undefined) d.damage = cleanDamage(d.damage) || null;
  if (d.hold !== undefined) d.hold = cleanHold(d.hold) || null;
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

// ---- weight (BA:4a) ----
// An item's weight and a level's weight limit: whole pounds, 1 to MAX_LBS. Both optional.
export const MAX_LBS = 10000;
// An item's length, width and height: whole inches, 1 to MAX_SIZE (100 ft: long stock like pipe or steel; II,
// Alvaro 2026-12-14; was 200 in). firestore.rules (validItem) holds the same number.
export const MAX_SIZE = 1200;
// ---- item number (Import with several codes, 2026-12-16) ----
// An item number may hold several codes, separated by commas ("43, 56C, 23BND": one item known by each, Alvaro
// 2026-12-16). Saved as one text, the codes tidied to "a, b, c", at most MAX_ITEM_NO characters (was 40: room for
// several codes). firestore.rules (validItem) holds the same number.
export const MAX_ITEM_NO = 100;
// The codes in an item number as typed: each trimmed, spaces inside tidied, empty ones left out, leading zeros kept.
export const itemCodes = v =>
  String(v ?? "")
    .split(",")
    .map(c => c.replace(/\s+/g, " ").trim())
    .filter(Boolean);
// An item number as saved: its codes joined with ", " ("" when there are none).
export const tidyItemNo = v => itemCodes(v).join(", ");
export const goodWeight = v => Number.isInteger(v) && v >= 1 && v <= MAX_LBS;
// How far an item may hang over the front of a rack side or shelf, in inches (Alvaro, 2026-12-11).
export const OVERHANG = 3;
// Why an item can't go on a level of a rack side or shelf `depth` in deep: "deep" (both its sides are over the
// depth + OVERHANG, so even turned it won't go in: said first, as no level of it will do), "tall" (over the level's height
// limit), "heavy" (over its weight limit), or "" when it fits. No weight entered, or no depth entered, is never refused
// by it (Alvaro, 2026-12-08 and 2026-12-11).
export function misfit(it, lv, depth) {
  if (tooDeep(it, depth)) return "deep";
  if (it.h > lv.clear) return "tall";
  if (goodWeight(it.weight) && goodWeight(lv.maxWeight) && it.weight > lv.maxWeight) return "heavy";
  return "";
}
// The most an item may reach into a rack side or shelf `depth` in deep, and whether it is over that.
export const deepLimit = depth => depth + OVERHANG;
// An item goes on with its shorter side along the rack and its longer side into it. When the longer side is too deep
// but the shorter one fits, it is turned: the longer side runs along the rack instead (Alvaro, 2026-12-16: either
// its length or its width may be over the depth, not both). No depth entered: never turned.
export const turned = (it, depth) =>
  goodDepth(depth) && Math.max(it.l, it.w) > deepLimit(depth) && Math.min(it.l, it.w) <= deepLimit(depth);
// Inches the item takes along the rack or shelf, and how far it reaches into it.
export const alongOf = (it, depth) => (turned(it, depth) ? Math.max(it.l, it.w) : Math.min(it.l, it.w));
export const deepOf = (it, depth) => (turned(it, depth) ? Math.min(it.l, it.w) : Math.max(it.l, it.w));
export const tooDeep = (it, depth) => goodDepth(depth) && Math.min(it.l, it.w) > deepLimit(depth);

// ---- racks ----
const num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
// Rack length and levels from the database, or null if they are unusable (the app then keeps its own).
// Weight limits are saved as a map beside the levels ({ maxWeight: { middle: 300 } }), not inside them: the levels are
// saved as one list, and an older app saving it would drop a field it doesn't know. A map is merged, so it stays.
// Here each good limit is put on its level as maxWeight.
// A shelf (BA:6, ADR 0013) is kept beside the racks with kind "shelf", its letter, the side it is reached from ("f" or
// "b") and levelsGuess (its levels still the guess, "check this"); it may be shorter (from SHELF_MIN in) and have
// lower levels (from 6 in).
export const SHELF_MIN = 24;
export function cleanRack(r) {
  const shelf = !!r && r.kind === "shelf";
  if (shelf && (typeof r.letter !== "string" || !/^[A-Z]$/.test(r.letter) || !["f", "b"].includes(r.reach))) return null;
  if (!r || !num(r.len, shelf ? SHELF_MIN : RACK_LEN_MIN, RACK_LEN_MAX) || !Array.isArray(r.levels) || r.levels.length < 1 || r.levels.length > 6) return null;
  const levels = [];
  for (const l of r.levels) {
    if (!l || typeof l.id !== "string" || !l.id || typeof l.name !== "string" || !num(l.clear, shelf ? 6 : 12, 200)) return null;
    levels.push({ id: l.id.slice(0, 20), name: l.name.slice(0, 20), clear: Math.round(l.clear) });
  }
  const mw = r.maxWeight && typeof r.maxWeight === "object" && !Array.isArray(r.maxWeight) ? r.maxWeight : {};
  for (const l of levels) if (goodWeight(mw[l.id])) l.maxWeight = mw[l.id];
  // Rack depth (BA:2): kept when it's whole inches in range; missing or broken means "not entered yet".
  const out = goodDepth(r.depth) ? { len: Math.round(r.len), depth: r.depth, levels } : { len: Math.round(r.len), levels };
  // A rack's bay length (4A): kept when good, missing or broken means not set (8 ft sections).
  if (!shelf && goodBay(r.bay)) out.bay = r.bay;
  // Levels per bay (4A): bayLevels { "3": [{ id, name, clear, maxWeight? }] }, kept only with a bay length. A bay whose
  // levels are broken is left out (it uses the rack's); its weight limits are kept on its levels.
  const bl = out.bay && r.bayLevels && typeof r.bayLevels === "object" && !Array.isArray(r.bayLevels) ? r.bayLevels : {},
    bays = {};
  for (const [n, list] of Object.entries(bl)) {
    if (!/^[1-9]\d{0,3}$/.test(n) || !Array.isArray(list) || list.length < 1 || list.length > 6) continue;
    const ok = list.every(l => l && typeof l.id === "string" && l.id && typeof l.name === "string" && num(l.clear, 12, 200));
    if (ok && new Set(list.map(l => l.id)).size === list.length)
      bays[n] = list.map(l => ({ id: l.id.slice(0, 20), name: l.name.slice(0, 20), clear: Math.round(l.clear), ...(goodWeight(l.maxWeight) ? { maxWeight: l.maxWeight } : {}) }));
  }
  if (Object.keys(bays).length) out.bayLevels = bays;
  if (shelf) return { kind: "shelf", letter: r.letter, reach: r.reach, ...out, ...(r.levelsGuess === true ? { levelsGuess: true } : {}) };
  // A rack added on screen (SU:3a): its aisle letters, one per side it has, and whether its labels were printed.
  if (r.kind === "rack") {
    const sides = r.sides && typeof r.sides === "object" ? r.sides : {},
      own = Object.fromEntries(["w", "e"].filter(k => typeof sides[k] === "string" && /^[A-Z]$/.test(sides[k])).map(k => [k, sides[k]]));
    if (!Object.keys(own).length) return null;
    return { kind: "rack", sides: own, ...out, ...(r.levelsGuess === true ? { levelsGuess: true } : {}), ...(r.printed === true ? { printed: true } : {}), ...(r.gone === true ? { gone: true } : {}) };
  }
  return out;
}

// Milliseconds from a number or a date text (shipped times were once saved as text), or 0.
const t0 = (...v) => { for (const x of v) { const t = typeof x === "number" ? x : Date.parse(x || ""); if (Number.isFinite(t)) return t; } return 0; };

// ---- 60-day cleanup ----
export const RETENTION_DAYS = 60;
// Items shipped more than `days` ago. Accepts shipped times as milliseconds or as date text.
export function pickExpiredItems(items, nowMs = Date.now(), days = RETENTION_DAYS) {
  const cut = nowMs - days * 86400000;
  return items.filter(i => i && i.status === "shipped" && Number.isFinite(t0(i.shippedAt)) && t0(i.shippedAt) > 0 && t0(i.shippedAt) < cut);
}

// Search (QA 4): the typed text is split into words, and an item is found when every word is in one of its texts
// (job, customer, type, where it is…), so "acme 4100" and "pallet large" find it. A short word after a place word
// stays with it, so "Aisle A", "Rack 1", "Floor B" and "Job 41" are read as one, not as "a" and "1" alone.
const PLACE_WORDS = new Set(["job", "aisle", "rack", "shelf", "floor", "level", "section", "unit", "dock"]);
export function searchWords(q) {
  const w = [];
  for (const t of String(q).trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    const last = w.length ? w[w.length - 1].split(" ").pop() : "";
    if (PLACE_WORDS.has(last) && /^([a-z]|\d+)$/.test(t)) w[w.length - 1] += " " + t;
    else w.push(t);
  }
  return w;
}
export function matchesWords(words, texts) {
  const s = texts.filter(Boolean).map(t => String(t).toLowerCase());
  return words.length > 0 && words.every(w => s.some(t => t.includes(w)));
}
// A question ("Where's job 4100?", "pallets for Acme"): its words without the ones that only ask, so it can be searched
// again when nothing has every word as typed (a customer named "The Home Co" is still found as typed). A word that
// changes the answer ("not", "over", "yesterday") stays, so those find nothing rather than the wrong items.
// shipped: for a list of what shipped, where "did it ship" and "left" say nothing new. Only small words: [].
const ASKING = new Set(("where wheres what whats which who when how many much is are was were do does did have has had be been can could " +
  "i im we you me my our your their his her its it they them a an the this that these those any all some of for from to in at on by with there here " +
  "find show get give tell see look looking need want please item items stuff thing things job jobs label customer").split(" "));
const SHIPPED_ASKING = new Set(["ship", "shipped", "ships", "shipping", "shipment", "shipments", "leave", "left", "gone", "go", "went", "out", "yet"]);
// Whether an item has every word of a question: in its own texts, or as what a question calls its job and PO
// ("job 4100", "po 77" for the PO saved as PO-77).
export const matchesAsked = (words, texts, job, po) =>
  words.length > 0 && words.every(w => matchesWords([w], [...texts, /^job ./.test(w) && job && `job ${job}`, /^po ./.test(w) && po && `po ${String(po).replace(/^po[\s#:-]*/i, "")}`]));
const ONE_OF = { pallets: "pallet", crates: "crate", boxes: "box" };
export function askedWords(q, shipped = false) {
  const plain = String(q).toLowerCase().replace(/[’‘]/g, "'").split(/\s+/)
    .map(t => t.replace(/^[("'“#]+|[)"'”?!.,;:]+$/g, "").replace(/'s$/, ""))
    .map(t => (Object.hasOwn(ONE_OF, t) ? ONE_OF[t] : t));
  // "PO 4100" and "on hold" stay whole, as a place does, so they never find job 4100 or a customer named Holden.
  const words = [];
  for (const w of searchWords(plain.filter(Boolean).join(" "))) {
    const last = words[words.length - 1];
    if ((last === "po" && /\d/.test(w)) || (last === "on" && w === "hold")) words[words.length - 1] += " " + w;
    else words.push(w);
  }
  return words.filter(w => !ASKING.has(w) && !(shipped && SHIPPED_ASKING.has(w)));
}
