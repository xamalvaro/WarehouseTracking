// Quick checks of importing items, from a CSV or an Excel file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ITEM_NO, itemCodes, tidyItemNo } from "../../src/model.js";
import { toXlsx } from "../../src/xlsx.js";
import { readFileSync } from "node:fs";
import { parseCsv, readItems, templateCsv, sameKey, decodeCsv, readWhere, MAX_ROWS } from "../../src/importcsv.js";
import { readXlsxRows, xlsxToCsv } from "../../src/xlsxread.js";
import { deflateRawSync, crc32 as zcrc } from "node:zlib";

// ---------- Import items (SU:1, src/importcsv.js) ----------

test("import (SU:1): reads a CSV as Excel writes it: quotes, doubled quotes, line breaks in quotes, CRLF, BOM, ; or tabs", () => {
  const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","two\r\nlines"\r\n1,2,3');
  assert.deepEqual(rows.map(r => r.cells), [["a", "b", "c"], ["x, y", 'say "hi"', "two\r\nlines"], ["1", "2", "3"]]);
  assert.deepEqual(rows.map(r => r.line), [1, 2, 4], "a row is numbered by the line it starts on");
  assert.deepEqual(parseCsv("a;b\n1,5;2").map(r => r.cells), [["a", "b"], ["1,5", "2"]], "semicolons when the first line uses them");
  assert.deepEqual(parseCsv("a\tb\n1\t2\n").map(r => r.cells), [["a", "b"], ["1", "2"]], "tabs; no empty row for the last line break");
});

const HEAD = "Customer,Job,PO,Item #,Type,Length,Width,Height,Weight,Notes\n";
test("import (SU:1): a good row becomes an item, in the shape Add item saves (sizes and weight rounded, empty ones left out)", () => {
  const r = readItems(HEAD + "Test Builders, Ridgeview Elementary ,PO-1,12,pallet,40,48.4,50 in,\"1,200 lbs\",Fragile\nTest Builders,Ridgeview Elementary,,,Stock items,10,10,10,,\n");
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.ready.map(x => x.item), [
    { customer: "Test Builders", job: "Ridgeview Elementary", po: "PO-1", itemNo: "12", note: "Fragile", type: "pallet", l: 40, w: 48, h: 50, weight: 1200 },
    { customer: "Test Builders", job: "Ridgeview Elementary", po: "", note: "", type: "stock", l: 10, w: 10, h: 10 },
  ]);
  assert.deepEqual(r.ready.map(x => x.line), [2, 3]);
});

test("import (II): real stock sheets are read leniently, each change said in the row's warn; only sizes refuse a row", () => {
  const r = readItems(HEAD + ",,,,Skid-ish,0,1201,abc,0.2,\n\n,,,,,,,,,\nTest Builders,R,,,Box,1,1,1,10001,\nTest Builders,R,,,Crate,1,1,1,,\n" +
    "Test Builders,R,PO-9,AB-12/C,Drum,20 ft,3' 6\",48 1/2,550 kg,Long\n,,,,,0.4,120 cm,1,,\n");
  assert.deepEqual(r.refused, [
    { line: 2, why: 'Length must be more than 0 and at most 1,200 in (100 ft); Width must be more than 0 and at most 1,200 in (100 ft); Height "abc" isn\'t a size' },
  ]);
  assert.deepEqual(r.ready.map(x => [x.line, x.warn.length]), [[5, 1], [6, 0], [7, 1], [8, 3]]);
  assert.equal(r.ready[0].item.weight, undefined, "a weight that can't be stored is left out, the row kept");
  assert.deepEqual(r.ready[2].item, { customer: "Test Builders", job: "R", po: "PO-9", itemNo: "AB-12/C", type: "stock", note: "Long (type in file: Drum)", l: 240, w: 42, h: 49, weight: 1213 },
    "letters in item #, feet, feet and inches, fractions and kg; an unknown type is Stock items, its word kept in notes");
  assert.deepEqual(r.ready[3].item, { job: "", po: "", unknown: true, type: "stock", note: "", l: 1, w: 47, h: 1 }, "no customer or job: an unknown item; under 1 in is 1 in");
  assert.match(readItems(HEAD.replace("Customer", "Client") + `${"x".repeat(81)},J,,,Box,1,1,1,,\n`).refused[0].why, /Customer is over 80 characters/);
  const d = readItems("Part #,Item,Dimensions,Weight (kg)\nP-1,Bolt kit,40 x 48 x 50 in,10\nP-2,Pipe,10' x 1' x 1',\n").ready.map(x => x.item);
  assert.deepEqual(d.map(i => [i.itemNo, i.note, i.l, i.w, i.h, i.weight]), [["P-1", "Bolt kit", 40, 48, 50, 22], ["P-2", "Pipe", 120, 12, 12, undefined]],
    "other headings for item #, a plain Item column as notes, sizes in one Dimensions column, a unit in the heading");
});

