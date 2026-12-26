// The truck page's small panels (TP:6): which truck, a truck's sizes, a plan's name, the saved plans, what to do when
// someone else saved the same plan, and the driver's link (DR:1). One at a time, over the drawing on a computer, above it on a phone.
import { $ } from "../base/dom.js";

const PANELS = {
  "#tkWhich": "#tkTruckBtn",
  "#tkSize": "#tkTruckBtn",
  "#tkName": "#tkSave",
  "#tkPlans": "#tkPlansBtn",
  "#tkClash": "#tkSave",
  "#tkTrip": "#tkTripBtn",
}; // each with the button it belongs to
export const panelOpen = () => Object.keys(PANELS).find(p => !$(p).hidden) || null;
// Shows one, or none (null). The cursor goes to its heading, or to `cursor` in it.
export function showPanel(sel, cursor = "h3") {
  for (const p of Object.keys(PANELS)) $(p).hidden = p !== sel;
  for (const b of ["#tkTruckBtn", "#tkPlansBtn", "#tkTripBtn"])
    $(b).setAttribute("aria-expanded", String(PANELS[sel] === b));
  if (!sel) return;
  if (sel === "#tkTrip") $("#toast").hidden = true; // "saved" is read by then, and would cover Share link on a phone held sideways
  $(sel).scrollTop = 0;
  const to = $(cursor, $(sel));
  to.focus({ preventScroll: true });
  to.select?.();
  $(sel).scrollIntoView({ block: "nearest" });
}
// Closes the one open, the cursor back on its button.
export function closePanel() {
  const b = PANELS[panelOpen()];
  showPanel(null);
  if (b) $(b).focus({ preventScroll: true });
}
