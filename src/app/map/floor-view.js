// The floor view: one floor storage drawn large (BA:5).
import { viewBox, spaceOf, feetPerUnit } from "../../layout.js";
import { floorLayout } from "../../floorview.js";
import { floorUse } from "../../space.js";
import * as Editor from "../../editor.js";
import { $, esc, RM, PHONE, plural, toast } from "../base/dom.js";
import { ITEMS_L } from "../base/racks-drawn.js";
import { itemName, typeName, problems, needsAttn } from "../base/items.js";
import { svgCls, loadsTop } from "./floor-plan.js";
import { renderOverview, counted, spaceNow } from "./overview.js";
import { st, SC } from "../base/state.js";
import { anim, play, zoomFrames, ovCards, stageIntoView } from "../aisle/open-views.js";
import { dropUsedSearch } from "../items/search.js";
import { findAny } from "../base/item-lists.js";
import { floorOf, floorTitle, floorLoads, loadsOn, floorLoadsAt } from "../base/floor-places.js";
import { openSpot } from "../items/find-spot.js";
import { openCount } from "../lists/count.js";
import { leaveSettings } from "../settings/settings.js";

// Tapping a floor storage on the plan (or its row on the fill card) zooms into it, like walking into an aisle. Its
// loads are drawn from above as on the plan (floorLayout: rows, oldest first, to scale or shrunk to fit), larger, with
// their job on a plate when it fits; tap one for its pop-up. The list beside or under it keeps every tap 44 px.
// st.floor: the open floor storage's letter.
// Where the zoom aims: the middle of the floor storage, or of the plan if it was deleted meanwhile.
export function floorPoint(code) {
  const f = floorOf(code),
    vb = viewBox(ITEMS_L);
  return f ? { x: f.x + f.w / 2, y: f.y + f.h / 2 } : { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
}
// "3 loads · 120 of 400 sq ft used", as the Space card rounds them; "size not known yet" before the building's size.
export function floorFill(code) {
  const row = floorUse(counted(ITEMS_L), floorLoads()).storage.find(r => r.code === code),
    n = loadsOn(code).length,
    known = row && row.sqft !== null,
    used = row ? Math.round(row.used) : 0,
    total = known ? Math.round(row.sqft) : null;
  return {
    n,
    used,
    total,
    p: known && total > 0 ? used / total : known ? (used > 0 ? 1 : 0) : null,
    // A sketch floor plan's square feet are worked out from the drawing: "about" (BA:5a); a new copy's sketch shows
    // none (SU:3b): only how many loads.
    words: `${plural(n, "load", "loads")}${known ? ` · ${used.toLocaleString("en-US")} of ${spaceOf(ITEMS_L)?.measured ? "" : "about "}${total.toLocaleString("en-US")} sq ft used` : spaceNow().sketch ? "" : " · size not known yet"}`,
  };
}
export async function openFloorView(code) {
  if (st.busy) return;
  if (Editor.editing()) {
    toast("Save or cancel your floor plan changes first.");
    return;
  }
  if (!floorOf(code)) return;
  leaveSettings();
  st.floor = code;
  const fv = $("#fv"),
    ov = $("#ov");
  stageIntoView();
  fv.hidden = false;
  fv.style.willChange = "opacity";
  renderFloorView();
  const done = await play(() => {
    if (RM.matches) {
      anim(ov, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
      anim(fv, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 150 });
      return;
    }
    const z = zoomFrames(floorPoint(code)),
      pw = $("#planwrap");
    pw.style.transformOrigin = z.origin;
    anim(pw, z.k, { duration: 900 });
    ovCards().forEach(c => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 280 }));
    // As walking into an aisle: only opacity moves for the whole view, so 60 fps holds.
    anim(fv, [{ opacity: 0 }, { opacity: 1 }], { duration: 460, delay: 660, easing: "ease-out" });
    ["#fvbody .fvcard", "#fvSide"].forEach((q, i) =>
      anim(
        $(q),
        [
          { transform: "translateY(10px)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 240, delay: 1000 + i * 90, easing: "ease-out" },
      ),
    );
  });
  ov.hidden = true;
  done();
  fv.style.willChange = "";
  st.view = "fv";
  // Drawn again now it's settled: a change from another phone or a resize during the zoom went to the overview.
  renderFloorView();
  $("#fvBack").focus({ preventScroll: true });
}
export function renderFloorView() {
  const f = floorOf(st.floor);
  if (!f) {
    // Deleted from the floor plan by an admin while it was open.
    $("#fvTitle").textContent = `Floor ${st.floor}`;
    $("#fvSub").textContent = "Not on the floor plan any more.";
    $("#fvPlan").innerHTML = "";
    $("#fvNote").textContent = "An admin deleted it from the floor plan. Go back to the overview.";
    $("#fvList").innerHTML = "";
    $("#countFv").disabled = true;
    return;
  }
  $("#countFv").disabled = false;
  const fill = floorFill(f.code),
    L = floorLayout(
      f,
      floorLoadsAt().filter(l => l.floor === f.code),
      feetPerUnit(ITEMS_L),
    );
  $("#fvTitle").textContent = floorTitle(f);
  $("#fvSub").textContent = fill.words;
  // As large as fits: the card's width, and not taller than most of the screen.
  const box = $("#fvPlan"),
    cw = Math.max(200, box.clientWidth || 600),
    maxH = Math.max(220, Math.min(PHONE.matches ? innerHeight * 0.5 : 620, innerHeight - 220)),
    k = Math.min(cw / f.w, maxH / f.h),
    W = f.w * k,
    H = f.h * k;
  // Its patterns are the page's own (#defs). A second copy here, under the same ids, made the browser draw the whole
  // floor plan again each time this view closed (tests/fps.mjs, 2026-12-23).
  box.innerHTML = `<svg viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" width="${W.toFixed(2)}" height="${H.toFixed(2)}" role="img" aria-label="${esc(floorTitle(f))} seen from above, ${plural(fill.n, "load", "loads")}"${svgCls()}><rect class="p-store" x="0" y="0" width="${W.toFixed(2)}" height="${H.toFixed(2)}" rx="3"/>${loadsTop(L.spots, true, k)}</svg>`;
  $("#fvNote").textContent = !L.spots.length
    ? "Nothing on it yet. Scan an item, then this floor storage's label, or choose Put on the floor."
    : `${L.toScale ? "Drawn to scale" : "Shrunk to fit"}, oldest first: the map knows which floor storage a load is in, not where in it. Tap a load to open it.`;
  // The list, in the same order as drawn. The load whose row had the cursor keeps it through the redraw.
  const order = L.spots.map(p => findAny(p.id)).filter(Boolean),
    had = document.activeElement?.closest?.("#fvList [data-fload]")?.dataset.fload;
  $("#fvList").innerHTML = order.length
    ? order
        .map(
          i =>
            `<li><button type="button" data-fload="${esc(i.id)}"><b>${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${i.l} × ${i.w} in${i.stacked ? " · stacked" : ""}${needsAttn(i) ? ` · ${esc(problems(i)[0] || i.note || "Flagged")}` : ""}</small></button></li>`,
        )
        .join("")
    : `<li class="legend">No loads here.</li>`;
  if (had) $(`#fvList [data-fload="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}
export function leaveFloorView() {
  $("#fv").hidden = true;
  $("#ov").hidden = false;
  st.view = "ov";
  st.floor = null;
  dropUsedSearch();
  if (st.dirty) renderOverview();
}
let fvResize = 0;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireFloorView() {
  addEventListener("resize", () => {
    clearTimeout(fvResize);
    fvResize = setTimeout(() => st.view === "fv" && !st.busy && renderFloorView(), 120);
  });
  $("#spotFv").addEventListener("click", () => openSpot(SC.carry[0] || null));
  $("#countFv").addEventListener("click", openCount);
}
