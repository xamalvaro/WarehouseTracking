// Takes in changes from the database: another phone's, or this one's catching up after being offline.
import { LAYOUT, useSaved } from "../../floorplan.js";
import { DEFAULT_LAYOUT } from "../../layout.js";
import { goodDepth } from "../../space.js";
import {
  DEFAULT_RACK_SETUP,
  shelfSetup,
  newShelf,
  nextShelfLetter,
  nextLetters,
  newRack,
  addedRacks,
  RACK_LEN_MAX,
} from "../../racks.js";
import * as Editor from "../../editor.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { companyOf } from "../../company.js";
import { renderBills, setBilling } from "../../bills.js";
import { setSupplyList } from "../../supplies.js";
import { $ } from "../base/dom.js";
import {
  ITEMS_L,
  setShelfSet,
  SHELF_SET,
  setRackSet,
  RACK_SET,
  setPrinted,
  PRINTED,
  withPrinted,
  SAVED_SET,
  RACKS,
  usePlan,
} from "../base/racks-drawn.js";
import { SCK } from "../setup/checklist-card.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, sortItems } from "../base/item-lists.js";
import { setHolds } from "../base/holds.js";
import { st } from "../base/state.js";
import { renderSide } from "../aisle/aisle.js";
import { setPlanNew, redrawRemote } from "./redraw.js";
import { sayNotSaved } from "./not-saved.js";
import { dropDeleting, suppliesChanged } from "../items/moves.js";
import { storageShown, renderStorage } from "../lists/storage-report.js";
import { setLate } from "../map/late-card.js";
import { setCounts } from "../lists/count.js";
import { PL } from "../lists/pick-list.js";
import { listHeard } from "../truck/kept.js";
import { setReqs } from "../lists/requests.js";
import { showCompany } from "../settings/company.js";
import { showPeople } from "../settings/people.js";
import { setAlerts, showAlerts } from "../settings/email-alerts.js";
import { showCustomers } from "../settings/customer-access.js";
import { ADMIN_SECS, setSection } from "../settings/settings.js";
import { checkSetup } from "../setup/setup-screen.js";

export let started = false,
  ADMIN = false,
  roleHeard = false; // ADMIN has been heard from the database (the first-time tour waits for it)
