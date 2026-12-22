// The warehouse map. Started by main.js once someone on the allowed list is signed in.
// Shared data (items, racks, pick list, counts) lives in Firestore through sync.js;
// what's in your hand, Undo and an unfinished count stay on this device.
import qrcode from "qrcode-generator";
import { LAYOUT, useSaved } from "./floorplan.js";
import {
  DEFAULT_LAYOUT,
  viewBox,
  spaceOf,
  floorWords,
  measure,
  rackSizes,
  shelfSizes,
  feetPerUnit,
  isMeasured,
  unmeasured,
  inFeet,
} from "./layout.js";
import { checklist, WATCH } from "./checklist.js";
import { initTour, startTour, touring } from "./tour.js";
import { shipmentsOf } from "./shipments.js";
import { storageReport, dateWords, labelWords, viewKey } from "./storage.js";
import { todayActivity, countWords } from "./today.js";
import { howtoClips, wireClips, CLIP_IDS, CLIP_LOOP } from "./clips.js";
import { calm, quick, afterPaint, motionPref, setMotion, deviceAsksCalm, onMotion } from "./motion.js";
import { lightsWipe, pageIn, pageBack, pageSettled } from "./transitions.js";
import { floorLayout, floorLayouts } from "./floorview.js";
import { pinRefusal, pinProblem, pinBox, followPins } from "./pin.js";
import { sceneOf } from "./scene3d.js";
import {
  spaceReport,
  shownSpace,
  floorUse,
  freeFloorWords,
  storageFreeWords,
  countedPlan,
  MEASURE_WORDS,
  MIN_DEPTH,
  MAX_DEPTH,
  goodDepth,
} from "./space.js";
import {
  DEFAULT_RACK_SETUP,
  buildRacks,
  pastStretch,
  shelfSetup,
  newShelf,
  nextShelfLetter,
  nextLetters,
  newRack,
  addedRacks,
  shelfSideWords,
  sectionCount,
  sectionSpan,
  sectionAt,
  sectionLen,
  bayOf,
  goodBay,
  bayWords,
  crossesUpright,
  BAY_MIN,
  BAY_MAX,
  ownBays,
  levelsIn,
  bayAt,
  allLevels,
  baySpans,
  levelSpans,
  levelRoom,
  labelLetters,
  rankSpots,
  shelfRun,
  RACK_LEN_MIN,
  RACK_LEN_MAX,
} from "./racks.js";
import { readCode, readTyped, locCode as locCodeOf } from "./labels.js";
import * as Editor from "./editor.js";
import * as Sync from "./sync.js";
import { COPY } from "./copy.js";
import { setupPlan, setupSizes } from "./setup.js";
import {
  SLOTS,
  OWN_MAX,
  OWN_NAME_MAX,
  OWN_VALUE_MAX,
  fieldsOf,
  fieldBoxes,
  fieldValue,
  checkFields,
  sameFields,
} from "./fields.js";
import { cleanEmail, emailProblem, inviteLink, peopleInOrder, roleWords } from "./people.js";
import {
  companyOf,
  contactProblem,
  nameProblem,
  cleanName,
  tabTitle,
  THEMES,
  START_THEME,
  goodTheme,
  themeName,
  shownTheme,
} from "./company.js";
import {
  codeFor,
  B32,
  misfit,
  tooDeep,
  deepLimit,
  alongOf,
  deepOf,
  goodWeight,
  MAX_ITEM_NO,
  tidyItemNo,
  MAX_LBS,
  MAX_SIZE,
  onFloor,
  onOther,
  OTHER,
  NOTE_MAX,
  cleanNote,
  cleanDamage,
  DAMAGE_MAX,
  stillHereDue,
  stillHereWords,
  goodPin,
  storedTooLong,
  storedTooLongWords,
  goodTooLong,
  TOO_LONG_DAYS,
  TOO_LONG_MAX,
  searchWords,
  matchesWords,
  HOLD_MAX,
  HOLD_REASONS,
  cleanHold,
  onHold,
} from "./model.js";
import { slipHtml, SLIP_RE } from "./slip.js";
import { SHIPPED_PAGE, shippedMatches, shippedHtml, shippedWhen } from "./shippedlist.js";
import { initBills, openBills, stopBills, renderBills, billsShown, setBilling } from "./bills.js";
import { initSupplies, setSupplyList, openSupplies, supplyButton } from "./supplies.js";
/* ============ data ============ */
const ME = () => Sync.me();
const $ = (q, el = document) => el.querySelector(q);
const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Motion off: only with Settings › Animations on this phone › Follow device and the phone asking (src/motion.js).
const RM = {
    get matches() {
      return calm();
    },
  },
  PHONE = matchMedia("(max-width: 700px)");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "A", "A and B", "A, B and C"
const listWords = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// The floor plan drawn now (ITEMS_L, BY = by id). It changes when an admin saves a new one, and while editing it.
// A measured floor plan (BA:5a) is drawn at its real sizes: racks at their length and depth (measure, src/layout.js).
let ITEMS_L = measure(LAYOUT, { ...rackSizes(null), ...shelfSizes(shelfSetup(DEFAULT_RACK_SETUP)) }).map(o => ({
    ...o,
  })),
  BY = Object.fromEntries(ITEMS_L.map(o => [o.id, o]));

const BEAM = 6;
// Racks, rack sides ("faces") and walkways come from the rack setup (src/racks.js), not from this file.
// Shelves (BA:6, ADR 0013) are stored on like one-sided racks: SHELVES and SHELF_FACES, built the same way, from the
// shelves' setup as last heard (SHELF_SET: meta/racks over the built-in ones) and the shelves on the floor plan.
// RK(id) and FC(face) find a rack or a shelf, and a rack side or a shelf's side, so the aisle view serves both (the
// shelf view). FACES and RACKS alone are the racks: aisles, walkways, labels and counts.
// Racks added on screen (SU:3a) come from meta/racks too (RACK_SET: entries with kind "rack"); they are built with
// the plan, so RACKS, FACES and AISLE_LETTERS change when a rack is added or deleted (always the same objects).
let SHELF_SET = {},
  RACK_SET = {},
  PRINTED = {}; // racks added on screen whose labels were printed (meta/printed), by id
// The setup checklist (SU:4): labels printed for it (meta/printed), whether the whole list is open on a narrow screen,
// and whether Settings asked for it after every step was done.
const NARROW = matchMedia("(max-width:1060px)"),
  CO = { el: null, ring: null, tip: null, t: 0, n: 0 }; // Show me
const SCK = {
  prints: { faces: {}, shelves: {}, floors: {}, docks: 0, importAt: 0 },
  all: false,
  forced: false,
  was: null,
};
// Each added rack's entry carries printed from meta/printed (kept apart: workers print labels too).
const withPrinted = set =>
  Object.fromEntries(Object.entries(set).map(([id, r]) => [id, PRINTED[id] ? { ...r, printed: true } : r]));
const SAVED_SET = () => ({ ...SHELF_SET, ...RACK_SET });
const built = buildRacks(DEFAULT_RACK_SETUP, ITEMS_L);
const { racks: RACKS, faces: FACES, letters: AISLE_LETTERS } = built;
let WALKS = built.walks,
  SHELVES = built.shelves,
  SHELF_FACES = built.shelfFaces;
const RK = id => RACKS[id] || SHELVES[id],
  FC = f => FACES[f] || SHELF_FACES[f];
const isShelf = f => !!SHELF_FACES[f];
Sync.setBaseRacks({ ...RACKS, ...SHELVES });
// Each rack's and shelf's real size, for a measured floor plan (BA:5a): shelves at their length and depth (BA:6).
const sizesNow = () => ({ ...rackSizes(RACKS), ...shelfSizes(shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)) });
// Draws from another floor plan: walkways are worked out again from where the racks now stand, and shelves from the
// shelves now on it. Rack lengths and levels (meta/racks) and aisle letters (the rack setup) stay as they are. In a
// measured floor plan every shape is drawn at its real size, racks and shelves at their length and depth (BA:5a).
function usePlan(items) {
  items = measure(items, sizesNow());
  const b = buildRacks(DEFAULT_RACK_SETUP, items, SAVED_SET());
  ITEMS_L = items.map(o => ({ ...o }));
  BY = Object.fromEntries(ITEMS_L.map(o => [o.id, o]));
  // Racks added on screen (SU:3a) come and go with the plan; built-in ones stay (their sizes from meta/racks).
  for (const id of Object.keys(RACKS)) if (RACKS[id].added && !b.racks[id]) delete RACKS[id];
  for (const r of Object.values(b.racks)) if (r.added) RACKS[r.id] = r;
  for (const f of Object.keys(FACES)) if (!b.faces[f]) delete FACES[f];
  for (const f of Object.values(b.faces)) if (!FACES[f.id]) FACES[f.id] = f;
  AISLE_LETTERS.splice(0, AISLE_LETTERS.length, ...b.letters);
  WALKS = b.walks;
  for (const f of Object.values(b.faces)) FC(f.id).walk = f.walk;
  for (const r of Object.values(b.racks)) RK(r.id).name = r.name;
  SHELVES = b.shelves;
  SHELF_FACES = b.shelfFaces;
  sortItems();
}
// The first rack side (none yet on a new copy until a rack is added, SU:3a).
const firstFace = () => Object.keys(FACES)[0];
// The letters a rack or shelf label can start with (L-B2-03, L-J2-01): the aisles', and every shelf's ever given, a
// deleted shelf's too (BA:6b). Worked out each time: a shelf added on another phone is read at once.
const LOC_LETTERS = () => labelLetters(DEFAULT_RACK_SETUP, SAVED_SET());
const walkOf = f => WALKS.find(w => w.id === FC(f).walk);
// A rack side by its aisle ("Aisle B"); a shelf by its name ("Shelf 1", BA:6).
const faceName = f =>
  isShelf(f) ? RK(FC(f).rack).name : FC(f) ? `Aisle ${FC(f).letter}` : "A shelf no longer on the map";

const TYPES = {
  pallet: { name: "Pallet", sized: 1 },
  crate: { name: "Crate", sized: 1 },
  box: { name: "Box" },
  unpal: { name: "Un-palletized" },
  stock: { name: "Stock items" },
};
const SIZEN = { S: "Small", M: "Medium", L: "Large", XL: "Oversize" };
function sizeOf(d) {
  const a = Math.min(d.l, d.w),
    b = Math.max(d.l, d.w),
    h = d.h;
  if (b > 50 || h > 85) return "XL";
  if (b <= 25 && h <= 25) return "S";
  if (a > 40 || b > 48 || h > 50) return "L";
  return "M";
}
// Inches along rack or shelf r (its own, by default): its shorter side, or its longer one when only turned it fits the depth.
const along = (it, r = RK(it.rack)) => alongOf(it, r?.depth);
// What placing needs to know about an item: its type, size and weight (when entered).
const dimsOf = it => ({
  type: it.type,
  l: it.l,
  w: it.w,
  h: it.h,
  ...(goodWeight(it.weight) ? { weight: it.weight } : {}),
});
// Why an item can't go on a level of rack or shelf r, in words (BA:4a): too tall, too heavy, too deep, or "" when it fits.
function misfitWords(it, lv, r) {
  const why = misfit(it, lv, r.depth);
  return why === "tall"
    ? `Too tall for ${lvWords(lv, true)}: ${it.h} in, limit ${lv.clear} in.`
    : why === "heavy"
      ? `Too heavy for ${lvWords(lv, true)}: ${it.weight.toLocaleString()} lbs, limit ${lv.maxWeight.toLocaleString()} lbs.`
      : why === "deep"
        ? `Too deep for ${deepWords(it, r)}.`
        : "";
}
// "Shelf 1: 36 in, limit 27 in (24 in deep)": an item's shorter side (turned, it still won't go in) against what a
// rack side or shelf takes (OVERHANG).
const deepWords = (it, r) =>
  `${r.name}: ${Math.min(it.l, it.w)} in, limit ${deepLimit(r.depth)} in (${r.depth} in deep)`;
// A weight typed in a form: null when left empty, the pounds when good, NaN when it isn't whole pounds 1 to 10,000.
function weightIn(input) {
  if (input.validity.badInput) return NaN;
  const t = input.value.trim();
  if (!t) return null;
  return goodWeight(+t) ? +t : NaN;
}
const SIZE_ERR = `Sizes must be between 1 and ${MAX_SIZE.toLocaleString()} in (${MAX_SIZE / 12} ft).`;
const WEIGHT_ERR = `Weight must be whole pounds from 1 to ${MAX_LBS.toLocaleString()}, or left empty.`;
// What you track (src/fields.js): the optional boxes an item form shows, PO, Item # and the company's own fields that
// are on, in a two-column grid. vals: what they start with. idOf: for a form whose boxes have ids (Add item here),
// a box's id from its key; otherwise each box has its key as its name.
const PLACE_IDS = { po: "pPO", itemNo: "pItem" };
const placeId = k => PLACE_IDS[k] || `p${k}`;
const fieldInputs = (vals = {}, idOf = null) => {
  const B = fieldBoxes(COMPANY.fields);
  return B.length
    ? `<div class="g2">${B.map(
        b =>
          `<label>${esc(b.name)} (optional)<input ${idOf ? `id="${idOf(b.key)}" data-pd="${b.key}"` : `name="${b.key}"`} autocomplete="off" maxlength="${b.max}" value="${esc(fieldValue(vals, b.key))}"></label>`,
      ).join("")}</div>`
    : "";
};
// The field keys an item form can show.
const FIELD_KEYS = ["po", "itemNo", ...SLOTS];
// What a form with name= boxes holds, for the boxes it has (drawn before another admin turned a field on or off: its
// own boxes count, so a field it never showed is left as the item has it, and what was typed is kept).
const fieldsFrom = form =>
  Object.fromEntries(FIELD_KEYS.filter(k => form[k] && form[k].tagName === "INPUT").map(k => [k, form[k].value]));
// The item's details lines for the fields that are on: PO (None when empty), Item # and own fields when they have one.
const fieldsDl = it =>
  fieldBoxes(COMPANY.fields)
    .filter(b => b.key === "po" || fieldValue(it, b.key))
    .map(b => `<dt>${esc(b.name)}</dt><dd>${esc(fieldValue(it, b.key) || "None")}</dd>`)
    .join("");
const weightBox = (name, v, id) =>
  `<label>Weight (lbs, optional)<input ${id ? `id="${id}"` : `name="${name}"`} type="number" min="1" max="${MAX_LBS}" step="1" value="${v ?? ""}" inputmode="numeric" placeholder="Not entered"></label>`;
// An item's level: the one with its id among the levels of the bay it is in (4A: a bay can have its own levels).
const levelsAt = it => levelsIn(RK(it.rack), bayAt(RK(it.rack), it.at, along(it)));
const levelOf = it => RK(it.rack) && levelsAt(it).find(l => l.id === it.level);
// A level in words: "Middle level" on a rack, "level 2" on a shelf (BA:6: its levels are "Level 1" up); "? level"
// for a level that's gone. the: "the Middle level" (a shelf's stays "level 2").
const lvWords = (lv, the) =>
  !lv ? "? level" : /^Level \d/.test(lv.name) ? lv.name.toLowerCase() : `${the ? "the " : ""}${lv.name} level`;
function whereWords(it) {
  const r = RK(it.rack),
    c = (it.at + along(it) / 2) / r.len;
  if (it.at + along(it) > r.len) return r.shelf ? "past the end of the shelf" : "past the end of the rack";
  return c < 1 / 3 ? "near the back wall" : c < 2 / 3 ? "middle of the rack" : "near the front";
}
// A customer's short form, where only a few letters fit (a load's plate in the floor view): the first letters of its
// first two words ("Summit Millwork" → "SM"), or of a one-word name its first two letters ("Acme" → "AC").
const custShort = c => {
  const w = String(c || "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "").slice(0, 2)).toUpperCase();
};
// How an item is named on screen: customer and job (items from before customers were asked for show the job only).
// An unknown item (details to be filled in later) is called that until someone fills them in.
const itemName = it =>
  it.unknown
    ? "Unknown item" + (it.customer || it.job ? ` (${[it.customer, it.job].filter(Boolean).join(" · ")})` : "")
    : it.customer
      ? `${it.customer} · ${it.job}`
      : it.job;
// Customer and job are required (customer not for an old item that never had one); PO, item number and the company's
// own fields (What you track) are optional. An item number may hold several codes separated by commas, saved tidied
// ("43, 56C"). An own field is taken only when the form had its box (in v), and left out when empty.
// An unknown item needs none of them. Returns the cleaned fields, or a message and the first missing one.
function itemFields(v, { unknown = false, needCustomer = true } = {}) {
  const t = (x, n) =>
      String(x || "")
        .trim()
        .slice(0, n),
    f = {
      customer: t(v.customer, 80),
      job: t(v.job, 80),
      po: t(v.po, 40),
      itemNo: t(tidyItemNo(v.itemNo), MAX_ITEM_NO),
    };
  if (unknown && f.customer && f.job) unknown = false; // filled in: no longer unknown
  const miss = unknown ? [] : [needCustomer && !f.customer && "customer", !f.job && "job"].filter(Boolean);
  if (miss.length) return { err: `Fill in the ${miss.join(" and ")} first.`, miss };
  if (!f.customer) delete f.customer;
  if (!f.itemNo) delete f.itemNo;
  for (const k of SLOTS)
    if (k in v && String(v[k] ?? "").trim()) f[k] = t(String(v[k]).replace(/\s+/g, " "), OWN_VALUE_MAX);
  if (unknown) f.unknown = true;
  return { f };
}
function typeName(it) {
  const t = TYPES[it.type];
  if (!t.sized) return t.name;
  const z = sizeOf(it);
  return z === "XL" ? `Oversize ${t.name.toLowerCase()}` : `${t.name} · ${SIZEN[z]}`;
}
// Stored too long's limit in days (0: off), from meta/company (showCompany); kept here so problems() can run before
// the company is read.
let TOO_LONG = TOO_LONG_DAYS;
function problems(it) {
  const p = [];
  if (it.unknown) p.push("Unknown item: fill in its details");
  // Stored too long: on a rack, a shelf or the floor, counted from when it came in. Not Needs a spot: listed there already.
  if ((it.rack || onFloor(it)) && storedTooLong(it, TOO_LONG)) p.push(storedTooLongWords(it, TOO_LONG));
  // On the floor (BA:4b): only its floor storage can be wrong, taken off the floor plan meanwhile.
  if (onFloor(it)) {
    if (!onOther(it) && !floorOf(it.floor)) p.push(`Floor ${it.floor} is no longer on the floor plan`);
    // Still here? (FP:1): on the floor – other and not seen for 2 days.
    if (stillHereDue(it)) p.push(stillHereWords(it));
    // Its pin (FP:2), left on a rack, a zone, floor storage or outside the walls by a later floor plan edit.
    if (pinnedOf(it)) {
      const w = pinProblem(ITEMS_L, it.pin);
      if (w) p.push(w);
    }
    return p;
  }
  if (!it.rack) return p; // needs a spot: no rack to be wrong about
  // On a rack or shelf this app doesn't know (a shelf deleted on another phone at the same moment): find it a spot.
  if (!faceOfItem(it)) {
    p.push(
      `${RK(it.rack) || SHELF_SET[it.rack] ? "Its shelf" : "Its rack or shelf"} is no longer on the map: find it a spot`,
    );
    return p;
  }
  const lv = levelOf(it),
    r = RK(it.rack);
  if (!lv) p.push("Its level was removed");
  else {
    if (it.h > lv.clear) p.push(`Too tall for ${lvWords(lv, true)} (${it.h} in, limit ${lv.clear} in)`);
    if (misfit({ ...it, h: 0 }, lv, null) === "heavy")
      p.push(
        `Too heavy for ${lvWords(lv, true)} (${it.weight.toLocaleString()} lbs, limit ${lv.maxWeight.toLocaleString()} lbs)`,
      );
  }
  if (tooDeep(it, r.depth))
    p.push(`Too deep for ${r.name} (${Math.min(it.l, it.w)} in, limit ${deepLimit(r.depth)} in)`);
  if (it.at + along(it) > r.len) p.push(r.shelf ? "Runs past the end of the shelf" : "Runs past the end of the rack");
  // A rack's bays (4A): an item can't stand across an upright.
  if (crossesUpright(r, it.at, along(it))) p.push("Crosses an upright: move it into one bay");
  return p;
}
const needsAttn = it => it.flag || problems(it).length > 0;

// Items on a rack or shelf (ITEMS); LOST: on a rack or shelf this app doesn't know, kept apart so nothing breaks on
// them, and listed under Needs attention (BA:6).
let ITEMS = [],
  LOST = [];
const onFace = (f, lv) => ITEMS.filter(i => i.rack === FC(f).rack && i.side === FC(f).side && (!lv || i.level === lv));
// How full one level of a rack side is, against the bays that have it (4A).
const fillOf = (f, lv) =>
  Math.min(
    1,
    onFace(f, lv).reduce((a, i) => a + along(i), 0) /
      Math.max(
        1,
        levelSpans(RK(FC(f).rack), lv).reduce((t, s) => t + s.b - s.a, 0),
      ),
  );
// The rack side or shelf an item is on (its face id), or undefined when this app doesn't know it.
const faceOfItem = it => (FC(it.rack + it.side) ? it.rack + it.side : undefined);
// "reached from the front" (or back, left, right): the words for the side a shelf is reached from (BA:6).
const shelfReachWords = r => `reached from the ${shelfSideWords(r.reach, BY[r.id])}`;
const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
// Where an item is, on screen (UX 5): its bay or unit too, and where along the rack in brackets:
// "Aisle D · level 3 · bay 2 (near the back wall)", "Shelf 1 · level 2 · unit 1". On the floor, shipped or needing a
// spot it reads as whereText. whereText keeps the comma form for history and the Excel export (Import reads it back).
function placeText(it) {
  if (it.shippedAt || onFloor(it) || !it.rack) return whereText(it);
  const f = faceOfItem(it);
  if (!f) return "No longer on the map";
  const r = RK(it.rack),
    lv = lvWords(levelOf(it));
  if (it.at + along(it) > r.len)
    return `${isShelf(f) ? r.name : faceName(f)} · ${lv} · past the end of the ${r.shelf ? "shelf" : "rack"}`;
  if (isShelf(f)) return `${r.name} · ${lv} · unit ${secOf(it)}`;
  return `${faceName(f)} · ${lv} · bay ${secOf(it)} (${whereWords(it)})`;
}
function when(t) {
  const d = new Date(t),
    now = new Date();
  if (now - d > 6 * 864e5) return dateWords(t);
  const day =
    d.toDateString() === now.toDateString()
      ? "today"
      : new Date(now - 864e5).toDateString() === d.toDateString()
        ? "yesterday"
        : d.toLocaleDateString([], { weekday: "short" });
  return `${day} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/* ============ drawing: items ============ */
const C = {
  card: "#a07b4c",
  cardD: "#5c4529",
  pine: "#c29a63",
  steel: "#8794b3",
  line: "#2f3a55",
  tote: "#5a4a8a",
  plate: "#e9edf5",
  ink: "#1a1206",
};
const R = (x, y, w, h, f, extra = "") =>
  `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${f}"${extra}/>`;
const LN = (x1, y1, x2, y2, c, w, extra = "") =>
  `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}"${extra}/>`;
const ST = ` stroke="${C.cardD}" stroke-width="1"`;
function palletBase(x, y, w, bh) {
  const t = bh * 0.28,
    bw = Math.max(2, w * 0.14);
  return (
    R(x, y, w, t, C.pine, ST) +
    `<path d="${[x, x + w / 2 - bw / 2, x + w - bw].map(bx => `M${bx.toFixed(1)} ${(y + t).toFixed(1)}h${bw.toFixed(1)}v${(bh - 2 * t).toFixed(1)}h-${bw.toFixed(1)}z`).join("")}" fill="${C.cardD}"/>` +
    R(x, y + bh - t, w, t, C.pine, ST)
  );
}
function pallet(x, y, w, h, s, k) {
  const bh = Math.min(h * 0.35, Math.max(4, 5.5 * s)),
    ly = y,
    lh = h - bh,
    lx = x + w * 0.02,
    lw = w * 0.96;
  let g = palletBase(x, y + lh, w, bh);
  const cols = Math.max(1, Math.round(lw / (22 * s))),
    rows = Math.max(1, Math.round(lh / (20 * s))),
    cw = lw / cols,
    ch = lh / rows;
  let seams = "";
  for (let c = 1; c < cols; c++) seams += `M${(lx + c * cw).toFixed(1)} ${ly.toFixed(1)}v${lh.toFixed(1)}`;
  for (let r = 1; r < rows; r++) seams += `M${lx.toFixed(1)} ${(ly + r * ch).toFixed(1)}h${lw.toFixed(1)}`;
  g +=
    R(lx, ly, lw, lh, C.card, ST) +
    (seams ? `<path d="${seams}" stroke="${C.cardD}" stroke-width="1" fill="none"/>` : "");
  if (k === "S") g += R(lx + lw / 2 - lw * 0.08, ly, lw * 0.16, lh * 0.3, "#c9a36a");
  if (k === "M" || k === "L")
    g +=
      R(lx, ly, lw, lh, "#ffffff", ` fill-opacity=".1"`) +
      LN(
        lx + lw * 0.1,
        ly + lh * 0.9,
        lx + lw * 0.55,
        ly + lh * 0.1,
        "#ffffff",
        Math.max(1, 2 * s),
        ` stroke-opacity=".22"`,
      );
  if (k === "L")
    [0.25, 0.75].forEach(f => (g += R(lx + lw * f - Math.max(1, 1.2 * s), ly, Math.max(2, 2.4 * s), lh, C.line)));
  return g;
}
function overPallet(x, y, w, h, s) {
  const k = "L";
  const bh = Math.min(h * 0.3, Math.max(4, 5.5 * s)),
    bw = w * 0.7,
    lh = h - bh;
  let g = palletBase(x + (w - bw) / 2, y + lh, bw, bh);
  const wrap = ` stroke="${C.line}" stroke-width="1"`;
  if (k === "S")
    g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${lh.toFixed(1)}" rx="${(lh * 0.22).toFixed(1)}" fill="${C.steel}"${wrap}/>`;
  else {
    g += R(x, y + lh * 0.42, w, lh * 0.58, C.steel, wrap);
    const uw = k === "L" ? w * 0.74 : w * 0.66,
      ux = k === "L" ? x + w * 0.06 : x + (w - uw) / 2;
    g += R(ux, y, uw, lh * 0.42, C.steel, wrap);
    if (k === "L")
      [0.3, 0.7].forEach(f => (g += R(x + w * f - Math.max(1, 1.2 * s), y, Math.max(2, 2.4 * s), lh, C.line)));
  }
  let wl = "";
  for (let yy = y + 10 * s; yy < y + lh - 3; yy += 10 * s)
    wl += `M${(x + 2).toFixed(1)} ${yy.toFixed(1)}H${(x + w - 2).toFixed(1)}`;
  if (wl) g += `<path d="${wl}" stroke="#ffffff" stroke-opacity=".25" stroke-width="1"/>`;
  const ay = y + lh - Math.max(4, 4 * s),
    a = Math.max(3, 3 * s);
  g += `<path d="M${(x + (w - bw) / 2 - 2).toFixed(1)} ${ay.toFixed(1)}l-${a} ${a / 2}l${a} ${a / 2}zM${(x + (w + bw) / 2 + 2).toFixed(1)} ${ay.toFixed(1)}l${a} ${a / 2}l-${a} ${a / 2}z" fill="${C.plate}" fill-opacity=".8"/>`;
  return g;
}
function crate(x, y, w, h, s, k) {
  const sk = Math.max(3, 4 * s),
    bh = h - sk,
    b = Math.max(2, 3 * s);
  let g = R(x + w * 0.08, y + bh, w * 0.18, sk, C.cardD) + R(x + w * 0.74, y + bh, w * 0.18, sk, C.cardD);
  g += R(x, y, w, bh, C.pine);
  let sl = "";
  for (let yy = y + 7 * s; yy < y + bh - 2; yy += 7 * s)
    sl += `M${x.toFixed(1)} ${yy.toFixed(1)}H${(x + w).toFixed(1)}`;
  if (sl) g += `<path d="${sl}" stroke="${C.cardD}" stroke-opacity=".45" stroke-width="1"/>`;
  if (k === "XL") {
    const m = x + w / 2;
    g += R(m - b / 2, y, b, bh, C.cardD);
    [
      [x, m],
      [m, x + w],
    ].forEach(
      ([a, c]) =>
        (g +=
          LN(a + b, y + bh - b, c - b, y + b, C.cardD, b * 0.9) +
          LN(a + b, y + b, c - b, y + bh - b, C.cardD, b * 0.9)),
    );
    if (w > 40)
      g += `<text x="${(x + w / 2).toFixed(1)}" y="${(y + bh - b - 4).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="${Math.min(10, w / 9).toFixed(1)}" fill="${C.cardD}" letter-spacing="1" paint-order="stroke" stroke="${C.pine}" stroke-width="4" stroke-linejoin="round">OVERSIZE</text>`;
  } else {
    if (k !== "S") g += LN(x + b, y + bh - b, x + w - b, y + b, C.cardD, b * 0.9);
    if (k === "L") g += LN(x + b, y + b, x + w - b, y + bh - b, C.cardD, b * 0.9);
  }
  g += `<rect x="${(x + b / 2).toFixed(1)}" y="${(y + b / 2).toFixed(1)}" width="${(w - b).toFixed(1)}" height="${(bh - b).toFixed(1)}" fill="none" stroke="${C.cardD}" stroke-width="${b.toFixed(1)}"/>`;
  return g;
}
function box(x, y, w, h, s) {
  return (
    R(x, y, w, h, C.card, ST) +
    R(x + w / 2 - w * 0.09, y, w * 0.18, h * 0.35, "#c9a36a") +
    LN(x, y + Math.max(2, h * 0.08), x + w, y + Math.max(2, h * 0.08), C.cardD, 1, ` stroke-opacity=".6"`)
  );
}
function unpal(x, y, w, h, s) {
  let g =
    R(x, y + h * 0.5, w * 0.58, h * 0.5, C.card, ST) + R(x + w * 0.5, y + h * 0.38, w * 0.5, h * 0.62, C.pine, ST);
  g += `<rect x="${(x + w * 0.14).toFixed(1)}" y="${y.toFixed(1)}" width="${(w * 0.56).toFixed(1)}" height="${(h * 0.52).toFixed(1)}" rx="${(Math.min(w, h) * 0.18).toFixed(1)}" fill="${C.steel}" stroke="${C.line}" stroke-width="1"/>`;
  return g;
}
function stock(x, y, w, h, s) {
  const cols = Math.max(1, Math.round(w / (16 * s))),
    rows = Math.max(1, Math.round(h / (12 * s))),
    cw = w / cols,
    ch = h / rows;
  let g = "";
  const box = (bx, by, bw, bh) =>
    `M${bx.toFixed(1)} ${by.toFixed(1)}h${bw.toFixed(1)}v${bh.toFixed(1)}h-${bw.toFixed(1)}z`;
  let body = "",
    lip = "",
    slot = "";
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const tx = x + c * cw + 0.5,
        ty = y + r * ch + 0.5;
      body += box(tx, ty, cw - 1, ch - 1);
      lip += box(tx, ty, cw - 1, Math.max(1.5, ch * 0.18));
      if (cw > 10 && ch > 8) slot += box(tx + cw * 0.3, ty + ch * 0.45, cw * 0.4, Math.max(2, ch * 0.2));
    }
  return (
    `<path d="${body}" fill="${C.tote}"/><path d="${lip}" fill="#8b7cc0"/>` +
    (slot ? `<path d="${slot}" fill="${C.plate}" fill-opacity=".85"/>` : "")
  );
}
const DRAW = {
  pallet: (x, y, w, h, s, k) => (k === "XL" ? overPallet(x, y, w, h, s) : pallet(x, y, w, h, s, k)),
  crate,
  box,
  unpal,
  stock,
};
const markBox = (k, x, y, w, h) => {
  const p = k === "found" ? 5 : 4;
  return `<rect class="${k}box" x="${(x - p).toFixed(1)}" y="${(y - p).toFixed(1)}" width="${(w + 2 * p).toFixed(1)}" height="${(h + 2 * p).toFixed(1)}" rx="${p - 1}"/>`;
};
// Put one outline (sel, found or focus) on one item in the rack view, taking it off any other.
function mark(k, id) {
  document.querySelectorAll(`#scroller .${k}box`).forEach(e => e.parentNode.removeChild(e));
  document.querySelectorAll(`#scroller .it.${k}`).forEach(e => e.classList.toggle(k, false));
  const g = id && document.querySelector(`#scroller .it[data-id="${id}"]`);
  if (!g) return;
  const [x, y, w, h] = g.dataset.b.split(",").map(Number);
  g.classList.add(k);
  g.insertAdjacentHTML("beforeend", markBox(k, x, y, w, h));
}
// One item seen from the walkway. x = left edge, yb = the level floor, s = pixels per inch.
function drawItem(it, x, yb, s, o = {}) {
  const w = Math.max(4, along(it) * s),
    h = Math.max(4, it.h * s),
    y = yb - h,
    sz = sizeOf(it),
    k = sz,
    probs = o.probs || [];
  let g = DRAW[it.type](x, y, w, h, s, k);
  if (o.limitY != null && y < o.limitY) g += R(x, y, w, o.limitY - y, "url(#hatch)");
  if (o.label !== false && w >= 30 && h >= 36) {
    // The job on a plate as wide as the item allows; text that doesn't fit is cut short with "…".
    const fs = w < 38 ? 9 : 11,
      cw = fs * 0.62,
      full = it.unknown && !it.job ? "Unknown" : it.job.replace("Job ", ""),
      fit = Math.max(1, Math.floor((w - 12) / cw)),
      txt = full.length > fit ? full.slice(0, Math.max(1, fit - 1)) + "…" : full,
      pw = Math.min(w - 6, Math.max(24, txt.length * cw + 8)),
      cy = Math.max(y + 24, y + Math.min(h * 0.45, h - 12));
    g += `<rect x="${(x + w / 2 - pw / 2).toFixed(1)}" y="${(cy - 7).toFixed(1)}" width="${pw.toFixed(1)}" height="14" rx="3" fill="${C.plate}"/><text x="${(x + w / 2).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="${fs}" fill="${C.ink}">${esc(txt)}</text>`;
  }
  if (TYPES[it.type].sized && w >= 16 && h >= 16) {
    const t = sz === "XL" ? "OS" : sz,
      cw = t.length > 1 ? 19 : 12;
    g += `<rect x="${(x + 2).toFixed(1)}" y="${(y + 2).toFixed(1)}" width="${cw}" height="12" rx="2" fill="${C.line}"/><text x="${(x + 2 + cw / 2).toFixed(1)}" y="${(y + 11.5).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="9.5" fill="#e9edf5">${t}</text>`;
  }
  if (probs.length)
    g += `<rect x="${(x - 2).toFixed(1)}" y="${(y - 2).toFixed(1)}" width="${(w + 4).toFixed(1)}" height="${(h + 4).toFixed(1)}" fill="none" stroke="#d0573f" stroke-width="2.5" stroke-dasharray="6 3"/><circle cx="${(x + w - 6).toFixed(1)}" cy="${(y + h - 8).toFixed(1)}" r="7" fill="#d0573f"/><text x="${(x + w - 6).toFixed(1)}" y="${(y + h - 4.5).toFixed(1)}" text-anchor="middle" font-family="Oxanium" font-weight="700" font-size="11" fill="#fff">!</text>`;
  if (it.flag) {
    const px = x + w - 3,
      py = y;
    g +=
      LN(px, py, px, py - 16, "#e9edf5", 1.5, ` class="flagpole"`) +
      `<path d="M${px.toFixed(1)} ${(py - 16).toFixed(1)}l-12 4l12 4z" fill="#d0573f"/>`;
  }
  const cls = o.cls || "";
  ["found", "sel"].forEach(k => {
    if (o.boxes === k || cls.includes(k)) g += markBox(k, x, y, w, h);
  });
  if (o.bare) return g;
  const lab = `${itemName(it)}, ${typeName(it)}, ${it.l} by ${it.w} by ${it.h} inches${it.flag ? ", needs attention" : ""}${probs.length ? ", problem: " + probs.join("; ") : ""}`;
  return `<g class="it${cls ? " " + cls : ""}" data-id="${it.id}" data-b="${x.toFixed(1)},${y.toFixed(1)},${w.toFixed(1)},${h.toFixed(1)}" tabindex="0" role="button" aria-label="${esc(lab)}">${g}</g>`;
}
const DEFS = `<defs><filter id="rshade" x="-30%" y="-10%" width="160%" height="120%"><feGaussianBlur stdDeviation="5"/></filter><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#d0573f" fill-opacity=".18"/><line x1="0" y1="0" x2="0" y2="7" stroke="#d0573f" stroke-width="2.5"/></pattern><filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><pattern id="slab" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0V64H0" fill="none" style="stroke:var(--line)" stroke-opacity=".45"/></pattern><pattern id="lease" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" style="stroke:var(--line)" stroke-width="1.5"/></pattern><pattern id="dockstripe" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" style="fill:var(--elev)"/><rect width="4" height="8" style="fill:var(--mist)"/></pattern><pattern id="storegrid" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" style="fill:var(--floor)"/><rect x="2" y="2" width="12" height="12" rx="1" fill="none" style="stroke:var(--line)" stroke-width="1"/></pattern><pattern id="stagedots" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" style="fill:var(--floor)"/><circle cx="3.5" cy="3.5" r="1" style="fill:var(--steel2)"/></pattern><radialGradient id="lamp"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".2"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></radialGradient></defs>`;

$("#defs").innerHTML = DEFS;
// The how-to clips (QA wave 4, 4B), their loads drawn as the map draws them: every one on Help, and each where its task
// is explained (a .clipslot in index.html names its clip; its ids start with the id of the box it is in).
{
  const c = howtoClips((it, x, yb, s) => drawItem(it, x, yb, s, { bare: 1 })),
    st = document.createElement("style");
  st.textContent = c.css;
  document.head.append(st);
  $("#clips").innerHTML = c.html;
  document.querySelectorAll(".clipslot").forEach(b => {
    b.innerHTML = c.clip(b.dataset.clip, b.parentElement.closest("[id]").id + "-");
  });
  wireClips(document.body);
}
/* ============ drawing: the raised map (3D, 2026-12-15) ============ */
// With 3D on (each phone's own, "ns-tilt"), the floor plan leans back and racks and shelves stand up off it, like a 3D
// map. Each rack and shelf keeps its footprint where the plan has it; its top (everything the plan draws on it, taps
// included) is lifted up and a little right (.lift, by CSS, so turning 3D on and off moves it without redrawing), and
// its left side and front fill the gap, with a soft shadow. The side you see shows each level and what is on it, from
// the items themselves (live, like the rest of the map): each at its place along the rack, as tall as it is against
// the level's clear height. The map lies flat while the floor plan is edited or a pin placed: those need taps to land
// exactly where the flat plan has them (getScreenCTM ignores 3D).
const RISE = 0.17, // plan units of height per inch of the levels' clear height
  LEAN = 0.3; // how far sideways a top at a side wall moves, per unit of height
// How far sideways a top moves per unit of height, for what stands on footprint b: away from the middle of the building,
// as a camera over the middle sees it (the side facing the middle shows: left of the middle its right side), up to LEAN
// at a side wall. One lean for the whole plan would add to the plan's own slant on one half and cancel it on the other.
const leanAt = b => {
  const W = ITEMS_L.find(o => o.kind === "building");
  if (!W || !W.w) return LEAN;
  return LEAN * Math.max(-1, Math.min(1, (b.x + b.w / 2 - (W.x + W.w / 2)) / (W.w / 2)));
};
const tiltOn = () => document.documentElement.dataset.tilt !== "flat";
const standH = levels => RISE * levels.reduce((n, l) => n + l.clear, 0);
// A rack's level stacks along it: [{ a, b (inches), levels }], the bays with the rack's levels joined, then each bay
// with its own (4A). It stands as tall as its tallest stack, as its posts do in the 3D view (src/scene3d.js).
const rackStacks = r => {
  const own = ownBays(r);
  return [
    ...baySpans(r, n => !own.includes(n)).map(sp => ({ ...sp, levels: r.levels })),
    ...own.map(n => ({ ...sectionSpan(r, n), levels: levelsIn(r, n) })),
  ];
};
const rackH = r => Math.max(...rackStacks(r).map(st => standH(st.levels)));
// What stands near the back wall pokes above it in 3D: [{ x0, x1, H }] for each rack and shelf whose lifted top
// reaches over the wall's line (its x-range lifted included), so the words above the wall rise only where needed.
const overWall = W =>
  [
    ...Object.keys(RACKS)
      .filter(id => BY[id])
      .map(id => ({ b: BY[id], H: rackH(RK(id)) })),
    ...ITEMS_L.filter(o => o.kind === "shelf" && SHELVES[o.id]).map(o => ({ b: o, H: standH(SHELVES[o.id].levels) })),
  ]
    .filter(({ b, H }) => b.y - H < W.y)
    .map(({ b, H }) => ({
      x0: b.x + Math.min(0, leanAt(b) * H),
      x1: b.x + b.w + Math.max(0, leanAt(b) * H),
      H: H - (b.y - W.y),
    }));
// The most any rack or shelf is lifted.
const maxLift = () =>
  Math.max(0, ...Object.keys(RACKS).map(id => rackH(RK(id))), ...Object.values(SHELVES).map(S => standH(S.levels)));
// Whether the plan is leaning back right now: 3D on, and not flat for editing or placing a pin.
const raisedNow = () => tiltOn() && !Editor.editing() && !$("#planwrap").classList.contains("pinning");
// The group a rack's or shelf's top is drawn in, H high: lifted by CSS while 3D is on.
const liftG = (H, b) => `<g class="lift" style="--lx:${(leanAt(b) * H).toFixed(1)}px;--ly:${(-H).toFixed(1)}px">`;
// One standing box: b its footprint on the plan; stacks [{ a, b, levels, runs }] along the side you see (a, b: 0 to 1),
// each with its levels [{ clear }] from the floor up and runs [{ a, b, h, cls, fill }] per level (a, b: 0 to 1 along
// the side you see; h: 0 to 1 of the level's height). A shelf has one stack; a rack one per stretch of bays with the
// same levels (4A), each with its own beams, the box as tall as the tallest. long: the side you see is its left side
// (its right side, left of the building's middle: leanAt), running down the plan; otherwise its front, running across.
function raisedBox(id, b, stacks, long) {
  const tall = st => st.levels.reduce((n, l) => n + l.clear, 0),
    top = Math.max(...stacks.map(tall)) || 1,
    H = RISE * top,
    ox = leanAt(b) * H,
    // A point on the side you see (left, or right when it leans left) or the front: u along it (0 to 1), t up from the
    // floor (0 to 1).
    L = (u, t) => [b.x + (ox < 0 ? b.w : 0) + ox * t, b.y + u * b.h - H * t],
    F = (u, t) => [b.x + u * b.w + ox * t, b.y + b.h - H * t],
    P = long ? L : F,
    poly = (pts, cls, extra = "") =>
      `<polygon class="${cls}" points="${pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}"${extra}/>`,
    quad = (S, u0, u1, t0, t1) => [S(u0, t0), S(u1, t0), S(u1, t1), S(u0, t1)];
  let g = `<g data-raised="${esc(id)}">` + poly(quad(L, 0, 1, 0, 1), "p-rside") + poly(quad(F, 0, 1, 0, 1), "p-rfront");
  for (const st of stacks) {
    let t = 0;
    st.levels.forEach((l, i) => {
      const lh = l.clear / top;
      (st.runs[i] || []).forEach(r => {
        g += poly(
          quad(P, r.a, r.b, t + 0.01, t + Math.max(0.05, lh * Math.min(0.92, r.h))),
          `p-rload${r.cls}`,
          ` style="fill:${r.fill}"`,
        );
      });
      t += lh;
      // The beam the next level sits on; the top one is the top's edge, unless this stack is lower than the tallest.
      if (i < st.levels.length - 1 || t < 0.999) g += poly(quad(P, st.a, st.b, t - 0.012, t + 0.012), "p-beam");
    });
  }
  return g + "</g>";
}
// A load in floor storage standing up in 3D: its left side (right side, left of the middle) and front from z0 (what it sits on) to z1 (its top), its
// colour, the side darker; its top is lifted by z1 (loadsTop). Shown in 3D only (.p-raised).
function loadSides(b, { z0, z1 }, fill) {
  const k = leanAt(b),
    L = (u, z) => [b.x + (k < 0 ? b.w : 0) + k * z, b.y + u * b.h - z],
    F = (u, z) => [b.x + u * b.w + k * z, b.y + b.h - z],
    pts = S => [S(0, z0), S(1, z0), S(1, z1), S(0, z1)].map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "),
    face = (S, cls) =>
      `<polygon class="p-lface" points="${pts(S)}" style="fill:${fill}"/><polygon class="${cls}" points="${pts(S)}"/>`;
  return `<g class="p-raised" pointer-events="none">${face(L, "p-lside")}${face(F, "p-lfront")}</g>`;
}
// Every rack and shelf standing up, back ones first, all their shadows under them, blurred once (#rshade). Racks show
// the side you see (leanAt) with its items, or the other side's through the open rack when that side has no aisle.
function raisedSvg(shelves) {
  const on = {};
  for (const i of ITEMS) (on[i.rack] = on[i.rack] || []).push(i);
  // Each level's runs: the items on it with their middle from a0 to b0 inches along (a rack's stack of bays).
  const runsOf = (id, side, levels, len, a0 = 0, b0 = len) =>
    levels.map(l =>
      (on[id] || [])
        .filter(i => {
          const m = i.at + along(i) / 2;
          return (!side || i.side === side) && i.level === l.id && i.at + along(i) <= len && m >= a0 && m < b0;
        })
        .map(i => ({
          a: Math.max(0, i.at / len),
          b: Math.min(1, (i.at + along(i)) / len),
          h: i.h / l.clear,
          cls: filtering() && matchF(i) ? " match" : "",
          fill: TOP[i.type] || TOP.pallet,
        })),
    );
  const all = [
    ...Object.keys(RACKS)
      .filter(id => BY[id])
      .map(id => {
        const R0 = RK(id),
          // The side you see (leanAt): its items when it has an aisle, otherwise the other side's through the open rack.
          [near, far] = leanAt(BY[id]) < 0 ? ["e", "w"] : ["w", "e"],
          side = FC(id + near) ? near : far;
        const stacks = rackStacks(R0).map(st => ({
          a: st.a / R0.len,
          b: st.b / R0.len,
          levels: st.levels,
          // The last stack takes the rack's end too (an item ending right at it has its middle inside).
          runs: runsOf(id, side, st.levels, R0.len, st.a, st.b >= R0.len ? Infinity : st.b),
        }));
        return { id, b: BY[id], H: rackH(R0), stacks, long: true };
      }),
    ...shelves
      .filter(p => SHELVES[p.id])
      .map(p => {
        const S = SHELVES[p.id],
          runs = runsOf(p.id, null, S.levels, S.len);
        // A shelf reached from the back runs the other way along (shelfRun): mirror its items on the side you see.
        if (S.reach === "b") runs.forEach(rs => rs.forEach(r => ([r.a, r.b] = [1 - r.b, 1 - r.a])));
        return {
          id: p.id,
          b: p,
          H: standH(S.levels),
          stacks: [{ a: 0, b: 1, levels: S.levels, runs }],
          long: p.h > p.w,
        };
      }),
  ].sort((p, q) => p.b.y + p.b.h - (q.b.y + q.b.h));
  const shade = all
    .map(({ b, H }) => {
      return `<rect x="${(b.x + H * 0.45).toFixed(1)}" y="${(b.y - H * 0.1).toFixed(1)}" width="${b.w.toFixed(1)}" height="${(b.h + H * 0.25).toFixed(1)}"/>`;
    })
    .join("");
  return (
    `<g class="p-raised" pointer-events="none"><g class="p-shade" filter="url(#rshade)">${shade}</g>` +
    all.map(o => raisedBox(o.id, o.b, o.stacks, o.long)).join("") +
    `</g>`
  );
}
/* ============ drawing: floor plan ============ */
const T = (x, y, t, cls, extra = "") =>
  `<text x="${x}" y="${y}" text-anchor="middle" class="${cls}"${extra}>${esc(t)}</text>`;
// Floor plan, seen from above: painted concrete, leased space hatched, racks showing what sits on them.
const svgCls = () => {
  const c = [filtering() ? "filtering" : "", spaceOn() ? "spacing" : ""].filter(Boolean).join(" ");
  return c ? ` class="${c}"` : "";
};
// A zone's name, made smaller to fit a small zone, and split onto two lines when that fits better ("Forklift charging").
function zoneName(a, x, y) {
  const room = a.w - 10,
    fit = t => room / (t.length * 0.55),
    one = Math.min(16, fit(a.name)),
    sp = [...a.name.matchAll(/ /g)].map(m => m.index),
    cutAt = sp.sort((p, q) => Math.abs(p - a.name.length / 2) - Math.abs(q - a.name.length / 2))[0];
  if (one >= 10 || cutAt === undefined) return T(x, y, a.name, "p-mist", ` font-size="${Math.max(7, one).toFixed(1)}"`);
  const l1 = a.name.slice(0, cutAt),
    l2 = a.name.slice(cutAt + 1),
    fs = Math.min(16, fit(l1.length > l2.length ? l1 : l2), (a.h - 8) / 2.3);
  if (fs <= one) return T(x, y, a.name, "p-mist", ` font-size="${Math.max(7, one).toFixed(1)}"`);
  const c = a.y + a.h / 2,
    f = ` font-size="${Math.max(7, fs).toFixed(1)}"`;
  return T(x, c - 0.2 * fs, l1, "p-mist", f) + T(x, c + 0.9 * fs, l2, "p-mist", f);
}
const sqft = n => Math.round(n).toLocaleString("en-US") + " sq ft";
// Loads on the floor seen from above (BA:5): each in its type's colour, a stacked one outlined dashed. Drawn in two
// passes, so nothing drawn later hides a load's words: first every load, then on top of them all, each load's marks
// (its "Stacked" tag and attention mark, and in the floor view its job on a plate when it fits; a load with another
// stacked on it has its plate at its bottom edge, clear of the one on top). big: the floor view, where a load and its
// marks can be tapped. spots: from floorLayout, in the drawing's units; k: drawing units per plan unit.
const TOP = { pallet: "#a07b4c", crate: "#c29a63", box: "#b8905e", unpal: "#8794b3", stock: "#7a68b0" };
function loadsTop(spots, big, k = 1) {
  const byId = Object.fromEntries(spots.map(p => [p.id, p])),
    // A load's stack: the bottom load and how high up it is (0: on the floor).
    stackOf = p => {
      let q = p,
        d = 0;
      while (q.on && byId[q.on] && d < spots.length) ((q = byId[q.on]), d++);
      return { q, d };
    },
    its = spots
      .map(p => [p, findAny(p.id)])
      .filter(([, it]) => it)
      // Back ones first (a stacked one where its stack's bottom load is), each stack from the floor up.
      .sort(([a], [b]) => {
        if (big) return 0;
        const A = stackOf(a),
          B = stackOf(b);
        return A.q.y + A.q.h - (B.q.y + B.q.h) || A.d - B.d;
      }),
    // On the plan (not the floor view), each load stands up in 3D: z0 the top of what it sits on, z1 its own top.
    rise = {};
  // Built from the floor up (floorLayout lists each stack bottom first); none while the floor plan is edited (flat).
  if (!big && !Editor.editing())
    for (const [p, it] of [...its].sort(([a], [b]) => stackOf(a).d - stackOf(b).d)) {
      const z0 = p.on && rise[p.on] ? rise[p.on].z1 : 0;
      rise[it.id] = { z0, z1: z0 + Math.max(2, RISE * (it.h || 0)) };
    }
  const lifted = (id, g) =>
    rise[id]
      ? `<g class="lift" style="--lx:${(leanAt(box(byId[id])) * rise[id].z1).toFixed(2)}px;--ly:${(-rise[id].z1).toFixed(2)}px">${g}</g>`
      : g;
  const under = new Set(spots.map(p => p.on).filter(Boolean)),
    tapId = id => (big ? ` data-fload="${esc(id)}"` : ` data-load="${esc(id)}"`),
    box = p => ({ x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k });
  const bodies = its.map(([p, it]) => {
    const { x, y, w, h } = box(p);
    const faces = rise[it.id] ? loadSides({ x, y, w, h }, rise[it.id], TOP[it.type] || TOP.pallet) : "";
    return (
      faces +
      lifted(
        it.id,
        `<g class="fload${p.stacked ? " stk" : ""}${filtering() && matchF(it) ? " match" : ""}"${tapId(it.id)}><rect class="p-fload" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${Math.min(big ? 3 : 0.6, w / 4).toFixed(2)}" fill="${TOP[it.type] || TOP.pallet}"><title>${esc(itemName(it))}${p.stacked ? ", stacked" : ""}</title></rect></g>`,
      )
    );
  });
  const marks = its.map(([p, it]) => {
    const { x, y, w, h } = box(p),
      tagFs = Math.min(big ? 12 : 10, (w - 4) / (7 * 0.6), h - 3),
      tag = p.stacked && tagFs >= (big ? 8 : 3),
      // Its customer's short form and label (visual 8: "SM · R11F", told apart where a cut-short job wasn't) at up to
      // 13 px; at 10 px the label alone when both don't fit, if 4 letters still fit. 0.72 em a letter: wide ones like
      // W and M fit too.
      full = [custShort(it.customer), labelWords(it.code)].filter(Boolean).join(" · "),
      both = (w - 10) / (Math.max(1, full.length) * 0.72) >= 10,
      plate = both ? full : labelWords(it.code),
      fit = (w - 10) / (Math.max(1, plate.length) * 0.72),
      job = !big ? "" : fit >= 10 ? plate : "",
      jobFs = fit >= 10 ? Math.min(13, fit) : 10,
      jobFits = job && h >= jobFs * 1.5 + 8 + (tag ? tagFs + 6 : 0),
      plateY = under.has(it.id)
        ? y + h - jobFs * 1.5 - 4
        : tag
          ? Math.max(y + tagFs + 6, y + h / 2 - jobFs * 0.75)
          : y + h / 2 - jobFs * 0.75,
      r = Math.min(big ? 7 : 3.5, w / 3, h / 3);
    let m = "";
    if (tag) m += T(x + w / 2, y + tagFs + 1.5, "Stacked", "p-stktag", ` style="font-size:${tagFs.toFixed(2)}px"`);
    if (jobFits)
      m += `<rect class="p-plate" x="${(x + 4).toFixed(2)}" y="${plateY.toFixed(2)}" width="${(w - 8).toFixed(2)}" height="${(jobFs * 1.5).toFixed(2)}" rx="3"/>${T(x + w / 2, plateY + jobFs * 1.1, job, "p-fjob", ` style="font-size:${jobFs.toFixed(2)}px"`)}`;
    if (needsAttn(it))
      m += `<circle class="p-attn" cx="${(x + w - r).toFixed(2)}" cy="${(y + r).toFixed(2)}" r="${r.toFixed(2)}"${big ? "" : ` style="stroke-width:${(r / 3).toFixed(2)}px"`}><title>${esc(itemName(it))} needs attention</title></circle>`;
    return m ? lifted(it.id, `<g class="fmark" data-mark="${esc(it.id)}"${big ? tapId(it.id) : ""}>${m}</g>`) : "";
  });
  return bodies.join("") + marks.join("");
}
// Free floor's words for the plan, the list and the filter bar (BA:5b): freeFloorWords in src/space.js.
const freeWords = () => freeFloorWords(spaceNow());
function planSvg() {
  const K = k => ITEMS_L.filter(o => o.kind === k),
    W = K("building")[0],
    edit = Editor.editing(),
    base = Editor.box() || PZ || viewBox(ITEMS_L),
    // The whole plan keeps room above the back wall for the racks and shelves lifted there in 3D, flat too, so turning
    // 3D on and off moves nothing but the drawing (no redraw); in 3D the words above the back wall move up as high as
    // the highest is lifted (.lift). A zoomed plan lets what's lifted out of view go.
    over = edit ? [] : overWall(W),
    up = !edit && !Editor.box() && !PZ ? Math.max(0, ...over.map(o => o.H)) : 0,
    vb = up ? { ...base, y: base.y - up - 6, h: base.h + up + 6 } : base;
  let s = `<svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="Floor plan with ${plural(Object.keys(RACKS).length, "rack", "racks")} and ${AISLE_LETTERS.length === 1 ? "aisle" : "aisles"} ${listWords(AISLE_LETTERS)}."${svgCls()}>`;
  s += `<rect class="p-floor" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/><rect class="p-slab" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/>`;
  // The walls: in 3D drawn here, under everything that stands up, so a rack against a wall stands in front of it.
  const walls = `<rect class="p-wall" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"/><rect class="p-wallin" x="${W.x + 6}" y="${W.y + 6}" width="${Math.max(0, W.w - 12)}" height="${Math.max(0, W.h - 12)}"/>`;
  if (!edit) s += `<g class="tiltonly">${walls}</g>`;
  // A word above the back wall, lifted in 3D only as high as what stands under it pokes above the wall (x0 to x1: where
  // it is drawn).
  const overWord = (x0, x1, t) => {
    const H = !up ? 0 : Math.max(0, ...over.filter(o => o.x0 < x1 && o.x1 > x0).map(o => o.H + 4));
    return H ? `<g class="lift" style="--lx:0px;--ly:${(-H).toFixed(1)}px">${t}</g>` : t;
  };
  let above = overWord(W.x + W.w / 2 - 30, W.x + W.w / 2 + 30, T(W.x + W.w / 2, W.y - 7, "Back wall", "p-tag"));
  // Free floor (BA:5b), with Empty space on: the floor inside the walls that no area, shelf or rack is drawn on, light
  // the accent colour. Stage zones and floor storage are drawn over it, so each gets its own (floor storage under its loads).
  // Right in how much, roughly right in where (ADR 0012). The total and the On the floor – other line above the walls.
  const free = spaceOn() && !edit,
    freeRect = o => (free ? `<rect class="p-free" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}"/>` : "");
  if (free) {
    const off = [
      ...K("area"),
      ...K("shelf"),
      ...Object.keys(RACKS)
        .map(id => BY[id])
        .filter(Boolean),
      // A pinned load (FP:2) takes its floor at its pin; a stacked one takes none.
      ...pinBoxes().filter(b => !b.it.stacked),
    ];
    s +=
      `<mask id="freemask" maskUnits="userSpaceOnUse" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}"><rect x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}" fill="#fff"/>${off.map(o => `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="#000"/>`).join("")}</mask>` +
      `<rect class="p-free" x="${W.x}" y="${W.y}" width="${W.w}" height="${W.h}" mask="url(#freemask)"/>`;
    // Left of "Back wall" and right of it, each made smaller to fit when the walls are drawn narrow (letters 0.62 and
    // 0.68 em wide at most, with the tags' spacing).
    const F = freeWords(),
      side = W.w / 2 - 34,
      fit = (t, max, em) => Math.max(5, Math.min(max, side / (Math.max(1, t.length) * em))).toFixed(2);
    above += overWord(
      W.x,
      W.x + F.total.length * fit(F.total, 13, 0.62) * 0.62,
      `<text x="${W.x}" y="${W.y - 6}" class="p-freetot" style="font-size:${fit(F.total, 13, 0.62)}px">${esc(F.total)}</text>`,
    );
    if (F.other)
      above += overWord(
        W.x + W.w - F.other.length * fit(F.other, 10, 0.68) * 0.68,
        W.x + W.w,
        `<text x="${W.x + W.w}" y="${W.y - 7}" text-anchor="end" class="p-tag p-freeother" style="font-size:${fit(F.other, 10, 0.68)}px">${esc(F.other)}</text>`,
      );
  }
  s += above;
  // Work lamps over each walkway (night only).
  WALKS.forEach(w => {
    const r = w.faces.map(f => BY[FC(f).rack]),
      y0 = Math.min(...r.map(q => q.y)),
      y1 = Math.max(...r.map(q => q.y + q.h));
    s += `<ellipse class="e-glow" cx="${w.x}" cy="${(y0 + y1) / 2}" rx="70" ry="${(y1 - y0) * 0.6}" fill="url(#lamp)"/>`;
  });
  K("area").forEach(a => {
    if (a.fill)
      s += `<rect class="p-lease" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><rect class="p-hatch" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><rect x="${a.x}" y="${a.y}" width="${a.w}" height="4" fill="${a.color}"/>`;
    else {
      // Drawn 4 units in from its edges; less for a zone that small (a measured plan draws them at their real size).
      const n = Math.min(4, a.w / 4, a.h / 4);
      s += `<rect class="p-zone" x="${a.x + n}" y="${a.y + n}" width="${a.w - 2 * n}" height="${a.h - 2 * n}" rx="3"/>`;
    }
  });
  // A tenant area shows its square feet once the building's real size is entered (BA:1); in a sketch floor plan they
  // are worked out from the drawing, so "about" (BA:5a), on GK's copy only: a new copy's sketch shows none (SU:3b).
  const space = spaceOf(counted(ITEMS_L)),
    sqftOn = n => (space.measured ? "" : "about ") + sqft(n);
  K("area").forEach(a => {
    const x = a.x + a.lx * a.w,
      y = a.y + (a.fill ? a.ly : Math.min(0.72, a.ly)) * a.h,
      fs = a.fill ? Math.min(18, a.w / 6) : 16;
    if (a.fill) {
      s += T(x, y, a.name, "p-txt", ` font-size="${fs}"`) + T(x, y + 13, "Leased", "p-tag");
      if (space && space.byId[a.id] !== undefined) s += T(x, y + 26, sqftOn(space.byId[a.id]), "p-tag p-sqft");
    } else s += zoneName(a, x, y);
  });
  // Floor storage (BA:3): marked out on the floor with a faint pallet grid; its name, its letter and, once the
  // building's real size is entered, its square feet (left out when none of it is outside areas), fitted inside it.
  // Its loads (BA:5) are drawn on it, seen from above, under its words; tapping it opens its floor view.
  const FL = floorLayouts(ITEMS_L, floorLoadsAt(), feetPerUnit(ITEMS_L));
  // Words drawn last, over the pins (FP:2): stage zones' names, floor text and the walkway letters.
  let topWords = "";
  K("floor").forEach(f => {
    const own = space && space.floorById[f.id],
      { turned, lines } = floorWords(f, own >= 0.5 ? sqftOn(own) : ""),
      cx = f.x + f.w / 2,
      cy = f.y + f.h / 2,
      cls = { name: "p-storetxt", code: "p-tag p-storecode", sqft: "p-tag p-sqft" },
      n = loadsOn(f.code).length,
      tap = edit
        ? ""
        : ` class="fstore" data-fv="${esc(f.code)}" tabindex="0" role="button" aria-label="Open ${esc(floorTitle(f))}, ${plural(n, "load", "loads")}"`;
    s += `<g data-floor="${f.id}"${tap}><rect class="p-store" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="2"/>${freeRect(f)}`;
    s += loadsTop(FL[f.code] ? FL[f.code].spots : [], false);
    s += `<g${turned ? ` transform="rotate(-90 ${cx} ${cy})"` : ""}>${lines.map(l => T(cx, cy + l.dy, l.text, cls[l.kind], ` style="font-size:${l.size}px"`)).join("")}</g></g>`;
  });
  // Stage zones before docks, text and shelves: their free floor shading (BA:5b) under every word drawn later.
  K("stage").forEach(p => {
    const v = p.h > p.w,
      cx = p.x + p.w / 2,
      cy = p.y + p.h / 2;
    s += `<rect class="p-stage" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>` + freeRect(p);
    // Its name is drawn on top, with the plates: a pin may stand on a stage zone (FP:2) and must not hide it (standard 21).
    topWords += T(cx, cy + 4, p.name, "p-stagetxt", v ? ` transform="rotate(-90 ${cx} ${cy})"` : "");
  });
  K("dock").forEach(d => {
    s += `<rect class="p-dock" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}"/>`;
    if (d.w > d.h)
      s += `<line class="p-stall" x1="${d.x}" y1="${d.y + d.h}" x2="${d.x}" y2="${d.y + d.h + 64}"/><line class="p-stall" x1="${d.x + d.w}" y1="${d.y + d.h}" x2="${d.x + d.w}" y2="${d.y + d.h + 64}"/>`;
  });
  K("label").forEach(l => {
    const v = l.h > l.w,
      cx = l.x + l.w / 2,
      cy = l.y + l.h / 2;
    topWords += T(cx, cy + 4, l.name, "p-tag", v ? ` transform="rotate(90 ${cx} ${cy})"` : "");
  });
  // A shelf's name is drawn after the racks, with the plates, letting taps through: it sits just past a rack's end,
  // where the rack's empty space shading would lie over it (standard 21).
  if (!edit) s += raisedSvg(K("shelf"));
  let shelfNames = "";
  K("shelf").forEach(p => {
    const v = p.h > p.w,
      cx = p.x + p.w / 2,
      cy = p.y + p.h / 2,
      n = Math.max(2, Math.round((v ? p.h : p.w) / 14)),
      S = !edit && SHELVES[p.id],
      lift = S ? liftG(standH(S.levels), p) : "<g>";
    s += lift;
    // A shelf that can hold items (BA:6) opens its shelf view when tapped; a little room around it makes it easier to hit.
    if (S) {
      const k = ITEMS.filter(i => i.rack === p.id).length;
      s += `<g class="shelfv" data-sv="${esc(p.id)}" tabindex="0" role="button" aria-label="Open ${esc(S.name)}, ${plural(k, "item", "items")}"><rect class="p-hit" x="${p.x - 6}" y="${p.y - 6}" width="${p.w + 12}" height="${p.h + 12}"/>`;
    }
    s += `<rect class="p-shelf" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="1.5"/>`;
    for (let i = 1; i < n; i++)
      s += v
        ? `<line class="p-bin" x1="${p.x}" x2="${p.x + p.w}" y1="${p.y + (i * p.h) / n}" y2="${p.y + (i * p.h) / n}"/>`
        : `<line class="p-bin" y1="${p.y}" y2="${p.y + p.h}" x1="${p.x + (i * p.w) / n}" x2="${p.x + (i * p.w) / n}"/>`;
    // What is on it, seen from above (all levels together: darker means more levels in use), as on a rack.
    if (S)
      ITEMS.filter(i => i.rack === p.id && i.at + along(i) <= S.len).forEach(i => {
        const q = shelfRun(p, S.reach, S.len, i.at, i.at + along(i));
        s += `<rect class="p-load p-shelfload${filtering() && matchF(i) ? " match" : ""}" x="${q.x.toFixed(1)}" y="${(q.y + 1).toFixed(1)}" width="${q.w.toFixed(1)}" height="${Math.max(0, q.h - 2).toFixed(1)}"/>`;
      });
    // Empty space (BA:6c): each level's free runs drawn see-through, as on a rack, so darker means free on more levels.
    if (S && free)
      S.levels.forEach(l =>
        gapsOn(S.id + S.reach, l.id).forEach(([a, b]) => {
          const q = shelfRun(p, S.reach, S.len, a, b);
          s += `<rect class="p-gap p-shelfgap" x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}" width="${q.w.toFixed(1)}" height="${q.h.toFixed(1)}"/>`;
        }),
      );
    if (S) s += "</g>";
    s += "</g>";
    const name = (x, y, cls, turn = "") => T(x, y, p.name, `p-mist${cls}`, ` font-size="10.5"${turn}`);
    shelfNames += v
      ? lift + name(cx, cy, "", ` transform="rotate(-90 ${cx} ${cy}) translate(0 ${-p.w / 2 - 6})"`) + "</g>"
      : lift + name(cx, p.y - 5, S ? " flatonly" : "") + "</g>" + (S ? name(cx, p.y + p.h + 12, " tiltonly") : "");
  });
  // Walkways: painted edge lines, the highlight used when you point at a rack, and the aisle letters at the entrance.
  WALKS.forEach(w => {
    const r = w.faces.map(f => BY[FC(f).rack]),
      y0 = Math.min(...r.map(q => q.y)),
      y1 = Math.max(...r.map(q => q.y + q.h)),
      hw = w.faces.length === 2 ? (r[1].x - (r[0].x + r[0].w)) / 2 - 6 : 16;
    s += `<line class="p-paint" x1="${w.x - hw}" x2="${w.x - hw}" y1="${y0 + 4}" y2="${y1}"/><line class="p-paint" x1="${w.x + hw}" x2="${w.x + hw}" y1="${y0 + 4}" y2="${y1}"/>`;
    s += `<rect class="lane" data-walk="${w.id}" x="${w.x - hw}" y="${y0}" width="${2 * hw}" height="${y1 - y0}" rx="4"/>`;
    const tw = w.name.length > 1 ? 40 : 22;
    // On top too (FP:2): a pin may stand in a walkway, by its letter.
    topWords +=
      `<rect class="p-decal" x="${w.x - tw / 2}" y="${y1 + 6}" width="${tw}" height="18" rx="9"/>` +
      T(w.x, y1 + 19, w.name, "p-letter");
  });
  let plates = "";
  Object.keys(RACKS).forEach(id => {
    const r = BY[id],
      R0 = RK(id),
      n = ITEMS.filter(i => i.rack === id).length,
      cx = r.x + r.w / 2,
      cy = r.y + r.h / 2,
      lift = edit ? "<g>" : liftG(rackH(R0), r);
    s += lift + `<rect class="p-rack" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`;
    // What is on each side, seen from above (all levels together: darker means more levels in use).
    ["w", "e"].forEach(sd => {
      const x0 = sd === "w" ? r.x + 3 : cx + 1.5,
        ww = r.w / 2 - 4.5;
      if (!FC(id + sd)) {
        s += `<rect class="p-hatch" x="${x0 - 1}" y="${r.y + 2}" width="${ww + 2}" height="${Math.max(0, r.h - 4)}"><title>No aisle on this side</title></rect>`;
        return;
      }
      ITEMS.filter(i => i.rack === id && i.side === sd).forEach(i => {
        const y = r.y + (i.at / R0.len) * r.h,
          h = Math.max(1, (along(i) / R0.len) * r.h - 0.6);
        if (i.at + along(i) <= R0.len)
          s += `<rect class="p-load${filtering() && matchF(i) ? " match" : ""}" x="${x0}" y="${y.toFixed(1)}" width="${ww}" height="${h.toFixed(1)}"/>`;
      });
      // Empty space: each level's free runs drawn see-through, so darker means free on more levels.
      if (spaceOn())
        allLevels(R0).forEach(l =>
          gapsOn(id + sd, l.id).forEach(([a, b]) => {
            s += `<rect class="p-gap" x="${x0}" y="${(r.y + (a / R0.len) * r.h).toFixed(1)}" width="${ww}" height="${(((b - a) / R0.len) * r.h).toFixed(1)}"/>`;
          }),
        );
    });
    for (let d = sectionLen(R0); d < R0.len; d += sectionLen(R0)) {
      // uprights: every bay (4A), every 8 ft until its bay length is set
      const y = r.y + (d / R0.len) * r.h;
      s += `<line class="p-upr" x1="${r.x}" x2="${r.x + r.w}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    }
    s += `<line class="p-spine" x1="${cx}" x2="${cx}" y1="${r.y}" y2="${r.y + r.h}"/>`;
    // An item past the end of the rack (P6) has its mark at the rack's end, not off it.
    ITEMS.filter(i => i.rack === id && needsAttn(i)).forEach(i => {
      s += `<circle class="p-attn" cx="${i.side === "w" ? r.x - 5 : r.x + r.w + 5}" cy="${Math.min(r.y + ((i.at + along(i) / 2) / R0.len) * r.h, r.y + r.h - 4.5).toFixed(1)}" r="4.5"><title>${esc(itemName(i))} needs attention</title></circle>`;
    });
    s += "</g>";
    // A narrow rack's plates are as wide as their words (0.62 em a digit), not narrower than the number.
    const nameW = Math.max(r.w - 12, id.slice(1).length * 10 + 10),
      countW = Math.max(r.w - 14, String(n).length * 6.2 + 10);
    plates +=
      lift +
      `<rect class="p-plate" x="${cx - nameW / 2}" y="${cy - 14}" width="${nameW}" height="28" rx="4"/>` +
      T(cx, cy + 6, id.slice(1), "p-rackname");
    plates +=
      `<rect class="p-plate" x="${cx - countW / 2}" y="${r.y + 6}" width="${countW}" height="16" rx="8"><title>${plural(n, "item", "items")} on ${esc(R0.name)}</title></rect>` +
      T(cx, r.y + 17.5, n, "p-count") +
      "</g>";
  });
  if (!edit)
    Object.values(FACES).forEach(f => {
      const r = BY[f.rack],
        x = f.side === "w" ? r.x : r.x + r.w / 2;
      const hw = 150,
        hx = Math.min(Math.max(x + r.w / 4 - hw / 2, W.x + 4), W.x + W.w - hw - 4);
      s +=
        liftG(rackH(RK(f.rack)), r) +
        `<g class="face" data-face="${f.id}" tabindex="0" role="button" aria-label="Walk into ${faceName(f.id)}, ${RK(f.rack).name}"><rect x="${x}" y="${r.y}" width="${r.w / 2}" height="${r.h}"/><g class="hint"><rect x="${hx}" y="${r.y + r.h + 30}" width="${hw}" height="24" rx="5"/><text x="${hx + hw / 2}" y="${r.y + r.h + 46}" text-anchor="middle">Open ${faceName(f.id)} side</text></g></g></g>`;
    });
  if (!edit) s += pinsSvg(vb);
  s += `<g pointer-events="none">${shelfNames}${plates}${topWords}</g>`;
  // Flat and in the editor the walls are drawn last, over every shape's edge; in 3D the ones under everything show.
  s += edit ? walls : `<g class="flatonly">${walls}</g>`;
  return s + Editor.overlay(vb) + `</svg>`;
}
function gaugeSvg(f) {
  const lv = RK(FC(f).rack).levels,
    n = lv.length,
    bh = Math.min(9, (34 - (n - 1) * 3) / n);
  let s = `<svg class="gauge" viewBox="0 0 96 36" aria-hidden="true">`;
  lv.slice()
    .reverse()
    .forEach((l, i) => {
      const p = fillOf(f, l.id),
        y = i * (bh + 3) + (36 - (n * bh + (n - 1) * 3)) / 2;
      s += `<rect x="0" y="${y}" width="96" height="${bh}" rx="2" fill="var(--floor)" stroke="var(--line)"/><rect x="0" y="${y}" width="${(96 * p).toFixed(1)}" height="${bh}" rx="2" fill="${p > 0.85 ? "var(--accent)" : "var(--steel)"}"/>`;
    });
  return s + `</svg>`;
}

// A floor storage's one-bar gauge on the fill card (BA:5): the accent colour over 85%; empty while its size isn't known.
function floorGauge(p) {
  const w = p === null ? 0 : 96 * Math.min(1, p);
  return `<svg class="gauge" viewBox="0 0 96 36" aria-hidden="true"><rect x="0" y="13" width="96" height="10" rx="2" fill="var(--floor)" stroke="var(--line)"/><rect x="0" y="13" width="${w.toFixed(1)}" height="10" rx="2" fill="${p > 0.85 ? "var(--accent)" : "var(--steel)"}"/></svg>`;
}

/* ============ overview ============ */
const ATTN_FIRST = 8; // items the Needs attention card lists before Show all (QA 2)
function drawPlan() {
  $("#planwrap").innerHTML = planSvg();
  Editor.afterDraw();
}
function renderOverview() {
  st.dirty = false;
  drawPlan();
  // Racks only in the tiles; shelves have their rows on the fill card and their table on the Space card (BA:6c).
  const racked = ITEMS.filter(i => RACKS[i.rack]),
    all = racked.length,
    cap = Object.values(FACES).reduce((a, f) => a + levelRoom(RK(f.rack)), 0),
    used = racked.reduce((a, i) => a + along(i), 0),
    // Loads on the floor too (BA:4b): tap one for its pop-up. And items on a rack or shelf this app doesn't know (BA:6).
    // Those only stored too long go last, so they never push a problem to fix off the first 8.
    onlyLong = i => !i.flag && problems(i).every(w => /^Stored too long/.test(w)),
    bad = [...LOST, ...ITEMS, ...FLOOR_LOADS].filter(needsAttn).sort((a, b) => onlyLong(a) - onlyLong(b));
  // Built once, then only their words change: the need attention tile is a button someone may be on (standard 23).
  if (!$("#attnTile"))
    $("#tiles").innerHTML =
      `<div class="tile"><b></b><span>items on racks</span></div><div class="tile"><b></b><span></span></div><button class="tile" id="attnTile" type="button" aria-controls="attn"><b></b><span>need attention</span></button>`;
  const [t1, t2, t3] = $("#tiles").children;
  t1.firstChild.textContent = all;
  t2.firstChild.textContent = cap ? Math.round((used / cap) * 100) + "%" : "None";
  t2.lastChild.textContent = cap ? "rack space used" : "no racks yet";
  t3.firstChild.textContent = bad.length;
  t3.classList.toggle("warn", bad.length > 0);
  t3.setAttribute("aria-label", `${plural(bad.length, "item needs", "items need")} attention. Show them.`);
  $("#fill").innerHTML =
    Object.values(FACES)
      .map(f => {
        const all = onFace(f.id),
          p = all.reduce((a, i) => a + along(i), 0) / levelRoom(RK(f.rack));
        return `<button class="row" type="button" data-face="${f.id}" aria-label="Walk into ${faceName(f.id)}, ${RK(f.rack).name}, ${Math.round(p * 100)}% full"><span class="chip">${f.letter}</span><span class="nm">${faceName(f.id)}<small>${RK(f.rack).name} · ${plural(all.length, "item", "items")}${filtering() ? ` · <span class="mt">${all.filter(matchF).length} match</span>` : ""}</small></span>${gaugeSvg(f.id)}<span class="pc">${Math.round(p * 100)}%</span></button>`;
      })
      .join("") +
    // Then a row per shelf (BA:6c), by letter: how full its levels are; tap it for its shelf view.
    Object.values(SHELVES)
      .sort((a, b) => (a.letter < b.letter ? -1 : 1))
      .map(r => {
        const f = r.id + r.reach,
          all = onFace(f),
          p = all.reduce((a, i) => a + along(i), 0) / (r.len * r.levels.length);
        return `<button class="row" type="button" data-face="${f}" aria-label="Open ${esc(r.name)}, ${Math.round(p * 100)}% full"><span class="chip shelfchip">${r.letter}</span><span class="nm">${esc(r.name)}<small>Shelf · ${plural(all.length, "item", "items")}${r.levelsGuess ? ` · <span class="chk-this">levels: check this</span>` : ""}${filtering() ? ` · <span class="mt">${all.filter(matchF).length} match</span>` : ""}</small></span>${gaugeSvg(f)}<span class="pc">${Math.round(p * 100)}%</span></button>`;
      })
      .join("") +
    // Then a row per floor storage (BA:5): how much of its floor its loads take; tap it for its floor view.
    floorStorages()
      .map(f => {
        const F = floorFill(f.code),
          pc = F.p === null ? "–" : `${Math.round(F.p * 100)}%`;
        return `<button class="row" type="button" data-fv="${esc(f.code)}" aria-label="Open ${esc(floorTitle(f))}, ${F.p === null ? noSizeWords() : `${pc} full`}"><span class="chip storechip">F${esc(f.code)}</span><span class="nm">${esc(floorTitle(f))}<small>${F.words.replace(" used", "")}</small></span>${floorGauge(F.p)}<span class="pc">${pc}</span></button>`;
      })
      .join("");
  $("#recent").innerHTML = [...ITEMS, ...FLOOR_LOADS]
    .sort((a, b) => b.t - a.t)
    .slice(0, 6)
    .map(i => itemLi(i, false))
    .join("");
  renderTrends();
  // The first ATTN_FIRST, or every one after Show all (QA 2): the card lists the same items the tile counts, floor
  // loads and items on an unknown rack included (the Needs attention search filter only reaches items on racks).
  if (bad.length <= ATTN_FIRST) st.attnAll = false;
  $("#attn").innerHTML = bad.length
    ? bad
        .slice(0, st.attnAll ? bad.length : ATTN_FIRST)
        .map(i => itemLi(i, true))
        .join("")
    : `<li class="legend">Nothing needs attention.</li>`;
  const more = $("#attnMore");
  more.hidden = bad.length <= ATTN_FIRST;
  more.textContent = st.attnAll ? "Show fewer" : `Show all ${bad.length}`;
  more.setAttribute("aria-expanded", st.attnAll);
  renderNeedsSpot();
  renderChecklist();
  renderSpace();
  refresh3d();
}
// The Space card (BA:1, BA:2): the building split into floor space, racks, shelves, tenant space and not usable (from
// the floor plan and the building's real size), then rack space: the shelf area on every level, used and free.
// Rack space needs only the racks' depths, not the building's size. Tapping a rack opens its levels (st.spaceOpen).
const rackInputs = () =>
  Object.values(RACKS).map(r => {
    const faces = Object.values(FACES).filter(f => f.rack === r.id);
    return {
      id: r.id,
      name: r.name,
      len: r.len,
      depth: r.depth,
      // Every level, each over the bays that have it (4A).
      levels: allLevels(r).map(l => ({
        id: l.id,
        name: l.name,
        ...(ownBays(r).length ? { len: levelSpans(r, l.id).reduce((t, sp) => t + sp.b - sp.a, 0) } : {}),
        used: faces.map(f => onFace(f.id, l.id).reduce((a, i) => a + along(i), 0)),
      })),
    };
  });
// Shelf space (BA:6c): each shelf on the floor plan, as a one-sided rack; `guess` while its levels are a guess.
const shelfInputs = () =>
  Object.values(SHELVES)
    .sort((a, b) => (a.letter < b.letter ? -1 : 1))
    .map(r => ({
      id: r.id,
      name: r.name,
      len: r.len,
      depth: r.depth,
      ...(r.levelsGuess ? { guess: true } : {}),
      levels: r.levels.map(l => ({
        id: l.id,
        name: l.name,
        used: [onFace(r.id + r.reach, l.id).reduce((a, i) => a + along(i), 0)],
      })),
    }));
// Everything on the Space card, as shown (rounded so every table adds up; the same in the Excel file and free floor).
// A new copy's sketch floor plan (SU:3b): no square feet of the building, tenant areas or floor space (countedPlan),
// and sketch: true. GK's copy keeps its sketch's "about" square feet (its built-in plan is measured; the live site's
// saved plan may still be a sketch until "Use GK's measured sizes" is saved).
const NO_SKETCH_SQFT = !COPY.builtInPlan,
  counted = items => (NO_SKETCH_SQFT ? countedPlan(items) : items);
const spaceNow = () => ({
  ...shownSpace(spaceReport(counted(ITEMS_L), rackInputs(), floorLoads(), shelfInputs())),
  sketch: NO_SKETCH_SQFT && !isMeasured(ITEMS_L),
});
// A floor storage with no size: on a new copy's sketch it never has one (SU:3b).
const noSizeWords = () => (spaceNow().sketch ? "size shows on a measured map" : "size not known yet");
function renderSpace() {
  // The numbers are shownSpace's (src/space.js): rounded so every table adds up, and the same in the Excel file.
  const S = spaceNow();
  const num = n => Math.round(n).toLocaleString("en-US"),
    ft = n => n.toLocaleString("en-US", { maximumFractionDigits: 1 }),
    pc = f => {
      const p = f * 100;
      return p > 0 && p < 1 ? "under 1%" : Math.round(p) + "%";
    },
    head = (title, cols) =>
      `<thead><tr><th scope="col">${title}</th>${cols.map(c => `<th scope="col" class="num">${c}</th>`).join("")}</tr></thead>`,
    table = (title, t, cls) =>
      `<table class="sptbl ${cls}">${head(title, ["Sq ft", "Of building"])}<tbody>${
        t.rows.length
          ? t.rows
              .map(
                r =>
                  `<tr><td>${esc(r.name)}</td><td class="num">${num(r.sqft)}</td><td class="num">${pc(r.of)}</td></tr>`,
              )
              .join("")
          : `<tr><td colspan="3" class="legend">None on the floor plan.</td></tr>`
      }</tbody>${t.rows.length ? `<tfoot><tr><th scope="row">Total</th><td class="num">${num(t.total)}</td><td class="num">${pc(t.of)}</td></tr></tfoot>` : ""}</table>`;
  let h = "";
  // A sketch floor plan (SU:3b): only Rack space and Shelf space, then the words to measure it (at the end).
  if (!S.building && !S.sketch)
    h += `<p class="legend">Square feet of the building show here once its real length and width are entered. An admin enters them in Edit floor plan: select the warehouse walls.</p>`;
  else if (S.building)
    h +=
      `<p class="spsize">Building: ${ft(S.building.lengthFt)} × ${ft(S.building.widthFt)} ft · <b>${num(S.building.sqft)} sq ft</b></p>` +
      // Measured floor plan (BA:5a): what has no size yet, and sizes still to check; a sketch says it's about right
      // (GK's copy: a new copy's sketch shows none of this, SU:3b).
      (S.measured
        ? (S.notMeasured.length
            ? `<p class="spmissing warnbox">Not measured yet: ${esc(listWords(S.notMeasured))}. Floor space shows once everything has its size: an admin types it in Edit floor plan.</p>`
            : "") +
          (S.toCheck.length
            ? `<p class="legend spcheck">Sizes worked out from the drawing, not checked yet: ${esc(listWords(S.toCheck))}.</p>`
            : "")
        : `<p class="legend spsketch">Sketch floor plan: these square feet are about right, worked out from the drawing.</p>`) +
      `<table class="sptbl spsplit">${head("The building", ["Sq ft", "Of building"])}<tbody>${S.split
        .map(r =>
          r.sqft === null
            ? `<tr><td>${r.name}</td><td colspan="2" class="num legend">${r.name === "Floor space" && S.notMeasured.length ? "Needs every size" : "Needs every rack's depth"}</td></tr>`
            : `<tr><td>${r.name}</td><td class="num">${num(r.sqft)}</td><td class="num">${pc(r.of)}</td></tr>`,
        )
        .join("")}</tbody></table>` +
      `<p class="legend">Floor space is walkways, stage zones, floor storage and open floor. <b>Used: ${num(S.floorUsed.sqft)} sq ft</b> (${pc(S.floorUsed.of)} of the building), by loads in floor storage and on the floor – other.${
        S.over
          ? " The rest adds up to more than the building, so the drawing or a rack's size is off: check the floor plan's areas and shelves."
          : ""
      }</p>`;
  // Rack space: one row per rack, its levels (top first, as in the aisle view) under it when opened.
  const cells = n =>
    `<td class="num">${num(n.total)}</td><td class="num">${num(n.used)}</td><td class="num">${num(n.free)}</td><td class="num">${pc(n.usedOf)}</td>`;
  h += `<table class="sptbl sprack">${head("Rack space", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.racks
    .map(r => {
      if (r.missing) return `<tr><td>${esc(r.name)}</td><td colspan="4" class="num legend">Depth not entered</td></tr>`;
      const open = st.spaceOpen.has(r.id);
      return (
        `<tr class="sprow"><td><button type="button" class="sptog" data-sprack="${esc(r.id)}" aria-expanded="${open}"><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(r.name)}</button></td>${cells(r)}</tr>` +
        (open
          ? r.levels
              .slice()
              .reverse()
              .map(l => `<tr class="splvl"><td>${esc(l.name)}</td>${cells(l)}</tr>`)
              .join("")
          : "")
      );
    })
    .join(
      "",
    )}</tbody>${S.rackTotal ? `<tfoot><tr><th scope="row">Total</th>${cells(S.rackTotal)}</tr></tfoot>` : ""}</table>`;
  if (S.levels.length)
    h += `<p class="splv">${S.levels
      .slice()
      .reverse()
      .map(l => `${esc(l.name)}: <b>${pc(l.usedOf)} used</b>`)
      .join(" · ")}</p>`;
  h +=
    (S.missing.length
      ? `<p class="legend">No depth yet for ${esc(listWords(S.missing))}: an admin enters it with Edit rack (open an aisle) or in Edit floor plan (select the rack).</p>`
      : "") +
    howIs(
      "rack",
      "Rack space is the shelf area on every level. Used is the length items take along a level times the rack's depth.",
    );
  // Shelf space (BA:6c): as rack space, a row per shelf on the floor plan (tap it for its levels, top first); a shelf
  // whose levels are still a guess says "check this".
  if (S.shelves.length)
    h +=
      `<table class="sptbl spshelf">${head("Shelf space", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.shelves
        .map(r => {
          if (r.missing)
            return `<tr><td>${esc(r.name)}</td><td colspan="4" class="num legend">Depth not entered</td></tr>`;
          const open = st.spaceOpen.has(r.id);
          return (
            `<tr class="sprow"><td><button type="button" class="sptog" data-sprack="${esc(r.id)}" aria-expanded="${open}"><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(r.name)}</button>${r.guess ? `<small class="chk-this sp-chk">check this</small>` : ""}</td>${cells(r)}</tr>` +
            (open
              ? r.levels
                  .slice()
                  .reverse()
                  .map(l => `<tr class="splvl"><td>${esc(l.name)}</td>${cells(l)}</tr>`)
                  .join("")
              : "")
          );
        })
        .join(
          "",
        )}</tbody>${S.shelfTotal ? `<tfoot><tr><th scope="row">Total</th>${cells(S.shelfTotal)}</tr></tfoot>` : ""}</table>` +
      (S.shelves.some(r => r.guess || r.missing)
        ? `<p class="legend">${
            S.shelves.some(r => r.guess)
              ? "Check this: a shelf's levels are a guess until an admin saves them (Edit shelf), so its space is too."
              : ""
          }${
            S.shelves.some(r => r.missing)
              ? ` No depth yet for ${esc(listWords(S.shelves.filter(r => r.missing).map(r => r.name)))}: an admin enters it with Edit shelf (in Edit floor plan, select the shelf).`
              : ""
          }</p>`
        : "") +
      howIs(
        "shelf",
        "Shelf space is the shelf area on every level of a shelf: its length × depth × levels. Used is the length items take along a level times the shelf's depth.",
      );
  // Floor storage (BA:4b): a row per floor storage; its square feet need the building's size, used doesn't.
  // On the floor – other (BA:4c) last, used only: it has no size of its own.
  if ((S.storage.length || S.other) && !S.sketch)
    h +=
      `<table class="sptbl spfloor">${head("Floor storage", ["Sq ft", "Used", "Free", "Used %"])}<tbody>${S.storage
        .map(
          f =>
            `<tr><td>${esc(`Floor ${f.code}`)}${f.name && f.name !== "Floor storage" ? `<small> · ${esc(f.name)}</small>` : ""}</td>${
              f.sqft === null
                ? `<td class="num legend">Not known</td><td class="num">${num(f.used)}</td><td class="num legend">–</td><td class="num legend">–</td>`
                : `<td class="num">${num(f.sqft)}</td><td class="num">${num(f.used)}</td><td class="num">${num(f.free)}</td><td class="num">${pc(f.usedOf)}</td>`
            }</tr>`,
        )
        .join(
          "",
        )}${S.other ? `<tr><td>${OTHER_NAME}<small> · ${plural(S.other.loads, "load", "loads")}</small></td><td class="num legend">–</td><td class="num">${num(S.other.used)}</td><td class="num legend">–</td><td class="num legend">–</td></tr>` : ""}</tbody></table>` +
      (S.storage.some(f => f.sqft !== null && f.free < 0) || !S.building
        ? `<p class="legend">${S.storage.some(f => f.sqft !== null && f.free < 0) ? "Free below 0: the loads take more than its drawn size, so it's drawn too small or overfull. " : ""}${S.building ? "" : "Its square feet show once the building's real length and width are entered."}</p>`
        : "") +
      howIs("floor", "Used is the length × width of every load in it; a load stacked on another takes none.");
  if (S.building)
    h +=
      table("Tenant space", S.tenant, "sptenant") +
      table("Not usable", S.notUsable, "spnotuse") +
      howIs(
        "building",
        S.measured
          ? "From the real sizes typed in Edit floor plan: every area and shelf counts its whole size. Not usable: every zone (outlined) on the floor plan. Racks: their real length and depth."
          : "Worked out from the floor plan drawing, so only as close as the drawing is. Where areas overlap, the space is counted once. Not usable: every zone (outlined) on the floor plan. Racks: their real length and depth; shelves: their size on the drawing.",
      );
  if (S.sketch) h += `<p class="legend spsketch">${MEASURE_WORDS}</p>`;
  $("#space").innerHTML = h;
  // Each table with the notes under it, kept together when the card lays its tables side by side (desktop).
  const sp = $("#space");
  let grp = null;
  [...sp.children].forEach(el => {
    if (el.classList.contains("spsize")) return;
    if (el.tagName === "TABLE" || !grp) {
      grp = document.createElement("div");
      grp.className = "spgrp";
      sp.insertBefore(grp, el);
    }
    grp.appendChild(el);
  });
}
// How each table is worked out (UI review R2): folded under "How is this worked out?", each kept open or closed as it
// was when the card redraws (st.spaceHow, by table).
function howIs(key, words) {
  return `<details class="howis" data-how="${key}"${st.spaceHow.has(key) ? " open" : ""}><summary>How is this worked out?</summary><p class="legend">${words}</p></details>`;
}
$("#space").addEventListener(
  "toggle",
  e => {
    const d = e.target.closest?.("[data-how]");
    if (d) d.open ? st.spaceHow.add(d.dataset.how) : st.spaceHow.delete(d.dataset.how);
  },
  true,
);
$("#space").addEventListener("click", e => {
  const b = e.target.closest("[data-sprack]");
  if (!b) return;
  const id = b.dataset.sprack;
  st.spaceOpen.has(id) ? st.spaceOpen.delete(id) : st.spaceOpen.add(id);
  renderSpace();
  $(`#space [data-sprack="${CSS.escape(id)}"]`)?.focus();
});
function itemLi(i, why) {
  const lv = onFloor(i) ? null : levelOf(i),
    p = problems(i),
    where = placeText(i);
  return `<li><button type="button" data-item="${i.id}"><b>${why ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${why ? esc(p[0] || i.note || "Flagged") : `${esc(where)} · ${esc(i.by)}, ${when(i.t)}`}</small></button></li>`;
}

/* ============ aisle view ============ */
// Search filters. Several can be on at once; an item must pass all of them.
// Filters in the same group widen the list (Bottom or Top); filters in different groups narrow it (Oversize and Bottom).
// Bottom, Middle and Top go by the levels of the bay the item is in (4A).
const lvIdx = i => levelsAt(i).findIndex(l => l.id === i.level),
  DAY = 864e5,
  today0 = () => new Date().setHours(0, 0, 0, 0);
const FILTERS = {
  attn: { name: "Needs attention", g: "Status", test: needsAttn },
  stock: { name: "Stock items", g: "Items", test: i => i.type === "stock" },
  xl: { name: "Oversize", g: "Items", test: i => !!TYPES[i.type].sized && sizeOf(i) === "XL" },
  today: { name: "Moved today", g: "Moved", test: i => i.t >= today0() },
  old: { name: "Not moved in 30 days", g: "Moved", test: i => Date.now() - i.t > 30 * DAY },
  lb: { name: "Bottom level", g: "Level", test: i => lvIdx(i) === 0 },
  lm: {
    name: "Middle level",
    g: "Level",
    test: i => {
      const k = lvIdx(i);
      return k > 0 && k < levelsAt(i).length - 1;
    },
  },
  lt: { name: "Top level", g: "Level", test: i => lvIdx(i) === levelsAt(i).length - 1 },
  space: { name: "Empty space", g: "Space", space: true },
};
const FGROUPS = ["Status", "Items", "Moved", "Level", "Space"];
const itemF = () => [...st.filters].filter(k => !FILTERS[k].space);
const filtering = () => itemF().length > 0,
  spaceOn = () => st.filters.has("space");
const matchF = i => {
  const by = {};
  itemF().forEach(k => (by[FILTERS[k].g] = by[FILTERS[k].g] || []).push(k));
  return Object.values(by).every(ks => ks.some(k => FILTERS[k].test(i)));
};
function filterWords() {
  const f = itemF();
  if (!f.length) return spaceOn() ? "Empty space" : "";
  if (f.length === 2 && f.includes("attn") && f.includes("stock")) return "Stock items that need attention";
  return f.map(k => FILTERS[k].name).join(" · ");
}
// Free runs along one level of one rack side, wide enough for a small pallet (24 in), keeping 2 in from the neighbours.
const GAPMIN = 24;
function gapsOn(f, lvId) {
  const r = RK(FC(f).rack),
    its = onFace(f, lvId).sort((a, b) => a.at - b.at),
    out = [];
  let x = 0,
    first = true;
  for (const i of its) {
    const a = first ? 0 : x + 2,
      b = Math.min(i.at - 2, r.len); // empty space stops at the rack's end: never on the past-the-end stretch (P6)
    if (a >= r.len) break;
    if (b - a >= GAPMIN) out.push([a, b]);
    x = Math.max(x, i.at + along(i));
    first = false;
  }
  const a = first ? 0 : x + 2;
  if (r.len - a >= GAPMIN) out.push([a, r.len]);
  // Only in the bays that have this level (4A).
  const own = ownBays(r).length;
  return byBay(r, out).filter(
    ([a, b]) => b - a >= GAPMIN && (!own || levelsIn(r, sectionAt(r, a)).some(l => l.id === lvId)),
  );
}
// Runs [a, b] cut where a rack's uprights stand (4A), when its bay length is set: nothing stands across one.
function byBay(r, runs) {
  if (!bayOf(r)) return runs;
  return runs.flatMap(([a, b]) => {
    const out = [];
    for (let n = sectionAt(r, a); n <= sectionAt(r, Math.max(a, b - 1)); n++) {
      const s = sectionSpan(r, n);
      out.push([Math.max(a, s.a), Math.min(b, s.b)]);
    }
    return out;
  });
}
function gaps() {
  const out = [];
  Object.values(FACES).forEach(F =>
    allLevels(RK(F.rack)).forEach(lv =>
      gapsOn(F.id, lv.id).forEach(([a, b]) => {
        const l = levelsIn(RK(F.rack), sectionAt(RK(F.rack), a)).find(x => x.id === lv.id);
        out.push({ f: F.id, lv: l, a, b, w: b - a });
      }),
    ),
  );
  return out;
}
const st = {
  filters: new Set(),
  dirty: true,
  view: "ov",
  face: null,
  sel: null,
  more: null, // the item whose More list is open in its details (UX 8)
  found: null,
  mode: "info",
  place: null,
  busy: false,
  draft: null,
  spaceOpen: new Set(), // racks opened on the Space card to show their levels
  spaceHow: new Set(), // the Space card's "How is this worked out?" opened, by table
  floor: null, // the floor storage open in the floor view (BA:5): its letter
  attnAll: false, // the Needs attention card lists every item, not the first ATTN_FIRST (QA 2)
};
const SHORT = matchMedia("(max-height: 500px)");
const scale = () => (SHORT.matches ? 0.95 : PHONE.matches ? 1.15 : 1.6);
// The past-the-end stretch of one rack side (P6): inches of floor drawn beyond the end post, 0 when nothing is past the end.
const pastOf = (rack, side) =>
  pastStretch(
    rack.len,
    ITEMS.filter(i => i.rack === rack.id && i.side === side).map(i => ({ at: i.at, run: along(i) })),
  );
// How a rack side is drawn in the aisle view. padL is where the rack starts; past is its past-the-end stretch, drawn
// after the end post (west side: on the right, the front end; east side: on the left, so the rack moves right).
// A shelf (BA:6) is drawn 2.5 times larger: its levels are low, and each level's words must fit beside it.
// A bay with its own levels (4A) has its own beam heights: at(n) gives bay n's { lv, base, lim }; base and lim are the
// rack's levels'. Every bay stands on the same floor, as high as the tallest stack of levels needs.
function geo(rack, side) {
  const s = scale() * (rack.shelf ? 2.5 : 1),
    own = ownBays(rack),
    stack = lv => lv.reduce((a, l) => a + l.clear, 0) + BEAM * (lv.length - 1);
  const topItem = Math.max(
    0,
    ...ITEMS.filter(i => i.rack === rack.id).map(i => {
      const lv = levelsAt(i);
      return i.level === lv[lv.length - 1].id ? i.h - lv[lv.length - 1].clear : 0;
    }),
  );
  const top = 34 + topItem * s,
    floorY = top + Math.max(...[rack.levels, ...own.map(n => levelsIn(rack, n))].map(stack)) * s;
  const lay = lv => {
    const base = [],
      lim = [];
    lv.forEach((l, i) => {
      base[i] = i ? lim[i - 1] - BEAM * s : floorY;
      lim[i] = base[i] - l.clear * s;
    });
    return { lv, base, lim };
  };
  const std = lay(rack.levels),
    bays = Object.fromEntries(own.map(n => [n, lay(levelsIn(rack, n))]));
  const past = side ? pastOf(rack, side) : 0;
  return {
    s,
    lv: std.lv,
    base: std.base,
    lim: std.lim,
    at: n => bays[n] || std,
    bays,
    floorY,
    H: floorY + 40,
    past,
    padL: 28 + (side === "e" ? past * s : 0),
    W: 56 + (rack.len + past) * s,
  };
}
function xOf(f, it, g) {
  const r = RK(FC(f).rack),
    d = FC(f).side !== "e" ? it.at : r.len - it.at - along(it);
  return g.padL + d * g.s;
}
// ---- drawing only what's near the screen ----
// A rack side can hold a few hundred items. Only the part within about one screen of what you see is drawn;
// more is drawn as you scroll (ensureWin). Lamps are big blurred shapes, so they follow the same rule.
const WIN = { f: null, x0: 0, x1: 0 };
let WANT = null,
  PREP = null,
  DV = 0,
  LASTCW = 0;
const scW = () => {
  const w = $("#scroller").clientWidth;
  if (w) LASTCW = w;
  return w || LASTCW || Math.max(240, innerWidth - (PHONE.matches ? 90 : 420));
};
function winAround(left) {
  const cw = scW(),
    m = Math.max(360, cw * 0.75);
  return { x0: left - m, x1: left + cw + m };
}
function lampSvg(r, g, win) {
  let s = "";
  for (let d = 120; d < r.len; d += 240) {
    const x = g.padL + d * g.s,
      rx = 150 * g.s;
    if (x + rx < win.x0 || x - rx > win.x1) continue;
    s += `<ellipse class="e-glow" cx="${x}" cy="8" rx="${rx}" ry="${g.floorY * 0.95}" fill="url(#lamp)"/><rect class="e-fix" x="${x - 16}" y="2" width="32" height="5" rx="2"/>`;
  }
  return s;
}
// An item, at the beam heights of the bay it is in (4A); null when that bay has no level with its id (removed).
function itemOne(f, it, g) {
  const L = g.at(bayAt(RK(it.rack), it.at, along(it))),
    i = L.lv.findIndex(l => l.id === it.level),
    l = L.lv[i];
  if (!l) return "";
  const p = problems(it),
    cls = [it.id === st.sel ? "sel" : "", it.id === st.found ? "found" : "", filtering() && matchF(it) ? "match" : ""]
      .filter(Boolean)
      .join(" ");
  return drawItem(it, xOf(f, it, g), L.base[i], g.s, { probs: p, limitY: it.h > l.clear ? L.lim[i] : null, cls });
}
const inWin = (win, x, w) => x + w >= win.x0 && x <= win.x1;
function gapSvg(f, g, win) {
  const F = FC(f),
    r = RK(F.rack);
  let s = "";
  if (spaceOn())
    allLevels(r).forEach(l =>
      gapsOn(f, l.id).forEach(([a, b]) => {
        const L = g.at(sectionAt(r, a)),
          i = L.lv.findIndex(v => v.id === l.id),
          d = F.side !== "e" ? a : r.len - b,
          x = g.padL + d * g.s,
          w = (b - a) * g.s,
          y = L.lim[i] + 4,
          h = L.base[i] - L.lim[i] - 4;
        if (!inWin(win, x, w)) return;
        s += `<g class="gap" pointer-events="none"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4"/>${w > 70 ? `<text x="${(x + w / 2).toFixed(1)}" y="${(L.base[i] - 10).toFixed(1)}" text-anchor="middle">${b - a} in free</text>` : ""}</g>`;
      }),
    );
  return s;
}
function itemSvg(f, g, win) {
  const r = RK(FC(f).rack);
  let s = "";
  allLevels(r).forEach(l => {
    s +=
      `<g class="lvl" data-level="${l.id}">` +
      onFace(f, l.id)
        .filter(it => it.id === st.sel || inWin(win, xOf(f, it, g), along(it) * g.s))
        .map(it => itemOne(f, it, g))
        .join("") +
      `</g>`;
  });
  return s + `<g class="gaps">${gapSvg(f, g, win)}</g>`;
}
// Draws more of the rack as you scroll near the edge of what's drawn: only the new strip is added,
// and items far behind are removed, so each step is small.
function ensureWin() {
  if (st.view !== "av" || !st.face || (drag && drag.on)) return;
  const sc = $("#scroller"),
    l = sc.scrollLeft,
    cw = sc.clientWidth,
    pad = cw * 0.5;
  if (WIN.f === st.face && l - pad >= WIN.x0 && l + cw + pad <= WIN.x1) return;
  const A = $("#winA"),
    B = $("#winB");
  if (!A || !B) return;
  const f = st.face,
    win = winAround(l),
    r = RK(FC(f).rack),
    g = geo(r, FC(f).side);
  allLevels(r).forEach(lv => {
    const grp = B.querySelector(`.lvl[data-level="${lv.id}"]`);
    if (!grp) return;
    const have = new Set();
    for (const el of [...grp.children]) {
      const b = (el.dataset.b || "").split(",").map(Number);
      if (el.dataset.id !== st.sel && !inWin(win, b[0], b[2])) el.remove();
      else have.add(el.dataset.id);
    }
    const add = onFace(f, lv.id)
      .filter(it => !have.has(it.id) && inWin(win, xOf(f, it, g), along(it) * g.s))
      .map(it => itemOne(f, it, g))
      .join("");
    if (add) grp.insertAdjacentHTML("beforeend", add);
  });
  const gp = B.querySelector(".gaps");
  if (gp && spaceOn()) gp.innerHTML = gapSvg(f, g, win);
  A.innerHTML = lampSvg(r, g, win);
  Object.assign(WIN, { f }, win);
}
// Where the view starts when you walk in: at the front (dock end), or centred on a found item.
function itemLeft(f, id) {
  const it = findAny(id);
  if (!it || !it.rack || it.rack !== FC(f).rack) return null;
  const g = geo(RK(FC(f).rack), FC(f).side);
  return xOf(f, it, g) + (along(it) * g.s) / 2 - scW() / 2;
}
// Where the aisle view opens: at the item found, or else at the first items from the front (visual 9: a side whose
// front stretch is empty opened on empty racks). The front end when the nearest item already shows from there.
function aimAt(f, found) {
  const g = geo(RK(FC(f).rack), FC(f).side),
    cw = scW(),
    max = Math.max(0, g.W - cw),
    l = found ? itemLeft(f, found) : null,
    w = FC(f).side === "w";
  if (l != null) return Math.max(0, Math.min(max, l));
  const first = ITEMS.filter(i => faceOfItem(i) === f).reduce(
    (a, i) => (!a || i.at + along(i) > a.at + along(a) ? i : a),
    null,
  );
  if (!first) return w ? max : 0;
  const x = xOf(f, first, g),
    x2 = x + along(first) * g.s,
    edge = 24;
  return Math.max(0, Math.min(max, w ? (x >= max ? max : x2 + edge - cw) : x2 <= cw ? 0 : x - edge));
}
// Pre-draw on press: the rack is drawn while your finger or mouse button is still down, so the walk-in starts at once.
const verKey = () => [DV, st.sel, st.found, st.mode, [...st.filters].join(","), scale(), svgCls()].join("|");
function prep(f) {
  if (!FC(f) || st.view !== "ov" || st.busy) return;
  const left = aimAt(f, null),
    win = winAround(left);
  $("#scroller").innerHTML = elevSvg(f, win);
  PREP = { f, ver: verKey(), win };
}
let prepT = 0,
  prepAt = null;
document.addEventListener(
  "pointerdown",
  e => {
    const t = e.target.closest && e.target.closest("[data-face]");
    if (!t || st.view !== "ov" || st.busy || e.button > 0) return;
    prepAt = { x: e.clientX, y: e.clientY };
    clearTimeout(prepT);
    prepT = setTimeout(
      () => {
        if (prepAt) prep(t.dataset.face);
      },
      e.pointerType === "mouse" ? 0 : 40,
    );
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "pointermove",
  e => {
    if (prepAt && Math.hypot(e.clientX - prepAt.x, e.clientY - prepAt.y) > 8) {
      prepAt = null;
      clearTimeout(prepT);
    }
  },
  { passive: true },
);
document.addEventListener(
  "pointercancel",
  () => {
    prepAt = null;
    clearTimeout(prepT);
  },
  { passive: true },
);
function elevSvg(f, win) {
  const F = FC(f),
    r = RK(F.rack),
    g = geo(r, F.side),
    flip = F.side === "e",
    shelf = !!r.shelf;
  let s = `<svg width="${g.W}" height="${g.H}" viewBox="0 0 ${g.W} ${g.H}" role="img" aria-label="${shelf ? `${esc(r.name)}, ${shelfReachWords(r)}` : `${esc(faceName(f))} side of ${esc(r.name)}`}"${svgCls()}>`;
  s += `<rect class="e-bg" width="${g.W}" height="${g.H}"/>`;
  s += `<g id="winA">${lampSvg(r, g, win)}</g>`;
  s += `<rect class="e-floor" x="0" y="${g.floorY}" width="${g.W}" height="${g.H - g.floorY}"/>`;
  const topY = Math.min(...[g, ...Object.values(g.bays)].map(L => L.lim[L.lim.length - 1])) - BEAM * g.s;
  // Posts: where each section starts, every 8 ft on a rack, every 72.5 in unit on a shelf (BA:6); then the end post.
  for (let k = 1; k <= secCount(r); k++) {
    const x = g.padL + sectionSpan(r, k).a * g.s;
    s += R(x - 1.5 * g.s, topY, 3 * g.s, g.floorY - topY, "", ` class="e-post"`);
  }
  s += R(g.padL + r.len * g.s - 1.5 * g.s, topY, 3 * g.s, g.floorY - topY, "", ` class="e-post"`);
  // Beams: the rack's levels' along every bay that uses them, a bay with its own levels its own (4A), named inside it.
  const own = ownBays(r),
    stretches = [
      ...baySpans(r, n => !own.includes(n)).map(sp => ({ sp, L: g })),
      ...own.map(n => ({ sp: sectionSpan(r, n), L: g.bays[n], n })),
    ];
  let ownWords = "";
  for (const { sp, L, n } of stretches) {
    const x0 = g.padL + (flip ? r.len - sp.b : sp.a) * g.s,
      w = (sp.b - sp.a) * g.s,
      top = L.lim[L.lim.length - 1];
    if (n) s += R(x0, topY, w, g.floorY - topY, "", ` class="e-ownbay" data-bay="${n}"`);
    L.lv.forEach((l, i) => {
      if (i) s += R(x0 - g.s, L.base[i], w + 2 * g.s, BEAM * g.s, "", ` class="e-beam"`);
      // Its levels' names, when the bay is wide enough for them (the column on the left names the rack's), drawn
      // after the items so none hides them.
      if (n && w >= 96)
        ownWords += `<text class="e-ownlv" pointer-events="none" x="${(x0 + w / 2).toFixed(1)}" y="${(L.base[i] - 8).toFixed(1)}" text-anchor="middle">${esc(l.name)} ≤${l.clear} in</text>`;
    });
    s += `<line class="e-limit" x1="${x0}" x2="${x0 + w}" y1="${top}" y2="${top}"/>`;
  }
  const wallX = flip ? g.padL + r.len * g.s + 8 : 0;
  if (!shelf) s += R(wallX, 0, 20, g.floorY, "", ` class="e-wallbar"`);
  // Past the end of the rack (P6): items left beyond the end once it was shortened stand on a dashed stretch of floor.
  let pastWords = "";
  if (g.past) {
    const x = flip ? 28 : g.padL + r.len * g.s + 4 * g.s,
      w = g.past * g.s - 4 * g.s,
      cx = x + w / 2;
    s += `<g class="e-past" pointer-events="none"><rect x="${x.toFixed(1)}" y="${topY}" width="${w.toFixed(1)}" height="${(g.floorY - topY).toFixed(1)}" rx="6"/></g>`;
    // Its words go on top of the items (drawn after them) so a load standing there never hides them.
    pastWords = `<text class="e-pastw" pointer-events="none" x="${cx.toFixed(1)}" y="${topY + 18}" text-anchor="middle"><tspan x="${cx.toFixed(1)}">Past the end</tspan><tspan x="${cx.toFixed(1)}" dy="15">of the ${shelf ? "shelf" : "rack"}</tspan></text>`;
  }
  if (!shelf)
    s += `<text class="e-end" x="${flip ? g.W - 34 : 34}" y="${g.floorY + 24}" text-anchor="${flip ? "end" : "start"}">Back wall</text><text class="e-end" x="${flip ? 34 : g.W - 34}" y="${g.floorY + 24}" text-anchor="${flip ? "start" : "end"}">Front · docks</text>`;
  s += `<g id="winB">${itemSvg(f, g, win)}</g>${pastWords}${ownWords}`;
  s += `<g id="ghost" pointer-events="none"></g>`;
  return s + `</svg>`;
}
function lvlColSvg(f) {
  const r = RK(FC(f).rack),
    g = geo(r),
    w = PHONE.matches ? 58 : 78;
  let s = `<svg width="${w}" height="${g.H}" viewBox="0 0 ${w} ${g.H}">`;
  r.levels.forEach((l, i) => {
    const cy = (g.base[i] + g.lim[i]) / 2;
    s += `<text class="e-lvl" x="${w / 2}" y="${cy - 6}" text-anchor="middle" font-size="${PHONE.matches ? 12 : 14}">${esc(l.name)}</text><text class="e-lvlsub" x="${w / 2}" y="${cy + 9}" text-anchor="middle">≤ ${l.clear} in</text><text class="e-lvlsub" x="${w / 2}" y="${cy + 23}" text-anchor="middle">${Math.round(fillOf(f, l.id) * 100)}% full</text>`;
    if (i) s += `<rect x="0" y="${g.base[i]}" width="${w}" height="${BEAM * g.s}" fill="var(--line)"/>`;
  });
  return s + `<rect x="0" y="${g.floorY}" width="${w}" height="${g.H - g.floorY}" fill="var(--floor)"/></svg>`;
}
function renderMini(f) {
  const F = FC(f),
    r = RK(F.rack),
    past = pastOf(r, F.side),
    all = r.len + past; // the strip is the whole picture: the rack and its past-the-end stretch (P6)
  let s = "";
  // A row per level, bottom up, of the bay each item is in (4A: a bay may have its own, as many or fewer).
  onFace(f).forEach(it => {
    const lv = levelsAt(it),
      i = lv.findIndex(l => l.id === it.level),
      rh = 24 / lv.length,
      d = F.side !== "e" ? it.at : past + r.len - it.at - along(it);
    if (i >= 0)
      s += `<rect class="${needsAttn(it) ? "m-bad" : "m-it"}${filtering() && matchF(it) ? " match" : ""}" x="${((d / all) * 1000).toFixed(1)}" y="${(3 + (lv.length - 1 - i) * rh).toFixed(1)}" width="${Math.max(2, (along(it) / all) * 1000 - 2).toFixed(1)}" height="${(rh - 2).toFixed(1)}"/>`;
  });
  const m = $("#miniSvg");
  m.setAttribute("viewBox", "0 0 1000 30");
  m.innerHTML = s;
  $("#mini").classList.toggle("filtering", filtering());
  $("#endL").textContent = r.shelf ? "" : F.side === "w" ? "Back wall" : "Front";
  $("#endR").textContent = r.shelf ? "" : F.side === "w" ? "Front" : "Back wall";
  syncWin();
}
function syncWin() {
  const sc = $("#scroller"),
    w = $("#win");
  if (!sc.scrollWidth) return;
  w.style.left = (sc.scrollLeft / sc.scrollWidth) * 100 + "%";
  w.style.width = Math.min(100, (sc.clientWidth / sc.scrollWidth) * 100) + "%";
}
function renderAisle() {
  renderAisleHead();
  $("#scroller").classList.toggle("placing", !!st.place);
  drawElev();
  renderSide();
}
// The title, Turn around and the walkway tabs: these follow the floor plan (walkways can change when it's saved).
// A shelf (BA:6) has no walkway and no other side: its name and letter, the side it's reached from and how full it is.
function renderAisleHead() {
  const f = st.face,
    F = FC(f),
    r = RK(F.rack);
  $("#av").classList.toggle("shelfv", !!r.shelf);
  $("#editRack").textContent = r.shelf ? "Edit shelf" : "Edit rack";
  $("#countAv").textContent = r.shelf ? "Count this shelf" : "Count this side";
  if (r.shelf) {
    $("#avTitle").textContent = `${r.name} · ${r.letter}`;
    shelfSub();
    $("#turn").hidden = true;
    $("#walks").innerHTML = "";
    return;
  }
  const w = walkOf(f),
    other = w.faces.find(x => x !== f);
  $("#avTitle").textContent = `${faceName(f)} · ${r.name}`;
  $("#avSub").textContent = `Walkway ${w.name}. The back wall is on your ${F.side === "w" ? "left" : "right"}.`;
  const t = $("#turn");
  t.hidden = !other;
  if (other) {
    t.textContent = `Turn around ↻ ${faceName(other)}`;
    t.setAttribute("aria-label", `Turn around to ${faceName(other)}, ${RK(FC(other).rack).name}`);
  }
  $("#walks").innerHTML = WALKS.map(
    x => `<button type="button" role="tab" data-walk="${x.id}" aria-selected="${x.id === w.id}">${x.name}</button>`,
  ).join("");
}
// Where the rack starts in the picture, last drawn (P6): an east side's rack moves right when its past-the-end stretch
// comes, so the view moves with it and what you were looking at stays put.
let LASTPAD = { f: null, padL: 0 };
function drawElev() {
  if (isShelf(st.face)) shelfSub(); // its items and how full change with what's drawn (BA:6)
  const sc = $("#scroller"),
    f = st.face,
    padL = geo(RK(FC(f).rack), FC(f).side).padL,
    keep = WANT != null ? WANT : sc.scrollLeft + (LASTPAD.f === f ? padL - LASTPAD.padL : 0),
    cw = scW();
  WANT = null;
  LASTPAD = { f, padL };
  if (
    PREP &&
    PREP.f === f &&
    PREP.ver === verKey() &&
    PREP.win.x0 <= keep &&
    keep + cw <= PREP.win.x1 &&
    sc.querySelector("#winB")
  )
    Object.assign(WIN, { f }, PREP.win);
  else {
    const win = winAround(keep);
    sc.innerHTML = elevSvg(f, win);
    Object.assign(WIN, { f }, win);
  }
  PREP = null;
  $("#lvlcol").outerHTML = lvlColSvg(st.face).replace("<svg", `<svg class="lvlcol" id="lvlcol" aria-hidden="true"`);
  sc.scrollLeft = keep;
  renderMini(st.face);
}
function scrollToStart() {
  $("#scroller").scrollLeft = aimAt(st.face, null);
  syncWin();
}
function scrollToItem(id, smooth) {
  const sc = $("#scroller"),
    l = itemLeft(st.face, id);
  if (l == null) return;
  sc.scrollTo({ left: l, behavior: smooth && !RM.matches ? "smooth" : "auto" });
  syncWin();
}
// On a phone the aisle drawing and the item's details are stacked, so an item opened from search or tapped in the
// aisle had its details below the screen, with only its name peeking out (QA item 5). This brings them up under the
// header. Side by side (a wider screen) nothing moves; nor when the details' top is already in the upper half.
function sideIntoView() {
  const s = $("#side"),
    r = s.getBoundingClientRect();
  if (st.view !== "av" || st.mode !== "item" || r.top < $(".elevcard").getBoundingClientRect().bottom) return;
  const top = Math.max(0, $(".top").getBoundingClientRect().bottom) + 8;
  if (r.top >= top - 1 && r.top <= innerHeight / 2) return;
  scrollBy({ top: r.top - top, behavior: RM.matches ? "auto" : "smooth" });
}

function renderSide() {
  const el = $("#side"),
    f = st.face,
    r = RK(FC(f).rack);
  if (!(st.mode === "item" && st.sel)) st.more = null; // More shuts once the details close
  if (st.mode === "item" && st.sel) {
    const it = ITEMS.find(i => i.id === st.sel),
      lv = levelOf(it),
      p = problems(it),
      // UX 8: Move and Add to pick list up front, the rest under More. More stays open while the details are drawn
      // again (a change from another phone), and shuts when they close or another item opens.
      more = st.more === it.id;
    el.innerHTML = `<h3>${esc(itemName(it))}</h3><p style="margin:0;color:var(--mist)">${esc(typeName(it))}</p>${holdHtml(it)}${damageBox(it)}${p.map(x => `<div class="warnbox">${esc(x)}</div>`).join("")}
  <dl class="dl"><dt>Where</dt><dd>${esc(placeText(it))}</dd><dt>Customer</dt><dd>${esc(it.customer || "Not set")}</dd><dt>Job</dt><dd>${esc(it.job || "Not set")}</dd>${fieldsDl(it)}<dt>Size</dt><dd>${it.l} × ${it.w} × ${it.h} in</dd><dt>Weight</dt><dd>${goodWeight(it.weight) ? `${it.weight.toLocaleString()} lbs` : "Not entered"}</dd><dt>Notes</dt><dd>${esc(it.note || "None")}</dd><dt>Moved by</dt><dd>${esc(it.by)}, ${when(it.t)}</dd><dt>Label</dt><dd>${esc(it.code.slice(2))}</dd></dl>
  <div class="btns"><button class="btn go" type="button" data-act="move">Move</button><button class="btn" type="button" data-act="addpick">${PL.ids.includes(it.id) ? "Remove from pick list" : "Add to pick list"}</button><button class="btn" type="button" data-act="more" aria-expanded="${more}" aria-controls="itemMore">More <span aria-hidden="true">${more ? "▴" : "▾"}</span></button><button class="btn" type="button" data-act="close">Close</button></div><div class="morelist" id="itemMore"${more ? "" : " hidden"}><button class="btn" type="button" data-act="details">Edit details</button><button class="btn" type="button" data-act="findspot">Find a spot</button><button class="btn" type="button" data-act="pickup">Pick up to scan</button><button class="btn" type="button" data-act="printone">Print label</button><button class="btn" type="button" data-act="flag">${it.flag ? "Clear attention flag" : "Flag needs attention"}</button>${supplyButton(`data-supitem="${esc(it.id)}"`)}${delItemBtn(it)}</div>${histHtml(it)}`;
    return;
  }
  if (st.mode === "details" && st.sel) {
    const it = ITEMS.find(i => i.id === st.sel),
      inp = (n, label, v, max, extra = "") =>
        `<label>${label}<input name="${n}"${n === "customer" ? ' list="dlCust"' : n === "job" ? ' list="dlJob"' : ""} autocomplete="off" maxlength="${max}" value="${esc(v ?? "")}"${extra}></label>`;
    el.innerHTML = `<h3>Edit details</h3><p style="margin:0 0 8px;color:var(--mist)">${esc(itemName(it))} · label ${esc(it.code.slice(2))}</p><form class="form" id="detForm" novalidate>${inp("customer", "Customer", it.customer, 80)}${inp("job", "Job", it.job, 80)}${fieldInputs(it)}<label>Type<select name="type">${Object.entries(
      TYPES,
    )
      .map(([k, v]) => `<option value="${k}"${k === it.type ? " selected" : ""}>${v.name}</option>`)
      .join(
        "",
      )}</select></label><div class="g3"><label>Length<input name="l" type="number" min="1" max="${MAX_SIZE}" value="${it.l}" inputmode="numeric"></label><label>Width<input name="w" type="number" min="1" max="${MAX_SIZE}" value="${it.w}" inputmode="numeric"></label><label>Height<input name="h" type="number" min="1" max="${MAX_SIZE}" value="${it.h}" inputmode="numeric"></label></div>${weightBox("weight", it.weight)}${damageInputs(it.damage)}<label>Notes<textarea name="note" maxlength="300" rows="3">${esc(it.note || "")}</textarea></label>${it.unknown ? `<p class="legend" style="margin:0">Fill in the customer and job to stop it being an unknown item.</p>` : ""}<p class="msg bad" id="detMsg" style="margin:0" aria-live="polite"></p><div class="btns"><button class="btn go" type="submit">Save details</button><button class="btn" type="button" data-act="detcancel">Cancel</button></div></form>`;
    return;
  }
  if (st.mode === "place" && st.moving) {
    const it = findAny(st.moving);
    el.innerHTML = `<h3>Moving ${esc(itemName(it))}</h3><p style="margin:0;color:var(--mist)">${esc(typeName(it))} · ${along(it)} in along the rack, ${it.h} in tall</p><p>Now: ${esc(placeText(it))}.</p>
  <p class="legend">Click a free spot on any level. To put it on another aisle, pick a walkway above or Turn around first.</p>
  <div class="btns"><button class="btn" type="button" data-act="findspot">Find a spot for it</button><button class="btn" type="button" data-act="cancel">Cancel move</button></div>`;
    return;
  }
  if (st.mode === "place") {
    const d = st.draft;
    el.innerHTML = `<h3>Add item here</h3><div class="form"><label>Customer<input id="pCust" list="dlCust" autocomplete="off" maxlength="80" value="${esc(d.customer || "")}"></label><label>Job<input id="pJob" list="dlJob" autocomplete="off" maxlength="80" value="${esc(d.job || "")}"></label>${fieldInputs(d, placeId)}<label class="chk"><input type="checkbox" id="pUnk"${d.unknown ? " checked" : ""}> Unknown item: fill in later</label><label>Type<select id="pType">${Object.entries(
      TYPES,
    )
      .map(([k, v]) => `<option value="${k}"${k === d.type ? " selected" : ""}>${v.name}</option>`)
      .join(
        "",
      )}</select></label><div class="g3"><label>Length<input id="pL" type="number" min="1" max="${MAX_SIZE}" value="${d.l}" inputmode="numeric"></label><label>Width<input id="pW" type="number" min="1" max="${MAX_SIZE}" value="${d.w}" inputmode="numeric"></label><label>Height<input id="pH" type="number" min="1" max="${MAX_SIZE}" value="${d.h}" inputmode="numeric"></label></div>${weightBox("", d.weight, "pWt")}<p class="legend" id="pSize" style="margin:0"></p><p style="margin:0">Now click a level and a spot on the rack. Press Esc to stop.</p><div class="btns"><button class="btn" type="button" data-act="cancel">Cancel</button></div></div>`;
    updDraftSize();
    return;
  }
  if (st.mode === "rack") {
    el.innerHTML = `<h3>Edit ${esc(r.name)}</h3>${r.shelf ? "" : `<p class="legend" style="margin:0 0 8px">Changes apply to both sides of the rack.</p>`}${rackFormHtml(st.rackDraft, true)}`;
    return;
  }
  const items = onFace(f),
    bad = items.filter(needsAttn);
  el.innerHTML = `<h3>${r.shelf ? `${esc(r.name)} · ${r.letter}` : `${faceName(f)} side`}</h3><p style="margin:0 0 6px;color:var(--mist)">${r.shelf ? cap1(shelfReachWords(r)) : esc(r.name)} · ${r.len.toLocaleString()} in long · ${plural(items.length, "item", "items")}</p>${r.levelsGuess ? `<p class="legend"><b class="chk-this">Check this:</b> its levels are a guess until an admin saves them (${r.shelf ? "Edit shelf" : "Edit rack"}).</p>` : ""}
 <table><thead><tr><th>Level</th><th>Fits up to</th><th>Weight limit</th><th>Full</th></tr></thead><tbody>${allLevels(r)
   .slice()
   .reverse()
   .map(
     l =>
       `<tr><td>${esc(l.name)}</td><td>${l.clear} in</td><td>${goodWeight(l.maxWeight) ? `${l.maxWeight.toLocaleString()} lbs` : "None"}</td><td>${Math.round(fillOf(f, l.id) * 100)}%</td></tr>`,
   )
   .join("")}</tbody></table>
 ${bad.length ? `<div class="warnbox">${plural(bad.length, "item needs", "items need")} attention on ${r.shelf ? "this shelf" : "this side"}.</div>` : ""}
 <p class="legend">Tap an item for details. Scroll sideways, or drag the strip above, to walk along the ${r.shelf ? "shelf" : "rack"}.</p>`;
}

/* ============ motion ============ */
let running = [];
const anim = (el, k, o) => {
  const a = el.animate(k, { fill: "both", easing: "cubic-bezier(.45,0,.2,1)", ...o });
  running.push(a);
  return a;
};
function skipAll() {
  running.forEach(a => {
    try {
      a.finish();
    } catch (e) {}
  });
}
async function play(fn) {
  // Fastest (src/motion.js): nothing moves, so what comes next shows in the very next frame.
  if (quick()) return () => {};
  st.busy = true;
  $("#skip").hidden = false;
  running = [];
  fn();
  await Promise.all(running.map(a => a.finished.catch(() => {})));
  return () => {
    running.forEach(a => a.cancel());
    running = [];
    $("#skip").hidden = true;
    st.busy = false;
  };
}
function planPoint(walk) {
  const svg = $("#planwrap svg"),
    m = svg.getScreenCTM(),
    wr = $("#planwrap").getBoundingClientRect(),
    p = svg.createSVGPoint();
  // With 3D on the plan leans back, which getScreenCTM leaves out: measure a dot at the point on the plan as drawn.
  if ($("#planwrap").classList.contains("tilt")) {
    const d = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    d.setAttribute("cx", walk.x);
    d.setAttribute("cy", walk.y);
    d.setAttribute("r", 1);
    svg.appendChild(d);
    const b = d.getBoundingClientRect();
    d.remove();
    return { x: b.left + b.width / 2 - wr.left, y: b.top + b.height / 2 - wr.top, w: wr.width, h: wr.height };
  }
  p.x = walk.x;
  p.y = walk.y;
  const q = p.matrixTransform(m);
  return { x: q.x - wr.left, y: q.y - wr.top, w: wr.width, h: wr.height };
}
function zoomFrames(walk) {
  const P = planPoint(walk),
    k = Math.max(3, Math.min(4.2, P.w / 260)),
    dx = P.w / 2 - P.x,
    dy = P.h / 2 - P.y;
  return {
    origin: `${P.x}px ${P.y}px`,
    k: [
      { transform: "translate(0px,0px) perspective(900px) rotateX(0deg) scale(1)", opacity: 1 },
      { transform: `translate(${dx}px,${dy}px) perspective(900px) rotateX(0deg) scale(${k})`, opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px,${dy}px) perspective(900px) rotateX(62deg) scale(${k * 1.15})`, opacity: 0 },
    ],
  };
}
// What fades while the plan zooms into an aisle or floor storage and back: every card but the plan, one by one (on a
// phone their columns are display: contents, which can't fade), and the plan's heading.
const ovCards = () => [...document.querySelectorAll("#ovside > *, .two, #spaceCard, .planhead")];
function stageIntoView() {
  const top = $(".top"),
    h = getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0,
    t = $("#stage").getBoundingClientRect().top;
  if (t < h || t > innerHeight * 0.6) window.scrollTo({ top: scrollY + t - h - 10, behavior: "auto" });
}

async function openFace(f, opt = {}) {
  if (st.busy) return;
  if (Editor.editing()) {
    toast("Save or cancel your floor plan changes first.");
    return;
  }
  if (!opt.found) rvAdd("f", f);
  leaveSettings();
  planHint(true);
  // From the floor view (BA:5), e.g. a search result on a rack: back to the overview at once, then walk in from there.
  if (st.view === "fv") leaveFloorView();
  const from = st.view,
    prev = st.face;
  st.face = f;
  st.mode = opt.found ? "item" : "info";
  st.sel = opt.found || null;
  st.found = opt.found || null;
  st.place = null;
  if (st.moving) {
    st.mode = "place";
    st.place = true;
    st.sel = null;
    st.found = null;
  }
  const av = $("#av"),
    ov = $("#ov");
  if (from === "ov") {
    stageIntoView();
    const walk = aimOf(f),
      lane = $(`#planwrap .lane[data-walk="${walk.id}"]`);
    if (lane) lane.classList.add("on");
    av.hidden = false;
    av.style.willChange = "transform,opacity";
    WANT = opt.left ?? aimAt(f, opt.found);
    renderAisle();
    if (opt.found) scrollToItem(opt.found);
    else if (opt.left == null) scrollToStart();
    if (opt.drawn) opt.drawn();
    const done = await play(() => {
      // Reduced motion, or from the 3D view (which fades away over it): no floor plan zoom, a fade.
      if (RM.matches || opt.fade) {
        anim(ov, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
        anim(av, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 150 });
        return;
      }
      const z = zoomFrames(walk),
        pw = $("#planwrap");
      pw.style.transformOrigin = z.origin;
      anim(pw, z.k, { duration: 900 });
      ovCards().forEach(c => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 280 }));
      // The rack fades in as the floor plan zoom ends. Only opacity moves: stretching or sliding the whole
      // aisle view missed frames on big screens, a fade keeps 60 fps.
      anim(av, [{ opacity: 0 }, { opacity: 1 }], { duration: 460, delay: 660, easing: "ease-out" });
      ["#side", ".strip"].forEach((q, i) =>
        anim(
          $(q),
          [
            { transform: "translateY(10px)", opacity: 0 },
            { transform: "translateY(0)", opacity: 1 },
          ],
          { duration: 240, delay: 1000 + i * 90, easing: "ease-out" },
        ),
      );
    });
    ov.hidden = true;
    done();
    av.style.willChange = "";
    av.style.transformOrigin = "";
    if (lane) lane.classList.remove("on");
    st.view = "av";
  } else {
    const prevW = aimOf(prev),
      turn = !isShelf(f) && prevW.id === aimOf(f).id;
    const body = $("#avbody");
    // Draw the new side first (while nothing moves), then animate only its arrival, so no frame stalls mid-motion.
    const dir = WALKS.indexOf(aimOf(f)) > WALKS.indexOf(prevW) ? 1 : -1;
    WANT = opt.left ?? aimAt(f, opt.found);
    renderAisle();
    if (opt.found) scrollToItem(opt.found);
    else if (opt.left == null) scrollToStart();
    if (opt.drawn) opt.drawn();
    const done = await play(() => {
      if (RM.matches) anim(body, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      else if (turn)
        anim(
          body,
          [
            { transform: "scaleX(.2)", opacity: 0 },
            { transform: "scaleX(1)", opacity: 1 },
          ],
          { duration: 300, easing: "cubic-bezier(.2,.7,.2,1)" },
        );
      else
        anim(
          body,
          [
            { transform: `translateX(${dir * 48}px)`, opacity: 0 },
            { transform: "translateX(0)", opacity: 1 },
          ],
          { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" },
        );
    });
    done();
  }
  if (opt.found) sideIntoView();
  if (opt.found)
    setTimeout(() => {
      if (st.found === opt.found) {
        st.found = null;
        mark("found", null);
      }
    }, 4000);
}
// A shelf view's line under its title: the side it's reached from, its items and how full (redrawn with the shelf).
function shelfSub() {
  const f = st.face,
    r = RK(FC(f).rack),
    n = onFace(f).length,
    cap = r.len * r.levels.length,
    p = cap ? onFace(f).reduce((a, i) => a + along(i), 0) / cap : 0;
  $("#avSub").textContent =
    `${cap1(shelfReachWords(r))} · ${plural(n, "item", "items")} · ${Math.round(Math.min(1, p) * 100)}% full`;
}
// A rack or shelf taken off the floor plan, by its id: which it was (a rack added on screen, SU:3a, or a shelf).
const goneWord = id => (RACK_SET[id] ? "rack" : "shelf");
// The open shelf view's shelf (or an added rack's aisle, SU:3a) was taken off the floor plan on another phone:
// straight back to the overview.
function shelfGone(id) {
  st.view = "ov";
  st.face = null;
  st.mode = "info";
  st.sel = null;
  st.place = null;
  st.moving = null;
  $("#scroller").classList.remove("placing");
  $("#av").hidden = true;
  $("#ov").hidden = false;
  renderOverview();
  toast(`That ${goneWord(id)} was taken off the floor plan.`);
}
// Where walking into a rack side aims: its walkway. Into a shelf (BA:6): the middle of the shelf.
function aimOf(f) {
  if (!isShelf(f)) return walkOf(f);
  const p = BY[FC(f).rack];
  return { id: "shelf:" + p.id, shelf: p.id, faces: [f], x: p.x + p.w / 2, y: p.y + p.h / 2 };
}
async function backToOverview() {
  if (st.busy) return;
  // From the floor view (BA:5) it zooms back out of its floor storage, the same way as out of an aisle.
  const fromFloor = st.view === "fv",
    av = fromFloor ? $("#fv") : $("#av"),
    ov = $("#ov"),
    walk = fromFloor ? floorPoint(st.floor) : aimOf(st.face);
  st.place = null;
  st.moving = null;
  $("#scroller").classList.remove("placing");
  st.mode = "info";
  if (st.dirty) renderOverview();
  ov.hidden = false;
  const done = await play(() => {
    if (RM.matches) {
      anim(av, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
      anim(ov, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 100 });
      return;
    }
    anim(av, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
    const z = zoomFrames(walk),
      pw = $("#planwrap");
    pw.style.transformOrigin = z.origin;
    anim(pw, [z.k[2], { transform: z.k[1].transform, opacity: 1, offset: 0.4 }, z.k[0]], { duration: 620, delay: 120 });
    ovCards().forEach(c => anim(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 480 }));
  });
  av.hidden = true;
  done();
  st.view = "ov";
  st.face = null;
  dropUsedSearch();
  // A change that arrived during the zoom out went to the view being left.
  if (st.dirty) renderOverview();
  const b = fromFloor
    ? $(`#planwrap .fstore[data-fv="${st.floor}"]`)
    : walk.shelf
      ? $(`#planwrap .shelfv[data-sv="${walk.shelf}"]`)
      : $(`#planwrap .face[data-face="${walk.faces[0]}"]`);
  st.floor = null;
  if (b) b.focus({ preventScroll: true });
}

/* ============ floor view: one floor storage drawn large (BA:5) ============ */
// Tapping a floor storage on the plan (or its row on the fill card) zooms into it, like walking into an aisle. Its
// loads are drawn from above as on the plan (floorLayout: rows, oldest first, to scale or shrunk to fit), larger, with
// their job on a plate when it fits; tap one for its pop-up. The list beside or under it keeps every tap 44 px.
// st.floor: the open floor storage's letter.
// Where the zoom aims: the middle of the floor storage, or of the plan if it was deleted meanwhile.
function floorPoint(code) {
  const f = floorOf(code),
    vb = viewBox(ITEMS_L);
  return f ? { x: f.x + f.w / 2, y: f.y + f.h / 2 } : { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
}
// "3 loads · 120 of 400 sq ft used", as the Space card rounds them; "size not known yet" before the building's size.
function floorFill(code) {
  const row = floorUse(counted(ITEMS_L), floorLoads()).storage.find(r => r.code === code),
    n = loadsOn(code).length,
    known = row && row.sqft !== null,
    used = row ? Math.round(row.used) : 0,
    total = known ? Math.round(row.sqft) : null;
  return {
    n,
    used,
    total,
    p: known && total > 0 ? used / total : known ? (used > 0 ? 1 : 0) : null,
    // A sketch floor plan's square feet are worked out from the drawing: "about" (BA:5a); a new copy's sketch shows
    // none (SU:3b): only how many loads.
    words: `${plural(n, "load", "loads")}${known ? ` · ${used.toLocaleString("en-US")} of ${spaceOf(ITEMS_L)?.measured ? "" : "about "}${total.toLocaleString("en-US")} sq ft used` : spaceNow().sketch ? "" : " · size not known yet"}`,
  };
}
async function openFloorView(code) {
  if (st.busy) return;
  if (Editor.editing()) {
    toast("Save or cancel your floor plan changes first.");
    return;
  }
  if (!floorOf(code)) return;
  leaveSettings();
  st.floor = code;
  const fv = $("#fv"),
    ov = $("#ov");
  stageIntoView();
  fv.hidden = false;
  fv.style.willChange = "opacity";
  renderFloorView();
  const done = await play(() => {
    if (RM.matches) {
      anim(ov, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
      anim(fv, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 150 });
      return;
    }
    const z = zoomFrames(floorPoint(code)),
      pw = $("#planwrap");
    pw.style.transformOrigin = z.origin;
    anim(pw, z.k, { duration: 900 });
    ovCards().forEach(c => anim(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 280 }));
    // As walking into an aisle: only opacity moves for the whole view, so 60 fps holds.
    anim(fv, [{ opacity: 0 }, { opacity: 1 }], { duration: 460, delay: 660, easing: "ease-out" });
    ["#fvbody .fvcard", "#fvSide"].forEach((q, i) =>
      anim(
        $(q),
        [
          { transform: "translateY(10px)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 240, delay: 1000 + i * 90, easing: "ease-out" },
      ),
    );
  });
  ov.hidden = true;
  done();
  fv.style.willChange = "";
  st.view = "fv";
  // Drawn again now it's settled: a change from another phone or a resize during the zoom went to the overview.
  renderFloorView();
  $("#fvBack").focus({ preventScroll: true });
}
function renderFloorView() {
  const f = floorOf(st.floor);
  if (!f) {
    // Deleted from the floor plan by an admin while it was open.
    $("#fvTitle").textContent = `Floor ${st.floor}`;
    $("#fvSub").textContent = "Not on the floor plan any more.";
    $("#fvPlan").innerHTML = "";
    $("#fvNote").textContent = "An admin deleted it from the floor plan. Go back to the overview.";
    $("#fvList").innerHTML = "";
    $("#countFv").disabled = true;
    return;
  }
  $("#countFv").disabled = false;
  const fill = floorFill(f.code),
    L = floorLayout(
      f,
      floorLoadsAt().filter(l => l.floor === f.code),
      feetPerUnit(ITEMS_L),
    );
  $("#fvTitle").textContent = floorTitle(f);
  $("#fvSub").textContent = fill.words;
  // As large as fits: the card's width, and not taller than most of the screen.
  const box = $("#fvPlan"),
    cw = Math.max(200, box.clientWidth || 600),
    maxH = Math.max(220, Math.min(PHONE.matches ? innerHeight * 0.5 : 620, innerHeight - 220)),
    k = Math.min(cw / f.w, maxH / f.h),
    W = f.w * k,
    H = f.h * k;
  box.innerHTML = `<svg viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" width="${W.toFixed(2)}" height="${H.toFixed(2)}" role="img" aria-label="${esc(floorTitle(f))} seen from above, ${plural(fill.n, "load", "loads")}"${svgCls()}>${DEFS}<rect class="p-store" x="0" y="0" width="${W.toFixed(2)}" height="${H.toFixed(2)}" rx="3"/>${loadsTop(L.spots, true, k)}</svg>`;
  $("#fvNote").textContent = !L.spots.length
    ? "Nothing on it yet. Scan an item, then this floor storage's label, or choose Put on the floor."
    : `${L.toScale ? "Drawn to scale" : "Shrunk to fit"}, oldest first: the map knows which floor storage a load is in, not where in it. Tap a load to open it.`;
  // The list, in the same order as drawn. The load whose row had the cursor keeps it through the redraw.
  const order = L.spots.map(p => findAny(p.id)).filter(Boolean),
    had = document.activeElement?.closest?.("#fvList [data-fload]")?.dataset.fload;
  $("#fvList").innerHTML = order.length
    ? order
        .map(
          i =>
            `<li><button type="button" data-fload="${esc(i.id)}"><b>${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${i.l} × ${i.w} in${i.stacked ? " · stacked" : ""}${needsAttn(i) ? ` · ${esc(problems(i)[0] || i.note || "Flagged")}` : ""}</small></button></li>`,
        )
        .join("")
    : `<li class="legend">No loads here.</li>`;
  if (had) $(`#fvList [data-fload="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}
function leaveFloorView() {
  $("#fv").hidden = true;
  $("#ov").hidden = false;
  st.view = "ov";
  st.floor = null;
  dropUsedSearch();
  if (st.dirty) renderOverview();
}
let fvResize = 0;
addEventListener("resize", () => {
  clearTimeout(fvResize);
  fvResize = setTimeout(() => st.view === "fv" && !st.busy && renderFloorView(), 120);
});
$("#spotFv").addEventListener("click", () => openSpot(SC.carry[0] || null));
$("#countFv").addEventListener("click", openCount);

/* ============ placing and editing ============ */
function updDraftSize() {
  const d = st.draft,
    o = $("#pSize");
  if (!o) return;
  const t = TYPES[d.type];
  o.textContent = `${typeName(d)}, ${along(d, st.face && RK(FC(st.face)?.rack))} in along the rack.`;
}
function svgPt(e) {
  const svg = $("#scroller svg"),
    p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
function placeAt(e) {
  const f = st.face,
    F = FC(f),
    r = RK(F.rack),
    g = geo(r, F.side),
    p = svgPt(e),
    d = st.draft,
    wd = along(d, r);
  // Pointing at the past-the-end stretch (P6): nothing goes there, so it is like pointing off the rack.
  const raw = (p.x - g.padL) / g.s;
  if (g.past && (F.side !== "e" ? raw > r.len : raw < 0)) return null;
  let dIn = raw - wd / 2;
  dIn = Math.round(Math.max(0, Math.min(r.len - wd, dIn)));
  let at = F.side !== "e" ? dIn : r.len - dIn - wd;
  // A rack's bays (4A): kept inside the bay its middle is in, never across an upright.
  const bay = bayOf(r) && sectionSpan(r, sectionAt(r, at + wd / 2)),
    long = bay && wd > bay.b - bay.a;
  if (bay && !long) {
    at = Math.max(bay.a, Math.min(bay.b - wd, at));
    dIn = F.side !== "e" ? at : r.len - at - wd;
  }
  // The level pointed at, among the levels of that bay (4A).
  const L = g.at(bayAt(r, at, wd)),
    li = L.lv.findIndex((l, i) => p.y <= L.base[i] && p.y >= L.lim[i] - (i === L.lv.length - 1 ? 40 : BEAM * g.s));
  if (li < 0) return null;
  const lv = L.lv[li];
  const hit = onFace(f, lv.id).find(i => i.id !== st.moving && at < i.at + along(i) && i.at < at + wd);
  const bad = long ? `Longer than bay ${sectionAt(r, at + wd / 2)} (${bay.b - bay.a} in).` : misfitWords(d, lv, r);
  return { lv, li, at, dIn, hit, bad, long, g, L };
}
// A finger has no hover to leave by: the outline a tap draws (where it would go, or why it can't) fades after a
// moment, or it stays on the rack looking like a load that isn't there. A drag keeps its own until it's let go.
let ghostT = 0;
function showGhost(e) {
  const q = placeAt(e),
    gh = $("#ghost"),
    m = $("#msg");
  clearTimeout(ghostT);
  if (!gh) return q;
  if (e.pointerType && e.pointerType !== "mouse" && !(drag && drag.on))
    ghostT = setTimeout(() => {
      if (!(drag && drag.on) && $("#ghost")) $("#ghost").innerHTML = "";
    }, 1500);
  if (!q) {
    gh.innerHTML = "";
    m.className = "msg";
    m.textContent = "Point at a level on the rack.";
    return q;
  }
  const it = { ...st.draft, rack: FC(st.face).rack, id: "ghost", job: "New" };
  gh.innerHTML = `<g opacity=".75">${drawItem(it, q.g.padL + q.dIn * q.g.s, q.L.base[q.li], q.g.s, { bare: 1, label: false, probs: q.hit || q.bad ? ["x"] : [] })}</g>`;
  m.className = "msg " + (q.hit || q.bad ? "bad" : "ok");
  m.textContent = q.hit
    ? `Overlaps ${itemName(q.hit)} on ${lvWords(q.lv, true)}. Pick another spot.`
    : q.bad
      ? `${q.bad} ${q.long || misfit(st.draft, q.lv, RK(FC(st.face).rack).depth) === "deep" ? "Pick another rack or shelf." : "Pick another level."}`
      : `${isShelf(st.face) ? q.lv.name : `${cap1(lvWords(q.lv))}, ${whereWords({ ...st.draft, rack: FC(st.face).rack, at: q.at })}`}. ${st.moving ? (drag && drag.on ? "Let go to move it here." : "Click to move it here.") : "Click to place."}`;
  return q;
}
function placeClick(e) {
  const q = showGhost(e);
  if (!q || q.hit || q.bad) return;
  const F = FC(st.face);
  if (st.moving) {
    const id = st.moving;
    endMove();
    moveTo(id, { rack: F.rack, side: F.side, level: q.lv.id, at: q.at });
    return;
  }
  if (Number.isNaN(st.draft.weight)) {
    const m = $("#msg");
    m.className = "msg bad";
    m.textContent = WEIGHT_ERR;
    $("#pWt").focus();
    return;
  }
  // The draft's fields only for the boxes shown now (one typed in before it was turned off isn't saved).
  const on = fieldBoxes(COMPANY.fields).map(b => b.key),
    v = itemFields(
      Object.fromEntries(Object.entries(st.draft).filter(([k]) => !FIELD_KEYS.includes(k) || on.includes(k))),
      { unknown: !!st.draft.unknown },
    );
  if (v.err) {
    const m = $("#msg");
    m.className = "msg bad";
    m.textContent = v.err.replace(/\.$/, ", then click the spot.");
    const j = $({ customer: "#pCust", job: "#pJob" }[v.miss[0]]);
    if (j) j.focus();
    return;
  }
  const it = {
    type: st.draft.type,
    l: st.draft.l,
    w: st.draft.w,
    h: st.draft.h,
    ...(goodWeight(st.draft.weight) ? { weight: st.draft.weight } : {}),
    id: Sync.newId(),
    ...v.f,
    rack: F.rack,
    side: F.side,
    level: q.lv.id,
    at: q.at,
    flag: false,
    by: ME(),
    t: Date.now(),
    note: "",
    addedAt: Date.now(),
    addedBy: Sync.email(),
  };
  st.draft.job = "";
  st.draft.po = "";
  st.draft.itemNo = "";
  for (const k of SLOTS) delete st.draft[k];
  st.draft.customer = "";
  st.draft.unknown = false;
  it.code = nextItemCode();
  ITEMS.push(it);
  st.dirty = true;
  persist();
  st.place = null;
  st.mode = "item";
  st.sel = it.id;
  $("#scroller").classList.remove("placing");
  drawElev();
  renderSide();
  toast(`Placed ${itemName(it)} on ${lvWords(q.lv, true)}.`);
}
// The rack length and levels form (admins): in the aisle view (Edit rack) and in the floor-plan editor's side panel
// when a rack is selected there. The form being filled in is st.rackDraft; Save rack saves it straight away.
// A shelf (BA:6) has the same form, as Edit shelf: its length, depth, the side it's reached from and its levels (lower
// ones allowed), marked "check this" while they're still the guess; Save shelf saves it.
const SHELF_LEN_MIN = 24,
  SHELF_CLEAR_MIN = 6;
// Small pictures in the form (TU:2): where one side's depth is measured, seen from above, and what a level's "fits up to"
// is, seen from the front. Words beside each, so the picture is never the only way to tell.
const DEPTH_PIC = `<span class="rfpic"><svg viewBox="0 0 120 64" aria-hidden="true" focusable="false"><text x="56" y="9">seen from above</text><rect x="6" y="14" width="100" height="44" rx="2"/><line class="dash" x1="6" y1="36" x2="106" y2="36"/><text x="56" y="29">one side</text><text x="56" y="51">other side</text><path class="mark" d="M112 14v22M109 14h6M109 36h6"/></svg><span>Front of the beam to the back of one side. A typical pallet rack side is 42 to 48 in.</span></span>`,
  LEVELS_PIC = `<span class="rfpic"><svg viewBox="0 0 120 64" aria-hidden="true" focusable="false"><path d="M8 4v58M100 4v58"/><path class="beam" d="M8 58h92M8 34h92M8 10h92"/><text x="54" y="50">Level 1</text><text x="54" y="26">Level 2</text><path class="mark" d="M110 34v24M107 34h6M107 58h6"/></svg><span>Bottom level first. "Fits up to" is the tallest item that fits between a level and the beam above it.</span></span>`;
const rackFormHtml = (D, cancel) => {
  const lv = draftList(D),
    sh = D.shelf,
    side = v => shelfSideWords(v, BY[D.id]);
  return `<form class="form rackform" data-rack="${esc(D.id)}" novalidate><label>${sh ? "Shelf length" : "Rack length"} (in)<input name="len" type="number" min="${sh ? SHELF_LEN_MIN : RACK_LEN_MIN}" max="${RACK_LEN_MAX}" value="${D.len}" inputmode="numeric" data-infeet><small class="infeet">${inFeet(D.len)}</small></label>${sh ? "" : `<label>Bay length (in)<input name="bay" type="number" min="${BAY_MIN}" max="${BAY_MAX}" value="${D.bay ?? ""}" inputmode="numeric" placeholder="Not set (8 ft sections)" data-infeet><small class="infeet">${inFeet(D.bay)}</small><small class="bayw">${bayLine(D.len, D.bay)}</small></label>`}<label>${sh ? "Depth" : "Depth of one side"} (in)<input name="depth" type="number" min="${MIN_DEPTH}" max="${MAX_DEPTH}" value="${D.depth ?? ""}" inputmode="numeric" placeholder="Not entered" data-infeet><small class="infeet">${inFeet(D.depth)}</small>${sh ? "" : DEPTH_PIC}</label>${sh ? `<label>Reached from<select name="reach">${["f", "b"].map(v => `<option value="${v}"${D.reach === v ? " selected" : ""}>${cap1(side(v))}</option>`).join("")}</select></label>` : ""}
  ${sh ? "" : levelsForHtml(D)}<div class="lvbox" style="display:grid;gap:6px">${lv && D.pick === "all" ? LEVELS_PIC : ""}${
    lv
      ? `<span class="legend" style="margin:0">${D.guess ? `<b class="chk-this">Check this:</b> these levels are a guess until they're saved. ` : ""}${D.pick === "all" ? "Levels, bottom first: name, the tallest item it fits (in) and the heaviest load it takes (lbs; empty for no limit)" : `Bay ${D.pick}'s levels, bottom first`}</span>`
      : `<span class="legend" style="margin:0">Bay ${D.pick} uses every bay's levels.</span>`
  }${(lv || []).map((l, i) => `<div class="lvrow"><label><span class="sr">Level ${i + 1} name</span><input name="n${i}" value="${esc(l.name)}" maxlength="20"></label><label><span class="sr">Fits up to (in)</span><input name="c${i}" type="number" min="${sh ? SHELF_CLEAR_MIN : 12}" max="200" value="${l.clear}" inputmode="numeric"></label><label><span class="sr">Weight limit (lbs)</span><input name="m${i}" type="number" min="1" max="${MAX_LBS}" step="1" value="${l.maxWeight ?? ""}" inputmode="numeric" placeholder="No limit"></label><button type="button" data-rk="rmlvl" data-i="${i}" aria-label="Remove ${esc(lvWords(l))}"${lv.length < 2 ? " disabled" : ""}>✕</button></div>`).join("")}</div>
  <div class="btns">${lv ? `<button class="btn" type="button" data-rk="addlvl"${lv.length >= 6 ? " disabled" : ""}>Add a level on top</button>` : `<button class="btn" type="button" data-rk="ownlv">Give Bay ${D.pick} its own levels</button>`}${lv && D.pick !== "all" ? `<button class="btn" type="button" data-rk="stdlv">Use every bay's levels</button>` : ""}</div>${
    D.pick === "all" && Object.keys(D.bays || {}).length
      ? `<div class="ownbays"><span class="legend" style="margin:0">Bays with their own levels</span><div class="btns">${Object.keys(
          D.bays,
        )
          .map(n => `<button class="btn" type="button" data-rk="pickbay" data-n="${n}">Bay ${n}</button>`)
          .join("")}</div></div>`
      : ""
  }<p class="msg bad rackmsg" style="margin:0">${D.warn || ""}</p><div class="btns"><button class="btn go" type="submit">${sh ? "Save shelf" : "Save rack"}</button>${cancel ? `<button class="btn" type="button" data-act="cancel">Cancel</button>` : ""}</div></form>`;
};
// Levels per bay (4A): which levels the form shows, "Every bay" (the rack's) or one bay. Only once a bay length is saved.
// D.bays: the bays with their own levels in this form; D.pick: "all" or a bay number.
const draftList = D => (D.pick === "all" ? D.levels : D.bays[D.pick] || null);
function levelsForHtml(D) {
  if (!D.bay0) return "";
  const n = sectionCount({ len: RK(D.id).len, bay: D.bay0 });
  return `<label>Levels for<select name="lvfor"><option value="all">Every bay</option>${Array.from(
    { length: n },
    (_, k) => k + 1,
  )
    .map(
      k =>
        `<option value="${k}"${D.pick === k ? " selected" : ""}>Bay ${k}${D.bays[k] ? " (its own levels)" : ""}</option>`,
    )
    .join("")}</select></label>`;
}
// A bay's levels as saved, to tell whether this form changed them (standard 7).
const bayKey = l =>
  JSON.stringify(
    (l || []).map(({ id, name, clear, maxWeight }) => ({ id, name, clear, maxWeight: maxWeight ?? undefined })),
  );
// Under the bay length box (4A): what it makes of the rack's length, as typed.
const bayLine = (len, bay) => (goodBay(bay) && len >= bay ? bayWords(len, bay) : "");
// An open Edit shelf form whose shelf was turned around on another phone (standard 27): unless its side was changed
// here, the form shows the side it's reached from now. What was typed in the other boxes stays.
function rackFormFollows() {
  const D = st.rackDraft;
  if (!D || !D.shelf || !RK(D.id) || RK(D.id).reach === D.reach0) return;
  const now = RK(D.id).reach;
  document.querySelectorAll(".rackform").forEach(f => {
    if (f.dataset.rack === D.id && f.reach && f.reach.value === D.reach0) f.reach.value = now;
  });
  if (D.reach === D.reach0) D.reach = now;
  D.reach0 = now;
}
// depth0 and each level's w0: the depth and weight limit when the form opened. Save sends them only if they were changed
// here, so a depth or weight limit another admin saved meanwhile isn't wiped by a form that was open before it arrived.
const rackDraftOf = id => ({
  id,
  len: RK(id).len,
  depth: RK(id).depth ?? null,
  depth0: RK(id).depth ?? null,
  bay: bayOf(RK(id)),
  bay0: bayOf(RK(id)),
  levels: RK(id).levels.map(l => ({ ...l, w0: l.maxWeight ?? null })),
  pick: "all",
  bays: Object.fromEntries(ownBays(RK(id)).map(n => [n, RK(id).bayLevels[n].map(l => ({ ...l }))])),
  bays0: Object.fromEntries(ownBays(RK(id)).map(n => [n, bayKey(RK(id).bayLevels[n])])),
  ...(RK(id).shelf ? { shelf: true, reach: RK(id).reach, reach0: RK(id).reach, guess: RK(id).levelsGuess } : {}),
  ...(RK(id).added && RK(id).levelsGuess ? { guess: true } : {}), // a rack added on screen (SU:3a)
});
const LIMIT_ERR = `Weight limits must be whole pounds from 1 to ${MAX_LBS.toLocaleString()}, or left empty.`;
// Draws the form again (a level added or removed) and returns it.
function redrawRackForm(form) {
  if (form.closest("#side")) {
    renderSide();
    return $("#side .rackform");
  }
  const host = form.parentElement;
  host.innerHTML = rackFormHtml(st.rackDraft, false);
  return host.querySelector(".rackform");
}
function rackAct(form, b) {
  const D = syncDraft(form);
  // Redrawing would clear text the number box can't read, so say what's wrong first.
  if (Number.isNaN(D.depth))
    return (form.querySelector(".rackmsg").textContent =
      `Rack depth must be whole inches between ${MIN_DEPTH} and ${MAX_DEPTH}, or left empty.`);
  if ((draftList(D) || []).some(l => Number.isNaN(l.maxWeight)))
    return (form.querySelector(".rackmsg").textContent = LIMIT_ERR);
  // Levels per bay (4A): a bay from the list of bays with their own; a bay given its own levels starts from the rack's
  // (same ids, so its items stay on them); Use every bay's levels only when no item is on a level the rack doesn't have.
  if (b.dataset.rk === "pickbay") {
    D.pick = +b.dataset.n;
    redrawRackForm(form)?.querySelector(`[name="lvfor"]`)?.focus();
    return;
  }
  if (b.dataset.rk === "ownlv") {
    D.bays[D.pick] = D.levels.map(({ w0, ...l }) => ({ ...l }));
    redrawRackForm(form)?.querySelector(`[name="n0"]`)?.focus();
    return;
  }
  if (b.dataset.rk === "stdlv") {
    const n = D.pick,
      off = ITEMS.filter(
        i => i.rack === D.id && bayAt(RK(D.id), i.at, along(i)) === n && !D.levels.some(l => l.id === i.level),
      );
    if (off.length) {
      const lvs = [...new Set(off.map(i => D.bays[n].find(l => l.id === i.level)).filter(Boolean))];
      form.querySelector(".rackmsg").textContent =
        `Move the ${plural(off.length, "item", "items")} off Bay ${n}'s ${listWords(lvs.map(l => lvWords(l)))} first: every bay's levels don't have ${lvs.length > 1 ? "them" : "it"}.`;
      return;
    }
    delete D.bays[n];
    redrawRackForm(form)?.querySelector(`[data-rk="ownlv"]`)?.focus();
    return;
  }
  // The shortening warning (P6): Shorten anyway saves this length; Keep the old length puts the saved one back.
  if (b.dataset.rk === "shorten") {
    D.okLen = D.warnLen; // only the length the warning was about: a length typed since is checked again

    saveRack(form);
    return;
  }
  // The bay warning (4A): Save anyway saves this bay length; Keep the old bay length puts the saved one back.
  if (b.dataset.rk === "bayok") {
    D.okBay = D.warnBay; // only the bay length the warning was about
    saveRack(form);
    return;
  }
  if (b.dataset.rk === "keepbay") {
    D.bay = D.bay0;
    D.warn = "";
    D.okBay = D.warnBay = undefined;
    form.bay.value = D.bay ?? "";
    form.querySelector(".bayw").textContent = bayLine(D.len, D.bay);
    form.querySelector(".rackmsg").textContent = "";
    form.bay.focus();
    return;
  }
  if (b.dataset.rk === "keeplen") {
    D.len = RK(D.id).len;
    D.warn = "";
    D.okLen = D.warnLen = null;
    form.len.value = D.len;
    form.querySelector(".rackmsg").textContent = "";
    form.len.focus();
    return;
  }
  const list = draftList(D);
  if (b.dataset.rk === "addlvl") {
    list.push({ id: "l" + Date.now(), name: "Level " + (list.length + 1), clear: 60, w0: null });
    redrawRackForm(form)
      ?.querySelector(`[name="n${list.length - 1}"]`)
      ?.focus();
  }
  if (b.dataset.rk === "rmlvl") {
    // Only the items in the bays these levels are for (4A).
    const i = +b.dataset.i,
      lv = list[i],
      inBay = x => {
        const k = bayAt(RK(D.id), x.at, along(x));
        return D.pick === "all" ? !D.bays[k] : k === D.pick;
      },
      n = ITEMS.filter(x => x.rack === D.id && x.level === lv.id && inBay(x)).length;
    if (n) {
      form.querySelector(".rackmsg").textContent =
        `Move the ${plural(n, "item", "items")} off ${lv.name ? lvWords(lv, true) : "this level"}${D.pick === "all" ? "" : ` of Bay ${D.pick}`} first.`;
      return;
    }
    list.splice(i, 1);
    redrawRackForm(form)?.querySelector(`[name="len"]`)?.focus();
  }
}
function syncDraft(form) {
  const D = st.rackDraft;
  D.len = Math.round(+form.len.value);
  if (form.reach) D.reach = form.reach.value;
  // Bay length (4A): empty is not set; text the box can't read is NaN, so Save says what's wrong.
  if (form.bay) D.bay = form.bay.validity.badInput ? NaN : form.bay.value.trim() === "" ? null : +form.bay.value;
  // Empty: not entered. Text the number box can't read (like "1e") is kept as NaN, so Save says what's wrong.
  const dp = form.depth;
  D.depth = dp.validity.badInput ? NaN : dp.value.trim() === "" ? null : +dp.value;
  (draftList(D) || []).forEach((l, i) => {
    l.name = form["n" + i].value.trim();
    l.clear = Math.round(+form["c" + i].value);
    l.maxWeight = weightIn(form["m" + i]);
  });
  return D;
}
function saveRack(form) {
  const D = syncDraft(form),
    r = RK(D.id),
    msg = form.querySelector(".rackmsg"),
    len = D.len,
    lv = D.levels,
    // Every list of levels in the form, each with where it is for (4A: the rack's, then each bay's own).
    lists = [{ lv, at: "" }, ...Object.entries(D.bays || {}).map(([n, l]) => ({ lv: l, at: ` (Bay ${n})` }))];
  const sh = !!r.shelf,
    word = sh ? "Shelf" : "Rack",
    lenMin = sh ? SHELF_LEN_MIN : RACK_LEN_MIN,
    clearMin = sh ? SHELF_CLEAR_MIN : 12;
  if (!(len >= lenMin && len <= RACK_LEN_MAX))
    return (msg.textContent = `${word} length must be between ${lenMin} and ${RACK_LEN_MAX.toLocaleString("en-US")} in.`);
  if (D.depth !== null && !goodDepth(D.depth))
    return (msg.textContent = `${word} depth must be whole inches between ${MIN_DEPTH} and ${MAX_DEPTH}, or left empty.`);
  if (!sh && D.bay !== null && !goodBay(D.bay))
    return (msg.textContent = `Bay length must be whole inches between ${BAY_MIN} and ${BAY_MAX}, or left empty.`);
  for (const L of lists) {
    if (L.lv.some(l => !l.name)) return (msg.textContent = `Every level needs a name${L.at}.`);
    if (L.lv.some(l => !(l.clear >= clearMin && l.clear <= 200)))
      return (msg.textContent = `Level heights must be between ${clearMin} and 200 in${L.at}.`);
  }
  // A shelf's items are stored on the side it's reached from, so that can't change under them (BA:6): refused only
  // when changed in this form (another phone may have turned it while the form was open, standard 27).
  if (sh && D.reach !== D.reach0 && D.reach !== r.reach) {
    const n = ITEMS.filter(i => i.rack === r.id).length;
    if (n) return (msg.textContent = `Move the ${plural(n, "item", "items")} off ${r.name} first.`);
  }
  if (lists.some(L => L.lv.some(l => Number.isNaN(l.maxWeight)))) return (msg.textContent = LIMIT_ERR);
  // A bay's own levels go by its number (4A), so the bay length stays while any bay has them.
  if (!sh && !Object.is(D.bay, D.bay0) && Object.keys(D.bays).length) {
    const ns = Object.keys(D.bays).map(n => `Bay ${n}`);
    return (msg.textContent = `${listWords(ns)} ${ns.length > 1 ? "have their" : "has its"} own levels. Set ${ns.length > 1 ? "them" : "it"} back to every bay's levels before changing the bay length.`);
  }
  // Shortening under items (P6): said once, with the items, before it saves. Items already past the old end aren't news.
  const cut = ITEMS.filter(i => i.rack === D.id && i.at + along(i) > len && i.at + along(i) <= r.len);
  if (cut.length && D.okLen !== len) {
    const named = cut
      .slice(0, 5)
      .map(i => `${esc(itemName(i))} (${esc(lvWords(levelOf(i)))}, ${faceName(faceOfItem(i))})`);
    if (cut.length > 5) named.push(plural(cut.length - 5, "more", "more"));
    D.warn = `${cut.length === 1 ? "1 item would" : `${cut.length} items would`} run past the new end: ${listWords(named)}. Move them first, or shorten anyway. <span class="btns" style="margin-top:8px"><button class="btn" type="button" data-rk="shorten">Shorten anyway</button><button class="btn" type="button" data-rk="keeplen">Keep the old length</button></span>`;
    D.warnLen = len;
    D.okLen = null; // an earlier Shorten anyway never carries over to a new warning
    msg.innerHTML = D.warn;
    $(`[data-rk="shorten"]`, form)?.focus();
    return;
  }
  // A new bay length that puts uprights through items (4A): said once, with the items, before it saves.
  const newBay = !sh && !Object.is(D.bay, D.bay0),
    after = { ...r, len, bay: D.bay ?? undefined },
    across = newBay
      ? ITEMS.filter(
          i => i.rack === D.id && crossesUpright(after, i.at, along(i)) && !crossesUpright(r, i.at, along(i)),
        )
      : [];
  if (across.length && !Object.is(D.okBay, D.bay)) {
    const named = across
      .slice(0, 5)
      .map(i => `${esc(itemName(i))} (${esc(lvWords(levelOf(i)))}, ${faceName(faceOfItem(i))})`);
    if (across.length > 5) named.push(plural(across.length - 5, "more", "more"));
    D.warn = `${across.length === 1 ? "1 item would" : `${across.length} items would`} cross an upright: ${listWords(named)}. Save anyway and move them into one bay, or keep the old bay length. <span class="btns" style="margin-top:8px"><button class="btn" type="button" data-rk="bayok">Save anyway</button><button class="btn" type="button" data-rk="keepbay">Keep the old bay length</button></span>`;
    D.warnBay = D.bay;
    D.okBay = undefined; // an earlier Save anyway never carries over to a new warning
    msg.innerHTML = D.warn;
    $(`[data-rk="bayok"]`, form)?.focus();
    return;
  }
  D.warn = "";
  r.len = len;
  if (!Object.is(D.depth, D.depth0)) r.depth = D.depth;
  if (!sh && !Object.is(D.bay, D.bay0)) {
    if (D.bay === null) delete r.bay;
    else r.bay = D.bay;
  }
  r.levels = lv.map(({ w0, ...l }) => {
    const mw = Object.is(l.maxWeight, w0) ? (r.levels.find(c => c.id === l.id)?.maxWeight ?? null) : l.maxWeight;
    if (mw === null) delete l.maxWeight;
    else l.maxWeight = mw;
    return l;
  });
  // Levels per bay (4A): only the bays changed in this form, so another admin's bay saved meanwhile stays (standard 7).
  // A bay past a shortened rack's end loses its own levels.
  if (!sh) {
    const now = { ...(r.bayLevels || {}) };
    for (const n of new Set([...Object.keys(D.bays), ...Object.keys(D.bays0)]))
      if (bayKey(D.bays[n]) !== (D.bays0[n] ?? bayKey())) {
        if (D.bays[n]) now[n] = D.bays[n].map(({ w0, ...l }) => (l.maxWeight == null ? (delete l.maxWeight, l) : l));
        else delete now[n];
      }
    for (const n of Object.keys(now)) if (+n > sectionCount(r)) delete now[n];
    if (Object.keys(now).length) r.bayLevels = now;
    else delete r.bayLevels;
  }
  // A shelf: its levels are no longer a guess, and its setup is kept for when shelves are built again (BA:6).
  if (sh) {
    if (D.reach !== D.reach0) r.reach = D.reach;
    r.levelsGuess = false;
    SHELF_SET[r.id] = { kind: "shelf", letter: r.letter, reach: r.reach, len: r.len, depth: r.depth, levels: r.levels };
  }
  // A rack added on screen (SU:3a): the same, so it is built again from what was saved here.
  if (r.added) {
    r.levelsGuess = false;
    RACK_SET[r.id] = {
      kind: "rack",
      sides: { ...r.sides },
      len: r.len,
      depth: r.depth,
      ...(r.bay ? { bay: r.bay } : {}),
      ...(r.bayLevels ? { bayLevels: r.bayLevels } : {}),
      levels: r.levels,
      ...(r.printed ? { printed: true } : {}),
    };
  }
  st.dirty = true;
  persist();
  racksResized(); // a measured floor plan draws it at its new length and depth
  if (sh && st.face && !FC(st.face)) st.face = r.id + r.reach; // reached from the other side now: its view follows
  if (form.closest("#side")) {
    st.mode = "info";
    drawElev();
    renderSide();
  } else {
    // In the floor-plan editor: the form stays, filled in from what was just saved; the plan shows the new length.
    // The overview (the plan's rack, the fill gauges, the tiles) shows the new size.
    const host = form.parentElement;
    st.rackDraft = rackDraftOf(r.id);
    host.innerHTML = rackFormHtml(st.rackDraft, false);
    host.querySelector('[name="len"]').focus({ preventScroll: true });
    renderOverview();
    chainSaved(r.id); // Show me rack by rack (TU:2): on to the next rack or shelf still to do
  }
  const bad = ITEMS.filter(i => i.rack === r.id && problems(i).length).length,
    reprint = newBay
      ? ` Print new labels for ${listWords(["w", "e"].filter(sd => FC(r.id + sd)).map(sd => faceName(r.id + sd)))}.`
      : "";
  toast(
    (bad
      ? `Saved. ${plural(bad, "item no longer fits", "items no longer fit")} and ${bad === 1 ? "is" : "are"} marked.`
      : "Saved. Everything still fits.") + reprint,
  );
}

let toastT,
  toastUndo = null;
// o.undo: its Undo takes back the last thing on this phone's Undo list; o.onUndo: its Undo runs that instead (Add
// supplies, src/supplies.js).
function toast(t, o = {}) {
  const el = $("#toast"),
    undo = o.undo || !!o.onUndo;
  delete el.dataset.del;
  toastUndo = o.onUndo || null;
  el.innerHTML = esc(t) + (undo ? `<button class="btn tundo" type="button" data-undo>Undo</button>` : "");
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.hidden = true), undo ? 8000 : 3800);
}

/* ============ search ============ */
const SHOWN = 50;
// A result was opened from typed text: back on the overview the old text is cleared, ready for the next search.
let searchUsed = false;
function dropUsedSearch() {
  if (searchUsed) $("#q").value = "";
  searchUsed = false;
}
// All items that match the filters and the typed text (text is optional when a filter is on).
// Items that need a spot are found by text (filters are about racks, so they leave them out).
function search(q) {
  q = q.trim().toLowerCase();
  if (!q && !filtering()) return [];
  const words = searchWords(q),
    // Every word must be in one of these (QA 4). A load on the floor is found by its place, and so is an item on a
    // rack or shelf (its aisle, rack and shelf names). "job 4100" and "job4100" find job 4100.
    hit = i =>
      matchesWords(words, [
        i.job,
        i.job && `job ${i.job}`,
        i.job && `job${i.job}`,
        i.code,
        ...fieldBoxes(COMPANY.fields).map(b => fieldValue(i, b.key)),
        itemName(i),
        typeName(i),
        i.note,
        i.damage && `damaged ${i.damage}`,
        onHold(i) && `on hold ${i.hold}`,
        (i.rack || onFloor(i)) && whereText(i),
        i.rack && !onFloor(i) && RK(i.rack)?.name,
      ]) ||
      (onFloor(i)
        ? q.length >= 4 && "on the floor".includes(q)
        : !i.rack && q.length >= 4 && "needs a spot".includes(q));
  // Loads on the floor (BA:4b) and items that need a spot are found by text; filters are about racks.
  return [
    ...(q && !filtering() ? needsSpot.filter(hit) : []),
    ...(q && !filtering() ? LOST.filter(hit) : []), // on a rack or shelf this phone doesn't know (BA:6)
    ...(q && !filtering() ? FLOOR_LOADS.filter(hit) : []),
    ...ITEMS.filter(i => matchF(i) && (!q || hit(i))),
  ];
}
let chipsWas = "";
function renderChips() {
  const h = FGROUPS.map(
    g =>
      `<span class="fgrp" role="group" aria-label="${g}"><span class="flab">${g}</span>${Object.entries(FILTERS)
        .filter(([, f]) => f.g === g)
        .map(([k, f]) => {
          const n = f.space ? gaps().length : ITEMS.filter(f.test).length;
          return `<button class="fchip" type="button" data-filter="${k}" aria-pressed="${st.filters.has(k)}">${f.name}<small>${n}</small></button>`;
        })
        .join("")}</span>`,
  ).join("");
  if (h !== chipsWas) $("#fchips").innerHTML = chipsWas = h; // the same while typing: left as it is
}
const gapWords = G => {
  const r = RK(FC(G.f).rack);
  return whereWords({ rack: FC(G.f).rack, at: G.a, l: G.w, w: G.w });
};
function showRes() {
  const q = $("#q").value.trim(),
    list = search(q),
    panel = $("#res");
  renderChips();
  const cnt = $("#rcount"),
    ul = $("#rlist");
  if (!q && !filtering() && spaceOn()) {
    const G = gaps().sort((a, b) => b.w - a.w),
      tot = G.reduce((t, g) => t + g.w, 0);
    const F = freeWords();
    // Free floor first (BA:5b): its total, then a row per floor storage (tap: its floor view); then the racks.
    cnt.textContent = `${F.total}${F.other ? ` (${F.other.replace("Less", "less")})` : ""} · ${plural(G.length, "empty space", "empty spaces")} of ${GAPMIN} in or more · ${Math.round(tot / 12).toLocaleString()} ft along the racks in all. Biggest first.`;
    ul.innerHTML =
      floorStorages()
        .map(f => {
          const S = spaceNow(),
            row = S.storage.find(r => r.code === f.code);
          return `<li><button type="button" data-fv="${esc(f.code)}">${esc(floorTitle(f))} · ${row && !S.sketch ? storageFreeWords(row, S.measured) : noSizeWords()}<small>Floor storage · ${plural(loadsOn(f.code).length, "load", "loads")}</small></button></li>`;
        })
        .join("") +
      // Then a row per shelf (BA:6c), by letter: its empty space on every level added up (tap: its shelf view).
      Object.values(SHELVES)
        .sort((a, b) => (a.letter < b.letter ? -1 : 1))
        .map(r => {
          const f = r.id + r.reach,
            free = r.levels.reduce((t, l) => t + gapsOn(f, l.id).reduce((u, [a, b]) => u + b - a, 0), 0),
            ft = Math.round(free / 12);
          return `<li><button type="button" data-sv="${esc(r.id)}">${esc(r.name)} · ${free < GAPMIN ? "no empty space" : `${ft.toLocaleString("en-US")} ft free`}<small>Shelf · ${r.letter} · ${plural(onFace(f).length, "item", "items")} · ${plural(r.levels.length, "level", "levels")}${r.levelsGuess ? " · levels: check this" : ""}</small></button></li>`;
        })
        .join("") +
      G.slice(0, SHOWN)
        .map(
          g =>
            `<li><button type="button" data-gap="${g.f}|${g.lv.id}|${g.a}|${g.b}">${faceName(g.f)} · ${esc(lvWords(g.lv))} · ${g.w} in free<small>Fits up to ${g.lv.clear} in tall · ${gapWords(g)}</small></button></li>`,
        )
        .join("");
    panel.hidden = false;
    return;
  }
  if (!q && !filtering()) {
    const R = RV.filter(x => (x.k === "f" ? FC(x.id) : ITEMS.some(i => i.id === x.id)));
    cnt.textContent = R.length ? "Recently viewed" : "Type a job or PO, or pick a filter.";
    ul.innerHTML = R.map(x => {
      if (x.k === "f")
        return isShelf(x.id)
          ? `<li><button type="button" data-rvface="${x.id}">${esc(faceName(x.id))} · ${FC(x.id).letter}<small>Shelf</small></button></li>`
          : `<li><button type="button" data-rvface="${x.id}">${faceName(x.id)} · ${RK(FC(x.id).rack).name}<small>Aisle side</small></button></li>`;
      const i = ITEMS.find(y => y.id === x.id);
      return `<li><button type="button" data-item="${i.id}">${esc(itemName(i))} · ${esc(typeName(i))}<small>${esc(placeText(i))}</small></button></li>`;
    }).join("");
    panel.hidden = false;
    return;
  }
  cnt.textContent = list.length
    ? list.length > SHOWN
      ? `Showing ${SHOWN} of ${list.length} items. Type to narrow it down.`
      : plural(list.length, "item", "items") + (filtering() ? ` · ${filterWords().toLowerCase()}` : "")
    : "";
  ul.innerHTML = list.length
    ? list
        .slice(0, SHOWN)
        .map(
          i =>
            `<li><button type="button" data-item="${i.id}">${onFloor(i) ? `${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}<b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${onOther(i) ? "" : "On the floor · "}${esc(whereText(i))}</small>` : !i.rack ? `<b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>Needs a spot · ${i.addedAt ? `linked ${ago(i.addedAt)}` : `label ${esc(i.code.slice(2))}`}</small>` : `${needsAttn(i) ? `<span class="flagdot" aria-hidden="true"></span>` : ""}${esc(itemName(i))} · ${esc(typeName(i))}<small>${esc(placeText(i))}</small>`}</button></li>`,
        )
        .join("")
    : `<li class="legend" style="padding:8px 10px">No matches${filtering() ? " with this filter" : ""}.</li>`;
  panel.hidden = false;
}
// Turn a filter on or off, then redraw whatever is on screen with matches standing out.
function toggleFilter(k) {
  st.filters.has(k) ? st.filters.delete(k) : st.filters.add(k);
  applyFilters();
}
// The filter bar: the filters on, how many items match, and with Empty space the free floor total (BA:5b) and the empty
// spaces on the racks. Drawn again when a filter changes and when another phone's change arrives.
let fbarWas = null;
function renderFbar() {
  const n = ITEMS.filter(matchF).length,
    bar = $("#fbar"),
    keys = [...st.filters].join(),
    cnt = [
      filtering() ? plural(n, "item matches", "items match") : "",
      spaceOn() ? `${freeWords().total} · ${plural(gaps().length, "empty space", "empty spaces")} shown` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  // Same filters: only the count's words change, so the keyboard's place on its buttons stays (standard 23).
  if (keys === fbarWas) {
    if (keys) bar.querySelector(".cnt").textContent = cnt;
    return;
  }
  fbarWas = keys;
  bar.innerHTML = keys
    ? `<span>Filter on:</span>${[...st.filters].map(k => `<button class="fchip" type="button" data-unfilter="${k}" aria-label="Remove filter ${FILTERS[k].name}">${FILTERS[k].name} ✕</button>`).join("")}<span class="cnt"></span><button class="btn clr" type="button" data-unfilter="all">Clear filters</button>`
    : "";
  if (keys) bar.querySelector(".cnt").textContent = cnt;
  bar.hidden = !keys;
}
function applyFilters() {
  renderFbar();
  if (st.view === "ov") {
    // Fastest: the list the filter was picked in shows it first, then the map behind it.
    if (quick() && !$("#res").hidden) afterPaint(() => (st.view === "ov" ? renderOverview() : (st.dirty = true)));
    else renderOverview();
  } else {
    st.dirty = true;
    if (st.view === "fv") renderFloorView();
    else drawElev();
  }
  if (!$("#res").hidden) showRes();
}
function goToItem(id, opt) {
  rvAdd("i", id);
  leaveSettings();
  searchUsed = !!$("#q").value.trim();
  $("#res").hidden = true;
  $("#q").blur();
  const it = ITEMS.find(i => i.id === id);
  if (!it) {
    // An item that needs a spot isn't on a rack: offer it a spot instead. A load on the floor opens its pop-up.
    if (needsSpot.some(i => i.id === id) || LOST.some(i => i.id === id)) openSpot(id);
    // A pinned load (FP:2): the plan zooms in on its pin; tapping the pin (or Open it) opens its pop-up.
    if (pinnedOf(findAny(id)) && !Editor.editing()) lookAtPin(id);
    else if (FLOOR_LOADS.some(i => i.id === id)) openFloor([id], "load");
    return;
  }
  const f = faceOfItem(it);
  if (st.view === "av" && st.face === f) {
    st.sel = id;
    st.mode = "item";
    st.found = id;
    drawElev();
    renderSide();
    scrollToItem(id, true);
    sideIntoView();
    setTimeout(() => {
      if (st.found === id) {
        st.found = null;
        mark("found", null);
      }
    }, 4000);
  } else openFace(f, { found: id, ...opt });
}

/* ============ events ============ */
document.addEventListener("click", e => {
  const t = e.target;
  const rk = t.closest("[data-rk]");
  if (rk) {
    rackAct(rk.closest(".rackform"), rk);
    return;
  }
  const face = t.closest("[data-face]");
  if (face && st.view === "ov" && !st.busy) {
    openFace(face.dataset.face);
    return;
  }
  // A shelf on the overview plan (BA:6): its shelf view opens, zooming in like walking into an aisle. From the Empty
  // space list (BA:6c), in any view: the list closes and the shelf view opens, as for a recently viewed shelf.
  const sv = t.closest("[data-sv]");
  if (sv && sv.closest("#res") && !st.busy) {
    $("#res").hidden = true;
    $("#q").blur();
    const S = SHELVES[sv.dataset.sv];
    if (S && !(st.view === "av" && st.face === S.id + S.reach)) openFace(S.id + S.reach);
    return;
  }
  if (sv && st.view === "ov" && !st.busy) {
    const S = SHELVES[sv.dataset.sv];
    if (S) openFace(S.id + S.reach);
    return;
  }
  const fvb = t.closest("[data-fv]");
  // From the Empty space list (BA:5b), in any view: the list closes, as for a rack's empty space, and the floor view
  // opens from the overview (out of another floor view at once, out of an aisle the usual way).
  if (fvb && fvb.closest("#res") && !st.busy) {
    $("#res").hidden = true;
    $("#q").blur();
    (async () => {
      if (st.view === "fv") leaveFloorView();
      else if (st.view === "av") await backToOverview();
      if (st.view === "ov") openFloorView(fvb.dataset.fv);
    })();
    return;
  }
  if (fvb && st.view === "ov" && !st.busy) {
    openFloorView(fvb.dataset.fv);
    return;
  }
  const pn = t.closest("[data-pin]");
  if (pn && !PN.on && !st.busy) {
    openFloor([pn.dataset.pin], "load");
    return;
  }
  const fl = t.closest("[data-fload]");
  if (fl) {
    openFloor([fl.dataset.fload], "load");
    return;
  }
  const itb = t.closest("[data-item]");
  if (itb) {
    goToItem(itb.dataset.item);
    return;
  }
  const rvf = t.closest("[data-rvface]");
  if (rvf) {
    $("#res").hidden = true;
    $("#q").blur();
    if (!(st.view === "av" && st.face === rvf.dataset.rvface)) openFace(rvf.dataset.rvface);
    return;
  }
  const gp = t.closest("[data-gap]");
  if (gp) {
    const [f, lv, a, b] = gp.dataset.gap.split("|"),
      F = FC(f),
      r = RK(F.rack);
    $("#res").hidden = true;
    $("#q").blur();
    showSection(
      { F, r, lv: levelsIn(r, sectionAt(r, +a)).find(l => l.id === lv), a: +a, b: +b, sec: sectionAt(r, +a) },
      false,
    );
    return;
  }
  if (t.closest("#back,#fvBack")) {
    backToOverview();
    return;
  }
  const pk = t.closest('[data-act="pickup"]');
  if (pk && st.sel) {
    carryAdd(st.sel);
    openScan({ camera: true });
    return;
  }
  const po = t.closest('[data-act="printone"]');
  if (po && st.sel) {
    printOne(st.sel);
    return;
  }
  if (t.closest("#turn")) {
    const w = walkOf(st.face),
      o = w.faces.find(x => x !== st.face);
    if (o) openFace(o);
    return;
  }
  const wk = t.closest("#walks [data-walk]");
  if (wk) {
    const w = WALKS.find(x => x.id === wk.dataset.walk);
    if (walkOf(st.face).id !== w.id) openFace(w.faces[0]);
    return;
  }
  if (t.closest("#addHere")) {
    st.mode = "place";
    st.sel = null;
    st.draft = st.draft || { type: "pallet", l: 40, w: 48, h: 48 };
    st.place = true;
    $("#scroller").classList.add("placing");
    drawElev();
    renderSide();
    $("#msg").className = "msg";
    $("#msg").textContent = "Point at a level on the rack.";
    return;
  }
  if (t.closest("#editRack")) {
    st.rackDraft = rackDraftOf(FC(st.face).rack);
    st.mode = "rack";
    st.place = null;
    $("#scroller").classList.remove("placing");
    renderSide();
    $("#side input")?.focus();
    return;
  }
  const act = t.closest("[data-act]");
  if (act) {
    const a = act.dataset.act;
    if (a === "more" && st.sel) {
      st.more = st.more === st.sel ? null : st.sel;
      renderSide();
      $('#side [data-act="more"]')?.focus();
      return;
    }
    if (a === "move" && st.sel) {
      startMove(st.sel);
      return;
    }
    if (a === "details" && st.sel) {
      st.mode = "details";
      // What the form started from: only what you change is saved, so someone else's change to another field stays.
      st.detBase = { ...ITEMS.find(i => i.id === st.sel) };
      renderSide();
      $("#detForm input")?.focus();
      return;
    }
    if (a === "detcancel") {
      st.mode = "item";
      renderSide();
      return;
    }
    if (a === "addpick" && st.sel) {
      togglePick(st.sel);
      renderSide();
      return;
    }
    if (a === "findspot") {
      openSpot(st.moving || st.sel);
      return;
    }
    if (a === "close" || a === "cancel") {
      st.mode = "info";
      st.sel = null;
      st.place = null;
      st.moving = null;
      $("#scroller").classList.remove("placing");
      $("#msg").textContent = "";
      drawElev();
      renderSide();
    }
    if (a === "flag") {
      const it = ITEMS.find(i => i.id === st.sel);
      it.flag = !it.flag;
      st.dirty = true;
      persist();
      if (it.flag && !it.note) it.note = "Flagged from the rack view";
      drawElev();
      renderSide();
    }
    return;
  }
  const it = t.closest("#scroller .it");
  if (it && !st.place) {
    st.sel = it.dataset.id;
    st.mode = "item";
    mark("sel", it.dataset.id);
    renderSide();
    sideIntoView();
    return;
  }
  const fc = t.closest("[data-filter]");
  if (fc) {
    toggleFilter(fc.dataset.filter);
    $(`#fchips [data-filter="${fc.dataset.filter}"]`)?.focus();
    return;
  }
  const uf = t.closest("[data-unfilter]");
  if (uf) {
    if (uf.dataset.unfilter === "all") st.filters.clear();
    else st.filters.delete(uf.dataset.unfilter);
    applyFilters();
    return;
  }
  if (!t.closest("#res,#q")) $("#res").hidden = true;
});
function $$(q) {
  return [...document.querySelectorAll(q)];
}
// A rack's or shelf's length or depth in inches, read back in feet under the box as it's typed (inFeet).
document.addEventListener("input", e => {
  const f = e.target.matches?.("[data-infeet]") && e.target.parentElement.querySelector(".infeet");
  if (f) f.textContent = inFeet(e.target.value);
  const rf = e.target.closest?.(".rackform");
  if (rf && rf.bay && (e.target === rf.bay || e.target === rf.len))
    rf.querySelector(".bayw").textContent = bayLine(Math.round(+rf.len.value), +rf.bay.value);
});
// Levels for (4A): the form shows the levels of every bay or of the bay picked; what was typed is kept in the draft.
document.addEventListener("change", e => {
  const form = e.target.name === "lvfor" && e.target.closest(".rackform");
  if (!form || !st.rackDraft) return;
  const D = syncDraft(form);
  if ((draftList(D) || []).some(l => Number.isNaN(l.maxWeight))) {
    e.target.value = String(D.pick);
    return (form.querySelector(".rackmsg").textContent = LIMIT_ERR);
  }
  D.pick = e.target.value === "all" ? "all" : +e.target.value;
  redrawRackForm(form)?.querySelector(`[name="lvfor"]`)?.focus();
});
document.addEventListener("submit", e => {
  if (e.target.classList.contains("rackform")) {
    e.preventDefault();
    saveRack(e.target);
  }
  if (e.target.id === "detForm") {
    e.preventDefault();
    saveDetails(e.target);
  }
});
document.addEventListener("keydown", e => {
  for (const d of DLGS)
    if (!$("#" + d).hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeDlg(d);
      }
      return;
    }
  if (!$("#spot").hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeSpot();
    }
    return;
  }
  if (!$("#floorDlg").hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeFloor();
    }
    return;
  }
  if (!$("#qmenu").hidden && e.key === "Escape") {
    e.preventDefault();
    closeQuick();
    return;
  }
  if (!$("#scan").hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeScan();
    }
    return;
  }
  if (st.busy) {
    skipAll();
    if (e.key !== "Tab") e.preventDefault();
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".face,.it,.fstore,.shelfv")) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return;
  }
  if (e.key === "Escape") {
    if (!$("#res").hidden) {
      $("#res").hidden = true;
      return;
    }
    if (st.view === "av" && st.mode !== "info") {
      st.mode = "info";
      st.sel = null;
      st.place = null;
      st.moving = null;
      $("#scroller").classList.remove("placing");
      $("#msg").textContent = "";
      drawElev();
      renderSide();
    }
  }
  if (e.key === "Enter" && e.target.id === "q") {
    const l = search(e.target.value);
    if (l[0]) goToItem(l[0].id);
  }
});
$("#scroller").addEventListener("focusin", e => {
  const g = e.target.closest(".it");
  if (g && g.matches(":focus-visible")) mark("focus", g.dataset.id);
});
$("#scroller").addEventListener("focusout", () => mark("focus", null));
$("#skip").addEventListener("pointerdown", e => {
  e.preventDefault();
  skipAll();
});
$("#q").addEventListener("input", showRes);
$("#q").addEventListener("focus", showRes);
let winQ = false;
$("#scroller").addEventListener(
  "scroll",
  () => {
    if (winQ) return;
    winQ = true;
    requestAnimationFrame(() => {
      winQ = false;
      syncWin();
      ensureWin();
    });
  },
  { passive: true },
);
$("#scroller").addEventListener("pointermove", e => {
  if (st.place) showGhost(e);
});
$("#scroller").addEventListener("pointerleave", () => {
  if (st.place && $("#ghost")) $("#ghost").innerHTML = "";
});
$("#scroller").addEventListener(
  "click",
  e => {
    if (st.place) {
      e.stopPropagation();
      placeClick(e);
    }
  },
  true,
);
document.addEventListener("input", e => {
  if (st.mode === "place" && (["pCust", "pJob", "pUnk"].includes(e.target.id) || e.target.dataset.pd)) {
    st.draft.unknown = $("#pUnk").checked;
    st.draft.customer = $("#pCust").value;
    st.draft.job = $("#pJob").value;
    document.querySelectorAll("#side [data-pd]").forEach(b => (st.draft[b.dataset.pd] = b.value));
    return;
  }
  if (st.mode === "place" && ["pType", "pL", "pW", "pH", "pWt"].includes(e.target.id)) {
    const d = st.draft,
      wt = weightIn($("#pWt"));
    if (wt === null) delete d.weight;
    else d.weight = wt; // NaN until it's good: placeClick says what's wrong
    d.type = $("#pType").value;
    d.l = Math.max(1, +$("#pL").value || 1);
    d.w = Math.max(1, +$("#pW").value || 1);
    d.h = Math.max(1, +$("#pH").value || 1);
    updDraftSize();
  }
});
(function () {
  const m = $("#mini");
  let drag = false;
  const go = e => {
    const b = m.getBoundingClientRect(),
      sc = $("#scroller"),
      f = (e.clientX - b.left) / b.width;
    sc.scrollLeft = f * sc.scrollWidth - sc.clientWidth / 2;
    syncWin();
  };
  m.addEventListener("pointerdown", e => {
    drag = true;
    m.setPointerCapture(e.pointerId);
    go(e);
  });
  m.addEventListener("pointermove", e => {
    if (drag) go(e);
  });
  m.addEventListener("pointerup", () => (drag = false));
  m.addEventListener("pointercancel", () => (drag = false));
})();
/* ============ edit floor plan (admins): src/editor.js ============ */
let beforeEdit = null;
Editor.setup({
  wrap: $("#planwrap"),
  card: $(".plancard"),
  bar: $("#edbar"),
  panel: $("#edpanel"),
  startBtn: $("#editPlan"),
  // A rack selected in the editor: its length and levels form, in the side panel.
  rackForm: (el, id) => {
    if (!RK(id)) return;
    st.rackDraft = rackDraftOf(id);
    el.innerHTML = rackFormHtml(st.rackDraft, false);
  },
  plan: () => ITEMS_L,
  show: items => {
    usePlan(items);
    drawPlan();
  },
  box: () => viewBox(ITEMS_L),
  save: Sync.saveLayout,
  // A whole-plan tool moved every shape (FP:2): each pin follows the shape it was nearest to, with "Pin moved with the
  // floor plan" in its history (not a move: who moved it last and when stay).
  pinsFollow: (before, after) => {
    const its = FLOOR_LOADS.filter(pinnedOf),
      to = followPins(before, after, Object.fromEntries(its.map(it => [it.id, it.pin]))),
      now = Date.now();
    for (const it of its) {
      if (!to[it.id]) continue;
      it.pin = to[it.id];
      (it.hist = it.hist || []).push({
        from: whereText(it),
        to: whereText(it),
        what: "followed",
        by: ME(),
        t: now,
        how: "pin",
      });
      if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
    }
    const n = Object.keys(to).length;
    if (n) changed();
    return n;
  },
  // Saved: keep showing it. Cancelled or kept theirs: the floor plan as last saved (or as before, if that's refused).
  end: (items, newRacks) => {
    chainStop(); // Show me rack by rack (TU:2) ends with the editor
    if (items) sckSet("task", true); // the first task (TU:2) goes on the first Save
    const ok = items ? useSaved({ items }) : showSaved();
    if (ok && items) {
      giveRackLetters(LAYOUT, newRacks); // first: a deleted rack's letters may go to a new one (SU:3a)
      giveShelfLetters(LAYOUT);
      usePlan(LAYOUT);
      persist(); // a new rack's or shelf's setup, with its letters
    }
    if (!ok) usePlan(beforeEdit);
    DV++;
    renderOverview();
    // Shelves may have come or gone with the plan shown now (standard 27): the label sheet and a count follow.
    countFollowsShelf();
    renderLabels();
    checkSetup(); // set aside, then Edit floor plan cancelled: "Set up your warehouse" is offered again (SU:3b)
  },
  toast,
  when,
  // Every id a shelf or added rack ever had: a deleted one keeps its entry, so a new one never takes its id (BA:6).
  shelfIds: () => [...Object.keys(shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)), ...Object.keys(RACK_SET)],
  // A rack added on screen (SU:3a): { added, letters, printed, items }; a built-in rack: { added: false }. A new rack
  // not saved yet: { added, pending: true }. Racks can be added and deleted only on a copy with no built-in plan.
  rack: id => {
    const r = RACK_SET[id];
    if (r && !r.gone)
      return {
        added: true,
        letters: Object.values(r.sides),
        printed: !!r.printed,
        items: [...ITEMS, ...LOST].filter(i => i.rack === id).length,
      };
    // built-in only: GK's racks are never added or deleted on screen.
    return { added: !COPY.builtInPlan && !DEFAULT_RACK_SETUP.racks.some(x => x.id === id), pending: true };
  },
  // Racks added on screen with items on them (SU:3a): a save can't take one off the plan.
  racksInUse: () =>
    Object.keys(RACK_SET)
      .filter(id => [...ITEMS, ...LOST].some(i => i.rack === id))
      .map(id => ({ id, name: (LAYOUT.find(i => i.id === id) || {}).name || "A rack" })),
  // Racks added on screen, on the plan as last saved, whose labels were printed (SU:3a).
  racksPrinted: () =>
    Object.entries(RACK_SET)
      .map(([id, r]) => [r, LAYOUT.find(i => i.id === id && i.kind === "rack")])
      .filter(([r, p]) => r.printed && !r.gone && p)
      .map(([, p]) => ({ id: p.id, name: p.name })),
  // The letters each new rack and shelf on the plan being edited gets when it is saved (SU:3a).
  letters: (plan, pending) => pendingLetters(plan, pending),
  // A shelf's letter and how many items are on it (one holding items can't be deleted), or the letter a new one gets.
  shelf: id => {
    const e = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)[id];
    return e
      ? { letter: e.letter, items: [...ITEMS, ...LOST].filter(i => i.rack === id).length }
      : { next: nextShelfLetter(DEFAULT_RACK_SETUP, SAVED_SET()) };
  },
  // How many loads are in a floor storage, by letter: one with loads on it can't be deleted (BA:4b).
  loadsOn: code => loadsOn(code).length,
  // A measured floor plan draws racks at their length and depth as saved now (BA:5a).
  racks: sizesNow,
  // The first task (TU:2): on a new copy whose floor plan is as Set up the map saved it (its first save), for admins,
  // until "I've got it" on this phone. Its Show me step 1 is in the Show me section.
  firstTask: () => !COPY.builtInPlan && ADMIN && !!SAVED && SAVED.rev === 1 && !sckFlag("task"),
  firstTaskDone: () => sckSet("task", true),
  firstTaskShow: racks => taskShow(racks),
});
// Edit floor plan, for admins; pick: a shape to select at once (from the 3D view).
function editPlan(pick) {
  if (!ADMIN || !SAVED || st.view !== "ov" || st.busy) return;
  close3dView(true); // the editor has the flat map
  beforeEdit = ITEMS_L;
  // Placing a pin or looking at one (FP:2) ends: the editor has the whole plan, and its own taps.
  if (PN.on || PN.look || PZ) endPin();
  Editor.start(SAVED, pick);
  checkSetup();
}
$("#editPlan").addEventListener("click", () => editPlan());
$("#planwrap").addEventListener("pointerover", e => {
  if (e.pointerType === "touch") return; // a finger has no hover: this would redraw the plan before the tap counts
  const f = e.target.closest(".face");
  document.querySelectorAll("#planwrap .lane.on").forEach(l => {
    if (!st.busy) l.classList.remove("on");
  });
  if (f) $(`#planwrap .lane[data-walk="${FC(f.dataset.face).walk}"]`)?.classList.add("on");
});
[PHONE, SHORT].forEach(m =>
  m.addEventListener("change", () => {
    if (st.view === "av") drawElev();
  }),
);

/* ============ Lights (night, day, auto: each phone's own; kept as "ns-theme" from before themes) ============ */
const html = document.documentElement,
  SYS = matchMedia("(prefers-color-scheme: light)");
const LIGHT_ICONS = {
  day: '<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="10" r="4" fill="currentColor"/><path d="M10 1v3M10 16v3M1 10h3M16 10h3M3.6 3.6l2.1 2.1M14.3 14.3l2.1 2.1M3.6 16.4l2.1-2.1M14.3 5.7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  night:
    '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M15.5 13.2A7 7 0 0 1 6.8 4.5a7 7 0 1 0 8.7 8.7z" fill="currentColor"/></svg>',
};
// Lights (UI review R3, 2026-12-19): one button at the top switches between night shift and lights on: a moon while the
// lights are on, a sun at night, saying what it does. "Lights follow this phone" (auto) is in the account menu, ticked
// while on; the button turns it off, keeping the other look.
function applyLights() {
  const p = html.dataset.pref,
    to = (html.dataset.lights = p === "auto" ? (SYS.matches ? "day" : "night") : p) === "day" ? "night" : "day",
    b = $("#lightBtn"),
    words = to === "night" ? "Night shift" : "Lights on";
  b.innerHTML = LIGHT_ICONS[to];
  b.title = words;
  b.setAttribute("aria-label", words);
  $("#lightsAuto").setAttribute("aria-checked", String(p === "auto"));
}
function setLights(p) {
  html.dataset.pref = p;
  try {
    p === "auto" ? localStorage.removeItem("ns-theme") : localStorage.setItem("ns-theme", p);
  } catch (e) {}
  applyLights();
}
// The new look spreads from the button in a circle (src/transitions.js).
$("#lightBtn").addEventListener("click", e =>
  lightsWipe(e.currentTarget, () => setLights(html.dataset.lights === "day" ? "night" : "day")),
);
$("#lightsAuto").addEventListener("click", () =>
  setLights(html.dataset.pref === "auto" ? html.dataset.lights : "auto"),
);
SYS.addEventListener("change", applyLights);
// The floor plan's view switch (UI review 2, 2026-12-19): Flat, Tilted (the raised map) or 3D (the 3D view), one
// pressed at a time. Tilted or flat is each phone's own, tilted until Flat is picked ("ns-tilt" is "flat" while flat);
// 3D opens the 3D view in the plan's place, and Flat or Tilted closes it again.
function applyTilt() {
  const in3d = !$("#v3d").hidden;
  $("#planwrap").classList.toggle("tilt", tiltOn());
  $("#tilt").setAttribute("aria-pressed", String(!in3d && tiltOn()));
  $("#viewFlat").setAttribute("aria-pressed", String(!in3d && !tiltOn()));
  $("#open3d").setAttribute("aria-pressed", String(in3d));
}
try {
  if (localStorage.getItem("ns-tilt") === "flat") html.dataset.tilt = "flat";
} catch (e) {}
function setTilt(on) {
  html.dataset.tilt = on ? "" : "flat";
  try {
    on ? localStorage.removeItem("ns-tilt") : localStorage.setItem("ns-tilt", "flat");
  } catch (e) {}
  if (!$("#v3d").hidden) close3dView(true);
  applyTilt();
}
$("#tilt").addEventListener("click", () => setTilt(true));
$("#viewFlat").addEventListener("click", () => setTilt(false));
applyTilt();
// A row of buttons that scrolls sideways (the floor plan's tools and search's filters on a phone, an aisle's buttons
// held sideways) fades at whichever edge has more to see (UI review 1, 4, 6): .fadeL and .fadeR in src/style.css.
function edgeFade(el) {
  const set = () => {
    const over = el.scrollWidth - el.clientWidth;
    el.classList.toggle("fadeL", over > 1 && el.scrollLeft > 1);
    el.classList.toggle("fadeR", over > 1 && el.scrollLeft < over - 1);
  };
  el.addEventListener("scroll", set, { passive: true });
  new ResizeObserver(set).observe(el);
  new MutationObserver(set).observe(el, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ["hidden"],
  });
  set();
}
[".planhead .tools", ".fchips", "#av .acts"].forEach(sel => edgeFade($(sel)));
// The floor plan's hint (UI review R4): "Tap" on a touch screen, and gone for good on this phone once an aisle or a
// shelf has been opened ("ns-hint" is "seen"). Phones never show it (style.css).
if (matchMedia("(pointer: coarse)").matches)
  $("#planHint").textContent = $("#planHint").textContent.replace(/^Click/, "Tap");
function planHint(seen) {
  try {
    if (seen) localStorage.setItem("ns-hint", "seen");
    $("#planHint").hidden = localStorage.getItem("ns-hint") === "seen";
  } catch (e) {}
}
planHint();
applyLights();

/* ============ the 3D view (2026-12-16) ============ */
// A model of the floor you can turn, tilt and zoom (src/floor3d.js), opened from 3D in the floor plan's view switch.
// It opens in the floor plan's place (2026-12-17, Alvaro: full screen "limits the user on what they can do"): search,
// Scan, the tiles and the fill list stay in reach around it. Its Full screen button moves it over the whole page (the
// first version), and Esc or the button again brings it back. Anything that shows something on the flat map (a search
// result, an aisle, a pin, Edit floor plan) closes it first, through leaveSettings() (standard 31) or editPlan().
// Its code (three.js) is fetched only the first time someone opens it on a phone, so the map's own download stays as it
// was; the service worker keeps it after that. The button is left off a phone that can't draw 3D or has under 4 GB
// (what Chrome reports; Safari reports nothing and gets it): those keep the raised map. Live, like the rest of the map:
// an item moved on any phone moves in the model. Tap a load, a rack side, a shelf or a floor storage: the pin moves to
// it and the bar under the model says what it is, with a button that opens it as a tap on the map does.
const V3D = { view: null, loading: null, picked: null, inert: null };
const can3d = (() => {
  try {
    if (navigator.deviceMemory && navigator.deviceMemory < 4) return false;
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
})();
$("#open3d").hidden = !can3d;
const v3dOpen = () => !$("#v3d").hidden;
const v3dFull = () => $("#v3d").classList.contains("full");
// The model's colours: the page's own, so it follows the Lights and the theme.
const v3dColors = () => {
  const cs = getComputedStyle(html),
    v = n => cs.getPropertyValue("--" + n).trim();
  return {
    bg: v("bg"),
    floor: v("floor"),
    line: v("line"),
    steel: v("steel"),
    steel2: v("steel2"),
    ink: v("ink"),
    mist: v("mist"),
    accent: v("accent"),
  };
};
// Everything in the model, from what the map has now (sceneOf, src/scene3d.js).
function v3dScene() {
  const fpu = feetPerUnit(ITEMS_L),
    FL = floorLayouts(ITEMS_L, floorLoadsAt(), fpu);
  return sceneOf({
    plan: ITEMS_L,
    racks: Object.values(RACKS)
      .filter(r => BY[r.id])
      .map(r => ({
        id: r.id,
        name: r.name,
        b: BY[r.id],
        len: r.len,
        ...(bayOf(r) ? { bay: r.bay } : {}),
        ...(ownBays(r).length ? { bayLevels: r.bayLevels } : {}),
        levels: r.levels,
        sides: ["w", "e"].filter(sd => FC(r.id + sd)),
      })),
    shelves: ITEMS_L.filter(o => o.kind === "shelf" && SHELVES[o.id]).map(o => ({
      id: o.id,
      name: SHELVES[o.id].name,
      b: o,
      len: SHELVES[o.id].len,
      reach: SHELVES[o.id].reach,
      levels: SHELVES[o.id].levels,
    })),
    items: ITEMS.map(i => ({
      id: i.id,
      rack: i.rack,
      side: i.side,
      level: i.level,
      at: i.at,
      l: i.l,
      w: i.w,
      h: i.h,
      run: along(i),
      type: i.type,
    })),
    floor: Object.values(FL)
      .flatMap(f => f.spots)
      .map(p => ({ ...p, hgt: (findAny(p.id) || {}).h || 40, type: (findAny(p.id) || {}).type })),
    pinned: FLOOR_LOADS.filter(pinnedOf).map(i => ({ id: i.id, pin: i.pin, l: i.l, w: i.w, h: i.h, type: i.type })),
    fpu,
    tone: TOP,
  });
}
// What was picked in the model: a load (its id), a rack side or shelf ("face:R2w", "face:S1f") or a floor storage
// ("fv:A"), as { it } or { face } or { floor }; null when it is gone.
function v3dPicked() {
  const id = V3D.picked;
  if (!id) return null;
  if (id.startsWith("face:")) return FC(id.slice(5)) ? { face: id.slice(5) } : null;
  if (id.startsWith("fv:")) {
    const f = floorStorages().find(o => o.code === id.slice(3));
    return f ? { floor: f } : null;
  }
  const it = findAny(id);
  return it ? { it } : null;
}
// The bar under the model for what was picked: what and where it is, and a button that goes there, as a tap on the map
// does (a load: Open it; a rack side: Walk into Aisle C; a shelf or a floor storage: its view).
function v3dChip() {
  const P = v3dPicked();
  $("#v3dChip").hidden = !P;
  if (!P) return;
  let what, btn;
  if (P.it) {
    what = `<b>${esc(itemName(P.it))}</b> · ${esc(typeName(P.it))}<small>${esc(placeText(P.it))}</small>`;
    btn = "Open it";
  } else if (P.face) {
    const F = FC(P.face),
      n = onFace(P.face).length;
    what = `<b>${esc(faceName(P.face))}</b>${isShelf(P.face) ? "" : ` · ${esc(RK(F.rack).name)}`}<small>${plural(n, "item", "items")}</small>`;
    btn = isShelf(P.face) ? `Open ${RK(F.rack).name}` : `Walk into ${faceName(P.face)}`;
  } else {
    what = `<b>${esc(floorTitle(P.floor))}</b><small>${plural(loadsOn(P.floor.code).length, "load", "loads")}</small>`;
    btn = `Open ${floorTitle(P.floor)}`;
  }
  $("#v3dWhat").innerHTML = what;
  $("#v3dOpen").textContent = btn;
  // Admins: a rack, shelf or floor storage is deleted in Edit floor plan, opened with it picked (its Delete, then Save).
  $("#v3dDel").hidden = !(ADMIN && SAVED && !P.it);
}
async function open3dView() {
  if (v3dOpen() || Editor.editing()) return;
  leaveSettings();
  V3D.picked = null;
  $("#v3d").hidden = false;
  $(".plancard").classList.add("v3d-in");
  applyTilt();
  $("#v3dChip").hidden = true;
  $("#v3dMsg").hidden = false;
  $("#v3dMsg").textContent = "Loading the 3D view…";
  $("#v3d").scrollIntoView({ block: "nearest", behavior: RM.matches ? "auto" : "smooth" });
  $("#v3dClose").focus({ preventScroll: true });
  try {
    const mod = await (V3D.loading = V3D.loading || import("./floor3d.js"));
    if (!v3dOpen() || V3D.view) return;
    V3D.view = mod.open3d($("#v3dStage"), v3dScene(), {
      plan: ITEMS_L,
      fpu: feetPerUnit(ITEMS_L),
      colors: v3dColors(),
      still: RM.matches,
      onPick: id => {
        V3D.picked = id;
        v3dChip();
      },
      onLost: () => {
        $("#v3dMsg").hidden = false;
        $("#v3dMsg").textContent = "The 3D view stopped. Close it and open it again.";
      },
    });
    $("#v3dMsg").hidden = true;
  } catch (e) {
    V3D.loading = null;
    $("#v3dMsg").hidden = false;
    $("#v3dMsg").textContent = navigator.onLine
      ? "The 3D view couldn't open on this device."
      : "The 3D view needs a connection the first time it opens.";
  }
}
// Leave the 3D view for what was picked without a jump (QA item 20): its view opens at once underneath, hidden by the
// 3D view (a rack side or shelf fades in there, no floor plan zoom), the camera glides in to it, then the 3D view fades
// away over it. The aisle is built before anything moves, so the glide and the fade have no heavy frame in them; only
// the camera and opacity move.
async function leave3dTo(P, open) {
  if (V3D.leaving) return;
  if (RM.matches || !V3D.view) {
    close3dView();
    open(P);
    return;
  }
  V3D.leaving = true;
  const v = $("#v3d");
  v.style.pointerEvents = "none";
  v.classList.add("leaving");
  // In the floor plan's place, the view it opens takes the whole map area: the camera glides in first, then the 3D
  // view closes and that view fades in (as from the flat map).
  if (!v3dFull()) {
    await V3D.view.glideTo(V3D.picked);
    v.style.pointerEvents = "";
    v.classList.remove("leaving");
    V3D.leaving = false;
    if (!v3dOpen()) return; // closed while it glided: nothing more
    close3dView(true);
    open(P);
    return;
  }
  open(P);
  await V3D.view.glideTo(V3D.picked);
  if (v3dOpen())
    await v
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-in", fill: "forwards" })
      .finished.catch(() => {});
  close3dView(true);
  v.getAnimations().forEach(a => a.cancel());
  v.style.pointerEvents = "";
  v.classList.remove("leaving");
  V3D.leaving = false;
}
function close3dView(opened) {
  if (!v3dOpen()) return;
  if (v3dFull()) fullscreen3d(false, true);
  if (V3D.view) V3D.view.close();
  V3D.view = null;
  V3D.picked = null;
  $("#v3d").hidden = true;
  $(".plancard").classList.remove("v3d-in");
  applyTilt();
  if (opened !== true) $("#open3d").focus({ preventScroll: true });
}
// Full screen (on) or back in the floor plan's place. Full screen is the first version's: over the whole page, a dialog,
// everything under it out of reach (Tab, a screen reader) and the page not scrolling; all put back as it was. It moves
// to the end of the page while full, so nothing the floor plan's card is inside of can clip it or draw over it. The
// model keeps its view and what was picked; it only takes the new size (src/floor3d.js watches its size).
function fullscreen3d(on, quiet) {
  const v = $("#v3d");
  if (on === v3dFull() || !v3dOpen()) return;
  if (on) {
    V3D.inert = [...document.body.children].filter(e => e !== v && e !== $("#toast") && !e.inert);
    V3D.inert.forEach(e => (e.inert = true));
    document.body.appendChild(v);
    v.classList.add("full");
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    html.classList.add("v3d-on");
  } else {
    $("#planwrap").after(v);
    v.classList.remove("full");
    v.setAttribute("role", "region");
    v.removeAttribute("aria-modal");
    html.classList.remove("v3d-on");
    (V3D.inert || []).forEach(e => (e.inert = false));
    V3D.inert = null;
  }
  // The words sit beside the icon (only the icon on a phone): change them, not the button's whole content.
  $("#v3dFull .v3dlbl").textContent = $("#v3dFull").title = on ? "Exit full screen" : "Full screen";
  $("#v3dFull").setAttribute("aria-pressed", String(on));
  if (quiet) return;
  $("#v3dFull").focus({ preventScroll: true });
  if (!on) v.scrollIntoView({ block: "nearest" });
}
// Called after the overview redraws (an item moved on any phone, the plan saved) and when the Lights change.
function refresh3d() {
  if (!V3D.view) return;
  V3D.view.update(v3dScene(), v3dColors(), { plan: ITEMS_L, fpu: feetPerUnit(ITEMS_L) });
  if (!v3dPicked()) V3D.picked = null;
  if (V3D.picked !== V3D.view.picked()) V3D.view.select(V3D.picked);
  v3dChip();
}
// 3D in the view switch: pressed while open, it stays open (Flat or Tilted closes it).
$("#open3d").addEventListener("click", open3dView);
$("#v3dClose").addEventListener("click", close3dView);
$("#v3dFull").addEventListener("click", () => fullscreen3d(!v3dFull()));
$("#v3dHome").addEventListener("click", () => V3D.view && V3D.view.home());
$("#v3dDown").addEventListener("click", () => V3D.view && V3D.view.lookDown());
$("#v3dDel").addEventListener("click", () => {
  const P = v3dPicked();
  close3dView();
  if (P && !P.it) editPlan(P.face ? FC(P.face).rack : P.floor.id);
});
$("#v3dOpen").addEventListener("click", () => {
  const P = v3dPicked();
  if (!P) return close3dView();
  leave3dTo(P, P => {
    if (P.it) goToItem(P.it.id, { fade: true });
    else if (P.face) openFace(P.face, { fade: true });
    else openFloorView(P.floor.code);
  });
});
// Esc, before anything under it hears it: full screen goes back to the floor plan's place. In the floor plan's place it
// closes the 3D view only when the cursor is in it (or nowhere): a pop-up or menu open beside it hears its own Esc.
addEventListener(
  "keydown",
  e => {
    if (e.key !== "Escape" || !v3dOpen()) return;
    const a = document.activeElement,
      v = $("#v3d");
    if (!v3dFull() && !v.contains(a)) {
      // The cursor is nowhere: only when nothing covers it (Settings, the setup screen, a pop-up).
      if (a && a !== document.body) return;
      if (v.closest("[inert]") || modalOpen()) return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (v3dFull()) fullscreen3d(false);
    else close3dView();
  },
  true,
);
new MutationObserver(() => setTimeout(refresh3d)).observe(html, {
  attributes: true,
  attributeFilter: ["data-lights", "data-theme"],
});
// For the browser test: the open model (where a load shows on screen, how many are drawn).
export const _v3d = () => V3D.view;

/* ============ object sheet, size check, palette ============ */
function objSvg(it, s, o = {}) {
  const w = along(it) * s,
    h = it.h * s,
    VW = Math.max(140, w + 40),
    VH = Math.max(120, h + 44),
    x = (VW - w) / 2,
    yb = VH - 14;
  return `<svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="${esc(o.alt || typeName(it))}"><rect x="0" y="${yb}" width="${VW}" height="14" fill="var(--floor)"/>${o.limit != null ? `<line class="e-limit" x1="6" x2="${VW - 6}" y1="${yb - o.limit * s}" y2="${yb - o.limit * s}"/>` : ""}${drawItem({ job: "Job 4412", ...it }, x, yb, s, { bare: 1, boxes: o.boxes, probs: o.probs || [], limitY: o.limit != null && it.h > o.limit ? yb - o.limit * s : null, label: o.label })}</svg>`;
}
const SAMPLES = [
  ["pallet", [24, 24, 22], [40, 48, 48], [48, 50, 80], [64, 52, 80]],
  ["crate", [22, 20, 20], [36, 44, 40], [48, 50, 70], [72, 56, 78]],
];
$("#sheet").innerHTML = SAMPLES.flatMap(([t, ...ds]) =>
  ds.map(d => {
    const it = { type: t, l: d[0], w: d[1], h: d[2] };
    return `<div class="obj">${objSvg(it, 1.7)}<b>${esc(typeName(it))}</b><small>${d.join(" × ")} in</small></div>`;
  }),
)
  .concat(
    [
      ["box", [20, 16, 16]],
      ["unpal", [40, 36, 34]],
      ["stock", [46, 24, 24]],
    ].map(([t, d]) => {
      const it = { type: t, l: d[0], w: d[1], h: d[2] };
      return `<div class="obj">${objSvg(it, 1.7)}<b>${TYPES[t].name}</b><small>Any size · fits on every level and on shelves</small></div>`;
    }),
  )
  .join("");
(function () {
  const base = { type: "pallet", l: 40, w: 48, h: 48 };
  const sel = objSvg(base, 1.7, { boxes: "sel" }),
    found = objSvg(base, 1.7, { boxes: "found" });
  $("#states").innerHTML = [
    [sel, "Selected", "You tapped it; details are open"],
    [found, "Found", "Search result, glows for a few seconds"],
    [objSvg({ ...base, flag: true }, 1.7), "Needs attention", "A flag anyone can set on any item"],
    [objSvg({ ...base, h: 72 }, 1.7, { probs: ["x"], limit: 60 }), "Doesn't fit", "72 in tall on a 60 in level"],
  ]
    .map(([s, b, sm]) => `<div class="obj">${s}<b>${b}</b><small>${sm}</small></div>`)
    .join("");
})();
$("#ckType").innerHTML = Object.entries(TYPES)
  .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
  .join("");
function check() {
  const it = {
      type: $("#ckType").value,
      l: Math.max(1, +$("#ckL").value || 1),
      w: Math.max(1, +$("#ckW").value || 1),
      h: Math.max(1, +$("#ckH").value || 1),
    },
    sz = sizeOf(it),
    t = TYPES[it.type];
  // Level names (on any rack) it fits (height and the rack's depth), lowest first; then the shelves it fits.
  const fits = [
    ...new Set(
      Object.values(RACKS).flatMap(r =>
        allLevels(r)
          .filter(l => !misfit(it, l, r.depth))
          .map(l => l.name),
      ),
    ),
    ...Object.values(SHELVES)
      .filter(r => r.levels.some(l => !misfit(it, l, r.depth)))
      .map(r => r.name),
  ];
  const s = Math.min(2.2, 170 / Math.max(along(it), it.h));
  $("#ckSvg").outerHTML = objSvg(it, s, { alt: "Preview of the item" }).replace("<svg", '<svg id="ckSvg"');
  $("#ckOut").innerHTML =
    `<p style="margin:0;font:600 18px Oxanium">${esc(typeName(it))}</p><p style="margin:4px 0 0;color:var(--mist)">${along(it)} in along the rack. ${fits.length ? `Fits on: ${fits.join(", ")}.` : "Too tall or too deep for every level."}</p>${sz === "XL" && t.sized ? `<p class="legend">Oversize: bigger than Large (over 50 × 50 × 85).</p>` : ""}`;
}
["ckType", "ckL", "ckW", "ckH"].forEach(id => $("#" + id).addEventListener("input", check));
check();

/* ============ labels, scanning and moving ============ */
// Sections: a rack's bays (8 ft until its bay length is set, 4A), one 72.5 in unit on a shelf (BA:6b; sectionSpan in
// src/racks.js). "bay 3" on a rack, "unit 1" on a shelf.
const secCount = r => sectionCount(r);
const secOf = it => sectionAt(RK(it.rack), it.at + along(it) / 2);
const secWord = r => (r.shelf ? "unit" : "bay");
// The rack side or shelf a label's letter names (a shelf's letter, BA:6b).
const faceByLetter = c => [...Object.values(FACES), ...Object.values(SHELF_FACES)].find(f => f.letter === c);
// A rack's labels start R- (bays, 4A), a shelf's L-.
const locCode = (f, lvNo, n) => locCodeOf(FC(f).letter, lvNo, n, FC(f).shelf ? "L" : "R");
// The items in the warehouse are in five lists: on a rack or shelf (ITEMS), on the floor (FLOOR_LOADS, BA:4b),
// needing a spot, shipped in the last 8 days, and LOST: on a rack or shelf this app doesn't know (BA:6).
// Items an admin is deleting (9B, adminDelete): id → { it, pl: what the pick list held for it, timer }.
const DELETING = new Map();
let SHIPPED = [],
  needsSpot = [],
  FLOOR_LOADS = [],
  LOG = [];
const SC = { carry: [], multi: false, view: null, camOn: false };
// Sorts the items into their lists (all of them again, or the ones given): again whenever a shelf comes or goes.
function sortItems(all = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED]) {
  const list = [...all];
  ITEMS = [];
  LOST = [];
  FLOOR_LOADS = [];
  needsSpot = [];
  SHIPPED = [];
  list.forEach(it =>
    // Being deleted (9B): kept aside until it goes, its newest copy with it, so a change heard meanwhile can't bring it back.
    DELETING.has(it.id)
      ? (DELETING.get(it.id).it = it)
      : (it.shippedAt
          ? SHIPPED
          : onFloor(it)
            ? FLOOR_LOADS
            : !it.rack
              ? needsSpot
              : faceOfItem(it)
                ? ITEMS
                : LOST
        ).push(it),
  );
}
const findAny = id =>
  ITEMS.find(i => i.id === id) ||
  LOST.find(i => i.id === id) ||
  FLOOR_LOADS.find(i => i.id === id) ||
  SHIPPED.find(i => i.id === id) ||
  needsSpot.find(i => i.id === id);
const byCode = c =>
  ITEMS.find(i => i.code === c) ||
  LOST.find(i => i.code === c) ||
  FLOOR_LOADS.find(i => i.code === c) ||
  SHIPPED.find(i => i.code === c) ||
  needsSpot.find(i => i.code === c);
// Item labels get numbers handed out by the database, so two phones never print the same code.
function nextItemCode() {
  return Sync.takeCode(c => !!byCode(c));
}
const blankCode = k => codeFor(600000 + k);
function whereText(it) {
  if (it.shippedAt) return `shipped ${when(it.shippedAt)}`;
  if (onFloor(it)) return `${floorPlace(it)}${it.stacked ? ", stacked" : ""}`;
  if (!it.rack) return "Needs a spot";
  const f = faceOfItem(it),
    lv = levelOf(it);
  if (!f) return "No longer on the map";
  if (isShelf(f)) {
    // on a shelf (BA:6): "Shelf 1, level 2"
    const r = RK(it.rack);
    return `${r.name}, ${lvWords(lv)}${it.at + along(it) > r.len ? ", past the end of the shelf" : ""}`;
  }
  if (it.at + along(it) > RK(it.rack).len) return `${faceName(f)}, ${lvWords(lv)}, past the end of the rack`;
  return `${faceName(f)}, ${lvWords(lv)}, bay ${secOf(it)}`;
}

// ---- saving ----
// Shared data goes to the database (sync.js sends only what changed). In hand, Undo and an
// unfinished count are kept on this device, for this person only.
const LOCAL_KEY = "wm-local-v1";
function persist() {
  Sync.push({
    items: [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED],
    // A rack added on screen and marked gone (SU:3a) isn't on the plan, but its entry is sent once with the flag.
    racks: {
      ...RACKS,
      ...SHELVES,
      ...Object.fromEntries(
        Object.entries(RACK_SET)
          .filter(([id, r]) => r.gone && !RACKS[id])
          .map(([id, r]) => [id, { ...r, id }]),
      ),
    },
    pl: PL,
    counts: COUNTS,
  });
  saveLocal();
}
function saveLocal() {
  try {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        uid: Sync.uid(),
        log: LOG.filter(a => a.kind !== "delete").slice(-40),
        carry: SC.carry,
        ct: CT,
      }),
    );
  } catch (e) {}
}
function loadLocal() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
  } catch (e) {}
  if (!d || d.uid !== Sync.uid()) return;
  LOG = Array.isArray(d.log) ? d.log : [];
  SC.carry = (d.carry || []).filter(id => findAny(id));
  CT = d.ct || null;
}

// ---- changes from the database: someone else's phone, or this one catching up after being offline ----
let started = false,
  remoteLater = false,
  ADMIN = false,
  roleHeard = false, // ADMIN has been heard from the database (the first-time tour waits for it)
  planNew = false;
// The floor plan as last saved (meta/layout): { items (null = never saved: the built-in plan), rev, by, at, prev }.
// null until it's first heard from the database; editing needs its revision number.
let SAVED = null;
export function fromServer(d) {
  // Admins (set in the Firebase console) can change rack sizes and the floor plan; the database refuses everyone else.
  if ("admin" in d) {
    ADMIN = d.admin;
    roleHeard = true;
    $("#editRack").hidden = !ADMIN;
    $("#editPlan").hidden = !ADMIN;
    $("#importCard").hidden = !ADMIN;
    $("#backupCard").hidden = !ADMIN;
    $("#companyCard").hidden = !ADMIN;
    $("#longCard").hidden = !ADMIN;
    for (const c of ["#billCard", "#supCard", "#billSendCard"]) $(c).hidden = !ADMIN;
    $("#acctBills").hidden = !ADMIN;
    $("#tourAdmin").hidden = !ADMIN;
    $("#support").hidden = !ADMIN;
    renderBills();
    if (storageShown()) renderStorage(); // Give access is an admin's (UX 11)
    $("#trackCard").hidden = !ADMIN;
    $("#peopleCard").hidden = !ADMIN;
    $("#alertCard").hidden = !ADMIN;
    $("#custCard").hidden = !ADMIN;
    $("#sckCard").hidden = !ADMIN || COPY.builtInPlan;
    // Settings' admin sections (Company, People and access, Billing) and their lines in the phone's list.
    for (const k of ADMIN_SECS) $("#set-" + k).hidden = $(`#setList [data-setsec="${k}"]`).hidden = !ADMIN;
    if (!ADMIN && ADMIN_SECS.includes($("#setMain").dataset.sec)) setSection(null);
    if (!ADMIN) Editor.adminLost();
    if (!ADMIN && st.mode === "rack") {
      st.mode = "info";
      if (started) renderSide();
    }
  }
  if (d.items) {
    const all = new Map([...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED].map(i => [i.id, i]));
    d.items.forEach((doc, id) => {
      if (!doc) {
        all.delete(id);
        dropDeleting(id);
        return;
      }
      const cur = all.get(id);
      if (cur) {
        Object.keys(cur).forEach(k => {
          if (k !== "id" && !(k in doc)) delete cur[k];
        });
        Object.assign(cur, doc);
      } else all.set(id, { ...doc, id });
    });
    sortItems(all.values());
  }
  if (d.racks) {
    // The shelves' setup (BA:6) as saved now, whole (meta/racks is heard whole); shelves are built again from it below.
    SHELF_SET = Object.fromEntries(Object.entries(d.racks).filter(([, r]) => r.kind === "shelf"));
    RACK_SET = withPrinted(addedRacks(d.racks));
    Object.entries(d.racks).forEach(([id, r]) => {
      if (!r.kind && RACKS[id]) {
        RACKS[id].len = r.len;
        RACKS[id].depth = r.depth ?? null;
        if (r.bay) RACKS[id].bay = r.bay;
        else delete RACKS[id].bay;
        if (r.bayLevels) RACKS[id].bayLevels = r.bayLevels;
        else delete RACKS[id].bayLevels;
        RACKS[id].levels = r.levels;
      }
    });
    // A measured floor plan draws racks and shelves at their length and depth (BA:5a); shelves are built again.
    racksResized();
  }
  if (d.pl) {
    PL.ids = d.pl.ids.slice();
    PL.picked = d.pl.picked.filter(id => PL.ids.includes(id));
    PL.asked = { ...(d.pl.asked || {}) };
  }
  if (d.requests) REQS = d.requests;
  if (d.counts) COUNTS = d.counts;
  if (d.prints) SCK.prints = d.prints;
  if (d.printed) {
    PRINTED = d.printed;
    RACK_SET = withPrinted(RACK_SET);
    racksResized();
  }
  if (d.company) showCompany(companyOf(d.company, COPY.name));
  if ("people" in d) showPeople(d.people);
  if ("alerts" in d) ALERTS = d.alerts;
  if ("billing" in d) {
    setBilling(d.billing);
    setSupplyList(d.billing);
    suppliesChanged();
  }
  if ("people" in d || "alerts" in d) showAlerts();
  if ("customers" in d) showCustomers(d.customers);
  if (d.layout) {
    SAVED = d.layout;
    $("#editPlan").disabled = false;
    // While editing, the admin's own draft stays on screen; Save will ask whose version to keep.
    if (Editor.editing()) Editor.serverChanged(SAVED);
    else showSaved();
  }
  if (started) redrawRemote();
  checkSetup();
}
// Rack labels printed for a rack added on screen (SU:3a): from now on its letters are never given to another rack,
// even if it is deleted (its labels may be up).
function rackPrinted(F) {
  const r = F && RACKS[F.rack];
  if (!r || !r.added || PRINTED[r.id]) return;
  PRINTED = { ...PRINTED, [r.id]: true };
  r.printed = true;
  if (RACK_SET[r.id]) RACK_SET[r.id] = { ...RACK_SET[r.id], printed: true };
  Sync.markPrinted(r.id);
}
// A rack's length or depth changed: a measured floor plan draws it at its new size (the editor's draft too).
function racksResized() {
  if (Editor.editing()) Editor.refit();
  else usePlan(ITEMS_L);
}
// A floor plan saved with a new shelf on it (BA:6): the shelf gets its setup, with the next free letter (never one a
// rack side or any shelf ever had), 73 in long (in a measured plan, the size typed for it), the levels a guess.
function giveShelfLetters(plan) {
  const have = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET),
    onPlan = new Set(plan.map(i => i.id));
  for (const p of plan.filter(i => i.kind === "shelf" && !have[i.id])) {
    const letter = nextShelfLetter(DEFAULT_RACK_SETUP, SAVED_SET(), onPlan);
    if (!letter) return;
    retireFreed([letter], onPlan); // a deleted rack's letter given to a new shelf (SU:3a)
    const S = newShelf(letter);
    if (p.lengthFt > 0 && p.widthFt > 0) {
      S.len = Math.min(RACK_LEN_MAX, Math.max(24, Math.round(Math.max(p.lengthFt, p.widthFt) * 12)));
      const d = Math.round(Math.min(p.lengthFt, p.widthFt) * 12);
      if (goodDepth(d)) S.depth = d;
    }
    SHELF_SET[p.id] = S;
  }
}
// A floor plan saved with a new rack on it (SU:3a): the rack gets its setup from what Add › Rack asked (pending: by id,
// { sides: "both" | "w" | "e", len, levels }), with the next free letters, left side first. Letters held by a rack
// deleted in this same save are given back if its labels were never printed. A rack on the plan with no setup and
// nothing asked (its setup never reached the database) gets both sides, 1,200 in and 3 levels.
// A deleted rack whose letters were just given again (its labels never printed) holds them no more: marked gone, so
// going back to an older floor plan can't bring back two racks, or a rack and a shelf, with the same letters.
function retireFreed(letters, onPlan) {
  for (const [id, r] of Object.entries(RACK_SET))
    if (!onPlan.has(id) && !r.printed && !r.gone && Object.values(r.sides).some(c => letters.includes(c)))
      RACK_SET[id] = { ...r, gone: true };
}
function giveRackLetters(plan, pending = {}) {
  const onPlan = new Set(plan.map(i => i.id)),
    // built-in only: they have their letters in the code.
    builtIn = new Set(DEFAULT_RACK_SETUP.racks.map(r => r.id));
  for (const p of plan.filter(
    i => i.kind === "rack" && !builtIn.has(i.id) && (!RACK_SET[i.id] || RACK_SET[i.id].gone),
  )) {
    const old = RACK_SET[p.id], // gone, and brought back by an older floor plan: its old sides, length and levels
      a =
        pending[p.id] ||
        (old
          ? {
              sides: Object.keys(old.sides).length === 2 ? "both" : Object.keys(old.sides)[0],
              len: old.len,
              levels: old.levels.length,
            }
          : { sides: "both", len: 1200, levels: 3 }),
      want = a.sides === "both" ? ["w", "e"] : [a.sides],
      letters = nextLetters(DEFAULT_RACK_SETUP, SAVED_SET(), want.length, onPlan);
    if (!letters) return;
    retireFreed(letters, onPlan);
    RACK_SET[p.id] = newRack(Object.fromEntries(want.map((side, i) => [side, letters[i]])), a.len, a.levels);
  }
}
// The letters a floor plan being edited would give when saved (SU:3a): new racks first, in plan order, then new
// shelves, as giveRackLetters and giveShelfLetters do. { id: ["G", "H"] }; an id left out gets none (run out).
function pendingLetters(plan, pending = {}) {
  const onPlan = new Set(plan.map(i => i.id)),
    // built-in only: they have their letters in the code.
    builtIn = new Set(DEFAULT_RACK_SETUP.racks.map(r => r.id)),
    have = shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET),
    set = SAVED_SET(),
    out = {};
  for (const p of plan.filter(
    i => i.kind === "rack" && !builtIn.has(i.id) && (!RACK_SET[i.id] || RACK_SET[i.id].gone),
  )) {
    const a = pending[p.id] || { sides: "both" },
      want = a.sides === "both" ? ["w", "e"] : [a.sides],
      letters = nextLetters(DEFAULT_RACK_SETUP, set, want.length, onPlan);
    if (!letters) break;
    set[p.id] = newRack(Object.fromEntries(want.map((side, i) => [side, letters[i]])), 1200, 1);
    out[p.id] = letters;
  }
  for (const p of plan.filter(i => i.kind === "shelf" && !have[i.id])) {
    const c = nextShelfLetter(DEFAULT_RACK_SETUP, set, onPlan);
    if (!c) break;
    set[p.id] = newShelf(c);
    out[p.id] = [c];
  }
  return out;
}
// Draws the floor plan as last saved (a plan that has lost one of the racks is refused, and the one before stays).
function showSaved() {
  if (!useSaved({ items: (SAVED && SAVED.items) || DEFAULT_LAYOUT.items })) return false;
  usePlan(LAYOUT);
  planNew = true;
  return true;
}
// Someone is typing in el (with type: only in a box of that type, so a ticked checkbox doesn't stop live updates).
const typing = (el, type) => {
  const a = document.activeElement;
  return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (!type || a.type === type);
};
function redrawRemote() {
  st.dirty = true;
  DV++;
  renderFbar();
  // A rack item or a pin (FP:2) being dragged: redrawn once it is let go.
  if ((drag && drag.on) || PN.drag) {
    remoteLater = true;
    return;
  }
  remoteLater = false;
  // A shelf whose view is open here (BA:6): reached from the other side now (another admin's save), the view follows;
  // taken off the floor plan, it closes, back to the overview. (A shelf's face is its id and one letter: S1f.)
  if (st.view === "av" && st.face && !FC(st.face)) {
    const id = st.face.slice(0, -1);
    if (SHELVES[id]) {
      st.face = id + SHELVES[id].reach;
      planNew = true;
    } else shelfGone(id);
  }
  countFollowsShelf();
  rackFormFollows();
  if (planNew && st.view === "av") renderAisleHead();
  planNew = false;
  if (st.view === "av") {
    if ((st.mode === "item" || st.mode === "details") && !ITEMS.some(i => i.id === st.sel)) {
      st.mode = "info";
      st.sel = null;
    }
    drawElev();
    // The hold form (6A) keeps its cursor and what is typed: not redrawn while someone types in it (standard 23).
    if (
      st.mode !== "details" &&
      (!(st.mode === "place" || st.mode === "rack") || !typing($("#side"))) &&
      !document.activeElement?.closest?.("#side [data-holdform]")
    )
      renderSide();
  } else if (st.view === "fv") renderFloorView();
  else renderOverview();
  renderInHand();
  if (storageShown()) renderStorage();
  if (billsShown()) renderBills();
  if (!$("#scan").hidden && !typing($("#scanbox"))) renderScan();
  if (!$("#res").hidden) showRes();
  renderLabels();
  if (!$("#count").hidden && !typing($("#countbox"))) renderCount();
  if (!$("#pick").hidden && !typing($("#pickbox"))) renderPick();
  if (!$("#today").hidden) renderToday();
  if (!$("#floorDlg").hidden && !typing($("#floorbox"), "text")) renderFloor();
  // Find a spot (BA:6c review): its spots worked out again, so a shelf turned around or deleted on another phone isn't offered.
  if (!$("#spot").hidden && !typing($("#spotbox"))) renderSpotList();
}

// ---- reading codes ----
const parseCode = raw => readCode(raw, LOC_LETTERS());
// A short code typed (J201) that is both a label and an item's code is the item (BA:6b review: shelves' letters J, K,
// M, N, P, Q are item code letters too, so a code that worked before shelves still finds its item).
function parseTyped(t) {
  const p = readTyped(t, LOC_LETTERS()),
    s = String(t).trim().toUpperCase();
  return p && p.kind === "loc" && /^[0-9A-Z]{4}$/.test(s) && byCode("I-" + s) ? { kind: "item", code: "I-" + s } : p;
}
// What a rack or shelf label names now: { F, r, lv, sec, a, b }, or { err, shelf } when it is out of date. A deleted
// shelf's letter is still read (BA:6b): its labels may still be up.
function locInfo(p) {
  const F = faceByLetter(p.letter);
  if (!F)
    return Object.values(shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)).some(s => s.letter === p.letter)
      ? {
          shelf: true,
          err: `The shelf with the letter ${p.letter} isn't on the floor plan any more. Take its labels down.`,
        }
      : Object.values(RACK_SET).some(r => r.printed && Object.values(r.sides).includes(p.letter))
        ? { err: `Aisle ${p.letter}'s rack isn't on the floor plan any more. Take its labels down.` }
        : { err: `There is no aisle ${p.letter}.` };
  const r = RK(F.rack),
    shelf = !!r.shelf,
    lv = levelsIn(r, p.sec)[p.lvl - 1], // that bay's level (4A: a bay may have its own)
    n = secCount(r),
    w = secWord(r);
  // A rack's 8 ft section label (L-A2-03) scanned once its bay length is set (4A): its numbers mean other places now.
  // Typed, a code is what the label there says now.
  if (!shelf && p.pre === "L" && !p.typed && bayOf(r))
    return { err: `This label is out of date: ${faceName(F.id)} has bays now. Print new labels for it.` };
  if (!lv)
    return {
      shelf,
      err: `${ownBays(r).includes(p.sec) ? `Bay ${p.sec} of ${r.name}` : r.name} no longer has a level ${p.lvl}. Print new labels for ${faceName(F.id)}.`,
    };
  if (p.sec < 1 || p.sec > n)
    return {
      shelf,
      err: `${faceName(F.id)} has ${n === 1 ? `only ${w} 1` : `${w}s 1 to ${n}`}, so ${w} ${p.sec} no longer exists. Print new labels for it.`,
    };
  return { F, r, lv, sec: p.sec, ...sectionSpan(r, p.sec) };
}
// "Aisle B, Middle level, bay 3"; "Shelf 1, level 2, unit 1" (BA:6b).
const locName = L => `${faceName(L.F.id)}, ${lvWords(L.lv)}, ${secWord(L.r)} ${L.sec}`;

// ---- finding room and moving ----
// First free spot in [a,b) on one level of one rack side, keeping 2 in between items.
// more: items not on the map yet, taking room too (an import placing its rows one after another, IW).
function freeAt(f, lvId, a, b, wd, skip = [], more = []) {
  // On a rack with bays (4A), the first one in a bay: never across an upright.
  for (const [p, q] of byBay(RK(FC(f).rack), [[a, b]])) {
    const x = freeIn(f, lvId, p, q, wd, skip, more);
    if (x != null) return x;
  }
  return null;
}
function freeIn(f, lvId, a, b, wd, skip, more) {
  const F = FC(f);
  let x = a;
  const its = (more.length ? [...ITEMS, ...more] : ITEMS)
    .filter(i => i.rack === F.rack && i.side === F.side && i.level === lvId && !skip.includes(i.id))
    .sort((p, q) => p.at - q.at);
  for (const i of its) {
    const e = i.at + along(i);
    if (e + 2 <= x) continue;
    if (i.at >= x + wd + 2) break;
    x = Math.max(x, e + 2);
  }
  return x + wd <= b ? x : null;
}
const snap = it => ({
  ...(it.shippedAt
    ? { where: "shipped", shippedAt: it.shippedAt, dock: it.dock }
    : onFloor(it)
      ? {
          where: "floor",
          floor: it.floor,
          floorNote: it.floorNote,
          seenAt: it.seenAt,
          pin: it.pin,
          stacked: !!it.stacked,
          by: it.by,
          t: it.t,
        }
      : !it.rack
        ? { where: "needsSpot" }
        : { where: "rack", rack: it.rack, side: it.side, level: it.level, at: it.at, by: it.by, t: it.t }),
  hl: (it.hist || []).length,
});
function listOf(it) {
  return ITEMS.includes(it)
    ? ITEMS
    : LOST.includes(it)
      ? LOST
      : FLOOR_LOADS.includes(it)
        ? FLOOR_LOADS
        : SHIPPED.includes(it)
          ? SHIPPED
          : needsSpot;
}
function restore(it, s) {
  if (s.hl != null && it.hist) it.hist.length = Math.min(it.hist.length, s.hl);
  const from = listOf(it);
  from.splice(from.indexOf(it), 1);
  delete it.shippedAt;
  delete it.dock;
  if (s.where === "shipped") {
    // Shipped from the floor keeps its floor letter, as one from a rack keeps its rack: where it was.
    it.shippedAt = s.shippedAt;
    it.dock = s.dock;
    SHIPPED.push(it);
    return;
  }
  if (s.where === "floor") {
    it.rack = null;
    delete it.side;
    delete it.level;
    delete it.at;
    Object.assign(it, { floor: s.floor, by: s.by, t: s.t });
    // On the floor – other (BA:4c) has a note of where; floor storage has none (null once there was one).
    // Last seen (FP:1, ADR 0014): when it was put there (t), or as it was before (Undo). The pin (FP:2): as it was
    // before, or none. Both null anywhere else, never deleted.
    if (s.floor === OTHER) {
      it.floorNote = s.floorNote;
      it.seenAt = typeof s.seenAt === "number" ? s.seenAt : s.t;
      if (s.pin != null || it.pin !== undefined) it.pin = s.pin ?? null;
    } else {
      if (it.floorNote !== undefined) it.floorNote = null;
      if (it.seenAt !== undefined) it.seenAt = null;
      if (it.pin !== undefined) it.pin = null;
    }
    if (s.stacked) it.stacked = true;
    else delete it.stacked;
    FLOOR_LOADS.push(it);
    return;
  }
  // Off the floor: floor becomes null, never deleted (ADR 0011: the database refuses an older app deleting it).
  if (it.floor !== undefined) it.floor = null;
  if (it.floorNote !== undefined) it.floorNote = null;
  if (it.seenAt !== undefined) it.seenAt = null;
  if (it.pin !== undefined) it.pin = null;
  delete it.stacked;
  if (s.where === "needsSpot") {
    it.rack = null;
    needsSpot.push(it);
  } else {
    Object.assign(it, { rack: s.rack, side: s.side, level: s.level, at: s.at, by: s.by, t: s.t });
    // Back onto a shelf deleted meanwhile (BA:6): kept apart, under Needs attention, like any item on one.
    (faceOfItem(it) ? ITEMS : LOST).push(it);
  }
}
// Racks refuse what doesn't fit (BA:4a): an item too tall, too heavy or too deep for the level, or a full section.
// The rack or shelf as it is now (a shelf is built again when another phone saves it), not as it was when L was made.
function placeItems(ids, L, lvId) {
  const placed = [],
    left = [],
    misfits = [],
    r = RK(L.r.id) || L.r,
    lv =
      levelsIn(r, sectionAt(r, L.a)).find(l => l.id === lvId) ||
      levelsIn(L.r, sectionAt(L.r, L.a)).find(l => l.id === lvId);
  ids.forEach(id => {
    const it = findAny(id);
    if (!it) return;
    if (misfit(it, lv, r.depth)) {
      misfits.push(id);
      return;
    }
    const x = freeAt(L.F.id, lvId, L.a, L.b, along(it, r), [id]);
    if (x == null) {
      left.push(id);
      return;
    }
    const from = snap(it),
      fw = whereText(it);
    restore(it, { where: "rack", rack: L.F.rack, side: L.F.side, level: lvId, at: x, by: ME(), t: Date.now() });
    addHist(it, fw, "scan");
    placed.push({ id, from });
  });
  if (placed.length) LOG.push({ kind: "move", moves: placed, t: Date.now() });
  return { placed, left, misfits };
}
// Every way items ship comes here (the pick list's Ship, a dock label scanned with items in hand or while picking).
// An item on hold (6A) is left where it is: the caller says so (heldOf).
function shipItems(ids, dock) {
  const moves = [],
    left = [],
    at = Date.now();
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || it.shippedAt || (!it.rack && !onFloor(it)) || onHold(it)) return;
    const fw = whereText(it);
    moves.push({ id, from: snap(it) });
    restore(it, { where: "shipped", shippedAt: at, dock });
    addHist(it, fw, "ship");
    left.push({ it, from: fw });
  });
  if (!moves.length) return moves;
  // The shipping record (5B, ADR 0023): kept 2 years, after the items themselves are deleted. Undo takes it back.
  // Each record is one packing slip (6A): numbered here, at once (offline too), and the number goes in each item's
  // Shipped history line, so its slip can be printed again from the item.
  const recs = shipmentsOf(left, { at, dock, by: ME(), email: Sync.email() }),
    nos = Sync.takeSlips(recs.length, at);
  recs.forEach((r, k) => {
    r.slip = nos[k];
    for (const row of r.items) {
      const h = findAny(row.id)?.hist?.at(-1);
      if (h && h.how === "ship") h.slip = r.slip;
    }
  });
  const shipments = Sync.recordShipments(recs);
  LOG.push({ kind: "ship", moves, shipments, t: at });
  SLIPS = { recs, at };
  return moves;
}
// Items among ids that are on hold (6A), to say why they didn't ship.
const heldOf = ids => ids.map(findAny).filter(onHold);
const heldWords = held =>
  held.length === 1
    ? `${itemName(held[0])} is on hold (${held[0].hold}), so it stayed. An admin releases it before it can ship.`
    : `${plural(held.length, "item is", "items are")} on hold, so they stayed. An admin releases them before they can ship.`;
// Another spot for items that did not fit: the nearest section on a level it fits (height, weight and depth), with room for the first one.
function altSpot(ids, L) {
  const it = findAny(ids[0]),
    r = L.r,
    n = secCount(r),
    // The levels of each bay (4A), the one it was meant for first.
    lvs = k =>
      levelsIn(r, k)
        .filter(l => !misfit(it, l, r.depth))
        .sort((p, q) => (p.id === L.lv.id ? -1 : 0) - (q.id === L.lv.id ? -1 : 0));
  for (let d = 0; d < n; d++)
    for (const sg of d ? [1, -1] : [1])
      for (const lv of lvs(L.sec + d * sg)) {
        const sec = L.sec + d * sg;
        if (sec < 1 || sec > n) continue;
        if (!d && lv.id === L.lv.id) continue;
        const { a, b } = sectionSpan(r, sec);
        if (freeAt(L.F.id, lv.id, a, b, along(it, r), [it.id]) != null)
          return { L: { ...L, sec, a, b, lv }, lvId: lv.id };
      }
  return null;
}
function undoLast() {
  const a = LOG.pop();
  if (!a) return;
  if (a.kind === "delete") {
    undoDelete(a.id);
    changed();
    return;
  }
  a.moves
    .slice()
    .reverse()
    .forEach(m => {
      const it = findAny(m.id);
      if (it) restore(it, m.from);
    });
  // Undo of a link deletes that one item, if it still needs a spot (placed since, it stays: the move is undone first).
  let unlink = null;
  if (a.kind === "link") {
    if (needsSpot.some(i => i.id === a.id)) unlink = a.id;
    needsSpot = needsSpot.filter(i => i.id !== a.id);
    SC.carry = SC.carry.filter(x => x !== a.id);
  }
  // A count's flags, or Not found's (FP:1): back as they were.
  if (a.flags)
    a.flags
      .slice()
      .reverse()
      .forEach(f => {
        const it = findAny(f.id);
        if (it) {
          it.flag = f.flag;
          it.note = f.note;
        }
      });
  if (a.kind === "ship") {
    Sync.dropShipments(a.shipments);
    SLIPS = null;
  }
  if (a.kind === "count") {
    (a.seen || []).forEach(x => {
      const it = findAny(x.id);
      if (it && onOther(it)) it.seenAt = x.seenAt === undefined ? null : x.seenAt;
    });
    if (a.prev) COUNTS[a.key ?? a.face] = a.prev;
    else delete COUNTS[a.key ?? a.face];
    CT = a.ct;
  }
  SC.view = {
    type: "ok",
    big: "Undone",
    text:
      a.kind === "ship" ? "Back where it was." : a.kind === "link" ? "The label is blank again." : "Back where it was.",
  };
  changed();
  if (unlink)
    deleteNeedsSpot(unlink, "That item was linked over 2 hours ago, so it can't be undone. An admin can delete it.");
}
// Deletes an item that needs a spot (Undo of a link, or Delete on the Needs a spot card). The database decides:
// the person who linked it, within 2 hours, or an admin (ADR 0009). If it refuses, the item comes back and `refused` is said.
function deleteNeedsSpot(id, refused) {
  needsSpot = needsSpot.filter(i => i.id !== id);
  SC.carry = SC.carry.filter(x => x !== id);
  if (NS.open === id) NS.open = null;
  Sync.deleteItem(id).catch(e => {
    const text =
      e && e.code === "permission-denied"
        ? refused
        : "The item couldn't be deleted. Check the connection and try again.";
    if (!$("#scan").hidden) {
      SC.view = { type: "bad", big: "Not deleted", text };
      renderScan();
    } else toast(text);
  });
  changed();
}
// Who may delete an item that needs a spot, as far as this phone can tell (the database has the last word).
const LINK_UNDO_MS = 2 * 3600000;
const mayDelete = it =>
  ADMIN || (!!it.addedBy && it.addedBy === Sync.email() && Date.now() - (it.addedAt || 0) < LINK_UNDO_MS);

// Delete for admins (9B): an admin deletes any item that hasn't shipped (shipped ones go by themselves after 60 days),
// from its details or its pop-up, asked once. It comes off this phone's map, the pick list and the customer's page at
// once, with Undo; the database delete (with its deleted note, src/sync.js deleteItem) is sent when the Undo goes, or
// at once if the page is hidden or closed first. The rules let only an admin delete a stored item; its shipping
// records, if any, stay. Workers never see the button.
const DEL_UNDO_MS = 8000;
const delItemBtn = it =>
  ADMIN && it && !it.shippedAt
    ? `<button class="btn bad" type="button" data-delitem="${esc(it.id)}">Delete item</button>`
    : "";
function adminDelete(id) {
  const it = findAny(id);
  if (!ADMIN || !it || it.shippedAt || DELETING.has(id)) return;
  if (
    !confirm(
      `Delete ${itemName(it)} (label ${labelWords(it.code)})? It comes off the map, the pick list and the customer's page, and its label becomes blank again.`,
    )
  )
    return;
  const pl = { on: PL.ids.includes(id), picked: PL.picked.includes(id), asked: PL.asked?.[id] };
  PL.ids = PL.ids.filter(x => x !== id);
  PL.picked = PL.picked.filter(x => x !== id);
  if (PL.asked) delete PL.asked[id];
  SC.carry = SC.carry.filter(x => x !== id);
  DELETING.set(id, { it, pl, timer: setTimeout(() => sendDelete(id), DEL_UNDO_MS) });
  LOG.push({ kind: "delete", id, moves: [], t: Date.now() });
  sortItems();
  if (st.sel === id) {
    st.sel = null;
    st.mode = "info";
    renderSide();
  }
  if (!$("#floorDlg").hidden && FD.ids.includes(id)) closeFloor();
  changed();
  renderInHand();
  if (!$("#pick").hidden) renderPick();
  toast(`Deleted ${itemName(it)}.`, { undo: true });
  $("#toast").dataset.del = id;
}
// Forgets a delete not sent yet: deleted on another phone meanwhile (nothing to send or put back).
function dropDeleting(id) {
  const d = DELETING.get(id);
  if (!d) return null;
  clearTimeout(d.timer);
  DELETING.delete(id);
  LOG = LOG.filter(a => !(a.kind === "delete" && a.id === id));
  // Its Undo goes too: pressed now it would undo something else.
  if ($("#toast").dataset.del === id) $("#toast").hidden = true;
  return d;
}
function sendDelete(id) {
  const d = dropDeleting(id);
  if (!d) return;
  // Refused (no longer an admin, or it shipped on another phone meanwhile): the database hands it back to the map.
  Sync.deleteItem(id).catch(e =>
    toast(
      e && e.code === "permission-denied"
        ? `${itemName(d.it)} wasn't deleted: only an admin can delete an item, and not once it has shipped.`
        : "The item couldn't be deleted. Check the connection and try again.",
    ),
  );
}
function undoDelete(id) {
  const d = dropDeleting(id);
  if (!d) return;
  if (d.pl.on && !PL.ids.includes(id)) PL.ids.push(id);
  if (d.pl.picked && !PL.picked.includes(id)) PL.picked.push(id);
  if (d.pl.asked && PL.asked) PL.asked[id] = d.pl.asked;
  sortItems([...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED, d.it]);
}
const sendAllDeletes = () => [...DELETING.keys()].forEach(sendDelete);
addEventListener("pagehide", sendAllDeletes);
document.addEventListener("visibilitychange", () => document.hidden && sendAllDeletes());
document.addEventListener("click", e => {
  const b = e.target.closest("[data-delitem]");
  if (b) adminDelete(b.dataset.delitem);
  // Add supplies (billing wave 2A) on an item's details: on its customer's bill, with its label.
  const s = e.target.closest("[data-supitem]"),
    it = s && findAny(s.dataset.supitem);
  if (it)
    openSupplies({ on: "item:" + it.id, customer: it.customer, item: it.code, what: "label " + labelWords(it.code) });
});
// The supplies price list changed (or was first heard): the Add supplies buttons come and go with it.
function suppliesChanged() {
  if (st.view === "av" && st.mode === "item") renderSide();
  if (!$("#floorDlg").hidden) renderFloor();
  if (SHIP.stop) renderShipped();
}
// How long ago, in plain words: "just now", "25 min ago", "3 hours ago", then a day and time.
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${plural(Math.floor(m / 60), "hour", "hours")} ago`;
  return when(t);
}

/* ============ Shipped (9A) ============ */
// Every customer's shipments, newest first, SHIPPED_PAGE at a time (Show older asks for more), from the shipping record
// (5B), searched by label, job, PO, customer, slip number or who shipped (src/shippedlist.js, the customer page's list),
// with Reprint slip (6A). Read only while the page shows (src/sync.js listenShipments), so the map costs no reads for it.
// A slip number typed whole that isn't among those loaded is looked up on its own (Sync.findSlip), however old.
const SHIP = { list: null, n: SHIPPED_PAGE, q: "", off: false, stop: null, found: [], asked: "" };
function listenShipments() {
  if (SHIP.stop) SHIP.stop();
  SHIP.stop = Sync.listenShipments(SHIP.n, l => {
    if (l === null) SHIP.off = true;
    else [SHIP.list, SHIP.off] = [l, false];
    renderShipped();
  });
}
function openShipped() {
  if (!SHIP.stop) listenShipments();
  renderShipped();
}
function stopShipped() {
  if (SHIP.stop) SHIP.stop();
  Object.assign(SHIP, { stop: null, list: null, n: SHIPPED_PAGE });
}
// A whole slip number typed ("ps-20261217-014" too) that the loaded list doesn't have: asked for once.
function findSlip() {
  const no = SHIP.q.trim().toUpperCase();
  if (!SLIP_RE.test(no) || SHIP.asked === no || !SHIP.list || SHIP.list.some(x => x.slip === no)) return;
  SHIP.asked = no;
  Sync.findSlip(no).then(l => {
    if (SHIP.asked !== no) return;
    SHIP.found = l;
    renderShipped();
  });
}
// Redrawn on every change while it shows; the cursor stays on the Reprint slip or Show older it was on (standard 23).
function renderShipped() {
  const L = $("#shipList"),
    had = L.contains(document.activeElement) ? document.activeElement.dataset.reprint : undefined,
    ids = new Set((SHIP.list || []).map(x => x.id)),
    all = [...(SHIP.list || []), ...SHIP.found.filter(x => !ids.has(x.id))].sort((a, b) => b.at - a.at),
    list = shippedMatches(all, SHIP.q, COMPANY.fields, true),
    more = !!SHIP.list && SHIP.list.length >= SHIP.n,
    q = SHIP.q.trim();
  $("#shipMore").hidden = !more;
  if (!SHIP.list)
    L.innerHTML = `<p class="legend">${SHIP.off ? "Couldn't load what shipped. Check the connection and open Shipped again." : "Loading…"}</p>`;
  else if (!all.length)
    L.innerHTML = `<p class="legend" id="shipNone">Nothing has shipped yet. Each time items ship (the pick list's Ship, or a dock label scanned), they're listed here for 2 years.</p>`;
  else if (!list.length)
    L.innerHTML = `<p class="legend" id="shipNone">No shipment ${more ? "shown " : ""}has “${esc(q)}”.${more ? " Tap Show older to look further back, or type a whole packing slip number." : ""}</p>`;
  else
    L.innerHTML = shippedHtml(list, { q, po: COMPANY.fields.po, reprint: true, staff: true, supplies: supplyButton });
  $("#shipFoot").textContent = all.length
    ? `Shipments from the last 2 years${more ? `, the latest ${SHIP.list.length.toLocaleString("en-US")} shown` : ""}. Shipped items leave the map after 60 days; they stay here.`
    : "";
  if (had !== undefined) $(`#shipList [data-reprint="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  findSlip();
}
$("#shipQ").addEventListener("input", e => {
  SHIP.q = e.target.value;
  if (SHIP.asked && SHIP.q.trim().toUpperCase() !== SHIP.asked) [SHIP.asked, SHIP.found] = ["", []];
  renderShipped();
});
$("#shipMore").addEventListener("click", () => {
  SHIP.n += SHIPPED_PAGE;
  listenShipments();
});
$("#shipList").addEventListener("click", e => {
  const b = e.target.closest("[data-reprint]"),
    rec = b && [...(SHIP.list || []), ...SHIP.found].find(x => x.id === b.dataset.reprint);
  if (rec) printSlips([rec]);
  // Add supplies (billing wave 2A) on a shipment: on its customer's bill, with its packing slip number.
  const s = e.target.closest("[data-supship]"),
    sh = s && [...(SHIP.list || []), ...SHIP.found].find(x => x.id === s.dataset.supship);
  if (sh)
    openSupplies({
      on: "ship:" + sh.id,
      customer: sh.customer,
      slip: sh.slip || "",
      what: sh.slip ? `packing slip ${sh.slip}` : `the shipment of ${shippedWhen(sh.at)}`,
    });
});

/* ============ the Storage report (SR) ============ */
// What each customer has in the warehouse now, for billing: a row per customer (items, square feet, longest stored);
// tapping one opens its items. The numbers are storageReport's (src/storage.js), from the phone's own lists.
const STORE = { open: new Set() };
const inWarehouse = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot];
const sqftWords = n => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const dayWords = d => (d === null ? "not known" : d === 1 ? "1 day" : `${d.toLocaleString("en-US")} days`);
// Redrawn on every change while it shows (whatever view the map is on), the cursor kept on its customer (standard 23).
const storageShown = () => !$("#settings").hidden && !$("#storePage").hidden;
function renderStorage() {
  const R = storageReport(inWarehouse()),
    box = $("#store"),
    fa = box.contains(document.activeElement) ? document.activeElement : null,
    had = fa?.dataset.stcust,
    hadAcc = fa?.dataset.stacc;
  if (!R.count) {
    box.innerHTML = `<p class="legend">Nothing is stored yet.</p>`;
    return;
  }
  const int = n => n.toLocaleString("en-US"),
    // A number and its unit: in its column on a wide screen (the unit only for screen readers there, the column
    // heading says it); on a phone the numbers wrap under the name, each with its unit.
    cell = (v, unit, cls = "") => `<span class="stc ${cls}">${v}<span class="stu"> ${unit}</span></span>`,
    lbs = (n, none) =>
      none && !n
        ? cell(none === 1 ? "Weight not entered" : `${int(none)} not entered`, "", "stmuted")
        : cell(int(n), none ? `lbs, ${int(none)} not entered` : "lbs") +
          (none ? `<small class="stnote" aria-hidden="true">${int(none)} not entered</small>` : "");
  box.innerHTML = `<p class="stsum"><b>${plural(R.count, "item", "items")}</b> · ${sqftWords(R.sqft)} sq ft · ${int(R.lbs)} lbs · ${plural(R.customers.length, "customer", "customers")}</p>
<div class="strow sthead" aria-hidden="true"><span>Customer</span><span>Items</span><span>Sq ft</span><span>Lbs</span><span>Longest stored</span></div>
<ul class="stlist">${R.customers
    .map(c => {
      const open = STORE.open.has(c.key);
      return `<li><button type="button" class="strow stcust" data-stcust="${esc(c.key)}" aria-expanded="${open}"><span class="stname"><span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span>${esc(c.name)}</span>${cell(int(c.count), c.count === 1 ? "item" : "items")}${cell(sqftWords(c.sqft), "sq ft")}<span class="stc">${lbs(c.lbs, c.noWeight)}</span>${cell(c.longest === null ? "Not known" : dayWords(c.longest), "longest stored")}</button>${stAccess(c)}${
        open
          ? `<ul class="stitems">${c.items
              .map(
                r =>
                  `<li class="strow stitem"><span class="stname">${esc(r.it.job || (r.it.unknown ? "Unknown item" : "No job"))} · ${esc(typeName(r.it))}<small>Label ${esc(r.it.code.slice(2))}${r.since ? ` · in ${dateWords(r.since)}` : ""}</small></span>${cell(`${r.it.l} × ${r.it.w} in`, "")}${cell(sqftWords(r.sqft), "sq ft")}<span class="stc">${r.lbs === null ? lbs(0, 1) : cell(int(r.lbs), "lbs")}</span>${cell(dayWords(r.days), "stored")}</li>`,
              )
              .join("")}</ul>`
          : ""
      }</li>`;
    })
    .join("")}</ul>
<div class="strow sttotal"><span class="stname">Total</span>${cell(int(R.count), "items")}${cell(sqftWords(R.sqft), "sq ft")}<span class="stc">${lbs(R.lbs, R.noWeight)}</span><span></span></div>`;
  if (had !== undefined) $(`#store [data-stcust="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  else if (hadAcc !== undefined)
    ($(`#store [data-stacc="${CSS.escape(hadAcc)}"]`) || $(`#store [data-stcust="${CSS.escape(hadAcc)}"]`))?.focus({
      preventScroll: true,
    });
}
// Give access (UX 11), admins only: under a customer's row, who of theirs can see their items, or Give access, which
// opens Settings › Customer access with the customer chosen. Not for items with no customer (they have no page).
function stAccess(c) {
  if (!ADMIN || !c.key) return "";
  const v = viewKey(c.name),
    who = CUSTS && !CUSTS.unknown ? CUSTS.list.filter(x => x.view === v).map(x => x.email) : [];
  return `<div class="stacc">${
    who.length
      ? `<small>${esc(who.join(", "))} can see this</small>`
      : `<button class="btn" type="button" data-stacc="${esc(c.key)}" data-name="${esc(c.name)}">Give access</button>`
  }</div>`;
}
function giveAccess(name) {
  showSettings(true, "settings", "people");
  fillCustPick();
  $("#cuPick").value = name;
  $("#cuMsg").textContent = "";
  $("#custCard").scrollIntoView({ block: "start" });
  $("#cuEmail").focus({ preventScroll: true });
}
// The Storage report for the Excel file's Storage sheet: each item's label, job and type in the screen's words.
function storageRows() {
  const R = storageReport(inWarehouse());
  R.customers.forEach(c =>
    c.items.forEach(r => Object.assign(r, { label: r.it.code, job: r.it.job || "", type: typeName(r.it) })),
  );
  return R;
}
$("#store").addEventListener("click", e => {
  const g = e.target.closest("[data-stacc]");
  if (g) return giveAccess(g.dataset.name);
  const b = e.target.closest("[data-stcust]");
  if (!b) return;
  const k = b.dataset.stcust;
  STORE.open.has(k) ? STORE.open.delete(k) : STORE.open.add(k);
  renderStorage();
  $(`#store [data-stcust="${CSS.escape(k)}"]`)?.focus();
});

/* ============ the Needs a spot card (overview) ============ */
// One row per item that has a label but isn't on a rack yet. Tapping a row offers Find a spot and, to whoever may, Delete.
const NS = { open: null };
function renderNeedsSpot() {
  const card = $("#nsCard"),
    list = needsSpot.slice().sort((a, b) => (b.addedAt || b.t) - (a.addedAt || a.t));
  if (NS.open && !list.some(i => i.id === NS.open)) NS.open = null;
  card.hidden = !list.length;
  $("#nsCount").textContent = list.length ? `· ${list.length}` : "";
  const had = document.activeElement && $("#nsList").contains(document.activeElement) ? document.activeElement : null,
    refocus =
      had &&
      (had.dataset.ns ? `[data-ns="${had.dataset.ns}"]` : had.dataset.nsdo ? `[data-nsdo="${had.dataset.nsdo}"]` : "");
  $("#nsList").innerHTML = list
    .map(i => {
      const open = NS.open === i.id;
      return `<li><button type="button" data-ns="${i.id}" aria-expanded="${open}"><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${i.addedAt ? `${i.hist && i.hist[0] && i.hist[0].how === "import" ? "imported" : "linked"} ${ago(i.addedAt)}` : `by ${esc(i.by)}`} · label ${esc(i.code.slice(2))}</small></button>${
        open
          ? `<div class="btns nsbtns"><button class="btn go" type="button" data-nsdo="spot">Find a spot</button><button class="btn" type="button" data-nsdo="floor">Put on the floor</button>${mayDelete(i) ? `<button class="btn" type="button" data-nsdo="del">Delete</button>` : ""}</div>`
          : ""
      }</li>`;
    })
    .join("");
  if (refocus) {
    const b = $("#nsList").querySelector(refocus);
    if (b) b.focus({ preventScroll: true });
  }
}
$("#nsList").addEventListener("click", e => {
  const row = e.target.closest("[data-ns]");
  if (row) {
    NS.open = NS.open === row.dataset.ns ? null : row.dataset.ns;
    renderNeedsSpot();
    return;
  }
  const b = e.target.closest("[data-nsdo]"),
    it = b && NS.open && findAny(NS.open);
  if (!it) return;
  if (b.dataset.nsdo === "spot") return openSpot(it.id);
  if (b.dataset.nsdo === "floor") return openFloor([it.id], "choose");
  if (!confirm(`Delete ${itemName(it)} (label ${it.code.slice(2)})? Its label becomes blank again.`)) return;
  deleteNeedsSpot(it.id, "That item was linked over 2 hours ago, so only an admin can delete it.");
  toast(`Deleted ${itemName(it)}.`);
});

// After any change: save, and redraw whatever is on screen.
function changed() {
  st.dirty = true;
  DV++;
  persist();
  if (st.view === "av") {
    drawElev();
    renderSide();
  } else if (st.view === "fv") renderFloorView();
  else renderOverview();
  renderInHand();
  if (storageShown()) renderStorage();
  if (billsShown()) renderBills();
  if (!$("#scan").hidden) renderScan();
  if (!$("#res").hidden) showRes();
  renderLabels();
  if (!$("#count").hidden) renderCount();
  if (!$("#pick").hidden) renderPick();
  if (!$("#today").hidden) renderToday();
  if (!$("#floorDlg").hidden) renderFloor();
}
// Still here? (FP:1) comes due as time passes, with no change from any phone to redraw the screen: once a minute the
// loads due are worked out again, and the screen is redrawn only when they changed, as for another phone's change
// (redrawRemote: an open form, a drag or a box being typed in is left alone, standard 23).
// Stored too long comes due the same way, so it is worked out here too.
let dueWas = null;
setInterval(() => {
  const due =
    FLOOR_LOADS.filter(i => stillHereDue(i))
      .map(i => i.id)
      .join() +
    "|" +
    [...ITEMS, ...LOST, ...FLOOR_LOADS]
      .filter(i => storedTooLong(i, TOO_LONG))
      .map(i => i.id)
      .join();
  if (dueWas !== null && due !== dueWas) redrawRemote();
  dueWas = due;
}, 60000);

// ---- what a scan does ----
let lastScan = "",
  lastScanT = 0;
function handleCode(raw, src) {
  const p = typeof raw === "object" ? raw : src === "typed" ? parseTyped(raw) : parseCode(raw);
  // With the count or pick list open (scanner closed), a scanner-gun scan ticks the list in place.
  const dlgTask = $("#scan").hidden
    ? !$("#count").hidden && CT && !CT.done
      ? "count"
      : !$("#pick").hidden
        ? "pick"
        : null
    : null;
  if (dlgTask && p && p.kind === "item") {
    const was = SC.task;
    SC.task = dlgTask;
    const done = taskItem(p.code);
    SC.task = was;
    if (done) {
      dlgTask === "count" ? renderCount() : renderPick();
      const v = SC.view;
      toast(v.big ? `${v.big}. ${v.text || ""}` : v.text);
      SC.view = null;
      return;
    }
  }
  if ($("#scan").hidden) openScan({ camera: false });
  if (p && p.code === lastScan && Date.now() - lastScanT < 2500 && src === "camera") return;
  if (p) {
    lastScan = p.code;
    lastScanT = Date.now();
  }
  try {
    navigator.vibrate && navigator.vibrate(40);
  } catch (e) {}
  if (!p) {
    SC.view = {
      type: "bad",
      big: "Not a Warehouse map label",
      text: "Scan an item label, a rack or shelf label, a floor storage label or a dock label.",
    };
    return renderScan();
  }
  if (SC.task && p.kind === "item" && taskItem(p.code)) return renderScan();
  if (SC.task === "pick" && p.kind === "dock" && pickDock(p.n)) return;
  if (p.kind === "item") onItem(p.code);
  else if (p.kind === "loc") onLoc(p);
  else if (p.kind === "floor") onFloorLabel(p.letter);
  else onDock(p.n);
}
function carryAdd(id) {
  if (SC.multi) {
    if (!SC.carry.includes(id)) SC.carry.push(id);
  } else SC.carry = [id];
  persist();
  renderInHand();
}
function onItem(code) {
  const it = byCode(code);
  if (!it) {
    SC.view = { type: "blank", code };
    return renderScan();
  }
  if (it.shippedAt) {
    SC.view = { type: "shipped", id: it.id };
    return renderScan();
  }
  const had = SC.carry.length && !SC.multi && SC.carry[0] !== it.id ? findAny(SC.carry[0]) : null;
  carryAdd(it.id);
  // Put down while it still needs a spot (UX 9): said plainly, with Carry both; anything else stays where it was.
  SC.view = !had
    ? null
    : needsSpot.some(i => i.id === had.id)
      ? { type: "putdown", had: had.id, id: it.id }
      : { type: "info", text: `You put down ${itemName(had)} (it stays where it was). Now carrying ${itemName(it)}.` };
  renderScan();
}
function onLoc(p) {
  const L = locInfo(p);
  if (L.err) {
    SC.view = { type: "bad", big: `That ${L.shelf ? "shelf" : "rack"} label is out of date`, text: L.err };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = { type: "loc", code: p.code };
    return renderScan();
  }
  doPlace(SC.carry.slice(), L, L.lv.id);
}
function doPlace(ids, L, lvId) {
  const res = placeItems(ids, L, lvId),
    Lv = { ...L, lv: levelsIn(L.r, sectionAt(L.r, L.a)).find(l => l.id === lvId) };
  SC.carry = SC.carry.filter(id => !res.placed.some(m => m.id === id));
  const done = res.placed.map(m => itemName(findAny(m.id))),
    rest = res.misfits.concat(res.left);
  SC.view = {
    type: rest.length ? (done.length ? "partial" : "problem") : "ok",
    big: done.length ? `Moved ${done.length > 1 ? plural(done.length, "item", "items") : done[0]}` : "",
    text: done.length ? `to ${locName(Lv)}.` : "",
    undo: done.length > 0,
    problem: rest.length
      ? {
          ids: rest,
          L: Lv,
          why: res.misfits.length ? misfit(findAny(rest[0]), Lv.lv, Lv.r.depth) : "",
          alt: altSpot(rest, Lv),
        }
      : null,
  };
  changed();
}
function onDock(n) {
  const d = BY["D" + n];
  if (!d) {
    SC.view = { type: "bad", big: "Unknown dock", text: `There is no dock ${n}.` };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = { type: "info", text: `Dock ${n}. To ship something, scan the item first, then this label.` };
    return renderScan();
  }
  const held = heldOf(SC.carry),
    moved = shipItems(SC.carry, n);
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  // On hold (6A): refused, and it stays in hand.
  if (!moved.length) {
    SC.view = held.length
      ? { type: "bad", big: "On hold: not shipped", text: heldWords(held) }
      : { type: "info", text: `Dock ${n}. Nothing in hand can ship.` };
    return renderScan();
  }
  SC.view = {
    type: "ok",
    big: `Shipped ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))}`,
    text: `from Dock ${n}.`,
    undo: true,
    slips: true,
    held: held.map(i => i.id),
  };
  changed();
}

// ---- on the floor (BA:4b, ADR 0011) ----
// Loads are put in floor storage by scanning the item, then its floor storage label (F-A), or with Put on the floor.
// Floor storage is known by its letter, drawn on the floor plan (kind "floor"). A load takes its length × width of it,
// unless it's stacked on another load. Full floor storage warns ("Put it there anyway"); it never refuses.
const floorStorages = () =>
  ITEMS_L.filter(o => o.kind === "floor").sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
const floorOf = code => ITEMS_L.find(o => o.kind === "floor" && o.code === code);
// "Floor A", or "Floor A · By Rack 2" when it has a name of its own.
const floorTitle = f => `Floor ${f.code}${f.name && f.name !== "Floor storage" ? ` · ${f.name}` : ""}`;
const floorLoads = (skip = []) =>
  FLOOR_LOADS.filter(i => !skip.includes(i.id)).map(i => ({
    floor: i.floor,
    l: i.l,
    w: i.w,
    stacked: !!i.stacked,
    // On the map at its pin only where it is drawn at its size (a measured plan with the building's size, FP:2).
    pinned: pinnedOf(i) && !!feetPerUnit(ITEMS_L),
  }));
const loadsOn = code => FLOOR_LOADS.filter(i => i.floor === code);
// What the floor view lays out (BA:5): every load on the floor, with when it was put there (t, its last move: ticking
// Stacked or flagging it doesn't change it), so they're laid out oldest first.
const floorLoadsAt = () =>
  FLOOR_LOADS.map(i => ({ id: i.id, floor: i.floor, l: i.l, w: i.w, stacked: !!i.stacked, t: i.t || 0 }));
// On the floor – other (BA:4c): loads set down anywhere else on the floor (by a dock, in a walkway), with a note of
// where. One printed label, F-OTHER; no size, so it never looks full. Its loads still take floor space.
const OTHER_NAME = "On the floor – other";
// Where on the floor, in words: "Floor B", or "On the floor – other: by Dock 2".
const floorPlace = it => (onOther(it) ? `${OTHER_NAME}: ${it.floorNote || "no note"}` : `Floor ${it.floor}`);
// Put on the floor, said after it's done: "on Floor B", "on the floor – other (by Dock 2)".
const putWhere = (code, note) => (code === OTHER ? `on the floor – other (${note})` : `on Floor ${code}`);
// The last notes used there: the 5 newest different notes on loads there now, from every phone.
function recentNotes() {
  const seen = new Set(),
    out = [];
  for (const i of loadsOn(OTHER).sort((a, b) => b.t - a.t)) {
    const n = cleanNote(i.floorNote),
      k = n.toLowerCase();
    if (!n || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
    if (out.length >= 5) break;
  }
  return out;
}
// The note box, "Where on the floor?", with the last notes as one-tap buttons. ctx: who handles it (scan, floor,
// count). One note box is open at a time (NOTE.ctx): what's typed in it survives a redraw, emptied too (NOTE.draft,
// null until typed in), and what's wrong with it is said under it (NOTE.err).
let NOTE = { ctx: null, draft: null, err: "" };
const noteOpen = ctx => (NOTE = { ctx, draft: null, err: "" });
function noteForm(ctx, go = "Put it here", value = "", pin = false) {
  const mine = NOTE.ctx === ctx,
    v = mine && NOTE.draft !== null ? NOTE.draft : value,
    err = mine ? NOTE.err : "",
    recent = recentNotes();
  return `<form class="form flnote" data-note="${ctx}" novalidate><label>Where on the floor?<input name="floorNote" type="text" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="by Dock 2" value="${esc(v)}"${err ? ` aria-invalid="true" aria-describedby="noteErr"` : ""}></label>${err ? `<p class="msg bad" id="noteErr" style="margin:0">${esc(err)}</p>` : ""}${
    recent.length
      ? `<p class="legend" style="margin:6px 0 0">Or tap one used lately:</p><div class="btns notes">${recent.map(n => `<button class="btn" type="button" data-notepick="${esc(n)}">${esc(n)}</button>`).join("")}</div>`
      : ""
  }<div class="btns"><button class="btn go" type="submit">${go}</button>${pin ? `<button class="btn" type="button" data-notepin>Put it here and add pin</button>` : ""}<button class="btn" type="button" data-notecancel>Cancel</button></div></form>`;
}
// A note box's answer: the note, or "" with what's wrong said under the box. A label's code isn't a note: a scanner
// gun types into the box that has the cursor and presses Enter (review 2026-12-09), so the next item scanned after
// F-OTHER would otherwise be saved as where the first one is.
function noteFrom(form, picked) {
  const raw = picked ?? form.floorNote.value,
    n = cleanNote(raw);
  NOTE.ctx = form.dataset.note;
  if (n && parseCode(n)) {
    Object.assign(NOTE, {
      draft: "",
      err: `That's a label, not where it is. Type where it is on the floor, like "by Dock 2".`,
    });
    return "";
  }
  NOTE.err = n ? "" : `Type where it is on the floor, like "by Dock 2".`;
  if (n) NOTE.draft = null;
  return n;
}
// Room in a floor storage for these items: free sq ft without them (null until the building's size is entered) and
// what they need (length × width). Items already on it don't count twice.
function floorRoom(code, ids) {
  // On a sketch floor plan no floor storage has a size (SU:3b), so nothing looks full.
  const row = floorUse(counted(ITEMS_L), floorLoads(ids)).storage.find(f => f.code === code),
    need = ids
      .map(findAny)
      .filter(Boolean)
      .reduce((t, i) => t + (i.l * i.w) / 144, 0);
  // Whole square feet, as the Space card shows them: its rounded sq ft less its rounded used.
  return {
    free: row && row.sqft !== null ? Math.round(row.sqft) - Math.round(row.used) : null,
    need: Math.round(need),
  };
}
const looksFull = r => r.free !== null && r.need > r.free;
const fullWords = (code, r) =>
  `Floor ${code} looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free, this needs ${r.need.toLocaleString("en-US")}.`;
function putOnFloor(ids, code, how, note) {
  const moves = [],
    t0 = Date.now();
  // A millisecond apart, in the order they were carried: the floor view draws them in that order (BA:5).
  ids.forEach((id, n) => {
    const it = findAny(id);
    if (!it) return; // a shipped one that came back (in hand) goes on the floor too, as on a rack
    const from = snap(it),
      fw = whereText(it);
    restore(it, { where: "floor", floor: code, floorNote: note, by: ME(), t: t0 + n });
    addHist(it, fw, how);
    moves.push({ id, from });
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  return moves;
}
// A new note for loads on the floor – other (Change note in the pop-up), written in its history like a move (it is
// one, on the floor), with who and when. Undo puts the old one back.
function setNote(ids, note) {
  const moves = [];
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onOther(it) || it.floorNote === note) return;
    const fw = whereText(it),
      now = Date.now();
    moves.push({ id, from: snap(it) });
    // Someone is looking at it: last seen now too (FP:1).
    Object.assign(it, { floorNote: note, by: ME(), t: now, seenAt: now });
    addHist(it, fw, "screen");
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  changed();
  return moves;
}
// Still here? (FP:1): someone found the load where its note says. Last seen becomes now, written in its history
// ("Still here, by Dock 2"); it isn't a move, so who moved it last and when stay. Undo puts the old last seen back.
function stillHere(ids) {
  const moves = [];
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onOther(it) || it.shippedAt) return;
    moves.push({ id, from: snap(it) });
    it.seenAt = Date.now();
    (it.hist = it.hist || []).push({
      from: whereText(it),
      to: whereText(it),
      what: it.floorNote,
      by: ME(),
      t: it.seenAt,
      how: "seen",
    });
    if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  });
  if (moves.length) LOG.push({ kind: "move", moves, t: Date.now() });
  changed();
  return moves;
}
// Not found (FP:1): flagged as Needs attention, as a count does, saying where it was looked for and when.
function notFound(id) {
  const it = findAny(id);
  if (!it || !onOther(it)) return "";
  const day = new Date().toLocaleDateString([], { month: "short", day: "numeric" });
  // Undo puts the flag and the note back as they were (the note may hold something else worth keeping).
  LOG.push({ kind: "flag", moves: [], flags: [{ id, flag: it.flag, note: it.note }], t: Date.now() });
  it.flag = true;
  it.note = `Not found ${cleanNote(it.floorNote)} on ${day}`;
  changed();
  return it.note;
}
// Stacked on another load (or not): takes no floor of its own.
function setStacked(ids, on) {
  ids.forEach(id => {
    const it = findAny(id);
    if (!it || !onFloor(it)) return;
    if (on) it.stacked = true;
    else delete it.stacked;
  });
  changed();
}
function onFloorLabel(code) {
  if (code === OTHER) {
    if (!SC.carry.length) {
      SC.view = {
        type: "info",
        text: `${OTHER_NAME}: ${plural(loadsOn(OTHER).length, "load", "loads")}. To put something here, scan the item first, then this label.`,
      };
      return renderScan();
    }
    // Asks where on the floor first (a note is required).
    noteOpen("scan");
    SC.view = { type: "floornote", ids: SC.carry.slice() };
    renderScan();
    return $('#sstate [name="floorNote"]')?.focus({ preventScroll: true });
  }
  const f = floorOf(code);
  if (!f) {
    SC.view = {
      type: "bad",
      big: "That floor storage label is out of date",
      text: `Floor ${code} isn't on the floor plan any more. Take the label down.`,
    };
    return renderScan();
  }
  if (!SC.carry.length) {
    SC.view = {
      type: "info",
      text: `${floorTitle(f)}: ${plural(loadsOn(code).length, "load", "loads")} here. To put something here, scan the item first, then this label.`,
    };
    return renderScan();
  }
  doFloor(SC.carry.slice(), code, false);
}
function doFloor(ids, code, anyway, note) {
  const r = code === OTHER ? { free: null } : floorRoom(code, ids);
  if (!anyway && looksFull(r)) {
    SC.view = { type: "floorfull", ids, code, text: fullWords(code, r) };
    return renderScan();
  }
  const moved = putOnFloor(ids, code, "scan", note);
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  SC.view = moved.length
    ? {
        type: "ok",
        big: `Put ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))} ${putWhere(code, note)}`,
        text: "",
        undo: true,
        stack: moved.map(m => m.id),
      }
    : null;
  changed();
}

// ---- the scanner sheet ----
// The page behind a pop-up doesn't scroll while it is open.
const lockPage = on => afterPaint(() => (document.body.style.overflow = on ? "hidden" : ""));
let scanOpener = null;
function openScan(o = {}) {
  Sync.refillSlips();
  const sh = $("#scan");
  if (sh.hidden) {
    scanOpener = document.activeElement;
    sh.hidden = false;
    lockPage(true);
    if (!RM.matches && !quick())
      $("#scanbox").animate(
        PHONE.matches
          ? [
              { transform: "translateY(24px)", opacity: 0 },
              { transform: "none", opacity: 1 },
            ]
          : [
              { transform: "scale(.97)", opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
        { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" },
      );
  }
  $("#multi").checked = SC.multi;
  renderScan();
  if (o.camera) camStart();
  else camUi();
  $("#scanClose").focus({ preventScroll: true });
}
function closeScan() {
  SC.task = null;
  camStop();
  $("#scan").hidden = true;
  lockPage(false);
  SC.view = null;
  if (scanOpener && scanOpener.focus) scanOpener.focus({ preventScroll: true });
}
function itemRow(it, btn) {
  return `<li><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${esc(placeText(it))} · label ${esc(it.code.slice(2))}</small></span>${btn || ""}</li>`;
}
function renderScan() {
  const el = $("#sstate"),
    v = SC.view;
  let h = "";
  if (SC.carry.length) {
    h += `<div class="inhand"><b>In hand</b>${SC.carry
      .map(id => {
        const it = findAny(id);
        return `<div class="ih"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${esc(placeText(it))}</small></span><button class="xbtn" type="button" data-putdown="${it.id}" aria-label="Put down ${esc(itemName(it))}">✕</button></div>`;
      })
      .join("")}</div>`;
  }
  if (v) {
    if (v.type === "ok" || v.type === "partial" || v.type === "problem") {
      if (v.big)
        h += `<div class="scard ok pop"><b class="big">✓ ${esc(v.big)}</b>${v.text ? `<p>${esc(v.text)}</p>` : ""}${
          v.stack && v.stack.some(id => onFloor(findAny(id)))
            ? `<label class="chk"><input type="checkbox" data-sc="stack"${v.stack.every(id => findAny(id)?.stacked) ? " checked" : ""}> Stacked on another load</label>`
            : ""
        }${v.undo || v.slips ? `<div class="btns">${v.slips && SLIPS ? `<button class="btn go" type="button" data-sc="slips">Print packing ${SLIPS.recs.length === 1 ? "slip" : `slips (${SLIPS.recs.length})`}</button>` : ""}${v.undo ? `<button class="btn" type="button" data-sc="undo">Undo</button>` : ""}</div>` : ""}</div>`;
      if (v.held && v.held.length)
        h += `<div class="scard bad pop"><b class="big">On hold: not shipped</b><p>${esc(heldWords(v.held.map(findAny).filter(Boolean)))}</p></div>`;
      const pr = v.problem;
      if (pr && findAny(pr.ids[0])) {
        const it = findAny(pr.ids[0]),
          many = pr.ids.length > 1;
        // Worked out again on every draw: the item or the level may have changed on another phone meanwhile.
        const r = RK(pr.L.r.id) || pr.L.r,
          why = it ? misfit(it, pr.L.lv, r.depth) : "",
          head = many
            ? `${pr.ids.length} items can't go in ${secWord(pr.L.r)} ${pr.L.sec}`
            : why === "deep"
              ? `${itemName(it)} is too deep for ${r.name}`
              : why
                ? `${itemName(it)} is too ${why} for ${lvWords(pr.L.lv, true)}`
                : `No room in ${secWord(pr.L.r)} ${pr.L.sec}`,
          body = many
            ? `${locName(pr.L)}: too tall, too heavy, too deep or no room for them. Scan them one at a time to see why.`
            : why === "deep"
              ? `${itemName(it)} is ${Math.min(it.l, it.w)} in on its shorter side, so it won't go in even turned; ${r.name} is ${r.depth} in deep and takes up to ${deepLimit(r.depth)} in.`
              : why === "tall"
                ? `${itemName(it)} is ${it.h} in tall; this level fits up to ${pr.L.lv.clear} in.`
                : why === "heavy"
                  ? `${itemName(it)} weighs ${it.weight.toLocaleString()} lbs; this level takes up to ${pr.L.lv.maxWeight.toLocaleString()} lbs.`
                  : `${locName(pr.L)} is full for this one (${along(it, r)} in along the ${pr.L.r.shelf ? "shelf" : "rack"}).`;
        h += `<div class="scard bad pop"><b class="big">${esc(head)}</b>
    <p>${esc(body)}</p><div class="btns">
    ${pr.alt ? `<button class="btn go" type="button" data-sc="alt">Put it in ${esc(faceName(pr.L.F.id))}, ${esc(lvWords(pr.alt.L.lv))}, ${secWord(pr.L.r)} ${pr.alt.L.sec}</button>` : ""}
    ${why === "deep" && !many ? `<button class="btn go" type="button" data-sc="spot">Find a spot</button>` : `<button class="btn" type="button" data-sc="screen">Choose on screen</button>`}</div></div>`;
      }
    } else if (v.type === "bad")
      h += `<div class="scard bad pop"><b class="big">${esc(v.big)}</b><p>${esc(v.text)}</p></div>`;
    else if (v.type === "floorfull")
      h += `<div class="scard bad pop"><b class="big">${esc(v.text)}</b><p>Put it there anyway if it fits, or choose another floor storage.</p><div class="btns"><button class="btn go" type="button" data-sc="floorany">Put it there anyway</button><button class="btn" type="button" data-sc="floorchoose">Choose another</button></div></div>`;
    else if (v.type === "floornote")
      h += `<div class="scard info pop"><b class="big">${esc(OTHER_NAME)}</b>${noteForm("scan", "Put it here", "", true)}</div>`;
    else if (v.type === "info")
      h += `<div class="scard info pop"><p>${esc(v.text)}</p>${v.undo ? `<div class="btns"><button class="btn" type="button" data-sc="undo">Undo</button></div>` : ""}</div>`;
    else if (v.type === "putdown") {
      const had = findAny(v.had),
        it = findAny(v.id);
      if (had && it)
        h += `<div class="scard info pop"><b class="big">${esc(itemName(had))} ${needsSpot.some(i => i.id === had.id) ? "still needs a spot" : "was put down"}.</b><p>${needsSpot.some(i => i.id === had.id) ? "It's back on the Needs a spot list. " : ""}Now carrying ${esc(itemName(it))}.</p><div class="btns"><button class="btn" type="button" data-sc="both">Carry both</button><button class="btn" type="button" data-sc="okay">OK</button></div></div>`;
    } else if (v.type === "pickadd") {
      const it = findAny(v.id);
      h += `<div class="scard info pop"><b class="big">${esc(itemName(it))} isn't on the pick list</b><p>${esc(placeText(it))}.</p><div class="btns"><button class="btn" type="button" data-sc="pickadd">Add it and mark it picked</button></div></div>`;
    } else if (v.type === "shipped") {
      const it = findAny(v.id);
      h += `<div class="scard info pop"><b class="big">${esc(itemName(it))} was shipped</b><p>${esc(placeText(it))}, from Dock ${it.dock}${slipOfItem(it) ? ` on packing slip ${esc(slipOfItem(it).slip)}` : ""}. If it came back, pick it up and scan where it goes.</p><div class="btns">${slipOfItem(it) ? `<button class="btn" type="button" data-sc="reslip">Print its packing slip</button>` : ""}<button class="btn" type="button" data-sc="unship">It came back: pick it up</button></div></div>`;
    } else if (v.type === "loc") {
      const L = locInfo(parseCode(v.code));
      if (L.err) h += `<div class="scard bad"><p>${esc(L.err)}</p></div>`;
      else {
        const its = ITEMS.filter(
          i => i.rack === L.F.rack && i.side === L.F.side && i.level === L.lv.id && i.at < L.b && i.at + along(i) > L.a,
        ).sort((p, q) => p.at - q.at);
        h += `<div class="scard info pop"><b class="big">${esc(locName(L))}</b><p>${its.length ? `${plural(its.length, "item", "items")} here. Pick one up to move it, or scan an item first and then this label to put it here.` : "Empty. Scan an item first, then this label, to put it here."}</p>${its.length ? `<ul>${its.map(i => itemRow(i, `<button class="btn" type="button" data-carry="${i.id}">Pick up</button>`)).join("")}</ul>` : ""}<div class="btns"><button class="btn" type="button" data-sc="show" data-code="${v.code}">Show on the ${L.r.shelf ? "shelf" : "rack"}</button></div></div>`;
      }
    } else if (v.type === "blank") {
      const last = lastLink();
      h += `<div class="scard info pop"><b class="big">Blank label ${esc(v.code.slice(2))}</b><p>This label isn't linked to anything yet. What is it on?</p>
   <form class="form" id="newForm" novalidate>${last ? `<button class="btn samelast" type="button" data-sc="samelast">↻ Same as last: ${esc(last.customer)} · ${esc(last.job)}</button>` : ""}<div class="g2"><label>Customer<input name="customer" list="dlCust" autocomplete="off" maxlength="80" required></label><label>Job<input name="job" list="dlJob" autocomplete="off" maxlength="80" required></label></div><label class="chk"><input type="checkbox" name="unknown"> Unknown item: fill in later</label>${fieldInputs()}<label>Type<select name="type">${Object.entries(
     TYPES,
   )
     .map(([k, t]) => `<option value="${k}">${t.name}</option>`)
     .join("")}</select></label>
   <div class="g3"><label>Length (in)<input name="l" type="number" min="1" max="${MAX_SIZE}" value="40" inputmode="numeric"></label><label>Width (in)<input name="w" type="number" min="1" max="${MAX_SIZE}" value="48" inputmode="numeric"></label><label>Height (in)<input name="h" type="number" min="1" max="${MAX_SIZE}" value="48" inputmode="numeric"></label></div>
   ${weightBox("weight", null)}${damageInputs(null)}
   <p class="msg bad" id="newMsg" style="margin:0"></p><div class="btns"><button class="btn go" type="submit">Save and pick it up</button></div></form></div>`;
    }
  }
  // The result of the last scan comes first, then what to scan next.
  const res = h.indexOf('<div class="scard'),
    hand = res < 0 ? h : h.slice(0, res),
    out = res < 0 ? "" : h.slice(res),
    done = v && /^(ok|partial|problem)$/.test(v.type);
  const next =
    v && v.type === "floornote"
      ? ""
      : SC.carry.length
        ? `<p class="prompt">${SC.multi ? "Scan more items, or where they go." : "Now scan where it goes."}</p>`
        : v && v.type === "blank"
          ? ""
          : `<p class="prompt">${SC.task ? taskPrompt() : done ? "Next: scan another item." : "Scan an item, a rack or shelf label, a floor storage label or a dock label."}</p>`;
  h = taskBar() + (done ? out + next + bestSpotCard() + hand : next + bestSpotCard() + hand + out);
  el.innerHTML = h;
  renderInHand();
}
// Best spot (UX 3): with one item in hand (Move several off), the first spot Find a spot would offer, worked out again on
// every draw (standard 27). Not while counting or picking, on a blank label's form, or over a card that already offers one.
function bestSpotFor() {
  const v = SC.view;
  if (SC.carry.length !== 1 || SC.multi || SC.task || (v && /^(blank|floornote|problem|partial)$/.test(v.type)))
    return null;
  const it = findAny(SC.carry[0]);
  if (!it || it.shippedAt) return null;
  return findSpots(dimsOf(it), { n: 1, skip: [it.id] }).list[0] || null;
}
function bestSpotCard() {
  const s = bestSpotFor();
  if (!s) return "";
  const name = s.r.shelf
    ? `${s.r.name} · ${lvWords(s.lv)} · unit ${s.sec}`
    : `${faceName(s.F.id)} · ${lvWords(s.lv)} · bay ${s.sec}`;
  return `<div class="scard best" id="bestSpot"><div class="bestrow"><span><b>Best spot: ${esc(name)}</b><small>${s.head ? `${s.head} in to spare above` : "Fits the height exactly"} · ${esc(s.r.shelf ? cap1(shelfReachWords(s.r)) : whereWords({ rack: s.F.rack, at: s.a, l: s.b - s.a, w: s.b - s.a }))}</small></span><button class="btn go" type="button" data-sc="best">Show</button></div><small>Or scan any rack, shelf or floor storage label.</small></div>`;
}
// The last customer and job a blank label was linked to on this phone (UX 1): Same as last.
const LAST_LINK = "ns-lastlink";
function lastLink() {
  try {
    const d = JSON.parse(localStorage.getItem(LAST_LINK) || "null");
    return d && d.customer && d.job ? d : null;
  } catch (e) {
    return null;
  }
}
// Customer and Job suggestions (UX 1) from the items in the warehouse, on every form that names them (the blank label's,
// Add item here, Edit details): customers with how many items, and the typed customer's jobs first.
function fillNameLists(cust) {
  const all = inWarehouse(),
    count = new Map(),
    jobs = new Map(),
    c = String(cust || "")
      .trim()
      .toLowerCase();
  for (const i of all) {
    if (i.customer) count.set(i.customer, (count.get(i.customer) || 0) + 1);
    if (!i.job) continue;
    const mine = !c || (i.customer || "").toLowerCase() === c;
    const k = i.job,
      j = jobs.get(k) || { n: 0, mine: false, cust: i.customer || "" };
    j.n++;
    j.mine = j.mine || mine;
    jobs.set(k, j);
  }
  const opt = (v, l) => `<option value="${esc(v)}" label="${esc(l)}"></option>`;
  $("#dlCust").innerHTML = [...count]
    .sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))
    .map(([k, n]) => opt(k, plural(n, "item", "items")))
    .join("");
  const mine = [...jobs].filter(([, j]) => j.mine);
  $("#dlJob").innerHTML = (mine.length ? mine : [...jobs])
    .sort((p, q) => q[1].n - p[1].n || p[0].localeCompare(q[0]))
    .map(([k, j]) => opt(k, `${j.cust ? j.cust + " · " : ""}${plural(j.n, "item", "items")}`))
    .join("");
}
const custBoxOf = el => el.form?.customer || (el.id === "pJob" ? $("#pCust") : null);
document.addEventListener("focusin", e => {
  const t = e.target;
  if (t.list && (t.list.id === "dlCust" || t.list.id === "dlJob"))
    fillNameLists(t.list.id === "dlJob" ? custBoxOf(t)?.value : "");
});
function renderInHand() {
  const pb = $("#pickOv");
  if (pb) {
    pb.textContent =
      (PL.ids.length ? `Pick list · ${PL.ids.filter(id => !findAny(id)?.shippedAt).length}` : "Pick list") +
      (REQS.length ? ` · ${plural(REQS.length, "request", "requests")}` : "");
    pb.classList.toggle("hasreq", REQS.length > 0);
  }
  const n = SC.carry.length,
    b = $("#inhand");
  b.classList.toggle("on", n > 0);
  b.textContent = n
    ? `In hand: ${n === 1 ? itemName(findAny(SC.carry[0]) || { job: "" }) : plural(n, "item", "items")}`
    : "";
  $("#scanFab").textContent = n ? `Scan · ${n} in hand` : "Scan";
}
// Sample rack labels: one section with room and one that is full, so both outcomes can be tried.

// ---- camera ----
const Cam = { stream: null, timer: 0, det: null, busy: false, cv: null, torch: false };
function camNote(t) {
  $("#camNote").textContent = t || "";
}
function camUi() {
  $("#cam").classList.toggle("off", !SC.camOn);
  // Light (the torch) only over a running camera that has one: never beside "No camera found" (QA item 17).
  $("#torch").hidden = !SC.camOn || !Cam.torch;
  $("#camToggle").textContent = SC.camOn ? "Stop camera" : "Start camera";
  if (!SC.camOn && !$("#camNote").textContent) camNote("Camera is off. Start it, type a code, or use a scanner gun.");
}
async function camStart() {
  if (SC.camOn) return;
  camNote("Starting the camera…");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camNote("This browser can't use the camera here. Type the code, or open the site in Chrome or Safari.");
    return camUi();
  }
  try {
    Cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (e) {
    camNote(
      e && e.name === "NotAllowedError"
        ? "Camera access is blocked. Allow the camera for this site in your browser settings, or type the code."
        : e && e.name === "NotFoundError"
          ? "No camera found. Type the code instead."
          : "The camera couldn't start here. Type the code instead.",
    );
    return camUi();
  }
  if ($("#scan").hidden) {
    camStop();
    return;
  }
  const v = $("#video");
  v.srcObject = Cam.stream;
  try {
    await v.play();
  } catch (e) {}
  SC.camOn = true;
  camNote("");
  camUi();
  if (!Cam.det && "BarcodeDetector" in window) {
    try {
      const f = await BarcodeDetector.getSupportedFormats();
      if (f.includes("qr_code")) Cam.det = new BarcodeDetector({ formats: ["qr_code"] });
    } catch (e) {}
  }
  if (!Cam.det && !window.jsQR)
    import("jsqr")
      .then(m => {
        window.jsQR = m.default;
      })
      .catch(() => camNote("The code reader couldn't load. Check the connection, or type the code."));
  const tr = Cam.stream.getVideoTracks()[0],
    caps = tr && tr.getCapabilities ? tr.getCapabilities() : {};
  Cam.torch = !!caps.torch;
  camUi();
  clearInterval(Cam.timer);
  Cam.timer = setInterval(scanFrame, 125);
}
function camStop() {
  clearInterval(Cam.timer);
  Cam.timer = 0;
  if (Cam.stream) {
    Cam.stream.getTracks().forEach(t => t.stop());
    Cam.stream = null;
  }
  const v = $("#video");
  v.srcObject = null;
  SC.camOn = false;
  Cam.torch = false;
  $("#torch").setAttribute("aria-pressed", "false");
  camNote("");
  camUi();
}
// About 8 looks per second at the middle of the picture: quick to catch a label, easy on the battery.
async function scanFrame() {
  const v = $("#video");
  if (Cam.busy || !SC.camOn || v.readyState < 2) return;
  Cam.busy = true;
  try {
    let txt = null;
    if (Cam.det) {
      const r = await Cam.det.detect(v);
      if (r && r[0]) txt = r[0].rawValue;
    } else if (window.jsQR) {
      const vw = v.videoWidth,
        vh = v.videoHeight,
        side = Math.min(vw, vh) * 0.8,
        N = 420;
      if (!Cam.cv) {
        Cam.cv = document.createElement("canvas");
        Cam.cv.width = Cam.cv.height = N;
        Cam.cx = Cam.cv.getContext("2d", { willReadFrequently: true });
      }
      Cam.cx.drawImage(v, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, N, N);
      const im = Cam.cx.getImageData(0, 0, N, N),
        r = window.jsQR(im.data, N, N, { inversionAttempts: "dontInvert" });
      if (r) txt = r.data;
    }
    if (txt) handleCode(txt, "camera");
  } catch (e) {
  } finally {
    Cam.busy = false;
  }
}
$("#torch").addEventListener("click", async () => {
  const b = $("#torch"),
    on = b.getAttribute("aria-pressed") !== "true",
    tr = Cam.stream && Cam.stream.getVideoTracks()[0];
  if (!tr) return;
  try {
    await tr.applyConstraints({ advanced: [{ torch: on }] });
    b.setAttribute("aria-pressed", String(on));
  } catch (e) {}
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && SC.camOn) {
    camStop();
    SC.resume = true;
  } else if (!document.hidden && SC.resume && !$("#scan").hidden) {
    SC.resume = false;
    camStart();
  }
});

// ---- scanner events ----
$("#scanTop").addEventListener("click", () => openScan({ camera: true }));
$("#scanFab").addEventListener("click", () => openScan({ camera: true }));
$("#inhand").addEventListener("click", () => openScan({ camera: true }));
$("#scanClose").addEventListener("click", closeScan);
$("#scan").addEventListener("click", e => {
  if (e.target.id === "scan") closeScan();
});
$("#camToggle").addEventListener("click", () => (SC.camOn ? camStop() : camStart()));
$("#multi").addEventListener("change", e => {
  SC.multi = e.target.checked;
  if (!SC.multi && SC.carry.length > 1) SC.carry = SC.carry.slice(-1);
  persist();
  renderScan();
});
$("#codeForm").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("#codeIn").value;
  if (!v.trim()) return;
  $("#codeIn").value = "";
  handleCode(v, "typed");
});
$("#scanbox").addEventListener("click", e => {
  const t = e.target;
  const pd = t.closest("[data-putdown]");
  if (pd) {
    SC.carry = SC.carry.filter(id => id !== pd.dataset.putdown);
    SC.view = null;
    persist();
    renderScan();
    return;
  }
  const c = t.closest("[data-carry]");
  if (c) {
    carryAdd(c.dataset.carry);
    SC.view = null;
    renderScan();
    return;
  }
  const b = t.closest("[data-sc]");
  if (!b) return;
  const a = b.dataset.sc,
    v = SC.view,
    pr = v && v.problem;
  if (a === "undo") undoLast();
  if (a === "tasklist") {
    const k = SC.task;
    closeScan();
    k === "count" ? openCount() : openPick();
    return;
  }
  if (a === "pickadd" && v) {
    if (!PL.ids.includes(v.id)) PL.ids.push(v.id);
    if (!PL.picked.includes(v.id)) PL.picked.push(v.id);
    const t = pickStats();
    SC.view = { type: "ok", big: `Picked ${itemName(findAny(v.id))}`, text: `${t.picked} of ${t.n} picked.` };
    persist();
    renderScan();
    renderInHand();
    return;
  }
  if (a === "alt" && pr && pr.alt) doPlace(pr.ids, pr.alt.L, pr.alt.lvId);
  if (a === "samelast") {
    const f = $("#newForm"),
      l = lastLink();
    if (f && l) {
      f.customer.value = l.customer;
      f.job.value = l.job;
    }
  }
  if (a === "best") {
    // Worked out again now: a spot taken or a shelf turned on another phone since the card was drawn isn't offered.
    const s = bestSpotFor(),
      id = SC.carry[0];
    if (!s) return renderScan();
    closeScan();
    st.moving = id;
    st.draft = dimsOf(findAny(id));
    showSection(s, true);
  }
  if (a === "both" && v && v.type === "putdown") {
    SC.multi = true;
    $("#multi").checked = true;
    SC.carry = [v.had, v.id].filter(id => findAny(id));
    SC.view = null;
    persist();
    renderScan();
  }
  if (a === "okay") {
    SC.view = null;
    renderScan();
  }
  if (a === "stack" && v && v.stack) {
    setStacked(v.stack, b.checked);
    $('#sstate [data-sc="stack"]')?.focus({ preventScroll: true });
  }
  if (a === "floorany" && v && v.type === "floorfull") doFloor(v.ids, v.code, true);
  if (a === "floorchoose" && v && v.type === "floorfull") {
    const ids = v.ids.filter(id => findAny(id));
    closeScan();
    openFloor(ids, "choose");
  }
  if (a === "slips" && SLIPS) printSlips(SLIPS.recs);
  if (a === "reslip" && v) {
    const rec = slipOfItem(findAny(v.id));
    if (rec) printSlips([rec]);
  }
  if (a === "unship") {
    carryAdd(v.id);
    SC.view = null;
    renderScan();
  }
  // Too deep: no level of that rack or shelf will do, so Find a spot for another.
  if (a === "spot" && pr && findAny(pr.ids[0])) {
    const id = pr.ids[0];
    closeScan();
    openSpot(id);
  }
  if (a === "screen" && pr) {
    const it = findAny(pr.ids[0]);
    closeScan();
    st.draft = dimsOf(it);
    st.moving = it.id;
    showSection(pr.L, true);
  }
  if (a === "show") {
    const L = locInfo(parseCode(b.dataset.code));
    closeScan();
    if (!L.err) showSection(L, false);
  }
});
$("#scanbox").addEventListener("submit", e => {
  if (e.target.id !== "newForm") return;
  e.preventDefault();
  const f = e.target,
    v = itemFields({ customer: f.customer.value, job: f.job.value, ...fieldsFrom(f) }, { unknown: f.unknown.checked }),
    msg = $("#newMsg");
  if (v.err) {
    msg.textContent = v.err;
    f[v.miss[0]].focus();
    return;
  }
  const d = { type: f.type.value, l: Math.round(+f.l.value), w: Math.round(+f.w.value), h: Math.round(+f.h.value) };
  if ([d.l, d.w, d.h].some(x => !(x >= 1 && x <= MAX_SIZE))) {
    msg.textContent = SIZE_ERR;
    return;
  }
  const wt = weightIn(f.weight);
  if (Number.isNaN(wt)) {
    msg.textContent = WEIGHT_ERR;
    f.weight.focus();
    return;
  }
  if (wt !== null) d.weight = wt;
  const dmg = damageIn(f);
  if (dmg === null) {
    msg.textContent = DAMAGE_ERR;
    f.damage.focus();
    return;
  }
  const it = {
    id: Sync.newId(),
    addedAt: Date.now(),
    addedBy: Sync.email(),
    code: SC.view.code,
    ...v.f,
    ...d,
    rack: null,
    flag: false,
    by: ME(),
    t: Date.now(),
    note: "",
  };
  if (dmg) {
    it.damage = dmg;
    it.hist = [damageHist(dmg)];
  }
  needsSpot.push(it);
  if (it.customer && it.job)
    try {
      localStorage.setItem(LAST_LINK, JSON.stringify({ customer: it.customer, job: it.job }));
    } catch (e) {}
  LOG.push({ kind: "link", id: it.id, moves: [], t: Date.now() });
  carryAdd(it.id);
  SC.view = {
    type: "info",
    text: `Linked label ${it.code.slice(2)} to ${itemName(it)}. Now scan where it goes.`,
    undo: true,
  };
  changed();
});
// Open the rack view at a section; optionally start "Add item here" for an item that needs a spot.
// Find a spot's Show: the aisle opens already scrolled to that bay, with it marked, so its fade-in shows the spot and
// not the start of the rack (which slid away when the fade ended, its loads looking like ones left behind).
async function showSection(L, place) {
  leaveSettings();
  const F = L.F,
    g = geo(L.r, F.side),
    x0 = g.padL + (F.side !== "e" ? L.a : L.r.len - L.b) * g.s,
    w = (L.b - L.a) * g.s,
    sc = $("#scroller"),
    G = g.at(sectionAt(L.r, L.a)), // that bay's beam heights (4A)
    li = G.lv.findIndex(l => l.id === L.lv.id),
    left = () => Math.max(0, Math.min(g.W - scW(), x0 + w / 2 - scW() / 2)),
    markIt = () => {
      sc.querySelectorAll(".secmark").forEach(e => e.remove());
      sc.querySelector("svg").insertAdjacentHTML(
        "beforeend",
        `<rect class="secmark" x="${x0}" y="${G.lim[li]}" width="${w}" height="${G.base[li] - G.lim[li]}" fill="var(--accent)" fill-opacity=".18" stroke="var(--accent)" stroke-width="3" pointer-events="none"/>`,
      );
    };
  if (st.view === "av" && st.face === F.id) {
    sc.scrollTo({ left: left() });
    syncWin();
    markIt();
  } else {
    await openFace(F.id, { left: left(), drawn: markIt });
    if (st.view !== "av" || st.face !== F.id) return;
    if (!sc.querySelector(".secmark")) markIt(); // drawn again since (more of the rack came into view)
  }
  setTimeout(() => sc.querySelectorAll(".secmark").forEach(e => e.remove()), 4000);
  if (place) {
    st.mode = "place";
    st.place = true;
    st.sel = null;
    sc.classList.add("placing");
    renderSide();
    $("#msg").className = "msg";
    $("#msg").textContent = st.moving
      ? `Pick a spot for ${findAny(st.moving) ? itemName(findAny(st.moving)) : ""}.`
      : "Pick a spot for the new item.";
  }
}

// A hand-held scanner gun types the code fast and presses Enter: treat that as a scan.
let kb = "",
  kbT = 0,
  kbS = 0;
document.addEventListener(
  "keydown",
  e => {
    const tg = e.target;
    if (tg && tg.matches && tg.matches("input,textarea,select")) return;
    const now = performance.now();
    if (e.key === "Enter") {
      if (kb.length >= 3 && (now - kbS) / kb.length < 35) {
        const p = parseCode(kb);
        if (p) {
          e.preventDefault();
          e.stopImmediatePropagation();
          kb = "";
          handleCode(p, "gun");
          return;
        }
      }
      kb = "";
      return;
    }
    if (e.key.length === 1) {
      if (now - kbT > 80) {
        kb = "";
        kbS = now;
      }
      kb += e.key;
      kbT = now;
    }
  },
  true,
);
// A label scanned with the phone's own camera opens the site with #s=CODE.
function fromLink() {
  const m = (location.hash + location.search).match(/[#&?]s=([A-Za-z0-9-]+)/);
  if (!m) return;
  try {
    history.replaceState(null, "", location.pathname);
  } catch (e) {}
  handleCode(m[1], "link");
}
addEventListener("hashchange", fromLink);

// ---- printing labels ----
const AVERY = {
  5163: { id: "5163", w: 4, h: 2, cols: 2, rows: 5, top: 0.5, left: 0.15625, dx: 4.1875, dy: 2 },
  5160: { id: "5160", w: 2.625, h: 1, cols: 3, rows: 10, top: 0.5, left: 0.1875, dx: 2.75, dy: 1 },
};
let BLANK_AT = null;
const LB = {
  what: "rack",
  face: FACES.R2w ? "R2w" : firstFace(), // GK's labels start at aisle B
  shelf: null, // the shelf's id (S1) for Shelf labels (BA:6b): its side may change, its id doesn't
  count: 10,
  tpl: "5163",
  start: 1,
  page: 0,
  one: null,
};
const hosted = () => /^https?:$/.test(location.protocol) && location.hostname !== "";
const qrText = code => (hosted() ? `${location.origin}${location.pathname}#s=${code}` : code);
const QRC = new Map();
function qrSvg(text) {
  if (QRC.has(text)) return QRC.get(text);
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount(),
    m = 3;
  let d = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!q.isDark(r, c)) {
        c++;
        continue;
      }
      let e = c;
      while (e < n && q.isDark(r, e)) e++;
      d += `M${c + m} ${r + m}h${e - c}v1h-${e - c}z`;
      c = e;
    }
  }
  const svg = `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" aria-hidden="true"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  QRC.set(text, svg);
  return svg;
}
// lv: the levels of the bay the label is for (4A).
const lvBars = (lv, no) =>
  `<span class="lvbars" aria-hidden="true">${lv.map((_, i) => `<i class="${lv.length - i === no ? "on" : ""}"></i>`).join("")}</span>`;
function labelList() {
  if (LB.one) {
    const it = findAny(LB.one);
    return it ? [itemLab(it)] : [];
  }
  if (LB.what === "rack") {
    const F = FC(LB.face);
    if (!F) return []; // no racks yet (a new copy, SU:3a)
    const r = RK(F.rack),
      n = secCount(r),
      out = [];
    // One per bay and level, of that bay's levels (4A: a bay may have its own).
    for (let s = 1; s <= n; s++)
      for (let lv = levelsIn(r, s), li = lv.length; li >= 1; li--)
        out.push({
          code: locCode(F.id, li, s),
          k: `Aisle ${F.letter} · ${r.name}`,
          big: lv[li - 1].name,
          bars: lvBars(lv, li),
          sub: `Bay ${s} of ${n}`,
          sm: locCode(F.id, li, s),
        });
    return out;
  }
  if (LB.what === "shelf") {
    // Shelf labels (BA:6b): one per unit and level, same shape as rack labels (L-J2-01), "Shelf 1 · Level 2 · Unit 1".
    const F = labShelfFace();
    if (!F) return [];
    const r = RK(F.rack),
      n = secCount(r),
      out = [];
    for (let s = 1; s <= n; s++)
      for (let li = r.levels.length; li >= 1; li--)
        out.push({
          code: locCode(F.id, li, s),
          k: `${r.name} · ${F.letter}`,
          big: r.levels[li - 1].name,
          bars: lvBars(r.levels, li),
          sub: `Unit ${s} of ${n}`,
          sm: locCode(F.id, li, s),
        });
    return out;
  }
  if (LB.what === "dock")
    // Docks from the saved floor plan: one added in the editor gets a label once it is saved.
    return LAYOUT.filter(o => o.kind === "dock").map((d, k) => ({
      code: `D-${k + 1}`,
      k: "Dock",
      big: `Dock ${k + 1}`,
      sub: "Scan an item, then this, to ship it",
      sm: `D-${k + 1}`,
    }));
  if (LB.what === "floor")
    // One label per floor storage on the floor plan (BA:4b): F-A for Floor A. Then F-OTHER (BA:4c), for anywhere
    // else on the floor: kept where people scan (by the docks).
    return [
      ...floorStorages().map(f => ({
        code: `F-${f.code}`,
        k: "Floor storage",
        big: `Floor ${f.code}`,
        sub: "Scan an item, then this, to put it here",
        sm: `F-${f.code}`,
      })),
      {
        code: `F-${OTHER}`,
        k: "On the floor",
        big: "Other",
        sub: "Scan an item, then this, then say where it is",
        sm: `F-${OTHER}`,
      },
    ];
  if (LB.what === "blank") {
    const b0 = BLANK_AT ?? Sync.blankNext();
    return Array.from({ length: Math.max(1, Math.min(300, LB.count | 0)) }, (_, k) => {
      const c = codeFor(b0 + k);
      return { code: c, k: "Warehouse map", big: c.slice(2), sub: "Scan to set up", sm: "Blank item label" };
    });
  }
  if (LB.what === "import") return lastImport().map(itemLab);
  return onFace(LB.face)
    .slice()
    .sort((a, b) => a.at - b.at)
    .map(itemLab);
}
const itemLab = it => ({
  code: it.code,
  k: it.customer || "Warehouse map",
  big: it.job.replace("Job ", ""),
  sub: typeName(it),
  sm: `Label ${it.code.slice(2)} · ${it.l}×${it.w}×${it.h} in`,
});
function pages() {
  const T = AVERY[LB.tpl],
    per = T.cols * T.rows,
    start = Math.max(1, Math.min(per, LB.start | 0)),
    slots = [...Array(start - 1).fill(null), ...labelList()],
    out = [];
  for (let i = 0; i < slots.length; i += per) out.push(slots.slice(i, i + per));
  return out;
}
function pageHtml(pg, T, live) {
  return `<div class="pg">${pg
    .map((lab, k) => {
      if (!lab) return "";
      const c = k % T.cols,
        r = Math.floor(k / T.cols);
      return `<div class="lab t${T.id}" ${live ? `role="button" tabindex="0" aria-label="Use the ${esc(lab.big)} label as a scan" ` : ""}data-code="${lab.code}" style="left:${T.left + c * T.dx}in;top:${T.top + r * T.dy}in;width:${T.w}in;height:${T.h}in"><div class="qr">${qrSvg(qrText(lab.code))}</div><div class="tx"><span class="k">${esc(lab.k)}</span><span class="big">${lab.bars || ""}${esc(lab.big)}</span><span class="sub">${esc(lab.sub)}</span><span class="sm">${esc(lab.sm)}</span></div></div>`;
    })
    .join("")}</div>`;
}
// The shelves that can have labels, by letter, and the one chosen (the first when it was deleted meanwhile).
const labShelves = () => Object.values(SHELF_FACES).sort((a, b) => a.letter.localeCompare(b.letter));
// A shelf chosen and then taken off the plan on another phone stays chosen, with no sheet (BA:6b review: switching to
// another shelf by itself would print the wrong labels).
const labShelfFace = () => (LB.shelf ? labShelves().find(f => f.rack === LB.shelf) || null : labShelves()[0] || null);
// The label sheet is drawn only once the Labels section is near the screen, so opening the page stays quick.
let labSeen = false;
function renderLabels() {
  if (!labSeen) return;
  // Racks are added and deleted on screen (SU:3a): the aisle list is filled again when it changed. An aisle chosen
  // and then taken off the plan on another phone stays chosen, with no sheet, as a shelf does (switching to another
  // aisle by itself would print, and mark printed, the wrong rack's labels).
  if (!LB.face) LB.face = firstFace();
  const sel = $("#labFace"),
    gone = LB.face && !FACES[LB.face],
    faceOpts =
      (gone
        ? `<option value="" disabled>Choose an aisle: that one's rack is no longer on the floor plan</option>`
        : "") +
      Object.values(FACES)
        .map(f => `<option value="${f.id}">${faceName(f.id)} · ${esc(RK(f.rack).name)}</option>`)
        .join("");
  if (sel.dataset.opts !== faceOpts) {
    sel.innerHTML = faceOpts;
    sel.dataset.opts = faceOpts;
  }
  sel.value = gone ? "" : LB.face || "";
  $("#labFaceL").hidden = !(LB.what === "rack" || LB.what === "items") || !!LB.one;
  // Shelves come and go (Edit floor plan, on any phone): the list is filled again only when it changed.
  const ss = $("#labShelf"),
    opts = labShelves()
      .map(f => `<option value="${f.rack}">${esc(RK(f.rack).name)} · ${f.letter}</option>`)
      .join("");
  if (ss.dataset.opts !== opts) {
    ss.innerHTML = opts;
    ss.dataset.opts = opts;
  }
  ss.value = labShelfFace() ? labShelfFace().rack : "";
  $("#labShelfL").hidden = LB.what !== "shelf" || !!LB.one;
  $("#labCountL").hidden = LB.what !== "blank" || !!LB.one;
  const T = AVERY[LB.tpl],
    list = labelList(),
    pg = pages();
  LB.page = Math.min(LB.page, Math.max(0, pg.length - 1));
  $("#labStart").max = T.cols * T.rows;
  $("#labSum").textContent = LB.one
    ? `One label for ${findAny(LB.one) ? itemName(findAny(LB.one)) : ""}. ` +
      `Pick "Start at label number" to use a spot on a partly used sheet.`
    : LB.what === "shelf" && !labShelfFace()
      ? LB.shelf
        ? "That shelf isn't on the floor plan any more. Choose another shelf."
        : "No shelves on the floor plan."
      : LB.what === "import" && !list.length
        ? "No items imported on this phone yet, or they have all shipped. Import items in Settings."
        : `${plural(list.length, "label", "labels")} on ${plural(pg.length, "sheet", "sheets")}.${LB.what === "blank" ? ` Blank labels are numbered once: next time you print, you get new numbers.` : ""}`;
  $("#pgNo").textContent = pg.length ? `Sheet ${LB.page + 1} of ${pg.length}` : "";
  $("#pgPrev").disabled = LB.page <= 0;
  $("#pgNext").disabled = LB.page >= pg.length - 1;
  $("#pgwrap").innerHTML = pg.length ? pageHtml(pg[LB.page], T, LB.what !== "blank" || !!LB.one) : "";
  fitPage();
}
function fitPage() {
  const w = $("#pgwrap"),
    p = w.querySelector(".pg");
  if (p) p.style.transform = `scale(${w.clientWidth / 816})`;
}
new ResizeObserver(fitPage).observe($("#pgwrap"));
["labWhat", "labFace", "labShelf", "labCount", "labTpl", "labStart"].forEach(id =>
  $("#" + id).addEventListener("input", () => {
    LB.one = null;
    LB.what = $("#labWhat").value;
    LB.face = $("#labFace").value || LB.face; // the aisle list is filled once the Labels section is first seen
    LB.shelf = $("#labShelf").value || LB.shelf;
    LB.count = +$("#labCount").value || 1;
    LB.tpl = $("#labTpl").value;
    LB.start = +$("#labStart").value || 1;
    LB.page = 0;
    renderLabels();
  }),
);
$("#pgPrev").addEventListener("click", () => {
  LB.page--;
  renderLabels();
});
$("#pgNext").addEventListener("click", () => {
  LB.page++;
  renderLabels();
});
$("#pgwrap").addEventListener("click", e => {
  const l = e.target.closest(".lab");
  if (l) handleCode(l.dataset.code, "preview");
});
$("#pgwrap").addEventListener("keydown", e => {
  const l = e.target.closest(".lab");
  if (l && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    handleCode(l.dataset.code, "preview");
  }
});
$("#labPrint").addEventListener("click", async () => {
  const T = AVERY[LB.tpl],
    blank = LB.what === "blank" && !LB.one;
  // Blank labels: claim their numbers first, so nobody else prints the same ones.
  if (blank) {
    const b = $("#labPrint");
    b.disabled = true;
    try {
      BLANK_AT = await Sync.reserveBlank(labelList().length);
    } catch (e) {
      toast(e && e.message ? e.message : "Couldn't get label numbers. Try again.");
      return;
    } finally {
      b.disabled = false;
    }
  }
  const pg = pages();
  if (!pg.length) return;
  printNow(pg.map(p => pageHtml(p, T, false)).join(""));
  if (LB.what === "rack" && !LB.one) rackPrinted(FC(LB.face));
  checklistPrinted();
  if (blank) {
    BLANK_AT = null;
    renderLabels();
    toast("Sent to the printer. If nothing opened, open this page in your browser to print.");
  }
});
function printNow(html) {
  $("#printArea").innerHTML = html;
  document.body.classList.add("printing");
  const done = () => {
    document.body.classList.remove("printing");
    $("#printArea").innerHTML = "";
    removeEventListener("afterprint", done);
  };
  addEventListener("afterprint", done);
  window.print();
  setTimeout(() => {
    if (document.body.classList.contains("printing")) done();
  }, 1500);
}
function printOne(id) {
  labSeen = true;
  LB.one = id;
  LB.page = 0;
  renderLabels();
  showLabels();
}

/* ============ moving in the rack view, history, quick actions, find a spot ============ */
function addHist(it, from, how) {
  (it.hist = it.hist || []).push({ from, to: whereText(it), by: ME(), t: Date.now(), how });
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
}
const HIST_MAX = 50;
function histHtml(it) {
  const H = (it.hist || []).slice().reverse();
  return `<h4 class="hh">History</h4><ul class="hist">${H.slice(0, 5)
    .map(h =>
      h.how === "details"
        ? `<li>Details changed<small>${esc(h.what || "")}${h.what ? " · " : ""}${esc(h.by)}, ${when(h.t)}</small></li>`
        : h.how === "import"
          ? `<li>Imported${h.to && h.to !== "Needs a spot" ? ` to ${esc(h.to)}` : ""}<small>from ${esc(h.from)} · ${esc(h.by)}, ${when(h.t)}</small></li>`
          : h.how === "seen"
            ? `<li>Still here, ${esc(h.what || "")}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
            : h.how === "pin"
              ? `<li>${PIN_WORDS[h.what] || "Pin moved"}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
              : h.how === "damage"
                ? `<li>${esc(damageWhat(h))}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
                : h.how === "hold"
                  ? `<li>${esc(holdWhat(h))}<small>${esc(h.by)}, ${when(h.t)}</small></li>`
                  : `<li>${h.how === "ship" ? "Shipped" : `Moved to <b>${esc(h.to)}</b>`}<small>from ${esc(h.from)} · ${esc(h.by)}, ${when(h.t)}${h.how === "scan" ? " · scanned" : ""}</small></li>`,
    )
    .join(
      "",
    )}${H.length > 5 ? `<li><small>and ${plural(H.length - 5, "earlier move", "earlier moves")}</small></li>` : ""}${H.length ? "" : `<li>Put here<small>${esc(it.by)}, ${when(it.t)}</small></li>`}</ul>`;
}
// Damaged on arrival (7A): a tick and a few words of what was damaged, on the blank label's form and in Edit details.
// The words box shows once ticked (damageToggle); it never takes the cursor on its own, so a scan can't land in it.
const DAMAGE_ERR = "Say what's damaged, or untick Damaged on arrival.";
const damageInputs = v =>
  `<label class="chk"><input type="checkbox" name="dmg"${v ? " checked" : ""}> Damaged on arrival</label><label class="dmgwhy"${v ? "" : " hidden"}>What's damaged<input name="damage" autocomplete="off" maxlength="${DAMAGE_MAX}" placeholder="Corner crushed, wrap torn" value="${esc(v || "")}"></label>`;
// The words from a form: "" when not ticked, null when ticked with nothing said.
const damageIn = f => (!f.dmg.checked ? "" : cleanDamage(f.damage.value) || null);
document.addEventListener("change", e => {
  if (e.target.name !== "dmg" || !e.target.form) return;
  const why = e.target.form.querySelector(".dmgwhy");
  if (why) why.hidden = !e.target.checked;
});
// In an item's details and a load's pop-up.
const damageBox = it =>
  it && it.damage ? `<div class="dmgbox"><b>Damaged on arrival</b> ${esc(it.damage)}</div>` : "";
// ---- hold (6A) ----
// An admin puts an item on hold with a reason (Unpaid, Damaged, Customer asked, or their own words), from the item's
// details or a load's pop-up; the pick list, Ship and dock labels leave it until an admin releases it. Everyone sees
// the box saying why; only admins see the buttons (the database refuses anyone else: keepsHold).
// HOLDF: the item whose hold form is open here, and what is typed in it (kept through a redraw from another phone).
let HOLDF = null;
const holdHist = what => ({ how: "hold", what: what || "", by: ME(), t: Date.now(), from: "", to: "" });
const holdWhat = h => (h.what ? `Put on hold: ${h.what}` : "Hold released");
function holdHtml(it) {
  if (!it || it.shippedAt) return "";
  const h = (it.hist || []).filter(x => x.how === "hold").pop(),
    box = it.hold
      ? `<div class="holdbox"><b>On hold</b> ${esc(it.hold)}${h && h.what ? `<small>${esc(h.by)}, ${when(h.t)}. It can't be picked or shipped until it is released.</small>` : ""}</div>`
      : "";
  if (!ADMIN) return box;
  if (HOLDF && HOLDF.id === it.id) {
    const reasons = [...HOLD_REASONS];
    if (it.damage && !reasons.includes(`Damaged: ${it.damage}`)) reasons[1] = cleanHold(`Damaged: ${it.damage}`);
    return `${box}<form class="form holdform" data-holdform="${esc(it.id)}" novalidate><label>Why is it on hold?<input name="hold" autocomplete="off" maxlength="${HOLD_MAX}" placeholder="Unpaid" value="${esc(HOLDF.draft)}"></label><div class="btns notes">${reasons.map(r => `<button class="btn" type="button" data-holdpick="${esc(r)}">${esc(r)}</button>`).join("")}</div><p class="msg bad" style="margin:0" aria-live="polite">${esc(HOLDF.err || "")}</p><div class="btns"><button class="btn go" type="submit">Put on hold</button><button class="btn" type="button" data-hold="cancel">Cancel</button></div></form>`;
  }
  return `${box}<div class="btns"><button class="btn${it.hold ? " go" : ""}" type="button" data-hold="${it.hold ? "release" : "open"}" data-id="${esc(it.id)}">${it.hold ? "Release hold" : "Put on hold"}</button></div>`;
}
// Draws the item's details and a load's pop-up again, wherever this item shows.
function holdRedraw(id, focus) {
  if (st.sel === id && st.mode === "item") renderSide();
  if (!$("#floorDlg").hidden && FD.mode === "load") renderFloor();
  if (!$("#pick").hidden && !typing($("#pickbox"))) renderPick();
  if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
}
function setHold(it, why) {
  if (!ADMIN || !it || it.shippedAt) return;
  it.hold = why || null; // released to null, never deleted (keepsHold)
  it.hist = it.hist || [];
  it.hist.push(holdHist(why));
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  if (why) PL.picked = PL.picked.filter(x => x !== it.id);
  HOLDF = null;
  changed();
  toast(why ? `${itemName(it)} is on hold: ${why}.` : `Released the hold on ${itemName(it)}.`);
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-hold], [data-holdpick]");
  if (!b) return;
  if (b.dataset.holdpick !== undefined) {
    const f = b.closest("form");
    f.hold.value = b.dataset.holdpick;
    HOLDF.draft = f.hold.value;
    f.querySelector('button[type="submit"]').focus({ preventScroll: true });
    return;
  }
  const id = b.dataset.id || b.closest("[data-holdform]")?.dataset.holdform || HOLDF?.id,
    it = findAny(id);
  if (b.dataset.hold === "open") HOLDF = { id, draft: "", err: "" };
  else if (b.dataset.hold === "cancel") HOLDF = null;
  else if (b.dataset.hold === "release") setHold(it, "");
  holdRedraw(
    id,
    b.dataset.hold === "open" ? "[data-holdform] [data-holdpick]" : `[data-hold][data-id="${CSS.escape(id || "")}"]`,
  );
});
document.addEventListener("input", e => {
  if (e.target.name === "hold" && e.target.form?.dataset.holdform && HOLDF) HOLDF.draft = e.target.value;
});
document.addEventListener(
  "submit",
  e => {
    const f = e.target.closest("[data-holdform]");
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    const it = findAny(f.dataset.holdform),
      why = cleanHold(f.hold.value);
    // A scanner gun types into the box with the cursor: a label's code isn't a reason (standard 22).
    if (!why || parseCode(why)) {
      HOLDF.err = why ? "That's a label, not a reason. Say why it's on hold." : "Say why it's on hold, like Unpaid.";
      holdRedraw(it.id, '[data-holdform] [name="hold"]');
      return;
    }
    setHold(it, why);
    holdRedraw(it.id, `[data-hold][data-id="${CSS.escape(it.id)}"]`);
  },
  true,
);
// Its history line: "Marked damaged: Corner crushed", or "Damage mark cleared".
const damageHist = what => ({ how: "damage", what: what || "", by: ME(), t: Date.now(), from: "", to: "" });
const damageWhat = h => (h.what ? `Marked damaged: ${h.what}` : "Damage mark cleared");
// Edit details: only the fields that changed are saved (sync.js sends just those), and the change goes in the history.
const DETAIL_NAMES = {
  customer: "customer",
  job: "job",
  po: "PO",
  itemNo: "item #",
  type: "type",
  l: "size",
  w: "size",
  h: "size",
  weight: "weight",
  note: "notes",
  unknown: "unknown",
};
// A detail's name in the history: an own field by its name now ("BOL").
const detailName = k => DETAIL_NAMES[k] || (COMPANY.fields.own.find(f => f.id === k) || { name: "details" }).name;
function saveDetails(form) {
  const it = ITEMS.find(i => i.id === st.sel),
    msg = $("#detMsg");
  if (!it) return;
  const v = itemFields(
    { customer: form.customer.value, job: form.job.value, ...fieldsFrom(form) },
    { unknown: !!it.unknown, needCustomer: !!it.customer },
  );
  if (v.err) {
    msg.textContent = v.err;
    form[v.miss[0]].focus();
    return;
  }
  const d = {
    ...v.f,
    type: form.type.value,
    l: Math.round(+form.l.value),
    w: Math.round(+form.w.value),
    h: Math.round(+form.h.value),
    note: form.note.value.trim().slice(0, 300),
  };
  if ([d.l, d.w, d.h].some(x => !(x >= 1 && x <= MAX_SIZE))) {
    msg.textContent = SIZE_ERR;
    return;
  }
  const wt = weightIn(form.weight);
  if (Number.isNaN(wt)) {
    msg.textContent = WEIGHT_ERR;
    form.weight.focus();
    return;
  }
  if (wt !== null) d.weight = wt;
  const dmg = damageIn(form);
  if (dmg === null) {
    msg.textContent = DAMAGE_ERR;
    form.damage.focus();
    return;
  }
  d.damage = dmg;
  // A bigger footprint must still fit where it stands.
  const wd = along(d, RK(it.rack));
  if (wd > along(it) && freeAt(faceOfItem(it), it.level, it.at, RK(it.rack).len, wd, [it.id]) !== it.at) {
    msg.textContent = `At ${wd} in along the ${RK(it.rack)?.shelf ? "shelf" : "rack"} it would overlap the next item or run past the end. Move it first, then change the size.`;
    return;
  }
  // Only the fields the form showed: one turned off (What you track) keeps what the item has.
  const shown = FIELD_KEYS.filter(k => form[k] && form[k].tagName === "INPUT"),
    keys = ["customer", "job", ...shown, "type", "l", "w", "h", "weight", "note", "unknown", "damage"],
    base = st.detBase && st.detBase.id === it.id ? st.detBase : it,
    changedKeys = keys.filter(
      k => (d[k] ?? "") !== (base[k] ?? "") && !(k === "po" && d.po === "" && base.po === "None"),
    );
  if (!changedKeys.length) {
    st.mode = "item";
    renderSide();
    return;
  }
  for (const k of keys) {
    if (!changedKeys.includes(k)) continue;
    if (k === "damage")
      it.damage = d.damage || null; // cleared to null, never deleted (keepsDamage)
    else if (d[k] === undefined || d[k] === "") {
      if (k === "job" || k === "po" || k === "note") it[k] = "";
      else delete it[k];
    } else it[k] = d[k];
  }
  // The damage mark has its own history line (7A), saying what was damaged; the rest are "Details changed".
  const rest = changedKeys.filter(k => k !== "damage"),
    what = [...new Set(rest.map(detailName))].join(", "),
    said = [what, changedKeys.includes("damage") && (d.damage ? "marked damaged" : "damage mark cleared")]
      .filter(Boolean)
      .join(", ");
  // An own field emptied is named in `cleared`: the database lets it go only then (keepsOwn in firestore.rules).
  const cleared = rest.filter(k => SLOTS.includes(k) && !(k in it));
  it.hist = it.hist || [];
  if (rest.length)
    it.hist.push({
      how: "details",
      what,
      by: ME(),
      t: Date.now(),
      from: "",
      to: "",
      ...(cleared.length ? { cleared } : {}),
    });
  if (changedKeys.includes("damage")) it.hist.push(damageHist(d.damage));
  if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  st.mode = "item";
  changed();
  // Changing the size or weight doesn't move it: say so if it no longer fits where it stands.
  const bad = problems(it).find(x => /^Too (tall|heavy|deep)/.test(x));
  toast(`Saved ${itemName(it)}: ${said}${rest.length ? " changed" : ""}.${bad ? ` ${bad}: move it.` : ""}`);
}
// One move from the screen: saved, written in the item's history, and undoable.
function moveTo(id, d) {
  const it = findAny(id);
  if (!it) return;
  const from = snap(it),
    fw = whereText(it);
  restore(it, { where: "rack", ...d, by: ME(), t: Date.now() });
  addHist(it, fw, "screen");
  LOG.push({ kind: "move", moves: [{ id, from }], t: Date.now() });
  SC.carry = SC.carry.filter(x => x !== id);
  if (st.view === "av" && faceOfItem(it) === st.face) {
    st.sel = id;
    st.mode = "item";
  }
  changed();
  const lv = levelOf(it);
  toast(`Moved ${itemName(it)} to ${placeText(it)}.`, {
    undo: true,
  });
}
function startMove(id) {
  const it = findAny(id);
  if (!it || st.view !== "av") return;
  closeQuick();
  st.moving = id;
  st.draft = dimsOf(it);
  st.place = true;
  st.mode = "place";
  st.sel = null;
  $("#scroller").classList.add("placing");
  drawElev();
  renderSide();
  $("#msg").className = "msg";
  $("#msg").textContent = `Point at a free spot for ${itemName(it)}.`;
}
function endMove() {
  st.moving = null;
  st.place = null;
  st.mode = "info";
  $("#scroller").classList.remove("placing");
  $("#msg").textContent = "";
}
$("#toast").addEventListener("click", e => {
  if (e.target.closest("[data-undo]") && toastUndo) {
    const f = toastUndo;
    toastUndo = null;
    f();
  } else if (e.target.closest("[data-undo]")) {
    const k = LOG.length && LOG[LOG.length - 1].kind;
    undoLast();
    SC.view = null;
    toast(
      k === "count"
        ? "Undone. The flags are cleared and the count is open again."
        : k === "ship"
          ? "Undone. Back on the rack."
          : "Undone. It is back where it was.",
    );
  }
});

// Drag an item to move it. Mouse: press and drag. Touch: press and hold, then drag (a quick swipe still scrolls).
// Hold without dragging, or right-click, for quick actions.
let drag = null,
  noClick = 0,
  noCtx = 0;
const SCR = $("#scroller");
SCR.addEventListener("pointerdown", e => {
  if (st.place || st.busy || e.button > 0) return;
  const g = e.target.closest(".it");
  if (!g) return;
  drag = {
    id: g.dataset.id,
    g,
    x0: e.clientX,
    y0: e.clientY,
    pid: e.pointerId,
    touch: e.pointerType !== "mouse",
    on: false,
    moved: false,
    last: e,
  };
  if (drag.touch)
    drag.timer = setTimeout(() => {
      if (!drag || drag.on) return;
      try {
        navigator.vibrate && navigator.vibrate(15);
      } catch (_) {}
      startDrag(drag.last);
    }, 400);
});
SCR.addEventListener("pointermove", e => {
  if (!drag || e.pointerId !== drag.pid) return;
  drag.last = e;
  const d = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
  if (!drag.on) {
    if (drag.touch) {
      if (d > 10) {
        clearTimeout(drag.timer);
        drag = null;
      }
      return;
    }
    if (d < 6) return;
    startDrag(e);
  }
  if (d > 10) drag.moved = true;
  const b = SCR.getBoundingClientRect();
  if (e.clientX < b.left + 44) SCR.scrollLeft -= 16;
  else if (e.clientX > b.right - 44) SCR.scrollLeft += 16;
  showGhost(e);
});
SCR.addEventListener(
  "touchmove",
  e => {
    if (drag && drag.on) e.preventDefault();
  },
  { passive: false },
);
function startDrag(e) {
  const it = findAny(drag.id);
  if (!it) return;
  drag.on = true;
  st.moving = drag.id;
  st.draft = dimsOf(it);
  const g = SCR.querySelector(`.it[data-id="${drag.id}"]`);
  if (g) {
    drag.g = g;
    g.classList.add("lifted");
  }
  SCR.classList.add("dragging");
  try {
    SCR.setPointerCapture(drag.pid);
  } catch (_) {}
  showGhost(e);
}
function endDrag(e, drop) {
  try {
    endDrag0(e, drop);
  } finally {
    if (remoteLater && !drag) redrawRemote();
    else ensureWin();
  }
}
function endDrag0(e, drop) {
  const d = drag;
  drag = null;
  if (!d) return;
  clearTimeout(d.timer);
  if (!d.on) return;
  noClick = Date.now();
  if (d.touch) noCtx = noClick;
  SCR.classList.remove("dragging");
  d.g.classList.remove("lifted");
  const q = drop ? placeAt(e) : null,
    gh = $("#ghost");
  if (gh) gh.innerHTML = "";
  st.moving = null;
  const m = $("#msg");
  m.className = "msg";
  m.textContent = "";
  if (d.touch && !d.moved) {
    openQuick(d.id, e.clientX, e.clientY);
    return;
  }
  if (!q) return;
  const it = findAny(d.id);
  if (q.hit) {
    m.className = "msg bad";
    m.textContent = `Can't go there: it would overlap ${itemName(q.hit)}. ${itemName(it)} stayed where it was.`;
    return;
  }
  if (q.lv.id === it.level && q.at === it.at) return;
  if (q.bad) {
    m.className = "msg bad";
    m.textContent = `Can't go there: ${q.bad.charAt(0).toLowerCase()}${q.bad.slice(1)} ${itemName(it)} stayed where it was.`;
    return;
  }
  const F = FC(st.face);
  moveTo(d.id, { rack: F.rack, side: F.side, level: q.lv.id, at: q.at });
}
SCR.addEventListener("pointerup", e => {
  if (drag && e.pointerId === drag.pid) endDrag(e, true);
});
SCR.addEventListener("pointercancel", e => {
  if (drag && e.pointerId === drag.pid) endDrag(e, false);
});
SCR.addEventListener(
  "click",
  e => {
    if (Date.now() - noClick < 400) {
      e.stopPropagation();
      e.preventDefault();
    }
  },
  true,
);
SCR.addEventListener("contextmenu", e => {
  const g = e.target.closest(".it");
  if (!g || st.place) return;
  e.preventDefault();
  if (drag || Date.now() - noCtx < 800) return;
  openQuick(g.dataset.id, e.clientX, e.clientY);
});

function openQuick(id, x, y) {
  const it = findAny(id),
    m = $("#qmenu");
  if (!it) return;
  st.sel = id;
  st.mode = "item";
  mark("sel", id);
  renderSide();
  m.dataset.id = id;
  m.innerHTML = `<p class="qh">${esc(itemName(it))}</p><button type="button" role="menuitem" data-q="move">Move</button><button type="button" role="menuitem" data-q="spot">Find a spot</button><button type="button" role="menuitem" data-q="floor">Put on the floor</button><button type="button" role="menuitem" data-q="pickup">Pick up to scan</button><button type="button" role="menuitem" data-q="flag">${it.flag ? "Clear attention flag" : "Flag needs attention"}</button><button type="button" role="menuitem" data-q="print">Print label</button><button type="button" role="menuitem" data-q="addpick">${PL.ids.includes(id) ? "Remove from pick list" : "Add to pick list"}</button>`;
  // Open beside the finger or pointer, never under it.
  m.hidden = false;
  const w = m.offsetWidth,
    h = m.offsetHeight,
    top = y - h - 16 >= 8 ? y - h - 16 : y + 16;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px";
  m.style.top = Math.max(8, Math.min(innerHeight - h - 8, top)) + "px";
  m.querySelector("button").focus({ preventScroll: true });
}
function closeQuick() {
  $("#qmenu").hidden = true;
}
$("#qmenu").addEventListener("click", e => {
  const b = e.target.closest("[data-q]");
  if (!b) return;
  e.stopPropagation();
  if (Date.now() - noCtx < 450) return;
  const id = $("#qmenu").dataset.id,
    a = b.dataset.q,
    it = findAny(id);
  closeQuick();
  if (a === "move") startMove(id);
  if (a === "spot") openSpot(id);
  if (a === "floor") openFloor([id], "choose");
  if (a === "addpick") {
    togglePick(id);
    renderSide();
  }
  if (a === "print") printOne(id);
  if (a === "pickup") {
    carryAdd(id);
    openScan({ camera: true });
  }
  if (a === "flag") {
    it.flag = !it.flag;
    if (it.flag && !it.note) it.note = "Flagged from the rack view";
    changed();
  }
});
$("#qmenu").addEventListener("keydown", e => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const b = [...$("#qmenu").querySelectorAll("button")],
    i = b.indexOf(document.activeElement);
  b[(i + (e.key === "ArrowDown" ? 1 : b.length - 1)) % b.length].focus();
});
document.addEventListener(
  "pointerdown",
  e => {
    if (!$("#qmenu").hidden && !e.target.closest("#qmenu")) closeQuick();
  },
  true,
);

// Find a spot: every section with room on a level the item fits (height, weight and the rack's or shelf's depth). Shelves first (BA:6c), then racks
// (rankSpots); best first in each: least wasted height, then on a rack closest to the docks, on a shelf its first unit.
function findSpots(d, o = {}) {
  const all = [];
  for (const F of [...Object.values(SHELF_FACES), ...Object.values(FACES)]) {
    const r = RK(F.rack),
      n = secCount(r);
    const wd = along(d, r);
    // Each bay's own levels (4A).
    for (let k = 1; k <= n; k++)
      levelsIn(r, k).forEach((lv, li) => {
        if (misfit(d, lv, r.depth)) return;
        const { a, b } = sectionSpan(r, k),
          x = freeAt(F.id, lv.id, a, b, wd, o.skip || []);
        if (x == null) return;
        const front = r.len - b,
          head = lv.clear - d.h;
        all.push({ F, r, lv, li, sec: k, a, b, x, head, front, score: head + (r.shelf ? a / 1e4 : front / 24) });
      });
  }
  return { list: rankSpots(all, o.n || 6), total: all.length };
}
const SP = { for: null, d: { type: "pallet", l: 40, w: 48, h: 48 }, list: [], warn: null };
let spotOpener = null;
function openSpot(id) {
  closeQuick();
  SP.for = id && findAny(id) ? id : null;
  SP.warn = null;
  if (SP.for) {
    const it = findAny(id);
    SP.d = dimsOf(it);
  }
  spotOpener = document.activeElement;
  $("#spot").hidden = false;
  lockPage(true);
  renderSpot();
  if (!RM.matches && !quick())
    $("#spotbox").animate(
      [
        { transform: "scale(.97)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
  $("#spotClose").focus({ preventScroll: true });
}
function closeSpot() {
  $("#spot").hidden = true;
  lockPage(false);
  if (spotOpener && spotOpener.isConnected && spotOpener.focus) spotOpener.focus({ preventScroll: true });
}
function renderSpot() {
  const it = SP.for && findAny(SP.for),
    d = SP.d,
    num = (n, l) =>
      `<label>${l} (in)<input name="${n}" type="number" min="1" max="${MAX_SIZE}" value="${d[n]}" inputmode="numeric"></label>`;
  $("#spotBody").innerHTML =
    (it
      ? `<div class="scard info"><p><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<br><small style="color:var(--mist)">${along(it)} in along the rack, ${deepOf(it, RK(it.rack)?.depth)} in front to back, ${it.h} in tall · now ${esc(placeText(it))}</small></p><div class="btns"><button class="btn" type="button" data-spotsize>Use a different size</button></div></div>`
      : `<form class="form" id="spotForm" novalidate><label>Type<select name="type">${Object.entries(TYPES)
          .map(([k, t]) => `<option value="${k}"${k === d.type ? " selected" : ""}>${t.name}</option>`)
          .join(
            "",
          )}</select></label><div class="g3">${num("l", "Length")}${num("w", "Width")}${num("h", "Height")}</div>${weightBox("weight", d.weight)}</form>`) +
    `<div id="spotList" aria-live="polite"></div>`;
  renderSpotList();
}
// Floor storage for Find a spot (BA:4c), when no rack section takes it: those with room, most free first. With none,
// every one as looking full (Put it there anyway warns first); before the building's size is entered, every one.
function spotFloors(d, it) {
  const need = Math.round((d.l * d.w) / 144),
    all = floorStorages().map(f => {
      const r = it ? floorRoom(f.code, [it.id]) : { free: floorRoom(f.code, []).free, need };
      return { f, r, full: looksFull(r) };
    }),
    room = all.filter(x => !x.full);
  const known = all.some(x => x.r.free !== null),
    list = (room.length ? room : all).sort((p, q) => (q.r.free ?? 0) - (p.r.free ?? 0));
  return { list, none: known && all.length > 0 && !room.length };
}
function spotFloorHtml(it) {
  const { list, none } = spotFloors(SP.d, it),
    words = r =>
      r.free === null
        ? noSizeWords()
        : looksFull(r)
          ? `looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free`
          : `${r.free.toLocaleString("en-US")} sq ft free`;
  return `<h4 class="hh" id="spotFloorHead">On the floor</h4><p class="rcount" style="margin:6px 0 8px">${none ? `No floor storage has room for ${it ? "it" : "this"}.` : !list.length ? "There's no floor storage on the floor plan." : list.every(x => x.r.free === null) ? (!spaceNow().sketch ? "Floor storage: how much is free shows once the building's real length and width are entered." : "Floor storage: how much is free shows on a measured floor plan.") : `Floor storage with room for ${it ? "it" : "this"}, most free first.`}</p><ul class="spots">${list
    .map(
      ({ f, r }) =>
        `<li><span><b>${esc(floorTitle(f))}</b><small>${plural(loadsOn(f.code).length, "load", "loads")} · ${words(r)}</small></span>${it ? `<button class="btn go" type="button" data-spotfloor="${f.code}">Put it here</button>` : ""}</li>${
          it && SP.warn === f.code
            ? `<li class="flwarn"><div class="scard bad"><b class="big">${esc(fullWords(f.code, r))}</b><div class="btns"><button class="btn go" type="button" data-spotfloor="${f.code}" data-anyway="1">Put it there anyway</button><button class="btn" type="button" data-spotnowarn>Cancel</button></div></div></li>`
            : ""
        }`,
    )
    .join("")}${it ? otherRow([it.id]).replace('data-fl="other"', 'data-spotfloor="OTHER"') : ""}</ul>`;
}
function renderSpotList() {
  const it = SP.for && findAny(SP.for),
    { list, total } = findSpots(SP.d, { skip: it ? [it.id] : [] });
  SP.list = list;
  if (total) SP.warn = null;
  $("#spotList").innerHTML =
    `<p class="rcount" style="margin:14px 0 8px">${total ? `${plural(total, "bay or unit has", "bays and units have")} room for ${it ? "it" : "this"}. ${list.some(s => s.r.shelf) ? "Shelves first, then racks; best first: least wasted height, then a shelf's first unit or the rack end closest to the docks." : "Best first: least wasted height, then closest to the docks."}` : [...Object.values(RACKS), ...Object.values(SHELVES)].some(r => r.levels.some(l => !misfit(SP.d, l, r.depth))) ? `No section has room for ${it ? "it" : "this size"}. Try a smaller size, or make room first.` : `No rack or shelf level takes ${it ? "it" : "this"}: too tall, too heavy or too deep for every level.`}</p>
 <ul class="spots">${list.map((s, k) => `<li><span><b>${s.r.shelf ? `${esc(s.r.name)} · ${lvWords(s.lv)} · unit ${s.sec}` : `${faceName(s.F.id)} · ${esc(lvWords(s.lv))} · bay ${s.sec}`}</b><small>${s.head ? `${s.head} in to spare above` : "Fits the height exactly"} · ${s.r.shelf ? cap1(shelfReachWords(s.r)) : whereWords({ rack: s.F.rack, at: s.a, l: s.b - s.a, w: s.b - s.a })}</small></span>${it ? `<button class="btn go" type="button" data-spot="${k}" data-do="move">Move here</button>` : ""}<button class="btn" type="button" data-spot="${k}" data-do="show">Show</button></li>`).join("")}</ul>${total ? "" : spotFloorHtml(it)}`;
}
$("#spotOv").addEventListener("click", () => openSpot(SC.carry[0] || null));
$("#spotAv").addEventListener("click", () => openSpot(st.moving || SC.carry[0] || null));
$("#spotClose").addEventListener("click", closeSpot);
$("#spot").addEventListener("click", e => {
  if (e.target.id === "spot") closeSpot();
});
$("#spotbox").addEventListener("submit", e => e.preventDefault());
$("#spotbox").addEventListener("input", e => {
  const f = e.target.form;
  if (!f || f.id !== "spotForm") return;
  const v = n => Math.max(1, Math.min(MAX_SIZE, Math.round(+f[n].value) || 1));
  const wt = weightIn(f.weight);
  SP.d = { type: f.type.value, l: v("l"), w: v("w"), h: v("h"), ...(goodWeight(wt) ? { weight: wt } : {}) };
  renderSpotList();
});
$("#spotbox").addEventListener("click", e => {
  const t = e.target;
  if (t.closest("[data-spotsize]")) {
    SP.for = null;
    renderSpot();
    return;
  }
  if (t.closest("[data-spotnowarn]")) {
    SP.warn = null;
    return renderSpotList();
  }
  // Floor storage (BA:4c): a full one warns here first; then it's put there and its pop-up opens (Stacked, Undo).
  const fb = t.closest("[data-spotfloor]");
  if (fb && SP.for && findAny(SP.for)) {
    const code = fb.dataset.spotfloor,
      id = SP.for;
    if (code !== OTHER && !fb.dataset.anyway && looksFull(floorRoom(code, [id]))) {
      SP.warn = code;
      renderSpotList();
      return $("#spotList [data-anyway]")?.focus({ preventScroll: true });
    }
    closeSpot();
    if (st.moving) endMove();
    openFloor([id], "choose");
    if (code === OTHER) {
      FD.mode = "note";
      noteOpen("floor");
      renderFloor();
      return $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
    }
    return floorPut(code, true);
  }
  const b = t.closest("[data-spot]");
  if (!b) return;
  const s = SP.list[+b.dataset.spot],
    id = SP.for;
  // Its shelf turned around or taken off the floor plan on another phone since (standard 27): the list again, not a move.
  if (!s || FC(s.F.id) !== s.F) {
    renderSpotList();
    toast("That spot changed on another phone. Choose again.");
    return;
  }
  closeSpot();
  if (b.dataset.do === "move") {
    const was = st.view === "av" ? st.face : null;
    if (st.moving) endMove();
    moveTo(id, { rack: s.F.rack, side: s.F.side, level: s.lv.id, at: s.x });
    if (was && was !== s.F.id) openFace(s.F.id, { found: id });
    return;
  }
  if (id) {
    const it = findAny(id);
    st.moving = id;
    st.draft = dimsOf(it);
  } else {
    st.moving = null;
    st.draft = { ...SP.d };
  }
  showSection(s, true);
});

/* ============ on the floor: a load's pop-up, and choosing a floor storage (BA:4b) ============ */
// A load on the floor is tapped in its floor view (BA:5), or found by search: tapping it opens this pop-up.
// mode "load": one load's menu. mode "choose": Put on the floor, choosing a floor storage for ids (or On the floor –
// other). mode "note": where on the floor – other, before putting ids there. mode "renote": Change note (BA:4c).
// FD.warn: the letter whose "looks full" warning is showing. FD.done: just put on the floor here (Undo, Stacked).
// FD.moveIt: Move it was tapped on Still here? (FP:1): the question is put away for this opening of the pop-up.
const FD = { ids: [], mode: "load", warn: null, done: null, moveIt: false };
let floorOpener = null;
function openFloor(ids, mode) {
  closeQuick();
  Object.assign(FD, { ids: ids.slice(), mode, warn: null, done: null, moveIt: false });
  if (!FD.ids.length) return;
  floorOpener = document.activeElement;
  $("#floorDlg").hidden = false;
  lockPage(true);
  renderFloor();
  if (!RM.matches && !quick())
    $("#floorbox").animate(
      [
        { transform: "scale(.97)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
  $("#floorClose").focus({ preventScroll: true });
}
function closeFloor() {
  $("#floorDlg").hidden = true;
  lockPage(false);
  if (floorOpener && floorOpener.isConnected && floorOpener.focus) floorOpener.focus({ preventScroll: true });
  // Opened from the floor view's list, redrawn since: back to that load's row.
  else if (st.view === "fv" && FD.ids[0])
    $(`#fvList [data-fload="${CSS.escape(FD.ids[0])}"]`)?.focus({ preventScroll: true });
}
function renderFloor() {
  const its = FD.ids.map(findAny).filter(Boolean),
    it = its[0];
  if (!it) return closeFloor(); // gone (deleted on another phone)
  if (FD.mode === "load" && !onFloor(it)) {
    // Moved off the floor, here or on another phone.
    $("#floorTitle").textContent = "On the floor";
    $("#floorBody").innerHTML =
      `<p class="legend">${esc(itemName(it))} isn't on the floor any more: ${esc(placeText(it))}.</p>`;
    return;
  }
  if ((FD.mode === "renote" && !onOther(it)) || (FD.mode === "note" && !its.length)) FD.mode = "load";
  const head = `<div class="scard info"><p><b>${esc(its.length > 1 ? plural(its.length, "item", "items") : itemName(it))}</b>${its.length > 1 ? "" : ` · ${esc(typeName(it))}`}<br><small style="color:var(--mist)">${its.length > 1 ? "" : `${it.l} × ${it.w} in · now ${esc(placeText(it))} · label ${esc(it.code.slice(2))}`}</small></p></div>`;
  let h = head;
  if (FD.mode === "note" || FD.mode === "renote") {
    $("#floorTitle").textContent = FD.mode === "note" ? OTHER_NAME : "Change note";
    h += noteForm(
      "floor",
      FD.mode === "note" ? "Put it here" : "Save note",
      FD.mode === "renote" ? it.floorNote : "",
      FD.mode === "note",
    );
  } else if (FD.mode === "choose") {
    $("#floorTitle").textContent = "Put on the floor";
    const all = floorStorages();
    if (!all.length)
      h += `<p class="legend">There's no floor storage on the floor plan. An admin adds one in Edit floor plan (Add › Floor storage).</p>`;
    else
      h += `<p class="rcount" style="margin:14px 0 8px">Choose the floor storage it goes in.</p><ul class="spots">${all
        .map(f => {
          const r = floorRoom(f.code, FD.ids),
            full = looksFull(r),
            n = loadsOn(f.code).length;
          return `<li><span><b>${esc(floorTitle(f))}</b><small>${plural(n, "load", "loads")} · ${r.free === null ? noSizeWords() : full ? `looks full: ${Math.max(0, r.free).toLocaleString("en-US")} sq ft free` : `${r.free.toLocaleString("en-US")} sq ft free`}</small></span><button class="btn go" type="button" data-flput="${f.code}">Put it here</button></li>${
            FD.warn === f.code
              ? `<li class="flwarn"><div class="scard bad"><b class="big">${esc(fullWords(f.code, r))}</b><div class="btns"><button class="btn go" type="button" data-flput="${f.code}" data-anyway="1">Put it there anyway</button><button class="btn" type="button" data-fl="nowarn">Cancel</button></div></div></li>`
              : ""
          }`;
        })
        .join("")}${otherRow(FD.ids)}</ul>`;
    if (!all.length) h += `<ul class="spots">${otherRow(FD.ids)}</ul>`;
  } else {
    $("#floorTitle").textContent = "On the floor";
    h += FD.done
      ? `<div class="scard ok"><b class="big">✓ ${esc(FD.done)}</b><div class="btns"><button class="btn" type="button" data-fl="undo">Undo</button></div></div>`
      : "";
    // Still here? (FP:1): not seen for 2 days. Move it puts the question away and goes to the usual move choices.
    if (stillHereDue(it) && !FD.moveIt)
      h += `<div class="scard bad stillq"><b class="big">Still here?</b><p>${esc(stillHereWords(it).replace(/^Still here\? /, ""))}. Is it still there?</p><div class="btns"><button class="btn go" type="button" data-fl="seen">Still here</button><button class="btn" type="button" data-fl="moveit">Move it</button>${it.flag && /^Not found /.test(it.note || "") ? "" : `<button class="btn" type="button" data-fl="notfound">Not found</button>`}</div></div>`;
    h +=
      holdHtml(it) +
      damageBox(it) +
      `<label class="chk flstack"><input type="checkbox" data-fl="stack"${it.stacked ? " checked" : ""}> Stacked on another load</label><p class="legend">A stacked load takes no floor space of its own.</p>` +
      `<div class="btns flbtns"><button class="btn go" type="button" data-fl="pickup">Pick up to scan</button>${onOther(it) ? `<button class="btn" type="button" data-fl="renote">Change note</button>` : ""}${pinButtons(it)}<button class="btn" type="button" data-fl="choose">${onOther(it) ? "Put in floor storage" : "Put on another floor storage"}</button><button class="btn" type="button" data-fl="spot">Find a spot on a rack</button><button class="btn" type="button" data-fl="pick">${PL.ids.includes(it.id) ? "Remove from pick list" : "Add to pick list"}</button><button class="btn" type="button" data-fl="flag">${it.flag ? "Clear attention flag" : "Flag needs attention"}</button><button class="btn" type="button" data-fl="print">Print label</button>${supplyButton(`data-supitem="${esc(it.id)}"`)}${delItemBtn(it)}</div>` +
      (needsAttn(it)
        ? `<p class="legend">Needs attention: ${esc([...problems(it), it.flag ? it.note || "Flagged" : ""].filter(Boolean).join(". "))}.</p>`
        : "");
  }
  $("#floorBody").innerHTML = h;
}
// The pin's buttons in a load's pop-up (FP:2): Add pin, or Show on the map, Move pin and Remove pin once placed.
const pinButtons = it =>
  !onOther(it) || it.shippedAt
    ? ""
    : pinnedOf(it)
      ? `<button class="btn" type="button" data-fl="pinshow">Show on the map</button><button class="btn" type="button" data-fl="pin">Move pin</button><button class="btn" type="button" data-fl="unpin">Remove pin</button>`
      : `<button class="btn" type="button" data-fl="pin">Add pin</button>`;
// The last row of a choice of floor storage: On the floor – other (asks where on the floor next).
const otherRow = ids =>
  `<li><span><b>${OTHER_NAME}</b><small>${plural(loadsOn(OTHER).filter(i => !ids.includes(i.id)).length, "load", "loads")} · anywhere else on the floor, with a note of where</small></span><button class="btn go" type="button" data-fl="other">Put it here</button></li>`;
// Puts the pop-up's items on a floor storage (a full one warns first), or on the floor – other with a note.
function floorPut(code, anyway, note) {
  const ids = FD.ids.filter(id => findAny(id));
  if (code !== OTHER && !anyway && looksFull(floorRoom(code, ids))) {
    FD.warn = code;
    renderFloor();
    $("#floorBody [data-anyway]")?.focus({ preventScroll: true });
    return;
  }
  const moved = putOnFloor(ids, code, "screen", note);
  if (!moved.length) return closeFloor(); // gone meanwhile (deleted on another phone)
  SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
  Object.assign(FD, {
    ids: moved.map(m => m.id),
    mode: "load",
    warn: null,
    done: `Put ${moved.length > 1 ? plural(moved.length, "item", "items") : itemName(findAny(moved[0].id))} ${putWhere(code, note)}`,
  });
  // A load put on the floor from an aisle leaves it: the aisle shows nothing selected.
  if (st.view === "av" && moved.some(m => m.id === st.sel)) {
    st.sel = null;
    st.mode = "info";
  }
  changed();
  renderFloor();
  $('#floorBody [data-fl="stack"]')?.focus({ preventScroll: true });
}
$("#floorClose").addEventListener("click", closeFloor);
$("#floorDlg").addEventListener("click", e => {
  if (e.target.id === "floorDlg") return closeFloor();
  const put = e.target.closest("[data-flput]");
  if (put) return floorPut(put.dataset.flput, !!put.dataset.anyway);
  const b = e.target.closest("[data-fl]");
  if (!b) return;
  const a = b.dataset.fl,
    it = findAny(FD.ids[0]);
  if (!it) return;
  if (a === "nowarn") {
    FD.warn = null;
    return renderFloor();
  }
  if (a === "stack") {
    setStacked(FD.ids, b.checked);
    renderFloor();
    $('#floorBody [data-fl="stack"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === "undo") {
    undoLast();
    closeFloor();
    toast("Undone: back where it was.");
    return;
  }
  if (a === "choose") {
    Object.assign(FD, { mode: "choose", warn: null, done: null });
    return renderFloor();
  }
  // Still here? (FP:1)
  if (a === "seen") {
    const n = stillHere(FD.ids).length;
    FD.done = n ? `Still here, ${cleanNote(it.floorNote)}` : null;
    renderFloor();
    return $('#floorBody [data-fl="undo"]')?.focus({ preventScroll: true });
  }
  if (a === "moveit") {
    FD.moveIt = true;
    renderFloor();
    return $('#floorBody [data-fl="pickup"]')?.focus({ preventScroll: true });
  }
  if (a === "notfound") {
    const why = notFound(it.id);
    renderFloor();
    if (why) toast(`Flagged: ${why}.`, { undo: true });
    return $('#floorBody [data-fl="flag"]')?.focus({ preventScroll: true });
  }
  if (a === "other" || a === "renote") {
    Object.assign(FD, { mode: a === "other" ? "note" : "renote", warn: null, done: null, noteWas: it.floorNote });
    noteOpen("floor");
    renderFloor();
    return $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
  }
  if (a === "pick") {
    togglePick(it.id);
    return renderFloor();
  }
  if (a === "pin") return startPin(FD.ids.slice(0, 1));
  if (a === "pinshow") {
    closeFloor();
    return lookAtPin(it.id);
  }
  if (a === "unpin") {
    if (removePin([it.id]).length) FD.done = "Pin removed";
    renderFloor();
    return $('#floorBody [data-fl="undo"]')?.focus({ preventScroll: true });
  }
  if (a === "flag") {
    it.flag = !it.flag;
    if (it.flag && !it.note) it.note = "Flagged from the floor";
    changed();
    return renderFloor();
  }
  closeFloor();
  if (a === "pickup") {
    carryAdd(it.id);
    openScan({ camera: true });
  }
  if (a === "spot") openSpot(it.id);
  if (a === "print") printOne(it.id);
});

// The note box ("Where on the floor?", BA:4c), wherever it is: the scan sheet, the pop-up or a count.
function noteDone(form, picked, pin = false) {
  const ctx = form.dataset.note,
    note = noteFrom(form, picked),
    redraw = { scan: renderScan, floor: renderFloor, count: renderCount }[ctx],
    box = { scan: "#sstate", floor: "#floorBody", count: "#countBody" }[ctx];
  if (!note) {
    redraw();
    return $(`${box} [name="floorNote"]`)?.focus({ preventScroll: true });
  }
  if (ctx === "scan") {
    const ids = (SC.view?.ids || []).filter(id => findAny(id));
    if (ids.length) doFloor(ids, OTHER, true, note);
    // Put it here and add pin (FP:2): the note is saved first (still required), then the pin is placed.
    if (pin && ids.some(id => onOther(findAny(id)))) return startPin(ids);
    $('#sstate [data-sc="stack"]')?.focus({ preventScroll: true });
  } else if (ctx === "floor") {
    if (FD.mode === "note") {
      floorPut(OTHER, true, note);
      if (pin && FD.ids.some(id => onOther(findAny(id)))) startPin(FD.ids.slice());
    } else if (note === FD.noteWas && findAny(FD.ids[0])?.floorNote !== FD.noteWas) {
      // Standard 7: left as it was opened, while another phone changed it: that newer note stays, and is shown.
      const now = findAny(FD.ids[0]).floorNote;
      FD.noteWas = now;
      Object.assign(NOTE, {
        ctx: "floor",
        draft: null,
        err: `The note was changed on another phone to "${now}". Save note again to keep it, or type another.`,
      });
      renderFloor();
      $('#floorBody [name="floorNote"]')?.focus({ preventScroll: true });
    } else {
      const n = setNote(FD.ids, note).length;
      Object.assign(FD, { mode: "load", done: n ? `Note changed to "${note}"` : null });
      renderFloor();
      $('#floorBody [data-fl="renote"]')?.focus({ preventScroll: true });
    }
  } else if (ctx === "count") ctFix(CT.noteFor, note);
}
function noteCancel(form) {
  const ctx = form.dataset.note;
  noteOpen(null);
  if (ctx === "scan") {
    SC.view = null;
    renderScan();
  } else if (ctx === "floor") {
    FD.mode = FD.mode === "note" ? "choose" : "load";
    renderFloor();
  } else if (ctx === "count") {
    CT.noteFor = null;
    renderCount();
  }
}
document.addEventListener("submit", e => {
  const f = e.target.closest("form.flnote");
  if (!f) return;
  e.preventDefault();
  noteDone(f);
});
document.addEventListener("click", e => {
  const f = e.target.closest("form.flnote");
  if (!f) return;
  const pick = e.target.closest("[data-notepick]");
  if (pick) noteDone(f, pick.dataset.notepick);
  else if (e.target.closest("[data-notepin]")) noteDone(f, undefined, true);
  else if (e.target.closest("[data-notecancel]")) noteCancel(f);
});
document.addEventListener("input", e => {
  if (e.target.name === "floorNote") Object.assign(NOTE, { ctx: e.target.form?.dataset.note, draft: e.target.value });
});

/* ============ pins (FP:2, ADR 0014) ============ */
// A load On the floor – other may have a pin: where on the floor plan it stands. Optional; the floor note stays
// required. Placing: on a phone, tap the rough area (the plan zooms in), then tap the spot; on a computer, click the
// spot, then drag the pin to adjust. Each placing is one Undo step. Esc or Cancel before placing keeps the old pin.
const COARSE = matchMedia("(pointer: coarse)");
const pinnedOf = it => !!it && onOther(it) && !it.shippedAt && goodPin(it.pin);
const PIN_WORDS = {
  placed: "Pin placed",
  moved: "Pin moved",
  removed: "Pin removed",
  followed: "Pin moved with the floor plan",
};
// PZ: the part of the plan shown zoomed in (placing on a phone, or Show on the map), or null for the whole plan.
let PZ = null;
// PN: placing a pin (on) or looking at one (look: its id). ids: the loads being pinned; step: "area" (a phone's first
// tap) or "spot"; saved: placed at least once since this placing began (later taps or drags adjust it, no new history);
// why / offer: the last spot refused and why, offer: a floor storage letter to put it in instead.
const PN = {
  on: false,
  ids: [],
  step: "spot",
  saved: false,
  why: "",
  offer: null,
  look: null,
  drag: null,
  log: null,
  full: null,
};
// Plan units per screen pixel on the overview plan, for marks that must be a size on screen (44 px to tap).
// While the map is hidden (walked into an aisle) it measures 0 wide: its last width on screen stands in, or a pin
// drawn then (an item moved in the aisle redraws it) came back thousands of times its size, covering the whole map.
let planPx = 0;
const unitsPerPx = vb => {
  const w = $("#planwrap").clientWidth;
  if (w) planPx = w;
  return vb.w / (planPx || innerWidth);
};
function pinBoxes() {
  const fpu = feetPerUnit(ITEMS_L);
  return FLOOR_LOADS.filter(pinnedOf)
    .map(it => ({ it, ...(pinBox(it, it.pin, fpu) || {}) }))
    .filter(b => b.w > 0);
}
// The pinned loads on the plan: each from above at its real size (a measured plan with the building's size), then a
// round marker at its pin with a 44 px tap target that opens its pop-up. While placing, the loads being pinned are
// drawn highlighted; Show on the map rings the one looked at.
function pinsSvg(vb) {
  // Leaning back (3D) draws the plan smaller: pins grow to keep their 44 px.
  const u = unitsPerPx(vb) * (raisedNow() ? 1.3 : 1),
    fpu = feetPerUnit(ITEMS_L);
  let bodies = "",
    marks = "";
  for (const it of FLOOR_LOADS.filter(pinnedOf)) {
    const b = pinBox(it, it.pin, fpu),
      on = (PN.on && PN.ids.includes(it.id)) || PN.look === it.id,
      { x, y } = it.pin;
    // In 3D the load stands up like one in floor storage: its sides, its top lifted by its height (a stacked one shows
    // its own height only: what it sits on isn't known).
    if (b) {
      const z = { z0: 0, z1: Math.max(2, RISE * (it.h || 0)) },
        k = leanAt(b);
      bodies +=
        loadSides(b, z, TOP[it.type] || TOP.pallet) +
        `<g class="lift" style="--lx:${(k * z.z1).toFixed(2)}px;--ly:${(-z.z1).toFixed(2)}px"><rect class="p-fload p-pinload${it.stacked ? " stk" : ""}" x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" rx="${Math.min(0.6, b.w / 4).toFixed(2)}" fill="${TOP[it.type] || TOP.pallet}"/></g>`;
    }
    marks +=
      `<g class="pin${on ? " on" : ""}${filtering() && matchF(it) ? " match" : ""}" data-pin="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(itemName(it))}, pinned ${esc(cleanNote(it.floorNote))}">` +
      `<circle class="p-pinhit" cx="${x}" cy="${y}" r="${(22 * u).toFixed(2)}"/>` +
      (on
        ? `<circle class="p-pinring" cx="${x}" cy="${y}" r="${(15 * u).toFixed(2)}" style="stroke-width:${(3 * u).toFixed(2)}px"/>`
        : "") +
      `<circle class="p-pin${needsAttn(it) ? " attn" : ""}" cx="${x}" cy="${y}" r="${(7 * u).toFixed(2)}" style="stroke-width:${(2 * u).toFixed(2)}px"><title>${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</title></circle></g>`;
  }
  return bodies + marks;
}
// The part of the plan around p that a phone's first tap zooms to: a quarter of the plan across, kept inside it.
function zoomAround(p) {
  const all = viewBox(ITEMS_L),
    w = all.w / 4,
    h = all.h / 4,
    c = (v, lo, span, len) => Math.max(lo, Math.min(v - len / 2, lo + span - len));
  return { x: c(p.x, all.x, all.w, w), y: c(p.y, all.y, all.h, h), w, h };
}
function planPt(e) {
  const svg = $("#planwrap svg"),
    q = svg.createSVGPoint();
  q.x = e.clientX;
  q.y = e.clientY;
  return q.matrixTransform(svg.getScreenCTM().inverse());
}
// Out of an aisle or floor view to the overview plan, where pins are placed and shown.
async function toOverview() {
  leaveSettings();
  if (st.view === "fv") leaveFloorView();
  else if (st.view === "av") await backToOverview();
  return st.view === "ov";
}
async function startPin(ids) {
  ids = ids.filter(id => onOther(findAny(id)));
  if (!ids.length || st.busy) return;
  if (Editor.editing()) return toast("Save or cancel your floor plan changes first.");
  if (!$("#floorDlg").hidden) closeFloor();
  if (!$("#scan").hidden) closeScan();
  if (!(await toOverview())) return;
  const it = findAny(ids[0]);
  Object.assign(PN, {
    on: true,
    ids,
    saved: false,
    why: "",
    offer: null,
    look: null,
    drag: null,
    log: null,
    full: null,
  });
  // A phone taps the rough area first; with a pin already there, it starts zoomed in on it.
  PN.step = COARSE.matches && !pinnedOf(it) ? "area" : "spot";
  PZ = COARSE.matches && pinnedOf(it) ? zoomAround(it.pin) : null;
  $("#planwrap").classList.add("pinning");
  stageIntoView();
  drawPlan();
  pinBar();
  $("#pinbar .btn")?.focus({ preventScroll: true });
}
function endPin(say) {
  Object.assign(PN, {
    on: false,
    ids: [],
    saved: false,
    why: "",
    offer: null,
    look: null,
    drag: null,
    log: null,
    full: null,
  });
  PZ = null;
  $("#planwrap").classList.remove("pinning");
  $("#pinbar").hidden = true;
  $("#pinbar").innerHTML = "";
  drawPlan();
  if (say) toast(say);
}
// Show on the map: the plan zooms in on the pin and rings it; Whole plan goes back.
async function lookAtPin(id) {
  const it = findAny(id);
  if (!pinnedOf(it) || Editor.editing() || !(await toOverview())) return;
  if (PN.on) endPin();
  PN.look = id;
  PZ = zoomAround(it.pin);
  stageIntoView();
  drawPlan();
  pinBar();
  $("#pinbar [data-pinact]")?.focus({ preventScroll: true });
}
function pinBar() {
  const bar = $("#pinbar"),
    it = findAny(PN.on ? PN.ids[0] : PN.look),
    name = PN.on && PN.ids.length > 1 ? plural(PN.ids.length, "load", "loads") : it ? itemName(it) : "";
  let h;
  if (PN.look) {
    h = `<p><b>${esc(name)}</b> · ${esc(cleanNote(it?.floorNote))}</p><div class="btns"><button class="btn" type="button" data-pinact="open">Open it</button><button class="btn" type="button" data-pinact="whole">Whole plan</button></div>`;
  } else {
    const say = PN.why
      ? `<p class="msg bad" role="alert">${esc(PN.why)}${PN.full ? "" : PN.offer ? ` Put it in Floor ${esc(PN.offer)} instead?` : " Choose a walkway, a stage zone or open floor."}</p>`
      : "";
    const ask = PN.saved
      ? COARSE.matches
        ? "Pin placed. Tap again to move it."
        : "Pin placed. Drag it to adjust."
      : PN.step === "area"
        ? "Tap the rough area where it is: the plan zooms in."
        : COARSE.matches
          ? "Now tap the spot where it is."
          : "Click the spot where it is.";
    h =
      `<p><b>Pin ${esc(name)}</b> · ${esc(cleanNote(it?.floorNote))}</p><p class="legend" aria-live="polite">${ask}</p>${say}<div class="btns">` +
      (PN.offer
        ? `<button class="btn go" type="button" data-pinact="floor">${PN.full === PN.offer ? "Put it there anyway" : `Put it in Floor ${esc(PN.offer)}`}</button>`
        : "") +
      (PN.saved ? `<button class="btn go" type="button" data-pinact="done">Done</button>` : "") +
      `<button class="btn" type="button" data-pinact="cancel">Cancel</button>` +
      `</div>`;
  }
  bar.innerHTML = h;
  bar.hidden = false;
}
// A pin placed or moved at p, for every load being pinned that is still On the floor – other. The first placing is
// one Undo step and one history line ("Pin placed" or "Pin moved"); later adjusting only moves it. Last seen: now.
function savePin(p) {
  const at = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 },
    now = Date.now(),
    moves = [];
  for (const id of PN.ids) {
    const it = findAny(id);
    if (!it || !onOther(it) || it.shippedAt) continue;
    if (!PN.saved) {
      moves.push({ id, from: snap(it) });
      (it.hist = it.hist || []).push({
        from: whereText(it),
        to: whereText(it),
        what: pinnedOf(it) ? "moved" : "placed",
        by: ME(),
        t: now,
        how: "pin",
      });
      if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
    }
    it.pin = at;
    it.seenAt = now;
  }
  if (!PN.saved && !moves.length) return endPin("It isn't on the floor – other any more: nothing to pin.");
  if (moves.length) LOG.push((PN.log = { kind: "move", moves, t: now }));
  PN.saved = true;
  changed();
}
function pinAt(p) {
  if (PN.step === "area") {
    PZ = zoomAround(p);
    PN.step = "spot";
    drawPlan();
    return pinBar();
  }
  const r = pinRefusal(ITEMS_L, p);
  Object.assign(PN, { why: r ? r.why : "", offer: r && r.floor && floorOf(r.floor) ? r.floor : null, full: null });
  if (!r) savePin(p);
  if (PN.on) {
    drawPlan();
    pinBar();
  }
}
// Cancel or Esc keeps the old pin (or none): a pin placed since this placing began is taken back, if that placing is
// still the last change made on this phone; otherwise it stays, and Undo is left to the change made since.
function cancelPin() {
  if (!PN.saved) return endPin();
  if (LOG.at(-1) === PN.log) {
    undoLast();
    return endPin("Cancelled: the pin is back as it was.");
  }
  endPin("The pin stays: something else changed since it was placed.");
}
// Remove pin, from the pop-up: one Undo step, "Pin removed" in its history. The note stays.
function removePin(ids) {
  const moves = [],
    now = Date.now();
  for (const id of ids) {
    const it = findAny(id);
    if (!pinnedOf(it)) continue;
    moves.push({ id, from: snap(it) });
    it.pin = null;
    (it.hist = it.hist || []).push({
      from: whereText(it),
      to: whereText(it),
      what: "removed",
      by: ME(),
      t: now,
      how: "pin",
    });
    if (it.hist.length > HIST_MAX) it.hist.splice(0, it.hist.length - HIST_MAX);
  }
  if (moves.length) LOG.push({ kind: "move", moves, t: now });
  changed();
  return moves;
}
// Taps on the plan while placing go to the pin, not to racks or floor storage under it.
$("#planwrap").addEventListener(
  "click",
  e => {
    if (!PN.on || !e.target.closest("svg")) return;
    e.stopPropagation();
    e.preventDefault();
    if (PN.drag) return; // the end of a drag (pointerup) already placed it
    pinAt(planPt(e));
  },
  true,
);
// On a computer, the placed pin is dragged to adjust it.
$("#planwrap").addEventListener("pointerdown", e => {
  const g = PN.on && PN.saved && e.pointerType === "mouse" && e.target.closest(".pin.on");
  if (!g) return;
  e.preventDefault();
  PN.drag = { g, x0: e.clientX, y0: e.clientY, moved: false };
  g.setPointerCapture?.(e.pointerId);
});
$("#planwrap").addEventListener("pointermove", e => {
  const d = PN.drag;
  if (!d) return;
  const dx = e.clientX - d.x0,
    dy = e.clientY - d.y0;
  if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
  d.g.style.transform = `translate(${dx * unitsPerPx(PZ || viewBox(ITEMS_L))}px,${dy * unitsPerPx(PZ || viewBox(ITEMS_L))}px)`;
});
$("#planwrap").addEventListener("pointerup", e => {
  const d = PN.drag;
  if (!d) return;
  const p = planPt(e);
  if (d.moved) pinAt(p);
  else drawPlan();
  // The click that follows this pointerup is the same press: let it pass once, then clear.
  setTimeout(() => (PN.drag = null), 0);
});
$("#pinbar").addEventListener("click", e => {
  const b = e.target.closest("[data-pinact]");
  if (!b) return;
  const a = b.dataset.pinact;
  if (a === "whole") return endPin();
  if (a === "open") {
    const id = PN.look;
    endPin();
    return openFloor([id], "load");
  }
  if (a === "cancel") return cancelPin();
  if (a === "done") return endPin(PN.ids.length > 1 ? "Pins placed." : "Pin placed.");
  if (a === "floor") {
    const code = PN.offer,
      ids = PN.ids.slice(),
      r = floorRoom(code, ids);
    // As Put it here does (BA:4b): a floor storage that looks full warns first; Put it there anyway confirms only that
    // warning (standard 24): another spot tapped since asks again.
    if (looksFull(r) && PN.full !== code) {
      PN.full = code;
      PN.why = fullWords(code, r);
      pinBar();
      return $('#pinbar [data-pinact="floor"]')?.focus({ preventScroll: true });
    }
    const moved = putOnFloor(ids, code, "screen");
    SC.carry = SC.carry.filter(id => !moved.some(m => m.id === id));
    changed();
    endPin(moved.length ? `Put in Floor ${code}.` : "");
  }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !(PN.on || PN.look)) return;
  // Only when nothing else has the key: a sheet, a dialog or the search list closes first.
  if (["#floorDlg", "#scan", "#count", "#pick", "#today", "#guide", "#res"].some(q => $(q) && !$(q).hidden)) return;
  if (PN.on) cancelPin();
  else endPin();
});
// The pins' 44 px tap targets are worked out from the plan's size on screen: drawn again when it changes (a phone
// turned sideways).
let pinResize = 0;
addEventListener("resize", () => {
  clearTimeout(pinResize);
  pinResize = setTimeout(() => {
    if (st.view === "ov" && !st.busy && !Editor.editing() && FLOOR_LOADS.some(pinnedOf)) drawPlan();
  }, 150);
});

/* ============ dialogs ============ */
const DLGS = ["guide", "count", "pick", "today", "supply"],
  dlgOpener = {};
function openDlg(id) {
  const d = $("#" + id);
  if (d.hidden) {
    dlgOpener[id] = document.activeElement;
    d.hidden = false;
    lockPage(true);
    if (!RM.matches && !quick())
      d.querySelector(".scanbox").animate(
        [
          { transform: "scale(.97)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
      );
  }
  d.querySelector(".dclose").focus({ preventScroll: true });
}
function closeDlg(id) {
  $("#" + id).hidden = true;
  if (DLGS.every(x => $("#" + x).hidden) && $("#scan").hidden && $("#spot").hidden) lockPage(false);
  const o = dlgOpener[id];
  if (o && o.isConnected && o.focus) o.focus({ preventScroll: true });
}
DLGS.forEach(id =>
  $("#" + id).addEventListener("click", e => {
    if (e.target.id === id || e.target.closest(`[data-close="${id}"]`)) closeDlg(id);
  }),
);

/* ============ step-by-step guide ============ */
$("#gnav").innerHTML = [...document.querySelectorAll("#guide .gsec")]
  .map(
    d =>
      `<button class="fchip" type="button" data-gopen="${d.id.slice(2)}">${esc(d.querySelector("summary").textContent.replace(/^\d+\.\s*/, ""))}</button>`,
  )
  .join("");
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
document.addEventListener("click", e => {
  const g = e.target.closest("[data-guide]");
  if (g) {
    openGuide(g.dataset.guide);
    return;
  }
  const o = e.target.closest("[data-gopen]");
  if (o) openGuide(o.dataset.gopen);
});

/* ============ count mode ============ */
let CT = null,
  COUNTS = {},
  PL = { ids: [], picked: [] };
// What can be counted (BA:4c): an aisle side ("R2w"), a floor storage ("F-A") or On the floor – other ("F-OTHER").
// The same key names its last count in meta/counts.
const ctFloor = k => (/^F-([A-Z]|OTHER)$/.test(k) ? k.slice(2) : null);
const placeName = k => {
  const c = ctFloor(k);
  if (!c) return faceName(k);
  if (c === OTHER) return OTHER_NAME;
  const f = floorOf(c);
  return f ? floorTitle(f) : `Floor ${c}`;
};
// "on Aisle B", "on Floor A", "on the floor – other": after a verb.
const placeOn = k => (ctFloor(k) === OTHER ? "on the floor – other" : `on ${placeName(k)}`);
const countPlaces = () => [
  ...Object.values(FACES).map(f => ({ k: f.id, name: `${faceName(f.id)} · ${RK(f.rack).name}` })),
  // Shelves (BA:6b), after the aisle sides: counted like an aisle side.
  ...labShelves().map(f => ({ k: f.id, name: `${RK(f.rack).name} · ${f.letter}` })),
  ...floorStorages().map(f => ({ k: `F-${f.code}`, name: floorTitle(f) })),
  { k: `F-${OTHER}`, name: OTHER_NAME },
];
// A shelf being counted, turned around on another phone (BA:6b review): the count follows it to its new side (its
// items moved with it: a side changes only while the shelf is empty). Taken off the floor plan: the count stops.
function countFollowsShelf() {
  if (!CT || ctFloor(CT.face) || FC(CT.face)) return;
  const id = CT.face.slice(0, -1);
  if (SHELVES[id]) CT.face = id + SHELVES[id].reach;
  else {
    CT = null;
    if (SC.task === "count") SC.task = null;
    toast(`The ${goneWord(id)} being counted was taken off the floor plan, so the count was stopped.`);
  }
  persist();
}
// Where a count's last result is kept in meta/counts: the rack side (R2w), F-A, F-OTHER, or a shelf's letter (BA:6b:
// a shelf's side may change, its letter never does).
const ctKey = k => (isShelf(k) ? FC(k).letter : k);
// Is this item where the count is? (Rack side and level, or the floor storage.)
const inCount = (it, k, lv) => {
  const c = ctFloor(k);
  if (c) return onFloor(it) && it.floor === c;
  return !!it.rack && faceOfItem(it) === k && (lv === "all" || it.level === lv);
};
// Walking order for a count: section by section from the back wall, top level first (the way the labels are stuck up).
// On the floor: by name; On the floor – other: by note first (where they are), then name.
function countList(f, lv) {
  const c = ctFloor(f);
  if (c)
    return loadsOn(c)
      .sort(
        (a, b) =>
          (c === OTHER ? cleanNote(a.floorNote).localeCompare(cleanNote(b.floorNote)) : 0) ||
          itemName(a).localeCompare(itemName(b)),
      )
      .map(i => i.id);
  return onFace(f)
    .filter(i => lv === "all" || i.level === lv)
    .sort((a, b) => secOf(a) - secOf(b) || lvIdx(b) - lvIdx(a) || a.at - b.at)
    .map(i => i.id);
}
function startCount(f, lv) {
  CT = { face: f, lv, ids: countList(f, lv), seen: [], miss: [], extra: [], t0: Date.now(), done: false };
  persist();
  renderCount();
}
const ctName = () =>
  `${placeName(CT.face)}${CT.lv === "all" || ctFloor(CT.face) ? "" : `, ${lvWords(allLevels(RK(FC(CT.face).rack)).find(l => l.id === CT.lv))}`}`;
function ctStats() {
  const n = CT.ids.length,
    seen = CT.seen.length,
    miss = CT.miss.length;
  return { n, seen, miss, left: n - seen - miss, extra: CT.extra.length };
}
function openCount() {
  openDlg("count");
  renderCount();
}
function fillCtLv() {
  const f = $("#ctForm [name=f]").value;
  // Floor storage has no levels: the Levels box goes.
  $("#ctForm [name=lv]").closest("label").hidden = !!ctFloor(f);
  if (ctFloor(f)) return ($("#ctForm [name=lv]").innerHTML = `<option value="all">All</option>`);
  const r = RK(FC(f).rack);
  $("#ctForm [name=lv]").innerHTML =
    `<option value="all">All levels</option>` +
    allLevels(r)
      .slice()
      .reverse()
      .map(l => `<option value="${l.id}">${esc(cap1(lvWords(l)))}</option>`)
      .join("");
}
function renderCount() {
  const el = $("#countBody");
  countFollowsShelf();
  if (!CT) {
    const cur = st.view === "av" ? st.face : st.view === "fv" ? `F-${st.floor}` : firstFace();
    el.innerHTML = `<p style="margin-top:0">Walk one aisle side, shelf or floor storage and check that everything the map lists is really there. Scan each label, or tap <b>Here</b> or <b>Missing</b> on the list.</p>
  <form class="form" id="ctForm" novalidate><div class="g3" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))"><label>Where<select name="f">${countPlaces()
    .map(p => `<option value="${p.k}"${p.k === cur ? " selected" : ""}>${esc(p.name)}</option>`)
    .join(
      "",
    )}</select></label><label>Levels<select name="lv"></select></label></div><div class="btns"><button class="btn go" type="submit">Start count</button></div></form>
  <h4 class="hh">Last counts</h4><ul class="hist cthist">${countPlaces()
    // Oldest first (UX 7): never counted, then the longest ago, so the next one to walk is at the top.
    .map(p => ({ ...p, c: COUNTS[ctKey(p.k)] }))
    .sort((a, b) => (a.c?.t || 0) - (b.c?.t || 0))
    .map(({ k, name, c }) => {
      return `<li><span>${esc(ctFloor(k) ? name : faceName(k))}<small>${c ? `${when(c.t)} · ${c.found} of ${c.total} found${c.missing ? ` · ${c.missing} missing` : ""}${c.extra ? ` · ${c.extra} out of place` : ""}` : "Not counted yet"}</small></span><button class="btn" type="button" data-ctstart="${esc(k)}" aria-label="Count ${esc(name)}">Count</button></li>`;
    })
    .join("")}</ul>`;
    fillCtLv();
    return;
  }
  // Out-of-place items that were moved onto this side (or floor storage) are now counted as here.
  CT.extra = CT.extra.filter(id => {
    const it = findAny(id);
    if (it && !it.shippedAt && inCount(it, CT.face, CT.lv)) {
      if (!CT.ids.includes(id)) CT.ids.push(id);
      if (!CT.seen.includes(id)) CT.seen.push(id);
      return false;
    }
    return true;
  });
  const S = ctStats(),
    bar = `<div class="ctbar"><b>${esc(ctName())}</b><span>${S.seen + S.miss} of ${S.n} checked · ${S.seen} here${S.miss ? ` · ${S.miss} missing` : ""}${S.extra ? ` · ${S.extra} out of place` : ""}</span><div class="prog" role="progressbar" aria-label="Checked" aria-valuemin="0" aria-valuemax="${S.n}" aria-valuenow="${S.seen + S.miss}"><i style="width:${(((S.seen + S.miss) / Math.max(1, S.n)) * 100).toFixed(1)}%"></i></div></div>`;
  if (CT.done) {
    const left = S.left;
    el.innerHTML =
      bar +
      `<div class="scard info"><b class="big">Count of ${esc(ctName())}</b><p>${S.seen} of ${S.n} found.${S.miss ? ` ${S.miss} marked missing.` : ""}${left ? ` ${left} not checked.` : ""}${S.extra ? ` ${S.extra} out of place.` : ""}${!S.miss && !left && !S.extra ? " Everything is where the map says." : ""}</p></div>
  <div style="display:grid;gap:4px;margin:8px 0">${S.miss ? `<label class="chk"><input type="checkbox" id="ctFlagMiss" checked> Flag the ${plural(S.miss, "missing item", "missing items")} as Needs attention</label>` : ""}${left ? `<label class="chk"><input type="checkbox" id="ctFlagLeft"> Also flag the ${plural(left, "item", "items")} not checked</label>` : ""}${S.extra ? `<label class="chk"><input type="checkbox" id="ctFlagX" checked> Flag the ${plural(S.extra, "out-of-place item", "out-of-place items")}</label>` : ""}</div>
  <div class="btns"><button class="btn go" type="button" data-ct="save">Save count</button><button class="btn" type="button" data-ct="back">Back to the list</button></div>`;
    return;
  }
  // A rack side's bay heading, with All here (UX 7): every item in the bay not yet checked is marked here, so a full
  // bay is one tap and only the exceptions need Missing.
  const ctHead = sc => {
    const ids = CT.ids.filter(id => {
        const it = findAny(id);
        return it && secOf(it) === sc;
      }),
      open = ids.some(id => !CT.seen.includes(id) && !CT.miss.includes(id)),
      nm = `${cap1(secWord(RK(FC(CT.face).rack)))} ${sc}`;
    return `<li class="cthead"><span>${nm}</span><button class="btn${open ? " go" : ""}" type="button" data-ct="allhere" data-sec="${sc}" aria-label="All here in ${nm}"${open ? "" : " disabled"}>All here</button></li>`;
  };
  let sec = 0,
    h =
      bar +
      `<div class="btns"><button class="btn go" type="button" data-ct="scan">Scan labels</button><button class="btn" type="button" data-ct="finish">Finish count</button><button class="btn" type="button" data-ct="cancel">Stop without saving</button></div>`;
  if (CT.extra.length)
    h += `<h4 class="hh">Out of place: found here, but the map says somewhere else</h4><ul class="ctlist">${CT.extra
      .map(id => {
        const it = findAny(id);
        return CT.noteFor === id
          ? `<li class="miss ctnote"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>Map says: ${esc(placeText(it))}</small></span>${noteForm("count", "Move it here")}</li>`
          : `<li class="miss"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>Map says: ${esc(placeText(it))}</small></span><button class="btn" type="button" data-ct="fix" data-id="${id}">Move it here on the map</button></li>`;
      })
      .join("")}</ul>`;
  h +=
    `<ul class="ctlist">` +
    CT.ids
      .map(id => {
        const it = findAny(id);
        if (!it) return "";
        // A rack side is listed by section; On the floor – other by note (where they are); floor storage as one list.
        const fl = ctFloor(CT.face),
          sc = fl ? (fl === OTHER ? cleanNote(it.floorNote) : 0) : secOf(it),
          head =
            sc !== sec
              ? ((sec = sc), fl ? (fl === OTHER ? `<li class="cthead">${esc(sc || "No note")}</li>` : "") : ctHead(sc))
              : "",
          stt = CT.seen.includes(id) ? "here" : CT.miss.includes(id) ? "miss" : "",
          sub = fl
            ? `${onFloor(it) && it.floor === fl ? (it.stacked ? "Stacked · " : "") : `Now ${placeText(it)} · `}label ${esc(it.code.slice(2))}`
            : `${esc(cap1(lvWords(levelOf(it))))} · label ${esc(it.code.slice(2))}`;
        return (
          head +
          `<li class="${stt}"><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}<small>${sub}</small></span><button class="btn ctb" type="button" data-ct="here" data-id="${id}" aria-pressed="${stt === "here"}">Here</button><button class="btn ctb" type="button" data-ct="miss" data-id="${id}" aria-pressed="${stt === "miss"}">Missing</button></li>`
        );
      })
      .join("") +
    `</ul>`;
  // On the floor – other (FP:2): the pinned loads on a small plan beside the list, to walk to.
  if (ctFloor(CT.face) === OTHER) h += pinMapSvg(CT.ids);
  el.innerHTML = h;
}
// A small floor plan with the walls, areas, floor storage, racks and shelves, and a numbered marker at each of these
// loads' pins (numbered as on the list below it). "" when none of them is pinned.
function pinMapSvg(ids) {
  const its = ids.map(findAny).filter(pinnedOf);
  if (!its.length) return "";
  const vb = viewBox(ITEMS_L),
    r = Math.max(vb.w, vb.h) / 60,
    shape = o =>
      `<rect class="${{ building: "p-floor", area: o.fill ? "p-lease" : "p-zone", floor: "p-store", rack: "p-rack", shelf: "p-shelf", stage: "p-stage" }[o.kind]}" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}"/>`;
  const shapes = ITEMS_L.filter(o => ["building", "area", "floor", "rack", "shelf", "stage"].includes(o.kind))
    .map(shape)
    .join("");
  const marks = its
    .map(
      (it, n) =>
        `<g><circle class="p-pin" cx="${it.pin.x}" cy="${it.pin.y}" r="${r.toFixed(2)}" style="stroke-width:${(r / 4).toFixed(2)}px"/>${T(it.pin.x, it.pin.y + r * 0.4, n + 1, "p-pinno", ` style="font-size:${(r * (n > 98 ? 0.75 : n > 8 ? 1 : 1.2)).toFixed(2)}px"`)}<title>${n + 1}: ${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</title></g>`,
    )
    .join("");
  return `<h4 class="hh">Pinned on the floor plan</h4><div class="ctpins"><svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="${plural(its.length, "pinned load", "pinned loads")} on the floor plan">${shapes}${marks}</svg></div><ol class="ctpinlist">${its.map(it => `<li>${esc(itemName(it))} · ${esc(cleanNote(it.floorNote))}</li>`).join("")}</ol>`;
}
function saveCount() {
  const S = ctStats(),
    fm = $("#ctFlagMiss")?.checked,
    fl = $("#ctFlagLeft")?.checked,
    fx = $("#ctFlagX")?.checked,
    flags = [],
    day = new Date().toLocaleDateString([], { month: "short", day: "numeric" });
  const flag = (id, note) => {
    const it = findAny(id);
    if (!it) return;
    flags.push({ id, flag: it.flag, note: it.note });
    it.flag = true;
    it.note = note;
  };
  const left = CT.ids.filter(id => !CT.seen.includes(id) && !CT.miss.includes(id));
  if (fm) CT.miss.forEach(id => flag(id, `Not found in the count on ${day}`));
  if (fl) left.forEach(id => flag(id, `Not checked in the count on ${day}`));
  if (fx)
    CT.extra.forEach(id => {
      const it = findAny(id);
      flag(id, `Found ${placeOn(CT.face)} in the count on ${day}; the map said ${whereText(it)}`);
    });
  // A count of On the floor – other (FP:1): every load found here was seen now (Still here? starts again).
  const seen = [];
  if (ctFloor(CT.face) === OTHER)
    CT.seen.forEach(id => {
      const it = findAny(id);
      if (!it || !onOther(it) || it.shippedAt) return;
      seen.push({ id, seenAt: it.seenAt });
      it.seenAt = Date.now();
    });
  const key = ctKey(CT.face),
    prev = COUNTS[key];
  COUNTS[key] = { t: Date.now(), found: S.seen, total: S.n, missing: S.miss, extra: S.extra };
  LOG.push({ kind: "count", moves: [], flags, seen, face: CT.face, key, prev, ct: CT, t: Date.now() });
  const nm = ctName();
  CT = null;
  changed();
  renderCount();
  toast(
    `Count saved for ${nm}. ${flags.length ? `${plural(flags.length, "item", "items")} flagged.` : "Nothing needed flagging."}`,
    { undo: true },
  );
}
$("#count").addEventListener("change", e => {
  if (e.target.name === "f") fillCtLv();
});
$("#count").addEventListener("submit", e => {
  if (e.target.id !== "ctForm") return;
  e.preventDefault();
  startCount(e.target.f.value, e.target.lv.value);
  $("#countBody button")?.focus();
});
$("#count").addEventListener("click", e => {
  // Count on a Last counts row (UX 7): starts that place's count, every level.
  const st0 = e.target.closest("[data-ctstart]");
  if (st0 && !CT) {
    startCount(st0.dataset.ctstart, "all");
    $("#countBody button")?.focus();
    return;
  }
  const b = e.target.closest("[data-ct]");
  if (!b || !CT) return;
  const a = b.dataset.ct,
    id = b.dataset.id;
  if (a === "here") {
    CT.miss = CT.miss.filter(x => x !== id);
    CT.seen = CT.seen.includes(id) ? CT.seen.filter(x => x !== id) : [...CT.seen, id];
  }
  if (a === "allhere") {
    const sc = +b.dataset.sec;
    CT.ids.forEach(x => {
      const it = findAny(x);
      if (it && secOf(it) === sc && !CT.seen.includes(x) && !CT.miss.includes(x)) CT.seen.push(x);
    });
  }
  if (a === "miss") {
    CT.seen = CT.seen.filter(x => x !== id);
    CT.miss = CT.miss.includes(id) ? CT.miss.filter(x => x !== id) : [...CT.miss, id];
  }
  if (a === "scan") {
    closeDlg("count");
    SC.task = "count";
    openScan({ camera: true });
    return;
  }
  if (a === "finish") CT.done = true;
  if (a === "back") CT.done = false;
  if (a === "cancel") {
    if (!confirm("Stop this count? What you checked so far is not saved.")) return;
    CT = null;
  }
  if (a === "save") {
    saveCount();
    return;
  }
  if (a === "fix" && ctFloor(CT.face)) {
    // On the floor: put it in this floor storage straight away (it's really here); On the floor – other asks where.
    if (ctFloor(CT.face) !== OTHER) return ctFix(id);
    CT.noteFor = id;
    noteOpen("count");
    renderCount();
    return $('#countBody [name="floorNote"]')?.focus({ preventScroll: true });
  }
  if (a === "fix") {
    const f = CT.face;
    closeDlg("count");
    (async () => {
      if (!(st.view === "av" && st.face === f)) await openFace(f);
      startMove(id);
    })();
    return;
  }
  persist();
  renderCount();
  // After All here its button is spent: the cursor goes on to the next bay's.
  const sel =
    a === "allhere" ? '[data-ct="allhere"]:not(:disabled)' : `[data-ct="${a}"]${id ? `[data-id="${id}"]` : ""}`;
  ($(`#countBody ${sel}`) || $("#countBody button"))?.focus({
    preventScroll: true,
  });
});
// Move it here on the map, for a count on the floor: puts an out-of-place load in this floor storage (or on the floor –
// other, with its note). It then counts as here.
function ctFix(id, note) {
  const code = ctFloor(CT.face);
  CT.noteFor = null;
  if (!findAny(id) || !code) return renderCount();
  putOnFloor([id], code, "count", note);
  changed(); // redraws the count: the load is here now, so it's counted
  toast(`Moved ${itemName(findAny(id))} ${putWhere(code, note)}.`, { undo: true });
  $("#countBody button")?.focus({ preventScroll: true });
}
$("#countOv").addEventListener("click", openCount);
$("#countAv").addEventListener("click", openCount);

// What a scan means while counting or picking. Returns true when it was handled.
function taskItem(code) {
  const it = byCode(code);
  if (!it) return false;
  if (SC.task === "count" && CT && !CT.done) {
    if (it.shippedAt) {
      SC.view = {
        type: "bad",
        big: `${itemName(it)} is listed as shipped`,
        text: "If it's really here, finish the count, then scan it outside the count and tap It came back.",
      };
      return true;
    }
    if (CT.ids.includes(it.id)) {
      if (CT.seen.includes(it.id)) {
        SC.view = { type: "info", text: `${itemName(it)} was already counted.` };
        return true;
      }
      CT.miss = CT.miss.filter(x => x !== it.id);
      CT.seen.push(it.id);
      persist();
      const S = ctStats();
      SC.view = {
        type: "ok",
        big: `Counted ${itemName(it)}`,
        text: `${S.seen + S.miss} of ${S.n} checked on ${ctName()}.`,
      };
      return true;
    }
    if (!CT.extra.includes(it.id)) CT.extra.push(it.id);
    persist();
    SC.view = {
      type: "bad",
      big: `${itemName(it)} is out of place`,
      text: `The map says: ${placeText(it)}. It's on the out-of-place list for this count.`,
    };
    return true;
  }
  if (SC.task === "pick") {
    if (it.shippedAt) {
      SC.view = { type: "info", text: `${itemName(it)} was already shipped (${placeText(it)}).` };
      return true;
    }
    // On hold (6A): not picked, so it can't ship.
    if (onHold(it)) {
      SC.view = {
        type: "bad",
        big: `${itemName(it)} is on hold`,
        text: `${it.hold}. An admin releases it before it can ship.`,
      };
      return true;
    }
    if (!PL.ids.includes(it.id)) {
      SC.view = { type: "pickadd", id: it.id };
      return true;
    }
    if (PL.picked.includes(it.id)) {
      SC.view = { type: "info", text: `${itemName(it)} is already picked.` };
      return true;
    }
    PL.picked.push(it.id);
    persist();
    renderInHand();
    const t = pickStats();
    SC.view = {
      type: "ok",
      big: `Picked ${itemName(it)}`,
      text: `${t.picked} of ${t.n} picked.${t.picked === t.n ? " All picked: scan a dock label to ship them." : ""}`,
    };
    return true;
  }
  return false;
}
function taskBar() {
  if (SC.task === "count" && CT) {
    const S = ctStats();
    return `<div class="taskbar"><span><b>Counting ${esc(ctName())}</b><small>${S.seen + S.miss} of ${S.n} checked${S.extra ? ` · ${S.extra} out of place` : ""}</small></span><button class="btn" type="button" data-sc="tasklist">See the list</button></div>`;
  }
  if (SC.task === "pick") {
    const t = pickStats();
    // The next item to pick in walking order (UX 4), where it is, and the one after it.
    const [nx, then] = pickOrder(PL.ids).filter(i => !i.shippedAt && !onHold(i) && !PL.picked.includes(i.id));
    return (
      `<div class="taskbar"><span><b>Picking</b><small>${t.picked} of ${t.n} picked${t.shipped ? ` · ${t.shipped} shipped` : ""}</small></span><button class="btn" type="button" data-sc="tasklist">See the list</button></div>` +
      (nx
        ? `<div class="picknext"><small>Next on the list (${t.picked + 1} of ${t.n})</small><b class="big">${esc(placeText(nx))}</b><p>${esc(itemName(nx))} · ${esc(typeName(nx))} · label <b>${esc(labelWords(nx.code))}</b></p>${then ? `<small>Then: ${esc(placeText(then))} · label ${esc(labelWords(then.code))}</small>` : ""}</div>`
        : "")
    );
  }
  return "";
}
const taskPrompt = () =>
  SC.task === "count"
    ? `Scan each item label on ${CT ? ctName() : "this aisle"}.`
    : "Scan each item on the pick list, then a dock label to ship them.";

/* ============ pick list ============ */
// Items on hold (6A) aren't counted to pick: they can't ship until released.
function pickStats() {
  const its = PL.ids.map(findAny).filter(Boolean),
    sh = its.filter(i => i.shippedAt).length,
    held = its.filter(onHold).length;
  return {
    n: its.length - sh - held,
    picked: its.filter(i => !i.shippedAt && !onHold(i) && PL.picked.includes(i.id)).length,
    shipped: sh,
    held,
  };
}
// Walking order: walkway by walkway; down one and back up the next, so nobody doubles back.
function pickOrder(ids) {
  // Loads on the floor come after the walkways, by floor storage letter, then On the floor – other; anything that
  // needs a spot (it can be on the list after an Undo) comes last.
  const wi = it =>
      onFloor(it)
        ? WALKS.length + (onOther(it) ? 91 : it.floor.charCodeAt(0))
        : it.rack
          ? pickGroup(it).startsWith("shelf:")
            ? WALKS.length + 50 // shelves (BA:6) after the walkways, before the floor
            : pickGroup(it) === "lost"
              ? WALKS.length + 99
              : WALKS.findIndex(w => w.id === pickGroup(it))
          : WALKS.length + 100,
    far = it => (it.rack && !onFloor(it) && RK(it.rack) ? RK(it.rack).len - it.at : 0);
  return ids
    .map(findAny)
    .filter(Boolean)
    .sort((a, b) => {
      if (!!a.shippedAt !== !!b.shippedAt) return a.shippedAt ? 1 : -1;
      const wa = wi(a),
        wb = wi(b);
      if (wa !== wb) return wa - wb;
      const da = far(a),
        db = far(b);
      return wa % 2 ? db - da : da - db;
    });
}
// The heading a pick list item comes under: its walkway, its shelf (BA:6), its floor storage, Needs a spot, or Shipped;
// "lost" for an item on a rack or shelf this phone doesn't know.
const pickGroup = it => {
  if (it.shippedAt) return "ship";
  if (onFloor(it)) return "floor:" + it.floor;
  if (!it.rack) return "spot";
  const f = faceOfItem(it);
  return !f ? "lost" : isShelf(f) ? "shelf:" + it.rack : FC(f).walk;
};
function pickGroupName(it) {
  const k = pickGroup(it);
  return k === "ship"
    ? "Shipped"
    : k === "spot"
      ? "Needs a spot"
      : onFloor(it)
        ? onOther(it)
          ? OTHER_NAME
          : `Floor ${it.floor}`
        : k === "lost"
          ? "No longer on the map"
          : k.startsWith("shelf:")
            ? RK(it.rack).name
            : `Walkway ${WALKS.find(x => x.id === k).name}`;
}
// ---- customer requests (CR, ADR 0020) ----
// Requests customers sent from their page, not yet answered (src/sync.js hears them): at the top of the pick list.
// Add to pick list puts the items found on the list, each marked "Requested by <customer>" (PL.asked), and marks the
// request added; Dismiss (asked once more) marks it dismissed, and the customer sees it wasn't taken. A request whose
// items have all shipped since it was sent is answered Already shipped instead (QA wave 3), and the customer sees that.
let REQS = [],
  reqAsk = null; // the request whose Dismiss is being asked
const reqWhen = ms =>
  new Date(ms).toDateString() === new Date().toDateString()
    ? `Today ${new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
// A request's items as this phone knows them: found (not shipped), shipped, or missing (not on this phone).
function reqItems(r) {
  const found = [],
    shipped = [],
    missing = [];
  for (const c of r.codes) {
    const it = byCode(c);
    if (it && !it.shippedAt) found.push(it);
    else if (it) shipped.push(c);
    else missing.push(c);
  }
  return { found, shipped, missing };
}
function reqsHtml() {
  if (!REQS.length) return "";
  return (
    `<section class="reqs" aria-labelledby="reqsT"><h3 id="reqsT">Requests from customers</h3>` +
    REQS.map(r => {
      const { found, shipped, missing } = reqItems(r),
        on = found.filter(i => PL.ids.includes(i.id)).length,
        allShipped = !found.length && !missing.length;
      return (
        `<div class="req" data-req="${esc(r.id)}"><p class="reqwho"><b>${esc(r.name)}</b> asked for ${plural(r.codes.length, "item", "items")}<small>${esc(r.by)} · ${esc(reqWhen(r.at))}</small></p>` +
        (r.note ? `<p class="reqnote">“${esc(r.note)}”</p>` : "") +
        `<ul class="reqits">${found.map(i => `<li><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>${esc(placeText(i))} · label ${esc(i.code.slice(2))}${PL.ids.includes(i.id) ? " · already on the list" : ""}</small></li>`).join("")}${shipped.map(c => `<li class="reqgone">Label ${esc(c.slice(2))}<small>Already shipped</small></li>`).join("")}${missing.map(c => `<li class="reqgone">Label ${esc(c.slice(2))}<small>Not in the warehouse now</small></li>`).join("")}</ul>` +
        (reqAsk === r.id
          ? `<p class="reqq">Dismiss ${esc(r.name)}'s request? They'll see it wasn't taken.</p><div class="btns"><button class="btn bad" type="button" data-rq="dismiss" data-id="${esc(r.id)}">Dismiss request</button><button class="btn" type="button" data-rq="keep" data-id="${esc(r.id)}">Keep it</button></div>`
          : `<div class="btns">${allShipped ? `<button class="btn go" type="button" data-rq="shipped" data-id="${esc(r.id)}">Mark as already shipped</button>` : `<button class="btn go" type="button" data-rq="add" data-id="${esc(r.id)}"${found.length ? "" : " disabled"}>${found.length - on ? `Add ${found.length - on === 1 ? "it" : plural(found.length - on, "item", "items")} to pick list` : found.length ? "Mark as on the pick list" : "Nothing to add"}</button>`}<button class="btn" type="button" data-rq="ask" data-id="${esc(r.id)}">Dismiss</button></div>`) +
        `</div>`
      );
    }).join("") +
    `</section>`
  );
}
function answerReq(id, act) {
  const r = REQS.find(x => x.id === id);
  if (!r) return;
  if (act === "ask" || act === "keep") {
    reqAsk = act === "ask" ? id : null;
    renderPick();
    $(`#pickBody [data-rq="${act === "ask" ? "dismiss" : "ask"}"][data-id="${CSS.escape(id)}"]`)?.focus({
      preventScroll: true,
    });
    return;
  }
  // Already shipped only while every item has: worked out again, in case one came back since the button was drawn.
  if (act === "shipped" && (reqItems(r).found.length || reqItems(r).missing.length)) return renderPick();
  reqAsk = null;
  REQS = REQS.filter(x => x !== r);
  if (act === "add") {
    const add = reqItems(r).found.filter(i => !PL.ids.includes(i.id));
    PL.asked = PL.asked || {};
    for (const i of reqItems(r).found) {
      if (!PL.ids.includes(i.id)) PL.ids.push(i.id);
      PL.asked[i.id] = r.name;
    }
    Sync.answerRequest(r.id, "added");
    persist();
    toast(`Added ${plural(add.length, "item", "items")} for ${r.name} to the pick list.`);
  } else if (act === "shipped") {
    Sync.answerRequest(r.id, "shipped");
    toast(`Marked ${r.name}'s request as already shipped.`);
  } else {
    Sync.answerRequest(r.id, "dismissed");
    toast(`Dismissed ${r.name}'s request.`);
  }
  renderInHand();
  renderPick();
  // The cursor goes to the next request, or the list's first button: not the jobs box, where it would hold off
  // live updates (someone typing there keeps what they typed).
  (
    $("#pickBody .req .btn:not([disabled])") ||
    $('#pickBody [data-pk="scan"]') ||
    $('#pick [data-close="pick"]')
  )?.focus({ preventScroll: true });
}
function togglePick(id) {
  const it = findAny(id);
  if (PL.ids.includes(id)) {
    PL.ids = PL.ids.filter(x => x !== id);
    PL.picked = PL.picked.filter(x => x !== id);
    toast(`Removed ${itemName(it)} from the pick list.`);
  } else {
    PL.ids.push(id);
    toast(`Added ${itemName(it)} to the pick list (${plural(PL.ids.length, "item", "items")}).`);
  }
  persist();
  renderInHand();
  if (!$("#pick").hidden) renderPick();
}
function openPick() {
  Sync.refillSlips();
  openDlg("pick");
  renderPick();
}
// Add jobs' suggestions (UX 2): each job with its customer and how many items it has stored, then each customer's
// "Every … item". The words typed still pick: a suggestion only fills the box.
function pickSuggestions() {
  const jobs = new Map(),
    custs = new Map();
  for (const i of [...ITEMS, ...FLOOR_LOADS]) {
    const k = i.job.toLowerCase(),
      j = jobs.get(k) || { job: i.job, customer: i.customer || "", n: 0 };
    j.n++;
    jobs.set(k, j);
    if (i.customer) {
      const c = custs.get(i.customer.toLowerCase()) || { name: i.customer, n: 0 };
      c.n++;
      custs.set(i.customer.toLowerCase(), c);
    }
  }
  return (
    [...jobs.values()]
      .map(
        j =>
          `<option value="${esc(j.job)}" label="${esc([j.customer, plural(j.n, "item", "items")].filter(Boolean).join(" · "))}"></option>`,
      )
      .join("") +
    [...custs.values()]
      .map(
        c =>
          `<option value="${esc(c.name)}" label="Every ${esc(c.name)} item · ${plural(c.n, "item", "items")}"></option>`,
      )
      .join("")
  );
}
function renderPick() {
  const el = $("#pickBody"),
    its = pickOrder(PL.ids),
    t = pickStats(),
    keep = $("#pickIn")?.value || "",
    msg = $("#pickMsg")?.textContent || "",
    // A request's button keeps the cursor through a redraw (a new request or a change from another phone).
    onRq = document.activeElement?.closest?.("#pickBody [data-rq]"),
    rq = onRq && [onRq.dataset.rq, onRq.dataset.id];
  let h =
    slipsHtml() +
    reqsHtml() +
    `<form class="codeform" id="pickAdd" style="margin-top:0"><input id="pickIn" autocomplete="off" list="pickJobs" placeholder="Add a job or customer" aria-label="Jobs or customers to add, separated by commas"><button class="btn" type="submit">Add</button><datalist id="pickJobs">${pickSuggestions()}</datalist></form><p class="msg" id="pickMsg" aria-live="polite"></p>`;
  if (!its.length)
    h += `<p class="legend">The list is empty. Add a job or customer above, or open an item and tap <b>Add to pick list</b>.</p>`;
  else {
    h += `<div class="ctbar"><b>${plural(t.n, "item", "items")} to pick</b><span>${t.picked} picked${t.shipped ? ` · ${t.shipped} shipped` : ""}</span><div class="prog"><i style="width:${((t.picked / Math.max(1, t.n)) * 100).toFixed(1)}%"></i></div></div>
  <div class="btns"><button class="btn go" type="button" data-pk="scan">Scan to pick</button><button class="btn" type="button" data-pk="print">Print pick list</button><button class="btn" type="button" data-pk="clear">Clear list</button></div>`;
    let w = null;
    h +=
      `<ul class="ctlist">` +
      its
        .map(it => {
          const wk = pickGroup(it),
            head = wk !== w ? ((w = wk), `<li class="cthead">${esc(pickGroupName(it))}</li>`) : "",
            held = onHold(it),
            pk = PL.picked.includes(it.id) && !held;
          return (
            head +
            `<li class="${it.shippedAt ? "done" : held ? "held" : pk ? "here" : ""}"><label class="chk"><input type="checkbox" data-pk="tick" data-id="${it.id}"${pk || it.shippedAt ? " checked" : ""}${it.shippedAt || held ? " disabled" : ""}><span><b>${esc(itemName(it))}</b> · ${esc(typeName(it))}${held ? ` <span class="holdtag">On hold: ${esc(it.hold)}</span>` : ""}${PL.asked && PL.asked[it.id] ? ` <span class="reqtag">Requested by ${esc(PL.asked[it.id])}</span>` : ""}<small>${esc(placeText(it))} · label ${esc(labelWords(it.code))}</small></span></label><button class="xbtn" type="button" data-pk="rm" data-id="${it.id}" aria-label="Remove ${esc(itemName(it))} from the list">✕</button></li>`
          );
        })
        .join("") +
      `</ul>`;
    const ready = its.filter(i => !i.shippedAt && !onHold(i) && PL.picked.includes(i.id)).length;
    if (t.held)
      h += `<p class="msg bad">${plural(t.held, "item is", "items are")} on hold: ${t.held === 1 ? "it can't" : "they can't"} be picked or shipped until an admin releases ${t.held === 1 ? "it" : "them"}.</p>`;
    if (ready)
      h += `<div class="shipbar"><label>Ship from<select id="pickDock">${LAYOUT.filter(o => o.kind === "dock")
        .map((_, k) => `<option value="${k + 1}">Dock ${k + 1}</option>`)
        .join(
          "",
        )}</select></label><button class="btn go" type="button" data-pk="ship">Ship ${plural(ready, "picked item", "picked items")}</button></div>`;
    if (t.shipped)
      h += `<div class="btns" style="margin-top:10px"><button class="btn" type="button" data-pk="clearshipped">Clear shipped from the list</button></div>`;
  }
  el.innerHTML = h;
  $("#pickIn").value = keep;
  $("#pickMsg").textContent = msg;
  if (rq) $(`#pickBody [data-rq="${rq[0]}"][data-id="${CSS.escape(rq[1])}"]`)?.focus({ preventScroll: true });
}
function pickDock(n) {
  const ids = PL.picked.filter(id => {
    const it = findAny(id);
    return it && !it.shippedAt && (it.rack || onFloor(it)) && !onHold(it);
  });
  if (!ids.length || !BY["D" + n]) return false;
  const moved = shipItems(ids, n);
  SC.view = {
    type: "ok",
    big: `Shipped ${moved.length > 1 ? plural(moved.length, "picked item", "picked items") : itemName(findAny(moved[0].id))}`,
    text: `from Dock ${n}.`,
    undo: true,
    slips: true,
  };
  changed();
  return true;
}
$("#pick").addEventListener("submit", e => {
  if (e.target.id !== "pickAdd") return;
  e.preventDefault();
  // Jobs or customers as typed, split at commas. A job adds every item stored for it (UX 2: it used to add only the
  // first); "4102" also finds the older "Job 4102". A customer's name adds every item stored for that customer.
  const nums = $("#pickIn")
      .value.split(/[,;\n]/)
      .map(x => x.trim())
      .filter(Boolean),
    stored = [...ITEMS, ...FLOOR_LOADS],
    add = [],
    miss = [],
    dup = [];
  let n = 0;
  nums.forEach(w => {
    const t = w.toLowerCase().replace(/^job\s*/, ""),
      its = stored.filter(
        i => [t, "job " + t].includes(i.job.toLowerCase()) || (i.customer || "").toLowerCase() === w.toLowerCase(),
      ),
      fresh = its.filter(i => !PL.ids.includes(i.id));
    if (!its.length) miss.push(w);
    else if (!fresh.length) dup.push(w);
    else {
      fresh.forEach(i => PL.ids.push(i.id));
      n += fresh.length;
      add.push(w);
    }
  });
  $("#pickIn").value = "";
  persist();
  renderInHand();
  renderPick();
  $("#pickMsg").className = "msg " + (miss.length ? "bad" : "ok");
  $("#pickMsg").textContent = nums.length
    ? [
        add.length ? `Added ${plural(n, "item", "items")} for ${add.join(", ")}.` : "",
        dup.length ? `Already on the list: ${dup.join(", ")}.` : "",
        miss.length ? `Not on any rack or the floor: ${miss.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "Type one or more jobs or customers.";
  $("#pickIn").focus();
});
$("#pick").addEventListener("change", e => {
  const c = e.target.closest('[data-pk="tick"]');
  if (!c) return;
  const id = c.dataset.id;
  PL.picked = c.checked ? [...new Set([...PL.picked, id])] : PL.picked.filter(x => x !== id);
  persist();
  renderPick();
  $(`#pickBody [data-pk="tick"][data-id="${id}"]`)?.focus({ preventScroll: true });
});
$("#pick").addEventListener("click", e => {
  const q = e.target.closest("[data-rq]");
  if (q) return answerReq(q.dataset.id, q.dataset.rq);
  const b = e.target.closest("[data-pk]");
  if (!b || b.dataset.pk === "tick") return;
  const a = b.dataset.pk,
    id = b.dataset.id;
  if (a === "scan") {
    closeDlg("pick");
    SC.task = "pick";
    openScan({ camera: true });
    return;
  }
  if (a === "rm") {
    if (PL.asked) delete PL.asked[id];
    PL.ids = PL.ids.filter(x => x !== id);
    PL.picked = PL.picked.filter(x => x !== id);
  }
  if (a === "clear") {
    if (!confirm("Clear the whole pick list?")) return;
    PL = { ids: [], picked: [], asked: {} };
  }
  if (a === "clearshipped") {
    PL.ids = PL.ids.filter(x => !findAny(x)?.shippedAt);
    PL.picked = PL.picked.filter(x => PL.ids.includes(x));
  }
  if (a === "print") {
    printPick();
    return;
  }
  if (a === "ship") {
    const n = +$("#pickDock").value,
      ids = PL.picked.filter(x => {
        const it = findAny(x);
        return it && !it.shippedAt && !onHold(it);
      });
    const moved = shipItems(ids, n);
    changed();
    toast(`Shipped ${plural(moved.length, "item", "items")} from Dock ${n}.`, { undo: true });
    // The packing slips are offered at the top of the list (slipsHtml).
    renderPick();
    $('#pickBody [data-pk="slips"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === "slips" && SLIPS) return printSlips(SLIPS.recs);
  if (a === "slip" && SLIPS && SLIPS.recs[+b.dataset.k]) return printSlips([SLIPS.recs[+b.dataset.k]]);
  if (a === "slipsdone") SLIPS = null;
  persist();
  renderInHand();
  renderPick();
});
// ---- packing slips (6A, src/slip.js) ----
// One slip per shipping record (one per customer each time items ship). After a ship, the pick list and the scanner
// offer them (SLIPS: that ship's records, on this phone only); later a shipped item's slip is printed again from the
// scanner (scan its label: Print its packing slip), from the items this phone still keeps.
let SLIPS = null;
const printSlips = recs => printNow(recs.map(r => slipHtml(r, { name: COMPANY.name, logo: COMPANY.logo })).join(""));
const lastShip = it => (it.hist || []).filter(h => h.how === "ship").pop() || {};
function slipOfItem(it) {
  const h = it && it.shippedAt ? lastShip(it) : {};
  if (!h.slip) return null;
  const its = SHIPPED.filter(i => i.shippedAt && lastShip(i).slip === h.slip),
    rec = shipmentsOf(
      its.map(i => ({ it: i, from: lastShip(i).from })),
      { at: it.shippedAt, dock: it.dock, by: h.by || "", email: "" },
    )[0];
  return rec ? { ...rec, slip: h.slip } : null;
}
function slipsHtml() {
  if (!SLIPS) return "";
  const n = SLIPS.recs.reduce((s, r) => s + r.items.length, 0),
    many = SLIPS.recs.length > 1;
  return `<section class="slipsdone" aria-labelledby="slipsT"><p class="big" id="slipsT">✓ Shipped ${plural(n, "item", "items")} from Dock ${esc(SLIPS.recs[0].dock)}</p><small>${esc(clock(SLIPS.at))} · ${esc(SLIPS.recs[0].by)}</small><div class="btns"><button class="btn go" type="button" data-pk="slips">Print packing ${many ? `slips (${SLIPS.recs.length})` : "slip"}</button></div>${
    many
      ? `<p class="legend">One slip per customer:</p><ul class="sliplist">${SLIPS.recs
          .map(
            (r, k) =>
              `<li><span><b>${esc(r.customer || "No customer")}</b><small>${plural(r.items.length, "item", "items")} · ${esc(r.slip)}</small></span><button class="btn" type="button" data-pk="slip" data-k="${k}">Print</button></li>`,
          )
          .join("")}</ul>`
      : `<p class="legend">${esc(SLIPS.recs[0].slip)}. Print it again later by scanning one of its items.</p>`
  }<div class="btns"><button class="btn" type="button" data-pk="slipsdone">Done</button></div></section>`;
}
function printPick() {
  const its = pickOrder(PL.ids).filter(i => !i.shippedAt);
  let w = null;
  printNow(
    `<div class="picksheet"><h1>Pick list</h1><p>${esc(new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" }))} · ${plural(its.length, "item", "items")} · in walking order</p><table><thead><tr><th style="width:24pt">✓</th><th>Job</th><th>What</th><th>Where</th><th>Label</th></tr></thead><tbody>${its
      .map(i => {
        const wk = pickGroup(i),
          head = wk !== w ? ((w = wk), `<tr class="wk"><td colspan="5">${esc(pickGroupName(i))}</td></tr>`) : "";
        return (
          head +
          `<tr><td>☐</td><td>${esc(itemName(i))}${PL.asked && PL.asked[i.id] ? `<br><small>Requested by ${esc(PL.asked[i.id])}</small>` : ""}</td><td>${esc(typeName(i))}</td><td>${esc(placeText(i))}</td><td>${esc(i.code.slice(2))}</td></tr>`
        );
      })
      .join("")}</tbody></table></div>`,
  );
}
$("#pickOv").addEventListener("click", openPick);

/* ============ today's activity ============ */
// Everything moved, added or shipped today, grouped by who did it (src/today.js), from what every item already carries:
// no reads of its own. Opened from the Recently moved card; drawn again when a change arrives from another phone
// (the row that had the cursor keeps it). A row for an item still in the warehouse opens it, as search does.
function openToday() {
  openDlg("today");
  renderToday();
}
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function todayLine(e) {
  const to = esc(e.to || ""),
    from = esc(e.from || "");
  if (e.kind === "shipped") return `Shipped${from ? ` from ${from}` : ""}`;
  if (e.kind === "added")
    return e.how === "import"
      ? `Imported${to && e.to !== "Needs a spot" ? ` to ${to}` : " · needs a spot"}`
      : `Added${to ? (e.to === "Needs a spot" ? " · needs a spot" : ` to ${to}`) : ""}`;
  return `Moved to <b>${to}</b>${from ? ` from ${from}` : ""}${e.how === "scan" ? " · scanned" : ""}`;
}
function renderToday() {
  const all = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED],
    A = todayActivity(all, { where: whereText, you: { email: Sync.email(), name: ME() } }),
    had = document.activeElement?.closest?.("#todayBody [data-tkey]")?.dataset.tkey,
    day = new Date().toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  let h = `<p class="tsub" id="todaySum">${esc(day)} · ${A.total.all ? `${countWords(A.total)} by ${plural(A.people.length, "person", "people")}` : "nothing moved, added or shipped yet"}</p>`;
  if (A.people.length)
    h +=
      `<ul class="ctlist todaylist">` +
      A.people
        .map(
          p =>
            `<li class="cthead"><span class="twho">${esc(p.who)}</span><span class="tcount">${countWords(p)}</span></li>` +
            p.events
              .map(e => {
                const it = findAny(e.id),
                  name = it ? `<b>${esc(itemName(it))}</b> · ${esc(typeName(it))}` : "<b>An item since deleted</b>",
                  body = `<span class="tkind t-${e.kind}">${e.kind === "moved" ? "Moved" : e.kind === "added" ? "Added" : "Shipped"}</span><span class="tbody">${name}<small>${todayLine(e)} · ${clock(e.t)}</small></span>`,
                  key = esc(`${e.id}:${e.kind}:${e.t}`),
                  open = it && !it.shippedAt;
                return open
                  ? `<li class="trow"><button type="button" data-tkey="${key}" data-titem="${esc(e.id)}">${body}</button></li>`
                  : `<li class="trow" data-tkey="${key}">${body}</li>`;
              })
              .join(""),
        )
        .join("") +
      `</ul>`;
  else h += `<p class="legend">Moves, new items and shipping show here as they happen, by whoever did them.</p>`;
  $("#todayBody").innerHTML = h;
  if (had) $(`#todayBody button[data-tkey="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}
$("#todayOpen").addEventListener("click", openToday);
// Show all / Show fewer under Needs attention, and the need attention tile (QA 2): the tile opens the whole list and
// brings the card into view.
$("#attnMore").addEventListener("click", () => {
  st.attnAll = !st.attnAll;
  renderOverview();
});
$("#tiles").addEventListener("click", e => {
  if (!e.target.closest("#attnTile")) return;
  st.attnAll = true;
  renderOverview();
  // Its heading clear of the header, which is taller on a phone (two rows).
  $("#attnCard").style.scrollMarginTop = $(".top").offsetHeight + 12 + "px";
  $("#attnCard").scrollIntoView({ block: "start", behavior: RM.matches ? "auto" : "smooth" });
});
$("#today").addEventListener("click", e => {
  const b = e.target.closest("[data-titem]");
  if (!b) return;
  closeDlg("today");
  goToItem(b.dataset.titem);
});

/* ============ trends ============ */
// Moves per day for the last 7 days, from every recorded move (last moves, history and shipping).
function trendData() {
  const days = [],
    t0 = new Date();
  t0.setHours(0, 0, 0, 0);
  for (let k = 6; k >= 0; k--) {
    const d = new Date(t0);
    d.setDate(d.getDate() - k);
    days.push({ d, n: 0 });
  }
  const seen = new Set(),
    add = (id, t) => {
      if (!t) return;
      const key = id + ":" + Math.round(t / 1000);
      if (seen.has(key)) return;
      seen.add(key);
      for (let k = 6; k >= 0; k--)
        if (t >= days[k].d.getTime()) {
          if (k < 6 || t < days[6].d.getTime() + 864e5) days[k].n++;
          return;
        }
    };
  [...ITEMS, ...FLOOR_LOADS, ...SHIPPED].forEach(it => {
    add(it.id, it.t);
    // Not moves: details changed, imported, Still here (FP:1), pins (FP:2), damage marks (7A) and holds (6A).
    (it.hist || []).forEach(
      h => !["details", "import", "seen", "pin", "damage", "hold"].includes(h.how) && add(it.id, h.t),
    );
    if (it.shippedAt) add(it.id, it.shippedAt);
  });
  return days;
}
const dayName = (d, k) => (k === 6 ? "Today" : d.toLocaleDateString([], { weekday: "short" }));
function trendSvg(days) {
  const W = 320,
    H = 150,
    pl = 30,
    pt = 18,
    pb = 24,
    ih = H - pt - pb,
    mx = Math.max(1, ...days.map(x => x.n)),
    step = mx <= 4 ? 1 : mx <= 10 ? 5 : mx <= 40 ? 10 : mx <= 100 ? 25 : 50,
    top = Math.ceil(mx / step) * step,
    cw = (W - pl) / 7,
    bw = cw * 0.58,
    y = v => pt + ih - (v / top) * ih,
    peak = days.reduce((a, b, k) => (b.n > days[a].n ? k : a), 0);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Moves per day for the last 7 days: ${days.map((x, k) => `${dayName(x.d, k)} ${x.n}`).join(", ")}.">`;
  [top / 2, top].forEach(v => {
    s += `<line class="c-grid" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="c-lbl" x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  });
  days.forEach((x, k) => {
    const cx = pl + cw * k + cw / 2,
      x0 = cx - bw / 2,
      y0 = y(x.n),
      h = pt + ih - y0,
      r = Math.min(4, h);
    if (x.n)
      s += `<path class="c-bar" data-i="${k}" d="M${x0} ${pt + ih}V${y0 + r}Q${x0} ${y0} ${x0 + r} ${y0}H${x0 + bw - r}Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + r}V${pt + ih}Z"/>`;
    if (k === 6 || k === peak) s += `<text class="c-val" x="${cx}" y="${y0 - 5}" text-anchor="middle">${x.n}</text>`;
    s += `<text class="c-lbl" x="${cx}" y="${H - 7}" text-anchor="middle"${k === 6 ? ' font-weight="700"' : ""}>${dayName(x.d, k)}</text><rect class="c-hit" data-i="${k}" x="${pl + cw * k}" y="0" width="${cw}" height="${H}"/>`;
  });
  return s + `<line class="c-base" x1="${pl}" x2="${W}" y1="${pt + ih}" y2="${pt + ih}"/></svg>`;
}
function renderTrends() {
  const days = trendData(),
    all = [];
  Object.values(FACES).forEach(F =>
    allLevels(RK(F.rack)).forEach(l => all.push({ f: F.id, l, p: fillOf(F.id, l.id) })),
  );
  const full = all.sort((a, b) => b.p - a.p).slice(0, 3),
    old = ITEMS.slice()
      .sort((a, b) => a.t - b.t)
      .slice(0, 3),
    wk = days.reduce((a, b) => a + b.n, 0);
  $("#trends").innerHTML =
    `<p class="tsub">Moves recorded each day, last 7 days · ${wk} in all</p><div class="chartwrap">${trendSvg(days)}<div class="ttip" hidden></div></div>
 <details class="tdata"><summary>Show as a table</summary><table><thead><tr><th>Day</th><th>Moves</th></tr></thead><tbody>${days.map((x, k) => `<tr><td>${dayName(x.d, k)} ${x.d.toLocaleDateString([], { month: "short", day: "numeric" })}</td><td>${x.n}</td></tr>`).join("")}</tbody></table></details>
 <h4 class="hh">Fullest levels</h4><ul class="list">${full.map(x => `<li><button type="button" data-face="${x.f}"><b>${faceName(x.f)}</b> · ${esc(lvWords(x.l))}<small>${Math.round(x.p * 100)}% full · ${RK(FC(x.f).rack).name}</small></button></li>`).join("")}</ul>
 <h4 class="hh">Sitting longest</h4><ul class="list">${old.map(i => `<li><button type="button" data-item="${i.id}"><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>Not moved since ${when(i.t)} · ${esc(placeText(i))}</small></button></li>`).join("")}</ul>`;
  const wrap = $("#trends .chartwrap"),
    tip = wrap.querySelector(".ttip"),
    svg = wrap.querySelector("svg");
  const show = e => {
      const h = e.target.closest(".c-hit");
      if (!h) {
        hide();
        return;
      }
      const k = +h.dataset.i,
        x = days[k],
        b = svg.getBoundingClientRect(),
        wb = wrap.getBoundingClientRect(),
        vb = 320,
        sc = b.width / vb,
        bar = svg.querySelector(`.c-bar[data-i="${k}"]`);
      svg.classList.add("hov");
      svg.querySelectorAll(".c-bar.on").forEach(n => n.classList.remove("on"));
      if (bar) bar.classList.add("on");
      tip.textContent = `${dayName(x.d, k)} ${x.d.toLocaleDateString([], { month: "short", day: "numeric" })} · ${plural(x.n, "move", "moves")}`;
      tip.hidden = false;
      const r = h.getBoundingClientRect(),
        by = bar ? bar.getBoundingClientRect().top : b.top + b.height * 0.8;
      tip.style.left = Math.max(70, Math.min(wb.width - 70, r.left + r.width / 2 - wb.left)) + "px";
      tip.style.top = by - wb.top + "px";
    },
    hide = () => {
      tip.hidden = true;
      svg.classList.remove("hov");
    };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointerdown", show);
}

/* ============ recently viewed ============ */
let RV = [];
try {
  RV = JSON.parse(localStorage.getItem("ns-recent") || "[]");
} catch (e) {}
function rvAdd(k, id) {
  RV = [{ k, id }, ...RV.filter(x => !(x.k === k && x.id === id))].slice(0, 6);
  try {
    localStorage.setItem("ns-recent", JSON.stringify(RV));
  } catch (e) {}
}

/* ============ larger text ============ */
function syncText() {
  // In the account menu (UI review R3): ticked while on.
  $("#textSize").setAttribute("aria-checked", String(html.dataset.text === "big"));
}
$("#textSize").addEventListener("click", () => {
  if (html.dataset.text === "big") delete html.dataset.text;
  else html.dataset.text = "big";
  try {
    html.dataset.text ? localStorage.setItem("ns-text", "big") : localStorage.removeItem("ns-text");
  } catch (e) {}
  syncText();
  fitPage();
  if (st.view === "av") {
    drawElev();
  } else if (st.view === "fv") renderFloorView();
});
syncText();
// ---- data and account section ----
// Export to Excel (BA:2b): a real .xlsx with an Items sheet and a Space sheet. The file maker (src/export.js) is
// loaded only now; the service worker keeps it like every built file, so this works offline too.
// One row of the Items (or Shipped) sheet. A shipped item's Where is where it left from, as its history says.
function exportRow(it) {
  const shipped = !!it.shippedAt,
    F = it.rack && !shipped ? faceOfItem(it) : null,
    lv = it.rack && !shipped ? levelOf(it) : null,
    t = TYPES[it.type],
    shipFrom = shipped ? ((it.hist || []).filter(h => h.how === "ship").pop() || {}).from || "" : "";
  return {
    customer: it.customer || "",
    job: it.job,
    po: it.po === "None" ? "" : it.po, // older items may have the word saved; it means no PO
    itemNo: it.itemNo || "",
    ...Object.fromEntries(SLOTS.map(k => [k, fieldValue(it, k)])), // the company's own fields (What you track)
    label: it.code,
    type: t.name,
    size: t.sized ? SIZEN[sizeOf(it)] : "",
    l: it.l,
    w: it.w,
    h: it.h,
    weight: goodWeight(it.weight) ? it.weight : null,
    // On a shelf (BA:6): no aisle; its section is the unit its label names (BA:6b); where says "Shelf 1, level 2".
    aisle: F && !isShelf(F) ? FC(F).letter : "",
    level: lv ? lv.name : "",
    section: F && !(isShelf(F) && it.at + along(it) > RK(it.rack).len) ? secOf(it) : null,
    where: shipped ? shipFrom : whereText(it),
    // On the floor – other with a pin (FP:2): Yes; blank otherwise.
    onMap: !shipped && pinnedOf(it) ? "Yes" : "",
    attention: !shipped && needsAttn(it) ? "Yes" : "",
    damaged: it.damage || "",
    hold: onHold(it) ? it.hold : "",
    notes: it.note || "",
    by: it.by || "",
    movedAt: it.t || null,
    addedAt: it.addedAt || null,
    shippedAt: it.shippedAt || null,
    dock: it.dock || "",
  };
}
// Hands the person a file: the phone's own download.
function saveFile(bytes, type, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
async function excelExport() {
  const items = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot].map(exportRow);
  const btn = $("#xlsxBtn");
  btn.disabled = true;
  try {
    const { workbook } = await import("./export.js");
    const d = new Date(),
      p = n => String(n).padStart(2, "0");
    saveFile(
      workbook(items, spaceNow(), storageRows(), fieldBoxes(COMPANY.fields)),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      `warehouse-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`,
    );
  } catch (e) {
    console.error(e);
    toast("The Excel file couldn't be made. Try again.");
  } finally {
    btn.disabled = false;
  }
}
$("#xlsxBtn").addEventListener("click", excelExport);

// Download everything (admins): a .zip with an Excel file to read (src/export.js) and data.json, an exact copy of every
// document read fresh from the database (Sync.readEverything), for putting the data back later (src/backup.js).
// Needs a connection; reads each document once per press. Firestore's nightly backup is separate (ADR 0017).
// One History row per history entry, in the words the item's History uses (histHtml).
function historyWhat(h) {
  if (h.how === "details") return `Details changed${h.what ? `: ${h.what}` : ""}`;
  if (h.how === "import") return "Imported";
  if (h.how === "seen") return `Still here, ${h.what || ""}`;
  if (h.how === "pin") return PIN_WORDS[h.what] || "Pin moved";
  if (h.how === "damage") return damageWhat(h);
  if (h.how === "hold") return holdWhat(h);
  if (h.how === "ship") return "Shipped";
  return h.how === "scan" ? "Moved (scanned)" : "Moved";
}
async function downloadEverything() {
  const btn = $("#backupBtn"),
    msg = $("#backupMsg");
  if (!ADMIN) return;
  btn.disabled = true;
  msg.className = "msg";
  msg.textContent = "Making the file…";
  try {
    const [{ everythingWorkbook }, B] = await Promise.all([import("./export.js"), import("./backup.js")]);
    const data = await Sync.readEverything(B.BACKUP_COLLECTIONS, B.BACKUP_META),
      onMap = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot],
      // Shipped items from the fresh read: the phone keeps only the last 8 days of them, the database 60.
      shipped = Object.entries(data.items)
        .filter(([, d]) => d.shippedAt)
        .map(([id, d]) => ({ ...d, id }))
        .sort((a, b) => b.shippedAt - a.shippedAt),
      history = [...onMap, ...shipped].flatMap(it =>
        (it.hist || []).map(h => ({
          label: it.code,
          customer: it.customer || "",
          job: it.job,
          t: h.t,
          by: h.by,
          what: historyWhat(h),
          from: h.from || "",
          to: h.to || "",
        })),
      ),
      // The shipping record (5B): one row per item shipped, newest first.
      shipments = Object.values(data.shipments || {})
        .sort((a, b) => b.at - a.at)
        .flatMap(sh =>
          (Array.isArray(sh.items) ? sh.items : []).map(r => ({
            ...r,
            at: sh.at,
            dock: sh.dock,
            by: sh.by,
            customer: sh.customer,
            label: r.code,
            type: (TYPES[r.type] || {}).name || r.type || "",
          })),
        ),
      people = Object.entries(data.allowed)
        .map(([email, p]) => ({ email, admin: !!p.admin }))
        .sort((a, b) => (a.email < b.email ? -1 : 1)),
      xlsx = everythingWorkbook({
        items: onMap.map(exportRow),
        shipped: shipped.map(exportRow),
        shipments,
        history,
        people,
        space: spaceNow(),
        boxes: fieldBoxes(COMPANY.fields),
      }),
      now = Date.now(),
      json = B.backupJson(data, { project: Sync.projectId(), madeAt: now, madeBy: Sync.email() });
    saveFile(B.backupZip(xlsx, json), "application/zip", B.backupName(now));
    msg.textContent = `Downloaded: ${plural(Object.keys(data.items).length, "item", "items")} and ${plural(people.length, "person", "people")}.`;
  } catch (e) {
    if (navigator.onLine) console.error(e);
    msg.className = "msg bad";
    msg.textContent = navigator.onLine
      ? "The file couldn't be made. Try again."
      : "Download everything needs an internet connection. Try again once you're online.";
  } finally {
    btn.disabled = false;
  }
}
$("#backupBtn").addEventListener("click", downloadEverything);

// Import items (SU:1, admins): a CSV file checked row by row (src/importcsv.js, loaded only now), then every good row
// added with a new item label number claimed from the database: where its Where cell says (IW), or to Needs a spot.
// Nothing is saved before Import.
// The ids of this phone's last import are kept on the phone, for Print labels › Labels for the last import.
const importKey = () => "wm-import-" + Sync.uid();
function lastImport() {
  let ids = [];
  try {
    ids = JSON.parse(localStorage.getItem(importKey()) || "[]");
  } catch (e) {}
  return (Array.isArray(ids) ? ids : [])
    .map(findAny)
    .filter(it => it && !it.shippedAt)
    .sort((a, b) => (a.code < b.code ? -1 : 1));
}
const IM = {
  name: "",
  text: "",
  res: null,
  err: "",
  busy: false,
  done: 0,
  placed: 0,
  hasWhere: false,
  note: "",
  shown: "",
};
// Import's Where column (IW): where each row goes on the map as it is now, in the file's order, each taking its room
// before the next (side by side from the start of the section). { put: { F, r, lv, at } | { floor, note } } or
// { why } (it goes to Needs a spot, saying why). readWhere (src/importcsv.js) reads the cell without the map.
function planWhere(rows, readWhere) {
  const more = [];
  return rows.map(({ item, where }) => {
    const w = readWhere(where);
    if (!w) return { why: "no Where." };
    if (w.kind === "needs") return { why: "the file says Needs a spot." };
    if (w.kind === "bad") return { why: `"${where.slice(0, 40)}" isn't a label or a Where from the export.` };
    if (w.kind === "past") return { why: `"${where.slice(0, 60)}" is past the end, not a place on it.` };
    if (w.kind === "gone") return { why: "the export says its rack or shelf is no longer on the map." };
    if (w.kind === "floor")
      return floorOf(w.letter) ? { put: { floor: w.letter } } : { why: `there's no Floor ${w.letter} on the map.` };
    if (w.kind === "other") {
      const note = cleanNote(w.note);
      return note
        ? { put: { floor: OTHER, note } }
        : { why: `${OTHER_NAME} needs a note of where (${OTHER_NAME}: by Dock 2).` };
    }
    let L;
    if (w.kind === "shelf") {
      const F = Object.values(SHELF_FACES).find(f => tidyName(RK(f.rack).name) === w.name);
      if (!F) return { why: `there's no ${where.split(",")[0].trim().slice(0, 40)} on the map.` };
      const r = RK(F.rack),
        lv = r.levels.find(l => l.name.toLowerCase() === w.level);
      if (!lv) return { why: `${r.name} has no ${w.level}.` };
      L = { F, r, lv, a: 0, b: r.len };
    } else {
      let p = w;
      if (w.kind === "aisle") {
        const F = faceByLetter(w.letter),
          lvs = F ? levelsIn(RK(F.rack), w.sec) : [], // that bay's levels (4A)
          k = lvs.findIndex(l => [l.name.toLowerCase(), lvWords(l).toLowerCase()].includes(w.level));
        if (F && k < 0)
          return { why: `${faceName(F.id)} has no ${/^level \d/.test(w.level) ? w.level : `${w.level} level`}.` };
        p = { letter: w.letter, lvl: k + 1, sec: w.sec };
      }
      L = locInfo(p);
      // The scan screen's words, without its advice about labels: "there's no Aisle Q on the map."
      if (L.err)
        return {
          why: L.err
            .replace(/^There is no aisle (\w)\.$/, "there's no Aisle $1 on the map.")
            .replace(/ (Take its labels down|Print new labels for .*)\.$/, "")
            .replace(/^./, c => c.toLowerCase()),
        };
    }
    const place = L.sec ? locName(L) : `${faceName(L.F.id)}, ${lvWords(L.lv)}`,
      misfitWhy = misfitWords(item, L.lv, L.r);
    if (misfitWhy) return { why: misfitWhy.charAt(0).toLowerCase() + misfitWhy.slice(1) };
    // Longer than the whole section (only when no depth is entered, or Too deep would have said so first).
    const run = along(item, L.r);
    if (run > L.b - L.a) return { why: `too long for ${place}: ${run} in along it, ${L.b - L.a} in there.` };
    const at = freeAt(L.F.id, L.lv.id, L.a, L.b, run, [], more);
    if (at == null) return { why: `${place} is full.` };
    more.push({ rack: L.F.rack, side: L.F.side, level: L.lv.id, at, l: item.l, w: item.w });
    return { put: { F: L.F, r: L.r, lv: L.lv, at } };
  });
}
// A shelf's name as readWhere gives it: lower case, dashes as hyphens, single spaces.
const tidyName = n =>
  String(n)
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
// Where each row goes, in short, so Import can tell the plan shown from the plan now (standard 24), not just how many.
const planKey = plan =>
  plan
    .map(x =>
      !x.put ? "-" : x.put.F ? `${x.put.F.id}|${x.put.lv.id}|${x.put.at}` : `${x.put.floor}|${x.put.note || ""}`,
    )
    .join(",");
// The rows Import would add, in the file's order: the ready ones, and the skipped ones too when Import them anyway.
const importRows = (r, anyway) => [...r.ready, ...(anyway ? r.skipped : [])].sort((a, b) => a.line - b.line);
const onMapNow = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot];
function renderImport() {
  const box = $("#importBox"),
    r = IM.res,
    rowList = (rows, words) =>
      `<ul class="implist">${rows
        .slice(0, 50)
        .map(x => `<li>Row ${x.line}: ${esc(words(x))}</li>`)
        .join("")}${rows.length > 50 ? `<li>and ${plural(rows.length - 50, "more row", "more rows")}</li>` : ""}</ul>`;
  if (IM.busy) box.innerHTML = `<p>Importing ${esc(IM.name)}…</p>`;
  else if (IM.done) {
    const left = IM.done - IM.placed,
      said =
        IM.placed === IM.done
          ? `Imported ${plural(IM.done, "item", "items")}, ${IM.done === 1 ? "where" : "each where"} the file said.`
          : IM.placed
            ? `Imported ${plural(IM.done, "item", "items")}: ${IM.placed} ${IM.placed === 1 ? "is" : "are"} where the file said, and ${left} ${left === 1 ? "is" : "are"} listed under Needs a spot until ${left === 1 ? "it is" : "they are"} put away.`
            : `Imported ${plural(IM.done, "item", "items")}. ${IM.done === 1 ? "It is" : "They are"} listed under Needs a spot until ${IM.done === 1 ? "it is" : "they are"} put away.`;
    box.innerHTML = `<p class="msg ok">${said} Print their labels and stick one on each.</p><div class="btns"><button class="btn go" type="button" data-imp="print">Print their labels</button></div>`;
  } else if (IM.err) box.innerHTML = `<p class="msg bad">${esc(IM.err)}</p>`;
  else if (r) {
    const anyway = !!$("#impAnyway")?.checked,
      n = r.ready.length + (anyway ? r.skipped.length : 0),
      rows = importRows(r, anyway),
      plan = r.hasWhere && IM.readWhere ? planWhere(rows, IM.readWhere) : [],
      put = plan.filter(x => x.put).length,
      off = rows.map((x, k) => ({ line: x.line, why: plan[k]?.why })).filter(x => x.why),
      // Rows read leniently (II): imported, each saying what was read differently from the file.
      eased = rows.filter(x => x.warn?.length);
    IM.shown = r.hasWhere ? planKey(plan) : "";
    const whereHtml =
      r.hasWhere && n
        ? `<p><b>${put === n ? (n === 1 ? "It goes" : `All ${n} go`) : put ? `${put} ${put === 1 ? "goes" : "go"}` : "None go"} where the file says.</b>${off.length ? ` ${off.length} ${off.length === 1 ? "goes" : "go"} to Needs a spot:` : ""}</p>${off.length ? rowList(off, x => x.why) : ""}`
        : "";
    box.innerHTML = `${IM.note ? `<p class="msg bad">${esc(IM.note)}</p>` : ""}<p><b>${esc(IM.name)}</b>: ${plural(r.ready.length, "item", "items")} ready to import.</p>${whereHtml}${
      r.refused.length
        ? `<div class="warnbox">${plural(r.refused.length, "row can't", "rows can't")} be imported. Fix ${r.refused.length === 1 ? "it" : "them"} in the file and import it again${r.ready.length ? ", or import the rest now" : ""}.</div>${rowList(r.refused, x => x.why)}`
        : ""
    }${
      eased.length
        ? `<p>${plural(eased.length, "row is", "rows are")} imported with a change. Check ${eased.length === 1 ? "it" : "them"}, or fix the file and import it again:</p>${rowList(eased, x => x.warn.join("; ").replace(/^./, c => c.toUpperCase()) + ".")}`
        : ""
    }${
      r.skipped.length
        ? `<p>${plural(r.skipped.length, "row has", "rows have")} the same customer, job, PO and item # as an item already on the map, so ${r.skipped.length === 1 ? "it is" : "they are"} skipped.</p>${rowList(r.skipped, x => `${x.item.customer} · ${x.item.job}${x.item.po ? ` · PO ${x.item.po}` : ""}`)}<label class="chk"><input type="checkbox" id="impAnyway"${anyway ? " checked" : ""}> Import ${r.skipped.length === 1 ? "it" : "them"} anyway</label>`
        : ""
    }${r.ignored.length ? `<p class="legend">Columns not read: ${esc(r.ignored.join(", "))}.</p>` : ""}<div class="btns">${
      n ? `<button class="btn go" type="button" data-imp="go">Import ${plural(n, "item", "items")}</button>` : ""
    }<button class="btn" type="button" data-imp="cancel">${n ? "Cancel" : "Close"}</button></div>`;
  } else box.innerHTML = "";
}
$("#importChoose").addEventListener("click", () => $("#importFile").click());
$("#importFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0];
  e.target.value = ""; // the same file can be chosen again
  if (!f) return;
  Object.assign(IM, { name: f.name, text: "", res: null, err: "", done: 0, note: "" });
  try {
    const { readItems, decodeCsv, readWhere, MAX_BYTES } = await import("./importcsv.js");
    IM.readWhere = readWhere;
    // An Excel file (II) is read as it is, its first sheet turned into CSV (src/xlsxread.js) and then checked the
    // same way. The old .xls isn't a zip of XML: it has to be saved again.
    const xlsx = /\.xlsx$/i.test(f.name) || /spreadsheetml/.test(f.type);
    if (f.size > MAX_BYTES) IM.err = "This file is over 2 MB. Split it into smaller files.";
    else if (/\.xls$/i.test(f.name))
      IM.err =
        "This is an older Excel file (.xls). In Excel: File › Save As, then choose Excel Workbook (.xlsx) or CSV.";
    else if (!xlsx && !/\.(csv|txt)$/i.test(f.name) && !/csv|text/.test(f.type))
      IM.err = "Choose an Excel (.xlsx) or CSV file.";
    else if (xlsx) {
      const { xlsxToCsv } = await import("./xlsxread.js");
      IM.text = await xlsxToCsv(new Uint8Array(await f.arrayBuffer())).catch(err => {
        IM.err = err.message;
        return "";
      });
    } else IM.text = decodeCsv(new Uint8Array(await f.arrayBuffer()));
    if (IM.text) {
      const r = readItems(IM.text, onMapNow(), ownOn());
      if (r.err) IM.err = r.err;
      else IM.res = r;
    }
  } catch (err) {
    console.error(err);
    IM.err = "The file couldn't be read. Try again.";
  }
  renderImport();
});
// The demo only (ADR 0026): Use a sample file, a few made-up items (src/demofile.js) checked and imported as a chosen
// file is. The tour ends on it (DEMO_STOPS in src/tour.js). Not in index.html, so no other copy has the button.
if (COPY.demo) {
  const b = Object.assign(document.createElement("button"), {
    className: "btn",
    id: "importSample",
    type: "button",
    textContent: "Use a sample file",
  });
  $("#importChoose").after(b);
  b.addEventListener("click", async () => {
    if (IM.busy) return;
    Object.assign(IM, { name: "", text: "", res: null, err: "", done: 0, note: "" });
    try {
      const [{ readItems, readWhere }, { sampleCsv, SAMPLE_FILE }] = await Promise.all([
        import("./importcsv.js"),
        import("./demofile.js"),
      ]);
      Object.assign(IM, { readWhere, name: SAMPLE_FILE });
      // Other visitors' items may fill the bays it names: a few tries find free ones. When none do, the check says
      // what goes to Needs a spot, as for any file.
      for (let k = 0; k < 20; k++) {
        IM.text = sampleCsv();
        IM.res = readItems(IM.text, onMapNow(), ownOn());
        if (planWhere(IM.res.ready, readWhere).every((x, i) => x.put || !IM.res.ready[i].where)) break;
      }
    } catch (err) {
      console.error(err);
      IM.res = null;
      IM.err = "The sample file couldn't be opened. Try again.";
    }
    renderImport();
  });
}
$("#importTpl").addEventListener("click", async () => {
  const { templateCsv } = await import("./importcsv.js"),
    a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv" }));
  a.download = "items-template.csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
});
$("#importBox").addEventListener("change", e => {
  if (e.target.id === "impAnyway") {
    renderImport();
    $("#impAnyway").focus();
  }
});
$("#importBox").addEventListener("click", async e => {
  const b = e.target.closest("[data-imp]");
  if (!b) return;
  const act = b.dataset.imp;
  if (act === "cancel") {
    Object.assign(IM, { res: null, text: "", note: "" });
    renderImport();
    return;
  }
  if (act === "print") {
    labSeen = true;
    LB.one = null;
    LB.what = "import";
    LB.page = 0;
    $("#labWhat").value = "import";
    renderLabels();
    showLabels();
    return;
  }
  if (act !== "go" || !IM.res || IM.busy) return;
  if (!ADMIN) {
    IM.note = "Only admins can import items.";
    renderImport();
    return;
  }
  // Checked again against the map as it is now (standard 24): items added on another phone since the check may change
  // what is skipped, and Import goes ahead only with what it said.
  const { readItems, readWhere } = await import("./importcsv.js"),
    anyway = !!$("#impAnyway")?.checked,
    shown = IM.res,
    now = readItems(IM.text, onMapNow(), ownOn()),
    rows = now.err ? [] : importRows(now, anyway),
    // Where each goes, worked out again on the map as it is now (another phone may have filled a section).
    plan = !now.err && now.hasWhere ? planWhere(rows, readWhere) : [];
  if (
    now.err ||
    now.ready.length !== shown.ready.length ||
    now.skipped.length !== shown.skipped.length ||
    (now.hasWhere ? planKey(plan) : "") !== IM.shown
  ) {
    IM.res = now.err ? null : now;
    IM.err = now.err || "";
    IM.note = "The map changed since the file was checked. Here is the new check.";
    renderImport();
    return;
  }
  IM.busy = true;
  renderImport();
  let codes;
  try {
    const used = new Set([...onMapNow(), ...SHIPPED].map(i => i.code));
    codes = await Sync.reserveItems(rows.length, c => used.has(c));
  } catch (err) {
    IM.busy = false;
    IM.note = err.message;
    renderImport();
    return;
  }
  const t = Date.now(),
    from = IM.name.slice(0, 60),
    made = rows.map(({ item }, k) => {
      const it = {
          id: Sync.newId(),
          addedAt: t,
          addedBy: Sync.email(),
          code: codes[k],
          ...item,
          rack: null,
          flag: false,
          by: ME(),
          t,
        },
        p = plan[k]?.put;
      // Where the file says (IW), or Needs a spot.
      if (p && p.F) Object.assign(it, { rack: p.F.rack, side: p.F.side, level: p.lv.id, at: p.at });
      else if (p) Object.assign(it, { floor: p.floor }, p.floor === OTHER ? { floorNote: p.note, seenAt: t } : {});
      (p ? (p.F ? ITEMS : FLOOR_LOADS) : needsSpot).push(it);
      it.hist = [{ how: "import", from, to: whereText(it), by: ME(), t }];
      return it;
    });
  try {
    localStorage.setItem(importKey(), JSON.stringify(made.map(i => i.id)));
  } catch (e) {}
  Object.assign(IM, {
    busy: false,
    res: null,
    text: "",
    note: "",
    done: made.length,
    placed: plan.filter(x => x.put).length,
  });
  changed();
  renderImport();
  $("#importBox [data-imp=print]").focus();
});

// The company's name, logo and theme (SU:2b, SU:2c, src/company.js): at the top of the map, in the browser tab, in the
// colours, and in Settings › Company, where admins change them. Until an admin saves a name, the copy's
// starting name (copies.json). The last company theme heard is kept on the phone ("ns-cotheme") so the page opens in
// it (index.html); a theme picked in Theme on this phone ("ns-mytheme") goes before it.
const store = {
  get: k => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null; // private mode
    }
  },
  set: (k, v) => {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {
      /* private mode: kept until the page closes */
    }
  },
};
let COMPANY = {
    name: COPY.name,
    logo: null,
    theme: goodTheme(store.get("ns-cotheme")) ? store.get("ns-cotheme") : START_THEME,
    tooLongDays: TOO_LONG_DAYS,
    contact: "",
    fields: fieldsOf(null),
  },
  MY_THEME = goodTheme(store.get("ns-mytheme")) ? store.get("ns-mytheme") : null;
// The two pickers are made once; another phone's change only moves which one is pressed and the "Company's theme
// (Blue)" words, so the button someone is on stays (standard 23).
const swatch = id => `<span class="sw" data-theme="${id}" aria-hidden="true"></span>`;
$("#myTheme").innerHTML =
  `<button type="button" data-mytheme="">${swatch(COMPANY.theme)}<span>Company's theme (<span class="coth"></span>)</span></button>` +
  THEMES.map(t => `<button type="button" data-mytheme="${t.id}">${swatch(t.id)}${esc(t.name)}</button>`).join("");
$("#coTheme").innerHTML = THEMES.map(
  t => `<button type="button" data-cotheme="${t.id}">${swatch(t.id)}${esc(t.name)}</button>`,
).join("");
// The demo (ADR 0026): every buyer is the same admin, so the rules refuse their changes to the company's name, contact,
// logo and theme, and to People, for the next visitor. Shown locked, with why; People's rows have no buttons (showPeople).
if (COPY.demo) {
  for (const card of ["#companyCard", "#peopleCard"]) {
    const p = document.createElement("p");
    p.className = "legend";
    p.textContent = "Locked on the demo, so every visitor sees the same sample.";
    $(card + " h3").after(p);
  }
  document
    .querySelectorAll(
      "#coForm :is(input, button), #coContactForm :is(input, button), #coChoose, #coRemove, #coTheme button, #ppForm :is(input, button)",
    )
    .forEach(b => (b.disabled = true));
}
function showTheme() {
  html.dataset.theme = shownTheme(MY_THEME, COMPANY.theme);
  $("#myTheme .coth").textContent = themeName(COMPANY.theme);
  $("#myTheme [data-mytheme=''] .sw").dataset.theme = COMPANY.theme;
  document
    .querySelectorAll("#myTheme [data-mytheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mytheme === (MY_THEME || ""))));
  document
    .querySelectorAll("#coTheme [data-cotheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.cotheme === COMPANY.theme)));
}
// ---- What you track (wave 5, src/fields.js): PO and Item # ticks, then the company's own fields, each a tick and a
// name, and Add a field (up to OWN_MAX). The same boxes on the setup screen and in Settings (admins).
const ownRow = f =>
  `<div class="tkrow" data-tid="${f.id}"><label class="chk tkon"><input type="checkbox" data-tkon${f.on ? " checked" : ""}><span class="sr">Show this field</span></label><input data-tkname maxlength="${OWN_NAME_MAX}" autocomplete="off" value="${esc(f.name)}" placeholder="Field name, like BOL" aria-label="Field name"></div>`;
function trackHtml(F) {
  return `<label class="chk"><input type="checkbox" data-tk="po"${F.po ? " checked" : ""}><span><b>PO</b>: the purchase order number</span></label><label class="chk"><input type="checkbox" data-tk="itemNo"${F.itemNo ? " checked" : ""}><span><b>Item #</b>: one or more codes for the item</span></label><div class="tkown">${F.own.map(ownRow).join("")}</div><div class="btns"><button class="btn" type="button" data-tkadd${F.own.length >= OWN_MAX ? " hidden" : ""}>Add a field</button></div>`;
}
const readTrack = box => ({
  po: !!box.querySelector('[data-tk="po"]')?.checked,
  itemNo: !!box.querySelector('[data-tk="itemNo"]')?.checked,
  own: [...box.querySelectorAll(".tkrow")].map(r => ({
    id: r.dataset.tid,
    name: r.querySelector("[data-tkname]").value,
    on: r.querySelector("[data-tkon]").checked,
  })),
});
// Draws the boxes for F unless this person has changed them (standards 7 and 23): the cursor stays in its box.
function showTrack(box, F) {
  if (box.dataset.base !== undefined && JSON.stringify(readTrack(box)) !== box.dataset.base) return;
  const a = document.activeElement,
    at = box.contains(a)
      ? a.dataset.tk
        ? `[data-tk="${a.dataset.tk}"]`
        : a.closest(".tkrow")
          ? `.tkrow[data-tid="${a.closest(".tkrow").dataset.tid}"] [${"tkname" in a.dataset ? "data-tkname" : "data-tkon"}]`
          : null
      : null;
  box.innerHTML = trackHtml(F);
  box.dataset.base = JSON.stringify(readTrack(box));
  if (at && box.querySelector(at)) box.querySelector(at).focus({ preventScroll: true });
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-tkadd]");
  if (!b) return;
  const box = b.closest(".track"),
    list = box.querySelector(".tkown");
  if (list.children.length >= OWN_MAX) return;
  list.insertAdjacentHTML("beforeend", ownRow({ id: "", name: "", on: true }));
  b.hidden = list.children.length >= OWN_MAX;
  list.lastElementChild.querySelector("[data-tkname]").focus();
});
// The company's own fields that are on, for Import items: each read from a column headed with its name.
const ownOn = () => COMPANY.fields.own.filter(f => f.on).map(({ id, name }) => ({ id, name }));
// Every item this phone holds: a field holding values can't be removed (checkFields).
const heldItems = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED];
// Checks the boxes: { fields } ready to save, or says what's wrong under them with the cursor in the row to fix.
function trackChoice(box, msg) {
  const r = checkFields(
    COMPANY.fields,
    readTrack(box),
    heldItems(),
    box.dataset.base ? JSON.parse(box.dataset.base) : undefined,
  );
  if (r.problem) {
    msg.className = "msg bad";
    msg.textContent = r.problem;
    const row = box.querySelectorAll(".tkrow")[r.at];
    if (row) row.querySelector("[data-tkname]").focus();
  }
  return r.fields || null;
}
function showCompany(c) {
  const was = COMPANY;
  COMPANY = c;
  store.set("ns-cotheme", c.theme);
  showTheme();
  if (was.theme !== c.theme && $("#coThemeMsg").classList.contains("ok")) $("#coThemeMsg").textContent = "";
  $(".brand .brandtx span").textContent = c.name;
  document.title = tabTitle(c.name);
  for (const img of [$("#brandLogo"), $("#coLogo")]) {
    if (c.logo) {
      if (img.getAttribute("src") !== c.logo) img.src = c.logo;
    } else img.removeAttribute("src");
    img.hidden = !c.logo;
  }
  $("#coNoLogo").hidden = !!c.logo;
  // Another admin removed the logo while this one was on Remove logo: the cursor goes to Choose logo (standard 23).
  if (!c.logo && document.activeElement === $("#coRemove")) $("#coChoose").focus();
  $("#coRemove").hidden = !c.logo;
  // The name box follows another admin's save only while this admin hasn't changed it (standards 7 and 23).
  const box = $("#coName");
  if (box.value === (box.dataset.base ?? "") || box.dataset.base === undefined) box.value = c.name;
  box.dataset.base = c.name;
  if (was.name !== c.name && $("#coMsg").classList.contains("ok")) $("#coMsg").textContent = "";
  // Who to contact on the not-authorized page: follows another admin's save the same way.
  const ct = $("#coContact");
  if (ct.value === (ct.dataset.base ?? "") || ct.dataset.base === undefined) ct.value = c.contact;
  ct.dataset.base = c.contact;
  if (was.contact !== c.contact && $("#coContactMsg").classList.contains("ok")) $("#coContactMsg").textContent = "";
  // Stored too long's limit: the box follows another admin's save only while this admin hasn't changed it, as the name.
  TOO_LONG = c.tooLongDays;
  const days = $("#longDays"),
    shown = c.tooLongDays ? String(c.tooLongDays) : "";
  if (days.value === (days.dataset.base ?? "") || days.dataset.base === undefined) days.value = shown;
  days.dataset.base = shown;
  if (was.tooLongDays !== c.tooLongDays && $("#longMsg").classList.contains("ok")) $("#longMsg").textContent = "";
  // What you track: the boxes follow another admin's save while unchanged here; open forms and lists show the change.
  showTrack($("#trackBox"), c.fields);
  showTrack($("#suTrack"), c.fields);
  if (!sameFields(was.fields, c.fields) && $("#trackMsg").classList.contains("ok")) $("#trackMsg").textContent = "";
  if (started && !sameFields(was.fields, c.fields)) redrawRemote();
  // The setup screen (SU:3b) follows another admin's name and theme too, while its own box hasn't been changed.
  if (started) setupFollows();
}
showCompany(COMPANY);
$("#coForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#coName"),
    msg = $("#coMsg"),
    bad = nameProblem(box.value),
    name = cleanName(box.value);
  msg.className = "msg " + (bad ? "bad" : "ok");
  if (bad) {
    msg.textContent = bad;
    box.focus();
    return;
  }
  box.value = name;
  if (!ADMIN) {
    msg.className = "msg bad";
    msg.textContent = "Only an admin can change the name.";
    return;
  }
  if (name !== COMPANY.name) {
    Sync.saveCompany({ name });
    showCompany({ ...COMPANY, name });
  }
  msg.textContent = "Saved. The name at the top of the map has changed.";
});
// Who to contact on the not-authorized page (admins): up to CONTACT_MAX characters, or empty for none.
$("#coContactForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#coContact"),
    msg = $("#coContactMsg"),
    bad = contactProblem(box.value),
    contact = cleanName(box.value);
  msg.className = "msg bad";
  if (bad) {
    msg.textContent = bad;
    box.focus();
    return;
  }
  if (!ADMIN) {
    msg.textContent = "Only an admin can change the contact.";
    return;
  }
  box.value = contact;
  if (contact !== COMPANY.contact) {
    Sync.saveCompany({ contact });
    showCompany({ ...COMPANY, contact });
  }
  msg.className = "msg ok";
  msg.textContent = contact
    ? "Saved. The page for anyone who isn't on the list says to contact " + contact + "."
    : "Saved. The page for anyone who isn't on the list names no contact.";
});
$("#coContact").addEventListener("input", () => {
  if ($("#coContactMsg").classList.contains("bad")) $("#coContactMsg").textContent = "";
});
// Stored too long's limit (admins): whole days from 1 to TOO_LONG_MAX, or empty for off (saved as 0).
$("#longForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#longDays"),
    msg = $("#longMsg"),
    typed = box.value.trim(),
    days = typed === "" ? 0 : Number(typed);
  msg.className = "msg bad";
  if (box.validity.badInput || !goodTooLong(days) || (typed !== "" && days < 1)) {
    msg.textContent = `Type a whole number of days, from 1 to ${TOO_LONG_MAX.toLocaleString()}, or leave it empty.`;
    box.focus();
    return;
  }
  if (!ADMIN) {
    msg.textContent = "Only an admin can change the limit.";
    return;
  }
  box.value = days ? String(days) : ""; // "090" shows as saved, 90, so the box keeps following other admins' saves
  if (days !== COMPANY.tooLongDays) {
    Sync.saveCompany({ tooLongDays: days });
    showCompany({ ...COMPANY, tooLongDays: days });
    redrawRemote();
  }
  msg.className = "msg ok";
  msg.textContent = days
    ? `Saved. Items in for more than ${plural(days, "day", "days")} are listed under Needs attention.`
    : "Saved. Nothing is flagged for being stored too long.";
});
// What you track (admins): saved whole, then shown on every phone's forms, details, search and Export.
$("#trackForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#trackBox"),
    msg = $("#trackMsg");
  if (!ADMIN) {
    msg.className = "msg bad";
    msg.textContent = "Only an admin can change what everyone tracks.";
    return;
  }
  const fields = trackChoice(box, msg);
  if (!fields) return;
  delete box.dataset.base; // drawn again as saved (a new field's id, an emptied one gone)
  if (!sameFields(fields, COMPANY.fields)) {
    Sync.saveCompany({ fields });
    showCompany({ ...COMPANY, fields });
  } else showTrack(box, COMPANY.fields);
  msg.className = "msg ok";
  const on = fieldBoxes(fields).map(b => b.name);
  msg.textContent = `Saved. Items have a customer, a job${on.length ? `, ${on.join(", ")}` : ""}, a type, a size and notes.`;
});
$("#trackForm").addEventListener("input", () => {
  if ($("#trackMsg").classList.contains("bad")) $("#trackMsg").textContent = "";
});
$("#longDays").addEventListener("input", () => {
  if ($("#longMsg").classList.contains("bad")) $("#longMsg").textContent = "";
});
// A "type the name" message goes once something is typed.
$("#coName").addEventListener("input", () => {
  if ($("#coMsg").classList.contains("bad")) $("#coMsg").textContent = "";
});
$("#coChoose").addEventListener("click", () => $("#coFile").click());
$("#coFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0],
    msg = $("#coLogoMsg");
  e.target.value = ""; // the same picture can be chosen again
  if (!f) return;
  msg.className = "msg";
  msg.textContent = "Making the picture smaller…";
  $("#coChoose").disabled = true;
  try {
    const { shrinkLogo } = await import("./logo.js"),
      logo = await shrinkLogo(f);
    // Admin taken away while the picture was being shrunk: the database would refuse it.
    if (!ADMIN) throw Object.assign(new Error("Only an admin can change the logo."), { forPerson: true });
    Sync.saveCompany({ logo });
    showCompany({ ...COMPANY, logo });
    msg.className = "msg ok";
    msg.textContent = "Saved. The logo is at the top of the map.";
  } catch (err) {
    const mine = err && err.forPerson;
    if (!mine) console.error(err);
    msg.className = "msg bad";
    msg.textContent = mine ? err.message : "This picture couldn't be read. Try a PNG or JPG file.";
  } finally {
    $("#coChoose").disabled = false;
  }
});
$("#myTheme").addEventListener("click", e => {
  const b = e.target.closest("[data-mytheme]");
  if (!b) return;
  MY_THEME = b.dataset.mytheme || null;
  store.set("ns-mytheme", MY_THEME);
  showTheme();
  $("#myThemeMsg").className = "msg ok";
  $("#myThemeMsg").textContent = MY_THEME
    ? `This phone shows ${themeName(MY_THEME)}.`
    : `This phone follows the company's theme (${themeName(COMPANY.theme)}).`;
});
// Animations on this phone (9D): Always on, or Follow device (off while the phone's Reduce motion is on), or
// Fastest (screens change at once; where an iPhone starts).
function showMotion() {
  const p = motionPref();
  document
    .querySelectorAll("#motionPick [data-anim]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.anim === p)));
  $("#motionMsg").className = "msg";
  $("#motionMsg").textContent =
    p === "always"
      ? "Animations play on this phone."
      : p === "quick"
        ? "Screens change at once on this phone."
        : calm()
          ? "This phone's Reduce motion is on, so animations are off."
          : "This phone's Reduce motion is off, so animations play.";
}
$("#motionPick").addEventListener("click", e => {
  const b = e.target.closest("[data-anim]");
  if (!b) return;
  setMotion(b.dataset.anim);
  showMotion();
});
onMotion(showMotion);
showMotion();
$("#coTheme").addEventListener("click", e => {
  const b = e.target.closest("[data-cotheme]"),
    msg = $("#coThemeMsg");
  if (!b) return;
  if (!ADMIN) {
    msg.className = "msg bad";
    msg.textContent = "Only an admin can change the company's theme.";
    return;
  }
  const theme = b.dataset.cotheme;
  if (theme !== COMPANY.theme) {
    Sync.saveCompany({ theme });
    showCompany({ ...COMPANY, theme });
  }
  msg.className = "msg ok";
  msg.textContent = MY_THEME
    ? `Saved. Phones on the company's theme show ${themeName(theme)}. This phone shows ${themeName(MY_THEME)} (Theme on this phone).`
    : `Saved. Every phone on the company's theme shows ${themeName(theme)}.`;
});
$("#coRemove").addEventListener("click", () => {
  const old = COMPANY.logo;
  if (!old) return;
  Sync.saveCompany({ logo: null });
  showCompany({ ...COMPANY, logo: null });
  $("#coLogoMsg").className = "msg ok";
  $("#coChoose").focus();
  $("#coLogoMsg").textContent = "Logo removed. Choose logo puts one back.";
});
// ---- Settings › People (SU:5a): admins add, change and remove who can open the map ----
// The list is heard from the database (src/sync.js) while this person is an admin. Another admin's change redraws the
// list but leaves this person's work alone: the email box, the Admin tick, a Remove still being asked, and the cursor
// on the same button (standard 23).
let PEOPLE = null, // { list: [{ email, admin }], unknown } or null: not an admin, or not heard yet
  ppAsk = ""; // the email whose Remove is being asked
const ppMe = () => cleanEmail(Sync.email());
// Send invite (8A): a link by each person (People) and each customer contact (Customer access) that opens the admin's
// own email app. Its text is written again on each tap from the company's name then, so a row kept while the name
// changes never sends the old one. a: <a data-inv="email" data-admin or data-cust="customer">.
function inviteHref(a) {
  const d = a.dataset;
  a.href = inviteLink({
    to: d.inv,
    company: COMPANY.name,
    site: location.origin + "/",
    from: Sync.me(),
    admin: "admin" in d,
    customer: d.cust,
  });
}
for (const ev of ["click", "contextmenu"])
  document.addEventListener(ev, e => {
    const a = e.target.closest && e.target.closest("a[data-inv]");
    if (a) inviteHref(a);
  });
function showPeople(p) {
  PEOPLE = p;
  renderChecklist();
  const box = $("#ppList"),
    f = document.activeElement,
    keep = f && box.contains(f) && f.closest("[data-pp]") ? [f.closest("[data-pp]").dataset.pp, f.dataset.ppact] : null;
  if (!p) {
    ppAsk = "";
    $("#ppHead").textContent = "On the list";
    box.innerHTML = `<p class="legend">Loading the list…</p>`;
    return;
  }
  if (p.unknown) {
    ppAsk = "";
    $("#ppHead").textContent = "On the list";
    box.innerHTML = `<p class="legend">The list shows once this phone is online.</p>`;
    return;
  }
  const me = ppMe(),
    list = peopleInOrder(p.list, me);
  if (!list.some(x => x.email === ppAsk)) ppAsk = "";
  $("#ppHead").textContent = `On the list (${list.length})`;
  // Rows are kept by email and made again only when what they show changes (standard 23: another admin's change
  // never remakes the buttons someone may be on).
  const old = new Map([...box.querySelectorAll("[data-pp]")].map(r => [r.dataset.pp, r])),
    want = list.map(x => {
      const look = x.email === ppAsk ? "ask" : x.email === me ? "me" : x.admin ? "admin" : "worker",
        r = old.get(x.email);
      if (r && r.dataset.look === look) return r;
      const d = document.createElement("div"),
        e = esc(x.email);
      d.className = "pprow" + (look === "ask" ? " ppask" : "");
      d.dataset.pp = x.email;
      d.dataset.look = look;
      d.innerHTML =
        look === "ask"
          ? `<span class="ppnm">${e}<small>Remove ${e}? They can't open the map from now on.</small></span><button class="btn bad" type="button" data-ppact="yes">Remove</button><button class="btn" type="button" data-ppact="no">Cancel</button>`
          : `<span class="ppnm">${e}<small>${roleWords(x, me)}</small></span>` +
            (look === "me" || COPY.demo
              ? ""
              : `<a class="btn" data-inv="${e}"${x.admin ? " data-admin" : ""}>Send invite</a><button class="btn" type="button" data-ppact="role">${x.admin ? "Make worker" : "Make admin"}</button><button class="btn" type="button" data-ppact="remove">Remove</button>`);
      return d;
    });
  [...box.children].forEach(c => want.includes(c) || c.remove());
  // Put rows in order, moving only those out of place (a kept row with the cursor stays where it is).
  want.forEach((r, i) => {
    if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
  });
  box.querySelectorAll("a[data-inv]").forEach(inviteHref);
  if (keep && !box.contains(document.activeElement)) {
    const row = want.find(r => r.dataset.pp === keep[0]);
    const b = row && (row.querySelector(`[data-ppact="${keep[1]}"]`) || row.querySelector("[data-ppact]"));
    (b || $("#ppHead")).focus();
  }
}
showPeople(null);
$("#ppForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#ppEmail"),
    msg = $("#ppMsg"),
    bad = emailProblem(box.value),
    email = cleanEmail(box.value),
    admin = $("#ppAdmin").checked,
    say = (cls, t) => {
      msg.className = "msg " + cls;
      msg.textContent = t;
    };
  if (bad) {
    say("bad", bad);
    $("#ppEmail").focus();
    return;
  }
  if (!ADMIN) return say("bad", "Only an admin can add people.");
  if (!PEOPLE || PEOPLE.unknown) return say("bad", "Adding people needs a connection until the list has shown once.");
  if (email === ppMe()) return say("bad", "That's you: you're already on the list.");
  if (CUSTS && CUSTS.list.some(x => x.email === email))
    return say("bad", `${email} is a customer contact. Remove them under Customer access first.`);
  const there = PEOPLE && PEOPLE.list.find(x => x.email === email);
  if (there)
    return say(
      "bad",
      `${email} is already on the list${there.admin ? " as an admin" : ""}.` +
        (admin && !there.admin ? " Press Make admin on their row." : ""),
    );
  Sync.addPerson(email, admin);
  box.value = "";
  $("#ppAdmin").checked = false;
  say("ok", `Added ${email}${admin ? " as an admin" : ""}. Tell them how to sign in with Send invite on their row.`);
  $("#ppEmail").focus();
});
$("#ppEmail").addEventListener("input", () => {
  if ($("#ppMsg").classList.contains("bad")) $("#ppMsg").textContent = "";
});
$("#ppList").addEventListener("click", e => {
  const b = e.target.closest("[data-ppact]"),
    row = b && b.closest("[data-pp]");
  if (!row || !PEOPLE) return;
  const email = row.dataset.pp,
    x = PEOPLE.list.find(p => p.email === email),
    msg = $("#ppMsg"),
    act = b.dataset.ppact;
  if (!x) return;
  if (!ADMIN || email === ppMe()) {
    msg.className = "msg bad";
    msg.textContent = !ADMIN ? "Only an admin can change the list." : "Another admin changes your own entry.";
    return;
  }
  msg.className = "msg ok";
  if (act === "role") {
    Sync.setAdmin(email, !x.admin);
    msg.textContent = x.admin ? `${email} is a worker now.` : `${email} is an admin now.`;
    showPeople({ ...PEOPLE, list: PEOPLE.list.map(p => (p.email === email ? { ...p, admin: !x.admin } : p)) });
  } else if (act === "remove") {
    ppAsk = email;
    msg.textContent = "";
    showPeople(PEOPLE);
    $("#ppList").querySelector('.ppask [data-ppact="yes"]').focus();
  } else if (act === "no") {
    ppAsk = "";
    showPeople(PEOPLE);
    const r = [...$("#ppList").querySelectorAll("[data-pp]")].find(r => r.dataset.pp === email);
    (r && r.querySelector('[data-ppact="remove"]')).focus();
  } else if (act === "yes") {
    ppAsk = "";
    Sync.removePerson(email);
    msg.textContent = `Removed ${email}. They can't open the map from now on.`;
    showPeople({ ...PEOPLE, list: PEOPLE.list.filter(p => p.email !== email) });
    $("#ppHead").focus();
  }
});
// ---- Settings › Email alerts (ADR 0021): which admins get the server part's emails ----
// The ticks are heard from meta/alerts and the admins from People (src/sync.js). Each row is kept by email and only its
// tick changes when another admin's change arrives, so the cursor stays where it is (standard 23). Only admins are
// listed: someone made a worker keeps their tick in the database but gets nothing (functions/alerts.js, recipients).
let ALERTS = null; // { to, emailAt, backupAt, emailError, backupError }, or null: not an admin, or not heard yet
function showAlerts() {
  const box = $("#alList");
  if (!PEOPLE || PEOPLE.unknown || !ALERTS) {
    box.innerHTML = `<p class="legend">The list shows once this phone is online.</p>`;
    $("#alState").textContent = "";
    return;
  }
  const me = ppMe(),
    old = new Map([...box.querySelectorAll("[data-al]")].map(r => [r.dataset.al, r])),
    want = peopleInOrder(
      PEOPLE.list.filter(p => p.admin),
      me,
    ).map(p => {
      let r = old.get(p.email);
      if (!r) {
        r = document.createElement("label");
        r.className = "chk";
        r.dataset.al = p.email;
        r.innerHTML = `<input type="checkbox"><span>${esc(p.email)}${p.email === me ? " (you)" : ""}</span>`;
      }
      r.querySelector("input").checked = ALERTS.to.includes(p.email);
      return r;
    });
  [...box.children].forEach(c => want.includes(c) || c.remove());
  want.forEach((r, i) => {
    if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
  });
  const a = ALERTS,
    st = [];
  if (a.emailError) st.push(`The last email wasn't sent: ${a.emailError}`);
  if (a.backupError) st.push(`The last nightly backup didn't work: ${a.backupError}`);
  if (!a.emailAt && !a.backupAt && !st.length)
    st.push(
      "Emails and the nightly backup aren't turned on for this map yet, so nothing is sent. Ticks are kept for when they are.",
    );
  else {
    st.push(a.emailAt ? `Last email: ${when(a.emailAt)}.` : "No email sent yet.");
    st.push(a.backupAt ? `Last nightly backup: ${when(a.backupAt)}.` : "No nightly backup yet.");
  }
  $("#alState").textContent = st.join(" ");
}
$("#alList").addEventListener("change", e => {
  const row = e.target.closest("[data-al]"),
    msg = $("#alMsg");
  if (!row) return;
  const email = row.dataset.al,
    on = e.target.checked;
  if (!ADMIN) {
    e.target.checked = !on;
    msg.className = "msg bad";
    msg.textContent = "Only an admin can change who gets emails.";
    return;
  }
  Sync.setAlert(email, on);
  msg.className = "msg ok";
  msg.textContent = on ? `${email} gets the emails from now on.` : `${email} no longer gets the emails.`;
});
// ---- Settings › Customer access (CV, ADR 0018): admins give a customer contact a read-only view of their own items ----
// Heard from the database like People. A contact is an email and the customer it sees (a name from the Storage
// report). An email can't be both on People and here (the rules refuse it too).
let CUSTS = null, // { list: [{ email, view, name }], unknown } or null
  cuAsk = "";
// The customers to choose from: every customer with items in the warehouse now, as the Storage report names them.
function custNames() {
  return storageReport(inWarehouse())
    .customers.filter(c => c.key)
    .map(c => c.name);
}
function fillCustPick() {
  const sel = $("#cuPick"),
    was = sel.value,
    names = custNames();
  sel.innerHTML =
    `<option value="">Choose a customer</option>` +
    names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (names.includes(was)) sel.value = was;
}
function showCustomers(c) {
  CUSTS = c;
  const box = $("#cuRows");
  if (document.activeElement !== $("#cuPick")) fillCustPick();
  if (!c || c.unknown) {
    cuAsk = "";
    $("#cuHead").textContent = "Customers with access";
    box.innerHTML = `<p class="legend">${c ? "The list shows once this phone is online." : "Loading the list…"}</p>`;
    return;
  }
  const list = c.list
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || (a.email < b.email ? -1 : 1));
  if (!list.some(x => x.email === cuAsk)) cuAsk = "";
  const have = new Set(custNames().map(n => n.replace(/\s+/g, " ").trim().toLowerCase()));
  $("#cuHead").textContent = `Customers with access (${list.length})`;
  const f = document.activeElement,
    keep = f && box.contains(f) && f.closest("[data-cu]") ? [f.closest("[data-cu]").dataset.cu, f.dataset.cuact] : null;
  box.innerHTML = list.length
    ? list
        .map(x => {
          const e = esc(x.email),
            none = have.has(x.name.toLowerCase()) ? "" : " · no items now";
          return x.email === cuAsk
            ? `<div class="pprow ppask" data-cu="${e}"><span class="ppnm">${e}<small>Remove ${e}? They can't see ${esc(x.name)}'s items from now on.</small></span><button class="btn bad" type="button" data-cuact="yes">Remove</button><button class="btn" type="button" data-cuact="no">Cancel</button></div>`
            : `<div class="pprow" data-cu="${e}"><span class="ppnm">${e}<small>${esc(x.name)}${none}</small></span><a class="btn" data-inv="${e}" data-cust="${esc(x.name)}">Send invite</a><button class="btn" type="button" data-cuact="remove">Remove</button></div>`;
        })
        .join("")
    : `<p class="legend">No customers have access yet.</p>`;
  box.querySelectorAll("a[data-inv]").forEach(inviteHref);
  if (keep) {
    const row = [...box.querySelectorAll("[data-cu]")].find(r => r.dataset.cu === keep[0]);
    const b = row && (row.querySelector(`[data-cuact="${keep[1]}"]`) || row.querySelector("[data-cuact]"));
    (b || $("#cuHead")).focus();
  }
  // The Storage report's rows say who can see each customer (UX 11).
  if (storageShown()) renderStorage();
}
showCustomers(null);
$("#cuPick").addEventListener("focus", fillCustPick);
$("#cuForm").addEventListener("submit", e => {
  e.preventDefault();
  const box = $("#cuEmail"),
    msg = $("#cuMsg"),
    bad = emailProblem(box.value),
    email = cleanEmail(box.value),
    name = $("#cuPick").value,
    say = (cls, t) => {
      msg.className = "msg " + cls;
      msg.textContent = t;
    };
  if (bad) {
    say("bad", bad);
    box.focus();
    return;
  }
  if (!name) {
    say("bad", "Choose the customer they can see.");
    $("#cuPick").focus();
    return;
  }
  if (!ADMIN) return say("bad", "Only an admin can give access.");
  if (!CUSTS || CUSTS.unknown || !PEOPLE || PEOPLE.unknown)
    return say("bad", "Giving access needs a connection until the lists have shown once.");
  if (PEOPLE.list.some(x => x.email === email) || email === ppMe())
    return say(
      "bad",
      `${email} is on People, so they already see the whole warehouse. A customer needs their own email.`,
    );
  const there = CUSTS.list.find(x => x.email === email);
  if (there && there.name.toLowerCase() === name.toLowerCase())
    return say("bad", `${email} already sees ${there.name}.`);
  Sync.addCustomer(email, name);
  // Their customer's list is saved now, so it's there when they first sign in.
  Sync.saveViews(true);
  box.value = "";
  say(
    "ok",
    there
      ? `${email} sees ${name} now, instead of ${there.name}.`
      : `${email} can see ${name}'s items now. Tell them how to sign in with Send invite on their row.`,
  );
  box.focus();
});
$("#cuEmail").addEventListener("input", () => {
  if ($("#cuMsg").classList.contains("bad")) $("#cuMsg").textContent = "";
});
$("#cuRows").addEventListener("click", e => {
  const b = e.target.closest("[data-cuact]"),
    row = b && b.closest("[data-cu]");
  if (!row || !CUSTS) return;
  const email = row.dataset.cu,
    x = CUSTS.list.find(p => p.email === email),
    msg = $("#cuMsg"),
    act = b.dataset.cuact;
  if (!x) return;
  if (!ADMIN) {
    msg.className = "msg bad";
    msg.textContent = "Only an admin can change who has access.";
    return;
  }
  if (act === "remove") {
    cuAsk = email;
    msg.textContent = "";
    showCustomers(CUSTS);
    $("#cuRows").querySelector('.ppask [data-cuact="yes"]').focus();
  } else if (act === "no") {
    cuAsk = "";
    showCustomers(CUSTS);
    const r = [...$("#cuRows").querySelectorAll("[data-cu]")].find(r => r.dataset.cu === email);
    (r && r.querySelector('[data-cuact="remove"]')).focus();
  } else if (act === "yes") {
    cuAsk = "";
    Sync.removeCustomer(email);
    msg.className = "msg ok";
    msg.textContent = `Removed ${email}. They can't see ${x.name}'s items from now on.`;
    showCustomers({ ...CUSTS, list: CUSTS.list.filter(p => p.email !== email) });
    $("#cuHead").focus();
  }
});
export const _peek = id => JSON.parse(JSON.stringify(findAny(id) || null));
// Which of this phone's lists hold the item (tests only): exactly one, unless something is wrong.
export const _lists = id =>
  Object.entries({ ITEMS, LOST, FLOOR_LOADS, needsSpot, SHIPPED })
    .filter(([, l]) => l.some(i => i.id === id))
    .map(([k]) => k);
// Who is signed in: on Settings, and on the account button in the header.
let ACCOUNT = { name: "", email: "" };
export function account(name, email) {
  ACCOUNT = { name, email };
  $("#who").textContent = `Signed in as ${name}${email ? ` (${email})` : ""}`;
  $("#whoCard").textContent = `${name}${email ? ` (${email})` : ""}`;
  const parts = name.replace(/\./g, "").split(/\s+/).filter(Boolean),
    ini = ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase(),
    b = $("#acct");
  $("#acctIn").textContent = ini;
  $("#acctName").textContent = name;
  $("#acctMail").textContent = email;
  $("#acctFull").textContent = email || name;
  b.setAttribute("aria-label", `Account: ${name}${email ? `, ${email}` : ""}`);
  b.title = email || name;
  b.hidden = false;
}
// Under the button, its right edge lined up with the button's, but never past either edge of the screen (or its
// bottom: it scrolls there): on a phone the button can wrap to the start of a second row (a wide logo), where lining up the right edges put the menu off the left.
function placeAcctMenu() {
  const m = $("#acctMenu"),
    r = $("#acct").getBoundingClientRect(),
    W = document.documentElement.clientWidth;
  m.style.top = Math.round(r.bottom + 6) + "px";
  // A short screen (a phone sideways): the menu scrolls rather than running off the bottom.
  m.style.maxHeight = Math.max(120, Math.round(innerHeight - r.bottom - 14)) + "px";
  m.style.left = Math.round(Math.max(8, Math.min(W - m.offsetWidth - 8, r.right - m.offsetWidth))) + "px";
}
addEventListener("resize", () => {
  if (!$("#acctMenu").hidden) placeAcctMenu();
});
function acctMenu(open) {
  const m = $("#acctMenu"),
    b = $("#acct");
  // The button's tap doesn't reach the page (it would close the menu again), so the search list closes here.
  if (open) $("#res").hidden = true;
  m.hidden = !open;
  if (open) placeAcctMenu();
  b.setAttribute("aria-expanded", String(open));
  if (open) m.querySelector("button").focus();
}
// ---- Settings (ST:1) ----
// Opened from the account menu. It covers the map below the header; the map stays as it was underneath (an open aisle
// too), so ‹ Map, Esc or the phone's Back shows it again where it was. Opening it adds a step to the browser's history.
// While it's open the map can't take the cursor (inert). Anything that shows something on the map (a search result,
// a scanned rack label, a pin) calls leaveSettings() first. Print labels (an item's, an import's) opens Scanning info.
// While Settings or the setup screen (SU:3b) covers the map, everything under it can't take the cursor (inert).
// Settings opens over the setup screen, so the setup screen is under Settings too.
function coverMap() {
  const s = !$("#settings").hidden,
    u = !$("#setup").hidden,
    underSetup = el => el.id !== "setup" && el.id !== "settings";
  for (const el of document.querySelectorAll(".wrap > *"))
    el.inert = (s && el.id !== "settings") || (u && underSetup(el));
}
// The page stops scrolling and the map is out of reach while Settings covers it: as it is now, whenever this runs.
function settingsOver() {
  html.classList.toggle("insettings", !$("#settings").hidden);
  coverMap();
}
// A pop-up showing (the sign-in screen is one too, kept in the page and hidden by its own style once signed in).
const modalOpen = () => [...document.querySelectorAll('[aria-modal="true"]')].some(d => d.getClientRects().length > 0);
// Where the page was scrolled when Settings opened: put back on leaving (a phone may scroll the page to the top when
// it stops scrolling underneath, and sideways the header has to be brought back into view).
let setScroll = null;
function placeSettings() {
  const top = $(".top");
  // Sideways on a phone the header isn't fixed to the top and scrolls away with the page: bring it back first.
  if (getComputedStyle(top).position !== "sticky" && scrollY > 0) scrollTo(0, 0);
  // Not rounded: the header can be a fraction of a pixel tall (header B), and Settings must meet it exactly.
  const y = Math.max(0, top.getBoundingClientRect().bottom) + "px";
  $("#settings").style.top = y;
  $("#setup").style.top = y;
}
// The layer shows one page: "settings", "scan" (Scanning info: how scanning works, and Print labels), "store" (the
// Storage report), "ship" (Shipped, 9A) or "help" (Help: item looks and the size check, QA 3C). All open from the account menu and leave
// the same way; each has its own address (#settings, #scanning, #storage, #help).
const SET_PAGES = {
  settings: { box: "#setMain", title: "setTitle", hash: "#settings" },
  scan: { box: "#scanPage", title: "scanInfoTitle", hash: "#scanning" },
  store: { box: "#storePage", title: "storeTitle", hash: "#storage" },
  ship: { box: "#shipPage", title: "shipTitle", hash: "#shipped" },
  help: { box: "#helpPage", title: "helpTitle", hash: "#help" },
  bills: { box: "#billPage", title: "billTitle", hash: "#bills" },
};
const setPageFromHash = h => Object.keys(SET_PAGES).find(k => SET_PAGES[k].hash === h);
// Settings' five topic sections (visual 13). On a phone (up to 760 px wide) Settings opens as a list of them, and one
// opened shows on its own page, with ‹ Settings and its name at the top (visual 16): #setMain's data-sec says which, and
// the style does the rest, so turning the phone or widening the window shows every section again with nothing to redo.
// Opened from the list it adds a step to the browser's history (up: a list step is behind it), so the phone's Back goes
// to the list; opened from elsewhere (the tour, Bills' "Check them in Settings › Billing") it replaces the step.
const ADMIN_SECS = ["company", "people", "billing"];
const phoneSettings = matchMedia("(max-width: 760px)");
function setSection(sec, how) {
  const m = $("#setMain"),
    was = m.dataset.sec || null;
  if (sec) m.dataset.sec = sec;
  else delete m.dataset.sec;
  for (const x of document.querySelectorAll("#setMain .setsec")) x.classList.toggle("on", x.dataset.sec === sec);
  $("#setSecTitle").textContent = sec ? $("#setH-" + sec).textContent : "";
  const st = { settings: true, page: "settings", ...(sec ? { sec } : {}) };
  if (how === "step" && sec)
    try {
      history.pushState({ ...st, up: true }, "", "#settings");
    } catch (e) {}
  else if (how !== "popstate" && history.state?.settings)
    try {
      history.replaceState({ ...st, ...(sec && history.state.up ? { up: true } : {}) }, "", "#settings");
    } catch (e) {}
  if (sec === was || !phoneSettings.matches || $("#settings").hidden) return;
  $("#settings").scrollTop = 0;
  // Back on the list, the cursor goes to the section just left; in a section, to its name. After the phone's Back the
  // browser takes the cursor off the page once the step is done, so it is put there after that.
  const put = () => (sec ? $("#setSecTitle") : $(`#setList [data-setsec="${was}"]`))?.focus({ preventScroll: true });
  if (how === "popstate") setTimeout(put);
  else if (sec || how) put();
}
$("#setList").addEventListener("click", e => {
  const b = e.target.closest("[data-setsec]");
  if (b) setSection(b.dataset.setsec, "step");
});
// ‹ Settings: back to the list, over the history step the section added (or in place, when it added none).
$("#setUp").addEventListener("click", () => {
  if (history.state?.settings && history.state.up) history.back();
  else setSection(null, "button");
});
function showSettings(push, page = "settings", sec = null) {
  const s = $("#settings"),
    P = SET_PAGES[page],
    other = !s.hidden && $(P.box).hidden, // open on the other page
    fresh = s.hidden || other;
  acctMenu(false);
  for (const [k, x] of Object.entries(SET_PAGES)) $(x.box).hidden = k !== page;
  if (page === "store") renderStorage();
  if (page === "ship") openShipped();
  else stopShipped();
  if (page === "bills") openBills();
  else stopBills();
  s.setAttribute("aria-labelledby", P.title);
  if (s.hidden) {
    // The step first, so the map's step remembers where the page was scrolled (Back puts it there again).
    if (push)
      try {
        history.pushState({ settings: true, page, ...(sec ? { sec } : {}) }, "", P.hash);
      } catch (e) {}
    setScroll = scrollY;
    s.hidden = false;
    placeSettings();
    s.scrollTop = 0;
    $("#scanBar").classList.add("under");
    afterPaint(settingsOver);
    pageIn(s);
  } else if (other) {
    pageIn(s);
    // Already open on the other page: it changes in place, so Back still goes to the map in one step.
    if (push)
      try {
        history.replaceState({ settings: true, page, ...(sec ? { sec } : {}) }, "", P.hash);
      } catch (e) {}
    s.scrollTop = 0;
  }
  if (page === "settings") setSection(sec, push ? "replace" : "popstate");
  // Already open on this page, only its section changed: setSection placed the cursor. Otherwise on the page's title;
  // on a phone, in a section, on the section's name (Settings' own title is hidden there).
  if (fresh)
    $(page === "settings" && sec && phoneSettings.matches ? "#setSecTitle" : "#" + P.title).focus({
      preventScroll: true,
    });
}
// Scanning info opened to show its Print labels box (an item's Print label, Print labels for an import, Show me).
function showLabels() {
  showSettings(true, "scan");
  $("#labels > .card").scrollIntoView({ behavior: "auto", block: "start" });
}
// how: "button" (‹ Map or Esc) or "popstate" (the phone's Back): the cursor goes to the account button. Otherwise
// something else is showing the map and Settings just gets out of the way. Either way its history step is gone back
// over (so the next Back doesn't land on the same map), with the page left where it is now.
function leaveSettings(how) {
  const s = $("#settings");
  // Something is being shown on the flat map, or a view opens in its place: the 3D view closes (not while it glides
  // into what was picked: it closes itself after). Read from the page, so this works before the 3D view's code has run.
  // ‹ Map, Esc and Back only uncover the map as it was: an open 3D view stays.
  if (how !== "button" && how !== "popstate" && !$("#v3d").hidden && !$("#v3d").classList.contains("leaving"))
    close3dView(true);
  // Something is being shown on the map: the setup screen steps aside too (SU:3b). ‹ Map, Esc and Back go back to it.
  if (how !== "button" && how !== "popstate") setupAside();
  if (s.hidden) return;
  s.hidden = true;
  stopShipped();
  stopBills();
  $("#scanBar").classList.remove("under");
  pageBack($(".wrap"));
  // Something else is being shown on the map: in reach at once, as it may take the cursor.
  if (how === "button" || how === "popstate") afterPaint(settingsOver);
  else settingsOver();
  if (setScroll !== null && scrollY !== setScroll) scrollTo(0, setScroll);
  setScroll = null;
  if (history.state?.settings && how !== "popstate")
    try {
      history.scrollRestoration = "manual"; // the page stays where it is now; popstate puts "auto" back
      // A section opened from the phone's list added a second step: both are gone back over.
      history.go(history.state.up ? -2 : -1);
    } catch (e) {}
  if ((how === "button" || how === "popstate") && !modalOpen()) $("#acct").focus({ preventScroll: true });
}
$("#acctSettings").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true);
});
$("#acctScan").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true, "scan");
});
$("#setBack").addEventListener("click", () => leaveSettings("button"));
$("#scanBack").addEventListener("click", () => leaveSettings("button"));
$("#acctStore").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true, "store");
});
$("#storeBack").addEventListener("click", () => leaveSettings("button"));
$("#acctShip").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true, "ship");
});
$("#shipBack").addEventListener("click", () => leaveSettings("button"));
// Bills (ADR 0027, admins): every customer's bill for a month (src/bills.js).
$("#acctBills").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true, "bills");
});
$("#billBack").addEventListener("click", () => leaveSettings("button"));
initSupplies({ $, esc, toast, openDlg, closeDlg, admin: () => ADMIN });
initBills({
  $,
  esc,
  plural,
  toast,
  saveFile,
  dateWords,
  labelWords,
  typeWord: typeName,
  items: inWarehouse,
  admin: () => ADMIN,
  contact: () => COMPANY.contact || "",
  showSettings: (page, sec) => showSettings(true, page, sec),
});
$("#acctHelp").addEventListener("click", e => {
  e.stopPropagation();
  showSettings(true, "help");
});
$("#helpBack").addEventListener("click", () => leaveSettings("button"));
// Scanning info's All how-to clips: Help, at the how-to clips.
$("#scanClips").addEventListener("click", () => {
  showSettings(true, "help");
  $("#howto").scrollIntoView({ block: "start", behavior: "auto" });
  $("#howtoTitle").focus({ preventScroll: true });
});
// Watch (the setup checklist, the first-time tour): Help, at that how-to clip, the cursor on its name.
function openClip(id) {
  showSettings(true, "help");
  const h = $(`#clip-${id}-t`);
  if (!h) return;
  h.setAttribute("tabindex", "-1");
  h.closest(".clip").scrollIntoView({ block: "start", behavior: "auto" });
  h.focus({ preventScroll: true });
}
// ---- First-time tours (TR, src/tour.js) ----
// It starts by itself once the map is ready and nothing else is open: not over the setup screen, Edit floor plan, a
// pop-up, Settings, the account menu, the search list, Show me, or the What's new or demo card.
initTour({
  $,
  esc,
  demo: COPY.demo === true,
  admin: () => ADMIN,
  email: () => ACCOUNT.email,
  name: () => {
    // The demo's shared admin is "Demo visitor": a buyer is greeted "Hi there", not "Hi Demo".
    if (COPY.demo) return "";
    const n = (ACCOUNT.name || "").trim().split(/\s+/)[0] || "";
    return n.includes("@") ? "" : n;
  },
  acctMenu: open => ($("#acctMenu").hidden !== !open ? acctMenu(open) : null),
  showSettings: (page, sec) => showSettings(true, page, sec),
  leaveSettings,
  modalOpen,
  coachEnd,
  clipTitle: id => (CLIP_IDS.includes(id) ? $(`#clip-${id}-t`)?.textContent || "" : ""),
  openClip,
  canStart: () =>
    started &&
    roleHeard &&
    !!SAVED &&
    (COPY.builtInPlan || !!SAVED.items) &&
    !Editor.editing() &&
    $("#setup").hidden &&
    $("#settings").hidden &&
    $("#acctMenu").hidden &&
    $("#res").hidden &&
    !modalOpen() &&
    !CO.ring &&
    !$("#newsCard") &&
    !$("#demoCard"),
});
// Help › Tours: the tour again (the admin part on its own, for admins). Settings gets out of the way first.
$("#tourAll").addEventListener("click", () => {
  leaveSettings();
  startTour("all");
});
$("#tourAdmin").addEventListener("click", () => {
  leaveSettings();
  startTour("admin");
});
addEventListener("popstate", () => {
  history.scrollRestoration = "auto";
  if (history.state?.settings) showSettings(false, history.state.page || "settings", history.state.sec || null);
  else leaveSettings("popstate");
});
// Sign out or Switch account on Settings reloads the page: the next person starts on the map, not on Settings.
$("#settings").addEventListener(
  "click",
  e => {
    if (e.target.closest("[data-acct]"))
      try {
        history.replaceState(null, "", location.pathname);
      } catch (x) {}
  },
  true,
);
const covered = () => !$("#settings").hidden || !$("#setup").hidden;
addEventListener("resize", () => covered() && placeSettings());
new ResizeObserver(() => covered() && placeSettings()).observe($(".top"));
// Esc leaves Settings, unless something on top of it takes Esc first (a pop-up, the search list, a menu). Checked
// before their own Esc handlers run, so the one that closes a pop-up doesn't also close Settings.
document.addEventListener(
  "keydown",
  e => {
    // Show me (SU:4) takes Esc first: it ends the ring, Settings stays.
    if (e.key !== "Escape" || $("#settings").hidden || modalOpen() || CO.ring || touring()) return;
    if (!$("#res").hidden || !$("#acctMenu").hidden || !$("#qmenu").hidden) return;
    leaveSettings("button");
  },
  true,
);
$("#acct").addEventListener("click", e => {
  e.stopPropagation();
  acctMenu($("#acctMenu").hidden);
});
document.addEventListener("click", e => {
  if (!$("#acctMenu").hidden && !e.target.closest("#acctMenu")) acctMenu(false);
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("#acctMenu").hidden) {
    acctMenu(false);
    $("#acct").focus();
  }
});
// ---- Set up your warehouse (SU:3b) ----
// An admin's first visit to a copy with no built-in plan and no saved floor plan (meta/layout never saved): one page
// covering the map like Settings (Settings opens over it). Workers see the walls-only map meanwhile. Set up the map
// saves the floor plan (its first save, rev 1; the sample's racks get their letters as Add › Rack's do), then the
// company, and opens Edit floor plan on it. Showing something on the map (leaveSettings) sets it aside: "Set up your
// warehouse" in the floor plan's tools brings it back. Another admin setting up the map first closes it.
const SU = {
  aside: false, // set aside for now (something was shown on the map)
  busy: false, // Set up the map is saving
  filled: false, // the boxes were filled in when it was first shown (never again: what's typed stays)
  logo: null, // the logo chosen here, or null for the company's own
  noLogo: false, // Remove logo pressed: no logo
  theme: null, // the theme chosen here
  name: "", // the company's name when the box was filled (or last followed): sent only if the box differs from it
  step: 1, // the question showing: 1 Company, 2 Start with, 3 Building size, 4 What you track
};
const SU_STEPS = 4;
const setupDue = () => ADMIN && !COPY.builtInPlan && !!SAVED && !SAVED.items && !Editor.editing();
$("#suTheme").innerHTML = THEMES.map(
  t => `<button type="button" data-sutheme="${t.id}">${swatch(t.id)}${esc(t.name)}</button>`,
).join("");
function suLogoShown() {
  const logo = SU.noLogo ? null : SU.logo || COMPANY.logo;
  if (logo) $("#suLogo").src = logo;
  else $("#suLogo").removeAttribute("src");
  $("#suLogoBox").hidden = !logo;
  $("#suNoLogo").hidden = !logo;
}
function suThemeShown() {
  const th = SU.theme || COMPANY.theme;
  document
    .querySelectorAll("#suTheme [data-sutheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sutheme === th)));
}
function setupFollows() {
  const box = $("#suName");
  if (SU.filled && box.value === SU.name) box.value = SU.name = COMPANY.name;
  suThemeShown();
}
function showSetup() {
  const u = $("#setup");
  if (!u.hidden) return;
  if (!SU.filled) {
    SU.filled = true;
    $("#suName").value = SU.name = COMPANY.name;
    const W = (DEFAULT_LAYOUT.items || []).find(i => i.kind === "building") || {};
    $("#suLen").value = W.lengthFt ?? "";
    $("#suWid").value = W.widthFt ?? "";
    if (W.lengthFt && W.widthFt) $('[name="suSize"][value="yes"]').checked = true;
    suSizeShown();
    suStep(1, false);
  }
  $("#suWho").textContent =
    $("#acctName").textContent + ($("#acctMail").textContent ? ` · ${$("#acctMail").textContent}` : "");
  suLogoShown();
  suThemeShown();
  u.hidden = false;
  placeSettings();
  u.scrollTop = 0;
  html.classList.add("insetup");
  coverMap();
  $("#setupOpen").hidden = true;
  if ($("#settings").hidden) $("#suTitle").focus({ preventScroll: true });
}
// Set up your warehouse asks one question at a time (TU:1): Back and Next move between them; what's typed stays.
function suStep(n, focus = true) {
  SU.step = n;
  document.querySelectorAll("#setup [data-sustep]").forEach(x => (x.hidden = +x.dataset.sustep !== n));
  document
    .querySelectorAll("#setup .susteps li")
    .forEach((li, k) => (li.className = k + 1 === n ? "on" : k + 1 < n ? "dn" : ""));
  $("#suCount").textContent = `Step ${n} of ${SU_STEPS}`;
  $("#suLead").hidden = n !== 1;
  $("#suBack").hidden = n === 1;
  $("#suGo").textContent = n === SU_STEPS ? "Set up the map" : "Next ›";
  $("#suMsg").textContent = "";
  $("#suMsg").className = "msg";
  if (!focus) return;
  $("#setup").scrollTop = 0;
  $(`#setup [data-sustep="${n}"] .suq`).focus({ preventScroll: true });
}
// The size boxes show only under "Yes, I'll type it".
function suSizeShown() {
  $("#suSizes").hidden = !$('[name="suSize"][value="yes"]').checked;
}
$("#setup").addEventListener("change", e => {
  if (e.target.name === "suSize") suSizeShown();
});
$("#suBack").addEventListener("click", () => {
  if (SU.step > 1 && !SU.busy) suStep(SU.step - 1);
});
// What a step's answer is wrong with: { text, box } (the box to put the cursor in), or null when it's fine.
function suStepProblem(n) {
  if (n === 1) {
    const bad = nameProblem($("#suName").value);
    if (bad) return { text: bad, box: $("#suName") };
  }
  if (n === 3 && suMeasured()) {
    const sz = setupSizes($("#suLen").value, $("#suWid").value, true);
    if (sz.problem)
      return {
        text: sz.problem,
        box: $("#suLen").value.trim() && !$("#suWid").value.trim() ? $("#suWid") : $("#suLen"),
      };
  }
  return null;
}
const suMeasured = () => $('[name="suSize"][value="yes"]').checked;
function hideSetup() {
  const u = $("#setup");
  if (u.hidden) return;
  const had = u.contains(document.activeElement);
  u.hidden = true;
  html.classList.remove("insetup");
  coverMap();
  if (had) $("#acct").focus({ preventScroll: true });
}
// Something is shown on the map (a search result, a scanned label…): the setup screen gets out of the way.
function setupAside() {
  if ($("#setup").hidden) return;
  SU.aside = true;
  hideSetup();
  checkSetup();
}
// Shows or closes the setup screen as things are now (an admin, no saved plan, not editing).
function checkSetup() {
  if (!started) return;
  renderChecklist();
  const due = setupDue();
  $("#setupOpen").hidden = !due || !$("#setup").hidden || !SU.aside;
  if (due && !SU.aside) showSetup();
  else if (!due && !$("#setup").hidden && !SU.busy) {
    hideSetup();
    // A save that went through though the phone was told it failed arrives as this admin's own.
    if (SAVED && SAVED.items)
      toast(
        SAVED.by && SAVED.by === Sync.me()
          ? "The map is set up. Edit floor plan to change it."
          : "Another admin has set up the map.",
      );
  }
}
$("#setupOpen").addEventListener("click", () => {
  SU.aside = false;
  checkSetup();
});
$("#suTheme").addEventListener("click", e => {
  const b = e.target.closest("[data-sutheme]");
  if (!b) return;
  SU.theme = b.dataset.sutheme;
  suThemeShown();
});
$("#suChoose").addEventListener("click", () => $("#suFile").click());
$("#suNoLogo").addEventListener("click", () => {
  SU.logo = null;
  SU.noLogo = true;
  suLogoShown();
  $("#suLogoMsg").textContent = "No logo. Choose logo puts one in.";
  $("#suChoose").focus();
});
$("#suFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0],
    msg = $("#suLogoMsg");
  e.target.value = ""; // the same picture can be chosen again
  if (!f) return;
  msg.textContent = "Making the picture smaller…";
  $("#suChoose").disabled = true;
  try {
    const { shrinkLogo } = await import("./logo.js");
    SU.logo = await shrinkLogo(f);
    SU.noLogo = false;
    suLogoShown();
    msg.textContent = "Saved with the rest when you press Set up the map.";
  } catch (err) {
    console.error(err);
    msg.textContent = "This picture couldn't be read. Try a PNG or JPG file.";
  } finally {
    $("#suChoose").disabled = false;
  }
});
// What's wrong, said under the button, with the cursor in the box to fix.
function setupProblem(text, box) {
  $("#suMsg").className = "msg bad";
  $("#suMsg").textContent = text;
  if (box) box.focus();
}
$("#suForm").addEventListener("input", () => {
  if ($("#suMsg").classList.contains("bad")) $("#suMsg").textContent = "";
});
$("#suForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (SU.busy) return;
  // Next (Enter in a box too): the step's answer is checked, then the next question shows.
  if (SU.step < SU_STEPS) {
    const p = suStepProblem(SU.step);
    if (p) return setupProblem(p.text, p.box);
    return suStep(SU.step + 1);
  }
  const measured = suMeasured(),
    sample = $('[name="suStart"]:checked').value === "sample",
    // Not yet: a sketch with no building size (whatever was typed under Yes before changing to Not yet).
    sz = measured ? setupSizes($("#suLen").value, $("#suWid").value, true) : { lengthFt: null, widthFt: null };
  const fields = trackChoice($("#suTrack"), $("#suMsg"));
  if (!fields) return;
  if (!ADMIN) return setupProblem("Only an admin can set up the map.");
  if (!setupDue()) return checkSetup();
  SU.busy = true;
  const go = $("#suGo");
  go.disabled = true;
  $("#suBack").disabled = true;
  go.textContent = "Setting up…";
  $("#suMsg").className = "msg";
  $("#suMsg").textContent = "";
  try {
    const walls = DEFAULT_LAYOUT.items.find(i => i.kind === "building"),
      { items, racks } = setupPlan(walls, { ...sz, sample, measured }, Object.keys(RACK_SET)),
      r = await Sync.saveLayout(items, 0);
    if (r.conflict) {
      // Another admin saved a floor plan first: theirs shows (the listener brings it), nothing of this is saved.
      SU.busy = false;
      SU.aside = true; // until their floor plan arrives (it closes this for good)
      hideSetup();
      toast("Another admin has set up the map. Their floor plan is showing.");
      return;
    }
    // The company: only what was changed here (standard 7).
    const name = cleanName($("#suName").value),
      ch = {};
    // The box follows another admin's newer name while nothing is typed in it (setupFollows), so the name it started
    // with isn't put back over theirs (standard 7).
    if (name !== COMPANY.name) ch.name = name;
    if (SU.theme && SU.theme !== COMPANY.theme) ch.theme = SU.theme;
    if (SU.logo && SU.logo !== COMPANY.logo) ch.logo = SU.logo;
    if (SU.noLogo && COMPANY.logo) ch.logo = null;
    // What you track: only when the boxes were changed here (they follow another admin's save until then).
    if ($("#suTrack").dataset.base !== JSON.stringify(readTrack($("#suTrack"))) && !sameFields(fields, COMPANY.fields))
      ch.fields = fields;
    if (Object.keys(ch).length) {
      Sync.saveCompany(ch);
      showCompany({ ...COMPANY, ...ch });
    }
    // As a save in Edit floor plan ends: the plan shown, the new racks' letters given and their setup saved.
    SAVED = { items, rev: r.rev, by: Sync.me(), at: Date.now(), prev: null };
    $("#editPlan").disabled = false;
    useSaved({ items });
    giveRackLetters(LAYOUT, racks);
    usePlan(LAYOUT);
    persist();
    DV++;
    hideSetup();
    renderOverview();
    renderLabels();
    beforeEdit = ITEMS_L;
    Editor.start(SAVED);
    toast(
      sample
        ? "Map set up with the sample warehouse. Change it, then Save."
        : "Map set up. Add racks, shelves and docks, then Save.",
    );
  } catch (err) {
    if (!(err && /offline/.test(err.message))) console.error(err);
    setupProblem(
      navigator.onLine === false
        ? "You're offline. Connect to the internet to set up the map; what you chose here stays."
        : "The map couldn't be set up. Check the connection and press Set up the map again.",
    );
  } finally {
    SU.busy = false;
    go.disabled = false;
    $("#suBack").disabled = false;
    go.textContent = SU.step === SU_STEPS ? "Set up the map" : "Next ›";
  }
});
export function start() {
  loadLocal();
  renderInHand();
  new IntersectionObserver(
    (e, o) => {
      if (e.some(x => x.isIntersecting)) {
        labSeen = true;
        o.disconnect();
        renderLabels();
      }
    },
    { rootMargin: "200px" },
  ).observe($("#labels"));
  renderOverview();
  started = true;
  checkSetup();
  fromLink();
  // Reloaded on Settings or Scanning info: open it again (its history step was lost with the reload).
  const page = setPageFromHash(location.hash);
  if (page) {
    try {
      history.replaceState(null, "", location.pathname);
    } catch (e) {}
    showSettings(true, page);
  }
}

/* ============ setup checklist (SU:4) ============ */
// On a new copy (no built-in plan), for admins, once the map is set up: the steps to get the warehouse going, each
// ticked from the data (src/checklist.js). Hide for now and "every step done" are kept on this phone only.
function sckKey(k) {
  return `wm-sck-${k}-${Sync.uid()}`;
}
function sckFlag(k) {
  try {
    return localStorage.getItem(sckKey(k)) === "1";
  } catch (e) {
    return false;
  }
}
function sckSet(k, on) {
  try {
    if (on) localStorage.setItem(sckKey(k), "1");
    else localStorage.removeItem(sckKey(k));
  } catch (e) {}
}
// When an item was imported (its first history line), or 0.
function importTime(it) {
  const h = it.hist && it.hist[0];
  return h && h.how === "import" ? h.t || 0 : 0;
}
function shapeName(i) {
  return i.kind === "floor" ? `Floor ${i.code}` : i.name || "A shape";
}
function sckFacts() {
  const onMap = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot],
    um = unmeasured(ITEMS_L, sizesNow()),
    me = Sync.email().toLowerCase();
  const byName = (a, b) => a.name.localeCompare(b.name, "en", { numeric: true });
  return {
    racks: Object.values(RACKS)
      .sort(byName)
      .map(r => ({
        id: r.id,
        name: r.name,
        depth: r.depth,
        levelsGuess: !!r.levelsGuess,
        // Every side's rack labels printed (a rack with two aisles has two sheets).
        printed: Object.values(FACES).every(f => f.rack !== r.id || !!SCK.prints.faces[f.id]),
      })),
    shelves: Object.values(SHELVES)
      .sort(byName)
      .map(r => ({
        id: r.id,
        name: r.name,
        levelsGuess: !!r.levelsGuess,
        printed: !!SCK.prints.shelves[r.id],
      })),
    measured: isMeasured(ITEMS_L),
    unmeasured: [...um.size, ...um.guess].map(shapeName),
    unmeasuredIds: [...um.size, ...um.guess].map(i => i.id),
    floors: floorStorages().map(f => ({ code: f.code, printed: !!SCK.prints.floors[f.code] })),
    docks: LAYOUT.filter(o => o.kind === "dock").length,
    docksPrinted: SCK.prints.docks,
    others: !PEOPLE || PEOPLE.unknown ? null : PEOPLE.list.filter(p => p.email !== me).length,
    items: {
      count: onMap.length,
      stored: ITEMS.length + FLOOR_LOADS.length, // not LOST: on a rack or shelf this app doesn't know
      needsSpot: needsSpot.length,
      scanned: [...onMap, ...SHIPPED].some(i => (i.hist || []).some(h => h.how === "scan")),
      importAt: Math.max(0, ...onMap.map(importTime)),
      importPrintedAt: SCK.prints.importAt,
    },
  };
}
function sckDue() {
  return started && ADMIN && !COPY.builtInPlan && !!SAVED && !!SAVED.items && !Editor.editing();
}
function renderChecklist() {
  const box = $("#sck");
  if (!box) return;
  if (!sckDue()) {
    box.hidden = true;
    return;
  }
  // Hidden on this phone (Hide for now, or every step done): nothing to work out.
  if ((sckFlag("done") || sckFlag("hide")) && !SCK.forced) {
    box.hidden = true;
    SCK.was = null;
    return;
  }
  const c = checklist(sckFacts());
  // Shown again from Settings: it stays while every step is ticked; once one isn't, it goes away as usual when done.
  if (!c.finished) SCK.forced = false;
  // Every step ticked while it was showing here: it goes away for good on this phone (Settings brings it back).
  if (c.finished && !SCK.forced) {
    sckSet("done", true);
    if (SCK.was === false && !box.hidden)
      toast("Setup checklist done: every step is ticked. Settings › Setup checklist shows it again.");
    SCK.was = null;
    box.hidden = true;
    return;
  }
  SCK.was = c.finished;
  const short = NARROW.matches && !SCK.all,
    // On a phone (UI review 1): one line, so the floor plan shows: the bar, "Setup · 7 of 9 done" (a tap opens every
    // step), the next step (with what's left when that's short, so it stays at two lines) and its Show me.
    oneLine = short && PHONE.matches,
    pct = Math.round((c.done / c.total) * 100),
    // Where a step is easiest done (Computer, Printer, Any), and its how-to clip on Help when there is one.
    where = st => `<span class="sckwhere">${st.where}</span>`,
    watch = st =>
      CLIP_IDS.includes(WATCH[st.id])
        ? `<button class="sckwatch" type="button" data-sck-watch="${WATCH[st.id]}" aria-label="Watch how: ${esc(st.title)}"><span aria-hidden="true">▶</span> Watch (${CLIP_LOOP} s)</button>`
        : "",
    row = (st, label) =>
      `<li class="${st.done ? "done" : st === c.next ? "next" : ""}"><span class="tk" aria-hidden="true">${st.done ? "✓" : ""}</span><span class="nm">${label} ${where(st)}<span class="sr">${st.done ? " (done)" : " (not done yet)"}</span><small>${esc(st.words)}</small>${st.done ? "" : watch(st)}</span>${st.done ? "" : `<button class="btn${st === c.next ? " go" : ""}" type="button" data-sck-show="${st.id}" aria-label="Show me: ${esc(st.title)}">Show me</button>`}</li>`,
    // A stage's name and its "n of m"; its steps follow in their own list.
    stageHead = g =>
      `<h4 class="sckstage"><span>${g.n} · ${esc(g.title)}</span><span class="sckn">${g.done} of ${g.total}</span></h4>`,
    nextStage = c.next && c.stages.find(g => g.steps.includes(c.next)),
    hideBtn = `<button class="btn" type="button" data-sck="hide">Hide for now</button>`,
    html = oneLine
      ? `<div class="sckbar" role="progressbar" aria-label="Setup checklist" aria-valuemin="0" aria-valuemax="${c.total}" aria-valuenow="${c.done}"><i style="width:${pct}%"></i></div>` +
        `<div class="sckone"><h3 id="sckTitle" tabindex="-1"><button class="sckmore" type="button" data-sck="all" aria-expanded="false" aria-label="Setup checklist, ${c.done} of ${c.total} done: show all ${c.total} steps">Setup · ${c.done} of ${c.total} done</button></h3>` +
        (c.next
          ? `<p class="sckwhat">Next: ${esc(c.next.title)}${(c.next.title + c.next.words).length <= 56 ? ` · ${esc(c.next.words)}` : ""}</p><button class="btn go" type="button" data-sck-show="${c.next.id}" aria-label="Show me: ${esc(c.next.title)}">Show me</button>`
          : `<p class="sckwhat">Every step is done</p>`) +
        `</div>`
      : `<div class="sckh"><h3 id="sckTitle" tabindex="-1">Setup checklist</h3><span class="legend">${c.done} of ${c.total} done</span>${short || NARROW.matches ? "" : hideBtn}</div>` +
        `<div class="sckbar" role="progressbar" aria-label="Setup checklist" aria-valuemin="0" aria-valuemax="${c.total}" aria-valuenow="${c.done}"><i style="width:${pct}%"></i></div>` +
        (short
          ? `${nextStage ? stageHead(nextStage) : ""}<ol>${c.next ? row(c.next, `Next: ${esc(c.next.title)}`) : `<li class="done"><span class="tk" aria-hidden="true">✓</span><span class="nm">Every step is done</span></li>`}</ol><div class="sckfoot"><button class="btn" type="button" data-sck="all" aria-expanded="false">All ${c.total} steps</button>${hideBtn}</div>`
          : c.stages
              .map(g => `${stageHead(g)}<ol>${g.steps.map(st => row(st, esc(st.title))).join("")}</ol>`)
              .join("") +
            (NARROW.matches
              ? `<div class="sckfoot"><button class="btn" type="button" data-sck="all" aria-expanded="true">Only the next step</button>${hideBtn}</div>`
              : `<p class="legend" style="margin:8px 0 0">Each step ticks itself when it's done. Once every step is ticked it goes away; Settings › Setup checklist shows it again.</p>`));
  box.hidden = false;
  box.classList.toggle("sckslim", oneLine);
  if (box.innerHTML === html) return;
  // Redrawn as the data changes: the cursor stays on the button it was on.
  const f = document.activeElement,
    keep = f && box.contains(f) ? f.dataset.sckShow || f.dataset.sck || f.dataset.sckWatch : null;
  box.innerHTML = html;
  if (keep) {
    const b = box.querySelector(`[data-sck-show="${keep}"], [data-sck="${keep}"], [data-sck-watch="${keep}"]`);
    (b || box.querySelector("h3")).focus({ preventScroll: true });
  }
}
$("#sck").setAttribute("tabindex", "-1");
NARROW.addEventListener("change", renderChecklist);
PHONE.addEventListener("change", renderChecklist);
$("#sck").addEventListener("click", e => {
  const b = e.target.closest("[data-sck], [data-sck-show], [data-sck-watch]");
  if (!b) return;
  if (b.dataset.sckShow) return showMe(b.dataset.sckShow);
  // Watch: Help, at that step's how-to clip, the cursor on its name.
  if (b.dataset.sckWatch) {
    coachEnd();
    return openClip(b.dataset.sckWatch);
  }
  if (b.dataset.sck === "all") {
    SCK.all = !SCK.all;
    renderChecklist();
    $("#sck [data-sck='all']").focus();
    return;
  }
  if (b.dataset.sck === "hide") {
    sckSet("hide", true);
    SCK.forced = false;
    coachEnd();
    renderChecklist();
    toast("Setup checklist hidden on this phone. Settings › Setup checklist shows it again.");
    $("#acct").focus();
  }
});
$("#sckShow").addEventListener("click", () => {
  sckSet("hide", false);
  sckSet("done", false);
  SCK.forced = true;
  leaveSettings();
  renderChecklist();
  const box = $("#sck");
  if (box.hidden) return;
  box.scrollIntoView({ block: "nearest", behavior: RM.matches ? "auto" : "smooth" });
  box.querySelector("h3").focus({ preventScroll: true });
});
// Labels printed (Print labels): on a new copy, noted for the checklist, for everyone (meta/printed). Racks are noted
// by rackPrinted (SU:3a). Only what wasn't noted yet is sent, and a number only when it's bigger.
function checklistPrinted() {
  if (COPY.builtInPlan || LB.one) return;
  const P = SCK.prints;
  if (LB.what === "rack") {
    const F = FC(LB.face);
    if (F && FACES[F.id] && !P.faces[F.id]) {
      P.faces = { ...P.faces, [F.id]: true };
      Sync.markPrints({ faces: { [F.id]: true } });
    }
  } else if (LB.what === "shelf") {
    const F = labShelfFace();
    if (F && !P.shelves[F.rack]) {
      P.shelves = { ...P.shelves, [F.rack]: true };
      Sync.markPrints({ shelves: { [F.rack]: true } });
    }
  } else if (LB.what === "floor") {
    const add = floorStorages().filter(f => !P.floors[f.code] && f.code && f.code.length <= 40);
    if (add.length) {
      P.floors = { ...P.floors, ...Object.fromEntries(add.map(f => [f.code, true])) };
      Sync.markPrints({ floors: Object.fromEntries(add.map(f => [f.code, true])) });
    }
  } else if (LB.what === "dock") {
    const n = Math.min(9, LAYOUT.filter(o => o.kind === "dock").length);
    if (n > P.docks) {
      P.docks = n;
      Sync.markPrints({ docks: n });
    }
  } else if (LB.what === "import") {
    const t = Math.max(0, ...lastImport().map(importTime));
    if (t > P.importAt) {
      P.importAt = t;
      Sync.markPrints({ importAt: t });
    }
  }
  renderChecklist();
}

// Show me: opens the screen for a step and rings the box or button to use, with a short note. Taps still reach the
// page; Got it, Esc, a tap elsewhere or the box going away ends it.
function coachEnd() {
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
  // Below the box, or above it; where neither fits, on the roomier side, scrolling inside: never over the box (TU:2).
  CO.tip.style.maxHeight = "";
  const t = CO.tip.getBoundingClientRect(),
    under = innerHeight - b.bottom - 22,
    over = b.top - 22,
    below = t.height <= under || (t.height > over && under >= over);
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
function chainStop() {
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
      `Check ${esc(x.name)}'s levels: each one's name and the tallest item it fits. Then press <b>${save}</b>${then}.`,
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
    return toast(`That was the last one.${measure ? " Press Save to keep the sizes." : ""}`);
  }
  CH.at = k;
  chainShow();
}
// Save rack in the editor: when it was the one shown, on to the next.
function chainSaved(id) {
  if ((CH.step === "depth" || CH.step === "levels") && CH.list[CH.at]?.id === id) setTimeout(chainNext, 0);
}
// Measure: both sizes typed, or The size is right, is that shape done (it is saved with the floor plan's Save).
function chainMeasured() {
  const x = CH.step === "measure" && CH.list[CH.at];
  if (!x) return;
  CH.typed.add(x.id);
  setTimeout(chainNext, 0);
}
document.addEventListener("change", e => {
  if (CH.step !== "measure" || !["edLen", "edWid"].includes(e.target.id)) return;
  if (["#edLen", "#edWid"].every(q => +($(q)?.value || 0) > 0)) chainMeasured();
});
document.addEventListener("click", e => {
  if (e.target.closest && e.target.closest('#edpanel [data-ed-act="sizeok"]')) chainMeasured();
});
// The first task's Show me step 1 (TU:2): the first rack on the plan ringed (not selected, so it can be dragged), or
// Add on an empty plan.
function taskShow(racks) {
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
async function showMe(id) {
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
    labSeen = true;
    $("#labWhat").value = LB.what;
    renderLabels();
    if (LB.face && $("#labFace").querySelector(`option[value="${LB.face}"]`)) $("#labFace").value = LB.face;
    if (LB.shelf && $("#labShelf").querySelector(`option[value="${LB.shelf}"]`)) $("#labShelf").value = LB.shelf;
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
      `This prints ${what}. Press <b>Print</b>, then stick each label where it belongs.${id === "places" ? " Each kind ticks once it's printed." : ""}`,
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
