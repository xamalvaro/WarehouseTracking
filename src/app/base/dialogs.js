// Opening and closing the pop-ups that cover the page.
import { quick } from "../../motion.js";
import { $, RM, lockPage } from "./dom.js";

// In the order Esc closes them: the truck page (TP:3) opens over the pick list, and the guide over either.
export const DLGS = ["guide", "truck", "count", "pick", "today", "supply"],
  dlgOpener = {},
  dlgClosed = {}, // what a pop-up's own file does once it has closed, by id
  dlgStays = {}; // asked before it closes, by id: true keeps it open (changes not saved, TP:6)
export function openDlg(id) {
  const d = $("#" + id);
  if (d.hidden) {
    dlgOpener[id] = document.activeElement;
    d.hidden = false;
    lockPage(true);
    const box = d.querySelector(".scanbox"); // none on the truck page, which fills the screen: it opens at once
    if (box && !RM.matches && !quick())
      box.animate(
        [
          { transform: "scale(.97)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
      );
  }
  d.querySelector(".dclose").focus({ preventScroll: true });
}
export function closeDlg(id) {
  if (dlgStays[id]?.()) return;
  $("#" + id).hidden = true;
  if (DLGS.every(x => $("#" + x).hidden) && $("#scan").hidden && $("#spot").hidden) lockPage(false);
  const o = dlgOpener[id];
  if (o && o.isConnected && o.focus) o.focus({ preventScroll: true });
  dlgClosed[id]?.();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireDialogs() {
  DLGS.forEach(id =>
    $("#" + id).addEventListener("click", e => {
      // The dimmed page around a pop-up closes it; the truck page fills the screen, so its blank space doesn't.
      if ((e.target.id === id && id !== "truck") || e.target.closest(`[data-close="${id}"]`)) closeDlg(id);
    }),
  );
}
