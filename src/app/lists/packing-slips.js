// Packing slips (6A). src/slip.js makes the page that prints.
import { shipmentsOf } from "../../shipments.js";
import { slipHtml } from "../../slip.js";
import { $, esc, plural } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { placeText } from "../base/places.js";
import { SHIPPED } from "../base/item-lists.js";
import { printNow } from "../scan/print-labels.js";
import { askedFor } from "./requests.js";
import { PL, pickOrder, pickGroup, pickGroupName, openPick } from "./pick-list.js";
import { clock } from "../map/today-card.js";
import { COMPANY } from "../base/company-now.js";

// One slip per shipping record (one per customer each time items ship). After a ship, the pick list and the scanner
// offer them (SLIPS: that ship's records, on this phone only); later a shipped item's slip is printed again from the
// scanner (scan its label: Print its packing slip), from the items this phone still keeps.
export let SLIPS = null;
export const setSlips = v => (SLIPS = v);
export const slipsBtn = () => `Print packing ${SLIPS.recs.length === 1 ? "slip" : `slips (${SLIPS.recs.length})`}`;
export const printSlips = recs =>
  printNow(recs.map(r => slipHtml(r, { name: COMPANY.name, logo: COMPANY.logo })).join(""));
const lastShip = it => (it.hist || []).filter(h => h.how === "ship").pop() || {};
export function slipOfItem(it) {
  const h = it && it.shippedAt ? lastShip(it) : {};
  if (!h.slip) return null;
  const its = SHIPPED.filter(i => i.shippedAt && lastShip(i).slip === h.slip),
    rec = shipmentsOf(
      its.map(i => ({ it: i, from: lastShip(i).from })),
      { at: it.shippedAt, dock: it.dock, by: h.by || "", email: "" },
    )[0];
  return rec ? { ...rec, slip: h.slip } : null;
}
export function slipsHtml() {
  if (!SLIPS) return "";
  const n = SLIPS.recs.reduce((s, r) => s + r.items.length, 0),
    many = SLIPS.recs.length > 1;
  return `<section class="slipsdone" aria-labelledby="slipsT"><p class="big" id="slipsT">✓ Shipped ${plural(n, "item", "items")} from Dock ${esc(SLIPS.recs[0].dock)}</p><small>${esc(clock(SLIPS.at))} · ${esc(SLIPS.recs[0].by)}</small><div class="btns"><button class="btn go" type="button" data-pk="slips">Print packing ${many ? `slips (${SLIPS.recs.length})` : "slip"}</button></div>${
    many
      ? `<p class="legend">One slip per customer:</p><ul class="sliplist">${SLIPS.recs
          .map(
            (r, k) =>
              `<li><span><b>${esc(r.customer || "No customer")}</b><small>${plural(r.items.length, "item", "items")} · ${esc(r.slip)}</small></span><button class="btn" type="button" data-pk="slip" data-k="${k}">Print</button></li>`,
          )
          .join("")}</ul>`
      : `<p class="legend">${esc(SLIPS.recs[0].slip)}. Print it again later by scanning one of its items.</p>`
  }<div class="btns"><button class="btn" type="button" data-pk="slipsdone">Done</button></div></section>`;
}
export function printPick() {
  const its = pickOrder(PL.ids).filter(i => !i.shippedAt);
  let w = null;
  printNow(
    `<div class="picksheet"><h1>Pick list</h1><p>${esc(new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" }))} · ${plural(its.length, "item", "items")} · in walking order</p><table><thead><tr><th style="width:24pt">✓</th><th>Job</th><th>What</th><th>Where</th><th>Label</th></tr></thead><tbody>${its
      .map(i => {
        const wk = pickGroup(i),
          head = wk !== w ? ((w = wk), `<tr class="wk"><td colspan="5">${esc(pickGroupName(i))}</td></tr>`) : "",
          { name: by, note } = askedFor(i.id);
        return (
          head +
          `<tr><td>☐</td><td>${esc(itemName(i))}${by ? `<br><small>Requested by ${esc(by)}${note ? `: “${esc(note)}”` : ""}</small>` : ""}</td><td>${esc(typeName(i))}</td><td>${esc(placeText(i))}</td><td>${esc(i.code.slice(2))}</td></tr>`
        );
      })
      .join("")}</tbody></table></div>`,
  );
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePackingSlips() {
  for (const b of document.querySelectorAll(".pickbtn")) b.addEventListener("click", openPick);
}
