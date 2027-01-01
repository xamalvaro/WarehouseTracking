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
//
// A measured floor plan (BA:5a, ADR 0012; chosen on the warehouse walls' panel): every area, floor storage, shelf and
// stage zone has its real size typed in feet, and is drawn at it; racks at their length and depth. Their corners can't
// be dragged, only the shape moved, roughly. Add asks for the size first. Shapes drawn over each other are outlined,
// and Save lists what has no size yet (it still saves).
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
  SIZED,
  MIN_SIZE,
  goodSize,
  measure,
  stretch,
  turnMeasured,
  unmeasured,
  overlaps,
  sizeLocked,
  isMeasured,
  useBuiltIn,
  inFeet,
} from "./layout.js";
import { COPY } from "./copy.js";
import { RACK_LEN_MIN, RACK_LEN_MAX } from "./racks.js";

// What the Add menu offers. An area is a tenant area (filled, coloured) or a zone (outlined).
const ADD = [
  // Racks are added (and deleted) on a copy with no built-in plan only (SU:3a); GK's five stay as they are.
  ...(COPY.builtInPlan ? [] : [{ key: "rack", kind: "rack", name: "Rack" }]),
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
  sizing: null, // in a measured plan, Add asks for the size first: which one ("tenant")
  newSize: ["", ""], // what's typed in Add's size boxes, kept if the bar is drawn again
  typedFt: {}, // which of a shape's two sizes have been typed this time ({ t1: Set(["lengthFt"]) }): both clear "check this"
  typing: null, // the panel field being typed in ("S1 name"): one Undo step for each field typed into
  shown: null, // what the side panel shows (an id), so a rack's half-filled form isn't wiped by Undo
  lost: false, // the admin flag was taken away while editing
};
let H = null;

const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const find = id => E.draft.find(i => i.id === id);
const dirty = () => JSON.stringify(E.draft) !== E.baseJson;
// Racks and shelves on the plan with sizes typed and not saved, their form gone; and whether any are, open form too.
const keptOnPlan = () => H.keptRacks().filter(id => E.draft.some(i => i.id === id));
const racksTyped = () => keptOnPlan().length > 0 || H.rackFormChanged(H.panel.querySelector(".rackform"));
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
// Measured floor plan (BA:5a): drawn sizes from real ones, racks at their length and depth (H.racks()).
const fit = items => measure(items, H.racks());
const measured = () => isMeasured(E.draft);
const ftNum = n => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
// "45.5 × 110 ft · 5,005 sq ft", or null with no size.
const sizeText = it =>
  goodSize(it.lengthFt) && goodSize(it.widthFt)
    ? `${ftNum(it.lengthFt)} × ${ftNum(it.widthFt)} ft · ${Math.round(it.lengthFt * it.widthFt).toLocaleString("en-US")} sq ft`
    : null;
