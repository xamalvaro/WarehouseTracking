// Finding room, moving, shipping, deleting, and Undo.
import { shipmentsOf } from "../../shipments.js";
import { labelWords } from "../../storage.js";
import { sectionSpan, sectionAt, levelsIn } from "../../racks.js";
import * as Sync from "../../sync.js";
import { misfit, onFloor, onOther, OTHER } from "../../model.js";
import { onHold, holdWhy } from "../base/holds.js";
import { openSupplies } from "../../supplies.js";
import { ME, $, esc, plural, toast } from "../base/dom.js";
import { BY, RK, FC, faceOfItem } from "../base/racks-drawn.js";
import { along, itemName, when } from "../base/items.js";
import {
  ITEMS,
  LOST,
  DELETING,
  SHIPPED,
  needsSpot,
  setNeedsSpot,
  FLOOR_LOADS,
  sortItems,
  findAny,
} from "../base/item-lists.js";
import { byBay } from "../aisle/filters.js";
import { st, LOG, setLog, SC } from "../base/state.js";
import { renderSide } from "../aisle/aisle.js";
import { secCount, whereText } from "../base/places.js";
import { ADMIN } from "../data/from-server.js";
import { SHIP, renderShipped } from "../lists/shipped.js";
import { NS } from "../map/needs-spot.js";
import { changed } from "../data/redraw.js";
import { renderScan, renderInHand } from "../scan/scan-sheet.js";
import { addHist, labelName } from "./item-details.js";
import { FD, closeFloor, renderFloor } from "./floor-load-popup.js";
import { setCT, COUNTS } from "../lists/count.js";
import { PL, renderPick, takeOff } from "../lists/pick-list.js";
import { setSlips } from "../lists/packing-slips.js";

