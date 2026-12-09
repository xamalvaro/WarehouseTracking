// Edit floor plan (admins only): select anything on the floor plan, drag it to move it, drag a corner handle to
// resize it, nudge it with the arrow keys (Shift = 10). Add puts a new shelf, stage zone, area, label or dock in the
// middle of the warehouse; the side panel renames, turns and deletes what's selected (shelves, stage zones, areas and
// labels), sets an area's colour and whether it's a tenant area or a zone, and shows a rack's length and levels form.
// Undo steps back; Cancel throws everything away; Save sends the
// whole plan, and if another admin saved while you were editing, you choose whose version to keep (ADR 0008).
// Changes show only on this screen until Save.
//
// The map (app.js) still draws the plan: while editing it draws the draft from here, with overlay() on top
// (the tap targets, the selection outline and the corner handles). Talks to the database only through the save hook.
import {
  moveItem,
  resizeItem,
  planProblems,
  normalize,
  clone,
  makeItem,
  turn,
  KINDS,
  CHANGEABLE,
  MAX_DOCKS,
  MAX_FLOOR,
  DEFAULT_LAYOUT,
  MAX_FT,
} from "./layout.js";

// What the Add menu offers. An area is a tenant area (filled, coloured) or a zone (outlined).
const ADD = [
  { key: "shelf", kind: "shelf", name: "Shelf" },
  { key: "stage", kind: "stage", name: "Stage zone" },
  { key: "tenant", kind: "area", name: "Tenant area" },
  { key: "zone", kind: "area", name: "Zone", opts: { fill: false } },
  { key: "floor", kind: "floor", name: "Floor storage" },
  { key: "label", kind: "label", name: "Floor text" },
  { key: "dock", kind: "dock", name: "Dock" },
];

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
  adding: false, // the Add menu is open
  typing: null, // the panel field being typed in ("S1 name"): one Undo step for each field typed into
  shown: null, // what the side panel shows (an id), so a rack's half-filled form isn't wiped by Undo
  lost: false, // the admin flag was taken away while editing
};
let H = null;

const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const find = id => E.draft.find(i => i.id === id);
const dirty = () => JSON.stringify(E.draft) !== E.baseJson;
// What to call an item: docks are numbered in plan order (Dock 1 is D-1 on the dock labels); floor storage is named
// with its letter, which tells two of the same name apart.
const label = it =>
  it.kind === "dock"
    ? `Dock ${E.draft.filter(i => i.kind === "dock").indexOf(it) + 1}`
    : it.kind === "floor"
      ? `${it.name || "Floor storage"} · Floor ${it.code}`
      : it.name || "Item";
const kindName = it =>
  it.kind === "area" ? (it.fill ? "Tenant area" : "Zone") : it.kind === "dock" ? "Dock" : KINDS[it.kind];
const docks = () => E.draft.filter(i => i.kind === "dock").length;
// Each Add button that can run out: whether it's full now, and what it says then.
const FULL = {
  dock: () => docks() >= MAX_DOCKS && `${MAX_DOCKS} is the most`,
  floor: () => E.draft.filter(i => i.kind === "floor").length >= MAX_FLOOR && "Floor A to Z are all used",
};
// How many docks a saved plan has (never saved: the built-in plan's).
const savedDocks = p => ((p && p.items) || DEFAULT_LAYOUT.items).filter(i => i && i.kind === "dock").length;

export const editing = () => E.on;
// While dragging, the shown part of the plan stays put, so the item stays under the finger.
export const box = () => (E.drag ? E.vb : null);

// hooks from app.js:
//   wrap, card, bar, panel, startBtn: page elements
//   rackForm(el, rackId): put the rack's length and levels form in el (it saves on its own, with Save rack)
//   plan(): the items shown now        show(items): draw these items (with overlay())
//   box(): the shown part of the plan  save(items, baseRev): Sync.saveLayout
//   end(items | null): editing ended; show these, or the latest saved plan
//   toast(text), when(t)
//   loadsOn(letter): how many loads are in that floor storage (BA:4b); one with loads can't be deleted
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
  H.panel.addEventListener("click", barClick);
  H.panel.addEventListener("input", panelInput);
  H.panel.addEventListener("change", panelChange);
  H.panel.addEventListener("focusout", () => (E.typing = null));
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
    adding: false,
    typing: null,
    shown: null,
    lost: false,
  });
  E.baseJson = JSON.stringify(E.draft);
  H.card.classList.add("editing");
  H.wrap.classList.add("editing");
  H.bar.hidden = false;
  H.panel.hidden = false;
  render();
  bar();
  panel();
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
  E.lost = true;
  bar();
  panel(true);
}

