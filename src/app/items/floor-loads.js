// Putting loads on the floor (BA:4b, ADR 0011), their notes, and Still here?.
import { floorUse } from "../../space.js";
import { onFloor, onOther, OTHER, NOTE_MAX, cleanNote } from "../../model.js";
import { ME, $, esc, plural } from "../base/dom.js";
import { ITEMS_L } from "../base/racks-drawn.js";
import { itemName } from "../base/items.js";
import { counted } from "../map/overview.js";
import { LOG, SC } from "../base/state.js";
import { findAny } from "../base/item-lists.js";
import { whereText, parseCode } from "../base/places.js";
import { snap, restore } from "./moves.js";
import { changed } from "../data/redraw.js";
import { floorOf, floorTitle, floorLoads, loadsOn, OTHER_NAME, putWhere } from "../base/floor-places.js";
import { renderScan } from "../scan/scan-sheet.js";
import { addHist, HIST_MAX } from "./item-details.js";

// The last notes used there: the 5 newest different notes on loads there now, from every phone.
function recentNotes() {
  const seen = new Set(),
    out = [];
  for (const i of loadsOn(OTHER).sort((a, b) => b.t - a.t)) {
    const n = cleanNote(i.floorNote),
      k = n.toLowerCase();
    if (!n || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
    if (out.length >= 5) break;
  }
  return out;
}
// The note box, "Where on the floor?", with the last notes as one-tap buttons. ctx: who handles it (scan, floor,
// count). One note box is open at a time (NOTE.ctx): what's typed in it survives a redraw, emptied too (NOTE.draft,
// null until typed in), and what's wrong with it is said under it (NOTE.err).
export let NOTE = { ctx: null, draft: null, err: "" };
export const noteOpen = ctx => (NOTE = { ctx, draft: null, err: "" });
export function noteForm(ctx, go = "Put it here", value = "", pin = false) {
  const mine = NOTE.ctx === ctx,
    v = mine && NOTE.draft !== null ? NOTE.draft : value,
    err = mine ? NOTE.err : "",
    recent = recentNotes();
  return `<form class="form flnote" data-note="${ctx}" novalidate><label>Where on the floor?<input name="floorNote" type="text" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="by Dock 2" value="${esc(v)}"${err ? ` aria-invalid="true" aria-describedby="noteErr"` : ""}></label>${err ? `<p class="msg bad" id="noteErr" style="margin:0">${esc(err)}</p>` : ""}${
    recent.length
      ? `<p class="legend" style="margin:6px 0 0">Or tap one used lately:</p><div class="btns notes">${recent.map(n => `<button class="btn" type="button" data-notepick="${esc(n)}">${esc(n)}</button>`).join("")}</div>`
      : ""
  }<div class="btns"><button class="btn go" type="submit">${go}</button>${pin ? `<button class="btn" type="button" data-notepin>Put it here and add pin</button>` : ""}<button class="btn" type="button" data-notecancel>Cancel</button></div></form>`;
}
// A note box's answer: the note, or "" with what's wrong said under the box. A label's code isn't a note: a scanner
// gun types into the box that has the cursor and presses Enter (review 2026-12-09), so the next item scanned after
// F-OTHER would otherwise be saved as where the first one is.
export function noteFrom(form, picked) {
  const raw = picked ?? form.floorNote.value,
    n = cleanNote(raw);
  NOTE.ctx = form.dataset.note;
  if (n && parseCode(n)) {
    Object.assign(NOTE, {
      draft: "",
      err: `That's a label, not where it is. Type where it is on the floor, like "by Dock 2".`,
    });
    return "";
  }
  NOTE.err = n ? "" : `Type where it is on the floor, like "by Dock 2".`;
  if (n) NOTE.draft = null;
  return n;
}
// Room in a floor storage for these items: free sq ft without them (null until the building's size is entered) and
// what they need (length × width). Items already on it don't count twice.
export function floorRoom(code, ids) {
  // On a sketch floor plan no floor storage has a size (SU:3b), so nothing looks full.
  const row = floorUse(counted(ITEMS_L), floorLoads(ids)).storage.find(f => f.code === code),
    need = ids
      .map(findAny)
      .filter(Boolean)
      .reduce((t, i) => t + (i.l * i.w) / 144, 0);
  // Whole square feet, as the Space card shows them: its rounded sq ft less its rounded used.
  return {
    free: row && row.sqft !== null ? Math.round(row.sqft) - Math.round(row.used) : null,
    need: Math.round(need),
  };
}
export const looksFull = r => r.free !== null && r.need > r.free;
export const fullWords = (code, r) =>
  `Floor ${code} looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free, this needs ${r.need.toLocaleString("en-US")}.`;
export function putOnFloor(ids, code, how, note) {
  const moves = [],
    t0 = Date.now();
  // A millisecond apart, in the order they were carried: the floor view draws them in that order (BA:5).
  ids.forEach((id, n) => {
    const it = findAny(id);
    if (!it) return; // a shipped one that came back (in hand) goes on the floor too, as on a rack
    const from = snap(it),
      fw = whereText(it);
    restore(it, { where: "floor", floor: code, floorNote: note, by: ME(), t: t0 + n });
    addHist(it, fw, how);
    moves.push({ id, from });
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  return moves;
}
// A new note for loads on the floor – other (Change note in the pop-up), written in its history like a move (it is
// one, on the floor), with who and when. Undo puts the old one back.
export function setNote(ids, note) {
  const moves = [];
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onOther(it) || it.floorNote === note) return;
    const fw = whereText(it),
      now = Date.now();
    moves.push({ id, from: snap(it) });
    // Someone is looking at it: last seen now too (FP:1).
    Object.assign(it, { floorNote: note, by: ME(), t: now, seenAt: now });
    addHist(it, fw, "screen");
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  changed();
  return moves;
}
// Still here? (FP:1): someone found the load where its note says. Last seen becomes now, written in its history
// ("Still here, by Dock 2"); it isn't a move, so who moved it last and when stay. Undo puts the old last seen back.
export function stillHere(ids) {
  const moves = [];
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onOther(it) || it.shippedAt) return;
    moves.push({ id, from: snap(it) });
    it.seenAt = Date.now();
    (it.hist = it.hist || []).push({
      from: whereText(it),
      to: whereText(it),
      what: it.floorNote,
      by: ME(),
      t: it.seenAt,
      how: "seen",
    });
    if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  changed();
  return moves;
}
// Not found (FP:1): flagged as Needs attention, as a count does, saying where it was looked for and when.
export function notFound(id) {
  const it = findAny(id);
  if (!it || !onOther(it)) return "";
  const day = new Date().toLocaleDateString([], { month: "short", day: "numeric" });
  // Undo puts the flag and the note back as they were (the note may hold something else worth keeping).
  LOG.push({ kind: "flag", moves: [], flags: [{ id, flag: it.flag, note: it.note }], t: Date.now() });
  it.flag = true;
  it.note = `Not found ${cleanNote(it.floorNote)} on ${day}`;
  changed();
  return it.note;
}
// Stacked on another load (or not): takes no floor of its own.
export function setStacked(ids, on) {
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onFloor(it)) return;
    if (on) it.stacked = true;
    else delete it.stacked;
  });
  changed();
}
export function onFloorLabel(code) {
  if (code === OTHER) {
    if (!SC.carry.length) {
      SC.view = {
        type: "info",
        text: `${OTHER_NAME}: ${plural(loadsOn(OTHER).length, "load", "loads")}. To put something here, scan the item first, then this label.`,
      };
      return renderScan();
    }
    // Asks where on the floor first (a note is required).
    noteOpen("scan");
    SC.view = { type: "floornote", ids: SC.carry.slice() };
    renderScan();
    return $('#sstate [name="floorNote"]')?.focus({ preventScroll: true });
  }
  const f = floorOf(code);
  if (!f) {
    SC.view = {
      type: "bad",
      big: "That floor storage label is out of date",
      text: `Floor ${code} isn't on the floor plan any more. Take the label down.`,
    };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = {
      type: "info",
      text: `${floorTitle(f)}: ${plural(loadsOn(code).length, "load", "loads")} here. To put something here, scan the item first, then this label.`,
    };
    return renderScan();
  }
  doFloor(SC.carry.slice(), code, false);
}
export function doFloor(ids, code, anyway, note) {
  const r = code === OTHER ? { free: null } : floorRoom(code, ids);
  if (!anyway && looksFull(r)) {
    SC.view = { type: "floorfull", ids, code, text: fullWords(code, r) };
    return renderScan();
  }
  const moved = putOnFloor(ids, code, "scan", note);
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  SC.view = moved.length
    ? {
        type: "ok",
        big: `Put ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))} ${putWhere(code, note)}`,
        text: "",
        undo: true,
        stack: moved.map(m => m.id),
      }
    : null;
  changed();
}
