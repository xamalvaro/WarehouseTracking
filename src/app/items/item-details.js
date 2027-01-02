// An item's history, damage, hold (6A) and Edit details.
import { SLOTS } from "../../fields.js";
import {
  MAX_SIZE,
  cleanDamage,
  DAMAGE_MAX,
  groupHolds,
  holdKey,
  HOLD_MAX,
  HOLD_REASONS,
  cleanHold,
} from "../../model.js";
import { ME, $, esc, plural, toast } from "../base/dom.js";
import { labelWords } from "../../storage.js";
import { RK, faceOfItem } from "../base/racks-drawn.js";
import {
  along,
  weightIn,
  SIZE_ERR,
  WEIGHT_ERR,
  FIELD_KEYS,
  fieldsFrom,
  itemName,
  cap1,
  itemFields,
  problems,
  when,
} from "../base/items.js";
import { ITEMS, findAny } from "../base/item-lists.js";
import { st } from "../base/state.js";
import { renderSide } from "../aisle/aisle.js";
import { whereText, parseCode } from "../base/places.js";
import { ADMIN } from "../data/from-server.js";
import { typing, changed } from "../data/redraw.js";
import { freeAt } from "./moves.js";
import { askCustomer } from "./customer-name.js";
import { flagWhat } from "./flag.js";
import { FD, renderFloor } from "./floor-load-popup.js";
import { PIN_WORDS } from "../map/pins.js";
import { inWarehouse } from "../lists/storage-report.js";
import { HOLDS, setHolds, holdsOn, holdAllName, onHold } from "../base/holds.js";
import * as Sync from "../../sync.js";
import { PL, renderPick } from "../lists/pick-list.js";
import { COMPANY } from "../base/company-now.js";

export function addHist(it, from, how) {
  (it.hist = it.hist || []).push({ from, to: whereText(it), by: ME(), t: Date.now(), how });
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
}
export const HIST_MAX = 50;
export function histHtml(it) {
  const H = (it.hist || []).slice().reverse();
  return `<h4 class="hh">History</h4><ul class="hist">${H.slice(0, 5)
    .map(h =>
      h.how === "details"
        ? `<li>Details changed<small>${esc(h.what || "")}${h.what ? " · " : ""}${esc(h.by)}, ${when(h.t)}</small></li>`
        : h.how === "import"
          ? `<li>Imported${h.to && h.to !== "Needs a spot" ? ` to ${esc(h.to)}` : ""}<small>from ${esc(h.from)} · ${esc(h.by)}, ${when(h.t)}</small></li>`
          : h.how === "seen"
            ? `<li>Still here, ${esc(h.what || "")}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
            : h.how === "pin"
              ? `<li>${PIN_WORDS[h.what] || "Pin moved"}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
              : h.how === "damage"
                ? `<li>${esc(damageWhat(h))}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
                : h.how === "hold"
                  ? `<li>${esc(holdWhat(h))}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
                  : h.how === "flag"
                    ? `<li>${esc(flagWhat(h))}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
                    : `<li>${h.how === "ship" ? "Shipped" : `Moved to <b>${esc(h.to)}</b>`}<small>from ${esc(h.from)} · ${esc(h.by)}, ${when(h.t)}${h.how === "scan" ? " · scanned" : ""}</small></li>`,
    )
    .join(
      "",
    )}${H.length > 5 ? `<li><small>and ${plural(H.length - 5, "earlier move", "earlier moves")}</small></li>` : ""}${H.length ? "" : `<li>Put here<small>${esc(it.by)}, ${when(it.t)}</small></li>`}</ul>`;
}
// Damaged on arrival (7A): a tick and a few words of what was damaged, on the blank label's form and in Edit details.
// The words box shows once ticked (damageToggle); it never takes the cursor on its own, so a scan can't land in it.
export const DAMAGE_ERR = "Say what's damaged, or untick Damaged on arrival.";
export const damageInputs = v =>
  `<label class="chk"><input type="checkbox" name="dmg"${v ? " checked" : ""}> Damaged on arrival</label><label class="dmgwhy"${v ? "" : " hidden"}>What's damaged<input name="damage" autocomplete="off" maxlength="${DAMAGE_MAX}" placeholder="Corner crushed, wrap torn" value="${esc(v || "")}"></label>`;
