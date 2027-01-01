// Quick checks of the shipping record, Shipped, packing slips, Today's activity, storage and customer views.
import { test } from "node:test";
import assert from "node:assert/strict";
import { storedTooLong, storedTooLongWords, TOO_LONG_DAYS } from "../../src/model.js";
import { toXlsx } from "../../src/xlsx.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import { shipmentsOf, customerCopyOf, SHIPMENT_ROW, SHIPMENT_MAX } from "../../src/shipments.js";
import { shipmentsSheet, storageSheet } from "../../src/export.js";
import { storageListSheet } from "../../src/storagelist.js";
import { shippedHtml, shippedMatches } from "../../src/shippedlist.js";
import { readFileSync } from "node:fs";
import { companyOf } from "../../src/company.js";
import { todayActivity, todayEvents, todaySpan, countWords } from "../../src/today.js";
import {
  storageReport, daysStored, cameIn, dateWords, labelWords, viewsOf, viewKey, closeCustomer, VIEW_FIELDS, VIEW_MAX, REQUEST_MAX,
  REQUEST_NOTE_MAX,
} from "../../src/storage.js";
import { slipHtml, slipNo, slipDay, SLIP_RE } from "../../src/slip.js";

// ---------- The shipping record (5B, ADR 0023) ----------

test("shipping record: one record per customer each time items ship, holding only a row's own fields", () => {
  const at = new Date(2026, 11, 17, 9, 30).getTime(),
    who = { at, dock: 2, by: "Ana T.", email: "ana@example.com" },
    it = (id, o) => ({ id, code: "I-" + id, job: "Job " + id, po: "PO-" + id, type: "pallet", l: 40, w: 48, h: 50, weight: 300, rack: "R1", side: "w", level: "top", at: 10, by: "Jo K.", note: "Fragile", hist: [{ how: "move" }], addedBy: "jo@example.com", ...o }),
    recs = shipmentsOf(
      [
        { it: it("5001", { customer: "Test Builders", c2: "BOL-9" }), from: "Aisle A, Top level, section 2" },
        { it: it("5002", { customer: "Cortez Flooring", po: "None", weight: undefined, itemNo: "" }), from: "Floor B" },
        { it: it("5003", { customer: " test  builders " }), from: "Aisle B, Middle level, section 1" },
        { it: it("5004", { customer: "" }), from: "Floor A" },
      ],
      who,
    );
  assert.deepEqual(recs.map(r => [r.customer, r.view, r.items.map(i => i.code)]), [
    ["Test Builders", viewKey("Test Builders"), ["I-5001", "I-5003"]],
    ["Cortez Flooring", viewKey("Cortez Flooring"), ["I-5002"]],
    ["", "", ["I-5004"]],
  ]);
  assert.ok(recs.every(r => r.at === at && r.dock === 2 && r.by === "Ana T." && r.email === "ana@example.com"));
  // A row: what the item was and where it left from. Never its notes, history, who moved it or its spot on the rack.
  assert.deepEqual(recs[0].items[0], { id: "5001", code: "I-5001", job: "Job 5001", po: "PO-5001", c2: "BOL-9", type: "pallet", l: 40, w: 48, h: 50, weight: 300, from: "Aisle A, Top level, section 2" });
  // Standard 25: a field the item doesn't have is left out, never "" or null; an older PO of "None" means none.
  assert.deepEqual(recs[1].items[0], { id: "5002", code: "I-5002", job: "Job 5002", type: "pallet", l: 40, w: 48, h: 50, from: "Floor B" });
  assert.ok(recs.flatMap(r => r.items).every(row => Object.keys(row).every(k => SHIPMENT_ROW.includes(k))));
  // Shipped history (6B): the customer's copy drops who shipped, own fields and where from, and keeps a slip number
  // (6A) when the record has one. No customer: no copy.
  assert.deepEqual(customerCopyOf({ ...recs[0], slip: "PS-20261217-014" }), {
    at, dock: 2, slip: "PS-20261217-014",
    items: [{ code: "I-5001", job: "Job 5001", po: "PO-5001", type: "pallet", l: 40, w: 48, h: 50, weight: 300 }, { code: "I-5003", job: "Job 5003", po: "PO-5003", type: "pallet", l: 40, w: 48, h: 50, weight: 300 }],
  });
  assert.equal("slip" in customerCopyOf(recs[1]), false);
  assert.equal(customerCopyOf(recs[2]), null);
  // More than SHIPMENT_MAX (the rules' limit) for one customer: more records, none over it.
  const many = shipmentsOf(Array.from({ length: SHIPMENT_MAX + 3 }, (_, i) => ({ it: it(String(6000 + i), { customer: "Test Builders" }), from: "Floor A" })), who);
  assert.deepEqual(many.map(r => r.items.length), [SHIPMENT_MAX, 3]);
  assert.deepEqual(shipmentsOf([], who), []);
});
test("shipping record: Download everything's Shipping record sheet, one row per item, the tracked fields after Job", () => {
  const at = new Date(2026, 11, 17, 9, 30).getTime(),
    sh = shipmentsSheet(
      [{ at, dock: 2, by: "Ana T.", customer: "Test Builders", job: "Job 5001", po: "PO-1", c2: "BOL-9", label: "I-5001", type: "Pallet", l: 40, w: 48, h: 50, from: "Floor B" }],
      [{ key: "po", name: "PO" }, { key: "c2", name: "BOL" }],
    ),
    read = readXlsx(toXlsx([sh])).sheets[0],
    v = values(read);
  assert.equal(read.name, "Shipping record");
  assert.deepEqual(v[0], ["Shipped", "Dock", "Shipped by", "Customer", "Job", "PO", "BOL", "Label", "Type", "Length (in)", "Width (in)", "Height (in)", "Weight (lbs)", "Left from"]);
  assert.deepEqual(v[1].slice(1), [2, "Ana T.", "Test Builders", "Job 5001", "PO-1", "BOL-9", "I-5001", "Pallet", 40, 48, 50, "", "Floor B"]);
  assert.equal(read.rows[1][0].fmt, 22, "shipped is a date and time");
});

