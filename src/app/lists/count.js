// Counting an aisle, a shelf or a floor storage.
import { viewBox } from "../../layout.js";
import { allLevels } from "../../racks.js";
import { onFloor, onOther, OTHER, cleanNote } from "../../model.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { ITEMS_L, FACES, SHELVES, RK, FC, isShelf, firstFace, faceName, faceOfItem } from "../base/racks-drawn.js";
import { levelOf, lvWords, itemName, typeName, onFace, cap1, when } from "../base/items.js";
import { placeText, secOf, secWord, whereText } from "../base/places.js";
import { T } from "../map/floor-plan.js";
import { lvIdx } from "../aisle/filters.js";
import { st, LOG, SC } from "../base/state.js";
import { openFace, goneWord } from "../aisle/open-views.js";
import { findAny } from "../base/item-lists.js";
import { persist } from "../data/saving.js";
import { changed } from "../data/redraw.js";
import { floorStorages, floorOf, floorTitle, loadsOn, OTHER_NAME, putWhere, pinnedOf } from "../base/floor-places.js";
import { noteOpen, noteForm, putOnFloor } from "../items/floor-loads.js";
import { openScan } from "../scan/scan-sheet.js";
import { labShelves } from "../scan/print-labels.js";
import { startMove } from "../aisle/drag-item.js";
import { openDlg, closeDlg } from "../base/dialogs.js";

export let CT = null,
  COUNTS = {};
export const setCT = v => (CT = v);
export const setCounts = v => (COUNTS = v);
// What can be counted (BA:4c): an aisle side ("R2w"), a floor storage ("F-A") or On the floor – other ("F-OTHER").
// The same key names its last count in meta/counts.
const num = n => (Number(n) || 0).toLocaleString("en-US");
const ctFloor = k => (/^F-([A-Z]|OTHER)$/.test(k) ? k.slice(2) : null);
const placeName = k => {
  const c = ctFloor(k);
  if (!c) return faceName(k);
  if (c === OTHER) return OTHER_NAME;
  const f = floorOf(c);
  return f ? floorTitle(f) : `Floor ${c}`;
};
// "on Aisle B", "on Floor A", "on the floor – other": after a verb.
const placeOn = k => (ctFloor(k) === OTHER ? "on the floor – other" : `on ${placeName(k)}`);
const countPlaces = () => [
  ...Object.values(FACES).map(f => ({ k: f.id, name: `${faceName(f.id)} · ${RK(f.rack).name}` })),
  // Shelves (BA:6b), after the aisle sides: counted like an aisle side.
  ...labShelves().map(f => ({ k: f.id, name: `${RK(f.rack).name} · ${f.letter}` })),
  ...floorStorages().map(f => ({ k: `F-${f.code}`, name: floorTitle(f) })),
  { k: `F-${OTHER}`, name: OTHER_NAME },
];
// A shelf being counted, turned around on another phone (BA:6b review): the count follows it to its new side (its
// items moved with it: a side changes only while the shelf is empty). Taken off the floor plan: the count stops.
export function countFollowsShelf() {
  if (!CT || ctFloor(CT.face) || FC(CT.face)) return;
  const id = CT.face.slice(0, -1);
  if (SHELVES[id]) CT.face = id + SHELVES[id].reach;
  else {
    CT = null;
    if (SC.task === "count") SC.task = null;
    toast(`The ${goneWord(id)} being counted was taken off the floor plan, so the count was stopped.`);
  }
  persist();
}
// Where a count's last result is kept in meta/counts: the rack side (R2w), F-A, F-OTHER, or a shelf's letter (BA:6b:
// a shelf's side may change, its letter never does).
const ctKey = k => (isShelf(k) ? FC(k).letter : k);
// Is this item where the count is? (Rack side and level, or the floor storage.)
const inCount = (it, k, lv) => {
  const c = ctFloor(k);
  if (c) return onFloor(it) && it.floor === c;
  return !!it.rack && faceOfItem(it) === k && (lv === "all" || it.level === lv);
};
// Walking order for a count: section by section from the back wall, top level first (the way the labels are stuck up).
// On the floor: by name; On the floor – other: by note first (where they are), then name.
function countList(f, lv) {
  const c = ctFloor(f);
  if (c)
    return loadsOn(c)
      .sort(
        (a, b) =>
          (c === OTHER ? cleanNote(a.floorNote).localeCompare(cleanNote(b.floorNote)) : 0) ||
          itemName(a).localeCompare(itemName(b)),
      )
      .map(i => i.id);
  return onFace(f)
    .filter(i => lv === "all" || i.level === lv)
    .sort((a, b) => secOf(a) - secOf(b) || lvIdx(b) - lvIdx(a) || a.at - b.at)
    .map(i => i.id);
}
function startCount(f, lv) {
  CT = { face: f, lv, ids: countList(f, lv), seen: [], miss: [], extra: [], t0: Date.now(), done: false };
  persist();
  renderCount();
}
export const ctName = () =>
  `${placeName(CT.face)}${CT.lv === "all" || ctFloor(CT.face) ? "" : `, ${lvWords(allLevels(RK(FC(CT.face).rack)).find(l => l.id === CT.lv))}`}`;
