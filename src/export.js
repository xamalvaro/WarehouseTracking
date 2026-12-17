// Export to Excel (BA:2b): the two sheets of the file, Items and Space; Download everything adds Shipped, Shipping
// record, History and People. Loaded only when Export to Excel or Download everything is pressed (src/app.js), and kept by the service worker like every built file, so it works offline.
// No page and no Firebase here, so it is unit-tested (tests/unit.test.js opens the file and checks it cell by cell).
import { toXlsx } from "./xlsx.js";
import { MEASURE_WORDS } from "./space.js";

// One column per item field: heading, the field in the row app.js hands over, width, and how it's written.
// Text stays text exactly as typed (a PO of "00123" keeps its zeros); sizes and the section are numbers; the two
// times are real Excel dates.
// After Job come the fields the company tracks (What you track, fieldBoxes in src/fields.js): PO, Item # and its own
// fields that are on, each as text; until a choice is saved, PO and Item #.
const START_BOXES = [
  { key: "po", name: "PO" },
  { key: "itemNo", name: "Item #" },
];
const FIRST_COLUMNS = [
  ["Customer", "customer", 22],
  ["Job", "job", 26],
];
const ITEM_COLUMNS = [
  ["Label", "label", 10],
  ["Type", "type", 15],
  ["Size", "size", 10],
  ["Length (in)", "l", 11, "num"],
  ["Width (in)", "w", 11, "num"],
  ["Height (in)", "h", 11, "num"],
  ["Weight (lbs)", "weight", 12, "num"],
  ["Aisle", "aisle", 7],
  ["Level", "level", 9],
  ["Section", "section", 9, "num"],
  ["Where", "where", 30],
  ["Needs attention", "attention", 15],
  // Damaged on arrival (7A): what was damaged, empty when not.
  ["Damaged on arrival", "damaged", 24],
  ["Notes", "notes", 40],
  ["Last moved by", "by", 18],
  ["Last moved", "movedAt", 17, "datetime"],
  ["Added", "addedAt", 12, "date"],
  // On the floor – other with a pin (FP:2): Yes.
  ["On the map", "onMap", 11],
  // Hold (6A): why it can't ship, empty when it can. Last, so every column before it stays where it was.
  ["On hold", "hold", 18],
];
const bold = v => ({ v, b: true });
// "Rack 1", "Rack 1 and Rack 2", "Rack 1, Rack 2 and Rack 3": as the Space card says it.
const listWords = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// name: "Items", or "Shipped" for Download everything's shipped items, which adds the Shipped and Dock columns.
// boxes: the tracked fields' columns, [{ key, name }].
export function itemsSheet(items, name = "Items", boxes = START_BOXES) {
  const cell = (it, [, key, , how]) => {
    const v = it[key];
    if (how === "num") return Number.isFinite(v) ? v : null;
    if (how) return Number.isFinite(v) ? { v, f: how } : null;
    return v == null ? "" : String(v);
  };
  const cols = [
    ...FIRST_COLUMNS,
    ...boxes.map(b => [b.name, b.key, b.key === "itemNo" ? 12 : 14]),
    // A shipped item is never on hold (6A): the Shipped sheet leaves that column out.
    ...ITEM_COLUMNS.filter(c => name !== "Shipped" || c[1] !== "hold"),
    ...(name === "Shipped" ? SHIPPED_COLUMNS : []),
  ];
  return {
    name,
    freeze: true,
    widths: cols.map(c => c[2]),
    rows: [cols.map(c => bold(c[0])), ...items.map(it => cols.map(c => cell(it, c)))],
  };
}
const SHIPPED_COLUMNS = [
  ["Shipped", "shippedAt", 17, "datetime"],
  ["Dock", "dock", 8],
];

