// Find a spot: where an item fits.
import { quick } from "../../motion.js";
import { sectionSpan, levelsIn, rankSpots } from "../../racks.js";
import { misfit, deepOf, goodWeight, MAX_SIZE, OTHER } from "../../model.js";
import { $, esc, RM, plural, toast, lockPage } from "../base/dom.js";
import { RACKS, FACES, SHELVES, SHELF_FACES, RK, FC, faceName } from "../base/racks-drawn.js";
import {
  TYPES,
  along,
  dimsOf,
  weightIn,
  weightBox,
  lvWords,
  whereWords,
  itemName,
  typeName,
  cap1,
} from "../base/items.js";
import { shelfReachWords, placeText, secCount } from "../base/places.js";
import { spaceNow, noSizeWords } from "../map/overview.js";
import { st, SC } from "../base/state.js";
import { openFace } from "../aisle/open-views.js";
import { findAny } from "../base/item-lists.js";
import { freeAt } from "./moves.js";
import { floorStorages, floorTitle, loadsOn } from "../base/floor-places.js";
import { noteOpen, floorRoom, looksFull, fullWords } from "./floor-loads.js";
import { showSection } from "../scan/scan-events.js";
import { moveTo, endMove, closeQuick } from "../aisle/drag-item.js";
import { FD, openFloor, renderFloor, otherRow, floorPut } from "./floor-load-popup.js";

