// Quick checks of bills.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toXlsx } from "../../src/xlsx.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import * as Bill from "../../src/billing.js";

// ---------- Billing (ADR 0027, src/billing.js) ----------
{
  const S = Bill.billingOf(null), // the starting values: $0.05 per lb a month, divisor 194, full month
    day = (m, d) => new Date(2026, m - 1, d, 10).getTime(),
    crate = (o = {}) => ({ id: "x", code: "I-7Z8Y", customer: "Test Builders", job: "Ridgeview Elementary", type: "crate", l: 40, w: 48, h: 50, addedAt: day(11, 2), status: "stored", ...o });
  test("billing: billable weight is the higher of the actual and the dimensional weight (L × W × H ÷ 194, rounded up), the dimensional one when no weight was entered", () => {
    assert.equal(Bill.dimWeight(crate(), 194), 495); // 96,000 ÷ 194 = 494.8 (the plan's example)
    assert.deepEqual(Bill.billableWeight(crate({ weight: 300 }), 194), { lbs: 300, dim: 495, billed: 495, used: "dim" });
    assert.deepEqual(Bill.billableWeight(crate({ weight: 700 }), 194), { lbs: 700, dim: 495, billed: 700, used: "actual" });
    assert.deepEqual(Bill.billableWeight(crate(), 194), { lbs: null, dim: 495, billed: 495, used: "dim" });
    assert.equal(Bill.billableWeight(crate({ weight: 495 }), 194).used, "actual", "equal: the actual weight");
    assert.equal(Bill.dimWeight(crate(), 139), 691, "another divisor"); // 690.6
    assert.equal(Bill.dimWeight({ l: 1, w: 1, h: 194 }, 194), 1, "a whole pound isn't rounded up again");
  });
  test("billing: a month's storage charge, full month or only the days stored (the day in and the day out both count)", () => {
    const now = day(12, 18);
    assert.equal(Bill.storageLine(crate({ weight: 300 }), S, "2026-12", now).cents, 2475);
    assert.equal(Bill.storageLine(crate({ weight: 700 }), S, "2026-12", now).cents, 3500);
    const xx76 = { ...crate({ code: "I-XX76", l: 36, w: 44, h: 40, weight: 307, addedAt: day(12, 12) }) },
      days = { ...S, partial: "days" };
    assert.equal(Bill.storageLine(xx76, S, "2026-12", day(1, 5) + 365 * 864e5).cents, 1635, "full month: 327 lb × $0.05");
    const l = Bill.storageLine(xx76, days, "2026-12", new Date(2027, 0, 5).getTime());
    assert.deepEqual([l.dim, l.days, l.cents], [327, 20, 1055], "Dec 12 to 31: 20 of 31 days, $10.55");
    assert.equal(Bill.daysInWarehouse(crate({ shippedAt: day(12, 9) }), "2026-12", now), 9, "shipped Dec 9: Dec 1 to 9");
    assert.equal(Bill.daysInWarehouse(crate(), "2026-12", now), 18, "this month: to today");
    assert.equal(Bill.daysInWarehouse(crate({ shippedAt: day(11, 30) }), "2026-12", now), 0, "shipped before the month");
    assert.equal(Bill.daysInWarehouse(crate({ addedAt: day(12, 19) }), "2026-12", now), 0, "came in after today");
    assert.equal(Bill.daysInWarehouse(crate({ addedAt: day(12, 18), shippedAt: day(12, 18) }), "2026-12", now), 1, "in and out the same day: 1");
    assert.equal(Bill.storageLine(crate({ shippedAt: day(11, 30) }), S, "2026-12", now), null);
  });
  test("billing: a customer's bill groups their items (names as the Storage report takes them), adds the ledger's charges, and leaves out items with no customer", () => {
    const now = day(12, 18),
      items = [
        crate({ id: "a", weight: 300 }),
        crate({ id: "b", code: "I-DERG", customer: " test  builders ", weight: 700 }),
        crate({ id: "c", code: "I-RDQM", customer: "Harbor Glass", l: 24, w: 20, h: 18, weight: 52, shippedAt: day(12, 9), status: "shipped" }),
        crate({ id: "c", code: "I-RDQM", customer: "Harbor Glass", l: 24, w: 20, h: 18, weight: 52, shippedAt: day(12, 9), status: "shipped" }),
        crate({ id: "d", customer: "" }),
        crate({ id: "e", customer: "Old Co", shippedAt: day(11, 3) }),
      ],
      tb = Bill.customerOf("Test Builders").key,
      charges = [
        { id: "k1", month: "2026-12", key: tb, customer: "Test Builders", kind: "manual", desc: "Forklift and two people for an hour", qty: 1, unit: 8500, cents: 8500, at: day(12, 11), by: "Alvaro" },
        { id: "k2", month: "2026-12", key: tb, customer: "Test Builders", kind: "manual", desc: "Credit", qty: 1, unit: -1000, cents: -1000, at: day(12, 12), by: "Alvaro" },
        { id: "k3", month: "2026-11", key: tb, customer: "Test Builders", kind: "manual", desc: "Last month", qty: 1, unit: 500, cents: 500, at: day(11, 12), by: "Alvaro" },
      ],
      R = Bill.billsFor({ items, charges, settings: S, month: "2026-12", now });
    assert.deepEqual(R.customers.map(c => [c.name, c.sections.storage?.cents, c.sections.manual?.cents, c.cents]), [
      ["Harbor Glass", 260, undefined, 260], // 52 lb actual (dimensional 45) × $0.05, shipped Dec 9: the full month
      ["Test Builders", 2475 + 3500, 7500, 2475 + 3500 + 7500],
    ]);
    assert.equal(R.items, 3, "each item once");
    assert.equal(R.noCustomer, 1);
    assert.equal(R.cents, 260 + 13475);
    assert.equal(R.customers[1].sections.storage.rate, 0.05, "the terms it was worked out with");
  });
  test("billing: a sent bill (the customer's copy) keeps every section and total but never who added a line; Check and send flags items billed by size", () => {
    const b = { key: "tb", name: "Test Builders", cents: 1000, sections: {
      storage: { cents: 500, rate: 0.05, divisor: 194, partial: "full", method: "lb", lines: [{ id: "a", code: "I-DERG", job: "J", type: "crate", lbs: null, dim: 10, billed: 10, used: "dim", days: 30, cents: 500 }] },
      supplies: { cents: 500, lines: [{ id: "k9", desc: "Blanket", qty: 1, unit: 500, cents: 500, at: 5, by: "Alvaro", email: "a@example.com", item: "I-DERG", slip: "" }] } } };
    const c = Bill.customerCopy("2026-11", b, 7);
    assert.deepEqual([c.cents, c.closedAt, c.sections.storage.rate, c.sections.supplies.cents], [1000, 7, 0.05, 500]);
    assert.deepEqual(c.sections.supplies.lines[0], { desc: "Blanket", qty: 1, unit: 500, cents: 500, at: 5, item: "I-DERG" }, "no by, email or id");
    assert.equal(c.sections.storage.lines[0].id, undefined);
    assert.deepEqual(Bill.billChecks(b, Bill.billingOf(null)).map(x => x.ok), [false, false, false], "placeholder rates; DERG has no weight; no due date or how to pay");
    // Its number is always the same for that customer and month; due counts from the day it was closed, and is kept as sent.
    const at = new Date(2026, 11, 5, 9).getTime(), sent = Bill.customerCopy("2026-11", b, at, { due: 30, pay: "By check" });
    assert.deepEqual([c.due, c.pay, sent.due, sent.pay], [undefined, undefined, 30, "By check"]);
    assert.match(Bill.billNumber("2026-11", "tb"), /^2611-[2-9BCDFGHJKMNPQRSTVWXZ]{4}$/);
    assert.notEqual(Bill.billNumber("2026-11", "tb"), Bill.billNumber("2026-11", "tc"));
    assert.equal(new Date(Bill.dueDay(sent)).toDateString(), "Mon Jan 04 2027");
    assert.equal(Bill.dueDay({ ...sent, cents: -500 }), 0, "a credit has nothing to pay");
    assert.deepEqual(["", "30", "0", "400", "1.5", "-1", "x"].map(Bill.readDue), [0, 30, 0, null, null, null, null]);
  });
  test("billing: handling charges a type's in price the month an item came in and its out price the month it shipped; Close month saves it", () => {
    const now = day(12, 18),
      h = { ...S, handling: { ...S.handling, crate: { in: 5, out: 7.5 }, box: { in: 1.25, out: 0 } } },
      items = [
        crate({ id: "a", addedAt: day(12, 3) }), // in this month: $5
        crate({ id: "b", addedAt: day(12, 2), shippedAt: day(12, 9), status: "shipped" }), // in and out: $12.50
        crate({ id: "c", addedAt: day(11, 20), shippedAt: day(12, 10), status: "shipped" }), // out only: $7.50
        crate({ id: "d" }), // came in Nov 2, still here: storage only
        crate({ id: "e", type: "box", addedAt: day(12, 4) }), // box in: $1.25; no out price
        crate({ id: "f", type: "pallet", addedAt: day(12, 4) }), // no pallet prices: no line
      ],
      R = Bill.billsFor({ items, settings: h, month: "2026-12", now }),
      hs = R.customers[0].sections.handling;
    assert.deepEqual(hs.lines.map(l => [l.id, l.dir, l.cents]), [["b", "in", 500], ["a", "in", 500], ["e", "in", 125], ["b", "out", 750], ["c", "out", 750]]);
    assert.deepEqual([hs.lines[0].l, hs.lines[0].w, hs.lines[0].h], [items[1].l, items[1].w, items[1].h], "its size, for the type's words");
    assert.equal(hs.cents, 2625);
    assert.equal(R.customers[0].cents, R.customers[0].sections.storage.cents + 2625);
    assert.equal(Bill.billsFor({ items, settings: h, month: "2026-11", now }).customers[0].sections.handling.cents, 1000, "November: c and d came in");
    assert.deepEqual(Object.keys(Bill.closedBills(R)[0].sections), ["storage", "handling"]);
  });
  test("billing: a closed month is the saved bills, whatever the items or rates are now; Close month saves each customer's worked-out sections", () => {
    const now = day(12, 18),
      R = Bill.billsFor({ items: [crate({ weight: 300 })], settings: S, month: "2026-11", now }),
      docs = Bill.closedBills(R);
    assert.deepEqual(docs.map(d => [d.month, d.key, d.customer, d.cents, Object.keys(d.sections)]), [["2026-11", Bill.customerOf("Test Builders").key, "Test Builders", 2475, ["storage"]]]);
    const closed = new Map(docs.map(d => [d.key, { ...d, closedAt: now, by: "Alvaro" }])),
      later = Bill.billsFor({ items: [], settings: { ...S, rates: { lb: 1 } }, closed, month: "2026-11", now });
    assert.equal(later.closed, true);
    assert.deepEqual(later.customers.map(c => [c.name, c.cents, c.sections.storage.lines.length, c.sections.storage.rate]), [["Test Builders", 2475, 1, 0.05]]);
  });
  test("billing: Settings › Billing's starting values and what a box takes", () => {
    const none = Object.fromEntries(["pallet", "crate", "box", "unpal", "stock"].map(t => [t, { in: 0, out: 0 }]));
    assert.deepEqual(S, { method: "lb", rates: { lb: 0.05 }, divisor: 194, partial: "full", handling: none, supplies: [], send: false, due: 0, pay: "", placeholder: true });
    assert.deepEqual(Bill.billingOf({ rates: { lb: 0.035 }, divisor: 166, partial: "days" }), { method: "lb", rates: { lb: 0.035 }, divisor: 166, partial: "days", handling: none, supplies: [], send: false, due: 0, pay: "", placeholder: false });
    assert.deepEqual(Bill.billingOf({ handling: { box: { in: 2.5, out: -1 } } }).handling.box, { in: 2.5, out: 0 }, "a broken price is $0");
    assert.equal(Bill.billingOf({ supplies: [] }).placeholder, true, "only the supplies list saved: storage still on the starting values");
    assert.equal(Bill.billingOf({ divisor: 0, partial: "x", rates: { lb: -1 } }).divisor, 194, "a broken field takes the starting value");
    assert.deepEqual(["$0.05", ".05", "0.0350", "1,000", "0.12345", "abc", "", "-1"].map(Bill.readRate), [0.05, 0.05, 0.035, 1000, null, null, null, null]);
    assert.deepEqual(["85", "$1,200.50", "-20", "0", "1.234", "x", "100000.01"].map(Bill.readCents), [8500, 120050, -2000, null, null, null, null]);
    assert.deepEqual([Bill.money(123410), Bill.money(-2000), Bill.money(5)], ["$1,234.10", "-$20.00", "$0.05"]);
    assert.deepEqual([Bill.monthBefore("2026-01"), Bill.monthAfter("2026-12"), Bill.daysInMonth("2028-02")], ["2025-12", "2027-01", 29]);
    const by = new Date(Bill.closeBy("2026-12"));
    assert.deepEqual([by.getMonth(), by.getDate()], [0, 29], "close December by Jan 29: an item shipped Dec 1 is deleted 60 days later");
  });
  // Supplies (wave 2A): the price list as read, and the charge Add supplies saves.
  test("billing: the supplies price list leaves out broken or repeated entries; Add supplies charges quantity × price on this month's bill, with the label or slip", () => {
    assert.deepEqual(Bill.billingOf({ supplies: [{ name: " Blanket ", cents: 1500 }, { name: "blanket", cents: 900 }, { name: "", cents: 100 }, { name: "Wrap", cents: 2.5 }, { name: "Pallet", cents: 1200 }, null] }).supplies, [{ name: "Blanket", cents: 1500 }, { name: "Pallet", cents: 1200 }]);
    assert.deepEqual(["2", " 1000 ", "0", "1001", "1.5", "x"].map(Bill.readQty), [2, 1000, null, null, null, null]);
    assert.deepEqual(["15", "2.50", "0", "-3", "1000.01"].map(Bill.readPrice), [1500, 250, null, null, null]);
    const c = Bill.supplyCharge({ customer: "Test  Builders", supply: { name: "Blanket", cents: 1500 }, qty: 2, item: "I-7Z8Y", now: day(12, 18) });
    assert.deepEqual(c, { month: "2026-12", key: Bill.customerOf("Test Builders").key, customer: "Test Builders", kind: "supplies", desc: "Blanket", qty: 2, unit: 1500, cents: 3000, item: "I-7Z8Y" });
    assert.equal(Bill.supplyCharge({ customer: "", supply: { name: "Blanket", cents: 1500 }, qty: 1 }), null, "no customer: no bill");
    const R = Bill.billsFor({ items: [], charges: [{ id: "s1", ...c, at: day(12, 18), by: "Ana" }, { id: "s2", ...c, item: undefined, slip: "PS-20261218-001", at: day(12, 18), by: "Ana" }], settings: S, month: "2026-12", now: day(12, 18) });
    assert.deepEqual([R.customers[0].sections.supplies.cents, R.customers[0].cents], [6000, 6000]);
    assert.deepEqual(R.customers[0].sections.supplies.lines.map(Bill.usedOn), ["on 7Z8Y", "on packing slip PS-20261218-001"]);
  });
  test("billing: Download Excel has a summary sheet and a sheet per customer, money in dollars and cents", () => {
    const now = day(12, 18),
      R = Bill.billsFor({ items: [crate({ weight: 300 })], charges: [{ id: "k1", month: "2026-12", key: Bill.customerOf("Test Builders").key, customer: "Test Builders", kind: "manual", desc: "Forklift", qty: 1, unit: 8500, cents: 8500, at: day(12, 11), by: "Alvaro" }], settings: S, month: "2026-12", now }),
      { sheets } = readXlsx(toXlsx(Bill.billSheets(R, R.customers, l => l.type, true)));
    assert.deepEqual(sheets.map(s => s.name), ["Bills 2026-12", "Test Builders"]);
    const sum = values(sheets[0]);
    assert.deepEqual(sum[3], ["Customer", "Storage", "Other charges", "Total"]);
    assert.deepEqual(sum[4], ["Test Builders", 24.75, 85, 109.75]);
    const cust = values(sheets[1]),
      line = cust.find(r => r[0] === "I-7Z8Y");
    assert.deepEqual([line[6], line[7], line[8], line[9], line[13]], [300, 495, 495, "Dimensional", 24.75]);
    assert.ok(cust.some(r => r[1] === "Forklift" && r[5] === 85), "the charge");
    assert.deepEqual(cust[cust.length - 1].filter(v => v !== null && v !== ""), ["Total for December 2026", 109.75]);
  });
}
