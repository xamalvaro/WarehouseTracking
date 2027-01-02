// The warehouse map. Started by main.js once someone on the allowed list is signed in.
// Shared data (items, racks, pick list, counts) lives in Firestore through sync.js;
// what's in your hand, Undo and an unfinished count stay on this device.
// This file only puts the map together: each screen is its own file in src/app/ (docs/adr/0029-app-in-files.md).
import { $, wireNotSaved } from "./app/base/dom.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, findAny } from "./app/base/item-lists.js";
import { renderOverview, wireOverview } from "./app/map/overview.js";
import { loadLocal } from "./app/data/saving.js";
import { setStarted } from "./app/data/from-server.js";
import { renderInHand, wireScanSheet } from "./app/scan/scan-sheet.js";
import { fromLink, wireScanEvents } from "./app/scan/scan-events.js";
import { setLabSeen, renderLabels, wirePrintLabels } from "./app/scan/print-labels.js";
import { setPageFromHash, showSettings, wireSettings } from "./app/settings/settings.js";
import { checkSetup, wireSetupScreen } from "./app/setup/setup-screen.js";
import { wireRacksDrawn } from "./app/base/racks-drawn.js";
import { wireDrawItems } from "./app/map/draw-items.js";
import { wireAisle } from "./app/aisle/aisle.js";
import { wireFloorView } from "./app/map/floor-view.js";
import { wirePageEvents } from "./app/page-events.js";
import { wireEditPlan } from "./app/map/edit-plan.js";
import { wireLights } from "./app/map/lights.js";
import { wireView3d } from "./app/map/view-3d.js";
import { wireSizeCheck } from "./app/items/size-check.js";
import { wireMoves } from "./app/items/moves.js";
import { wireShipped } from "./app/lists/shipped.js";
import { wireStorageReport } from "./app/lists/storage-report.js";
import { wireNeedsSpot } from "./app/map/needs-spot.js";
import { wireRedraw } from "./app/data/redraw.js";
import { wireCamera } from "./app/scan/camera.js";
import { wireFlag } from "./app/items/flag.js";
import { wireItemDetails } from "./app/items/item-details.js";
import { wireDragItem } from "./app/aisle/drag-item.js";
import { wireFindSpot } from "./app/items/find-spot.js";
import { wireFloorLoadPopup } from "./app/items/floor-load-popup.js";
import { wirePins } from "./app/map/pins.js";
import { wireDialogs } from "./app/base/dialogs.js";
import { wireGuide } from "./app/settings/guide.js";
import { wireCount } from "./app/lists/count.js";
import { wirePickList } from "./app/lists/pick-list.js";
import { wireTruck } from "./app/truck/truck-page.js";
import { checkWaiting } from "./app/truck/waiting.js";
import { checkShips } from "./sync.js";
import { wirePackingSlips } from "./app/lists/packing-slips.js";
import { wireLateCard } from "./app/map/late-card.js";
import { wireTodayCard } from "./app/map/today-card.js";
import { wireSearch } from "./app/items/search.js";
import { wireAsk } from "./app/items/ask.js";
import { wireTextSize } from "./app/settings/text-size.js";
import { wireDownload } from "./app/data/download.js";
import { wireImportItems } from "./app/settings/import-items.js";
import { wireCompany } from "./app/settings/company.js";
import { wireWhatYouTrack } from "./app/settings/what-you-track.js";
import { wirePeople } from "./app/settings/people.js";
import { wireEmailAlerts } from "./app/settings/email-alerts.js";
import { wireCustomerAccess } from "./app/settings/customer-access.js";
import { wireAccountMenu } from "./app/settings/account-menu.js";
import { wireTours } from "./app/settings/tours.js";
import { wireChecklistCard } from "./app/setup/checklist-card.js";
import { wireShowMe } from "./app/setup/show-me.js";
export { fromServer } from "./app/data/from-server.js";
export { _v3d } from "./app/map/view-3d.js";
export { _truck3d } from "./app/truck/look-3d.js";
export { account } from "./app/settings/account-menu.js";
export { startTour, markSeen as tourSeen } from "./tour.js";

// Each screen's taps and first drawing, in this order: two listeners for the same tap or key run in the order they
// were added (standard 31), so a new screen goes last unless it must hear a tap first.
wireRacksDrawn();
wireDrawItems();
wireOverview();
wireAisle();
wireFloorView();
wirePageEvents();
wireEditPlan();
wireLights();
wireView3d();
wireSizeCheck();
wireMoves();
wireNotSaved();
wireShipped();
wireStorageReport();
wireNeedsSpot();
wireRedraw();
wireScanSheet();
wireCamera();
wireScanEvents();
wirePrintLabels();
wireItemDetails();
wireFlag();
wireDragItem();
wireFindSpot();
wireFloorLoadPopup();
wirePins();
wireDialogs();
wireGuide();
wireCount();
wirePickList();
wirePackingSlips();
wireTruck();
wireLateCard();
wireTodayCard();
wireSearch();
wireAsk();
wireTextSize();
wireDownload();
wireImportItems();
wireCompany();
wireWhatYouTrack();
wirePeople();
wireEmailAlerts();
wireCustomerAccess();
wireAccountMenu();
wireSettings();
wireTours();
wireSetupScreen();
wireChecklistCard();
wireShowMe();

export const _peek = id => JSON.parse(JSON.stringify(findAny(id) || null));
// Which of this phone's lists hold the item (tests only): exactly one, unless something is wrong.
export const _lists = id =>
  Object.entries({ ITEMS, LOST, FLOOR_LOADS, needsSpot, SHIPPED })
    .filter(([, l]) => l.some(i => i.id === id))
    .map(([k]) => k);
export function start() {
  loadLocal();
  renderInHand();
  new IntersectionObserver(
    (e, o) => {
      if (e.some(x => x.isIntersecting)) {
        setLabSeen(true);
        o.disconnect();
        renderLabels();
      }
    },
    { rootMargin: "200px" },
  ).observe($("#labels"));
  renderOverview();
  setStarted(true);
  checkWaiting();
  checkShips();
  checkSetup();
  fromLink();
  // Reloaded on Settings or Scanning info: open it again (its history step was lost with the reload).
  const page = setPageFromHash(location.hash);
  if (page) {
    try {
      history.replaceState(null, "", location.pathname);
    } catch (e) {}
    showSettings(true, page);
  }
}