// The shapes the selected one is drawn over, by name ("Overlaps 24hrOffice and Shelf 2: drag them apart").
const overlapText = it => {
  const names = overlaps(E.draft)
    .filter(p => p.includes(it))
    .map(p => label(p[0] === it ? p[1] : p[0]));
  return names.length
    ? `Overlaps ${names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`}: drag them apart. Each counts its whole size.`
    : "";
};
// What isn't measured yet, for Save: "Shelf 4 has no size yet; Rack 2 has no depth."
function notMeasuredText(items) {
  const u = unmeasured(items, H.racks()),
    parts = [...u.size.map(i => `${label(i)} has no size yet`), ...u.depth.map(i => `${label(i)} has no depth`)];
  return parts.length ? parts.join("; ") + "." : "";
}
// Each Add button that can run out: whether it's full now, and what it says then.
const FULL = {
  dock: () => docks() >= MAX_DOCKS && `${MAX_DOCKS} is the most`,
  floor: () => E.draft.filter(i => i.kind === "floor").length >= MAX_FLOOR && "Floor A to Z are all used",
};
// How many docks a saved plan has (never saved: the built-in plan's).
// SU:3b, on a new copy (GK's copy is unchanged): a sketch shows no square feet; Measured floor plan asks first; once the
// floor plan as last saved is measured, Sketch is no longer offered.
const NEW_COPY = !COPY.builtInPlan;
const savedMeasured = () => NEW_COPY && isMeasured((E.base && E.base.items) || DEFAULT_LAYOUT.items);
const savedDocks = p => ((p && p.items) || DEFAULT_LAYOUT.items).filter(i => i && i.kind === "dock").length;

export const editing = () => E.on;
// While dragging, the shown part of the plan stays put, so the item stays under the finger.
export const box = () => (E.drag ? E.vb : null);

// hooks from src/app/map/edit-plan.js:
//   wrap, card, bar, panel, startBtn: page elements
//   rackForm(el, rackId): put the rack's length and levels form in el (it saves on its own, with Save rack, or with the plan's Save)
//   saveRackForm(form): the plan's own Save saves that form too: null (nothing changed in it), { name, words } saved, or
//     { name, bad } refused, and the plan isn't saved either
//   keepRackForm(form): the form is going (another shape picked): what was typed in it is kept until Save or Cancel
//   keptRacks(): the ids kept so; rackFormChanged(form): whether that form has something typed in it
//   plan(): the items shown now        show(items): draw these items (with overlay())
//   box(): the shown part of the plan  save(items, baseRev): Sync.saveLayout
//   end(items | null): editing ended; show these, or the latest saved plan
//   toast(text), when(t)
//   pinsFollow(before, after): move pinned loads' pins with the plan (FP:2); how many moved
//   loadsOn(letter): how many loads are in that floor storage (BA:4b); one with loads can't be deleted
//   racks(): each rack's length, depth and sides now (rackSizes): a measured plan draws racks at them (BA:5a), and
//     each shelf's length and depth (shelfSizes, BA:6): a measured plan draws a shelf with its setup at them
//   shelfIds(): every id a shelf ever had (BA:6): a new shelf never takes one
//   firstTask(): whether to show the first task in place of "Nothing selected" (TU:2); firstTaskDone(): "I've got it";
//     firstTaskShow(racks): its Show me step 1, given the racks drawn now
//   shelf(id): a shelf's setup as { letter, items } (BA:6), or { next } (the letter it gets once the plan is saved, or
//     null when they've run out): one holding items can't be deleted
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
  // Enter in Add's size boxes adds it (BA:5a).
  H.bar.addEventListener("input", e => {
    if (e.target.id === "edNewLen") E.newSize[0] = e.target.value;
    if (e.target.id === "edNewWid") E.newSize[1] = e.target.value;
    // Add › Rack (SU:3a): kept as typed; the aisles chosen change the letters it says it gets (the form isn't redrawn,
    // so the cursor stays where it is).
    if (E.rackAsk && e.target.id === "edRackLen") E.rackAsk.len = e.target.value;
    if (E.rackAsk && e.target.id === "edRackLv") E.rackAsk.levels = e.target.value;
    if (E.rackAsk && e.target.name === "edRackSides") {
      E.rackAsk.sides = e.target.value;
      const t = H.bar.querySelector("#edRackNext"),
        b = H.bar.querySelector('[data-ed-act="addrack"]'),
        r = rackNextWords();
      if (t) t.innerHTML = r.words;
      if (b) b.disabled = !r.ok;
    }
  });
  H.bar.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.closest && e.target.closest("#edAddSize")) {
      e.preventDefault();
      if (E.sizing === "rack") addRack();
      else addSized();
    }
  });
  addEventListener("beforeunload", e => {
    if (E.on && (dirty() || racksTyped())) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

// pick: a shape to select at once (the 3D view's Delete in Edit floor plan), its Delete button given the cursor.
export function start(saved, pick) {
  if (E.on) return;
  E.session++;
  Object.assign(E, {
    on: true,
    base: saved,
    draft: fit(clone(H.plan())),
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
    sizing: null,
    typedFt: {},
    typing: null,
    shown: null,
    lost: false,
    pinBase: null,
    pinMark: null,
    newRacks: {}, // what Add › Rack asked for each new rack, by id (SU:3a): { sides: "both" | "w" | "e", len, levels }
    rackAsk: null, // the Add › Rack form's values while it is open: { len, levels, sides }
    delAsk: null, // a rack whose labels were printed, asked about before it is deleted: its id
    delOk: new Set(), // racks whose labels were printed, deleted with Delete after the question (SU:3a)
    measureAsk: false, // Measured floor plan chosen on a sketch: asked first, on the walls' panel (SU:3b)
  });
  E.baseJson = JSON.stringify(E.draft);
  H.card.classList.add("editing");
  H.wrap.classList.add("editing");
  H.bar.hidden = false;
  H.panel.hidden = false;
  render();
  bar();
  panel();
  if (pick && find(pick)) {
    select(pick);
    const del = H.panel.querySelector('[data-ed-act="delete"]');
    if (del) return del.focus({ preventScroll: true });
  }
  H.bar.querySelector(".edlead").focus({ preventScroll: true });
}

// A rack or shelf was saved: "Rack 1 isn't saved yet" in the bar is over.
export function rackSaved() {
  if (!E.on || !E.bad.length) return;
  E.bad = [];
  bar();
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

// Leaves the editor when nothing on the plan was changed (Show me's last rack): false when there is something to save.
export function leaveUnchanged() {
  if (!E.on || E.saving || E.conflict || dirty() || racksTyped()) return false;
  end(null);
  return true;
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
  H.end(items, items ? E.newRacks : null);
  H.startBtn.focus({ preventScroll: true });
}

/* ---- drawing ---- */
function render() {
  E.draft = fit(E.draft);
  H.show(E.draft);
  // What the selected shape overlaps changes as things are dragged (the rest of the panel isn't redrawn then).
  const o = H.panel.querySelector("#edOver"),
    it = E.sel && find(E.sel);
  if (o && it) {
    const t = overlapText(it);
    o.textContent = t;
    o.hidden = !t;
  }
}
// A rack's length or depth was saved (here or by another admin): a measured plan draws it at its new size.
export function refit() {
  if (!E.on) return;
  const was = JSON.stringify(E.draft),
    clean = !dirty();
  render();
  const now = JSON.stringify(E.draft);
  if (now === was) return; // nothing drawn differently: Add's size boxes keep the cursor
  if (clean) E.baseJson = now; // not a change of this admin's: Cancel needn't ask
  bar();
}
// Called by app.js after every redraw of the plan: keyboard focus goes back where it was.
export function afterDraw() {
  if (!E.on || !E.focus) return;
  // Only when the redraw took focus away from the plan: typing in the side panel, or a button, keeps it.
  const a = document.activeElement;
  if (a && a !== document.body && !H.wrap.contains(a)) return;
  const el = H.wrap.querySelector(`[data-ed="${CSS.escape(E.focus)}"]`);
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
  // Measured plan: shapes drawn over each other are outlined (each counts its whole size, BA:5a).
  const over = new Set(overlaps(E.draft).flat());
  for (const o of over)
    s += `<rect class="ed-over" data-over="${esc(o.id)}" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" stroke-width="${n(2 * u)}" stroke-dasharray="${n(6 * u)} ${n(4 * u)}"/>`;
  const it = E.sel && find(E.sel);
  if (it) {
    s += `<rect class="ed-sel" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" stroke-width="${n(2.5 * u)}"/>`;
    // A measured plan's sizes are typed, never dragged: no corner handles (BA:5a).
    if (sizeLocked(it, E.draft)) return s + `</g>`;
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
    act = document.activeElement && H.bar.contains(document.activeElement) && document.activeElement.dataset.edAct,
    box =
      document.activeElement &&
      H.bar.contains(document.activeElement) &&
      document.activeElement.tagName === "INPUT" &&
      document.activeElement.id;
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
    !it
      ? "Select anything on the floor plan: tap or click it."
      : !sizeLocked(it, E.draft)
        ? `<b>${esc(label(it))}</b> · ${Math.round(it.w)} × ${Math.round(it.h)}. Drag to move it, drag a corner to resize it, or use the arrow keys (Shift moves 10).`
        : it.kind === "building"
          ? `<b>${esc(label(it))}</b>${goodSize(it.lengthFt) && goodSize(it.widthFt) ? ` · ${ftNum(it.lengthFt)} × ${ftNum(it.widthFt)} ft` : ""}. Drag an edge to move them; their shape comes from the building's real size.`
          : it.kind === "rack"
            ? `<b>${esc(label(it))}</b>. Drag to move it, or use the arrow keys. Its size comes from its length and depth.`
            : `<b>${esc(label(it))}</b>${sizeText(it) ? ` · ${sizeText(it)}` : " · no size yet"}. Drag to move it, or use the arrow keys. Type its length and width to change its size.`
  }</p>`;
  if (E.lost)
    h += `<p class="msg bad" role="alert">You're no longer an admin, so the floor plan can't be saved. Press Cancel to leave the editor.</p>`;
  if (E.saving && E.slow)
    h += `<p class="msg bad" role="alert">Still trying to save. The connection may be down: wait, or press Cancel. If the save goes through later, every phone will show it.</p>`;
  else if (E.bad.length) h += `<p class="msg bad" role="alert">${E.bad.map(esc).join(" ")}</p>`;
  else if (E.note) h += `<p class="msg ok" role="status">${esc(E.note)}</p>`;
  h += `<div class="btns"><button class="btn" type="button" data-ed-act="add" aria-expanded="${E.adding}" aria-controls="edAdd"${off}>Add</button><button class="btn" type="button" data-ed-act="undo"${E.undo.length && !E.saving ? "" : " disabled"}>Undo</button><button class="btn" type="button" data-ed-act="cancel"${cancelOff}>Cancel</button><button class="btn go" type="button" data-ed-act="save"${off}>${E.saving ? "Saving…" : "Save"}</button><button class="btn" type="button" data-ed-act="prev"${prev && !E.saving ? "" : " disabled"}>Go back to the version before the last save</button></div>`;
  if (E.sizing === "rack" && !E.saving) {
    // Add › Rack (SU:3a): its length, levels and which sides have an aisle; the letters come when the plan is saved.
    const q = E.rackAsk,
      r = (v, text) =>
        `<label class="chk"><input type="radio" id="edRackSides-${v}" name="edRackSides" value="${v}"${q.sides === v ? " checked" : ""}>${text}</label>`,
      next = rackNextWords();
    h += `<div class="form edsize edrackadd" id="edAddSize" role="group" aria-label="Rack: its length, levels and aisles"><p class="legend"><b>Rack</b>: its length, levels and aisles. Levels' heights and the depth are set after, in Edit rack.</p><div class="g2"><label>Length (in)<input id="edRackLen" type="number" inputmode="numeric" min="${RACK_LEN_MIN}" max="${RACK_LEN_MAX}" step="1" autocomplete="off" value="${esc(q.len)}" data-infeet><small class="infeet">${inFeet(q.len)}</small></label><label>Levels<input id="edRackLv" type="number" inputmode="numeric" min="1" max="6" step="1" autocomplete="off" value="${esc(q.levels)}"></label></div><fieldset class="edfill"><legend>Aisles</legend>${r("both", "Both sides: two aisles")}${r("w", "Left side only")}${r("e", "Right side only")}</fieldset><p class="legend" id="edRackNext" aria-live="polite">${next.words}</p><div class="btns"><button class="btn go" type="button" data-ed-act="addrack"${next.ok ? "" : " disabled"}>Add rack</button><button class="btn" type="button" data-ed-act="addback">Back</button></div></div>`;
  } else if (E.sizing && !E.saving) {
    // A measured plan asks for the size first (BA:5a): "Tenant area: Length __ ft × Width __ ft".
    const a = ADD.find(x => x.key === E.sizing);
    h += `<div class="form edsize" id="edAddSize" role="group" aria-label="${esc(a.name)}: its real size"><p class="legend"><b>${esc(a.name)}</b>: its real size, in feet (38 ft 1 in is 38.08).</p><div class="g2"><label>Length (ft), left to right<input id="edNewLen" type="number" inputmode="decimal" min="${MIN_SIZE}" max="${MAX_FT}" step="any" autocomplete="off" value="${esc(E.newSize[0])}"></label><label>Width (ft), back to front<input id="edNewWid" type="number" inputmode="decimal" min="${MIN_SIZE}" max="${MAX_FT}" step="any" autocomplete="off" value="${esc(E.newSize[1])}"></label></div><div class="btns"><button class="btn go" type="button" data-ed-act="addsized">Add ${esc(a.name.toLowerCase())}</button><button class="btn" type="button" data-ed-act="addback">Back</button></div></div>`;
  } else if (E.adding && !E.saving) {
    h += `<div class="btns edadd" id="edAdd" role="group" aria-label="Add to the floor plan">${ADD.map(a => {
      const full = FULL[a.key] && FULL[a.key]();
      return `<button class="btn" type="button" data-ed-add="${esc(a.key)}"${full ? " disabled" : ""}>${esc(a.name)}${full ? ` (${full})` : ""}</button>`;
    }).join("")}</div>`;
  }
  H.bar.innerHTML = h;
  H.panel.inert = E.saving;
  // Keep keyboard focus on the same button, or in the same box (Add's size), after the bar is redrawn (standard 23).
  const again =
    (act && H.bar.querySelector(`[data-ed-act="${act}"]:not([disabled])`)) || (box && document.getElementById(box));
  if (again) again.focus({ preventScroll: true });
}

