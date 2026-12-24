// Quick checks of Export to Excel and Download everything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceReport, shownSpace } from "../../src/space.js";
import { toXlsx, colName, excelDay } from "../../src/xlsx.js";
import { itemsSheet, spaceSheet, workbook, everythingWorkbook } from "../../src/export.js";
import { readXlsx, values, unzip } from "../xlsx-read.mjs";
import { BACKUP_COLLECTIONS, BACKUP_META, backupJson, backupName, backupZip } from "../../src/backup.js";
import { readFileSync } from "node:fs";
import { sketch, sketchRacks, ITEM_ROWS } from "./sketches.mjs";

// ---------- Export to Excel (src/xlsx.js, src/export.js; BA:2b) ----------

test("excel: text stays text exactly as typed; numbers are numbers; empty cells are left out", () => {
  const odd = ["00123", "A_x0041_B", "_x005F_", "=1+1", "+SUM(A1)", "2026-10-20", "1e5", "  two spaces ", "a < b & c > \"d\"", "line1\nline2", "café ☕ 🙂"];
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [odd, [1, 2.5, 0, -3, null, "", undefined, 7]] }]));
  assert.deepEqual(sheets[0].rows[0].map(c => [c.t, c.v]), odd.map(v => ["s", v]));
  assert.deepEqual(values(sheets[0])[1], [1, 2.5, 0, -3, "", "", "", 7]);
  assert.equal(sheets[0].rows[1].filter(Boolean).length, 5);
});
test("excel: characters a file can't hold are dropped, not the whole file broken", () => {
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [["bell\u0007 nul\u0000 ok", "half \ud83d emoji", NaN, Infinity]] }]));
  assert.deepEqual(values(sheets[0])[0], ["bell nul ok", "half  emoji"]);
});
test("excel: dates are Excel day numbers in this phone's time; formats and bold are kept", t => {
  // In a time zone that isn't UTC, so a file written in UTC time would be caught here (test machines run in UTC).
  const tz = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  // 1 Jan 2025 is day 45,658 in Excel; 8 Dec 2026 is 341 days after 1 Jan 2026 (day 46,023): day 46,364.
  const at = new Date(2026, 11, 8, 14, 5).getTime();
  assert.ok(Math.abs(excelDay(at) - (46364 + (14 * 60 + 5) / 1440)) < 1e-9);
  const { sheets } = readXlsx(toXlsx([{ name: "T", rows: [[{ v: at, f: "datetime" }, { v: at, f: "date", b: true }, { v: 1234, f: "int" }, { v: 0.6, f: "pct" }, { v: "Total", b: true }]] }]));
  assert.deepEqual(sheets[0].rows[0].map(c => [c.fmt, c.bold]), [[22, false], [14, true], [3, false], [9, false], [0, true]]);
  assert.ok(Math.abs(sheets[0].rows[0][0].v - excelDay(at)) < 1e-9);
});
test("excel: a cell format that doesn't exist is refused, not written into a file Excel would repair", () => {
  assert.throws(() => toXlsx([{ name: "T", rows: [[{ v: 1, f: "money" }]] }]), /No such cell format: money/);
});
test("excel: column letters, sheet names, frozen first row and column widths", () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(colName), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  const { sheets } = readXlsx(toXlsx([
    { name: "Items", rows: [["a"]], freeze: true, widths: [10, 20] },
    { name: "items", rows: [] },
    { name: "a:b/c?d*e[f]g\\h and a very long name past 31", rows: [] }
  ]));
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Sheet 2", "a b c d e f g h and a very long"]);
  assert.deepEqual(sheets.map(s => s.frozen), [true, false, false]);
  assert.deepEqual(sheets[0].widths, [10, 20]);
});

