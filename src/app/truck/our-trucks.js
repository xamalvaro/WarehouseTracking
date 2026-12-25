// Which truck (TP:6): the company's own trucks, picked by everyone, added and changed by admins (meta/trucks), then the
// usual sizes. A size typed on this phone before TP:6 is listed too, for this phone only. The sums are in
// src/ourtrucks.js. The truck of an open saved plan is the plan's own copy, so changing or deleting one of ours leaves it.
import { TRUCKS, goodTruck } from "../../packer.js";
import {
  AXLE_BOXES,
  KINDS,
  SIZE_KEYS,
  TRUCKS_MAX,
  TRUCK_NAME_MAX,
  axleBoxes,
  axleProblem,
  axlesOf,
  cleanName,
  liftgateOf,
  liftgateProblem,
  nameKey,
  numbersTo,
  ownLiftgate,
  sameTruck,
  sizeProblem,
  truckDoc,
  truckFrom,
  usualNumbers,
  usualTruck,
  wellsProblem,
} from "../../ourtrucks.js";
import * as Sync from "../../sync.js";
import { $, esc, toast } from "../base/dom.js";
import { parseCode } from "../base/places.js";
import { ADMIN } from "../data/from-server.js";
import { OPEN } from "./kept.js";
import { closePanel, panelOpen, showPanel } from "./panels.js";
import { wordsFor } from "./van-words.js";

// pick: "box26", "sprinter2500"…, the usual sizes; "mine:box26", the sizes typed on this phone; "our:<id>", one of ours.
const KEEP = "ns-truck",
  T = { pick: KINDS.box, sizes: {}, copy: null, ours: null, refused: false, stop: null, form: null },
  ADDED = new Map(); // added here and not in the database yet: { id: the row picked before }
let draw = () => {};

function keep() {
  try {
    // truck: what an older app reads.
    const { pick, sizes, copy } = T;
    localStorage.setItem(KEEP, JSON.stringify({ truck: truckOf(pick).id, sizes, pick, copy }));
  } catch (e) {} // private mode: this visit only
}
function load() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(KEEP) || "null");
  } catch (e) {}
  for (const id of Object.keys(TRUCKS)) {
    const s = d?.sizes?.[id];
    if (s && goodTruck(s)) T.sizes[id] = Object.fromEntries(SIZE_KEYS.map(k => [k, s[k]]));
  }
  T.copy = d?.copy ? truckFrom(truckDoc(d.copy)) : null;
  // Kept before TP:6: a kind, with the sizes typed for it if there were any.
  const pick = d?.pick || (T.sizes[d?.truck] ? `mine:${d.truck}` : d?.truck);
  if (typeof pick === "string" && truckOf(pick)) T.pick = pick;
}
// The truck a pick stands for, or null. One of ours not heard of yet is as this phone last had it.
function truckOf(pick) {
  const [how, id] = pick.split(/:(.*)/);
  if (how === "our") return T.ours?.[id] || T.copy;
  if (how === "mine") return T.sizes[id] ? { ...TRUCKS[id], ...T.sizes[id] } : null;
  return Object.hasOwn(TRUCKS, pick) ? TRUCKS[pick] : null;
}
export const truckNow = () => (OPEN ? OPEN.truck : truckOf(T.pick) || TRUCKS.box26);

