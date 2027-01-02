// The demo copy for buyers (9C, ADR 0026): a copy marked "demo": true in copies.json, whose sign-in screen offers Try
// the demo. Everyone who presses it signs in as the same admin (demo@example.com), on a sample warehouse of made-up
// items that the server part puts back every night. Emails are off there.
// This file is the sample itself, and who the demo visitor is. Pure (no Firebase, no page): the server part
// (functions/demo.js) writes what demoData() returns, and the unit tests check it. Everything here is made up
// (standard 2): no real customer, job or person.
import { setupPlan } from "./setup.js";
import { EMPTY_LAYOUT, PLAN_VERSION } from "./layout.js";
import { EMPTY_RACK_SETUP, nextLetters, buildRacks } from "./racks.js";
import { codeFor, ITEM_START, alongOf, toDoc } from "./model.js";
import { viewKey, viewsOf } from "./storage.js";
import { shipmentsOf, customerCopyOf } from "./shipments.js";
import { slipDay, slipNo } from "./slip.js";
import { billingOf, billsFor, closedBills, customerCopy, monthBefore, monthOf, supplyCharge } from "./billing.js";
import { truckDoc, usualTruck } from "./ourtrucks.js";

// The one account every demo visitor signs in as: an admin, so buyers see Settings too (9C, agreed with Alvaro).
export const DEMO_EMAIL = "demo@example.com",
  DEMO_UID = "demo-visitor",
  DEMO_NAME = "Demo visitor";
// Take a look (the sign-in screen's Client, Driver and Billing buttons, 2027-01-01): Client signs in as this contact of
// the first customer below, on their own read-only page. Billing is the demo admin, and Driver needs no sign-in.
export const CLIENT_EMAIL = "jo@example.com",
  CLIENT_UID = "demo-client",
  CLIENT_NAME = "Jo";
// Raised by one when the sample changes in a way a view needs at once: the next press then puts the new sample in place,
// not the next 3 AM.
export const DEMO_SAMPLE = 3;
// When the sample is put back each night, in the copy's time zone (ALERTS_TIME_ZONE, Los Angeles unless set). The
// sign-in screen (index.html, #gDemo) and the demo card (src/main.js) say it in words: change them together.
export const DEMO_RESET = "every day 03:00";

// Is this project a demo copy? copies: copies.json's list. Only a line with demo: true is one, never GK's (copyProblems
// refuses that too). The server part checks this before it signs anyone in or deletes anything.
export const isDemoCopy = (copies, project) =>
  Array.isArray(copies) && copies.some(c => c && c.project === project && c.demo === true && c.id !== "gk");

// The collections the nightly reset empties before writing the sample (every one the map writes: anything a visitor
// added goes). The allowed list too: the demo visitor's entry is written again with the sample. Not deleted/ (catch-up
// sync's deleted notes, ADR 0016): a phone that last opened the demo days ago still needs them; the 30-day cleanup
// takes them.
// Bills (ADR 0027): a visitor's charges and closed months go too, and Settings › Billing goes back to the starting rates.
export const DEMO_COLLECTIONS = ["items", "allowed", "customers", "views", "requests", "shipments", "charges", "bills", "sent", "plans", "trips"];
// meta documents written whole each night. meta/seq (label and slip numbers) is never lowered: a phone may still hold
// numbers it took yesterday, so the reset only raises it past the sample's labels. meta/alerts is left alone (emails
// are off on a demo copy).
export const DEMO_META = ["layout", "racks", "company", "picklist", "counts", "printed", "cleanup", "billing", "trucks", "holds"];

// The building: 200 by 180 ft, a sketch with its real size (Set up your warehouse's sample warehouse inside it).
const SIZE = { lengthFt: 200, widthFt: 180 };
// Every demo rack's levels, from the floor up, and its depth (in): checked, so the setup checklist shows them done.
const LEVELS = [
  { id: "l1", name: "Level 1", clear: 90 },
  { id: "l2", name: "Level 2", clear: 60 },
  { id: "l3", name: "Level 3", clear: 72 },
];
const DEPTH = 48;