function end(items) {
  E.on = false;
  E.drag = null;
  E.sel = null;
  H.card.classList.remove("editing");
  H.wrap.classList.remove("editing");
  H.bar.hidden = true;
  H.bar.innerHTML = "";
  H.panel.hidden = true;
  H.panel.innerHTML = "";
  H.panel.inert = false;
  E.shown = null;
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
  // Only when the redraw took focus away from the plan: typing in the side panel, or a button, keeps it.
  const a = document.activeElement;
  if (a && a !== document.body && !H.wrap.contains(a)) return;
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
  if (E.lost)
    h += `<p class="msg bad" role="alert">You're no longer an admin, so the floor plan can't be saved. Press Cancel to leave the editor.</p>`;
  if (E.saving && E.slow)
    h += `<p class="msg bad" role="alert">Still trying to save. The connection may be down: wait, or press Cancel. If the save goes through later, every phone will show it.</p>`;
  else if (E.bad.length) h += `<p class="msg bad" role="alert">${E.bad.map(esc).join(" ")}</p>`;
  else if (E.note) h += `<p class="msg ok" role="status">${esc(E.note)}</p>`;
  h += `<div class="btns"><button class="btn" type="button" data-ed-act="add" aria-expanded="${E.adding}" aria-controls="edAdd"${off}>Add</button><button class="btn" type="button" data-ed-act="undo"${E.undo.length && !E.saving ? "" : " disabled"}>Undo</button><button class="btn" type="button" data-ed-act="cancel"${cancelOff}>Cancel</button><button class="btn go" type="button" data-ed-act="save"${off}>${E.saving ? "Saving…" : "Save"}</button><button class="btn" type="button" data-ed-act="prev"${prev && !E.saving ? "" : " disabled"}>Go back to the version before the last save</button></div>`;
  if (E.adding && !E.saving) {
    h += `<div class="btns edadd" id="edAdd" role="group" aria-label="Add to the floor plan">${ADD.map(a => {
      const full = FULL[a.key] && FULL[a.key]();
      return `<button class="btn" type="button" data-ed-add="${a.key}"${full ? " disabled" : ""}>${a.name}${full ? ` (${full})` : ""}</button>`;
    }).join("")}</div>`;
  }
  H.bar.innerHTML = h;
  H.panel.inert = E.saving;
  // Keep keyboard focus on the same button after the bar is redrawn.
  const again = act && H.bar.querySelector(`[data-ed-act="${act}"]:not([disabled])`);
  if (again) again.focus({ preventScroll: true });
}

