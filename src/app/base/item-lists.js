// The items in the warehouse, in the five lists every screen reads, and finding one by id or code.
import * as Sync from "../../sync.js";
import { onFloor } from "../../model.js";
import { faceOfItem } from "./racks-drawn.js";

// Items on a rack or shelf (ITEMS); LOST: on a rack or shelf this app doesn't know, kept apart so nothing breaks on
// them, and listed under Needs attention (BA:6).
export let ITEMS = [],
  LOST = [];
// The items in the warehouse are in five lists: on a rack or shelf (ITEMS), on the floor (FLOOR_LOADS, BA:4b),
// needing a spot, shipped in the last 8 days, and LOST: on a rack or shelf this app doesn't know (BA:6).
// Items an admin is deleting (9B, adminDelete): id → { it, pl: what the pick list held for it, timer }.
export const DELETING = new Map();
export let SHIPPED = [],
  needsSpot = [],
  FLOOR_LOADS = [];
export const setNeedsSpot = v => (needsSpot = v);
// Sorts the items into their lists (all of them again, or the ones given): again whenever a shelf comes or goes.
export function sortItems(all = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED]) {
  const list = [...all];
  ITEMS = [];
  LOST = [];
  FLOOR_LOADS = [];
  needsSpot = [];
  SHIPPED = [];
  list.forEach(it =>
    // Being deleted (9B): kept aside until it goes, its newest copy with it, so a change heard meanwhile can't bring it back.
    DELETING.has(it.id)
      ? (DELETING.get(it.id).it = it)
      : (it.shippedAt
          ? SHIPPED
          : onFloor(it)
            ? FLOOR_LOADS
            : !it.rack
              ? needsSpot
              : faceOfItem(it)
                ? ITEMS
                : LOST
        ).push(it),
  );
}
export const findAny = id =>
  ITEMS.find(i => i.id === id) ||
  LOST.find(i => i.id === id) ||
  FLOOR_LOADS.find(i => i.id === id) ||
  SHIPPED.find(i => i.id === id) ||
  needsSpot.find(i => i.id === id);
export const byCode = c =>
  ITEMS.find(i => i.code === c) ||
  LOST.find(i => i.code === c) ||
  FLOOR_LOADS.find(i => i.code === c) ||
  SHIPPED.find(i => i.code === c) ||
  needsSpot.find(i => i.code === c);
// Item labels get numbers handed out by the database, so two phones never print the same code.
export function nextItemCode() {
  return Sync.takeCode(c => !!byCode(c));
}