const CUSTOMERS = [
  { name: "Harbor Glass Co", jobs: ["Ridgeview Elementary", "Lakeside Clinic", "Oak Street Lofts"], contact: CLIENT_EMAIL },
  { name: "Summit Millwork", jobs: ["Pine Valley Library", "Westgate Offices"], contact: "lee@example.com" },
  { name: "Northline Steel", jobs: ["Riverside Hospital Wing B", "Maple Court Apartments"] },
  { name: "Cedar Ridge Cabinets", jobs: ["Hillcrest Middle School", "Oak Street Lofts"] },
  { name: "Bluewater Fixtures", jobs: ["Lakeside Clinic", "Granite Bay Hotel"] },
];
// Made-up staff: who moved what ("Moved by"), and the People list besides the demo visitor.
const PEOPLE = [
  { email: "sam@example.com", short: "Sam R.", admin: true },
  { email: "ana@example.com", short: "Ana T.", admin: false },
  { email: "max@example.com", short: "Max P.", admin: false },
];
const DAY = 864e5,
  HOUR = 36e5;

// The sample's floor plan and racks: { items, racks } as Set up your warehouse saves them, with each rack's aisle
// letters given in plan order as giveRackLetters does (Rack 1: A; Rack 2: B, C; Rack 3: D, E; Rack 4: F), its depth
// and checked levels.
export function demoPlan() {
  const walls = EMPTY_LAYOUT.items.find(i => i.kind === "building"),
    { items, racks: pending } = setupPlan(walls, { ...SIZE, sample: true }),
    racks = {},
    onPlan = new Set(items.map(i => i.id));
  for (const p of items.filter(i => i.kind === "rack")) {
    const a = pending[p.id],
      want = a.sides === "both" ? ["w", "e"] : [a.sides],
      letters = nextLetters(EMPTY_RACK_SETUP, racks, want.length, onPlan);
    racks[p.id] = {
      kind: "rack",
      sides: Object.fromEntries(want.map((s, i) => [s, letters[i]])),
      len: a.len,
      depth: DEPTH,
      levels: LEVELS.map(l => ({ ...l })),
      maxWeight: { l3: 1500 },
      printed: true,
    };
  }
  return { items, racks };
}