// First free spot in [a,b) on one level of one rack side, keeping 2 in between items.
// more: items not on the map yet, taking room too (an import placing its rows one after another, IW).
export function freeAt(f, lvId, a, b, wd, skip = [], more = []) {
  // On a rack with bays (4A), the first one in a bay: never across an upright.
  for (const [p, q] of byBay(RK(FC(f).rack), [[a, b]])) {
    const x = freeIn(f, lvId, p, q, wd, skip, more);
    if (x != null) return x;
  }
  return null;
}
function freeIn(f, lvId, a, b, wd, skip, more) {
  const F = FC(f);
  let x = a;
  const its = (more.length ? [...ITEMS, ...more] : ITEMS)
    .filter(i => i.rack === F.rack && i.side === F.side && i.level === lvId && !skip.includes(i.id))
    .sort((p, q) => p.at - q.at);
  for (const i of its) {
    const e = i.at + along(i);
    if (e + 2 <= x) continue;
    if (i.at >= x + wd + 2) break;
    x = Math.max(x, e + 2);
  }
  return x + wd <= b ? x : null;
}
export const snap = it => ({
  ...(it.shippedAt
    ? { where: "shipped", shippedAt: it.shippedAt, dock: it.dock }
    : onFloor(it)
      ? {
          where: "floor",
          floor: it.floor,
          floorNote: it.floorNote,
          seenAt: it.seenAt,
          pin: it.pin,
          stacked: !!it.stacked,
          by: it.by,
          t: it.t,
        }
      : !it.rack
        ? { where: "needsSpot" }
        : { where: "rack", rack: it.rack, side: it.side, level: it.level, at: it.at, by: it.by, t: it.t }),
  hl: (it.hist || []).length,
});
function listOf(it) {
  return ITEMS.includes(it)
    ? ITEMS
    : LOST.includes(it)
      ? LOST
      : FLOOR_LOADS.includes(it)
        ? FLOOR_LOADS
        : SHIPPED.includes(it)
          ? SHIPPED
          : needsSpot;
}
export function restore(it, s) {
  if (s.hl != null && it.hist) it.hist.length = Math.min(it.hist.length, s.hl);
  const from = listOf(it);
  from.splice(from.indexOf(it), 1);
  delete it.shippedAt;
  delete it.dock;
  if (s.where === "shipped") {
    // Shipped from the floor keeps its floor letter, as one from a rack keeps its rack: where it was.
    it.shippedAt = s.shippedAt;
    it.dock = s.dock;
    SHIPPED.push(it);
    return;
  }
  if (s.where === "floor") {
    it.rack = null;
    delete it.side;
    delete it.level;
    delete it.at;
    Object.assign(it, { floor: s.floor, by: s.by, t: s.t });
    // On the floor – other (BA:4c) has a note of where; floor storage has none (null once there was one).
    // Last seen (FP:1, ADR 0014): when it was put there (t), or as it was before (Undo). The pin (FP:2): as it was
    // before, or none. Both null anywhere else, never deleted.
    if (s.floor === OTHER) {
      it.floorNote = s.floorNote;
      it.seenAt = typeof s.seenAt === "number" ? s.seenAt : s.t;
      if (s.pin != null || it.pin !== undefined) it.pin = s.pin ?? null;
    } else {
      if (it.floorNote !== undefined) it.floorNote = null;
      if (it.seenAt !== undefined) it.seenAt = null;
      if (it.pin !== undefined) it.pin = null;
    }
    if (s.stacked) it.stacked = true;
    else delete it.stacked;
    FLOOR_LOADS.push(it);
    return;
  }
  // Off the floor: floor becomes null, never deleted (ADR 0011: the database refuses an older app deleting it).
  if (it.floor !== undefined) it.floor = null;
  if (it.floorNote !== undefined) it.floorNote = null;
  if (it.seenAt !== undefined) it.seenAt = null;
  if (it.pin !== undefined) it.pin = null;
  delete it.stacked;
  if (s.where === "needsSpot") {
    it.rack = null;
    needsSpot.push(it);
  } else {
    Object.assign(it, { rack: s.rack, side: s.side, level: s.level, at: s.at, by: s.by, t: s.t });
    // Back onto a shelf deleted meanwhile (BA:6): kept apart, under Needs attention, like any item on one.
    (faceOfItem(it) ? ITEMS : LOST).push(it);
  }
}
// Racks refuse what doesn't fit (BA:4a): an item too tall, too heavy or too deep for the level, or a full section.
// The rack or shelf as it is now (a shelf is built again when another phone saves it), not as it was when L was made.
export function placeItems(ids, L, lvId) {
  const placed = [],
    left = [],
    misfits = [],
    r = RK(L.r.id) || L.r,
    lv =
      levelsIn(r, sectionAt(r, L.a)).find(l => l.id === lvId) ||
      levelsIn(L.r, sectionAt(L.r, L.a)).find(l => l.id === lvId);
  ids.forEach(id => {
    const it = findAny(id);
    if (!it) return;
    if (misfit(it, lv, r.depth)) {
      misfits.push(id);
      return;
    }
    const x = freeAt(L.F.id, lvId, L.a, L.b, along(it, r), [id]);
    if (x == null) {
      left.push(id);
      return;
    }
    const from = snap(it),
      fw = whereText(it);
    restore(it, { where: "rack", rack: L.F.rack, side: L.F.side, level: lvId, at: x, by: ME(), t: Date.now() });
    addHist(it, fw, "scan");
    placed.push({ id, from });
  });
  if (placed.length) LOG.push({ kind: "move", moves: placed, t: Date.now() });
  return { placed, left, misfits };
}
// Every way items ship comes here (the pick list's Ship, a dock label scanned with items in hand or while picking).
// An item on hold (6A) is left where it is: the caller says so (heldOf). Nothing ships from a dock the floor plan doesn't
// have: the database would take the items but refuse their packing slip.
export function shipItems(ids, dock) {
  if (!BY["D" + dock]) return [];
  const moves = [],
    left = [],
    at = Date.now();
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || it.shippedAt || (!it.rack && !onFloor(it)) || onHold(it)) return;
    const fw = whereText(it);
    moves.push({ id, from: snap(it) });
    restore(it, { where: "shipped", shippedAt: at, dock });
    addHist(it, fw, "ship");
    left.push({ it, from: fw });
  });
  if (!moves.length) return moves;
  // The shipping record (5B, ADR 0023): kept 2 years, after the items themselves are deleted. Undo takes it back.
  // Each record is one packing slip (6A): numbered here, at once (offline too), and the number goes in each item's
  // Shipped history line, so its slip can be printed again from the item.
  const recs = shipmentsOf(left, { at, dock, by: ME(), email: Sync.email() }),
    nos = Sync.takeSlips(recs.length, at);
  recs.forEach((r, k) => {
    r.slip = nos[k];
    for (const row of r.items) {
      const h = findAny(row.id)?.hist?.at(-1);
      if (h && h.how === "ship") h.slip = r.slip;
    }
  });
  const shipments = Sync.recordShipments(recs);
  LOG.push({ kind: "ship", moves, shipments, t: at });
  setSlips({ recs, at });
  return moves;
}
// Items among ids that are on hold (6A), to say why they didn't ship.
export const heldOf = ids => ids.map(findAny).filter(onHold);
export const heldWords = held =>
  held.length === 1
    ? `${labelName(held[0])} is on hold (${holdWhy(held[0])}), so it stayed. An admin releases it before it can ship.`
    : `${plural(held.length, "item is", "items are")} on hold, so they stayed. An admin releases them before they can ship.`;
