// Saved plans (TP:6): a truck plan kept for everyone, by name (plans/{id}, ADR 0030). What is saved is what the plan is
// worked out from: opened, it is packed again from the items as they are now, unless a person moved items by hand (TP:7):
// then the places are saved too. The plan open on the page is OPEN in
// kept.js. Its changes are saved only with Save plan, and never over someone else's save: the database refuses a save
// made from an older one (save, was), and the person chooses.
import { TRUCKS, sideDoorOf } from "../../packer.js";
import {
  PLAN_ITEMS_MAX,
  PLAN_NAME_MAX,
  cleanName,
  goneSince,
  placesDoc,
  placesFrom,
  planTruckDoc,
  samePlan,
  truckFrom,
} from "../../ourtrucks.js";
import * as Sync from "../../sync.js";
import { $, ME, esc, plural, toast } from "../base/dom.js";
import { when } from "../base/items.js";
import { findAny } from "../base/item-lists.js";
import { parseCode } from "../base/places.js";
import { PL, renderPick } from "../lists/pick-list.js";
import { KEPT, OPEN, STEPS, begun, followList, fresh, planLoading, setOpen, stepsNow, stopKey } from "./kept.js";
import { closePanel, panelOpen, showPanel } from "./panels.js";
import { linkOn, linkUnknown } from "./trip.js";
import { copyIdOf, copyName, forgetSave, keepMine, noteSave } from "./waiting.js";

const PAGE = 50, // plans listed at first, and how many more each Show older adds
  LATER = "will be saved for everyone when you're back online with the map open.",
  NOT_YET = "Saved plans aren't switched on for this map yet. Everything else on this page works.";
let list = null, // the saved plans, newest change first; null until heard
  refused = false,
  asked = PAGE,
  stopList = null,
  waiting = false, // Plan truck was pressed before the plans were heard, and nothing was touched on the page since
  stopOne = null,
  stopAsk = null, // a plan asked for by its id is on its way
  naming = "new", // what the name box is for: "new", "copy" (mine, beside theirs) or "rename"
  P = null, // the plan on the page, from planNow() in truck-page.js
  page = { planNow: () => null, draw: () => {}, turned: () => {} };

// From the first time the pick list or the truck page is opened, until the map is closed: what comes after picking
// depends on them (afterPicking).
export function listenSaved({ again = false } = {}) {
  if (stopList && !refused && !again) return;
  stopList?.();
  stopList = Sync.listenPlans(asked, l => {
    const was = JSON.stringify(afterPicking());
    refused = !l;
    list = l || [];
    if (waiting) openListed();
    page.draw();
    if (!$("#pick").hidden && JSON.stringify(afterPicking()) !== was) renderPick();
  });
}
export function leaveSaved() {
  waiting = false;
  show(null);
}

// ---------- The pick list's saved plan ----------
const toGo = ids => ids.filter(id => findAny(id) && !findAny(id).shippedAt);
// The saved plans with items that are on the pick list, newest change first. same: the one for exactly the items on the
// list; what has shipped counts on neither side.
function listPlans() {
  const here = toGo(PL.ids),
    near = (list || []).filter(d => toGo(d.ids).some(id => here.includes(id)));
  return { here, near, same: near.find(d => sameIds(toGo(d.ids), here)) };
}
// Plan truck opens the saved plan of the same items, so its stops aren't set twice, or loaded in another order. When the
// list is different, nothing is opened by itself: a line says how they differ (renderListed). A loading under way
// by the pick list's own plan is gone on with. Returns whether one was opened.
export function openListed() {
  followList();
  const { same } = listPlans();
  waiting = !same;
  if (OPEN || !same || begun(KEPT.loading)) return false;
  show(same);
  return true;
}
const loadedHere = d => {
  const L = planLoading(d.id);
  return begun(L) && !stepsNow(L, d.ids).now;
};
// What to do once everything on the list is picked, when a truck is planned for it: null when none is (or it was loaded
// on this phone), and then a dock label ships, as always.
export function afterPicking() {
  const { near, same } = listPlans();
  if (same)
    return loadedHere(same)
      ? null
      : {
          load: true,
          say: "load the truck next.",
          btn: begun(planLoading(same.id)) ? "Continue loading" : "Start loading",
        };
  return near.some(d => !loadedHere(d))
    ? { load: false, say: "check the truck plan, or scan a dock label to ship them.", btn: "Plan truck" }
    : null;
}
// The line on the pick list's plan about the saved ones, when it isn't one of them.
function renderListed() {
  const { here, near, same } = OPEN || begun(KEPT.loading) ? { near: [] } : listPlans(),
    one = same || (near.length === 1 && near[0]);
  $("#tkListed").hidden = !near.length;
  if (!near.length) return;
  const ids = one && toGo(one.ids),
    more = one && here.filter(id => !ids.includes(id)).length,
    less = one && ids.filter(id => !here.includes(id)).length,
    are = (n, where) => n && `${plural(n, "item isn't", "items aren't")} ${where}`;
  $("#tkListedSay").textContent = !one
    ? `${near.length} saved plans have items from this pick list.`
    : same
      ? `${one.name} is a saved plan for these items.`
      : `The pick list isn't the same as ${one.name}, a saved plan: ${[are(more, "in the plan"), are(less, "on the list")].filter(Boolean).join(", ")}.`;
  $("#tkListedGo").textContent = one ? "Open that plan" : "Saved plans";
  $("#tkListedGo").dataset.id = one ? one.id : "";
}

