// The layer over the map: Settings, Scanning info, the Storage report, Shipped, Bills and Help.
import { dateWords, labelWords } from "../../storage.js";
import { afterPaint } from "../../motion.js";
import { pageIn, pageBack } from "../../transitions.js";
import { initBills, openBills, stopBills } from "../../bills.js";
import { initSupplies } from "../../supplies.js";
import { $, esc, plural, toast, html } from "../base/dom.js";
import { typeName } from "../base/items.js";
import { close3dView } from "../map/view-3d.js";
import { ADMIN } from "../data/from-server.js";
import { openShipped, stopShipped } from "../lists/shipped.js";
import { inWarehouse, renderStorage } from "../lists/storage-report.js";
import { openDlg, closeDlg } from "../base/dialogs.js";
import { saveFile } from "../data/download.js";
import { COMPANY } from "../base/company-now.js";
import { acctMenu } from "./account-menu.js";
import { setupAside } from "../setup/setup-screen.js";

// Opened from the account menu. It covers the map below the header; the map stays as it was underneath (an open aisle
// too), so ‹ Map, Esc or the phone's Back shows it again where it was. Opening it adds a step to the browser's history.
// While it's open the map can't take the cursor (inert). Anything that shows something on the map (a search result,
// a scanned rack label, a pin) calls leaveSettings() first. Print labels (an item's, an import's) opens Scanning info.
// While Settings or the setup screen (SU:3b) covers the map, everything under it can't take the cursor (inert).
// Settings opens over the setup screen, so the setup screen is under Settings too.
export function coverMap() {
  const s = !$("#settings").hidden,
    u = !$("#setup").hidden,
    underSetup = el => el.id !== "setup" && el.id !== "settings";
  for (const el of document.querySelectorAll(".wrap > *"))
    el.inert = (s && el.id !== "settings") || (u && underSetup(el));
}
// The page stops scrolling and the map is out of reach while Settings covers it: as it is now, whenever this runs.
function settingsOver() {
  html.classList.toggle("insettings", !$("#settings").hidden);
  coverMap();
}
// A pop-up showing (the sign-in screen is one too, kept in the page and hidden by its own style once signed in).
export const modalOpen = () =>
  [...document.querySelectorAll('[aria-modal="true"]')].some(d => d.getClientRects().length > 0);