// The words from a form: "" when not ticked, null when ticked with nothing said.
export const damageIn = f => (!f.dmg.checked ? "" : cleanDamage(f.damage.value) || null);
// In an item's details and a load's pop-up.
export const damageBox = it =>
  it && it.damage ? `<div class="dmgbox"><b>Damaged on arrival</b> ${esc(it.damage)}</div>` : "";
// ---- hold (6A) ----
// An admin puts an item on hold with a reason (Unpaid, Damaged, Customer asked, or their own words), from the item's
// details or a load's pop-up, or everything of its customer or job at once (group holds); the pick list, Ship and dock labels leave it until an admin releases it. Everyone sees
// the box saying why; only admins see the buttons (the database refuses anyone else: keepsHold).
// HOLDF: the item whose hold form is open here, and what is typed in it (kept through a redraw from another phone).
let HOLDF = null;
const holdHist = what => ({ how: "hold", what: what || "", by: ME(), t: Date.now(), from: "", to: "" });
export const holdWhat = h => (h.what ? `Put on hold: ${h.what}` : "Hold released");
// The box saying why, and Release hold: the top of the item's details and of a load's pop-up.
export function holdHtml(it) {
  if (!it || it.shippedAt) return "";
  const h = (it.hist || []).filter(x => x.how === "hold").pop(),
    box = it.hold
      ? `<div class="holdbox"><b>On hold</b> ${esc(it.hold)}${h && h.what ? `<small>${esc(h.by)}, ${when(h.t)}. It can't be picked or shipped until it is released.</small>` : ""}</div>`
      : "";
  const boxes =
    box +
    holdsOn(it)
      .map(g => groupBox(g))
      .join("");
  return it.hold && ADMIN
    ? `${boxes}<div class="btns"><button class="btn go" type="button" data-hold="release" data-id="${esc(it.id)}">Release hold</button></div>`
    : boxes;
}
// Put on hold, or its form once it was pressed (admins only): under More in an item's details, as it is used less than
// the item's place is read, and under the box in a load's pop-up, which has no More.
export function holdAddHtml(it) {
  if (!ADMIN || !it || it.shippedAt) return "";
  if (HOLDF && HOLDF.id === it.id) {
    const reasons = [...HOLD_REASONS],
      scopes = holdScopes(it);
    if (it.damage && !reasons.includes(`Damaged: ${it.damage}`)) reasons[1] = cleanHold(`Damaged: ${it.damage}`);
    // What was picked, or the first still to hold (another admin may have put one on meanwhile).
    const at = scopes.find(x => x.v === HOLDF.scope) || scopes[0];
    if (at)
      return `<form class="form holdform" data-holdform="${esc(it.id)}" novalidate>${
        scopes.length > 1
          ? `<fieldset class="holdscope"><legend>What to hold</legend>${scopes.map(x => `<label class="chk"><input type="radio" name="scope" value="${esc(x.v)}"${x === at ? " checked" : ""}><span>${esc(x.words)}${x.n ? `<small>${plural(x.n, "item", "items")} now, and any that arrive later</small>` : ""}</span></label>`).join("")}</fieldset>`
          : `<input type="hidden" name="scope" value="${esc(at.v)}">`
      }<label>Why is it on hold?<input name="hold" autocomplete="off" maxlength="${HOLD_MAX}" placeholder="Unpaid" value="${esc(HOLDF.draft)}"></label><div class="btns notes">${reasons.map(r => `<button class="btn" type="button" data-holdpick="${esc(r)}">${esc(r)}</button>`).join("")}</div><p class="msg bad" style="margin:0" aria-live="polite">${esc(HOLDF.err || "")}</p><div class="btns"><button class="btn go" type="submit">Put on hold</button><button class="btn" type="button" data-hold="cancel">Cancel</button></div></form>`;
  }
  return holdScopes(it).length
    ? `<button class="btn" type="button" data-hold="open" data-id="${esc(it.id)}">${it.hold || holdsOn(it).length ? "Hold more" : "Put on hold"}</button>`
    : "";
}
// What an admin can still put on hold from this item: the item itself, its job, or everything of its customer (ADR 0033).
function holdScopes(it) {
  const all = inWarehouse(),
    group = job => {
      const h = { customer: tidy(it.customer), ...(job ? { job } : {}) },
        key = holdKey(h.customer, job);
      return (
        !HOLDS[key] && {
          v: key,
          h,
          key,
          words: cap1(holdAllName(h)),
          n: all.filter(i => groupHolds({ [key]: h }, i).length).length,
        }
      );
    };
  return [
    !it.hold && { v: "item", words: `Only this item, label ${labelWords(it.code)}` },
    tidy(it.customer) && tidy(it.job) && group(tidy(it.job)),
    tidy(it.customer) && group(""),
  ].filter(Boolean);
}
const tidy = v =>
  String(v || "")
    .replace(/\s+/g, " ")
    .trim();