test("import: an Item # cell may hold several codes separated by commas, one item known by each (2026-12-16)", () => {
  const r = readItems(HEAD + 'Test Builders,R,,"43,56C,23BND",Box,1,1,1,,\nTest Builders,R,,"12 , 7A",Box,1,1,1,,\nTest Builders,R,,007,Box,1,1,1,,\n' +
    'Test Builders,R,,"43,,56C,",Box,1,1,1,,\n');
  assert.deepEqual(r.ready.map(x => x.item.itemNo), ["43, 56C, 23BND", "12, 7A", "007", "43, 56C"], "one item per row, its codes tidied, leading zeros kept");
  assert.deepEqual(r.ready.map(x => x.warn.length), [0, 0, 0, 1], "spaces around commas are no change; an empty code is, and is said");
  assert.match(r.ready[3].warn[0], /comma with no code beside it: imported as "43, 56C"/);
  assert.deepEqual([itemCodes(" 43, 56C ,23BND "), tidyItemNo(",, "), itemCodes(undefined)], [["43", "56C", "23BND"], "", []]);
  // Up to MAX_ITEM_NO characters (room for several codes), the same number as firestore.rules; over it, the row is refused.
  const long = Array.from({ length: 20 }, (_, i) => "C" + i).join(",");
  assert.equal(readItems(HEAD + `T,J,,"${long}",Box,1,1,1,,\n`).ready[0].item.itemNo, itemCodes(long).join(", "));
  assert.match(readItems(HEAD + `T,J,,${"x".repeat(MAX_ITEM_NO + 1)},Box,1,1,1,,\n`).refused[0].why, new RegExp(`Item # is over ${MAX_ITEM_NO} characters`));
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, new RegExp(`str\\(d\\.itemNo, 0, ${MAX_ITEM_NO}\\)`));
  // Skipping: the same codes written with other spacing are the same item.
  assert.equal(sameKey({ customer: "A", job: "B", itemNo: "43,56C" }), sameKey({ customer: "A", job: "B", itemNo: "43, 56C" }));
});

test("import (SU:1): columns found by heading in any order; the Excel export's own file comes back in; other columns listed", () => {
  const r = readItems("Label,Height (in),TYPE,Weight (lbs),Width (in),Length (in),job,customer,Aisle\nI-7KQ2,50,Un-palletized,,48,40,Ridgeview Elementary,Test Builders,B\n");
  assert.deepEqual(r.ready[0].item, { customer: "Test Builders", job: "Ridgeview Elementary", po: "", note: "", type: "unpal", l: 40, w: 48, h: 50 });
  assert.deepEqual(r.ignored, ["Label", "Aisle"]);
  // A quantity other than 1 is pointed out, the row still one item.
  const q = readItems("Length,Width,Height,Qty\n1,1,1,3\n1,1,1,1\n1,1,1,\n1,1,1,\"1,200 pcs\"\n1,1,1,0\n");
  assert.deepEqual(q.ready.map(x => x.qty && x.qty.says), ["3", null, null, "1,200 pcs", "0"]);
});

