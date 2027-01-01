// What the database refused (src/sync.js, failed), said until someone closes it. A ship it refused is also taken out of
// what this phone shows of that ship: its packing slips, its Undo and the scanner's "✓ Shipped".
import { labelWords } from "../../storage.js";
import { $, notSaved, plural, toast, toastUndo } from "../base/dom.js";
import { itemName } from "../base/items.js";
import { findAny } from "../base/item-lists.js";
import { onHold, holdWhy } from "../base/holds.js";
import { saveLocal } from "./saving.js";
import { LOG, setLog, SC } from "../base/state.js";
import { renderScan } from "../scan/scan-sheet.js";
import { SLIPS, setSlips } from "../lists/packing-slips.js";

const HELP = "Reload the page, then try again.",
  // As it is now, if it is still here: on hold meanwhile is the usual reason.
  name = r => {
    const it = findAny(r.id) || r;
    return `${itemName(it)} · label ${labelWords(it.code)}${onHold(it) ? ` · on hold: ${holdWhy(it)}` : ""}`;
  };

export function sayNotSaved({ words, names, item, ship }) {
  if (ship) return shipRefused(ship);
  if (item) notSaved("These changes weren't saved, so they're back as they were:", [name(item)], HELP);
  else notSaved(words, names, HELP);
}
function shipRefused({ at, dock, stayed, moved, noSlip }) {
  const off = new Set(stayed.map(r => r.id)),
    entry = LOG.find(a => a.kind === "ship" && a.t === at),
    last = !!entry && LOG.at(-1) === entry;
  if (entry) {
    entry.moves = entry.moves.filter(m => !off.has(m.id));
    entry.shipments = (entry.shipments || []).flatMap(s => {
      const x = moved.find(m => m.was === s.id);
      return x ? (x.now ? [x.now] : []) : [s];
    });
    if (!entry.moves.length) setLog(LOG.filter(a => a !== entry));
    saveLocal();
  }
  if (SLIPS?.at === at) {
    const recs = SLIPS.recs
      .map(r => ({ ...r, items: r.items.filter(i => !off.has(i.id)) }))
      .filter(r => r.items.length);
    setSlips(recs.length ? { ...SLIPS, recs } : null);
  }
  if (stayed.length) {
    // What the phone said when Ship was pressed, if it is still showing.
    const n = entry ? entry.moves.length : 0,
      went = `Shipped ${plural(n, "item", "items")}`;
    if (last && !$("#toast").hidden && !toastUndo && $("#toast [data-undo]")) {
      if (n) toast(`${went} from Dock ${dock}.`, { undo: true });
      else $("#toast").hidden = true;
    }
    if (last && SC.view?.slips) {
      SC.view = n
        ? { ...SC.view, big: went }
        : { type: "bad", big: "Not shipped", text: "Still in stock, where it was. Reload the page, then try again." };
      // Redrawn here: another phone's change leaves the scanner alone while the cursor is in its box, and it always is.
      if (!$("#scan").hidden) renderScan();
    }
    const here = r => findAny(r.id) && !findAny(r.id).shippedAt,
      gone = stayed.filter(r => !here(r));
    if (gone.length < stayed.length)
      notSaved("These didn't ship. They're still in stock:", stayed.filter(here).map(name), HELP);
    if (gone.length)
      notSaved("Shipped or deleted on another phone first, so not on this packing slip:", gone.map(name));
  }
  for (const no of noSlip)
    notSaved(`The items shipped, but ${no ? "packing slip " + no : "their packing slip"} wasn't saved.`);
}
