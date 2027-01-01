// Edit rack and Edit shelf (admins): the form, its checks and saving.
import { inFeet } from "../../layout.js";
import { MIN_DEPTH, MAX_DEPTH, goodDepth } from "../../space.js";
import {
  shelfSideWords,
  sectionCount,
  bayOf,
  goodBay,
  bayWords,
  crossesUpright,
  BAY_MIN,
  BAY_MAX,
  ownBays,
  bayAt,
  RACK_LEN_MIN,
  RACK_LEN_MAX,
} from "../../racks.js";
import { MAX_LBS } from "../../model.js";
import * as Editor from "../../editor.js";
import { $, esc, plural, listWords, toast } from "../base/dom.js";
import { BY, SHELF_SET, RACK_SET, RK, FC, faceName, faceOfItem } from "../base/racks-drawn.js";
import { along, weightIn, levelOf, lvWords, itemName, problems, cap1 } from "../base/items.js";
import { ITEMS } from "../base/item-lists.js";
import { renderOverview } from "../map/overview.js";
import { st } from "../base/state.js";
import { drawElev, renderSide } from "./aisle.js";
import { persist } from "../data/saving.js";
import { racksResized } from "../data/from-server.js";
import { chainSaved } from "../setup/show-me.js";

// The rack length and levels form (admins): in the aisle view (Edit rack) and in the floor-plan editor's side panel
// when a rack is selected there. The form being filled in is st.rackDraft; Save rack saves it straight away.
// A shelf (BA:6) has the same form, as Edit shelf: its length, depth, the side it's reached from and its levels (lower
// ones allowed), marked "check this" while they're still the guess; Save shelf saves it.
const SHELF_LEN_MIN = 24,
  SHELF_CLEAR_MIN = 6;
// Small pictures in the form (TU:2): where one side's depth is measured, seen from above, and what a level's "fits up to"
// is, seen from the front. Words beside each, so the picture is never the only way to tell.
const DEPTH_PIC = `<span class="rfpic"><svg viewBox="0 0 120 64" aria-hidden="true" focusable="false"><text x="56" y="9">seen from above</text><rect x="6" y="14" width="100" height="44" rx="2"/><line class="dash" x1="6" y1="36" x2="106" y2="36"/><text x="56" y="29">one side</text><text x="56" y="51">other side</text><path class="mark" d="M112 14v22M109 14h6M109 36h6"/></svg><span>Front of the beam to the back of one side. A typical pallet rack side is 42 to 48 in.</span></span>`,
  LEVELS_PIC = `<span class="rfpic"><svg viewBox="0 0 120 64" aria-hidden="true" focusable="false"><path d="M8 4v58M100 4v58"/><path class="beam" d="M8 58h92M8 34h92M8 10h92"/><text x="54" y="50">Level 1</text><text x="54" y="26">Level 2</text><path class="mark" d="M110 34v24M107 34h6M107 58h6"/></svg><span>Bottom level first. "Fits up to" is the tallest item that fits between a level and the beam above it.</span></span>`;
