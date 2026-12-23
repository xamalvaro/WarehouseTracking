// A floor load's pop-up, and choosing a floor storage (BA:4b).
import { quick } from "../../motion.js";
import { onFloor, onOther, OTHER, cleanNote, stillHereDue, stillHereWords } from "../../model.js";
import { supplyButton } from "../../supplies.js";
import { $, esc, RM, plural, toast, lockPage } from "../base/dom.js";
import { itemName, typeName, problems, needsAttn } from "../base/items.js";
import { placeText } from "../base/places.js";
import { noSizeWords } from "../map/overview.js";
import { st, SC } from "../base/state.js";
import { findAny } from "../base/item-lists.js";
import { undoLast, delItemBtn } from "./moves.js";
import { changed } from "../data/redraw.js";
import { carryAdd } from "../scan/scan.js";
import { floorStorages, floorTitle, loadsOn, OTHER_NAME, putWhere, pinnedOf } from "../base/floor-places.js";
import {
  NOTE,
  noteOpen,
  noteForm,
  noteFrom,
  floorRoom,
  looksFull,
  fullWords,
  putOnFloor,
  setNote,
  stillHere,
  notFound,
  setStacked,
  doFloor,
} from "./floor-loads.js";
import { openScan, renderScan } from "../scan/scan-sheet.js";
import { printOne } from "../scan/print-labels.js";
import { damageBox, holdHtml } from "./item-details.js";
import { closeQuick } from "../aisle/drag-item.js";
import { openSpot } from "./find-spot.js";
import { startPin, lookAtPin, removePin } from "../map/pins.js";
import { CT, renderCount, ctFix } from "../lists/count.js";
import { PL, togglePick } from "../lists/pick-list.js";

