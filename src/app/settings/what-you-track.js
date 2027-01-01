// What you track (src/fields.js): PO and Item # ticks and the company's own fields.
import { OWN_MAX, checkFields } from "../../fields.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS } from "../base/item-lists.js";
import { COMPANY } from "../base/company-now.js";
import { ownRow } from "./company.js";

function trackHtml(F) {
  return `<label class="chk"><input type="checkbox" data-tk="po"${F.po ? " checked" : ""}><span><b>PO</b>: the purchase order number</span></label><label class="chk"><input type="checkbox" data-tk="itemNo"${F.itemNo ? " checked" : ""}><span><b>Item #</b>: one or more codes for the item</span></label><div class="tkown">${F.own.map(ownRow).join("")}</div><div class="btns"><button class="btn" type="button" data-tkadd${F.own.length >= OWN_MAX ? " hidden" : ""}>Add a field</button></div>`;
}
export const readTrack = box => ({
  po: !!box.querySelector('[data-tk="po"]')?.checked,
  itemNo: !!box.querySelector('[data-tk="itemNo"]')?.checked,
  own: [...box.querySelectorAll(".tkrow")].map(r => ({
    id: r.dataset.tid,
    name: r.querySelector("[data-tkname]").value,
    on: r.querySelector("[data-tkon]").checked,
  })),
});
// Draws the boxes for F unless this person has changed them (standards 7 and 23): the cursor stays in its box.
export function showTrack(box, F) {
  if (box.dataset.base !== undefined && JSON.stringify(readTrack(box)) !== box.dataset.base) return;
  const a = document.activeElement,
    at = box.contains(a)
      ? a.dataset.tk
        ? `[data-tk="${a.dataset.tk}"]`
        : a.closest(".tkrow")
          ? `.tkrow[data-tid="${CSS.escape(a.closest(".tkrow").dataset.tid)}"] [${"tkname" in a.dataset ? "data-tkname" : "data-tkon"}]`
          : null
      : null;
  box.innerHTML = trackHtml(F);
  box.dataset.base = JSON.stringify(readTrack(box));
  if (at && box.querySelector(at)) box.querySelector(at).focus({ preventScroll: true });
}
// The company's own fields that are on, for Import items: each read from a column headed with its name.
export const ownOn = () => COMPANY.fields.own.filter(f => f.on).map(({ id, name }) => ({ id, name }));
// Every item this phone holds: a field holding values can't be removed (checkFields).
const heldItems = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED];
// Checks the boxes: { fields } ready to save, or says what's wrong under them with the cursor in the row to fix.
export function trackChoice(box, msg) {
  const r = checkFields(
    COMPANY.fields,
    readTrack(box),
    heldItems(),
    box.dataset.base ? JSON.parse(box.dataset.base) : undefined,
  );
  if (r.problem) {
    msg.className = "msg bad";
    msg.textContent = r.problem;
    const row = box.querySelectorAll(".tkrow")[r.at];
    if (row) row.querySelector("[data-tkname]").focus();
  }
  return r.fields || null;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireWhatYouTrack() {
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-tkadd]");
    if (!b) return;
    const box = b.closest(".track"),
      list = box.querySelector(".tkown");
    if (list.children.length >= OWN_MAX) return;
    list.insertAdjacentHTML("beforeend", ownRow({ id: "", name: "", on: true }));
    b.hidden = list.children.length >= OWN_MAX;
    list.lastElementChild.querySelector("[data-tkname]").focus();
  });
}
