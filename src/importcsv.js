// Import items (SU:1): reading a CSV file of items and checking each row. Loaded only when an admin chooses a file
// (src/app.js). No page and no Firebase here, so all of it is unit-tested (tests/unit.test.js).
//
// A row is either ready (every value good), refused (with why, never fixed silently) or skipped (it may already be on
// the map: same customer, job, PO and item # as an item not shipped). Imported items go where their Where cell says
// (readWhere; found on the map by src/app.js), or to Needs a spot; the screen gives each one a label number.

import { readTyped } from "./labels.js";
const ALL_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

export const MAX_ROWS = 1000;
export const MAX_BYTES = 2 * 1024 * 1024;
const SIZE_MAX = 200,
  LBS_MAX = 10000;

// The item types, as written on screen (TYPES in src/app.js), and other ways a sheet may write them.
const TYPE_WORDS = {
  pallet: ["pallet", "pallets", "skid", "skids"],
  crate: ["crate", "crates"],
  box: ["box", "boxes", "carton", "cartons"],
  unpal: ["unpalletized", "unpal", "loose"],
  stock: ["stockitems", "stockitem", "stock"],
};
export const TYPE_LIST = "Pallet, Crate, Box, Un-palletized or Stock items";

// Each column the import reads: the item field, its heading in the template, and the headings it answers to
// (lower case, letters, digits and # only). The Excel export's headings ("Length (in)") are read too.
const COLUMNS = [
  ["customer", "Customer", ["customer", "customername", "client"]],
  ["job", "Job", ["job", "jobsite", "jobname"]],
  ["po", "PO", ["po", "po#", "ponumber", "purchaseorder"]],
  ["itemNo", "Item #", ["item#", "itemno", "itemnumber"]],
  ["type", "Type", ["type", "itemtype"]],
  ["l", "Length (in)", ["length", "lengthin", "l", "len"]],
  ["w", "Width (in)", ["width", "widthin", "w"]],
  ["h", "Height (in)", ["height", "heightin", "h"]],
  ["weight", "Weight (lbs)", ["weight", "weightlbs", "weightlb", "lbs", "wt"]],
  ["note", "Notes", ["notes", "note", "comments"]],
  // Where it is (the import's Where column): a label's code or the Excel export's Where; read by readWhere below.
  ["where", "Where", ["where", "location"]],
];
const REQUIRED = ["customer", "job", "type", "l", "w", "h"];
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

