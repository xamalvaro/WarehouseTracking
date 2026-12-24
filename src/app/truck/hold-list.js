// Hold it in place and Too heavy for the liftgate on the truck page (WD:5), under the weight on each axle. The sums and
// the words are in holding.js.
import { $, esc } from "../base/dom.js";
import { TYPES } from "../base/items.js";
import { findAny } from "../base/item-lists.js";
import { holdLines, liftWords } from "./holding.js";
import { jobOf } from "./left-out.js";

const ICONS = {
  bar: "M3 5v14M21 5v14M3 12h18",
  strap: "M2.5 18 6 6h12l3.5 12zM7.5 6v12M16.5 6v12",
  lift: "M3 3v18h18M13 15V6M9 10l4-4 4 4",
};
const icon = k =>
  `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="${ICONS[k]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const MANY = { pallet: "pallets", crate: "crates", box: "boxes" }; // the other types' names are the same for several
// "Harbor Library · 3 pallets, 1,300 lbs each": one line for the items alike.
function alike(ids) {
  const groups = new Map();
  for (const it of ids.map(findAny)) {
    const key = JSON.stringify([jobOf(it), it.type, it.weight]);
    groups.set(key, { it, n: (groups.get(key)?.n || 0) + 1 });
  }
  return [...groups.values()].map(({ it, n }) => {
    const one = TYPES[it.type].name.toLowerCase(),
      lbs = `${it.weight.toLocaleString("en-US")} lbs`;
    return `${jobOf(it)} · ${n === 1 ? `${one}, ${lbs}` : `${n} ${MANY[it.type] || one}, ${lbs} each`}`;
  });
}
// h: holdingOf's, null with nothing on the truck. put: writes a list only when it changed (truck-page.js).
export function renderHolding(h, put) {
  $("#tkHold").hidden = !h;
  put(
    "#tkHoldList",
    h
      ? holdLines(h)
          .map(l => `<li>${icon(l.icon)}<span><b>${l.head}</b><small>${l.say}</small></span></li>`)
          .join("")
      : "",
  );
  $("#tkLift").hidden = !h?.lift;
  put(
    "#tkLiftList",
    h?.lift
      ? `<li class="miss">${icon("lift")}<span>${alike(h.lift.ids)
          .map(words => `<b>${esc(words)}</b>`)
          .join("")}<small>${liftWords(h.lift)}</small></span></li>`
      : "",
  );
}
