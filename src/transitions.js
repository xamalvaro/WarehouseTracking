// Short moves between looks and pages (look-and-feel sweep C1 and C2, 2026-12-20). Both are off while motion is off
// or Fastest (src/motion.js).
//
// The lights: on a phone, night and day swap inside a circle that spreads from the light button, with the browser's
// own view transition (a snapshot of each look, drawn on the graphics card, so the map's thousands of shapes don't
// animate).
// Browsers without view transitions swap at once, as before.
//
// Pages: Settings, Labels and scanning, Storage, Shipped, Bills and Help slide in from the right; going back, the map
// slides in from the left. Plain CSS animations on a class (style.css, "Page moves"), restarted each time.
import { calm, quick } from "./motion.js";

const html = document.documentElement;

// change() switches the look at once; the circle grows from the middle of `from` (the light button) over it.
// On a wider screen it switches at once, as before: a whole computer screen's picture taken and redrawn missed up to a
// third of the frames on a computer with no graphics chip (tests/fps.mjs, 2026-12-21; a fade instead still missed a
// tenth). Phones keep the circle, smooth there.
export function lightsWipe(from, change) {
  if (calm() || quick() || !document.startViewTransition || !from || matchMedia("(min-width: 701px)").matches) return change();
  const r = from.getBoundingClientRect(),
    x = r.left + r.width / 2,
    y = r.top + r.height / 2,
    end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  html.classList.add("vt-lights");
  // The browser keeps a picture of the old look, then calls change() (a moment later, not before this returns).
  let t;
  try {
    t = document.startViewTransition(change);
  } catch (e) {
    html.classList.remove("vt-lights");
    return change();
  }
  t.ready
    .then(() =>
      html.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 450, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
  t.finished.finally(() => html.classList.remove("vt-lights"));
}

function replay(el, cls) {
  if (!el || calm() || quick()) return;
  el.classList.remove(cls);
  void el.offsetWidth; // the same class again restarts its animation
  el.classList.add(cls);
  el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
}
// A page opens over the map (or replaces another page).
export const pageIn = el => replay(el, "pg-in");
// Back to the map: it comes in from the left.
export const pageBack = el => replay(el, "pg-back");
// Resolves once a page that is sliding in has stopped (at once when none is): for things placed by where a box is on
// screen, like Show me's ring.
export function pageSettled() {
  const el = document.querySelector(".pg-in");
  if (!el) return Promise.resolve();
  return new Promise(ok => {
    el.addEventListener("animationend", ok, { once: true });
    setTimeout(ok, 400);
  });
}
