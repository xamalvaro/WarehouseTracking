// The raised map (3D, 2026-12-15): how far racks, shelves and loads stand up from the floor plan.
import { sectionSpan, ownBays, levelsIn, baySpans } from "../../racks.js";
import * as Editor from "../../editor.js";
import { $, esc } from "../base/dom.js";
import { ITEMS_L, BY, RACKS, SHELVES, RK, FC } from "../base/racks-drawn.js";
import { along } from "../base/items.js";
import { ITEMS } from "../base/item-lists.js";
import { TOP } from "./floor-plan.js";
import { filtering, matchF } from "../aisle/filters.js";

// With 3D on (each phone's own, "ns-tilt"), the floor plan leans back and racks and shelves stand up off it, like a 3D
// map. Each rack and shelf keeps its footprint where the plan has it; its top (everything the plan draws on it, taps
// included) is lifted up and a little right (.lift, by CSS, so turning 3D on and off moves it without redrawing), and
// its left side and front fill the gap, with a soft shadow. The side you see shows each level and what is on it, from
// the items themselves (live, like the rest of the map): each at its place along the rack, as tall as it is against
// the level's clear height. The map lies flat while the floor plan is edited or a pin placed: those need taps to land
// exactly where the flat plan has them (getScreenCTM ignores 3D).
export const RISE = 0.17, // plan units of height per inch of the levels' clear height
  LEAN = 0.3; // how far sideways a top at a side wall moves, per unit of height
// How far sideways a top moves per unit of height, for what stands on footprint b: away from the middle of the building,
// as a camera over the middle sees it (the side facing the middle shows: left of the middle its right side), up to LEAN
// at a side wall. One lean for the whole plan would add to the plan's own slant on one half and cancel it on the other.
export const leanAt = b => {
  const W = ITEMS_L.find(o => o.kind === "building");
  if (!W || !W.w) return LEAN;
  return LEAN * Math.max(-1, Math.min(1, (b.x + b.w / 2 - (W.x + W.w / 2)) / (W.w / 2)));
};
export const tiltOn = () => document.documentElement.dataset.tilt !== "flat";
export const standH = levels => RISE * levels.reduce((n, l) => n + l.clear, 0);
// A rack's level stacks along it: [{ a, b (inches), levels }], the bays with the rack's levels joined, then each bay
// with its own (4A). It stands as tall as its tallest stack, as its posts do in the 3D view (src/scene3d.js).
const rackStacks = r => {
  const own = ownBays(r);
  return [
    ...baySpans(r, n => !own.includes(n)).map(sp => ({ ...sp, levels: r.levels })),
    ...own.map(n => ({ ...sectionSpan(r, n), levels: levelsIn(r, n) })),
  ];
};
export const rackH = r => Math.max(...rackStacks(r).map(st => standH(st.levels)));
// What stands near the back wall pokes above it in 3D: [{ x0, x1, H }] for each rack and shelf whose lifted top
// reaches over the wall's line (its x-range lifted included), so the words above the wall rise only where needed.
export const overWall = W =>
  [
    ...Object.keys(RACKS)
      .filter(id => BY[id])
      .map(id => ({ b: BY[id], H: rackH(RK(id)) })),
    ...ITEMS_L.filter(o => o.kind === "shelf" && SHELVES[o.id]).map(o => ({ b: o, H: standH(SHELVES[o.id].levels) })),
  ]
    .filter(({ b, H }) => b.y - H < W.y)
    .map(({ b, H }) => ({
      x0: b.x + Math.min(0, leanAt(b) * H),
      x1: b.x + b.w + Math.max(0, leanAt(b) * H),
      H: H - (b.y - W.y),
    }));
// The most any rack or shelf is lifted.
const maxLift = () =>
  Math.max(0, ...Object.keys(RACKS).map(id => rackH(RK(id))), ...Object.values(SHELVES).map(S => standH(S.levels)));