// Download everything: every item's history, one row per entry, oldest first within an item. rows: { label, customer,
// job, t (ms), by, what, from, to }, as src/app.js words them (the same words as the item's History).
const HISTORY_COLUMNS = [
  ["Label", "label", 10],
  ["Customer", "customer", 22],
  ["Job", "job", 26],
  ["When", "t", 17, "datetime"],
  ["By", "by", 18],
  ["What", "what", 30],
  ["From", "from", 30],
  ["To", "to", 30],
];
export function historySheet(rows) {
  return {
    name: "History",
    freeze: true,
    widths: HISTORY_COLUMNS.map(c => c[2]),
    rows: [
      HISTORY_COLUMNS.map(c => bold(c[0])),
      ...rows.map(r =>
        HISTORY_COLUMNS.map(([, key, , how]) =>
          how ? (Number.isFinite(r[key]) ? { v: r[key], f: how } : null) : r[key] == null ? "" : String(r[key]),
        ),
      ),
    ],
  };
}

// Download everything: the shipping record (5B, ADR 0023), one row per item shipped, newest first, kept 2 years (the
// Shipped sheet has only the last 60 days, from the items). rows: { at (ms), dock, by, customer, job, the tracked
// fields by key, label, type (its name), l, w, h, weight, from }, as src/app.js hands them over.
const SHIPMENT_COLUMNS = [
  ["Shipped", "at", 17, "datetime"],
  ["Dock", "dock", 8, "num"],
  ["Shipped by", "by", 18],
];
const SHIPMENT_ITEM_COLUMNS = [
  ["Label", "label", 10],
  ["Type", "type", 15],
  ["Length (in)", "l", 11, "num"],
  ["Width (in)", "w", 11, "num"],
  ["Height (in)", "h", 11, "num"],
  ["Weight (lbs)", "weight", 12, "num"],
  ["Left from", "from", 30],
];
export function shipmentsSheet(rows, boxes = START_BOXES) {
  const cols = [
    ...SHIPMENT_COLUMNS,
    ...FIRST_COLUMNS,
    ...boxes.map(b => [b.name, b.key, b.key === "itemNo" ? 12 : 14]),
    ...SHIPMENT_ITEM_COLUMNS,
  ];
  const cell = (r, [, key, , how]) => {
    const v = r[key];
    if (how === "num") return Number.isFinite(v) ? v : null;
    if (how) return Number.isFinite(v) ? { v, f: how } : null;
    return v == null ? "" : String(v);
  };
  return {
    name: "Shipping record",
    freeze: true,
    widths: cols.map(c => c[2]),
    rows: [cols.map(c => bold(c[0])), ...rows.map(r => cols.map(c => cell(r, c)))],
  };
}

// Download everything: who is on the list. people: [{ email, admin }].
export function peopleSheet(people) {
  return {
    name: "People",
    freeze: true,
    widths: [34, 10],
    rows: [["Email", "Role"].map(bold), ...people.map(p => [p.email, p.admin ? "Admin" : "Worker"])],
  };
}

