// Moving the truck's items by hand (TP:7): Move items on the truck page. An item is picked, then dragged, or moved with the
// buttons or the arrow keys. From the first move on every place is held (KEPT.held in kept.js) and nothing is packed again
// by itself. Where a move ends up is worked out in src/moves.js, what may stay where in src/packer.js.
import { carried, dropAt, placeIt, putOn, stepTo, turned } from "../../moves.js";
import { $, esc, listWords, plural, toast } from "../base/dom.js";
import { findAny } from "../base/item-lists.js";
import { KEPT, STEPS, begun, saveKept } from "./kept.js";
import { cancel3dDrag } from "./look-3d.js";
import { needsPlace, nameHtml, shortName } from "./left-out.js";
import { setStackOk } from "./stacking.js";
import { putWords } from "./steps.js";
import { wordsFor } from "./van-words.js";

const MV = {
  on: false,
  onto: false, // Put on top was pressed: the next item tapped goes under the picked one
  ask: null, // { id, under }: under isn't marked OK to stack on, and the button to mark it is offered
  say: "", // why the last move couldn't be made
  drag: null, // { id, x, y: where it is held now, in inches, r: what dropping it there would do }
};
let page = { planNow: () => null, draw: () => {}, pick: () => {}, picked: () => null };
export const movingOn = () => MV.on;
const quiet = () => Object.assign(MV, { onto: false, ask: null, say: "" });

// What src/moves.js works with. P: planNow() in truck-page.js.
const loadOf = P => ({ ...P.load, places: P.loads });
const numberOf = (P, id) => P.loads.findIndex(p => p.id === id) + 1;

// ---------- Keeping a move ----------
// places: where everything goes now. hand: the item a person moved. off: why others aren't on the truck any more.
function keep(P, places, { hand, off = {}, mark = null }) {
  const was = KEPT.held,
    byHand = new Set([hand, ...(was?.at || []).filter(p => p.hand).map(p => p.id)]),
    here = new Set(places.map(p => p.id));
  STEPS.push({ held: was, mark });
  if (mark) setStackOk([findAny(mark)], true);
  KEPT.held = {
    at: places.map(({ id, x, y, l, w, turned, on }) => ({ id, x, y, l, w, turned, on, hand: byHand.has(id) })),
    off: Object.fromEntries(
      [...P.left.map(x => [x.it.id, x.why]), ...Object.entries(off)].filter(([id]) => !here.has(id)),
    ),
  };
  saveKept();
}
// How many items a person moved, taken off or placed, of those still here.
export function movedWords(P) {
  if (!KEPT.held) return "";
  const n = KEPT.held.at.filter(p => p.hand && numberOf(P, p.id)).length + P.left.filter(x => x.why === "hand").length;
  return n ? `${plural(n, "item", "items")} moved by hand` : "places kept by hand";
}
function undo() {
  const s = STEPS.pop();
  if (!s) return;
  quiet();
  if (s.mark && findAny(s.mark)) setStackOk([findAny(s.mark)], false);
  KEPT.held = s.held;
  saveKept();
  page.draw();
}
// On the page too, by Not on this truck, when a place can't be held any more (another truck was picked, an item shipped).
// Not once loading has begun: that plan stays.
export const offerPack = P => !!KEPT.held && !MV.on && !begun(KEPT.loading) && P.left.some(x => needsPlace(x.why));
// Pressed on the page, the way back is said: Undo is only in Move items.
function packAgain() {
  if (!KEPT.held) return;
  const back = MV.on ? "Undo brings your moves back." : "To bring your moves back, tap Move items, then Undo.";
  if (!confirm(`Pack again? Every item goes back to where it is packed by itself. ${back}`)) return;
  quiet();
  STEPS.push({ held: KEPT.held, mark: null });
  KEPT.held = null;
  saveKept();
  page.draw();
  if (MV.on) return;
  $("#tkMove").focus();
  toast("Packed again. Undo is in Move items.");
}

