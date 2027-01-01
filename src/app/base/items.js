// What an item is: its types, size, fields, how it fits where it is, and what needs attention about it.
import { dateWords } from "../../storage.js";
import { pinProblem } from "../../pin.js";
import { crossesUpright, levelsIn, bayAt, levelSpans } from "../../racks.js";
import { SLOTS, OWN_VALUE_MAX, fieldBoxes, fieldValue } from "../../fields.js";
import {
  misfit,
  tooDeep,
  deepLimit,
  alongOf,
  goodWeight,
  MAX_ITEM_NO,
  tidyItemNo,
  MAX_LBS,
  MAX_SIZE,
  onFloor,
  onOther,
  stillHereDue,
  stillHereWords,
  storedTooLong,
  storedTooLongWords,
} from "../../model.js";
import { esc } from "./dom.js";
import { ITEMS_L, SHELF_SET, RK, FC, faceOfItem } from "./racks-drawn.js";
import { TOO_LONG, COMPANY } from "./company-now.js";
import { ITEMS } from "./item-lists.js";
import { floorOf, pinnedOf } from "./floor-places.js";

export const TYPES = {
  pallet: { name: "Pallet", sized: 1 },
  crate: { name: "Crate", sized: 1 },
  box: { name: "Box" },
  unpal: { name: "Un-palletized" },
  stock: { name: "Stock items" },
};
export const SIZEN = { S: "Small", M: "Medium", L: "Large", XL: "Oversize" };
export function sizeOf(d) {
  const a = Math.min(d.l, d.w),
    b = Math.max(d.l, d.w),
    h = d.h;
  if (b > 50 || h > 85) return "XL";
  if (b <= 25 && h <= 25) return "S";
  if (a > 40 || b > 48 || h > 50) return "L";
  return "M";
}
// Inches along rack or shelf r (its own, by default): its shorter side, or its longer one when only turned it fits the depth.
export const along = (it, r = RK(it.rack)) => alongOf(it, r?.depth);
// What placing needs to know about an item: its type, size and weight (when entered).
export const dimsOf = it => ({
  type: it.type,
  l: it.l,
  w: it.w,
  h: it.h,
  ...(goodWeight(it.weight) ? { weight: it.weight } : {}),
});
// Why an item can't go on a level of rack or shelf r, in words (BA:4a): too tall, too heavy, too deep, or "" when it fits.
export function misfitWords(it, lv, r) {
  const why = misfit(it, lv, r.depth);
  return why === "tall"
    ? `Too tall for ${lvWords(lv, true)}: ${it.h} in, limit ${lv.clear} in.`
    : why === "heavy"
      ? `Too heavy for ${lvWords(lv, true)}: ${it.weight.toLocaleString()} lbs, limit ${lv.maxWeight.toLocaleString()} lbs.`
      : why === "deep"
        ? `Too deep for ${deepWords(it, r)}.`
        : "";
}
// "Shelf 1: 36 in, limit 27 in (24 in deep)": an item's shorter side (turned, it still won't go in) against what a
// rack side or shelf takes (OVERHANG).
const deepWords = (it, r) =>
  `${r.name}: ${Math.min(it.l, it.w)} in, limit ${deepLimit(r.depth)} in (${r.depth} in deep)`;
// A weight typed in a form: null when left empty, the pounds when good, NaN when it isn't whole pounds 1 to 10,000.
export function weightIn(input) {
  if (input.validity.badInput) return NaN;
  const t = input.value.trim();
  if (!t) return null;
  return goodWeight(+t) ? +t : NaN;
}
export const SIZE_ERR = `Sizes must be between 1 and ${MAX_SIZE.toLocaleString()} in (${MAX_SIZE / 12} ft).`;
export const WEIGHT_ERR = `Weight must be whole pounds from 1 to ${MAX_LBS.toLocaleString()}, or left empty.`;
// What you track (src/fields.js): the optional boxes an item form shows, PO, Item # and the company's own fields that
// are on, in a two-column grid. vals: what they start with. idOf: for a form whose boxes have ids (Add item here),
// a box's id from its key; otherwise each box has its key as its name.
const PLACE_IDS = { po: "pPO", itemNo: "pItem" };
export const placeId = k => PLACE_IDS[k] || `p${k}`;
export const fieldInputs = (vals = {}, idOf = null) => {
  const B = fieldBoxes(COMPANY.fields);
  return B.length
    ? `<div class="g2">${B.map(
        b =>
          `<label>${esc(b.name)} (optional)<input ${idOf ? `id="${idOf(b.key)}" data-pd="${esc(b.key)}"` : `name="${esc(b.key)}"`} autocomplete="off" maxlength="${b.max}" value="${esc(fieldValue(vals, b.key))}"></label>`,
      ).join("")}</div>`
    : "";
};
// The field keys an item form can show.
export const FIELD_KEYS = ["po", "itemNo", ...SLOTS];
// What a form with name= boxes holds, for the boxes it has (drawn before another admin turned a field on or off: its
// own boxes count, so a field it never showed is left as the item has it, and what was typed is kept).
export const fieldsFrom = form =>
  Object.fromEntries(FIELD_KEYS.filter(k => form[k] && form[k].tagName === "INPUT").map(k => [k, form[k].value]));
