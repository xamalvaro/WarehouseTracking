// The pick list.
import { LAYOUT } from "../../floorplan.js";
import { labelWords } from "../../storage.js";
import * as Sync from "../../sync.js";
import { onFloor, onOther } from "../../model.js";
import { onHold, holdWhy } from "../base/holds.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { BY, WALKS, RK, FC, isShelf, faceOfItem } from "../base/racks-drawn.js";
import { itemName, typeName } from "../base/items.js";
import { ITEMS, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { placeText } from "../base/places.js";
import { SC } from "../base/state.js";
import { persist } from "../data/saving.js";
import { shipItems } from "../items/moves.js";
import { changed } from "../data/redraw.js";
import { OTHER_NAME } from "../base/floor-places.js";
import { openScan, renderInHand } from "../scan/scan-sheet.js";
import { openDlg, closeDlg } from "../base/dialogs.js";
import { reqsHtml, answerReq, askedFor } from "./requests.js";
import { SLIPS, setSlips, printSlips, slipsHtml, printPick } from "./packing-slips.js";
import { afterPicking, listenSaved } from "../truck/plans.js";
import { openTruck } from "../truck/truck-page.js";

export let PL = { ids: [], picked: [] };
// Items on hold (6A) aren't counted to pick: they can't ship until released.
export function pickStats() {
  const its = PL.ids.map(findAny).filter(Boolean),
    sh = its.filter(i => i.shippedAt).length,
    held = its.filter(onHold).length;
  return {
    n: its.length - sh - held,
    picked: its.filter(i => !i.shippedAt && !onHold(i) && PL.picked.includes(i.id)).length,
    shipped: sh,
    held,
  };
}
export const allPicked = t => t.n > 0 && t.picked === t.n;
// Everything is picked and a truck is planned for it (afterPicking): here and in the scanner.
export const afterCard = (after, act) =>
  `<div class="picknext"><small>All picked</small><b class="big">${after.load ? "Load the truck" : "Check the truck plan"}</b><div class="btns"><button class="btn go" type="button" ${act}="load">${after.btn}</button></div></div>`;
// Walking order: walkway by walkway; down one and back up the next, so nobody doubles back.
export function pickOrder(ids) {
  // Loads on the floor come after the walkways, by floor storage letter, then On the floor – other; anything that
  // needs a spot (it can be on the list after an Undo) comes last.
  const wi = it =>
      onFloor(it)
        ? WALKS.length + (onOther(it) ? 91 : it.floor.charCodeAt(0))
        : it.rack
          ? pickGroup(it).startsWith("shelf:")
            ? WALKS.length + 50 // shelves (BA:6) after the walkways, before the floor
            : pickGroup(it) === "lost"
              ? WALKS.length + 99
              : WALKS.findIndex(w => w.id === pickGroup(it))
          : WALKS.length + 100,
    far = it => (it.rack && !onFloor(it) && RK(it.rack) ? RK(it.rack).len - it.at : 0);
  return ids
    .map(findAny)
    .filter(Boolean)
    .sort((a, b) => {
      if (!!a.shippedAt !== !!b.shippedAt) return a.shippedAt ? 1 : -1;
      const wa = wi(a),
        wb = wi(b);
      if (wa !== wb) return wa - wb;
      const da = far(a),
        db = far(b);
      return wa % 2 ? db - da : da - db;
    });
}
// The heading a pick list item comes under: its walkway, its shelf (BA:6), its floor storage, Needs a spot, or Shipped;
// "lost" for an item on a rack or shelf this phone doesn't know.
export const pickGroup = it => {
  if (it.shippedAt) return "ship";
  if (onFloor(it)) return "floor:" + it.floor;
  if (!it.rack) return "spot";
  const f = faceOfItem(it);
  return !f ? "lost" : isShelf(f) ? "shelf:" + it.rack : FC(f).walk;
};
export function pickGroupName(it) {
  const k = pickGroup(it);
  return k === "ship"
    ? "Shipped"
    : k === "spot"
      ? "Needs a spot"
      : onFloor(it)
        ? onOther(it)
          ? OTHER_NAME
          : `Floor ${it.floor}`
        : k === "lost"
          ? "No longer on the map"
          : k.startsWith("shelf:")
            ? RK(it.rack).name
            : `Walkway ${WALKS.find(x => x.id === k).name}`;
}
// Off the list, with its tick and who asked for it. True when it was on it.
export function takeOff(id) {
  const on = PL.ids.includes(id);
  PL.ids = PL.ids.filter(x => x !== id);
  PL.picked = PL.picked.filter(x => x !== id);
  if (PL.asked) delete PL.asked[id];
  return on;
}
export function togglePick(id) {
  const it = findAny(id);
  if (takeOff(id)) {
    toast(`Removed ${itemName(it)} from the pick list.`);
  } else {
    PL.ids.push(id);
    toast(`Added ${itemName(it)} to the pick list (${plural(PL.ids.length, "item", "items")}).`);
  }
  persist();
  renderInHand();
  if (!$("#pick").hidden) renderPick();
}
export const isPicked = id => PL.picked.includes(id);
// Loaded on the truck (loading.js): on the list and picked, so nobody ticks it a second time. A saved plan's item may not
// be on the list yet. Returns what this did, for Back to take back only that: "added", "ticked" or "" (it was picked).
export function pickLoaded(id) {
  const did = !PL.ids.includes(id) ? "added" : PL.picked.includes(id) ? "" : "ticked";
  if (did === "added") PL.ids.push(id);
  PL.picked = [...new Set([...PL.picked, id])];
  return did;
}
export function unpickLoaded(id, did) {
  if (!did || findAny(id)?.shippedAt) return;
  PL.picked = PL.picked.filter(x => x !== id);
  if (did === "added") PL.ids = PL.ids.filter(x => x !== id);
}
export function openPick() {
  Sync.refillSlips();
  listenSaved();
  openDlg("pick");
  renderPick();
}
// Add jobs' suggestions (UX 2): each job with its customer and how many items it has stored, then each customer's
// "Every … item". The words typed still pick: a suggestion only fills the box.
function pickSuggestions() {
  const jobs = new Map(),
    custs = new Map();
  for (const i of [...ITEMS, ...FLOOR_LOADS]) {
    const k = i.job.toLowerCase(),
      j = jobs.get(k) || { job: i.job, customer: i.customer || "", n: 0 };
    j.n++;
    jobs.set(k, j);
    if (i.customer) {
      const c = custs.get(i.customer.toLowerCase()) || { name: i.customer, n: 0 };
      c.n++;
      custs.set(i.customer.toLowerCase(), c);
    }
  }
  return (
    [...jobs.values()]
      .map(
        j =>
          `<option value="${esc(j.job)}" label="${esc([j.customer, plural(j.n, "item", "items")].filter(Boolean).join(" · "))}"></option>`,
      )
      .join("") +
    [...custs.values()]
      .map(
        c =>
          `<option value="${esc(c.name)}" label="Every ${esc(c.name)} item · ${plural(c.n, "item", "items")}"></option>`,
      )
      .join("")
  );
}
export function renderPick() {
  const el = $("#pickBody"),
    its = pickOrder(PL.ids),
    t = pickStats(),
    keep = $("#pickIn")?.value || "",
    msg = $("#pickMsg")?.textContent || "",
    // A request's button keeps the cursor through a redraw (a new request or a change from another phone).
    onRq = document.activeElement?.closest?.("#pickBody [data-rq]"),
    rq = onRq && [onRq.dataset.rq, onRq.dataset.id];
  let h =
    slipsHtml() +
    reqsHtml() +
    `<form class="codeform" id="pickAdd" style="margin-top:0"><input id="pickIn" autocomplete="off" list="pickJobs" placeholder="Add a job or customer" aria-label="Jobs or customers to add, separated by commas"><button class="btn" type="submit">Add</button><datalist id="pickJobs">${pickSuggestions()}</datalist></form><p class="msg" id="pickMsg" aria-live="polite"></p>`;
  // Saved truck plans (TP:6), always: loading one puts its items on this list, and going on with it must stay one tap.
  const plans = `<button class="btn" type="button" data-pk="plans">Saved truck plans</button>`;
  if (!its.length)
    h += `<p class="legend">The list is empty. Add a job or customer above, or open an item and tap <b>Add to pick list</b>.</p><div class="btns">${plans}</div>`;
  else {
    const after = allPicked(t) && afterPicking(),
      load = after?.load;
    h += `<div class="ctbar"><b>${plural(t.n, "item", "items")} to pick</b><span>${t.picked} picked${t.shipped ? ` · ${t.shipped} shipped` : ""}</span><div class="prog"><i style="width:${((t.picked / Math.max(1, t.n)) * 100).toFixed(1)}%"></i></div></div>${load ? afterCard(after, "data-pk") : ""}
  <div class="btns"><button class="btn${load ? "" : " go"}" type="button" data-pk="scan">Scan to pick</button><button class="btn" type="button" data-pk="print">Print pick list</button>${t.n ? `<button class="btn" type="button" data-pk="truck">Plan truck</button>` : ""}${plans}<button class="btn" type="button" data-pk="clear">Clear list</button></div>`;
    let w = null;
    const said = new Set(); // requests whose note is written out above: on their other items it is cut to one line
    h +=
      `<ul class="ctlist">` +
      its
        .map(it => {
          const wk = pickGroup(it),
            head = wk !== w ? ((w = wk), `<li class="cthead">${esc(pickGroupName(it))}</li>`) : "",
            held = onHold(it),
            pk = PL.picked.includes(it.id) && !held,
            { name: by, note } = askedFor(it.id),
            again = said.has(by + note);
          said.add(by + note);
          return (
            head +
            `<li class="${it.shippedAt ? "done" : held ? "held" : pk ? "here" : ""}"><label class="chk"><input type="checkbox" data-pk="tick" data-id="${esc(it.id)}"${pk || it.shippedAt ? " checked" : ""}${it.shippedAt || held ? " disabled" : ""}><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}${held ? ` <span class="holdtag">On hold: ${esc(holdWhy(it))}</span>` : ""}${by ? ` <span class="reqtag">Requested by ${esc(by)}</span>` : ""}${note ? `<span class="reqsaid${again ? " again" : ""}">“${esc(note)}”</span>` : ""}<small>${esc(placeText(it))} · label ${esc(labelWords(it.code))}</small></span></label><button class="xbtn" type="button" data-pk="rm" data-id="${esc(it.id)}" aria-label="Remove ${esc(itemName(it))} from the list">✕</button></li>`
          );
        })
        .join("") +
      `</ul>`;
    const ready = its.filter(i => !i.shippedAt && !onHold(i) && PL.picked.includes(i.id)).length;
    if (t.held)
      h += `<p class="msg bad">${plural(t.held, "item is", "items are")} on hold: ${t.held === 1 ? "it can't" : "they can't"} be picked or shipped until an admin releases ${t.held === 1 ? "it" : "them"}.</p>`;
    const docks = LAYOUT.filter(o => o.kind === "dock");
    if (ready && !docks.length)
      h += `<p class="msg bad">Your floor plan has no dock yet, so nothing can ship. An admin adds one in Edit floor plan.</p>`;
    else if (ready)
      h += `<div class="shipbar"><label>Ship from<select id="pickDock">${docks
        .map((_, k) => `<option value="${k + 1}">Dock ${k + 1}</option>`)
        .join(
          "",
        )}</select></label><button class="btn${load ? "" : " go"}" type="button" data-pk="ship">Ship ${plural(ready, "picked item", "picked items")}</button></div>`;
    if (t.shipped)
      h += `<div class="btns" style="margin-top:10px"><button class="btn" type="button" data-pk="clearshipped">Clear shipped from the list</button></div>`;
  }
  el.innerHTML = h;
  $("#pickIn").value = keep;
  $("#pickMsg").textContent = msg;
  if (rq) $(`#pickBody [data-rq="${rq[0]}"][data-id="${CSS.escape(rq[1])}"]`)?.focus({ preventScroll: true });
}
export function pickDock(n) {
  const ids = PL.picked.filter(id => {
    const it = findAny(id);
    return it && !it.shippedAt && (it.rack || onFloor(it)) && !onHold(it);
  });
  if (!ids.length || !BY["D" + n]) return false;
  const moved = shipItems(ids, n);
  SC.view = {
    type: "ok",
    big: `Shipped ${moved.length > 1 ? plural(moved.length, "picked item", "picked items") : itemName(findAny(moved[0].id))}`,
    text: `from Dock ${n}.`,
    undo: true,
    slips: true,
  };
  changed();
  return true;
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePickList() {
  $("#pick").addEventListener("submit", e => {
    if (e.target.id !== "pickAdd") return;
    e.preventDefault();
    // Jobs or customers as typed, split at commas. A job adds every item stored for it (UX 2: it used to add only the
    // first); "4102" also finds the older "Job 4102". A customer's name adds every item stored for that customer.
    const nums = $("#pickIn")
        .value.split(/[,;\n]/)
        .map(x => x.trim())
        .filter(Boolean),
      stored = [...ITEMS, ...FLOOR_LOADS],
      add = [],
      miss = [],
      dup = [];
    let n = 0;
    nums.forEach(w => {
      const t = w.toLowerCase().replace(/^job\s*/, ""),
        its = stored.filter(
          i => [t, "job " + t].includes(i.job.toLowerCase()) || (i.customer || "").toLowerCase() === w.toLowerCase(),
        ),
        fresh = its.filter(i => !PL.ids.includes(i.id));
      if (!its.length) miss.push(w);
      else if (!fresh.length) dup.push(w);
      else {
        fresh.forEach(i => PL.ids.push(i.id));
        n += fresh.length;
        add.push(w);
      }
    });
    $("#pickIn").value = "";
    persist();
    renderInHand();
    renderPick();
    $("#pickMsg").className = "msg " + (miss.length ? "bad" : "ok");
    $("#pickMsg").textContent = nums.length
      ? [
          add.length ? `Added ${plural(n, "item", "items")} for ${add.join(", ")}.` : "",
          dup.length ? `Already on the list: ${dup.join(", ")}.` : "",
          miss.length ? `Not on any rack or the floor: ${miss.join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "Type one or more jobs or customers.";
    $("#pickIn").focus();
  });
  $("#pick").addEventListener("change", e => {
    const c = e.target.closest('[data-pk="tick"]');
    if (!c) return;
    const id = c.dataset.id;
    PL.picked = c.checked ? [...new Set([...PL.picked, id])] : PL.picked.filter(x => x !== id);
    persist();
    renderPick();
    $(`#pickBody [data-pk="tick"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  });
  $("#pick").addEventListener("click", e => {
    const q = e.target.closest("[data-rq]");
    if (q) return answerReq(q.dataset.id, q.dataset.rq);
    const b = e.target.closest("[data-pk]");
    if (!b || b.dataset.pk === "tick") return;
    const a = b.dataset.pk,
      id = b.dataset.id;
    if (a === "scan") {
      closeDlg("pick");
      SC.task = "pick";
      openScan({ camera: true });
      return;
    }
    if (a === "truck") return openTruck();
    if (a === "load") return openTruck({ load: true });
    if (a === "plans") return openTruck({ plans: true });
    if (a === "rm") takeOff(id);
    if (a === "clear") {
      if (!confirm("Clear the whole pick list?")) return;
      PL = { ids: [], picked: [], asked: {} };
    }
    if (a === "clearshipped") {
      PL.ids = PL.ids.filter(x => !findAny(x)?.shippedAt);
      PL.picked = PL.picked.filter(x => PL.ids.includes(x));
    }
    if (a === "print") {
      printPick();
      return;
    }
    if (a === "ship") {
      const n = +$("#pickDock").value,
        ids = PL.picked.filter(x => {
          const it = findAny(x);
          return it && !it.shippedAt && !onHold(it);
        });
      const moved = shipItems(ids, n);
      if (!moved.length) return renderPick();
      changed();
      toast(`Shipped ${plural(moved.length, "item", "items")} from Dock ${n}.`, { undo: true });
      // The packing slips are offered at the top of the list (slipsHtml).
      renderPick();
      $('#pickBody [data-pk="slips"]')?.focus({ preventScroll: true });
      return;
    }
    if (a === "slips" && SLIPS) return printSlips(SLIPS.recs);
    if (a === "slip" && SLIPS && SLIPS.recs[+b.dataset.k]) return printSlips([SLIPS.recs[+b.dataset.k]]);
    if (a === "slipsdone") setSlips(null);
    persist();
    renderInHand();
    renderPick();
  });
}