// A group hold's box, with Release for admins: on each of its items, and at the top of the Storage report.
export const groupBox = h =>
  `<div class="holdbox"><b>On hold</b> ${esc(cap1(holdAllName(h)))}: ${esc(h.why)}<small>${esc(h.by)}, ${when(h.t)}. ${h.job ? "Nothing for this job" : "Nothing of theirs"} can be picked or shipped until it is released, items that arrive later too.</small>${ADMIN ? `<div class="btns"><button class="btn" type="button" data-holdall="${esc(holdKey(h.customer, h.job))}">Release ${esc(holdAllName(h))}</button></div>` : ""}</div>`;
function setGroupHold({ h, key, n }, why) {
  const hold = { ...h, why, by: ME(), t: Date.now() };
  setHolds({ ...HOLDS, [key]: hold });
  Sync.saveHold(key, hold);
  PL.picked = PL.picked.filter(id => !onHold(findAny(id)));
  HOLDF = null;
  changed();
  toast(`${cap1(holdAllName(h))} is on hold: ${why}. ${plural(n, "item", "items")} now, and any that arrive later.`);
}
function releaseGroup(key) {
  const h = HOLDS[key];
  if (!ADMIN || !h) return;
  const { [key]: _gone, ...rest } = HOLDS,
    mine = inWarehouse().filter(i => groupHolds({ [key]: h }, i).length);
  setHolds(rest);
  Sync.saveHold(key, null);
  changed();
  const still = mine.filter(onHold).length;
  toast(
    `Released ${holdAllName(h)}.${still ? ` ${plural(still, "item stays", "items stay")} on hold for another reason.` : ""}`,
  );
}
// Draws the item's details and a load's pop-up again, wherever this item shows.
function holdRedraw(id, focus) {
  if (st.sel === id && st.mode === "item") renderSide();
  if (!$("#floorDlg").hidden && FD.mode === "load") renderFloor();
  if (!$("#pick").hidden && !typing($("#pickbox"))) renderPick();
  if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
}
// The form or a hold is done with: the cursor goes to Put on hold or Hold more, or to More where that is out of sight,
// and to Release hold only when there is nothing else (at the top, maybe out of sight, Enter would release it unseen).
function holdDone(id) {
  holdRedraw(id);
  ['[data-hold="open"]', '#side [data-act="more"]', "[data-hold]"]
    .map(q => [...document.querySelectorAll(q)].find(x => x.offsetParent))
    .find(Boolean)
    ?.focus({ preventScroll: true });
}
// "Label 0C1S (Harbor Glass · Pier 9)": a hold is on one item, so its words never sound like the whole job.
export const labelName = (it, label = "Label") => `${label} ${labelWords(it.code)} (${itemName(it)})`;
function setHold(it, why) {
  if (!ADMIN || !it || it.shippedAt) return;
  it.hold = why || null; // released to null, never deleted (keepsHold)
  it.hist = it.hist || [];
  it.hist.push(holdHist(why));
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  if (why) PL.picked = PL.picked.filter(x => x !== it.id);
  HOLDF = null;
  changed();
  toast(why ? `${labelName(it)} is on hold: ${why}.` : `Released the hold on ${labelName(it, "label")}.`);
}
// Its history line: "Marked damaged: Corner crushed", or "Damage mark cleared".
export const damageHist = what => ({ how: "damage", what: what || "", by: ME(), t: Date.now(), from: "", to: "" });
export const damageWhat = h => (h.what ? `Marked damaged: ${h.what}` : "Damage mark cleared");
// Edit details: only the fields that changed are saved (sync.js sends just those), and the change goes in the history.
const DETAIL_NAMES = {
  customer: "customer",
  job: "job",
  po: "PO",
  itemNo: "item #",
  type: "type",
  l: "size",
  w: "size",
  h: "size",
  weight: "weight",
  note: "notes",
  unknown: "unknown",
};
// A detail's name in the history: an own field by its name now ("BOL").
const detailName = k => DETAIL_NAMES[k] || (COMPANY.fields.own.find(f => f.id === k) || { name: "details" }).name;
// Changing the size or weight doesn't move it: say so if it no longer fits where it stands.
function misfitSay(it) {
  const bad = problems(it).find(x => /^Too (tall|heavy|deep)/.test(x));
  return bad ? ` ${bad}: move it.` : "";
}
export function saveDetails(form) {
  const it = ITEMS.find(i => i.id === st.sel),
    msg = $("#detMsg");
  if (!it) return;
  const v = itemFields(
    { customer: form.customer.value, job: form.job.value, ...fieldsFrom(form) },
    { unknown: !!it.unknown, needCustomer: !!it.customer },
  );
  if (v.err) {
    msg.textContent = v.err;
    form[v.miss[0]].focus();
    return;
  }
  const d = {
    ...v.f,
    type: form.type.value,
    l: Math.round(+form.l.value),
    w: Math.round(+form.w.value),
    h: Math.round(+form.h.value),
    note: form.note.value.trim().slice(0, 300),
  };
  if ([d.l, d.w, d.h].some(x => !(x >= 1 && x <= MAX_SIZE))) {
    msg.textContent = SIZE_ERR;
    return;
  }
  const wt = weightIn(form.weight);
  if (Number.isNaN(wt)) {
    msg.textContent = WEIGHT_ERR;
    form.weight.focus();
    return;
  }
  if (wt !== null) d.weight = wt;
  const dmg = damageIn(form);
  if (dmg === null) {
    msg.textContent = DAMAGE_ERR;
    form.damage.focus();
    return;
  }
  d.damage = dmg;
  // A bigger footprint must still fit where it stands.
  const wd = along(d, RK(it.rack));
  if (wd > along(it) && freeAt(faceOfItem(it), it.level, it.at, RK(it.rack).len, wd, [it.id]) !== it.at) {
    msg.textContent = `At ${wd} in along the ${RK(it.rack)?.shelf ? "shelf" : "rack"} it would overlap the next item or run past the end. Move it first, then change the size.`;
    return;
  }
  // Only the fields the form showed: one turned off (What you track) keeps what the item has.
  const shown = FIELD_KEYS.filter(k => form[k] && form[k].tagName === "INPUT"),
    keys = ["customer", "job", ...shown, "type", "l", "w", "h", "weight", "note", "unknown", "damage"],
    base = st.detBase && st.detBase.id === it.id ? st.detBase : it,
    changedKeys = keys.filter(
      k => (d[k] ?? "") !== (base[k] ?? "") && !(k === "po" && d.po === "" && base.po === "None"),
    );
  if (!changedKeys.length) {
    st.mode = "item";
    renderSide();
    return;
  }
  if (changedKeys.includes("customer") && askCustomer(form.customer, it.id, () => form.requestSubmit())) return;
  for (const k of keys) {
    if (!changedKeys.includes(k)) continue;
    if (k === "damage")
      it.damage = d.damage || null; // cleared to null, never deleted (keepsDamage)
    else if (d[k] === undefined || d[k] === "") {
      if (k === "job" || k === "po" || k === "note") it[k] = "";
      else delete it[k];
    } else it[k] = d[k];
  }
  // The damage mark has its own history line (7A), saying what was damaged; the rest are "Details changed".
  const rest = changedKeys.filter(k => k !== "damage"),
    what = [...new Set(rest.map(detailName))].join(", "),
    said = [what, changedKeys.includes("damage") && (d.damage ? "marked damaged" : "damage mark cleared")]
      .filter(Boolean)
      .join(", ");
  // An own field emptied is named in `cleared`: the database lets it go only then (keepsOwn in firestore.rules).
  const cleared = rest.filter(k => SLOTS.includes(k) && !(k in it));
  it.hist = it.hist || [];
  if (rest.length)
    it.hist.push({
      how: "details",
      what,
      by: ME(),
      t: Date.now(),
      from: "",
      to: "",
      ...(cleared.length ? { cleared } : {}),
    });
  if (changedKeys.includes("damage")) {
    it.hist.push(damageHist(d.damage));
    // Newly marked, it goes under Needs attention; unticked, it leaves, unless it was flagged for something else too.
    if (d.damage && !base.damage) it.flag = true;
    else if (!d.damage && !it.note) it.flag = false;
  }
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  st.mode = "item";
  changed();
  toast(`Saved ${itemName(it)}: ${said}${rest.length ? " changed" : ""}.${misfitSay(it)}`);
}

