// Draws the floor plan.
import { viewBox, spaceOf, floorWords, feetPerUnit } from "../../layout.js";
import { labelWords } from "../../storage.js";
import { floorLayouts } from "../../floorview.js";
import { freeFloorWords } from "../../space.js";
import { sectionLen, allLevels, shelfRun } from "../../racks.js";
import * as Editor from "../../editor.js";
import { esc, plural, listWords } from "../base/dom.js";
import { ITEMS_L, BY, RACKS, FACES, AISLE_LETTERS, WALKS, SHELVES, RK, FC, faceName } from "../base/racks-drawn.js";
import { along, custShort, itemName, needsAttn, fillOf } from "../base/items.js";
import { ITEMS, findAny } from "../base/item-lists.js";
import { RISE, leanAt, standH, rackH, overWall, liftG, loadSides, raisedSvg } from "./raised-map.js";
import { counted, spaceNow } from "./overview.js";
import { filtering, spaceOn, matchF, gapsOn } from "../aisle/filters.js";
import { floorTitle, loadsOn, floorLoadsAt } from "../base/floor-places.js";
import { PZ, pinBoxes, pinsSvg } from "./pins.js";

export const T = (x, y, t, cls, extra = "") =>
  `<text x="${x}" y="${y}" text-anchor="middle" class="${cls}"${extra}>${esc(t)}</text>`;
