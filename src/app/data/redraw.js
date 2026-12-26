// Draws the screen again after a change, made here (changed) or on another phone (redrawRemote).
import { stillHereDue, storedTooLong } from "../../model.js";
import { renderBills, billsShown } from "../../bills.js";
import { $ } from "../base/dom.js";
import { SHELVES, FC } from "../base/racks-drawn.js";
import { TOO_LONG } from "../base/company-now.js";
import { ITEMS, LOST, FLOOR_LOADS } from "../base/item-lists.js";
import { renderOverview } from "../map/overview.js";
import { st } from "../base/state.js";
import { setDV, DV, renderAisleHead, drawElev, renderSide } from "../aisle/aisle.js";
import { shelfGone } from "../aisle/open-views.js";
import { renderFloorView } from "../map/floor-view.js";
import { rackFormFollows } from "../aisle/edit-rack.js";
import { showRes, renderFbar } from "../items/search.js";
import { persist } from "./saving.js";
import { storageShown, renderStorage } from "../lists/storage-report.js";
import { renderScan, renderInHand } from "../scan/scan-sheet.js";
import { renderLabels } from "../scan/print-labels.js";
import { drag } from "../aisle/drag-item.js";
import { renderSpotList } from "../items/find-spot.js";
import { renderFloor } from "../items/floor-load-popup.js";
import { PN } from "../map/pins.js";
import { countFollowsShelf, renderCount } from "../lists/count.js";
import { renderPick } from "../lists/pick-list.js";
import { renderTruck, truckShown } from "../truck/truck-page.js";
import { followList } from "../truck/kept.js";
import { renderToday } from "../map/today-card.js";
import { lateStops } from "../map/late-card.js";

export let remoteLater = false, // another phone's change waits for a drag to end
  planNew = false; // the floor plan changed since the screen was last drawn
export const setPlanNew = v => (planNew = v);
// Someone is typing in el (with type: only in a box of that type, so a ticked checkbox doesn't stop live updates).
export const typing = (el, type) => {
  const a = document.activeElement;
  return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (!type || a.type === type);
};
export function redrawRemote() {
  followList();
  st.dirty = true;
  setDV(DV + 1);
  renderFbar();
  // A rack item or a pin (FP:2) being dragged: redrawn once it is let go.
  if ((drag && drag.on) || PN.drag) {
    remoteLater = true;
    return;
  }
  remoteLater = false;
  // A shelf whose view is open here (BA:6): reached from the other side now (another admin's save), the view follows;
  // taken off the floor plan, it closes, back to the overview. (A shelf's face is its id and one letter: S1f.)
  if (st.view === "av" && st.face && !FC(st.face)) {
    const id = st.face.slice(0, -1);
    if (SHELVES[id]) {
      st.face = id + SHELVES[id].reach;
      planNew = true;
    } else shelfGone(id);
  }
  countFollowsShelf();
  rackFormFollows();
  if (planNew && st.view === "av") renderAisleHead();
  planNew = false;
  if (st.view === "av") {
    closeIfGone();
    drawElev();
    // The hold form (6A) and "Did you mean…?" keep their cursor and what is typed: not redrawn while in use (standard 23).
    if (
      st.mode !== "details" &&
      (!(st.mode === "place" || st.mode === "rack") || !typing($("#side"))) &&
      !document.activeElement?.closest?.("#side [data-holdform], #side [data-flagform], #side .didyou")
    )
      renderSide();
  } else if (st.view === "fv") renderFloorView();
  else renderOverview();
  renderInHand();
  if (storageShown()) renderStorage();
  if (billsShown()) renderBills();
  if (!$("#scan").hidden && !typing($("#scanbox"))) renderScan();
  if (!$("#res").hidden) showRes();
  renderLabels();
  if (!$("#count").hidden && !typing($("#countbox"))) renderCount();
  if (!$("#pick").hidden && !typing($("#pickbox"))) renderPick();
  if (!$("#today").hidden) renderToday();
  if (truckShown()) renderTruck(); // never touches Truck size's boxes
  if (!$("#floorDlg").hidden && !typing($("#floorbox"), "text")) renderFloor();
  // Find a spot (BA:6c review): its spots worked out again, so a shelf turned around or deleted on another phone isn't offered.
  if (!$("#spot").hidden && !typing($("#spotbox"))) renderSpotList();
}
// An item whose details are open and that is no longer on a rack or shelf (another phone's change, or Undo here):
// its details close, as there is nothing left to draw them from.
function closeIfGone() {
  if ((st.mode === "item" || st.mode === "details") && !ITEMS.some(i => i.id === st.sel)) {
    st.mode = "info";
    st.sel = null;
  }
}
// After any change: save, and redraw whatever is on screen.
export function changed() {
  st.dirty = true;
  setDV(DV + 1);
  persist();
  if (st.view === "av") {
    closeIfGone();
    drawElev();
    renderSide();
  } else if (st.view === "fv") renderFloorView();
  else renderOverview();
  renderInHand();
  if (storageShown()) renderStorage();
  if (billsShown()) renderBills();
  if (!$("#scan").hidden) renderScan();
  if (!$("#res").hidden) showRes();
  renderLabels();
  if (!$("#count").hidden) renderCount();
  if (!$("#pick").hidden) renderPick();
  if (truckShown()) renderTruck();
  if (!$("#today").hidden) renderToday();
  if (!$("#floorDlg").hidden) renderFloor();
}
// Still here? (FP:1) comes due as time passes, with no change from any phone to redraw the screen: once a minute the
// loads due are worked out again, and the screen is redrawn only when they changed, as for another phone's change
// (redrawRemote: an open form, a drag or a box being typed in is left alone, standard 23).
// Stored too long comes due the same way, so it is worked out here too, and a driver's delay goes after 12 hours.
let dueWas = null;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireRedraw() {
  setInterval(() => {
    const due =
      FLOOR_LOADS.filter(i => stillHereDue(i))
        .map(i => i.id)
        .join() +
      "|" +
      [...ITEMS, ...LOST, ...FLOOR_LOADS]
        .filter(i => storedTooLong(i, TOO_LONG))
        .map(i => i.id)
        .join() +
      "|" +
      lateStops().length;
    if (dueWas !== null && due !== dueWas) redrawRemote();
    dueWas = due;
  }, 60000);
}