export const setStarted = v => (started = v);
// The floor plan as last saved (meta/layout): { items (null = never saved: the built-in plan), rev, by, at, prev }.
// null until it's first heard from the database; editing needs its revision number.
export let SAVED = null;
export const setSaved = v => (SAVED = v);
export function fromServer(d) {
  // Admins (set in the Firebase console) can change rack sizes and the floor plan; the database refuses everyone else.
  if ("admin" in d) {
    ADMIN = d.admin;
    roleHeard = true;
    $("#editRack").hidden = !ADMIN;
    $("#editPlan").hidden = !ADMIN;
    $("#importCard").hidden = !ADMIN;
    $("#backupCard").hidden = !ADMIN;
    $("#companyCard").hidden = !ADMIN;
    $("#longCard").hidden = !ADMIN;
    for (const c of ["#billCard", "#supCard", "#billPayCard", "#billSendCard"]) $(c).hidden = !ADMIN;
    $("#acctBills").hidden = !ADMIN;
    $("#tourAdmin").hidden = !ADMIN;
    $("#support").hidden = !ADMIN;
    renderBills();
    if (storageShown()) renderStorage(); // Give access is an admin's (UX 11)
    $("#trackCard").hidden = !ADMIN;
    $("#peopleCard").hidden = !ADMIN;
    $("#alertCard").hidden = !ADMIN;
    $("#custCard").hidden = !ADMIN;
    $("#sckCard").hidden = !ADMIN || COPY.builtInPlan;
    // Settings' admin sections (Company, People and access, Billing) and their lines in the phone's list.
    for (const k of ADMIN_SECS) $("#set-" + k).hidden = $(`#setList [data-setsec="${k}"]`).hidden = !ADMIN;
    if (!ADMIN && ADMIN_SECS.includes($("#setMain").dataset.sec)) setSection(null);
    if (!ADMIN) Editor.adminLost();
    if (!ADMIN && st.mode === "rack") {
      st.mode = "info";
      if (started) renderSide();
    }
  }
  if (d.items) {
    const all = new Map([...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED].map(i => [i.id, i]));
    d.items.forEach((doc, id) => {
      if (!doc) {
        all.delete(id);
        dropDeleting(id);
        return;
      }
      const cur = all.get(id);
      if (cur) {
        Object.keys(cur).forEach(k => {
          if (k !== "id" && !(k in doc)) delete cur[k];
        });
        Object.assign(cur, doc);
      } else all.set(id, { ...doc, id });
    });
    sortItems(all.values());
  }
  if (d.racks) {
    // The shelves' setup (BA:6) as saved now, whole (meta/racks is heard whole); shelves are built again from it below.
    setShelfSet(Object.fromEntries(Object.entries(d.racks).filter(([, r]) => r.kind === "shelf")));
    setRackSet(withPrinted(addedRacks(d.racks)));
    Object.entries(d.racks).forEach(([id, r]) => {
      if (!r.kind && RACKS[id]) {
        RACKS[id].len = r.len;
        RACKS[id].depth = r.depth ?? null;
        if (r.bay) RACKS[id].bay = r.bay;
        else delete RACKS[id].bay;
        if (r.bayLevels) RACKS[id].bayLevels = r.bayLevels;
        else delete RACKS[id].bayLevels;
        RACKS[id].levels = r.levels;
      }
    });
    // A measured floor plan draws racks and shelves at their length and depth (BA:5a); shelves are built again.
    racksResized();
  }
  if (d.pl) {
    PL.ids = d.pl.ids.slice();
    PL.picked = d.pl.picked.filter(id => PL.ids.includes(id));
    PL.asked = { ...(d.pl.asked || {}) };
    listHeard();
  }
  if (d.holds) setHolds(d.holds);
  if (d.requests) setReqs(d.requests);
  if (d.late) setLate(d.late);
  if (d.counts) setCounts(d.counts);
  if (d.prints) SCK.prints = d.prints;
  if (d.printed) {
    setPrinted(d.printed);
    setRackSet(withPrinted(RACK_SET));
    racksResized();
  }
  if (d.company) showCompany(companyOf(d.company, COPY.name));
  if ("people" in d) showPeople(d.people);
  if ("alerts" in d) setAlerts(d.alerts);
  if ("billing" in d) {
    setBilling(d.billing);
    setSupplyList(d.billing);
    suppliesChanged();
  }
  if ("people" in d || "alerts" in d) showAlerts();
  if ("customers" in d) showCustomers(d.customers);
  if (d.layout) {
    SAVED = d.layout;
    $("#editPlan").disabled = false;
    // While editing, the admin's own draft stays on screen; Save will ask whose version to keep.
    if (Editor.editing()) Editor.serverChanged(SAVED);
    else showSaved();
  }
  if (d.notSaved) sayNotSaved(d.notSaved);
  if (started) redrawRemote();
  checkSetup();
}
// Rack labels printed for a rack added on screen (SU:3a): from now on its letters are never given to another rack,
// even if it is deleted (its labels may be up).
export function rackPrinted(F) {
  const r = F && RACKS[F.rack];
  if (!r || !r.added || PRINTED[r.id]) return;
  setPrinted({ ...PRINTED, [r.id]: true });
  r.printed = true;
  if (RACK_SET[r.id]) RACK_SET[r.id] = { ...RACK_SET[r.id], printed: true };
  Sync.markPrinted(r.id);
}
// A rack's length or depth changed: a measured floor plan draws it at its new size (the editor's draft too).
export function racksResized() {
  if (Editor.editing()) Editor.refit();
  else usePlan(ITEMS_L);
}
// A floor plan saved with a new shelf on it (BA:6): the shelf gets its setup, with the next free letter (never one a
// rack side or any shelf ever had), 73 in long (in a measured plan, the size typed for it), the levels a guess.
export function giveShelfLetters(plan) {
  const have = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET),
    onPlan = new Set(plan.map(i => i.id));
  for (const p of plan.filter(i => i.kind === "shelf" && !have[i.id])) {
    const letter = nextShelfLetter(DEFAULT_RACK_SETUP, SAVED_SET(), onPlan);
    if (!letter) return;
    retireFreed([letter], onPlan); // a deleted rack's letter given to a new shelf (SU:3a)
    const S = newShelf(letter);
    if (p.lengthFt > 0 && p.widthFt > 0) {
      S.len = Math.min(RACK_LEN_MAX, Math.max(24, Math.round(Math.max(p.lengthFt, p.widthFt) * 12)));
      const d = Math.round(Math.min(p.lengthFt, p.widthFt) * 12);
      if (goodDepth(d)) S.depth = d;
    }
    SHELF_SET[p.id] = S;
  }
}
// A floor plan saved with a new rack on it (SU:3a): the rack gets its setup from what Add › Rack asked (pending: by id,
// { sides: "both" | "w" | "e", len, levels }), with the next free letters, left side first. Letters held by a rack
// deleted in this same save are given back if its labels were never printed. A rack on the plan with no setup and
// nothing asked (its setup never reached the database) gets both sides, 1,200 in and 3 levels.
// A deleted rack whose letters were just given again (its labels never printed) holds them no more: marked gone, so
// going back to an older floor plan can't bring back two racks, or a rack and a shelf, with the same letters.
function retireFreed(letters, onPlan) {
  for (const [id, r] of Object.entries(RACK_SET))
    if (!onPlan.has(id) && !r.printed && !r.gone && Object.values(r.sides).some(c => letters.includes(c)))
      RACK_SET[id] = { ...r, gone: true };
}
export function giveRackLetters(plan, pending = {}) {
  const onPlan = new Set(plan.map(i => i.id)),
    // built-in only: they have their letters in the code.
    builtIn = new Set(DEFAULT_RACK_SETUP.racks.map(r => r.id));
  for (const p of plan.filter(
    i => i.kind === "rack" && !builtIn.has(i.id) && (!RACK_SET[i.id] || RACK_SET[i.id].gone),
  )) {
    const old = RACK_SET[p.id], // gone, and brought back by an older floor plan: its old sides, length and levels
      a =
        pending[p.id] ||
        (old
          ? {
              sides: Object.keys(old.sides).length === 2 ? "both" : Object.keys(old.sides)[0],
              len: old.len,
              levels: old.levels.length,
            }
          : { sides: "both", len: 1200, levels: 3 }),
      want = a.sides === "both" ? ["w", "e"] : [a.sides],
      letters = nextLetters(DEFAULT_RACK_SETUP, SAVED_SET(), want.length, onPlan);
    if (!letters) return;
    retireFreed(letters, onPlan);
    RACK_SET[p.id] = newRack(Object.fromEntries(want.map((side, i) => [side, letters[i]])), a.len, a.levels);
  }
}
// The letters a floor plan being edited would give when saved (SU:3a): new racks first, in plan order, then new
// shelves, as giveRackLetters and giveShelfLetters do. { id: ["G", "H"] }; an id left out gets none (run out).
export function pendingLetters(plan, pending = {}) {
  const onPlan = new Set(plan.map(i => i.id)),
    // built-in only: they have their letters in the code.
    builtIn = new Set(DEFAULT_RACK_SETUP.racks.map(r => r.id)),
    have = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET),
    set = SAVED_SET(),
    out = {};
  for (const p of plan.filter(
    i => i.kind === "rack" && !builtIn.has(i.id) && (!RACK_SET[i.id] || RACK_SET[i.id].gone),
  )) {
    const a = pending[p.id] || { sides: "both" },
      want = a.sides === "both" ? ["w", "e"] : [a.sides],
      letters = nextLetters(DEFAULT_RACK_SETUP, set, want.length, onPlan);
    if (!letters) break;
    set[p.id] = newRack(Object.fromEntries(want.map((side, i) => [side, letters[i]])), 1200, 1);
    out[p.id] = letters;
  }
  for (const p of plan.filter(i => i.kind === "shelf" && !have[i.id])) {
    const c = nextShelfLetter(DEFAULT_RACK_SETUP, set, onPlan);
    if (!c) break;
    set[p.id] = newShelf(c);
    out[p.id] = [c];
  }
  return out;
}
// Draws the floor plan as last saved (a plan that has lost one of the racks is refused, and the one before stays).
export function showSaved() {
  if (!useSaved({ items: (SAVED && SAVED.items) || DEFAULT_LAYOUT.items })) return false;
  usePlan(LAYOUT);
  setPlanNew(true);
  return true;
}
