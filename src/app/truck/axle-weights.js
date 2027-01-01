// Weight on each axle on the truck page (WD:3): a bar for each axle and the whole truck on every leg of the trip, what to
// do when one is over, and the items with no weight, to enter it here. The sums are in src/axles.js, the words in
// axle-words.js.
import { goodWeight } from "../../model.js";
import { labelWords } from "../../storage.js";
import { $, esc, toast } from "../base/dom.js";
import { WEIGHT_ERR, weightIn } from "../base/items.js";
import { findAny } from "../base/item-lists.js";
import { saveWeight } from "../items/item-details.js";
import {
  estimateWords,
  legName,
  legOver,
  linesOf,
  missingWords,
  overBox,
  shortLine,
  sideAdvice,
  sideLine,
  worstWords,
} from "./axle-words.js";
import { nameHtml, shortName } from "./left-out.js";

const AX = {
  after: null, // the leg on screen, by the stop just delivered: null for the full truck
  entering: false, // the items with no weight are listed, each with a box
  bad: null, // the item whose box had something that isn't a weight
};
export const resetAxles = () => Object.assign(AX, { after: null, entering: false, bad: null });
export const enteringWeights = () => AX.entering;

function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
const rowHtml = l =>
  `<div class="tkaxle ${l.state}"><p><b>${esc(l.name)}</b> <span>${l.words}</span></p><div class="prog"><i style="width:${l.part.toFixed(1)}%"></i></div></div>`;
// A van's side to side (SV:3): no bar, and what to do when one side has too much. It is a warning, not an axle over.
const sideHtml = (l, advice) =>
  l
    ? `<div class="tkaxle tksides ${l.state}"><p><b>${esc(l.name)}</b> <span>${l.words}</span></p>${advice ? `<small>${advice}</small>` : ""}</div>`
    : "";
const boxHtml = ({ id, it }) =>
  `<li><span>${nameHtml(it)}<small>${esc(labelWords(it.code))} · ${it.l} × ${it.w} × ${it.h} in</small></span><form data-twform="${esc(id)}" novalidate><input name="weight" data-twt="${esc(id)}" type="number" inputmode="numeric" step="1" placeholder="lbs" autocomplete="off" aria-label="Weight of ${esc(shortName(it))}, in pounds"${AX.bad === id ? ' aria-invalid="true"' : ""}><button class="btn" type="submit" data-twsave="${esc(id)}" aria-label="Save the weight of ${esc(shortName(it))}">Save</button></form>${AX.bad === id ? `<p class="msg bad" role="alert">${WEIGHT_ERR.replace(", or left empty", "")}</p>` : ""}</li>`;
// What is typed in the boxes stays when the list is drawn again (standard 23).
function putBoxes(h) {
  const typed = new Map([...$("#tkWts").querySelectorAll("input")].map(b => [b.dataset.twt, b.value]));
  put("#tkWts", h);
  for (const b of $("#tkWts").querySelectorAll("input"))
    if (typed.get(b.dataset.twt)) b.value = typed.get(b.dataset.twt);
}
// P: planNow() in truck-page.js.
export function renderAxles(P) {
  const w = P.weights,
    legs = w.legs;
  $("#tkAxles").hidden = !P.loads.length;
  // A stop that has gone, or is the last now, has no leg after it.
  let k = legs.findIndex(l => l.after === AX.after);
  if (k < 0) {
    AX.after = null;
    k = 0;
  }
  $("#tkLegs").hidden = legs.length < 2;
  put(
    "#tkLegs",
    legs
      .map(
        (l, n) =>
          `<button class="btn" type="button" data-tleg="${n}" aria-pressed="${n === k}">${legName(n, w.truck)}${legOver(l) ? " <small>over</small>" : ""}</button>`,
      )
      .join(""),
  );
  put("#tkAxleRows", linesOf(w, k).map(rowHtml).join("") + sideHtml(sideLine(w, k), sideAdvice(w, k)));
  const box = overBox(w, k);
  $("#tkAxOver").hidden = !box;
  put("#tkAxOver", box ? `${box.heads.map(h => `<b>${h}</b>`).join("")}<p>${box.say}</p>` : "");
  if (!w.noWeight) AX.entering = false;
  $("#tkNoWt").hidden = !w.noWeight;
  put("#tkNoWtSay", w.noWeight ? `<b>${missingWords(w)}</b>` : "");
  $("#tkEnter").textContent = AX.entering ? "Done" : "Enter weights";
  $("#tkEnter").setAttribute("aria-expanded", String(AX.entering));
  $("#tkWts").hidden = !AX.entering;
  const none = AX.entering
    ? P.loads.map(p => ({ id: p.id, it: findAny(p.id) })).filter(x => !goodWeight(x.it.weight))
    : [];
  putBoxes(none.map(boxHtml).join(""));
  $("#tkAxSay").textContent = estimateWords(P.truck);
  put(
    "#tkMvAxles",
    P.loads.length
      ? shortLine(w)
          .map(x => (x.over ? `<b>${x.words}</b>` : `<span>${x.words}</span>`))
          .join(" · ")
      : "",
  );
}
// Asked once before loading begins with something over its limit; it stops nobody. first: what else is asked with it.
export function mayLoad(P, first = "") {
  const over = P.loads.length ? worstWords(P.weights) : "";
  if (!over) return !first || confirm(first);
  return confirm(first ? `${first} ${over}.` : `${over}. Load it anyway?`);
}

export function closeWeights() {
  Object.assign(AX, { entering: false, bad: null });
}
// Taps and typing. planNow: the plan on the page; draw: draws the page again. Called by wireTruck.
export function wireAxles({ planNow, draw }) {
  $("#tkLegs").addEventListener("click", e => {
    const b = e.target.closest("[data-tleg]");
    if (!b) return;
    AX.after = planNow().weights.legs[+b.dataset.tleg]?.after ?? null;
    draw();
  });
  $("#tkEnter").addEventListener("click", () => {
    const on = !AX.entering;
    closeWeights();
    AX.entering = on;
    draw();
  });
  $("#tkWts").addEventListener("submit", e => {
    e.preventDefault();
    const id = e.target.dataset.twform,
      it = findAny(id),
      lbs = weightIn(e.target.elements.weight);
    if (!it || it.shippedAt) return; // shipped just now
    if (!lbs) {
      AX.bad = id;
      return draw();
    }
    AX.bad = null;
    const more = saveWeight(it, lbs); // draws the page again
    toast(`Saved ${shortName(it)}: ${lbs.toLocaleString("en-US")} lbs.${more}`);
  });
}