// Another spot for items that did not fit: the nearest section on a level it fits (height, weight and depth), with room for the first one.
export function altSpot(ids, L) {
  const it = findAny(ids[0]),
    r = L.r,
    n = secCount(r),
    // The levels of each bay (4A), the one it was meant for first.
    lvs = k =>
      levelsIn(r, k)
        .filter(l => !misfit(it, l, r.depth))
        .sort((p, q) => (p.id === L.lv.id ? -1 : 0) - (q.id === L.lv.id ? -1 : 0));
  for (let d = 0; d < n; d++)
    for (const sg of d ? [1, -1] : [1])
      for (const lv of lvs(L.sec + d * sg)) {
        const sec = L.sec + d * sg;
        if (sec < 1 || sec > n) continue;
        if (!d && lv.id === L.lv.id) continue;
        const { a, b } = sectionSpan(r, sec);
        if (freeAt(L.F.id, lv.id, a, b, along(it, r), [it.id]) != null)
          return { L: { ...L, sec, a, b, lv }, lvId: lv.id };
      }
  return null;
}
export function undoLast() {
  const a = LOG.pop();
  if (!a) return;
  if (a.kind === "delete") {
    undoDelete(a.id);
    changed();
    return;
  }
  a.moves
    .slice()
    .reverse()
    .forEach(m => {
      const it = findAny(m.id);
      if (it) restore(it, m.from);
    });
  // Undo of a link deletes that one item, if it still needs a spot (placed since, it stays: the move is undone first).
  let unlink = null;
  if (a.kind === "link") {
    if (needsSpot.some(i => i.id === a.id)) unlink = a.id;
    setNeedsSpot(needsSpot.filter(i => i.id !== a.id));
    SC.carry = SC.carry.filter(x => x !== a.id);
  }
  // A count's flags, or Not found's (FP:1): back as they were.
  if (a.flags)
    a.flags
      .slice()
      .reverse()
      .forEach(f => {
        const it = findAny(f.id);
        if (it) {
          it.flag = f.flag;
          it.note = f.note;
        }
      });
  if (a.kind === "ship") {
    Sync.dropShipments(a.shipments);
    setSlips(null);
  }
  if (a.kind === "count") {
    (a.seen || []).forEach(x => {
      const it = findAny(x.id);
      if (it && onOther(it)) it.seenAt = x.seenAt === undefined ? null : x.seenAt;
    });
    if (a.prev) COUNTS[a.key ?? a.face] = a.prev;
    else delete COUNTS[a.key ?? a.face];
    setCT(a.ct);
  }
  SC.view = {
    type: "ok",
    big: "Undone",
    text:
      a.kind === "ship" ? "Back where it was." : a.kind === "link" ? "The label is blank again." : "Back where it was.",
  };
  changed();
  if (unlink)
    deleteNeedsSpot(unlink, "That item was linked over 2 hours ago, so it can't be undone. An admin can delete it.");
}
// Deletes an item that needs a spot (Undo of a link, or Delete on the Needs a spot card). The database decides:
// the person who linked it, within 2 hours, or an admin (ADR 0009). If it refuses, the item comes back and `refused` is said.
export function deleteNeedsSpot(id, refused) {
  setNeedsSpot(needsSpot.filter(i => i.id !== id));
  SC.carry = SC.carry.filter(x => x !== id);
  if (NS.open === id) NS.open = null;
  Sync.deleteItem(id).catch(e => {
    const text =
      e && e.code === "permission-denied"
        ? refused
        : "The item couldn't be deleted. Check the connection and try again.";
    if (!$("#scan").hidden) {
      SC.view = { type: "bad", big: "Not deleted", text };
      renderScan();
    } else toast(text, { stay: true });
  });
  changed();
}
// Who may delete an item that needs a spot, as far as this phone can tell (the database has the last word).
const LINK_UNDO_MS = 2 * 3600000;
export const mayDelete = it =>
  ADMIN || (!!it.addedBy && it.addedBy === Sync.email() && Date.now() - (it.addedAt || 0) < LINK_UNDO_MS);
