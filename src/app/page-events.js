// Taps, typing and keys on the map and the aisle view, handed to the screen they belong to.
import { inFeet } from "../layout.js";
import { sectionAt, levelsIn } from "../racks.js";
import { $ } from "./base/dom.js";
import { WALKS, SHELVES, RK, FC, walkOf } from "./base/racks-drawn.js";
import { weightIn } from "./base/items.js";
import { ITEMS } from "./base/item-lists.js";
import { mark } from "./map/draw-items.js";
import { st } from "./base/state.js";
import { ensureWin, syncWin, drawElev, sideIntoView, renderSide } from "./aisle/aisle.js";
import { skipAll, openFace, backToOverview } from "./aisle/open-views.js";
import { openFloorView, leaveFloorView } from "./map/floor-view.js";
import { updDraftSize, showGhost, placeClick } from "./aisle/place-item.js";
import {
  draftList,
  bayLine,
  rackDraftOf,
  LIMIT_ERR,
  redrawRackForm,
  rackAct,
  syncDraft,
  saveRack,
} from "./aisle/edit-rack.js";
import { search, showRes, toggleFilter, applyFilters, goToItem, lookInShipped } from "./items/search.js";
import { persist } from "./data/saving.js";
import { carryAdd } from "./scan/scan.js";
import { openScan, closeScan } from "./scan/scan-sheet.js";
import { showSection } from "./scan/scan-events.js";
import { printOne } from "./scan/print-labels.js";
import { saveDetails } from "./items/item-details.js";
import { startMove, closeQuick } from "./aisle/drag-item.js";
import { openSpot, closeSpot } from "./items/find-spot.js";
import { openFloor, closeFloor } from "./items/floor-load-popup.js";
import { PN } from "./map/pins.js";
import { DLGS, closeDlg } from "./base/dialogs.js";
import { togglePick } from "./lists/pick-list.js";