// ---------- The list ----------
const byName = (a, b) => a[1].name.localeCompare(b[1].name, "en", { numeric: true });
// Every row: { pick, truck, note, id }. id: one of ours, to change.
function rows() {
  const ours = Object.entries(T.ours || {}).sort(byName),
    own = ours.map(([id, truck]) => ({ pick: `our:${id}`, truck, id })),
    // Ours can't be heard yet, or at all: the one picked is still here, as this phone has it.
    copy = T.pick.startsWith("our:") && !own.some(r => r.pick === T.pick) && T.copy,
    usual = Object.values(TRUCKS).flatMap(t => [
      { pick: t.id, truck: t },
      ...(T.sizes[t.id] ? [{ pick: `mine:${t.id}`, truck: truckOf(`mine:${t.id}`), note: "your size" }] : []),
    ]),
    all = [...own, ...(copy ? [{ pick: T.pick, truck: copy }] : []), ...usual],
    // The open plan's own copy, when no truck is like it any more.
    was = [];
  for (const truck of OPEN ? [OPEN.truck, OPEN.base.truck] : [])
    if (![...all, ...was].some(r => sameTruck(r.truck, truck)))
      was.push({ pick: `plan:${was.length}`, truck, note: "as saved" });
  return { own: copy ? all.slice(0, own.length + 1) : own, usual, was };
}
const allRows = () => Object.values(rows()).flat();
const isPicked = r => (OPEN ? sameTruck(r.truck, OPEN.truck) : r.pick === T.pick);
const nameOf = r => r.truck.name + (r.note ? `, ${r.note}` : "");
export const truckName = () => nameOf(allRows().find(isPicked) || { truck: truckNow() });
export const sizeLine = t => `${t.l} × ${t.w} × ${t.h} in · ${t.maxLbs.toLocaleString("en-US")} lbs`;
function rowHtml(r) {
  const on = isPicked(r),
    btn = !ADMIN
      ? ""
      : r.id && T.ours[r.id]
        ? `<button class="btn" type="button" data-tchange="${esc(r.id)}" aria-label="Change ${esc(r.truck.name)}">Change</button>`
        : r.note === "your size" && T.ours && !T.refused
          ? `<button class="btn" type="button" data-tmine="${r.truck.id}">Save as one of our trucks</button>`
          : "";
  return `<li${on ? ` class="here"` : ""}><button class="tkrow" type="button" data-tpick="${esc(r.pick)}" aria-pressed="${on}"><i></i><span><b>${esc(nameOf(r))}</b><small>${sizeLine(r.truck)}</small></span></button>${btn}</li>`;
}
export function renderTrucks(put) {
  $("#tkTruckName").textContent = truckName();
  if (!ADMIN && panelOpen() === "#tkSize") closePanel(); // made a worker meanwhile: the database would refuse it
  if (panelOpen() !== "#tkWhich") return;
  const { own, usual, was } = rows(),
    head = words => `<li class="cthead">${words}</li>`,
    none = T.refused
      ? "Our trucks aren't switched on for this map yet. The usual sizes work."
      : !T.ours
        ? navigator.onLine
          ? "Loading our trucks…"
          : "You're offline. Our trucks show here once you're connected."
        : ADMIN
          ? "None yet. Add a truck to keep its real sizes for everyone."
          : "None yet. An admin can add them here.";
  put(
    "#tkTruckList",
    (was.length ? head("In this plan") + was.map(rowHtml).join("") : "") +
      head("Our trucks") +
      (own.length ? own.map(rowHtml).join("") : `<li class="tknone"><small>${none}</small></li>`) +
      head("Usual sizes") +
      usual.map(rowHtml).join(""),
  );
  $("#tkAddTruck").hidden = !ADMIN || T.refused || !T.ours;
}
function choose(r) {
  if (OPEN) OPEN.truck = r.truck;
  else pickForList(r);
}
// The pick list's truck, whatever saved plan is open.
function pickForList(r) {
  T.pick = r.pick;
  T.copy = r.pick.startsWith("our:") ? r.truck : null;
  keep();
}

// ---------- Heard from the database ----------
export function listenOurs() {
  T.stop?.();
  T.stop = Sync.listenTrucks((list, { sure }) => {
    T.refused = !list;
    if (list && !sure && !Object.keys(list).length) return; // this phone's copy is empty: nothing is known yet
    T.ours = Object.fromEntries(
      Object.entries(list || {})
        .map(([id, d]) => [id, truckFrom(d)])
        .filter(([, t]) => t),
    );
    const id = T.pick.startsWith("our:") && T.pick.slice(4);
    if (id && T.ours[id]) {
      T.copy = T.ours[id];
      keep();
    } else if (id && ADDED.has(id) && list) {
      pickForList(ADDED.get(id)); // refused, and said so where it was sent
    } else if (id && list && sure) {
      const was = T.copy?.name || "That truck";
      pickForList({ pick: KINDS.box, truck: TRUCKS.box26 });
      toast(`${was} was deleted, so the usual box truck is picked now.`);
    }
    draw();
  });
}
export function leaveOurs() {
  T.stop?.();
  T.stop = null;
}

// ---------- Add or change one (admins) ----------
const form = () => $("#tkSize"),
  box = k => form().elements[k];
