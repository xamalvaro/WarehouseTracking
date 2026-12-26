// The Storage report (SR): what each customer has here.
import { storageReport, dateWords, viewKey } from "../../storage.js";
import { $, esc, plural } from "../base/dom.js";
import { typeName } from "../base/items.js";
import { HOLDS } from "../base/holds.js";
import { groupBox } from "../items/item-details.js";
import { ITEMS, LOST, needsSpot, FLOOR_LOADS } from "../base/item-lists.js";
import { ADMIN } from "../data/from-server.js";
import { CUSTS, fillCustPick } from "../settings/customer-access.js";
import { showSettings } from "../settings/settings.js";

// What each customer has in the warehouse now, for billing: a row per customer (items, square feet, longest stored);
// tapping one opens its items. The numbers are storageReport's (src/storage.js), from the phone's own lists.
const STORE = { open: new Set() };
export const inWarehouse = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot];
const sqftWords = n => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const dayWords = d => (d === null ? "not known" : d === 1 ? "1 day" : `${d.toLocaleString("en-US")} days`);
// Redrawn on every change while it shows (whatever view the map is on), the cursor kept on its customer (standard 23).
export const storageShown = () => !$("#settings").hidden && !$("#storePage").hidden;
export function renderStorage() {
  const R = storageReport(inWarehouse()),
    box = $("#store"),
    fa = box.contains(document.activeElement) ? document.activeElement : null,
    had = fa?.dataset.stcust,
    hadAcc = fa?.dataset.stacc;
  // Group holds first, also one whose items have all left: nowhere else could release it.
  const holds = Object.values(HOLDS).map(groupBox).join("");
  if (!R.count) {
    box.innerHTML = `${holds}<p class="legend">Nothing is stored yet.</p>`;
    return;
  }
  const int = n => n.toLocaleString("en-US"),
    // A number and its unit: in its column on a wide screen (the unit only for screen readers there, the column
    // heading says it); on a phone the numbers wrap under the name, each with its unit.
    cell = (v, unit, cls = "") => `<span class="stc ${cls}">${v}<span class="stu"> ${unit}</span></span>`,
    lbs = (n, none) =>
      none && !n
        ? cell(none === 1 ? "Weight not entered" : `${int(none)} not entered`, "", "stmuted")
        : cell(int(n), none ? `lbs, ${int(none)} not entered` : "lbs") +
          (none ? `<small class="stnote" aria-hidden="true">${int(none)} not entered</small>` : "");
  box.innerHTML = `${holds}<p class="stsum"><b>${plural(R.count, "item", "items")}</b> · ${sqftWords(R.sqft)} sq ft · ${int(R.lbs)} lbs · ${plural(R.customers.length, "customer", "customers")}</p>
<div class="strow sthead" aria-hidden="true"><span>Customer</span><span>Items</span><span>Sq ft</span><span>Lbs</span><span>Longest stored</span></div>
<ul class="stlist">${R.customers
    .map(c => {
      const open = STORE.open.has(c.key);
      return `<li><button type="button" class="strow stcust" data-stcust="${esc(c.key)}" aria-expanded="${open}"><span class="stname"><span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span>${esc(c.name)}</span>${cell(int(c.count), c.count === 1 ? "item" : "items")}${cell(sqftWords(c.sqft), "sq ft")}<span class="stc">${lbs(c.lbs, c.noWeight)}</span>${cell(c.longest === null ? "Not known" : dayWords(c.longest), "longest stored")}</button>${stAccess(c)}${
        open
          ? `<ul class="stitems">${c.items
              .map(
                r =>
                  `<li class="strow stitem"><span class="stname">${esc(r.it.job || (r.it.unknown ? "Unknown item" : "No job"))} · ${esc(typeName(r.it))}<small>Label ${esc(r.it.code.slice(2))}${r.since ? ` · in ${dateWords(r.since)}` : ""}</small></span>${cell(`${r.it.l} × ${r.it.w} in`, "")}${cell(sqftWords(r.sqft), "sq ft")}<span class="stc">${r.lbs === null ? lbs(0, 1) : cell(int(r.lbs), "lbs")}</span>${cell(dayWords(r.days), "stored")}</li>`,
              )
              .join("")}</ul>`
          : ""
      }</li>`;
    })
    .join("")}</ul>
<div class="strow sttotal"><span class="stname">Total</span>${cell(int(R.count), "items")}${cell(sqftWords(R.sqft), "sq ft")}<span class="stc">${lbs(R.lbs, R.noWeight)}</span><span></span></div>`;
  if (had !== undefined) $(`#store [data-stcust="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  else if (hadAcc !== undefined)
    ($(`#store [data-stacc="${CSS.escape(hadAcc)}"]`) || $(`#store [data-stcust="${CSS.escape(hadAcc)}"]`))?.focus({
      preventScroll: true,
    });
}
// Give access (UX 11), admins only: under a customer's row, who of theirs can see their items, or Give access, which
// opens Settings › Customer access with the customer chosen. Not for items with no customer (they have no page).
function stAccess(c) {
  if (!ADMIN || !c.key) return "";
  const v = viewKey(c.name),
    who = CUSTS && !CUSTS.unknown ? CUSTS.list.filter(x => x.view === v).map(x => x.email) : [];
  return `<div class="stacc">${
    who.length
      ? `<small>${esc(who.join(", "))} can see this</small>`
      : `<button class="btn" type="button" data-stacc="${esc(c.key)}" data-name="${esc(c.name)}">Give access</button>`
  }</div>`;
}
function giveAccess(name) {
  showSettings(true, "settings", "people");
  fillCustPick();
  $("#cuPick").value = name;
  $("#cuMsg").textContent = "";
  $("#custCard").scrollIntoView({ block: "start" });
  $("#cuEmail").focus({ preventScroll: true });
}
// The Storage report for the Excel file's Storage sheet: each item's label, job and type in the screen's words.
export function storageRows() {
  const R = storageReport(inWarehouse());
  R.customers.forEach(c =>
    c.items.forEach(r => Object.assign(r, { label: r.it.code, job: r.it.job || "", type: typeName(r.it) })),
  );
  return R;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireStorageReport() {
  $("#store").addEventListener("click", e => {
    const g = e.target.closest("[data-stacc]");
    if (g) return giveAccess(g.dataset.name);
    const b = e.target.closest("[data-stcust]");
    if (!b) return;
    const k = b.dataset.stcust;
    STORE.open.has(k) ? STORE.open.delete(k) : STORE.open.add(k);
    renderStorage();
    $(`#store [data-stcust="${CSS.escape(k)}"]`)?.focus();
  });
}