let winQ = false;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePageEvents() {
  document.addEventListener("click", e => {
    const t = e.target;
    const rk = t.closest("[data-rk]");
    if (rk) {
      rackAct(rk.closest(".rackform"), rk);
      return;
    }
    const face = t.closest("[data-face]");
    if (face && st.view === "ov" && !st.busy) {
      openFace(face.dataset.face);
      return;
    }
    // A shelf on the overview plan (BA:6): its shelf view opens, zooming in like walking into an aisle. From the Empty
    // space list (BA:6c), in any view: the list closes and the shelf view opens, as for a recently viewed shelf.
    const sv = t.closest("[data-sv]");
    if (sv && sv.closest("#res") && !st.busy) {
      $("#res").hidden = true;
      $("#q").blur();
      const S = SHELVES[sv.dataset.sv];
      if (S && !(st.view === "av" && st.face === S.id + S.reach)) openFace(S.id + S.reach);
      return;
    }
    if (sv && st.view === "ov" && !st.busy) {
      const S = SHELVES[sv.dataset.sv];
      if (S) openFace(S.id + S.reach);
      return;
    }
    const fvb = t.closest("[data-fv]");
    // From the Empty space list (BA:5b), in any view: the list closes, as for a rack's empty space, and the floor view
    // opens from the overview (out of another floor view at once, out of an aisle the usual way).
    if (fvb && fvb.closest("#res") && !st.busy) {
      $("#res").hidden = true;
      $("#q").blur();
      (async () => {
        if (st.view === "fv") leaveFloorView();
        else if (st.view === "av") await backToOverview();
        if (st.view === "ov") openFloorView(fvb.dataset.fv);
      })();
      return;
    }
    if (fvb && st.view === "ov" && !st.busy) {
      openFloorView(fvb.dataset.fv);
      return;
    }
    const pn = t.closest("[data-pin]");
    if (pn && !PN.on && !st.busy) {
      openFloor([pn.dataset.pin], "load");
      return;
    }
    const fl = t.closest("[data-fload]");
    if (fl) {
      openFloor([fl.dataset.fload], "load");
      return;
    }
    const itb = t.closest("[data-item]");
    if (itb) {
      goToItem(itb.dataset.item);
      return;
    }
    const shq = t.closest("[data-shipq]");
    if (shq) {
      lookInShipped(shq.dataset.shipq);
      return;
    }
    const rvf = t.closest("[data-rvface]");
    if (rvf) {
      $("#res").hidden = true;
      $("#q").blur();
      if (!(st.view === "av" && st.face === rvf.dataset.rvface)) openFace(rvf.dataset.rvface);
      return;
    }
    const gp = t.closest("[data-gap]");
    if (gp) {
      const [f, lv, a, b] = gp.dataset.gap.split("|"),
        F = FC(f),
        r = RK(F.rack);
      $("#res").hidden = true;
      $("#q").blur();
      showSection(
        { F, r, lv: levelsIn(r, sectionAt(r, +a)).find(l => l.id === lv), a: +a, b: +b, sec: sectionAt(r, +a) },
        false,
      );
      return;
    }
    if (t.closest("#back,#fvBack")) {
      backToOverview();
      return;
    }
    const pk = t.closest('[data-act="pickup"]');
    if (pk && st.sel) {
      carryAdd(st.sel);
      openScan({ camera: true });
      return;
    }
    const po = t.closest('[data-act="printone"]');
    if (po && st.sel) {
      printOne(st.sel);
      return;
    }
    if (t.closest("#turn")) {
      const w = walkOf(st.face),
        o = w.faces.find(x => x !== st.face);
      if (o) openFace(o);
      return;
    }
    const wk = t.closest("#walks [data-walk]");
    if (wk) {
      const w = WALKS.find(x => x.id === wk.dataset.walk);
      if (walkOf(st.face).id !== w.id) openFace(w.faces[0]);
      return;
    }
    if (t.closest("#addHere")) {
      st.mode = "place";
      st.sel = null;
      st.draft = st.draft || { type: "pallet", l: 40, w: 48, h: 48 };
      st.place = true;
      $("#scroller").classList.add("placing");
      drawElev();
      renderSide();
      $("#msg").className = "msg";
      $("#msg").textContent = "Point at a level on the rack.";
      return;
    }
    if (t.closest("#editRack")) {
      st.rackDraft = rackDraftOf(FC(st.face).rack);
      st.mode = "rack";
      st.place = null;
      $("#scroller").classList.remove("placing");
      renderSide();
      $("#side input")?.focus();
      return;
    }
    const act = t.closest("[data-act]");
    if (act) {
      const a = act.dataset.act;
      if (a === "more" && st.sel) {
        st.more = st.more === st.sel ? null : st.sel;
        renderSide();
        $('#side [data-act="more"]')?.focus();
        return;
      }
      if (a === "move" && st.sel) {
        startMove(st.sel);
        return;
      }
      if (a === "details" && st.sel) {
        st.mode = "details";
        // What the form started from: only what you change is saved, so someone else's change to another field stays.
        st.detBase = { ...ITEMS.find(i => i.id === st.sel) };
        renderSide();
        $("#detForm input")?.focus();
        return;
      }
      if (a === "detcancel") {
        st.mode = "item";
        renderSide();
        return;
      }
      if (a === "addpick" && st.sel) {
        togglePick(st.sel);
        renderSide();
        return;
      }
      if (a === "findspot") {
        openSpot(st.moving || st.sel);
        return;
      }
      if (a === "close" || a === "cancel") {
        st.mode = "info";
        st.sel = null;
        st.place = null;
        st.moving = null;
        $("#scroller").classList.remove("placing");
        $("#msg").textContent = "";
        drawElev();
        renderSide();
      }
      if (a === "flag") {
        const it = ITEMS.find(i => i.id === st.sel);
        it.flag = !it.flag;
        st.dirty = true;
        persist();
        if (it.flag && !it.note) it.note = "Flagged from the rack view";
        drawElev();
        renderSide();
      }
      return;
    }
    const it = t.closest("#scroller .it");
    if (it && !st.place) {
      st.sel = it.dataset.id;
      st.mode = "item";
      mark("sel", it.dataset.id);
      renderSide();
      sideIntoView();
      return;
    }
    const fc = t.closest("[data-filter]");
    if (fc) {
      toggleFilter(fc.dataset.filter);
      $(`#fchips [data-filter="${fc.dataset.filter}"]`)?.focus();
      return;
    }
    const uf = t.closest("[data-unfilter]");
    if (uf) {
      if (uf.dataset.unfilter === "all") st.filters.clear();
      else st.filters.delete(uf.dataset.unfilter);
      applyFilters();
      return;
    }
    if (!t.closest("#res,#q")) $("#res").hidden = true;
  });
  // A rack's or shelf's length or depth in inches, read back in feet under the box as it's typed (inFeet).
  document.addEventListener("input", e => {
    const f = e.target.matches?.("[data-infeet]") && e.target.parentElement.querySelector(".infeet");
    if (f) f.textContent = inFeet(e.target.value);
    const rf = e.target.closest?.(".rackform");
    if (rf && rf.bay && (e.target === rf.bay || e.target === rf.len))
      rf.querySelector(".bayw").textContent = bayLine(Math.round(+rf.len.value), +rf.bay.value);
  });
  // Levels for (4A): the form shows the levels of every bay or of the bay picked; what was typed is kept in the draft.
  document.addEventListener("change", e => {
    const form = e.target.name === "lvfor" && e.target.closest(".rackform");
    if (!form || !st.rackDraft) return;
    const D = syncDraft(form);
    if ((draftList(D) || []).some(l => Number.isNaN(l.maxWeight))) {
      e.target.value = String(D.pick);
      return (form.querySelector(".rackmsg").textContent = LIMIT_ERR);
    }
    D.pick = e.target.value === "all" ? "all" : +e.target.value;
    redrawRackForm(form)?.querySelector(`[name="lvfor"]`)?.focus();
  });
  document.addEventListener("submit", e => {
    if (e.target.classList.contains("rackform")) {
      e.preventDefault();
      saveRack(e.target);
    }
    if (e.target.id === "detForm") {
      e.preventDefault();
      saveDetails(e.target);
    }
  });
  document.addEventListener("keydown", e => {
    for (const d of DLGS)
      if (!$("#" + d).hidden) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeDlg(d);
        }
        return;
      }
    if (!$("#spot").hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSpot();
      }
      return;
    }
    if (!$("#floorDlg").hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeFloor();
      }
      return;
    }
    if (!$("#qmenu").hidden && e.key === "Escape") {
      e.preventDefault();
      closeQuick();
      return;
    }
    if (!$("#scan").hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeScan();
      }
      return;
    }
    if (st.busy) {
      skipAll();
      if (e.key !== "Tab") e.preventDefault();
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".face,.it,.fstore,.shelfv")) {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    if (e.key === "Escape") {
      if (!$("#res").hidden) {
        $("#res").hidden = true;
        return;
      }
      if (st.view === "av" && st.mode !== "info") {
        st.mode = "info";
        st.sel = null;
        st.place = null;
        st.moving = null;
        $("#scroller").classList.remove("placing");
        $("#msg").textContent = "";
        drawElev();
        renderSide();
      }
    }
    if (e.key === "Enter" && e.target.id === "q") {
      const l = search(e.target.value);
      if (l[0]) goToItem(l[0].id);
    }
  });
  $("#scroller").addEventListener("focusin", e => {
    const g = e.target.closest(".it");
    if (g && g.matches(":focus-visible")) mark("focus", g.dataset.id);
  });
  $("#scroller").addEventListener("focusout", () => mark("focus", null));
  $("#skip").addEventListener("pointerdown", e => {
    e.preventDefault();
    skipAll();
  });
  $("#q").addEventListener("input", showRes);
  $("#q").addEventListener("focus", showRes);
  $("#scroller").addEventListener(
    "scroll",
    () => {
      if (winQ) return;
      winQ = true;
      requestAnimationFrame(() => {
        winQ = false;
        syncWin();
        ensureWin();
      });
    },
    { passive: true },
  );
  $("#scroller").addEventListener("pointermove", e => {
    if (st.place) showGhost(e);
  });
  $("#scroller").addEventListener("pointerleave", () => {
    if (st.place && $("#ghost")) $("#ghost").innerHTML = "";
  });
  $("#scroller").addEventListener(
    "click",
    e => {
      if (st.place) {
        e.stopPropagation();
        placeClick(e);
      }
    },
    true,
  );
  document.addEventListener("input", e => {
    if (st.mode === "place" && (["pCust", "pJob", "pUnk"].includes(e.target.id) || e.target.dataset.pd)) {
      st.draft.unknown = $("#pUnk").checked;
      st.draft.customer = $("#pCust").value;
      st.draft.job = $("#pJob").value;
      document.querySelectorAll("#side [data-pd]").forEach(b => (st.draft[b.dataset.pd] = b.value));
      return;
    }
    if (st.mode === "place" && ["pType", "pL", "pW", "pH", "pWt"].includes(e.target.id)) {
      const d = st.draft,
        wt = weightIn($("#pWt"));
      if (wt === null) delete d.weight;
      else d.weight = wt; // NaN until it's good: placeClick says what's wrong
      d.type = $("#pType").value;
      d.l = Math.max(1, +$("#pL").value || 1);
      d.w = Math.max(1, +$("#pW").value || 1);
      d.h = Math.max(1, +$("#pH").value || 1);
      updDraftSize();
    }
  });
  (function () {
    const m = $("#mini");
    let drag = false;
    const go = e => {
      const b = m.getBoundingClientRect(),
        sc = $("#scroller"),
        f = (e.clientX - b.left) / b.width;
      sc.scrollLeft = f * sc.scrollWidth - sc.clientWidth / 2;
      syncWin();
    };
    m.addEventListener("pointerdown", e => {
      drag = true;
      m.setPointerCapture(e.pointerId);
      go(e);
    });
    m.addEventListener("pointermove", e => {
      if (drag) go(e);
    });
    m.addEventListener("pointerup", () => (drag = false));
    m.addEventListener("pointercancel", () => (drag = false));
  })();
}