test("import (SU:1): a file that can't be read at all says why", () => {
  assert.match(readItems("").err, /empty/);
  assert.match(readItems("a,b\n1,2\n").err, /column headings/);
  assert.match(readItems("Customer,Job\nT,J\n").err, /^No Length, Width and Height columns/, "sizes are the only columns needed");
  assert.match(readItems("Customer,Job,Type,Length,Width\n").err, /^No Height column/);
  assert.match(readItems("Customer,Job,Type\n").err, /^No Length, Width and Height columns/);
  assert.match(readItems(HEAD).err, /empty/);
  assert.match(readItems(HEAD + "T,J,,,Box,1,1,1,,\n".repeat(MAX_ROWS + 1)).err, /at most 1,000/);
  assert.equal(readItems(HEAD + "T,J,,,Box,1,1,1,,\n".repeat(MAX_ROWS)).ready.length, MAX_ROWS);
});

test("import (SU:1): rows like items already on the map are skipped, one for one, so a file imported twice doesn't double up", () => {
  const onMap = [{ customer: "Test Builders", job: "Ridgeview Elementary", po: "None", type: "box" }];
  const r = readItems(HEAD + "test builders,Ridgeview  Elementary,,,Box,1,1,1,,\nTest Builders,Ridgeview Elementary,,,Box,1,1,1,,\nTest Builders,Ridgeview Elementary,PO-2,,Box,1,1,1,,\n", onMap);
  assert.deepEqual(r.skipped.map(x => x.line), [2], "case, spacing and an older PO of 'None' don't matter; only as many as are on the map");
  assert.deepEqual(r.ready.map(x => x.line), [3, 4]);
  assert.notEqual(sameKey({ customer: "A", job: "B", itemNo: "1" }), sameKey({ customer: "A", job: "B", itemNo: "2" }));
});

test("import (SU:1): the template reads back as two good rows of made-up names", () => {
  const r = readItems(templateCsv());
  assert.ok(r.hasWhere && r.ready.every(x => x.where === ""), "the template has a Where column, empty: imported as downloaded, nothing lands on a real rack (IW)");
  assert.equal(r.ready.length, 2);
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.ignored, []);
  assert.ok(r.ready.every(x => x.item.customer === "Test Builders"));
});

test("import Where (IW): the Where column is read as typed, never on the item, and never refuses a row", () => {
  const r = readItems(HEAD.replace("Notes", "Notes,Location") + "T,J,,,Box,1,1,1,,, b2-3 \nT,J,,,Box,1,1,1,,,back corner\nT,J,,,Box,1,1,1,,,\n");
  assert.deepEqual(r.ready.map(x => x.where), ["b2-3", "back corner", ""]);
  assert.ok(r.hasWhere && r.ready.every(x => !("where" in x.item)), "Where stays beside the item, so it's never saved on it");
  assert.equal(readItems(HEAD + "T,J,,,Box,1,1,1,,\n").hasWhere, false, "a file with no Where column imports as before");
  // The Excel export's own file: its Where is read now; Aisle, Level and Section still aren't.
  const x = readItems("Customer,Job,Type,Length (in),Width (in),Height (in),Aisle,Level,Section,Where\nT,J,Box,1,1,1,B,Top,3,\"Aisle B, Top level, section 3\"\n");
  assert.equal(x.ready[0].where, "Aisle B, Top level, section 3");
  assert.deepEqual(x.ignored, ["Aisle", "Level", "Section"]);
});