// The side panel: what's selected, and what can be changed about it. Drawn again only when the selection changes
// (or Undo, Add, Delete), so typing in it, or a half-filled rack form, isn't wiped by a drag.
function panel(force) {
  if (!E.on) return;
  const it = E.sel && find(E.sel);
  if (!force && it && it.kind === "rack" && E.shown === it.id) return;
  E.shown = it ? it.id : null;
  E.typing = null;
  let h;
  if (!it)
    h = `<h3 tabindex="-1">Nothing selected</h3><p class="legend">Tap or click anything on the floor plan to change it, or press Add to put something new on it.</p>`;
  else {
    h = `<h3 tabindex="-1">${esc(label(it))}</h3><p class="legend edkind">${esc(kindName(it))}</p>`;
    if (CHANGEABLE.has(it.kind)) {
      h += `<div class="form"><label>Name<input id="edName" value="${esc(it.name)}" maxlength="60" autocomplete="off" required></label>`;
      if (it.kind === "area") {
        const r = (v, on, text) =>
          `<label class="chk"><input type="radio" name="edFill" value="${v}"${on ? " checked" : ""}>${text}</label>`;
        h += `<fieldset class="edfill"><legend>Shown as</legend>${r(1, it.fill, "Tenant area: filled, marked leased")}${r(0, !it.fill, "Zone: outlined")}</fieldset>`;
        if (it.fill) h += `<label>Colour<input id="edColor" type="color" value="${esc(it.color)}"></label>`;
      }
      if (it.kind === "floor")
        h += `<p class="legend edcode">Known as <b>Floor ${esc(it.code)}</b>. The letter stays the same when it's renamed, moved, resized or turned.${
          H.loadsOn(it.code)
            ? ` ${H.loadsOn(it.code) === 1 ? "1 load is" : `${H.loadsOn(it.code)} loads are`} on it, so it can't be deleted until they're moved.`
            : ""
        }</p>`;
      h += `</div><div class="btns"><button class="btn" type="button" data-ed-act="turn">Turn a quarter turn</button><button class="btn" type="button" data-ed-act="delete">Delete</button></div>`;
    } else if (it.kind === "rack" && E.lost)
      h += `<p class="legend">Only admins can change a rack's length and levels.</p>`;
    else if (it.kind === "rack")
      h += `<p class="legend">Drag it to move it, or a corner to resize the drawing. Its real length and levels are below; Save rack saves them straight away, on their own.</p><div class="edrack"></div>`;
    else if (it.kind === "dock")
      h += `<p class="legend">Docks can be moved and resized, not renamed or deleted: dock labels (D-1) and shipped items carry the number.</p>`;
    else {
      // The building's real size: square feet everywhere come from it (BA:1). Empty until someone measures it.
      const ft = (id, k, text) =>
        `<label>${text}<input id="${id}" type="number" inputmode="decimal" min="1" max="${MAX_FT}" step="any" value="${it[k] ?? ""}" autocomplete="off"></label>`;
      h += `<p class="legend">Drag an edge of the walls to move them, or a corner to resize them.</p><div class="form">${ft("edLenFt", "lengthFt", "Real length (ft), along the back wall")}${ft("edWidFt", "widthFt", "Real width (ft), back wall to the front")}</div><p class="legend">Measured inside the walls. Square feet on the floor plan and in the Space card are worked out from it.</p>`;
    }
  }
  H.panel.innerHTML = h;
  if (it && it.kind === "rack" && !E.lost) H.rackForm(H.panel.querySelector(".edrack"), it.id);
}
// Typing a name or picking a colour: the plan shows it as you go; Undo takes back the whole field at once.
function panelInput(e) {
  const it = E.sel && find(E.sel),
    f = { edName: "name", edColor: "color", edLenFt: "lengthFt", edWidFt: "widthFt" }[e.target.id];
  if (!E.on || E.saving || !it || !f) return;
  if (E.typing !== it.id + " " + f) {
    snapshot();
    E.typing = it.id + " " + f;
  }
  const next = { ...it };
  if (f === "lengthFt" || f === "widthFt") {
    // A number in feet; emptied, the size is taken away. A wrong one is kept, so Save can say what's wrong.
    const v = e.target.value.trim();
    if (e.target.validity && e.target.validity.badInput)
      next[f] = NaN; // "1e", "-": not a number yet
    else if (v === "") delete next[f];
    else next[f] = Number(v);
  } else next[f] = e.target.value.slice(0, 60);
  replace(it.id, next);
  E.bad = [];
  E.note = "";
  render();
  bar();
  H.panel.querySelector("h3").textContent = label(find(it.id));
}
function panelChange(e) {
  const it = E.sel && find(E.sel);
  if (!E.on || E.saving || !it) return;
  // Spaces at either end go. Only the plan is redrawn: this runs as focus leaves the field, often for a press on
  // Save or Undo, and redrawing the bar under that press would swallow it.
  if (e.target.id === "edName" && e.target.value.trim() !== e.target.value) {
    replace(it.id, { ...it, name: e.target.value.trim() });
    e.target.value = it.name.trim();
    render();
  }
  if (e.target.name === "edFill") {
    const fill = e.target.value === "1";
    change(() => replace(it.id, { ...it, fill }));
    panel();
    H.panel.querySelector(`[name="edFill"][value="${fill ? 1 : 0}"]`).focus();
  }
}