// The first task (TU:2), on a new copy just set up, until its first Save or "I've got it": what to do to make the map
// look like the warehouse, in place of "Nothing selected". An empty floor plan is told to add its racks instead.
function firstTaskHtml() {
  const empty = !E.draft.some(i => i.kind === "rack"),
    steps = empty
      ? [
          "<b>Add</b> each rack: press Add, then Rack.",
          "<b>Drag</b> it to where it stands in your building.",
          "<b>Add</b> the shelves, docks and floor storage you have.",
        ]
      : [
          "<b>Drag</b> each rack to where it stands in your building.",
          "<b>Tap a rack</b> to change its length, depth and levels, or delete it.",
          "<b>Add</b> the racks, shelves and docks the sample doesn't have.",
        ];
  return `<div class="edtask"><h3 tabindex="-1">Make the map look like your warehouse</h3><p class="legend">${empty ? "Your floor plan is empty. Three things to do:" : "Your sample warehouse is on the map. Three things to do, in any order:"}</p><ol class="edsteps">${steps.map(t => `<li><span>${t}</span></li>`).join("")}</ol><p class="legend">Then press <b>Save</b>. Nobody else sees it until you do.</p><div class="btns"><button class="btn go" type="button" data-ed-act="ftshow">Show me step 1</button><button class="btn" type="button" data-ed-act="ftok">I've got it</button></div></div>`;
}

