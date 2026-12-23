// Floor storage: finding one by its letter, the loads on it, and where a load is, in words.
import { feetPerUnit } from "../../layout.js";
import { onOther, OTHER, goodPin } from "../../model.js";
import { ITEMS_L } from "./racks-drawn.js";
import { FLOOR_LOADS } from "./item-lists.js";

// Loads are put in floor storage by scanning the item, then its floor storage label (F-A), or with Put on the floor.
// Floor storage is known by its letter, drawn on the floor plan (kind "floor"). A load takes its length × width of it,
// unless it's stacked on another load. Full floor storage warns ("Put it there anyway"); it never refuses.
export const floorStorages = () =>
  ITEMS_L.filter(o => o.kind === "floor").sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
export const floorOf = code => ITEMS_L.find(o => o.kind === "floor" && o.code === code);
// "Floor A", or "Floor A · By Rack 2" when it has a name of its own.
export const floorTitle = f => `Floor ${f.code}${f.name && f.name !== "Floor storage" ? ` · ${f.name}` : ""}`;
export const floorLoads = (skip = []) =>
  FLOOR_LOADS.filter(i => !skip.includes(i.id)).map(i => ({
    floor: i.floor,
    l: i.l,
    w: i.w,
    stacked: !!i.stacked,
    // On the map at its pin only where it is drawn at its size (a measured plan with the building's size, FP:2).
    pinned: pinnedOf(i) && !!feetPerUnit(ITEMS_L),
  }));
export const loadsOn = code => FLOOR_LOADS.filter(i => i.floor === code);
// What the floor view lays out (BA:5): every load on the floor, with when it was put there (t, its last move: ticking
// Stacked or flagging it doesn't change it), so they're laid out oldest first.
export const floorLoadsAt = () =>
  FLOOR_LOADS.map(i => ({ id: i.id, floor: i.floor, l: i.l, w: i.w, stacked: !!i.stacked, t: i.t || 0 }));
// On the floor – other (BA:4c): loads set down anywhere else on the floor (by a dock, in a walkway), with a note of
// where. One printed label, F-OTHER; no size, so it never looks full. Its loads still take floor space.
export const OTHER_NAME = "On the floor – other";
// Where on the floor, in words: "Floor B", or "On the floor – other: by Dock 2".
export const floorPlace = it => (onOther(it) ? `${OTHER_NAME}: ${it.floorNote || "no note"}` : `Floor ${it.floor}`);
// Put on the floor, said after it's done: "on Floor B", "on the floor – other (by Dock 2)".
export const putWhere = (code, note) => (code === OTHER ? `on the floor – other (${note})` : `on Floor ${code}`);
export const pinnedOf = it => !!it && onOther(it) && !it.shippedAt && goodPin(it.pin);
