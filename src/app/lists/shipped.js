// Shipped (9A): the shipping records.
import * as Sync from "../../sync.js";
import { SLIP_RE } from "../../slip.js";
import { SHIPPED_PAGE, shippedMatches, shippedHtml, shippedWhen } from "../../shippedlist.js";
import { openSupplies, supplyButton } from "../../supplies.js";
import { $, esc } from "../base/dom.js";
import { printSlips } from "./packing-slips.js";
import { COMPANY } from "../base/company-now.js";

// Every customer's shipments, newest first, SHIPPED_PAGE at a time (Show older asks for more), from the shipping record
// (5B), searched by label, job, PO, customer, slip number or who shipped (src/shippedlist.js, the customer page's list),
// with Reprint slip (6A). Read only while the page shows (src/sync.js listenShipments), so the map costs no reads for it.
// A slip number typed whole that isn't among those loaded is looked up on its own (Sync.findSlip), however old.
export const SHIP = { list: null, n: SHIPPED_PAGE, q: "", off: false, stop: null, found: [], asked: "" };
function listenShipments() {
  if (SHIP.stop) SHIP.stop();
  SHIP.stop = Sync.listenShipments(SHIP.n, l => {
    if (l === null) SHIP.off = true;
    else [SHIP.list, SHIP.off] = [l, false];
    renderShipped();
  });
}
export function openShipped() {
  if (!SHIP.stop) listenShipments();
  renderShipped();
}
export function stopShipped() {
  if (SHIP.stop) SHIP.stop();
  Object.assign(SHIP, { stop: null, list: null, n: SHIPPED_PAGE });
}
// A whole slip number typed ("ps-20261217-014" too) that the loaded list doesn't have: asked for once.
function findSlip() {
  const no = SHIP.q.trim().toUpperCase();
  if (!SLIP_RE.test(no) || SHIP.asked === no || !SHIP.list || SHIP.list.some(x => x.slip === no)) return;
  SHIP.asked = no;
  Sync.findSlip(no).then(l => {
    if (SHIP.asked !== no) return;
    SHIP.found = l;
    renderShipped();
  });
}
// Redrawn on every change while it shows; the cursor stays on the Reprint slip or Show older it was on (standard 23).
export function renderShipped() {
  const L = $("#shipList"),
    had = L.contains(document.activeElement) ? document.activeElement.dataset.reprint : undefined,
    ids = new Set((SHIP.list || []).map(x => x.id)),
    all = [...(SHIP.list || []), ...SHIP.found.filter(x => !ids.has(x.id))].sort((a, b) => b.at - a.at),
    list = shippedMatches(all, SHIP.q, COMPANY.fields, true),
    more = !!SHIP.list && SHIP.list.length >= SHIP.n,
    q = SHIP.q.trim();
  $("#shipMore").hidden = !more;
  if (!SHIP.list)
    L.innerHTML = `<p class="legend">${SHIP.off ? "Couldn't load what shipped. Check the connection and open Shipped again." : "Loading…"}</p>`;
  else if (!all.length)
    L.innerHTML = `<p class="legend" id="shipNone">Nothing has shipped yet. Each time items ship (the pick list's Ship, or a dock label scanned), they're listed here for 2 years.</p>`;
  else if (!list.length)
    L.innerHTML = `<p class="legend" id="shipNone">No shipment ${more ? "shown " : ""}has “${esc(q)}”.${more ? " Tap Show older to look further back, or type a whole packing slip number." : ""}</p>`;
  else
    L.innerHTML = shippedHtml(list, { q, po: COMPANY.fields.po, reprint: true, staff: true, supplies: supplyButton });
  $("#shipFoot").textContent = all.length
    ? `Shipments from the last 2 years${more ? `, the latest ${SHIP.list.length.toLocaleString("en-US")} shown` : ""}. Shipped items leave the map after 60 days; they stay here.`
    : "";
  if (had !== undefined) $(`#shipList [data-reprint="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  findSlip();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireShipped() {
  $("#shipQ").addEventListener("input", e => {
    SHIP.q = e.target.value;
    if (SHIP.asked && SHIP.q.trim().toUpperCase() !== SHIP.asked) [SHIP.asked, SHIP.found] = ["", []];
    renderShipped();
  });
  $("#shipMore").addEventListener("click", () => {
    SHIP.n += SHIPPED_PAGE;
    listenShipments();
  });
  $("#shipList").addEventListener("click", e => {
    const b = e.target.closest("[data-reprint]"),
      rec = b && [...(SHIP.list || []), ...SHIP.found].find(x => x.id === b.dataset.reprint);
    if (rec) printSlips([rec]);
    // Add supplies (billing wave 2A) on a shipment: on its customer's bill, with its packing slip number.
    const s = e.target.closest("[data-supship]"),
      sh = s && [...(SHIP.list || []), ...SHIP.found].find(x => x.id === s.dataset.supship);
    if (sh)
      openSupplies({
        on: "ship:" + sh.id,
        customer: sh.customer,
        slip: sh.slip || "",
        what: sh.slip ? `packing slip ${sh.slip}` : `the shipment of ${shippedWhen(sh.at)}`,
      });
  });
}