// The side panel: what's selected, and what can be changed about it. Drawn again only when the selection changes
// (or Undo, Add, Delete), so typing in it, or a half-filled rack form, isn't wiped by a drag.
function panel(force) {
  if (!E.on) return;
  const it = E.sel && find(E.sel);
  if (!force && it && it.kind === "rack" && E.shown === it.id) return;
  // A shelf's panel (BA:6) is drawn again (its name after Undo, its size after Turn), but its Edit shelf form, maybe
  // half filled in, is kept as it is and put back (standard 23).
  const keep = it && it.kind === "shelf" && E.shown === it.id ? H.panel.querySelector(".edrack") : null;
  E.shown = it ? it.id : null;
  E.typing = null;
  let h;
  if (!it)
    h =
      !E.lost && H.firstTask && H.firstTask()
        ? firstTaskHtml()
        : `<h3 tabindex="-1">Nothing selected</h3><p class="legend">Tap or click anything on the floor plan to change it, or press Add to put something new on it.</p>`;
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
      // A shelf with its setup (BA:6) is drawn from its length and depth, typed in the Edit shelf form below.
      const shelf = it.kind === "shelf" ? H.shelf(it.id) : null;
      if (measured() && SIZED.has(it.kind) && !(shelf && shelf.letter)) {
        // Measured floor plan (BA:5a): its real size, typed; its drawn size comes from it.
        const box = (id, k, text) =>
          `<label>${text}<input id="${id}" type="number" inputmode="decimal" min="${MIN_SIZE}" max="${MAX_FT}" step="any" value="${it[k] ?? ""}" autocomplete="off"></label>`;
        h += `<div class="g2">${box("edLen", "lengthFt", "Length (ft), left to right")}${box("edWid", "widthFt", "Width (ft), back to front")}</div><p class="legend edsqft" aria-live="polite">${esc(sizeText(it) || "No size yet: type its length and width. Until then it isn't counted.")}</p>`;
        if (it.ftGuess)
          h += `<div class="warnbox edguess"><p>Worked out from the drawing: check this.</p><button class="btn" type="button" data-ed-act="sizeok">The size is right</button></div>`;
      }
      if (it.kind === "floor")
        h += `<p class="legend edcode">Known as <b>Floor ${esc(it.code)}</b>. The letter stays the same when it's renamed, moved, resized or turned.${
          H.loadsOn(it.code)
            ? ` ${H.loadsOn(it.code) === 1 ? "1 load is" : `${H.loadsOn(it.code)} loads are`} on it, so it can't be deleted until they're moved.`
            : ""
        }</p>`;
      if (shelf)
        h += shelf.letter
          ? `<p class="legend edcode">Known as <b>${esc(it.name)} · ${esc(shelf.letter)}</b>: the letter never changes.${
              shelf.items
                ? ` ${shelf.items === 1 ? "1 item is" : `${shelf.items} items are`} on it, so it can't be deleted until they're moved.`
                : ""
            }</p>`
          : `<p class="legend edcode">${shelfNext(it) ? `It gets the letter <b>${esc(shelfNext(it))}</b> when the floor plan is saved; then items can go on it.` : "No letters are left for a new shelf."}</p>`;
      h += `</div><p class="warnbox edover" id="edOver"${overlapText(it) ? "" : " hidden"}>${esc(overlapText(it))}</p><div class="btns"><button class="btn" type="button" data-ed-act="turn">Turn a quarter turn</button><button class="btn" type="button" data-ed-act="delete">Delete</button></div>${shelf && shelf.letter && !E.lost ? `<h3 class="edshelf">Edit shelf</h3><div class="edrack"></div>` : ""}`;
    } else if (it.kind === "rack" && E.lost)
      h += `<p class="legend">Only admins can change a rack's length and levels.</p>`;
    else if (it.kind === "rack" && H.rack(it.id).pending && H.rack(it.id).added) {
      // A rack just added, not saved yet (SU:3a): what it gets on Save, and Delete. Edit rack comes once it's saved.
      const q = E.newRacks[it.id] || { sides: "both", len: 1200, levels: 3 },
        next = H.letters(E.draft, E.newRacks)[it.id];
      h += `<p class="legend">Drag it to move it${measured() ? "" : ", or a corner to resize the drawing"}. ${q.len.toLocaleString("en-US")} in long, ${q.levels === 1 ? "1 level" : `${q.levels} levels`}.</p><p class="legend edcode">${
        next
          ? `It gets ${next.length === 2 ? `aisles <b>${next[0]}</b> and <b>${next[1]}</b>` : `aisle <b>${next[0]}</b>`} when the floor plan is saved; then items can go on it, and its levels' heights and depth are set in Edit rack.`
          : "No aisle letters are left for it."
      }</p>${rackDelete(it)}`;
    } else if (it.kind === "rack") {
      // A rack added on screen (SU:3a) also says its aisles and has Delete, between the words and Edit rack.
      const known = H.rack(it.id).added ? rackKnown(it) : "";
      h += measured()
        ? `<p class="legend">Drag it to move it. It's drawn at its real length and depth below (one side's depth × its sides). Save rack saves them straight away; the floor plan's Save saves them too.${H.racks()[it.id] && !(H.racks()[it.id].depth > 0) ? " <b>No depth yet:</b> it's drawn at its old width until one is entered." : ""}</p>${known}<p class="warnbox edover" id="edOver"${overlapText(it) ? "" : " hidden"}>${esc(overlapText(it))}</p><div class="edrack"></div>`
        : `<p class="legend">Drag it to move it, or a corner to resize the drawing. Its real length and levels are below. Save rack saves them straight away; the floor plan's Save saves them too.</p>${known}<div class="edrack"></div>`;
    } else if (it.kind === "dock")
      h += `<p class="legend">Docks can be moved and resized, not renamed or deleted: dock labels (D-1) and shipped items carry the number.</p>`;
    else {
      // The building's real size: square feet everywhere come from it (BA:1). Empty until someone measures it.
      const ft = (id, k, text) =>
        `<label>${text}<input id="${id}" type="number" inputmode="decimal" min="1" max="${MAX_FT}" step="any" value="${it[k] ?? ""}" autocomplete="off"></label>`;
      const on = !!it.measured,
        r = (v, c, text) =>
          `<label class="chk"><input type="radio" name="edMeasured" value="${v}"${c ? " checked" : ""}>${text}</label>`;
      h += `<p class="legend">${on ? "Drag an edge of the walls to move them. Their shape comes from the building's real size." : "Drag an edge of the walls to move them, or a corner to resize them."}</p><div class="form">${ft("edLenFt", "lengthFt", "Real length (ft), along the back wall")}${ft("edWidFt", "widthFt", "Real width (ft), back wall to the front")}</div><p class="legend">Measured inside the walls. ${on || !NEW_COPY ? "Square feet on the floor plan and in the Space card are worked out from it." : "A measured floor plan is drawn from it, with square feet everywhere."}</p>`;
      // Measured or sketch (BA:5a, ADR 0012). A sketch shows no square feet of the building or floor (SU:3b). Once a
      // measured plan is saved, Sketch isn't offered: the sizes typed would be thrown away.
      const MEASURED_WORDS = "Measured floor plan: every shape has its real size in feet; square feet are exact";
      if (savedMeasured()) h += `<p class="legend edmeasured"><b>${MEASURED_WORDS}.</b></p>`;
      else
        h += `<fieldset class="edfill edmeasured"><legend>Floor plan</legend>${r(1, on, MEASURED_WORDS)}${r(0, !on, NEW_COPY ? "Sketch floor plan: shapes dragged to look right; no square feet of the building or floor" : "Sketch floor plan: shapes dragged to look right; square feet are about right")}</fieldset>${
          E.measureAsk && !on
            ? `<div class="warnbox edask edmask" role="alert"><p>This redraws your map from the sizes you type. Each shape is marked check this until its size is typed. Continue?</p><div class="btns"><button class="btn go" type="button" data-ed-act="measure">Continue</button><button class="btn" type="button" data-ed-act="keepsketch">Keep the sketch</button></div></div>`
            : ""
        }`;
      // GK's measurements (BA:5a's table) in one step, for a plan saved before they were built in. GK's copy only.
      if (COPY.builtInPlan)
        h += `<p class="legend">GK's measured sizes: walls 195 × 175 ft, and every area, floor storage, shelf and stage zone at its real size and place from the measurements. Names and colours stay.</p><div class="btns"><button class="btn" type="button" data-ed-act="builtin">Use GK's measured sizes</button></div>`;
    }
  }
  if (!keep) H.keepRackForm(H.panel.querySelector(".rackform"));
  H.panel.innerHTML = h;
  const host = H.panel.querySelector(".edrack");
  if (host && keep && keep.querySelector(".rackform")) host.replaceWith(keep);
  else if (it && (it.kind === "rack" || it.kind === "shelf") && !E.lost && host) H.rackForm(host, it.id);
}
// A new shelf's letter once saved: after the new racks', and a rack deleted meanwhile may give one back (SU:3a).
const shelfNext = it => (H.letters(E.draft, E.newRacks)[it.id] || [])[0] || null;
// A saved rack added on screen (SU:3a): its aisles, whether its letters can still be given back, and Delete.
function rackKnown(it) {
  const r = H.rack(it.id),
    aisles = r.letters.length === 2 ? `aisles ${r.letters[0]} and ${r.letters[1]}` : `aisle ${r.letters[0]}`;
  return `<p class="legend edcode">Known as <b>${esc(it.name)} · ${aisles}</b>${
    r.printed
      ? ": the letters never change now that its labels are printed."
      : ". Its rack labels haven't been printed, so its letters can still be given back."
  }${r.items ? ` ${r.items === 1 ? "1 item is" : `${r.items} items are`} on it, so it can't be deleted until they're moved.` : ""}</p>${rackDelete(it)}`;
}
// Delete for a rack added on screen; once its labels are printed it asks first (its letters are never given again).
function rackDelete(it) {
  const r = H.rack(it.id);
  if (E.delAsk === it.id && r.printed)
    return `<div class="warnbox edask" role="alert"><p>Delete ${esc(it.name)}? Its labels were printed, so ${r.letters.join(" and ")} ${r.letters.length === 2 ? "are" : "is"} never given to another rack: take its labels down.</p><div class="btns"><button class="btn go" type="button" data-ed-act="delrack">Delete ${esc(it.name)}</button><button class="btn" type="button" data-ed-act="keeprack">Keep it</button></div></div>`;
  return `<div class="btns"><button class="btn" type="button" data-ed-act="delete">Delete</button></div>`;
}
// Typing a name or picking a colour: the plan shows it as you go; Undo takes back the whole field at once.
function panelInput(e) {
  const it = E.sel && find(E.sel),
    f = {
      edName: "name",
      edColor: "color",
      edLenFt: "lengthFt",
      edWidFt: "widthFt",
      edLen: "lengthFt",
      edWid: "widthFt",
    }[e.target.id];
  if (!E.on || E.saving || !it || !f) return;
  // The walls' size typed while Measured is being asked: the question goes (it would draw from another size).
  if (E.measureAsk && (f === "lengthFt" || f === "widthFt")) {
    E.measureAsk = false;
    H.panel.querySelector(".edmask")?.remove();
    const sk = H.panel.querySelector('[name="edMeasured"][value="0"]');
    if (sk) sk.checked = true;
  }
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
    // Typed: no longer worked out from the drawing, once both length and width have been typed (or confirmed).
    if (e.target.id === "edLen" || e.target.id === "edWid") {
      (E.typedFt[it.id] = E.typedFt[it.id] || new Set()).add(f);
      if (E.typedFt[it.id].size === 2) delete next.ftGuess;
    }
  } else next[f] = e.target.value.slice(0, 60);
  if (it.kind === "building" && it.measured && (f === "lengthFt" || f === "widthFt")) {
    // A measured plan's walls take the building's shape: worked out again from the plan as it was before this box was
    // typed in (the last Undo step), so typing 1, 17, 175 doesn't squash and stretch everything on the way (BA:5a).
    const before = JSON.parse(E.undo[E.undo.length - 1]),
      walls = { ...before.find(i => i.id === it.id), [f]: next[f] };
    if (next[f] === undefined) delete walls[f];
    E.draft = stretch(
      before.map(i => (i.id === it.id ? walls : i)),
      H.racks(),
    );
    rescaled(before);
  } else replace(it.id, next);
  E.bad = [];
  E.note = "";
  render();
  bar();
  H.panel.querySelector("h3").textContent = label(find(it.id));
  const sq = H.panel.querySelector(".edsqft"),
    g = H.panel.querySelector(".edguess");
  if (sq)
    sq.textContent = sizeText(find(it.id)) || "No size yet: type its length and width. Until then it isn't counted.";
  if (g && !find(it.id).ftGuess) g.remove();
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
  if (e.target.name === "edMeasured") {
    const on = e.target.value === "1";
    if (on) {
      // Needs the building's real size first; then asked once (SU:3b), and Continue turns it measured (toMeasured).
      if (!turnMeasured(E.draft, H.racks())) {
        E.bad = ["Type the building's real length and width first: a measured floor plan is drawn from them."];
        bar();
        e.target.checked = false;
        H.panel.querySelector('[name="edMeasured"][value="0"]').checked = true;
        return;
      }
      E.measureAsk = true;
      E.bad = [];
      if (!NEW_COPY) return toMeasured(); // GK's copy: straight away, as before
      bar();
      panel(true);
      H.panel.querySelector('[data-ed-act="measure"]').focus({ preventScroll: true });
      return;
    }
    E.measureAsk = false;
    change(() => replace(it.id, (({ measured, ...w }) => w)(it)));
    bar();
    panel();
    H.panel.querySelector('[name="edMeasured"][value="0"]').focus();
    return;
  }
  if (e.target.name === "edFill") {
    const fill = e.target.value === "1";
    change(() => replace(it.id, { ...it, fill }));
    panel();
    H.panel.querySelector(`[name="edFill"][value="${fill ? 1 : 0}"]`).focus();
  }
}

