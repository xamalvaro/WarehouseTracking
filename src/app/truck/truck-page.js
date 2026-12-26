// The truck page (TP:3): what on the pick list fits in a truck, what doesn't and why, and the order to load it in. Its
// stops and what is OK to stack on (TP:4) are in stops.js and stacking.js; loading step by step and the
// printed sheet (TP:5) in loading.js and sheet.js; our trucks and saved plans (TP:6) in our-trucks.js and plans.js;
// moving items by hand (TP:7) in moving.js; the weight on each axle (WD:3) in axle-weights.js; what
// holds the load, and the liftgate (WD:5), in holding.js and hold-list.js; the side door's box (SV:4) in side-door.js; the driver's link (DR:1) in trip.js.
import "../../truck.css";
import { legWeights } from "../../axles.js";
import { checkPlaces, neverFits, packTruck, sideDoorOf, trucksNeeded } from "../../packer.js";
import { goodWeight } from "../../model.js";
import { onHold } from "../base/holds.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { dlgClosed, dlgStays, openDlg, closeDlg } from "../base/dialogs.js";
import { findAny } from "../base/item-lists.js";
import { goToItem } from "../items/search.js";
import { TYPES } from "../base/items.js";
import { whereText } from "../base/places.js";
import { COMPANY } from "../base/company-now.js";
import { printNow } from "../scan/print-labels.js";
import { labelWords } from "../../storage.js";
import { PL, isPicked } from "../lists/pick-list.js";
import { closeWeights, enteringWeights, mayLoad, renderAxles, resetAxles, wireAxles } from "./axle-weights.js";
import { flatView, typeColor } from "./flat-view.js";
import { renderHolding } from "./hold-list.js";
import { holdingOf } from "./holding.js";
import { KEPT, OPEN, begun, followList, idsNow, isBehind, loadKept, saveKept } from "./kept.js";
import { close3dTruck, leaveLook, renderLook, show3dTruck, wants3d, wireLook } from "./look-3d.js";
import { NO_ROOM, emptyWords, isWhy, leftHtml, leftReasons, nameHtml, sizeWords } from "./left-out.js";
import {
  focusNext,
  forgetLoading,
  loadedWords,
  loadingOn,
  loadingSheet,
  renderLoading,
  startLoading,
  stopLoading,
  tripOf,
  wireLoading,
} from "./loading.js";
import {
  behindHtml,
  drag3d,
  mayMove,
  movedWords,
  movingEsc,
  movingKey,
  movingOn,
  offerPack,
  paintDrag,
  place,
  renderMoving,
  showMoving,
  tapped,
  wireMoving,
} from "./moving.js";
import { leaveOurs, listenOurs, renderTrucks, truckNow, wireOurs } from "./our-trucks.js";
import { closePanel, panelOpen, showPanel } from "./panels.js";
import { leaveSaved, listenSaved, mayLeave, openById, openListed, openSaved, renderPlans, wirePlans } from "./plans.js";
import { sheetHtml } from "./sheet.js";
import { renderSideDoor, wireSideDoor } from "./side-door.js";
import { putWords } from "./steps.js";
import { moveStop, stopColor, stopsHtml, stopsOf } from "./stops.js";
import { leaveTrip, openTrip, renderTrip, wireTrip } from "./trip.js";
import { wordsFor } from "./van-words.js";
import { NO_WEIGHT, canStackOn, chooseHtml, setStackOk, stackOk, stackWords, tickBoxes, ticked } from "./stacking.js";

// It covers the pick list, which stays open underneath as it was. The plan is worked out again from its items each time
// something changes, on this phone or another. It is the pick list's plan, or a saved one opened here (TP:6, plans.js);
// which truck it is for is in our-trucks.js.
const TK = { picked: null, open: new Set(), choose: false, key: "", plan: null };