// The whole sample, written by the nightly reset: [[path, data], ...] with times counted back from now (ms). Database
// times (an item's ch, a request's at, a record's saved) are left for the writer to stamp: see DEMO_STAMPS.
export function demoData(now = Date.now()) {
  let seed = 20261217;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647,
    between = (a, b) => Math.round(a + rnd() * (b - a)),
    pick = list => list[Math.floor(rnd() * list.length)];
  const plan = demoPlan(),
    built = buildRacks(EMPTY_RACK_SETUP, plan.items, plan.racks),
    docs = [],
    items = [];
  let n = 0;
  // One made-up item: a customer, a job, a PO, a type and its size. Item # and BOL on some.
  const make = (o = {}) => {
    const c = o.c || pick(CUSTOMERS),
      r = rnd(),
      type = o.type || (r < 0.55 ? "pallet" : r < 0.7 ? "crate" : r < 0.82 ? "box" : r < 0.92 ? "unpal" : "stock"),
      size =
        type === "pallet" ? { l: 48, w: 40, h: between(30, 56) }
        : type === "crate" ? { l: 44, w: 36, h: between(24, 46) }
        : type === "box" ? { l: between(14, 24), w: between(12, 20), h: between(10, 20) }
        : type === "unpal" ? { l: 36, w: 32, h: between(20, 40) }
        : { l: 36, w: 22, h: between(12, 30) },
      who = PEOPLE[n % PEOPLE.length],
      addedAt = o.addedAt ?? now - between(2, 70) * DAY - between(0, 9) * HOUR,
      it = {
        id: "demo" + String(n).padStart(4, "0"),
        code: codeFor(ITEM_START + n),
        customer: c.name,
        job: o.job || pick(c.jobs),
        po: "PO-" + between(10000, 99999),
        type,
        ...size,
        flag: false,
        note: "",
        by: who.short,
        t: o.t ?? addedAt + between(0, 2) * DAY,
        addedAt,
        addedBy: who.email,
      };
    if (it.t > now - HOUR) it.t = now - between(1, 6) * HOUR;
    if (rnd() < 0.4) it.itemNo = String(between(100, 999)) + (rnd() < 0.3 ? "B" : "");
    if (rnd() < 0.5) it.c1 = "BOL " + between(400000, 499999);
    if (type === "pallet" || type === "crate") it.weight = between(250, 1400);
    n++;
    items.push(it);
    return it;
  };
  // Racks: every level of every aisle side filled 35% to 80%, items side by side from the rack's start.
  for (const f of Object.values(built.faces)) {
    const rack = built.racks[f.rack];
    for (const lv of rack.levels) {
      const target = rack.len * (0.35 + rnd() * 0.45);
      for (let at = 6; ; ) {
        const it = make();
        it.h = Math.min(it.h, lv.clear - 4);
        const run = alongOf(it, rack.depth);
        if (at + run > target) { items.pop(); n--; break; }
        Object.assign(it, { rack: f.rack, side: f.side, level: lv.id, at });
        if (lv.id === "l3" && it.weight > 1400) it.weight = 1400;
        at += run + 4 + (rnd() < 0.15 ? between(20, 90) : 0);
      }
    }
  }
  const onRacks = items.slice();
  // What Needs attention shows: a few Stored too long (over 90 days), two flagged, one damaged on arrival, one on hold.
  onRacks.filter((_, k) => k % 37 === 5).slice(0, 6).forEach((it, k) => { it.addedAt = now - (95 + k * 23) * DAY; it.t = it.addedAt; });
  Object.assign(onRacks[11], { flag: true, note: "Wrap torn on one corner" });
  Object.assign(onRacks[48], { flag: true, note: "Label hard to read" });
  Object.assign(onRacks[23], { flag: true, damage: "Corner crushed" });
  onRacks[64].hold = "Unpaid";
  // Floor A: six loads, one stacked on the one before it.
  for (let k = 0; k < 6; k++) Object.assign(make({ type: k % 3 ? "pallet" : "crate" }), { rack: null, floor: "A", ...(k === 3 ? { stacked: true } : {}) });
  // On the floor – other, by Dock 2, not seen for 3 days: Still here? asks about it.
  Object.assign(make({ type: "pallet", t: now - 3 * DAY, addedAt: now - 3 * DAY }), { rack: null, floor: "OTHER", floorNote: "by Dock 2", seenAt: now - 3 * DAY });
  // Needs a spot: three just labelled, not put away yet.
  for (let k = 0; k < 3; k++) Object.assign(make({ addedAt: now - (k + 2) * HOUR, t: now - (k + 2) * HOUR }), { rack: null });
  // Shipped: Harbor Glass Co's two days ago (on their page too), and one for each other customer before it, each with its
  // shipping record and packing slip.
  const ships = [
    { c: CUSTOMERS[0], job: "Ridgeview Elementary", n: 4, days: 2, dock: 1, who: PEOPLE[1] },
    { c: CUSTOMERS[3], job: "Hillcrest Middle School", n: 3, days: 4, dock: 2, who: PEOPLE[2] },
    { c: CUSTOMERS[1], job: "Westgate Offices", n: 5, days: 6, dock: 1, who: PEOPLE[1] },
    { c: CUSTOMERS[4], job: "Granite Bay Hotel", n: 2, days: 11, dock: 2, who: PEOPLE[0] },
    { c: CUSTOMERS[2], job: "Riverside Hospital Wing B", n: 6, days: 19, dock: 1, who: PEOPLE[2] },
  ].map(({ c, job, n: many, days, dock, who }, s) => {
    const at = now - days * DAY,
      slip = slipNo(slipDay(at), 1),
      out = [];
    for (let k = 0; k < many; k++) {
      const it = make({ c, job, type: "pallet", addedAt: now - (days + 18 + k) * DAY });
      out.push({ it: { ...it }, from: "Aisle B, Level 1" });
      Object.assign(it, { rack: null, shippedAt: at, dock, t: at, by: who.short, hist: [{ how: "ship", from: "Aisle B, Level 1", to: "", by: who.short, t: at, slip }] });
    }
    return [`demo-ship-${s + 1}`, { ...shipmentsOf(out, { at, dock, by: who.short, email: who.email })[0], slip }];
  });

  for (const it of items) {
    const { id, ...rest } = it;
    docs.push([`items/${id}`, toDoc(rest)]);
  }
  for (const [id, rec] of ships) docs.push([`shipments/${id}`, rec], [`views/${rec.view}/shipped/${id}`, customerCopyOf(rec)]);

  // The pick list: four items, one picked; one of them asked for by a customer.
  const pickIds = [onRacks[3].id, onRacks[30].id, onRacks[71].id, onRacks[90].id];
  docs.push(["meta/picklist", { ids: pickIds, picked: [pickIds[0]], asked: { [pickIds[1]]: onRacks[30].customer } }]);
  docs.push(["meta/holds", { holds: {}, last: "none" }]); // a visitor's holds on a whole customer go each night
  // One request from a customer contact, not answered yet: two of their items.
  const asks = onRacks.filter(it => it.customer === CUSTOMERS[1].name && !it.hold).slice(0, 2);
  docs.push(["requests/demo-request-1", { view: viewKey(CUSTOMERS[1].name), name: CUSTOMERS[1].name, by: CUSTOMERS[1].contact, codes: asks.map(it => it.code), note: "Can these go out Thursday morning?", status: "open" }]);

  // Each customer's list on their own page, as staff phones save it (src/sync.js): there before anyone opens the map.
  for (const [key, v] of viewsOf(items, now, pickIds.map(id => items.find(i => i.id === id).code))) docs.push([`views/${key}`, v]);

  // Billing: made-up prices, a few charges, and last month closed. One customer's bill is sent to their page; the others
  // are left to try Check and send on.
  const rates = { method: "lb", rates: { lb: 0.05 }, divisor: 194, partial: "days", handling: { pallet: { in: 6, out: 6 }, crate: { in: 8, out: 8 } }, supplies: [{ name: "Stretch wrap", cents: 1200 }, { name: "Pallet", cents: 1500 }], send: true, due: 30, pay: "Check payable to Sample Storage Co\nPut the bill number on your check" },
    settings = billingOf(rates),
    last = monthBefore(monthOf(now)),
    by = { by: PEOPLE[0].short, email: PEOPLE[0].email },
    used = (c, supply, qty, at) => ({ ...supplyCharge({ customer: c.name, supply: settings.supplies[supply], qty, now: at }), at, ...by }),
    lastAt = new Date(now).setDate(0), // the last day of last month
    charges = [
      used(CUSTOMERS[0], 0, 3, lastAt),
      { ...used(CUSTOMERS[0], 0, 1, lastAt), kind: "manual", desc: "Saturday delivery", unit: 8500, cents: 8500 },
      used(CUSTOMERS[1], 1, 2, now - HOUR),
    ].map((c, k) => ({ id: `demo-charge-${k + 1}`, ...c })),
    bills = billsFor({ items, charges, settings, month: last, now });
  docs.push(["meta/billing", rates]);
  for (const { id, ...c } of charges) docs.push([`charges/${id}`, c]);
  docs.push([`bills/${last}`, { month: last, ...by }]);
  for (const b of closedBills(bills)) docs.push([`bills/${last}_${b.key}`, { ...b, ...by }]);
  const sent = bills.customers.find(b => b.key === viewKey(CUSTOMERS[0].name));
  docs.push([`sent/${last}_${sent.key}`, customerCopy(last, sent, now, settings)]);

  // The floor plan, racks, company, people and customer contacts.
  docs.push(["meta/layout", { v: PLAN_VERSION, items: plan.items, rev: 1, updatedBy: PEOPLE[0].short, updatedAt: now - 30 * DAY }]);
  docs.push(["meta/racks", { racks: plan.racks, updatedBy: PEOPLE[0].short, updatedAt: now - 30 * DAY }]);
  docs.push(["meta/company", { theme: "teal", tooLongDays: 90, fields: { po: true, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }] } }]);
  // Every place's labels printed, so the setup checklist (hidden on the demo until Settings shows it) has those steps done.
  docs.push(["meta/printed", { faces: Object.fromEntries(Object.keys(built.faces).map(f => [f, true])), floors: { A: true }, docks: 2 }]);
  // Last counts: four of the six aisle sides, one with an item not found. The others say Not counted yet.
  const counted = (face, days, missing = 0) => {
    const total = onRacks.filter(it => it.rack + it.side === face).length;
    return [face, { t: now - days * DAY, found: total - missing, total, missing, extra: 0 }];
  };
  docs.push(["meta/counts", { faces: Object.fromEntries([counted("R1e", 3), counted("R2w", 5, 1), counted("R2e", 9), counted("R3w", 16)]) }]);
  docs.push(["meta/cleanup", { at: now }]);
  docs.push([`allowed/${DEMO_EMAIL}`, { admin: true }]);
  for (const p of PEOPLE) docs.push([`allowed/${p.email}`, { admin: p.admin }]);
  for (const c of CUSTOMERS.filter(c => c.contact)) docs.push([`customers/${c.contact}`, { view: viewKey(c.name), name: c.name }]);
  return { docs, labels: n };
}