// The item's details lines for the fields that are on: PO (None when empty), Item # and own fields when they have one.
export const fieldsDl = it =>
  fieldBoxes(COMPANY.fields)
    .filter(b => b.key === "po" || fieldValue(it, b.key))
    .map(b => `<dt>${esc(b.name)}</dt><dd>${esc(fieldValue(it, b.key) || "None")}</dd>`)
    .join("");
export const weightBox = (name, v, id) =>
  `<label>Weight (lbs, optional)<input ${id ? `id="${id}"` : `name="${name}"`} type="number" min="1" max="${MAX_LBS}" step="1" value="${v ?? ""}" inputmode="numeric" placeholder="Not entered"></label>`;
// An item's level: the one with its id among the levels of the bay it is in (4A: a bay can have its own levels).
export const levelsAt = it => levelsIn(RK(it.rack), bayAt(RK(it.rack), it.at, along(it)));
export const levelOf = it => RK(it.rack) && levelsAt(it).find(l => l.id === it.level);
// A level in words: "Middle level" on a rack, "level 2" on a shelf (BA:6: its levels are "Level 1" up); "? level"
// for a level that's gone. the: "the Middle level" (a shelf's stays "level 2").
export const lvWords = (lv, the) =>
  !lv ? "? level" : /^Level \d/.test(lv.name) ? lv.name.toLowerCase() : `${the ? "the " : ""}${lv.name} level`;
