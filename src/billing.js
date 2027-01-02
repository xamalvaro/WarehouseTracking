// Billing (wave 1, ADR 0027): each customer's bill for a month, worked out from the warehouse's own rates in
// Settings › Billing (meta/billing). No Firebase and no page here, so it is unit-tested (tests/unit/).
//
// A bill has sections (SECTIONS). Two sorts:
//   - worked out: from the items (Storage). Worked out live while a month is open; saved whole when it is closed
//     (bills/{month}_{key}), so a later rate change, or the 60-day cleanup of shipped items, never changes it.
//   - charges: saved one by one in the ledger (charges/{id}) as they happen, each with its month and customer (Other
//     charges; Supplies, wave 2A; Handling is wave 2's). A closed month's charges can't be added or removed (rules).
// Money is whole cents everywhere (a rate may have more decimals: $0.035 per lb); amounts on screen go through money().

import { goodWeight, RETENTION_DAYS, TYPES } from "./model.js";
import { cameIn, viewKey, dateWords, labelWords, NO_CUSTOMER } from "./storage.js";

// ---- Settings › Billing ----
// How storage is charged. Only by the pound so far; the other methods (by the pallet, the sq ft, the cubic ft) are
// added here later, each with its own rate in `rates` and its own sum in storageCharge.
export const METHODS = { lb: { name: "By the pound", unit: "lb" } };
export const PARTIAL = { full: "Charge the full month", days: "Charge only the days stored" };
// Placeholder starting values, until an admin saves Settings › Billing (Alvaro, 2026-12-18: build before GK's answers).
export const DEFAULT_BILLING = { method: "lb", rates: { lb: 0.05 }, divisor: 194, partial: "full", handling: {}, supplies: [] };
// Handling (wave 2B): a price in and a price out for each item type, in dollars ({ crate: { in: 5, out: 7.5 } }).
// A type or a price not set is $0: no handling line.
export const TYPE_NAMES = { pallet: "Pallet", crate: "Crate", box: "Box", unpal: "Un-palletized", stock: "Stock items" };
export const RATE_MAX = 1000, DIVISOR_MAX = 1000, CHARGE_MAX = 10000000; // $1,000 a unit; 1 to 1,000; $100,000 a charge
export const DESC_MAX = 120;