// Continue, after the question (SU:3b): the walls take the building's shape and everything stretches with them once;
// every shape gets its drawn size in feet, marked check this. The size it is drawn from is the one typed now (typing
// in the size boxes takes the question away, standard 24).
function toMeasured() {
  const it = E.sel && find(E.sel);
  if (!E.measureAsk || !it || it.kind !== "building" || E.saving) return;
  E.measureAsk = false;
  const next = turnMeasured(E.draft, H.racks());
  if (!next) {
    E.bad = ["Type the building's real length and width first: a measured floor plan is drawn from them."];
    bar();
    panel(true);
    return;
  }
  change(() => (E.draft = next));
  rescaled(JSON.parse(E.undo[E.undo.length - 1]));
  E.note = "Floor plan stretched to the building's real shape. Undo takes it back.";
  H.toast("Floor plan stretched to the building's real shape");
  bar();
  panel();
  H.panel.querySelector('[name="edMeasured"][value="1"]')?.focus({ preventScroll: true });
}

// Add › Rack (SU:3a): the letters a new rack with the aisles chosen would get when the plan is saved, in words.
const NEW = "+new",
  MIN_DRAW = 12;
function rackNextWords() {
  const sides = E.rackAsk.sides,
    n = sides === "both" ? 2 : 1,
    next = H.letters([...E.draft, { id: NEW, kind: "rack" }], { ...E.newRacks, [NEW]: { sides } })[NEW];
  return next
    ? {
        ok: true,
        words: `It gets the next free aisle ${n === 2 ? "letters, left side first" : "letter"} (here <b>${next.join("</b> and <b>")}</b>), when the floor plan is saved.`,
      }
    : { ok: false, words: `No aisle letters are left for ${n === 2 ? "two more aisles" : "another aisle"}.` };
}
// Add › Rack's form checked, then the rack goes in the middle: drawn as long as it is (at the walls' scale, or GK's
// when they have no size) and 50 in deep a side; a measured plan draws it at its length and depth once saved.
function addRack() {
  if (E.sizing !== "rack" || E.saving) return;
  const q = E.rackAsk,
    num = v => (String(v).trim() === "" ? NaN : Number(v)),
    len = num(q.len),
    lv = num(q.levels);
  const bad = [];
  if (!Number.isInteger(len) || len < RACK_LEN_MIN || len > RACK_LEN_MAX)
    bad.push(`Type the rack's length in whole inches, ${RACK_LEN_MIN} to ${RACK_LEN_MAX.toLocaleString("en-US")}.`);
  if (!Number.isInteger(lv) || lv < 1 || lv > 6) bad.push("A rack has 1 to 6 levels.");
  if (!rackNextWords().ok) bad.push("No aisle letters are left.");
  if (bad.length) {
    E.bad = bad;
    bar();
    H.bar
      .querySelector(Number.isInteger(len) && len >= RACK_LEN_MIN && len <= RACK_LEN_MAX ? "#edRackLv" : "#edRackLen")
      ?.focus({ preventScroll: true });
    return;
  }
  add("rack", null, { sides: q.sides, len, levels: lv });
}

