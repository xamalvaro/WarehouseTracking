// The overview: the floor plan's cards, Needs attention and the Space card.
import { isMeasured } from "../../layout.js";
import { spaceReport, shownSpace, countedPlan, MEASURE_WORDS } from "../../space.js";
import { ownBays, allLevels, levelSpans, levelRoom } from "../../racks.js";
import * as Editor from "../../editor.js";
import { COPY } from "../../copy.js";
import { flagWords, onFloor } from "../../model.js";
import { $, esc, plural, listWords } from "../base/dom.js";
import { ITEMS_L, RACKS, FACES, SHELVES, RK, faceName } from "../base/racks-drawn.js";
import { along, levelOf, itemName, typeName, problems, needsAttn, onFace, when } from "../base/items.js";
import { ITEMS, LOST, FLOOR_LOADS } from "../base/item-lists.js";
import { placeText } from "../base/places.js";
import { planSvg, gaugeSvg, floorGauge } from "./floor-plan.js";
import { filtering, matchF } from "../aisle/filters.js";
import { st } from "../base/state.js";
import { floorFill } from "./floor-view.js";
import { refresh3d } from "./view-3d.js";
import { renderLate } from "./late-card.js";
import { renderNeedsSpot } from "./needs-spot.js";
import { floorStorages, floorTitle, floorLoads, OTHER_NAME } from "../base/floor-places.js";
import { renderTrends } from "./trends.js";
import { renderChecklist } from "../setup/checklist-card.js";

