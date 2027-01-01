// Show me (SU:4): opens the screen for a step of the checklist and points at what to press.
import { pageSettled } from "../../transitions.js";
import * as Editor from "../../editor.js";
import { $, esc, toast } from "../base/dom.js";
import { RACKS, FACES, SHELVES } from "../base/racks-drawn.js";
import { LB, setLabSeen, renderLabels } from "../scan/print-labels.js";
import { lastImport } from "../settings/import-items.js";
import { modalOpen, showSettings, showLabels } from "../settings/settings.js";
import { goToChecklist, sckFacts } from "./checklist-card.js";

export const CO = { el: null, ring: null, tip: null, t: 0, n: 0 }; // Show me
// Show me: opens the screen for a step and rings the box or button to use, with a short note. Taps still reach the
// page; Got it, Esc, a tap elsewhere or the box going away ends it.
export function coachEnd() {
  if (!CO.ring) return;
  clearInterval(CO.t);
  CO.ring.remove();
  CO.tip.remove();
  Object.assign(CO, { el: null, ring: null, tip: null, t: 0 });
  removeEventListener("scroll", coachPlace, true);
  removeEventListener("resize", coachPlace);
}
function coachPlace() {
  const el = CO.el;
  if (!el) return;
  const b = el.getBoundingClientRect();
  // Gone, hidden, or a pop-up opened over it (How to scan's guide): it ends.
  if (!el.isConnected || !b.width || !b.height || el.closest("[hidden]") || modalOpen()) return coachEnd();
  Object.assign(CO.ring.style, {
    left: b.left + "px",
    top: b.top + "px",
    width: b.width + "px",
    height: b.height + "px",
  });
  // Below the box, or above it; where neither fits (a long rack on a laptop), beside it; else on the roomier side,
  // scrolling inside: never over the box (TU:2).
  CO.tip.style.maxHeight = "";
  const t = CO.tip.getBoundingClientRect(),
    under = innerHeight - b.bottom - 22,
    over = b.top - 22,
    below = t.height <= under || (t.height > over && under >= over);
  const beside = [b.right + 14, b.left - 14 - t.width].find(x => x >= 8 && x + t.width <= innerWidth - 8);
  if (t.height > (below ? under : over) && beside !== undefined && t.height <= innerHeight - 16) {
    CO.tip.style.left = beside + "px";
    CO.tip.style.top = Math.max(8, Math.min(b.top, innerHeight - t.height - 8)) + "px";
    return;
  }
  if (t.height > (below ? under : over)) CO.tip.style.maxHeight = Math.max(120, below ? under : over) + "px";
  const h = CO.tip.getBoundingClientRect().height;
  CO.tip.style.top = (below ? b.bottom + 14 : b.top - 14 - h) + "px";
  CO.tip.style.left = Math.max(8, Math.min(b.left, innerWidth - t.width - 8)) + "px";
}
// head: Show me rack by rack (TU:2), { title: "Rack 1 of 4", skip: "Rack 1" }: said above the note, with Skip and Stop.
// focus: false leaves the cursor where it is (a rack on the plan: focusing it would select it).
async function coach(sel, html, wrap, head, focus = true) {
  coachEnd();
  const n = ++CO.n;
  // The screen may still be drawing (the editor's panel, Settings): wait for the box, briefly.
  let el = null;
  for (let k = 0; k < 40 && !el; k++) {
    el = [...document.querySelectorAll(sel)].find(x => x.getClientRects().length && !x.closest("[hidden]")) || null;
    if (!el) await new Promise(r => setTimeout(r, 50));
  }
  await pageSettled(); // a page still sliding in would put the ring beside the box
  if (n !== CO.n) return; // Show me pressed again meanwhile: that one shows
  if (!el) return toast("That can't be shown right now. Try again in a moment.");
  coachEnd();
  const target = el.matches("input,button,select") ? el : el.querySelector("input,button,select") || el;
  el = (wrap && el.closest(wrap)) || el;
  el.scrollIntoView({ block: "center", behavior: "auto" });
  CO.el = el;
  CO.ring = Object.assign(document.createElement("div"), { className: "coach" });
  CO.ring.setAttribute("aria-hidden", "true");
  CO.tip = Object.assign(document.createElement("div"), { className: "coachtip", id: "coachTip" });
  CO.tip.setAttribute("role", "status");
  CO.tip.innerHTML = head
    ? `<p class="coachstep">${esc(head.title)}</p><p>${html}</p><div class="btns"><button class="btn go" type="button" data-coach="ok">Got it</button><button class="btn" type="button" data-coach="skip">Skip ${esc(head.skip)}</button><button class="btn" type="button" data-coach="stop">Stop</button></div>`
    : `<p>${html}</p><button class="btn go" type="button" data-coach="ok">Got it</button>`;
  document.body.append(CO.ring, CO.tip);
  coachPlace();
  addEventListener("scroll", coachPlace, true);
  addEventListener("resize", coachPlace);
  CO.t = setInterval(coachPlace, 300);
  if (focus) target.focus({ preventScroll: true });
}
// Edit floor plan, open (with this shape selected, when given).
async function openEditorAt(id) {
  if (!Editor.editing()) {
    $("#planwrap").scrollIntoView({ block: "start" });
    $("#editPlan").click();
  }
  if (!Editor.editing()) {
    toast("Edit floor plan can't open right now. Try again in a moment.");
    return false;
  }
  if (id) {
    const s = $(`#planwrap [data-ed="${CSS.escape(id)}"]`);
    if (s) s.focus({ preventScroll: true });
    await new Promise(r => setTimeout(r, 60));
  }
  return true;
}
// Show me rack by rack (TU:2): depth, levels and measure carry on from one rack, shelf or shape to the next still to
// do. Save rack (or, for measure, both sizes typed or The size is right) moves on; Skip goes past one; Stop or Esc ends
// it, as does the editor closing. Got it or a tap elsewhere ends only the ring: the next one still comes after Save rack.
const CH = { step: null, list: [], at: 0, typed: new Set() };
// Still to do for a step, from the data now: [{ id, name, kind }], in the checklist's order.
function chainTodo(step) {
  const f = sckFacts(),
    kind = id => (RACKS[id] ? "rack" : SHELVES[id] ? "shelf" : "shape");
  if (step === "depth") return f.racks.filter(x => !(x.depth > 0)).map(x => ({ id: x.id, name: x.name, kind: "rack" }));
  if (step === "levels")
    return [...f.racks, ...f.shelves]
      .filter(x => x.levelsGuess)
      .map(x => ({ id: x.id, name: x.name, kind: kind(x.id) }));
  return f.unmeasuredIds.map((id, k) => ({ id, name: f.unmeasured[k], kind: "shape" }));
}
export function chainStop() {
  CH.step = null;
  coachEnd();
}
// The one at CH.at: the editor on it, its box ringed, "Rack 2 of 4" and what comes after Save.
async function chainShow() {
  const x = CH.list[CH.at],
    todo = new Set(chainTodo(CH.step).map(t => t.id)),
    next = CH.list.slice(CH.at + 1).find(t => todo.has(t.id) && !CH.typed.has(t.id)),
    kinds = new Set(CH.list.map(t => t.kind)),
    word = kinds.size > 1 ? "Rack or shelf" : { rack: "Rack", shelf: "Shelf", shape: "Shape" }[x.kind],
    head = { title: `${word} ${CH.at + 1} of ${CH.list.length}`, skip: x.name },
    save = RACKS[x.id] ? "Save rack" : "Save shelf",
    then = next ? ` and I'll take you to ${esc(next.name)}` : "";
  if (!(await openEditorAt(x.id)) || !CH.step) return;
  if (CH.step === "depth")
    coach(
      '#edpanel .rackform input[name="depth"]',
      `Type how deep <b>one side</b> of ${esc(x.name)} is, in inches (the picture shows where to measure). Press <b>Save rack</b>${then}.`,
      "label",
      head,
    );
  else if (CH.step === "levels")
    coach(
      "#edpanel .rackform .lvbox",
      `Check ${esc(x.name)}'s levels: each one's name and the tallest item it fits. Right already? Press <b>The heights are right</b>. If not, change them and press <b>${save}</b>.${next ? ` Then I'll take you to ${esc(next.name)}.` : ""}`,
      null,
      head,
    );
  else
    coach(
      "#edLen",
      `Type ${esc(x.name)}'s real length and width, in feet. If they're right already, press <b>The size is right</b>.${next ? ` Then I'll take you to ${esc(next.name)}.` : ""}`,
      ".g2",
      head,
    );
}
function chainStart(step) {
  CH.step = null;
  const list = chainTodo(step);
  if (!list.length) return false;
  Object.assign(CH, { step, list, at: 0, typed: new Set() });
  chainShow();
  return true;
}
// Skip, or the one shown is done: on to the next still to do, or the end.
function chainNext() {
  if (!CH.step) return;
  const todo = new Set(chainTodo(CH.step).map(t => t.id));
  let k = CH.at + 1;
  while (k < CH.list.length && !(todo.has(CH.list[k].id) && !CH.typed.has(CH.list[k].id))) k++;
  if (k >= CH.list.length || !Editor.editing()) {
    const measure = CH.step === "measure";
    chainStop();
    // Back to the checklist, for its next step; a floor plan with changes stays open, since leaving would lose them.
    if (Editor.leaveUnchanged()) {
      goToChecklist();
      return toast("That was the last one. Back to the setup checklist.");
    }
    return toast(
      `That was the last one.${Editor.editing() ? ` Press Save to keep ${measure ? "the sizes" : "your floor plan"} and go back to the setup checklist.` : ""}`,
    );
  }
  CH.at = k;
  chainShow();
}
// Save rack in the editor: when it was the one shown, on to the next. Levels saved while still a guess (only a name
// changed, say) aren't checked yet, so it stays and says what to press.
export function chainSaved(id) {
  const x = CH.list[CH.at];
  if (!(CH.step === "depth" || CH.step === "levels") || x?.id !== id) return;
  setTimeout(() => {
    if (CH.step !== "levels" || !chainTodo("levels").some(t => t.id === id)) return chainNext();
    chainShow();
    toast(`${x.name}'s heights are still a guess. Press The heights are right, or change them.`);
  }, 0);
}
// Measure: both sizes typed, or The size is right, is that shape done (it is saved with the floor plan's Save).
function chainMeasured() {
  const x = CH.step === "measure" && CH.list[CH.at];
  if (!x) return;
  CH.typed.add(x.id);
  setTimeout(chainNext, 0);
}
// The first task's Show me step 1 (TU:2): the first rack on the plan ringed (not selected, so it can be dragged), or
// Add on an empty plan.
export function taskShow(racks) {
  chainStop();
  const r = racks.slice().sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))[0];
  if (!r)
    return coach(
      '#edbar [data-ed-act="add"]',
      "Press <b>Add</b>, then <b>Rack</b>, and type its length and levels. Then drag it to where it stands.",
    );
  coach(
    `#planwrap [data-ed="${CSS.escape(r.id)}"]`,
    `Drag <b>${esc(r.name)}</b> to where it stands in your building, then the other racks. Press <b>Save</b> when they're all in place.`,
    null,
    null,
    false,
  );
}
export async function showMe(id) {
  CH.step = null;
  const f = sckFacts();
  // A step that waits on an earlier one ("Once a rack is drawn") shows that one.
  if (
    (id === "depth" && !f.racks.length) ||
    ((id === "levels" || id === "places") &&
      !f.racks.length &&
      !f.shelves.length &&
      !(id === "places" && (f.floors.length || f.docks)))
  )
    id = "draw";
  if ((id === "itemlabels" || id === "away") && !f.items.count) id = "items";
  if (id === "draw") {
    if (await openEditorAt())
      coach(
        '#edbar [data-ed-act="add"]',
        "Press <b>Add</b>, then <b>Rack</b> or <b>Shelf</b>. Press <b>Save</b> when they're where you want them.",
      );
  } else if (id === "depth" || id === "measure" || id === "levels") {
    chainStart(id);
  } else if (id === "people") {
    showSettings(true, "settings", "people");
    coach(
      "#ppEmail",
      "Type the person's email, tick <b>Admin</b> if they may change the map, then press <b>Add person</b>.",
      "label",
    );
  } else if (id === "items") {
    showSettings(true, "settings", "data");
    coach(
      "#importChoose",
      "Choose your Excel or CSV file of items. Or add items one at a time with <b>Add item</b> in an aisle.",
    );
  } else if (id === "places" || id === "itemlabels") {
    const r = f.racks.find(x => !x.printed),
      sh = f.shelves.find(x => !x.printed);
    LB.one = null;
    LB.page = 0;
    if (id === "itemlabels") {
      if (!lastImport().length)
        return toast("The labels for the last import are printed from the phone that imported them.");
      LB.what = "import";
    } else if (r) {
      LB.what = "rack";
      LB.face = Object.values(FACES).find(x => x.rack === r.id).id;
    } else if (sh) {
      LB.what = "shelf";
      LB.shelf = sh.id;
    } else if (f.floors.some(x => !x.printed)) LB.what = "floor";
    else LB.what = "dock";
    setLabSeen(true);
    $("#labWhat").value = LB.what;
    renderLabels();
    if (LB.face && $("#labFace").querySelector(`option[value="${CSS.escape(LB.face)}"]`)) $("#labFace").value = LB.face;
    if (LB.shelf && $("#labShelf").querySelector(`option[value="${CSS.escape(LB.shelf)}"]`))
      $("#labShelf").value = LB.shelf;
    showLabels();
    const what = {
      rack: `${esc(r ? r.name : "")}'s rack labels`,
      shelf: `${esc(sh ? sh.name : "")}'s shelf labels`,
      floor: "the floor storage labels",
      dock: "the dock labels",
      import: "the labels for your last import",
    }[LB.what];
    coach(
      "#labPrint",
      `This prints ${what}. Press <b>Print</b>, then stick each label where it belongs.${id === "places" ? " Each kind ticks once it's printed." : " For new arrivals, also print <b>Blank item labels</b>: pick them under What to print."}`,
    );
  } else if (id === "away") {
    coach(
      "#nsList button",
      "Tap an item to find it a spot. Or scan its label, then the label of the rack, shelf or floor storage you put it on.",
    );
  } else if (id === "scan")
    coach(
      '#ov [data-guide="move"]',
      "Scan an item's label, then a rack label (with <b>Scan</b> at the top, or a scanner gun). <b>How to scan</b> shows the steps.",
    );
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireShowMe() {
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-coach]");
    if (b) {
      if (b.dataset.coach === "skip") return chainNext();
      if (b.dataset.coach === "stop") return chainStop();
      const el = CO.el;
      coachEnd();
      if (el && el.isConnected)
        (el.matches("input,button,select") ? el : el.querySelector("input,button,select") || el).focus();
    }
  });
  document.addEventListener(
    "click",
    e => {
      // A tap (not a scroll) anywhere but the ringed box or its note ends it.
      if (CO.ring && !(CO.tip && CO.tip.contains(e.target)) && !(CO.el && CO.el.contains(e.target))) coachEnd();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    e => {
      if (CO.ring && e.key === "Escape") {
        e.stopImmediatePropagation();
        e.preventDefault();
        chainStop();
      }
    },
    true,
  );
  document.addEventListener("change", e => {
    if (CH.step !== "measure" || !["edLen", "edWid"].includes(e.target.id)) return;
    if (["#edLen", "#edWid"].every(q => +($(q)?.value || 0) > 0)) chainMeasured();
  });
  document.addEventListener("click", e => {
    if (e.target.closest && e.target.closest('#edpanel [data-ed-act="sizeok"]')) chainMeasured();
  });
}