// meta/billing as read (missing or broken fields take the starting value). placeholder: nobody has saved storage's
// terms yet.
export function billingOf(d) {
  const x = d && typeof d === "object" ? d : {},
    rates = x.rates && typeof x.rates === "object" ? x.rates : {};
  return {
    method: METHODS[x.method] ? x.method : DEFAULT_BILLING.method,
    rates: { ...DEFAULT_BILLING.rates, ...Object.fromEntries(Object.entries(rates).filter(([, v]) => goodRate(v))) },
    divisor: goodDivisor(x.divisor) ? x.divisor : DEFAULT_BILLING.divisor,
    partial: PARTIAL[x.partial] ? x.partial : DEFAULT_BILLING.partial,
    handling: handlingOf(x.handling),
    supplies: suppliesOf(x.supplies),
    // Send bills to customers' pages (off until an admin turns it on): Check and send on a closed month.
    send: x.send === true,
    // On every closed bill: days to pay, counted from the day the month is closed (0: no due date), and how to pay.
    due: goodDue(x.due) ? x.due : 0,
    pay: payOf(x.pay),
    // Only handling or the supplies list saved (wave 2) still leaves storage on the starting values.
    placeholder: !["method", "rates", "divisor", "partial"].some(k => k in x),
  };
}
// meta/billing.handling as read: every type, both prices, a missing or broken one $0.
function handlingOf(h) {
  const x = h && typeof h === "object" ? h : {};
  return Object.fromEntries(TYPES.map(t => [t, { in: goodRate(x[t]?.in) ? x[t].in : 0, out: goodRate(x[t]?.out) ? x[t].out : 0 }]));
}
export const goodRate = v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= RATE_MAX;
export const DUE_MAX = 365;
export const PAY_MAX = 300; // firestore.rules has the same limits
const goodDue = v => Number.isInteger(v) && v >= 0 && v <= DUE_MAX;
const payOf = v => (typeof v === "string" ? v.trim().slice(0, PAY_MAX) : "");
// The days to pay as typed: "" is 0 (no due date); null when it isn't a whole number of days.
export function readDue(s) {
  const t = String(s ?? "").trim(),
    v = Number(t || 0);
  return /^\d*$/.test(t) && goodDue(v) ? v : null;
}
export const goodDivisor = v => Number.isInteger(v) && v >= 1 && v <= DIVISOR_MAX;
// A rate typed in a box: "$0.05", "0.05", ".05" → 0.05, at most 4 decimals. null when it isn't one.
export function readRate(s) {
  const t = String(s ?? "").replace(/[$,\s]/g, "");
  if (!/^(\d+(\.\d{0,4})?|\.\d{1,4})$/.test(t)) return null;
  const v = Number(t);
  return goodRate(v) ? v : null;
}
// An amount typed in a box: "$85", "1,200.50", "-20" (a minus takes it off the bill) → whole cents. null when it isn't one.
export function readCents(s) {
  const t = String(s ?? "").replace(/[$,\s]/g, "");
  if (!/^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c !== 0 && Math.abs(c) <= CHARGE_MAX ? c : null;
}

// ---- supplies (wave 2A) ----
// The supplies price list (Settings › Billing, admins): [{ name, cents }], a price each in whole cents. Staff tap Add
// supplies on an item's details or a shipment, pick one and a quantity: a charge of kind "supplies" on that customer's
// bill for this month (supplyCharge). The rules check the list's size only (they can't look inside each entry), so
// what is read is tidied here: a broken entry, or a second one with the same name, is left out.
export const SUPPLIES_MAX = 40, SUPPLY_NAME_MAX = 40, SUPPLY_QTY_MAX = 1000, SUPPLY_PRICE_MAX = 100000; // $1,000 each
// Who added a supplies charge can take it back (Undo) this long after, by its time (firestore.rules says the same).
export const SUPPLY_UNDO_MS = 10 * 60000;
export const supplyName = s => String(s ?? "").replace(/\s+/g, " ").trim();
export function suppliesOf(list) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const name = supplyName(x && x.name);
    if (!name || name.length > SUPPLY_NAME_MAX || !goodPrice(x.cents) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, cents: x.cents });
    if (out.length === SUPPLIES_MAX) break;
  }
  return out;
}
const goodPrice = c => Number.isInteger(c) && c > 0 && c <= SUPPLY_PRICE_MAX;
// A price typed in a box: "$15", "2.50" → whole cents, more than 0 and at most $1,000. null when it isn't one.
export function readPrice(s) {
  const c = readCents(s);
  return c !== null && goodPrice(c) ? c : null;
}
// A quantity typed: a whole number from 1 to 1,000. null when it isn't one.
export function readQty(s) {
  const t = String(s ?? "").trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= SUPPLY_QTY_MAX ? n : null;
}
// The charge Add supplies saves (src/sync.js adds at, by and email): on the customer's bill for this month (now),
// with the label of the item (item: its code) or the packing slip of the shipment (slip) it was used on.
// null when there's no customer (no bill to put it on).
export function supplyCharge({ customer, supply, qty, item = "", slip = "", now = Date.now() }) {
  const c = customerOf(customer);
  if (!c.key) return null;
  return {
    month: monthOf(now),
    key: c.key,
    customer: c.name.slice(0, 80),
    kind: "supplies",
    desc: supply.name,
    qty,
    unit: supply.cents,
    cents: supply.cents * qty,
    ...(item ? { item } : {}),
    ...(slip ? { slip } : {}),
  };
}
// What a ledger line says it was used on: "on 0C1S", "on packing slip PS-20261217-014", or "".
export const usedOn = l => (l.item ? `on ${labelWords(l.item)}` : l.slip ? `on packing slip ${l.slip}` : "");