test("Shipped (9A): every word must be found; staff also search whose it is, its slip and who shipped it", () => {
  const ships = [
    { id: "a", customer: "Test Builders", slip: "PS-20261217-014", by: "Ana T.", items: [{ code: "I-0C1S", job: "Ridgeview Elementary", type: "pallet" }, { code: "I-0C1T", job: "Riverside Lofts", type: "box", po: "PO-77" }] },
    { id: "b", customer: "Oak Co", slip: "", by: "Sam R.", items: [{ code: "I-0C2A", job: "Ridgeview Elementary", type: "crate" }] },
  ];
  const ids = (q, staff = true, f = { po: true }) => shippedMatches(ships, q, f, staff).map(s => `${s.id}:${s.rows.length}`);
  assert.deepEqual(ids(""), ["a:2", "b:1"]);
  assert.deepEqual(ids("ridgeview elementary"), ["a:1", "b:1"], "words, not one phrase");
  assert.deepEqual(ids("oak ridgeview"), ["b:1"], "a customer word counts for each of its items");
  assert.deepEqual(ids("ps-20261217-014"), ["a:2"], "a slip number lists the whole shipment");
  assert.deepEqual(ids("0c1t po-77"), ["a:1"]);
  assert.deepEqual(ids("po-77", true, { po: false }), [], "PO only when the company tracks it");
  assert.deepEqual(ids("ana", false), [], "the customer page never searches who shipped");
  assert.deepEqual(ids("did the Riverside Lofts box ship?"), ["a:1"], "a question");
  assert.deepEqual(ids("job riverside lofts"), ["a:1"]);
  assert.deepEqual(ids("j"), [], "one letter typed is searched in what is saved only");
  assert.deepEqual(ids("has it shipped?"), [], "a question that names nothing finds nothing");
  assert.deepEqual(ids("did Ana ship it?", false), [], "a question never searches who shipped either");
});

// ---------- Today's activity (src/today.js) ----------