// ---------- Why a move can't be made ----------
function whyWords(P, { why, other }) {
  const n = numberOf(P, other);
  const words = {
    overlap: "it would overlap another item",
    out: "it would stick out of the truck",
    off: `it would stick out over the edge of ${n}`,
    tall: "it would be higher than the inside of the truck",
    well: "a wheel well is in the way",
    pass: "it is too wide to go past the wheel wells",
    side: "it can't go in there by either door",
    inway: `it would shut in ${n}, which goes by the side door`,
    between: "it is too big to go past the wheel wells",
    turn: "that way round it doesn't go through the door",
    door: "it doesn't go through the door",
    size: "it is too big for the truck",
    weight: "the truck would be over its weight limit",
    noweight: `${n || "it"} has no weight entered`,
    heavy: `${n} would carry more than it weighs`,
    mark: `${n} isn't marked OK to stack on`,
    full: `there is no room for it on ${n}`,
    room: "there is no free place on the floor for it",
    itself: "it can't go on itself or on what it carries",
    under: "what it was on is gone",
  }[why];
  return words && wordsFor(P.truck, words);
}
const lower = s => s[0].toLowerCase() + s.slice(1);
const placeWords = (P, p) => putWords(p, P.truck, numberOf(P, p.on)) + (p.via ? ", in by the side door" : "");

// One move of the picked item. r: from src/moves.js.
function made(P, r, cant, o = {}) {
  const { onto } = MV;
  quiet();
  if (r.places) keep(P, r.places, { hand: r.id, ...o });
  else {
    MV.say = `${cant}: ${whyWords(P, r)}.`;
    MV.onto = onto; // another item can be tapped
  }
  page.draw();
  return !!r.places;
}
const NOWHERE = {
  front: "toward the front wall",
  doors: "toward the doors",
  left: "toward the left wall",
  right: "toward the right wall",
};
function step(way, by = 0) {
  const P = page.planNow(),
    id = page.picked();
  if (!id || MV.drag) return false;
  const r = stepTo(loadOf(P), id, way, by);
  if (r) return made(P, r, "It can't go there");
  quiet();
  MV.say = wordsFor(P.truck, `It can't go farther ${NOWHERE[way]}.`);
  page.draw();
  return false;
}
function turn() {
  const P = page.planNow();
  made(P, turned(loadOf(P), page.picked()), "It can't turn here");
}
function takeOff() {
  const P = page.planNow(),
    id = page.picked(),
    ids = carried(P.loads, id),
    more = ids.length - 1;
  quiet();
  keep(
    P,
    P.loads.filter(p => !ids.includes(p.id)),
    { hand: id, off: Object.fromEntries(ids.map(k => [k, k === id ? "hand" : "under"])) },
  );
  page.pick(null);
  toast(
    `${shortName(findAny(id))} taken off.${more ? ` ${plural(more, "item that was on it needs", "items that were on it need")} a place too.` : ""}`,
  );
}
// An item tapped while Put on top waits for the one to go under. mark: the person pressed Mark it.
function putOnTop(under, mark = false) {
  const P = page.planNow(),
    id = page.picked(),
    r = putOn(loadOf(P), id, under, mark);
  if (r.why !== "mark") return made(P, r, "It can't go on top", { mark: mark ? under : null });
  Object.assign(MV, { ask: { id, under }, say: `${numberOf(P, under)} isn't marked OK to stack on.` });
  page.draw();
}
// Tapped in the drawing or the list, while moving: true when that did something other than pick it.
export function tapped(id) {
  if (!MV.on) return false;
  const picked = page.picked();
  if (MV.onto && picked) {
    if (id !== picked) putOnTop(id);
    return true;
  }
  if (id !== picked) quiet();
  return false;
}
const LOADED = "Some of this plan is loaded already. Press Start over first, then move items.";
export const mayMove = () => !begun(KEPT.loading) || void toast(LOADED);
// Place it, on an item that isn't on the truck.
export function place(id) {
  const P = page.planNow();
  if (!P.load.items.some(it => it.id === id)) return; // shipped just now
  const r = placeIt(loadOf(P), id);
  quiet();
  if (!r.places) return toast(`${shortName(findAny(id))} can't be placed: ${whyWords(P, r)}.`);
  keep(P, r.places, { hand: id });
  page.pick(id);
  const now = page.planNow();
  toast(
    `Placed as ${numberOf(now, id)}: ${lower(
      placeWords(
        now,
        now.loads.find(p => p.id === id),
      ),
    )}.`,
  );
}