// ---- money ----
// Whole cents → "$1,284.10" ("-$20.00" for a credit).
export const money = c =>
  (c < 0 ? "-$" : "$") + (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// A rate in dollars → "$0.05", "$0.035" (as many decimals as it has, at least 2).
export const rateWords = r => "$" + r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
// Cents from dollars worked out with decimals: 16.35 can be 1634.9999…, so it is tidied before rounding.
const cents = dollars => Math.round(Number((dollars * 100).toFixed(6)));

// ---- months ----
// A month is "2026-12", in this phone's time zone (as every date on screen).
const p2 = n => String(n).padStart(2, "0");
export const monthOf = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
};
export const goodMonth = m => typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const ym = m => m.split("-").map(Number);
export const monthStart = m => { const [y, mo] = ym(m); return new Date(y, mo - 1, 1).getTime(); };
export const monthAfter = m => { const [y, mo] = ym(m); return monthOf(new Date(y, mo, 1).getTime()); };
export const monthBefore = m => { const [y, mo] = ym(m); return monthOf(new Date(y, mo - 2, 1).getTime()); };
export const daysInMonth = m => { const [y, mo] = ym(m); return new Date(y, mo, 0).getDate(); };
export const monthWords = m => { const [y, mo] = ym(m); return new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }); };
export const monthName = m => { const [y, mo] = ym(m); return new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month: "long" }); };
// "open" (this month: still counting, to today), "ended" (over, not closed yet) or "future".
export function monthState(m, now = Date.now()) {
  const t = monthOf(now);
  return m === t ? "open" : m < t ? "ended" : "future";
}
// The last day to close month m on: shipped items are deleted 60 days after they ship (src/model.js), so one shipped on
// the 1st is gone 60 days later. Ms of that day.
export const closeBy = m => monthStart(m) + (RETENTION_DAYS - 1) * 864e5 + 12 * 3600000;
// A calendar day as a number, the same for every hour of it (a day of 23 or 25 hours too).
const dayNo = ms => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };

// The days of month m an item was in the warehouse: from the day it came in to the day it shipped (both count), or to
// today for this month. 0 when it wasn't in that month at all. An item whose day in isn't known counts from the 1st.
export function daysInWarehouse(it, m, now = Date.now()) {
  const first = dayNo(monthStart(m)),
    last = Math.min(dayNo(monthStart(monthAfter(m))) - 1, dayNo(now)),
    from = cameIn(it),
    a = Math.max(first, from === null ? first : dayNo(from)),
    b = Math.min(last, Number.isFinite(it.shippedAt) && it.shippedAt > 0 ? dayNo(it.shippedAt) : last);
  return b >= a ? b - a + 1 : 0;
}

// ---- storage by the pound ----
// Dimensional weight: length × width × height (inches) ÷ the divisor, rounded up to a whole pound (as carriers do).
export const dimWeight = (it, divisor) => Math.ceil((it.l * it.w * it.h) / divisor);
// The weight billed: the higher of the actual weight and the dimensional weight; the dimensional weight when no actual
// weight was entered. used: "actual" or "dim" (an equal actual weight is "actual").
export function billableWeight(it, divisor) {
  const dim = dimWeight(it, divisor),
    lbs = goodWeight(it.weight) ? it.weight : null;
  return lbs !== null && lbs >= dim ? { lbs, dim, billed: lbs, used: "actual" } : { lbs, dim, billed: dim, used: "dim" };
}
// One item's storage line for month m, or null when it wasn't in the warehouse that month.
export function storageLine(it, s, m, now = Date.now()) {
  const days = daysInWarehouse(it, m, now);
  if (!days || !Number.isFinite(it.l) || !Number.isFinite(it.w) || !Number.isFinite(it.h)) return null;
  const w = billableWeight(it, s.divisor),
    rate = s.rates[s.method],
    month = w.billed * rate,
    all = daysInMonth(m);
  return {
    id: it.id || "",
    code: it.code || "",
    job: it.job || "",
    type: it.type || "",
    l: it.l, w: it.w, h: it.h,
    ...w,
    from: cameIn(it),
    to: Number.isFinite(it.shippedAt) && it.shippedAt > 0 ? it.shippedAt : null,
    days,
    cents: cents(s.partial === "days" ? (month * days) / all : month),
  };
}