const kindNow = () => box("kind").value;
const kindWords = (kind, words) => wordsFor(usualTruck(kind), words);
const KIND_WORDS = { box: "box truck", trailer: "trailer", van: "van" };
function setKind(kind) {
  box("kind").value = kind;
  for (const b of form().querySelectorAll("[data-tkind]"))
    b.setAttribute("aria-pressed", String(b.dataset.tkind === kind));
  for (const g of form().querySelectorAll("[data-taxles]")) g.hidden = g.dataset.taxles !== kind;
  for (const g of form().querySelectorAll("[data-tonly]")) g.hidden = g.dataset.tonly !== kind;
  const { axles, kind: was } = T.form.from;
  $("#tkSizeAll").textContent = kindWords(kind, "Everyone in the company can pick this truck.");
  box("name").placeholder = kind === "van" ? "White van" : "Box truck 2";
  $("#tkSaveTruck").textContent = kindWords(kind, "Save truck");
  $("#tkDelTruck").textContent = kindWords(kind, "Delete truck");
  $("#tkAxlesSay").textContent =
    (was === kind && !usualNumbers(kind, axles)
      ? kindWords(kind, "This truck's own numbers. ")
      : `Filled in with the usual numbers for a ${KIND_WORDS[kind]}. `) + STICKER[kind];
}
const STICKER = {
  box: "The limits are on the sticker in the driver's door.",
  trailer: "The limits are on the stickers in the driver's door and on the left side of the trailer, near the front.",
  van: "The limits are on the sticker in the driver's door.",
};
// Every kind's boxes, so what was typed for one is still there after a look at another.
const drawAxles = () => {
  for (const g of form().querySelectorAll("[data-taxles]"))
    g.innerHTML = AXLE_BOXES[g.dataset.taxles]
      .map(
        ({ k, label, unit }) =>
          `<label>${label} (${unit})<input name="${k}" type="number" inputmode="numeric" step="1"></label>`,
      )
      .join("");
};
function fill(t) {
  box("name").value = t.name;
  setKind(t.kind);
  for (const k of SIZE_KEYS) box(k).value = t[k];
  for (const [k, v] of Object.values(T.form.boxes).flatMap(Object.entries)) box(k).value = v;
}
function say(words, bad = []) {
  for (const b of form().querySelectorAll("input"))
    if (bad.includes(b.name)) b.setAttribute("aria-invalid", "true");
    else b.removeAttribute("aria-invalid");
  $("#tkSizeMsg").textContent = words;
}
// What the boxes for one kind say of a truck, as truckDoc has it: the usual numbers when it is another kind, or null.
function numberBoxes(kind, d) {
  const own = d?.kind === kind ? d : null;
  return {
    ...axleBoxes(kind, own?.axles),
    ...(kind === "van"
      ? { between: own ? own.between : usualTruck("van").between }
      : { [`${kind}Lift`]: liftgateOf({ id: KINDS[kind], liftgate: own?.liftgate }) }),
  };
}
// id: one of ours, or null for a new one; from: what the boxes start with; mine: the kind whose typed size it was.
// boxes: what the axles' boxes start with, for each kind, and the liftgate's, or for a van the wheel wells'.
function openForm(id, from, mine = null) {
  // Its own numbers for its own kind; the other kinds' boxes have the usual ones.
  const boxes = Object.fromEntries(Object.keys(KINDS).map(kind => [kind, numberBoxes(kind, from)]));
  T.form = { id, from, mine, boxes };
  fill(from);
  say("");
  $("#tkSizeH").textContent = id ? `Change ${from.name}` : "Add a truck";
  $("#tkDelTruck").hidden = !id;
  showPanel("#tkSize");
}
const num = v => (v.trim() ? +v : NaN);
function typed() {
  return {
    name: cleanName(box("name").value, TRUCK_NAME_MAX),
    kind: kindNow(),
    ...Object.fromEntries(SIZE_KEYS.map(k => [k, num(box(k).value)])),
  };
}
const failed = words => e =>
  toast(
    e?.code === "permission-denied"
      ? `${words}: the database refused it. Someone may have changed it first, or you may not be an admin any more.`
      : `${words}. Check the connection and try again.`,
  );
