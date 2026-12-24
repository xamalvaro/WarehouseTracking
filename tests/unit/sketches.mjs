// Made-up plans, racks and items worked out by hand, used by more than one of the quick tests.
import { normalize } from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";

// GK's plan as drawn by eye before BA:5a (a sketch floor plan): the walkway checks below move racks by plan units on it.
const planItems = () => normalize(SKETCH_LAYOUT).items;

// A small plan, sketched by hand before writing the code:
//   Warehouse walls x 0..100, y 0..50, real size 200 ft × 100 ft = 20,000 sq ft.
//   One plan unit across is 2 ft and one unit down is 2 ft, so 1 square unit = 4 sq ft.
//   Acme   (tenant) x 0..40,  y 0..50  = 2,000 sq units, but Beta is drawn on top of its corner:
//   Beta   (tenant) x 0..20,  y 0..25  =   500 sq units → 2,000 sq ft. Acme keeps 1,500 → 6,000 sq ft.
//   Beta   (tenant) x 60..70, y 0..10  =   100 sq units →   400 sq ft (same name: Beta adds up to 2,400).
//   Office (zone)   x 60..100, y 30..50 =  800 sq units, but Charging is drawn on top of its corner.
//   Charging (zone) x 90..110, y 40..60: only x 90..100, y 40..50 is inside the walls = 100 → 400 sq ft.
//                   Office keeps 700 → 2,800 sq ft.
//   Tenant space 6,000 + 2,400 = 8,400. Not usable 2,800 + 400 = 3,200.
const sketch = (size = { lengthFt: 200, widthFt: 100 }) => [
  { id: "W", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 100, h: 50, ...size },
  { id: "a1", kind: "area", name: "Acme", x: 0, y: 0, w: 40, h: 50, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "b1", kind: "area", name: "Beta", x: 0, y: 0, w: 20, h: 25, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "b2", kind: "area", name: "Beta ", x: 60, y: 0, w: 10, h: 10, fill: true, color: "#112233", lx: .5, ly: .5 },
  { id: "o", kind: "area", name: "Office", x: 60, y: 30, w: 40, h: 20, fill: false, color: "#8a9499", lx: .5, ly: .5 },
  { id: "c", kind: "area", name: "Charging", x: 90, y: 40, w: 20, h: 20, fill: false, color: "#8a9499", lx: .5, ly: .5 },
  { id: "S1", kind: "shelf", name: "Shelf 1", x: 50, y: 20, w: 10, h: 5 }
];
const rounded = rows => rows.map(r => [r.name, Math.round(r.sqft)]);

// Racks sketched by hand before writing the code (lengths and depths in inches; 144 sq in = 1 sq ft):
//   X: 120 long (10 ft), depth 24 (2 ft), two sides, levels Bottom and Top.
//      Floor: 10 × 2 × 2 sides = 40 sq ft. Shelf area: 40 × 2 levels = 80 sq ft.
//      Bottom: west side 60 in used, east side 150 in (runs past the end: counts as the whole 120) → (60 + 120) × 24 / 144 = 30.
//      Top: nothing. X: total 80, used 30, free 50.
//   Y: 144 long (12 ft), depth 36 (3 ft), one side, one level "Top". Floor 36 sq ft = shelf area 36.
//      Top: 72 in used → 72 × 36 / 144 = 18. Y: total 36, used 18, free 18.
//   Z: 120 long, no depth yet, one side, level "Top" with 10 in used: listed as missing, left out of every total.
//   Totals: 80 + 36 = 116, used 48, free 68. Racks' floor 40 + 36 = 76.
//   By level name across racks: Bottom 40 total, 30 used. Top 40 + 36 = 76 total, 0 + 18 = 18 used.
//   Floor space with BA:1's sketch plan (building 20,000; tenant 8,400; not usable 3,200; Shelf 1 x 50..60, y 20..25 =
//   50 square units × 4 = 200 sq ft): 20,000 − 8,400 − 3,200 − 200 − 76 = 8,124.
const sketchRacks = (zDepth) => [
  { id: "X", name: "Rack X", len: 120, depth: 24, levels: [
    { id: "b", name: "Bottom", used: [60, 150] },
    { id: "t", name: "Top", used: [0, 0] }] },
  { id: "Y", name: "Rack Y", len: 144, depth: 36, levels: [{ id: "t", name: "Top", used: [72] }] },
  { id: "Z", name: "Rack Z", len: 120, depth: zDepth, levels: [{ id: "t", name: "Top", used: [10] }] }
];
const sqftRow = r => [r.name, Math.round(r.total), Math.round(r.used), Math.round(r.free)];

// Two items, made up for the test. Expected Items sheet, written before the code:
//   Customer | Job | PO | Item # | Label | Type | Size | Length (in) | Width (in) | Height (in) | Aisle | Level |
//   Section | Where | Needs attention | Notes | Last moved by | Last moved | Added
//   Test Builders | Ridgeview Elementary | 00123 | 7 | I-7KQ2 | Pallet | Medium | 48 | 40 | 36 | B | Top | 3 |
//     Aisle B · Rack 2, Top level | Yes | wet on one side | Sam | (date and time) | (date)
//   (no customer) | 2026-10-20 | (no PO) | | I-ABCD | Box | | 12 | 12 | 12 | | | | Needs a spot | | | | |
const ITEM_ROWS = () => [
  { customer: "Test Builders", job: "Ridgeview Elementary", po: "00123", itemNo: "7", label: "I-7KQ2", type: "Pallet", size: "Medium",
    l: 48, w: 40, h: 36, weight: 350, aisle: "B", level: "Top", section: 3, where: "Aisle B · Rack 2, Top level", attention: "Yes", damaged: "Corner crushed",
    notes: "wet on one side", by: "Sam", movedAt: new Date(2026, 11, 8, 14, 5).getTime(), addedAt: new Date(2026, 11, 1, 9, 0).getTime() },
  { customer: "", job: "2026-10-20", po: undefined, itemNo: "", label: "I-ABCD", type: "Box", size: "", l: 12, w: 12, h: 12, weight: null,
    aisle: "", level: "", section: null, where: "Needs a spot", attention: "", notes: "", by: "", movedAt: null, addedAt: null }
];

export { planItems, sketch, rounded, sketchRacks, sqftRow, ITEM_ROWS };
