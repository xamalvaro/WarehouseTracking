// The aisle view: draws one rack side or shelf, and the panel beside it.
import { pastStretch, sectionSpan, sectionAt, ownBays, levelsIn, bayAt, allLevels, baySpans } from "../../racks.js";
import { goodWeight, MAX_SIZE } from "../../model.js";
import { supplyButton } from "../../supplies.js";
import { $, esc, RM, PHONE, plural, SHORT } from "../base/dom.js";
import { BEAM, WALKS, RK, FC, isShelf, walkOf, faceName, faceOfItem } from "../base/racks-drawn.js";
import {
  TYPES,
  along,
  placeId,
  fieldInputs,
  fieldsDl,
  weightBox,
  levelsAt,
  levelOf,
  itemName,
  typeName,
  problems,
  needsAttn,
  onFace,
  fillOf,
  cap1,
  when,
} from "../base/items.js";
import { ITEMS, findAny } from "../base/item-lists.js";
import { shelfReachWords, placeText, secCount } from "../base/places.js";
import { R, drawItem } from "../map/draw-items.js";
import { svgCls } from "../map/floor-plan.js";
import { filtering, spaceOn, matchF, gapsOn } from "./filters.js";
import { st } from "../base/state.js";
import { shelfSub } from "./open-views.js";
import { updDraftSize } from "./place-item.js";
import { rackFormHtml } from "./edit-rack.js";
import { delItemBtn } from "../items/moves.js";
import { flagHtml } from "../items/flag.js";
import { histHtml, damageInputs, damageBox, holdHtml, holdAddHtml } from "../items/item-details.js";
import { drag } from "./drag-item.js";
import { PL } from "../lists/pick-list.js";

const scale = () => (SHORT.matches ? 0.95 : PHONE.matches ? 1.15 : 1.6);
// The past-the-end stretch of one rack side (P6): inches of floor drawn beyond the end post, 0 when nothing is past the end.
const pastOf = (rack, side) =>
  pastStretch(
    rack.len,
    ITEMS.filter(i => i.rack === rack.id && i.side === side).map(i => ({ at: i.at, run: along(i) })),
  );
// How a rack side is drawn in the aisle view. padL is where the rack starts; past is its past-the-end stretch, drawn
// after the end post (west side: on the right, the front end; east side: on the left, so the rack moves right).
// A shelf (BA:6) is drawn 2.5 times larger: its levels are low, and each level's words must fit beside it.
// A bay with its own levels (4A) has its own beam heights: at(n) gives bay n's { lv, base, lim }; base and lim are the
// rack's levels'. Every bay stands on the same floor, as high as the tallest stack of levels needs.
export function geo(rack, side) {
  const s = scale() * (rack.shelf ? 2.5 : 1),
    own = ownBays(rack),
    stack = lv => lv.reduce((a, l) => a + l.clear, 0) + BEAM * (lv.length - 1);
  const topItem = Math.max(
    0,
    ...ITEMS.filter(i => i.rack === rack.id).map(i => {
      const lv = levelsAt(i);
      return i.level === lv[lv.length - 1].id ? i.h - lv[lv.length - 1].clear : 0;
    }),
  );
  const top = 34 + topItem * s,
    floorY = top + Math.max(...[rack.levels, ...own.map(n => levelsIn(rack, n))].map(stack)) * s;
  const lay = lv => {
    const base = [],
      lim = [];
    lv.forEach((l, i) => {
      base[i] = i ? lim[i - 1] - BEAM * s : floorY;
      lim[i] = base[i] - l.clear * s;
    });
    return { lv, base, lim };
  };
  const std = lay(rack.levels),
    bays = Object.fromEntries(own.map(n => [n, lay(levelsIn(rack, n))]));
  const past = side ? pastOf(rack, side) : 0;
  return {
    s,
    lv: std.lv,
    base: std.base,
    lim: std.lim,
    at: n => bays[n] || std,
    bays,
    floorY,
    H: floorY + 40,
    past,
    padL: 28 + (side === "e" ? past * s : 0),
    W: 56 + (rack.len + past) * s,
  };
}
function xOf(f, it, g) {
  const r = RK(FC(f).rack),
    d = FC(f).side !== "e" ? it.at : r.len - it.at - along(it);
  return g.padL + d * g.s;
}
// ---- drawing only what's near the screen ----
// A rack side can hold a few hundred items. Only the part within about one screen of what you see is drawn;
// more is drawn as you scroll (ensureWin). Lamps are big blurred shapes, so they follow the same rule.
const WIN = { f: null, x0: 0, x1: 0 };
export let WANT = null,
  PREP = null,
  DV = 0,
  LASTCW = 0;
