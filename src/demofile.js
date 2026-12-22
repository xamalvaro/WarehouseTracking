// The demo's sample file (ADR 0026): a few made-up items a buyer imports at the end of the tour (DEMO_STOPS in
// src/tour.js), or with Use a sample file on Settings › Import items. Loaded only on a demo copy (COPY.demo in
// src/app.js), and read by Import items as any file is. Small on purpose (Alvaro, 2026-12-22: too much is
// overwhelming): the demo's own sample (src/demo.js) already fills the racks.
// Pure (no page): unit-tested. Everything here is made up (standard 2).
export const SAMPLE_FILE = "sample-items.csv";
// A customer the demo's own sample doesn't have, so searching the name finds only imported items.
export const SAMPLE_CUSTOMER = "Blue Heron Interiors";

const HEAD = "Customer,Job,PO,Item #,Type,Length (in),Width (in),Height (in),Weight (lbs),Notes,Where";
// Job, item #, type, size, weight, notes, and the level it goes on (0: no Where, so it goes to Needs a spot).
const ROWS = [
  ["Cypress Point Library", "101", "Pallet", 48, 40, 50, 820, "Reading tables", 1],
  ["Cypress Point Library", "102", "Pallet", 48, 40, 44, 640, "Shelving", 1],
  ["Cypress Point Library", "103", "Crate", 44, 36, 38, 410, "Glass panels, keep upright", 2],
  ["Harbor View Hotel", "201", "Un-palletized", 36, 32, 30, 180, "Lobby chairs", 3],
  ["Harbor View Hotel", "202", "Box", 24, 18, 16, 45, "Door handles", 0],
  ["Harbor View Hotel", "203", "Crate", 44, 36, 40, 520, "Mirrors", 0],
];
export const SAMPLE_COUNT = ROWS.length;
// Where the placed ones go: a bay near the far end of an aisle, which the demo's own sample leaves free.
const AISLES = "ABCDE",
  FIRST_BAY = 11,
  LAST_BAY = 14;

// The file's text. Every visitor shares one warehouse, so each time it gets its own PO (the import skips an item with
// the same customer, job, PO and item #) and its own bays. rnd: Math.random, or the test's.
export function sampleCsv(rnd = Math.random) {
  const pick = (a, b) => a + Math.floor(rnd() * (b - a + 1)),
    po = "PO-" + pick(10000, 99999),
    row = ([job, no, type, l, w, h, lbs, note, level]) => {
      const where = level ? `${AISLES[pick(0, AISLES.length - 1)]}${level}-${pick(FIRST_BAY, LAST_BAY)}` : "";
      return [SAMPLE_CUSTOMER, job, po, no, type, l, w, h, lbs, `"${note}"`, where].join(",");
    };
  return [HEAD, ...ROWS.map(row)].join("\r\n") + "\r\n";
}
