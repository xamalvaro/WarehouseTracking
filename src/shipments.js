// The shipping record (5B, ADR 0023): what shipped, when, from which dock and who shipped it, kept 2 years. The items
// themselves are deleted 60 days after they ship (the 60-day cleanup); this record stays.
// One record per customer each time items ship (the pick list's Ship, or a dock label scanned), so one record is what
// one packing slip lists (wave 6, PS-date-count) and a customer's shipped history (wave 6) is their own records.
// No page and no Firebase here, so it is unit-tested (tests/unit.test.js). src/sync.js saves what it makes.
import { SLOTS } from "./model.js";
import { fieldValue } from "./fields.js";
import { viewKey } from "./storage.js";

export const SHIPMENT_KEEP_DAYS = 730; // 2 years
export const SHIPMENT_MAX = 500; // items in one record (firestore.rules); more for one customer make more records
// The fields a row keeps of each item: enough to list it on a slip or a customer's page after the item is deleted.
export const SHIPMENT_ROW = ["id", "code", "job", "po", "itemNo", ...SLOTS, "type", "l", "w", "h", "weight", "from"];

// One row: the item as it was when it left. from: where it left from, in the words its history uses.
// An empty or missing field is left out (standard 25), so a row holds only what the item had.
function rowOf(it, from) {
  const r = {};
  for (const k of SHIPMENT_ROW) {
    const v = k === "from" ? String(from || "") : typeof it[k] === "number" ? it[k] : fieldValue(it, k);
    if (typeof v === "number" ? Number.isFinite(v) && v > 0 : v.trim()) r[k] = v;
  }
  return r;
}

// shipped: [{ it, from }] in the order they shipped. Returns the records to save, one per customer (no customer: its
// own record, customer ""), customers in the order their first item shipped, each with at most SHIPMENT_MAX rows.
// view: the customer's view key (storage.js viewKey, "" for none), so a customer's records are found by it.
export function shipmentsOf(shipped, { at, dock, by, email }) {
  const groups = new Map();
  for (const { it, from } of shipped) {
    if (!it || !it.id) continue;
    const name = String(it.customer || "").replace(/\s+/g, " ").trim().slice(0, 80),
      key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, rows: [] });
    groups.get(key).rows.push(rowOf(it, from));
  }
  const out = [];
  for (const { name, rows } of groups.values())
    for (let i = 0; i < rows.length; i += SHIPMENT_MAX)
      out.push({ at, dock, by, email, customer: name, view: viewKey(name), items: rows.slice(i, i + SHIPMENT_MAX) });
  return out;
}