// ---------- The plan on the page ----------
// What a person chose for it, as it is saved. P.its: its items that haven't shipped, those on hold too.
function chosen() {
  const keys = new Set(P.its.map(stopKey[KEPT.by])),
    ids = new Set(P.its.map(it => it.id)),
    here = id => ids.has(id);
  return {
    truck: P.truck,
    by: KEPT.by,
    order: KEPT.order[KEPT.by].filter(k => keys.has(k)),
    stackOn: KEPT.stackOn.filter(here),
    sideDoor: KEPT.sideDoor && !!sideDoorOf(P.truck),
    held: KEPT.held && {
      at: KEPT.held.at.filter(p => here(p.id)),
      off: Object.fromEntries(Object.entries(KEPT.held.off).filter(([id]) => here(id))),
    },
  };
}
const isChanged = () =>
  !samePlan(
    OPEN.base,
    chosen(),
    P.its.map(stopKey[KEPT.by]),
    P.its.map(it => it.id),
  );
// Deleted on another phone, the plan still says how far its loading got here: that is lost with the page too.
const unsaved = () => !!OPEN && (OPEN.refused || isChanged() || (OPEN.gone && begun(OPEN.kept.loading)));
// The plan on the page is in the database just as it is here: only that can be sent to a driver (trip.js).
export const planSaved = () => !!OPEN && OPEN.there && !OPEN.sent && !OPEN.gone && !unsaved();
// Asked before the page leaves the open plan: true to go on.
export function mayLeave() {
  P = page.planNow();
  return !unsaved() || confirm(`Leave without saving? Your changes to ${OPEN.name} will be lost.`);
}
const baseOf = d => ({
  truck: truckFrom(d.truck) || TRUCKS.box26,
  by: d.by,
  order: d.order,
  stackOn: d.stackOn,
  sideDoor: d.truck.kind === "van" && d.truck.sideDoor === true,
  held: placesFrom(d.places),
});
// The choices of a saved plan in the shape the page keeps them.
const keptOf = b => ({
  ...fresh(),
  by: b.by,
  order: { ...fresh().order, [b.by]: [...b.order] },
  stackOn: [...b.stackOn],
  sideDoor: b.sideDoor,
  held: b.held,
});
// Puts a saved plan on the page, or the pick list's again (null).
function show(d) {
  stopOne?.();
  stopOne = null;
  stopAsk?.();
  stopAsk = null;
  if (!d) return setOpen(null);
  const base = baseOf(d),
    o = {
      ...d,
      base,
      truck: base.truck,
      kept: keptOf(base),
      sent: 0,
      sure: d.save, // the last save the database is known to have
      there: !!d.save, // it is in the database: not a new one still on its way
      lost: false, // a save of what this person chose was refused
      theirs: null,
      gone: false,
      refused: false,
    };
  setOpen(o);
  stopOne = Sync.listenPlan(o.id, now => {
    o.last = now;
    settle(o);
  });
}
// What the database has now, against what is on the page. While a save of this phone's is on its way nothing is decided.
function settle(o) {
  if (o !== OPEN || o.sent || o.last === undefined) return;
  const d = o.last;
  P = page.planNow();
  if (!d) {
    if (!o.gone) toast(`${o.name} was deleted on another phone. Save plan keeps it as a new one.`);
    o.gone = true;
  } else if (d.save === o.save) {
    Object.assign(o, { gone: false, theirs: null, at: d.at, who: d.who });
  } else if (d.save === o.sure) {
    // Refused, and nobody else saved it: it is as it was before this phone's save.
    Object.assign(o, { save: o.sure, gone: false });
    toast(`${o.name} couldn't be saved. Reload the page, then try again.`, { stay: true });
  } else {
    o.gone = false;
    const base = baseOf(d),
      // Everything is compared, what they unticked too.
      onlyName = !o.refused && samePlan(base, o.base, [...base.order, ...o.base.order], d.ids) && sameIds(d.ids, o.ids);
    if (onlyName) take(o, d, false);
    else if (!unsaved()) {
      take(o, d, true);
      toast(`${d.who} changed this plan just now.`);
    } else {
      o.theirs = d;
      if (o.refused) showClash();
    }
  }
  page.draw();
}
const sameIds = (a, b) => a.length === b.length && a.every(id => b.includes(id));
// Theirs in place of what is here; choices: what they chose too, not only the name.
function take(o, d, choices) {
  Object.assign(o, {
    name: d.name,
    save: d.save,
    sure: d.save,
    who: d.who,
    at: d.at,
    ids: d.ids,
    theirs: null,
    refused: false,
    lost: false,
  });
  if (!choices) return;
  o.base = baseOf(d);
  o.truck = o.base.truck;
  STEPS.length = 0;
  Object.assign(o.kept, keptOf(o.base), { loading: o.kept.loading });
}

