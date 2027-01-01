// Import items (SU:1): reading a CSV file of items and checking each row. Loaded only when an admin chooses a file
// (src/app/settings/import-items.js). No page and no Firebase here, so all of it is unit-tested (tests/unit/).
//
// A row is either ready, refused (with why) or skipped (it may already be on the map: same customer, job, PO and item #
// as an item not shipped). Real stock sheets are messy (II, Alvaro 2026-12-14), so a ready row may have been read
// leniently, and then says so in its `warn` list (never changed silently): no customer or job makes it an unknown item,
// a type the app doesn't have becomes Stock items with the word kept in its notes, a weight that can't be read is left
// out, notes too long are cut. Only what the map can't do without refuses a row: its size, and text over what the
// database takes (firestore.rules). An Item # cell may hold several codes separated by commas (one item, known by each).
// Imported items go where their Where cell says
// (readWhere; found on the map by src/app.js), or to Needs a spot; the screen gives each one a label number.

import { readTyped } from "./labels.js";
import { MAX_ITEM_NO, MAX_LBS, MAX_SIZE, itemCodes, tidyItemNo } from "./model.js";
import { closeCustomer } from "./storage.js";
import { OWN_VALUE_MAX } from "./fields.js";
const ALL_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

export const MAX_ROWS = 1000;
export const MAX_BYTES = 2 * 1024 * 1024;

// The item types, as written on screen (TYPES in src/app/base/items.js), and other ways a sheet may write them.
const TYPE_WORDS = {
  pallet: ["pallet", "pallets", "skid", "skids"],
  crate: ["crate", "crates"],
  box: ["box", "boxes", "carton", "cartons"],
  unpal: ["unpalletized", "unpal", "loose"],
  stock: ["stockitems", "stockitem", "stock"],
};
export const TYPE_LIST = "Pallet, Crate, Box, Un-palletized or Stock items";