// ---- handling, in and out ----
// One item's handling lines for month m: its type's in price if the day it came in is in m, its out price if the day
// it shipped is. Worked out from the items (as storage), not saved one by one. A $0 price makes no line.
export function handlingLines(it, s, m) {
  const p = s.handling?.[it.type],
    out = [],
    from = cameIn(it),
    to = Number.isFinite(it.shippedAt) && it.shippedAt > 0 ? it.shippedAt : null;
  if (!p) return out;
  const size = [it.l, it.w, it.h].every(Number.isFinite) ? { l: it.l, w: it.w, h: it.h } : {}, // for the type's words ("Crate · Large")
    line = (dir, at, price) => ({ id: it.id || "", code: it.code || "", job: it.job || "", type: it.type || "", ...size, dir, at, each: price, cents: cents(price) });
  if (from !== null && p.in > 0 && monthOf(from) === m) out.push(line("in", from, p.in));
  if (to !== null && p.out > 0 && monthOf(to) === m) out.push(line("out", to, p.out));
  return out;
}

// ---- the bill ----
// A bill's sections, in the order they are shown. charges: the ledger kind it lists (null: worked out from the items).
// Wave 2 adds lines here (supplies, handling) and nothing else in this list changes.
export const SECTIONS = [
  { id: "storage", title: "Storage", charges: null },
  { id: "handling", title: "Handling", charges: null },
  { id: "supplies", title: "Supplies", charges: "supplies" },
  { id: "manual", title: "Other charges", charges: "manual" },
];
export const KINDS = SECTIONS.filter(x => x.charges).map(x => x.charges);

// The customer an item or charge belongs to: its key (as the customer's view, viewKey) and the name as first seen.
// "" for no customer: such items are on no bill (counted in `noCustomer`).
export function customerOf(name) {
  const n = String(name || "").replace(/\s+/g, " ").trim();
  return n ? { key: viewKey(n), name: n } : { key: "", name: NO_CUSTOMER };
}

