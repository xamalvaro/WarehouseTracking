// The racks as data: each rack's length, levels and the aisle letter on each long side. buildRacks() turns
// this into the tables the screens use, working out the walkways from where the racks stand on the floor plan.
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js).
//
// Aisle letters are printed inside every rack label (L-B2-03 = aisle B, level 2, section 3), so a letter
// must never change while its labels are up. Rack ids (R1...) are stored on every item, so they never change either.

import { COPY } from "./copy.js";

const LEVELS = [
  { id: "bottom", name: "Bottom", clear: 90 },
  { id: "middle", name: "Middle", clear: 60 },
  { id: "top", name: "Top", clear: 75 },
];

// ---- shelves (BA:6) ----
// A shelf has one side, the one it is reached from: "f" (front) or "b" (back). On a shelf drawn wider than tall that is
// its bottom or top edge on the floor plan; on one drawn taller than wide, its left or right edge (shelfSideWords).
// A section on a shelf is one unit of 72.5 in (a rack's is 8 ft).
export const SHELF_SIDES = ["f", "b"],
  SHELF_UNIT = 72.5,
  SHELF_DEPTH = 24,
  SHELF_LEN = 73;
// Sections (BA:6b): a rack's are 8 ft, the spacing of its uprights; a shelf's are its 72.5 in units. Labels name one
// (L-B2-03: aisle B, level 2, section 3; L-J2-01: Shelf 1's level 2, unit 1), numbered from where the rack or shelf
// starts (inch 0). A rack's last section is what's left (Rack 2: 12 of 8 ft and one of 4 ft). A shelf has as many
// units as its length holds, to the nearest (a 73 in shelf is one unit, 145 in two): its last unit takes what's over.
// Section edges are whole inches (a shelf's second unit starts at 73 in).
// Bays (4A): an admin sets a rack's bay length in Edit rack (bay, whole inches, the same for every bay and both sides);
// its sections are then its bays, and uprights stand at their edges. A rack without one keeps the 8 ft sections.
export const RACK_SECTION = 96,
  BAY_MIN = 24,
  BAY_MAX = 480;
const isShelfSetup = r => !!r && (r.shelf === true || r.kind === "shelf");
export const goodBay = v => Number.isInteger(v) && v >= BAY_MIN && v <= BAY_MAX;
// A rack's bay length as set (null: not set, 8 ft sections).
export const bayOf = r => (!isShelfSetup(r) && r && goodBay(r.bay) ? r.bay : null);
export const sectionLen = r => (isShelfSetup(r) ? SHELF_UNIT : bayOf(r) || RACK_SECTION);
export const sectionCount = r =>
  isShelfSetup(r) ? Math.max(1, Math.round(r.len / SHELF_UNIT)) : Math.max(1, Math.ceil(r.len / sectionLen(r)));
// Section n's stretch along the rack or shelf, in inches: { a, b } (a included, b not).
export function sectionSpan(r, n) {
  const u = sectionLen(r),
    c = sectionCount(r);
  return { a: Math.round((n - 1) * u), b: n >= c ? r.len : Math.min(r.len, Math.round(n * u)) };
}
// The section at x inches along. On a rack, past its end the numbers go on (as they always have); on a shelf, past
// its end is its last unit.
export function sectionAt(r, x) {
  if (!isShelfSetup(r)) return Math.floor(x / sectionLen(r)) + 1;
  const c = sectionCount(r);
  let n = 1;
  while (n < c && sectionSpan(r, n + 1).a <= x) n++;
  return n;
}
// The letters a rack or shelf label can start with: every rack side's, and every shelf's ever given, a deleted
// shelf's too (its labels may still be up: scanning one says it is gone, rather than "not a label"). Racks added on
// screen (SU:3a) too, a deleted one's as well.
export function labelLetters(setup, saved = {}) {
  const all = [
    ...setup.racks.flatMap(r => Object.values(r.sides || {})),
    ...Object.values(addedRacks(saved))
      .filter(r => !r.gone)
      .flatMap(r => Object.values(r.sides || {})),
    ...Object.values(shelfSetup(setup, saved)).map(s => s.letter),
  ];
  return [...new Set(all.filter(c => typeof c === "string" && /^[A-Z]$/.test(c)))].sort();
}