// Each column the import reads: the item field, its heading in the template, and the headings it answers to
// (lower case, letters, digits and # only), best first: when two columns could be one field, the better heading wins
// ("Item #" before "Item"). The Excel export's headings ("Length (in)") are read too. A size or weight heading may
// name its unit ("Length (ft)", "Weight (kg)"): its bare numbers are read in it (UNIT_OF).
const sized = (...names) => names.flatMap(n => ["", "in", "inch", "inches", "ft", "feet", "cm", "mm", "m"].map(u => n + u));
const COLUMNS = [
  ["customer", "Customer", ["customer", "customername", "client", "clientname", "company", "account"]],
  ["job", "Job", ["job", "jobsite", "jobname", "job#", "jobno", "project", "projectname", "site"]],
  ["po", "PO", ["po", "po#", "pono", "ponumber", "purchaseorder", "order#", "orderno", "ordernumber"]],
  ["itemNo", "Item #", ["item#", "itemno", "itemnumber", "itemid", "itemcode", "part#", "partno", "partnumber", "sku",
    "product#", "productno", "productcode", "stock#", "stockno", "tag#", "item", "part"]],
  ["type", "Type", ["type", "itemtype", "packaging", "package"]],
  ["l", "Length (in)", sized("length", "len", "l")],
  ["w", "Width (in)", sized("width", "wid", "w")],
  ["h", "Height (in)", sized("height", "ht", "hgt", "h")],
  // All three sizes in one cell ("40 x 48 x 50"), read where a Length, Width or Height cell is empty or missing.
  ["dims", "Dimensions", ["dimensions", "dims", "dimension", "lxwxh", "lwh", ...sized("dimensions", "dims", "lxwxh")]],
  ["weight", "Weight (lbs)", ["weight", "weightlbs", "weightlb", "lbs", "wt", "weightkg", "weightkgs", "kg", "kgs", "grossweight"]],
  // A plain "Item" or "Part" column, when an Item # column was found too, is most likely what the item is: its notes.
  ["note", "Notes", ["notes", "note", "comments", "comment", "description", "desc", "remarks", "item", "part"]],
  // Where it is (the import's Where column): a label's code or the Excel export's Where; read by readWhere below.
  ["where", "Where", ["where", "location"]],
];
// Headings of a quantity column. A row is always one item, because a quantity can mean pieces on one pallet, so the
// column isn't imported; a row where it isn't 1 says so in the check (`qty`).
const QTY_HEADS = ["qty", "quantity", "qtyonhand", "quantityonhand", "onhand", "count", "pcs", "pieces", "piececount", "#ofpieces", "noofpieces", "units"];
// The row's quantity as { head, says }, when it is a number other than 1 ("3", "1,200", "3 pcs"); otherwise null.
function qtyOf(cells, i, head) {
  const says = i < 0 ? "" : String(cells[i] ?? "").replace(/\s+/g, " ").trim(),
    n = says.replace(/,/g, "").match(/^\d+(\.\d+)?/);
  return n && +n[0] !== 1 ? { head: head.trim().slice(0, 40), says: says.slice(0, 20) } : null;
}
// A size or weight heading's unit, from its end ("lengthft" → ft); none: inches, or pounds.
const UNIT_OF = h => (h.match(/(inches|inch|in|feet|ft|cm|mm|kgs|kg|m)$/) || [])[1] || "";
const NAME = Object.fromEntries(COLUMNS.map(([k, head]) => [k, head.replace(/ \(.*\)$/, "")]));
const headKey = h =>
  String(h)
    .toLowerCase()
    .replace(/[^a-z0-9#]/g, "");

// A CSV file's bytes as text. Excel's "CSV UTF-8" is UTF-8; its plain "CSV (Comma delimited)" on Windows is
// Windows-1252, where "é" is one byte that isn't UTF-8: read that way instead of showing "�".
export function decodeCsv(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// The text of a CSV file as rows of cells, each with the line it starts on (quoted values may span lines).
// Values are separated by commas, semicolons or tabs: whichever the first line uses most, outside quotes.
export function parseCsv(text) {
  let s = String(text || "");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1); // Excel's "CSV UTF-8" starts with a byte-order mark
  const first = s.split(/\r\n|\n|\r/).find(l => l.trim()) || "",
    bare = first.replace(/"[^"]*"/g, ""),
    count = c => bare.split(c).length - 1,
    sep = [",", ";", "\t"].reduce((a, c) => (count(c) > count(a) ? c : a), ",");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    line = 1,
    start = 1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === "\n" || (c === "\r" && s[i + 1] !== "\n")) line++;
        cell += c;
      }
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push({ line: start, cells: row });
      row = [];
      cell = "";
      start = ++line;
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push({ line: start, cells: row });
  }
  return rows;
}

// An amount as a sheet may write it: "48", "48.5", "48 1/2", '48"', "48 in", "4 ft", "4'", "3' 6\"", "3ft 6in", "3'-6",
// "120 cm", "1,200 lbs", "550 kg". Sizes come back in inches, weights in pounds; NaN when it isn't one. `unit`: the
// unit of a bare number (from the column's heading); a bare number after feet is inches (3' 6).
const SIZE_UNITS = { in: 1, inch: 1, inches: 1, '"': 1, "''": 1, ft: 12, foot: 12, feet: 12, "'": 12, cm: 1 / 2.54, mm: 1 / 25.4, m: 100 / 2.54 },
  LBS_UNITS = { lb: 1, lbs: 1, pound: 1, pounds: 1, kg: 2.20462, kgs: 2.20462, kilo: 2.20462, kilos: 2.20462, kilogram: 2.20462, kilograms: 2.20462 };
