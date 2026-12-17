// What you track (wave 5): the details an item may have beside its customer and job, chosen by an admin while setting
// up the warehouse and later in Settings › What you track. PO and Item # can each be turned off, and the company may
// add up to OWN_MAX fields of its own ("BOL"), each an optional line of text on every item.
// Saved in meta/company.fields { po, itemNo, own: [{ id, name, on }] } (firestore.rules, validFields). An own field's
// value is saved on the item under its id, one of SLOTS (c1 to c5, in FIELDS in src/model.js and validItem).
// A field turned off is hidden from the forms, the item's details, search and Export, but what items hold is kept,
// so turning it back on shows it again. An own field is removed only while no item holds a value for it, so a slot
// given to a new field never shows an older field's values under the new name.
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js).
import { MAX_ITEM_NO, SLOTS } from "./model.js";
export { SLOTS };

export const OWN_MAX = 5;
// An own field's name: 1 to OWN_NAME_MAX characters. Its value on an item: up to OWN_VALUE_MAX (firestore.rules).
export const OWN_NAME_MAX = 30, OWN_VALUE_MAX = 100;
export const PO_MAX = 40;
// Until an admin saves a choice: PO and Item # on, no own fields (what every copy had before).
export const START_FIELDS = { po: true, itemNo: true, own: [] };

const tidy = s => String(s ?? "").replace(/\s+/g, " ").trim();
const goodOwn = f =>
  !!f && typeof f === "object" && SLOTS.includes(f.id) && typeof f.name === "string" && !!tidy(f.name) &&
  [...f.name].length <= OWN_NAME_MAX && typeof f.on === "boolean";

// The fields as the app uses them, from meta/company.fields as read (or nothing saved): a value that isn't right is
// left out (PO and Item # on; an own field that isn't right, or a second one with the same id, isn't shown).
export function fieldsOf(d) {
  if (!d || typeof d !== "object") return { ...START_FIELDS, own: [] };
  const own = [];
  for (const f of Array.isArray(d.own) ? d.own : [])
    if (goodOwn(f) && !own.some(o => o.id === f.id) && own.length < OWN_MAX) own.push({ id: f.id, name: tidy(f.name), on: f.on });
  return { po: d.po !== false, itemNo: d.itemNo !== false, own };
}

// The boxes an item form shows, in order, for the fields that are on: [{ key, name, max }].
export function fieldBoxes(F) {
  return [
    ...(F.po ? [{ key: "po", name: "PO", max: PO_MAX }] : []),
    ...(F.itemNo ? [{ key: "itemNo", name: "Item #", max: MAX_ITEM_NO }] : []),
    ...F.own.filter(f => f.on).map(f => ({ key: f.id, name: f.name, max: OWN_VALUE_MAX })),
  ];
}

// An item's value for a field as shown ("" for none). An older item's PO saved as the word "None" means no PO.
export const fieldValue = (it, key) => {
  const v = it && typeof it[key] === "string" ? it[key] : "";
  return key === "po" && v === "None" ? "" : v;
};

// How many of these items hold a value for an own field.
export const holding = (items, id) => items.filter(it => fieldValue(it, id) !== "").length;

// Names an own field can't take: the details every item already has.
// Import's own words for them too ("Order #" is read as the PO), so an own field's column is never taken for another.
const TAKEN = ["customer", "job", "po", "item #", "item", "type", "notes", "note", "weight", "label", "size", "order #", "where", "location", "dimensions"];

// An admin's edited list (the What you track boxes) checked and made ready to save. rows: { po, itemNo, own: [{ id,
// name, on }] } with id "" for a field added in the editor. items: every item this phone holds (a field holding values
// can't be removed: turn it off). base: the rows as the boxes were drawn: only what this admin changed since is taken
// (standard 7), so a card opened before another admin's save keeps their newer choice; a field they added that has no
// row here is kept. Returns { fields } or { problem, at } (at: the own row to fix, by its place).
export function checkFields(F, rows, items, base = F) {
  const same = (a, b) => !!a && !!b && tidy(a.name) === tidy(b.name) && !!a.on === !!b.on;
  rows = {
    po: rows.po === base.po ? F.po : rows.po,
    itemNo: rows.itemNo === base.itemNo ? F.itemNo : rows.itemNo,
    own: [
      ...rows.own.map(r => {
        const was = F.own.find(f => f.id === r.id);
        return r.id && was && same(r, base.own.find(b => b.id === r.id)) ? was : r;
      }),
      ...F.own.filter(f => !rows.own.some(r => r.id === f.id) && !base.own.some(b => b.id === f.id)),
    ],
  };
  const own = [],
    seen = new Set();
  for (const [at, r] of rows.own.entries()) {
    const name = tidy(r.name),
      was = F.own.find(f => f.id === r.id);
    if (!name) {
      if (!was) continue; // an empty new box: nothing to add
      const n = holding(items, was.id);
      if (n)
        return {
          problem: `${n === 1 ? "1 item has" : `${n.toLocaleString("en-US")} items have`} a ${was.name}, so it can't be removed. Untick it to hide it instead.`,
          at,
        };
      continue;
    }
    if ([...name].length > OWN_NAME_MAX) return { problem: `A field's name can be at most ${OWN_NAME_MAX} characters.`, at };
    const low = name.toLowerCase();
    if (TAKEN.includes(low) || TAKEN.includes(low.replace(/\s*#$/, " #")))
      return { problem: `Every item already has a ${name}. Pick another name.`, at };
    if (seen.has(low)) return { problem: `Two fields can't both be called ${name}.`, at };
    seen.add(low);
    own.push({ id: was ? was.id : "", name, on: !!r.on });
  }
  if (own.length > OWN_MAX) return { problem: `At most ${OWN_MAX} fields of your own.`, at: OWN_MAX };
  // A new field takes a slot no field still has.
  const free = SLOTS.filter(s => !own.some(f => f.id === s));
  for (const f of own) if (!f.id) f.id = free.shift();
  return { fields: { po: !!rows.po, itemNo: !!rows.itemNo, own } };
}

export const sameFields = (a, b) => JSON.stringify(fieldsOf(a)) === JSON.stringify(fieldsOf(b));
