// GK's floor plan as it was drawn by eye before BA:5a: a sketch floor plan (walls 950 × 576 units whatever the
// building's real shape). Live sites saved before BA:5a still have plans like it, so the checks of sketch plans
// (BA:1 to BA:4c) run on it. Seed it as meta/layout, or use its items directly.
export const SKETCH_LAYOUT = {
  v: 3,
  items: [
    { id: "WALL", kind: "building", name: "Warehouse walls", x: 78, y: 52, w: 950, h: 576 },
    { id: "OFF", kind: "area", name: "Office space", x: 82, y: 455, w: 345, h: 168, fill: false, color: "#8a9499" },
    { id: "TRK", kind: "area", name: "Truck pickup", x: 718, y: 452, w: 310, h: 175, fill: false, color: "#8a9499", ly: .9 },
    { id: "t1", kind: "area", name: "JK", x: 537, y: 55, w: 179, h: 263, fill: true, color: "#3d49cc" },
    { id: "t3", kind: "area", name: "24hrOffice", x: 430, y: 55, w: 107, h: 131, fill: true, color: "#00a2e8" },
    { id: "t2a", kind: "area", name: "HumRo", x: 430, y: 186, w: 107, h: 132, fill: true, color: "#ff7f27" },
    { id: "t2b", kind: "area", name: "HumRo", x: 427, y: 451, w: 239, h: 172, fill: true, color: "#ff7f27" },
    // Rough places, to be dragged to their real size in Edit floor plan: the forklift charger in the top-right
    // corner (marked by Alvaro 2026-12-08), and the rest of the strip in front of Dock 4.
    { id: "FC", kind: "area", name: "Forklift charging", x: 966, y: 55, w: 58, h: 45, fill: false, color: "#8a9499" },
    { id: "LZ4", kind: "area", name: "Dock 4 loading", x: 966, y: 100, w: 58, h: 30, fill: false, color: "#8a9499" },
    // Floor storage in the top right (BA:3, Alvaro 2026-12-08): from JK to Forklift charging, from the back wall
    // toward Racks 4 and 5, leaving a walkway in front of them. A rough size, to be dragged to fit in Edit floor plan.
    { id: "F1", kind: "floor", name: "Floor storage", code: "A", x: 716, y: 55, w: 250, h: 55 },
    { id: "D1", kind: "dock", name: "Loading zone", x: 768, y: 447, w: 62, h: 7 },
    { id: "D2", kind: "dock", name: "Loading zone", x: 860, y: 444, w: 62, h: 7 },
    { id: "D3", kind: "dock", name: "Loading zone", x: 950, y: 445, w: 60, h: 7 },
    { id: "D4", kind: "dock", name: "Loading zone", x: 1024, y: 70, w: 6, h: 42 },
    { id: "L1", kind: "label", name: "Loading zones", x: 852, y: 466, w: 120, h: 20 },
    { id: "L2", kind: "label", name: "Loading zone", x: 1034, y: 50, w: 16, h: 84 },
    { id: "R1", kind: "rack", name: "Rack 1", x: 82, y: 57, w: 48, h: 310 },
    { id: "R2", kind: "rack", name: "Rack 2", x: 214, y: 57, w: 46, h: 260 },
    { id: "R3", kind: "rack", name: "Rack 3", x: 340, y: 58, w: 46, h: 258 },
    { id: "R4", kind: "rack", name: "Rack 4", x: 803, y: 135, w: 48, h: 182 },
    { id: "R5", kind: "rack", name: "Rack 5", x: 966, y: 132, w: 58, h: 184 },
    { id: "S1", kind: "shelf", name: "Shelf 1", x: 153, y: 437, w: 68, h: 14 },
    { id: "S2", kind: "shelf", name: "Shelf 2", x: 215, y: 334, w: 42, h: 12 },
    { id: "S3", kind: "shelf", name: "Shelf 3", x: 340, y: 334, w: 45, h: 12 },
    { id: "S5", kind: "shelf", name: "Shelf 5", x: 311, y: 432, w: 68, h: 14 },
    { id: "TS", kind: "shelf", name: "Shelf 4", x: 697, y: 453, w: 16, h: 170, ls: "e" },
    { id: "SZ1", kind: "stage", name: "Stage zone 1", x: 430, y: 318, w: 212, h: 28 },
    { id: "SZ2", kind: "stage", name: "Stage zone 2", x: 666, y: 451, w: 31, h: 172 }
  ]
};
