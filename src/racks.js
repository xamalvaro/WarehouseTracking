// The racks as data: each rack's length, levels and the aisle letter on each long side, and which
// rack sides face each other across a walkway. buildRacks() turns this into the tables the screens use.
// No Firebase and no page here, so it is unit-tested (tests/unit.test.js).
//
// Aisle letters are printed inside every rack label (L-B2-03 = aisle B, level 2, section 3), so a letter
// must never change while its labels are up. Rack ids (R1...) are stored on every item, so they never change either.

const LEVELS = [
  { id: "bottom", name: "Bottom", clear: 90 },
  { id: "middle", name: "Middle", clear: 60 },
  { id: "top", name: "Top", clear: 75 },
];

// GK Logistics, as built. Lengths and heights are inches; levels go from the floor up.
export const DEFAULT_RACK_SETUP = {
  racks: [
    { id: "R1", len: 1440, levels: LEVELS, sides: { e: "A" } },
    { id: "R2", len: 1200, levels: LEVELS, sides: { w: "B", e: "C" } },
    { id: "R3", len: 1200, levels: LEVELS, sides: { w: "D", e: "E" } },
    { id: "R4", len: 1200, levels: LEVELS, sides: { w: "F", e: "G" } },
    { id: "R5", len: 1200, levels: LEVELS, sides: { w: "H" } },
  ],
  // Rack sides that share a walkway, west to east. A side alone has a wall or open floor across from it.
  walkways: [["R1e", "R2w"], ["R2e", "R3w"], ["R3e"], ["R4w"], ["R4e", "R5w"]],
};

const SIDES = ["w", "e"]; // w = left (west) side of the rack on the floor plan, e = right (east) side

// Builds { racks, faces, walks, letters } from a rack setup and the floor-plan items (for names and positions).
// racks: { R1: { id, name, len, levels } }
// faces: { R1e: { id, rack, side, letter, walk } }, in rack order, west side first (a "face" is a rack side)
// walks: [{ id: "AB", name: "A · B", faces: ["R1e", "R2w"], x, y }], x and y = middle of the walkway on the plan
export function buildRacks(setup, planItems) {
  const plan = Object.fromEntries(planItems.map(o => [o.id, o]));
  const racks = {},
    faces = {};
  for (const r of setup.racks) {
    if (!plan[r.id]) throw new Error(`Rack ${r.id} is in the rack setup but not on the floor plan.`);
    racks[r.id] = { id: r.id, name: plan[r.id].name, len: r.len, levels: r.levels.map(l => ({ ...l })) };
    for (const side of SIDES) if (r.sides[side]) faces[r.id + side] = { id: r.id + side, rack: r.id, side, letter: r.sides[side] };
  }
  const letters = Object.values(faces).map(f => f.letter);
  const bad = letters.find((c, i) => !/^[A-Z]$/.test(c) || letters.indexOf(c) !== i);
  if (bad !== undefined) throw new Error(`Aisle letters must be single capital letters, each used once ("${bad}").`);

  const walks = setup.walkways.map(ids => {
    ids.forEach(f => {
      if (!faces[f]) throw new Error(`Walkway names rack side ${f}, which isn't in the rack setup.`);
      if (faces[f].walk) throw new Error(`Rack side ${f} is in two walkways.`);
    });
    const id = ids.map(f => faces[f].letter).join("");
    ids.forEach(f => (faces[f].walk = id));
    const r = ids.map(f => plan[faces[f].rack]),
      f0 = faces[ids[0]];
    const x = ids.length === 2 ? (r[0].x + r[0].w + r[1].x) / 2 : f0.side === "e" ? r[0].x + r[0].w + 22 : r[0].x - 22;
    const y = r.reduce((a, b) => a + b.y + b.h / 2, 0) / r.length;
    return { id, faces: [...ids], name: ids.map(f => faces[f].letter).join(" · "), x, y };
  });
  const lost = Object.keys(faces).find(f => !faces[f].walk);
  if (lost) throw new Error(`Rack side ${lost} isn't in any walkway.`);
  return { racks, faces, walks, letters };
}
