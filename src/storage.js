// The Storage report (SR): what each customer has in the warehouse now, for billing. Per customer: its items, the
// square feet they take and how long each has been stored. Worked out from the items the phone already has (no reads).
// No Firebase and no page here, so it is unit-tested (tests/unit/).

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

// Days stored: whole days (24 hours each) since it came in, 0 the first day; the same count as Stored too long's
// (daysIn in src/model.js), so the report and Needs attention agree. Never below 0 (a phone whose clock is behind).
export const daysStored = (from, now = Date.now()) => Math.max(0, Math.floor((now - from) / 864e5));

export { dateWords } from "./dates.js";

// A label as screens and the pick list write it: "0C1S", without the "I-" its QR code carries (QA 11). Excel files keep
// the whole code, as staff exports do.
export const labelWords = code => String(code ?? "").replace(/^I-/, "");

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

// ---- Customer views (CV, ADR 0018) ----
// A customer contact signs in and reads one document: their customer's view, made here from the items a staff phone
// already holds (src/sync.js saves it; firestore.rules, /views). Only the fields below go in: never who moved an item,
// its notes, history, flag or where it is (rack, side, floor). tests/unit/ checks every row holds only these.
// damage (7A) only on a row whose item was marked damaged on arrival: what was damaged.
export const VIEW_FIELDS = ["code", "job", "po", "itemNo", "type", "l", "w", "h", "lbs", "sqft", "since", "spot", "pick", "damage"];
// A customer's request (CR, ADR 0020): at most this many labels, and a note this long (firestore.rules, /requests).
export const REQUEST_MAX = 200, REQUEST_NOTE_MAX = 300;
export const VIEW_MAX = 3000; // rows in one view (a document holds at most 1 MiB; a row is about 150 bytes)

// The key of a customer's view (its document id): the name as the Storage report groups it (spaces squeezed, capitals
// ignored), as letters and digits joined by "-" (at most 60), then a fingerprint of the whole name so two names that
// look alike ("A&B", "A B") never share one. "" for no customer ("Not set"), which has no view.
export function viewKey(name) {
  const n = String(name || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!n) return "";
  let h = 2166136261;
  for (const ch of n) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  const slug = n.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `c-${slug ? slug + "-" : ""}${(h >>> 0).toString(36)}`;
}
// The customer a typed name was probably meant to be ("Habor Glass" for "Harbor Glass"), or "". Only a close match: one
// letter wrong, missing, extra or swapped with the next, two in a name of 10 letters or more, and never a name with
// other digits ("Unit 12" isn't "Unit 13"). A name that is already a customer is right as it is.
export function closeCustomer(typed, names) {
  const tidy = s => String(s || "").replace(/\s+/g, " ").trim(),
    digits = s => s.replace(/\D/g, ""),
    t = tidy(typed).toLowerCase(),
    all = [...new Set(names.map(tidy).filter(Boolean))];
  if (!t || all.some(n => n.toLowerCase() === t)) return "";
  let best = "", least = 3;
  for (const name of all) {
    const n = name.toLowerCase(), len = Math.min(n.length, t.length), most = len >= 10 ? 2 : len >= 4 ? 1 : 0;
    if (Math.abs(n.length - t.length) > most || digits(n) !== digits(t)) continue;
    const d = lettersApart(t, n);
    if (d <= most && d < least) { best = name; least = d; }
  }
  return best;
}
// How many letters to change, add, drop or swap with the next one to turn a into b.
function lettersApart(a, b) {
  const D = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i + j)); // only its edges count: the rest is worked out below
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) D[i][j] = Math.min(D[i][j], D[i - 2][j - 2] + 1);
    }
  return D[a.length][b.length];
}
// One row: the item's own fields that a customer may see. spot: true while it still needs a spot ("Not put away yet").
// pick: true while it is on the pick list (QA wave 3): their page says "On the pick list" from it, not from the request.
const tenth = n => Math.round(n * 10) / 10;
function viewRow(r, onList) {
  const it = r.it;
  return {
    code: it.code || "",
    job: it.job || "",
    po: it.po || "",
    itemNo: it.itemNo || "",
    type: it.type,
    l: it.l,
    w: it.w,
    h: it.h,
    lbs: r.lbs,
    sqft: tenth(r.sqft),
    since: r.since,
    spot: it.status === "needsSpot",
    pick: onList.has(it.code),
    ...(it.damage ? { damage: it.damage } : {}),
  };
}
// Every customer's view, from the items in the warehouse now (as storageReport takes them). Returns a Map of key ->
// { name, count, sqft, lbs, noWeight, items }, longest stored first, at most VIEW_MAX rows (count is all of them).
// onList: the labels of the items on the pick list. max: Infinity for a file, which has no size limit.
export function viewsOf(items, now = Date.now(), onList = [], max = VIEW_MAX) {
  const pl = new Set(onList);
  const out = new Map();
  for (const c of storageReport(items, now).customers) {
    const key = viewKey(c.name === NO_CUSTOMER ? "" : c.name);
    if (!key) continue;
    out.set(key, {
      name: c.name.slice(0, 80),
      count: c.count,
      sqft: tenth(c.sqft),
      lbs: c.lbs,
      noWeight: c.noWeight,
      items: c.items.slice(0, max).map(r => viewRow(r, pl)),
      // The rows' labels (CR): firestore.rules checks a customer's request against them.
      codes: c.items.slice(0, max).map(r => r.it.code || ""),
    });
  }
  return out;
}
// The view of a customer with nothing in the warehouse now (all shipped, or renamed): saved so their page empties.
export const emptyView = name => ({ name: String(name || "").replace(/\s+/g, " ").trim().slice(0, 80) || NO_CUSTOMER, count: 0, sqft: 0, lbs: 0, noWeight: 0, items: [], codes: [] });