export const setWant = v => (WANT = v);
export const setDV = v => (DV = v);
export const scW = () => {
  const w = $("#scroller").clientWidth;
  if (w) LASTCW = w;
  return w || LASTCW || Math.max(240, innerWidth - (PHONE.matches ? 90 : 420));
};
function winAround(left) {
  const cw = scW(),
    m = Math.max(360, cw * 0.75);
  return { x0: left - m, x1: left + cw + m };
}
function lampSvg(r, g, win) {
  let s = "";
  for (let d = 120; d < r.len; d += 240) {
    const x = g.padL + d * g.s,
      rx = 150 * g.s;
    if (x + rx < win.x0 || x - rx > win.x1) continue;
    s += `<ellipse class="e-glow" cx="${x}" cy="8" rx="${rx}" ry="${g.floorY * 0.95}" fill="url(#lamp)"/><rect class="e-fix" x="${x - 16}" y="2" width="32" height="5" rx="2"/>`;
  }
  return s;
}
// An item, at the beam heights of the bay it is in (4A); null when that bay has no level with its id (removed).
function itemOne(f, it, g) {
  const L = g.at(bayAt(RK(it.rack), it.at, along(it))),
    i = L.lv.findIndex(l => l.id === it.level),
    l = L.lv[i];
  if (!l) return "";
  const p = problems(it),
    cls = [it.id === st.sel ? "sel" : "", it.id === st.found ? "found" : "", filtering() && matchF(it) ? "match" : ""]
      .filter(Boolean)
      .join(" ");
  return drawItem(it, xOf(f, it, g), L.base[i], g.s, { probs: p, limitY: it.h > l.clear ? L.lim[i] : null, cls });
}
const inWin = (win, x, w) => x + w >= win.x0 && x <= win.x1;
function gapSvg(f, g, win) {
  const F = FC(f),
    r = RK(F.rack);
  let s = "";
  if (spaceOn())
    allLevels(r).forEach(l =>
      gapsOn(f, l.id).forEach(([a, b]) => {
        const L = g.at(sectionAt(r, a)),
          i = L.lv.findIndex(v => v.id === l.id),
          d = F.side !== "e" ? a : r.len - b,
          x = g.padL + d * g.s,
          w = (b - a) * g.s,
          y = L.lim[i] + 4,
          h = L.base[i] - L.lim[i] - 4;
        if (!inWin(win, x, w)) return;
        s += `<g class="gap" pointer-events="none"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4"/>${w > 70 ? `<text x="${(x + w / 2).toFixed(1)}" y="${(L.base[i] - 10).toFixed(1)}" text-anchor="middle">${b - a} in free</text>` : ""}</g>`;
      }),
    );
  return s;
}
function itemSvg(f, g, win) {
  const r = RK(FC(f).rack);
  let s = "";
  allLevels(r).forEach(l => {
    s +=
      `<g class="lvl" data-level="${esc(l.id)}">` +
      onFace(f, l.id)
        .filter(it => it.id === st.sel || inWin(win, xOf(f, it, g), along(it) * g.s))
        .map(it => itemOne(f, it, g))
        .join("") +
      `</g>`;
  });
  return s + `<g class="gaps">${gapSvg(f, g, win)}</g>`;
}
// Draws more of the rack as you scroll near the edge of what's drawn: only the new strip is added,
// and items far behind are removed, so each step is small.
export function ensureWin() {
  if (st.view !== "av" || !st.face || (drag && drag.on)) return;
  const sc = $("#scroller"),
    l = sc.scrollLeft,
    cw = sc.clientWidth,
    pad = cw * 0.5;
  if (WIN.f === st.face && l - pad >= WIN.x0 && l + cw + pad <= WIN.x1) return;
  const A = $("#winA"),
    B = $("#winB");
  if (!A || !B) return;
  const f = st.face,
    win = winAround(l),
    r = RK(FC(f).rack),
    g = geo(r, FC(f).side);
  allLevels(r).forEach(lv => {
    const grp = B.querySelector(`.lvl[data-level="${CSS.escape(lv.id)}"]`);
    if (!grp) return;
    const have = new Set();
    for (const el of [...grp.children]) {
      const b = (el.dataset.b || "").split(",").map(Number);
      if (el.dataset.id !== st.sel && !inWin(win, b[0], b[2])) el.remove();
      else have.add(el.dataset.id);
    }
    const add = onFace(f, lv.id)
      .filter(it => !have.has(it.id) && inWin(win, xOf(f, it, g), along(it) * g.s))
      .map(it => itemOne(f, it, g))
      .join("");
    if (add) grp.insertAdjacentHTML("beforeend", add);
  });
  const gp = B.querySelector(".gaps");
  if (gp && spaceOn()) gp.innerHTML = gapSvg(f, g, win);
  A.innerHTML = lampSvg(r, g, win);
  Object.assign(WIN, { f }, win);
}
// Where the view starts when you walk in: at the front (dock end), or centred on a found item.
function itemLeft(f, id) {
  const it = findAny(id);
  if (!it || !it.rack || it.rack !== FC(f).rack) return null;
  const g = geo(RK(FC(f).rack), FC(f).side);
  return xOf(f, it, g) + (along(it) * g.s) / 2 - scW() / 2;
}
// Where the aisle view opens: at the item found, or else at the first items from the front (visual 9: a side whose
// front stretch is empty opened on empty racks). The front end when the nearest item already shows from there.
export function aimAt(f, found) {
  const g = geo(RK(FC(f).rack), FC(f).side),
    cw = scW(),
    max = Math.max(0, g.W - cw),
    l = found ? itemLeft(f, found) : null,
    w = FC(f).side === "w";
  if (l != null) return Math.max(0, Math.min(max, l));
  const first = ITEMS.filter(i => faceOfItem(i) === f).reduce(
    (a, i) => (!a || i.at + along(i) > a.at + along(a) ? i : a),
    null,
  );
  if (!first) return w ? max : 0;
  const x = xOf(f, first, g),
    x2 = x + along(first) * g.s,
    edge = 24;
  return Math.max(0, Math.min(max, w ? (x >= max ? max : x2 + edge - cw) : x2 <= cw ? 0 : x - edge));
}
// Pre-draw on press: the rack is drawn while your finger or mouse button is still down, so the walk-in starts at once.
const verKey = () => [DV, st.sel, st.found, st.mode, [...st.filters].join(","), scale(), svgCls()].join("|");
function prep(f) {
  if (!FC(f) || st.view !== "ov" || st.busy) return;
  const left = aimAt(f, null),
    win = winAround(left);
  $("#scroller").innerHTML = elevSvg(f, win);
  PREP = { f, ver: verKey(), win };
}
let prepT = 0,
  prepAt = null;