// Delete for admins (9B): an admin deletes any item that hasn't shipped (shipped ones go by themselves after 60 days),
// from its details or its pop-up, asked once. It comes off this phone's map, the pick list and the customer's page at
// once, with Undo; the database delete (with its deleted note, src/sync.js deleteItem) is sent when the Undo goes, or
// at once if the page is hidden or closed first. The rules let only an admin delete a stored item; its shipping
// records, if any, stay. Workers never see the button.
const DEL_UNDO_MS = 8000;
export const delItemBtn = it =>
  ADMIN && it && !it.shippedAt
    ? `<button class="btn bad" type="button" data-delitem="${esc(it.id)}">Delete item</button>`
    : "";
function adminDelete(id) {
  const it = findAny(id);
  if (!ADMIN || !it || it.shippedAt || DELETING.has(id)) return;
  if (
    !confirm(
      `Delete ${itemName(it)} (label ${labelWords(it.code)})? It comes off the map, the pick list and the customer's page, and its label becomes blank again.`,
    )
  )
    return;
  const pl = { on: PL.ids.includes(id), picked: PL.picked.includes(id), asked: PL.asked?.[id] };
  takeOff(id);
  SC.carry = SC.carry.filter(x => x !== id);
  DELETING.set(id, { it, pl, timer: setTimeout(() => sendDelete(id), DEL_UNDO_MS) });
  LOG.push({ kind: "delete", id, moves: [], t: Date.now() });
  sortItems();
  if (st.sel === id) {
    st.sel = null;
    st.mode = "info";
    renderSide();
  }
  if (!$("#floorDlg").hidden && FD.ids.includes(id)) closeFloor();
  changed();
  renderInHand();
  if (!$("#pick").hidden) renderPick();
  toast(`Deleted ${itemName(it)}.`, { undo: true });
  $("#toast").dataset.del = id;
}
// Forgets a delete not sent yet: deleted on another phone meanwhile (nothing to send or put back).
export function dropDeleting(id) {
  const d = DELETING.get(id);
  if (!d) return null;
  clearTimeout(d.timer);
  DELETING.delete(id);
  setLog(LOG.filter(a => !(a.kind === "delete" && a.id === id)));
  // Its Undo goes too: pressed now it would undo something else.
  if ($("#toast").dataset.del === id) $("#toast").hidden = true;
  return d;
}
function sendDelete(id) {
  const d = dropDeleting(id);
  if (!d) return;
  // Refused (no longer an admin, or it shipped on another phone meanwhile): the database hands it back to the map.
  Sync.deleteItem(id).catch(e =>
    toast(
      e && e.code === "permission-denied"
        ? `${itemName(d.it)} wasn't deleted: only an admin can delete an item, and not once it has shipped.`
        : "The item couldn't be deleted. Check the connection and try again.",
      { stay: true },
    ),
  );
}
function undoDelete(id) {
  const d = dropDeleting(id);
  if (!d) return;
  if (d.pl.on && !PL.ids.includes(id)) PL.ids.push(id);
  if (d.pl.picked && !PL.picked.includes(id)) PL.picked.push(id);
  if (d.pl.asked && PL.asked) PL.asked[id] = d.pl.asked;
  sortItems([...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED, d.it]);
}
export const sendAllDeletes = () => [...DELETING.keys()].forEach(sendDelete);
// The supplies price list changed (or was first heard): the Add supplies buttons come and go with it.
export function suppliesChanged() {
  if (st.view === "av" && st.mode === "item") renderSide();
  if (!$("#floorDlg").hidden) renderFloor();
  if (SHIP.stop) renderShipped();
}
// How long ago, in plain words: "just now", "25 min ago", "3 hours ago", then a day and time.
export function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${plural(Math.floor(m / 60), "hour", "hours")} ago`;
  return when(t);
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireMoves() {
  addEventListener("pagehide", sendAllDeletes);
  document.addEventListener("visibilitychange", () => document.hidden && sendAllDeletes());
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-delitem]");
    if (b) adminDelete(b.dataset.delitem);
    // Add supplies (billing wave 2A) on an item's details: on its customer's bill, with its label.
    const s = e.target.closest("[data-supitem]"),
      it = s && findAny(s.dataset.supitem);
    if (it)
      openSupplies({ on: "item:" + it.id, customer: it.customer, item: it.code, what: "label " + labelWords(it.code) });
  });
}
