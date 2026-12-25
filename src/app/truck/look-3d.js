// The truck page's 3D | Flat switch and its 3D drawing (TP:2). src/truck3d.js draws it, fetched only when a truck is
// first shown in 3D. A device that can't draw 3D has no switch and gets the flat view; one that couldn't fetch it, or
// whose 3D stopped, gets the flat view too, with a line saying why, and 3D tries again. Some browsers remember a file
// they couldn't fetch until the page is loaded again, so the line says to do that if pressing 3D doesn't help.
import { $, html, RM } from "../base/dom.js";
import { can3d, v3dColors } from "../map/view-3d.js";
import { wordsFor } from "./van-words.js";

const T3 = { mod: null, loading: false, view: null, key: "" };
const KEEP = "ns-truck-look"; // "flat" when Flat was picked last on this phone; nothing kept for 3D, which it starts in
let look = "3d",
  why = ""; // why it is flat although 3D is wanted

export const wants3d = () => can3d && look === "3d" && !why;

// Calls off a drag in it (TP:7).
export const cancel3dDrag = () => T3.view?.cancelDrag();
export function close3dTruck() {
  cancel3dDrag();
  if (T3.view) T3.view.close();
  T3.view = null;
  T3.key = "";
}
// The page closed: what kept 3D from showing may have passed by the next time it opens (the signal is back).
export function leaveLook() {
  close3dTruck();
  if (can3d) why = "";
}
// Shows the truck in 3D, or keeps it up to date. redraw: draws the page's drawing again, once the code has arrived or
// when 3D can't go on. onPick: an item tapped in it. fixed: a tap picks nothing (loading step by step). moving: the picked
// item can be dragged, drag: what happens then (TP:7, moving.js).
export function show3dTruck({ truck, loads, picked, typeOf, fixed = false, moving = false }, { redraw, onPick, drag }) {
  const giveUp = words => {
    close3dTruck();
    why = words;
    redraw();
  };
  if (!T3.mod) {
    $("#tk3dMsg").hidden = false;
    if (T3.loading) return;
    T3.loading = true;
    import("../../truck3d.js")
      .then(mod => {
        T3.mod = mod;
        T3.loading = false;
        redraw();
      })
      .catch(() => {
        T3.loading = false;
        // Closed, or Flat picked, while it loaded: nothing to say, and the next time it is wanted it is tried again.
        if ($("#truck").hidden || $("#tk3dBox").hidden) return;
        giveUp(
          (navigator.onLine
            ? "The 3D view couldn't load, so the truck is drawn flat."
            : "The 3D view needs a connection the first time it opens, so the truck is drawn flat.") +
            " Press 3D to try again. If that doesn't help, close the map and open it again.",
        );
      });
    return;
  }
  $("#tk3dMsg").hidden = true;
  const colors = { ...v3dColors(), bad: getComputedStyle(html).getPropertyValue("--brick").trim() },
    plan = { truck, fixed, moving, loads: loads.map(p => ({ ...p, pallet: typeOf(p.id) === "pallet" })) },
    key = JSON.stringify([plan, colors]);
  if (!T3.view) {
    try {
      T3.view = T3.mod.openTruck($("#tk3dStage"), plan, {
        colors,
        still: RM.matches,
        onPick,
        drag,
        onLost: () => giveUp("The 3D view stopped, so the truck is drawn flat."),
      });
    } catch (e) {
      return giveUp("The 3D view couldn't open on this device, so the truck is drawn flat.");
    }
  } else if (key !== T3.key) T3.view.update(plan, colors);
  T3.key = key;
  if (T3.view.picked() !== picked) T3.view.pick(picked);
}
// The switch and the line under it, as they are now.
export function renderLook(truck) {
  const on = wants3d();
  $("#tk3d").setAttribute("aria-pressed", String(on));
  $("#tkFlat").setAttribute("aria-pressed", String(!on));
  $("#tkWhyFlat").hidden = !why;
  $("#tkWhyFlat").textContent = wordsFor(truck, why);
}
// For the browser test: the open drawing.
export const _truck3d = () => T3.view;

// Taps and what is drawn once at the start. redraw: draws the page's drawing again. Called by wireTruck.
export function wireLook(redraw) {
  $("#tkLook").hidden = !can3d;
  if (!can3d) why = "This device can't show the truck in 3D, so it is drawn flat.";
  try {
    if (localStorage.getItem(KEEP) === "flat") look = "flat";
  } catch (e) {}
  const pick = to => {
    look = to;
    why = "";
    try {
      if (to === "flat") localStorage.setItem(KEEP, to);
      else localStorage.removeItem(KEEP);
    } catch (e) {} // private mode: this visit only
    redraw();
  };
  $("#tk3d").addEventListener("click", () => pick("3d"));
  $("#tkFlat").addEventListener("click", () => pick("flat"));
  $("#tk3dHome").addEventListener("click", () => T3.view && T3.view.home());
  $("#tk3dDown").addEventListener("click", () => T3.view && T3.view.lookDown());
  // The Lights or the theme changed while it is open (the sun set, another admin picked a colour).
  new MutationObserver(() => T3.view && redraw()).observe(html, {
    attributes: true,
    attributeFilter: ["data-lights", "data-theme"],
  });
}