// ---------- Dragging: the same for the view from above and 3D ----------
// Starts with the picked item only. Returns the items that move with it, or null.
function dragStart() {
  const P = page.planNow(),
    id = page.picked();
  if (!MV.on || MV.onto || !id || !numberOf(P, id)) return null;
  quiet();
  MV.drag = { id, dx: 0, dy: 0, r: null };
  return carried(P.loads, id);
}
// dx, dy: how far it was dragged, in inches along and across the truck. Returns how far to draw it from its place, flush
// where it would go flush: { dx, dy, dz, bad }.
function dragTo(dx, dy) {
  const P = page.planNow(),
    d = MV.drag,
    p = P.loads.find(q => q.id === d.id);
  if (!p) return { dx: 0, dy: 0, dz: 0, bad: true };
  const r = dropAt(loadOf(P), d.id, p.x + dx, p.y + dy),
    to = r.places?.find(q => q.id === d.id);
  Object.assign(d, { dx, dy, r, to });
  sayFits(P);
  return to ? { dx: to.x - p.x, dy: to.y - p.y, dz: to.z - p.z, bad: false } : { dx, dy, dz: 0, bad: true };
}
// Let go, or (drop false) called off: it goes back.
function dragEnd(drop) {
  const d = MV.drag;
  MV.drag = null;
  if (!d) return;
  const P = page.planNow(),
    p = P.loads.find(q => q.id === d.id);
  // Worked out again: another phone may have changed the plan since the finger last moved.
  const r = drop && p && dropAt(loadOf(P), d.id, p.x + d.dx, p.y + d.dy),
    to = r && r.places?.find(q => q.id === d.id);
  if (!r || (to && to.x === p.x && to.y === p.y && to.on === p.on)) page.draw();
  else made(P, r, "It went back");
}
export const drag3d = { start: dragStart, move: dragTo, end: dragEnd };

const F = { at: null, ids: null, swallow: false }; // a finger or the mouse on the picked item in the view from above
const host = () => $("#tkDraw");
const svgs = () => [...host().querySelectorAll("svg")];
function onPicked(x, y) {
  const r = MV.on && $("svg .tkring", host())?.getBoundingClientRect();
  return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}
// Moves the drawn items without drawing the whole view again: called for each move of the finger, and after the page was
// drawn again under it.
export function paintDrag() {
  if (!F.ids || !MV.drag) return;
  const { planNow } = page,
    { truck, loads } = planNow(),
    p = loads.find(q => q.id === MV.drag.id),
    [top, side] = svgs();
  if (!p || !top) return flatEnd(false);
  const { dx, dy, dz, bad } = dragTo(MV.drag.dx, MV.drag.dy),
    ring = $(".tkringback", top);
  if (!$(".tkfrom", top))
    ring.insertAdjacentHTML(
      "beforebegin",
      `<rect class="tkfrom" x="${p.x + 1}" y="${truck.w - p.y - p.w + 1}" width="${p.l - 2}" height="${p.w - 2}"/>`,
    );
  for (const [svg, move] of [
    [top, `translate(${dx} ${-dy})`],
    [side, `translate(${dx} ${-dz})`],
  ]) {
    for (const id of F.ids) {
      const g = $(`[data-tload="${CSS.escape(id)}"]`, svg);
      if (!g) continue;
      if (svg === top && !g.classList.contains("dragged")) ring.before(g);
      g.classList.add("dragged");
      g.setAttribute("transform", move);
    }
    for (const r of svg.querySelectorAll(".tkring, .tkringback")) r.setAttribute("transform", move);
  }
  top.classList.toggle("bad", bad);
}
function flatEnd(drop) {
  const was = F.ids;
  F.at = F.ids = null;
  if (!was) return;
  host().shown = null; // drawn again whole
  dragEnd(drop);
}
function wireFlat() {
  const el = host();
  // A finger on the picked item moves it, not the page. The tap this would have made is made below.
  el.addEventListener(
    "touchstart",
    e => {
      const t = e.touches[0];
      F.swallow = false;
      if (e.touches.length === 1 && e.cancelable && onPicked(t.clientX, t.clientY)) {
        e.preventDefault();
        F.swallow = true;
      }
    },
    { passive: false },
  );
  el.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button || !onPicked(e.clientX, e.clientY)) return;
    const px = $("svg .tkwall", el).getBoundingClientRect().width / page.planNow().truck.l;
    F.at = { x: e.clientX, y: e.clientY, px, pointer: e.pointerId };
  });
  // On the window: the finger may leave the drawing, and the drawing may be drawn again under it.
  addEventListener("pointermove", e => {
    if (!F.at || e.pointerId !== F.at.pointer) return;
    const dx = e.clientX - F.at.x,
      dy = e.clientY - F.at.y;
    if (!F.ids) {
      if (Math.hypot(dx, dy) < 6) return;
      F.ids = dragStart();
      if (!F.ids) return (F.at = null);
      el.setPointerCapture(e.pointerId);
    }
    Object.assign(MV.drag, { dx: dx / F.at.px, dy: -dy / F.at.px });
    paintDrag();
  });
  addEventListener("pointerup", e => {
    if (!F.at || e.pointerId !== F.at.pointer) return;
    if (F.ids) return flatEnd(true);
    F.at = null;
    const id = F.swallow && document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-tload]")?.dataset.tload;
    if (id && !tapped(id)) page.pick(id);
  });
  addEventListener("pointercancel", e => {
    if (F.at && e.pointerId === F.at.pointer) flatEnd(false);
    F.at = null;
  });
}