// What Driver opens, one for each visitor, so nobody gets one that is already done: a saved truck plan with three stops
// and the trip made from it, as Save and Send to driver write them (savePlan and sendTrip in src/sync.js) but for at and
// made, the database's time. A plan of its own, because a plan's newest link is the only one meant to be in use: a delay
// reported on the trip leads from the map to this plan. id: the plan's. Returns { plan, trip, staff }.
export function demoTrip(id, company) {
  const items = demoData().docs.filter(([p, d]) => p.startsWith("items/") && d.rack && d.type === "pallet" && !d.hold).map(([p, d]) => ({ id: p.slice(6), ...d })),
    stops = ["Ridgeview Elementary", "Pine Valley Library", "Granite Bay Hotel"].map((name, k) => ({ name, items: items.filter(it => it.job === name).slice(0, k === 1 ? 2 : 3) })),
    ids = stops.flatMap(s => s.items.map(it => it.id)),
    name = "Morning deliveries";
  return {
    plan: { name, truck: truckDoc(usualTruck("box")), ids, by: "job", order: stops.map(s => s.name.toLowerCase()), stackOn: [], fit: ids.length, of: ids.length, stops: stops.length, who: PEOPLE[0].short, save: "demo", was: "" },
    trip: { company, theme: "teal", name, plan: id, stops: stops.map(s => ({ name: s.name, n: s.items.length })), off: false, doneAt: null },
    staff: { who: PEOPLE[0].short, stops: stops.map(s => ({ items: s.items.map(it => ({ id: it.id, code: it.code, job: it.job, customer: it.customer, view: viewKey(it.customer) })) })) },
  };
}

// The fields the writer sets to the database's time when it writes the sample, by collection (firestore.rules wants
// them so: an item's ch for catch-up sync, ADR 0016; a request's at; a shipping record's and its copy's saved).
export const DEMO_STAMPS = { items: ["ch"], requests: ["at"], shipments: ["saved"], shipped: ["saved"], views: ["at"], bills: ["closedAt"], sent: ["sentAt"] };
