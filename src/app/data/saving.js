// Sends this phone's changes to the database (sync.js), and keeps what is only this phone's.
import * as Sync from "../../sync.js";
import { RACK_SET, RACKS, SHELVES } from "../base/racks-drawn.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { LOG, setLog, SC } from "../base/state.js";
import { CT, setCT, COUNTS } from "../lists/count.js";
import { PL } from "../lists/pick-list.js";
import { followList } from "../truck/kept.js";

// Shared data goes to the database (sync.js sends only what changed). In hand, Undo and an
// unfinished count are kept on this device, for this person only.
const LOCAL_KEY = "wm-local-v1";
export function persist() {
  followList();
  Sync.push({
    items: [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED],
    // A rack added on screen and marked gone (SU:3a) isn't on the plan, but its entry is sent once with the flag.
    racks: {
      ...RACKS,
      ...SHELVES,
      ...Object.fromEntries(
        Object.entries(RACK_SET)
          .filter(([id, r]) => r.gone && !RACKS[id])
          .map(([id, r]) => [id, { ...r, id }]),
      ),
    },
    pl: PL,
    counts: COUNTS,
  });
  saveLocal();
}
export function saveLocal() {
  try {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        uid: Sync.uid(),
        log: LOG.filter(a => a.kind !== "delete").slice(-40),
        carry: SC.carry,
        ct: CT,
      }),
    );
  } catch (e) {}
}
export function loadLocal() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
  } catch (e) {}
  if (!d || d.uid !== Sync.uid()) return;
  setLog(Array.isArray(d.log) ? d.log : []);
  SC.carry = (d.carry || []).filter(id => findAny(id));
  setCT(d.ct || null);
}