test("today's activity: moves, adds and ships today, by person; yesterday, details, pins and Still here left out", () => {
  const noon = new Date(2026, 11, 16, 12, 0).getTime(), h = n => noon + n * 3600000, yest = h(-14);
  const items = [
    // Moved twice today by Ana, once yesterday by Jo; details changed and a pin today aren't moves.
    { id: "a", by: "Ana T.", t: h(-1), addedAt: yest, addedBy: "jo@example.com", hist: [
      { from: "Needs a spot", to: "Rack 9", by: "Jo K.", t: yest, how: "screen" },
      { from: "Rack 9", to: "Floor A", by: "Ana T.", t: h(-2), how: "scan" },
      { how: "details", what: "PO", by: "Ana T.", t: h(-1.5), from: "", to: "" },
      { how: "pin", what: "placed", by: "Ana T.", t: h(-1.4), from: "", to: "" },
      { how: "seen", what: "by Dock 2", by: "Ana T.", t: h(-1.3), from: "", to: "" },
      { from: "Floor A", to: "Rack 1 · A, middle", by: "Ana T.", t: h(-1), how: "screen" }] },
    // Added today by Kim and never moved: Kim's name is on it, where it is now is where it was put.
    { id: "b", by: "Kim L.", t: h(-3), addedAt: h(-3), addedBy: "kim@example.com" },
    // Added today by Kim, moved since by Ana: Kim's name comes from her other item; added where its first move started.
    { id: "c", by: "Ana T.", t: h(-0.5), addedAt: h(-4), addedBy: "kim@example.com", hist: [{ from: "Needs a spot", to: "Rack 2", by: "Ana T.", t: h(-0.5), how: "screen" }] },
    // Imported today by Sam (its first history line), then shipped by Sam.
    { id: "d", by: "Sam R.", t: h(-6), addedAt: h(-6), addedBy: "sam@example.com", shippedAt: h(1), hist: [{ how: "import", from: "stock.xlsx", to: "Needs a spot", by: "Sam R.", t: h(-6) }, { from: "Needs a spot", to: "Shipped", by: "Sam R.", t: h(1), how: "ship" }] },
    // Added yesterday, untouched today. And an item whose adder's name nobody's item carries, but who is you.
    { id: "e", by: "Jo K.", t: yest, addedAt: yest, addedBy: "jo@example.com" },
    { id: "f", by: "Ana T.", t: h(-0.2), addedAt: h(-0.3), addedBy: "me@example.com", hist: [{ from: "Needs a spot", to: "Rack 3", by: "Ana T.", t: h(-0.2), how: "screen" }] },
    // Added today by someone nobody knows the name of: the part of the email before the @.
    { id: "g", by: "Ana T.", t: h(-0.1), addedAt: h(-0.15), addedBy: "lee@example.com", hist: [{ from: "Needs a spot", to: "Rack 4", by: "Ana T.", t: h(-0.1), how: "screen" }] },
    null,
  ];
  const A = todayActivity(items, { now: noon, where: it => `now:${it.id}`, you: { email: "me@example.com", name: "Me Y." } });
  const who = Object.fromEntries(A.people.map(p => [p.who, p]));
  assert.deepEqual(A.people.map(p => p.who), ["Ana T.", "Kim L.", "Sam R.", "Me Y.", "lee"]);
  assert.deepEqual(who["Ana T."].events.map(e => [e.id, e.kind, e.to]), [["g", "moved", "Rack 4"], ["f", "moved", "Rack 3"], ["c", "moved", "Rack 2"], ["a", "moved", "Rack 1 · A, middle"], ["a", "moved", "Floor A"]]);
  assert.deepEqual(who["Kim L."].events.map(e => [e.id, e.kind, e.to]), [["b", "added", "now:b"], ["c", "added", "Needs a spot"]]);
  assert.deepEqual(who["Sam R."].events.map(e => [e.id, e.kind, e.how]), [["d", "shipped", "ship"], ["d", "added", "import"]]);
  assert.equal(who["Me Y."].events[0].id, "f");
  assert.ok(!who["Jo K."], "yesterday's moves and adds aren't today's");
  assert.deepEqual(A.total, { moved: 5, added: 5, shipped: 1, all: 11 });
  assert.equal(countWords(who["Sam R."]), "1 added · 1 shipped");
  assert.equal(countWords({ moved: 0, added: 0, shipped: 0 }), "Nothing yet");
  assert.deepEqual(todayEvents([], { now: noon }), []);
});

test("today's activity: today starts at this phone's midnight, and a moment before it is yesterday", () => {
  const mid = new Date(2026, 11, 16, 0, 0).getTime(), { start, end } = todaySpan(mid + 5000);
  assert.equal(start, mid);
  assert.ok(end - start >= 23 * 3600000 && end - start <= 25 * 3600000);
  const ev = todayEvents([{ id: "x", hist: [{ from: "A", to: "B", by: "Jo K.", t: mid - 1, how: "screen" }, { from: "B", to: "C", by: "Jo K.", t: mid, how: "screen" }] }], { now: mid + 5000 });
  assert.deepEqual(ev.map(e => e.to), ["C"]);
});

// ---------- Storage report (src/storage.js) ----------