function packed(load) {
  const plan = packTruck(load);
  return { ...plan, trucks: plan.left.length ? trucksNeeded(load) : 1 };
}
// The plan with every place held (TP:7): items were moved by hand, and nothing is packed again. What isn't in it, or
// can't stay where it was, is left out with why.
function heldPlan(load, held) {
  const { bad, ...plan } = checkPlaces({ ...load, places: held.at }),
    on = new Set(plan.placed.map(p => p.id)),
    off = new Map([...Object.entries(held.off), ...bad.map(b => [b.id, b.why])]),
    heavy = it => plan.totals.lbs + (it.weight || 0) > load.truck.maxLbs,
    left = load.items
      .filter(it => !on.has(it.id))
      .map(it => {
        const was = off.get(it.id),
          packed = [...NO_ROOM, "door", "size", "between"].includes(was), // left out when it was packed: this may be another truck
          why = packed ? "packed" : isWhy(was) ? was : "new"; // a later app may save a reason this one doesn't know
        return { id: it.id, why: neverFits(it, load.truck, load.sideDoor) || (packed && heavy(it) ? "weight" : why) };
      }),
    rest = new Set(left.filter(x => NO_ROOM.includes(x.why)).map(x => x.id));
  return {
    ...plan,
    left,
    trucks: 1 + trucksNeeded({ ...load, items: load.items.filter(it => rest.has(it.id)) }),
  };
}

const planOf = load => (KEPT.held ? heldPlan(load, KEPT.held) : packed(load));
// How many items would be on it with the side door too (SV:4), when that is more; else 0.
function withSideDoor(load, plan) {
  if (load.sideDoor || !plan.left.length || !sideDoorOf(load.truck)) return 0;
  const more = { ...load, sideDoor: true },
    n = (KEPT.held ? checkPlaces({ ...more, places: KEPT.held.at }) : packTruck(more)).placed.length;
  return n > plan.placed.length ? n : 0;
}

// The plan for what is on the pick list, or in the saved plan open, now. Worked out again only when an item's size or weight, the list or the truck
// changed: other changes on the map draw this page again too.
function planNow() {
  const its = [...new Set(idsNow())].map(findAny).filter(it => it && !it.shippedAt),
    held = its.filter(onHold),
    truck = truckNow(),
    // Left behind while loading: not on this truck, but still of its stop, which is short of it.
    stays = it => begun(KEPT.loading) && isBehind(KEPT.loading, it.id),
    free = its.filter(it => !onHold(it)),
    going = free.filter(it => !stays(it)),
    stops = stopsOf(free),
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
      sideDoor: KEPT.sideDoor && !!sideDoorOf(truck),
    },
    key = JSON.stringify([load, KEPT.held]);
  if (key !== TK.key) {
    TK.plan = planOf(load);
    TK.plan.offer = withSideDoor(load, TK.plan);
    const trip = { ...load, placed: TK.plan.placed };
    TK.plan.weights = legWeights(trip);
    TK.plan.holding = holdingOf(trip, !!KEPT.held);
    TK.key = key;
  }
  const { placed, left, totals, trucks, weights, holding, offer, behind = [] } = TK.plan;
  return {
    load,
    weights,
    holding,
    offer,
    behind,
    truck,
    its,
    held,
    totals,
    trucks,
    count: its.length,
    noList: !OPEN && !PL.ids.length,
    saved: !!OPEN,
    going,
    stops,
    several,
    stopAt, // an item's id → its stop's place in stops
    loads: placed.map(p => ({ ...p, c: several ? stopColor(stopAt.get(p.id)) : typeColor(findAny(p.id).type) })),
    left: [
      ...left.map(x => ({ it: findAny(x.id), why: x.why })),
      ...free.filter(stays).map(it => ({ it, why: "behind" })),
    ],
  };
}

