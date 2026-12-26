// Customer requests (CR, ADR 0020), at the top of the pick list.
import * as Sync from "../../sync.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { placeText } from "../base/places.js";
import { byCode } from "../base/item-lists.js";
import { persist } from "../data/saving.js";
import { renderInHand } from "../scan/scan-sheet.js";
import { PL, renderPick } from "./pick-list.js";

// Requests customers sent from their page, not yet answered (src/sync.js hears them): at the top of the pick list.
// Add to pick list puts the items found on the list, each marked "Requested by <customer>" with the request's note
// (PL.asked), and marks the request added; Dismiss (asked once more) marks it dismissed, and the customer sees it wasn't
// taken. A request whose items have all shipped since it was sent is answered Already shipped instead (QA wave 3), and
// the customer sees that.
export let REQS = [],
  reqAsk = null; // the request whose Dismiss is being asked
export const setReqs = v => (REQS = v);
// PL.asked holds the customer's name and, on a second line, the request's note. One text, so an app from before the note
// was kept still shows it, and nothing else that saves the list has to know. A name never has a line break (it is saved
// with its spaces tidied, src/sync.js addCustomer).
const askedText = r => [r.name, r.note.replace(/\s+/g, " ").trim()].filter(Boolean).join("\n");
export function askedFor(id) {
  const [name, note = ""] = (PL.asked?.[id] || "").split("\n");
  return { name, note };
}
const reqWhen = ms =>
  new Date(ms).toDateString() === new Date().toDateString()
    ? `Today ${new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
// A request's items as this phone knows them: found (not shipped), shipped, or missing (not on this phone).
function reqItems(r) {
  const found = [],
    shipped = [],
    missing = [];
  for (const c of r.codes) {
    const it = byCode(c);
    if (it && !it.shippedAt) found.push(it);
    else if (it) shipped.push(c);
    else missing.push(c);
  }
  return { found, shipped, missing };
}
export function reqsHtml() {
  if (!REQS.length) return "";
  return (
    `<section class="reqs" aria-labelledby="reqsT"><h3 id="reqsT">Requests from customers</h3>` +
    REQS.map(r => {
      const { found, shipped, missing } = reqItems(r),
        on = found.filter(i => PL.ids.includes(i.id)).length,
        allShipped = !found.length && !missing.length;
      return (
        `<div class="req" data-req="${esc(r.id)}"><p class="reqwho"><b>${esc(r.name)}</b> asked for ${plural(r.codes.length, "item", "items")}<small>${esc(r.by)} · ${esc(reqWhen(r.at))}</small></p>` +
        (r.note ? `<p class="reqnote">“${esc(r.note)}”</p>` : "") +
        `<ul class="reqits">${found.map(i => `<li><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${esc(placeText(i))} · label ${esc(i.code.slice(2))}${PL.ids.includes(i.id) ? " · already on the list" : ""}</small></li>`).join("")}${shipped.map(c => `<li class="reqgone">Label ${esc(c.slice(2))}<small>Already shipped</small></li>`).join("")}${missing.map(c => `<li class="reqgone">Label ${esc(c.slice(2))}<small>Not in the warehouse now</small></li>`).join("")}</ul>` +
        (reqAsk === r.id
          ? `<p class="reqq">Dismiss ${esc(r.name)}'s request? They'll see it wasn't taken.</p><div class="btns"><button class="btn bad" type="button" data-rq="dismiss" data-id="${esc(r.id)}">Dismiss request</button><button class="btn" type="button" data-rq="keep" data-id="${esc(r.id)}">Keep it</button></div>`
          : `<div class="btns">${allShipped ? `<button class="btn go" type="button" data-rq="shipped" data-id="${esc(r.id)}">Mark as already shipped</button>` : `<button class="btn go" type="button" data-rq="add" data-id="${esc(r.id)}"${found.length ? "" : " disabled"}>${found.length - on ? `Add ${found.length - on === 1 ? "it" : plural(found.length - on, "item", "items")} to pick list` : found.length ? "Mark as on the pick list" : "Nothing to add"}</button>`}<button class="btn" type="button" data-rq="ask" data-id="${esc(r.id)}">Dismiss</button></div>`) +
        `</div>`
      );
    }).join("") +
    `</section>`
  );
}
export function answerReq(id, act) {
  const r = REQS.find(x => x.id === id);
  if (!r) return;
  if (act === "ask" || act === "keep") {
    reqAsk = act === "ask" ? id : null;
    renderPick();
    $(`#pickBody [data-rq="${act === "ask" ? "dismiss" : "ask"}"][data-id="${CSS.escape(id)}"]`)?.focus({
      preventScroll: true,
    });
    return;
  }
  // Already shipped only while every item has: worked out again, in case one came back since the button was drawn.
  if (act === "shipped" && (reqItems(r).found.length || reqItems(r).missing.length)) return renderPick();
  reqAsk = null;
  REQS = REQS.filter(x => x !== r);
  if (act === "add") {
    const add = reqItems(r).found.filter(i => !PL.ids.includes(i.id));
    PL.asked = PL.asked || {};
    for (const i of reqItems(r).found) {
      if (!PL.ids.includes(i.id)) PL.ids.push(i.id);
      PL.asked[i.id] = askedText(r);
    }
    Sync.answerRequest(r.id, "added");
    persist();
    toast(`Added ${plural(add.length, "item", "items")} for ${r.name} to the pick list.`);
  } else if (act === "shipped") {
    Sync.answerRequest(r.id, "shipped");
    toast(`Marked ${r.name}'s request as already shipped.`);
  } else {
    Sync.answerRequest(r.id, "dismissed");
    toast(`Dismissed ${r.name}'s request.`);
  }
  renderInHand();
  renderPick();
  // The cursor goes to the next request, or the list's first button: not the jobs box, where it would hold off
  // live updates (someone typing there keeps what they typed).
  (
    $("#pickBody .req .btn:not([disabled])") ||
    $('#pickBody [data-pk="scan"]') ||
    $('#pick [data-close="pick"]')
  )?.focus({ preventScroll: true });
}