// ---------- On screen ----------
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
function sayFits(P) {
  const p = P.loads.find(q => q.id === page.picked()),
    { drag, onto, say } = MV,
    bad = drag ? !!drag.r?.why : !!say;
  $("#tkFits").classList.toggle("bad", bad);
  // Read out once it is let go, not at every inch.
  $("#tkFits").setAttribute("aria-live", drag ? "off" : "polite");
  put(
    "#tkFits",
    esc(
      !p
        ? ""
        : drag?.to
          ? `Fits here: ${lower(placeWords(P, drag.to))}`
          : bad
            ? drag
              ? `It doesn't fit here: ${whyWords(P, drag.r)}. Let go and it goes back.`
              : say
            : onto
              ? "Now tap the item to put it on."
              : placeWords(P, p),
    ),
  );
}
// The bar under the drawing, and the two buttons over it. Drawn with the page.
export function renderMoving(P) {
  if (!MV.on) return;
  const id = page.picked(),
    k = P.loads.findIndex(p => p.id === id),
    it = k >= 0 && findAny(id);
  if (!it) quiet();
  // What was asked about has gone, or was marked meanwhile.
  if (MV.ask && (MV.ask.id !== id || !numberOf(P, MV.ask.under))) quiet();
  $("#tkSub").textContent = [P.truck.name, movedWords(P) || "nothing moved yet"].join(" · ");
  put(
    "#tkMvWhat",
    it
      ? `<b>${k + 1} · </b>${nameHtml(it)}<small>${P.several ? `Stop ${P.stopAt.get(id) + 1} · ` : ""}${it.l} × ${it.w} × ${it.h} in</small>`
      : "<small>Tap an item to pick it, then drag it or use the buttons.</small>",
  );
  sayFits(P);
  $("#tkMark").hidden = !MV.ask;
  $("#tkMoveBar").classList.toggle("on", !!it);
  for (const b of $("#tkMoveBar").querySelectorAll("[data-tway], [data-tact]"))
    b.setAttribute("aria-disabled", String(!it));
  $("#tkOnto").setAttribute("aria-pressed", String(MV.onto));
  $("#tkUndo").setAttribute("aria-disabled", String(!STEPS.length));
  $("#tkRepack").setAttribute("aria-disabled", String(!KEPT.held));
}
// "Stop 1 is behind stop 2": only a warning, for each two stops.
export function behindHtml(P) {
  const pairs = new Map(),
    stop = id => P.stopAt.get(id);
  for (const { id, by } of P.behind)
    for (const q of by) {
      const key = `${stop(id)}/${stop(q)}`,
        x = pairs.get(key) || { a: stop(id), b: stop(q), ids: new Set(), by: new Set() };
      x.ids.add(numberOf(P, id));
      x.by.add(numberOf(P, q));
      pairs.set(key, x);
    }
  const which = (k, ns) => {
    const all = [...ns].sort((a, b) => a - b),
      few = all.length > 8 ? [...all.slice(0, 7), `${all.length - 7} more`] : all;
    return `${esc(P.stops[k].name)} ${all.length === 1 ? "item" : "items"} ${listWords(few)}`;
  };
  return [...pairs.values()]
    .sort((x, y) => x.a - y.a || x.b - y.b)
    .map(
      x =>
        `<p><b>Stop ${x.a + 1} is behind stop ${x.b + 1}</b><small>${which(x.b, x.by)} ${x.by.size === 1 ? "has" : "have"} to come off before ${which(x.a, x.ids)}.</small></p>`,
    )
    .join("");
}
export function showMoving(on) {
  if (MV.drag) callOff();
  MV.on = on;
  if (!on) STEPS.length = 0; // Pack again on the page can be undone once Move items is opened
  quiet();
  $("#truck").classList.toggle("moving", on);
  for (const el of ["#tkDone", "#tkMvTools", "#tkMoveBar"]) $(el).hidden = !on;
}
function callOff() {
  if (F.ids) flatEnd(false);
  else cancel3dDrag();
  if (MV.drag) dragEnd(false);
}
// Esc: what is under way is called off first. True when there was something.
export function movingEsc() {
  if (MV.drag) return (callOff(), true);
  if (!MV.onto) return false;
  quiet();
  page.draw();
  return true;
}
const KEYS = { ArrowLeft: "front", ArrowRight: "doors", ArrowUp: "right", ArrowDown: "left" };
export function movingKey(e) {
  const way = KEYS[e.key];
  if (!way || !MV.on || !page.picked() || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.matches?.("input, textarea, select")) return;
  e.preventDefault();
  if (!e.repeat || e.shiftKey) step(way, e.shiftKey ? 1 : 0);
}

