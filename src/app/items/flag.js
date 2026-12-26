// Flag needs attention: asks why, in an item's details (under More) and a load's pop-up.
import { cleanFlag, FLAG_MAX, FLAG_REASONS, noteFlagged, noteUnflagged } from "../../model.js";
import { ME, $, esc } from "../base/dom.js";
import { findAny } from "../base/item-lists.js";
import { parseCode } from "../base/places.js";
import { st } from "../base/state.js";
import { renderSide } from "../aisle/aisle.js";
import { ADMIN } from "../data/from-server.js";
import { changed } from "../data/redraw.js";
import { FD, renderFloor } from "./floor-load-popup.js";
import { HIST_MAX } from "./item-details.js";

// The item whose form is open here, and what is typed in it (kept through a redraw from another phone).
let FLAGF = null;
// Its history line, which also says who flagged it.
export const flagWhat = h => (h.what ? `Flagged: ${h.what}` : "Attention flag cleared");
// A flag on an item damaged on arrival is cleared by an admin (a claim may depend on it); the damage mark itself stays.
export const mayClear = it => ADMIN || !it.flag || !it.damage;
// The button, or the form once it was pressed.
export function flagHtml(it) {
  if (it.flag)
    return !mayClear(it)
      ? `<p class="legend flagadmin">Damaged on arrival: an admin clears the attention flag.</p>`
      : `<button class="btn" type="button" data-flag="clear" data-id="${esc(it.id)}">Clear attention flag</button>`;
  if (FLAGF?.id !== it.id)
    return `<button class="btn" type="button" data-flag="open" data-id="${esc(it.id)}">Flag needs attention</button>`;
  return `<form class="form flagform" data-flagform="${esc(it.id)}" novalidate><b>Why does it need attention?</b><div class="btns notes">${FLAG_REASONS.map(r => `<button class="btn" type="button" data-flagpick="${esc(r)}">${esc(r)}</button>`).join("")}</div><label>Something else<input name="flagwhy" autocomplete="off" maxlength="${FLAG_MAX}" value="${esc(FLAGF.draft)}"></label><p class="msg bad" style="margin:0" aria-live="polite">${esc(FLAGF.err)}</p><div class="btns"><button class="btn go" type="submit">Flag it</button><button class="btn" type="button" data-flag="cancel">Cancel</button></div></form>`;
}
function redraw(focus) {
  if (st.view === "av") renderSide();
  if (!$("#floorDlg").hidden && FD.mode === "load") renderFloor();
  if (focus) document.querySelector(focus)?.focus();
}
// Opens the form (also from the aisle view's quick menu, which opens the item's details first).
export function openFlag(id) {
  FLAGF = { id, draft: "", err: "" };
  redraw("[data-flagform] [data-flagpick]");
}
export const clearFlag = id => setFlag(findAny(id), "");
function setFlag(it, why) {
  const last = (it.hist || []).filter(h => h.how === "flag").pop();
  it.flag = !!why;
  it.note = why ? noteFlagged(it.note, why) : noteUnflagged(it.note, last?.what);
  (it.hist = it.hist || []).push({ how: "flag", what: why, by: ME(), t: Date.now(), from: "", to: "" });
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  FLAGF = null;
  changed();
  document.querySelector(`[data-flag][data-id="${CSS.escape(it.id)}"]`)?.focus({ preventScroll: true });
}

// Taps and typing. Called by src/app.js.
export function wireFlag() {
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-flag], [data-flagpick]");
    if (!b) return;
    if (b.dataset.flag === "open") return openFlag(b.dataset.id);
    const it = findAny(b.dataset.id || b.closest("[data-flagform]")?.dataset.flagform);
    if (b.dataset.flag === "cancel") {
      FLAGF = null;
      redraw(it && `[data-flag][data-id="${CSS.escape(it.id)}"]`);
    } else if (it) setFlag(it, b.dataset.flagpick || "");
  });
  document.addEventListener("input", e => {
    if (e.target.name === "flagwhy" && FLAGF) FLAGF.draft = e.target.value;
  });
  document.addEventListener("submit", e => {
    const f = e.target.closest("[data-flagform]");
    if (!f) return;
    e.preventDefault();
    const it = findAny(f.dataset.flagform),
      why = cleanFlag(f.flagwhy.value);
    if (!it) return;
    // A scanner gun types into the box with the cursor: a label's code isn't a reason (standard 22).
    if (why && !parseCode(why)) return setFlag(it, why);
    FLAGF.err = why ? "That's a label, not a reason. Say what's wrong." : "Say what's wrong, or pick one above.";
    redraw('[data-flagform] [name="flagwhy"]');
  });
}