// ---------- Saving ----------
const recordOf = (o, ids, c, fit) => ({
  name: o.name,
  truck: planTruckDoc(c.truck, c.sideDoor),
  ids,
  by: c.by,
  order: c.order,
  stackOn: c.stackOn,
  places: c.held ? placesDoc(c.held) : null,
  ...fit,
});
const recordNow = o =>
  recordOf(
    o,
    P.its.map(it => it.id),
    chosen(),
    { fit: P.loads.length, of: P.count, stops: P.stops.length },
  );
// Sends one save of an open plan. d: the whole plan, or { name } for a rename. The screen says saved at once; offline it
// is sent later.
function send(o, d, was = o.save) {
  const save = (o.save = Sync.newId());
  o.sent++;
  if (d.ids) o.mine = d;
  noteSave(o, d, save);
  Sync.savePlan(o.id, d, { save, was }).then(
    () => {
      o.sent--;
      o.sure = save;
      o.there = true;
      if (d.ids) o.lost = false;
      if (!o.sent) forgetSave(o.id);
      settle(o);
    },
    e => {
      o.sent--;
      couldNot(o, d, e);
    },
  );
}
// The database refused it: someone saved the plan first, or it takes no plans (its rules are older than this app).
function couldNot(o, d, e) {
  if (e?.code !== "permission-denied" && e?.code !== "not-found")
    toast(`${o.name} couldn't be saved. Check the connection and press Save plan again.`, { stay: true });
  o.refused = true;
  if (d.ids) o.lost = true;
  const copy = copyIdOf(o.id),
    keeping = o !== OPEN && !o.sent && !o.deleted && o.there && o.lost;
  if (!o.sent && !keeping) forgetSave(o.id); // the person is told here
  if (o === OPEN) {
    if (o.there) return settle(o);
    o.gone = true; // a new plan that never got there
    toast(refused ? NOT_YET : `${o.name} couldn't be saved. Reload the page, then try again.`, { stay: true });
    return page.draw();
  }
  // Left for another plan or closed by now, so nobody can be asked: mine is kept beside theirs.
  if (o.sent || o.deleted) return;
  if (!o.there) return toast(`${o.name} couldn't be saved. Reload the page, then try again.`, { stay: true });
  if (!o.lost) return toast(`${o.name} couldn't be renamed: someone else changed it first.`, { stay: true });
  keepMine(o.id, o.name, o.mine, copy);
}
function pressSave() {
  P = page.planNow();
  if (refused) return toast(NOT_YET);
  if (!P.its.length) return toast("There are no items to save a plan of.");
  if (P.its.length > PLAN_ITEMS_MAX) return toast(`A plan can have ${PLAN_ITEMS_MAX} items at most.`);
  if (!OPEN || OPEN.gone) return askName("new", OPEN?.name || stopNames());
  if (OPEN.theirs) return showClash();
  if (!unsaved()) return;
  const d = recordNow(OPEN);
  send(OPEN, d);
  Object.assign(OPEN, { base: { ...chosen() }, ids: d.ids, refused: false });
  toast(navigator.onLine ? `${OPEN.name} saved.` : `${OPEN.name} ${LATER}`);
  page.draw();
}
// The plan on the page as a new saved plan, which is then the open one. A loading under way goes with it: it is this
// truck that is being loaded.
function saveNew(name) {
  const d = recordNow({ name }),
    o = { ...d, id: Sync.newId(), who: ME(), at: Date.now(), save: "" },
    { order } = KEPT,
    loading = KEPT.loading;
  KEPT.loading = null;
  show(o);
  OPEN.kept.order = { ...order, [d.by]: [...d.order] };
  OPEN.kept.loading = loading;
  send(OPEN, d, "");
  toast(navigator.onLine ? `${name} saved. Everyone can open it from Saved plans.` : `${name} ${LATER}`);
}