const HOLD = 450, // ms: a long press, which moves it 1 inch
  AGAIN = 160; // and another inch each time this passes, as long as it is held
// An arrow button: pressed, to the next thing; held, inch by inch, all of it one step for Undo.
function wireArrow(b) {
  let t = null,
    held = false;
  const way = b.dataset.tway,
    inch = steps => {
      held = true;
      const went = step(way, 1);
      if (steps && went && STEPS.length > steps) STEPS.length = steps;
      if (went) t = setTimeout(inch, AGAIN, steps || STEPS.length);
    },
    stop = () => clearTimeout(t);
  b.addEventListener("pointerdown", e => {
    held = false;
    stop();
    if (!e.button) t = setTimeout(inch, HOLD, 0);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, stop);
  b.addEventListener("contextmenu", e => e.preventDefault());
  b.addEventListener("click", () => {
    if (!held) step(way);
    held = false;
  });
}
// Taps and what is drawn once at the start. planNow: the plan on the page; draw: draws the page again; pick(id): picks an
// item and draws; picked(): its id. Called by wireTruck.
export function wireMoving(to) {
  page = to;
  wireFlat();
  for (const b of $("#tkMoveBar").querySelectorAll("[data-tway]")) wireArrow(b);
  const does = {
    turn,
    off: takeOff,
    onto: () => {
      const on = !MV.onto;
      quiet();
      MV.onto = on;
      page.draw();
    },
  };
  $("#tkMoveBar").addEventListener("click", e => {
    const b = e.target.closest("[data-tact]");
    if (b && page.picked() && !MV.drag) does[b.dataset.tact]();
  });
  $("#tkMark").addEventListener("click", () => {
    const { ask } = MV;
    $("#tkOnto").focus({ preventScroll: true });
    // Only what was asked: anything else that is wrong now is said, not passed over (standard 24).
    if (ask) putOnTop(ask.under, true);
  });
  $("#tkUndo").addEventListener("click", undo);
  for (const b of ["#tkRepack", "#tkPackAgain"]) $(b).addEventListener("click", packAgain);
}