// Whether the plan is leaning back right now: 3D on, and not flat for editing or placing a pin.
export const raisedNow = () => tiltOn() && !Editor.editing() && !$("#planwrap").classList.contains("pinning");
// The group a rack's or shelf's top is drawn in, H high: lifted by CSS while 3D is on.
export const liftG = (H, b) =>
  `<g class="lift" style="--lx:${(leanAt(b) * H).toFixed(1)}px;--ly:${(-H).toFixed(1)}px">`;
// One standing box: b its footprint on the plan; stacks [{ a, b, levels, runs }] along the side you see (a, b: 0 to 1),
// each with its levels [{ clear }] from the floor up and runs [{ a, b, h, cls, fill }] per level (a, b: 0 to 1 along
// the side you see; h: 0 to 1 of the level's height). A shelf has one stack; a rack one per stretch of bays with the
// same levels (4A), each with its own beams, the box as tall as the tallest. long: the side you see is its left side
// (its right side, left of the building's middle: leanAt), running down the plan; otherwise its front, running across.
function raisedBox(id, b, stacks, long) {
  const tall = st => st.levels.reduce((n, l) => n + l.clear, 0),
    top = Math.max(...stacks.map(tall)) || 1,
    H = RISE * top,
    ox = leanAt(b) * H,
    // A point on the side you see (left, or right when it leans left) or the front: u along it (0 to 1), t up from the
    // floor (0 to 1).
    L = (u, t) => [b.x + (ox < 0 ? b.w : 0) + ox * t, b.y + u * b.h - H * t],
    F = (u, t) => [b.x + u * b.w + ox * t, b.y + b.h - H * t],
    P = long ? L : F,
    poly = (pts, cls, extra = "") =>
      `<polygon class="${cls}" points="${pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}"${extra}/>`,
    quad = (S, u0, u1, t0, t1) => [S(u0, t0), S(u1, t0), S(u1, t1), S(u0, t1)];
  let g = `<g data-raised="${esc(id)}">` + poly(quad(L, 0, 1, 0, 1), "p-rside") + poly(quad(F, 0, 1, 0, 1), "p-rfront");
  for (const st of stacks) {
    let t = 0;
    st.levels.forEach((l, i) => {
      const lh = l.clear / top;
      (st.runs[i] || []).forEach(r => {
        g += poly(
          quad(P, r.a, r.b, t + 0.01, t + Math.max(0.05, lh * Math.min(0.92, r.h))),
          `p-rload${r.cls}`,
          ` style="fill:${r.fill}"`,
        );
      });
      t += lh;
      // The beam the next level sits on; the top one is the top's edge, unless this stack is lower than the tallest.
      if (i < st.levels.length - 1 || t < 0.999) g += poly(quad(P, st.a, st.b, t - 0.012, t + 0.012), "p-beam");
    });
  }
  return g + "</g>";
}
// A load in floor storage standing up in 3D: its left side (right side, left of the middle) and front from z0 (what it sits on) to z1 (its top), its
// colour, the side darker; its top is lifted by z1 (loadsTop). Shown in 3D only (.p-raised).
export function loadSides(b, { z0, z1 }, fill) {
  const k = leanAt(b),
    L = (u, z) => [b.x + (k < 0 ? b.w : 0) + k * z, b.y + u * b.h - z],
    F = (u, z) => [b.x + u * b.w + k * z, b.y + b.h - z],
    pts = S => [S(0, z0), S(1, z0), S(1, z1), S(0, z1)].map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "),
    face = (S, cls) =>
      `<polygon class="p-lface" points="${pts(S)}" style="fill:${fill}"/><polygon class="${cls}" points="${pts(S)}"/>`;
  return `<g class="p-raised" pointer-events="none">${face(L, "p-lside")}${face(F, "p-lfront")}</g>`;
}
// The soft shadow under these boxes: from its faint edge in to its middle, one shape for every box at each step. A blur
// filter looked the same, but the browser worked it out again each time it drew the plan, which held up the zooms.
const SHADE = 0.5, // how dark the middle is
  EDGE = 11, // it fades from this far outside a box to this far inside
  STEP = 1.4; // finer than this looks no smoother
