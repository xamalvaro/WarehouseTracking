// What a scan means while counting or picking, and the bar that says so.
import { labelWords } from "../../storage.js";
import { onHold, holdWhy } from "../base/holds.js";
import { esc } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { placeText } from "../base/places.js";
import { SC } from "../base/state.js";
import { byCode } from "../base/item-lists.js";
import { persist } from "../data/saving.js";
import { renderInHand } from "../scan/scan-sheet.js";
import { CT, ctName, ctStats } from "./count.js";
import { afterPicking } from "../truck/plans.js";
import { PL, pickStats, pickOrder, afterCard, allPicked } from "./pick-list.js";

// What a scan means while counting or picking. Returns true when it was handled.
export function taskItem(code) {
  const it = byCode(code);
  if (!it) return false;
  if (SC.task === "count" && CT && !CT.done) {
    if (it.shippedAt) {
      SC.view = {
        type: "bad",
        big: `${itemName(it)} is listed as shipped`,
        text: "If it's really here, finish the count, then scan it outside the count and tap It came back.",
      };
      return true;
    }
    if (CT.ids.includes(it.id)) {
      if (CT.seen.includes(it.id)) {
        SC.view = { type: "info", text: `${itemName(it)} was already counted.` };
        return true;
      }
      CT.miss = CT.miss.filter(x => x !== it.id);
      CT.seen.push(it.id);
      persist();
      const S = ctStats();
      SC.view = {
        type: "ok",
        big: `Counted ${itemName(it)}`,
        text: `${S.seen + S.miss} of ${S.n} checked on ${ctName()}.`,
      };
      return true;
    }
    if (!CT.extra.includes(it.id)) CT.extra.push(it.id);
    persist();
    SC.view = {
      type: "bad",
      big: `${itemName(it)} is out of place`,
      text: `The map says: ${placeText(it)}. It's on the out-of-place list for this count.`,
    };
    return true;
  }
  if (SC.task === "pick") {
    if (it.shippedAt) {
      SC.view = { type: "info", text: `${itemName(it)} was already shipped (${placeText(it)}).` };
      return true;
    }
    // On hold (6A): not picked, so it can't ship.
    if (onHold(it)) {
      SC.view = {
        type: "bad",
        big: `${itemName(it)} is on hold`,
        text: `${holdWhy(it)}. An admin releases it before it can ship.`,
      };
      return true;
    }
    if (!PL.ids.includes(it.id)) {
      SC.view = { type: "pickadd", id: it.id };
      return true;
    }
    if (PL.picked.includes(it.id)) {
      SC.view = { type: "info", text: `${itemName(it)} is already picked.` };
      return true;
    }
    PL.picked.push(it.id);
    persist();
    renderInHand();
    const t = pickStats();
    SC.view = {
      type: "ok",
      big: `Picked ${itemName(it)}`,
      text: `${t.picked} of ${t.n} picked.${t.picked === t.n ? ` All picked: ${afterPicking()?.say || "scan a dock label to ship them."}` : ""}`,
    };
    return true;
  }
  return false;
}
export function taskBar() {
  if (SC.task === "count" && CT) {
    const S = ctStats();
    return `<div class="taskbar"><span><b>Counting ${esc(ctName())}</b><small>${S.seen + S.miss} of ${S.n} checked${S.extra ? ` · ${S.extra} out of place` : ""}</small></span><button class="btn" type="button" data-sc="tasklist">See the list</button></div>`;
  }
  if (SC.task === "pick") {
    const t = pickStats();
    const after = allPicked(t) && afterPicking();
    // The next item to pick in walking order (UX 4), where it is, and the one after it.
    const [nx, then] = pickOrder(PL.ids).filter(i => !i.shippedAt && !onHold(i) && !PL.picked.includes(i.id));
    return (
      `<div class="taskbar"><span><b>Picking</b><small>${t.picked} of ${t.n} picked${t.shipped ? ` · ${t.shipped} shipped` : ""}</small></span><button class="btn" type="button" data-sc="tasklist">See the list</button></div>` +
      (nx
        ? `<div class="picknext"><small>Next on the list (${t.picked + 1} of ${t.n})</small><b class="big">${esc(placeText(nx))}</b><p>${esc(itemName(nx))} · ${esc(typeName(nx))} · label <b>${esc(labelWords(nx.code))}</b></p>${then ? `<small>Then: ${esc(placeText(then))} · label ${esc(labelWords(then.code))}</small>` : ""}</div>`
        : after
          ? afterCard(after, "data-sc")
          : "")
    );
  }
  return "";
}
export function taskPrompt() {
  if (SC.task === "count") return `Scan each item label on ${CT ? ctName() : "this aisle"}.`;
  const load = afterPicking()?.load;
  if (load && allPicked(pickStats())) return "Everything is picked.";
  return `Scan each item on the pick list, then ${load ? "load the truck" : "a dock label to ship them"}.`;
}