// A load on the floor is tapped in its floor view (BA:5), or found by search: tapping it opens this pop-up.
// mode "load": one load's menu. mode "choose": Put on the floor, choosing a floor storage for ids (or On the floor –
// other). mode "note": where on the floor – other, before putting ids there. mode "renote": Change note (BA:4c).
// FD.warn: the letter whose "looks full" warning is showing. FD.done: just put on the floor here (Undo, Stacked).
// FD.moveIt: Move it was tapped on Still here? (FP:1): the question is put away for this opening of the pop-up.
export const FD = { ids: [], mode: "load", warn: null, done: null, moveIt: false };
let floorOpener = null;
export function openFloor(ids, mode) {
  closeQuick();
  Object.assign(FD, { ids: ids.slice(), mode, warn: null, done: null, moveIt: false });
  if (!FD.ids.length) return;
  floorOpener = document.activeElement;
  $("#floorDlg").hidden = false;
  lockPage(true);
  renderFloor();
  if (!RM.matches && !quick())
    $("#floorbox").animate(
      [
        { transform: "scale(.97)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
  $("#floorClose").focus({ preventScroll: true });
}
export function closeFloor() {
  $("#floorDlg").hidden = true;
  lockPage(false);
  if (floorOpener && floorOpener.isConnected && floorOpener.focus) floorOpener.focus({ preventScroll: true });
  // Opened from the floor view's list, redrawn since: back to that load's row.
  else if (st.view === "fv" && FD.ids[0])
    $(`#fvList [data-fload="${CSS.escape(FD.ids[0])}"]`)?.focus({ preventScroll: true });
}
export function renderFloor() {
  const its = FD.ids.map(findAny).filter(Boolean),
    it = its[0];
  if (!it) return closeFloor(); // gone (deleted on another phone)
  if (FD.mode === "load" && !onFloor(it)) {
    // Moved off the floor, here or on another phone.
    $("#floorTitle").textContent = "On the floor";
    $("#floorBody").innerHTML =
      `<p class="legend">${esc(itemName(it))} isn't on the floor any more: ${esc(placeText(it))}.</p>`;
    return;
  }
  if ((FD.mode === "renote" && !onOther(it)) || (FD.mode === "note" && !its.length)) FD.mode = "load";
  const head = `<div class="scard info"><p><b>${esc(its.length > 1 ? plural(its.length, "item", "items") : itemName(it))}</b>${its.length > 1 ? "" : ` · ${esc(typeName(it))}`}<br><small style="color:var(--mist)">${its.length > 1 ? "" : `${it.l} × ${it.w} in · now ${esc(placeText(it))} · label ${esc(it.code.slice(2))}`}</small></p></div>`;
  let h = head;
  if (FD.mode === "note" || FD.mode === "renote") {
    $("#floorTitle").textContent = FD.mode === "note" ? OTHER_NAME : "Change note";
    h += noteForm(
      "floor",
      FD.mode === "note" ? "Put it here" : "Save note",
      FD.mode === "renote" ? it.floorNote : "",
      FD.mode === "note",
    );
  } else if (FD.mode === "choose") {
    $("#floorTitle").textContent = "Put on the floor";
    const all = floorStorages();
    if (!all.length)
      h += `<p class="legend">There's no floor storage on the floor plan. An admin adds one in Edit floor plan (Add › Floor storage).</p>`;
    else
      h += `<p class="rcount" style="margin:14px 0 8px">Choose the floor storage it goes in.</p><ul class="spots">${all
        .map(f => {
          const r = floorRoom(f.code, FD.ids),
            full = looksFull(r),
            n = loadsOn(f.code).length;
          return `<li><span><b>${esc(floorTitle(f))}</b><small>${plural(n, "load", "loads")} · ${r.free === null ? noSizeWords() : full ? `looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free` : `${r.free.toLocaleString("en-US")} sq ft free`}</small></span><button class="btn go" type="button" data-flput="${f.code}">Put it here</button></li>${
            FD.warn === f.code
              ? `<li class="flwarn"><div class="scard bad"><b class="big">${esc(fullWords(f.code, r))}</b><div class="btns"><button class="btn go" type="button" data-flput="${f.code}" data-anyway="1">Put it there anyway</button><button class="btn" type="button" data-fl="nowarn">Cancel</button></div></div></li>`
              : ""
          }`;
        })
        .join("")}${otherRow(FD.ids)}</ul>`;
    if (!all.length) h += `<ul class="spots">${otherRow(FD.ids)}</ul>`;
  } else {
    $("#floorTitle").textContent = "On the floor";
    h += FD.done
      ? `<div class="scard ok"><b class="big">✓ ${esc(FD.done)}</b><div class="btns"><button class="btn" type="button" data-fl="undo">Undo</button></div></div>`
      : "";
    // Still here? (FP:1): not seen for 2 days. Move it puts the question away and goes to the usual move choices.
    if (stillHereDue(it) && !FD.moveIt)
      h += `<div class="scard bad stillq"><b class="big">Still here?</b><p>${esc(stillHereWords(it).replace(/^Still here\? /, ""))}. Is it still there?</p><div class="btns"><button class="btn go" type="button" data-fl="seen">Still here</button><button class="btn" type="button" data-fl="moveit">Move it</button>${it.flag && /^Not found /.test(it.note || "") ? "" : `<button class="btn" type="button" data-fl="notfound">Not found</button>`}</div></div>`;
    h +=
      holdHtml(it) +
      damageBox(it) +
      `<label class="chk flstack"><input type="checkbox" data-fl="stack"${it.stacked ? " checked" : ""}> Stacked on another load</label><p class="legend">A stacked load takes no floor space of its own.</p>` +
      `<div class="btns flbtns"><button class="btn go" type="button" data-fl="pickup">Pick up to scan</button>${onOther(it) ? `<button class="btn" type="button" data-fl="renote">Change note</button>` : ""}${pinButtons(it)}<button class="btn" type="button" data-fl="choose">${onOther(it) ? "Put in floor storage" : "Put on another floor storage"}</button><button class="btn" type="button" data-fl="spot">Find a spot on a rack</button><button class="btn" type="button" data-fl="pick">${PL.ids.includes(it.id) ? "Remove from pick list" : "Add to pick list"}</button><button class="btn" type="button" data-fl="flag">${it.flag ? "Clear attention flag" : "Flag needs attention"}</button><button class="btn" type="button" data-fl="print">Print label</button>${supplyButton(`data-supitem="${esc(it.id)}"`)}${delItemBtn(it)}</div>` +
      (needsAttn(it)
        ? `<p class="legend">Needs attention: ${esc([...problems(it), it.flag ? it.note || "Flagged" : ""].filter(Boolean).join(". "))}.</p>`
        : "");
  }
  $("#floorBody").innerHTML = h;
}
// The pin's buttons in a load's pop-up (FP:2): Add pin, or Show on the map, Move pin and Remove pin once placed.
const pinButtons = it =>
  !onOther(it) || it.shippedAt
    ? ""
    : pinnedOf(it)
      ? `<button class="btn" type="button" data-fl="pinshow">Show on the map</button><button class="btn" type="button" data-fl="pin">Move pin</button><button class="btn" type="button" data-fl="unpin">Remove pin</button>`
      : `<button class="btn" type="button" data-fl="pin">Add pin</button>`;
// The last row of a choice of floor storage: On the floor – other (asks where on the floor next).
export const otherRow = ids =>
  `<li><span><b>${OTHER_NAME}</b><small>${plural(loadsOn(OTHER).filter(i => !ids.includes(i.id)).length, "load", "loads")} · anywhere else on the floor, with a note of where</small></span><button class="btn go" type="button" data-fl="other">Put it here</button></li>`;
// Puts the pop-up's items on a floor storage (a full one warns first), or on the floor – other with a note.
export function floorPut(code, anyway, note) {
  const ids = FD.ids.filter(id => findAny(id));
  if (code !== OTHER && !anyway && looksFull(floorRoom(code, ids))) {
    FD.warn = code;
    renderFloor();
    $("#floorBody [data-anyway]")?.focus({ preventScroll: true });
    return;
  }
  const moved = putOnFloor(ids, code, "screen", note);
  if (!moved.length) return closeFloor(); // gone meanwhile (deleted on another phone)
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  Object.assign(FD, {
    ids: moved.map(m => m.id),
    mode: "load",
    warn: null,
    done: `Put ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))} ${putWhere(code, note)}`,
  });
  // A load put on the floor from an aisle leaves it: the aisle shows nothing selected.
  if (st.view === "av" && moved.some(m => m.id === st.sel)) {
    st.sel = null;
    st.mode = "info";
  }
  changed();
  renderFloor();
  $('#floorBody [data-fl="stack"]')?.focus({ preventScroll: true });
}
// The note box ("Where on the floor?", BA:4c), wherever it is: the scan sheet, the pop-up or a count.
function noteDone(form, picked, pin = false) {
  const ctx = form.dataset.note,
    note = noteFrom(form, picked),
    redraw = { scan: renderScan, floor: renderFloor, count: renderCount }[ctx],
    box = { scan: "#sstate", floor: "#floorBody", count: "#countBody" }[ctx];
  if (!note) {
    redraw();
    return $(`${box} [name="floorNote"]`)?.focus({ preventScroll: true });
  }
  if (ctx === "scan") {
    const ids = (SC.view?.ids || []).filter(id => findAny(id));
    if (ids.length) doFloor(ids, OTHER, true, note);
    // Put it here and add pin (FP:2): the note is saved first (still required), then the pin is placed.
    if (pin && ids.some(id => onOther(findAny(id)))) return startPin(ids);
    $('#sstate [data-sc="stack"]')?.focus({ preventScroll: true });
  } else if (ctx === "floor") {
    if (FD.mode === "note") {
      floorPut(OTHER, true, note);
      if (pin && FD.ids.some(id => onOther(findAny(id)))) startPin(FD.ids.slice());
    } else if (note === FD.noteWas && findAny(FD.ids[0])?.floorNote !== FD.noteWas) {
      // Standard 7: left as it was opened, while another phone changed it: that newer note stays, and is shown.
      const now = findAny(FD.ids[0]).floorNote;
      FD.noteWas = now;
      Object.assign(NOTE, {
        ctx: "floor",
        draft: null,
        err: `The note was changed on another phone to "${now}". Save note again to keep it, or type another.`,
      });
      renderFloor();
      $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
    } else {
      const n = setNote(FD.ids, note).length;
      Object.assign(FD, { mode: "load", done: n ? `Note changed to "${note}"` : null });
      renderFloor();
      $('#floorBody [data-fl="renote"]')?.focus({ preventScroll: true });
    }
  } else if (ctx === "count") ctFix(CT.noteFor, note);
}
function noteCancel(form) {
  const ctx = form.dataset.note;
  noteOpen(null);
  if (ctx === "scan") {
    SC.view = null;
    renderScan();
  } else if (ctx === "floor") {
    FD.mode = FD.mode === "note" ? "choose" : "load";
    renderFloor();
  } else if (ctx === "count") {
    CT.noteFor = null;
    renderCount();
  }
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireFloorLoadPopup() {
  $("#floorClose").addEventListener("click", closeFloor);
  $("#floorDlg").addEventListener("click", e => {
    if (e.target.id === "floorDlg") return closeFloor();
    const put = e.target.closest("[data-flput]");
    if (put) return floorPut(put.dataset.flput, !!put.dataset.anyway);
    const b = e.target.closest("[data-fl]");
    if (!b) return;
    const a = b.dataset.fl,
      it = findAny(FD.ids[0]);
    if (!it) return;
    if (a === "nowarn") {
      FD.warn = null;
      return renderFloor();
    }
    if (a === "stack") {
      setStacked(FD.ids, b.checked);
      renderFloor();
      $('#floorBody [data-fl="stack"]')?.focus({ preventScroll: true });
      return;
    }
    if (a === "undo") {
      undoLast();
      closeFloor();
      toast("Undone: back where it was.");
      return;
    }
    if (a === "choose") {
      Object.assign(FD, { mode: "choose", warn: null, done: null });
      return renderFloor();
    }
    // Still here? (FP:1)
    if (a === "seen") {
      const n = stillHere(FD.ids).length;
      FD.done = n ? `Still here, ${cleanNote(it.floorNote)}` : null;
      renderFloor();
      return $('#floorBody [data-fl="undo"]')?.focus({ preventScroll: true });
    }
    if (a === "moveit") {
      FD.moveIt = true;
      renderFloor();
      return $('#floorBody [data-fl="pickup"]')?.focus({ preventScroll: true });
    }
    if (a === "notfound") {
      const why = notFound(it.id);
      renderFloor();
      if (why) toast(`Flagged: ${why}.`, { undo: true });
      return $('#floorBody [data-fl="flag"]')?.focus({ preventScroll: true });
    }
    if (a === "other" || a === "renote") {
      Object.assign(FD, { mode: a === "other" ? "note" : "renote", warn: null, done: null, noteWas: it.floorNote });
      noteOpen("floor");
      renderFloor();
      return $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
    }
    if (a === "pick") {
      togglePick(it.id);
      return renderFloor();
    }
    if (a === "pin") return startPin(FD.ids.slice(0, 1));
    if (a === "pinshow") {
      closeFloor();
      return lookAtPin(it.id);
    }
    if (a === "unpin") {
      if (removePin([it.id]).length) FD.done = "Pin removed";
      renderFloor();
      return $('#floorBody [data-fl="undo"]')?.focus({ preventScroll: true });
    }
    if (a === "flag") {
      it.flag = !it.flag;
      if (it.flag && !it.note) it.note = "Flagged from the floor";
      changed();
      return renderFloor();
    }
    closeFloor();
    if (a === "pickup") {
      carryAdd(it.id);
      openScan({ camera: true });
    }
    if (a === "spot") openSpot(it.id);
    if (a === "print") printOne(it.id);
  });
  document.addEventListener("submit", e => {
    const f = e.target.closest("form.flnote");
    if (!f) return;
    e.preventDefault();
    noteDone(f);
  });
  document.addEventListener("click", e => {
    const f = e.target.closest("form.flnote");
    if (!f) return;
    const pick = e.target.closest("[data-notepick]");
    if (pick) noteDone(f, pick.dataset.notepick);
    else if (e.target.closest("[data-notepin]")) noteDone(f, undefined, true);
    else if (e.target.closest("[data-notecancel]")) noteCancel(f);
  });
  document.addEventListener("input", e => {
    if (e.target.name === "floorNote") Object.assign(NOTE, { ctx: e.target.form?.dataset.note, draft: e.target.value });
  });
}