test("excel: the Items sheet, cell by cell", () => {
  const s = readXlsx(toXlsx([itemsSheet(ITEM_ROWS())])).sheets[0], v = values(s);
  assert.equal(s.name, "Items");
  assert.deepEqual(v[0], ["Customer", "Job", "PO", "Item #", "Label", "Type", "Size", "Length (in)", "Width (in)", "Height (in)", "Weight (lbs)", "Aisle", "Level",
    "Section", "Where", "Needs attention", "Damaged on arrival", "Notes", "Last moved by", "Last moved", "Added", "On the map", "On hold"]);
  assert.ok(s.rows[0].every(c => c.bold), "header is bold");
  assert.ok(s.frozen, "header stays in view");
  assert.equal(s.widths.length, 23);
  assert.deepEqual(v[1].slice(0, 19), ["Test Builders", "Ridgeview Elementary", "00123", "7", "I-7KQ2", "Pallet", "Medium", 48, 40, 36, 350, "B", "Top", 3,
    "Aisle B · Rack 2, Top level", "Yes", "Corner crushed", "wet on one side", "Sam"]);
  assert.deepEqual(s.rows[1].slice(0, 14).map(c => c.t).join(""), "sssssssnnnnssn", "sizes, weight and section are numbers, the rest text");
  assert.deepEqual([s.rows[1][19].fmt, s.rows[1][20].fmt], [22, 14]);
  assert.ok(Math.abs(s.rows[1][19].v - (46364 + (14 * 60 + 5) / 1440)) < 1e-9, "last moved: 8 Dec 2026 14:05");
  assert.ok(Math.abs(s.rows[1][20].v - (46357 + 9 / 24)) < 1e-9, "added: 1 Dec 2026 9:00, shown as the date");
  assert.deepEqual(v[2], ["", "2026-10-20", "", "", "I-ABCD", "Box", "", 12, 12, 12, "", "", "", "", "Needs a spot"]);
  assert.equal(s.rows[2][1].t, "s", "a job that looks like a date stays text");
  assert.equal(v.length, 3);
});