const ATTN_FIRST = 8; // items the Needs attention card lists before Show all (QA 2)
export function drawPlan() {
  $("#planwrap").innerHTML = planSvg();
  Editor.afterDraw();
}
export function renderOverview() {
  st.dirty = false;
  drawPlan();
  // Racks only in the tiles; shelves have their rows on the fill card and their table on the Space card (BA:6c).
  const racked = ITEMS.filter(i => RACKS[i.rack]),
    all = racked.length,
    cap = Object.values(FACES).reduce((a, f) => a + levelRoom(RK(f.rack)), 0),
    used = racked.reduce((a, i) => a + along(i), 0),
    // Loads on the floor too (BA:4b): tap one for its pop-up. And items on a rack or shelf this app doesn't know (BA:6).
    // Those only stored too long go last, so they never push a problem to fix off the first 8.
    onlyLong = i => !i.flag && problems(i).every(w => /^Stored too long/.test(w)),
    bad = [...LOST, ...ITEMS, ...FLOOR_LOADS].filter(needsAttn).sort((a, b) => onlyLong(a) - onlyLong(b));
  // Built once, then only their words change: the need attention tile is a button someone may be on (standard 23).
  if (!$("#attnTile"))
    $("#tiles").innerHTML =
      `<div class="tile"><b></b><span>items on racks</span></div><div class="tile"><b></b><span></span></div><button class="tile" id="attnTile" type="button" aria-controls="attn"><b></b><span>need attention</span></button>`;
  const [t1, t2, t3] = $("#tiles").children;
  t1.firstChild.textContent = all;
  t2.firstChild.textContent = cap ? Math.round((used / cap) * 100) + "%" : "None";
  t2.lastChild.textContent = cap ? "rack space used" : "no racks yet";
  t3.firstChild.textContent = bad.length;
  t3.classList.toggle("warn", bad.length > 0);
  t3.setAttribute("aria-label", `${plural(bad.length, "item needs", "items need")} attention. Show them.`);
  $("#fill").innerHTML =
    Object.values(FACES)
      .map(f => {
        const all = onFace(f.id),
          p = all.reduce((a, i) => a + along(i), 0) / levelRoom(RK(f.rack));
        return `<button class="row" type="button" data-face="${esc(f.id)}" aria-label="Walk into ${esc(faceName(f.id))}, ${esc(RK(f.rack).name)}, ${Math.round(p * 100)}% full"><span class="chip">${esc(f.letter)}</span><span class="nm">${esc(faceName(f.id))}<small>${esc(RK(f.rack).name)} · ${plural(all.length, "item", "items")}${filtering() ? ` · <span class="mt">${all.filter(matchF).length} match</span>` : ""}</small></span>${gaugeSvg(f.id)}<span class="pc">${Math.round(p * 100)}%</span></button>`;
      })
      .join("") +
    // Then a row per shelf (BA:6c), by letter: how full its levels are; tap it for its shelf view.
    Object.values(SHELVES)
      .sort((a, b) => (a.letter < b.letter ? -1 : 1))
      .map(r => {
        const f = r.id + r.reach,
          all = onFace(f),
          p = all.reduce((a, i) => a + along(i), 0) / (r.len * r.levels.length);
        return `<button class="row" type="button" data-face="${esc(f)}" aria-label="Open ${esc(r.name)}, ${Math.round(p * 100)}% full"><span class="chip shelfchip">${esc(r.letter)}</span><span class="nm">${esc(r.name)}<small>Shelf · ${plural(all.length, "item", "items")}${r.levelsGuess ? ` · <span class="chk-this">levels: check this</span>` : ""}${filtering() ? ` · <span class="mt">${all.filter(matchF).length} match</span>` : ""}</small></span>${gaugeSvg(f)}<span class="pc">${Math.round(p * 100)}%</span></button>`;
      })
      .join("") +
    // Then a row per floor storage (BA:5): how much of its floor its loads take; tap it for its floor view.
    floorStorages()
      .map(f => {
        const F = floorFill(f.code),
          pc = F.p === null ? "–" : `${Math.round(F.p * 100)}%`;
        return `<button class="row" type="button" data-fv="${esc(f.code)}" aria-label="Open ${esc(floorTitle(f))}, ${F.p === null ? noSizeWords() : `${pc} full`}"><span class="chip storechip">F${esc(f.code)}</span><span class="nm">${esc(floorTitle(f))}<small>${F.words.replace(" used", "")}</small></span>${floorGauge(F.p)}<span class="pc">${pc}</span></button>`;
      })
      .join("");
  $("#recent").innerHTML = [...ITEMS, ...FLOOR_LOADS]
    .sort((a, b) => b.t - a.t)
    .slice(0, 6)
    .map(i => itemLi(i, false))
    .join("");
  renderTrends();
  // The first ATTN_FIRST, or every one after Show all (QA 2): the card lists the same items the tile counts, floor
  // loads and items on an unknown rack included (the Needs attention search filter only reaches items on racks).
  if (bad.length <= ATTN_FIRST) st.attnAll = false;
  $("#attn").innerHTML = bad.length
    ? bad
        .slice(0, st.attnAll ? bad.length : ATTN_FIRST)
        .map(i => itemLi(i, true))
        .join("")
    : `<li class="legend">Nothing needs attention.</li>`;
  const more = $("#attnMore");
  more.hidden = bad.length <= ATTN_FIRST;
  more.textContent = st.attnAll ? "Show fewer" : `Show all ${bad.length}`;
  more.setAttribute("aria-expanded", st.attnAll);
  renderNeedsSpot();
  renderLate();
  renderChecklist();
  renderSpace();
  refresh3d();
}
// The Space card (BA:1, BA:2): the building split into floor space, racks, shelves, tenant space and not usable (from
// the floor plan and the building's real size), then rack space: the shelf area on every level, used and free.
// Rack space needs only the racks' depths, not the building's size. Tapping a rack opens its levels (st.spaceOpen).
const rackInputs = () =>
  Object.values(RACKS).map(r => {
    const faces = Object.values(FACES).filter(f => f.rack === r.id);
    return {
      id: r.id,
      name: r.name,
      len: r.len,
      depth: r.depth,
      // Every level, each over the bays that have it (4A).
      levels: allLevels(r).map(l => ({
        id: l.id,
        name: l.name,
        ...(ownBays(r).length ? { len: levelSpans(r, l.id).reduce((t, sp) => t + sp.b - sp.a, 0) } : {}),
        used: faces.map(f => onFace(f.id, l.id).reduce((a, i) => a + along(i), 0)),
      })),
    };
  });
// Shelf space (BA:6c): each shelf on the floor plan, as a one-sided rack; `guess` while its levels are a guess.
const shelfInputs = () =>
  Object.values(SHELVES)
    .sort((a, b) => (a.letter < b.letter ? -1 : 1))
    .map(r => ({
      id: r.id,
      name: r.name,
      len: r.len,
      depth: r.depth,
      ...(r.levelsGuess ? { guess: true } : {}),
      levels: r.levels.map(l => ({
        id: l.id,
        name: l.name,
        used: [onFace(r.id + r.reach, l.id).reduce((a, i) => a + along(i), 0)],
      })),
    }));