const PART = /^(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+|\.\d+)\s*(''|"|'|[a-z]+)?\.?\s*(?:-\s*)?/;
function amount(v, units, unit) {
  let s = String(v)
    .toLowerCase()
    .replace(/[\u2033\u201c\u201d]/g, '"')
    .replace(/[\u2032\u2018\u2019]/g, "'")
    .replace(/(?<!\d)\d{1,3}(?:,\d{3})+(?!\d)/g, m => m.replace(/,/g, ""))
    .trim();
  let total = 0,
    last = 0;
  if (!s) return NaN;
  while (s) {
    const m = s.match(PART);
    if (!m) return NaN;
    const [whole, frac] = m[1].split(/\s+/),
      n = (x => (x.includes("/") ? +x.split("/")[0] / +x.split("/")[1] : +x))(whole) + (frac ? +frac.split("/")[0] / +frac.split("/")[1] : 0),
      f = m[2] ? units[m[2]] : last === 12 && units === SIZE_UNITS ? 1 : last ? NaN : units[unit] || 1;
    if (!f || !isFinite(n)) return NaN;
    total += n * f;
    last = f;
    s = s.slice(m[0].length);
  }
  return total;
}
// The three sizes in one cell, "40 x 48 x 50", "40x48x50 in", "10' x 4' x 3'", "40 by 48 by 50": [l, w, h], or null.
// A unit written only at the end is the unit of all three.
function dimsIn(v, unit) {
  const p = String(v).trim().split(/\s*(?:[x\u00d7*]|\bby\b)\s*/i);
  if (p.length !== 3) return null;
  const end = (p[2].match(/(?:''|"|'|[a-z]+)\.?$/i) || [""])[0].replace(/\.$/, "").toLowerCase(),
    u = SIZE_UNITS[end] ? (end === '"' || end === "''" ? "in" : end === "'" ? "ft" : end) : unit;
  const n = p.map(x => amount(x, SIZE_UNITS, u));
  return n.every(x => x > 0) ? n : null;
}
const typeOf = v => {
  const t = v.toLowerCase().replace(/[^a-z]/g, "");
  return Object.keys(TYPE_WORDS).find(k => TYPE_WORDS[k].includes(t)) || null;
};

// What makes two items "the same" for skipping: customer, job, PO and item #, spaces and case ignored.
// An older item's PO saved as the word "None" means no PO.
const tidy = v =>
  String(v || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
// Item numbers are compared code by code, spaces around the commas ignored ("43,56C" is "43, 56C").
export const sameKey = it => [it.customer, it.job, tidy(it.po) === "none" ? "" : it.po, tidyItemNo(it.itemNo)].map(tidy).join("\u0001");

// One row's values: { item, where, warn: [...] } when it can be imported (warn: what was read leniently), or
// { why: ["Length is missing", ...] }. `unit`: each size or weight column's unit, from its heading.
function readRow(cells, at, unit, own) {
  const v = k => (at[k] === undefined ? "" : String(cells[at[k]] ?? "").trim()),
    why = [],
    warn = [],
    item = {};
  // The Item # cell may hold several codes separated by commas ("43,56C,23BND"): one item known by each, saved as
  // "43, 56C, 23BND" (tidyItemNo). A comma with no code beside it ("43,,56C", "43,") is left out, saying so.
  const codes = v("itemNo");
  if (/,/.test(codes) && itemCodes(codes).length !== codes.split(",").length)
    warn.push(`Item # "${codes.slice(0, 40)}" has a comma with no code beside it: imported as "${tidyItemNo(codes).slice(0, 40)}"`);
  for (const [k, max] of [
    ["customer", 80],
    ["job", 80],
    ["po", 40],
    ["itemNo", MAX_ITEM_NO],
  ]) {
    const t = k === "itemNo" ? tidyItemNo(v(k)) : v(k).replace(/\s+/g, " ");
    if (t.length > max) why.push(`${NAME[k]} is over ${max} characters`);
    else item[k] = t;
  }
  if (!item.itemNo) delete item.itemNo;
  // The company's own fields (What you track): a column headed with the field's name ("BOL"), optional text.
  for (const f of own) {
    const t = v(f.id).replace(/\s+/g, " ");
    if (t.length > OWN_VALUE_MAX) why.push(`${f.name} is over ${OWN_VALUE_MAX} characters`);
    else if (t) item[f.id] = t;
  }
  // No customer or job: an unknown item, filled in later (as Add item's "Unknown item: fill in later").
  const lacking = ["customer", "job"].filter(k => item[k] === "");
  if (lacking.length) {
    item.unknown = true;
    warn.push(`no ${lacking.map(k => NAME[k].toLowerCase()).join(" or ")}: imported as an unknown item, to fill in later`);
  }
  if (!item.customer) delete item.customer;
  let note = v("note").replace(/\s+/g, " ");
  // Where is never refused: one the app can't read or use sends the item to Needs a spot, saying why (src/app.js).
  const where = v("where").replace(/\s+/g, " ").slice(0, 120);
  const ty = v("type");
  if (ty && typeOf(ty)) item.type = typeOf(ty);
  else {
    item.type = "stock";
    if (ty) {
      const word = ty.replace(/\s+/g, " ").slice(0, 40);
      note = note ? `${note} (type in file: ${word})` : `Type in file: ${word}`;
      warn.push(`type "${word}" isn't one the map has: imported as Stock items, "${word}" kept in its notes`);
    } else warn.push("no type: imported as Stock items");
  }
  const dims = v("dims") ? dimsIn(v("dims"), unit.dims) : null;
  ["l", "w", "h"].forEach((k, i) => {
    const t = v(k),
      x = t ? amount(t, SIZE_UNITS, unit[k]) : dims ? dims[i] : NaN,
      n = x > 0 && x < 1 ? 1 : Math.round(x);
    if (!t && !dims) why.push(`${NAME[k]} is missing${v("dims") ? ` (Dimensions "${v("dims").slice(0, 30)}" isn't Length x Width x Height)` : ""}`);
    else if (isNaN(x)) why.push(`${NAME[k]} "${(t || v("dims")).slice(0, 30)}" isn't a size`);
    else if (!(n >= 1 && n <= MAX_SIZE)) why.push(`${NAME[k]} must be more than 0 and at most ${MAX_SIZE.toLocaleString("en-US")} in (${MAX_SIZE / 12} ft)`);
    else {
      if (x < 1) warn.push(`${NAME[k].toLowerCase()} under 1 in: imported as 1 in`);
      item[k] = n;
    }
  });
  const wt = v("weight");
  if (wt) {
    const n = Math.round(amount(wt, LBS_UNITS, unit.weight === "kg" || unit.weight === "kgs" ? "kg" : "lb"));
    if (n >= 1 && n <= MAX_LBS) item.weight = n;
    else warn.push(`weight "${wt.slice(0, 20)}" isn't 1 to ${MAX_LBS.toLocaleString("en-US")} lbs: left out`);
  }
  if (note.length > 300) {
    warn.push("notes over 300 characters: cut to 300");
    note = note.slice(0, 300);
  }
  item.note = note;
  return why.length ? { why } : { item, where, warn };
}

// The customers in the file that are spelled almost like another (closeCustomer): like one already known, or else like
// another new one in the file (the one on more rows is taken as the right one, then the one named first).
// rows: each row's customer, in file order. Returns [{ typed, name, rows: how many rows say `typed`, also: true when `name` is new too }], in file order.
function askAbout(rows, known) {
  const have = new Set(known.map(n => tidy(n))),
    groups = new Map();
  for (const typed of rows) {
    const key = tidy(typed);
    if (!key || have.has(key)) continue;
    if (!groups.has(key)) groups.set(key, { typed, name: "", rows: 0 });
    groups.get(key).rows++;
  }
  const taken = [];
  for (const g of [...groups.values()].sort((a, b) => b.rows - a.rows)) {
    g.name = closeCustomer(g.typed, known);
    if (g.name) continue;
    g.name = closeCustomer(g.typed, taken);
    if (g.name) g.also = true; // the other one is new too, from this file
    else taken.push(g.typed);
  }
  return [...groups.values()].filter(g => g.name);
}

// The whole file, checked. `onMap`: the items already in the warehouse (not shipped), for skipping.
// Returns { err } when the file can't be read at all, otherwise
// { ready: [{ line, item, where, warn, qty }], refused: [{ line, why }], skipped: [{ line, item, where, warn, qty }],
//   ignored: ["Label", ...], hasWhere, ask }. ask: customer names still to be asked about (askAbout). known: every
// customer name the map has. answers: what the person said to those questions, by the typed name in lower case: the
// customer to use instead, or "" to keep it as typed. warn: what was read leniently in that row ([] when nothing). qty: its quantity when that isn't 1 (qtyOf), or null. where: the row's Where cell as typed ("" when empty or when the file has no Where column).
// own: the company's own fields that are on ([{ id, name }], What you track): each read from a column headed with its name.
export function readItems(text, onMap = [], own = [], known = [], answers = new Map()) {
  if (String(text || "").length > MAX_BYTES) return { err: "This file is over 2 MB. Split it into smaller files." };
  const rows = parseCsv(text).filter(r => r.cells.some(c => c.trim()));
  if (!rows.length) return { err: "This file is empty." };
  const [head, ...body] = rows,
    keys = head.cells.map(headKey),
    at = {},
    unit = {};
  for (const [k, , names] of COLUMNS)
    for (const n of names) {
      const i = keys.findIndex((h, j) => h === n && !Object.values(at).includes(j));
      if (i >= 0) {
        at[k] = i;
        unit[k] = UNIT_OF(n.replace(/^(length|len|width|wid|height|hgt|ht|weight|dimensions|dims|lxwxh)/, ""));
        break;
      }
    }
  own = own.filter(f => {
    const i = keys.findIndex((h, j) => h === headKey(f.name) && !Object.values(at).includes(j));
    if (i >= 0) at[f.id] = i;
    return i >= 0;
  });
  // One of the company's own fields named "Qty" is kept on the item, so it isn't looked at here.
  const qtyAt = keys.findIndex((h, j) => QTY_HEADS.includes(h) && !Object.values(at).includes(j));
  const ignored = head.cells.filter((h, i) => h.trim() && !Object.values(at).includes(i)).map(h => h.trim());
  // Only the sizes are needed: in Length, Width and Height columns, or all three in a Dimensions column.
  const missing = at.dims === undefined ? ["l", "w", "h"].filter(k => at[k] === undefined) : [];
  if (!Object.keys(at).length || (missing.length === 3 && at.type === undefined && at.customer === undefined && at.job === undefined))
    return { err: "The first row must hold the column headings: Length, Width and Height at least (or Dimensions), and Customer, Job and Type if you have them. Download the template to see them." };
  if (missing.length) return { err: `No ${listWords(missing.map(k => NAME[k]))} column${missing.length > 1 ? "s" : ""}. The first row must hold the column headings: Length, Width and Height, or one Dimensions column.` };
  if (!body.length) return { err: "This file is empty." };
  if (body.length > MAX_ROWS) return { err: `This file has ${body.length.toLocaleString("en-US")} items. Import at most ${MAX_ROWS.toLocaleString("en-US")} at a time: split the file.` };
  const have = new Map();
  for (const it of onMap) have.set(sameKey(it), (have.get(sameKey(it)) || 0) + 1);
  const ready = [],
    refused = [],
    skipped = [];
  const read = body.map(r => ({ r, x: readRow(r.cells, at, unit, own) })),
    ask = askAbout(
      read.map(({ x }) => x.item?.customer),
      known,
    );
  for (const { r, x } of read) {
    // A name the person said to change, said in the row's warn (never silently).
    const use = x.item?.customer && answers.get(tidy(x.item.customer));
    if (use) {
      x.warn.push(`customer "${x.item.customer}" changed to "${use}"`);
      x.item.customer = use;
    }
    const qty = qtyOf(r.cells, qtyAt, head.cells[qtyAt] || "");
    if (x.why) refused.push({ line: r.line, why: x.why.join("; ") });
    else if (have.get(sameKey(x.item))) {
      have.set(sameKey(x.item), have.get(sameKey(x.item)) - 1);
      skipped.push({ line: r.line, item: x.item, where: x.where, warn: x.warn, qty });
    } else ready.push({ line: r.line, item: x.item, where: x.where, warn: x.warn, qty });
  }
  return { ready, refused, skipped, ignored, hasWhere: at.where !== undefined, ask: ask.filter(a => !answers.has(tidy(a.typed))) };
}
const listWords = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// A Where cell (the import's Where column), read without the map: what it names, for src/app.js to find on the map.
// It takes what's on the labels (B2-3, L-B2-03, J2-1, F-A, F-OTHER), typed as on the scan screen (readTyped), and
// the Excel export's Where (whereText in src/app/base/places.js): "Aisle B, Top level, bay 3" ("section 3" before 4A), "Aisle B, level 2, section 3",
// "Shelf 1, level 2", "Floor A" (", stacked" after it: not read, the load lands on the floor), "On the floor – other:
// by Dock 2", "Needs a spot". Any letter is read as a label's (Q2-3), so the screen can say there's no aisle Q.
// Returns null (empty: no Where) or one of
//   { kind: "needs" }                                   the export's "Needs a spot"
//   { kind: "loc", letter, lvl, sec }                   a rack or shelf label
//   { kind: "aisle", letter, level, sec }               the export's rack Where; level as written ("top", "level 2")
//   { kind: "shelf", name, level }                      the export's shelf Where ("shelf 1", "level 2"), lower case
//   { kind: "floor", letter }                           floor storage (F-A, Floor A)
//   { kind: "other", note }                             on the floor – other, with its note ("" with none)
//   { kind: "past" }                                    the export's "past the end of the rack" (or shelf)
//   { kind: "gone" }                                    the export's "No longer on the map" (a deleted rack or shelf)
//   { kind: "bad" }                                     none of these
export function readWhere(raw) {
  const t = String(raw || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  // As the screen writes a place (UX 5), copied from it: "Aisle D · level 3 · bay 2 (near the back wall)", "Shelf 1 ·
  // level 2 · unit 1". Read as the export's commas; where along the rack, and a shelf's unit, aren't needed. (Not in
  // an On the floor – other note: it is cut from the cell by its length.)
  const dashed = t.toLowerCase().replace(/[\u2013\u2014]/g, "-");
  const low = /^on the floor/.test(dashed)
    ? dashed
    : dashed
        .replace(/ \((near the back wall|middle of the rack|near the front)\)$/, "")
        .replace(/ ?· ?/g, ", ")
        .replace(/^(.+?, level \d{1,2}), unit \d{1,3}$/, "$1");
  if (low === "needs a spot") return { kind: "needs" };
  if (/, past the end of the (rack|shelf)$/.test(low)) return { kind: "past" };
  if (/^(no longer on the map|a shelf no longer on the map)/.test(low)) return { kind: "gone" };
  let m = low.match(/^on the floor ?- ?other(?: ?: ?(.*))?$/);
  if (m) {
    const note = (m[1] || "").trim();
    return { kind: "other", note: note === "no note" ? "" : t.slice(t.length - note.length) };
  }
  m = low.match(/^floor ([a-z])(?:, stacked)?$/);
  if (m) return { kind: "floor", letter: m[1].toUpperCase() };
  m = low.match(/^aisle ([a-z]) ?, ?(?:the )?(.+?) ?, ?(?:section|bay) (\d{1,3})$/); // "bay" since 4A
  if (m) return { kind: "aisle", letter: m[1].toUpperCase(), level: m[2].replace(/ level$/, ""), sec: +m[3] };
  m = low.match(/^(.+?) ?, ?(level \d{1,2})$/);
  if (m && !/^aisle /.test(m[1])) return { kind: "shelf", name: m[1], level: m[2] };
  const p = readTyped(low, ALL_LETTERS);
  if (p && p.kind === "loc") return { kind: "loc", letter: p.letter, lvl: p.lvl, sec: p.sec };
  if (p && p.kind === "floor") return p.letter === "OTHER" ? { kind: "other", note: "" } : { kind: "floor", letter: p.letter };
  return { kind: "bad" };
}

// The template to download: the headings and two made-up rows (coding standard 2: never real customers). Their Where
// is empty (IW retro): a template imported as downloaded never puts a made-up item on a real rack; the legend gives
// examples instead.
export function templateCsv() {
  const rows = [
    COLUMNS.filter(c => c[0] !== "dims").map(c => c[1]),
    ["Test Builders", "Ridgeview Elementary", "PO-1001", "12", "Pallet", "40", "48", "50", "650", "Fragile top", ""],
    ["Test Builders", "Ridgeview Elementary", "", "", "Box", "24", "18", "12", "", "", ""],
  ];
  const q = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + rows.map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
}
