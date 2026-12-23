// Small helpers every screen uses: finding elements, escaping text, screen sizes, the message at the bottom (toast).
import { calm, afterPaint } from "../../motion.js";
import * as Sync from "../../sync.js";

export const ME = () => Sync.me();
export const $ = (q, el = document) => el.querySelector(q);
export const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Motion off: only with Settings › Animations on this phone › Follow device and the phone asking (src/motion.js).
export const RM = {
    get matches() {
      return calm();
    },
  },
  PHONE = matchMedia("(max-width: 700px)");
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "A", "A and B", "A, B and C"
export const listWords = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
export const SHORT = matchMedia("(max-height: 500px)");
export let toastT,
  toastUndo = null;
export const setToastUndo = v => (toastUndo = v);
// o.undo: its Undo takes back the last thing on this phone's Undo list; o.onUndo: its Undo runs that instead (Add
// supplies, src/supplies.js).
export function toast(t, o = {}) {
  const el = $("#toast"),
    undo = o.undo || !!o.onUndo;
  delete el.dataset.del;
  toastUndo = o.onUndo || null;
  el.innerHTML = esc(t) + (undo ? `<button class="btn tundo" type="button" data-undo>Undo</button>` : "");
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.hidden = true), undo ? 8000 : 3800);
}
export const html = document.documentElement;
// The page behind a pop-up doesn't scroll while it is open.
export const lockPage = on => afterPaint(() => (document.body.style.overflow = on ? "hidden" : ""));
