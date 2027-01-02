// Walking into an aisle or a shelf and back to the overview, with the movement between them.
import { quick } from "../../motion.js";
import * as Editor from "../../editor.js";
import { $, RM, plural, toast } from "../base/dom.js";
import { BY, RACK_SET, WALKS, RK, FC, isShelf, walkOf } from "../base/racks-drawn.js";
import { along, onFace, cap1 } from "../base/items.js";
import { shelfReachWords } from "../base/places.js";
import { mark } from "../map/draw-items.js";
import { renderOverview } from "../map/overview.js";
import { st } from "../base/state.js";
import { setWant, aimAt, renderAisle, scrollToStart, scrollToItem, sideIntoView } from "./aisle.js";
import { floorPoint, leaveFloorView } from "../map/floor-view.js";
import { dropUsedSearch, rvAdd } from "../items/search.js";
import { planHint } from "../map/lights.js";
import { leaveSettings } from "../settings/settings.js";

let running = [];
// The floor plan's last zoom out, kept in its end position (the plan as it always stands) until the next movement:
// taking it off made the browser draw the whole plan again, and the last frames of the way back came late.
let rest = null;
export const anim = (el, k, o) => {
  const a = el.animate(k, { fill: "both", easing: "cubic-bezier(.45,0,.2,1)", ...o });
  running.push(a);
  return a;
};
export function skipAll() {
  running.forEach(a => {
    try {
      a.finish();
    } catch (e) {}
  });
}
export async function play(fn) {
  // Fastest (src/motion.js): nothing moves, so what comes next shows in the very next frame.
  if (quick()) return () => {};
  st.busy = true;
  $("#skip").hidden = false;
  running = [];
  fn();
  if (rest) rest.cancel(); // after fn: the plan goes from one animation straight to the next
  rest = null;
  await Promise.all(running.map(a => a.finished.catch(() => {})));
  return () => {
    running.forEach(a => a.cancel());
    running = [];
    $("#skip").hidden = true;
    st.busy = false;
  };
}
function planPoint(walk) {
  const svg = $("#planwrap svg"),
    m = svg.getScreenCTM(),
    wr = $("#planwrap").getBoundingClientRect(),
    p = svg.createSVGPoint();
  // With 3D on the plan leans back, which getScreenCTM leaves out: measure a dot at the point on the plan as drawn.
  if ($("#planwrap").classList.contains("tilt")) {
    const d = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    d.setAttribute("cx", walk.x);
    d.setAttribute("cy", walk.y);
    d.setAttribute("r", 1);
    svg.appendChild(d);
    const b = d.getBoundingClientRect();
    d.remove();
    return { x: b.left + b.width / 2 - wr.left, y: b.top + b.height / 2 - wr.top, w: wr.width, h: wr.height };
  }
  p.x = walk.x;
  p.y = walk.y;
  const q = p.matrixTransform(m);
  return { x: q.x - wr.left, y: q.y - wr.top, w: wr.width, h: wr.height };
}
export function zoomFrames(walk) {
  const P = planPoint(walk),
    k = Math.max(3, Math.min(4.2, P.w / 260)),
    dx = P.w / 2 - P.x,
    dy = P.h / 2 - P.y;
  return {
    origin: `${P.x}px ${P.y}px`,
    k: [
      { transform: "translate(0px,0px) perspective(900px) rotateX(0deg) scale(1)", opacity: 1 },
      { transform: `translate(${dx}px,${dy}px) perspective(900px) rotateX(0deg) scale(${k})`, opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px,${dy}px) perspective(900px) rotateX(62deg) scale(${k * 1.15})`, opacity: 0 },
    ],
  };
}
// What fades while the plan zooms into an aisle or floor storage and back: every card but the plan, one by one (on a
// phone their columns are display: contents, which can't fade), and the plan's heading.
export const ovCards = () => [...document.querySelectorAll("#ovside > *, .two > *, #spaceCard, .planhead")];
export function stageIntoView() {
  const top = $(".top"),
    h = getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0,
    t = $("#stage").getBoundingClientRect().top;
  if (t < h || t > innerHeight * 0.6) window.scrollTo({ top: scrollY + t - h - 10, behavior: "auto" });
}
export async function openFace(f, opt = {}) {
  if (st.busy) return;
  if (Editor.editing()) {
    toast("Save or cancel your floor plan changes first.");
    return;
  }
  if (!opt.found) rvAdd("f", f);
  leaveSettings();
  planHint(true);
  // From the floor view (BA:5), e.g. a search result on a rack: back to the overview at once, then walk in from there.
  if (st.view === "fv") leaveFloorView();
  const from = st.view,
    prev = st.face;
  st.face = f;
  st.mode = opt.found ? "item" : "info";
  st.sel = opt.found || null;
  st.found = opt.found || null;
  st.place = null;
  if (st.moving) {
    st.mode = "place";
    st.place = true;
    st.sel = null;
    st.found = null;
  }
  const av = $("#av"),
    ov = $("#ov");
  if (from === "ov") {
    stageIntoView();
    const walk = aimOf(f),
      lane = $(`#planwrap .lane[data-walk="${CSS.escape(walk.id)}"]`);
    if (lane) lane.classList.add("on");
    av.hidden = false;
    av.style.willChange = "transform,opacity";
    setWant(opt.left ?? aimAt(f, opt.found));
    renderAisle();
    if (opt.found) scrollToItem(opt.found);
    else if (opt.left == null) scrollToStart();
    if (opt.drawn) opt.drawn();
    const done = await play(() => {
      // Reduced motion, or from the 3D view (which fades away over it): no floor plan zoom, a fade.
      if (RM.matches || opt.fade) {
        anim(ov, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
        anim(av, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 150 });
        return;
      }
      const z = zoomFrames(walk),
        pw = $("#planwrap");
      pw.style.transformOrigin = z.origin;
      anim(pw, z.k, { duration: 900 });
      ovCards().forEach(c => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 280 }));
      // The rack fades in as the floor plan zoom ends. Only opacity moves: stretching or sliding the whole
      // aisle view missed frames on big screens, a fade keeps 60 fps.
      anim(av, [{ opacity: 0 }, { opacity: 1 }], { duration: 460, delay: 660, easing: "ease-out" });
      ["#side", ".strip"].forEach((q, i) =>
        anim(
          $(q),
          [
            { transform: "translateY(10px)", opacity: 0 },
            { transform: "translateY(0)", opacity: 1 },
          ],
          { duration: 240, delay: 1000 + i * 90, easing: "ease-out" },
        ),
      );
    });
    ov.hidden = true;
    done();
    av.style.willChange = "";
    av.style.transformOrigin = "";
    if (lane) lane.classList.remove("on");
    st.view = "av";
  } else {
    const prevW = aimOf(prev),
      turn = !isShelf(f) && prevW.id === aimOf(f).id;
    const body = $("#avbody");
    // Draw the new side first (while nothing moves), then animate only its arrival, so no frame stalls mid-motion.
    const dir = WALKS.indexOf(aimOf(f)) > WALKS.indexOf(prevW) ? 1 : -1;
    setWant(opt.left ?? aimAt(f, opt.found));
    renderAisle();
    if (opt.found) scrollToItem(opt.found);
    else if (opt.left == null) scrollToStart();
    if (opt.drawn) opt.drawn();
    const done = await play(() => {
      if (RM.matches) anim(body, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      else if (turn)
        anim(
          body,
          [
            { transform: "scaleX(.2)", opacity: 0 },
            { transform: "scaleX(1)", opacity: 1 },
          ],
          { duration: 300, easing: "cubic-bezier(.2,.7,.2,1)" },
        );
      else
        anim(
          body,
          [
            { transform: `translateX(${dir * 48}px)`, opacity: 0 },
            { transform: "translateX(0)", opacity: 1 },
          ],
          { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" },
        );
    });
    done();
  }
  if (opt.found) sideIntoView();
  if (opt.found)
    setTimeout(() => {
      if (st.found === opt.found) {
        st.found = null;
        mark("found", null);
      }
    }, 4000);
}
// A shelf view's line under its title: the side it's reached from, its items and how full (redrawn with the shelf).
export function shelfSub() {
  const f = st.face,
    r = RK(FC(f).rack),
    n = onFace(f).length,
    cap = r.len * r.levels.length,
    p = cap ? onFace(f).reduce((a, i) => a + along(i), 0) / cap : 0;
  $("#avSub").textContent =
    `${cap1(shelfReachWords(r))} · ${plural(n, "item", "items")} · ${Math.round(Math.min(1, p) * 100)}% full`;
}
// A rack or shelf taken off the floor plan, by its id: which it was (a rack added on screen, SU:3a, or a shelf).
export const goneWord = id => (RACK_SET[id] ? "rack" : "shelf");
// The open shelf view's shelf (or an added rack's aisle, SU:3a) was taken off the floor plan on another phone:
// straight back to the overview.
export function shelfGone(id) {
  st.view = "ov";
  st.face = null;
  st.mode = "info";
  st.sel = null;
  st.place = null;
  st.moving = null;
  $("#scroller").classList.remove("placing");
  $("#av").hidden = true;
  $("#ov").hidden = false;
  renderOverview();
  toast(`That ${goneWord(id)} was taken off the floor plan.`);
}
// Where walking into a rack side aims: its walkway. Into a shelf (BA:6): the middle of the shelf.
function aimOf(f) {
  if (!isShelf(f)) return walkOf(f);
  const p = BY[FC(f).rack];
  return { id: "shelf:" + p.id, shelf: p.id, faces: [f], x: p.x + p.w / 2, y: p.y + p.h / 2 };
}
export async function backToOverview() {
  if (st.busy) return;
  // From the floor view (BA:5) it zooms back out of its floor storage, the same way as out of an aisle.
  const fromFloor = st.view === "fv",
    av = fromFloor ? $("#fv") : $("#av"),
    ov = $("#ov"),
    walk = fromFloor ? floorPoint(st.floor) : aimOf(st.face);
  st.place = null;
  st.moving = null;
  $("#scroller").classList.remove("placing");
  st.mode = "info";
  if (st.dirty) renderOverview();
  ov.hidden = false;
  let zoomOut = null;
  const done = await play(() => {
    if (RM.matches) {
      anim(av, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
      anim(ov, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 100 });
      return;
    }
    // Gone before the plan shows, and the plan solid soon after: two big fades at once made frames late.
    anim(av, [{ opacity: 1 }, { opacity: 0 }], { duration: 110 });
    const z = zoomFrames(walk),
      pw = $("#planwrap");
    pw.style.transformOrigin = z.origin;
    zoomOut = anim(pw, [z.k[2], { opacity: 1, offset: 0.16 }, { transform: z.k[1].transform, offset: 0.4 }, z.k[0]], {
      duration: 620,
      delay: 120,
    });
    ovCards().forEach(c => anim(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 480 }));
  });
  av.hidden = true;
  if (zoomOut) running = running.filter(a => a !== zoomOut);
  done();
  rest = zoomOut;
  st.view = "ov";
  st.face = null;
  dropUsedSearch();
  // A change that arrived during the zoom out went to the view being left.
  if (st.dirty) renderOverview();
  const b = fromFloor
    ? $(`#planwrap .fstore[data-fv="${st.floor}"]`)
    : walk.shelf
      ? $(`#planwrap .shelfv[data-sv="${CSS.escape(walk.shelf)}"]`)
      : $(`#planwrap .face[data-face="${CSS.escape(walk.faces[0])}"]`);
  st.floor = null;
  if (b) b.focus({ preventScroll: true });
}