// Floor plan, seen from above: painted concrete, leased space hatched, racks showing what sits on them.
export const svgCls = () => {
  const c = [filtering() ? "filtering" : "", spaceOn() ? "spacing" : ""].filter(Boolean).join(" ");
  return c ? ` class="${c}"` : "";
};
// A zone's name, made smaller to fit a small zone, and split onto two lines when that fits better ("Forklift charging").
function zoneName(a, x, y) {
  const room = a.w - 10,
    fit = t => room / (t.length * 0.55),
    one = Math.min(16, fit(a.name)),
    sp = [...a.name.matchAll(/ /g)].map(m => m.index),
    cutAt = sp.sort((p, q) => Math.abs(p - a.name.length / 2) - Math.abs(q - a.name.length / 2))[0];
  if (one >= 10 || cutAt === undefined) return T(x, y, a.name, "p-mist", ` font-size="${Math.max(7, one).toFixed(1)}"`);
  const l1 = a.name.slice(0, cutAt),
    l2 = a.name.slice(cutAt + 1),
    fs = Math.min(16, fit(l1.length > l2.length ? l1 : l2), (a.h - 8) / 2.3);
  if (fs <= one) return T(x, y, a.name, "p-mist", ` font-size="${Math.max(7, one).toFixed(1)}"`);
  const c = a.y + a.h / 2,
    f = ` font-size="${Math.max(7, fs).toFixed(1)}"`;
  return T(x, c - 0.2 * fs, l1, "p-mist", f) + T(x, c + 0.9 * fs, l2, "p-mist", f);
}
const sqft = n => Math.round(n).toLocaleString("en-US") + " sq ft";
// Loads on the floor seen from above (BA:5): each in its type's colour, a stacked one outlined dashed. Drawn in two
// passes, so nothing drawn later hides a load's words: first every load, then on top of them all, each load's marks
// (its "Stacked" tag and attention mark, and in the floor view its job on a plate when it fits; a load with another
// stacked on it has its plate at its bottom edge, clear of the one on top). big: the floor view, where a load and its
// marks can be tapped. spots: from floorLayout, in the drawing's units; k: drawing units per plan unit.
export const TOP = { pallet: "#a07b4c", crate: "#c29a63", box: "#b8905e", unpal: "#8794b3", stock: "#7a68b0" };
export function loadsTop(spots, big, k = 1) {
  const byId = Object.fromEntries(spots.map(p => [p.id, p])),
    // A load's stack: the bottom load and how high up it is (0: on the floor).
    stackOf = p => {
      let q = p,
        d = 0;
      while (q.on && byId[q.on] && d < spots.length) ((q = byId[q.on]), d++);
      return { q, d };
    },
    its = spots
      .map(p => [p, findAny(p.id)])
      .filter(([, it]) => it)
      // Back ones first (a stacked one where its stack's bottom load is), each stack from the floor up.
      .sort(([a], [b]) => {
        if (big) return 0;
        const A = stackOf(a),
          B = stackOf(b);
        return A.q.y + A.q.h - (B.q.y + B.q.h) || A.d - B.d;
      }),
    // On the plan (not the floor view), each load stands up in 3D: z0 the top of what it sits on, z1 its own top.
    rise = {};
  // Built from the floor up (floorLayout lists each stack bottom first); none while the floor plan is edited (flat).
  if (!big && !Editor.editing())
    for (const [p, it] of [...its].sort(([a], [b]) => stackOf(a).d - stackOf(b).d)) {
      const z0 = p.on && rise[p.on] ? rise[p.on].z1 : 0;
      rise[it.id] = { z0, z1: z0 + Math.max(2, RISE * (it.h || 0)) };
    }
  const lifted = (id, g) =>
    rise[id]
      ? `<g class="lift" style="--lx:${(leanAt(box(byId[id])) * rise[id].z1).toFixed(2)}px;--ly:${(-rise[id].z1).toFixed(2)}px">${g}</g>`
      : g;
  const under = new Set(spots.map(p => p.on).filter(Boolean)),
    tapId = id => (big ? ` data-fload="${esc(id)}"` : ` data-load="${esc(id)}"`),
    box = p => ({ x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k });
  const bodies = its.map(([p, it]) => {
    const { x, y, w, h } = box(p);
    const faces = rise[it.id] ? loadSides({ x, y, w, h }, rise[it.id], TOP[it.type] || TOP.pallet) : "";
    return (
      faces +
      lifted(
        it.id,
        `<g class="fload${p.stacked ? " stk" : ""}${filtering() && matchF(it) ? " match" : ""}"${tapId(it.id)}><rect class="p-fload" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${Math.min(big ? 3 : 0.6, w / 4).toFixed(2)}" fill="${TOP[it.type] || TOP.pallet}"><title>${esc(itemName(it))}${p.stacked ? ", stacked" : ""}</title></rect></g>`,
      )
    );
  });
  const marks = its.map(([p, it]) => {
    const { x, y, w, h } = box(p),
      tagFs = Math.min(big ? 12 : 10, (w - 4) / (7 * 0.6), h - 3),
      tag = p.stacked && tagFs >= (big ? 8 : 3),
      // Its customer's short form and label (visual 8: "SM · R11F", told apart where a cut-short job wasn't) at up to
      // 13 px; at 10 px the label alone when both don't fit, if 4 letters still fit. 0.72 em a letter: wide ones like
      // W and M fit too.
      full = [custShort(it.customer), labelWords(it.code)].filter(Boolean).join(" · "),
      both = (w - 10) / (Math.max(1, full.length) * 0.72) >= 10,
      plate = both ? full : labelWords(it.code),
      fit = (w - 10) / (Math.max(1, plate.length) * 0.72),
      job = !big ? "" : fit >= 10 ? plate : "",
      jobFs = fit >= 10 ? Math.min(13, fit) : 10,
      jobFits = job && h >= jobFs * 1.5 + 8 + (tag ? tagFs + 6 : 0),
      plateY = under.has(it.id)
        ? y + h - jobFs * 1.5 - 4
        : tag
          ? Math.max(y + tagFs + 6, y + h / 2 - jobFs * 0.75)
          : y + h / 2 - jobFs * 0.75,
      r = Math.min(big ? 7 : 3.5, w / 3, h / 3);
    let m = "";
    if (tag) m += T(x + w / 2, y + tagFs + 1.5, "Stacked", "p-stktag", ` style="font-size:${tagFs.toFixed(2)}px"`);
    if (jobFits)
      m += `<rect class="p-plate" x="${(x + 4).toFixed(2)}" y="${plateY.toFixed(2)}" width="${(w - 8).toFixed(2)}" height="${(jobFs * 1.5).toFixed(2)}" rx="3"/>${T(x + w / 2, plateY + jobFs * 1.1, job, "p-fjob", ` style="font-size:${jobFs.toFixed(2)}px"`)}`;
    if (needsAttn(it))
      m += `<circle class="p-attn" cx="${(x + w - r).toFixed(2)}" cy="${(y + r).toFixed(2)}" r="${r.toFixed(2)}"${big ? "" : ` style="stroke-width:${(r / 3).toFixed(2)}px"`}><title>${esc(itemName(it))} needs attention</title></circle>`;
    return m ? lifted(it.id, `<g class="fmark" data-mark="${esc(it.id)}"${big ? tapId(it.id) : ""}>${m}</g>`) : "";
  });
  return bodies.join("") + marks.join("");
}
// Free floor's words for the plan, the list and the filter bar (BA:5b): freeFloorWords in src/space.js.
export const freeWords = () => freeFloorWords(spaceNow());
export function planSvg() {
  const K = k => ITEMS_L.filter(o => o.kind === k),
    W = K("building")[0],
    edit = Editor.editing(),
    base = Editor.box() || PZ || viewBox(ITEMS_L),
    // The whole plan keeps room above the back wall for the racks and shelves lifted there in 3D, flat too, so turning
    // 3D on and off moves nothing but the drawing (no redraw); in 3D the words above the back wall move up as high as
    // the highest is lifted (.lift). A zoomed plan lets what's lifted out of view go.
    over = edit ? [] : overWall(W),
    up = !edit && !Editor.box() && !PZ ? Math.max(0, ...over.map(o => o.H)) : 0,
    vb = up ? { ...base, y: base.y - up - 6, h: base.h + up + 6 } : base;
  let s = `<svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="Floor plan with ${plural(Object.keys(RACKS).length, "rack", "racks")} and ${AISLE_LETTERS.length === 1 ? "aisle" : "aisles"} ${listWords(AISLE_LETTERS)}."${svgCls()}>`;
  s += `<rect class="p-floor" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/><rect class="p-slab" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/>`;
  // The walls: in 3D drawn here, under everything that stands up, so a rack against a wall stands in front of it.
  const walls = `<rect class="p-wall" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/><rect class="p-wallin" x="${W.x + 6}" y="${W.y + 6}" width="${Math.max(0, W.w - 12)}" height="${Math.max(0, W.h - 12)}"/>`;
  if (!edit) s += `<g class="tiltonly">${walls}</g>`;
  // A word above the back wall, lifted in 3D only as high as what stands under it pokes above the wall (x0 to x1: where
  // it is drawn).
  const overWord = (x0, x1, t) => {
    const H = !up ? 0 : Math.max(0, ...over.filter(o => o.x0 < x1 && o.x1 > x0).map(o => o.H + 4));
    return H ? `<g class="lift" style="--lx:0px;--ly:${(-H).toFixed(1)}px">${t}</g>` : t;
  };
  let above = overWord(W.x + W.w / 2 - 30, W.x + W.w / 2 + 30, T(W.x + W.w / 2, W.y - 7, "Back wall", "p-tag"));
  // Free floor (BA:5b), with Empty space on: the floor inside the walls that no area, shelf or rack is drawn on, light
  // the accent colour. Stage zones and floor storage are drawn over it, so each gets its own (floor storage under its loads).
  // Right in how much, roughly right in where (ADR 0012). The total and the On the floor – other line above the walls.
  const free = spaceOn() && !edit,
    freeRect = o => (free ? `<rect class="p-free" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}"/>` : "");
  if (free) {
    const off = [
      ...K("area"),
      ...K("shelf"),
      ...Object.keys(RACKS)
        .map(id => BY[id])
        .filter(Boolean),
      // A pinned load (FP:2) takes its floor at its pin; a stacked one takes none.
      ...pinBoxes().filter(b => !b.it.stacked),
    ];
    s +=
      `<mask id="freemask" maskUnits="userSpaceOnUse" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"><rect x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}" fill="#fff"/>${off.map(o => `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="#000"/>`).join("")}</mask>` +
      `<rect class="p-free" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}" mask="url(#freemask)"/>`;
    // Left of "Back wall" and right of it, each made smaller to fit when the walls are drawn narrow (letters 0.62 and
    // 0.68 em wide at most, with the tags' spacing).
    const F = freeWords(),
      side = W.w / 2 - 34,
      fit = (t, max, em) => Math.max(5, Math.min(max, side / (Math.max(1, t.length) * em))).toFixed(2);
    above += overWord(
      W.x,
      W.x + F.total.length * fit(F.total, 13, 0.62) * 0.62,
      `<text x="${W.x}" y="${W.y - 6}" class="p-freetot" style="font-size:${fit(F.total, 13, 0.62)}px">${esc(F.total)}</text>`,
    );
    if (F.other)
      above += overWord(
        W.x + W.w - F.other.length * fit(F.other, 10, 0.68) * 0.68,
        W.x + W.w,
        `<text x="${W.x + W.w}" y="${W.y - 7}" text-anchor="end" class="p-tag p-freeother" style="font-size:${fit(F.other, 10, 0.68)}px">${esc(F.other)}</text>`,
      );
  }
  s += above;
  // Work lamps over each walkway (night only).
  WALKS.forEach(w => {
    const r = w.faces.map(f => BY[FC(f).rack]),
      y0 = Math.min(...r.map(q => q.y)),
      y1 = Math.max(...r.map(q => q.y + q.h));
    s += `<ellipse class="e-glow" cx="${w.x}" cy="${(y0 + y1) / 2}" rx="70" ry="${(y1 - y0) * 0.6}" fill="url(#lamp)"/>`;
  });
  K("area").forEach(a => {
    if (a.fill)
      s += `<rect class="p-lease" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><rect class="p-hatch" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><rect x="${a.x}" y="${a.y}" width="${a.w}" height="4" fill="${a.color}"/>`;
    else {
      // Drawn 4 units in from its edges; less for a zone that small (a measured plan draws them at their real size).
      const n = Math.min(4, a.w / 4, a.h / 4);
      s += `<rect class="p-zone" x="${a.x + n}" y="${a.y + n}" width="${a.w - 2 * n}" height="${a.h - 2 * n}" rx="3"/>`;
    }
  });
  // A tenant area shows its square feet once the building's real size is entered (BA:1); in a sketch floor plan they
  // are worked out from the drawing, so "about" (BA:5a), on GK's copy only: a new copy's sketch shows none (SU:3b).
  const space = spaceOf(counted(ITEMS_L)),
    sqftOn = n => (space.measured ? "" : "about ") + sqft(n);
  K("area").forEach(a => {
    const x = a.x + a.lx * a.w,
      y = a.y + (a.fill ? a.ly : Math.min(0.72, a.ly)) * a.h,
      fs = a.fill ? Math.min(18, a.w / 6) : 16;
    if (a.fill) {
      s += T(x, y, a.name, "p-txt", ` font-size="${fs}"`) + T(x, y + 13, "Leased", "p-tag");
      if (space && space.byId[a.id] !== undefined) s += T(x, y + 26, sqftOn(space.byId[a.id]), "p-tag p-sqft");
    } else s += zoneName(a, x, y);
  });
  // Floor storage (BA:3): marked out on the floor with a faint pallet grid; its name, its letter and, once the
  // building's real size is entered, its square feet (left out when none of it is outside areas), fitted inside it.
  // Its loads (BA:5) are drawn on it, seen from above, under its words; tapping it opens its floor view.
  const FL = floorLayouts(ITEMS_L, floorLoadsAt(), feetPerUnit(ITEMS_L));
  // Words drawn last, over the pins (FP:2): stage zones' names, floor text and the walkway letters.
  let topWords = "";
  K("floor").forEach(f => {
    const own = space && space.floorById[f.id],
      { turned, lines } = floorWords(f, own >= 0.5 ? sqftOn(own) : ""),
      cx = f.x + f.w / 2,
      cy = f.y + f.h / 2,
      cls = { name: "p-storetxt", code: "p-tag p-storecode", sqft: "p-tag p-sqft" },
      n = loadsOn(f.code).length,
      tap = edit
        ? ""
        : ` class="fstore" data-fv="${esc(f.code)}" tabindex="0" role="button" aria-label="Open ${esc(floorTitle(f))}, ${plural(n, "load", "loads")}"`;
    s += `<g data-floor="${esc(f.id)}"${tap}><rect class="p-store" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="2"/>${freeRect(f)}`;
    s += loadsTop(FL[f.code] ? FL[f.code].spots : [], false);
    s += `<g${turned ? ` transform="rotate(-90 ${cx} ${cy})"` : ""}>${lines.map(l => T(cx, cy + l.dy, l.text, cls[l.kind], ` style="font-size:${l.size}px"`)).join("")}</g></g>`;
  });
  // Stage zones before docks, text and shelves: their free floor shading (BA:5b) under every word drawn later.
  K("stage").forEach(p => {
    const v = p.h > p.w,
      cx = p.x + p.w / 2,
      cy = p.y + p.h / 2;
    s += `<rect class="p-stage" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>` + freeRect(p);
    // Its name is drawn on top, with the plates: a pin may stand on a stage zone (FP:2) and must not hide it (standard 21).
    topWords += T(cx, cy + 4, p.name, "p-stagetxt", v ? ` transform="rotate(-90 ${cx} ${cy})"` : "");
  });
  K("dock").forEach(d => {
    s += `<rect class="p-dock" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}"/>`;
    if (d.w > d.h)
      s += `<line class="p-stall" x1="${d.x}" y1="${d.y + d.h}" x2="${d.x}" y2="${d.y + d.h + 64}"/><line class="p-stall" x1="${d.x + d.w}" y1="${d.y + d.h}" x2="${d.x + d.w}" y2="${d.y + d.h + 64}"/>`;
  });
  K("label").forEach(l => {
    const v = l.h > l.w,
      cx = l.x + l.w / 2,
      cy = l.y + l.h / 2;
    topWords += T(cx, cy + 4, l.name, "p-tag", v ? ` transform="rotate(90 ${cx} ${cy})"` : "");
  });
  // A shelf's name is drawn after the racks, with the plates, letting taps through: it sits just past a rack's end,
  // where the rack's empty space shading would lie over it (standard 21).
  if (!edit) s += raisedSvg(K("shelf"));
  let shelfNames = "";
  K("shelf").forEach(p => {
    const v = p.h > p.w,
      cx = p.x + p.w / 2,
      cy = p.y + p.h / 2,
      n = Math.max(2, Math.round((v ? p.h : p.w) / 14)),
      S = !edit && SHELVES[p.id],
      lift = S ? liftG(standH(S.levels), p) : "<g>";
    s += lift;
    // A shelf that can hold items (BA:6) opens its shelf view when tapped; a little room around it makes it easier to hit.
    if (S) {
      const k = ITEMS.filter(i => i.rack === p.id).length;
      s += `<g class="shelfv" data-sv="${esc(p.id)}" tabindex="0" role="button" aria-label="Open ${esc(S.name)}, ${plural(k, "item", "items")}"><rect class="p-hit" x="${p.x - 6}" y="${p.y - 6}" width="${p.w + 12}" height="${p.h + 12}"/>`;
    }
    s += `<rect class="p-shelf" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="1.5"/>`;
    for (let i = 1; i < n; i++)
      s += v
        ? `<line class="p-bin" x1="${p.x}" x2="${p.x + p.w}" y1="${p.y + (i * p.h) / n}" y2="${p.y + (i * p.h) / n}"/>`
        : `<line class="p-bin" y1="${p.y}" y2="${p.y + p.h}" x1="${p.x + (i * p.w) / n}" x2="${p.x + (i * p.w) / n}"/>`;
    // What is on it, seen from above (all levels together: darker means more levels in use), as on a rack.
    if (S)
      ITEMS.filter(i => i.rack === p.id && i.at + along(i) <= S.len).forEach(i => {
        const q = shelfRun(p, S.reach, S.len, i.at, i.at + along(i));
        s += `<rect class="p-load p-shelfload${filtering() && matchF(i) ? " match" : ""}" x="${q.x.toFixed(1)}" y="${(q.y + 1).toFixed(1)}" width="${q.w.toFixed(1)}" height="${Math.max(0, q.h - 2).toFixed(1)}"/>`;
      });
    // Empty space (BA:6c): each level's free runs drawn see-through, as on a rack, so darker means free on more levels.
    if (S && free)
      S.levels.forEach(l =>
        gapsOn(S.id + S.reach, l.id).forEach(([a, b]) => {
          const q = shelfRun(p, S.reach, S.len, a, b);
          s += `<rect class="p-gap p-shelfgap" x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}" width="${q.w.toFixed(1)}" height="${q.h.toFixed(1)}"/>`;
        }),
      );
    if (S) s += "</g>";
    s += "</g>";
    const name = (x, y, cls, turn = "") => T(x, y, p.name, `p-mist${cls}`, ` font-size="10.5"${turn}`);
    shelfNames += v
      ? lift + name(cx, cy, "", ` transform="rotate(-90 ${cx} ${cy}) translate(0 ${-p.w / 2 - 6})"`) + "</g>"
      : lift + name(cx, p.y - 5, S ? " flatonly" : "") + "</g>" + (S ? name(cx, p.y + p.h + 12, " tiltonly") : "");
  });
  // Walkways: painted edge lines, the highlight used when you point at a rack, and the aisle letters at the entrance.
  WALKS.forEach(w => {
    const r = w.faces.map(f => BY[FC(f).rack]),
      y0 = Math.min(...r.map(q => q.y)),
      y1 = Math.max(...r.map(q => q.y + q.h)),
      hw = w.faces.length === 2 ? (r[1].x - (r[0].x + r[0].w)) / 2 - 6 : 16;
    s += `<line class="p-paint" x1="${w.x - hw}" x2="${w.x - hw}" y1="${y0 + 4}" y2="${y1}"/><line class="p-paint" x1="${w.x + hw}" x2="${w.x + hw}" y1="${y0 + 4}" y2="${y1}"/>`;
    s += `<rect class="lane" data-walk="${esc(w.id)}" x="${w.x - hw}" y="${y0}" width="${2 * hw}" height="${y1 - y0}" rx="4"/>`;
    const tw = w.name.length > 1 ? 40 : 22;
    // On top too (FP:2): a pin may stand in a walkway, by its letter.
    topWords +=
      `<rect class="p-decal" x="${w.x - tw / 2}" y="${y1 + 6}" width="${tw}" height="18" rx="9"/>` +
      T(w.x, y1 + 19, w.name, "p-letter");
  });
  let plates = "";
  Object.keys(RACKS).forEach(id => {
    const r = BY[id],
      R0 = RK(id),
      n = ITEMS.filter(i => i.rack === id).length,
      cx = r.x + r.w / 2,
      cy = r.y + r.h / 2,
      lift = edit ? "<g>" : liftG(rackH(R0), r);
    s += lift + `<rect class="p-rack" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`;
    // What is on each side, seen from above (all levels together: darker means more levels in use).
    ["w", "e"].forEach(sd => {
      const x0 = sd === "w" ? r.x + 3 : cx + 1.5,
        ww = r.w / 2 - 4.5;
      if (!FC(id + sd)) {
        s += `<rect class="p-hatch" x="${x0 - 1}" y="${r.y + 2}" width="${ww + 2}" height="${Math.max(0, r.h - 4)}"><title>No aisle on this side</title></rect>`;
        return;
      }
      ITEMS.filter(i => i.rack === id && i.side === sd).forEach(i => {
        const y = r.y + (i.at / R0.len) * r.h,
          h = Math.max(1, (along(i) / R0.len) * r.h - 0.6);
        if (i.at + along(i) <= R0.len)
          s += `<rect class="p-load${filtering() && matchF(i) ? " match" : ""}" x="${x0}" y="${y.toFixed(1)}" width="${ww}" height="${h.toFixed(1)}"/>`;
      });
      // Empty space: each level's free runs drawn see-through, so darker means free on more levels.
      if (spaceOn())
        allLevels(R0).forEach(l =>
          gapsOn(id + sd, l.id).forEach(([a, b]) => {
            s += `<rect class="p-gap" x="${x0}" y="${(r.y + (a / R0.len) * r.h).toFixed(1)}" width="${ww}" height="${(((b - a) / R0.len) * r.h).toFixed(1)}"/>`;
          }),
        );
    });
    for (let d = sectionLen(R0); d < R0.len; d += sectionLen(R0)) {
      // uprights: every bay (4A), every 8 ft until its bay length is set
      const y = r.y + (d / R0.len) * r.h;
      s += `<line class="p-upr" x1="${r.x}" x2="${r.x + r.w}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    }
    s += `<line class="p-spine" x1="${cx}" x2="${cx}" y1="${r.y}" y2="${r.y + r.h}"/>`;
    // An item past the end of the rack (P6) has its mark at the rack's end, not off it.
    ITEMS.filter(i => i.rack === id && needsAttn(i)).forEach(i => {
      s += `<circle class="p-attn" cx="${i.side === "w" ? r.x - 5 : r.x + r.w + 5}" cy="${Math.min(r.y + ((i.at + along(i) / 2) / R0.len) * r.h, r.y + r.h - 4.5).toFixed(1)}" r="4.5"><title>${esc(itemName(i))} needs attention</title></circle>`;
    });
    s += "</g>";
    // A narrow rack's plates are as wide as their words (0.62 em a digit), not narrower than the number.
    const nameW = Math.max(r.w - 12, id.slice(1).length * 10 + 10),
      countW = Math.max(r.w - 14, String(n).length * 6.2 + 10);
    plates +=
      lift +
      `<rect class="p-plate" x="${cx - nameW / 2}" y="${cy - 14}" width="${nameW}" height="28" rx="4"/>` +
      T(cx, cy + 6, id.slice(1), "p-rackname");
    plates +=
      `<rect class="p-plate" x="${cx - countW / 2}" y="${r.y + 6}" width="${countW}" height="16" rx="8"><title>${plural(n, "item", "items")} on ${esc(R0.name)}</title></rect>` +
      T(cx, r.y + 17.5, n, "p-count") +
      "</g>";
  });
  if (!edit)
    Object.values(FACES).forEach(f => {
      const r = BY[f.rack],
        x = f.side === "w" ? r.x : r.x + r.w / 2;
      const hw = 150,
        hx = Math.min(Math.max(x + r.w / 4 - hw / 2, W.x + 4), W.x + W.w - hw - 4);
      s +=
        liftG(rackH(RK(f.rack)), r) +
        `<g class="face" data-face="${esc(f.id)}" tabindex="0" role="button" aria-label="Walk into ${esc(faceName(f.id))}, ${esc(RK(f.rack).name)}"><rect x="${x}" y="${r.y}" width="${r.w / 2}" height="${r.h}"/><g class="hint"><rect x="${hx}" y="${r.y + r.h + 30}" width="${hw}" height="24" rx="5"/><text x="${hx + hw / 2}" y="${r.y + r.h + 46}" text-anchor="middle">Open ${esc(faceName(f.id))} side</text></g></g></g>`;
    });
  if (!edit) s += pinsSvg(vb);
  s += `<g pointer-events="none">${shelfNames}${plates}${topWords}</g>`;
  // Flat and in the editor the walls are drawn last, over every shape's edge; in 3D the ones under everything show.
  s += edit ? walls : `<g class="flatonly">${walls}</g>`;
  return s + Editor.overlay(vb) + `</svg>`;
}
export function gaugeSvg(f) {
  const lv = RK(FC(f).rack).levels,
    n = lv.length,
    bh = Math.min(9, (34 - (n - 1) * 3) / n);
  let s = `<svg class="gauge" viewBox="0 0 96 36" aria-hidden="true">`;
  lv.slice()
    .reverse()
    .forEach((l, i) => {
      const p = fillOf(f, l.id),
        y = i * (bh + 3) + (36 - (n * bh + (n - 1) * 3)) / 2;
      s += `<rect x="0" y="${y}" width="96" height="${bh}" rx="2" fill="var(--floor)" stroke="var(--line)"/><rect x="0" y="${y}" width="${(96 * p).toFixed(1)}" height="${bh}" rx="2" fill="${p > 0.85 ? "var(--accent)" : "var(--steel)"}"/>`;
    });
  return s + `</svg>`;
}
// A floor storage's one-bar gauge on the fill card (BA:5): the accent colour over 85%; empty while its size isn't known.
export function floorGauge(p) {
  const w = p === null ? 0 : 96 * Math.min(1, p);
  return `<svg class="gauge" viewBox="0 0 96 36" aria-hidden="true"><rect x="0" y="13" width="96" height="10" rx="2" fill="var(--floor)" stroke="var(--line)"/><rect x="0" y="13" width="${w.toFixed(1)}" height="10" rx="2" fill="${p > 0.85 ? "var(--accent)" : "var(--steel)"}"/></svg>`;
}
