// Moving an item in the aisle view: Move, dragging, and the quick actions menu.
import { ME, $, esc, toastUndo, setToastUndo, toast } from "../base/dom.js";
import { FC, faceOfItem } from "../base/racks-drawn.js";
import { dimsOf, levelOf, itemName } from "../base/items.js";
import { placeText, whereText } from "../base/places.js";
import { mark } from "../map/draw-items.js";
import { st, LOG, SC } from "../base/state.js";
import { ensureWin, drawElev, renderSide } from "./aisle.js";
import { placeAt, showGhost } from "./place-item.js";
import { findAny } from "../base/item-lists.js";
import { remoteLater, redrawRemote, changed } from "../data/redraw.js";
import { snap, restore, undoLast } from "../items/moves.js";
import { carryAdd } from "../scan/scan.js";
import { openScan } from "../scan/scan-sheet.js";
import { printOne } from "../scan/print-labels.js";
import { addHist } from "../items/item-details.js";
import { clearFlag, mayClear, openFlag } from "../items/flag.js";
import { openSpot } from "../items/find-spot.js";
import { openFloor } from "../items/floor-load-popup.js";
import { PL, togglePick } from "../lists/pick-list.js";

// One move from the screen: saved, written in the item's history, and undoable.
export function moveTo(id, d) {
  const it = findAny(id);
  if (!it) return;
  const from = snap(it),
    fw = whereText(it);
  restore(it, { where: "rack", ...d, by: ME(), t: Date.now() });
  addHist(it, fw, "screen");
  LOG.push({ kind: "move", moves: [{ id, from }], t: Date.now() });
  SC.carry = SC.carry.filter(x => x !== id);
  if (st.view === "av" && faceOfItem(it) === st.face) {
    st.sel = id;
    st.mode = "item";
  }
  changed();
  const lv = levelOf(it);
  toast(`Moved ${itemName(it)} to ${placeText(it)}.`, {
    undo: true,
  });
}
export function startMove(id) {
  const it = findAny(id);
  if (!it || st.view !== "av") return;
  closeQuick();
  st.moving = id;
  st.draft = dimsOf(it);
  st.place = true;
  st.mode = "place";
  st.sel = null;
  $("#scroller").classList.add("placing");
  drawElev();
  renderSide();
  $("#msg").className = "msg";
  $("#msg").textContent = `Point at a free spot for ${itemName(it)}.`;
}
export function endMove() {
  st.moving = null;
  st.place = null;
  st.mode = "info";
  $("#scroller").classList.remove("placing");
  $("#msg").textContent = "";
}
// Drag an item to move it. Mouse: press and drag. Touch: press and hold, then drag (a quick swipe still scrolls).
// Hold without dragging, or right-click, for quick actions.
export let drag = null,
  noClick = 0,
  noCtx = 0;