// Levels start as a guess (Alvaro doesn't know them yet): 4 levels of 18 in clear, marked "check this" (levelsGuess).
export const shelfGuessLevels = () =>
  [1, 2, 3, 4].map(n => ({ id: "l" + n, name: "Level " + n, clear: 18 }));
export function newShelf(letter, len = SHELF_LEN, reach = "f", id) {
  return {
    ...(id ? { id } : {}),
    kind: "shelf",
    letter,
    reach,
    len,
    depth: SHELF_DEPTH,
    levels: shelfGuessLevels(),
    levelsGuess: true,
  };
}
// The words for a shelf's side: front or back, or left or right on a shelf drawn taller than wide.
export const shelfSideWords = (side, planItem) =>
  planItem && planItem.h > planItem.w ? (side === "b" ? "right" : "left") : side === "b" ? "back" : "front";
// The letters a rack side or shelf can get: A to Z without I and O (read as 1 and 0) and L (a label would read
// L-L2-01). The spec's J, K, M, N, P for GK's five shelves already skips L.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ".split("");
// The letters already held: every built-in rack side's, every shelf's ever given (a deleted shelf's entry stays, so
// its letter is never given again: its labels may still be up), and each rack added on screen (SU:3a) that is on
// the floor plan or whose rack labels were printed. A rack deleted before its labels were printed gives its letters
// back. onPlan: the ids on the floor plan; left out, every added rack holds its letters.
function heldLetters(setup, saved, onPlan) {
  return new Set([
    ...setup.racks.flatMap(r => Object.values(r.sides || {})),
    ...(setup.shelves || []).map(s => s.letter),
    ...Object.values(saved || {}).filter(s => s && s.kind === "shelf").map(s => s.letter),
    ...Object.entries(addedRacks(saved))
      .filter(([id, r]) => !r.gone && (!onPlan || onPlan.has(id) || r.printed))
      .flatMap(([, r]) => Object.values(r.sides || {})),
  ]);
}
// The next n free letters, in order, or null when fewer than n are left.
export function nextLetters(setup, saved = {}, n = 1, onPlan) {
  const held = heldLetters(setup, saved, onPlan),
    out = LETTERS.filter(c => !held.has(c)).slice(0, n);
  return out.length === n ? out : null;
}
// The next letter for a new shelf, or null when they have run out.
export function nextShelfLetter(setup, saved = {}, onPlan) {
  const c = nextLetters(setup, saved, 1, onPlan);
  return c ? c[0] : null;
}

// ---- racks added on screen (SU:3a) ----
// A copy with no built-in plan adds its racks in Edit floor plan (Add › Rack). Each one's setup is an entry in
// meta/racks with kind "rack", its aisle letters (sides: { w: "A", e: "B" }, left side first, given when the floor
// plan is saved), length, levels (each 60 in, check this until saved in Edit rack) and, once any of its rack labels
// is printed, printed: true. Entries are never removed (the rules refuse it), like shelves'. A rack deleted before
// its labels were printed whose letters were then given to another rack is marked gone: true, and holds nothing.
// A rack's or shelf's length, in whole inches (Add › Rack, Edit rack, Edit shelf, the sample warehouse): 1 ft to
// 10,000 in (833 ft 4 in). Was 100 to 4,000 in, which refused real racks (2026-12-14).
export const RACK_LEN_MIN = 12,
  RACK_LEN_MAX = 10000;
export const RACK_GUESS_CLEAR = 60;
export const rackGuessLevels = n =>
  Array.from({ length: n }, (_, i) => ({ id: "l" + (i + 1), name: "Level " + (i + 1), clear: RACK_GUESS_CLEAR }));
