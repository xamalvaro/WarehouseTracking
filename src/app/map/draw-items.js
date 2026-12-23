// Draws one item: the pallets, crates, boxes and stock, and the marks on them.
import { howtoClips, wireClips } from "../../clips.js";
import { $, esc } from "../base/dom.js";
import { TYPES, sizeOf, along, itemName, typeName } from "../base/items.js";

const C = {
  card: "#a07b4c",
  cardD: "#5c4529",
  pine: "#c29a63",
  steel: "#8794b3",
  line: "#2f3a55",
  tote: "#5a4a8a",
  plate: "#e9edf5",
  ink: "#1a1206",
};
export const R = (x, y, w, h, f, extra = "") =>
  `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${f}"${extra}/>`;
const LN = (x1, y1, x2, y2, c, w, extra = "") =>
  `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}"${extra}/>`;
const ST = ` stroke="${C.cardD}" stroke-width="1"`;
function palletBase(x, y, w, bh) {
  const t = bh * 0.28,
    bw = Math.max(2, w * 0.14);
  return (
    R(x, y, w, t, C.pine, ST) +
    `<path d="${[x, x + w / 2 - bw / 2, x + w - bw].map(bx => `M${bx.toFixed(1)} ${(y + t).toFixed(1)}h${bw.toFixed(1)}v${(bh - 2 * t).toFixed(1)}h-${bw.toFixed(1)}z`).join("")}" fill="${C.cardD}"/>` +
    R(x, y + bh - t, w, t, C.pine, ST)
  );
}
function pallet(x, y, w, h, s, k) {
  const bh = Math.min(h * 0.35, Math.max(4, 5.5 * s)),
    ly = y,
    lh = h - bh,
    lx = x + w * 0.02,
    lw = w * 0.96;
  let g = palletBase(x, y + lh, w, bh);
  const cols = Math.max(1, Math.round(lw / (22 * s))),
    rows = Math.max(1, Math.round(lh / (20 * s))),
    cw = lw / cols,
    ch = lh / rows;
  let seams = "";
  for (let c = 1; c < cols; c++) seams += `M${(lx + c * cw).toFixed(1)} ${ly.toFixed(1)}v${lh.toFixed(1)}`;
  for (let r = 1; r < rows; r++) seams += `M${lx.toFixed(1)} ${(ly + r * ch).toFixed(1)}h${lw.toFixed(1)}`;
  g +=
    R(lx, ly, lw, lh, C.card, ST) +
    (seams ? `<path d="${seams}" stroke="${C.cardD}" stroke-width="1" fill="none"/>` : "");
  if (k === "S") g += R(lx + lw / 2 - lw * 0.08, ly, lw * 0.16, lh * 0.3, "#c9a36a");
  if (k === "M" || k === "L")
    g +=
      R(lx, ly, lw, lh, "#ffffff", ` fill-opacity=".1"`) +
      LN(
        lx + lw * 0.1,
        ly + lh * 0.9,
        lx + lw * 0.55,
        ly + lh * 0.1,
        "#ffffff",
        Math.max(1, 2 * s),
        ` stroke-opacity=".22"`,
      );
  if (k === "L")
    [0.25, 0.75].forEach(f => (g += R(lx + lw * f - Math.max(1, 1.2 * s), ly, Math.max(2, 2.4 * s), lh, C.line)));
  return g;
}
function overPallet(x, y, w, h, s) {
  const k = "L";
  const bh = Math.min(h * 0.3, Math.max(4, 5.5 * s)),
    bw = w * 0.7,
    lh = h - bh;
  let g = palletBase(x + (w - bw) / 2, y + lh, bw, bh);
  const wrap = ` stroke="${C.line}" stroke-width="1"`;
  if (k === "S")
    g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${lh.toFixed(1)}" rx="${(lh * 0.22).toFixed(1)}" fill="${C.steel}"${wrap}/>`;
  else {
    g += R(x, y + lh * 0.42, w, lh * 0.58, C.steel, wrap);
    const uw = k === "L" ? w * 0.74 : w * 0.66,
      ux = k === "L" ? x + w * 0.06 : x + (w - uw) / 2;
    g += R(ux, y, uw, lh * 0.42, C.steel, wrap);
    if (k === "L")
      [0.3, 0.7].forEach(f => (g += R(x + w * f - Math.max(1, 1.2 * s), y, Math.max(2, 2.4 * s), lh, C.line)));
  }
  let wl = "";
  for (let yy = y + 10 * s; yy < y + lh - 3; yy += 10 * s)
    wl += `M${(x + 2).toFixed(1)} ${yy.toFixed(1)}H${(x + w - 2).toFixed(1)}`;
  if (wl) g += `<path d="${wl}" stroke="#ffffff" stroke-opacity=".25" stroke-width="1"/>`;
  const ay = y + lh - Math.max(4, 4 * s),
    a = Math.max(3, 3 * s);
  g += `<path d="M${(x + (w - bw) / 2 - 2).toFixed(1)} ${ay.toFixed(1)}l-${a} ${a / 2}l${a} ${a / 2}zM${(x + (w + bw) / 2 + 2).toFixed(1)} ${ay.toFixed(1)}l${a} ${a / 2}l-${a} ${a / 2}z" fill="${C.plate}" fill-opacity=".8"/>`;
  return g;
}
function crate(x, y, w, h, s, k) {
  const sk = Math.max(3, 4 * s),
    bh = h - sk,
    b = Math.max(2, 3 * s);
  let g = R(x + w * 0.08, y + bh, w * 0.18, sk, C.cardD) + R(x + w * 0.74, y + bh, w * 0.18, sk, C.cardD);
  g += R(x, y, w, bh, C.pine);
  let sl = "";
  for (let yy = y + 7 * s; yy < y + bh - 2; yy += 7 * s)
    sl += `M${x.toFixed(1)} ${yy.toFixed(1)}H${(x + w).toFixed(1)}`;
  if (sl) g += `<path d="${sl}" stroke="${C.cardD}" stroke-opacity=".45" stroke-width="1"/>`;
  if (k === "XL") {
    const m = x + w / 2;
    g += R(m - b / 2, y, b, bh, C.cardD);
    [
      [x, m],
      [m, x + w],
    ].forEach(
      ([a, c]) =>
        (g +=
          LN(a + b, y + bh - b, c - b, y + b, C.cardD, b * 0.9) +
          LN(a + b, y + b, c - b, y + bh - b, C.cardD, b * 0.9)),
    );
    if (w > 40)
      g += `<text x="${(x + w / 2).toFixed(1)}" y="${(y + bh - b - 4).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="${Math.min(10, w / 9).toFixed(1)}" fill="${C.cardD}" letter-spacing="1" paint-order="stroke" stroke="${C.pine}" stroke-width="4" stroke-linejoin="round">OVERSIZE</text>`;
  } else {
    if (k !== "S") g += LN(x + b, y + bh - b, x + w - b, y + b, C.cardD, b * 0.9);
    if (k === "L") g += LN(x + b, y + b, x + w - b, y + bh - b, C.cardD, b * 0.9);
  }
  g += `<rect x="${(x + b / 2).toFixed(1)}" y="${(y + b / 2).toFixed(1)}" width="${(w - b).toFixed(1)}" height="${(bh - b).toFixed(1)}" fill="none" stroke="${C.cardD}" stroke-width="${b.toFixed(1)}"/>`;
  return g;
}
function box(x, y, w, h, s) {
  return (
    R(x, y, w, h, C.card, ST) +
    R(x + w / 2 - w * 0.09, y, w * 0.18, h * 0.35, "#c9a36a") +
    LN(x, y + Math.max(2, h * 0.08), x + w, y + Math.max(2, h * 0.08), C.cardD, 1, ` stroke-opacity=".6"`)
  );
}
function unpal(x, y, w, h, s) {
  let g =
    R(x, y + h * 0.5, w * 0.58, h * 0.5, C.card, ST) + R(x + w * 0.5, y + h * 0.38, w * 0.5, h * 0.62, C.pine, ST);
  g += `<rect x="${(x + w * 0.14).toFixed(1)}" y="${y.toFixed(1)}" width="${(w * 0.56).toFixed(1)}" height="${(h * 0.52).toFixed(1)}" rx="${(Math.min(w, h) * 0.18).toFixed(1)}" fill="${C.steel}" stroke="${C.line}" stroke-width="1"/>`;
  return g;
}
function stock(x, y, w, h, s) {
  const cols = Math.max(1, Math.round(w / (16 * s))),
    rows = Math.max(1, Math.round(h / (12 * s))),
    cw = w / cols,
    ch = h / rows;
  let g = "";
  const box = (bx, by, bw, bh) =>
    `M${bx.toFixed(1)} ${by.toFixed(1)}h${bw.toFixed(1)}v${bh.toFixed(1)}h-${bw.toFixed(1)}z`;
  let body = "",
    lip = "",
    slot = "";
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const tx = x + c * cw + 0.5,
        ty = y + r * ch + 0.5;
      body += box(tx, ty, cw - 1, ch - 1);
      lip += box(tx, ty, cw - 1, Math.max(1.5, ch * 0.18));
      if (cw > 10 && ch > 8) slot += box(tx + cw * 0.3, ty + ch * 0.45, cw * 0.4, Math.max(2, ch * 0.2));
    }
  return (
    `<path d="${body}" fill="${C.tote}"/><path d="${lip}" fill="#8b7cc0"/>` +
    (slot ? `<path d="${slot}" fill="${C.plate}" fill-opacity=".85"/>` : "")
  );
}
const DRAW = {
  pallet: (x, y, w, h, s, k) => (k === "XL" ? overPallet(x, y, w, h, s) : pallet(x, y, w, h, s, k)),
  crate,
  box,
  unpal,
  stock,
};
const markBox = (k, x, y, w, h) => {
  const p = k === "found" ? 5 : 4;
  return `<rect class="${k}box" x="${(x - p).toFixed(1)}" y="${(y - p).toFixed(1)}" width="${(w + 2 * p).toFixed(1)}" height="${(h + 2 * p).toFixed(1)}" rx="${p - 1}"/>`;
};
// Put one outline (sel, found or focus) on one item in the rack view, taking it off any other.
export function mark(k, id) {
  document.querySelectorAll(`#scroller .${k}box`).forEach(e => e.parentNode.removeChild(e));
  document.querySelectorAll(`#scroller .it.${k}`).forEach(e => e.classList.toggle(k, false));
  const g = id && document.querySelector(`#scroller .it[data-id="${id}"]`);
  if (!g) return;
  const [x, y, w, h] = g.dataset.b.split(",").map(Number);
  g.classList.add(k);
  g.insertAdjacentHTML("beforeend", markBox(k, x, y, w, h));
}
// One item seen from the walkway. x = left edge, yb = the level floor, s = pixels per inch.
export function drawItem(it, x, yb, s, o = {}) {
  const w = Math.max(4, along(it) * s),
    h = Math.max(4, it.h * s),
    y = yb - h,
    sz = sizeOf(it),
    k = sz,
    probs = o.probs || [];
  let g = DRAW[it.type](x, y, w, h, s, k);
  if (o.limitY != null && y < o.limitY) g += R(x, y, w, o.limitY - y, "url(#hatch)");
  if (o.label !== false && w >= 30 && h >= 36) {
    // The job on a plate as wide as the item allows; text that doesn't fit is cut short with "…".
    const fs = w < 38 ? 9 : 11,
      cw = fs * 0.62,
      full = it.unknown && !it.job ? "Unknown" : it.job.replace("Job ", ""),
      fit = Math.max(1, Math.floor((w - 12) / cw)),
      txt = full.length > fit ? full.slice(0, Math.max(1, fit - 1)) + "…" : full,
      pw = Math.min(w - 6, Math.max(24, txt.length * cw + 8)),
      cy = Math.max(y + 24, y + Math.min(h * 0.45, h - 12));
    g += `<rect x="${(x + w / 2 - pw / 2).toFixed(1)}" y="${(cy - 7).toFixed(1)}" width="${pw.toFixed(1)}" height="14" rx="3" fill="${C.plate}"/><text x="${(x + w / 2).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="${fs}" fill="${C.ink}">${esc(txt)}</text>`;
  }
  if (TYPES[it.type].sized && w >= 16 && h >= 16) {
    const t = sz === "XL" ? "OS" : sz,
      cw = t.length > 1 ? 19 : 12;
    g += `<rect x="${(x + 2).toFixed(1)}" y="${(y + 2).toFixed(1)}" width="${cw}" height="12" rx="2" fill="${C.line}"/><text x="${(x + 2 + cw / 2).toFixed(1)}" y="${(y + 11.5).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="9.5" fill="#e9edf5">${t}</text>`;
  }
  if (probs.length)
    g += `<rect x="${(x - 2).toFixed(1)}" y="${(y - 2).toFixed(1)}" width="${(w + 4).toFixed(1)}" height="${(h + 4).toFixed(1)}" fill="none" stroke="#d0573f" stroke-width="2.5" stroke-dasharray="6 3"/><circle cx="${(x + w - 6).toFixed(1)}" cy="${(y + h - 8).toFixed(1)}" r="7" fill="#d0573f"/><text x="${(x + w - 6).toFixed(1)}" y="${(y + h - 4.5).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="11" fill="#fff">!</text>`;
  if (it.flag) {
    const px = x + w - 3,
      py = y;
    g +=
      LN(px, py, px, py - 16, "#e9edf5", 1.5, ` class="flagpole"`) +
      `<path d="M${px.toFixed(1)} ${(py - 16).toFixed(1)}l-12 4l12 4z" fill="#d0573f"/>`;
  }
  const cls = o.cls || "";
  ["found", "sel"].forEach(k => {
    if (o.boxes === k || cls.includes(k)) g += markBox(k, x, y, w, h);
  });
  if (o.bare) return g;
  const lab = `${itemName(it)}, ${typeName(it)}, ${it.l} by ${it.w} by ${it.h} inches${it.flag ? ", needs attention" : ""}${probs.length ? ", problem: " + probs.join("; ") : ""}`;
  return `<g class="it${cls ? " " + cls : ""}" data-id="${it.id}" data-b="${x.toFixed(1)},${y.toFixed(1)},${w.toFixed(1)},${h.toFixed(1)}" tabindex="0" role="button" aria-label="${esc(lab)}">${g}</g>`;
}
export const DEFS = `<defs><filter id="rshade" x="-30%" y="-10%" width="160%" height="120%"><feGaussianBlur stdDeviation="5"/></filter><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#d0573f" fill-opacity=".18"/><line x1="0" y1="0" x2="0" y2="7" stroke="#d0573f" stroke-width="2.5"/></pattern><filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><pattern id="slab" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0V64H0" fill="none" style="stroke:var(--line)" stroke-opacity=".45"/></pattern><pattern id="lease" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" style="stroke:var(--line)" stroke-width="1.5"/></pattern><pattern id="dockstripe" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" style="fill:var(--elev)"/><rect width="4" height="8" style="fill:var(--mist)"/></pattern><pattern id="storegrid" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" style="fill:var(--floor)"/><rect x="2" y="2" width="12" height="12" rx="1" fill="none" style="stroke:var(--line)" stroke-width="1"/></pattern><pattern id="stagedots" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" style="fill:var(--floor)"/><circle cx="3.5" cy="3.5" r="1" style="fill:var(--steel2)"/></pattern><radialGradient id="lamp"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".2"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></radialGradient></defs>`;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireDrawItems() {
  $("#defs").innerHTML = DEFS;
  // The how-to clips (QA wave 4, 4B), their loads drawn as the map draws them: every one on Help, and each where its task
  // is explained (a .clipslot in index.html names its clip; its ids start with the id of the box it is in).
  {
    const c = howtoClips((it, x, yb, s) => drawItem(it, x, yb, s, { bare: 1 })),
      st = document.createElement("style");
    st.textContent = c.css;
    document.head.append(st);
    $("#clips").innerHTML = c.html;
    document.querySelectorAll(".clipslot").forEach(b => {
      b.innerHTML = c.clip(b.dataset.clip, b.parentElement.closest("[id]").id + "-");
    });
    wireClips(document.body);
  }
}
