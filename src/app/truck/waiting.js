// Saves of a truck plan that the database hasn't answered yet, written down on this phone. A save made with no signal is
// sent when it is back, and refused when someone else saved the plan first. Refused with the page still open, plans.js
// hears it. With the map closed and opened again in between nobody would: checkWaiting looks at what became of each one,
// and keeps what is missing as a plan beside theirs (coding standard 45).
import { PLAN_NAME_MAX } from "../../ourtrucks.js";
import * as Sync from "../../sync.js";
import { toast } from "../base/dom.js";

const KEY = "ns-truck-saves", // { plan id: { uid, name, d, saves, made, copy, t } }
  KEEP_FOR = Sync.PLAN_KEEP_DAYS * 864e5;
export const copyName = n => `${n.slice(0, PLAN_NAME_MAX - 7).trim()} (mine)`;

function all() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || "null") || {};
    return Object.fromEntries(
      Object.entries(d).filter(([, e]) => Array.isArray(e?.saves) && Date.now() - e.t < KEEP_FOR),
    );
  } catch (e) {
    return {};
  }
}
function keep(W) {
  try {
    localStorage.setItem(KEY, JSON.stringify(W));
  } catch (e) {} // private mode, or full: as before, the page has to stay open
}
// One save on its way. o: the open plan; d: the whole plan, or { name } for a rename; save: this save's id.
// saves: every one not answered yet: the last says nothing of the ones before it. made: the plan itself is new. copy: the
// id a copy gets, set now, so two tabs, or a copy cut off half way, never make two.
export function noteSave(o, d, save) {
  const W = all(),
    e = W[o.id]?.uid === Sync.uid() ? W[o.id] : { saves: [], d: null, made: !o.there, copy: Sync.newId() };
  W[o.id] = {
    ...e,
    uid: Sync.uid(),
    name: o.name,
    d: d.ids ? d : e.d && { ...e.d, name: o.name },
    saves: [...e.saves, save],
    t: Date.now(),
  };
  keep(W);
}
export function forgetSave(id) {
  const W = all();
  if (!W[id]) return;
  delete W[id];
  keep(W);
}
export const copyIdOf = id => all()[id]?.copy || Sync.newId();

// What this person chose for a plan someone else saved first, kept as a plan of its own.
export async function keepMine(id, name, d, copy) {
  const as = copyName(name);
  try {
    await Sync.savePlan(copy, { ...d, name: as }, { save: Sync.newId(), was: "" });
    toast(`Someone else changed ${name} first, so yours is saved as ${as}.`);
  } catch (e) {
    // Refused as it is there already: made by another tab, or just before the map was closed.
    if (!(await Sync.planOnServer(copy).catch(() => null)))
      toast(`${name} couldn't be saved. Reload the page, then try again.`, { stay: true });
  }
  forgetSave(id);
}
// Once, when the map opens. With no signal it waits for it.
export async function checkWaiting() {
  const mine = Object.entries(all()).filter(([, e]) => e.uid === Sync.uid());
  if (!mine.length) return;
  try {
    await Sync.allAnswered();
    for (const [id, e] of mine) {
      const now = await Sync.planOnServer(id);
      if (all()[id]?.saves.at(-1) !== e.saves.at(-1)) continue; // saved again meanwhile: the page hears of that one
      // Mine is there, or someone went on from it.
      const there = now && (e.saves.includes(now.save) || e.saves.includes(now.was));
      if (there || (!now && e.made)) forgetSave(id);
      else if (e.d) await keepMine(id, e.name, e.d, e.copy);
      else {
        forgetSave(id);
        toast(`${e.name} couldn't be renamed: someone else changed it first.`, { stay: true });
      }
    }
  } catch (e) {} // the signal went, or another person signed in: looked at again the next time the map opens
}
