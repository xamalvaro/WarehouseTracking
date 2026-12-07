// Edit floor plan (admins only): select anything on the floor plan, drag it to move it, drag a corner handle to
// resize it, nudge it with the arrow keys (Shift = 10). Undo steps back; Cancel throws everything away; Save sends the
// whole plan, and if another admin saved while you were editing, you choose whose version to keep (ADR 0008).
// Changes show only on this screen until Save.
//
// The map (app.js) still draws the plan: while editing it draws the draft from here, with overlay() on top
// (the tap targets, the selection outline and the corner handles). Talks to the database only through the save hook.
import { moveItem, resizeItem, planProblems, normalize, clone } from "./layout.js";

const E = {
  on: false,
  base: null, // the saved plan editing started from: { items, rev, by, at, prev }
  baseJson: "",
  draft: null, // the plan as edited (floor-plan items)
  undo: [], // earlier drafts, as JSON
  sel: null, // id of the selected item
  focus: null, // id to put keyboard focus back on after a redraw
  drag: null,
  vb: null, // the shown part of the plan, held still while dragging
  newer: null, // a save by someone else that arrived while editing
  conflict: null, // their plan, when Save found it: choose whose to keep
  saving: false,
  slow: false, // still saving after a while: the connection may be down
  session: 0, // counts editing sessions, so a slow save from a cancelled one can't touch the next
  bad: [], // why the plan can't be saved
  note: "",
};
let H = null;

const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const find = id => E.draft.find(i => i.id === id);
const dirty = () => JSON.stringify(E.draft) !== E.baseJson;
// What to call an item: docks are numbered in plan order (Dock 1 is D-1 on the dock labels).
const label = it =>
  it.kind === "dock" ? `Dock ${E.draft.filter(i => i.kind === "dock").indexOf(it) + 1}` : it.name || "Item";

export const editing = () => E.on;
// While dragging, the shown part of the plan stays put, so the item stays under the finger.
export const box = () => (E.drag ? E.vb : null);

