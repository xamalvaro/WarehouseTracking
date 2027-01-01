// Edit floor plan (admins): joins the editor (src/editor.js) to the map.
import { LAYOUT, useSaved } from "../../floorplan.js";
import { viewBox } from "../../layout.js";
import { followPins } from "../../pin.js";
import { DEFAULT_RACK_SETUP, shelfSetup, nextShelfLetter } from "../../racks.js";
import * as Editor from "../../editor.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { ME, $, PHONE, SHORT, toast } from "../base/dom.js";
import { ITEMS_L, SHELF_SET, RACK_SET, SAVED_SET, RK, FC, sizesNow, usePlan } from "../base/racks-drawn.js";
import { ITEMS, LOST, FLOOR_LOADS } from "../base/item-lists.js";
import { when } from "../base/items.js";
import { drawPlan, renderOverview } from "./overview.js";
import { st } from "../base/state.js";
import { setDV, DV, drawElev } from "../aisle/aisle.js";
import {
  rackFormHtml,
  openRackDraft,
  keepRackForm,
  keptRacks,
  forgetKept,
  rackFormChanged,
  saveOpenRack,
} from "../aisle/edit-rack.js";
import { close3dView } from "./view-3d.js";
import { whereText } from "../base/places.js";
import { persist } from "../data/saving.js";
import { ADMIN, SAVED, giveShelfLetters, giveRackLetters, pendingLetters, showSaved } from "../data/from-server.js";
import { changed } from "../data/redraw.js";
import { loadsOn, pinnedOf } from "../base/floor-places.js";
import { renderLabels } from "../scan/print-labels.js";
import { HIST_MAX } from "../items/item-details.js";
import { PZ, PN, endPin } from "./pins.js";
import { countFollowsShelf } from "../lists/count.js";
import { checkSetup } from "../setup/setup-screen.js";
import { sckFlag, sckSet } from "../setup/checklist-card.js";
import { chainStop, taskShow } from "../setup/show-me.js";