// Everything on the Space card, as shown (rounded so every table adds up; the same in the Excel file and free floor).
// A new copy's sketch floor plan (SU:3b): no square feet of the building, tenant areas or floor space (countedPlan),
// and sketch: true. GK's copy keeps its sketch's "about" square feet (its built-in plan is measured; the live site's
// saved plan may still be a sketch until "Use GK's measured sizes" is saved).
export const NO_SKETCH_SQFT = !COPY.builtInPlan,
  counted = items => (NO_SKETCH_SQFT ? countedPlan(items) : items);
export const spaceNow = () => ({
  ...shownSpace(spaceReport(counted(ITEMS_L), rackInputs(), floorLoads(), shelfInputs())),
  sketch: NO_SKETCH_SQFT && !isMeasured(ITEMS_L),
});
// A floor storage with no size: on a new copy's sketch it never has one (SU:3b).
export const noSizeWords = () => (spaceNow().sketch ? "size shows on a measured map" : "size not known yet");
function renderSpace() {
  // The numbers are shownSpace's (src/space.js): rounded so every table adds up, and the same in the Excel file.
  const S = spaceNow();
  const num = n => Math.round(n).toLocaleString("en-US"),
    ft = n => n.toLocaleString("en-US", { maximumFractionDigits: 1 }),
    pc = f => {
      const p = f * 100;
      return p > 0 && p < 1 ? "under 1%" : Math.round(p) + "%";
    },
    head = (title, cols) =>
      `<thead><tr><th scope="col">${title}</th>${cols.map(c => `<th scope="col" class="num">${c}</th>`).join("")}</tr></thead>`,
    table = (title, t, cls) =>
      `<table class="sptbl ${cls}">${head(title, ["Sq ft", "Of building"])}<tbody>${
        t.rows.length
          ? t.rows
              .map(
                r =>
                  `<tr><td>${esc(r.name)}</td><td class="num">${num(r.sqft)}</td><td class="num">${pc(r.of)}</td></tr>`,
              )
              .join("")
          : `<tr><td colspan="3" class="legend">None on the floor plan.</td></tr>`
      }</tbody>${t.rows.length ? `<tfoot><tr><th scope="row">Total</th><td class="num">${num(t.total)}</td><td class="num">${pc(t.of)}</td></tr></tfoot>` : ""}</table>`;
  let h = "";
  // A sketch floor plan (SU:3b): only Rack space and Shelf space, then the words to measure it (at the end).
  if (!S.building && !S.sketch)
    h += `<p class="legend">Square feet of the building show here once its real length and width are entered. An admin enters them in Edit floor plan: select the warehouse walls.</p>`;
  else if (S.building)
    h +=
      `<p class="spsize">Building: ${ft(S.building.lengthFt)} × ${ft(S.building.widthFt)} ft · <b>${num(S.building.sqft)} sq ft</b></p>` +
      // Measured floor plan (BA:5a): what has no size yet, and sizes still to check; a sketch says it's about right
      // (GK's copy: a new copy's sketch shows none of this, SU:3b).
      (S.measured
        ? (S.notMeasured.length
            ? `<p class="spmissing warnbox">Not measured yet: ${esc(listWords(S.notMeasured))}. Floor space shows once everything has its size: an admin types it in Edit floor plan.</p>`
            : "") +
          (S.toCheck.length
            ? `<p class="legend spcheck">Sizes worked out from the drawing, not checked yet: ${esc(listWords(S.toCheck))}.</p>`
            : "")
        : `<p class="legend spsketch">Sketch floor plan: these square feet are about right, worked out from the drawing.</p>`) +
      `<table class="sptbl spsplit">${head("The building", ["Sq ft", "Of building"])}<tbody>${S.split
        .map(r =>
          r.sqft === null
            ? `<tr><td>${esc(r.name)}</td><td colspan="2" class="num legend">${r.name === "Floor space" && S.notMeasured.length ? "Needs every size" : "Needs every rack's depth"}</td></tr>`
            : `<tr><td>${esc(r.name)}</td><td class="num">${num(r.sqft)}</td><td class="num">${pc(r.of)}</td></tr>`,
        )
        .join("")}</tbody></table>` +
      `<p class="legend">Floor space is walkways, stage zones, floor storage and open floor. <b>Used: ${num(S.floorUsed.sqft)} sq ft</b> (${pc(S.floorUsed.of)} of the building), by loads in floor storage and on the floor – other.${
        S.over
          ? " The rest adds up to more than the building, so the drawing or a rack's size is off: check the floor plan's areas and shelves."
          : ""
      }</p>`;
  // Rack space: one row per rack, its levels (top first, as in the aisle view) under it when opened.
  const cells = n =>
    `<td class="num">${num(n.total)}</td><td class="num">${num(n.used)}</td><td class="num">${num(n.free)}</td><td class="num">${pc(n.usedOf)}</td>`;
  h += `<table class="sptbl sprack">${head("Rack space", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.racks
    .map(r => {
      if (r.missing) return `<tr><td>${esc(r.name)}</td><td colspan="4" class="num legend">Depth not entered</td></tr>`;
      const open = st.spaceOpen.has(r.id);
      return (
        `<tr class="sprow"><td><button type="button" class="sptog" data-sprack="${esc(r.id)}" aria-expanded="${open}"><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(r.name)}</button></td>${cells(r)}</tr>` +
        (open
          ? r.levels
              .slice()
              .reverse()
              .map(l => `<tr class="splvl"><td>${esc(l.name)}</td>${cells(l)}</tr>`)
              .join("")
          : "")
      );
    })
    .join(
      "",
    )}</tbody>${S.rackTotal ? `<tfoot><tr><th scope="row">Total</th>${cells(S.rackTotal)}</tr></tfoot>` : ""}</table>`;
  if (S.levels.length)
    h += `<p class="splv">${S.levels
      .slice()
      .reverse()
      .map(l => `${esc(l.name)}: <b>${pc(l.usedOf)} used</b>`)
      .join(" · ")}</p>`;
  h +=
    (S.missing.length
      ? `<p class="legend">No depth yet for ${esc(listWords(S.missing))}: an admin enters it with Edit rack (open an aisle) or in Edit floor plan (select the rack).</p>`
      : "") +
    howIs(
      "rack",
      "Rack space is the shelf area on every level. Used is the length items take along a level times the rack's depth.",
    );
  // Shelf space (BA:6c): as rack space, a row per shelf on the floor plan (tap it for its levels, top first); a shelf
  // whose levels are still a guess says "check this".
  if (S.shelves.length)
    h +=
      `<table class="sptbl spshelf">${head("Shelf space", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.shelves
        .map(r => {
          if (r.missing)
            return `<tr><td>${esc(r.name)}</td><td colspan="4" class="num legend">Depth not entered</td></tr>`;
          const open = st.spaceOpen.has(r.id);
          return (
            `<tr class="sprow"><td><button type="button" class="sptog" data-sprack="${esc(r.id)}" aria-expanded="${open}"><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(r.name)}</button>${r.guess ? `<small class="chk-this sp-chk">check this</small>` : ""}</td>${cells(r)}</tr>` +
            (open
              ? r.levels
                  .slice()
                  .reverse()
                  .map(l => `<tr class="splvl"><td>${esc(l.name)}</td>${cells(l)}</tr>`)
                  .join("")
              : "")
          );
        })
        .join(
          "",
        )}</tbody>${S.shelfTotal ? `<tfoot><tr><th scope="row">Total</th>${cells(S.shelfTotal)}</tr></tfoot>` : ""}</table>` +
      (S.shelves.some(r => r.guess || r.missing)
        ? `<p class="legend">${
            S.shelves.some(r => r.guess)
              ? "Check this: a shelf's levels are a guess until an admin checks them (Edit shelf), so its space is too."
              : ""
          }${
            S.shelves.some(r => r.missing)
              ? ` No depth yet for ${esc(listWords(S.shelves.filter(r => r.missing).map(r => r.name)))}: an admin enters it with Edit shelf (in Edit floor plan, select the shelf).`
              : ""
          }</p>`
        : "") +
      howIs(
        "shelf",
        "Shelf space is the shelf area on every level of a shelf: its length × depth × levels. Used is the length items take along a level times the shelf's depth.",
      );
  // Floor storage (BA:4b): a row per floor storage; its square feet need the building's size, used doesn't.
  // On the floor – other (BA:4c) last, used only: it has no size of its own.
  if ((S.storage.length || S.other) && !S.sketch)
    h +=
      `<table class="sptbl spfloor">${head("Floor storage", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.storage
        .map(
          f =>
            `<tr><td>${esc(`Floor ${f.code}`)}${f.name && f.name !== "Floor storage" ? `<small> · ${esc(f.name)}</small>` : ""}</td>${
              f.sqft === null
                ? `<td class="num legend">Not known</td><td class="num">${num(f.used)}</td><td class="num legend">–</td><td class="num legend">–</td>`
                : `<td class="num">${num(f.sqft)}</td><td class="num">${num(f.used)}</td><td class="num">${num(f.free)}</td><td class="num">${pc(f.usedOf)}</td>`
            }</tr>`,
        )
        .join(
          "",
        )}${S.other ? `<tr><td>${OTHER_NAME}<small> · ${plural(S.other.loads, "load", "loads")}</small></td><td class="num legend">–</td><td class="num">${num(S.other.used)}</td><td class="num legend">–</td><td class="num legend">–</td></tr>` : ""}</tbody></table>` +
      (S.storage.some(f => f.sqft !== null && f.free < 0) || !S.building
        ? `<p class="legend">${S.storage.some(f => f.sqft !== null && f.free < 0) ? "Free below 0: the loads take more than its drawn size, so it's drawn too small or overfull. " : ""}${S.building ? "" : "Its square feet show once the building's real length and width are entered."}</p>`
        : "") +
      howIs("floor", "Used is the length × width of every load in it; a load stacked on another takes none.");
  if (S.building)
    h +=
      table("Tenant space", S.tenant, "sptenant") +
      table("Not usable", S.notUsable, "spnotuse") +
      howIs(
        "building",
        S.measured
          ? "From the real sizes typed in Edit floor plan: every area and shelf counts its whole size. Not usable: every zone (outlined) on the floor plan. Racks: their real length and depth."
          : "Worked out from the floor plan drawing, so only as close as the drawing is. Where areas overlap, the space is counted once. Not usable: every zone (outlined) on the floor plan. Racks: their real length and depth; shelves: their size on the drawing.",
      );
  if (S.sketch) h += `<p class="legend spsketch">${MEASURE_WORDS}</p>`;
  $("#space").innerHTML = h;
  // Each table with the notes under it, kept together when the card lays its tables side by side (desktop).
  const sp = $("#space");
  let grp = null;
  [...sp.children].forEach(el => {
    if (el.classList.contains("spsize")) return;
    if (el.tagName === "TABLE" || !grp) {
      grp = document.createElement("div");
      grp.className = "spgrp";
      sp.insertBefore(grp, el);
    }
    grp.appendChild(el);
  });
}
// How each table is worked out (UI review R2): folded under "How is this worked out?", each kept open or closed as it
// was when the card redraws (st.spaceHow, by table).
function howIs(key, words) {
  return `<details class="howis" data-how="${key}"${st.spaceHow.has(key) ? " open" : ""}><summary>How is this worked out?</summary><p class="legend">${words}</p></details>`;
}
function itemLi(i, why) {
  const lv = onFloor(i) ? null : levelOf(i),
    p = problems(i),
    where = placeText(i);
  return `<li><button type="button" data-item="${esc(i.id)}"><b>${why ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${why ? esc([p[0], i.flag && flagWords(i)].filter(Boolean).join(". ")) : `${esc(where)} · ${esc(i.by)}, ${when(i.t)}`}</small></button></li>`;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireOverview() {
  $("#space").addEventListener(
    "toggle",
    e => {
      const d = e.target.closest?.("[data-how]");
      if (d) d.open ? st.spaceHow.add(d.dataset.how) : st.spaceHow.delete(d.dataset.how);
    },
    true,
  );
  $("#space").addEventListener("click", e => {
    const b = e.target.closest("[data-sprack]");
    if (!b) return;
    const id = b.dataset.sprack;
    st.spaceOpen.has(id) ? st.spaceOpen.delete(id) : st.spaceOpen.add(id);
    renderSpace();
    $(`#space [data-sprack="${CSS.escape(id)}"]`)?.focus();
  });
}