// Every customer's bill for month m.
// items: every item that may have been in the warehouse that month (in it now, and shipped since the month began).
// charges: the ledger's charges for month m ({ id, key, customer, kind, desc, qty, unit, cents, at, by, item }).
// closed: Map key -> a closed bill (bills/{m}_{key}: { customer, sections: { storage: { lines, cents, ... } }, cents,
// closedAt, by }), or null/empty while the month isn't closed. A closed month's worked-out sections are the saved ones.
// Returns { month, settings, closed: true when closed, customers: [{ key, name, sections: { id: { lines, cents } },
// cents }] (A to Z), cents, items: how many items are billed, noCustomer: items stored that month with no customer }.
export function billsFor({ items = [], charges = [], closed = null, settings, month, now = Date.now() }) {
  const s = settings || billingOf(null),
    isClosed = !!closed && closed.size > 0,
    by = new Map(),
    seen = new Set();
  const bill = (key, name) => {
    if (!by.has(key)) by.set(key, { key, name, sections: {}, cents: 0 });
    return by.get(key);
  };
  const add = (b, id, line) => {
    const x = (b.sections[id] ||= { lines: [], cents: 0 });
    x.lines.push(line);
    x.cents += line.cents;
  };
  let noCustomer = 0, count = 0;
  if (isClosed)
    for (const [key, c] of closed) {
      const b = bill(key, c.customer);
      for (const [id, x] of Object.entries(c.sections || {})) b.sections[id] = { ...x, lines: x.lines || [], cents: x.cents || 0 };
      count += (c.sections?.storage?.lines || []).length;
      b.closedAt = c.closedAt;
      b.closedBy = c.by;
    }
  else
    for (const it of items) {
      if (!it || seen.has(it.id)) continue;
      seen.add(it.id);
      const line = storageLine(it, s, month, now),
        hl = handlingLines(it, s, month);
      if (!line && !hl.length) continue;
      const c = customerOf(it.customer);
      if (!c.key) { noCustomer++; continue; }
      const b = bill(c.key, c.name);
      if (line) { count++; add(b, "storage", line); }
      for (const l of hl) add(b, "handling", l);
    }
  for (const ch of charges) {
    const sec = SECTIONS.find(x => x.charges === ch.kind);
    if (!sec || ch.month !== month || !ch.key) continue;
    add(bill(ch.key, ch.customer), sec.id, { id: ch.id, desc: ch.desc, qty: ch.qty, unit: ch.unit, cents: ch.cents, at: ch.at, by: ch.by, item: ch.item || "", slip: ch.slip || "" });
  }
  const customers = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  for (const b of customers) {
    if (b.sections.storage) b.sections.storage.lines.sort((x, y) => (x.from ?? 0) - (y.from ?? 0) || x.code.localeCompare(y.code));
    if (b.sections.handling) b.sections.handling.lines.sort((x, y) => x.at - y.at || x.code.localeCompare(y.code));
    if (!isClosed && b.sections.storage) Object.assign(b.sections.storage, storageTerms(s));
    b.cents = Object.values(b.sections).reduce((t, x) => t + x.cents, 0);
  }
  return { month, settings: s, closed: isClosed, customers, cents: customers.reduce((t, b) => t + b.cents, 0), items: count, noCustomer };
}
// The terms a storage section was worked out with (saved with a closed bill, so it always says how it was charged).
const storageTerms = s => ({ method: s.method, rate: s.rates[s.method], divisor: s.divisor, partial: s.partial });
// "by the pound, $0.05 per lb a month, full month"
export const termsWords = t =>
  `${METHODS[t.method]?.name.toLowerCase() || t.method}, ${rateWords(t.rate)} per ${METHODS[t.method]?.unit || "unit"} a month, divisor ${t.divisor}, ${t.partial === "days" ? "only the days stored" : "full month"}`;

// The documents Close month saves: one per customer on the month's bills, with its worked-out sections as shown.
// (Charges stay in the ledger; the rules lock them once their month's bill is saved.)
export function closedBills(B) {
  return B.customers.map(b => ({
    month: B.month,
    key: b.key,
    customer: b.name.slice(0, 80),
    sections: Object.fromEntries(
      SECTIONS.filter(x => !x.charges && b.sections[x.id]).map(x => [x.id, b.sections[x.id]]),
    ),
    cents: b.cents,
  }));
}