// Every row of the Space card, rack levels too, from shownSpace (src/space.js): the same numbers as on the card.
// Each table has a bold heading row; a blank row comes between tables.
export function spaceSheet(S) {
  const rows = [],
    sq = v => ({ v, f: "int" }),
    pc = v => ({ v, f: "pct" }),
    gap = () => rows.push([]);
  // A sketch floor plan (SU:3b): no square feet of the building, tenant areas or floor space, as on the card.
  if (S.sketch) rows.push([MEASURE_WORDS]);
  else if (!S.building)
    rows.push([
      "Square feet of the building show here once its real length and width are entered. An admin enters them in Edit floor plan: select the warehouse walls.",
    ]);
  else {
    rows.push(["Building", "Length (ft)", "Width (ft)", "Sq ft"].map(bold), [
      "Real size",
      S.building.lengthFt,
      S.building.widthFt,
      sq(S.building.sqft),
    ]);
    gap();
    rows.push(["The building", "Sq ft", "Of building"].map(bold));
    S.split.forEach(r =>
      rows.push(
        r.sqft === null
          ? [r.name, r.name === "Floor space" && S.notMeasured.length ? "Needs every size" : "Needs every rack's depth"]
          : [r.name, sq(r.sqft), pc(r.of)],
      ),
    );
    rows.push(["Floor space used", sq(S.floorUsed.sqft), pc(S.floorUsed.of)]);
    rows.push([
      "Floor space is walkways, stage zones, floor storage and open floor. Used is taken by loads in floor storage and on the floor – other.",
    ]);
    if (S.over)
      rows.push([
        "The rest adds up to more than the building, so the drawing or a rack's size is off: check the floor plan's areas and shelves.",
      ]);
    // Measured floor plan (BA:5a): as on the card.
    if (S.notMeasured.length) rows.push([`Not measured yet: ${listWords(S.notMeasured)}.`]);
    if (S.toCheck.length) rows.push([`Sizes worked out from the drawing, not checked yet: ${listWords(S.toCheck)}.`]);
    if (!S.measured) rows.push(["Sketch floor plan: square feet are about right, worked out from the drawing."]);
  }
  gap();
  // Rack space: a row per rack (bold), then its levels top first, as on the card when a rack is opened.
  const nums = (n, b) => [n.total, n.used, n.free].map(v => ({ v, f: "int", b })).concat({ v: n.usedOf, f: "pct", b });
  rows.push(["Rack space", "Level", "Sq ft", "Used", "Free", "Used %"].map(bold));
  S.racks.forEach(r => {
    if (r.missing) return rows.push([r.name, "", "Depth not entered"]);
    rows.push([bold(r.name), bold("All levels"), ...nums(r, true)]);
    r.levels
      .slice()
      .reverse()
      .forEach(l => rows.push([r.name, l.name, ...nums(l)]));
  });
  if (S.rackTotal) rows.push([bold("Total"), "", ...nums(S.rackTotal, true)]);
  if (S.levels.length) {
    gap();
    rows.push(["Level, all racks", "Used %"].map(bold));
    S.levels
      .slice()
      .reverse()
      .forEach(l => rows.push([l.name, pc(l.usedOf)]));
  }
  if (S.missing.length) rows.push([`No depth yet for ${listWords(S.missing)}: left out of the totals.`]);
  // Shelf space (BA:6c): as rack space, a row per shelf (bold) then its levels top first; levels still a guess say so.
  if (S.shelves && S.shelves.length) {
    gap();
    rows.push(["Shelf space", "Level", "Sq ft", "Used", "Free", "Used %"].map(bold));
    S.shelves.forEach(r => {
      if (r.missing) return rows.push([r.name, "", "Depth not entered"]);
      rows.push([bold(r.name), bold(r.guess ? "All levels (levels: check this)" : "All levels"), ...nums(r, true)]);
      r.levels
        .slice()
        .reverse()
        .forEach(l => rows.push([r.name, l.name, ...nums(l)]));
    });
    if (S.shelfTotal) rows.push([bold("Total"), "", ...nums(S.shelfTotal, true)]);
    rows.push(["Shelf space is the shelf area on every level of a shelf: its length × depth × levels."]);
    const noDepth = S.shelves.filter(r => r.missing).map(r => r.name);
    if (noDepth.length) rows.push([`No depth yet for ${listWords(noDepth)}: left out of the totals.`]);
  }
  // Floor storage (BA:4b): as on the card. Square feet and free need the building's size; used doesn't.
  if ((S.storage.length || S.other) && !S.sketch) {
    gap();
    rows.push(["Floor storage", "Name", "Sq ft", "Used", "Free", "Used %"].map(bold));
    S.storage.forEach(f =>
      rows.push(
        f.sqft === null
          ? [`Floor ${f.code}`, f.name, "Not known", sq(f.used)]
          : [`Floor ${f.code}`, f.name, sq(f.sqft), sq(f.used), sq(f.free), pc(f.usedOf)],
      ),
    );
    // On the floor – other (BA:4c): no size of its own, so used only.
    if (S.other) rows.push(["On the floor – other", "", "", sq(S.other.used)]);
    rows.push(["Used is the length × width of every load in it; a load stacked on another takes none."]);
  }
  if (S.building)
    for (const [title, t] of [
      ["Tenant space", S.tenant],
      ["Not usable", S.notUsable],
    ]) {
      gap();
      rows.push([title, "Sq ft", "Of building"].map(bold));
      if (!t.rows.length) rows.push(["None on the floor plan."]);
      else {
        t.rows.forEach(r => rows.push([r.name, sq(r.sqft), pc(r.of)]));
        rows.push([bold("Total"), { v: t.total, f: "int", b: true }, { v: t.of, f: "pct", b: true }]);
      }
    }
  gap();
  rows.push([
    (S.measured
      ? "From the real sizes typed in Edit floor plan: every area and shelf counts its whole size. "
      : S.sketch
        ? ""
        : "Worked out from the floor plan drawing, so only as close as the drawing is. Where areas overlap, the space is counted once. ") +
      "Rack space is the shelf area on every level; used is the length items take along a level times the rack's depth.",
  ]);
  return { name: "Space", widths: [24, 14, 14, 12, 12, 10], rows };
}