let beforeEdit = null;
export const setBeforeEdit = v => (beforeEdit = v);
// Edit floor plan, for admins; pick: a shape to select at once (from the 3D view).
export function editPlan(pick) {
  if (!ADMIN || !SAVED || st.view !== "ov" || st.busy) return;
  close3dView(true); // the editor has the flat map
  beforeEdit = ITEMS_L;
  // Placing a pin or looking at one (FP:2) ends: the editor has the whole plan, and its own taps.
  if (PN.on || PN.look || PZ) endPin();
  Editor.start(SAVED, pick);
  checkSetup();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireEditPlan() {
  Editor.setup({
    wrap: $("#planwrap"),
    card: $(".plancard"),
    bar: $("#edbar"),
    panel: $("#edpanel"),
    startBtn: $("#editPlan"),
    // A rack selected in the editor: its length and levels form, in the side panel.
    rackForm: (el, id) => {
      if (!RK(id)) return;
      st.rackDraft = openRackDraft(id);
      el.innerHTML = rackFormHtml(st.rackDraft, false);
    },
    keepRackForm,
    keptRacks,
    rackFormChanged,
    saveRackForm: form => {
      chainStop(); // Show me rack by rack doesn't go on to the next rack: the editor is closing
      return saveOpenRack(form);
    },
    plan: () => ITEMS_L,
    show: items => {
      usePlan(items);
      drawPlan();
    },
    box: () => viewBox(ITEMS_L),
    save: Sync.saveLayout,
    // A whole-plan tool moved every shape (FP:2): each pin follows the shape it was nearest to, with "Pin moved with the
    // floor plan" in its history (not a move: who moved it last and when stay).
    pinsFollow: (before, after) => {
      const its = FLOOR_LOADS.filter(pinnedOf),
        to = followPins(before, after, Object.fromEntries(its.map(it => [it.id, it.pin]))),
        now = Date.now();
      for (const it of its) {
        if (!to[it.id]) continue;
        it.pin = to[it.id];
        (it.hist = it.hist || []).push({
          from: whereText(it),
          to: whereText(it),
          what: "followed",
          by: ME(),
          t: now,
          how: "pin",
        });
        if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
      }
      const n = Object.keys(to).length;
      if (n) changed();
      return n;
    },
    // Saved: keep showing it. Cancelled or kept theirs: the floor plan as last saved (or as before, if that's refused).
    end: (items, newRacks) => {
      chainStop(); // Show me rack by rack (TU:2) ends with the editor
      forgetKept();
      if (items) sckSet("task", true); // the first task (TU:2) goes on the first Save
      const ok = items ? useSaved({ items }) : showSaved();
      if (ok && items) {
        giveRackLetters(LAYOUT, newRacks); // first: a deleted rack's letters may go to a new one (SU:3a)
        giveShelfLetters(LAYOUT);
        usePlan(LAYOUT);
        persist(); // a new rack's or shelf's setup, with its letters
      }
      if (!ok) usePlan(beforeEdit);
      setDV(DV + 1);
      renderOverview();
      // Shelves may have come or gone with the plan shown now (standard 27): the label sheet and a count follow.
      countFollowsShelf();
      renderLabels();
      checkSetup(); // set aside, then Edit floor plan cancelled: "Set up your warehouse" is offered again (SU:3b)
    },
    toast,
    when,
    // Every id a shelf or added rack ever had: a deleted one keeps its entry, so a new one never takes its id (BA:6).
    shelfIds: () => [...Object.keys(shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)), ...Object.keys(RACK_SET)],
    // A rack added on screen (SU:3a): { added, letters, printed, items }; a built-in rack: { added: false }. A new rack
    // not saved yet: { added, pending: true }. Racks can be added and deleted only on a copy with no built-in plan.
    rack: id => {
      const r = RACK_SET[id];
      if (r && !r.gone)
        return {
          added: true,
          letters: Object.values(r.sides),
          printed: !!r.printed,
          items: [...ITEMS, ...LOST].filter(i => i.rack === id).length,
        };
      // built-in only: GK's racks are never added or deleted on screen.
      return { added: !COPY.builtInPlan && !DEFAULT_RACK_SETUP.racks.some(x => x.id === id), pending: true };
    },
    // Racks added on screen with items on them (SU:3a): a save can't take one off the plan.
    racksInUse: () =>
      Object.keys(RACK_SET)
        .filter(id => [...ITEMS, ...LOST].some(i => i.rack === id))
        .map(id => ({ id, name: (LAYOUT.find(i => i.id === id) || {}).name || "A rack" })),
    // Racks added on screen, on the plan as last saved, whose labels were printed (SU:3a).
    racksPrinted: () =>
      Object.entries(RACK_SET)
        .map(([id, r]) => [r, LAYOUT.find(i => i.id === id && i.kind === "rack")])
        .filter(([r, p]) => r.printed && !r.gone && p)
        .map(([, p]) => ({ id: p.id, name: p.name })),
    // The letters each new rack and shelf on the plan being edited gets when it is saved (SU:3a).
    letters: (plan, pending) => pendingLetters(plan, pending),
    // A shelf's letter and how many items are on it (one holding items can't be deleted), or the letter a new one gets.
    shelf: id => {
      const e = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)[id];
      return e
        ? { letter: e.letter, items: [...ITEMS, ...LOST].filter(i => i.rack === id).length }
        : { next: nextShelfLetter(DEFAULT_RACK_SETUP, SAVED_SET()) };
    },
    // How many loads are in a floor storage, by letter: one with loads on it can't be deleted (BA:4b).
    loadsOn: code => loadsOn(code).length,
    // A measured floor plan draws racks at their length and depth as saved now (BA:5a).
    racks: sizesNow,
    // The first task (TU:2): on a new copy whose floor plan is as Set up the map saved it (its first save), for admins,
    // until "I've got it" on this phone. Its Show me step 1 is in the Show me section.
    firstTask: () => !COPY.builtInPlan && ADMIN && !!SAVED && SAVED.rev === 1 && !sckFlag("task"),
    firstTaskDone: () => sckSet("task", true),
    firstTaskShow: racks => taskShow(racks),
  });
  $("#editPlan").addEventListener("click", () => editPlan());
  $("#planwrap").addEventListener("pointerover", e => {
    if (e.pointerType === "touch") return; // a finger has no hover: this would redraw the plan before the tap counts
    const f = e.target.closest(".face");
    document.querySelectorAll("#planwrap .lane.on").forEach(l => {
      if (!st.busy) l.classList.remove("on");
    });
    if (f) $(`#planwrap .lane[data-walk="${CSS.escape(FC(f.dataset.face).walk)}"]`)?.classList.add("on");
  });
  [PHONE, SHORT].forEach(m =>
    m.addEventListener("change", () => {
      if (st.view === "av") drawElev();
    }),
  );
}
