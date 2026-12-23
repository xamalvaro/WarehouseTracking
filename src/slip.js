// Packing slips (6A): one printed page per shipping record (ADR 0023: one record per customer each time items ship),
// numbered PS-date-count ("PS-20261217-014"), with the company's logo at the top right and signature and date lines
// for the shipper, the consignee and the driver, plus the carrier or truck number. Approved design: project files
// packing-slip/mockup-v4.png.
// No page, no Firebase and nothing from src/app.js here, so the customer page can reprint a slip from its own copy of
// a record (6B) and tests/unit.test.js can check it. Its styles are in src/style.css under `.slip`.
import { dateWords, labelWords } from "./storage.js";

// The day a slip is counted in, on this phone's clock: "20261217".
export const slipDay = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};
// "PS-20261217-014". n: the count that day, 1 to 899 handed out by the database (src/sync.js takeSlips), 900 to 999
// when a phone offline has none left.
export const slipNo = (day, n) => `PS-${day}-${String(n).padStart(3, "0")}`;
export const SLIP_RE = /^PS-\d{8}-\d{3,4}$/;

const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const TYPE_NAMES = { pallet: "Pallet", crate: "Crate", box: "Box", unpal: "Un-palletized", stock: "Stock items" }; // as src/app/base/items.js names them
const typeWords = t => TYPE_NAMES[t] || "";
const stamp = ms =>
  new Date(ms).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
// One value for the whole slip when every row has the same one ("Ridgeview Elementary"), "Several" when they differ,
// "" when none has one.
const oneOf = (rows, k) => {
  const v = [...new Set(rows.map(r => r[k]).filter(Boolean))];
  return v.length === 1 ? v[0] : v.length ? "Several" : "";
};

// The printed date always has its year (dateWords with a "now" of 1970): paper is kept.
// rec: a shipping record ({ at, dock, by, customer, items, slip }). name, logo: the company's (logo a data: URL or
// null). printedAt: when it is printed. Returns the HTML of one page.
export function slipHtml(rec, { name = "", logo = null, printedAt = Date.now() } = {}) {
  const rows = Array.isArray(rec.items) ? rec.items : [],
    job = oneOf(rows, "job"),
    po = oneOf(rows, "po"),
    hasPo = rows.some(r => r.po),
    hasNo = rows.some(r => r.itemNo),
    lbs = rows.reduce((s, r) => s + (r.weight > 0 ? r.weight : 0), 0),
    unweighed = rows.filter(r => !(r.weight > 0)).length,
    weightWords = `${lbs.toLocaleString()} lbs${unweighed ? ` (${unweighed} not weighed)` : ""}`,
    size = r => (r.l && r.w && r.h ? `${r.l}×${r.w}×${r.h}` : ""),
    head = [
      ["Customer", `<b>${esc(rec.customer || "No customer")}</b>`],
      ["Shipped", esc(stamp(rec.at))],
      ["Job", esc(job || "None")],
      ["From", `Dock ${esc(rec.dock)}`],
      ...(hasPo ? [["PO", esc(po)]] : []),
      // A customer's own copy has no `by` (they never see who shipped, ADR 0018): the line is left out.
      ...(rec.by ? [["Shipped by", esc(rec.by)]] : []),
    ];
  return `<section class="slip"><header class="sltop"><div><h1>Packing slip</h1><p class="slno">No. ${esc(rec.slip || "not numbered")}</p></div>${logo ? `<img class="sllogo" src="${esc(logo)}" alt="${esc(name)}">` : ""}</header>
<dl class="slhead">${head.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
<table class="slitems"><thead><tr><th>Label</th><th>Job</th>${hasPo ? "<th>PO</th>" : ""}${hasNo ? "<th>Item #</th>" : ""}<th>Type</th><th class="n">Size (in)</th><th class="n">Lbs</th></tr></thead><tbody>${rows
    .map(
      r =>
        `<tr><td>${esc(labelWords(r.code || ""))}</td><td>${esc(r.job || "")}</td>${hasPo ? `<td>${esc(r.po || "")}</td>` : ""}${hasNo ? `<td>${esc(r.itemNo || "")}</td>` : ""}<td>${esc(typeWords(r.type))}</td><td class="n">${esc(size(r))}</td><td class="n">${r.weight > 0 ? esc(r.weight.toLocaleString()) : "–"}</td></tr>`,
    )
    .join("")}</tbody></table>
<p class="sltotal"><b>${rows.length === 1 ? "1 item" : `${rows.length} items`}</b><b>${esc(weightWords)}</b></p>
<div class="slnotes">Notes:</div>
<div class="slsign">${["Shipper", "Consignee", "Driver"].map(w => `<div class="slline"><span>${w} signature</span></div><div class="slline"><span>Date</span></div>`).join("")}<div class="slline slwide"><span>Carrier / truck #</span></div></div>
<footer class="slfoot"><span>Printed ${esc(dateWords(printedAt, 0))}</span><span>Questions? Call ${esc(name || "us")} with the slip number.</span></footer></section>`;
}