export function newRack(sides, len, levels, id) {
  return { ...(id ? { id } : {}), kind: "rack", sides: { ...sides }, len, levels: rackGuessLevels(levels), levelsGuess: true };
}
// The racks added on screen, by id, from meta/racks (an entry without kind "rack" is a built-in rack's sizes).
export const addedRacks = (saved = {}) =>
  Object.fromEntries(Object.entries(saved || {}).filter(([, r]) => r && r.kind === "rack"));

// GK Logistics, as built. Lengths and heights are inches; levels go from the floor up.
export const GK_RACK_SETUP = {
  racks: [
    { id: "R1", len: 1440, levels: LEVELS, sides: { e: "A" } },
    { id: "R2", len: 1200, levels: LEVELS, sides: { w: "B", e: "C" } },
    { id: "R3", len: 1200, levels: LEVELS, sides: { w: "D", e: "E" } },
    // Racks 4 and 5 are bays of 142 in: 4 bays and 6 bays (Alvaro, 2026-12-09).
    { id: "R4", len: 568, levels: LEVELS, sides: { w: "F", e: "G" } },
    { id: "R5", len: 852, levels: LEVELS, sides: { w: "H" } },
  ],
  // Shelves (BA:6, ADR 0013): stored on like one-sided racks. Keyed by their floor-plan id. Their letters come after the
  // racks', skipping I and O, and are never changed or given again. Their levels are a guess until an admin saves them.
  shelves: [
    { id: "S1", letter: "J", reach: "f", len: 73 },
    { id: "S2", letter: "K", reach: "f", len: 73 },
    { id: "S3", letter: "M", reach: "f", len: 145 },
    { id: "TS", letter: "N", reach: "b", len: 435 },
    { id: "S5", letter: "P", reach: "f", len: 73 },
  ].map(s => newShelf(s.letter, s.len, s.reach, s.id)),
};
// A new copy starts with no racks or shelves (ADR 0015).
export const EMPTY_RACK_SETUP = { racks: [], shelves: [] };
// This copy's racks: GK's on GK's copy only.
export const DEFAULT_RACK_SETUP = COPY.builtInPlan ? GK_RACK_SETUP : EMPTY_RACK_SETUP;

const SIDES = ["w", "e"]; // w = left (west) side of the rack on the floor plan, e = right (east) side
// Two facing rack sides share a walkway when this far apart on the floor plan (GK: 80 to 115; lone sides 417).
// Closer than WALKWAY_MIN there's no room to walk (and no room to draw the walkway).
export const WALKWAY_MIN = 24,
  WALKWAY_MAX = 160;

