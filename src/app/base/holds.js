// What is on hold: an item's own hold (6A), or everything of its customer or job (group holds, ADR 0033).
import { groupHolds } from "../../model.js";

// The group holds as last heard (meta/holds), by key.
export let HOLDS = {};
export const setHolds = v => (HOLDS = v);
export const holdsOn = it => groupHolds(HOLDS, it);
export const onHold = it => !!it && !it.shippedAt && (!!it.hold || holdsOn(it).length > 0);
// "everything for Harbor Glass Co", "everything for Harbor Glass Co · Pier 9"
export const holdAllName = h => `everything for ${h.customer}${h.job ? ` · ${h.job}` : ""}`;
// Why, in a few words: "Unpaid", or "Unpaid, everything for Harbor Glass Co". The item's own reason goes first.
export const holdWhy = it => it.hold || holdsOn(it).map(h => `${h.why}, ${holdAllName(h)}`)[0] || "";
