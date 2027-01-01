// The 3D view (2026-12-16): opening, closing and what it shows. src/floor3d.js draws it.
import { feetPerUnit } from "../../layout.js";
import { floorLayouts } from "../../floorview.js";
import { sceneOf } from "../../scene3d.js";
import { bayOf, ownBays } from "../../racks.js";
import * as Editor from "../../editor.js";
import { $, esc, RM, plural, html } from "../base/dom.js";
import { ITEMS_L, BY, RACKS, SHELVES, RK, FC, isShelf, faceName } from "../base/racks-drawn.js";
import { along, itemName, typeName, onFace } from "../base/items.js";
import { ITEMS, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { placeText } from "../base/places.js";
import { TOP } from "./floor-plan.js";
import { openFace } from "../aisle/open-views.js";
import { openFloorView } from "./floor-view.js";
import { goToItem } from "../items/search.js";
import { editPlan } from "./edit-plan.js";
import { applyTilt } from "./lights.js";
import { ADMIN, SAVED } from "../data/from-server.js";
import { floorStorages, floorTitle, loadsOn, floorLoadsAt, pinnedOf } from "../base/floor-places.js";
import { modalOpen, leaveSettings } from "../settings/settings.js";

// A model of the floor you can turn, tilt and zoom (src/floor3d.js), opened from 3D in the floor plan's view switch.
// It opens in the floor plan's place (2026-12-17, Alvaro: full screen "limits the user on what they can do"): search,
// Scan, the tiles and the fill list stay in reach around it. Its Full screen button moves it over the whole page (the
// first version), and Esc or the button again brings it back. Anything that shows something on the flat map (a search
// result, an aisle, a pin, Edit floor plan) closes it first, through leaveSettings() (standard 31) or editPlan().
// Its code (three.js) is fetched only the first time someone opens it on a phone, so the map's own download stays as it
// was; the service worker keeps it after that. The button is left off a phone that can't draw 3D or has under 4 GB
// (what Chrome reports; Safari reports nothing and gets it): those keep the raised map. Live, like the rest of the map:
// an item moved on any phone moves in the model. Tap a load, a rack side, a shelf or a floor storage: the pin moves to
// it and the bar under the model says what it is, with a button that opens it as a tap on the map does.
const V3D = { view: null, loading: null, picked: null, inert: null };
export const can3d = (() => {
  try {
    if (navigator.deviceMemory && navigator.deviceMemory < 4) return false;
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
})();
const v3dOpen = () => !$("#v3d").hidden;
const v3dFull = () => $("#v3d").classList.contains("full");
// The model's colours: the page's own, so it follows the Lights and the theme.
export const v3dColors = () => {
  const cs = getComputedStyle(html),
    v = n => cs.getPropertyValue("--" + n).trim();
  return {
    bg: v("bg"),
    floor: v("floor"),
    line: v("line"),
    steel: v("steel"),
    steel2: v("steel2"),
    ink: v("ink"),
    mist: v("mist"),
    accent: v("accent"),
  };
};
// Everything in the model, from what the map has now (sceneOf, src/scene3d.js).
function v3dScene() {
  const fpu = feetPerUnit(ITEMS_L),
    FL = floorLayouts(ITEMS_L, floorLoadsAt(), fpu);
  return sceneOf({
    plan: ITEMS_L,
    racks: Object.values(RACKS)
      .filter(r => BY[r.id])
      .map(r => ({
        id: r.id,
        name: r.name,
        b: BY[r.id],
        len: r.len,
        ...(bayOf(r) ? { bay: r.bay } : {}),
        ...(ownBays(r).length ? { bayLevels: r.bayLevels } : {}),
        levels: r.levels,
        sides: ["w", "e"].filter(sd => FC(r.id + sd)),
      })),
    shelves: ITEMS_L.filter(o => o.kind === "shelf" && SHELVES[o.id]).map(o => ({
      id: o.id,
      name: SHELVES[o.id].name,
      b: o,
      len: SHELVES[o.id].len,
      reach: SHELVES[o.id].reach,
      levels: SHELVES[o.id].levels,
    })),
    items: ITEMS.map(i => ({
      id: i.id,
      rack: i.rack,
      side: i.side,
      level: i.level,
      at: i.at,
      l: i.l,
      w: i.w,
      h: i.h,
      run: along(i),
      type: i.type,
    })),
    floor: Object.values(FL)
      .flatMap(f => f.spots)
      .map(p => ({ ...p, hgt: (findAny(p.id) || {}).h || 40, type: (findAny(p.id) || {}).type })),
    pinned: FLOOR_LOADS.filter(pinnedOf).map(i => ({ id: i.id, pin: i.pin, l: i.l, w: i.w, h: i.h, type: i.type })),
    fpu,
    tone: TOP,
  });
}
// What was picked in the model: a load (its id), a rack side or shelf ("face:R2w", "face:S1f") or a floor storage
// ("fv:A"), as { it } or { face } or { floor }; null when it is gone.
function v3dPicked() {
  const id = V3D.picked;
  if (!id) return null;
  if (id.startsWith("face:")) return FC(id.slice(5)) ? { face: id.slice(5) } : null;
  if (id.startsWith("fv:")) {
    const f = floorStorages().find(o => o.code === id.slice(3));
    return f ? { floor: f } : null;
  }
  const it = findAny(id);
  return it ? { it } : null;
}
// The bar under the model for what was picked: what and where it is, and a button that goes there, as a tap on the map
// does (a load: Open it; a rack side: Walk into Aisle C; a shelf or a floor storage: its view).
function v3dChip() {
  const P = v3dPicked();
  $("#v3dChip").hidden = !P;
  if (!P) return;
  let what, btn;
  if (P.it) {
    what = `<b>${esc(itemName(P.it))}</b> · ${esc(typeName(P.it))}<small>${esc(placeText(P.it))}</small>`;
    btn = "Open it";
  } else if (P.face) {
    const F = FC(P.face),
      n = onFace(P.face).length;
    what = `<b>${esc(faceName(P.face))}</b>${isShelf(P.face) ? "" : ` · ${esc(RK(F.rack).name)}`}<small>${plural(n, "item", "items")}</small>`;
    btn = isShelf(P.face) ? `Open ${RK(F.rack).name}` : `Walk into ${faceName(P.face)}`;
  } else {
    what = `<b>${esc(floorTitle(P.floor))}</b><small>${plural(loadsOn(P.floor.code).length, "load", "loads")}</small>`;
    btn = `Open ${floorTitle(P.floor)}`;
  }
  $("#v3dWhat").innerHTML = what;
  $("#v3dOpen").textContent = btn;
  // Admins: a rack, shelf or floor storage is deleted in Edit floor plan, opened with it picked (its Delete, then Save).
  $("#v3dDel").hidden = !(ADMIN && SAVED && !P.it);
}
async function open3dView() {
  if (v3dOpen() || Editor.editing()) return;
  leaveSettings();
  V3D.picked = null;
  $("#v3d").hidden = false;
  $(".plancard").classList.add("v3d-in");
  applyTilt();
  $("#v3dChip").hidden = true;
  $("#v3dMsg").hidden = false;
  $("#v3dMsg").textContent = "Loading the 3D view…";
  $("#v3d").scrollIntoView({ block: "nearest", behavior: RM.matches ? "auto" : "smooth" });
  $("#v3dClose").focus({ preventScroll: true });
  try {
    const mod = await (V3D.loading = V3D.loading || import("../../floor3d.js"));
    if (!v3dOpen() || V3D.view) return;
    V3D.view = mod.open3d($("#v3dStage"), v3dScene(), {
      plan: ITEMS_L,
      fpu: feetPerUnit(ITEMS_L),
      colors: v3dColors(),
      still: RM.matches,
      onPick: id => {
        V3D.picked = id;
        v3dChip();
      },
      onLost: () => {
        $("#v3dMsg").hidden = false;
        $("#v3dMsg").textContent = "The 3D view stopped. Close it and open it again.";
      },
    });
    $("#v3dMsg").hidden = true;
  } catch (e) {
    V3D.loading = null;
    $("#v3dMsg").hidden = false;
    $("#v3dMsg").textContent = navigator.onLine
      ? "The 3D view couldn't open on this device."
      : "The 3D view needs a connection the first time it opens.";
  }
}
// Leave the 3D view for what was picked without a jump (QA item 20): its view opens at once underneath, hidden by the
// 3D view (a rack side or shelf fades in there, no floor plan zoom), the camera glides in to it, then the 3D view fades
// away over it. The aisle is built before anything moves, so the glide and the fade have no heavy frame in them; only
// the camera and opacity move.
async function leave3dTo(P, open) {
  if (V3D.leaving) return;
  if (RM.matches || !V3D.view) {
    close3dView();
    open(P);
    return;
  }
  V3D.leaving = true;
  const v = $("#v3d");
  v.style.pointerEvents = "none";
  v.classList.add("leaving");
  // In the floor plan's place, the view it opens takes the whole map area: the camera glides in first, then the 3D
  // view closes and that view fades in (as from the flat map).
  if (!v3dFull()) {
    await V3D.view.glideTo(V3D.picked);
    v.style.pointerEvents = "";
    v.classList.remove("leaving");
    V3D.leaving = false;
    if (!v3dOpen()) return; // closed while it glided: nothing more
    close3dView(true);
    open(P);
    return;
  }
  open(P);
  await V3D.view.glideTo(V3D.picked);
  if (v3dOpen())
    await v
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-in", fill: "forwards" })
      .finished.catch(() => {});
  close3dView(true);
  v.getAnimations().forEach(a => a.cancel());
  v.style.pointerEvents = "";
  v.classList.remove("leaving");
  V3D.leaving = false;
}
export function close3dView(opened) {
  if (!v3dOpen()) return;
  if (v3dFull()) fullscreen3d(false, true);
  if (V3D.view) V3D.view.close();
  V3D.view = null;
  V3D.picked = null;
  $("#v3d").hidden = true;
  $(".plancard").classList.remove("v3d-in");
  applyTilt();
  if (opened !== true) $("#open3d").focus({ preventScroll: true });
}
// Full screen (on) or back in the floor plan's place. Full screen is the first version's: over the whole page, a dialog,
// everything under it out of reach (Tab, a screen reader) and the page not scrolling; all put back as it was. It moves
// to the end of the page while full, so nothing the floor plan's card is inside of can clip it or draw over it. The
// model keeps its view and what was picked; it only takes the new size (src/floor3d.js watches its size).
function fullscreen3d(on, quiet) {
  const v = $("#v3d");
  if (on === v3dFull() || !v3dOpen()) return;
  if (on) {
    V3D.inert = [...document.body.children].filter(
      e => e !== v && e !== $("#toast") && e !== $("#notSaved") && !e.inert,
    );
    V3D.inert.forEach(e => (e.inert = true));
    document.body.appendChild(v);
    v.classList.add("full");
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    html.classList.add("v3d-on");
  } else {
    $("#planwrap").after(v);
    v.classList.remove("full");
    v.setAttribute("role", "region");
    v.removeAttribute("aria-modal");
    html.classList.remove("v3d-on");
    (V3D.inert || []).forEach(e => (e.inert = false));
    V3D.inert = null;
  }
  // The words sit beside the icon (only the icon on a phone): change them, not the button's whole content.
  $("#v3dFull .v3dlbl").textContent = $("#v3dFull").title = on ? "Exit full screen" : "Full screen";
  $("#v3dFull").setAttribute("aria-pressed", String(on));
  if (quiet) return;
  $("#v3dFull").focus({ preventScroll: true });
  if (!on) v.scrollIntoView({ block: "nearest" });
}
// Called after the overview redraws (an item moved on any phone, the plan saved) and when the Lights change.
export function refresh3d() {
  if (!V3D.view) return;
  V3D.view.update(v3dScene(), v3dColors(), { plan: ITEMS_L, fpu: feetPerUnit(ITEMS_L) });
  if (!v3dPicked()) V3D.picked = null;
  if (V3D.picked !== V3D.view.picked()) V3D.view.select(V3D.picked);
  v3dChip();
}
// For the browser test: the open model (where a load shows on screen, how many are drawn).
export const _v3d = () => V3D.view;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireView3d() {
  $("#open3d").hidden = !can3d;
  // 3D in the view switch: pressed while open, it stays open (Flat or Tilted closes it).
  $("#open3d").addEventListener("click", open3dView);
  $("#v3dClose").addEventListener("click", close3dView);
  $("#v3dFull").addEventListener("click", () => fullscreen3d(!v3dFull()));
  $("#v3dHome").addEventListener("click", () => V3D.view && V3D.view.home());
  $("#v3dDown").addEventListener("click", () => V3D.view && V3D.view.lookDown());
  $("#v3dDel").addEventListener("click", () => {
    const P = v3dPicked();
    close3dView();
    if (P && !P.it) editPlan(P.face ? FC(P.face).rack : P.floor.id);
  });
  $("#v3dOpen").addEventListener("click", () => {
    const P = v3dPicked();
    if (!P) return close3dView();
    leave3dTo(P, P => {
      if (P.it) goToItem(P.it.id, { fade: true });
      else if (P.face) openFace(P.face, { fade: true });
      else openFloorView(P.floor.code);
    });
  });
  // Esc, before anything under it hears it: full screen goes back to the floor plan's place. In the floor plan's place it
  // closes the 3D view only when the cursor is in it (or nowhere): a pop-up or menu open beside it hears its own Esc.
  addEventListener(
    "keydown",
    e => {
      if (e.key !== "Escape" || !v3dOpen()) return;
      const a = document.activeElement,
        v = $("#v3d");
      if (!v3dFull() && !v.contains(a)) {
        // The cursor is nowhere: only when nothing covers it (Settings, the setup screen, a pop-up).
        if (a && a !== document.body) return;
        if (v.closest("[inert]") || modalOpen()) return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (v3dFull()) fullscreen3d(false);
      else close3dView();
    },
    true,
  );
  new MutationObserver(() => setTimeout(refresh3d)).observe(html, {
    attributes: true,
    attributeFilter: ["data-lights", "data-theme"],
  });
}