// The Storage report (SR), for billing: a row per customer, then a row per item, from storageReport (src/storage.js)
// in its order. R: storageReport's result; each item's `label`, `type` and `job` worded by app.js ({ ...row, label,
// type, job }). Square feet to 2 decimals (as typed into a bill); an unknown weight or day in is an empty cell.
export function storageSheet(R) {
  const n = v => (v === null || v === undefined ? null : v),
    sq = v => Math.round(v * 100) / 100,
    rows = [
      ["Customer", "Items", "Sq ft", "Lbs", "Weight not entered", "Longest stored (days)"].map(bold),
      ...R.customers.map(c => [c.name, c.count, sq(c.sqft), c.lbs, c.noWeight, n(c.longest)]),
      [
        bold("Total"),
        { v: R.count, b: true },
        { v: sq(R.sqft), b: true },
        { v: R.lbs, b: true },
        { v: R.noWeight, b: true },
        null,
      ],
      [],
      ["Customer", "Job", "Label", "Type", "Length (in)", "Width (in)", "Sq ft", "Lbs", "Came in", "Days stored"].map(
        bold,
      ),
    ];
  for (const c of R.customers)
    for (const r of c.items)
      rows.push([
        c.name,
        r.job,
        r.label,
        r.type,
        n(r.it.l),
        n(r.it.w),
        sq(r.sqft),
        n(r.lbs),
        r.since ? { v: r.since, f: "date" } : null,
        n(r.days),
      ]);
  rows.push(
    [],
    [
      "Square feet are each item's length × width, wherever it is, stacked loads too. Days stored are whole days since it came in (0 the first day), as Stored too long counts them. Shipped items aren't counted.",
    ],
  );
  return { name: "Storage", widths: [24, 26, 10, 18, 11, 11, 10, 10, 12, 12], rows };
}

// The file: items (rows handed over by app.js, see ITEM_COLUMNS), the Space card (shownSpace's numbers) and the Storage
// report (storageSheet).
export const workbook = (items, space, storage, boxes) =>
  toXlsx([itemsSheet(items, "Items", boxes), spaceSheet(space), ...(storage ? [storageSheet(storage)] : [])]);

// Download everything's Excel file (src/backup.js puts it in the .zip): the same Items and Space sheets, and Shipped,
// Shipping record, History and People.
export const everythingWorkbook = ({ items, shipped, shipments = [], history, people, space, boxes }) =>
  toXlsx([
    itemsSheet(items, "Items", boxes),
    itemsSheet(shipped, "Shipped", boxes),
    shipmentsSheet(shipments, boxes),
    historySheet(history),
    peopleSheet(people),
    spaceSheet(space),
  ]);
