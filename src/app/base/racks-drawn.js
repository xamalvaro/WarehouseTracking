// The floor plan, racks and shelves as drawn now, and usePlan, which changes to another floor plan.
import { LAYOUT } from "../../floorplan.js";
import { measure, rackSizes, shelfSizes } from "../../layout.js";
import { DEFAULT_RACK_SETUP, buildRacks, shelfSetup, labelLetters } from "../../racks.js";
import * as Sync from "../../sync.js";
import { sortItems } from "./item-lists.js";

// The floor plan drawn now (ITEMS_L, BY = by id). It changes when an admin saves a new one, and while editing it.
// A measured floor plan (BA:5a) is drawn at its real sizes: racks at their length and depth (measure, src/layout.js).
export let ITEMS_L = measure(LAYOUT, { ...rackSizes(null), ...shelfSizes(shelfSetup(DEFAULT_RACK_SETUP)) }).map(o => ({
    ...o,
  })),
  BY = Object.fromEntries(ITEMS_L.map(o => [o.id, o]));
export const BEAM = 6;
// Racks, rack sides ("faces") and walkways come from the rack setup (src/racks.js), not written here.
// Shelves (BA:6, ADR 0013) are stored on like one-sided racks: SHELVES and SHELF_FACES, built the same way, from the
// shelves' setup as last heard (SHELF_SET: meta/racks over the built-in ones) and the shelves on the floor plan.
// RK(id) and FC(face) find a rack or a shelf, and a rack side or a shelf's side, so the aisle view serves both (the
// shelf view). FACES and RACKS alone are the racks: aisles, walkways, labels and counts.
// Racks added on screen (SU:3a) come from meta/racks too (RACK_SET: entries with kind "rack"); they are built with
// the plan, so RACKS, FACES and AISLE_LETTERS change when a rack is added or deleted (always the same objects).
export let SHELF_SET = {},
  RACK_SET = {},
  PRINTED = {}; // racks added on screen whose labels were printed (meta/printed), by id
export const setShelfSet = v => (SHELF_SET = v);
export const setRackSet = v => (RACK_SET = v);
export const setPrinted = v => (PRINTED = v);
// Each added rack's entry carries printed from meta/printed (kept apart: workers print labels too).
export const withPrinted = set =>
  Object.fromEntries(Object.entries(set).map(([id, r]) => [id, PRINTED[id] ? { ...r, printed: true } : r]));
export const SAVED_SET = () => ({ ...SHELF_SET, ...RACK_SET });
const built = buildRacks(DEFAULT_RACK_SETUP, ITEMS_L);
export const { racks: RACKS, faces: FACES, letters: AISLE_LETTERS } = built;
export let WALKS = built.walks,
  SHELVES = built.shelves,
  SHELF_FACES = built.shelfFaces;
export const RK = id => RACKS[id] || SHELVES[id],
  FC = f => FACES[f] || SHELF_FACES[f];
export const isShelf = f => !!SHELF_FACES[f];
// Each rack's and shelf's real size, for a measured floor plan (BA:5a): shelves at their length and depth (BA:6).
export const sizesNow = () => ({ ...rackSizes(RACKS), ...shelfSizes(shelfSetup(DEFAULT_RACK_SETUP, SHELF_SET)) });
// Draws from another floor plan: walkways are worked out again from where the racks now stand, and shelves from the
// shelves now on it. Rack lengths and levels (meta/racks) and aisle letters (the rack setup) stay as they are. In a
// measured floor plan every shape is drawn at its real size, racks and shelves at their length and depth (BA:5a).
export function usePlan(items) {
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
export const firstFace = () => Object.keys(FACES)[0];
// The letters a rack or shelf label can start with (L-B2-03, L-J2-01): the aisles', and every shelf's ever given, a
// deleted shelf's too (BA:6b). Worked out each time: a shelf added on another phone is read at once.
export const LOC_LETTERS = () => labelLetters(DEFAULT_RACK_SETUP, SAVED_SET());
export const walkOf = f => WALKS.find(w => w.id === FC(f).walk);
// A rack side by its aisle ("Aisle B"); a shelf by its name ("Shelf 1", BA:6).
export const faceName = f =>
  isShelf(f) ? RK(FC(f).rack).name : FC(f) ? `Aisle ${FC(f).letter}` : "A shelf no longer on the map";
// The rack side or shelf an item is on (its face id), or undefined when this app doesn't know it.
export const faceOfItem = it => (FC(it.rack + it.side) ? it.rack + it.side : undefined);

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireRacksDrawn() {
  Sync.setBaseRacks({ ...RACKS, ...SHELVES });
}