// hooks from app.js:
//   wrap, card, bar, startBtn: page elements
//   plan(): the items shown now        show(items): draw these items (with overlay())
//   box(): the shown part of the plan  save(items, baseRev): Sync.saveLayout
//   end(items | null): editing ended; show these, or the latest saved plan
//   toast(text), when(t)
export function setup(hooks) {
  H = hooks;
  const w = H.wrap;
  w.addEventListener("pointerdown", down);
  w.addEventListener("pointermove", move);
  w.addEventListener("pointerup", up);
  w.addEventListener("pointercancel", up);
  w.addEventListener("focusin", e => {
    const t = e.target.closest && e.target.closest("[data-ed]");
    if (E.on && t && t.dataset.ed !== E.sel && !E.drag) select(t.dataset.ed);
  });
  document.addEventListener("keydown", key);
  H.bar.addEventListener("click", barClick);
  addEventListener("beforeunload", e => {
    if (E.on && dirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

export function start(saved) {
  if (E.on) return;
  E.session++;
  Object.assign(E, {
    on: true,
    base: saved,
    draft: clone(H.plan()),
    undo: [],
    sel: null,
    focus: null,
    drag: null,
    newer: null,
    conflict: null,
    saving: false,
    slow: false,
    bad: [],
    note: "",
  });
  E.baseJson = JSON.stringify(E.draft);
  H.card.classList.add("editing");
  H.wrap.classList.add("editing");
  H.bar.hidden = false;
  render();
  bar();
  H.bar.querySelector(".edlead").focus({ preventScroll: true });
}

// Another admin saved while this one is editing: say so now; Save will ask whose version to keep.
export function serverChanged(saved) {
  // While saving, a new revision is most likely this save arriving; the save itself catches anyone else's.
  if (!E.on || E.saving || saved.rev === E.base.rev || (E.newer && E.newer.rev === saved.rev)) return;
  E.newer = saved;
  bar();
}

// The admin flag was taken away mid-edit: the database would refuse the save, so say so now.
export function adminLost() {
  if (!E.on) return;
  E.bad = ["You're no longer an admin, so the floor plan can't be saved. Press Cancel to leave the editor."];
  bar();
}

function end(items) {
  E.on = false;
  E.drag = null;
  E.sel = null;
  H.card.classList.remove("editing");
  H.wrap.classList.remove("editing");
  H.bar.hidden = true;
  H.bar.innerHTML = "";
  H.end(items);
  H.startBtn.focus({ preventScroll: true });
}

/* ---- drawing ---- */
function render() {
  H.show(E.draft);
}
// Called by app.js after every redraw of the plan: keyboard focus goes back where it was.
export function afterDraw() {
  if (!E.on || !E.focus) return;
  const el = H.wrap.querySelector(`[data-ed="${E.focus}"]`);
  if (el && document.activeElement !== el) el.focus({ preventScroll: true });
}

// The tap targets, selection outline and corner handles, drawn on top of the plan. vb: the shown part of the plan.
export function overlay(vb) {
  if (!E.on) return "";
  const u = vb.w / Math.max(1, H.wrap.clientWidth); // plan units per screen pixel
  const n = v => +v.toFixed(2);
  // The walls first, then the biggest things, so smaller ones lie on top and can be picked out.
  const order = [
    ...E.draft.filter(i => i.kind === "building"),
    ...E.draft.filter(i => i.kind !== "building").sort((a, b) => b.w * b.h - a.w * a.h),
  ];
  let s = `<g class="ed">`;
  for (const it of order) {
    const at = `data-ed="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(label(it))}" aria-pressed="${it.id === E.sel}"`;
    if (it.kind === "building")
      // The walls are picked by their edge, so dragging the floor never moves the whole building.
      s += `<rect class="ed-wall" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" stroke-width="${n(44 * u)}" ${at}/>`;
    else {
      // Thin things (docks, shelves) still get a target at least 44 px across.
      const m = 44 * u,
        w = Math.max(it.w, m),
        h = Math.max(it.h, m);
      s += `<rect class="ed-hit" x="${n(it.x - (w - it.w) / 2)}" y="${n(it.y - (h - it.h) / 2)}" width="${n(w)}" height="${n(h)}" ${at}/>`;
    }
  }
  const it = E.sel && find(E.sel);
  if (it) {
    s += `<rect class="ed-sel" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" stroke-width="${n(2.5 * u)}"/>`;
    // Corner handles: 44 px to the touch, mostly outside the item so its middle can still be grabbed.
    const big = 44 * u,
      inset = 12 * u,
      dot = 14 * u;
    for (const c of ["nw", "ne", "sw", "se"]) {
      const cx = c[1] === "w" ? it.x : it.x + it.w,
        cy = c[0] === "n" ? it.y : it.y + it.h,
        hx = c[1] === "w" ? cx - big + inset : cx - inset,
        hy = c[0] === "n" ? cy - big + inset : cy - inset;
      s += `<g class="ed-h" data-corner="${c}"><rect class="ed-hh" x="${n(hx)}" y="${n(hy)}" width="${n(big)}" height="${n(big)}"/><rect class="ed-hv" x="${n(cx - dot / 2)}" y="${n(cy - dot / 2)}" width="${n(dot)}" height="${n(dot)}" rx="${n(3 * u)}"/></g>`;
    }
  }
  return s + `</g>`;
}

function bar() {
  if (!E.on) return;
  const it = E.sel && find(E.sel),
    act = document.activeElement && H.bar.contains(document.activeElement) && document.activeElement.dataset.edAct;
  const who = p => esc(p.by || "Someone"),
    at = p => (p.at ? ` (${esc(H.when(p.at))})` : "");
  const prev = (E.newer || E.base).prev,
    off = E.saving ? " disabled" : "",
    cancelOff = E.saving && !E.slow ? " disabled" : "";
  let h = `<p class="edlead" tabindex="-1"><b>Editing the floor plan.</b> Only you see your changes until you save.</p>`;
  if (E.conflict)
    h += `<div class="warnbox edask" role="alert"><p>${who(E.conflict)} saved the floor plan${at(E.conflict)} while you were editing. Whose version do you want to keep?</p><div class="btns"><button class="btn go" type="button" data-ed-act="mine">Keep mine</button><button class="btn" type="button" data-ed-act="theirs">Keep ${who(E.conflict)}'s</button></div></div>`;
  else if (E.newer)
    h += `<p class="warnbox">${who(E.newer)} saved the floor plan${at(E.newer)} while you were editing. When you save, you'll choose whose version to keep.</p>`;
  h += `<p class="edsel" id="edSel" aria-live="polite">${
    it
      ? `<b>${esc(label(it))}</b> · ${it.w} × ${it.h}. Drag to move it, drag a corner to resize it, or use the arrow keys (Shift moves 10).`
      : "Select anything on the floor plan: tap or click it."
  }</p>`;
  if (E.saving && E.slow)
    h += `<p class="msg bad" role="alert">Still trying to save. The connection may be down: wait, or press Cancel. If the save goes through later, every phone will show it.</p>`;
  else if (E.bad.length) h += `<p class="msg bad" role="alert">${E.bad.map(esc).join(" ")}</p>`;
  else if (E.note) h += `<p class="msg ok">${esc(E.note)}</p>`;
  h += `<div class="btns"><button class="btn" type="button" data-ed-act="undo"${E.undo.length && !E.saving ? "" : " disabled"}>Undo</button><button class="btn" type="button" data-ed-act="cancel"${cancelOff}>Cancel</button><button class="btn go" type="button" data-ed-act="save"${off}>${E.saving ? "Saving…" : "Save"}</button><button class="btn" type="button" data-ed-act="prev"${prev && !E.saving ? "" : " disabled"}>Go back to the version before the last save</button></div>`;
  H.bar.innerHTML = h;
  // Keep keyboard focus on the same button after the bar is redrawn.
  const again = act && H.bar.querySelector(`[data-ed-act="${act}"]:not([disabled])`);
  if (again) again.focus({ preventScroll: true });
}

/* ---- changing the draft ---- */
function change(fn) {
  E.undo.push(JSON.stringify(E.draft));
  if (E.undo.length > 200) E.undo.shift();
  fn();
  E.bad = [];
  E.note = "";
  render();
  bar();
}
const replace = (id, it) => {
  E.draft = E.draft.map(x => (x.id === id ? it : x));
};
function select(id) {
  E.sel = id;
  E.focus = id;
  render();
  bar();
}
function undo() {
  if (!E.undo.length || E.saving) return;
  E.draft = JSON.parse(E.undo.pop());
  if (E.sel && !find(E.sel)) E.sel = E.focus = null;
  E.bad = [];
  E.note = "";
  render();
  bar();
}

/* ---- pointer: tap to select, drag to move, drag a corner handle to resize ---- */
function planPoint(e) {
  const svg = H.wrap.querySelector("svg"),
    p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
let frame = 0;
function down(e) {
  if (!E.on || E.saving || e.button > 0 || E.drag) return; // one finger at a time
  const h = e.target.closest("[data-corner]"),
    t = e.target.closest("[data-ed]");
  if (!h && !t) {
    if (E.sel) {
      E.sel = E.focus = null;
      render();
      bar();
    }
    return;
  }
  e.preventDefault();
  const id = h ? E.sel : t.dataset.ed;
  E.vb = H.box();
  E.drag = {
    id,
    corner: h ? h.dataset.corner : null,
    from: planPoint(e),
    sx: e.clientX,
    sy: e.clientY,
    orig: { ...find(id) },
    before: JSON.stringify(E.draft),
    on: false,
    pointer: e.pointerId,
  };
  H.wrap.setPointerCapture(e.pointerId);
  if (id !== E.sel) select(id);
  else {
    E.focus = id;
    afterDraw();
  }
}
function move(e) {
  const d = E.drag;
  if (!d || e.pointerId !== d.pointer) return;
  if (!d.on && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
  d.on = true;
  const p = planPoint(e),
    dx = p.x - d.from.x,
    dy = p.y - d.from.y;
  replace(d.id, d.corner ? resizeItem(d.orig, d.corner, dx, dy) : moveItem(d.orig, dx, dy));
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (E.on) render();
    });
}
function up(e) {
  const d = E.drag;
  if (!d || e.pointerId !== d.pointer) return;
  E.drag = null;
  cancelAnimationFrame(frame);
  frame = 0;
  if (d.on && JSON.stringify(E.draft) !== d.before) {
    E.undo.push(d.before);
    E.bad = [];
    E.note = "";
  }
  render();
  bar();
}

/* ---- keyboard: arrow keys nudge, Ctrl+Z undoes, Escape lets go ---- */
function key(e) {
  if (!E.on || E.saving) return;
  const a = document.activeElement;
  if (a && a !== document.body && !H.wrap.contains(a) && !H.bar.contains(a)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undo();
    return;
  }
  if (!E.sel) return;
  const step = e.shiftKey ? 10 : 1,
    k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (k) {
    e.preventDefault();
    change(() => replace(E.sel, moveItem(find(E.sel), k[0], k[1])));
  } else if (e.key === "Escape") {
    E.sel = E.focus = null;
    render();
    bar();
  }
}

/* ---- Undo, Cancel, Save, whose version to keep, the version before the last save ---- */
function barClick(e) {
  const b = e.target.closest("[data-ed-act]");
  if (!b || b.disabled) return;
  const a = b.dataset.edAct;
  if (a === "undo") undo();
  else if (a === "cancel") {
    if (dirty() && !confirm("Throw away your changes to the floor plan?")) return;
    end(null);
  } else if (a === "save") save(E.base.rev);
  else if (a === "mine") save(E.conflict.rev);
  else if (a === "theirs") {
    const c = E.conflict;
    end(c.items ? normalize({ items: c.items }).items : null);
    H.toast(`Kept ${c.by ? c.by + "'s" : "the other"} version of the floor plan.`);
  } else if (a === "prev") {
    const prev = normalize({ items: (E.newer || E.base).prev }).items,
      bad = planProblems(prev);
    if (bad.length) {
      E.bad = ["The version before the last save can't be used:", ...bad];
      return bar();
    }
    change(() => {
      E.draft = prev;
      E.sel = E.focus = null;
    });
    E.note = "This is the floor plan from before the last save. Press Save to keep it, or Undo to go back.";
    bar();
  }
}

async function save(rev) {
  E.bad = planProblems(E.draft);
  if (E.bad.length) return bar();
  // Nothing changed: there's nothing to send (and nobody else's save to choose against).
  if (!dirty() && !E.conflict) {
    end(null);
    H.toast("No changes to save.");
    return;
  }
  const run = E.session;
  E.saving = true;
  E.slow = false;
  E.conflict = null;
  bar();
  const slow = setTimeout(() => {
    if (run !== E.session) return;
    E.slow = true;
    bar();
  }, 15000);
  let r, err;
  try {
    r = await H.save(E.draft, rev);
  } catch (x) {
    err = x;
  }
  clearTimeout(slow);
  // Cancelled while waiting (and maybe editing again since): the live floor plan shows whatever got saved.
  if (!E.on || run !== E.session) return;
  E.saving = E.slow = false;
  if (err) {
    E.bad = [err.message];
    return bar();
  }
  if (r.conflict) {
    E.conflict = r.conflict;
    bar();
    H.bar.querySelector('[data-ed-act="mine"]').focus({ preventScroll: true });
    return;
  }
  end(E.draft);
  H.toast("Floor plan saved. Every phone shows it within seconds.");
}