test("dates and labels: the year only when it isn't this year; labels without the I- (QA 11, 15)", () => {
  const now = new Date(2026, 11, 16).getTime();
  assert.equal(dateWords(new Date(2026, 7, 18).getTime(), now), "Aug 18");
  assert.equal(dateWords(new Date(2025, 7, 18).getTime(), now), "Aug 18, 2025");
  assert.equal(labelWords("I-0C1S"), "0C1S");
});

test("storage report: per customer, each item's own footprint, weight entered and days stored; shipped left out", () => {
  const now = new Date(2026, 11, 16, 9, 0).getTime(), day = (d, h = 12) => new Date(2026, 11, d, h).getTime();
  const R = storageReport(
    [
      { customer: "Acme", l: 48, w: 40, weight: 500, addedAt: day(1), rack: "R2" }, // a pallet: 13.33 sq ft, 14 days
      { customer: " acme ", l: 48, w: 40, stacked: true, floor: "A", addedAt: day(15, 16) }, // stacked still counts; 0 days
      { customer: "Acme", l: 12, w: 12, weight: 20, addedAt: day(16, 8), shippedAt: day(16, 8) }, // shipped: not counted
      { customer: "Bolt", l: 144, w: 24, weight: 100, hist: [{ t: day(10) }, { t: day(3) }], t: day(12) }, // no addedAt: oldest history
      { job: "Old job", l: 24, w: 24, t: day(14) }, // no customer: Not set, last; no history: its last move
    ],
    now,
  );
  assert.deepEqual(
    R.customers.map(c => [c.name, c.count, Math.round(c.sqft * 100) / 100, c.lbs, c.noWeight, c.longest, c.items.map(r => r.days)]),
    [
      ["Acme", 2, 26.67, 500, 1, 14, [14, 0]],
      ["Bolt", 1, 24, 100, 0, 12, [12]],
      ["Not set", 1, 4, 0, 1, 1, [1]],
    ],
  );
  assert.deepEqual([R.count, Math.round(R.sqft * 100) / 100, R.lbs, R.noWeight], [4, 54.67, 600, 2]);
  // Days are whole 24-hour days, as Stored too long counts them: 23 hours in is 0, 24 is 1; never below 0; nothing known, null.
  assert.equal(daysStored(now - 23 * 3600e3, now), 0);
  assert.equal(daysStored(now - 24 * 3600e3, now), 1);
  assert.equal(daysStored(now + 864e5, now), 0);
  assert.equal(cameIn({ l: 1, w: 1 }), null);
  assert.equal(storageReport([{ customer: "X", l: 1, w: 1 }], now).customers[0].longest, null);
});
test("storage report: the Excel Storage sheet has a row per customer, a total, then a row per item", () => {
  const now = new Date(2026, 11, 16, 9).getTime(),
    R = storageReport([{ customer: "Acme", code: "I-AB12", job: "Ridgeview", l: 48, w: 40, weight: 500, addedAt: new Date(2026, 11, 1, 10).getTime() }], now);
  R.customers[0].items.forEach(r => Object.assign(r, { label: r.it.code, job: r.it.job, type: "Pallet" }));
  const v = values(readXlsx(toXlsx([storageSheet(R)])).sheets[0]);
  assert.deepEqual(v[1], ["Acme", 1, 13.33, 500, 0, 14]);
  assert.deepEqual(v[2].slice(0, 5), ["Total", 1, 13.33, 500, 0]);
  assert.deepEqual(v[5].slice(0, 8).concat(v[5][9]), ["Acme", "Ridgeview", "I-AB12", "Pallet", 48, 40, 13.33, 500, 14]);
});

test("Stored too long: flagged once an item has been in more whole days than the limit; never shipped, with no addedAt, or with the limit off", () => {
  const D = 864e5, T = 1_800_000_000_000, it = { addedAt: T };
  assert.equal(storedTooLong(it, 90, T + 91 * D - 1), false);
  assert.equal(storedTooLong(it, 90, T + 91 * D), true);
  assert.equal(storedTooLongWords(it, 90, T + 124 * D + 5), "Stored too long: 124 days in the warehouse (limit 90)");
  assert.equal(storedTooLong({ ...it, shippedAt: T + D }, 90, T + 200 * D), false);
  assert.equal(storedTooLong({}, 90, T + 200 * D), false);
  assert.equal(storedTooLong(it, 0, T + 2000 * D), false);
  for (const v of [undefined, -1, 3651, 1.5, "90"]) assert.equal(companyOf({ tooLongDays: v }, "X").tooLongDays, TOO_LONG_DAYS, String(v));
  assert.equal(companyOf({ tooLongDays: 0 }, "X").tooLongDays, 0);
});