// Builds { racks, faces, walks, letters, shelves, shelfFaces } from a rack setup and the floor-plan items (for names
// and positions), and the shelves' setup ({ S1: { kind: "shelf", letter, reach, len, depth, levels } }, from
// meta/racks over the built-in ones; see shelfSetup).
// racks: { R1: { id, name, len, levels } }
// faces: { R1e: { id, rack, side, letter, walk } }, in rack order, west side first (a "face" is a rack side)
// walks: [{ id: "AB", name: "A · B", faces: ["R1e", "R2w"], x, y }], west to east; x and y = middle of the walkway on the plan
export function buildRacks(setup, planItems, shelves = {}) {
  const plan = Object.fromEntries(planItems.map(o => [o.id, o]));
  const racks = {},
    faces = {};
  for (const r of setup.racks) {
    if (!plan[r.id]) throw new Error(`Rack ${r.id} is in the rack setup but not on the floor plan.`);
    if (!r.sides || !SIDES.some(side => r.sides[side])) throw new Error(`Rack ${r.id} has no aisle on either side.`);
    racks[r.id] = { id: r.id, name: plan[r.id].name, len: r.len, ...bayField(r), levels: r.levels.map(l => ({ ...l })) };
    for (const side of SIDES) if (r.sides[side]) faces[r.id + side] = { id: r.id + side, rack: r.id, side, letter: r.sides[side] };
  }
  let letters = Object.values(faces).map(f => f.letter);
  const bad = letters.find((c, i) => !/^[A-Z]$/.test(c) || letters.indexOf(c) !== i);
  if (bad !== undefined) throw new Error(`Aisle letters must be single capital letters, each used once ("${bad}").`);
  // Racks added on screen (SU:3a): only those on the plan, with good letters no rack side or shelf has. One that
  // clashes (two admins adding at the same moment) or is broken is left out, never a throw.
  const shelfLetters = new Set(Object.values(shelfSetup(setup, shelves)).map(s => s.letter));
  for (const [id, r] of Object.entries(addedRacks(shelves))) {
    const p = plan[id],
      own = SIDES.map(side => r.sides && r.sides[side]).filter(Boolean);
    if (!p || p.kind !== "rack" || r.gone || racks[id] || !own.length || !Array.isArray(r.levels) || !r.levels.length) continue;
    if (own.some((c, i) => !/^[A-Z]$/.test(c) || letters.includes(c) || shelfLetters.has(c) || own.indexOf(c) !== i)) continue;
    racks[id] = {
      id,
      name: p.name,
      len: r.len,
      ...(r.depth != null ? { depth: r.depth } : {}),
      ...bayField(r),
      levels: r.levels.map(l => ({ ...l })),
      added: true,
      sides: { ...r.sides },
      levelsGuess: !!r.levelsGuess,
      printed: !!r.printed,
    };
    for (const side of SIDES) if (r.sides[side]) faces[id + side] = { id: id + side, rack: id, side, letter: r.sides[side] };
    letters = letters.concat(own);
  }

  const walks = walkways(faces, plan).map(ids => {
    const id = ids.map(f => faces[f].letter).join("");
    ids.forEach(f => (faces[f].walk = id));
    const r = ids.map(f => plan[faces[f].rack]),
      f0 = faces[ids[0]];
    const x = ids.length === 2 ? (r[0].x + r[0].w + r[1].x) / 2 : f0.side === "e" ? r[0].x + r[0].w + 22 : r[0].x - 22;
    const y = r.reduce((a, b) => a + b.y + b.h / 2, 0) / r.length;
    return { id, faces: ids, name: ids.map(f => faces[f].letter).join(" · "), x, y };
  });
  walks.sort((a, b) => a.x - b.x || a.y - b.y);
  return { racks, faces, walks, letters, ...buildShelves(shelfSetup(setup, shelves), plan, letters) };
}

const bayField = r => ({
  ...(bayOf(r) ? { bay: r.bay } : {}),
  ...(r.bayLevels ? { bayLevels: Object.fromEntries(Object.entries(r.bayLevels).map(([n, l]) => [n, l.map(x => ({ ...x }))])) } : {}),
});

// ---- levels per bay (4A, part 2) ----
// An admin can give one bay of a rack its own levels (Edit rack, Levels for). They are kept beside the rack's levels as
// bayLevels: { "3": [{ id, name, clear, maxWeight? }] }, keyed by bay number, only on a rack whose bay length is set.
// Giving a bay its own levels starts from the rack's, with the same ids, so the items on them stay on them; a level
// added in a bay gets a new id. So a level's id is unique within one bay's levels, and an item's level is the one with
// its id in the bay its middle is in. Labels name a bay's own levels (R-A2-03 = level 2 of bay 3's levels).
// The bays with their own levels, in order: only those the rack has now (a bay past a shortened rack's end is left out).
export const ownBays = r =>
  !bayOf(r) || !r.bayLevels
    ? []
    : Object.keys(r.bayLevels)
        .map(Number)
        .filter(n => n <= sectionCount(r) && r.bayLevels[n]?.length)
        .sort((a, b) => a - b);