const SCR = $("#scroller");
function startDrag(e) {
  const it = findAny(drag.id);
  if (!it) return;
  drag.on = true;
  st.moving = drag.id;
  st.draft = dimsOf(it);
  const g = SCR.querySelector(`.it[data-id="${CSS.escape(drag.id)}"]`);
  if (g) {
    drag.g = g;
    g.classList.add("lifted");
  }
  SCR.classList.add("dragging");
  try {
    SCR.setPointerCapture(drag.pid);
  } catch (_) {}
  showGhost(e);
}
function endDrag(e, drop) {
  try {
    endDrag0(e, drop);
  } finally {
    if (remoteLater && !drag) redrawRemote();
    else ensureWin();
  }
}
function endDrag0(e, drop) {
  const d = drag;
  drag = null;
  if (!d) return;
  clearTimeout(d.timer);
  if (!d.on) return;
  noClick = Date.now();
  if (d.touch) noCtx = noClick;
  SCR.classList.remove("dragging");
  d.g.classList.remove("lifted");
  const q = drop ? placeAt(e) : null,
    gh = $("#ghost");
  if (gh) gh.innerHTML = "";
  st.moving = null;
  const m = $("#msg");
  m.className = "msg";
  m.textContent = "";
  if (d.touch && !d.moved) {
    openQuick(d.id, e.clientX, e.clientY);
    return;
  }
  if (!q) return;
  const it = findAny(d.id);
  if (q.hit) {
    m.className = "msg bad";
    m.textContent = `Can't go there: it would overlap ${itemName(q.hit)}. ${itemName(it)} stayed where it was.`;
    return;
  }
  if (q.lv.id === it.level && q.at === it.at) return;
  if (q.bad) {
    m.className = "msg bad";
    m.textContent = `Can't go there: ${q.bad.charAt(0).toLowerCase()}${q.bad.slice(1)} ${itemName(it)} stayed where it was.`;
    return;
  }
  const F = FC(st.face);
  moveTo(d.id, { rack: F.rack, side: F.side, level: q.lv.id, at: q.at });
}
function openQuick(id, x, y) {
  const it = findAny(id),
    m = $("#qmenu");
  if (!it) return;
  st.sel = id;
  st.mode = "item";
  mark("sel", id);
  renderSide();
  m.dataset.id = id;
  m.innerHTML = `<p class="qh">${esc(itemName(it))}</p><button type="button" role="menuitem" data-q="move">Move</button><button type="button" role="menuitem" data-q="spot">Find a spot</button><button type="button" role="menuitem" data-q="floor">Put on the floor</button><button type="button" role="menuitem" data-q="pickup">Pick up to scan</button>${mayClear(it) ? `<button type="button" role="menuitem" data-q="flag">${it.flag ? "Clear attention flag" : "Flag needs attention"}</button>` : ""}<button type="button" role="menuitem" data-q="print">Print label</button><button type="button" role="menuitem" data-q="addpick">${PL.ids.includes(id) ? "Remove from pick list" : "Add to pick list"}</button>`;
  // Open beside the finger or pointer, never under it.
  m.hidden = false;
  const w = m.offsetWidth,
    h = m.offsetHeight,
    top = y - h - 16 >= 8 ? y - h - 16 : y + 16;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px";
  m.style.top = Math.max(8, Math.min(innerHeight - h - 8, top)) + "px";
  m.querySelector("button").focus({ preventScroll: true });
}
export function closeQuick() {
  $("#qmenu").hidden = true;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireDragItem() {
  $("#toast").addEventListener("click", e => {
    if (e.target.closest("[data-undo]") && toastUndo) {
      const f = toastUndo;
      setToastUndo(null);
      f();
    } else if (e.target.closest("[data-undo]")) {
      const k = LOG.length && LOG[LOG.length - 1].kind;
      undoLast();
      SC.view = null;
      toast(
        k === "count"
          ? "Undone. The flags are cleared and the count is open again."
          : k === "ship"
            ? "Undone. Back on the rack."
            : "Undone. It is back where it was.",
      );
    }
  });
  SCR.addEventListener("pointerdown", e => {
    if (st.place || st.busy || e.button > 0) return;
    const g = e.target.closest(".it");
    if (!g) return;
    drag = {
      id: g.dataset.id,
      g,
      x0: e.clientX,
      y0: e.clientY,
      pid: e.pointerId,
      touch: e.pointerType !== "mouse",
      on: false,
      moved: false,
      last: e,
    };
    if (drag.touch)
      drag.timer = setTimeout(() => {
        if (!drag || drag.on) return;
        try {
          navigator.vibrate && navigator.vibrate(15);
        } catch (_) {}
        startDrag(drag.last);
      }, 400);
  });
  SCR.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.pid) return;
    drag.last = e;
    const d = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.on) {
      if (drag.touch) {
        if (d > 10) {
          clearTimeout(drag.timer);
          drag = null;
        }
        return;
      }
      if (d < 6) return;
      startDrag(e);
    }
    if (d > 10) drag.moved = true;
    const b = SCR.getBoundingClientRect();
    if (e.clientX < b.left + 44) SCR.scrollLeft -= 16;
    else if (e.clientX > b.right - 44) SCR.scrollLeft += 16;
    showGhost(e);
  });
  SCR.addEventListener(
    "touchmove",
    e => {
      if (drag && drag.on) e.preventDefault();
    },
    { passive: false },
  );
  SCR.addEventListener("pointerup", e => {
    if (drag && e.pointerId === drag.pid) endDrag(e, true);
  });
  SCR.addEventListener("pointercancel", e => {
    if (drag && e.pointerId === drag.pid) endDrag(e, false);
  });
  SCR.addEventListener(
    "click",
    e => {
      if (Date.now() - noClick < 400) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true,
  );
  SCR.addEventListener("contextmenu", e => {
    const g = e.target.closest(".it");
    if (!g || st.place) return;
    e.preventDefault();
    if (drag || Date.now() - noCtx < 800) return;
    openQuick(g.dataset.id, e.clientX, e.clientY);
  });
  $("#qmenu").addEventListener("click", e => {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    e.stopPropagation();
    if (Date.now() - noCtx < 450) return;
    const id = $("#qmenu").dataset.id,
      a = b.dataset.q,
      it = findAny(id);
    closeQuick();
    if (a === "move") startMove(id);
    if (a === "spot") openSpot(id);
    if (a === "floor") openFloor([id], "choose");
    if (a === "addpick") {
      togglePick(id);
      renderSide();
    }
    if (a === "print") printOne(id);
    if (a === "pickup") {
      carryAdd(id);
      openScan({ camera: true });
    }
    if (a === "flag") {
      // Its details are open beside the rack: the form asks why there.
      st.more = id;
      if (it.flag) clearFlag(id);
      else openFlag(id);
    }
  });
  $("#qmenu").addEventListener("keydown", e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const b = [...$("#qmenu").querySelectorAll("button")],
      i = b.indexOf(document.activeElement);
    b[(i + (e.key === "ArrowDown" ? 1 : b.length - 1)) % b.length].focus();
  });
  document.addEventListener(
    "pointerdown",
    e => {
      if (!$("#qmenu").hidden && !e.target.closest("#qmenu")) closeQuick();
    },
    true,
  );
}