function softShade(boxes) {
  let under = 0, // how dark the steps drawn so far already make it
    g = "";
  for (let out = EDGE; out > -EDGE; out -= STEP) {
    const dark = SHADE / (1 + Math.exp((1.7 * (out - STEP / 2)) / 5)), // how a blur 5 wide falls off
      add = 1 - (1 - dark) / (1 - under),
      r = Math.max(1, out + 5);
    under = dark;
    const d = boxes
      .map(b => ({ x: b.x - out, y: b.y - out, w: b.w + 2 * out, h: b.h + 2 * out }))
      .filter(b => b.w > 2 * r && b.h > 2 * r)
      .map(b => {
        const n = v => v.toFixed(1),
          a = (x, y) => `a${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}`;
        return `M${n(b.x + r)} ${n(b.y)}h${n(b.w - 2 * r)}${a(r, r)}v${n(b.h - 2 * r)}${a(-r, r)}h${n(2 * r - b.w)}${a(-r, -r)}v${n(2 * r - b.h)}${a(r, -r)}z`;
      })
      .join("");
    if (d) g += `<path d="${d}" fill-opacity="${add.toFixed(4)}"/>`;
  }
  return g;
}
// Every rack and shelf standing up, back ones first, all their shadows under them (softShade). Racks show
// the side you see (leanAt) with its items, or the other side's through the open rack when that side has no aisle.
export function raisedSvg(shelves) {
  const on = {};
  for (const i of ITEMS) (on[i.rack] = on[i.rack] || []).push(i);
  // Each level's runs: the items on it with their middle from a0 to b0 inches along (a rack's stack of bays).
  const runsOf = (id, side, levels, len, a0 = 0, b0 = len) =>
    levels.map(l =>
      (on[id] || [])
        .filter(i => {
          const m = i.at + along(i) / 2;
          return (!side || i.side === side) && i.level === l.id && i.at + along(i) <= len && m >= a0 && m < b0;
        })
        .map(i => ({
          a: Math.max(0, i.at / len),
          b: Math.min(1, (i.at + along(i)) / len),
          h: i.h / l.clear,
          cls: filtering() && matchF(i) ? " match" : "",
          fill: TOP[i.type] || TOP.pallet,
        })),
    );
  const all = [
    ...Object.keys(RACKS)
      .filter(id => BY[id])
      .map(id => {
        const R0 = RK(id),
          // The side you see (leanAt): its items when it has an aisle, otherwise the other side's through the open rack.
          [near, far] = leanAt(BY[id]) < 0 ? ["e", "w"] : ["w", "e"],
          side = FC(id + near) ? near : far;
        const stacks = rackStacks(R0).map(st => ({
          a: st.a / R0.len,
          b: st.b / R0.len,
          levels: st.levels,
          // The last stack takes the rack's end too (an item ending right at it has its middle inside).
          runs: runsOf(id, side, st.levels, R0.len, st.a, st.b >= R0.len ? Infinity : st.b),
        }));
        return { id, b: BY[id], H: rackH(R0), stacks, long: true };
      }),
    ...shelves
      .filter(p => SHELVES[p.id])
      .map(p => {
        const S = SHELVES[p.id],
          runs = runsOf(p.id, null, S.levels, S.len);
        // A shelf reached from the back runs the other way along (shelfRun): mirror its items on the side you see.
        if (S.reach === "b") runs.forEach(rs => rs.forEach(r => ([r.a, r.b] = [1 - r.b, 1 - r.a])));
        return {
          id: p.id,
          b: p,
          H: standH(S.levels),
          stacks: [{ a: 0, b: 1, levels: S.levels, runs }],
          long: p.h > p.w,
        };
      }),
  ].sort((p, q) => p.b.y + p.b.h - (q.b.y + q.b.h));
  const shade = softShade(all.map(({ b, H }) => ({ x: b.x + H * 0.45, y: b.y - H * 0.1, w: b.w, h: b.h + H * 0.25 })));
  return (
    `<g class="p-raised" pointer-events="none"><g class="p-shade">${shade}</g>` +
    all.map(o => raisedBox(o.id, o.b, o.stacks, o.long)).join("") +
    `</g>`
  );
}
