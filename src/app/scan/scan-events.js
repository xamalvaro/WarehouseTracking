// Taps and typing in the scanner sheet, a scanner gun's keys, and links from a label.
import { sectionAt } from "../../racks.js";
import * as Sync from "../../sync.js";
import { MAX_SIZE } from "../../model.js";
import { ME, $ } from "../base/dom.js";
import { dimsOf, weightIn, SIZE_ERR, WEIGHT_ERR, fieldsFrom, itemName, itemFields } from "../base/items.js";
import { st, LOG, SC } from "../base/state.js";
import { geo, scW, syncWin, renderSide } from "../aisle/aisle.js";
import { openFace } from "../aisle/open-views.js";
import { needsSpot, findAny } from "../base/item-lists.js";
import { persist } from "../data/saving.js";
import { parseCode, locInfo } from "../base/places.js";
import { takeOff } from "../lists/pick-list.js";
import { undoLast } from "../items/moves.js";
import { changed } from "../data/redraw.js";
import { handleCode, carryAdd, doPlace } from "./scan.js";
import { setStacked, doFloor } from "../items/floor-loads.js";
import {
  openScan,
  closeScan,
  renderScan,
  bestSpotFor,
  LAST_LINK,
  lastLink,
  renderInHand,
  unsavedForm,
} from "./scan-sheet.js";
import { camStart, camStop } from "./camera.js";
import { DAMAGE_ERR, damageIn, damageHist } from "../items/item-details.js";
import { askCustomer } from "../items/customer-name.js";
import { openSpot } from "../items/find-spot.js";
import { openFloor } from "../items/floor-load-popup.js";
import { PL, pickStats, openPick } from "../lists/pick-list.js";
import { openCount } from "../lists/count.js";
import { SLIPS, printSlips, slipOfItem } from "../lists/packing-slips.js";
import { openTruck } from "../truck/truck-page.js";
import { leaveSettings } from "../settings/settings.js";

// Open the rack view at a section; optionally start "Add item here" for an item that needs a spot.
// Find a spot's Show: the aisle opens already scrolled to that bay, with it marked, so its fade-in shows the spot and
// not the start of the rack (which slid away when the fade ended, its loads looking like ones left behind).
export async function showSection(L, place) {
  leaveSettings();
  const F = L.F,
    g = geo(L.r, F.side),
    x0 = g.padL + (F.side !== "e" ? L.a : L.r.len - L.b) * g.s,
    w = (L.b - L.a) * g.s,
    sc = $("#scroller"),
    G = g.at(sectionAt(L.r, L.a)), // that bay's beam heights (4A)
    li = G.lv.findIndex(l => l.id === L.lv.id),
    left = () => Math.max(0, Math.min(g.W - scW(), x0 + w / 2 - scW() / 2)),
    markIt = () => {
      sc.querySelectorAll(".secmark").forEach(e => e.remove());
      sc.querySelector("svg").insertAdjacentHTML(
        "beforeend",
        `<rect class="secmark" x="${x0}" y="${G.lim[li]}" width="${w}" height="${G.base[li] - G.lim[li]}" fill="var(--accent)" fill-opacity=".18" stroke="var(--accent)" stroke-width="3" pointer-events="none"/>`,
      );
    };
  if (st.view === "av" && st.face === F.id) {
    sc.scrollTo({ left: left() });
    syncWin();
    markIt();
  } else {
    await openFace(F.id, { left: left(), drawn: markIt });
    if (st.view !== "av" || st.face !== F.id) return;
    if (!sc.querySelector(".secmark")) markIt(); // drawn again since (more of the rack came into view)
  }
  setTimeout(() => sc.querySelectorAll(".secmark").forEach(e => e.remove()), 4000);
  if (place) {
    st.mode = "place";
    st.place = true;
    st.sel = null;
    sc.classList.add("placing");
    renderSide();
    $("#msg").className = "msg";
    $("#msg").textContent = st.moving
      ? `Pick a spot for ${findAny(st.moving) ? itemName(findAny(st.moving)) : ""}.`
      : "Pick a spot for the new item.";
  }
}
// A hand-held scanner gun types the code fast and presses Enter: treat that as a scan.
let kb = "",
  kbT = 0,
  kbS = 0;