test("import Where (IW): readWhere reads label codes and the export's Where, case and spaces ignored", () => {
  assert.equal(readWhere("  "), null, "empty: no Where");
  assert.deepEqual(readWhere("B2-3"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "typed as on a label");
  assert.deepEqual(readWhere("l-b2-03"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "the code in a rack label's QR code");
  assert.deepEqual(readWhere("J2-1"), { kind: "loc", letter: "J", lvl: 2, sec: 1 }, "a shelf label");
  assert.deepEqual(readWhere("F-A"), { kind: "floor", letter: "A" });
  assert.deepEqual(readWhere("Floor c, stacked"), { kind: "floor", letter: "C" }, "stacked isn't read: it lands on the floor");
  assert.deepEqual(readWhere("F-OTHER"), { kind: "other", note: "" }, "the label has no note of where");
  assert.deepEqual(readWhere("On the floor – other: By Dock 2"), { kind: "other", note: "By Dock 2" }, "the note keeps its capitals");
  assert.deepEqual(readWhere("on the floor - other: no note"), { kind: "other", note: "" }, "the export's 'no note' is none");
  assert.deepEqual(readWhere("Aisle B, Top level, section 3"), { kind: "aisle", letter: "B", level: "top", sec: 3 });
  assert.deepEqual(readWhere("aisle b,level 2,section 12"), { kind: "aisle", letter: "B", level: "level 2", sec: 12 }, "an added rack's levels");
  assert.deepEqual(readWhere("Shelf 1, level 2"), { kind: "shelf", name: "shelf 1", level: "level 2" });
  assert.deepEqual(readWhere("Aisle D · level 3 · bay 2 (near the back wall)"), { kind: "aisle", letter: "D", level: "level 3", sec: 2 }, "as the screen writes it (UX 5)");
  assert.deepEqual(readWhere("Shelf 1 · level 2 · unit 1"), { kind: "shelf", name: "shelf 1", level: "level 2" }, "a shelf as the screen writes it");
  assert.deepEqual(readWhere("On the floor – other: Bay 3 · by the door"), { kind: "other", note: "Bay 3 · by the door" }, "a note's dots stay");
  assert.deepEqual(readWhere("Aisle B, Top level, past the end of the rack"), { kind: "past" });
  assert.deepEqual(readWhere("Needs a spot"), { kind: "needs" });
  assert.deepEqual(readWhere("No longer on the map"), { kind: "gone" }, "the export's Where for an item on a deleted rack or shelf");
  assert.deepEqual(readWhere("B2\u20133"), { kind: "loc", letter: "B", lvl: 2, sec: 3 }, "an en dash (Excel's autocorrect) is a hyphen");
  for (const bad of ["back corner", "I-7KQ2", "D-1", "B2-3x", "Aisle B"]) assert.deepEqual(readWhere(bad), { kind: "bad" }, bad);
  assert.deepEqual(readWhere("Q2-3"), { kind: "loc", letter: "Q", lvl: 2, sec: 3 }, "any letter, so the screen can say there's no aisle Q");
});

test("import (SU:1): a file saved by Excel as plain CSV on Windows (Windows-1252) keeps its accents; UTF-8 stays UTF-8", () => {
  assert.equal(decodeCsv(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9])), "José", "é as one Windows-1252 byte");
  assert.equal(decodeCsv(new TextEncoder().encode("\ufeffJosé, Peña")), "José, Peña", "the byte-order mark is dropped");
});