// The Space sheet for BA:1's sketch plan and BA:2's racks X and Y (numbers worked out in the comments above them).
// Written before the code:
//   Building     | Length (ft) | Width (ft) | Sq ft          ← bold
//   Real size    | 200         | 100        | 20,000
//   (blank)
//   The building | Sq ft  | Of building                    ← bold
//   Floor space  | 8,124  | 41%      (8,124 / 20,000 = 0.4062)
//   Racks        | 76     | 0%       (0.0038; the card says "under 1%")
//   Shelves      | 200    | 1%
//   Tenant space | 8,400  | 42%
//   Not usable   | 3,200  | 16%
//   (the floor space note) (blank)
//   Rack space | Level      | Sq ft | Used | Free | Used %   ← bold
//   Rack X     | All levels | 80    | 30   | 50   | 37.5%    ← bold
//   Rack X     | Top        | 40    | 0    | 40   | 0%
//   Rack X     | Bottom     | 40    | 30   | 10   | 75%
//   Rack Y     | All levels | 36    | 18   | 18   | 50%      ← bold
//   Rack Y     | Top        | 36    | 18   | 18   | 50%
//   Total      |            | 116   | 48   | 68   | 48/116   ← bold
//   (blank)  Level, all racks | Used %: Top 18/76, Bottom 75%
//   (blank)  Tenant space | Sq ft | Of building: Acme 6,000 30%; Beta 2,400 12%; Total 8,400 42%
//   (blank)  Not usable: Office 2,800 14%; Charging 400 2%; Total 3,200 16%
//   (blank)  (the drawing note)
test("excel: the Space sheet, cell by cell: the same numbers as the Space card", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2))),
    s = readXlsx(toXlsx([spaceSheet(S)])).sheets[0],
    v = values(s), at = t => v.findIndex((r, i) => r[0] === t && s.rows[i][0].bold); // a heading row
  assert.equal(s.name, "Space");
  assert.deepEqual(v.slice(0, 2), [["Building", "Length (ft)", "Width (ft)", "Sq ft"], ["Real size", 200, 100, 20000]]);
  const b = at("The building");
  assert.deepEqual(v.slice(b, b + 6), [["The building", "Sq ft", "Of building"], ["Floor space", 8124, 0.4062], ["Racks", 76, 0.0038],
    ["Shelves", 200, 0.01], ["Tenant space", 8400, 0.42], ["Not usable", 3200, 0.16]]);
  assert.deepEqual(v[b + 6], ["Floor space used", 0, 0]); // no loads on the floor in this sketch
  assert.match(v[b + 7][0], /loads in floor storage/);
  assert.equal(at("Floor storage"), -1, "no floor storage on the sketch: no table");
  const r = at("Rack space");
  assert.deepEqual(v.slice(r, r + 7), [["Rack space", "Level", "Sq ft", "Used", "Free", "Used %"],
    ["Rack X", "All levels", 80, 30, 50, 0.375], ["Rack X", "Top", 40, 0, 40, 0], ["Rack X", "Bottom", 40, 30, 10, 0.75],
    ["Rack Y", "All levels", 36, 18, 18, 0.5], ["Rack Y", "Top", 36, 18, 18, 0.5], ["Total", "", 116, 48, 68, 48 / 116]]);
  assert.deepEqual(s.rows.slice(r, r + 7).map(row => row[0].bold), [true, true, false, false, true, false, true], "headings, racks and total bold");
  assert.deepEqual([s.rows[r + 1][2].fmt, s.rows[r + 1][5].fmt], [3, 9], "sq ft as 1,234 and used as a percentage");
  const l = at("Level, all racks");
  assert.deepEqual(v.slice(l, l + 3), [["Level, all racks", "Used %"], ["Top", 18 / 76], ["Bottom", 0.75]]);
  const t = at("Tenant space");
  assert.deepEqual(v.slice(t, t + 4), [["Tenant space", "Sq ft", "Of building"], ["Acme", 6000, 0.3], ["Beta", 2400, 0.12], ["Total", 8400, 0.42]]);
  const n = at("Not usable");
  assert.deepEqual(v.slice(n, n + 4), [["Not usable", "Sq ft", "Of building"], ["Office", 2800, 0.14], ["Charging", 400, 0.02], ["Total", 3200, 0.16]]);
  assert.match(v[v.length - 1][0], /Worked out from the floor plan drawing/);
});
test("excel: the Space sheet before the size and a rack's depth are entered says so, like the card", () => {
  const v = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch({}), sketchRacks(null))))])).sheets[0]);
  assert.match(v[0][0], /once its real length and width are entered/);
  assert.ok(v.some(r => r[0] === "Rack Z" && r[2] === "Depth not entered"));
  assert.ok(v.some(r => /No depth yet for Rack Z:/.test(r[0])));
  const two = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch({}), [...sketchRacks(null), { ...sketchRacks(null)[2], id: "Z2", name: "Rack W" }])))])).sheets[0]);
  assert.ok(two.some(r => /No depth yet for Rack Z and Rack W:/.test(r[0])), "named as on the card");
  assert.ok(!v.some(r => r[0] === "Tenant space" || r[0] === "The building"), "no square feet of the plan without the size");
  const w = values(readXlsx(toXlsx([spaceSheet(shownSpace(spaceReport(sketch(), sketchRacks(null))))])).sheets[0]);
  assert.deepEqual(w.find(r => r[0] === "Floor space"), ["Floor space", "Needs every rack's depth"]);
});

test("excel: the whole file has an Items sheet then a Space sheet", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2)));
  const { sheets, files } = readXlsx(workbook(ITEM_ROWS(), S));
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Space"]);
  assert.equal(values(sheets[0]).length, 3);
  assert.ok(/<fills count="2">/.test(files["xl/styles.xml"]), "Excel needs the two standard fills");
});

// ---------- Download everything (src/backup.js) ----------

