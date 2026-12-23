// Where things are, in words, and reading rack, shelf and item codes.
import {
  DEFAULT_RACK_SETUP,
  shelfSetup,
  shelfSideWords,
  sectionCount,
  sectionSpan,
  sectionAt,
  bayOf,
  ownBays,
  levelsIn,
} from "../../racks.js";
import { readCode, readTyped, locCode as locCodeOf } from "../../labels.js";
import { onFloor } from "../../model.js";
import {
  BY,
  SHELF_SET,
  RACK_SET,
  FACES,
  SHELF_FACES,
  RK,
  FC,
  isShelf,
  LOC_LETTERS,
  faceName,
  faceOfItem,
} from "./racks-drawn.js";
import { along, levelOf, lvWords, whereWords, when } from "./items.js";
import { byCode } from "./item-lists.js";
import { floorPlace } from "./floor-places.js";

// "reached from the front" (or back, left, right): the words for the side a shelf is reached from (BA:6).
export const shelfReachWords = r => `reached from the ${shelfSideWords(r.reach, BY[r.id])}`;
// Where an item is, on screen (UX 5): its bay or unit too, and where along the rack in brackets:
// "Aisle D · level 3 · bay 2 (near the back wall)", "Shelf 1 · level 2 · unit 1". On the floor, shipped or needing a
// spot it reads as whereText. whereText keeps the comma form for history and the Excel export (Import reads it back).
export function placeText(it) {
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
// Sections: a rack's bays (8 ft until its bay length is set, 4A), one 72.5 in unit on a shelf (BA:6b; sectionSpan in
// src/racks.js). "bay 3" on a rack, "unit 1" on a shelf.
export const secCount = r => sectionCount(r);
export const secOf = it => sectionAt(RK(it.rack), it.at + along(it) / 2);
export const secWord = r => (r.shelf ? "unit" : "bay");
// The rack side or shelf a label's letter names (a shelf's letter, BA:6b).
export const faceByLetter = c => [...Object.values(FACES), ...Object.values(SHELF_FACES)].find(f => f.letter === c);
// A rack's labels start R- (bays, 4A), a shelf's L-.
export const locCode = (f, lvNo, n) => locCodeOf(FC(f).letter, lvNo, n, FC(f).shelf ? "L" : "R");
export function whereText(it) {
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
// ---- reading codes ----
export const parseCode = raw => readCode(raw, LOC_LETTERS());
// A short code typed (J201) that is both a label and an item's code is the item (BA:6b review: shelves' letters J, K,
// M, N, P, Q are item code letters too, so a code that worked before shelves still finds its item).
export function parseTyped(t) {
  const p = readTyped(t, LOC_LETTERS()),
    s = String(t).trim().toUpperCase();
  return p && p.kind === "loc" && /^[0-9A-Z]{4}$/.test(s) && byCode("I-" + s) ? { kind: "item", code: "I-" + s } : p;
}
// What a rack or shelf label names now: { F, r, lv, sec, a, b }, or { err, shelf } when it is out of date. A deleted
// shelf's letter is still read (BA:6b): its labels may still be up.
export function locInfo(p) {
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
export const locName = L => `${faceName(L.F.id)}, ${lvWords(L.lv)}, ${secWord(L.r)} ${L.sec}`;
