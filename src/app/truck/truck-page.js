// The truck page (TP:3): what on the pick list fits in a truck, what doesn't and why, and the order to load it in. Its
// stops and what is OK to stack on (TP:4) are in stops.js and stacking.js; loading step by step and the
// printed sheet (TP:5) in loading.js and sheet.js.
import "../../truck.css";
import { TRUCKS, LIMITS, goodTruck, packTruck, trucksNeeded } from "../../packer.js";
import { goodWeight, onHold } from "../../model.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { dlgClosed, openDlg, closeDlg } from "../base/dialogs.js";
import { findAny } from "../base/item-lists.js";
import { goToItem } from "../items/search.js";
import { TYPES } from "../base/items.js";
import { whereText } from "../base/places.js";
import { COMPANY } from "../base/company-now.js";
import { printNow } from "../scan/print-labels.js";
import { labelWords } from "../../storage.js";
import { PL } from "../lists/pick-list.js";
import { flatView, typeColor } from "./flat-view.js";
import { KEPT, followList, loadKept, saveKept } from "./kept.js";
import { close3dTruck, leaveLook, renderLook, show3dTruck, wants3d, wireLook } from "./look-3d.js";
import { emptyWords, leftHtml, leftReasons, nameHtml, sizeWords } from "./left-out.js";
import {
  focusNext,
  forgetLoading,
  loadedWords,
  loadingOn,
  loadingSheet,
  renderLoading,
  startLoading,
  stopLoading,
  wireLoading,
} from "./loading.js";
import { sheetHtml } from "./sheet.js";
import { putWords } from "./steps.js";
import { moveStop, stopColor, stopsHtml, stopsOf } from "./stops.js";
import { NO_WEIGHT, canStackOn, chooseHtml, setStackOk, stackOk, stackWords, tickBoxes, ticked } from "./stacking.js";

// It covers the pick list, which stays open underneath as it was. Nothing here is saved to the database: the plan is
// worked out again from the pick list each time something changes, on this phone or another; the truck last chosen and
// the sizes typed for it are kept on this phone.
const TK = { truck: "box26", sizes: {}, picked: null, open: new Set(), choose: false, key: "", plan: null };
const KEEP = "ns-truck",
  SIZE_KEYS = Object.keys(LIMITS),
  SIZE_NAMES = {
    l: "Inside length",
    w: "Inside width",
    h: "Inside height",
    doorW: "Door width",
    doorH: "Door height",
    maxLbs: "Weight limit",
  };

const truckNow = () => ({ ...TRUCKS[TK.truck], ...TK.sizes[TK.truck] });
function keep() {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ truck: TK.truck, sizes: TK.sizes }));
  } catch (e) {} // private mode: this visit only
}
function loadSizes() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(KEEP) || "null");
  } catch (e) {}
  if (d && Object.hasOwn(TRUCKS, d.truck)) TK.truck = d.truck;
  for (const id of Object.keys(TRUCKS)) {
    const s = d?.sizes?.[id];
    if (s && goodTruck(s)) TK.sizes[id] = Object.fromEntries(SIZE_KEYS.map(k => [k, s[k]]));
  }
}

// The plan for what is on the pick list now. Worked out again only when an item's size or weight, the list or the truck
// changed: other changes on the map draw this page again too.
function planNow() {
  const its = [...new Set(PL.ids)].map(findAny).filter(it => it && !it.shippedAt),
    held = its.filter(onHold),
    truck = truckNow(),
    going = its.filter(it => !onHold(it)),
    stops = stopsOf(going),
    several = stops.length > 1,
    stopAt = new Map(stops.flatMap((s, k) => s.its.map(it => [it.id, k]))),
    items = going.map(it => ({
      id: it.id,
      l: it.l,
      w: it.w,
      h: it.h,
      ...(goodWeight(it.weight) ? { weight: it.weight } : {}),
      ...(several ? { stop: stops[stopAt.get(it.id)].key } : {}),
    })),
    load = {
      truck,
      items,
      stops: several ? stops.map(s => s.key) : [],
      stackOn: going.filter(stackOk).map(it => it.id),
    },
    key = JSON.stringify(load);
  if (key !== TK.key) {
    const plan = packTruck(load);
    TK.plan = { ...plan, trucks: plan.left.length ? trucksNeeded(load) : 1 };
    TK.key = key;
  }
  const { placed, left, totals, trucks } = TK.plan;
  return {
    truck,
    held,
    totals,
    trucks,
    count: its.length,
    going,
    stops,
    several,
    stopAt, // an item's id → its stop's place in stops
    loads: placed.map(p => ({ ...p, c: several ? stopColor(stopAt.get(p.id)) : typeColor(findAny(p.id).type) })),
    left: left.map(x => ({ it: findAny(x.id), why: x.why })),
  };
}