// ---- sent bills (customers see their bills, ADR 0027) ----
// What a customer reads of one closed bill (sent/{month}_{key}): every section, the ledger's too, with only what the
// bill shows. Never who added a charge, their email or the ids (ADR 0018). b: a customer from billsFor of a closed
// month. closedAt: ms.
const KEEP = {
  storage: ["code", "job", "type", "l", "w", "h", "lbs", "dim", "billed", "used", "from", "to", "days", "cents"],
  handling: ["code", "job", "type", "dir", "at", "cents"],
  charge: ["desc", "qty", "unit", "cents", "at", "item", "slip"],
};
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined && o[k] !== "").map(k => [k, o[k]]));
// terms: what the bill says about paying it (due and pay, billingOf's or an earlier sent copy's); kept in the copy, so a
// later change in Settings never changes a bill already sent. Only what is set is kept.
export function customerCopy(month, b, closedAt, terms = {}) {
  const sections = {};
  for (const x of SECTIONS) {
    const v = b.sections[x.id];
    if (!v) continue;
    const keys = KEEP[x.charges ? "charge" : x.id] || KEEP.charge;
    sections[x.id] = { ...pick(v, ["method", "rate", "divisor", "partial"]), cents: v.cents, lines: (v.lines || []).map(l => pick(l, keys)) };
  }
  return { month, key: b.key, customer: b.name.slice(0, 80), sections, cents: b.cents, closedAt: Number(closedAt) || 0, ...(terms.due ? { due: terms.due } : {}), ...(terms.pay ? { pay: terms.pay } : {}) };
}
// A closed bill's number, "2612-K7QF": its month, then four letters and digits that are always the same for that customer.
// Worked out from the bill, not counted or saved, so it's the same everywhere, after Reopen month too, and bills closed
// before there were numbers have one. No 0, 1 or L, so it can be read out on the phone, and no vowels, so it never spells a word.
const NO_CHARS = "23456789BCDFGHJKMNPQRSTVWXZ";
export function billNumber(month, key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  let out = "";
  for (let k = 0; k < 4; k++) { out += NO_CHARS[h % NO_CHARS.length]; h = Math.floor(h / NO_CHARS.length); }
  return `${String(month).slice(2).replace("-", "")}-${out}`;
}
// The day a closed bill is due (ms), or 0: no due date set, or nothing to pay.
export function dueDay(b) {
  if (!goodDue(b.due) || !b.due || !(b.closedAt > 0) || !(b.cents > 0)) return 0;
  return new Date(b.closedAt).setDate(new Date(b.closedAt).getDate() + b.due);
}
// What Check and send points out before a bill goes to a customer: [{ ok, text }]. settings: billingOf's.
export function billChecks(b, settings, now = Date.now()) {
  const lines = b.sections.storage?.lines || [],
    noWeight = lines.filter(l => l.lbs === null || l.lbs === undefined),
    out = [];
  out.push(settings.placeholder
    ? { ok: false, text: "Billing still has the placeholder rates: check Settings › Billing." }
    : { ok: true, text: "Rates are the ones saved in Settings › Billing." });
  out.push(noWeight.length
    ? { ok: false, text: `${noWeight.length === 1 ? "1 item has" : `${noWeight.length.toLocaleString("en-US")} items have`} no weight entered, so ${noWeight.length === 1 ? "it is" : "they are"} billed by size: ${noWeight.slice(0, 5).map(l => labelWords(l.code)).join(", ")}${noWeight.length > 5 ? "…" : ""}.` }
    : { ok: true, text: `Every item stored has a weight entered${lines.length ? ` (${lines.length.toLocaleString("en-US")})` : ""}.` });
  const due = dueDay({ ...b, due: settings.due });
  if (b.cents > 0) {
    if (due && new Date(due).setHours(23, 59, 59, 999) < now) out.push({ ok: false, text: `The due date has already passed: ${dateWords(due)}.` });
    if (!due || !settings.pay) out.push({ ok: false, text: `The bill doesn't say ${[!due && "when it's due", !settings.pay && "how to pay"].filter(Boolean).join(" or ")}: add it in Settings › Billing.` });
  }
  if (b.cents <= 0) out.push({ ok: false, text: `The total is ${money(b.cents)}.` });
  return out;
}