export const truckShown = () => !$("#truck").hidden;
// Only what changed is written, so a tap or the cursor on the rest isn't lost when another phone's change arrives.
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
// Where the cursor goes when what it was on is gone: Close, or Done while moving items.
const homeBtn = () => $(movingOn() ? "#tkDone" : "#truck .dclose");
// Draws lists again with the cursor kept: on the same button or box, else (it can't be pressed now) its neighbour in the
// same row, else whatever took its place in the list, else Close.
function keepCursor(drawLists) {
  const on = document.activeElement,
    list = on?.closest?.("#tkOrder, #tkLeft, #tkStops, #tkPick, #tkTruckList, #tkPlanList, #tkLegs, #tkWts"),
    all = () => [...list.querySelectorAll("button, input")],
    k = list ? all().indexOf(on) : -1,
    name = on && JSON.stringify(on.dataset);
  drawLists();
  if (k < 0 || (on.isConnected && on.checkVisibility() && !on.disabled)) return;
  const now = all(),
    same = now.find(b => JSON.stringify(b.dataset) === name),
    can = b => b && !b.disabled && b.checkVisibility(),
    to = [same, ...(same?.closest("li")?.querySelectorAll("button, input") || []), now[Math.min(k, now.length - 1)]];
  (to.find(can) || homeBtn()).focus({ preventScroll: true });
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
    // By its id too: Start loading and the other plain buttons have no data of their own to tell them apart.
    named = b => b.id + JSON.stringify(b.dataset),
    was = mark && { top: top(mark), name: named(mark) };
  draw();
  const now = was && shown().find(b => named(b) === was.name);
  if (now) page.scrollTop += top(now) - was.top;
}
// still: false after a stop is moved, whose row is meant to move.
// The words of the page itself (index.html) that a van changes, by where they are.
const SAID = [
  ["#truck .tkstage", "aria-label", "The truck"],
  ["#tkSide", "aria-label", "The truck plan"],
  ["#tk3dStage", "aria-label", $("#tk3dStage").getAttribute("aria-label")],
  ['[data-tway="front"]', "aria-label", "Toward the front wall"],
  ['[data-tway="front"]', "title", "Toward the front wall"],
];
function renderWords(truck) {
  for (const [sel, attr, words] of SAID) $(sel).setAttribute(attr, wordsFor(truck, words));
  $("#tkOutH").textContent = wordsFor(truck, "Not on this truck");
}
export function renderTruck({ still = true } = {}) {
  followList();
  const P = planNow();
  renderWords(loadingOn() ? KEPT.loading.truck : P.truck);
  if (loadingOn()) return renderSteps(P);
  keepCursor(() => {
    renderTrucks(put);
    renderPlans(P, put);
    renderTrip(P, put);
  });
  const draw = () => {
    keepCursor(() => renderLists(P));
    renderDrawing(P);
    renderPicked(P);
    renderMoving(P);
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
  for (const el of ["#truck .dclose", "#tkTruckBtn", "#tkPlanBtns", "#tkPanels", "#tkSide"]) $(el).hidden = on;
  if (on) $("#tkBarBox").hidden = $("#tkListed").hidden = true;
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
  showPanel(null);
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
// Move items (TP:7) is on the same page too, with its own buttons in place of the truck's and the plan's.
function setMoving(on) {
  showMoving(on);
  $("#truckTitle").textContent = on ? "Move items" : "Plan truck";
  for (const el of ["#truck .dclose", "#tkTruckBtn", "#tkPlanBtns"]) $(el).hidden = on;
}
function enterMoving() {
  if (!mayMove()) return false;
  showPanel(null);
  setMoving(true);
  $("#truck").scrollTop = $("#tkSide").scrollTop = 0;
  renderTruck({ still: false });
  $("#tkDone").focus({ preventScroll: true });
  return true;
}
function leaveMoving() {
  setMoving(false);
  renderTruck({ still: false });
  const b = $("#tkMove");
  (b.checkVisibility() ? b : homeBtn()).focus();
}
function printSheet() {
  const P = planNow(),
    { truck, stops, loads, left, totals, byHand } = loadingSheet(P) || {
      ...P,
      byHand: !!KEPT.held,
      left: leftReasons(P),
      loads: P.loads.map((p, k) => ({
        ...p,
        n: k + 1,
        it: findAny(p.id),
        under: numberOf(P.loads, p.on),
        stop: P.stopAt.get(p.id),
      })),
    };
  const trip = tripOf({ truck, stops, loads });
  printNow(
    sheetHtml({
      truck,
      weights: legWeights(trip),
      holding: holdingOf(trip, byHand),
      totals,
      stops,
      left,
      rows: loads.map(({ it, under, ...p }) => ({
        ...p,
        label: labelWords(it.code),
        type: TYPES[it.type].name,
        size: `${it.l}×${it.w}×${it.h}`,
        weight: goodWeight(it.weight) ? it.weight : 0,
        from: isPicked(it.id) ? "Already picked" : whereText(it),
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
  put(
    "#tkTiles",
    `<div><b>${loads.length}<i> of ${P.count}</i></b> <span>${P.count === 1 ? "item fits" : "items fit"}</span></div><div><b>${Math.round(totals.floorPct)}%</b> <span>floor used</span></div><div><b>${totals.lbs.toLocaleString("en-US")}</b> <span>lbs of ${truck.maxLbs.toLocaleString("en-US")}</span></div>`,
  );
  $("#tkBar").style.width = `${Math.min(100, (100 * totals.lbs) / truck.maxLbs).toFixed(1)}%`;
  renderSideDoor(P, put, homeBtn);
  renderAxles(P);
  renderHolding(P.holding, put);
  // By job or by customer stays in reach while either makes several stops.
  $("#tkStopBox").hidden = !several && stopsOf(going, KEPT.by === "job" ? "customer" : "job").length < 2;
  for (const b of $("#tkBy").children) b.setAttribute("aria-pressed", String(b.dataset.tby === KEPT.by));
  $("#tkStopSay").textContent = several
    ? wordsFor(truck, "Put them in delivery order. The last stop loads first, nearest the front wall.")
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
  const pack = $("#tkPackAgain"),
    had = document.activeElement === pack;
  pack.hidden = !offerPack(P);
  if (had && pack.hidden) homeBtn().focus({ preventScroll: true });
  put(
    "#tkLeft",
    leftHtml({
      left,
      held,
      truck,
      trucks: P.trucks,
      open: TK.open,
      stopOf: several && (it => stops[stopAt.get(it.id)].name),
      place: movingOn() || !!KEPT.held,
    }),
  );
  put("#tkBehind", behindHtml(P));
  $("#tkBehind").hidden = !P.behind.length;
  $("#tkLoad").hidden = !loads.length && !KEPT.held;
  $("#tkStart").hidden = $("#tkPrint").hidden = !loads.length;
  const moved = movedWords(P);
  $("#tkHand").hidden = !moved;
  $("#tkHand").textContent = `${moved[0]?.toUpperCase()}${moved.slice(1)}. Every place is kept as it is.`;
  const got = loadedWords();
  $("#tkGot").hidden = $("#tkOver").hidden = !got;
  $("#tkGot").textContent = got && `${got}. Continue loading and the sheet keep to that plan.`;
  $("#tkStart").textContent = got ? "Continue loading" : "Start loading";
  $("#tkMove").setAttribute("aria-disabled", String(!!got));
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
        return `${head}<li${sel ? ` class="here"` : ""}><button type="button" data-tload="${esc(p.id)}" aria-pressed="${sel}"><u style="background:${p.c}">${k + 1}</u><span>${nameHtml(it)}<small>${sizeWords(it)}</small>${p.via ? "<small><b>Side door</b></small>" : ""}${p.on === null ? "" : `<small>On top of ${numberOf(loads, p.on)}</small>`}</span></button></li>`;
      })
      .join(""),
  );
}
const numberOf = (loads, id) => loads.findIndex(p => p.id === id) + 1;
// The drawing, at the size of the space it has: again when that changes (the window, a phone turned).
const TALL = matchMedia("(max-width: 760px), (max-height: 500px)"); // the page is one column that scrolls (src/truck.css)
const drawAgain = () => truckShown() && (loadingOn() ? renderSteps(planNow()) : renderDrawing(planNow()));
function pickItem(id) {
  if (!tapped(id)) TK.picked = id;
  renderTruck();
}
function renderDrawing({ truck, loads, left, held, noList, saved, picked = TK.picked, steps = false }) {
  const in3d = wants3d() && loads.length > 0; // an empty truck says why instead
  // 3D going away by itself (it stopped, the last item shipped) doesn't lose the cursor from its buttons.
  if (!in3d && $("#tk3dBox").contains(document.activeElement))
    (steps ? $("#tkStop") : homeBtn()).focus({ preventScroll: true });
  $("#tkDraw").hidden = in3d;
  $("#tk3dBox").hidden = !in3d;
  renderLook(truck);
  if (in3d)
    return show3dTruck(
      {
        truck,
        loads,
        picked,
        typeOf: id => loads.find(p => p.id === id).type || findAny(id).type,
        fixed: steps,
        moving: movingOn(),
      },
      { redraw: drawAgain, onPick: pickItem, drag: drag3d },
    );
  close3dTruck();
  const host = $("#tkDraw"),
    cs = getComputedStyle(host),
    width = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    height = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  put(
    "#tkDraw",
    loads.length
      ? flatView({ truck, loads, picked, width, height: TALL.matches ? 0 : height, low: steps })
      : `<p class="tkempty">${esc(emptyWords({ left, held, truck, noList, saved, byHand: !!KEPT.held }))}</p>`,
  );
  paintDrag();
}
// The bar: what the picked item is. Only its words are drawn again, so its buttons keep the cursor.
function renderPicked({ loads, several, stopAt }) {
  const k = loads.findIndex(p => p.id === TK.picked),
    it = k >= 0 && findAny(TK.picked);
  $("#tkBarBox").hidden = !loads.length || movingOn();
  $("#tkBarBox").classList.toggle("on", !!it);
  if (!it && $("#tkBarBox").contains(document.activeElement)) homeBtn().focus({ preventScroll: true });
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

const pressStart = () => (loadedWords() || mayLoad(planNow())) && enterSteps();
// plans: opened for its saved plans, with nothing on the pick list to plan. load: everything is picked, so straight to
// loading by the saved plan, while there still is one. trip: a saved plan's id, opened with what its driver pressed.
export function openTruck({ plans = false, load = false, trip = "" } = {}) {
  startOver();
  stopLoading();
  showSteps(false);
  openDlg("truck"); // before the pick list goes out of reach, so Close knows where the cursor was
  $("#pick").inert = true;
  $("#truck").scrollTop = $("#tkSide").scrollTop = 0;
  const listed = !plans && !trip && openListed();
  renderTruck();
  listenOurs();
  listenSaved();
  if (plans) openSaved();
  else if (trip) openById(trip, () => openTrip(trip));
  else if (load && listed && !$("#tkStart").hidden) pressStart();
}
// Another plan is on the page: nothing picked or opened in it yet.
function startOver() {
  TK.picked = null;
  TK.open.clear();
  TK.choose = false;
  resetAxles();
  showPanel(null);
  setMoving(false);
}
// Save plan and Saved plans: beside Close on a computer, under the truck's button on a phone.
function placePlanBtns() {
  const b = $("#tkPlanBtns"),
    on = b.contains(document.activeElement) && document.activeElement;
  if (TALL.matches) $("#truck .tktools").after(b);
  else $("#truck .tkhead .dclose").before(b);
  if (on) on.focus({ preventScroll: true });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTruck() {
  loadKept();
  wireOurs(() => truckShown() && renderTruck());
  wirePlans({
    planNow,
    draw: () => truckShown() && renderTruck(),
    turned: () => {
      if (loadingOn()) return renderTruck();
      startOver();
      $("#truck").scrollTop = $("#tkSide").scrollTop = 0;
      renderTruck({ still: false });
    },
  });
  wireTrip({ planNow, draw: () => truckShown() && renderTruck() });
  placePlanBtns();
  TALL.addEventListener("change", placePlanBtns);
  dlgStays.truck = () => truckShown() && !mayLeave();
  dlgClosed.truck = () => {
    setMoving(false);
    leaveOurs();
    leaveSaved();
    leaveTrip();
    stopLoading();
    leaveLook();
    $("#pick").inert = false;
    // The pick list may have been drawn again meanwhile, its Plan truck button with it (or gone: nothing left to pick).
    ($('#pickBody [data-pk="truck"], #pickBody [data-pk="plans"]') || $("#pick .dclose")).focus({
      preventScroll: true,
    });
  };
  $("#truck").addEventListener("click", e => {
    const b = e.target.closest("[data-tload], [data-tshow], [data-tmove], [data-tby], [data-tplace]");
    if (!b || (loadingOn() && !b.dataset.tshow)) return; // the plan stays as it is while loading
    if (b.dataset.tplace) return void ((movingOn() || enterMoving()) && place(b.dataset.tplace));
    if (b.dataset.tload && tapped(b.dataset.tload)) return;
    if (b.dataset.tmove) moveStop(planNow().stops, b.dataset.tstop, +b.dataset.tmove);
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
    if (truckShown()) return; // changes not saved, and staying
    closeDlg("pick");
    goToItem(id);
  });
  for (const b of $("#tkPanels").querySelectorAll("[data-tkclose]")) b.addEventListener("click", closePanel);
  $("#tkStart").addEventListener("click", pressStart);
  $("#tkOver").addEventListener("click", () => {
    if (!mayLoad(planNow(), "Start over? What is marked as loaded is forgotten.")) return;
    forgetLoading();
    enterSteps();
  });
  $("#tkPrint").addEventListener("click", printSheet);
  $("#tkMove").addEventListener("click", enterMoving);
  $("#tkDone").addEventListener("click", leaveMoving);
  wireMoving({
    planNow,
    draw: () => truckShown() && renderTruck(),
    pick: id => {
      TK.picked = id;
      renderTruck();
    },
    picked: () => TK.picked,
  });
  wireSideDoor(() => renderTruck());
  wireAxles({ planNow, draw: () => truckShown() && renderTruck() });
  wireLoading({ planNow, draw: renderTruck, stop: leaveSteps });
  // Esc with a panel, Choose or Enter weights open closes only that, and while loading or moving items it goes back to the plan. Heard before
  // the page's own Esc, which closes the truck page.
  addEventListener(
    "keydown",
    e => {
      if (!$("#guide").hidden) return; // the guide is open over the page: the keys are its own
      const panel = panelOpen();
      if (truckShown()) movingKey(e);
      if (
        e.key !== "Escape" ||
        !truckShown() ||
        !(panel || TK.choose || enteringWeights() || loadingOn() || movingOn())
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (loadingOn()) return leaveSteps();
      if (panel) return closePanel();
      if (movingOn() && movingEsc()) return;
      if (enteringWeights()) {
        closeWeights();
        renderTruck();
        return $("#tkEnter").focus({ preventScroll: true });
      }
      if (movingOn() && !TK.choose) return leaveMoving();
      TK.choose = false;
      renderTruck();
      $("#tkChoose").focus({ preventScroll: true });
    },
    true,
  );
  wireLook(drawAgain);
  new ResizeObserver(drawAgain).observe($("#tkDraw"));
  // The title's bar grows when the line under it wraps: the picked item's bar stays right under it (src/truck.css).
  const head = $("#truck .tkhead");
  new ResizeObserver(() => $("#truck").style.setProperty("--tkhead", `${head.offsetHeight}px`)).observe(head);
}
