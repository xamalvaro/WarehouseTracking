// The search box, its list, the filter bar and recently viewed.
import { quick, afterPaint } from "../../motion.js";
import { storageFreeWords } from "../../space.js";
import * as Editor from "../../editor.js";
import { fieldBoxes, fieldValue } from "../../fields.js";
import { onFloor, onOther, searchWords, askedWords, matchesAsked, matchesWords } from "../../model.js";
import { onHold, holdWhy } from "../base/holds.js";
import { $, esc, plural } from "../base/dom.js";
import { SHELVES, RK, FC, isShelf, faceName, faceOfItem } from "../base/racks-drawn.js";
import { lvWords, whereWords, itemName, typeName, needsAttn, onFace } from "../base/items.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { placeText, whereText } from "../base/places.js";
import { mark } from "../map/draw-items.js";
import { freeWords } from "../map/floor-plan.js";
import { renderOverview, spaceNow, noSizeWords } from "../map/overview.js";
import { FILTERS, FGROUPS, filtering, spaceOn, matchF, filterWords, GAPMIN, gapsOn, gaps } from "../aisle/filters.js";
import { st } from "../base/state.js";
import { drawElev, scrollToItem, sideIntoView, renderSide } from "../aisle/aisle.js";
import { openFace } from "../aisle/open-views.js";
import { renderFloorView } from "../map/floor-view.js";
import { ago } from "./moves.js";
import { floorStorages, floorTitle, loadsOn, pinnedOf } from "../base/floor-places.js";
import { openSpot } from "./find-spot.js";
import { openFloor } from "./floor-load-popup.js";
import { lookAtPin } from "../map/pins.js";
import { COMPANY } from "../base/company-now.js";
import { leaveSettings, showSettings } from "../settings/settings.js";

