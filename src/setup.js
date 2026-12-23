// Set up your warehouse (SU:3b): the floor plan a new copy's first admin starts from, made from what the setup screen
// asked. Pure (no Firebase, no page), so it is unit-tested; src/app/setup/setup-screen.js shows the screen and saves what this returns.
//
// The walls are the starting plan's (EMPTY_LAYOUT), with the building's real size when it was typed. Then either
// nothing more (an empty plan) or the sample warehouse: Rack 1 to 4, Dock 1 and 2, Floor A and an Office zone, placed
// as fractions of the walls so it fits any building, nothing of GK's. A measured floor plan is turned measured the
// editor's way (turnMeasured): every shape gets its drawn size in feet, marked check this; each rack's length is its
// drawn length. The racks get their setup (aisle letters A to F) from giveRackLetters in src/app/data/from-server.js on save, from
// `racks` here, as Add › Rack's choices do.
import { MAX_FT, turnMeasured, measure, feetPerUnit, newId, clone } from "./layout.js";
import { RACK_LEN_MIN, RACK_LEN_MAX } from "./racks.js";

// The sample's levels a rack (each 60 in, check this until saved in Edit rack, as Add › Rack's).
export const SAMPLE_LEVELS = 3;
// The walls' scale when the building's size isn't known: GK's, as Add › Rack uses (950 units for 195 ft).
const PER_FT = 950 / 195;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 100) / 100;

// The two sizes as typed on the setup screen: { lengthFt, widthFt } (numbers, or both null when both are empty), or
// { problem } in words. measured: a measured floor plan needs both.
export function setupSizes(lenText, widText, measured) {
  const t = [lenText, widText].map(v => String(v ?? "").trim()),
    empty = t.map(v => v === "");
  if (empty[0] && empty[1])
    return measured
      ? { problem: "Type the building's real length and width, or choose Not yet." }
      : { lengthFt: null, widthFt: null };
  if (empty[0] || empty[1])
    return { problem: measured ? "Type both the real length and width, or choose Not yet." : "Type both the real length and width, or leave both empty." };
  const n = t.map(Number);
  if (!n.every(v => Number.isFinite(v) && v >= 1 && v <= MAX_FT))
    return { problem: `The real length and width must each be between 1 and ${MAX_FT.toLocaleString("en-US")} feet.` };
  return { lengthFt: r2(n[0]), widthFt: r2(n[1]) };
}

// The sample warehouse inside walls W: [kind, x, y, w, h, extra] with x, y, w, h fractions of the walls. A rack's
// width comes from its sides (50 in a side), so only its place, length and sides are here. Rack 1 stands against the
// left wall (its aisle on the right), Racks 2 and 3 have an aisle on both sides, Rack 4 stands against the right wall
// below Floor A (its aisle on the left): aisles A to F, left to right. Docks on the front wall, the Office zone in
// the front-left corner.
const SAMPLE = [
  { kind: "rack", x: 0.01, y: 0.03, len: 0.6, sides: "e" },
  { kind: "rack", x: 0.17, y: 0.03, len: 0.6, sides: "both" },
  { kind: "rack", x: 0.33, y: 0.03, len: 0.6, sides: "both" },
  { kind: "rack", right: 0.99, y: 0.32, len: 0.4, sides: "w" },
  { kind: "floor", x: 0.72, y: 0.02, w: 0.26, h: 0.24, name: "Floor storage", code: "A" },
  { kind: "area", x: 0.01, y: 0.78, w: 0.25, h: 0.21, name: "Office", fill: false, color: "#8a9499", lx: 0.5, ly: 0.5 },
  { kind: "dock", x: 0.55, w: 55 },
  { kind: "dock", x: 0.75, w: 55 },
];

// The plan setup saves: { items, racks } where racks holds what each new rack is, by id ({ sides, len, levels }), for
// giveRackLetters. walls: the starting plan's walls; sizes: setupSizes(...) without a problem; taken: ids a deleted
// rack or shelf still holds (a new rack never takes one).
export function setupPlan(walls, { lengthFt = null, widthFt = null, sample = false, measured = false } = {}, taken = []) {
  const W = clone(walls);
  delete W.measured;
  delete W.lengthFt;
  delete W.widthFt;
  if (lengthFt && widthFt) Object.assign(W, { lengthFt, widthFt });
  let items = [W];
  const kinds = {};
  if (sample) {
    const perFt = lengthFt ? W.w / lengthFt : PER_FT,
      X = f => r2(W.x + f * W.w),
      Y = f => r2(W.y + f * W.h);
    for (const s of SAMPLE) {
      const count = (kinds[s.kind] = (kinds[s.kind] || 0) + 1);
      if (s.kind === "rack") {
        const w = r2(((s.sides === "both" ? 100 : 50) / 12) * perFt),
          id = newId("rack", { items }, taken);
        items.push({ id, kind: "rack", name: `Rack ${count}`, x: s.right ? r2(X(s.right) - w) : X(s.x), y: Y(s.y), w, h: r2(s.len * W.h), sides: s.sides });
      } else if (s.kind === "dock")
        items.push({ id: `D${count}`, kind: "dock", name: "Loading zone", x: X(s.x), y: r2(W.y + W.h - 7), w: s.w, h: 7 });
      else {
        const { kind, x, y, w, h, ...extra } = s;
        items.push({ id: `${kind === "floor" ? "F" : "A"}${count}`, kind, x: X(x), y: Y(y), w: r2(w * W.w), h: r2(h * W.h), ...extra });
      }
    }
  }
  if (measured) {
    // The editor's way (Measured floor plan on the walls' panel): needs the building's real size.
    const on = turnMeasured(items, {});
    if (!on) throw new Error("A measured floor plan needs the building's real length and width.");
    items = on;
  }
  // Each rack's length from its drawn length (on a sketch with no size, at GK's scale), as Add › Rack draws one.
  const fpu = feetPerUnit(items) || (lengthFt ? lengthFt / W.w : 1 / PER_FT),
    racks = {};
  items = items.map(i => {
    if (i.kind !== "rack") return i;
    const { sides, ...it } = i;
    racks[i.id] = { sides, len: clamp(Math.round(i.h * fpu * 12), RACK_LEN_MIN, RACK_LEN_MAX), levels: SAMPLE_LEVELS };
    return it;
  });
  if (measured)
    items = measure(
      items,
      Object.fromEntries(Object.entries(racks).map(([id, r]) => [id, { len: r.len, depth: null, sides: r.sides === "both" ? 2 : 1 }])),
    );
  return { items, racks };
}