// ---- the Excel file (Download Excel on the Bills page) ----
// R: billsFor's result; list: the customers to put in (one, or all); typeWord(item) names a type as the screen does;
// summary: true for a first sheet with every customer's total. One sheet per customer, its lines as on screen.
// Money cells are dollars in the "usd" format (src/xlsx.js); dates are real dates.
export function billSheets(R, list, typeWord, summary = true) {
  const bold = v => ({ v, b: true }),
    usd = (c, b = false) => ({ v: c / 100, f: "usd", b }),
    month = monthWords(R.month),
    state = R.closed ? "Closed" : monthState(R.month) === "open" ? "Open, counting to today" : "Ended, not closed",
    secs = SECTIONS.filter(x => x.id === "storage" || list.some(c => c.sections[x.id])),
    sheets = [];
  if (summary)
    sheets.push({
      name: `Bills ${R.month}`,
      widths: [30, ...secs.map(() => 16), 16],
      rows: [
        [bold(`Bills for ${month}`)],
        [state],
        [],
        ["Customer", ...secs.map(x => x.title), "Total"].map(bold),
        ...list.map(c => [c.name, ...secs.map(x => usd(c.sections[x.id]?.cents || 0)), usd(c.cents, true)]),
        [bold("Total"), ...secs.map(x => usd(list.reduce((t, c) => t + (c.sections[x.id]?.cents || 0), 0), true)), usd(list.reduce((t, c) => t + c.cents, 0), true)],
      ],
    });
  for (const c of list) {
    // A closed bill's number, due date and how to pay (c.due and c.pay), as on the page.
    const due = R.closed ? dueDay(c) : 0,
      rows = [[bold(c.name)], [`Bill for ${month}`], ...(R.closed ? [[`Bill number ${billNumber(R.month, c.key)}`]] : []), [state], ...(due ? [[`Due ${dateWords(due)}`]] : []), ...(R.closed && c.pay && c.cents > 0 ? [[`How to pay: ${c.pay.replace(/\s*\n\s*/g, ", ")}`]] : []), []],
      st = c.sections.storage;
    const t = st && st.rate !== undefined ? st : { method: R.settings.method, rate: R.settings.rates[R.settings.method], divisor: R.settings.divisor, partial: R.settings.partial };
    rows.push([bold("Storage"), `${termsWords(t)[0].toUpperCase()}${termsWords(t).slice(1)}`]);
    rows.push(["Label", "Job", "Type", "Length (in)", "Width (in)", "Height (in)", "Actual (lb)", "Dimensional (lb)", "Billed (lb)", "Weight used", "Came in", "Shipped", "Days in the month", "Charge"].map(bold));
    for (const l of st ? st.lines : [])
      rows.push([l.code, l.job, typeWord(l), l.l, l.w, l.h, l.lbs, l.dim, l.billed, l.used === "dim" ? "Dimensional" : "Actual", l.from ? { v: l.from, f: "date" } : null, l.to ? { v: l.to, f: "date" } : null, l.days, usd(l.cents)]);
    rows.push([bold("Storage total"), ...Array(12).fill(null), usd(st ? st.cents : 0, true)], []);
    const hs = c.sections.handling;
    if (hs) {
      rows.push([bold("Handling")], ["Label", "Job", "Type", "In or out", "Date", "Charge"].map(bold));
      for (const l of hs.lines) rows.push([l.code, l.job, typeWord(l), l.dir === "out" ? "Out" : "In", l.at ? { v: l.at, f: "date" } : null, usd(l.cents)]);
      rows.push([bold("Handling total"), null, null, null, null, usd(hs.cents, true)], []);
    }
    for (const x of SECTIONS.filter(x => x.charges && c.sections[x.id])) {
      const s = c.sections[x.id];
      // A sent bill (the customer's Download Excel) has no By: customers never see who added a line.
      const by = s.lines.some(l => l.by);
      rows.push([bold(x.title)], ["Date", "What it's for", ...(by ? ["By"] : []), "Quantity", "Each", "Charge"].map(bold));
      for (const l of [...s.lines].sort((a, b) => a.at - b.at))
        rows.push([l.at ? { v: l.at, f: "date" } : null, [l.desc, usedOn(l)].filter(Boolean).join(", "), ...(by ? [l.by] : []), l.qty, usd(l.unit), usd(l.cents)]);
      rows.push([bold(`${x.title} total`), ...(by ? [null] : []), null, null, null, usd(s.cents, true)], []);
    }
    rows.push([bold(`Total for ${month}`), ...Array(12).fill(null), usd(c.cents, true)]);
    sheets.push({ name: c.name, widths: [14, 26, 18, 11, 11, 11, 11, 15, 11, 13, 12, 12, 10, 12], rows });
  }
  return sheets;
}