// Bay n's levels, bottom first: its own, or the rack's.
export const levelsIn = (r, n) => (ownBays(r).includes(n) ? r.bayLevels[n] : r.levels);
// The bay an item from at to at + run is in: the one its middle is in.
export const bayAt = (r, at, run) => sectionAt(r, at + run / 2);
// Every level the rack has, each id once: the rack's levels first, then the bays' own (for lists of a rack's levels).
export const allLevels = r => {
  const seen = new Set();
  return [r.levels, ...ownBays(r).map(n => r.bayLevels[n])].flat().filter(l => !seen.has(l.id) && seen.add(l.id));
};
// The stretches of the rack, [{ a, b }] in inches, over the bays where test(n) holds, side by side bays joined.
export function baySpans(r, test) {
  const out = [];
  for (let n = 1; n <= sectionCount(r); n++) {
    if (!test(n)) continue;
    const s = sectionSpan(r, n),
      last = out[out.length - 1];
    if (last && last.b === s.a) last.b = s.b;
    else out.push(s);
  }
  return out;
}
// Where a level is: the stretches of the bays whose levels have its id.
export const levelSpans = (r, id) => baySpans(r, n => levelsIn(r, n).some(l => l.id === id));
// Inches of level along the rack, all levels together (a rack 100 in long with 3 levels: 300); how full counts against it.
export const levelRoom = r => {
  let t = 0;
  for (let n = 1; n <= sectionCount(r); n++) {
    const s = sectionSpan(r, n);
    t += (s.b - s.a) * levelsIn(r, n).length;
  }
  return t;
};
// Whether an item from at to at + run crosses an upright (4A): only on a rack whose bay length is set (8 ft sections
// were never real uprights). Past the rack's end is "past the end", not this.
export function crossesUpright(r, at, run) {
  if (!bayOf(r) || at + run > r.len) return false;
  return sectionAt(r, at) !== sectionAt(r, at + run - 1);
}
// "11 bays of 142 in" or "10 bays of 142 in and one of 20 in": what a bay length makes of a rack's length.
export function bayWords(len, bay) {
  const n = Math.floor(len / bay),
    left = len - n * bay;
  if (!n) return `One bay of ${len} in`;
  const full = `${n === 1 ? "1 bay" : `${n} bays`} of ${bay} in`;
  return left ? `${full} and one of ${left} in` : full;
}

// The shelves' setup: the built-in ones, then each one from meta/racks over them. Entries stay after a shelf is
// deleted from the floor plan (its letter is kept), so this can name shelves that aren't on the plan.
export function shelfSetup(setup, shelves = {}) {
  const out = {};
  for (const s of setup.shelves || []) out[s.id] = { ...s };
  // A saved entry replaces the built-in one whole: a field it doesn't have (levelsGuess once levels are saved) is gone.
  for (const [id, s] of Object.entries(shelves || {})) if (s && s.kind === "shelf") out[id] = { ...s, id };
  return out;
}

// Shelves as one-sided racks: shelves { S1: { id, name, len, depth, levels, letter, reach, levelsGuess, shelf: true } }
// and shelfFaces { S1f: { id, rack, side, letter, shelf: true } }, only for shelves on the floor plan. A shelf whose
// letter a rack side or an earlier shelf already has is left out (two admins adding shelves at the same moment), so
// nothing can be put on it until that is sorted; it never throws.
function buildShelves(setup, plan, rackLetters) {
  const shelves = {},
    shelfFaces = {},
    used = new Set(rackLetters);
  for (const s of Object.values(setup)) {
    const p = plan[s.id];
    if (!p || p.kind !== "shelf" || !/^[A-Z]$/.test(s.letter || "") || used.has(s.letter)) continue;
    if (!SHELF_SIDES.includes(s.reach)) continue;
    used.add(s.letter);
    shelves[s.id] = {
      id: s.id,
      name: p.name,
      shelf: true,
      letter: s.letter,
      reach: s.reach,
      len: s.len,
      depth: s.depth ?? null,
      levels: s.levels.map(l => ({ ...l })),
      levelsGuess: !!s.levelsGuess,
    };
    shelfFaces[s.id + s.reach] = { id: s.id + s.reach, rack: s.id, side: s.reach, letter: s.letter, shelf: true };
  }
  return { shelves, shelfFaces };
}