// A number as a sheet may write it: "48", "48.5", "48 in", '48"', "1,200 lbs". NaN when it isn't one.
function numberIn(v) {
  let t = v
    .trim()
    .toLowerCase()
    .replace(/\s*(inches|inch|in|"|lbs|lb|pounds)\.?$/, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  return /^\d+(\.\d+)?$/.test(t) ? +t : NaN;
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
export const sameKey = it => [it.customer, it.job, tidy(it.po) === "none" ? "" : it.po, it.itemNo].map(tidy).join("\u0001");

// One row's values: { item } when every value is good, or { why: ["Job is missing", ...] }.
function readRow(cells, at) {
  const v = k => (at[k] === undefined ? "" : String(cells[at[k]] ?? "").trim()),
    why = [],
    item = {};
  for (const [k, max] of [
    ["customer", 80],
    ["job", 80],
    ["po", 40],
    ["itemNo", 40],
    ["note", 300],
  ]) {
    const t = v(k).replace(/\s+/g, " ");
    if (!t && (k === "customer" || k === "job")) why.push(`${NAME[k]} is missing`);
    else if (t.length > max) why.push(`${NAME[k]} is over ${max} characters`);
    else item[k] = t;
  }
  if (!item.itemNo) delete item.itemNo;
  // Where is never refused: one the app can't read or use sends the item to Needs a spot, saying why (src/app.js).
  const where = v("where").replace(/\s+/g, " ").slice(0, 120);
  const ty = v("type");
  if (!ty) why.push("Type is missing");
  else if (!typeOf(ty)) why.push(`Type "${ty.slice(0, 30)}" isn't ${TYPE_LIST}`);
  else item.type = typeOf(ty);
  for (const k of ["l", "w", "h"]) {
    const t = v(k),
      n = Math.round(numberIn(t));
    if (!t) why.push(`${NAME[k]} is missing`);
    else if (!(n >= 1 && n <= SIZE_MAX)) why.push(`${NAME[k]} must be 1 to ${SIZE_MAX} in`);
    else item[k] = n;
  }
  const wt = v("weight");
  if (wt) {
    const n = Math.round(numberIn(wt));
    if (!(n >= 1 && n <= LBS_MAX)) why.push(`Weight must be 1 to ${LBS_MAX.toLocaleString("en-US")} lbs, or empty`);
    else item.weight = n;
  }
  return why.length ? { why } : { item, where };
}

// The whole file, checked. `onMap`: the items already in the warehouse (not shipped), for skipping.
// Returns { err } when the file can't be read at all, otherwise
// { ready: [{ line, item, where }], refused: [{ line, why }], skipped: [{ line, item, where }], ignored: ["Label", ...],
//   hasWhere }. where: the row's Where cell as typed ("" when empty or when the file has no Where column).
export function readItems(text, onMap = []) {
  if (String(text || "").length > MAX_BYTES) return { err: "This file is over 2 MB. Split it into smaller files." };
  const rows = parseCsv(text).filter(r => r.cells.some(c => c.trim()));
  if (!rows.length) return { err: "This file is empty." };
  const [head, ...body] = rows,
    at = {},
    ignored = [];
  head.cells.forEach((h, i) => {
    const col = COLUMNS.find(c => c[2].includes(headKey(h)));
    if (col && at[col[0]] === undefined) at[col[0]] = i;
    else if (h.trim()) ignored.push(h.trim());
  });
  const missing = REQUIRED.filter(k => at[k] === undefined);
  if (missing.length === REQUIRED.length)
    return { err: "The first row must hold the column headings: Customer, Job, Type, Length, Width, Height. Download the template to see them." };
  if (missing.length) return { err: `No ${listWords(missing.map(k => NAME[k]))} column${missing.length > 1 ? "s" : ""}. The first row must hold the column headings.` };
  if (!body.length) return { err: "This file has headings but no items." };
  if (body.length > MAX_ROWS) return { err: `This file has ${body.length.toLocaleString("en-US")} items. Import at most ${MAX_ROWS.toLocaleString("en-US")} at a time: split the file.` };
  const have = new Map();
  for (const it of onMap) have.set(sameKey(it), (have.get(sameKey(it)) || 0) + 1);
  const ready = [],
    refused = [],
    skipped = [];
  for (const r of body) {
    const x = readRow(r.cells, at);
    if (x.why) refused.push({ line: r.line, why: x.why.join("; ") });
    else if (have.get(sameKey(x.item))) {
      have.set(sameKey(x.item), have.get(sameKey(x.item)) - 1);
      skipped.push({ line: r.line, item: x.item, where: x.where });
    } else ready.push({ line: r.line, item: x.item, where: x.where });
  }
  return { ready, refused, skipped, ignored, hasWhere: at.where !== undefined };
}
const listWords = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// A Where cell (the import's Where column), read without the map: what it names, for src/app.js to find on the map.
// It takes what's on the labels (B2-3, L-B2-03, J2-1, F-A, F-OTHER), typed as on the scan screen (readTyped), and
// the Excel export's Where (whereText in src/app.js): "Aisle B, Top level, section 3", "Aisle B, level 2, section 3",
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
  const low = t.toLowerCase().replace(/[\u2013\u2014]/g, "-");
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
  m = low.match(/^aisle ([a-z]) ?, ?(?:the )?(.+?) ?, ?section (\d{1,3})$/);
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
    COLUMNS.map(c => c[1]),
    ["Test Builders", "Ridgeview Elementary", "PO-1001", "12", "Pallet", "40", "48", "50", "650", "Fragile top", ""],
    ["Test Builders", "Ridgeview Elementary", "", "", "Box", "24", "18", "12", "", "", ""],
  ];
  const q = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + rows.map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
}