// Add: a new one in the middle of the warehouse, selected, so it can be dragged (or nudged) where it goes.
// In a measured plan an area, floor storage, shelf or stage zone asks for its size first (addSized), then comes here.
function add(key, size, rack) {
  const a = ADD.find(x => x.key === key),
    W = E.draft.find(i => i.kind === "building");
  if (!a || (FULL[a.key] && FULL[a.key]())) return;
  if (a.kind === "rack" && !rack) {
    // Add › Rack asks first (SU:3a).
    E.adding = false;
    E.sizing = "rack";
    E.rackAsk = E.rackAsk || { len: "1200", levels: "3", sides: "both" };
    E.bad = [];
    E.note = "";
    bar();
    H.bar.querySelector("#edRackLen").focus({ preventScroll: true });
    return;
  }
  if (!size && measured() && SIZED.has(a.kind)) {
    E.adding = false;
    E.sizing = key;
    E.newSize = ["", ""];
    E.bad = [];
    E.note = "";
    bar();
    H.bar.querySelector("#edNewLen").focus({ preventScroll: true });
    return;
  }
  const mid = { x: W.x + W.w / 2, y: W.y + W.h / 2 };
  let it = makeItem(a.kind, { items: E.draft }, mid, {
    ...a.opts,
    ...(a.kind === "shelf" || a.kind === "rack" ? { taken: H.shelfIds() } : {}),
  });
  if (!it) return;
  if (rack) {
    // Drawn at its length on the walls' scale (feet per unit), 50 in deep a side, centred where it would have gone.
    const perFt = W.lengthFt > 0 ? W.w / W.lengthFt : 950 / 195,
      w = Math.max(MIN_DRAW, Math.round(((rack.sides === "both" ? 100 : 50) / 12) * perFt)),
      // On a sketch a rack longer than the walls are drawn is drawn as long as they are (its real length stays).
      h = Math.max(MIN_DRAW, Math.round(Math.min((rack.len / 12) * perFt, measured() ? Infinity : W.h)));
    it = { ...it, w, h, x: Math.round(mid.x - w / 2), y: Math.round(mid.y - h / 2) };
    E.newRacks = { ...E.newRacks, [it.id]: { ...rack } };
    E.rackAsk = null;
  }
  if (size && measured()) {
    // Drawn at its real size, centred where it would have gone.
    it = fit([W, { ...it, ...size }])[1];
    it = { ...it, x: Math.round(mid.x - it.w / 2), y: Math.round(mid.y - it.h / 2) };
  }
  // Added twice in a row: the second one sits a little apart, so both can be seen and picked.
  while (E.draft.some(i => i.x === it.x && i.y === it.y)) it = moveItem(it, 12, 12);
  E.adding = false;
  E.sizing = null;
  change(() => {
    E.draft = [...E.draft, it];
    E.sel = E.focus = it.id;
  });
  E.note = `${label(it)} added in the middle of the floor plan. Drag it where it goes.`;
  bar();
  panel();
  afterDraw(); // the Add menu just closed: keyboard focus goes to the new one, so arrow keys move it
}

