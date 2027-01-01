// Help: what each kind of item looks like, and the size check.
import { allLevels } from "../../racks.js";
import { misfit } from "../../model.js";
import { $, esc } from "../base/dom.js";
import { RACKS, SHELVES } from "../base/racks-drawn.js";
import { TYPES, sizeOf, along, typeName } from "../base/items.js";
import { drawItem } from "../map/draw-items.js";

function objSvg(it, s, o = {}) {
  const w = along(it) * s,
    h = it.h * s,
    VW = Math.max(140, w + 40),
    VH = Math.max(120, h + 44),
    x = (VW - w) / 2,
    yb = VH - 14;
  return `<svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="${esc(o.alt || typeName(it))}"><rect x="0" y="${yb}" width="${VW}" height="14" fill="var(--floor)"/>${o.limit != null ? `<line class="e-limit" x1="6" x2="${VW - 6}" y1="${yb - o.limit * s}" y2="${yb - o.limit * s}"/>` : ""}${drawItem({ job: "Job 4412", ...it }, x, yb, s, { bare: 1, boxes: o.boxes, probs: o.probs || [], limitY: o.limit != null && it.h > o.limit ? yb - o.limit * s : null, label: o.label })}</svg>`;
}
const SAMPLES = [
  ["pallet", [24, 24, 22], [40, 48, 48], [48, 50, 80], [64, 52, 80]],
  ["crate", [22, 20, 20], [36, 44, 40], [48, 50, 70], [72, 56, 78]],
];
function check() {
  const it = {
      type: $("#ckType").value,
      l: Math.max(1, +$("#ckL").value || 1),
      w: Math.max(1, +$("#ckW").value || 1),
      h: Math.max(1, +$("#ckH").value || 1),
    },
    sz = sizeOf(it),
    t = TYPES[it.type];
  // Level names (on any rack) it fits (height and the rack's depth), lowest first; then the shelves it fits.
  const fits = [
    ...new Set(
      Object.values(RACKS).flatMap(r =>
        allLevels(r)
          .filter(l => !misfit(it, l, r.depth))
          .map(l => l.name),
      ),
    ),
    ...Object.values(SHELVES)
      .filter(r => r.levels.some(l => !misfit(it, l, r.depth)))
      .map(r => r.name),
  ];
  const s = Math.min(2.2, 170 / Math.max(along(it), it.h));
  $("#ckSvg").outerHTML = objSvg(it, s, { alt: "Preview of the item" }).replace("<svg", '<svg id="ckSvg"');
  $("#ckOut").innerHTML =
    `<p style="margin:0;font:600 18px Oxanium">${esc(typeName(it))}</p><p style="margin:4px 0 0;color:var(--mist)">${along(it)} in along the rack. ${fits.length ? `Fits on: ${esc(fits.join(", "))}.` : "Too tall or too deep for every level."}</p>${sz === "XL" && t.sized ? `<p class="legend">Oversize: bigger than Large (over 50 × 50 × 85).</p>` : ""}`;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireSizeCheck() {
  $("#sheet").innerHTML = SAMPLES.flatMap(([t, ...ds]) =>
    ds.map(d => {
      const it = { type: t, l: d[0], w: d[1], h: d[2] };
      return `<div class="obj">${objSvg(it, 1.7)}<b>${esc(typeName(it))}</b><small>${d.join(" × ")} in</small></div>`;
    }),
  )
    .concat(
      [
        ["box", [20, 16, 16]],
        ["unpal", [40, 36, 34]],
        ["stock", [46, 24, 24]],
      ].map(([t, d]) => {
        const it = { type: t, l: d[0], w: d[1], h: d[2] };
        return `<div class="obj">${objSvg(it, 1.7)}<b>${esc(TYPES[t].name)}</b><small>Any size · fits on every level and on shelves</small></div>`;
      }),
    )
    .join("");
  (function () {
    const base = { type: "pallet", l: 40, w: 48, h: 48 };
    const sel = objSvg(base, 1.7, { boxes: "sel" }),
      found = objSvg(base, 1.7, { boxes: "found" });
    $("#states").innerHTML = [
      [sel, "Selected", "You tapped it; details are open"],
      [found, "Found", "Search result, glows for a few seconds"],
      [objSvg({ ...base, flag: true }, 1.7), "Needs attention", "A flag anyone can set on any item"],
      [objSvg({ ...base, h: 72 }, 1.7, { probs: ["x"], limit: 60 }), "Doesn't fit", "72 in tall on a 60 in level"],
    ]
      .map(([s, b, sm]) => `<div class="obj">${s}<b>${b}</b><small>${sm}</small></div>`)
      .join("");
  })();
  $("#ckType").innerHTML = Object.entries(TYPES)
    .map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`)
    .join("");
  ["ckType", "ckL", "ckW", "ckH"].forEach(id => $("#" + id).addEventListener("input", check));
  check();
}