// ---------- Its name ----------
const stopNames = () => {
  const names = P.stops.filter(s => s.key).map(s => s.name);
  return cleanName(names.join(", "), PLAN_NAME_MAX);
};
function askName(how, name) {
  naming = how;
  $("#tkNameH").textContent = how === "rename" ? "Rename plan" : "Save plan";
  $("#tkNameGo").textContent = how === "rename" ? "Rename" : "Save plan";
  $("#tkNameIn").value = name;
  sayName("");
  showPanel("#tkName", "input");
}
function sayName(words) {
  $("#tkNameMsg").textContent = words;
  $("#tkNameIn").toggleAttribute("aria-invalid", !!words);
}
function nameTyped() {
  const name = cleanName($("#tkNameIn").value, PLAN_NAME_MAX);
  if (!name) return sayName("Give the plan a name, like Thursday, north route.");
  // A scanner gun types into the box with the cursor (standard 22).
  if (parseCode(name)) return sayName("That's a label, not a name. Type a name for the plan.");
  P = page.planNow();
  if (naming !== "rename") {
    if (!P.its.length)
      return sayName("Every item of this plan has shipped or been deleted, so there is nothing to save.");
    saveNew(name);
  } else if (OPEN && !OPEN.gone && name !== OPEN.name) {
    if (OPEN.theirs) return showClash();
    OPEN.name = name;
    send(OPEN, { name });
    toast(`Renamed to ${name}.`);
  }
  closePanel();
  page.draw();
}

// ---------- Someone else saved it too ----------
function showClash() {
  showPanel("#tkClash");
  const { theirs, name } = OPEN;
  $("#tkClashSay").textContent =
    `${theirs.who} saved ${theirs.name} ${when(theirs.at)}, while you had it open. Keep which one?${theirs.name === name ? "" : ` You have it as ${name}.`}`;
}

// ---------- The list ----------
const fitWords = d =>
  d.fit === d.of
    ? `${d.of === 1 ? "the 1 item fits" : `all ${d.of} items fit`}`
    : `${d.fit} of ${plural(d.of, "item fits", "items fit")}`;