const SHOWN = 50;
// A result was opened from typed text: back on the overview the old text is cleared, ready for the next search.
let searchUsed = false;
export function dropUsedSearch() {
  if (searchUsed) $("#q").value = "";
  searchUsed = false;
}
// Whether every word typed is in one of an item's own words (QA 4). A load on the floor is found by its place, and so is
// an item on a rack or shelf (its aisle, rack and shelf names). "job 4100" and "job4100" find job 4100.
export const itemTexts = i => [
  i.job,
  i.job && `job ${i.job}`,
  i.job && `job${i.job}`,
  i.code,
  ...fieldBoxes(COMPANY.fields).map(b => fieldValue(i, b.key)),
  itemName(i),
  typeName(i),
  i.note,
  i.damage && `damaged ${i.damage}`,
  onHold(i) && `on hold ${holdWhy(i)}`,
  !i.shippedAt && (i.rack || onFloor(i)) && whereText(i),
  !i.shippedAt && i.rack && !onFloor(i) && RK(i.rack)?.name,
];
const wordsHit = (i, words, asked = false) => {
  const texts = itemTexts(i);
  return asked ? matchesAsked(words, texts, i.job, COMPANY.fields.po && i.po) : matchesWords(words, texts);
};
// What shipped in the last 8 days (all the phone keeps) that matches the text, newest first: listed when nothing in the
// warehouse matches, so a label that left says so.
const shippedHits = q => {
  const found = (words, asked) =>
      SHIPPED.filter(i => wordsHit(i, words, asked)).sort((a, b) => b.shippedAt - a.shippedAt),
    list = found(searchWords(q), false);
  return list.length ? list : found(askedWords(q, true), true);
};
// All items that match the filters and the typed text (text is optional when a filter is on).
// Items that need a spot are found by text (filters are about racks, so they leave them out).
// Nothing has every word typed, not even something that shipped lately (the list shows that): searched again as a
// question ("where is job 4100").
export function search(q) {
  q = q.trim().toLowerCase();
  if (!q && !filtering()) return [];
  const typed = searchWords(q),
    list = searchFor(q, typed);
  if (list.length || !q || SHIPPED.some(i => wordsHit(i, typed))) return list;
  const words = askedWords(q);
  return words.length ? searchFor(words.join(" "), words, true) : list;
}
function searchFor(q, words, asked = false) {
  const hit = i =>
    wordsHit(i, words, asked) ||
    (onFloor(i) ? q.length >= 4 && "on the floor".includes(q) : !i.rack && q.length >= 4 && "needs a spot".includes(q));
  // Loads on the floor (BA:4b) and items that need a spot are found by text; filters are about racks.
  return [
    ...(q && !filtering() ? needsSpot.filter(hit) : []),
    ...(q && !filtering() ? LOST.filter(hit) : []), // on a rack or shelf this phone doesn't know (BA:6)
    ...(q && !filtering() ? FLOOR_LOADS.filter(hit) : []),
    ...ITEMS.filter(i => matchF(i) && (!q || hit(i))),
  ];
}
let chipsWas = "";
function renderChips() {
  const h = FGROUPS.map(
    g =>
      `<span class="fgrp" role="group" aria-label="${g}"><span class="flab">${g}</span>${Object.entries(FILTERS)
        .filter(([, f]) => f.g === g)
        .map(([k, f]) => {
          const n = f.space ? gaps().length : ITEMS.filter(f.test).length;
          return `<button class="fchip" type="button" data-filter="${k}" aria-pressed="${st.filters.has(k)}">${esc(f.name)}<small>${n}</small></button>`;
        })
        .join("")}</span>`,
  ).join("");
  if (h !== chipsWas) $("#fchips").innerHTML = chipsWas = h; // the same while typing: left as it is
}
const gapWords = G => {
  const r = RK(FC(G.f).rack);
  return whereWords({ rack: FC(G.f).rack, at: G.a, l: G.w, w: G.w });
};
export function showRes() {
  const q = $("#q").value.trim(),
    list = search(q),
    panel = $("#res");
  renderChips();
  const cnt = $("#rcount"),
    ul = $("#rlist");
  if (!q && !filtering() && spaceOn()) {
    const G = gaps().sort((a, b) => b.w - a.w),
      tot = G.reduce((t, g) => t + g.w, 0);
    const F = freeWords();
    // Free floor first (BA:5b): its total, then a row per floor storage (tap: its floor view); then the racks.
    cnt.textContent = `${F.total}${F.other ? ` (${F.other.replace("Less", "less")})` : ""} · ${plural(G.length, "empty space", "empty spaces")} of ${GAPMIN} in or more · ${Math.round(tot / 12).toLocaleString()} ft along the racks in all. Biggest first.`;
    ul.innerHTML =
      floorStorages()
        .map(f => {
          const S = spaceNow(),
            row = S.storage.find(r => r.code === f.code);
          return `<li><button type="button" data-fv="${esc(f.code)}">${esc(floorTitle(f))} · ${row && !S.sketch ? storageFreeWords(row, S.measured) : noSizeWords()}<small>Floor storage · ${plural(loadsOn(f.code).length, "load", "loads")}</small></button></li>`;
        })
        .join("") +
      // Then a row per shelf (BA:6c), by letter: its empty space on every level added up (tap: its shelf view).
      Object.values(SHELVES)
        .sort((a, b) => (a.letter < b.letter ? -1 : 1))
        .map(r => {
          const f = r.id + r.reach,
            free = r.levels.reduce((t, l) => t + gapsOn(f, l.id).reduce((u, [a, b]) => u + b - a, 0), 0),
            ft = Math.round(free / 12);
          return `<li><button type="button" data-sv="${esc(r.id)}">${esc(r.name)} · ${free < GAPMIN ? "no empty space" : `${ft.toLocaleString("en-US")} ft free`}<small>Shelf · ${esc(r.letter)} · ${plural(onFace(f).length, "item", "items")} · ${plural(r.levels.length, "level", "levels")}${r.levelsGuess ? " · levels: check this" : ""}</small></button></li>`;
        })
        .join("") +
      G.slice(0, SHOWN)
        .map(
          g =>
            `<li><button type="button" data-gap="${esc(g.f)}|${esc(g.lv.id)}|${g.a}|${g.b}">${esc(faceName(g.f))} · ${esc(lvWords(g.lv))} · ${g.w} in free<small>Fits up to ${g.lv.clear} in tall · ${gapWords(g)}</small></button></li>`,
        )
        .join("");
    panel.hidden = false;
    return;
  }
  if (!q && !filtering()) {
    const R = RV.filter(x => (x.k === "f" ? FC(x.id) : ITEMS.some(i => i.id === x.id)));
    cnt.textContent = R.length ? "Recently viewed" : "Type a job or PO, or pick a filter.";
    ul.innerHTML = R.map(x => {
      if (x.k === "f")
        return isShelf(x.id)
          ? `<li><button type="button" data-rvface="${esc(x.id)}">${esc(faceName(x.id))} · ${esc(FC(x.id).letter)}<small>Shelf</small></button></li>`
          : `<li><button type="button" data-rvface="${esc(x.id)}">${esc(faceName(x.id))} · ${esc(RK(FC(x.id).rack).name)}<small>Aisle side</small></button></li>`;
      const i = ITEMS.find(y => y.id === x.id);
      return `<li><button type="button" data-item="${esc(i.id)}">${esc(itemName(i))} · ${esc(typeName(i))}<small>${esc(placeText(i))}</small></button></li>`;
    }).join("");
    panel.hidden = false;
    return;
  }
  cnt.textContent = list.length
    ? list.length > SHOWN
      ? `Showing ${SHOWN} of ${list.length} items. Type to narrow it down.`
      : plural(list.length, "item", "items") + (filtering() ? ` · ${filterWords().toLowerCase()}` : "")
    : "";
  ul.innerHTML = list.length
    ? list
        .slice(0, SHOWN)
        .map(
          i =>
            `<li><button type="button" data-item="${esc(i.id)}">${onFloor(i) ? `${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}<b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${onOther(i) ? "" : "On the floor · "}${esc(whereText(i))}${tagWords(i)}</small>` : !i.rack ? `<b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>Needs a spot${i.addedAt ? ` · linked ${ago(i.addedAt)}` : ""}${tagWords(i)}</small>` : `${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))} · ${esc(typeName(i))}<small>${esc(placeText(i))}${tagWords(i)}</small>`}</button></li>`,
        )
        .join("")
    : filtering()
      ? `<li class="legend" style="padding:8px 10px">No matches with this filter.</li>`
      : noneHere(q);
  panel.hidden = false;
}
// An item's label and PO, after where it is: what tells two of the same customer, job and type apart.
function tagWords(i) {
  const po = COMPANY.fields.po && i.po && i.po !== "None" ? i.po : "";
  return ` · <span class="restag">label ${esc(i.code.slice(2))}${po ? ` · ${/^p\.?o\b/i.test(po) ? "" : "PO "}${esc(po)}` : ""}</span>`;
}
// Nothing in the warehouse matches: what shipped lately that does, then Shipped itself, which goes back 2 years.
function noneHere(q) {
  const gone = shippedHits(q);
  return (
    `<li class="legend" style="padding:8px 10px">${gone.length ? "Not in the warehouse now." : "No matches in the warehouse."}</li>` +
    gone
      .slice(0, 5)
      .map(
        i =>
          `<li><button type="button" data-shipq="${esc(i.code.slice(2))}"><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>Label ${esc(i.code.slice(2))} · ${esc(whereText(i))}${i.dock ? ` from Dock ${esc(i.dock)}` : ""}</small></button></li>`,
      )
      .join("") +
    `<li><button type="button" data-shipq="${esc(q)}">Look for “${esc(q)}” in Shipped<small>Everything that left in the last 2 years</small></button></li>`
  );
}
// Shipped, already searched for q (a label, or what was typed).
export function lookInShipped(q) {
  searchUsed = true;
  $("#res").hidden = true;
  $("#shipQ").value = q;
  $("#shipQ").dispatchEvent(new Event("input"));
  showSettings(true, "ship");
}
// Turn a filter on or off, then redraw whatever is on screen with matches standing out.
export function toggleFilter(k) {
  st.filters.has(k) ? st.filters.delete(k) : st.filters.add(k);
  applyFilters();
}
// The filter bar: the filters on, how many items match, and with Empty space the free floor total (BA:5b) and the empty
// spaces on the racks. Drawn again when a filter changes and when another phone's change arrives.
let fbarWas = null;
export function renderFbar() {
  const n = ITEMS.filter(matchF).length,
    bar = $("#fbar"),
    keys = [...st.filters].join(),
    cnt = [
      filtering() ? plural(n, "item matches", "items match") : "",
      spaceOn() ? `${freeWords().total} · ${plural(gaps().length, "empty space", "empty spaces")} shown` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  // Same filters: only the count's words change, so the keyboard's place on its buttons stays (standard 23).
  if (keys === fbarWas) {
    if (keys) bar.querySelector(".cnt").textContent = cnt;
    return;
  }
  fbarWas = keys;
  bar.innerHTML = keys
    ? `<span>Filter on:</span>${[...st.filters].map(k => `<button class="fchip" type="button" data-unfilter="${k}" aria-label="Remove filter ${esc(FILTERS[k].name)}">${esc(FILTERS[k].name)} ✕</button>`).join("")}<span class="cnt"></span><button class="btn clr" type="button" data-unfilter="all">Clear filters</button>`
    : "";
  if (keys) bar.querySelector(".cnt").textContent = cnt;
  bar.hidden = !keys;
}
export function applyFilters() {
  renderFbar();
  if (st.view === "ov") {
    // Fastest: the list the filter was picked in shows it first, then the map behind it.
    if (quick() && !$("#res").hidden) afterPaint(() => (st.view === "ov" ? renderOverview() : (st.dirty = true)));
    else renderOverview();
  } else {
    st.dirty = true;
    if (st.view === "fv") renderFloorView();
    else drawElev();
  }
  if (!$("#res").hidden) showRes();
}
export function goToItem(id, opt) {
  rvAdd("i", id);
  leaveSettings();
  searchUsed = !!$("#q").value.trim();
  $("#res").hidden = true;
  $("#q").blur();
  const it = ITEMS.find(i => i.id === id);
  if (!it) {
    // An item that needs a spot isn't on a rack: offer it a spot instead. A load on the floor opens its pop-up.
    if (needsSpot.some(i => i.id === id) || LOST.some(i => i.id === id)) openSpot(id);
    // A pinned load (FP:2): the plan zooms in on its pin; tapping the pin (or Open it) opens its pop-up.
    if (pinnedOf(findAny(id)) && !Editor.editing()) lookAtPin(id);
    else if (FLOOR_LOADS.some(i => i.id === id)) openFloor([id], "load");
    return;
  }
  const f = faceOfItem(it);
  if (st.view === "av" && st.face === f) {
    st.sel = id;
    st.mode = "item";
    st.found = id;
    drawElev();
    renderSide();
    scrollToItem(id, true);
    sideIntoView();
    setTimeout(() => {
      if (st.found === id) {
        st.found = null;
        mark("found", null);
      }
    }, 4000);
  } else openFace(f, { found: id, ...opt });
}
let RV = [];
export function rvAdd(k, id) {
  RV = [{ k, id }, ...RV.filter(x => !(x.k === k && x.id === id))].slice(0, 6);
  try {
    localStorage.setItem("ns-recent", JSON.stringify(RV));
  } catch (e) {}
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireSearch() {
  try {
    RV = JSON.parse(localStorage.getItem("ns-recent") || "[]");
  } catch (e) {}
}