// Add: a new one in the middle of the warehouse, selected, so it can be dragged (or nudged) where it goes.
function add(key) {
  const a = ADD.find(x => x.key === key),
    W = E.draft.find(i => i.kind === "building");
  if (!a || (FULL[a.key] && FULL[a.key]())) return;
  let it = makeItem(a.kind, { items: E.draft }, { x: W.x + W.w / 2, y: W.y + W.h / 2 }, a.opts);
  if (!it) return;
  // Added twice in a row: the second one sits a little apart, so both can be seen and picked.
  while (E.draft.some(i => i.x === it.x && i.y === it.y)) it = moveItem(it, 12, 12);
  E.adding = false;
  change(() => {
    E.draft = [...E.draft, it];
    E.sel = E.focus = it.id;
  });
  E.note = `${label(it)} added in the middle of the floor plan. Drag it where it goes.`;
  bar();
  panel();
  afterDraw(); // the Add menu just closed: keyboard focus goes to the new one, so arrow keys move it
}

/* ---- changing the draft ---- */
function snapshot() {
  E.typing = null;
  E.undo.push(JSON.stringify(E.draft));
  if (E.undo.length > 200) E.undo.shift();
}
function change(fn) {
  snapshot();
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
  panel();
}
function undo() {
  if (!E.undo.length || E.saving) return;
  E.draft = JSON.parse(E.undo.pop());
  if (E.sel && !find(E.sel)) E.sel = E.focus = null;
  E.bad = [];
  E.note = "";
  render();
  bar();
  panel();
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
      panel();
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
    E.typing = null;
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
  const a = document.activeElement,
    field = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  // On the plan, the bar, or a side-panel button (not while typing in a field: those keys are the field's own).
  if (a && a !== document.body && !H.wrap.contains(a) && !H.bar.contains(a) && !(H.panel.contains(a) && !field)) return;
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
    panel();
  }
}

/* ---- Undo, Cancel, Save, whose version to keep, the version before the last save ---- */
function barClick(e) {
  const ad = e.target.closest("[data-ed-add]");
  if (ad && !ad.disabled && !E.saving) return add(ad.dataset.edAdd);
  const b = e.target.closest("[data-ed-act]");
  if (!b || b.disabled) return;
  const a = b.dataset.edAct,
    it = E.sel && find(E.sel);
  if (a === "add") {
    E.adding = !E.adding;
    bar();
    if (E.adding) H.bar.querySelector("[data-ed-add]").focus({ preventScroll: true });
  } else if ((a === "turn" || a === "delete") && it && CHANGEABLE.has(it.kind) && !E.saving) {
    if (a === "turn") return change(() => replace(it.id, turn(it)));
    // Floor storage with loads on it can't be deleted (BA:4b): they'd be on a floor storage that isn't there.
    const n = it.kind === "floor" ? H.loadsOn(it.code) : 0;
    if (n) {
      E.bad = [
        `Floor ${it.code} can't be deleted: ${n === 1 ? "1 load is" : `${n} loads are`} on it. Move them first.`,
      ];
      return bar();
    }
    change(() => {
      E.draft = E.draft.filter(i => i.id !== it.id);
      E.sel = E.focus = null;
    });
    E.note =
      it.kind === "floor"
        ? `${label(it)} deleted. Take down the Floor ${it.code} label. Undo brings it back.`
        : `${label(it)} deleted. Undo brings it back.`;
    bar();
    panel();
    H.panel.querySelector("h3").focus({ preventScroll: true });
  } else if (a === "undo") undo();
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
    const now = E.newer || E.base,
      prev = normalize({ items: now.prev }).items,
      bad = planProblems(prev, undefined, savedDocks(now));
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
    panel();
  }
}

async function save(rev) {
  // Checked against the newest plan this screen knows of (on Keep mine: theirs), so no dock is taken away.
  E.bad = planProblems(E.draft, undefined, savedDocks(E.conflict || E.newer || E.base));
  // No floor storage with loads on it may go (Go back to the version before the last save, or Keep mine, could drop one).
  const letters = new Set(E.draft.filter(i => i.kind === "floor").map(i => i.code));
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    if (!letters.has(c) && H.loadsOn(c))
      E.bad.push(`Floor ${c} has loads on it, so it can't be taken off the floor plan. Move them first.`);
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
