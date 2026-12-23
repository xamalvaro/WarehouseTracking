// Larger text.
import { $, html } from "../base/dom.js";
import { st } from "../base/state.js";
import { drawElev } from "../aisle/aisle.js";
import { renderFloorView } from "../map/floor-view.js";
import { fitPage } from "../scan/print-labels.js";

function syncText() {
  // In the account menu (UI review R3): ticked while on.
  $("#textSize").setAttribute("aria-checked", String(html.dataset.text === "big"));
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTextSize() {
  $("#textSize").addEventListener("click", () => {
    if (html.dataset.text === "big") delete html.dataset.text;
    else html.dataset.text = "big";
    try {
      html.dataset.text ? localStorage.setItem("ns-text", "big") : localStorage.removeItem("ns-text");
    } catch (e) {}
    syncText();
    fitPage();
    if (st.view === "av") {
      drawElev();
    } else if (st.view === "fv") renderFloorView();
  });
  syncText();
}
