// The scanner sheet: what it shows after each scan, and what is in hand.
import { quick } from "../../motion.js";
import * as Sync from "../../sync.js";
import { labelWords } from "../../storage.js";
import { misfit, deepLimit, MAX_SIZE, MAX_LBS, onFloor, numberOf } from "../../model.js";
import { $, esc, RM, PHONE, plural, lockPage } from "../base/dom.js";
import { RK, faceName } from "../base/racks-drawn.js";
import {
  TYPES,
  along,
  dimsOf,
  fieldInputs,
  weightBox,
  lvWords,
  whereWords,
  itemName,
  typeName,
  cap1,
} from "../base/items.js";
import { ITEMS, needsSpot, findAny } from "../base/item-lists.js";
import { shelfReachWords, placeText, secWord, parseCode, locInfo, locName } from "../base/places.js";
import { SC } from "../base/state.js";
import { heldWords } from "../items/moves.js";
import { inWarehouse } from "../lists/storage-report.js";
import { OTHER_NAME } from "../base/floor-places.js";
import { noteForm } from "../items/floor-loads.js";
import { camUi, camStart, camStop } from "./camera.js";
import { damageInputs } from "../items/item-details.js";
import { findSpots } from "../items/find-spot.js";
import { PL } from "../lists/pick-list.js";
import { taskBar, taskPrompt } from "../lists/task-bar.js";
import { REQS } from "../lists/requests.js";
import { SLIPS, slipOfItem, slipsBtn } from "../lists/packing-slips.js";

