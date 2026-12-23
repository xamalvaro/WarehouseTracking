// Pins (FP:2, ADR 0014): placing, moving and showing where a load stands on the floor plan.
import { viewBox, feetPerUnit } from "../../layout.js";
import { pinRefusal, pinBox } from "../../pin.js";
import * as Editor from "../../editor.js";
import { onOther, cleanNote } from "../../model.js";
import { ME, $, esc, plural, toast } from "../base/dom.js";
import { ITEMS_L } from "../base/racks-drawn.js";
import { itemName, needsAttn } from "../base/items.js";
import { RISE, leanAt, raisedNow, loadSides } from "./raised-map.js";
import { TOP } from "./floor-plan.js";
import { drawPlan } from "./overview.js";
import { filtering, matchF } from "../aisle/filters.js";
import { st, LOG, SC } from "../base/state.js";
import { stageIntoView, backToOverview } from "../aisle/open-views.js";
import { leaveFloorView } from "./floor-view.js";
import { FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { whereText } from "../base/places.js";
import { snap, undoLast } from "../items/moves.js";
import { changed } from "../data/redraw.js";
import { floorOf, pinnedOf } from "../base/floor-places.js";
import { floorRoom, looksFull, fullWords, putOnFloor } from "../items/floor-loads.js";
import { closeScan } from "../scan/scan-sheet.js";
import { HIST_MAX } from "../items/item-details.js";
import { openFloor, closeFloor } from "../items/floor-load-popup.js";
import { leaveSettings } from "../settings/settings.js";

// A load On the floor – other may have a pin: where on the floor plan it stands. Optional; the floor note stays
// required. Placing: on a phone, tap the rough area (the plan zooms in), then tap the spot; on a computer, click the
// spot, then drag the pin to adjust. Each placing is one Undo step. Esc or Cancel before placing keeps the old pin.
const COARSE = matchMedia("(pointer: coarse)");
export const PIN_WORDS = {
  placed: "Pin placed",
  moved: "Pin moved",
  removed: "Pin removed",
  followed: "Pin moved with the floor plan",
};
// PZ: the part of the plan shown zoomed in (placing on a phone, or Show on the map), or null for the whole plan.
export let PZ = null;
// PN: placing a pin (on) or looking at one (look: its id). ids: the loads being pinned; step: "area" (a phone's first
// tap) or "spot"; saved: placed at least once since this placing began (later taps or drags adjust it, no new history);
// why / offer: the last spot refused and why, offer: a floor storage letter to put it in instead.
export const PN = {
  on: false,
  ids: [],
  step: "spot",
  saved: false,
  why: "",
  offer: null,
  look: null,
  drag: null,
  log: null,
  full: null,
};
// Plan units per screen pixel on the overview plan, for marks that must be a size on screen (44 px to tap).
// While the map is hidden (walked into an aisle) it measures 0 wide: its last width on screen stands in, or a pin
// drawn then (an item moved in the aisle redraws it) came back thousands of times its size, covering the whole map.
let planPx = 0;
const unitsPerPx = vb => {
  const w = $("#planwrap").clientWidth;
  if (w) planPx = w;
  return vb.w / (planPx || innerWidth);
};
export function pinBoxes() {
  const fpu = feetPerUnit(ITEMS_L);
  return FLOOR_LOADS.filter(pinnedOf)
    .map(it => ({ it, ...(pinBox(it, it.pin, fpu) || {}) }))
    .filter(b => b.w > 0);
}
// The pinned loads on the plan: each from above at its real size (a measured plan with the building's size), then a
// round marker at its pin with a 44 px tap target that opens its pop-up. While placing, the loads being pinned are
// drawn highlighted; Show on the map rings the one looked at.
export function pinsSvg(vb) {
  // Leaning back (3D) draws the plan smaller: pins grow to keep their 44 px.
  const u = unitsPerPx(vb) * (raisedNow() ? 1.3 : 1),
    fpu = feetPerUnit(ITEMS_L);
  let bodies = "",
    marks = "";
  for (const it of FLOOR_LOADS.filter(pinnedOf)) {
    const b = pinBox(it, it.pin, fpu),
      on = (PN.on && PN.ids.includes(it.id)) || PN.look === it.id,
      { x, y } = it.pin;
    // In 3D the load stands up like one in floor storage: its sides, its top lifted by its height (a stacked one shows
    // its own height only: what it sits on isn't known).
    if (b) {
      const z = { z0: 0, z1: Math.max(2, RISE * (it.h || 0)) },
        k = leanAt(b);
      bodies +=
        loadSides(b, z, TOP[it.type] || TOP.pallet) +
        `<g class="lift" style="--lx:${(k * z.z1).toFixed(2)}px;--ly:${(-z.z1).toFixed(2)}px"><rect class="p-fload p-pinload${it.stacked ? " stk" : ""}" x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" rx="${Math.min(0.6, b.w / 4).toFixed(2)}" fill="${TOP[it.type] || TOP.pallet}"/></g>`;
    }
    marks +=
      `<g class="pin${on ? " on" : ""}${filtering() && matchF(it) ? " match" : ""}" data-pin="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(itemName(it))}, pinned ${esc(cleanNote(it.floorNote))}">` +
      `<circle class="p-pinhit" cx="${x}" cy="${y}" r="${(22 * u).toFixed(2)}"/>` +
      (on
        ? `<circle class="p-pinring" cx="${x}" cy="${y}" r="${(15 * u).toFixed(2)}" style="stroke-width:${(3 * u).toFixed(2)}px"/>`
        : "") +
      `<circle class="p-pin${needsAttn(it) ? " attn" : ""}" cx="${x}" cy="${y}" r="${(7 * u).toFixed(2)}" style="stroke-width:${(2 * u).toFixed(2)}px"><title>${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</title></circle></g>`;
  }
  return bodies + marks;
}
// The part of the plan around p that a phone's first tap zooms to: a quarter of the plan across, kept inside it.
function zoomAround(p) {
  const all = viewBox(ITEMS_L),
    w = all.w / 4,
    h = all.h / 4,
    c = (v, lo, span, len) => Math.max(lo, Math.min(v - len / 2, lo + span - len));
  return { x: c(p.x, all.x, all.w, w), y: c(p.y, all.y, all.h, h), w, h };
}
function planPt(e) {
  const svg = $("#planwrap svg"),
    q = svg.createSVGPoint();
  q.x = e.clientX;
  q.y = e.clientY;
  return q.matrixTransform(svg.getScreenCTM().inverse());
}
// Out of an aisle or floor view to the overview plan, where pins are placed and shown.
async function toOverview() {
  leaveSettings();
  if (st.view === "fv") leaveFloorView();
  else if (st.view === "av") await backToOverview();
  return st.view === "ov";
}
export async function startPin(ids) {
  ids = ids.filter(id => onOther(findAny(id)));
  if (!ids.length || st.busy) return;
  if (Editor.editing()) return toast("Save or cancel your floor plan changes first.");
  if (!$("#floorDlg").hidden) closeFloor();
  if (!$("#scan").hidden) closeScan();
  if (!(await toOverview())) return;
  const it = findAny(ids[0]);
  Object.assign(PN, {
    on: true,
    ids,
    saved: false,
    why: "",
    offer: null,
    look: null,
    drag: null,
    log: null,
    full: null,
  });
  // A phone taps the rough area first; with a pin already there, it starts zoomed in on it.
  PN.step = COARSE.matches && !pinnedOf(it) ? "area" : "spot";
  PZ = COARSE.matches && pinnedOf(it) ? zoomAround(it.pin) : null;
  $("#planwrap").classList.add("pinning");
  stageIntoView();
  drawPlan();
  pinBar();
  $("#pinbar .btn")?.focus({ preventScroll: true });
}
export function endPin(say) {
  Object.assign(PN, {
    on: false,
    ids: [],
    saved: false,
    why: "",
    offer: null,
    look: null,
    drag: null,
    log: null,
    full: null,
  });
  PZ = null;
  $("#planwrap").classList.remove("pinning");
  $("#pinbar").hidden = true;
  $("#pinbar").innerHTML = "";
  drawPlan();
  if (say) toast(say);
}
// Show on the map: the plan zooms in on the pin and rings it; Whole plan goes back.
export async function lookAtPin(id) {
  const it = findAny(id);
  if (!pinnedOf(it) || Editor.editing() || !(await toOverview())) return;
  if (PN.on) endPin();
  PN.look = id;
  PZ = zoomAround(it.pin);
  stageIntoView();
  drawPlan();
  pinBar();
  $("#pinbar [data-pinact]")?.focus({ preventScroll: true });
}
function pinBar() {
  const bar = $("#pinbar"),
    it = findAny(PN.on ? PN.ids[0] : PN.look),
    name = PN.on && PN.ids.length > 1 ? plural(PN.ids.length, "load", "loads") : it ? itemName(it) : "";
  let h;
  if (PN.look) {
    h = `<p><b>${esc(name)}</b> · ${esc(cleanNote(it?.floorNote))}</p><div class="btns"><button class="btn" type="button" data-pinact="open">Open it</button><button class="btn" type="button" data-pinact="whole">Whole plan</button></div>`;
  } else {
    const say = PN.why
      ? `<p class="msg bad" role="alert">${esc(PN.why)}${PN.full ? "" : PN.offer ? ` Put it in Floor ${esc(PN.offer)} instead?` : " Choose a walkway, a stage zone or open floor."}</p>`
      : "";
    const ask = PN.saved
      ? COARSE.matches
        ? "Pin placed. Tap again to move it."
        : "Pin placed. Drag it to adjust."
      : PN.step === "area"
        ? "Tap the rough area where it is: the plan zooms in."
        : COARSE.matches
          ? "Now tap the spot where it is."
          : "Click the spot where it is.";
    h =
      `<p><b>Pin ${esc(name)}</b> · ${esc(cleanNote(it?.floorNote))}</p><p class="legend" aria-live="polite">${ask}</p>${say}<div class="btns">` +
      (PN.offer
        ? `<button class="btn go" type="button" data-pinact="floor">${PN.full === PN.offer ? "Put it there anyway" : `Put it in Floor ${esc(PN.offer)}`}</button>`
        : "") +
      (PN.saved ? `<button class="btn go" type="button" data-pinact="done">Done</button>` : "") +
      `<button class="btn" type="button" data-pinact="cancel">Cancel</button>` +
      `</div>`;
  }
  bar.innerHTML = h;
  bar.hidden = false;
}
// A pin placed or moved at p, for every load being pinned that is still On the floor – other. The first placing is
// one Undo step and one history line ("Pin placed" or "Pin moved"); later adjusting only moves it. Last seen: now.
function savePin(p) {
  const at = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 },
    now = Date.now(),
    moves = [];
  for (const id of PN.ids) {
    const it = findAny(id);
    if (!it || !onOther(it) || it.shippedAt) continue;
    if (!PN.saved) {
      moves.push({ id, from: snap(it) });
      (it.hist = it.hist || []).push({
        from: whereText(it),
        to: whereText(it),
        what: pinnedOf(it) ? "moved" : "placed",
        by: ME(),
        t: now,
        how: "pin",
      });
      if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
    }
    it.pin = at;
    it.seenAt = now;
  }
  if (!PN.saved && !moves.length) return endPin("It isn't on the floor – other any more: nothing to pin.");
  if (moves.length) LOG.push((PN.log = { kind: "move", moves, t: now }));
  PN.saved = true;
  changed();
}
function pinAt(p) {
  if (PN.step === "area") {
    PZ = zoomAround(p);
    PN.step = "spot";
    drawPlan();
    return pinBar();
  }
  const r = pinRefusal(ITEMS_L, p);
  Object.assign(PN, { why: r ? r.why : "", offer: r && r.floor && floorOf(r.floor) ? r.floor : null, full: null });
  if (!r) savePin(p);
  if (PN.on) {
    drawPlan();
    pinBar();
  }
}
// Cancel or Esc keeps the old pin (or none): a pin placed since this placing began is taken back, if that placing is
// still the last change made on this phone; otherwise it stays, and Undo is left to the change made since.
function cancelPin() {
  if (!PN.saved) return endPin();
  if (LOG.at(-1) === PN.log) {
    undoLast();
    return endPin("Cancelled: the pin is back as it was.");
  }
  endPin("The pin stays: something else changed since it was placed.");
}
// Remove pin, from the pop-up: one Undo step, "Pin removed" in its history. The note stays.
export function removePin(ids) {
  const moves = [],
    now = Date.now();
  for (const id of ids) {
    const it = findAny(id);
    if (!pinnedOf(it)) continue;
    moves.push({ id, from: snap(it) });
    it.pin = null;
    (it.hist = it.hist || []).push({
      from: whereText(it),
      to: whereText(it),
      what: "removed",
      by: ME(),
      t: now,
      how: "pin",
    });
    if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  }
  if (moves.length) LOG.push({ kind: "move", moves, t: now });
  changed();
  return moves;
}
// The pins' 44 px tap targets are worked out from the plan's size on screen: drawn again when it changes (a phone
// turned sideways).
let pinResize = 0;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePins() {
  // Taps on the plan while placing go to the pin, not to racks or floor storage under it.
  $("#planwrap").addEventListener(
    "click",
    e => {
      if (!PN.on || !e.target.closest("svg")) return;
      e.stopPropagation();
      e.preventDefault();
      if (PN.drag) return; // the end of a drag (pointerup) already placed it
      pinAt(planPt(e));
    },
    true,
  );
  // On a computer, the placed pin is dragged to adjust it.
  $("#planwrap").addEventListener("pointerdown", e => {
    const g = PN.on && PN.saved && e.pointerType === "mouse" && e.target.closest(".pin.on");
    if (!g) return;
    e.preventDefault();
    PN.drag = { g, x0: e.clientX, y0: e.clientY, moved: false };
    g.setPointerCapture?.(e.pointerId);
  });
  $("#planwrap").addEventListener("pointermove", e => {
    const d = PN.drag;
    if (!d) return;
    const dx = e.clientX - d.x0,
      dy = e.clientY - d.y0;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    d.g.style.transform = `translate(${dx * unitsPerPx(PZ || viewBox(ITEMS_L))}px,${dy * unitsPerPx(PZ || viewBox(ITEMS_L))}px)`;
  });
  $("#planwrap").addEventListener("pointerup", e => {
    const d = PN.drag;
    if (!d) return;
    const p = planPt(e);
    if (d.moved) pinAt(p);
    else drawPlan();
    // The click that follows this pointerup is the same press: let it pass once, then clear.
    setTimeout(() => (PN.drag = null), 0);
  });
  $("#pinbar").addEventListener("click", e => {
    const b = e.target.closest("[data-pinact]");
    if (!b) return;
    const a = b.dataset.pinact;
    if (a === "whole") return endPin();
    if (a === "open") {
      const id = PN.look;
      endPin();
      return openFloor([id], "load");
    }
    if (a === "cancel") return cancelPin();
    if (a === "done") return endPin(PN.ids.length > 1 ? "Pins placed." : "Pin placed.");
    if (a === "floor") {
      const code = PN.offer,
        ids = PN.ids.slice(),
        r = floorRoom(code, ids);
      // As Put it here does (BA:4b): a floor storage that looks full warns first; Put it there anyway confirms only that
      // warning (standard 24): another spot tapped since asks again.
      if (looksFull(r) && PN.full !== code) {
        PN.full = code;
        PN.why = fullWords(code, r);
        pinBar();
        return $('#pinbar [data-pinact="floor"]')?.focus({ preventScroll: true });
      }
      const moved = putOnFloor(ids, code, "screen");
      SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
      changed();
      endPin(moved.length ? `Put in Floor ${code}.` : "");
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !(PN.on || PN.look)) return;
    // Only when nothing else has the key: a sheet, a dialog or the search list closes first.
    if (["#floorDlg", "#scan", "#count", "#pick", "#today", "#guide", "#res"].some(q => $(q) && !$(q).hidden)) return;
    if (PN.on) cancelPin();
    else endPin();
  });
  addEventListener("resize", () => {
    clearTimeout(pinResize);
    pinResize = setTimeout(() => {
      if (st.view === "ov" && !st.busy && !Editor.editing() && FLOOR_LOADS.some(pinnedOf)) drawPlan();
    }, 150);
  });
}