// Where the page was scrolled when Settings opened: put back on leaving (a phone may scroll the page to the top when
// it stops scrolling underneath, and sideways the header has to be brought back into view).
let setScroll = null;
export function placeSettings() {
  const top = $(".top");
  // Sideways on a phone the header isn't fixed to the top and scrolls away with the page: bring it back first.
  if (getComputedStyle(top).position !== "sticky" && scrollY > 0) scrollTo(0, 0);
  // Not rounded: the header can be a fraction of a pixel tall (header B), and Settings must meet it exactly.
  const y = Math.max(0, top.getBoundingClientRect().bottom) + "px";
  $("#settings").style.top = y;
  $("#setup").style.top = y;
}
// The layer shows one page: "settings", "scan" (Scanning info: how scanning works, and Print labels), "store" (the
// Storage report), "ship" (Shipped, 9A) or "help" (Help: item looks and the size check, QA 3C). All open from the account menu and leave
// the same way; each has its own address (#settings, #scanning, #storage, #help).
const SET_PAGES = {
  settings: { box: "#setMain", title: "setTitle", hash: "#settings" },
  scan: { box: "#scanPage", title: "scanInfoTitle", hash: "#scanning" },
  store: { box: "#storePage", title: "storeTitle", hash: "#storage" },
  ship: { box: "#shipPage", title: "shipTitle", hash: "#shipped" },
  help: { box: "#helpPage", title: "helpTitle", hash: "#help" },
  bills: { box: "#billPage", title: "billTitle", hash: "#bills" },
};
export const setPageFromHash = h => Object.keys(SET_PAGES).find(k => SET_PAGES[k].hash === h);
// Settings' five topic sections (visual 13). On a phone (up to 760 px wide) Settings opens as a list of them, and one
// opened shows on its own page, with ‹ Settings and its name at the top (visual 16): #setMain's data-sec says which, and
// the style does the rest, so turning the phone or widening the window shows every section again with nothing to redo.
// Opened from the list it adds a step to the browser's history (up: a list step is behind it), so the phone's Back goes
// to the list; opened from elsewhere (the tour, Bills' "Check them in Settings › Billing") it replaces the step.
export const ADMIN_SECS = ["company", "people", "billing"];
const phoneSettings = matchMedia("(max-width: 760px)");
export function setSection(sec, how) {
  const m = $("#setMain"),
    was = m.dataset.sec || null;
  if (sec) m.dataset.sec = sec;
  else delete m.dataset.sec;
  for (const x of document.querySelectorAll("#setMain .setsec")) x.classList.toggle("on", x.dataset.sec === sec);
  $("#setSecTitle").textContent = sec ? $("#setH-" + sec).textContent : "";
  const st = { settings: true, page: "settings", ...(sec ? { sec } : {}) };
  if (how === "step" && sec)
    try {
      history.pushState({ ...st, up: true }, "", "#settings");
    } catch (e) {}
  else if (how !== "popstate" && history.state?.settings)
    try {
      history.replaceState({ ...st, ...(sec && history.state.up ? { up: true } : {}) }, "", "#settings");
    } catch (e) {}
  if (sec === was || !phoneSettings.matches || $("#settings").hidden) return;
  $("#settings").scrollTop = 0;
  // Back on the list, the cursor goes to the section just left; in a section, to its name. After the phone's Back the
  // browser takes the cursor off the page once the step is done, so it is put there after that.
  const put = () => (sec ? $("#setSecTitle") : $(`#setList [data-setsec="${was}"]`))?.focus({ preventScroll: true });
  if (how === "popstate") setTimeout(put);
  else if (sec || how) put();
}
export function showSettings(push, page = "settings", sec = null) {
  const s = $("#settings"),
    P = SET_PAGES[page],
    other = !s.hidden && $(P.box).hidden, // open on the other page
    fresh = s.hidden || other;
  acctMenu(false);
  for (const [k, x] of Object.entries(SET_PAGES)) $(x.box).hidden = k !== page;
  if (page === "store") renderStorage();
  if (page === "ship") openShipped();
  else stopShipped();
  if (page === "bills") openBills();
  else stopBills();
  s.setAttribute("aria-labelledby", P.title);
  if (s.hidden) {
    // The step first, so the map's step remembers where the page was scrolled (Back puts it there again).
    if (push)
      try {
        history.pushState({ settings: true, page, ...(sec ? { sec } : {}) }, "", P.hash);
      } catch (e) {}
    setScroll = scrollY;
    s.hidden = false;
    placeSettings();
    s.scrollTop = 0;
    $("#scanBar").classList.add("under");
    afterPaint(settingsOver);
    pageIn(s);
  } else if (other) {
    pageIn(s);
    // Already open on the other page: it changes in place, so Back still goes to the map in one step.
    if (push)
      try {
        history.replaceState({ settings: true, page, ...(sec ? { sec } : {}) }, "", P.hash);
      } catch (e) {}
    s.scrollTop = 0;
  }
  if (page === "settings") setSection(sec, push ? "replace" : "popstate");
  // Already open on this page, only its section changed: setSection placed the cursor. Otherwise on the page's title;
  // on a phone, in a section, on the section's name (Settings' own title is hidden there).
  if (fresh)
    $(page === "settings" && sec && phoneSettings.matches ? "#setSecTitle" : "#" + P.title).focus({
      preventScroll: true,
    });
}
// Scanning info opened to show its Print labels box (an item's Print label, Print labels for an import, Show me).
export function showLabels() {
  showSettings(true, "scan");
  $("#labels > .card").scrollIntoView({ behavior: "auto", block: "start" });
}
// how: "button" (‹ Map or Esc) or "popstate" (the phone's Back): the cursor goes to the account button. Otherwise
// something else is showing the map and Settings just gets out of the way. Either way its history step is gone back
// over (so the next Back doesn't land on the same map), with the page left where it is now.
export function leaveSettings(how) {
  const s = $("#settings");
  // Something is being shown on the flat map, or a view opens in its place: the 3D view closes (not while it glides
  // into what was picked: it closes itself after). Read from the page, so this works before the 3D view's code has run.
  // ‹ Map, Esc and Back only uncover the map as it was: an open 3D view stays.
  if (how !== "button" && how !== "popstate" && !$("#v3d").hidden && !$("#v3d").classList.contains("leaving"))
    close3dView(true);
  // Something is being shown on the map: the setup screen steps aside too (SU:3b). ‹ Map, Esc and Back go back to it.
  if (how !== "button" && how !== "popstate") setupAside();
  if (s.hidden) return;
  s.hidden = true;
  stopShipped();
  stopBills();
  $("#scanBar").classList.remove("under");
  pageBack($(".wrap"));
  // Something else is being shown on the map: in reach at once, as it may take the cursor.
  if (how === "button" || how === "popstate") afterPaint(settingsOver);
  else settingsOver();
  if (setScroll !== null && scrollY !== setScroll) scrollTo(0, setScroll);
  setScroll = null;
  if (history.state?.settings && how !== "popstate")
    try {
      history.scrollRestoration = "manual"; // the page stays where it is now; popstate puts "auto" back
      // A section opened from the phone's list added a second step: both are gone back over.
      history.go(history.state.up ? -2 : -1);
    } catch (e) {}
  if ((how === "button" || how === "popstate") && !modalOpen()) $("#acct").focus({ preventScroll: true });
}
// Watch (the setup checklist, the first-time tour): Help, at that how-to clip, the cursor on its name.
export function openClip(id) {
  showSettings(true, "help");
  const h = $(`#clip-${id}-t`);
  if (!h) return;
  h.setAttribute("tabindex", "-1");
  h.closest(".clip").scrollIntoView({ block: "start", behavior: "auto" });
  h.focus({ preventScroll: true });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireSettings() {
  $("#setList").addEventListener("click", e => {
    const b = e.target.closest("[data-setsec]");
    if (b) setSection(b.dataset.setsec, "step");
  });
  // ‹ Settings: back to the list, over the history step the section added (or in place, when it added none).
  $("#setUp").addEventListener("click", () => {
    if (history.state?.settings && history.state.up) history.back();
    else setSection(null, "button");
  });
  $("#acctSettings").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true);
  });
  $("#acctScan").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true, "scan");
  });
  $("#setBack").addEventListener("click", () => leaveSettings("button"));
  $("#scanBack").addEventListener("click", () => leaveSettings("button"));
  $("#acctStore").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true, "store");
  });
  $("#storeBack").addEventListener("click", () => leaveSettings("button"));
  $("#acctShip").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true, "ship");
  });
  $("#shipBack").addEventListener("click", () => leaveSettings("button"));
  // Bills (ADR 0027, admins): every customer's bill for a month (src/bills.js).
  $("#acctBills").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true, "bills");
  });
  $("#billBack").addEventListener("click", () => leaveSettings("button"));
  initSupplies({ $, esc, toast, openDlg, closeDlg, admin: () => ADMIN });
  initBills({
    $,
    esc,
    plural,
    toast,
    saveFile,
    dateWords,
    labelWords,
    typeWord: typeName,
    items: inWarehouse,
    admin: () => ADMIN,
    contact: () => COMPANY.contact || "",
    showSettings: (page, sec) => showSettings(true, page, sec),
  });
  $("#acctHelp").addEventListener("click", e => {
    e.stopPropagation();
    showSettings(true, "help");
  });
  $("#helpBack").addEventListener("click", () => leaveSettings("button"));
  // Scanning info's All how-to clips: Help, at the how-to clips.
  $("#scanClips").addEventListener("click", () => {
    showSettings(true, "help");
    $("#howto").scrollIntoView({ block: "start", behavior: "auto" });
    $("#howtoTitle").focus({ preventScroll: true });
  });
}