export const truckShown = () => !$("#truck").hidden;
// Only what changed is written, so a tap or the cursor on the rest isn't lost when another phone's change arrives.
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
// Draws lists again with the cursor kept: on the same button or box, else (it can't be pressed now) its neighbour in the
// same row, else whatever took its place in the list, else Close.
function keepCursor(drawLists) {
  const on = document.activeElement,
    list = on?.closest?.("#tkOrder, #tkLeft, #tkStops, #tkPick"),
    all = () => [...list.querySelectorAll("button, input")],
    k = list ? all().indexOf(on) : -1,
    name = on && JSON.stringify(on.dataset);
  drawLists();
  if (k < 0 || (on.isConnected && on.checkVisibility() && !on.disabled)) return;
  const now = all(),
    same = now.find(b => JSON.stringify(b.dataset) === name),
    can = b => b && !b.disabled && b.checkVisibility(),
    to = [
      same,
      ...(same ? same.closest("li").querySelectorAll("button, input") : []),
      now[Math.min(k, now.length - 1)],
    ];
  (to.find(can) || $("#truck .dclose")).focus({ preventScroll: true });
}
// Draws again with the list where it was on screen: what comes and goes above it (a stop from another phone, a line that
// says a stop is short) doesn't push the box someone is about to tap. The top of the page stays the top.
function holdStill(draw) {
  const page = $(TALL.matches ? "#truck" : "#tkSide"),
    shown = () => [...$("#tkSide").querySelectorAll("button, input")].filter(b => b.checkVisibility()),
    top = b => b.getBoundingClientRect().top,
    onScreen = b => top(b) >= 0 && top(b) < innerHeight,
    a = document.activeElement,
    mark = page.scrollTop > 0 && ($("#tkSide").contains(a) && onScreen(a) ? a : shown().find(onScreen)),
    was = mark && { top: top(mark), name: JSON.stringify(mark.dataset) };
  draw();
  const now = was && shown().find(b => JSON.stringify(b.dataset) === was.name);
  if (now) page.scrollTop += top(now) - was.top;
}
// still: false after a stop is moved, whose row is meant to move.
export function renderTruck({ still = true } = {}) {
  followList();
  const P = planNow();
  if (loadingOn()) return renderSteps(P);
  const draw = () => {
    keepCursor(() => renderLists(P));
    renderDrawing(P);
    renderPicked(P);
  };
  if (!P.loads.some(p => p.id === TK.picked)) TK.picked = null;
  if (still) holdStill(draw);
  else draw();
}
// Loading step by step (TP:5) is on the same page: the steps in the plan's place, the drawing with its own items.
function showSteps(on) {
  $("#truck").classList.toggle("loading", on);
  $("#truckTitle").textContent = on ? "Loading" : "Plan truck";
  $("#tkStop").hidden = $("#tkProg").hidden = $("#tkSteps").hidden = !on;
  $("#truck .dclose").hidden = $("#tkTrucks").hidden = $("#tkSizeBtn").hidden = $("#tkSide").hidden = on;
  if (on) $("#tkBarBox").hidden = true;
}
function renderSteps(P) {
  const L = renderLoading(P, TK.open);
  if (!L) {
    // Every item of the plan has gone, and none was loaded.
    toast("Nothing in that plan is left to load.");
    return leaveSteps();
  }
  renderDrawing({ ...L, left: [], held: [], steps: true });
}
function enterSteps() {
  startLoading(planNow());
  TK.choose = false;
  sizeForm(false);
  showSteps(true);
  $("#truck").scrollTop = $("#tkSteps").scrollTop = 0;
  renderTruck();
  if (loadingOn()) focusNext();
}
function leaveSteps() {
  stopLoading();
  showSteps(false);
  renderTruck({ still: false });
  const b = $("#tkStart");
  (b.checkVisibility() ? b : $("#truck .dclose")).focus();
}
function printSheet() {
  const P = planNow(),
    { truck, stops, loads, left, totals } = loadingSheet(P) || {
      ...P,
      left: leftReasons(P),
      loads: P.loads.map((p, k) => ({
        ...p,
        n: k + 1,
        it: findAny(p.id),
        under: numberOf(P.loads, p.on),
        stop: P.stopAt.get(p.id),
      })),
    };
  printNow(
    sheetHtml({
      truck,
      totals,
      stops,
      left,
      rows: loads.map(({ it, under, ...p }) => ({
        ...p,
        label: labelWords(it.code),
        type: TYPES[it.type].name,
        size: `${it.l}×${it.w}×${it.h}`,
        weight: goodWeight(it.weight) ? it.weight : 0,
        from: whereText(it),
        put: putWords(p, truck, under, true),
      })),
      name: COMPANY.name,
      logo: COMPANY.logo,
    }),
  );
}
function renderLists(P) {
  const { truck, totals, loads, left, held, going, stops, several, stopAt } = P,
    out = left.length + held.length;
  $("#tkSub").textContent = `From the pick list · ${plural(P.count, "item", "items")}`;
  for (const b of $("#tkTrucks").children) b.setAttribute("aria-pressed", String(b.dataset.truck === TK.truck));
  put(
    "#tkTiles",
    `<div><b>${loads.length}<i> of ${P.count}</i></b> <span>${P.count === 1 ? "item fits" : "items fit"}</span></div><div><b>${Math.round(totals.floorPct)}%</b> <span>floor used</span></div><div><b>${totals.lbs.toLocaleString("en-US")}</b> <span>lbs of ${truck.maxLbs.toLocaleString("en-US")}</span></div>`,
  );
  $("#tkBar").style.width = `${Math.min(100, (100 * totals.lbs) / truck.maxLbs).toFixed(1)}%`;
  $("#tkNoWt").hidden = !totals.noWeight;
  $("#tkNoWt").textContent =
    `${plural(totals.noWeight, "item has", "items have")} no weight entered, so the real total is higher.`;
  // By job or by customer stays in reach while either makes several stops.
  $("#tkStopBox").hidden = !several && stopsOf(going, KEPT.by === "job" ? "customer" : "job").length < 2;
  for (const b of $("#tkBy").children) b.setAttribute("aria-pressed", String(b.dataset.tby === KEPT.by));
  $("#tkStopSay").textContent = several
    ? "Put them in delivery order. The last stop loads first, by the front wall."
    : "Everything goes to one stop.";
  put("#tkStops", several ? stopsHtml(stops, left, truck) : "");
  $("#tkStackBox").hidden = !going.length;
  put("#tkStackN", stackWords(going, loads));
  $("#tkChoose").textContent = TK.choose ? "Done" : "Choose";
  $("#tkChoose").setAttribute("aria-expanded", String(TK.choose));
  $("#tkPick").hidden = !TK.choose || !going.length;
  put("#tkPick", TK.choose ? chooseHtml(going) : "");
  tickBoxes(going);
  $("#tkOut").hidden = !out;
  $("#tkOutN").textContent = out;
  put(
    "#tkLeft",
    leftHtml({
      left,
      held,
      truck,
      trucks: P.trucks,
      open: TK.open,
      stopOf: several && (it => stops[stopAt.get(it.id)].name),
    }),
  );
  $("#tkLoad").hidden = !loads.length;
  const got = loadedWords();
  $("#tkGot").hidden = $("#tkOver").hidden = !got;
  $("#tkGot").textContent = got && `${got}. Continue loading and the sheet keep to that plan.`;
  $("#tkStart").textContent = got ? "Continue loading" : "Start loading";
  put(
    "#tkOrder",
    loads
      .map((p, k) => {
        const it = findAny(p.id),
          sel = p.id === TK.picked,
          s = stopAt.get(p.id),
          head =
            several && (!k || stopAt.get(loads[k - 1].id) !== s)
              ? `<li class="cthead">Stop ${s + 1} · ${esc(stops[s].name)}</li>`
              : "";
        return `${head}<li${sel ? ` class="here"` : ""}><button type="button" data-tload="${esc(p.id)}" aria-pressed="${sel}"><u style="background:${p.c}">${k + 1}</u><span>${nameHtml(it)}<small>${sizeWords(it)}</small>${p.on === null ? "" : `<small>On top of ${numberOf(loads, p.on)}</small>`}</span></button></li>`;
      })
      .join(""),
  );
}
const numberOf = (loads, id) => loads.findIndex(p => p.id === id) + 1;
// The drawing, at the size of the space it has: again when that changes (the window, a phone turned, Truck size opened).
const TALL = matchMedia("(max-width: 760px), (max-height: 500px)"); // the page is one column that scrolls (src/truck.css)
const drawAgain = () => truckShown() && (loadingOn() ? renderSteps(planNow()) : renderDrawing(planNow()));
function pickItem(id) {
  TK.picked = id;
  renderTruck();
}
function renderDrawing({ truck, loads, left, held, picked = TK.picked, steps = false }) {
  const in3d = wants3d() && loads.length > 0; // an empty truck says why instead
  // 3D going away by itself (it stopped, the last item shipped) doesn't lose the cursor from its buttons.
  if (!in3d && $("#tk3dBox").contains(document.activeElement))
    $(steps ? "#tkStop" : "#truck .dclose").focus({ preventScroll: true });
  $("#tkDraw").hidden = in3d;
  $("#tk3dBox").hidden = !in3d;
  renderLook();
  if (in3d)
    return show3dTruck(
      { truck, loads, picked, typeOf: id => loads.find(p => p.id === id).type || findAny(id).type, fixed: steps },
      { redraw: drawAgain, onPick: pickItem },
    );
  close3dTruck();
  const host = $("#tkDraw"),
    cs = getComputedStyle(host),
    width = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    height = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  put(
    "#tkDraw",
    loads.length
      ? flatView({ truck, loads, picked, width, height: TALL.matches ? 0 : height })
      : `<p class="tkempty">${esc(emptyWords({ left, held, truck }))}</p>`,
  );
}
// The bar: what the picked item is. Only its words are drawn again, so its buttons keep the cursor.
function renderPicked({ loads, several, stopAt }) {
  const k = loads.findIndex(p => p.id === TK.picked),
    it = k >= 0 && findAny(TK.picked);
  $("#tkBarBox").hidden = !loads.length;
  $("#tkBarBox").classList.toggle("on", !!it);
  if (!it && $("#tkBarBox").contains(document.activeElement)) $("#truck .dclose").focus({ preventScroll: true });
  $("#tkOpen").hidden = $("#tkOk").hidden = !it;
  $("#tkOk").setAttribute("aria-pressed", String(!!it && stackOk(it)));
  $("#tkOk").setAttribute("aria-disabled", String(!!it && !canStackOn(it)));
  put(
    "#tkWhat",
    it
      ? `${nameHtml(it)}<small>${several ? `Stop ${stopAt.get(it.id) + 1} · ` : it.customer ? `${esc(it.customer)} · ` : ""}${sizeWords(it)}</small><small>Loads ${k + 1} of ${loads.length}${loads[k].on === null ? "" : `, on top of ${numberOf(loads, loads[k].on)}`}</small>`
      : `<small>Tap an item in the drawing or the list to see what it is.</small>`,
  );
}