export function whereWords(it) {
  const r = RK(it.rack),
    c = (it.at + along(it) / 2) / r.len;
  if (it.at + along(it) > r.len) return r.shelf ? "past the end of the shelf" : "past the end of the rack";
  return c < 1 / 3 ? "near the back wall" : c < 2 / 3 ? "middle of the rack" : "near the front";
}
// A customer's short form, where only a few letters fit (a load's plate in the floor view): the first letters of its
// first two words ("Summit Millwork" → "SM"), or of a one-word name its first two letters ("Acme" → "AC").
export const custShort = c => {
  const w = String(c || "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "").slice(0, 2)).toUpperCase();
};
// How an item is named on screen: customer and job (items from before customers were asked for show the job only).
// An unknown item (details to be filled in later) is called that until someone fills them in.
export const itemName = it =>
  it.unknown
    ? "Unknown item" + (it.customer || it.job ? ` (${[it.customer, it.job].filter(Boolean).join(" · ")})` : "")
    : it.customer
      ? `${it.customer} · ${it.job}`
      : it.job;
// Customer and job are required (customer not for an old item that never had one); PO, item number and the company's
// own fields (What you track) are optional. An item number may hold several codes separated by commas, saved tidied
// ("43, 56C"). An own field is taken only when the form had its box (in v), and left out when empty.
// An unknown item needs none of them. Returns the cleaned fields, or a message and the first missing one.
export function itemFields(v, { unknown = false, needCustomer = true } = {}) {
  const t = (x, n) =>
      String(x || "")
        .trim()
        .slice(0, n),
    f = {
      customer: t(v.customer, 80),
      job: t(v.job, 80),
      po: t(v.po, 40),
      itemNo: t(tidyItemNo(v.itemNo), MAX_ITEM_NO),
    };
  if (unknown && f.customer && f.job) unknown = false; // filled in: no longer unknown
  const miss = unknown ? [] : [needCustomer && !f.customer && "customer", !f.job && "job"].filter(Boolean);
  if (miss.length) return { err: `Fill in the ${miss.join(" and ")} first.`, miss };
  if (!f.customer) delete f.customer;
  if (!f.itemNo) delete f.itemNo;
  for (const k of SLOTS)
    if (k in v && String(v[k] ?? "").trim()) f[k] = t(String(v[k]).replace(/\s+/g, " "), OWN_VALUE_MAX);
  if (unknown) f.unknown = true;
  return { f };
}
export function typeName(it) {
  const t = TYPES[it.type];
  if (!t.sized) return t.name;
  const z = sizeOf(it);
  return z === "XL" ? `Oversize ${t.name.toLowerCase()}` : `${t.name} · ${SIZEN[z]}`;
}
export function problems(it) {
  const p = [];
  if (it.unknown) p.push("Unknown item: fill in its details");
  // Stored too long: on a rack, a shelf or the floor, counted from when it came in. Not Needs a spot: listed there already.
  if ((it.rack || onFloor(it)) && storedTooLong(it, TOO_LONG)) p.push(storedTooLongWords(it, TOO_LONG));
  // On the floor (BA:4b): only its floor storage can be wrong, taken off the floor plan meanwhile.
  if (onFloor(it)) {
    if (!onOther(it) && !floorOf(it.floor)) p.push(`Floor ${it.floor} is no longer on the floor plan`);
    // Still here? (FP:1): on the floor – other and not seen for 2 days.
    if (stillHereDue(it)) p.push(stillHereWords(it));
    // Its pin (FP:2), left on a rack, a zone, floor storage or outside the walls by a later floor plan edit.
    if (pinnedOf(it)) {
      const w = pinProblem(ITEMS_L, it.pin);
      if (w) p.push(w);
    }
    return p;
  }
  if (!it.rack) return p; // needs a spot: no rack to be wrong about
  // On a rack or shelf this app doesn't know (a shelf deleted on another phone at the same moment): find it a spot.
  if (!faceOfItem(it)) {
    p.push(
      `${RK(it.rack) || SHELF_SET[it.rack] ? "Its shelf" : "Its rack or shelf"} is no longer on the map: find it a spot`,
    );
    return p;
  }
  const lv = levelOf(it),
    r = RK(it.rack);
  if (!lv) p.push("Its level was removed");
  else {
    if (it.h > lv.clear) p.push(`Too tall for ${lvWords(lv, true)} (${it.h} in, limit ${lv.clear} in)`);
    if (misfit({ ...it, h: 0 }, lv, null) === "heavy")
      p.push(
        `Too heavy for ${lvWords(lv, true)} (${it.weight.toLocaleString()} lbs, limit ${lv.maxWeight.toLocaleString()} lbs)`,
      );
  }
  if (tooDeep(it, r.depth))
    p.push(`Too deep for ${r.name} (${Math.min(it.l, it.w)} in, limit ${deepLimit(r.depth)} in)`);
  if (it.at + along(it) > r.len) p.push(r.shelf ? "Runs past the end of the shelf" : "Runs past the end of the rack");
  // A rack's bays (4A): an item can't stand across an upright.
  if (crossesUpright(r, it.at, along(it))) p.push("Crosses an upright: move it into one bay");
  return p;
}
export const needsAttn = it => it.flag || problems(it).length > 0;
export const onFace = (f, lv) =>
  ITEMS.filter(i => i.rack === FC(f).rack && i.side === FC(f).side && (!lv || i.level === lv));
// How full one level of a rack side is, against the bays that have it (4A).
export const fillOf = (f, lv) =>
  Math.min(
    1,
    onFace(f, lv).reduce((a, i) => a + along(i), 0) /
      Math.max(
        1,
        levelSpans(RK(FC(f).rack), lv).reduce((t, s) => t + s.b - s.a, 0),
      ),
  );
export const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
export function when(t) {
  const d = new Date(t),
    now = new Date();
  if (now - d > 6 * 864e5) return dateWords(t);
  const day =
    d.toDateString() === now.toDateString()
      ? "today"
      : new Date(now - 864e5).toDateString() === d.toDateString()
        ? "yesterday"
        : d.toLocaleDateString([], { weekday: "short" });
  return `${day} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
