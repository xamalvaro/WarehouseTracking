// Writes a real Excel file (.xlsx) with no outside library (BA:2b). An .xlsx is a zip of a few XML files; this
// makes the XML and zips it without compressing (allowed by the zip format, and the files are small).
// No page and no Firebase here, so it is unit-tested (tests/unit.test.js reads the file back cell by cell).
//
// sheets: [{ name, rows: [[cell, ...], ...], widths: [characters per column], freeze: true to keep row 1 in view }]
// A cell is:
//   - text (a string): always kept as text, exactly as typed. Excel never reads it as a number, date or formula,
//     so "00123" keeps its zeros and "=1+1" stays words (no formula escaping needed, unlike CSV).
//   - a number: a real number in Excel.
//   - null, undefined or "": an empty cell.
//   - { v, f, b }: v a number (or text), f its format: "int" (1,234), "pct" (60%), "date" (12/8/2026),
//     "datetime" (12/8/2026 14:05, v in milliseconds since 1970, shown in this phone's time), b: true for bold.
//     "usd" ($1,284.10, v in dollars).
//     Dates and times use Excel's own formats, so they show the way the computer opening the file writes dates.

// Excel's built-in number formats, and our own (numFmts below): usd, dollars and cents ($1,284.10; v in dollars).
const FMT = { int: 3, pct: 9, date: 14, datetime: 22, usd: 164 };
const OWN_FMT = { 164: '"$"#,##0.00' };
// Styles (cellXfs below): every format, plain and bold. Index = style number in the sheet.
const STYLES = [null, "int", "pct", "date", "datetime", "usd"].flatMap(f => [
  { f, b: false },
  { f, b: true },
]);
function styleOf(f, b) {
  const i = STYLES.findIndex(s => s.f === (f || null) && s.b === !!b);
  if (i < 0) throw new Error(`No such cell format: ${f}`); // a wrong style number makes Excel offer to repair the file
  return i;
}

// Characters XML can't hold at all (control characters, half an emoji) are dropped; & < > " are written as entities.
const BAD = /[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
// Excel reads _x0041_ in text as a character code ("A"); its own escape for a real "_" there is _x005F_.
export const xmlText = s =>
  String(s)
    .replace(BAD, "")
    .replace(/_(x[0-9A-Fa-f]{4}_)/g, "_x005F_$1")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const MAX_TEXT = 32767; // the most characters Excel holds in one cell

// Column letters: 0 → A, 25 → Z, 26 → AA.
export function colName(i) {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

// Milliseconds since 1970 → Excel's day number, in this phone's time zone (Excel dates have no time zone).
export function excelDay(ms) {
  const d = new Date(ms);
  return (
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 864e5 + 25569
  );
}

function cellXml(ref, c) {
  if (c === null || c === undefined || c === "") return "";
  const o = typeof c === "object" ? c : { v: c };
  let v = o.v;
  if (o.f === "date" || o.f === "datetime") v = Number.isFinite(v) ? excelDay(v) : null;
  const s = styleOf(o.f, o.b),
    st = s ? ` s="${s}"` : "";
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : "";
  if (v === null || v === undefined || v === "") return "";
  const t = xmlText(String(v).slice(0, MAX_TEXT));
  return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${t}</t></is></c>`;
}

function sheetXml({ rows, widths = [], freeze = false }) {
  const view = freeze
    ? `<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>`
    : `<sheetView workbookViewId="0"/>`;
  const cols = widths.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const data = rows
    .map((r, y) => {
      const cells = r.map((c, x) => cellXml(colName(x) + (y + 1), c)).join("");
      return cells ? `<row r="${y + 1}">${cells}</row>` : "";
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>${view}</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData></worksheet>`
  );
}

const stylesXml = () =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="${Object.keys(OWN_FMT).length}">${Object.entries(OWN_FMT)
    .map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${xmlText(code)}"/>`)
    .join("")}</numFmts>` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="${STYLES.length}">${STYLES.map(
    s =>
      `<xf numFmtId="${s.f ? FMT[s.f] : 0}" fontId="${s.b ? 1 : 0}" fillId="0" borderId="0" xfId="0"${s.f ? ` applyNumberFormat="1"` : ""}${s.b ? ` applyFont="1"` : ""}/>`,
  ).join("")}</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// Sheet names: at most 31 characters, none of : \ / ? * [ ], and no two the same (capitals aside).
function sheetNames(sheets) {
  const seen = new Set();
  return sheets.map((s, i) => {
    let n = String(s.name || "")
      .replace(/[:\\/?*[\]]/g, " ")
      .trim()
      .slice(0, 31);
    if (!n || seen.has(n.toLowerCase())) n = `Sheet ${i + 1}`;
    seen.add(n.toLowerCase());
    return n;
  });
}

// The whole file, as bytes.
export function toXlsx(sheets) {
  const names = sheetNames(sheets),
    R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    head = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  const files = [
    [
      "[Content_Types].xml",
      head +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        names
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join("") +
        `</Types>`,
    ],
    [
      "_rels/.rels",
      head +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      head +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}">` +
        `<bookViews><workbookView/></bookViews><sheets>` +
        names.map((n, i) => `<sheet name="${xmlText(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
        `</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      head +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        names
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join("") +
        `<Relationship Id="rId${names.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", stylesXml()],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files.map(([name, text]) => [name, new TextEncoder().encode(text)]));
}

// ---- zip (stored, not compressed) ----
let CRC;
function crc32(bytes) {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const enc = new TextEncoder(),
    now = new Date(),
    time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [],
    central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name),
      crc = crc32(data);
    // Same fields in the file's own header and in the list at the end: version 2.0, no flags, stored, time, sizes.
    const common = (h, at) => {
      h.setUint16(at, 20, true);
      h.setUint16(at + 2, 0, true);
      h.setUint16(at + 4, 0, true);
      h.setUint16(at + 6, time, true);
      h.setUint16(at + 8, date, true);
      h.setUint32(at + 10, crc, true);
      h.setUint32(at + 14, data.length, true);
      h.setUint32(at + 18, data.length, true);
      h.setUint16(at + 22, n.length, true);
    };
    const local = new Uint8Array(30 + n.length),
      lh = new DataView(local.buffer);
    lh.setUint32(0, 0x04034b50, true);
    common(lh, 4);
    local.set(n, 30);
    const entry = new Uint8Array(46 + n.length),
      ch = new DataView(entry.buffer);
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true); // made by version 2.0
    common(ch, 6);
    ch.setUint32(42, offset, true);
    entry.set(n, 46);
    parts.push(local, data);
    central.push(entry);
    offset += local.length + data.length;
  }
  const size = central.reduce((t, c) => t + c.length, 0),
    end = new Uint8Array(22),
    eh = new DataView(end.buffer);
  eh.setUint32(0, 0x06054b50, true);
  eh.setUint16(8, files.length, true);
  eh.setUint16(10, files.length, true);
  eh.setUint32(12, size, true);
  eh.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const p of [...parts, ...central, end]) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
