// What a person set for the truck, for the pick list as it is now: the stops' order, by job or by customer, and what is
// OK to stack on (TP:4); and how far loading step by step got (TP:5, loading.js). Kept on this phone only. What leaves the pick list is forgotten, whether or not the truck page
// is open, so tomorrow's list doesn't start from today's choices.
import { PL } from "../lists/pick-list.js";
import { findAny } from "../base/item-lists.js";
import { onHold } from "../../model.js";
import { stepsOf } from "./steps.js";

const KEEP = "ns-truck-stops";
const fresh = () => ({ by: "job", order: { job: [], customer: [] }, stackOn: [], loading: null });
export let KEPT = fresh();
let saved = "",
  heard = false; // the pick list has come in since the map opened: until then it looks empty
export const listHeard = () => (heard = true);
export const isHeard = () => heard;
let loadingOpen = false; // the steps are on screen: their plan stays, whatever another phone does to the list
// Why an item can't be loaded now, or "". Until the pick list has come in nothing is known to be gone (standard 44).
export function goneWhy(id) {
  if (!heard) return "";
  const it = findAny(id);
  if (it?.shippedAt) return "shipped";
  if (!PL.ids.includes(id)) return "off";
  if (!it) return "lost";
  return onHold(it) ? "hold" : "";
}
export const stepsNow = L => stepsOf(L.loads, L.done, id => !!goneWhy(id));
// Something is on the truck already: loaded by this plan, or waiting to come off for it.
export const begun = L => !!L && L.done.length + L.off.length > 0;
export const setLoadingOpen = v => (loadingOpen = v);

const low = s => (s || "").trim().toLowerCase();
// Which stop an item belongs to; "" when it has no job, or no customer. A job goes by its name alone, as when adding to
// the pick list ("Job 4102" is "4102"), so an older item with no customer stays with its job.
export const stopKey = {
  job: it => low(it.job).replace(/^job\s+(?=\S)/, ""),
  customer: it => low(it.customer),
};

export function saveKept() {
  const s = JSON.stringify(KEPT);
  if (s === saved) return;
  saved = s;
  try {
    localStorage.setItem(KEEP, s);
  } catch (e) {} // private mode: this visit only
}
const LISTS = ["stops", "loads", "left", "held", "done", "off", "seen"];
const goodLoading = L => !!L?.truck && !!L.setup && LISTS.every(k => Array.isArray(L[k]));
export function loadKept() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(KEEP) || "null");
  } catch (e) {}
  const words = a => (Array.isArray(a) ? a.filter(x => typeof x === "string") : []);
  KEPT = {
    by: d?.by === "customer" ? "customer" : "job",
    order: { job: words(d?.order?.job), customer: words(d?.order?.customer) },
    stackOn: words(d?.stackOn),
    loading: goodLoading(d?.loading) ? d.loading : null,
  };
}
// After any change to the pick list, here or on another phone: a new stop goes last, and what left the list is forgotten.
export function followList() {
  if (!heard) return;
  if (!PL.ids.length) KEPT = loadingOpen ? { ...fresh(), by: KEPT.by, loading: KEPT.loading } : fresh();
  else {
    // An id not found is an item shipped long ago. None found: the items haven't come in, and nothing is known to be gone.
    const here = PL.ids.map(findAny).filter(Boolean);
    if (!here.length) return;
    for (const by of ["job", "customer"]) {
      const now = new Set(here.map(stopKey[by])),
        was = KEPT.order[by].filter(k => now.has(k));
      KEPT.order[by] = [...new Set([...was, ...now])];
    }
    KEPT.stackOn = KEPT.stackOn.filter(id => PL.ids.includes(id));
    // Loaded to the end, and all of it has shipped or left the list: that truck is gone, and the next one starts afresh.
    // One with items still to load is kept, whatever has shipped: the truck may still be here (Start over is offered).
    const L = KEPT.loading;
    if (L && !loadingOpen && (!begun(L) || (!stepsNow(L).now && [...L.done, ...L.off].every(goneWhy))))
      KEPT.loading = null;
  }
  saveKept();
}