// ---------- Customer views (CV, ADR 0018) ----------

test("customer views: each row holds only the customer's fields (no person, note, history or place); one key per customer as the report groups them", () => {
  const now = Date.now(),
    staff = { by: "Ana P.", addedBy: "ana@example.com", hist: [{ t: now, by: "Ana P.", what: "Moved" }], note: "fragile", flag: true, rack: "R2", side: "w", level: "top", at: 10 };
  const V = viewsOf(
    [
      { ...staff, code: "I-7F3K", customer: "Acme Steel", job: "Riverside Lofts", po: "PO-1", damage: "Corner crushed", type: "pallet", l: 48, w: 40, h: 50, weight: 640, addedAt: now - 3 * 864e5, status: "stored" },
      { ...staff, code: "I-7F3M", customer: " acme  STEEL", job: "Harbor Point", po: "", type: "box", l: 24, w: 18, h: 18, addedAt: now, status: "needsSpot", rack: null, floor: "A", floorNote: "by the door", pin: { x: 1, y: 2 } },
      { ...staff, code: "I-7F3N", customer: "Cortez Flooring", job: "Oak St", po: "", type: "crate", l: 96, w: 48, h: 40, addedAt: now },
      { ...staff, code: "I-7F3P", customer: "Acme Steel", job: "Gone", po: "", type: "box", l: 10, w: 10, h: 10, addedAt: now, shippedAt: now, status: "shipped" },
      { ...staff, code: "I-7F3Q", job: "No customer", po: "", type: "box", l: 10, w: 10, h: 10, addedAt: now },
    ],
    now,
    ["I-7F3K"],
  );
  assert.deepEqual([...V.keys()].sort(), [viewKey("Acme Steel"), viewKey("Cortez Flooring")].sort());
  assert.equal(viewKey("  ACME   steel "), viewKey("Acme Steel"));
  assert.notEqual(viewKey("A&B"), viewKey("A B"));
  assert.match(viewKey("Ñandú Café / Co."), /^c-[a-z0-9-]+$/);
  assert.equal(viewKey(""), "");
  const a = V.get(viewKey("Acme Steel"));
  assert.deepEqual({ name: a.name, count: a.count, lbs: a.lbs, noWeight: a.noWeight, sqft: a.sqft }, { name: "Acme Steel", count: 2, lbs: 640, noWeight: 1, sqft: 16.3 });
  assert.deepEqual(a.items.map(r => [r.code, r.lbs, r.spot, r.pick]), [["I-7F3K", 640, false, true], ["I-7F3M", null, true, false]]);
  // damage (7A) only on a damaged item's row.
  for (const v of V.values()) for (const r of v.items) assert.deepEqual(Object.keys(r).sort(), VIEW_FIELDS.filter(k => k !== "damage" || r.code === "I-7F3K").sort());
  assert.equal(a.items[0].damage, "Corner crushed");
  // codes (CR): the rows' labels, which the rules check a customer's request against.
  for (const v of V.values()) assert.deepEqual(v.codes, v.items.map(r => r.code));
  const text = JSON.stringify([...V.values()]);
  for (const secret of ["ana@example.com", "Ana P.", "fragile", "R2", "by the door", "Moved"]) assert.ok(!text.includes(secret), secret);
  // One customer's Excel file, theirs or the staff's: only that customer's items, PO only when the company tracks it.
  const file = values(readXlsx(toXlsx([storageListSheet(a.name, a, a.items, { po: true }, now)])).sheets[0]);
  assert.deepEqual(file[2].slice(0, 4), ["Label", "Job", "PO", "Type"]);
  assert.deepEqual(file.slice(3).map(r => [r[0], r[2], r[7], r[10]]), [["I-7F3K", "PO-1", 640, 3], ["I-7F3M", "", "", 0]]);
  // At most VIEW_MAX rows (the rules refuse more); count is still all of them.
  const many = viewsOf(Array.from({ length: VIEW_MAX + 5 }, (_, i) => ({ code: "I-" + i, customer: "Big", job: "J", type: "box", l: 1, w: 1, h: 1, addedAt: now - i })), now).get(viewKey("Big"));
  assert.deepEqual([many.count, many.items.length, many.codes.length], [VIEW_MAX + 5, VIEW_MAX, VIEW_MAX]);
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.ok(rules.includes(`d.items.size() <= ${VIEW_MAX}`), "VIEW_MAX in firestore.rules");
  assert.ok(rules.includes(`d.codes.size() <= ${VIEW_MAX}`), "VIEW_MAX for codes in firestore.rules");
  // CR retro: a customer reads their requests, so staff answer one with its status alone, never who they are (ADR 0018).
  assert.match(rules.split("match /requests/")[1] || "", /allow update:[^;]*affectedKeys\(\)\.hasOnly\(\['status'\]\)/, "staff change only a request's status");
  assert.ok(rules.includes(`d.codes.size() <= ${REQUEST_MAX}`) && rules.includes(`str(d.note, 0, ${REQUEST_NOTE_MAX})`), "a request's limits in firestore.rules");
});

