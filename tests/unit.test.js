// Quick checks that need no emulator: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { cell, toCsv } from "../src/csv.js";
import { pickExpired } from "../src/retention.js";

test("csv: plain text, commas, quotes and line breaks", () => {
  assert.equal(cell("Job 1"), "Job 1");
  assert.equal(cell("Reno, NV"), '"Reno, NV"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell("line1\nline2"), '"line1\nline2"');
  assert.equal(cell(null), "");
  assert.equal(cell(undefined), "");
  assert.equal(cell(0), "0");
});
test("csv: text that Excel would run as a formula is neutralized", () => {
  for (const bad of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "=HYPERLINK(\"http://x\")"]) {
    assert.ok(cell(bad).replace(/^"/, "").startsWith("'"), bad);
  }
  assert.equal(cell("2026-10-20"), "2026-10-20");
});
test("csv: header, rows, byte-order mark and Windows line endings", () => {
  const out = toCsv(["Job", "PO"], [["A", "1"], ["B,2", ""]]);
  assert.equal(out, "﻿Job,PO\r\nA,1\r\n\"B,2\",\r\n");
});
test("retention: picks only shipped boxes older than 60 days", () => {
  const now = Date.parse("2026-10-20T12:00:00Z"), d = n => new Date(now - n * 86400000).toISOString();
  const bs = [{ id: 1, status: "shipped", shippedAt: d(61) }, { id: 2, status: "shipped", shippedAt: d(59) }, { id: 3, status: "stored", shippedAt: d(90) },
    { id: 4, status: "shipped", shippedAt: "" }, { id: 5, status: "shipped" }, { id: 6, status: "shipped", shippedAt: "garbage" }, null];
  assert.deepEqual(pickExpired(bs, now).map(b => b.id), [1]);
});