test("download everything: reads every collection and meta document firestore.rules lets anyone read", () => {
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"),
    found = re => [...rules.matchAll(re)].map(m => m[1]).sort();
  // Top-level collections only: views/{key}/shipped (6B) is each shipping record's customer copy, made again from
  // shipments (customerCopyOf), so the file leaves it out. What is under a trip is in it (BACKUP_UNDER).
  assert.deepEqual(found(/match \/(\w+)\/\{\w+\}\s*\{/g).filter(c => c !== "databases"), [...BACKUP_COLLECTIONS].sort(), "collections");
  assert.deepEqual(found(/match \/meta\/(\w+)\s*\{/g), [...BACKUP_META].sort(), "meta documents");
});
test("download everything: a zip of warehouse.xlsx (Items, Shipped, Shipping record, History, People, Space) and data.json, exactly as read", () => {
  const S = shownSpace(spaceReport(sketch(), sketchRacks(null).slice(0, 2))),
    at = new Date(2026, 11, 8, 14, 5).getTime(),
    data = {
      items: { a1: { code: "I-5001", job: "Ridgeview Elementary", hist: [{ how: "move", from: "Needs a spot", to: "Aisle B", by: "Sam R.", t: at }], ch: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      deleted: { z9: { at: { $timestamp: "2026-12-01T00:00:00.000Z" } } },
      allowed: { "sam@example.com": { admin: true }, "jo@example.com": { admin: false } },
      boxes: {},
      customers: { "dana@example.com": { view: "c-test-builders-1", name: "Test Builders" } },
      views: { "c-test-builders-1": { name: "Test Builders", count: 0, sqft: 0, lbs: 0, noWeight: 0, items: [], at: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      requests: { r1: { view: "c-test-builders-1", name: "Test Builders", by: "dana@example.com", codes: ["I-5001"], note: "", status: "open", at: { $timestamp: "2026-12-08T22:06:00.000Z" } } },
      shipments: { s1: { at, dock: 2, by: "Sam R.", email: "sam@example.com", customer: "Test Builders", view: "c-test-builders-1", items: [{ id: "a3", code: "I-5003", job: "Test Builders", type: "pallet", from: "Aisle A" }], saved: { $timestamp: "2026-12-08T22:05:00.000Z" } } },
      charges: { k1: { month: "2026-12", key: "c-test-builders-1", customer: "Test Builders", kind: "manual", desc: "Forklift", qty: 1, unit: 8500, cents: 8500, at, by: "Sam R.", email: "sam@example.com" } },
      bills: {},
      sent: {},
      plans: {},
      trips: {},
      meta: { layout: { rev: 3, items: [{ id: "R1", kind: "rack" }] }, seq: { item: 5002 } },
    },
    xlsx = everythingWorkbook({
      items: ITEM_ROWS(),
      shipped: [{ job: "Test Builders", label: "I-5003", type: "Pallet", shippedAt: at, dock: "2", where: "Aisle A" }],
      history: [{ label: "I-5001", customer: "", job: "Ridgeview Elementary", t: at, by: "Sam R.", what: "Moved", from: "Needs a spot", to: "Aisle B" }],
      people: [{ email: "jo@example.com", admin: false }, { email: "sam@example.com", admin: true }],
      space: S,
    }),
    files = unzip(backupZip(xlsx, backupJson(data, { project: "demo-warehouse", madeAt: at, madeBy: "sam@example.com" })), true);
  assert.deepEqual(Object.keys(files), ["warehouse.xlsx", "data.json"]);
  const j = JSON.parse(files["data.json"].toString("utf8"));
  assert.deepEqual([j.format, j.version, j.project, j.madeBy], ["warehouse-backup", 1, "demo-warehouse", "sam@example.com"]);
  assert.deepEqual(j.collections, data, "every document, field for field");
  assert.deepEqual(j.counts, { items: 1, deleted: 1, allowed: 2, boxes: 0, customers: 1, views: 1, requests: 1, shipments: 1, charges: 1, bills: 0, sent: 0, plans: 0, trips: 0, meta: 2 });
  const { sheets } = readXlsx(files["warehouse.xlsx"]);
  assert.deepEqual(sheets.map(s => s.name), ["Items", "Shipped", "Shipping record", "History", "People", "Space"]);
  const shipped = values(sheets[1]);
  assert.deepEqual(shipped[0].slice(-2), ["Shipped", "Dock"]);
  assert.deepEqual([shipped[1][1], shipped[1][4], shipped[1][14], shipped[1][23]], ["Test Builders", "I-5003", "Aisle A", "2"]);
  assert.equal(sheets[1].rows[1][22].fmt, 22, "shipped is a date and time");
  assert.deepEqual(values(sheets[3])[1].filter((v, i) => i !== 3), ["I-5001", "", "Ridgeview Elementary", "Sam R.", "Moved", "Needs a spot", "Aisle B"]);
  assert.deepEqual(values(sheets[4]), [["Email", "Role"], ["jo@example.com", "Worker"], ["sam@example.com", "Admin"]]);
  assert.equal(backupName(at), "warehouse-backup-2026-12-08.zip");
});