// Packing slips (6A): one page per shipping record, from the record alone (the customer page reprints from its copy).
test("a packing slip lists the record's items, totals their weight and has the signature lines", () => {
  assert.equal(slipNo("20261217", 14), "PS-20261217-014");
  assert.ok(SLIP_RE.test(slipNo(slipDay(Date.UTC(2026, 11, 17, 12)), 905)));
  const rec = { slip: "PS-20261217-014", at: Date.now(), dock: 2, by: "Ana T.", customer: "Test Builders", items: [
    { id: "a", code: "I-0C1S", job: "Ridgeview Elementary", po: "PO-24731", itemNo: "43, 56C", type: "box", l: 22, w: 20, h: 19, weight: 300 },
    { id: "b", code: "I-JVW1", job: "Ridgeview Elementary", po: "PO-24731", type: "unpal", l: 36, w: 32, h: 38, c1: "BOL-9" }] };
  const h = slipHtml(rec, { name: "GK <Logistics>", logo: null });
  for (const w of ["PS-20261217-014", "Test Builders", "Dock 2", "Ana T.", "0C1S", "Un-palletized", "22×20×19", "2 items", "300 lbs (1 not weighed)",
    "Shipper signature", "Consignee signature", "Driver signature", "Carrier / truck #", "GK &lt;Logistics&gt;"]) assert.ok(h.includes(w), w);
  assert.ok(!h.includes("I-0C1S") && !h.includes("BOL-9") && !h.includes("<img"), "no I-, no own fields, no logo when none");
  // A customer's copy has no `by`: no Shipped by line.
  assert.ok(!slipHtml({ ...rec, by: "" }).includes("Shipped by"));
});

test("a shipment says when it was dropped off (DR:3): all of it, some of it in a line each, or nothing", () => {
  const now = new Date(2026, 11, 24, 18).getTime(), at = new Date(2026, 11, 24, 14, 14).getTime(),
    items = ["A", "B", "C", "D", "E"].map(c => ({ code: "I-000" + c, job: "Tower B", type: "box" })),
    codes = n => items.slice(0, n).map(r => r.code),
    lines = drops => {
      const [sh] = shippedMatches([{ id: "s", at, dock: 2, items, drops }], "000A");
      return [...shippedHtml([sh], { now }).matchAll(/<p class="cudrop"><span aria-hidden="true">✓<\/span> (.*?)<\/p>/g)].map(m => m[1]);
    };
  assert.deepEqual(lines([{ key: "k", at, codes: codes(5) }]), ["Dropped off today 2:14 PM"]);
  const before = new Date(2026, 11, 22, 13, 20).getTime();
  assert.deepEqual(lines([{ key: "k2", at, codes: codes(2) }, { key: "k", at: before, codes: codes(3) }]), ["3 of 5 items dropped off Dec 22 1:20 PM", "2 of 5 items dropped off today 2:14 PM"]);
  assert.deepEqual([lines(undefined), lines([])], [[], []]);
});
test("a customer typed nearly like one already stored is a close match; names that only share words aren't", () => {
  const names = ["Harbor Glass", "Test Builders", "Unit 12 Storage", "Acme", null];
  for (const t of ["Habor Glass", "harbor  glas", "Harbro Glass", "Habor Glas"]) assert.equal(closeCustomer(t, names), "Harbor Glass", t);
  assert.equal(closeCustomer("Acmee", names), "Acme");
  for (const t of ["", "HARBOR GLASS", "Harbor Steel", "Unit 13 Storage", "Acorn", "Glass"]) assert.equal(closeCustomer(t, names), "", t);
  assert.equal(closeCustomer("Habor Glass", [...names, "Habor Glass"]), "", "already a customer of its own");
});