export function ctStats() {
  const n = CT.ids.length,
    seen = CT.seen.length,
    miss = CT.miss.length;
  return { n, seen, miss, left: n - seen - miss, extra: CT.extra.length };
}
export function openCount() {
  openDlg("count");
  renderCount();
}
function fillCtLv() {
  const f = $("#ctForm [name=f]").value;
  // Floor storage has no levels: the Levels box goes.
  $("#ctForm [name=lv]").closest("label").hidden = !!ctFloor(f);
  if (ctFloor(f)) return ($("#ctForm [name=lv]").innerHTML = `<option value="all">All</option>`);
  const r = RK(FC(f).rack);
  $("#ctForm [name=lv]").innerHTML =
    `<option value="all">All levels</option>` +
    allLevels(r)
      .slice()
      .reverse()
      .map(l => `<option value="${esc(l.id)}">${esc(cap1(lvWords(l)))}</option>`)
      .join("");
}
export function renderCount() {
  const el = $("#countBody");
  countFollowsShelf();
  if (!CT) {
    const cur = st.view === "av" ? st.face : st.view === "fv" ? `F-${st.floor}` : firstFace();
    el.innerHTML = `<p style="margin-top:0">Walk one aisle side, shelf or floor storage and check that everything the map lists is really there. Scan each label, or tap <b>Here</b> or <b>Missing</b> on the list.</p>
  <form class="form" id="ctForm" novalidate><div class="g3" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))"><label>Where<select name="f">${countPlaces()
    .map(p => `<option value="${esc(p.k)}"${p.k === cur ? " selected" : ""}>${esc(p.name)}</option>`)
    .join(
      "",
    )}</select></label><label>Levels<select name="lv"></select></label></div><div class="btns"><button class="btn go" type="submit">Start count</button></div></form>
  <h4 class="hh">Last counts</h4><ul class="hist cthist">${countPlaces()
    // Oldest first (UX 7): never counted, then the longest ago, so the next one to walk is at the top.
    .map(p => ({ ...p, c: COUNTS[ctKey(p.k)] }))
    .sort((a, b) => (a.c?.t || 0) - (b.c?.t || 0))
    .map(({ k, name, c }) => {
      return `<li><span>${esc(ctFloor(k) ? name : faceName(k))}<small>${c ? `${when(c.t)} · ${num(c.found)} of ${num(c.total)} found${c.missing ? ` · ${num(c.missing)} missing` : ""}${c.extra ? ` · ${num(c.extra)} out of place` : ""}` : "Not counted yet"}</small></span><button class="btn" type="button" data-ctstart="${esc(k)}" aria-label="Count ${esc(name)}">Count</button></li>`;
    })
    .join("")}</ul>`;
    fillCtLv();
    return;
  }
  // Out-of-place items that were moved onto this side (or floor storage) are now counted as here.
  CT.extra = CT.extra.filter(id => {
    const it = findAny(id);
    if (it && !it.shippedAt && inCount(it, CT.face, CT.lv)) {
      if (!CT.ids.includes(id)) CT.ids.push(id);
      if (!CT.seen.includes(id)) CT.seen.push(id);
      return false;
    }
    return true;
  });
  const S = ctStats(),
    bar = `<div class="ctbar"><b>${esc(ctName())}</b><span>${S.seen + S.miss} of ${S.n} checked · ${S.seen} here${S.miss ? ` · ${S.miss} missing` : ""}${S.extra ? ` · ${S.extra} out of place` : ""}</span><div class="prog" role="progressbar" aria-label="Checked" aria-valuemin="0" aria-valuemax="${S.n}" aria-valuenow="${S.seen + S.miss}"><i style="width:${(((S.seen + S.miss) / Math.max(1, S.n)) * 100).toFixed(1)}%"></i></div></div>`;
  if (CT.done) {
    const left = S.left;
    el.innerHTML =
      bar +
      `<div class="scard info"><b class="big">Count of ${esc(ctName())}</b><p>${S.seen} of ${S.n} found.${S.miss ? ` ${S.miss} marked missing.` : ""}${left ? ` ${left} not checked.` : ""}${S.extra ? ` ${S.extra} out of place.` : ""}${!S.miss && !left && !S.extra ? " Everything is where the map says." : ""}</p></div>
  <div style="display:grid;gap:4px;margin:8px 0">${S.miss ? `<label class="chk"><input type="checkbox" id="ctFlagMiss" checked> Flag the ${plural(S.miss, "missing item", "missing items")} as Needs attention</label>` : ""}${left ? `<label class="chk"><input type="checkbox" id="ctFlagLeft"> Also flag the ${plural(left, "item", "items")} not checked</label>` : ""}${S.extra ? `<label class="chk"><input type="checkbox" id="ctFlagX" checked> Flag the ${plural(S.extra, "out-of-place item", "out-of-place items")}</label>` : ""}</div>
  <div class="btns"><button class="btn go" type="button" data-ct="save">Save count</button><button class="btn" type="button" data-ct="back">Back to the list</button></div>`;
    return;
  }
  // A rack side's bay heading, with All here (UX 7): every item in the bay not yet checked is marked here, so a full
  // bay is one tap and only the exceptions need Missing.
  const ctHead = sc => {
    const ids = CT.ids.filter(id => {
        const it = findAny(id);
        return it && secOf(it) === sc;
      }),
      open = ids.some(id => !CT.seen.includes(id) && !CT.miss.includes(id)),
      nm = `${cap1(secWord(RK(FC(CT.face).rack)))} ${sc}`;
    return `<li class="cthead"><span>${nm}</span><button class="btn${open ? " go" : ""}" type="button" data-ct="allhere" data-sec="${sc}" aria-label="All here in ${nm}"${open ? "" : " disabled"}>All here</button></li>`;
  };
  let sec = 0,
    h =
      bar +
      `<div class="btns"><button class="btn go" type="button" data-ct="scan">Scan labels</button><button class="btn" type="button" data-ct="finish">Finish count</button><button class="btn" type="button" data-ct="cancel">Stop without saving</button></div>`;
  if (CT.extra.length)
    h += `<h4 class="hh">Out of place: found here, but the map says somewhere else</h4><ul class="ctlist">${CT.extra
      .map(id => {
        const it = findAny(id);
        return CT.noteFor === id
          ? `<li class="miss ctnote"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>Map says: ${esc(placeText(it))}</small></span>${noteForm("count", "Move it here")}</li>`
          : `<li class="miss"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>Map says: ${esc(placeText(it))}</small></span><button class="btn" type="button" data-ct="fix" data-id="${esc(id)}">Move it here on the map</button></li>`;
      })
      .join("")}</ul>`;
  h +=
    `<ul class="ctlist">` +
    CT.ids
      .map(id => {
        const it = findAny(id);
        if (!it) return "";
        // A rack side is listed by section; On the floor – other by note (where they are); floor storage as one list.
        const fl = ctFloor(CT.face),
          sc = fl ? (fl === OTHER ? cleanNote(it.floorNote) : 0) : secOf(it),
          head =
            sc !== sec
              ? ((sec = sc), fl ? (fl === OTHER ? `<li class="cthead">${esc(sc || "No note")}</li>` : "") : ctHead(sc))
              : "",
          stt = CT.seen.includes(id) ? "here" : CT.miss.includes(id) ? "miss" : "",
          sub = fl
            ? `${onFloor(it) && it.floor === fl ? (it.stacked ? "Stacked · " : "") : `Now ${esc(placeText(it))} · `}label ${esc(it.code.slice(2))}`
            : `${esc(cap1(lvWords(levelOf(it))))} · label ${esc(it.code.slice(2))}`;
        return (
          head +
          `<li class="${stt}"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${sub}</small></span><button class="btn ctb" type="button" data-ct="here" data-id="${esc(id)}" aria-pressed="${stt === "here"}">Here</button><button class="btn ctb" type="button" data-ct="miss" data-id="${esc(id)}" aria-pressed="${stt === "miss"}">Missing</button></li>`
        );
      })
      .join("") +
    `</ul>`;
  // On the floor – other (FP:2): the pinned loads on a small plan beside the list, to walk to.
  if (ctFloor(CT.face) === OTHER) h += pinMapSvg(CT.ids);
  el.innerHTML = h;
}
// A small floor plan with the walls, areas, floor storage, racks and shelves, and a numbered marker at each of these
// loads' pins (numbered as on the list below it). "" when none of them is pinned.
function pinMapSvg(ids) {
  const its = ids.map(findAny).filter(pinnedOf);
  if (!its.length) return "";
  const vb = viewBox(ITEMS_L),
    r = Math.max(vb.w, vb.h) / 60,
    shape = o =>
      `<rect class="${{ building: "p-floor", area: o.fill ? "p-lease" : "p-zone", floor: "p-store", rack: "p-rack", shelf: "p-shelf", stage: "p-stage" }[o.kind]}" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}"/>`;
  const shapes = ITEMS_L.filter(o => ["building", "area", "floor", "rack", "shelf", "stage"].includes(o.kind))
    .map(shape)
    .join("");
  const marks = its
    .map(
      (it, n) =>
        `<g><circle class="p-pin" cx="${it.pin.x}" cy="${it.pin.y}" r="${r.toFixed(2)}" style="stroke-width:${(r / 4).toFixed(2)}px"/>${T(it.pin.x, it.pin.y + r * 0.4, n + 1, "p-pinno", ` style="font-size:${(r * (n > 98 ? 0.75 : n > 8 ? 1 : 1.2)).toFixed(2)}px"`)}<title>${n + 1}: ${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</title></g>`,
    )
    .join("");
  return `<h4 class="hh">Pinned on the floor plan</h4><div class="ctpins"><svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="${plural(its.length, "pinned load", "pinned loads")} on the floor plan">${shapes}${marks}</svg></div><ol class="ctpinlist">${its.map(it => `<li>${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</li>`).join("")}</ol>`;
}
function saveCount() {
  const S = ctStats(),
    fm = $("#ctFlagMiss")?.checked,
    fl = $("#ctFlagLeft")?.checked,
    fx = $("#ctFlagX")?.checked,
    flags = [],
    day = new Date().toLocaleDateString([], { month: "short", day: "numeric" });
  const flag = (id, note) => {
    const it = findAny(id);
    if (!it) return;
    flags.push({ id, flag: it.flag, note: it.note });
    it.flag = true;
    it.note = note;
  };
  const left = CT.ids.filter(id => !CT.seen.includes(id) && !CT.miss.includes(id));
  if (fm) CT.miss.forEach(id => flag(id, `Not found in the count on ${day}`));
  if (fl) left.forEach(id => flag(id, `Not checked in the count on ${day}`));
  if (fx)
    CT.extra.forEach(id => {
      const it = findAny(id);
      flag(id, `Found ${placeOn(CT.face)} in the count on ${day}; the map said ${whereText(it)}`);
    });
  // A count of On the floor – other (FP:1): every load found here was seen now (Still here? starts again).
  const seen = [];
  if (ctFloor(CT.face) === OTHER)
    CT.seen.forEach(id => {
      const it = findAny(id);
      if (!it || !onOther(it) || it.shippedAt) return;
      seen.push({ id, seenAt: it.seenAt });
      it.seenAt = Date.now();
    });
  const key = ctKey(CT.face),
    prev = COUNTS[key];
  COUNTS[key] = { t: Date.now(), found: S.seen, total: S.n, missing: S.miss, extra: S.extra };
  LOG.push({ kind: "count", moves: [], flags, seen, face: CT.face, key, prev, ct: CT, t: Date.now() });
  const nm = ctName();
  CT = null;
  changed();
  renderCount();
  toast(
    `Count saved for ${nm}. ${flags.length ? `${plural(flags.length, "item", "items")} flagged.` : "Nothing needed flagging."}`,
    { undo: true },
  );
}
// Move it here on the map, for a count on the floor: puts an out-of-place load in this floor storage (or on the floor –
// other, with its note). It then counts as here.
export function ctFix(id, note) {
  const code = ctFloor(CT.face);
  CT.noteFor = null;
  if (!findAny(id) || !code) return renderCount();
  putOnFloor([id], code, "count", note);
  changed(); // redraws the count: the load is here now, so it's counted
  toast(`Moved ${itemName(findAny(id))} ${putWhere(code, note)}.`, { undo: true });
  $("#countBody button")?.focus({ preventScroll: true });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireCount() {
  $("#count").addEventListener("change", e => {
    if (e.target.name === "f") fillCtLv();
  });
  $("#count").addEventListener("submit", e => {
    if (e.target.id !== "ctForm") return;
    e.preventDefault();
    startCount(e.target.f.value, e.target.lv.value);
    $("#countBody button")?.focus();
  });
  $("#count").addEventListener("click", e => {
    // Count on a Last counts row (UX 7): starts that place's count, every level.
    const st0 = e.target.closest("[data-ctstart]");
    if (st0 && !CT) {
      startCount(st0.dataset.ctstart, "all");
      $("#countBody button")?.focus();
      return;
    }
    const b = e.target.closest("[data-ct]");
    if (!b || !CT) return;
    const a = b.dataset.ct,
      id = b.dataset.id;
    if (a === "here") {
      CT.miss = CT.miss.filter(x => x !== id);
      CT.seen = CT.seen.includes(id) ? CT.seen.filter(x => x !== id) : [...CT.seen, id];
    }
    if (a === "allhere") {
      const sc = +b.dataset.sec;
      CT.ids.forEach(x => {
        const it = findAny(x);
        if (it && secOf(it) === sc && !CT.seen.includes(x) && !CT.miss.includes(x)) CT.seen.push(x);
      });
    }
    if (a === "miss") {
      CT.seen = CT.seen.filter(x => x !== id);
      CT.miss = CT.miss.includes(id) ? CT.miss.filter(x => x !== id) : [...CT.miss, id];
    }
    if (a === "scan") {
      closeDlg("count");
      SC.task = "count";
      openScan({ camera: true });
      return;
    }
    if (a === "finish") CT.done = true;
    if (a === "back") CT.done = false;
    if (a === "cancel") {
      if (!confirm("Stop this count? What you checked so far is not saved.")) return;
      CT = null;
    }
    if (a === "save") {
      saveCount();
      return;
    }
    if (a === "fix" && ctFloor(CT.face)) {
      // On the floor: put it in this floor storage straight away (it's really here); On the floor – other asks where.
      if (ctFloor(CT.face) !== OTHER) return ctFix(id);
      CT.noteFor = id;
      noteOpen("count");
      renderCount();
      return $('#countBody [name="floorNote"]')?.focus({ preventScroll: true });
    }
    if (a === "fix") {
      const f = CT.face;
      closeDlg("count");
      (async () => {
        if (!(st.view === "av" && st.face === f)) await openFace(f);
        startMove(id);
      })();
      return;
    }
    persist();
    renderCount();
    // After All here its button is spent: the cursor goes on to the next bay's.
    const sel =
      a === "allhere"
        ? '[data-ct="allhere"]:not(:disabled)'
        : `[data-ct="${a}"]${id ? `[data-id="${CSS.escape(id)}"]` : ""}`;
    ($(`#countBody ${sel}`) || $("#countBody button"))?.focus({
      preventScroll: true,
    });
  });
  $("#countOv").addEventListener("click", openCount);
  $("#countAv").addEventListener("click", openCount);
}