// ---------- Import from an Excel file (II, src/xlsxread.js) ----------
// A zip compressed as Excel writes it (deflate), with the sizes only in the list at the end, as some programs do.
function deflatedZip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, txt] of Object.entries(files)) {
    const n = Buffer.from(name), data = Buffer.from(txt), z = deflateRawSync(data),
      local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(zcrc(data), 16);
    entry.writeUInt32LE(z.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(off, 42);
    parts.push(local, n, z); central.push(entry, n);
    off += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

test("import from Excel (II): the app's own .xlsx imports from its first sheet, text kept as typed, numbers as numbers", async () => {
  const file = toXlsx([
    { name: "Stock", rows: [["Customer", "Job", "Part #", "Length (ft)", "Width", "Height", "Notes"], [], ["Test Builders", "Ridgeview Elementary", "00123", 20, 48.5, 0.1 + 0.2, 'Say "hi", twice']] },
    { name: "Other", rows: [["not read"]] },
  ]);
  const csv = await xlsxToCsv(file);
  assert.equal(csv.split("\r\n")[2], 'Test Builders,Ridgeview Elementary,00123,20,48.5,0.3,"Say ""hi"", twice"', "row 3 is line 3; 0.1 + 0.2 reads 0.3");
  const r = readItems(csv);
  assert.deepEqual(r.ready.map(x => [x.line, x.item.itemNo, x.item.l, x.item.w, x.item.h]), [[3, "00123", 240, 49, 1]]);
});

test("import from Excel (II): a file as Excel writes it: compressed, shared and rich text, dates, formulas; a broken one says so", async () => {
  const files = {
    "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Items" sheetId="1" r:id="rId9"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId9" Target="/xl/worksheets/sheet7.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<sst><si><t>Job</t></si><si><r><t>Ridge</t></r><r><rPr><b/></rPr><t xml:space="preserve">view &amp; Co</t></r><rPh><t>X</t></rPh></si></sst>',
    "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d-mmm-yy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet7.xml": '<x:worksheet xmlns:x="x"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>Day</x:t></x:is></x:c></x:row>' +
      '<x:row r="2"><x:c r="A2" t="s"><x:v>1</x:v></x:c><x:c t="b"><x:v>1</x:v></x:c><x:c s="1"><x:v>46372</x:v></x:c><x:c s="2"><x:v>46372.5</x:v></x:c><x:c t="e"><x:v>#N/A</x:v></x:c><x:c t="str" s="3"><x:f>A1&amp;1</x:f><x:v>Job1</x:v></x:c><x:c s="3"><x:v>1200</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  };
  assert.deepEqual(await readXlsxRows(deflatedZip(files)), [["Job", "", "Day"], ["Ridgeview & Co", "TRUE", "2026-12-16", "2026-12-16 12:00", "", "Job1", "1200"]]);
  await assert.rejects(readXlsxRows(new TextEncoder().encode("Customer,Job\n")), /couldn't be read. Save it again/);
});

test("import (QA 4): a customer spelled almost like another is asked about once, for every row with that name", () => {
  const file = HEAD + ["Habor Glass Co", "habor  glass co", "Habor Glass Co", "Harbor Glass Co", "Maple Works", "Mapel Works", "Maple Works", "Unit 12"].map((c, i) => `${c},J${i},,,Box,1,1,1,,`).join("\n");
  const known = ["Harbor Glass Co", "Unit 13"];
  const r = readItems(file, [], [], known);
  assert.deepEqual(r.ask, [
    { typed: "Habor Glass Co", name: "Harbor Glass Co", rows: 3 },
    { typed: "Mapel Works", name: "Maple Works", rows: 1, also: true },
  ]);
  assert.deepEqual(r.ready.slice(0, 3).map(x => x.item.customer), ["Habor Glass Co", "habor glass co", "Habor Glass Co"], "unanswered stays as typed");
  const yes = readItems(file, [], [], known, new Map([["habor glass co", "Harbor Glass Co"], ["mapel works", ""]]));
  assert.deepEqual(yes.ask, [], "an answered name isn't asked again");
  assert.deepEqual(yes.ready.slice(0, 3).map(x => x.item.customer), ["Harbor Glass Co", "Harbor Glass Co", "Harbor Glass Co"]);
  assert.match(yes.ready[0].warn.join(), /customer "Habor Glass Co" changed to "Harbor Glass Co"/);
  assert.equal(yes.ready[5].item.customer, "Mapel Works", "No keeps it");
});

test("import (QA 4): a renamed row that is already on the map is skipped, and says what was changed", () => {
  const onMap = [{ customer: "Harbor Glass Co", job: "J", po: "", l: 1, w: 1, h: 1 }];
  const r = readItems(HEAD + "Habor Glass Co,J,,,Box,1,1,1,,", onMap, [], ["Harbor Glass Co"], new Map([["habor glass co", "Harbor Glass Co"]]));
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].warn.join(), /changed to "Harbor Glass Co"/);
});

test("import (QA 4): an empty file, or headings with no rows, says it is empty", () => {
  for (const t of ["", "\r\n,,\r\n", HEAD]) assert.equal(readItems(t).err, "This file is empty.", JSON.stringify(t));
});
