// Builds a CSV file that opens correctly in Excel.
// Text that starts with = + - @ would be run as a formula by Excel, so it gets a leading apostrophe.
const FORMULA = /^[=+\-@\t\r]/;

export function cell(v) {
  let s = v == null ? "" : String(v);
  if (FORMULA.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// The leading ﻿ makes Excel read the file as UTF-8 (so accents and symbols show correctly).
export function toCsv(header, rows) {
  return "﻿" + [header, ...rows].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
