// The Needs a spot card on the overview.
import { $, esc, toast } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { needsSpot, findAny } from "../base/item-lists.js";
import { deleteNeedsSpot, mayDelete, ago } from "../items/moves.js";
import { openSpot } from "../items/find-spot.js";
import { openFloor } from "../items/floor-load-popup.js";

// One row per item that has a label but isn't on a rack yet. Tapping a row offers Find a spot and, to whoever may, Delete.
export const NS = { open: null };
export function renderNeedsSpot() {
  const card = $("#nsCard"),
    list = needsSpot.slice().sort((a, b) => (b.addedAt || b.t) - (a.addedAt || a.t));
  if (NS.open && !list.some(i => i.id === NS.open)) NS.open = null;
  card.hidden = !list.length;
  $("#nsCount").textContent = list.length ? `· ${list.length}` : "";
  const had = document.activeElement && $("#nsList").contains(document.activeElement) ? document.activeElement : null,
    refocus =
      had &&
      (had.dataset.ns
        ? `[data-ns="${CSS.escape(had.dataset.ns)}"]`
        : had.dataset.nsdo
          ? `[data-nsdo="${had.dataset.nsdo}"]`
          : "");
  $("#nsList").innerHTML = list
    .map(i => {
      const open = NS.open === i.id;
      return `<li><button type="button" data-ns="${esc(i.id)}" aria-expanded="${open}"><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${i.addedAt ? `${i.hist && i.hist[0] && i.hist[0].how === "import" ? "imported" : "linked"} ${ago(i.addedAt)}` : `by ${esc(i.by)}`} · label ${esc(i.code.slice(2))}</small></button>${
        open
          ? `<div class="btns nsbtns"><button class="btn go" type="button" data-nsdo="spot">Find a spot</button><button class="btn" type="button" data-nsdo="floor">Put on the floor</button>${mayDelete(i) ? `<button class="btn" type="button" data-nsdo="del">Delete</button>` : ""}</div>`
          : ""
      }</li>`;
    })
    .join("");
  if (refocus) {
    const b = $("#nsList").querySelector(refocus);
    if (b) b.focus({ preventScroll: true });
  }
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireNeedsSpot() {
  $("#nsList").addEventListener("click", e => {
    const row = e.target.closest("[data-ns]");
    if (row) {
      NS.open = NS.open === row.dataset.ns ? null : row.dataset.ns;
      renderNeedsSpot();
      return;
    }
    const b = e.target.closest("[data-nsdo]"),
      it = b && NS.open && findAny(NS.open);
    if (!it) return;
    if (b.dataset.nsdo === "spot") return openSpot(it.id);
    if (b.dataset.nsdo === "floor") return openFloor([it.id], "choose");
    if (!confirm(`Delete ${itemName(it)} (label ${it.code.slice(2)})? Its label becomes blank again.`)) return;
    deleteNeedsSpot(it.id, "That item was linked over 2 hours ago, so only an admin can delete it.");
    toast(`Deleted ${itemName(it)}.`);
  });
}