function elevSvg(f, win) {
  const F = FC(f),
    r = RK(F.rack),
    g = geo(r, F.side),
    flip = F.side === "e",
    shelf = !!r.shelf;
  let s = `<svg width="${g.W}" height="${g.H}" viewBox="0 0 ${g.W} ${g.H}" role="img" aria-label="${shelf ? `${esc(r.name)}, ${shelfReachWords(r)}` : `${esc(faceName(f))} side of ${esc(r.name)}`}"${svgCls()}>`;
  s += `<rect class="e-bg" width="${g.W}" height="${g.H}"/>`;
  s += `<g id="winA">${lampSvg(r, g, win)}</g>`;
  s += `<rect class="e-floor" x="0" y="${g.floorY}" width="${g.W}" height="${g.H - g.floorY}"/>`;
  const topY = Math.min(...[g, ...Object.values(g.bays)].map(L => L.lim[L.lim.length - 1])) - BEAM * g.s;
  // Posts: where each section starts, every 8 ft on a rack, every 72.5 in unit on a shelf (BA:6); then the end post.
  for (let k = 1; k <= secCount(r); k++) {
    const x = g.padL + sectionSpan(r, k).a * g.s;
    s += R(x - 1.5 * g.s, topY, 3 * g.s, g.floorY - topY, "", ` class="e-post"`);
  }
  s += R(g.padL + r.len * g.s - 1.5 * g.s, topY, 3 * g.s, g.floorY - topY, "", ` class="e-post"`);
  // Beams: the rack's levels' along every bay that uses them, a bay with its own levels its own (4A), named inside it.
  const own = ownBays(r),
    stretches = [
      ...baySpans(r, n => !own.includes(n)).map(sp => ({ sp, L: g })),
      ...own.map(n => ({ sp: sectionSpan(r, n), L: g.bays[n], n })),
    ];
  let ownWords = "";
  for (const { sp, L, n } of stretches) {
    const x0 = g.padL + (flip ? r.len - sp.b : sp.a) * g.s,
      w = (sp.b - sp.a) * g.s,
      top = L.lim[L.lim.length - 1];
    if (n) s += R(x0, topY, w, g.floorY - topY, "", ` class="e-ownbay" data-bay="${n}"`);
    L.lv.forEach((l, i) => {
      if (i) s += R(x0 - g.s, L.base[i], w + 2 * g.s, BEAM * g.s, "", ` class="e-beam"`);
      // Its levels' names, when the bay is wide enough for them (the column on the left names the rack's), drawn
      // after the items so none hides them.
      if (n && w >= 96)
        ownWords += `<text class="e-ownlv" pointer-events="none" x="${(x0 + w / 2).toFixed(1)}" y="${(L.base[i] - 8).toFixed(1)}" text-anchor="middle">${esc(l.name)} ≤${l.clear} in</text>`;
    });
    s += `<line class="e-limit" x1="${x0}" x2="${x0 + w}" y1="${top}" y2="${top}"/>`;
  }
  const wallX = flip ? g.padL + r.len * g.s + 8 : 0;
  if (!shelf) s += R(wallX, 0, 20, g.floorY, "", ` class="e-wallbar"`);
  // Past the end of the rack (P6): items left beyond the end once it was shortened stand on a dashed stretch of floor.
  let pastWords = "";
  if (g.past) {
    const x = flip ? 28 : g.padL + r.len * g.s + 4 * g.s,
      w = g.past * g.s - 4 * g.s,
      cx = x + w / 2;
    s += `<g class="e-past" pointer-events="none"><rect x="${x.toFixed(1)}" y="${topY}" width="${w.toFixed(1)}" height="${(g.floorY - topY).toFixed(1)}" rx="6"/></g>`;
    // Its words go on top of the items (drawn after them) so a load standing there never hides them.
    pastWords = `<text class="e-pastw" pointer-events="none" x="${cx.toFixed(1)}" y="${topY + 18}" text-anchor="middle"><tspan x="${cx.toFixed(1)}">Past the end</tspan><tspan x="${cx.toFixed(1)}" dy="15">of the ${shelf ? "shelf" : "rack"}</tspan></text>`;
  }
  if (!shelf)
    s += `<text class="e-end" x="${flip ? g.W - 34 : 34}" y="${g.floorY + 24}" text-anchor="${flip ? "end" : "start"}">Back wall</text><text class="e-end" x="${flip ? 34 : g.W - 34}" y="${g.floorY + 24}" text-anchor="${flip ? "start" : "end"}">Front · docks</text>`;
  s += `<g id="winB">${itemSvg(f, g, win)}</g>${pastWords}${ownWords}`;
  s += `<g id="ghost" pointer-events="none"></g>`;
  return s + `</svg>`;
}
function lvlColSvg(f) {
  const r = RK(FC(f).rack),
    g = geo(r),
    w = PHONE.matches ? 58 : 78;
  let s = `<svg width="${w}" height="${g.H}" viewBox="0 0 ${w} ${g.H}">`;
  r.levels.forEach((l, i) => {
    const cy = (g.base[i] + g.lim[i]) / 2;
    s += `<text class="e-lvl" x="${w / 2}" y="${cy - 6}" text-anchor="middle" font-size="${PHONE.matches ? 12 : 14}">${esc(l.name)}</text><text class="e-lvlsub" x="${w / 2}" y="${cy + 9}" text-anchor="middle">≤ ${l.clear} in</text><text class="e-lvlsub" x="${w / 2}" y="${cy + 23}" text-anchor="middle">${Math.round(fillOf(f, l.id) * 100)}% full</text>`;
    if (i) s += `<rect x="0" y="${g.base[i]}" width="${w}" height="${BEAM * g.s}" fill="var(--line)"/>`;
  });
  return s + `<rect x="0" y="${g.floorY}" width="${w}" height="${g.H - g.floorY}" fill="var(--floor)"/></svg>`;
}
function renderMini(f) {
  const F = FC(f),
    r = RK(F.rack),
    past = pastOf(r, F.side),
    all = r.len + past; // the strip is the whole picture: the rack and its past-the-end stretch (P6)
  let s = "";
  // A row per level, bottom up, of the bay each item is in (4A: a bay may have its own, as many or fewer).
  onFace(f).forEach(it => {
    const lv = levelsAt(it),
      i = lv.findIndex(l => l.id === it.level),
      rh = 24 / lv.length,
      d = F.side !== "e" ? it.at : past + r.len - it.at - along(it);
    if (i >= 0)
      s += `<rect class="${needsAttn(it) ? "m-bad" : "m-it"}${filtering() && matchF(it) ? " match" : ""}" x="${((d / all) * 1000).toFixed(1)}" y="${(3 + (lv.length - 1 - i) * rh).toFixed(1)}" width="${Math.max(2, (along(it) / all) * 1000 - 2).toFixed(1)}" height="${(rh - 2).toFixed(1)}"/>`;
  });
  const m = $("#miniSvg");
  m.setAttribute("viewBox", "0 0 1000 30");
  m.innerHTML = s;
  $("#mini").classList.toggle("filtering", filtering());
  $("#endL").textContent = r.shelf ? "" : F.side === "w" ? "Back wall" : "Front";
  $("#endR").textContent = r.shelf ? "" : F.side === "w" ? "Front" : "Back wall";
  syncWin();
}
export function syncWin() {
  const sc = $("#scroller"),
    w = $("#win");
  if (!sc.scrollWidth) return;
  w.style.left = (sc.scrollLeft / sc.scrollWidth) * 100 + "%";
  w.style.width = Math.min(100, (sc.clientWidth / sc.scrollWidth) * 100) + "%";
}
export function renderAisle() {
  renderAisleHead();
  $("#scroller").classList.toggle("placing", !!st.place);
  drawElev();
  renderSide();
}
// The title, Turn around and the walkway tabs: these follow the floor plan (walkways can change when it's saved).
// A shelf (BA:6) has no walkway and no other side: its name and letter, the side it's reached from and how full it is.
export function renderAisleHead() {
  const f = st.face,
    F = FC(f),
    r = RK(F.rack);
  $("#av").classList.toggle("shelfv", !!r.shelf);
  $("#editRack").textContent = r.shelf ? "Edit shelf" : "Edit rack";
  $("#countAv").textContent = r.shelf ? "Count this shelf" : "Count this side";
  if (r.shelf) {
    $("#avTitle").textContent = `${r.name} · ${r.letter}`;
    shelfSub();
    $("#turn").hidden = true;
    $("#walks").innerHTML = "";
    return;
  }
  const w = walkOf(f),
    other = w.faces.find(x => x !== f);
  $("#avTitle").textContent = `${faceName(f)} · ${r.name}`;
  $("#avSub").textContent = `Walkway ${w.name}. The back wall is on your ${F.side === "w" ? "left" : "right"}.`;
  const t = $("#turn");
  t.hidden = !other;
  if (other) {
    t.textContent = `Turn around ↻ ${faceName(other)}`;
    t.setAttribute("aria-label", `Turn around to ${faceName(other)}, ${RK(FC(other).rack).name}`);
  }
  $("#walks").innerHTML = WALKS.map(
    x =>
      `<button type="button" role="tab" data-walk="${esc(x.id)}" aria-selected="${x.id === w.id}">${esc(x.name)}</button>`,
  ).join("");
}
// Where the rack starts in the picture, last drawn (P6): an east side's rack moves right when its past-the-end stretch
// comes, so the view moves with it and what you were looking at stays put.
let LASTPAD = { f: null, padL: 0 };
export function drawElev() {
  if (isShelf(st.face)) shelfSub(); // its items and how full change with what's drawn (BA:6)
  const sc = $("#scroller"),
    f = st.face,
    padL = geo(RK(FC(f).rack), FC(f).side).padL,
    keep = WANT != null ? WANT : sc.scrollLeft + (LASTPAD.f === f ? padL - LASTPAD.padL : 0),
    cw = scW();
  WANT = null;
  LASTPAD = { f, padL };
  if (
    PREP &&
    PREP.f === f &&
    PREP.ver === verKey() &&
    PREP.win.x0 <= keep &&
    keep + cw <= PREP.win.x1 &&
    sc.querySelector("#winB")
  )
    Object.assign(WIN, { f }, PREP.win);
  else {
    const win = winAround(keep);
    sc.innerHTML = elevSvg(f, win);
    Object.assign(WIN, { f }, win);
  }
  PREP = null;
  $("#lvlcol").outerHTML = lvlColSvg(st.face).replace("<svg", `<svg class="lvlcol" id="lvlcol" aria-hidden="true"`);
  sc.scrollLeft = keep;
  renderMini(st.face);
}
export function scrollToStart() {
  $("#scroller").scrollLeft = aimAt(st.face, null);
  syncWin();
}
export function scrollToItem(id, smooth) {
  const sc = $("#scroller"),
    l = itemLeft(st.face, id);
  if (l == null) return;
  sc.scrollTo({ left: l, behavior: smooth && !RM.matches ? "smooth" : "auto" });
  syncWin();
}
// On a phone the aisle drawing and the item's details are stacked, so an item opened from search or tapped in the
// aisle had its details below the screen, with only its name peeking out (QA item 5). This brings them up under the
// header. Side by side (a wider screen) nothing moves; nor when the details' top is already in the upper half.
export function sideIntoView() {
  const s = $("#side"),
    r = s.getBoundingClientRect();
  if (st.view !== "av" || st.mode !== "item" || r.top < $(".elevcard").getBoundingClientRect().bottom) return;
  const top = Math.max(0, $(".top").getBoundingClientRect().bottom) + 8;
  if (r.top >= top - 1 && r.top <= innerHeight / 2) return;
  scrollBy({ top: r.top - top, behavior: RM.matches ? "auto" : "smooth" });
}
export function renderSide() {
  const el = $("#side"),
    f = st.face,
    r = RK(FC(f).rack);
  if (!(st.mode === "item" && st.sel)) st.more = null; // More shuts once the details close
  if (st.mode === "item" && st.sel) {
    const it = ITEMS.find(i => i.id === st.sel),
      lv = levelOf(it),
      p = problems(it),
      // UX 8: Move and Add to pick list up front, the rest under More. More stays open while the details are drawn
      // again (a change from another phone), and shuts when they close or another item opens.
      more = st.more === it.id;
    el.innerHTML = `<h3>${esc(itemName(it))}</h3><p style="margin:0;color:var(--mist)">${esc(typeName(it))}</p>${holdHtml(it)}${damageBox(it)}${p.map(x => `<div class="warnbox">${esc(x)}</div>`).join("")}
  <dl class="dl"><dt>Where</dt><dd>${esc(placeText(it))}</dd><dt>Customer</dt><dd>${esc(it.customer || "Not set")}</dd><dt>Job</dt><dd>${esc(it.job || "Not set")}</dd>${fieldsDl(it)}<dt>Size</dt><dd>${it.l} × ${it.w} × ${it.h} in</dd><dt>Weight</dt><dd>${goodWeight(it.weight) ? `${it.weight.toLocaleString()} lbs` : "Not entered"}</dd><dt>Notes</dt><dd>${esc(it.note || "None")}</dd><dt>Moved by</dt><dd>${esc(it.by)}, ${when(it.t)}</dd><dt>Label</dt><dd>${esc(it.code.slice(2))}</dd></dl>
  <div class="btns"><button class="btn go" type="button" data-act="move">Move</button><button class="btn" type="button" data-act="addpick">${PL.ids.includes(it.id) ? "Remove from pick list" : "Add to pick list"}</button><button class="btn" type="button" data-act="more" aria-expanded="${more}" aria-controls="itemMore">More <span aria-hidden="true">${more ? "▴" : "▾"}</span></button><button class="btn" type="button" data-act="close">Close</button></div><div class="morelist" id="itemMore"${more ? "" : " hidden"}><button class="btn" type="button" data-act="details">Edit details</button><button class="btn" type="button" data-act="findspot">Find a spot</button><button class="btn" type="button" data-act="pickup">Pick up to scan</button><button class="btn" type="button" data-act="printone">Print label</button>${flagHtml(it)}${holdAddHtml(it)}${supplyButton(`data-supitem="${esc(it.id)}"`)}${delItemBtn(it)}</div>${histHtml(it)}`;
    return;
  }
  if (st.mode === "details" && st.sel) {
    const it = ITEMS.find(i => i.id === st.sel),
      inp = (n, label, v, max, extra = "") =>
        `<label>${label}<input name="${n}"${n === "customer" ? ' list="dlCust"' : n === "job" ? ' list="dlJob"' : ""} autocomplete="off" maxlength="${max}" value="${esc(v ?? "")}"${extra}></label>`;
    el.innerHTML = `<h3>Edit details</h3><p style="margin:0 0 8px;color:var(--mist)">${esc(itemName(it))} · label ${esc(it.code.slice(2))}</p><form class="form" id="detForm" novalidate>${inp("customer", "Customer", it.customer, 80)}${inp("job", "Job", it.job, 80)}${fieldInputs(it)}<label>Type<select name="type">${Object.entries(
      TYPES,
    )
      .map(([k, v]) => `<option value="${k}"${k === it.type ? " selected" : ""}>${esc(v.name)}</option>`)
      .join(
        "",
      )}</select></label><div class="g3"><label>Length<input name="l" type="number" min="1" max="${MAX_SIZE}" value="${it.l}" inputmode="numeric"></label><label>Width<input name="w" type="number" min="1" max="${MAX_SIZE}" value="${it.w}" inputmode="numeric"></label><label>Height<input name="h" type="number" min="1" max="${MAX_SIZE}" value="${it.h}" inputmode="numeric"></label></div>${weightBox("weight", it.weight)}${damageInputs(it.damage)}<label>Notes<textarea name="note" maxlength="300" rows="3">${esc(it.note || "")}</textarea></label>${it.unknown ? `<p class="legend" style="margin:0">Fill in the customer and job to stop it being an unknown item.</p>` : ""}<p class="msg bad" id="detMsg" style="margin:0" aria-live="polite"></p><div class="btns"><button class="btn go" type="submit">Save details</button><button class="btn" type="button" data-act="detcancel">Cancel</button></div></form>`;
    return;
  }
  if (st.mode === "place" && st.moving) {
    const it = findAny(st.moving);
    el.innerHTML = `<h3>Moving ${esc(itemName(it))}</h3><p style="margin:0;color:var(--mist)">${esc(typeName(it))} · ${along(it)} in along the rack, ${it.h} in tall</p><p>Now: ${esc(placeText(it))}.</p>
  <p class="legend">Click a free spot on any level. To put it on another aisle, pick a walkway above or Turn around first.</p>
  <div class="btns"><button class="btn" type="button" data-act="findspot">Find a spot for it</button><button class="btn" type="button" data-act="cancel">Cancel move</button></div>`;
    return;
  }
  if (st.mode === "place") {
    const d = st.draft;
    el.innerHTML = `<h3>Add item here</h3><div class="form"><label>Customer<input id="pCust" list="dlCust" autocomplete="off" maxlength="80" value="${esc(d.customer || "")}"></label><label>Job<input id="pJob" list="dlJob" autocomplete="off" maxlength="80" value="${esc(d.job || "")}"></label>${fieldInputs(d, placeId)}<label class="chk"><input type="checkbox" id="pUnk"${d.unknown ? " checked" : ""}> Unknown item: fill in later</label><label>Type<select id="pType">${Object.entries(
      TYPES,
    )
      .map(([k, v]) => `<option value="${k}"${k === d.type ? " selected" : ""}>${esc(v.name)}</option>`)
      .join(
        "",
      )}</select></label><div class="g3"><label>Length<input id="pL" type="number" min="1" max="${MAX_SIZE}" value="${d.l}" inputmode="numeric"></label><label>Width<input id="pW" type="number" min="1" max="${MAX_SIZE}" value="${d.w}" inputmode="numeric"></label><label>Height<input id="pH" type="number" min="1" max="${MAX_SIZE}" value="${d.h}" inputmode="numeric"></label></div>${weightBox("", d.weight, "pWt")}<p class="legend" id="pSize" style="margin:0"></p><p style="margin:0">Now click a level and a spot on the rack. Press Esc to stop.</p><div class="btns"><button class="btn" type="button" data-act="cancel">Cancel</button></div></div>`;
    updDraftSize();
    return;
  }
  if (st.mode === "rack") {
    el.innerHTML = `<h3>Edit ${esc(r.name)}</h3>${r.shelf ? "" : `<p class="legend" style="margin:0 0 8px">Changes apply to both sides of the rack.</p>`}${rackFormHtml(st.rackDraft, true)}`;
    return;
  }
  const items = onFace(f),
    bad = items.filter(needsAttn);
  el.innerHTML = `<h3>${r.shelf ? `${esc(r.name)} · ${esc(r.letter)}` : `${esc(faceName(f))} side`}</h3><p style="margin:0 0 6px;color:var(--mist)">${r.shelf ? cap1(shelfReachWords(r)) : esc(r.name)} · ${r.len.toLocaleString()} in long · ${plural(items.length, "item", "items")}</p>${r.levelsGuess ? `<p class="legend"><b class="chk-this">Check this:</b> its levels are a guess until an admin checks them (${r.shelf ? "Edit shelf" : "Edit rack"}).</p>` : ""}
 <table><thead><tr><th>Level</th><th>Fits up to</th><th>Weight limit</th><th>Full</th></tr></thead><tbody>${allLevels(r)
   .slice()
   .reverse()
   .map(
     l =>
       `<tr><td>${esc(l.name)}</td><td>${l.clear} in</td><td>${goodWeight(l.maxWeight) ? `${l.maxWeight.toLocaleString()} lbs` : "None"}</td><td>${Math.round(fillOf(f, l.id) * 100)}%</td></tr>`,
   )
   .join("")}</tbody></table>
 ${bad.length ? `<div class="warnbox">${plural(bad.length, "item needs", "items need")} attention on ${r.shelf ? "this shelf" : "this side"}.</div>` : ""}
 <p class="legend">Tap an item for details. Scroll sideways, or drag the strip above, to walk along the ${r.shelf ? "shelf" : "rack"}.</p>`;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireAisle() {
  document.addEventListener(
    "pointerdown",
    e => {
      const t = e.target.closest && e.target.closest("[data-face]");
      if (!t || st.view !== "ov" || st.busy || e.button > 0) return;
      prepAt = { x: e.clientX, y: e.clientY };
      clearTimeout(prepT);
      prepT = setTimeout(
        () => {
          if (prepAt) prep(t.dataset.face);
        },
        e.pointerType === "mouse" ? 0 : 40,
      );
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "pointermove",
    e => {
      if (prepAt && Math.hypot(e.clientX - prepAt.x, e.clientY - prepAt.y) > 8) {
        prepAt = null;
        clearTimeout(prepT);
      }
    },
    { passive: true },
  );
  document.addEventListener(
    "pointercancel",
    () => {
      prepAt = null;
      clearTimeout(prepT);
    },
    { passive: true },
  );
}
