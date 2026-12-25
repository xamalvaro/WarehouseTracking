// The van's side door on the truck page (SV:4): more items may fit when one or two go in by it, but it takes a forklift on
// that side, here and at their stops, which only a person knows. So it is offered, and used only once it is tapped.
import { $, listWords, plural } from "../base/dom.js";
import { KEPT, saveKept } from "./kept.js";

// P: planNow() in truck-page.js; put: writes only what changed; home: where the cursor goes when the box goes.
export function renderSideDoor(P, put, home) {
  const on = P.load.sideDoor,
    by = P.loads.map((p, k) => (p.via ? k + 1 : 0)).filter(Boolean),
    btn = $("#tkSideGo"),
    had = document.activeElement === btn;
  $("#tkSideBox").hidden = !on && !P.offer;
  if (had && !btn.checkVisibility()) home().focus({ preventScroll: true });
  put(
    "#tkSideSay",
    on
      ? `<b>${by.length ? `${by.length === 1 ? "Item" : "Items"} ${listWords(by)} ${by.length === 1 ? "goes" : "go"} in through the side door` : "Nothing goes in through the side door now"}</b><small>You need a forklift on that side${by.length ? `, here and at ${by.length === 1 ? "its stop" : "their stops"}` : ", not a dock"}.</small>`
      : `<b>${P.offer} of ${plural(P.count, "item fits", "items fit")} with the side door</b><small>You need a forklift on that side, not a dock.</small>`,
  );
  btn.textContent = on ? "Rear doors only" : "Use it";
}
export function wireSideDoor(draw) {
  $("#tkSideGo").addEventListener("click", () => {
    KEPT.sideDoor = !KEPT.sideDoor;
    saveKept();
    draw();
  });
}
