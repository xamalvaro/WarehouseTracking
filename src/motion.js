// Animations on this phone (9D, 2026-12-17). The map plays its moves (the floor plan zoom, the 3D view's glide, the
// how-to clips) even when the phone's Reduce motion setting is on: Alvaro found the map looked broken with them off.
// Settings › Animations on this phone › Follow device ("ns-motion" = "device") turns them off while the phone asks for
// less motion. html[data-motion="calm"] marks motion off: index.html sets it before the page draws, this keeps it
// current when the phone's setting or this one changes. CSS and code ask calm(), never the media query itself.
//
// Fastest (2026-12-22): screens change at once, with no zoom, slide or fade to wait for; the how-to clips and the 3D
// view still play. html[data-motion="quick"] marks it, and code asks quick(). It is where an iPhone or iPad starts:
// Safari redraws every part of the page that starts to move, so there the first frame of each move came late, on top
// of the move itself. Every browser on an iPhone is Safari underneath. Picking Always on brings the moves back.
const html = document.documentElement,
  RMQ = matchMedia("(prefers-reduced-motion: reduce)"),
  subs = [];
export const MOTION_KEY = "ns-motion";
// Only Safari on an iPhone or iPad knows this one. index.html asks the same before the page draws.
const START = CSS.supports("-webkit-touch-callout", "none") ? "quick" : "always";
let picked = null; // private mode: this visit only
export function motionPref() {
  let p = picked;
  try {
    p = localStorage.getItem(MOTION_KEY) || p;
  } catch (e) {
    /* private mode */
  }
  return ["always", "device", "quick"].includes(p) ? p : START;
}
export const calm = () => html.dataset.motion === "calm";
export const quick = () => html.dataset.motion === "quick";
// Whether the phone itself asks for less motion (for the Settings card's note).
export const deviceAsksCalm = () => RMQ.matches;
function apply() {
  const was = calm(),
    p = motionPref(),
    now = p === "device" && RMQ.matches;
  if (now) html.dataset.motion = "calm";
  else if (p === "quick") html.dataset.motion = "quick";
  else delete html.dataset.motion;
  if (was !== now) subs.forEach(f => f(now));
}
export function setMotion(p) {
  picked = p;
  try {
    localStorage.setItem(MOTION_KEY, p);
  } catch (e) {
    /* private mode: this visit only */
  }
  apply();
}
// f(calm) runs each time motion turns off or on.
export const onMotion = f => subs.push(f);
RMQ.addEventListener("change", apply);
apply();
// Work nobody sees (the page behind a pop-up stops scrolling, the map under Settings goes out of reach): on Fastest it
// waits until what was tapped is on screen, because Safari redraws the whole page for it. In order; at once otherwise.
export function afterPaint(f) {
  if (quick()) requestAnimationFrame(() => setTimeout(f));
  else f();
}
