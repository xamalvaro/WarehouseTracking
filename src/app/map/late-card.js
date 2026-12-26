// Drivers running late, on the overview: each stop a driver reported a delay for (DR:1) that isn't done yet, so the office
// can call ahead. Shown for 12 hours, or until the link stops. Tap one for its plan, with This trip open.
import { lateNow, lateWords, whyWords } from "../../trips.js";
import { timeWords } from "../../dates.js";
import { $, esc } from "../base/dom.js";
import { openTruck } from "../truck/truck-page.js";

let LATE = []; // the trips with a delay, as src/sync.js hears them
export const setLate = v => (LATE = v);
export const lateStops = () => lateNow(LATE);
export function renderLate() {
  const list = lateStops(),
    ul = $("#late"),
    had = ul.contains(document.activeElement) && document.activeElement.dataset.late;
  $("#lateCard").hidden = !list.length;
  ul.innerHTML = list
    .map(
      s =>
        `<li><button type="button" data-late="${esc(s.trip.plan)}"><b>${esc(s.name)}</b> · ${lateWords(s.late)}<small>${esc(whyWords(s.late))} · said ${timeWords(s.at)} · ${esc(s.trip.name)}</small></button></li>`,
    )
    .join("");
  if (had) $(`#late [data-late="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}

// Taps. Called by src/app.js.
export function wireLateCard() {
  $("#late").addEventListener("click", e => {
    const b = e.target.closest("[data-late]");
    if (b) openTruck({ trip: b.dataset.late });
  });
}