// Find a spot: every section with room on a level the item fits (height, weight and the rack's or shelf's depth). Shelves first (BA:6c), then racks
// (rankSpots); best first in each: least wasted height, then on a rack closest to the docks, on a shelf its first unit.
export function findSpots(d, o = {}) {
  const all = [];
  for (const F of [...Object.values(SHELF_FACES), ...Object.values(FACES)]) {
    const r = RK(F.rack),
      n = secCount(r);
    const wd = along(d, r);
    // Each bay's own levels (4A).
    for (let k = 1; k <= n; k++)
      levelsIn(r, k).forEach((lv, li) => {
        if (misfit(d, lv, r.depth)) return;
        const { a, b } = sectionSpan(r, k),
          x = freeAt(F.id, lv.id, a, b, wd, o.skip || []);
        if (x == null) return;
        const front = r.len - b,
          head = lv.clear - d.h;
        all.push({ F, r, lv, li, sec: k, a, b, x, head, front, score: head + (r.shelf ? a / 1e4 : front / 24) });
      });
  }
  return { list: rankSpots(all, o.n || 6), total: all.length };
}
const SP = { for: null, d: { type: "pallet", l: 40, w: 48, h: 48 }, list: [], warn: null };
let spotOpener = null;
export function openSpot(id) {
  closeQuick();
  SP.for = id && findAny(id) ? id : null;
  SP.warn = null;
  if (SP.for) {
    const it = findAny(id);
    SP.d = dimsOf(it);
  }
  spotOpener = document.activeElement;
  $("#spot").hidden = false;
  lockPage(true);
  renderSpot();
  if (!RM.matches && !quick())
    $("#spotbox").animate(
      [
        { transform: "scale(.97)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
  $("#spotClose").focus({ preventScroll: true });
}
export function closeSpot() {
  $("#spot").hidden = true;
  lockPage(false);
  if (spotOpener && spotOpener.isConnected && spotOpener.focus) spotOpener.focus({ preventScroll: true });
}
function renderSpot() {
  const it = SP.for && findAny(SP.for),
    d = SP.d,
    num = (n, l) =>
      `<label>${l} (in)<input name="${n}" type="number" min="1" max="${MAX_SIZE}" value="${d[n]}" inputmode="numeric"></label>`;
  $("#spotBody").innerHTML =
    (it
      ? `<div class="scard info"><p><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<br><small style="color:var(--mist)">${along(it)} in along the rack, ${deepOf(it, RK(it.rack)?.depth)} in front to back, ${it.h} in tall · now ${esc(placeText(it))}</small></p><div class="btns"><button class="btn" type="button" data-spotsize>Use a different size</button></div></div>`
      : `<form class="form" id="spotForm" novalidate><label>Type<select name="type">${Object.entries(TYPES)
          .map(([k, t]) => `<option value="${k}"${k === d.type ? " selected" : ""}>${esc(t.name)}</option>`)
          .join(
            "",
          )}</select></label><div class="g3">${num("l", "Length")}${num("w", "Width")}${num("h", "Height")}</div>${weightBox("weight", d.weight)}</form>`) +
    `<div id="spotList" aria-live="polite"></div>`;
  renderSpotList();
}
// Floor storage for Find a spot (BA:4c), when no rack section takes it: those with room, most free first. With none,
// every one as looking full (Put it there anyway warns first); before the building's size is entered, every one.
function spotFloors(d, it) {
  const need = Math.round((d.l * d.w) / 144),
    all = floorStorages().map(f => {
      const r = it ? floorRoom(f.code, [it.id]) : { free: floorRoom(f.code, []).free, need };
      return { f, r, full: looksFull(r) };
    }),
    room = all.filter(x => !x.full);
  const known = all.some(x => x.r.free !== null),
    list = (room.length ? room : all).sort((p, q) => (q.r.free ?? 0) - (p.r.free ?? 0));
  return { list, none: known && all.length > 0 && !room.length };
}
function spotFloorHtml(it) {
  const { list, none } = spotFloors(SP.d, it),
    words = r =>
      r.free === null
        ? noSizeWords()
        : looksFull(r)
          ? `looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free`
          : `${r.free.toLocaleString("en-US")} sq ft free`;
  return `<h4 class="hh" id="spotFloorHead">On the floor</h4><p class="rcount" style="margin:6px 0 8px">${none ? `No floor storage has room for ${it ? "it" : "this"}.` : !list.length ? "There's no floor storage on the floor plan." : list.every(x => x.r.free === null) ? (!spaceNow().sketch ? "Floor storage: how much is free shows once the building's real length and width are entered." : "Floor storage: how much is free shows on a measured floor plan.") : `Floor storage with room for ${it ? "it" : "this"}, most free first.`}</p><ul class="spots">${list
    .map(
      ({ f, r }) =>
        `<li><span><b>${esc(floorTitle(f))}</b><small>${plural(loadsOn(f.code).length, "load", "loads")} · ${words(r)}</small></span>${it ? `<button class="btn go" type="button" data-spotfloor="${esc(f.code)}">Put it here</button>` : ""}</li>${
          it && SP.warn === f.code
            ? `<li class="flwarn"><div class="scard bad"><b class="big">${esc(fullWords(f.code, r))}</b><div class="btns"><button class="btn go" type="button" data-spotfloor="${esc(f.code)}" data-anyway="1">Put it there anyway</button><button class="btn" type="button" data-spotnowarn>Cancel</button></div></div></li>`
            : ""
        }`,
    )
    .join("")}${it ? otherRow([it.id]).replace('data-fl="other"', 'data-spotfloor="OTHER"') : ""}</ul>`;
}
export function renderSpotList() {
  const it = SP.for && findAny(SP.for),
    { list, total } = findSpots(SP.d, { skip: it ? [it.id] : [] });
  SP.list = list;
  if (total) SP.warn = null;
  $("#spotList").innerHTML =
    `<p class="rcount" style="margin:14px 0 8px">${total ? `${plural(total, "bay or unit has", "bays and units have")} room for ${it ? "it" : "this"}. ${list.some(s => s.r.shelf) ? "Shelves first, then racks; best first: least wasted height, then a shelf's first unit or the rack end closest to the docks." : "Best first: least wasted height, then closest to the docks."}` : [...Object.values(RACKS), ...Object.values(SHELVES)].some(r => r.levels.some(l => !misfit(SP.d, l, r.depth))) ? `No section has room for ${it ? "it" : "this size"}. Try a smaller size, or make room first.` : `No rack or shelf level takes ${it ? "it" : "this"}: too tall, too heavy or too deep for every level.`}</p>
 <ul class="spots">${list.map((s, k) => `<li><span><b>${s.r.shelf ? `${esc(s.r.name)} · ${esc(lvWords(s.lv))} · unit ${s.sec}` : `${esc(faceName(s.F.id))} · ${esc(lvWords(s.lv))} · bay ${s.sec}`}</b><small>${s.head ? `${s.head} in to spare above` : "Fits the height exactly"} · ${s.r.shelf ? cap1(shelfReachWords(s.r)) : whereWords({ rack: s.F.rack, at: s.a, l: s.b - s.a, w: s.b - s.a })}</small></span>${it ? `<button class="btn go" type="button" data-spot="${k}" data-do="move">Move here</button>` : ""}<button class="btn" type="button" data-spot="${k}" data-do="show">Show</button></li>`).join("")}</ul>${total ? "" : spotFloorHtml(it)}`;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireFindSpot() {
  $("#spotOv").addEventListener("click", () => openSpot(SC.carry[0] || null));
  $("#spotAv").addEventListener("click", () => openSpot(st.moving || SC.carry[0] || null));
  $("#spotClose").addEventListener("click", closeSpot);
  $("#spot").addEventListener("click", e => {
    if (e.target.id === "spot") closeSpot();
  });
  $("#spotbox").addEventListener("submit", e => e.preventDefault());
  $("#spotbox").addEventListener("input", e => {
    const f = e.target.form;
    if (!f || f.id !== "spotForm") return;
    const v = n => Math.max(1, Math.min(MAX_SIZE, Math.round(+f[n].value) || 1));
    const wt = weightIn(f.weight);
    SP.d = { type: f.type.value, l: v("l"), w: v("w"), h: v("h"), ...(goodWeight(wt) ? { weight: wt } : {}) };
    renderSpotList();
  });
  $("#spotbox").addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-spotsize]")) {
      SP.for = null;
      renderSpot();
      return;
    }
    if (t.closest("[data-spotnowarn]")) {
      SP.warn = null;
      return renderSpotList();
    }
    // Floor storage (BA:4c): a full one warns here first; then it's put there and its pop-up opens (Stacked, Undo).
    const fb = t.closest("[data-spotfloor]");
    if (fb && SP.for && findAny(SP.for)) {
      const code = fb.dataset.spotfloor,
        id = SP.for;
      if (code !== OTHER && !fb.dataset.anyway && looksFull(floorRoom(code, [id]))) {
        SP.warn = code;
        renderSpotList();
        return $("#spotList [data-anyway]")?.focus({ preventScroll: true });
      }
      closeSpot();
      if (st.moving) endMove();
      openFloor([id], "choose");
      if (code === OTHER) {
        FD.mode = "note";
        noteOpen("floor");
        renderFloor();
        return $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
      }
      return floorPut(code, true);
    }
    const b = t.closest("[data-spot]");
    if (!b) return;
    const s = SP.list[+b.dataset.spot],
      id = SP.for;
    // Its shelf turned around or taken off the floor plan on another phone since (standard 27): the list again, not a move.
    if (!s || FC(s.F.id) !== s.F) {
      renderSpotList();
      toast("That spot changed on another phone. Choose again.");
      return;
    }
    closeSpot();
    if (b.dataset.do === "move") {
      const was = st.view === "av" ? st.face : null;
      if (st.moving) endMove();
      moveTo(id, { rack: s.F.rack, side: s.F.side, level: s.lv.id, at: s.x });
      if (was && was !== s.F.id) openFace(s.F.id, { found: id });
      return;
    }
    if (id) {
      const it = findAny(id);
      st.moving = id;
      st.draft = dimsOf(it);
    } else {
      st.moving = null;
      st.draft = { ...SP.d };
    }
    showSection(s, true);
  });
}
