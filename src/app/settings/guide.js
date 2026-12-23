// The step-by-step guide.
import { $, esc } from "../base/dom.js";
import { openDlg } from "../base/dialogs.js";

function openGuide(sec) {
  openDlg("guide");
  const d = $("#g-" + sec);
  if (!d) return;
  d.open = true;
  requestAnimationFrame(() => {
    d.scrollIntoView({ block: "start", behavior: "auto" });
    d.querySelector("summary").focus({ preventScroll: true });
  });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireGuide() {
  $("#gnav").innerHTML = [...document.querySelectorAll("#guide .gsec")]
    .map(
      d =>
        `<button class="fchip" type="button" data-gopen="${d.id.slice(2)}">${esc(d.querySelector("summary").textContent.replace(/^\d+\.\s*/, ""))}</button>`,
    )
    .join("");
  document.addEventListener("click", e => {
    const g = e.target.closest("[data-guide]");
    if (g) {
      openGuide(g.dataset.guide);
      return;
    }
    const o = e.target.closest("[data-gopen]");
    if (o) openGuide(o.dataset.gopen);
  });
}
