// What a person set for the truck, for the pick list as it is now: the stops' order, by job or by customer, and what is
// OK to stack on (TP:4); and how far loading step by step got (TP:5, loading.js). Kept on this phone only. What leaves the pick list is forgotten, whether or not the truck page
// is open, so tomorrow's list doesn't start from today's choices.
// sideDoor (SV:4): a person said a van's side door may be used too.
// Items moved by hand (TP:7, moving.js) hold every place: `held`, null while the plan is packed by itself.
// A saved plan open on the page (TP:6, plans.js) has choices of its own in place of the pick list's: KEPT is whichever
// is on the page. How far its loading got is kept on this phone too, by plan; its other choices only once it is saved.
import { PL } from "../lists/pick-list.js";
import { findAny } from "../base/item-lists.js";
import { onHold } from "../base/holds.js";
import { stepsOf } from "./steps.js";

const KEEP = "ns-truck-stops",
  KEEP_LOADS = "ns-truck-loads", // { plan id: { t: when it last changed, loading } }
  LOADS_FOR = 60 * 864e5; // as long as a saved plan is kept after its last change
export const fresh = () => ({
  by: "job",
  order: { job: [], customer: [] },
  stackOn: [],
  sideDoor: false,
  held: null,
  loading: null,
});
let LIST = fresh(), // the pick list's
  LOADS = {};
export let KEPT = LIST;
// The saved plan open on the page, or null for the pick list's plan: { id, name, truck, ids, kept, … } (plans.js).
export let OPEN = null;
// What each move made by hand, or Pack again, can be undone to, until Move items is closed: [{ held, mark }] (moving.js). Another plan on
// the page has none.
export const STEPS = [];
export function setOpen(o) {
  STEPS.length = 0;
  saveKept();
  OPEN = o;
  // A copy: it changes as items are loaded, and saveKept writes it only when it differs from what is in LOADS.
  if (o && !o.kept.loading) o.kept.loading = structuredClone(planLoading(o.id));
  KEPT = o ? o.kept : LIST;
}
export const planLoading = id => LOADS[id]?.loading || null;
// The items the page is about.
export const idsNow = () => (OPEN ? OPEN.ids : PL.ids);
let saved = "",
  heard = false; // the pick list has come in since the map opened: until then it looks empty
export const listHeard = () => (heard = true);
export const isHeard = () => heard;
let loadingOpen = false; // the steps are on screen: their plan stays, whatever another phone does to the list
// Why an item can't be loaded now, or "". Until the pick list has come in nothing is known to be gone (standard 44).
export function goneWhy(id, ids = idsNow()) {
  if (!heard) return "";
  const it = findAny(id);
  if (it?.shippedAt) return "shipped";
  if (!ids.includes(id)) return "off";
  if (!it) return "lost";
  return onHold(it) ? "hold" : "";
}
// What Leave it behind was pressed for (loading.js): it is on the pick list still, and not on this truck. One kept by an
// older app has none.
export const behindOf = L => L?.behind || [];
export const isBehind = (L, id) => behindOf(L).some(b => b.id === id);
export const stepsNow = (L, ids) => stepsOf(L.loads, L.done, id => !!goneWhy(id, ids) || isBehind(L, id));
// Something is on the truck already: loaded by this plan, or waiting to come off for it. Or something was left behind.
export const begun = L => !!L && L.done.length + L.off.length + behindOf(L).length > 0;
export const setLoadingOpen = v => (loadingOpen = v);

const low = s => (s || "").trim().toLowerCase();
// Which stop an item belongs to; "" when it has no job, or no customer. A job goes by its name alone, as when adding to
// the pick list ("Job 4102" is "4102"), so an older item with no customer stays with its job.
export const stopKey = {
  job: it => low(it.job).replace(/^job\s+(?=\S)/, ""),
  customer: it => low(it.customer),
};

export function saveKept() {
  if (OPEN && JSON.stringify(OPEN.kept.loading) !== JSON.stringify(planLoading(OPEN.id))) {
    if (OPEN.kept.loading) LOADS[OPEN.id] = { t: Date.now(), loading: structuredClone(OPEN.kept.loading) };
    else delete LOADS[OPEN.id];
    try {
      localStorage.setItem(KEEP_LOADS, JSON.stringify(LOADS));
    } catch (e) {}
  }
  const s = JSON.stringify(LIST);
  if (s === saved) return;
  saved = s;
  try {
    localStorage.setItem(KEEP, s);
  } catch (e) {} // private mode: this visit only
}
const goodHeld = h =>
  !!h?.off &&
  Array.isArray(h.at) &&
  h.at.every(p => typeof p?.id === "string" && ["x", "y", "l", "w"].every(k => Number.isInteger(p[k])));