// Which rack sides share a walkway, from where the racks stand: a rack's east side and the west side of the
// nearest rack to its right share one when the two racks are alongside each other (their lengths overlap),
// no other rack on the plan is between them, and they're WALKWAY_MIN to WALKWAY_MAX apart. A side shares a walkway
// with at most one other side; every other side has a walkway of its own.
function walkways(faces, plan) {
  const ids = Object.values(plan)
    .filter(o => o.kind === "rack")
    .map(o => o.id);
  const alongside = (a, b) => a.y < b.y + b.h && b.y < a.y + a.h;
  // The nearest rack across from a rack's side, if any.
  const across = (id, side) => {
    const a = plan[id];
    let best = null,
      gap = Infinity;
    for (const o of ids) {
      const b = plan[o];
      if (o === id || !alongside(a, b)) continue;
      const d = side === "e" ? b.x - (a.x + a.w) : a.x - (b.x + b.w);
      if (d >= 0 && d < gap) [best, gap] = [o, d];
    }
    return best && { id: best, gap };
  };
  const partner = {};
  for (const f of Object.values(faces)) {
    const o = f.side === "e" && across(f.rack, "e");
    if (o && o.gap >= WALKWAY_MIN && o.gap <= WALKWAY_MAX && faces[o.id + "w"] && across(o.id, "w").id === f.rack) partner[f.id] = o.id + "w";
  }
  const taken = new Set(Object.values(partner));
  return Object.keys(faces)
    .filter(f => !taken.has(f))
    .map(f => (partner[f] ? [f, partner[f]] : [f]));
}

// Past the end of the rack (P6): items left beyond a rack's end once it was shortened. The aisle view draws a
// past-the-end stretch of floor beyond the end post, long enough to hold them with room to spare, so they can still
// be seen, tapped and moved. Items are [{ at, run }] (run: inches along the rack); the answer is the stretch's length
// in inches, 0 when nothing is past the end. At least PAST_MIN, so its words fit inside it.
export const PAST_MIN = 96,
  PAST_ROOM = 24;
export function pastStretch(len, items) {
  const over = Math.max(0, ...items.map(i => i.at + i.run - len));
  return over > 0 ? Math.max(PAST_MIN, Math.ceil(over) + PAST_ROOM) : 0;
}

// Find a spot's order (BA:6c): spots on a shelf first, then on racks; in each, best first (lowest score: least wasted
// height, then closest to the docks); at most 2 per rack side or shelf, so one doesn't fill the list; n at most.
// spots: [{ F: { id, shelf }, score, ... }].
export function rankSpots(spots, n = 6) {
  const by = shelf => spots.filter(s => !!s.F.shelf === shelf).sort((p, q) => p.score - q.score),
    per = {},
    out = [];
  for (const s of [...by(true), ...by(false)]) {
    if ((per[s.F.id] = (per[s.F.id] || 0) + 1) > 2) continue;
    out.push(s);
    if (out.length >= n) break;
  }
  return out;
}

// Where inches a to b along a shelf lie on its floor-plan shape p ({ x, y, w, h }) (BA:6c: its free space shaded on
// the plan). Inch 0 is at the left of someone standing on the side it is reached from, facing it, as in the shelf
// view: from the front (bottom edge), the plan's left; from the back (top edge), its right; on a shelf drawn taller
// than wide, from the left side the top, from the right side the bottom. The whole depth is shaded.
export function shelfRun(p, reach, len, a, b) {
  const tall = p.h > p.w,
    long = tall ? p.h : p.w,
    u = long / len,
    from = reach === "b" ? long - b * u : a * u,
    size = (b - a) * u;
  return tall ? { x: p.x, y: p.y + from, w: p.w, h: size } : { x: p.x + from, y: p.y, w: size, h: p.h };
}
