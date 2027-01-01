// Print labels.
import qrcode from "qrcode-generator";
import { LAYOUT } from "../../floorplan.js";
import { levelsIn } from "../../racks.js";
import * as Sync from "../../sync.js";
import { codeFor, OTHER } from "../../model.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { FACES, SHELF_FACES, RK, FC, firstFace, faceName } from "../base/racks-drawn.js";
import { itemName, typeName, onFace } from "../base/items.js";
import { secCount, locCode } from "../base/places.js";
import { findAny } from "../base/item-lists.js";
import { rackPrinted } from "../data/from-server.js";
import { handleCode } from "./scan.js";
import { floorStorages } from "../base/floor-places.js";
import { lastImport } from "../settings/import-items.js";
import { showLabels } from "../settings/settings.js";
import { checklistPrinted } from "../setup/checklist-card.js";

const AVERY = {
  5163: { id: "5163", w: 4, h: 2, cols: 2, rows: 5, top: 0.5, left: 0.15625, dx: 4.1875, dy: 2 },
  5160: { id: "5160", w: 2.625, h: 1, cols: 3, rows: 10, top: 0.5, left: 0.1875, dx: 2.75, dy: 1 },
};
let BLANK_AT = null;
export const LB = {
  what: "rack",
  face: FACES.R2w ? "R2w" : firstFace(), // GK's labels start at aisle B
  shelf: null, // the shelf's id (S1) for Shelf labels (BA:6b): its side may change, its id doesn't
  count: 10,
  tpl: "5163",
  start: 1,
  page: 0,
  one: null,
};
const hosted = () => /^https?:$/.test(location.protocol) && location.hostname !== "";
const qrText = code => (hosted() ? `${location.origin}${location.pathname}#s=${code}` : code);
const QRC = new Map();
export function qrSvg(text) {
  if (QRC.has(text)) return QRC.get(text);
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount(),
    m = 3;
  let d = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!q.isDark(r, c)) {
        c++;
        continue;
      }
      let e = c;
      while (e < n && q.isDark(r, e)) e++;
      d += `M${c + m} ${r + m}h${e - c}v1h-${e - c}z`;
      c = e;
    }
  }
  const svg = `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" aria-hidden="true"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  QRC.set(text, svg);
  return svg;
}
// lv: the levels of the bay the label is for (4A).
const lvBars = (lv, no) =>
  `<span class="lvbars" aria-hidden="true">${lv.map((_, i) => `<i class="${lv.length - i === no ? "on" : ""}"></i>`).join("")}</span>`;
function rackLabels(faceId) {
  const F = FC(faceId);
  if (!F) return []; // no racks yet (a new copy, SU:3a)
  const r = RK(F.rack),
    n = secCount(r),
    out = [];
  // One per bay and level, of that bay's levels (4A: a bay may have its own).
  for (let s = 1; s <= n; s++)
    for (let lv = levelsIn(r, s), li = lv.length; li >= 1; li--)
      out.push({
        code: locCode(F.id, li, s),
        k: `Aisle ${F.letter} · ${r.name}`,
        big: lv[li - 1].name,
        bars: lvBars(lv, li),
        sub: `Bay ${s} of ${n}`,
        sm: locCode(F.id, li, s),
      });
  return out;
}
// Shelf labels (BA:6b): one per unit and level, same shape as rack labels (L-J2-01), "Shelf 1 · Level 2 · Unit 1".
function shelfLabels(F) {
  if (!F) return [];
  const r = RK(F.rack),
    n = secCount(r),
    out = [];
  for (let s = 1; s <= n; s++)
    for (let li = r.levels.length; li >= 1; li--)
      out.push({
        code: locCode(F.id, li, s),
        k: `${r.name} · ${F.letter}`,
        big: r.levels[li - 1].name,
        bars: lvBars(r.levels, li),
        sub: `Unit ${s} of ${n}`,
        sm: locCode(F.id, li, s),
      });
  return out;
}
// Docks from the saved floor plan: one added in the editor gets a label once it is saved.
const dockLabels = () =>
  LAYOUT.filter(o => o.kind === "dock").map((d, k) => ({
    code: `D-${k + 1}`,
    k: "Dock",
    big: `Dock ${k + 1}`,
    sub: "Scan an item, then this, to ship it",
    sm: `D-${k + 1}`,
  }));
// One label per floor storage on the floor plan (BA:4b): F-A for Floor A. Then F-OTHER (BA:4c), for anywhere
// else on the floor: kept where people scan (by the docks).
const floorLabels = () => [
  ...floorStorages().map(f => ({
    code: `F-${f.code}`,
    k: "Floor storage",
    big: `Floor ${f.code}`,
    sub: "Scan an item, then this, to put it here",
    sm: `F-${f.code}`,
  })),
  {
    code: `F-${OTHER}`,
    k: "On the floor",
    big: "Other",
    sub: "Scan an item, then this, then say where it is",
    sm: `F-${OTHER}`,
  },
];
function labelList() {
  if (LB.one) {
    const it = findAny(LB.one);
    return it ? [itemLab(it)] : [];
  }
  if (LB.what === "rack") return rackLabels(LB.face);
  if (LB.what === "shelf") return shelfLabels(labShelfFace());
  if (LB.what === "dock") return dockLabels();
  if (LB.what === "floor") return floorLabels();
  if (LB.what === "all")
    return [
      ...Object.values(FACES).flatMap(f => rackLabels(f.id)),
      ...labShelves().flatMap(shelfLabels),
      ...dockLabels(),
      ...floorLabels(),
    ];
  if (LB.what === "blank") {
    const b0 = BLANK_AT ?? Sync.blankNext();
    return Array.from({ length: Math.max(1, Math.min(300, LB.count | 0)) }, (_, k) => {
      const c = codeFor(b0 + k);
      return { code: c, k: "Warehouse map", big: c.slice(2), sub: "Scan to set up", sm: "Blank item label" };
    });
  }
  if (LB.what === "import") return lastImport().map(itemLab);
  return onFace(LB.face)
    .slice()
    .sort((a, b) => a.at - b.at)
    .map(itemLab);
}
const itemLab = it => ({
  code: it.code,
  k: it.customer || "Warehouse map",
  big: it.job.replace("Job ", ""),
  sub: typeName(it),
  sm: `Label ${it.code.slice(2)} · ${it.l}×${it.w}×${it.h} in`,
});
function pages() {
  const T = AVERY[LB.tpl],
    per = T.cols * T.rows,
    start = Math.max(1, Math.min(per, LB.start | 0)),
    slots = [...Array(start - 1).fill(null), ...labelList()],
    out = [];
  for (let i = 0; i < slots.length; i += per) out.push(slots.slice(i, i + per));
  return out;
}
function pageHtml(pg, T, live) {
  return `<div class="pg">${pg
    .map((lab, k) => {
      if (!lab) return "";
      const c = k % T.cols,
        r = Math.floor(k / T.cols);
      return `<div class="lab t${esc(T.id)}" ${live ? `role="button" tabindex="0" aria-label="Use the ${esc(lab.big)} label as a scan" ` : ""}data-code="${esc(lab.code)}" style="left:${T.left + c * T.dx}in;top:${T.top + r * T.dy}in;width:${T.w}in;height:${T.h}in"><div class="qr">${qrSvg(qrText(lab.code))}</div><div class="tx"><span class="k">${esc(lab.k)}</span><span class="big">${lab.bars || ""}${esc(lab.big)}</span><span class="sub">${esc(lab.sub)}</span><span class="sm">${esc(lab.sm)}</span></div></div>`;
    })
    .join("")}</div>`;
}
// The shelves that can have labels, by letter, and the one chosen (the first when it was deleted meanwhile).
export const labShelves = () => Object.values(SHELF_FACES).sort((a, b) => a.letter.localeCompare(b.letter));
// A shelf chosen and then taken off the plan on another phone stays chosen, with no sheet (BA:6b review: switching to
// another shelf by itself would print the wrong labels).
export const labShelfFace = () =>
  LB.shelf ? labShelves().find(f => f.rack === LB.shelf) || null : labShelves()[0] || null;
// The label sheet is drawn only once the Labels section is near the screen, so opening the page stays quick.
let labSeen = false;
export const setLabSeen = v => (labSeen = v);
export function renderLabels() {
  if (!labSeen) return;
  // Racks are added and deleted on screen (SU:3a): the aisle list is filled again when it changed. An aisle chosen
  // and then taken off the plan on another phone stays chosen, with no sheet, as a shelf does (switching to another
  // aisle by itself would print, and mark printed, the wrong rack's labels).
  if (!LB.face) LB.face = firstFace();
  const sel = $("#labFace"),
    gone = LB.face && !FACES[LB.face],
    faceOpts =
      (gone
        ? `<option value="" disabled>Choose an aisle: that one's rack is no longer on the floor plan</option>`
        : "") +
      Object.values(FACES)
        .map(f => `<option value="${esc(f.id)}">${esc(faceName(f.id))} · ${esc(RK(f.rack).name)}</option>`)
        .join("");
  if (sel.dataset.opts !== faceOpts) {
    sel.innerHTML = faceOpts;
    sel.dataset.opts = faceOpts;
  }
  sel.value = gone ? "" : LB.face || "";
  $("#labFaceL").hidden = !(LB.what === "rack" || LB.what === "items") || !!LB.one;
  // Shelves come and go (Edit floor plan, on any phone): the list is filled again only when it changed.
  const ss = $("#labShelf"),
    opts = labShelves()
      .map(f => `<option value="${esc(f.rack)}">${esc(RK(f.rack).name)} · ${esc(f.letter)}</option>`)
      .join("");
  if (ss.dataset.opts !== opts) {
    ss.innerHTML = opts;
    ss.dataset.opts = opts;
  }
  ss.value = labShelfFace() ? labShelfFace().rack : "";
  $("#labShelfL").hidden = LB.what !== "shelf" || !!LB.one;
  $("#labCountL").hidden = LB.what !== "blank" || !!LB.one;
  const T = AVERY[LB.tpl],
    list = labelList(),
    pg = pages();
  LB.page = Math.min(LB.page, Math.max(0, pg.length - 1));
  $("#labStart").max = T.cols * T.rows;
  $("#labSum").textContent = LB.one
    ? `One label for ${findAny(LB.one) ? itemName(findAny(LB.one)) : ""}. ` +
      `Pick "Start at label number" to use a spot on a partly used sheet.`
    : LB.what === "shelf" && !labShelfFace()
      ? LB.shelf
        ? "That shelf isn't on the floor plan any more. Choose another shelf."
        : "No shelves on the floor plan."
      : LB.what === "import" && !list.length
        ? "No items imported on this phone yet, or they have all shipped. Import items in Settings."
        : `${plural(list.length, "label", "labels")} on ${plural(pg.length, "sheet", "sheets")}.${LB.what === "blank" ? ` Blank labels are numbered once: next time you print, you get new numbers.` : ""}${LB.what === "all" ? ` Print one sheet first and check it against your racks before you print the rest.` : ""}`;
  $("#pgNo").textContent = pg.length ? `Sheet ${LB.page + 1} of ${pg.length}` : "";
  $("#pgPrev").disabled = LB.page <= 0;
  $("#pgNext").disabled = LB.page >= pg.length - 1;
  $("#pgwrap").innerHTML = pg.length ? pageHtml(pg[LB.page], T, LB.what !== "blank" || !!LB.one) : "";
  fitPage();
}
export function fitPage() {
  const w = $("#pgwrap"),
    p = w.querySelector(".pg");
  if (p) p.style.transform = `scale(${w.clientWidth / 816})`;
}
export function printNow(html) {
  $("#printArea").innerHTML = html;
  document.body.classList.add("printing");
  const done = () => {
    document.body.classList.remove("printing");
    $("#printArea").innerHTML = "";
    removeEventListener("afterprint", done);
  };
  addEventListener("afterprint", done);
  window.print();
  setTimeout(() => {
    if (document.body.classList.contains("printing")) done();
  }, 1500);
}
export function printOne(id) {
  labSeen = true;
  LB.one = id;
  LB.page = 0;
  renderLabels();
  showLabels();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePrintLabels() {
  new ResizeObserver(fitPage).observe($("#pgwrap"));
  ["labWhat", "labFace", "labShelf", "labCount", "labTpl", "labStart"].forEach(id =>
    $("#" + id).addEventListener("input", () => {
      LB.one = null;
      LB.what = $("#labWhat").value;
      LB.face = $("#labFace").value || LB.face; // the aisle list is filled once the Labels section is first seen
      LB.shelf = $("#labShelf").value || LB.shelf;
      LB.count = +$("#labCount").value || 1;
      LB.tpl = $("#labTpl").value;
      LB.start = +$("#labStart").value || 1;
      LB.page = 0;
      renderLabels();
    }),
  );
  $("#pgPrev").addEventListener("click", () => {
    LB.page--;
    renderLabels();
  });
  $("#pgNext").addEventListener("click", () => {
    LB.page++;
    renderLabels();
  });
  $("#pgwrap").addEventListener("click", e => {
    const l = e.target.closest(".lab");
    if (l) handleCode(l.dataset.code, "preview");
  });
  $("#pgwrap").addEventListener("keydown", e => {
    const l = e.target.closest(".lab");
    if (l && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      handleCode(l.dataset.code, "preview");
    }
  });
  $("#labPrint").addEventListener("click", async () => {
    const T = AVERY[LB.tpl],
      blank = LB.what === "blank" && !LB.one;
    // Blank labels: claim their numbers first, so nobody else prints the same ones.
    if (blank) {
      const b = $("#labPrint");
      b.disabled = true;
      try {
        BLANK_AT = await Sync.reserveBlank(labelList().length);
      } catch (e) {
        toast(e && e.message ? e.message : "Couldn't get label numbers. Try again.");
        return;
      } finally {
        b.disabled = false;
      }
    }
    const pg = pages();
    if (!pg.length) return;
    printNow(pg.map(p => pageHtml(p, T, false)).join(""));
    if (LB.what === "rack" && !LB.one) rackPrinted(FC(LB.face));
    if (LB.what === "all" && !LB.one) Object.values(FACES).forEach(f => rackPrinted(f));
    checklistPrinted();
    if (blank) {
      BLANK_AT = null;
      renderLabels();
      toast("Sent to the printer. If nothing opened, open this page in your browser to print.");
    }
  });
}
