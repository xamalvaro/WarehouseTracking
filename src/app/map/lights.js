// Lights (night, day, or as the phone asks) and the switch between the flat and the raised map.
import { lightsWipe } from "../../transitions.js";
import { $, html } from "../base/dom.js";
import { tiltOn } from "./raised-map.js";
import { close3dView } from "./view-3d.js";

const SYS = matchMedia("(prefers-color-scheme: light)");
const LIGHT_ICONS = {
  day: '<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="10" r="4" fill="currentColor"/><path d="M10 1v3M10 16v3M1 10h3M16 10h3M3.6 3.6l2.1 2.1M14.3 14.3l2.1 2.1M3.6 16.4l2.1-2.1M14.3 5.7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  night:
    '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M15.5 13.2A7 7 0 0 1 6.8 4.5a7 7 0 1 0 8.7 8.7z" fill="currentColor"/></svg>',
};
// Lights (UI review R3, 2026-12-19): one button at the top switches between night shift and lights on: a moon while the
// lights are on, a sun at night, saying what it does. "Lights follow this phone" (auto) is in the account menu, ticked
// while on; the button turns it off, keeping the other look.
function applyLights() {
  const p = html.dataset.pref,
    to = (html.dataset.lights = p === "auto" ? (SYS.matches ? "day" : "night") : p) === "day" ? "night" : "day",
    b = $("#lightBtn"),
    words = to === "night" ? "Night shift" : "Lights on";
  b.innerHTML = LIGHT_ICONS[to];
  b.title = words;
  b.setAttribute("aria-label", words);
  $("#lightsAuto").setAttribute("aria-checked", String(p === "auto"));
}
function setLights(p) {
  html.dataset.pref = p;
  try {
    p === "auto" ? localStorage.removeItem("ns-theme") : localStorage.setItem("ns-theme", p);
  } catch (e) {}
  applyLights();
}
// The floor plan's view switch (UI review 2, 2026-12-19): Flat, Tilted (the raised map) or 3D (the 3D view), one
// pressed at a time. Tilted or flat is each phone's own, tilted until Flat is picked ("ns-tilt" is "flat" while flat);
// 3D opens the 3D view in the plan's place, and Flat or Tilted closes it again.
export function applyTilt() {
  const in3d = !$("#v3d").hidden;
  $("#planwrap").classList.toggle("tilt", tiltOn());
  $("#tilt").setAttribute("aria-pressed", String(!in3d && tiltOn()));
  $("#viewFlat").setAttribute("aria-pressed", String(!in3d && !tiltOn()));
  $("#open3d").setAttribute("aria-pressed", String(in3d));
}
function setTilt(on) {
  html.dataset.tilt = on ? "" : "flat";
  try {
    on ? localStorage.removeItem("ns-tilt") : localStorage.setItem("ns-tilt", "flat");
  } catch (e) {}
  if (!$("#v3d").hidden) close3dView(true);
  applyTilt();
}
// A row of buttons that scrolls sideways (the floor plan's tools and search's filters on a phone, an aisle's buttons
// held sideways) fades at whichever edge has more to see (UI review 1, 4, 6): .fadeL and .fadeR in src/style.css.
function edgeFade(el) {
  const set = () => {
    const over = el.scrollWidth - el.clientWidth;
    el.classList.toggle("fadeL", over > 1 && el.scrollLeft > 1);
    el.classList.toggle("fadeR", over > 1 && el.scrollLeft < over - 1);
  };
  el.addEventListener("scroll", set, { passive: true });
  new ResizeObserver(set).observe(el);
  new MutationObserver(set).observe(el, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ["hidden"],
  });
  set();
}
export function planHint(seen) {
  try {
    if (seen) localStorage.setItem("ns-hint", "seen");
    $("#planHint").hidden = localStorage.getItem("ns-hint") === "seen";
  } catch (e) {}
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireLights() {
  // The new look spreads from the button in a circle (src/transitions.js).
  $("#lightBtn").addEventListener("click", e =>
    lightsWipe(e.currentTarget, () => setLights(html.dataset.lights === "day" ? "night" : "day")),
  );
  $("#lightsAuto").addEventListener("click", () =>
    setLights(html.dataset.pref === "auto" ? html.dataset.lights : "auto"),
  );
  SYS.addEventListener("change", applyLights);
  try {
    if (localStorage.getItem("ns-tilt") === "flat") html.dataset.tilt = "flat";
  } catch (e) {}
  $("#tilt").addEventListener("click", () => setTilt(true));
  $("#viewFlat").addEventListener("click", () => setTilt(false));
  applyTilt();
  [".planhead .tools", ".fchips", "#av .acts"].forEach(sel => edgeFade($(sel)));
  // The floor plan's hint (UI review R4): "Tap" on a touch screen, and gone for good on this phone once an aisle or a
  // shelf has been opened ("ns-hint" is "seen"). Phones never show it (style.css).
  if (matchMedia("(pointer: coarse)").matches)
    $("#planHint").textContent = $("#planHint").textContent.replace(/^Click/, "Tap");
  planHint();
  applyLights();
}