export const rackFormHtml = (D, cancel) => {
  const lv = draftList(D),
    sh = D.shelf,
    side = v => shelfSideWords(v, BY[D.id]);
  return `<form class="form rackform" data-rack="${esc(D.id)}" novalidate>${D.kept ? `<div class="warnbox lvguess"><p>Not saved yet: what you typed is kept until you press Save.</p><button class="btn" type="button" data-rk="putback">Put back the saved sizes</button></div>` : ""}<label>${sh ? "Shelf length" : "Rack length"} (in)<input name="len" type="number" min="${sh ? SHELF_LEN_MIN : RACK_LEN_MIN}" max="${RACK_LEN_MAX}" value="${D.len}" inputmode="numeric" data-infeet><small class="infeet">${inFeet(D.len)}</small></label>${sh ? "" : `<label>Bay length (in)<input name="bay" type="number" min="${BAY_MIN}" max="${BAY_MAX}" value="${D.bay ?? ""}" inputmode="numeric" placeholder="Not set (8 ft sections)" data-infeet><small class="infeet">${inFeet(D.bay)}</small><small class="bayw">${bayLine(D.len, D.bay)}</small></label>`}<label>${sh ? "Depth" : "Depth of one side"} (in)<input name="depth" type="number" min="${MIN_DEPTH}" max="${MAX_DEPTH}" value="${D.depth ?? ""}" inputmode="numeric" placeholder="Not entered" data-infeet><small class="infeet">${inFeet(D.depth)}</small>${sh ? "" : DEPTH_PIC}</label>${sh ? `<label>Reached from<select name="reach">${["f", "b"].map(v => `<option value="${v}"${D.reach === v ? " selected" : ""}>${cap1(side(v))}</option>`).join("")}</select></label>` : ""}
  ${sh ? "" : levelsForHtml(D)}<div class="lvbox" style="display:grid;gap:6px">${lv && D.pick === "all" ? LEVELS_PIC : ""}${
    lv
      ? `<span class="legend" style="margin:0">${D.guess ? `<b class="chk-this">Check this:</b> these levels are a guess. ` : ""}${D.pick === "all" ? "Levels, bottom first: name, the tallest item it fits (in) and the heaviest load it takes (lbs; empty for no limit)" : `Bay ${D.pick}'s levels, bottom first`}</span>`
      : `<span class="legend" style="margin:0">Bay ${D.pick} uses every bay's levels.</span>`
  }${(lv || []).map((l, i) => `<div class="lvrow"><label><span class="sr">Level ${i + 1} name</span><input name="n${i}" value="${esc(l.name)}" maxlength="20"></label><label><span class="sr">Fits up to (in)</span><input name="c${i}" type="number" min="${sh ? SHELF_CLEAR_MIN : 12}" max="200" value="${l.clear}" inputmode="numeric"></label><label><span class="sr">Weight limit (lbs)</span><input name="m${i}" type="number" min="1" max="${MAX_LBS}" step="1" value="${l.maxWeight ?? ""}" inputmode="numeric" placeholder="No limit"></label><button type="button" data-rk="rmlvl" data-i="${i}" aria-label="Remove ${esc(lvWords(l))}"${lv.length < 2 ? " disabled" : ""}>✕</button></div>`).join("")}${lv && D.guess && D.pick === "all" ? `<div class="warnbox lvguess"><p>Change the heights to fit yours. Already right?</p><button class="btn" type="button" data-rk="lvok">The heights are right</button></div>` : ""}</div>
  <div class="btns">${lv ? `<button class="btn" type="button" data-rk="addlvl"${lv.length >= 6 ? " disabled" : ""}>Add a level on top</button>` : `<button class="btn" type="button" data-rk="ownlv">Give Bay ${D.pick} its own levels</button>`}${lv && D.pick !== "all" ? `<button class="btn" type="button" data-rk="stdlv">Use every bay's levels</button>` : ""}</div>${
    D.pick === "all" && Object.keys(D.bays || {}).length
      ? `<div class="ownbays"><span class="legend" style="margin:0">Bays with their own levels</span><div class="btns">${Object.keys(
          D.bays,
        )
          .map(n => `<button class="btn" type="button" data-rk="pickbay" data-n="${n}">Bay ${n}</button>`)
          .join("")}</div></div>`
      : ""
  }<p class="msg bad rackmsg" style="margin:0">${D.warn || ""}</p><div class="btns"><button class="btn go" type="submit">${sh ? "Save shelf" : "Save rack"}</button>${cancel ? `<button class="btn" type="button" data-act="cancel">Cancel</button>` : ""}</div></form>`;
};
// Levels per bay (4A): which levels the form shows, "Every bay" (the rack's) or one bay. Only once a bay length is saved.
// D.bays: the bays with their own levels in this form; D.pick: "all" or a bay number.
export const draftList = D => (D.pick === "all" ? D.levels : D.bays[D.pick] || null);
function levelsForHtml(D) {
  if (!D.bay0) return "";
  const n = sectionCount({ len: RK(D.id).len, bay: D.bay0 });
  return `<label>Levels for<select name="lvfor"><option value="all">Every bay</option>${Array.from(
    { length: n },
    (_, k) => k + 1,
  )
    .map(
      k =>
        `<option value="${k}"${D.pick === k ? " selected" : ""}>Bay ${k}${D.bays[k] ? " (its own levels)" : ""}</option>`,
    )
    .join("")}</select></label>`;
}
// A bay's levels as saved, to tell whether this form changed them (standard 7).
const bayKey = l =>
  JSON.stringify(
    (l || []).map(({ id, name, clear, maxWeight }) => ({ id, name, clear, maxWeight: maxWeight ?? undefined })),
  );
// Under the bay length box (4A): what it makes of the rack's length, as typed.
export const bayLine = (len, bay) => (goodBay(bay) && len >= bay ? bayWords(len, bay) : "");
// An open Edit shelf form whose shelf was turned around on another phone (standard 27): unless its side was changed
// here, the form shows the side it's reached from now. What was typed in the other boxes stays.
export function rackFormFollows() {
  const D = st.rackDraft;
  if (!D || !D.shelf || !RK(D.id) || RK(D.id).reach === D.reach0) return;
  const now = RK(D.id).reach;
  document.querySelectorAll(".rackform").forEach(f => {
    if (f.dataset.rack === D.id && f.reach && f.reach.value === D.reach0) f.reach.value = now;
  });
  if (D.reach === D.reach0) D.reach = now;
  D.reach0 = now;
}
// len0, depth0, levels0 and each level's w0: the length, depth, levels and weight limit when the form opened. Save sends
// them only if they were changed here, so what another admin saved meanwhile isn't wiped by a form that was open before
// it arrived.
export const rackDraftOf = id => ({
  id,
  len: RK(id).len,
  len0: RK(id).len,
  levels0: bayKey(RK(id).levels),
  depth: RK(id).depth ?? null,
  depth0: RK(id).depth ?? null,
  bay: bayOf(RK(id)),
  bay0: bayOf(RK(id)),
  levels: RK(id).levels.map(l => ({ ...l, w0: l.maxWeight ?? null })),
  pick: "all",
  bays: Object.fromEntries(ownBays(RK(id)).map(n => [n, RK(id).bayLevels[n].map(l => ({ ...l }))])),
  bays0: Object.fromEntries(ownBays(RK(id)).map(n => [n, bayKey(RK(id).bayLevels[n])])),
  ...(RK(id).shelf ? { shelf: true, reach: RK(id).reach, reach0: RK(id).reach, guess: RK(id).levelsGuess } : {}),
  ...(RK(id).added && RK(id).levelsGuess ? { guess: true } : {}), // a rack added on screen (SU:3a)
});
// Whether anything in the form was changed since it opened.
const rackChanged = D =>
  D.len !== D.len0 ||
  !Object.is(D.depth, D.depth0) ||
  (!D.shelf && !Object.is(D.bay, D.bay0)) ||
  D.reach !== D.reach0 ||
  bayKey(D.levels) !== D.levels0 ||
  [...new Set([...Object.keys(D.bays), ...Object.keys(D.bays0)])].some(
    n => bayKey(D.bays[n]) !== (D.bays0[n] ?? bayKey()),
  );
// The levels' heights alone, to tell whether a guess was looked at: a new name or weight limit says nothing of them.
const heights = levels => levels.map(l => l.clear).join();
// Forms left with something typed in them (another shape picked on the floor plan), by rack or shelf: kept like every
// other change to the plan, until its Save or Cancel.
const KEPT = new Map();
const isDraftOf = form => !!form && !!st.rackDraft && form.dataset.rack === st.rackDraft.id && !!RK(st.rackDraft.id);
export function keepRackForm(form) {
  if (!isDraftOf(form)) return;
  const D = syncDraft(form);
  if (rackChanged(D)) KEPT.set(D.id, D);
  else KEPT.delete(D.id);
}
export const keptRacks = () => [...KEPT.keys()];
export const forgetKept = () => KEPT.clear();
export const rackFormChanged = form => isDraftOf(form) && rackChanged(syncDraft(form));
// The form for a rack picked on the plan: as saved now, with what was typed and kept put on top. A box left with text
// that isn't a number starts from what's saved.
export function openRackDraft(id) {
  const D = rackDraftOf(id),
    K = KEPT.get(id);
  if (!K) return D;
  const put = (k, was) => {
    if (!Object.is(K[k], was) && !Number.isNaN(K[k])) D[k] = K[k];
  };
  put("len", K.len0);
  put("depth", K.depth0);
  put("bay", K.bay0);
  if (D.shelf) put("reach", K.reach0);
  const lvs = list => list.map(l => (Number.isNaN(l.maxWeight) ? { ...l, maxWeight: l.w0 ?? null } : l));
  if (bayKey(K.levels) !== K.levels0) D.levels = lvs(K.levels);
  for (const n of new Set([...Object.keys(K.bays), ...Object.keys(K.bays0)]))
    if (bayKey(K.bays[n]) !== (K.bays0[n] ?? bayKey())) {
      if (K.bays[n]) D.bays[n] = lvs(K.bays[n]);
      else delete D.bays[n];
    }
  D.kept = rackChanged(D);
  return D;
}
// The floor plan's own Save, with a rack's or shelf's form open beside it: its changes are saved too, never dropped.
// null: nothing to save. { name, words }: saved. { name, bad }: refused, or a question the form asks first.
export function saveOpenRack(form) {
  if (!isDraftOf(form)) return null;
  const D = syncDraft(form),
    name = RK(D.id).name;
  if (!rackChanged(D)) return null;
  const words = saveRack(form, true);
  if (words) return { name, words };
  return {
    name,
    bad: form.querySelector(".rackmsg [data-rk]")
      ? "Answer the question under its sizes, then press Save again."
      : form.querySelector(".rackmsg").textContent,
  };
}
export const LIMIT_ERR = `Weight limits must be whole pounds from 1 to ${MAX_LBS.toLocaleString()}, or left empty.`;
// Draws the form again (a level added or removed) and returns it.
export function redrawRackForm(form) {
  if (form.closest("#side")) {
    renderSide();
    return $("#side .rackform");
  }
  const host = form.parentElement;
  host.innerHTML = rackFormHtml(st.rackDraft, false);
  return host.querySelector(".rackform");
}
export function rackAct(form, b) {
  if (b.dataset.rk === "putback") {
    KEPT.delete(st.rackDraft.id);
    st.rackDraft = rackDraftOf(st.rackDraft.id);
    redrawRackForm(form)?.querySelector(`[name="len"]`)?.focus();
    return;
  }
  const D = syncDraft(form);
  // Redrawing would clear text the number box can't read, so say what's wrong first.
  if (Number.isNaN(D.depth))
    return (form.querySelector(".rackmsg").textContent =
      `Rack depth must be whole inches between ${MIN_DEPTH} and ${MAX_DEPTH}, or left empty.`);
  if ((draftList(D) || []).some(l => Number.isNaN(l.maxWeight)))
    return (form.querySelector(".rackmsg").textContent = LIMIT_ERR);
  // Levels per bay (4A): a bay from the list of bays with their own; a bay given its own levels starts from the rack's
  // (same ids, so its items stay on them); Use every bay's levels only when no item is on a level the rack doesn't have.
  if (b.dataset.rk === "pickbay") {
    D.pick = +b.dataset.n;
    redrawRackForm(form)?.querySelector(`[name="lvfor"]`)?.focus();
    return;
  }
  if (b.dataset.rk === "ownlv") {
    D.bays[D.pick] = D.levels.map(({ w0, ...l }) => ({ ...l }));
    redrawRackForm(form)?.querySelector(`[name="n0"]`)?.focus();
    return;
  }
  if (b.dataset.rk === "stdlv") {
    const n = D.pick,
      off = ITEMS.filter(
        i => i.rack === D.id && bayAt(RK(D.id), i.at, along(i)) === n && !D.levels.some(l => l.id === i.level),
      );
    if (off.length) {
      const lvs = [...new Set(off.map(i => D.bays[n].find(l => l.id === i.level)).filter(Boolean))];
      form.querySelector(".rackmsg").textContent =
        `Move the ${plural(off.length, "item", "items")} off Bay ${n}'s ${listWords(lvs.map(l => lvWords(l)))} first: every bay's levels don't have ${lvs.length > 1 ? "them" : "it"}.`;
      return;
    }
    delete D.bays[n];
    redrawRackForm(form)?.querySelector(`[data-rk="ownlv"]`)?.focus();
    return;
  }
  // The heights are right: the guess confirmed as shown, and saved. Only these heights: one typed since is a change.
  if (b.dataset.rk === "lvok") {
    D.okHeights = heights(D.levels);
    saveRack(form);
    return;
  }
  // The shortening warning (P6): Shorten anyway saves this length; Keep the old length puts the saved one back.
  if (b.dataset.rk === "shorten") {
    D.okLen = D.warnLen; // only the length the warning was about: a length typed since is checked again

    saveRack(form);
    return;
  }
  // The bay warning (4A): Save anyway saves this bay length; Keep the old bay length puts the saved one back.
  if (b.dataset.rk === "bayok") {
    D.okBay = D.warnBay; // only the bay length the warning was about
    saveRack(form);
    return;
  }
  if (b.dataset.rk === "keepbay") {
    D.bay = D.bay0;
    D.warn = "";
    D.okBay = D.warnBay = undefined;
    form.bay.value = D.bay ?? "";
    form.querySelector(".bayw").textContent = bayLine(D.len, D.bay);
    form.querySelector(".rackmsg").textContent = "";
    form.bay.focus();
    return;
  }
  if (b.dataset.rk === "keeplen") {
    D.len = RK(D.id).len;
    D.warn = "";
    D.okLen = D.warnLen = null;
    form.len.value = D.len;
    form.querySelector(".rackmsg").textContent = "";
    form.len.focus();
    return;
  }
  const list = draftList(D);
  if (b.dataset.rk === "addlvl") {
    list.push({ id: "l" + Date.now(), name: "Level " + (list.length + 1), clear: 60, w0: null });
    redrawRackForm(form)
      ?.querySelector(`[name="n${list.length - 1}"]`)
      ?.focus();
  }
  if (b.dataset.rk === "rmlvl") {
    // Only the items in the bays these levels are for (4A).
    const i = +b.dataset.i,
      lv = list[i],
      inBay = x => {
        const k = bayAt(RK(D.id), x.at, along(x));
        return D.pick === "all" ? !D.bays[k] : k === D.pick;
      },
      n = ITEMS.filter(x => x.rack === D.id && x.level === lv.id && inBay(x)).length;
    if (n) {
      form.querySelector(".rackmsg").textContent =
        `Move the ${plural(n, "item", "items")} off ${lv.name ? lvWords(lv, true) : "this level"}${D.pick === "all" ? "" : ` of Bay ${D.pick}`} first.`;
      return;
    }
    list.splice(i, 1);
    redrawRackForm(form)?.querySelector(`[name="len"]`)?.focus();
  }
}
export function syncDraft(form) {
  const D = st.rackDraft;
  D.len = Math.round(+form.len.value);
  if (form.reach) D.reach = form.reach.value;
  // Bay length (4A): empty is not set; text the box can't read is NaN, so Save says what's wrong.
  if (form.bay) D.bay = form.bay.validity.badInput ? NaN : form.bay.value.trim() === "" ? null : +form.bay.value;
  // Empty: not entered. Text the number box can't read (like "1e") is kept as NaN, so Save says what's wrong.
  const dp = form.depth;
  D.depth = dp.validity.badInput ? NaN : dp.value.trim() === "" ? null : +dp.value;
  (draftList(D) || []).forEach((l, i) => {
    l.name = form["n" + i].value.trim();
    l.clear = Math.round(+form["c" + i].value);
    l.maxWeight = weightIn(form["m" + i]);
  });
  return D;
}
// Saves the form: the words said about it, or nothing when it was refused or asks first (.rackmsg says why).
// fromPlan: saved by the floor plan's Save, so the cursor stays there.
export function saveRack(form, fromPlan) {
  const D = syncDraft(form),
    r = RK(D.id),
    msg = form.querySelector(".rackmsg"),
    refuse = words => void (msg.textContent = words),
    // Not changed here: as saved now, maybe by another admin since the form opened (standard 7).
    len = D.len === D.len0 ? r.len : D.len,
    lv = D.levels,
    // Every list of levels in the form, each with where it is for (4A: the rack's, then each bay's own).
    lists = [{ lv, at: "" }, ...Object.entries(D.bays || {}).map(([n, l]) => ({ lv: l, at: ` (Bay ${n})` }))];
  const sh = !!r.shelf,
    word = sh ? "Shelf" : "Rack",
    lenMin = sh ? SHELF_LEN_MIN : RACK_LEN_MIN,
    clearMin = sh ? SHELF_CLEAR_MIN : 12;
  if (!(len >= lenMin && len <= RACK_LEN_MAX))
    return refuse(`${word} length must be between ${lenMin} and ${RACK_LEN_MAX.toLocaleString("en-US")} in.`);
  if (D.depth !== null && !goodDepth(D.depth))
    return refuse(`${word} depth must be whole inches between ${MIN_DEPTH} and ${MAX_DEPTH}, or left empty.`);
  if (!sh && D.bay !== null && !goodBay(D.bay))
    return refuse(`Bay length must be whole inches between ${BAY_MIN} and ${BAY_MAX}, or left empty.`);
  for (const L of lists) {
    if (L.lv.some(l => !l.name)) return refuse(`Every level needs a name${L.at}.`);
    if (L.lv.some(l => !(l.clear >= clearMin && l.clear <= 200)))
      return refuse(`Level heights must be between ${clearMin} and 200 in${L.at}.`);
  }
  // A shelf's items are stored on the side it's reached from, so that can't change under them (BA:6): refused only
  // when changed in this form (another phone may have turned it while the form was open, standard 27).
  if (sh && D.reach !== D.reach0 && D.reach !== r.reach) {
    const n = ITEMS.filter(i => i.rack === r.id).length;
    if (n) return refuse(`Move the ${plural(n, "item", "items")} off ${r.name} first.`);
  }
  if (lists.some(L => L.lv.some(l => Number.isNaN(l.maxWeight)))) return refuse(LIMIT_ERR);
  // A bay's own levels go by its number (4A), so the bay length stays while any bay has them.
  if (!sh && !Object.is(D.bay, D.bay0) && Object.keys(D.bays).length) {
    const ns = Object.keys(D.bays).map(n => `Bay ${n}`);
    return refuse(
      `${listWords(ns)} ${ns.length > 1 ? "have their" : "has its"} own levels. Set ${ns.length > 1 ? "them" : "it"} back to every bay's levels before changing the bay length.`,
    );
  }
  // Shortening under items (P6): said once, with the items, before it saves. Items already past the old end aren't news.
  const cut = ITEMS.filter(i => i.rack === D.id && i.at + along(i) > len && i.at + along(i) <= r.len);
  if (cut.length && D.okLen !== len) {
    const named = cut
      .slice(0, 5)
      .map(i => `${esc(itemName(i))} (${esc(lvWords(levelOf(i)))}, ${esc(faceName(faceOfItem(i)))})`);
    if (cut.length > 5) named.push(plural(cut.length - 5, "more", "more"));
    D.warn = `${cut.length === 1 ? "1 item would" : `${cut.length} items would`} run past the new end: ${listWords(named)}. Move them first, or shorten anyway. <span class="btns" style="margin-top:8px"><button class="btn" type="button" data-rk="shorten">Shorten anyway</button><button class="btn" type="button" data-rk="keeplen">Keep the old length</button></span>`;
    D.warnLen = len;
    D.okLen = null; // an earlier Shorten anyway never carries over to a new warning
    msg.innerHTML = D.warn;
    $(`[data-rk="shorten"]`, form)?.focus();
    return;
  }
  // A new bay length that puts uprights through items (4A): said once, with the items, before it saves.
  const newBay = !sh && !Object.is(D.bay, D.bay0),
    after = { ...r, len, bay: D.bay ?? undefined },
    across = newBay
      ? ITEMS.filter(
          i => i.rack === D.id && crossesUpright(after, i.at, along(i)) && !crossesUpright(r, i.at, along(i)),
        )
      : [];
  if (across.length && !Object.is(D.okBay, D.bay)) {
    const named = across
      .slice(0, 5)
      .map(i => `${esc(itemName(i))} (${esc(lvWords(levelOf(i)))}, ${esc(faceName(faceOfItem(i)))})`);
    if (across.length > 5) named.push(plural(across.length - 5, "more", "more"));
    D.warn = `${across.length === 1 ? "1 item would" : `${across.length} items would`} cross an upright: ${listWords(named)}. Save anyway and move them into one bay, or keep the old bay length. <span class="btns" style="margin-top:8px"><button class="btn" type="button" data-rk="bayok">Save anyway</button><button class="btn" type="button" data-rk="keepbay">Keep the old bay length</button></span>`;
    D.warnBay = D.bay;
    D.okBay = undefined; // an earlier Save anyway never carries over to a new warning
    msg.innerHTML = D.warn;
    $(`[data-rk="bayok"]`, form)?.focus();
    return;
  }
  D.warn = "";
  r.len = len;
  if (!Object.is(D.depth, D.depth0)) r.depth = D.depth;
  if (!sh && !Object.is(D.bay, D.bay0)) {
    if (D.bay === null) delete r.bay;
    else r.bay = D.bay;
  }
  if (bayKey(lv) !== D.levels0)
    r.levels = lv.map(({ w0, ...l }) => {
      const mw = Object.is(l.maxWeight, w0) ? (r.levels.find(c => c.id === l.id)?.maxWeight ?? null) : l.maxWeight;
      if (mw === null) delete l.maxWeight;
      else l.maxWeight = mw;
      return l;
    });
  // Its heights are a guess until one is changed or The heights are right is pressed: saving a depth isn't a check.
  const tall = heights(lv);
  if (tall !== heights(JSON.parse(D.levels0)) || tall === D.okHeights) r.levelsGuess = false;
  // Levels per bay (4A): only the bays changed in this form, so another admin's bay saved meanwhile stays (standard 7).
  // A bay past a shortened rack's end loses its own levels.
  if (!sh) {
    const now = { ...(r.bayLevels || {}) };
    for (const n of new Set([...Object.keys(D.bays), ...Object.keys(D.bays0)]))
      if (bayKey(D.bays[n]) !== (D.bays0[n] ?? bayKey())) {
        if (D.bays[n]) now[n] = D.bays[n].map(({ w0, ...l }) => (l.maxWeight == null ? (delete l.maxWeight, l) : l));
        else delete now[n];
      }
    for (const n of Object.keys(now)) if (+n > sectionCount(r)) delete now[n];
    if (Object.keys(now).length) r.bayLevels = now;
    else delete r.bayLevels;
  }
  // A shelf: its setup is kept for when shelves are built again (BA:6).
  if (sh) {
    if (D.reach !== D.reach0) r.reach = D.reach;
    SHELF_SET[r.id] = {
      kind: "shelf",
      letter: r.letter,
      reach: r.reach,
      len: r.len,
      depth: r.depth,
      levels: r.levels,
      ...(r.levelsGuess ? { levelsGuess: true } : {}),
    };
  }
  // A rack added on screen (SU:3a): the same, so it is built again from what was saved here.
  if (r.added) {
    RACK_SET[r.id] = {
      kind: "rack",
      sides: { ...r.sides },
      len: r.len,
      depth: r.depth,
      ...(r.bay ? { bay: r.bay } : {}),
      ...(r.bayLevels ? { bayLevels: r.bayLevels } : {}),
      levels: r.levels,
      ...(r.levelsGuess ? { levelsGuess: true } : {}),
      ...(r.printed ? { printed: true } : {}),
    };
  }
  st.dirty = true;
  persist();
  racksResized(); // a measured floor plan draws it at its new length and depth
  if (sh && st.face && !FC(st.face)) st.face = r.id + r.reach; // reached from the other side now: its view follows
  if (form.closest("#side")) {
    st.mode = "info";
    drawElev();
    renderSide();
  } else {
    // In the floor-plan editor: the form stays, filled in from what was just saved; the plan shows the new length.
    // The overview (the plan's rack, the fill gauges, the tiles) shows the new size.
    const host = form.parentElement;
    KEPT.delete(r.id);
    st.rackDraft = rackDraftOf(r.id);
    host.innerHTML = rackFormHtml(st.rackDraft, false);
    Editor.rackSaved();
    if (!fromPlan) host.querySelector('[name="len"]').focus({ preventScroll: true });
    renderOverview();
    chainSaved(r.id); // Show me rack by rack (TU:2): on to the next rack or shelf still to do
  }
  const bad = ITEMS.filter(i => i.rack === r.id && problems(i).length).length,
    reprint = newBay
      ? ` Print new labels for ${listWords(["w", "e"].filter(sd => FC(r.id + sd)).map(sd => faceName(r.id + sd)))}.`
      : "",
    words =
      (bad
        ? `${plural(bad, "item no longer fits", "items no longer fit")} and ${bad === 1 ? "is" : "are"} marked.`
        : "Everything still fits.") + reprint;
  toast(`Saved. ${words}`);
  return words;
}