// A weight entered away from Edit details, for an item that had none (the truck page, WD:3): saved as Edit details does.
// Returns what its toast adds when it is too heavy for where it stands, or "".
export function saveWeight(it, lbs) {
  it.weight = lbs;
  it.hist = it.hist || [];
  it.hist.push({ how: "details", what: DETAIL_NAMES.weight, by: ME(), t: Date.now(), from: "", to: "" });
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  changed();
  return misfitSay(it);
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireItemDetails() {
  document.addEventListener("change", e => {
    if (e.target.name !== "dmg" || !e.target.form) return;
    const why = e.target.form.querySelector(".dmgwhy");
    if (why) why.hidden = !e.target.checked;
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-hold], [data-holdpick]");
    if (!b) return;
    if (b.dataset.holdpick !== undefined) {
      const f = b.closest("form");
      f.hold.value = b.dataset.holdpick;
      HOLDF.draft = f.hold.value;
      f.querySelector('button[type="submit"]').focus({ preventScroll: true });
      return;
    }
    const id = b.dataset.id || b.closest("[data-holdform]")?.dataset.holdform || HOLDF?.id,
      it = findAny(id);
    if (b.dataset.hold === "open") HOLDF = { id, draft: "", err: "", scope: "item" };
    else if (b.dataset.hold === "cancel") HOLDF = null;
    else if (b.dataset.hold === "release") setHold(it, "");
    if (b.dataset.hold === "open") holdRedraw(id, "[data-holdform] [data-holdpick]");
    else holdDone(id);
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-holdall]");
    if (b) releaseGroup(b.dataset.holdall);
  });
  document.addEventListener("input", e => {
    if (e.target.name === "scope" && e.target.form?.dataset.holdform && HOLDF) HOLDF.scope = e.target.value;
    if (e.target.name === "hold" && e.target.form?.dataset.holdform && HOLDF) HOLDF.draft = e.target.value;
  });
  document.addEventListener(
    "submit",
    e => {
      const f = e.target.closest("[data-holdform]");
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      const it = findAny(f.dataset.holdform),
        why = cleanHold(f.hold.value);
      // A scanner gun types into the box with the cursor: a label's code isn't a reason (standard 22).
      if (!why || parseCode(why)) {
        HOLDF.err = why ? "That's a label, not a reason. Say why it's on hold." : "Say why it's on hold, like Unpaid.";
        holdRedraw(it.id, '[data-holdform] [name="hold"]');
        return;
      }
      // What the form showed is what is held: gone from it meanwhile (another admin held it), the form says so.
      const at = holdScopes(it).find(x => x.v === f.scope.value);
      if (!at) {
        HOLDF.err = "Another admin just put that on hold. Check what is still to hold.";
        holdRedraw(it.id, "[data-holdform] [data-holdpick]");
        return;
      }
      if (at.h) setGroupHold(at, why);
      else setHold(it, why);
      holdDone(it.id);
    },
    true,
  );
}