function rowHtml(d) {
  const open = OPEN?.id === d.id,
    t = truckFrom(d.truck),
    gone = goneSince(d.ids, findAny),
    L = open ? OPEN.kept.loading : planLoading(d.id),
    got = begun(L) ? `${L.done.length} of ${stepsNow(L, d.ids).steps.length} loaded, on this phone` : "",
    id = esc(d.id),
    btn = (act, words) =>
      `<button class="btn" type="button" data-tplan="${act}" data-id="${id}" aria-label="${words} ${esc(d.name)}">${words}</button>`;
  return `<li${open ? ` class="here"` : ""}><span><b>${esc(d.name)}</b>${open ? `<small class="tkopen">Open now</small>` : ""}<small>${esc([t?.name, plural(d.stops, "stop", "stops"), fitWords(d)].filter(Boolean).join(" · "))}</small>${gone ? `<small class="tkmiss">${gone}</small>` : ""}${got ? `<small>${got}</small>` : ""}<small>${esc(d.who)} · ${when(d.at)}</small></span><div class="tkacts">${open ? btn("rename", "Rename") + btn("delete", "Delete") : btn("open", "Open")}</div></li>`;
}
// p: the plan on the page. Called by renderTruck.
export function renderPlans(p, put) {
  P = p;
  renderListed();
  const saved = !!OPEN && !OPEN.gone && !unsaved(),
    items = plural(P.count, "item", "items");
  $("#tkSub").textContent = OPEN
    ? `${OPEN.name} · ${items} · ${saved ? "saved" : OPEN.gone ? "not saved" : "changes not saved"}`
    : `From the pick list · ${items} · not saved`;
  $("#tkSave").textContent = saved ? "Saved" : "Save plan";
  $("#tkSave").classList.toggle("go", !saved);
  $("#tkSave").classList.toggle("tksaved", saved);
  $("#tkSave").setAttribute("aria-disabled", String(saved));
  $("#tkPlansN").textContent = list?.length ? `${list.length}${list.length === asked ? "+" : ""}` : "";
  if (panelOpen() === "#tkClash" && !OPEN?.theirs) closePanel();
  if (panelOpen() !== "#tkPlans") return;
  const none = refused
    ? NOT_YET
    : !list
      ? "Loading the saved plans…"
      : navigator.onLine
        ? "None yet. Save plan keeps the plan on this page for everyone."
        : "You're offline. Saved plans show here once you're connected.";
  put("#tkPlanList", list?.length ? list.map(rowHtml).join("") : `<li class="tknone"><small>${none}</small></li>`);
  $("#tkOlder").hidden = !list || list.length < asked;
  $("#tkPlansSay").hidden = !list?.length;
}
export function openSaved() {
  showPanel("#tkPlans");
  page.draw();
}
// Opens a plan the overview names (a driver running late), then: what to do once it is on the page.
export function openById(id, then) {
  stopAsk = Sync.listenPlan(id, d => {
    if (!d) {
      stopAsk?.();
      stopAsk = null;
      return toast("That plan was deleted.");
    }
    show(d);
    page.turned();
    then();
  });
}
function openPlan(d) {
  if (!mayLeave()) return;
  show(d);
  closePanel();
  page.turned();
}
function deletePlan(d) {
  // Nobody could turn the link off any more, or see what the driver presses.
  if (linkOn())
    return toast("A driver has this plan's link. Tap Send to driver, then Turn off link, before you delete it.");
  if (linkUnknown()) return toast("Still checking if a driver has this plan's link. Try again once you're connected.");
  const o = OPEN,
    { fit, of, stops } = d,
    back = recordOf({ name: d.name }, d.ids, baseOf(d), { fit, of, stops });
  o.deleted = true;
  forgetSave(o.id);
  show(null);
  closePanel();
  page.turned();
  Sync.deletePlan(o.id).catch(() =>
    toast(`${o.name} couldn't be deleted. Check the connection and try again.`, { stay: true }),
  );
  toast(`Deleted ${o.name}. This is the pick list's plan.`, {
    onUndo: () =>
      Sync.savePlan(o.id, back, { save: Sync.newId(), was: "" }).catch(() =>
        toast(`${o.name} couldn't be put back.`, { stay: true }),
      ),
  });
}

// Taps. planNow: the plan on the page; draw: draws the page again; turned: another plan is on it. Called by wireTruck.
export function wirePlans(to) {
  page = to;
  $("#tkSave").addEventListener("click", pressSave);
  $("#tkPlansBtn").addEventListener("click", () => (panelOpen() === "#tkPlans" ? closePanel() : openSaved()));
  $("#tkListedGo").addEventListener("click", e => {
    const d = list.find(x => x.id === e.target.dataset.id);
    if (d) openPlan(d);
    else openSaved();
  });
  for (const did of ["pointerdown", "keydown"]) $("#truck").addEventListener(did, () => (waiting = false), true);
  $("#tkPlans").addEventListener("click", e => {
    const b = e.target.closest("[data-tplan]"),
      d = b && list.find(x => x.id === b.dataset.id);
    if (e.target.closest("#tkOlder")) {
      asked += PAGE;
      listenSaved({ again: true });
    } else if (!d) return;
    else if (b.dataset.tplan === "open") openPlan(d);
    else if (b.dataset.tplan === "rename") askName("rename", OPEN.name);
    else if (b.dataset.tplan === "delete") deletePlan(d);
  });
  $("#tkName").addEventListener("submit", e => {
    e.preventDefault();
    nameTyped();
  });
  $("#tkTheirs").addEventListener("click", () => {
    take(OPEN, OPEN.theirs, true);
    closePanel();
    page.turned();
  });
  $("#tkMine").addEventListener("click", () => askName("copy", copyName(OPEN.name)));
}