// Add's size form (measured plan): both sizes in feet, then the new one goes in the middle.
function addSized() {
  if (!E.sizing || E.saving) return;
  const get = id => {
    const el = H.bar.querySelector("#" + id);
    return el && !(el.validity && el.validity.badInput) && el.value.trim() !== "" ? Number(el.value) : NaN;
  };
  const lengthFt = get("edNewLen"),
    widthFt = get("edNewWid");
  if (!goodSize(lengthFt) || !goodSize(widthFt)) {
    E.bad = [
      `Type its length and width in feet, each between ${MIN_SIZE} and ${MAX_FT.toLocaleString("en-US")}, to two decimal places.`,
    ];
    bar();
    H.bar.querySelector(goodSize(lengthFt) ? "#edNewWid" : "#edNewLen").focus({ preventScroll: true });
    return;
  }
  add(E.sizing, { lengthFt, widthFt });
}

/* ---- changing the draft ---- */
function snapshot() {
  E.typing = null;
  E.undo.push(JSON.stringify(E.draft));
  if (E.undo.length > 200) E.undo.shift();
}
// Pins follow the plan (FP:2, ADR 0014): when a whole-plan tool moves every shape (Measured floor plan, the walls' real
// size, Use GK's measured sizes), the plan before the first such step of this edit is kept, until Undo takes that step
// back. On Save, each pinned load's pin moves with the shape it was nearest to (H.pinsFollow).
function rescaled(before) {
  if (E.pinBase) return;
  E.pinBase = before;
  E.pinMark = E.undo.length;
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
  if (id !== E.delAsk) E.delAsk = null;
  if (id !== E.sel) E.measureAsk = false;
  E.sel = id;
  E.focus = id;
  render();
  bar();
  panel();
}
function undo() {
  if (!E.undo.length || E.saving) return;
  E.draft = JSON.parse(E.undo.pop());
  if (E.pinBase && E.undo.length < E.pinMark) E.pinBase = E.pinMark = null;
  if (E.sel && !find(E.sel)) E.sel = E.focus = null;
  E.sizing = null; // Add's size form: the plan it was asked for may no longer be measured
  E.measureAsk = false;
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
  // Add's size boxes are in the bar (BA:5a): their keys are theirs too.
  if (field || (a && a !== document.body && !H.wrap.contains(a) && !H.bar.contains(a) && !H.panel.contains(a))) return;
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

function deleteRack(it, sure) {
  const r = H.rack(it.id);
  if (!r.added) return;
  if (r.items) {
    E.delAsk = null;
    E.bad = [`Move the ${r.items === 1 ? "1 item" : `${r.items} items`} off ${it.name} first.`];
    bar();
    return panel(true);
  }
  // The question names only what it asked about: pressed for another rack, or asked before its labels were printed
  // and printed since, it asks (again) instead (standard 24).
  if (r.printed && !(sure && E.delAsk === it.id)) {
    E.delAsk = it.id;
    E.bad = [];
    panel(true);
    H.panel.querySelector('[data-ed-act="delrack"]')?.focus({ preventScroll: true });
    return;
  }
  E.delAsk = null;
  if (r.printed) E.delOk.add(it.id);
  const letters = r.letters || H.letters(E.draft, E.newRacks)[it.id] || [];
  change(() => {
    E.draft = E.draft.filter(i => i.id !== it.id);
    E.sel = E.focus = null;
  });
  E.note = r.pending
    ? `${label(it)} deleted. Undo brings it back.`
    : r.printed
      ? `${label(it)} deleted. Take its labels down. Undo brings it back.`
      : `${label(it)} deleted. When you save, ${letters.length === 2 ? `aisles ${letters[0]} and ${letters[1]} are` : `aisle ${letters[0]} is`} given back for the next rack. Undo brings it back.`;
  bar();
  panel();
  H.panel.querySelector("h3").focus({ preventScroll: true });
}

/* ---- Undo, Cancel, Save, whose version to keep, the version before the last save ---- */
function barClick(e) {
  const ad = e.target.closest("[data-ed-add]");
  if (ad && !ad.disabled && !E.saving) return add(ad.dataset.edAdd);
  const b = e.target.closest("[data-ed-act]");
  if (!b || b.disabled) return;
  const a = b.dataset.edAct,
    it = E.sel && find(E.sel);
  if (a === "ftok") {
    H.firstTaskDone();
    panel(true);
    return H.panel.querySelector("h3")?.focus({ preventScroll: true });
  }
  if (a === "ftshow") return H.firstTaskShow(E.draft.filter(i => i.kind === "rack"));
  if (a === "addsized") return addSized();
  if (a === "addrack") return addRack();
  // Delete a rack added on screen (SU:3a): never with items on it; after its labels are printed, asked once first.
  if ((a === "delete" || a === "delrack") && it && it.kind === "rack" && !E.saving)
    return deleteRack(it, a === "delrack");
  if (a === "measure") return toMeasured();
  if (a === "keepsketch") {
    E.measureAsk = false;
    panel(true);
    H.panel.querySelector('[name="edMeasured"][value="0"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === "keeprack") {
    E.delAsk = null;
    panel(true);
    H.panel.querySelector('[data-ed-act="delete"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === "addback") {
    E.sizing = null;
    E.adding = true;
    E.bad = [];
    bar();
    H.bar.querySelector("[data-ed-add]").focus({ preventScroll: true });
    return;
  }
  if (a === "sizeok" && it && it.ftGuess && !E.saving) {
    change(() => replace(it.id, (({ ftGuess, ...x }) => x)(it)));
    E.note = `${label(it)}: size checked.`;
    bar();
    panel();
    H.panel.querySelector("#edLen")?.focus({ preventScroll: true });
    return;
  }
  // GK's measured sizes onto a sketch plan saved before BA:5a: one step, Undo takes it back, Save keeps it.
  if (a === "builtin" && COPY.builtInPlan && it && it.kind === "building" && !E.saving) {
    change(() => (E.draft = useBuiltIn(E.draft, H.racks())));
    rescaled(JSON.parse(E.undo[E.undo.length - 1]));
    E.note =
      "GK's measured sizes put in: 195 × 175 ft, every shape at its real size. Save to keep them; Undo takes them back.";
    H.toast("GK's measured sizes put in");
    bar();
    panel();
    H.panel.querySelector('[data-ed-act="builtin"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === "add") {
    E.adding = !E.adding;
    E.sizing = null;
    bar();
    if (E.adding) H.bar.querySelector("[data-ed-add]").focus({ preventScroll: true });
  } else if ((a === "turn" || a === "delete") && it && CHANGEABLE.has(it.kind) && !E.saving) {
    if (a === "turn") {
      change(() => replace(it.id, turn(it)));
      // A measured plan's size boxes show the swapped length and width (BA:5a); the button keeps the cursor.
      if (measured() && SIZED.has(it.kind)) {
        panel();
        H.panel.querySelector('[data-ed-act="turn"]').focus({ preventScroll: true });
      }
      return;
    }
    // Floor storage with loads on it can't be deleted (BA:4b): they'd be on a floor storage that isn't there.
    const n = it.kind === "floor" ? H.loadsOn(it.code) : 0;
    if (n) {
      E.bad = [
        `Floor ${it.code} can't be deleted: ${n === 1 ? "1 load is" : `${n} loads are`} on it. Move them first.`,
      ];
      return bar();
    }
    // A shelf holding items can't be deleted (BA:6); an empty one can, and its letter is never given again.
    const k = it.kind === "shelf" ? H.shelf(it.id).items || 0 : 0;
    if (k) {
      E.bad = [`Move the ${k === 1 ? "1 item" : `${k} items`} off ${it.name} first.`];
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
    if ((dirty() || racksTyped()) && !confirm("Throw away your changes to the floor plan?")) return;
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

const andList = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
async function save(rev) {
  // Checked against the newest plan this screen knows of (on Keep mine: theirs), so no dock is taken away.
  E.bad = planProblems(E.draft, undefined, savedDocks(E.conflict || E.newer || E.base));
  // No floor storage with loads on it may go (Go back to the version before the last save, or Keep mine, could drop one).
  const letters = new Set(E.draft.filter(i => i.kind === "floor").map(i => i.code));
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    if (!letters.has(c) && H.loadsOn(c))
      E.bad.push(`Floor ${c} has loads on it, so it can't be taken off the floor plan. Move them first.`);
  // No rack with items on it may go either (SU:3a: Go back to the version before the last save, or Keep mine).
  for (const r of H.racksInUse ? H.racksInUse() : [])
    if (!E.draft.some(i => i.id === r.id && i.kind === "rack"))
      E.bad.push(`${r.name} has items on it, so it can't be taken off the floor plan. Move them first.`);
  // Nor a rack whose labels were printed, unless it was deleted with Delete, which asks first (Go back to the version
  // before the last save, or Keep mine, could drop one without a word).
  for (const r of H.racksPrinted ? H.racksPrinted() : [])
    if (!E.draft.some(i => i.id === r.id && i.kind === "rack") && !E.delOk.has(r.id) && !E.bad.length)
      E.bad.push(
        `${r.name}'s labels were printed, so it is taken off the floor plan only with Delete, which asks first. Undo, or keep the other version.`,
      );
  if (E.bad.length) return bar();
  // Sizes typed for racks and shelves are saved too, the open form's and the kept ones': not lost with the editor
  // closing. One that can't be saved is opened, so what's wrong is beside it.
  const racks = [];
  for (const id of [null, ...keptOnPlan()]) {
    if (id && !H.keptRacks().includes(id)) continue; // the open one, just saved
    if (id) select(id);
    const r = H.saveRackForm(H.panel.querySelector(".rackform"));
    if (r && r.bad) {
      E.bad = [`${r.name} isn't saved yet, so the floor plan isn't either. ${r.bad}`];
      return bar();
    }
    if (r) racks.push(r);
  }
  const saved = racks.map(r => r.name),
    rackWords = [...new Set(racks.map(r => r.words))].join(" ");
  // Nothing changed: there's nothing to send (and nobody else's save to choose against).
  if (!dirty() && !E.conflict) {
    end(null);
    H.toast(racks.length ? `${andList(saved)} saved. ${rackWords}` : "No changes to save.");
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
  // Measured plan: what has no size yet is said, not counted silently (it still saves; BA:5a).
  const missing = notMeasuredText(E.draft),
    moved = E.pinBase && H.pinsFollow ? H.pinsFollow(E.pinBase, E.draft) : 0;
  end(E.draft);
  H.toast(
    `${racks.length ? `${andList(["Floor plan", ...saved])} saved. ${rackWords}` : "Floor plan saved."} Every phone shows it within seconds.${moved ? ` ${moved === 1 ? "1 pin" : `${moved} pins`} moved with the plan.` : ""}${missing ? ` Still to measure: ${missing}` : ""}`,
  );
}
