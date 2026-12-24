// What is OK to stack on (TP:4), ticked by a person for this truck plan only: the picked item's button in the bar, and
// Choose, the whole list to tick by type. An item with no weight entered can't be: nothing may go on it (rule 4).
import { goodWeight } from "../../model.js";
import { $, esc, plural } from "../base/dom.js";
import { TYPES } from "../base/items.js";
import { KEPT, saveKept } from "./kept.js";
import { nameHtml, sizeWords } from "./left-out.js";

export const NO_WEIGHT = "No weight entered, so nothing can go on it. Add it in the item's details.";
export const canStackOn = it => goodWeight(it.weight);
export const stackOk = it => canStackOn(it) && KEPT.stackOn.includes(it.id);
export function setStackOk(its, on) {
  const ids = new Set(KEPT.stackOn);
  for (const it of its.filter(canStackOn))
    if (on) ids.add(it.id);
    else ids.delete(it.id);
  KEPT.stackOn = [...ids];
  saveKept();
}

// "12 items OK to stack on", and how many are stacked.
export function stackWords(its, loads) {
  const ok = its.filter(stackOk).length,
    up = loads.filter(p => p.on !== null).length;
  return ok
    ? `<b>${plural(ok, "item", "items")} OK to stack on</b><small>${up ? `${plural(up, "item is", "items are")} stacked` : "Nothing is stacked"}</small>`
    : `<b>Nothing is stacked</b><small>Choose what is OK to stack on.</small>`;
}

const ofType = (its, type) => its.filter(it => it.type === type);
// Choose's list. The ticks aren't in it: tickBoxes sets them, so ticking one doesn't draw the list again.
export const chooseHtml = its =>
  Object.entries(TYPES)
    .map(([type, { name }]) => [type, name, ofType(its, type)])
    .filter(([, , own]) => own.length)
    .map(
      ([type, name, own]) =>
        `<li class="cthead"><label class="chk"><input type="checkbox" data-tall="${type}"${own.some(canStackOn) ? "" : " disabled"}><span>${esc(name)}: all ${own.length}</span></label></li>` +
        own
          .map(
            it =>
              `<li><label class="chk"><input type="checkbox" data-tok="${esc(it.id)}"${canStackOn(it) ? "" : " disabled"}><span>${nameHtml(it)}<small>${canStackOn(it) ? sizeWords(it) : `${it.l} × ${it.w} × ${it.h} in · ${NO_WEIGHT}`}</small></span></label></li>`,
          )
          .join(""),
    )
    .join("");
export function tickBoxes(its) {
  for (const b of $("#tkPick").querySelectorAll("[data-tok]"))
    b.checked = KEPT.stackOn.includes(b.dataset.tok) && !b.disabled;
  for (const b of $("#tkPick").querySelectorAll("[data-tall]")) {
    const can = ofType(its, b.dataset.tall).filter(canStackOn),
      n = can.filter(stackOk).length;
    b.checked = n > 0 && n === can.length;
    b.indeterminate = n > 0 && n < can.length;
  }
}
// The box ticked: one item, or all of a type.
export function ticked(box, its) {
  setStackOk(
    box.dataset.tall ? ofType(its, box.dataset.tall) : its.filter(it => it.id === box.dataset.tok),
    box.checked,
  );
}
