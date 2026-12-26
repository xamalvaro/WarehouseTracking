// One customer's list as an Excel file: the customer page's Download Excel (src/customer.js) and the staff's on the
// Storage report (src/app/lists/storage-report.js) make it with this one function, so what staff email a customer holds
// only what that customer may see: never staff names, notes or where an item is (VIEW_FIELDS in src/storage.js, ADR 0018).
// No page and no Firebase here.
import { TYPE_WORDS } from "./shippedlist.js";
import { daysStored } from "./storage.js";

const num = (n, d = 0) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
// name: the customer's; v: their view (viewsOf); rows: the view's items to list; fields: the company's (src/company.js).
export function storageListSheet(name, v, rows, fields = {}, now = Date.now()) {
  const bold = t => ({ v: t, b: true }),
    F = fields;
  return {
    name: "Storage",
    widths: [12, 26, 14, 14, 16, 11, 11, 11, 10, 10, 12, 12, 28],
    rows: [
      [bold(name), `${num(v.count)} items · ${num(v.sqft, 1)} sq ft · ${num(v.lbs)} lbs`],
      [],
      ["Label", "Job", ...(F.po ? ["PO"] : []), ...(F.itemNo ? ["Item #"] : []), "Type", "Length (in)", "Width (in)", "Height (in)", "Lbs", "Sq ft", "Came in", "Days stored", "Damaged on arrival"].map(bold),
      ...rows.map(r => {
        const since = Number.isFinite(r.since) ? r.since : null;
        return [r.code, r.job, ...(F.po ? [r.po] : []), ...(F.itemNo ? [r.itemNo] : []), TYPE_WORDS[r.type] || r.type, r.l, r.w, r.h, r.lbs || null, r.sqft, since === null ? null : { v: since, f: "date" }, since === null ? null : daysStored(since, now), r.damage || ""];
      }),
    ],
  };
}
export const storageListFile = name => `${String(name).replace(/[^\w .-]+/g, "").trim() || "storage"} storage ${new Date().toISOString().slice(0, 10)}.xlsx`;
