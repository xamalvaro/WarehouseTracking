// Quick checks of the browser checks themselves, so they keep testing what they say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appSource, e2eSource } from "../app-source.mjs";
import { readFileSync } from "node:fs";
import { SABOTAGE, sabotaged, proveReport } from "../sabotage.mjs";

// ---- Retro 2026-12-09 (BA:4c): checks that keep checks honest ----
// Standard 22: a box the app gives the cursor while someone is scanning refuses a label's code (a scanner gun types into
// whatever has the cursor and presses Enter). Every box the app puts the cursor in is listed here: a scanning one names
// its browser check, which uses refusesLabel; null means it isn't opened while scanning. A new one fails this test
// until it's listed.
const CURSOR_BOXES = {
  '[name="floorNote"]': "…a label scanned into the note box isn't taken as the note (standard 22)", // after F-OTHER; a count; a pop-up
  '[name="len"]': null, // the rack form (admins, Edit rack)
  '[name="lvfor"]': null, // the rack form's Levels for (admins, Edit rack, 4A)
  '[name="n0"]': null, // the rack form's first level name, after Give Bay 3 its own levels (admins, 4A)
  "#side input": null, // Add item here
  "#detForm input": null, // Edit details
  '[name="hold"]': "hold: a label scanned into the reason box is refused", // Put on hold's reason (admins, 6A)
  // Edit floor plan (src/editor.js; admins, never while scanning):
  '[name="edFill"]': null, // tenant area or zone
  '[name="edMeasured"]': null, // measured or sketch floor plan (BA:5a)
  "#edNew": null, // Add's size boxes in a measured plan (BA:5a)
  "#edLen": null, // a shape's real size (BA:5a)
  "#edRack": null, // Add › Rack: length and levels (SU:3a)
  // A saved truck plan's name (TP:6): refuses a label too, checked in tests/truck.mjs. Its cursor is set in panels.js.
  "#tkNameIn": null,
  "#ppEmail": null, // People's email box (SU:5a; admins, on Settings)
  "[data-tkname]": null, // What you track's field names (wave 5; admins, setup screen and Settings)
};
test("every box the app puts the cursor in is listed; one opened while scanning has a check that it refuses a label", () => {
  // The editor gives boxes the cursor too (BA:5a): it is read too.
  const app = appSource() + "\n" + readFileSync(new URL("../../src/editor.js", import.meta.url), "utf8");
  const e2e = e2eSource();
  const sels = [...app.matchAll(/(?:\$\(|querySelector\()\s*([`'"])(.*?)\1\s*\)\??\.focus\(/g)].map(m => m[2]).filter(s => /input|\[name=|^#ed|\[data-tkname/.test(s)); // #ed…: the editor's boxes
  assert.ok(sels.length >= 8, "found the focus calls");
  for (const s of sels) {
    const k = Object.keys(CURSOR_BOXES).find(k => s.includes(k));
    assert.ok(k, `a box gets the cursor but isn't in CURSOR_BOXES: ${s}`);
    if (CURSOR_BOXES[k]) assert.ok(e2e.includes(CURSOR_BOXES[k]), `no browser check "${CURSOR_BOXES[k]}"`);
  }
  assert.ok(/const refusesLabel = /.test(e2e) && (e2e.match(/await refusesLabel\(/g) || []).length >= 3, "the note box is checked in the scan sheet, a count and the pop-up");
});
// Standard 10: every 44 px browser check measures through tapSizes (after animations end), never on its own.
test("44 px browser checks all go through tapSizes", () => {
  const e2e = e2eSource().split("\n");
  const own = e2e.filter(l => /(>=|>)\s*4[34](\.5)?\b/.test(l) && !/^const (tall44|big44) = /.test(l));
  assert.deepEqual(own, [], "a 44 px check measuring on its own: use tapSizes with tall44 or big44");
});

// Retro 2026-12-10 (P6): an "item in view" check measured a hidden screen and passed (a hidden item measures 0 × 0 inside
// a 0 × 0 scroller). Every check that measures where an item on a rack side is on screen goes through itemInView.
test("browser checks of an item in view all go through itemInView", () => {
  const e2e = e2eSource().split("\n");
  const own = e2e.filter(l => /#scroller \.it\[data-id=/.test(l) && /getBoundingClientRect/.test(l));
  assert.deepEqual(own.map(l => l.trim().slice(0, 100)), [], "an item measured on screen on its own: use itemInView");
  assert.ok(e2e.some(l => /^const itemInView = /.test(l)), "the itemInView helper is there");
});

// Retro 2026-12-10 (BA:5b): a tap on the search box that already had the cursor opened nothing, twice. Every browser
// check opens the search list through openList; and words under shading are found through wordsUnderShading (standard 21).
test("browser checks open the search list through openList, and look for words under shading through wordsUnderShading", () => {
  const e2e = e2eSource().split("\n");
  const own = e2e.filter(l => /\.click\(\s*["'`]#q["'`]/.test(l) && !/^const openList = /.test(l));
  assert.deepEqual(own.map(l => l.trim().slice(0, 100)), [], "a tap on the search box on its own: use openList");
  assert.ok(e2e.some(l => /^const openList = /.test(l)) && e2e.some(l => /^const wordsUnderShading = /.test(l)), "the helpers are there");
  // Every plan word compared with shading drawn after it: only inside wordsUnderShading.
  assert.equal(e2e.filter(l => /querySelectorAll\("#planwrap text"\)/.test(l) && /compareDocumentPosition|\.p-free|\.p-gap/.test(e2e.slice(e2e.indexOf(l) - 3, e2e.indexOf(l) + 3).join(" "))).length, 1, "words under shading measured on their own: use wordsUnderShading");
});

// ---------- The sabotage list for npm run test:prove (standard 14) ----------
test("every sabotage's line is in its file exactly once, and every check it names exists in the browser test", () => {
  const read = f => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
  assert.doesNotThrow(() => sabotaged(read));
  const suites = { e2e: e2eSource(), copy: read("tests/new-copy.mjs") },
    files = { e2e: "tests/e2e/", copy: "tests/new-copy.mjs" };
  for (const s of SABOTAGE) {
    assert.ok(s.fails.length, s.name);
    const k = s.suite || "e2e";
    assert.ok(suites[k], `"${s.name}": no suite "${k}"`);
    for (const n of s.fails) assert.ok(suites[k].includes(`ok(${JSON.stringify(n)}`), `"${n}" (${s.name}) isn't a check in ${files[k]}`);
  }
  assert.throws(() => sabotaged(() => ""), /is in src\/\S+ 0 times, not once/);
});

// ---- retro 2026-12-11 (BA:6c) ----
test("test:prove: a named check the browser test never printed is 'never ran', not 'still passing'", () => {
  const sab = [{ name: "x", fails: ["a", "b", "c"] }, { name: "y", fails: ["d"] }];
  const out = ["ok   a", "FAIL b  -> why", "FAIL d  -> why", "page.evaluate: TypeError: boom"].join("\n");
  assert.deepEqual(proveReport(out, sab), [
    { name: "x", caught: false, passing: ["a"], neverRan: ["c"] },
    { name: "y", caught: true, passing: [], neverRan: [] },
  ]);
});
test("browser checks pick Space card tables by their own class, never 'every table but…' (a new table broke three)", () => {
  const e2e = e2eSource();
  assert.ok(!/\.sptbl:not\(/.test(e2e), "tests/e2e/ picks Space card tables with .sptbl:not(…): name the tables it means (.sptenant, .spnotuse…)");
});