export function openTruck() {
  TK.picked = null;
  TK.open.clear();
  TK.choose = false;
  sizeForm(false);
  stopLoading();
  showSteps(false);
  openDlg("truck"); // before the pick list goes out of reach, so Close knows where the cursor was
  $("#pick").inert = true;
  $("#truck").scrollTop = $("#tkSide").scrollTop = 0;
  renderTruck();
}

// ---------- Truck size ----------
const sizeBox = k => $(`#tkSize [name="${k}"]`);
function fillSizes() {
  const t = truckNow();
  for (const k of SIZE_KEYS) {
    sizeBox(k).value = t[k];
    sizeBox(k).removeAttribute("aria-invalid");
  }
  $("#tkSizeH").textContent = `${t.name} size`;
  sayOfSize("");
}
function sayOfSize(words, bad) {
  $("#tkSizeMsg").className = `msg${bad ? " bad" : ""}`;
  $("#tkSizeMsg").textContent = words;
}
function sizeForm(on) {
  $("#tkSize").hidden = !on;
  $("#tkSizeBtn").setAttribute("aria-expanded", String(on));
  if (on) fillSizes();
}
function saveSizes() {
  const s = Object.fromEntries(SIZE_KEYS.map(k => [k, sizeBox(k).value.trim() ? +sizeBox(k).value : NaN])),
    bad = SIZE_KEYS.filter(k => !(Number.isInteger(s[k]) && s[k] >= LIMITS[k][0] && s[k] <= LIMITS[k][1])),
    door = bad.length ? [] : [s.doorW > s.w && "doorW", s.doorH > s.h && "doorH"].filter(Boolean);
  for (const k of SIZE_KEYS)
    if (bad.includes(k) || door.includes(k)) sizeBox(k).setAttribute("aria-invalid", "true");
    else sizeBox(k).removeAttribute("aria-invalid");
  if (!goodTruck(s)) {
    const [k] = bad,
      n = v => v.toLocaleString("en-US");
    return sayOfSize(
      k
        ? `${SIZE_NAMES[k]}: whole ${k === "maxLbs" ? "pounds" : "inches"} from ${n(LIMITS[k][0])} to ${n(LIMITS[k][1])}.`
        : `The door can't be ${door[0] === "doorW" ? "wider" : "taller"} than the inside of the truck.`,
      true,
    );
  }
  TK.sizes[TK.truck] = s;
  keep();
  sizeForm(false);
  $("#tkSizeBtn").focus({ preventScroll: true });
  renderTruck();
  toast("Truck size saved on this phone.");
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTruck() {
  loadSizes();
  loadKept();
  dlgClosed.truck = () => {
    stopLoading();
    leaveLook();
    $("#pick").inert = false;
    // The pick list may have been drawn again meanwhile, its Plan truck button with it (or gone: nothing left to pick).
    ($('#pickBody [data-pk="truck"]') || $("#pick .dclose")).focus({ preventScroll: true });
  };
  $("#truck").addEventListener("click", e => {
    const b = e.target.closest("[data-truck], [data-tload], [data-tshow], [data-tmove], [data-tby]");
    if (!b || (loadingOn() && !b.dataset.tshow)) return; // the plan stays as it is while loading
    if (b.dataset.truck) {
      if (b.dataset.truck === TK.truck) return;
      TK.truck = b.dataset.truck;
      keep();
      if (!$("#tkSize").hidden) fillSizes();
    } else if (b.dataset.tmove) moveStop(planNow().stops, b.dataset.tstop, +b.dataset.tmove);
    else if (b.dataset.tby) {
      KEPT.by = b.dataset.tby;
      saveKept();
    } else if (b.dataset.tload) TK.picked = b.dataset.tload;
    else if (!TK.open.delete(b.dataset.tshow)) TK.open.add(b.dataset.tshow);
    renderTruck({ still: !b.dataset.tmove });
  });
  $("#tkOk").addEventListener("click", () => {
    const it = findAny(TK.picked);
    if (!canStackOn(it)) return toast(NO_WEIGHT);
    setStackOk([it], !stackOk(it));
    renderTruck();
  });
  $("#tkChoose").addEventListener("click", () => {
    TK.choose = !TK.choose;
    renderTruck();
  });
  $("#tkPick").addEventListener("change", e => {
    ticked(e.target, planNow().going);
    renderTruck();
  });
  $("#tkOpen").addEventListener("click", () => {
    const id = TK.picked;
    closeDlg("truck");
    closeDlg("pick");
    goToItem(id);
  });
  $("#tkSizeBtn").addEventListener("click", () => sizeForm($("#tkSize").hidden));
  $("#tkSize").addEventListener("submit", e => {
    e.preventDefault();
    saveSizes();
  });
  $("#tkUsual").addEventListener("click", () => {
    delete TK.sizes[TK.truck];
    keep();
    fillSizes();
    sayOfSize("Back to the usual size.");
    renderTruck();
  });
  $("#tkStart").addEventListener("click", enterSteps);
  $("#tkOver").addEventListener("click", () => {
    if (!confirm("Start over? What is marked as loaded is forgotten.")) return;
    forgetLoading();
    enterSteps();
  });
  $("#tkPrint").addEventListener("click", printSheet);
  wireLoading({ planNow, draw: renderTruck, stop: leaveSteps });
  // Esc with Truck size or Choose open closes only that, and while loading it goes back to the plan. Heard before
  // the page's own Esc, which closes the truck page.
  addEventListener(
    "keydown",
    e => {
      const size = !$("#tkSize").hidden;
      if (e.key !== "Escape" || !truckShown() || !(size || TK.choose || loadingOn())) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (loadingOn()) return leaveSteps();
      if (size) sizeForm(false);
      else {
        TK.choose = false;
        renderTruck();
      }
      $(size ? "#tkSizeBtn" : "#tkChoose").focus({ preventScroll: true });
    },
    true,
  );
  wireLook(drawAgain);
  new ResizeObserver(drawAgain).observe($("#tkDraw"));
}