// A label scanned with the phone's own camera opens the site with #s=CODE.
export function fromLink() {
  const m = (location.hash + location.search).match(/[#&?]s=([A-Za-z0-9-]+)/);
  if (!m) return;
  try {
    history.replaceState(null, "", location.pathname);
  } catch (e) {}
  handleCode(m[1], "link");
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireScanEvents() {
  // ---- scanner events ----
  $("#scanTop").addEventListener("click", () => openScan({ camera: true }));
  $("#scanFab").addEventListener("click", () => openScan({ camera: true }));
  $("#inhand").addEventListener("click", () => openScan({ camera: true }));
  $("#scanClose").addEventListener("click", closeScan);
  $("#scan").addEventListener("click", e => {
    if (e.target.id === "scan") closeScan();
  });
  $("#camToggle").addEventListener("click", () => (SC.camOn ? camStop() : camStart()));
  $("#multi").addEventListener("change", e => {
    SC.multi = e.target.checked;
    if (!SC.multi && SC.carry.length > 1) SC.carry = SC.carry.slice(-1);
    persist();
    renderScan();
  });
  $("#codeForm").addEventListener("submit", e => {
    e.preventDefault();
    const v = $("#codeIn").value;
    if (!v.trim()) return;
    $("#codeIn").value = "";
    handleCode(v, "typed");
  });
  $("#scanbox").addEventListener("click", e => {
    const t = e.target;
    const pd = t.closest("[data-putdown]");
    if (pd) {
      SC.carry = SC.carry.filter(id => id !== pd.dataset.putdown);
      if (!unsavedForm()) SC.view = null;
      persist();
      renderScan();
      return;
    }
    const c = t.closest("[data-carry]");
    if (c) {
      carryAdd(c.dataset.carry);
      SC.view = null;
      renderScan();
      return;
    }
    const b = t.closest("[data-sc]");
    if (!b) return;
    const a = b.dataset.sc,
      v = SC.view,
      pr = v && v.problem;
    if (a === "undo") undoLast();
    if (a === "tasklist") {
      const k = SC.task;
      closeScan();
      k === "count" ? openCount() : openPick();
      return;
    }
    if (a === "load") {
      closeScan();
      openPick();
      return openTruck({ load: true });
    }
    if (a === "pickadd" && v) {
      if (!PL.ids.includes(v.id)) PL.ids.push(v.id);
      if (!PL.picked.includes(v.id)) PL.picked.push(v.id);
      const t = pickStats();
      SC.view = { type: "ok", big: `Picked ${itemName(findAny(v.id))}`, text: `${t.picked} of ${t.n} picked.` };
      persist();
      renderScan();
      renderInHand();
      return;
    }
    if (a === "alt" && pr && pr.alt) doPlace(pr.ids, pr.alt.L, pr.alt.lvId);
    if (a === "samelast") {
      const f = $("#newForm"),
        l = lastLink();
      if (f && l) {
        f.customer.value = l.customer;
        f.job.value = l.job;
        if (l.type) {
          f.type.value = l.type;
          f.l.value = l.l;
          f.w.value = l.w;
          f.h.value = l.h;
          f.weight.value = l.weight ?? "";
        }
      }
    }
    if (a === "best") {
      // Worked out again now: a spot taken or a shelf turned on another phone since the card was drawn isn't offered.
      const s = bestSpotFor(),
        id = SC.carry[0];
      if (!s) return renderScan();
      closeScan();
      st.moving = id;
      st.draft = dimsOf(findAny(id));
      showSection(s, true);
    }
    if (a === "both" && v && v.type === "putdown") {
      SC.multi = true;
      $("#multi").checked = true;
      SC.carry = [v.had, v.id].filter(id => findAny(id));
      SC.view = null;
      persist();
      renderScan();
    }
    if (a === "newlabel" && v) {
      SC.view = { type: "blank", code: v.code };
      renderScan();
    }
    if (a === "okay" || a === "newcancel") {
      SC.view = null;
      renderScan();
    }
    if (a === "stack" && v && v.stack) {
      setStacked(v.stack, b.checked);
      $('#sstate [data-sc="stack"]')?.focus({ preventScroll: true });
    }
    if (a === "floorany" && v && v.type === "floorfull") doFloor(v.ids, v.code, true);
    if (a === "floorchoose" && v && v.type === "floorfull") {
      const ids = v.ids.filter(id => findAny(id));
      closeScan();
      openFloor(ids, "choose");
    }
    if (a === "slips" && SLIPS) printSlips(SLIPS.recs);
    if (a === "reslip" && v) {
      const rec = slipOfItem(findAny(v.id));
      if (rec) printSlips([rec]);
    }
    if (a === "unship") {
      // Off the pick list too: still ticked there from when it shipped, the next dock label scanned would ship it again.
      const off = takeOff(v.id);
      carryAdd(v.id);
      SC.view = off
        ? {
            type: "info",
            text: `${itemName(findAny(v.id))} is off the pick list now. If it should go out again, add it again.`,
          }
        : null;
      renderScan();
    }
    // Too deep: no level of that rack or shelf will do, so Find a spot for another.
    if (a === "spot" && pr && findAny(pr.ids[0])) {
      const id = pr.ids[0];
      closeScan();
      openSpot(id);
    }
    if (a === "screen" && pr) {
      const it = findAny(pr.ids[0]);
      closeScan();
      st.draft = dimsOf(it);
      st.moving = it.id;
      showSection(pr.L, true);
    }
    if (a === "show") {
      const L = locInfo(parseCode(b.dataset.code));
      closeScan();
      if (!L.err) showSection(L, false);
    }
  });
  $("#scanbox").addEventListener("submit", e => {
    if (e.target.id !== "newForm") return;
    e.preventDefault();
    const f = e.target,
      v = itemFields(
        { customer: f.customer.value, job: f.job.value, ...fieldsFrom(f) },
        { unknown: f.unknown.checked },
      ),
      msg = $("#newMsg");
    if (v.err) {
      msg.textContent = v.err;
      f[v.miss[0]].focus();
      return;
    }
    // The height starts empty, so a guess is never saved as if it was measured. An unknown item is filled in later: it
    // gets the usual 48 in until then.
    const tall = f.h.value.trim() || (f.unknown.checked && !f.h.validity.badInput ? "48" : "");
    if (!tall) {
      msg.textContent = "Measure the height and type it in.";
      f.h.focus();
      return;
    }
    const d = { type: f.type.value, l: Math.round(+f.l.value), w: Math.round(+f.w.value), h: Math.round(+tall) };
    if ([d.l, d.w, d.h].some(x => !(x >= 1 && x <= MAX_SIZE))) {
      msg.textContent = SIZE_ERR;
      return;
    }
    const wt = weightIn(f.weight);
    if (Number.isNaN(wt)) {
      msg.textContent = WEIGHT_ERR;
      f.weight.focus();
      return;
    }
    if (wt !== null) d.weight = wt;
    const dmg = damageIn(f);
    if (dmg === null) {
      msg.textContent = DAMAGE_ERR;
      f.damage.focus();
      return;
    }
    if (askCustomer(f.customer, null, () => f.requestSubmit())) return;
    const it = {
      id: Sync.newId(),
      addedAt: Date.now(),
      addedBy: Sync.email(),
      code: SC.view.code,
      ...v.f,
      ...d,
      rack: null,
      flag: false,
      by: ME(),
      t: Date.now(),
      note: "",
    };
    if (dmg) {
      it.damage = dmg;
      it.flag = true; // under Needs attention until an admin clears it
      it.hist = [damageHist(dmg)];
    }
    needsSpot.push(it);
    if (it.customer && it.job)
      try {
        localStorage.setItem(
          LAST_LINK,
          JSON.stringify({
            customer: it.customer,
            job: it.job,
            type: it.type,
            l: it.l,
            w: it.w,
            h: it.h,
            weight: it.weight ?? null,
          }),
        );
      } catch (e) {}
    LOG.push({ kind: "link", id: it.id, moves: [], t: Date.now() });
    carryAdd(it.id);
    SC.view = {
      type: "info",
      text: `Linked label ${it.code.slice(2)} to ${itemName(it)}. Now scan where it goes.`,
      undo: true,
    };
    changed();
  });
  document.addEventListener(
    "keydown",
    e => {
      const tg = e.target;
      // A tick box on the truck page (TP:4) isn't typed in: a scan with the cursor on one is heard.
      if (tg && tg.matches && tg.matches("input,textarea,select") && !tg.closest("#tkPick")) return;
      const now = performance.now();
      if (e.key === "Enter") {
        if (kb.length >= 3 && (now - kbS) / kb.length < 35) {
          const p = parseCode(kb);
          if (p) {
            e.preventDefault();
            e.stopImmediatePropagation();
            kb = "";
            handleCode(p, "gun");
            return;
          }
        }
        kb = "";
        return;
      }
      if (e.key.length === 1) {
        if (now - kbT > 80) {
          kb = "";
          kbS = now;
        }
        kb += e.key;
        kbT = now;
      }
    },
    true,
  );
  addEventListener("hashchange", fromLink);
}
