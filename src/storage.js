// The Storage report (SR): what each customer has in the warehouse now, for billing. Per customer: its items, the
// square feet they take and how long each has been stored. Worked out from the items the phone already has (no reads).
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js).

import { goodWeight } from "./model.js";

const SQIN = 144; // square inches in a square foot
export const NO_CUSTOMER = "Not set"; // items from before customers were asked for, and unknown items not filled in

// An item's square feet: its own footprint, length × width, wherever it is (a stacked load too: Alvaro, 2026-12-16).
export const itemSqft = it => (Number.isFinite(it.l) && Number.isFinite(it.w) ? (it.l * it.w) / SQIN : 0);

// When an item came in: addedAt, else its oldest history entry, else its last move (`t`). null when none is known.
export function cameIn(it) {
  if (Number.isFinite(it.addedAt) && it.addedAt > 0) return it.addedAt;
  const ts = (Array.isArray(it.hist) ? it.hist : []).map(h => h && h.t).filter(t => Number.isFinite(t) && t > 0);
  if (ts.length) return Math.min(...ts);
  return Number.isFinite(it.t) && it.t > 0 ? it.t : null;
}

// Days stored: whole calendar days, on the phone's own calendar, from the day it came in to today (0 the day it came).
// Counted on dates, not 24-hour steps, so a box in at 4 pm yesterday is 1 day today at 9 am, and a clock change
// doesn't shift it. Never below 0 (a phone whose clock is behind another's).
export function daysStored(from, now = Date.now()) {
  const a = new Date(from),
    b = new Date(now),
    da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()),
    db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((db - da) / 864e5));
}

// items: every item in the warehouse now (stored or needing a spot; not shipped). One row per customer, names that
// differ only in capitals or spaces taken as one (shown as first seen), A to Z, "Not set" last. Each customer's items
// are the longest stored first; an item whose day in isn't known has days null and comes last.
// Weight (Alvaro, 2026-12-16): `lbs` adds up the items that have one; `noWeight` counts the ones that don't
// ("Weight not entered"), so a total is never taken for complete when it isn't.
// Returns { customers: [{ key, name, count, sqft, lbs, noWeight, longest, items: [{ it, sqft, lbs, since, days }] }],
// count, sqft, lbs, noWeight }.
export function storageReport(items, now = Date.now()) {
  const by = new Map();
  for (const it of items) {
    if (!it || it.shippedAt) continue;
    const typed = String(it.customer || "").replace(/\s+/g, " ").trim(),
      name = typed || NO_CUSTOMER,
      key = typed ? "c:" + typed.toLowerCase() : ""; // "" is no customer (shown "Not set"), whatever a customer is called
    if (!by.has(key)) by.set(key, { name, items: [] });
    const since = cameIn(it);
    by.get(key).items.push({ it, sqft: itemSqft(it), lbs: goodWeight(it.weight) ? it.weight : null, since, days: since === null ? null : daysStored(since, now) });
  }
  const customers = [...by.entries()]
    .sort(([a, x], [b, y]) => (!a ? 1 : !b ? -1 : x.name.localeCompare(y.name, undefined, { sensitivity: "base" })))
    .map(([key, c]) => {
      c.items.sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
      const known = c.items.filter(r => r.days !== null);
      return {
        key, // "" for no customer, else "c:" and the name in small letters
        name: c.name,
        count: c.items.length,
        sqft: c.items.reduce((t, r) => t + r.sqft, 0),
        lbs: c.items.reduce((t, r) => t + (r.lbs || 0), 0),
        noWeight: c.items.filter(r => r.lbs === null).length,
        longest: known.length ? known[0].days : null,
        items: c.items,
      };
    });
  return {
    customers,
    count: customers.reduce((t, c) => t + c.count, 0),
    sqft: customers.reduce((t, c) => t + c.sqft, 0),
    lbs: customers.reduce((t, c) => t + c.lbs, 0),
    noWeight: customers.reduce((t, c) => t + c.noWeight, 0),
  };
}
