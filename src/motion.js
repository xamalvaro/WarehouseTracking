// Animations on this phone (9D, 2026-12-17). The map plays its moves (the floor plan zoom, the 3D view's glide, the
// how-to clips) even when the phone's Reduce motion setting is on: Alvaro found the map looked broken with them off.
// Settings › Animations on this phone › Follow device ("ns-motion" = "device") turns them off while the phone asks for
// less motion. html[data-motion="calm"] marks motion off: index.html sets it before the page draws, this keeps it
// current when the phone's setting or this one changes. CSS and code ask calm(), never the media query itself.
const html = document.documentElement,
  RMQ = matchMedia("(prefers-reduced-motion: reduce)"),
  subs = [];
export const MOTION_KEY = "ns-motion";
export function motionPref() {
  try {
    return localStorage.getItem(MOTION_KEY) === "device" ? "device" : "always";
  } catch (e) {
    return "always"; // private mode
  }
}
export const calm = () => html.dataset.motion === "calm";
// Whether the phone itself asks for less motion (for the Settings card's note).
export const deviceAsksCalm = () => RMQ.matches;
function apply() {
  const was = calm(),
    now = motionPref() === "device" && RMQ.matches;
  if (now) html.dataset.motion = "calm";
  else delete html.dataset.motion;
  if (was !== now) subs.forEach(f => f(now));
}
export function setMotion(p) {
  try {
    if (p === "device") localStorage.setItem(MOTION_KEY, "device");
    else localStorage.removeItem(MOTION_KEY);
  } catch (e) {
    /* private mode: this visit only */
  }
  apply();
}
// f(calm) runs each time motion turns off or on.
export const onMotion = f => subs.push(f);
RMQ.addEventListener("change", apply);
apply();