const LISTS = ["stops", "loads", "left", "held", "done", "off", "seen"];
const goodLoading = L => !!L?.truck && !!L.setup && LISTS.every(k => Array.isArray(L[k]));
export function loadKept() {
  let d = null,
    loads = null;
  try {
    d = JSON.parse(localStorage.getItem(KEEP) || "null");
    loads = JSON.parse(localStorage.getItem(KEEP_LOADS) || "null");
  } catch (e) {}
  LOADS = Object.fromEntries(
    Object.entries(loads || {}).filter(([, x]) => goodLoading(x?.loading) && Date.now() - x.t < LOADS_FOR),
  );
  const words = a => (Array.isArray(a) ? a.filter(x => typeof x === "string") : []);
  LIST = {
    by: d?.by === "customer" ? "customer" : "job",
    order: { job: words(d?.order?.job), customer: words(d?.order?.customer) },
    stackOn: words(d?.stackOn),
    sideDoor: d?.sideDoor === true,
    held: goodHeld(d?.held) ? d.held : null,
    loading: goodLoading(d?.loading) ? d.loading : null,
  };
  KEPT = LIST;
}
// After any change to the pick list or the items, here or on another phone: a new stop goes last, and what left the
// list is forgotten. The pick list's own choices follow it while a saved plan is open too.
export function followList() {
  if (!heard) return;
  if (PL.ids.length) follow(LIST, PL.ids);
  else LIST = loadingOpen && !OPEN ? { ...fresh(), by: LIST.by, loading: LIST.loading } : fresh();
  if (OPEN) {
    follow(OPEN.kept, OPEN.ids);
    if (!OPEN.kept.held && OPEN.base.held && spent(OPEN.base.held, OPEN.ids)) OPEN.base.held = null;
    // What it is compared with to say "saved" takes new stops the same way: only one a person moves is a change.
    OPEN.base.order = withStops(OPEN.base.order, OPEN.ids.map(findAny).filter(Boolean), OPEN.base.by);
  }
  KEPT = OPEN ? OPEN.kept : LIST;
  saveKept();
}
// An order of stops as it is with these items: a new stop goes last, and one with no items left goes.
function withStops(order, here, by) {
  const now = new Set(here.map(stopKey[by]));
  return here.length ? [...new Set([...order.filter(k => now.has(k)), ...now])] : order;
}
// Every item that had a place has shipped or left the list: that truck is gone, and what is left is packed for the next.
// Nothing had one: a person took them all off, and may be placing them again.
const spent = (held, ids) => held.at.length > 0 && held.at.every(p => !["", "hold"].includes(goneWhy(p.id, ids)));
// The pick list's next truck is asked about its side door again; a saved plan's own choice stays with it (SV:4).
function nextTruck(K, k) {
  K[k] = null;
  if (K === LIST) K.sideDoor = false;
}
function follow(K, ids) {
  // An id not found is an item shipped long ago. None found: the items haven't come in, and nothing is known to be gone.
  const here = ids.map(findAny).filter(Boolean);
  if (!here.length) return;
  for (const by of ["job", "customer"]) K.order[by] = withStops(K.order[by], here, by);
  K.stackOn = K.stackOn.filter(id => ids.includes(id));
  // An item off the list leaves its place empty.
  if (K.held && !(loadingOpen && K === KEPT) && spent(K.held, ids)) nextTruck(K, "held");
  if (K.held) {
    const { at, off } = K.held,
      stay = at.filter(p => ids.includes(p.id)),
      out = Object.entries(off).filter(([id]) => ids.includes(id));
    if (stay.length < at.length || out.length < Object.keys(off).length)
      K.held = stay.length || out.length ? { at: stay, off: Object.fromEntries(out) } : null;
  }
  // Loaded to the end, and all of it has shipped or left the list: that truck is gone, and the next one starts afresh.
  // One with items still to load is kept, whatever has shipped: the truck may still be here (Start over is offered).
  const L = K.loading;
  if (!L || (loadingOpen && K === KEPT)) return;
  if (!begun(L)) K.loading = null;
  else if (!stepsNow(L, ids).now && [...L.done, ...L.off].every(id => goneWhy(id, ids))) nextTruck(K, "loading");
}