function saveForm() {
  const F = T.form,
    t = typed(),
    now = F.id && T.ours[F.id];
  if (F.id && !now) {
    // Its boxes stay as typed.
    T.form = { ...F, id: null, mine: null };
    $("#tkSizeH").textContent = "Add a truck";
    $("#tkDelTruck").hidden = true;
    return say(kindWords(t.kind, "This truck was deleted on another phone. Press Save truck to add it again."));
  }
  // Only what was changed here since the form opened: another admin's change to the rest stays (standard 7).
  const ch = Object.fromEntries(Object.entries(t).filter(([k, v]) => !F.id || v !== F.from[k])),
    was = now ? truckDoc(now) : null,
    all = { ...was, ...ch },
    { kind } = all,
    // The axles' boxes and the liftgate's the same way, over what is saved now.
    retyped = kd => Object.keys(F.boxes[kd]).filter(k => !F.id || num(box(k).value) !== F.boxes[kd][k]),
    same = was?.kind === kind ? was : null,
    van = kind === "van",
    lift = `${kind}Lift`,
    {
      [lift]: liftgate,
      between,
      ...axBoxes
    } = {
      ...numberBoxes(kind, was),
      ...Object.fromEntries(retyped(kind).map(k => [k, num(box(k).value)])),
    },
    key = nameKey(all.name),
    like = Object.entries(T.ours).find(([id, o]) => id !== F.id && nameKey(o.name) === key);
  if (!all.name)
    return say(van ? "Give the van a name, like White van." : "Give the truck a name, like Box truck 2.", ["name"]);
  if (parseCode(all.name)) return say(kindWords(kind, "That's a label, not a name. Type the truck's name."), ["name"]);
  if (like) return say(`There is already a truck called ${like[1].name}.`, ["name"]);
  // Another admin changed its kind while this form was open: the axles and the liftgate or wheel wells typed here aren't
  // the ones it has.
  if (kind !== t.kind && retyped(t.kind).length)
    return say(
      `Someone else made this a ${KIND_WORDS[kind]} just now. Press Cancel, then Change, to type its axle numbers or ${van ? "the room between its wheel wells" : "liftgate limit"}.`,
    );
  const badLift = van ? "" : liftgateProblem(liftgate),
    wrong =
      sizeProblem(all) ||
      (badLift && { words: badLift, bad: [lift] }) ||
      axleProblem(kind, axBoxes) ||
      (van && wellsProblem({ ...all, between }, axBoxes.vanRear));
  if (wrong) return say(wrong.words, wrong.bad);
  const truck = truckFrom({
    ...all,
    axles: axlesOf(kind, axBoxes, same?.axles),
    liftgate: van ? false : ownLiftgate(kind, liftgate),
    ...(van && { between }),
  });
  Object.assign(ch, numbersTo(was, truckDoc(truck)));
  if (!F.id && Object.keys(T.ours).length >= TRUCKS_MAX) return say(`There can be ${TRUCKS_MAX} trucks at most.`);
  const id = F.id || Sync.newId(),
    // Added: it is the one wanted now. Changed: so, if it was the one picked.
    take = !F.id || allRows().some(r => r.id === id && isPicked(r));
  if (Object.keys(ch).length) {
    if (!F.id) ADDED.set(id, { pick: T.pick, truck: truckOf(T.pick) });
    T.ours[id] = truck;
    Sync.saveTruck(id, ch, "name" in ch ? key : null).then(
      () => {
        ADDED.delete(id);
        if (F.mine) mineIsOurs(F.mine, { pick: `our:${id}`, truck });
      },
      failed(`${truck.name} couldn't be saved`),
    );
    toast(`${truck.name} saved. Everyone can pick it.`);
  }
  if (take) choose({ pick: `our:${id}`, truck });
  closePanel();
  draw();
}
// A size typed on this phone is one of our trucks now. Forgotten here only once the database has it.
function mineIsOurs(kind, r) {
  delete T.sizes[kind];
  if (T.pick === `mine:${kind}`) pickForList(r);
  else keep();
  draw();
}
function deleteTruck() {
  const { id } = T.form,
    t = T.ours[id];
  if (t) {
    const picked = !OPEN && T.pick === `our:${id}`;
    if (picked) choose({ pick: KINDS.box, truck: TRUCKS.box26 });
    delete T.ours[id];
    Sync.saveTruck(id, null).catch(failed(`${t.name} couldn't be deleted`));
    toast(`Deleted ${t.name}.${picked ? " The usual box truck is picked now." : ""}`, {
      onUndo: () => Sync.saveTruck(id, truckDoc(t), nameKey(t.name)).catch(failed(`${t.name} couldn't be put back`)),
    });
  }
  closePanel();
  draw();
}

// Taps. redraw: draws the page again. Called by wireTruck.
export function wireOurs(redraw) {
  draw = redraw;
  load();
  drawAxles();
  $("#tkTruckBtn").addEventListener("click", () => {
    if (panelOpen() === "#tkWhich" || panelOpen() === "#tkSize") return closePanel();
    showPanel("#tkWhich");
    draw();
  });
  $("#tkWhich").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    const { tpick, tchange, tmine } = b.dataset;
    if (tpick) {
      const r = allRows().find(x => x.pick === tpick);
      if (r) choose(r);
      closePanel();
      draw();
    } else if (tchange && T.ours[tchange]) openForm(tchange, truckDoc(T.ours[tchange]));
    else if (tmine) openForm(null, { ...truckDoc(truckOf(`mine:${tmine}`)), name: "" }, tmine);
    else if (b.id === "tkAddTruck") openForm(null, { ...truckDoc(TRUCKS.box26), name: "" });
  });
  form().addEventListener("click", e => {
    const kind = e.target.closest("[data-tkind]")?.dataset.tkind;
    if (!kind || kind === kindNow()) return;
    // Boxes still at the other kind's usual size take this kind's.
    const was = usualTruck(kindNow()),
      now = usualTruck(kind);
    if (!T.form.id && SIZE_KEYS.every(k => +box(k).value === was[k])) for (const k of SIZE_KEYS) box(k).value = now[k];
    setKind(kind);
  });
  form().addEventListener("submit", e => {
    e.preventDefault();
    saveForm();
  });
  $("#tkDelTruck").addEventListener("click", deleteTruck);
}