let scanOpener = null;
export function openScan(o = {}) {
  setTimeout(() => Sync.refillSlips(), 400); // after the sheet has opened: it talks to the server, which made frames late
  const sh = $("#scan");
  if (sh.hidden) {
    scanOpener = document.activeElement;
    sh.hidden = false;
    lockPage(true);
    if (!RM.matches && !quick())
      $("#scanbox").animate(
        PHONE.matches
          ? [
              { transform: "translateY(24px)", opacity: 0 },
              { transform: "none", opacity: 1 },
            ]
          : [
              { transform: "scale(.97)", opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
        { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" },
      );
  }
  $("#multi").checked = SC.multi;
  renderScan();
  if (o.camera) camStart();
  else camUi();
  $("#scanClose").focus({ preventScroll: true });
}
export function closeScan() {
  SC.task = null;
  camStop();
  $("#scan").hidden = true;
  lockPage(false);
  SC.view = null;
  if (scanOpener && scanOpener.focus) scanOpener.focus({ preventScroll: true });
}
function itemRow(it, btn) {
  return `<li><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${esc(placeText(it))} · label ${esc(it.code.slice(2))}</small></span>${btn || ""}</li>`;
}
export function renderScan() {
  const el = $("#sstate"),
    v = SC.view;
  let h = "";
  if (SC.carry.length) {
    h += `<div class="inhand"><b>In hand</b>${SC.carry
      .map(id => {
        const it = findAny(id);
        return `<div class="ih"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${esc(placeText(it))} · label ${esc(labelWords(it.code))}</small></span><button class="xbtn" type="button" data-putdown="${esc(it.id)}" aria-label="Put down ${esc(itemName(it))}">✕</button></div>`;
      })
      .join("")}</div>`;
  }
  if (v) {
    if (v.type === "ok" || v.type === "partial" || v.type === "problem") {
      if (v.big)
        h += `<div class="scard ok pop"><b class="big">✓ ${esc(v.big)}</b>${v.text ? `<p>${esc(v.text)}</p>` : ""}${
          v.stack && v.stack.some(id => onFloor(findAny(id)))
            ? `<label class="chk"><input type="checkbox" data-sc="stack"${v.stack.every(id => findAny(id)?.stacked) ? " checked" : ""}> Stacked on another load</label>`
            : ""
        }${v.undo || v.slips ? `<div class="btns">${v.slips && SLIPS ? `<button class="btn go" type="button" data-sc="slips">${slipsBtn()}</button>` : ""}${v.undo ? `<button class="btn" type="button" data-sc="undo">Undo</button>` : ""}</div>` : ""}</div>`;
      if (v.held && v.held.length)
        h += `<div class="scard bad pop"><b class="big">On hold: not shipped</b><p>${esc(heldWords(v.held.map(findAny).filter(Boolean)))}</p></div>`;
      const pr = v.problem;
      if (pr && findAny(pr.ids[0])) {
        const it = findAny(pr.ids[0]),
          many = pr.ids.length > 1;
        // Worked out again on every draw: the item or the level may have changed on another phone meanwhile.
        const r = RK(pr.L.r.id) || pr.L.r,
          why = it ? misfit(it, pr.L.lv, r.depth) : "",
          head = many
            ? `${pr.ids.length} items can't go in ${secWord(pr.L.r)} ${pr.L.sec}`
            : why === "deep"
              ? `${itemName(it)} is too deep for ${r.name}`
              : why
                ? `${itemName(it)} is too ${why} for ${lvWords(pr.L.lv, true)}`
                : `No room in ${secWord(pr.L.r)} ${pr.L.sec}`,
          body = many
            ? `${locName(pr.L)}: too tall, too heavy, too deep or no room for them. Scan them one at a time to see why.`
            : why === "deep"
              ? `${itemName(it)} is ${Math.min(it.l, it.w)} in on its shorter side, so it won't go in even turned; ${r.name} is ${r.depth} in deep and takes up to ${deepLimit(r.depth)} in.`
              : why === "tall"
                ? `${itemName(it)} is ${it.h} in tall; this level fits up to ${pr.L.lv.clear} in.`
                : why === "heavy"
                  ? `${itemName(it)} weighs ${it.weight.toLocaleString()} lbs; this level takes up to ${pr.L.lv.maxWeight.toLocaleString()} lbs.`
                  : `${locName(pr.L)} is full for this one (${along(it, r)} in along the ${pr.L.r.shelf ? "shelf" : "rack"}).`;
        h += `<div class="scard bad pop"><b class="big">${esc(head)}</b>
    <p>${esc(body)}</p><div class="btns">
    ${pr.alt ? `<button class="btn go" type="button" data-sc="alt">Put it in ${esc(faceName(pr.L.F.id))}, ${esc(lvWords(pr.alt.L.lv))}, ${secWord(pr.L.r)} ${pr.alt.L.sec}</button>` : ""}
    ${why === "deep" && !many ? `<button class="btn go" type="button" data-sc="spot">Find a spot</button>` : `<button class="btn" type="button" data-sc="screen">Choose on screen</button>`}</div></div>`;
      }
    } else if (v.type === "bad")
      h += `<div class="scard bad pop"><b class="big">${esc(v.big)}</b><p>${esc(v.text)}</p></div>`;
    else if (v.type === "floorfull")
      h += `<div class="scard bad pop"><b class="big">${esc(v.text)}</b><p>Put it there anyway if it fits, or choose another floor storage.</p><div class="btns"><button class="btn go" type="button" data-sc="floorany">Put it there anyway</button><button class="btn" type="button" data-sc="floorchoose">Choose another</button></div></div>`;
    else if (v.type === "floornote")
      h += `<div class="scard info pop"><b class="big">${esc(OTHER_NAME)}</b>${noteForm("scan", "Put it here", "", true)}</div>`;
    else if (v.type === "info")
      h += `<div class="scard info pop"><p>${esc(v.text)}</p>${v.undo ? `<div class="btns"><button class="btn" type="button" data-sc="undo">Undo</button></div>` : ""}</div>`;
    else if (v.type === "putdown") {
      const had = findAny(v.had),
        it = findAny(v.id);
      if (had && it)
        h += `<div class="scard info pop"><b class="big">${esc(itemName(had))} ${needsSpot.some(i => i.id === had.id) ? "still needs a spot" : "was put down"}.</b><p>${needsSpot.some(i => i.id === had.id) ? "It's back on the Needs a spot list. " : ""}Now carrying ${esc(itemName(it))}.</p><div class="btns"><button class="btn" type="button" data-sc="both">Carry both</button><button class="btn" type="button" data-sc="okay">OK</button></div></div>`;
    } else if (v.type === "pickadd") {
      const it = findAny(v.id);
      h += `<div class="scard info pop"><b class="big">${esc(itemName(it))} isn't on the pick list</b><p>${esc(placeText(it))}.</p><div class="btns"><button class="btn" type="button" data-sc="pickadd">Add it and mark it picked</button></div></div>`;
    } else if (v.type === "shipped") {
      const it = findAny(v.id);
      h += `<div class="scard info pop"><b class="big">${esc(itemName(it))} was shipped</b><p>${esc(placeText(it))}, from Dock ${it.dock}${slipOfItem(it) ? ` on packing slip ${esc(slipOfItem(it).slip)}` : ""}. If it came back, pick it up and scan where it goes.</p><div class="btns">${slipOfItem(it) ? `<button class="btn" type="button" data-sc="reslip">Print its packing slip</button>` : ""}<button class="btn" type="button" data-sc="unship">It came back: pick it up</button></div></div>`;
    } else if (v.type === "loc") {
      const L = locInfo(parseCode(v.code));
      if (L.err) h += `<div class="scard bad"><p>${esc(L.err)}</p></div>`;
      else {
        const its = ITEMS.filter(
          i => i.rack === L.F.rack && i.side === L.F.side && i.level === L.lv.id && i.at < L.b && i.at + along(i) > L.a,
        ).sort((p, q) => p.at - q.at);
        h += `<div class="scard info pop"><b class="big">${esc(locName(L))}</b><p>${its.length ? `${plural(its.length, "item", "items")} here. Pick one up to move it, or scan an item first and then this label to put it here.` : "Empty. Scan an item first, then this label, to put it here."}</p>${its.length ? `<ul>${its.map(i => itemRow(i, `<button class="btn" type="button" data-carry="${esc(i.id)}">Pick up</button>`)).join("")}</ul>` : ""}<div class="btns"><button class="btn" type="button" data-sc="show" data-code="${esc(v.code)}">Show on the ${L.r.shelf ? "shelf" : "rack"}</button></div></div>`;
      }
    } else if (v.type === "nolabel") {
      const can = numberOf(v.code) >= 0;
      h += `<div class="scard bad pop"><b class="big">No label ${esc(v.code.slice(2))} found</b><p>Check the 4 characters on the label and type them again.${can ? "" : " A code never has I, L, O or U: it's a one or a zero."}</p>${can ? `<div class="btns"><button class="btn" type="button" data-sc="newlabel">It's a new blank label</button></div>` : ""}</div>`;
    } else if (v.type === "blank") {
      const last = lastLink();
      h += `<div class="scard info pop"><b class="big">Blank label ${esc(v.code.slice(2))}</b><p>This label isn't linked to anything yet. What is it on?</p>
   <form class="form" id="newForm" data-code="${esc(v.code)}" novalidate>${last ? `<button class="btn samelast" type="button" data-sc="samelast">↻ Same as last: ${esc(last.customer)} · ${esc(last.job)}${last.type ? `<br>${esc(TYPES[last.type].name)} · ${last.l}×${last.w}×${last.h} in · ${last.weight ? `${last.weight} lb` : "no weight"}` : ""}</button>` : ""}<div class="g2"><label>Customer<input name="customer" list="dlCust" autocomplete="off" maxlength="80" required></label><label>Job<input name="job" list="dlJob" autocomplete="off" maxlength="80" required></label></div><label class="chk"><input type="checkbox" name="unknown"> Unknown item: fill in later</label>${fieldInputs()}<label>Type<select name="type">${Object.entries(
     TYPES,
   )
     .map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`)
     .join("")}</select></label>
   <div class="g3"><label>Length (in)<input name="l" type="number" min="1" max="${MAX_SIZE}" value="40" inputmode="numeric"></label><label>Width (in)<input name="w" type="number" min="1" max="${MAX_SIZE}" value="48" inputmode="numeric"></label><label>Height (in)<input name="h" type="number" min="1" max="${MAX_SIZE}" placeholder="Measure" inputmode="numeric"></label></div>
   ${weightBox("weight", null)}${damageInputs(null)}
   <p class="msg bad" id="newMsg" style="margin:0"></p><div class="btns"><button class="btn go" type="submit">Save and pick it up</button><button class="btn" type="button" data-sc="newcancel">Cancel</button></div></form></div>`;
    }
  }
  // The result of the last scan comes first, then what to scan next.
  const res = h.indexOf('<div class="scard'),
    hand = res < 0 ? h : h.slice(0, res),
    out = res < 0 ? "" : h.slice(res),
    done = v && /^(ok|partial|problem)$/.test(v.type);
  const next =
    v && v.type === "floornote"
      ? ""
      : SC.carry.length
        ? `<p class="prompt">${SC.multi ? "Scan more items, or where they go." : "Now scan where it goes."}</p>`
        : v && v.type === "blank"
          ? ""
          : `<p class="prompt">${SC.task ? taskPrompt() : done ? "Next: scan another item." : "Scan an item, a rack or shelf label, a floor storage label or a dock label."}</p>`;
  h = taskBar() + (done ? out + next + bestSpotCard() + hand : next + bestSpotCard() + hand + out);
  // The new item form stays as it is while its label is the one on screen (standard 23): a second look at the same label
  // or another phone's change must not empty it.
  const form = v && v.type === "blank" && $("#newForm"),
    at = form && form.contains(document.activeElement) ? document.activeElement : null;
  el.innerHTML = h;
  if (form && form.dataset.code === v.code) {
    $("#newForm").replaceWith(form);
    at?.focus({ preventScroll: true });
  }
  renderInHand();
}
// The new item form, once anything in it has been filled in or changed: a scan must not take it away.
export function unsavedForm() {
  const f = SC.view?.type === "blank" && $("#newForm");
  return f &&
    [...f.elements].some(el =>
      el.type === "checkbox"
        ? el.checked
        : el.tagName === "SELECT"
          ? el.selectedIndex > 0
          : el.tagName === "INPUT" && el.value !== el.defaultValue,
    )
    ? f
    : null;
}
// Best spot (UX 3): with one item in hand (Move several off), the first spot Find a spot would offer, worked out again on
// every draw (standard 27). Not while counting or picking, on a blank label's form, or over a card that already offers one.
export function bestSpotFor() {
  const v = SC.view;
  if (SC.carry.length !== 1 || SC.multi || SC.task || (v && /^(blank|floornote|problem|partial)$/.test(v.type)))
    return null;
  const it = findAny(SC.carry[0]);
  if (!it || it.shippedAt) return null;
  return findSpots(dimsOf(it), { n: 1, skip: [it.id] }).list[0] || null;
}
function bestSpotCard() {
  const s = bestSpotFor();
  if (!s) return "";
  const name = s.r.shelf
    ? `${s.r.name} · ${lvWords(s.lv)} · unit ${s.sec}`
    : `${faceName(s.F.id)} · ${lvWords(s.lv)} · bay ${s.sec}`;
  return `<div class="scard best" id="bestSpot"><div class="bestrow"><span><b>Best spot: ${esc(name)}</b><small>${s.head ? `${s.head} in to spare above` : "Fits the height exactly"} · ${esc(s.r.shelf ? cap1(shelfReachWords(s.r)) : whereWords({ rack: s.F.rack, at: s.a, l: s.b - s.a, w: s.b - s.a }))}</small></span><button class="btn go" type="button" data-sc="best">Show</button></div><small>Or scan any rack, shelf or floor storage label.</small></div>`;
}
// What the last blank label linked on this phone was (UX 1): Same as last. Kept: customer, job, type, size and weight, so
// five pallets alike aren't typed five times. Never kept: damage, PO, notes. An older saved value has only customer and job.
export const LAST_LINK = "ns-lastlink";
const wholeIn = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
export function lastLink() {
  try {
    const d = JSON.parse(localStorage.getItem(LAST_LINK) || "null");
    if (!d || !d.customer || !d.job) return null;
    const out = { customer: d.customer, job: d.job };
    if (Object.hasOwn(TYPES, d.type) && [d.l, d.w, d.h].every(n => wholeIn(n, MAX_SIZE)))
      Object.assign(out, {
        type: d.type,
        l: d.l,
        w: d.w,
        h: d.h,
        weight: wholeIn(d.weight, MAX_LBS) ? d.weight : null,
      });
    return out;
  } catch (e) {
    return null;
  }
}
// Customer and Job suggestions (UX 1) from the items in the warehouse, on every form that names them (the blank label's,
// Add item here, Edit details): customers with how many items, and the typed customer's jobs first.
function fillNameLists(cust) {
  const all = inWarehouse(),
    count = new Map(),
    jobs = new Map(),
    c = String(cust || "")
      .trim()
      .toLowerCase();
  for (const i of all) {
    if (i.customer) count.set(i.customer, (count.get(i.customer) || 0) + 1);
    if (!i.job) continue;
    const mine = !c || (i.customer || "").toLowerCase() === c;
    const k = i.job,
      j = jobs.get(k) || { n: 0, mine: false, cust: i.customer || "" };
    j.n++;
    j.mine = j.mine || mine;
    jobs.set(k, j);
  }
  const opt = (v, l) => `<option value="${esc(v)}" label="${esc(l)}"></option>`;
  $("#dlCust").innerHTML = [...count]
    .sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))
    .map(([k, n]) => opt(k, plural(n, "item", "items")))
    .join("");
  const mine = [...jobs].filter(([, j]) => j.mine);
  $("#dlJob").innerHTML = (mine.length ? mine : [...jobs])
    .sort((p, q) => q[1].n - p[1].n || p[0].localeCompare(q[0]))
    .map(([k, j]) => opt(k, `${j.cust ? j.cust + " · " : ""}${plural(j.n, "item", "items")}`))
    .join("");
}
const custBoxOf = el => el.form?.customer || (el.id === "pJob" ? $("#pCust") : null);
export function renderInHand() {
  // On the overview, and over an aisle or a floor storage, where Show leaves someone who is picking.
  for (const pb of document.querySelectorAll(".pickbtn")) {
    pb.textContent =
      (PL.ids.length ? `Pick list · ${PL.ids.filter(id => !findAny(id)?.shippedAt).length}` : "Pick list") +
      (REQS.length ? ` · ${plural(REQS.length, "request", "requests")}` : "");
    pb.classList.toggle("hasreq", REQS.length > 0);
  }
  const n = SC.carry.length,
    b = $("#inhand");
  b.classList.toggle("on", n > 0);
  b.textContent = n
    ? `In hand: ${n === 1 ? itemName(findAny(SC.carry[0]) || { job: "" }) : plural(n, "item", "items")}`
    : "";
  $("#scanFab").textContent = n ? `Scan · ${n} in hand` : "Scan";
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireScanSheet() {
  document.addEventListener("focusin", e => {
    const t = e.target;
    if (t.list && (t.list.id === "dlCust" || t.list.id === "dlJob"))
      fillNameLists(t.list.id === "dlJob" ? custBoxOf(t)?.value : "");
  });
}
