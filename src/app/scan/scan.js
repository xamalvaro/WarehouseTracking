// What a scan does: a label read by the camera, a scanner gun or typed.
import { sectionAt, levelsIn } from "../../racks.js";
import * as Sync from "../../sync.js";
import { misfit } from "../../model.js";
import { $, plural, toast } from "../base/dom.js";
import { BY } from "../base/racks-drawn.js";
import { itemName } from "../base/items.js";
import { needsSpot, findAny, byCode } from "../base/item-lists.js";
import { SC } from "../base/state.js";
import { persist } from "../data/saving.js";
import { parseCode, parseTyped, locInfo, locName } from "../base/places.js";
import { placeItems, shipItems, heldOf, heldWords, altSpot } from "../items/moves.js";
import { changed } from "../data/redraw.js";
import { onFloorLabel } from "../items/floor-loads.js";
import { openScan, renderScan, renderInHand, unsavedForm } from "./scan-sheet.js";
import { CT, renderCount } from "../lists/count.js";
import { taskItem } from "../lists/task-bar.js";
import { renderPick, pickDock } from "../lists/pick-list.js";

let lastScan = "",
  lastScanT = 0;
export function handleCode(raw, src) {
  const p = typeof raw === "object" ? raw : src === "typed" ? parseTyped(raw) : parseCode(raw);
  // With the count or pick list open (scanner closed), a scanner-gun scan ticks the list in place.
  const dlgTask = $("#scan").hidden
    ? !$("#count").hidden && CT && !CT.done
      ? "count"
      : !$("#pick").hidden
        ? "pick"
        : null
    : null;
  if (dlgTask && p && p.kind === "item") {
    const was = SC.task;
    SC.task = dlgTask;
    const done = taskItem(p.code);
    SC.task = was;
    if (done) {
      dlgTask === "count" ? renderCount() : renderPick();
      const v = SC.view;
      toast(v.big ? `${v.big}. ${v.text || ""}` : v.text);
      SC.view = null;
      return;
    }
  }
  // Any other label with the truck page open (TP:3): the scan sheet would open under it, and a dock label would ship
  // what is in hand out of sight.
  if (!$("#truck").hidden) return toast("Close the truck page first, then scan that label.");
  if ($("#scan").hidden) openScan({ camera: false });
  if (p && p.code === lastScan && Date.now() - lastScanT < 2500 && src === "camera") return;
  if (p) {
    lastScan = p.code;
    lastScanT = Date.now();
  }
  try {
    navigator.vibrate && navigator.vibrate(40);
  } catch (e) {}
  // A new item is typed in but not saved: it stays, whatever is scanned next.
  const form = unsavedForm();
  if (form) {
    if (p?.code === SC.view.code) return;
    $("#newMsg").textContent = "Save this item first, then scan where it goes.";
    form.querySelector('button[type="submit"]').scrollIntoView({ block: "center" });
    return;
  }
  if (!p) {
    SC.view = {
      type: "bad",
      big: "Not a Warehouse map label",
      text: "Scan an item label, a rack or shelf label, a floor storage label or a dock label.",
    };
    return renderScan();
  }
  if (SC.task && p.kind === "item" && taskItem(p.code)) return renderScan();
  if (SC.task === "pick" && p.kind === "dock" && pickDock(p.n)) return;
  if (p.kind === "item") onItem(p.code, src === "typed" && String(raw).trim().length === 4);
  else if (p.kind === "loc") onLoc(p);
  else if (p.kind === "floor") onFloorLabel(p.letter);
  else onDock(p.n);
}
export function carryAdd(id) {
  if (SC.multi) {
    if (!SC.carry.includes(id)) SC.carry.push(id);
  } else SC.carry = [id];
  persist();
  renderInHand();
}
// typed: the 4 characters typed by hand. A code nobody was handed is most likely a slip, not a blank label.
function onItem(code, typed) {
  const it = byCode(code);
  if (!it) {
    SC.view = { type: typed && !Sync.labelKnown(code) ? "nolabel" : "blank", code };
    return renderScan();
  }
  if (it.shippedAt) {
    SC.view = { type: "shipped", id: it.id };
    return renderScan();
  }
  const had = SC.carry.length && !SC.multi && SC.carry[0] !== it.id ? findAny(SC.carry[0]) : null;
  carryAdd(it.id);
  // Put down while it still needs a spot (UX 9): said plainly, with Carry both; anything else stays where it was.
  SC.view = !had
    ? null
    : needsSpot.some(i => i.id === had.id)
      ? { type: "putdown", had: had.id, id: it.id }
      : { type: "info", text: `You put down ${itemName(had)} (it stays where it was). Now carrying ${itemName(it)}.` };
  renderScan();
}
function onLoc(p) {
  const L = locInfo(p);
  if (L.err) {
    SC.view = { type: "bad", big: `That ${L.shelf ? "shelf" : "rack"} label is out of date`, text: L.err };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = { type: "loc", code: p.code };
    return renderScan();
  }
  doPlace(SC.carry.slice(), L, L.lv.id);
}
export function doPlace(ids, L, lvId) {
  const res = placeItems(ids, L, lvId),
    Lv = { ...L, lv: levelsIn(L.r, sectionAt(L.r, L.a)).find(l => l.id === lvId) };
  SC.carry = SC.carry.filter(id => !res.placed.some(m => m.id === id));
  const done = res.placed.map(m => itemName(findAny(m.id))),
    rest = res.misfits.concat(res.left);
  SC.view = {
    type: rest.length ? (done.length ? "partial" : "problem") : "ok",
    big: done.length ? `Moved ${done.length > 1 ? plural(done.length, "item", "items") : done[0]}` : "",
    text: done.length ? `to ${locName(Lv)}.` : "",
    undo: done.length > 0,
    problem: rest.length
      ? {
          ids: rest,
          L: Lv,
          why: res.misfits.length ? misfit(findAny(rest[0]), Lv.lv, Lv.r.depth) : "",
          alt: altSpot(rest, Lv),
        }
      : null,
  };
  changed();
}
function onDock(n) {
  const d = BY["D" + n];
  if (!d) {
    SC.view = { type: "bad", big: "Unknown dock", text: `There is no dock ${n}.` };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = { type: "info", text: `Dock ${n}. To ship something, scan the item first, then this label.` };
    return renderScan();
  }
  const held = heldOf(SC.carry),
    moved = shipItems(SC.carry, n);
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  // On hold (6A): refused, and it stays in hand.
  if (!moved.length) {
    SC.view = held.length
      ? { type: "bad", big: "On hold: not shipped", text: heldWords(held) }
      : { type: "info", text: `Dock ${n}. Nothing in hand can ship.` };
    return renderScan();
  }
  SC.view = {
    type: "ok",
    big: `Shipped ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))}`,
    text: `from Dock ${n}.`,
    undo: true,
    slips: true,
    held: held.map(i => i.id),
  };
  changed();
}
