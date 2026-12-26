// Placing an item in the aisle view: Add item here, and moving one by tapping its new spot.
import { sectionSpan, sectionAt, bayOf, bayAt } from "../../racks.js";
import * as Sync from "../../sync.js";
import { SLOTS, fieldBoxes } from "../../fields.js";
import { misfit, goodWeight } from "../../model.js";
import { ME, $, toast } from "../base/dom.js";
import { BEAM, RK, FC, isShelf } from "../base/racks-drawn.js";
import {
  TYPES,
  along,
  misfitWords,
  WEIGHT_ERR,
  FIELD_KEYS,
  lvWords,
  whereWords,
  itemName,
  itemFields,
  typeName,
  onFace,
  cap1,
} from "../base/items.js";
import { ITEMS, nextItemCode } from "../base/item-lists.js";
import { drawItem } from "../map/draw-items.js";
import { st } from "../base/state.js";
import { geo, drawElev, renderSide } from "./aisle.js";
import { persist } from "../data/saving.js";
import { askCustomer } from "../items/customer-name.js";
import { moveTo, endMove, drag } from "./drag-item.js";
import { COMPANY } from "../base/company-now.js";

export function updDraftSize() {
  const d = st.draft,
    o = $("#pSize");
  if (!o) return;
  const t = TYPES[d.type];
  o.textContent = `${typeName(d)}, ${along(d, st.face && RK(FC(st.face)?.rack))} in along the rack.`;
}
function svgPt(e) {
  const svg = $("#scroller svg"),
    p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
export function placeAt(e) {
  const f = st.face,
    F = FC(f),
    r = RK(F.rack),
    g = geo(r, F.side),
    p = svgPt(e),
    d = st.draft,
    wd = along(d, r);
  // Pointing at the past-the-end stretch (P6): nothing goes there, so it is like pointing off the rack.
  const raw = (p.x - g.padL) / g.s;
  if (g.past && (F.side !== "e" ? raw > r.len : raw < 0)) return null;
  let dIn = raw - wd / 2;
  dIn = Math.round(Math.max(0, Math.min(r.len - wd, dIn)));
  let at = F.side !== "e" ? dIn : r.len - dIn - wd;
  // A rack's bays (4A): kept inside the bay its middle is in, never across an upright.
  const bay = bayOf(r) && sectionSpan(r, sectionAt(r, at + wd / 2)),
    long = bay && wd > bay.b - bay.a;
  if (bay && !long) {
    at = Math.max(bay.a, Math.min(bay.b - wd, at));
    dIn = F.side !== "e" ? at : r.len - at - wd;
  }
  // The level pointed at, among the levels of that bay (4A).
  const L = g.at(bayAt(r, at, wd)),
    li = L.lv.findIndex((l, i) => p.y <= L.base[i] && p.y >= L.lim[i] - (i === L.lv.length - 1 ? 40 : BEAM * g.s));
  if (li < 0) return null;
  const lv = L.lv[li];
  const hit = onFace(f, lv.id).find(i => i.id !== st.moving && at < i.at + along(i) && i.at < at + wd);
  const bad = long ? `Longer than bay ${sectionAt(r, at + wd / 2)} (${bay.b - bay.a} in).` : misfitWords(d, lv, r);
  return { lv, li, at, dIn, hit, bad, long, g, L };
}
// A finger has no hover to leave by: the outline a tap draws (where it would go, or why it can't) fades after a
// moment, or it stays on the rack looking like a load that isn't there. A drag keeps its own until it's let go.
let ghostT = 0;
export function showGhost(e) {
  const q = placeAt(e),
    gh = $("#ghost"),
    m = $("#msg");
  clearTimeout(ghostT);
  if (!gh) return q;
  if (e.pointerType && e.pointerType !== "mouse" && !(drag && drag.on))
    ghostT = setTimeout(() => {
      if (!(drag && drag.on) && $("#ghost")) $("#ghost").innerHTML = "";
    }, 1500);
  if (!q) {
    gh.innerHTML = "";
    m.className = "msg";
    m.textContent = "Point at a level on the rack.";
    return q;
  }
  const it = { ...st.draft, rack: FC(st.face).rack, id: "ghost", job: "New" };
  gh.innerHTML = `<g opacity=".75">${drawItem(it, q.g.padL + q.dIn * q.g.s, q.L.base[q.li], q.g.s, { bare: 1, label: false, probs: q.hit || q.bad ? ["x"] : [] })}</g>`;
  m.className = "msg " + (q.hit || q.bad ? "bad" : "ok");
  m.textContent = q.hit
    ? `Overlaps ${itemName(q.hit)} on ${lvWords(q.lv, true)}. Pick another spot.`
    : q.bad
      ? `${q.bad} ${q.long || misfit(st.draft, q.lv, RK(FC(st.face).rack).depth) === "deep" ? "Pick another rack or shelf." : "Pick another level."}`
      : `${isShelf(st.face) ? q.lv.name : `${cap1(lvWords(q.lv))}, ${whereWords({ ...st.draft, rack: FC(st.face).rack, at: q.at })}`}. ${st.moving ? (drag && drag.on ? "Let go to move it here." : "Click to move it here.") : "Click to place."}`;
  return q;
}
export function placeClick(e) {
  const q = showGhost(e);
  if (!q || q.hit || q.bad) return;
  const F = FC(st.face);
  if (st.moving) {
    const id = st.moving;
    endMove();
    moveTo(id, { rack: F.rack, side: F.side, level: q.lv.id, at: q.at });
    return;
  }
  if (Number.isNaN(st.draft.weight)) {
    const m = $("#msg");
    m.className = "msg bad";
    m.textContent = WEIGHT_ERR;
    $("#pWt").focus();
    return;
  }
  // The draft's fields only for the boxes shown now (one typed in before it was turned off isn't saved).
  const on = fieldBoxes(COMPANY.fields).map(b => b.key),
    v = itemFields(
      Object.fromEntries(Object.entries(st.draft).filter(([k]) => !FIELD_KEYS.includes(k) || on.includes(k))),
      { unknown: !!st.draft.unknown },
    );
  if (v.err) {
    const m = $("#msg");
    m.className = "msg bad";
    m.textContent = v.err.replace(/\.$/, ", then click the spot.");
    const j = $({ customer: "#pCust", job: "#pJob" }[v.miss[0]]);
    if (j) j.focus();
    return;
  }
  const say = t => {
    $("#msg").className = "msg";
    $("#msg").textContent = t;
  };
  if (askCustomer($("#pCust"), null, () => say("Now click the spot."))) return say("Check the customer first.");
  const it = {
    type: st.draft.type,
    l: st.draft.l,
    w: st.draft.w,
    h: st.draft.h,
    ...(goodWeight(st.draft.weight) ? { weight: st.draft.weight } : {}),
    id: Sync.newId(),
    ...v.f,
    rack: F.rack,
    side: F.side,
    level: q.lv.id,
    at: q.at,
    flag: false,
    by: ME(),
    t: Date.now(),
    note: "",
    addedAt: Date.now(),
    addedBy: Sync.email(),
  };
  st.draft.job = "";
  st.draft.po = "";
  st.draft.itemNo = "";
  for (const k of SLOTS) delete st.draft[k];
  st.draft.customer = "";
  st.draft.unknown = false;
  it.code = nextItemCode();
  ITEMS.push(it);
  st.dirty = true;
  persist();
  st.place = null;
  st.mode = "item";
  st.sel = it.id;
  $("#scroller").classList.remove("placing");
  drawElev();
  renderSide();
  toast(`Placed ${itemName(it)} on ${lvWords(q.lv, true)}.`);
}
