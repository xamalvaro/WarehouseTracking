// The 3D view's scene as plain data (2026-12-16): every box to draw, from the floor plan, the racks and shelves and the
// items on them, the loads on the floor and the pinned loads. No three.js and no page here: src/floor3d.js draws it,
// and only once someone opens the 3D view. Boxes of one kind are drawn together (one batch per kind), so this hands
// back a list per kind.
// Units: plan units across (x, to the right) and down the plan (z, toward the front); heights (y) in plan units too,
// from inches by the plan's scale (a measured plan's feet per unit; a sketch plan's racks' own length on the plan).
// A box: { x, z, w, d, y, h, c?, id? }: x, z its middle on the floor plan, w across, d down the plan, y its bottom, h tall.
// spots: what can be tapped besides a load (never drawn): a rack side ("face:R2w"), a shelf ("face:S1f"), a floor
// storage ("fv:A").
import { shelfRun, ownBays, levelsIn, baySpans, sectionSpan, bayAt } from "./racks.js";
import { pinBox } from "./pin.js";

export const SECTION = 96; // a rack's uprights stand every 8 ft until its bay length is set (RACK_SECTION, bayOf)
const POST = 0.012, // an upright's thickness and a beam's, as a share of the rack's length scale (kept visible)
  WALL_FT = 4; // the walls are drawn this tall: low enough to see over

// Plan units per inch of height: a measured plan's real scale; otherwise the racks' own (their length on the plan
// over their length in inches), the middle one, so heights match lengths; failing both, a rack-like guess.
export function heightScale(fpu, racks) {
  if (fpu > 0) return 1 / (12 * fpu);
  const k = racks
    .filter(r => r.b && r.len > 0)
    .map(r => Math.max(r.b.w, r.b.h) / r.len)
    .sort((a, b) => a - b);
  return k.length ? k[Math.floor(k.length / 2)] : 0.4;
}

// in: {
//   plan: the floor plan's items (ITEMS_L),
//   racks: [{ id, name, b (its box on the plan), len, levels: [{ id, clear }], sides: ["w", "e"] (those with an aisle) }],
//   shelves: [{ id, name, b, len, reach, levels }],
//   items: [{ id, rack, side, level, at, l, w, h, type }] (on a rack or shelf),
//   floor: [{ id, x, y, w, h, on, hgt, type }] (loads in floor storage, plan units, from floorLayouts; hgt in inches),
//   pinned: [{ id, pin: { x, y }, l, w, h, type }],
//   fpu: feet per plan unit, or null,
//   tone: { pallet: "#…", … } a colour per item type,
// }
export function sceneOf({ plan, racks, shelves, items, floor, pinned, fpu, tone }) {
  const k = heightScale(fpu, racks),
    colour = t => tone[t] || tone.pallet,
    walls = plan.find(o => o.kind === "building") || boundsOf(plan),
    out = {
      k,
      walls,
      posts: [],
      beams: [],
      boards: [],
      loads: [],
      spots: [],
      labels: [],
      docks: [],
      wallBoxes: [],
      shades: [],
    };
  const byRack = {};
  for (const i of items) (byRack[i.rack] = byRack[i.rack] || []).push(i);
  // Inches along the rack or shelf: the app's own (run: turned when only that way it fits the depth), else the shorter side.
  const along = i => i.run ?? Math.min(i.l, i.w);
  // Each level's bottom and clear height in plan units: [{ id, y, h }], and the whole height.
  const levelsOf = levels => {
    let y = 0;
    const out = levels.map(l => {
      const o = { id: l.id, y, h: l.clear * k };
      y += o.h;
      return o;
    });
    return { lv: out, H: y };
  };

  for (const r of racks) {
    // A bay with its own levels (4A) has its own beams; the posts stand as tall as the tallest bay.
    const { b } = r,
      own = ownBays(r),
      bayLv = Object.fromEntries(own.map(n => [n, levelsOf(levelsIn(r, n))])),
      { lv, H: H0 } = levelsOf(r.levels),
      H = Math.max(H0, ...Object.values(bayLv).map(o => o.H)),
      ky = b.h / r.len,
      t = Math.max(0.8, SECTION * ky * POST * 2),
      two = r.sides.length === 2,
      // Each aisle side's strip across the rack: both halves on a two-sided rack, the whole depth on a one-sided one.
      strip = sd => (two ? (sd === "w" ? [b.x, b.x + b.w / 2] : [b.x + b.w / 2, b.x + b.w]) : [b.x, b.x + b.w]),
      xs = two ? [b.x + t / 2, b.x + b.w / 2, b.x + b.w - t / 2] : [b.x + t / 2, b.x + b.w - t / 2],
      ys = [];
    for (let d = 0; d < r.len; d += r.bay || SECTION) ys.push(b.y + d * ky); // its bays' uprights (4A)
    ys.push(b.y + b.h);
    for (const z of ys) for (const x of xs) out.posts.push({ x, z, w: t, d: t, y: 0, h: H + t });
    // A beam under every level but the bottom one, and the top, along each long edge (and the middle).
    const stretches = [
      ...baySpans(r, n => !own.includes(n)).map(sp => ({ sp, L: { lv, H: H0 } })),
      ...own.map(n => ({ sp: sectionSpan(r, n), L: bayLv[n] })),
    ];
    for (const { sp, L } of stretches)
      for (const l of L.lv.slice(1).concat([{ y: L.H }]))
        for (const x of xs)
          out.beams.push({
            x,
            z: b.y + ((sp.a + sp.b) / 2) * ky,
            w: t * 0.8,
            d: (sp.b - sp.a) * ky,
            y: l.y - t,
            h: t * 1.2,
          });
    for (const i of byRack[r.id] || []) {
      if (!r.sides.includes(i.side) || i.at + along(i) > r.len) continue;
      const bn = bayAt(r, i.at, along(i)),
        l = (bayLv[bn] ? bayLv[bn].lv : lv).find(o => o.id === i.level);
      if (!l) continue;
      const [x0, x1] = strip(i.side),
        a = i.at * ky,
        n = along(i) * ky,
        h = Math.min(i.h * k, l.h * 0.9);
      out.loads.push({
        id: i.id,
        x: (x0 + x1) / 2,
        z: b.y + a + n / 2,
        w: (x1 - x0) * 0.84,
        d: Math.max(0.5, n - t),
        y: l.y + (l.y ? 0.2 * t : 0.5),
        h,
        c: colour(i.type),
      });
    }
    // Each side with an aisle can be tapped (its whole strip, floor to top): it opens like the map's rack side.
    for (const sd of r.sides) {
      const [x0, x1] = strip(sd);
      out.spots.push({
        id: "face:" + r.id + sd,
        x: (x0 + x1) / 2,
        z: b.y + b.h / 2,
        w: x1 - x0,
        d: b.h,
        y: 0,
        h: H + t,
      });
    }
    out.labels.push({ text: r.name, x: b.x + b.w / 2, z: b.y + b.h, y: H + 6 });
    out.shades.push({ x: b.x, z: b.y, w: b.w, d: b.h, H });
  }

  for (const s of shelves) {
    const { b } = s,
      { lv, H } = levelsOf(s.levels),
      t = Math.max(0.6, Math.min(b.w, b.h) * 0.08);
    for (const [x, z] of [
      [b.x + t / 2, b.y + t / 2],
      [b.x + b.w - t / 2, b.y + t / 2],
      [b.x + t / 2, b.y + b.h - t / 2],
      [b.x + b.w - t / 2, b.y + b.h - t / 2],
    ])
      out.posts.push({ x, z, w: t, d: t, y: 0, h: H });
    for (const l of lv.concat([{ y: H }]))
      out.boards.push({ x: b.x + b.w / 2, z: b.y + b.h / 2, w: b.w, d: b.h, y: l.y, h: t * 0.6 });
    for (const i of byRack[s.id] || []) {
      if (i.at + along(i) > s.len) continue;
      const bn = bayAt(r, i.at, along(i)),
        l = (bayLv[bn] ? bayLv[bn].lv : lv).find(o => o.id === i.level);
      if (!l) continue;
      const f = shelfRun(b, s.reach, s.len, i.at, i.at + along(i)),
        h = Math.min(i.h * k, l.h * 0.88);
      out.loads.push({
        id: i.id,
        x: f.x + f.w / 2,
        z: f.y + f.h / 2,
        w: Math.max(0.5, f.w * 0.9),
        d: Math.max(0.5, f.h * 0.9),
        y: l.y + t * 0.6,
        h,
        c: colour(i.type),
      });
    }
    out.spots.push({ id: "face:" + s.id + s.reach, x: b.x + b.w / 2, z: b.y + b.h / 2, w: b.w, d: b.h, y: 0, h: H });
    out.labels.push({ text: s.name, x: b.x + b.w / 2, z: b.y + b.h, y: H + 4, small: true });
    out.shades.push({ x: b.x, z: b.y, w: b.w, d: b.h, H });
  }

  // Floor storage can be tapped (a thin slab on the floor): it opens its floor view.
  for (const f of plan.filter(o => o.kind === "floor" && o.code))
    out.spots.push({ id: "fv:" + f.code, x: f.x + f.w / 2, z: f.y + f.h / 2, w: f.w, d: f.h, y: 0, h: 2 });
  // Loads in floor storage: a stacked one on the one it sits on.
  const fl = Object.fromEntries(floor.map(o => [o.id, o])),
    base = (o, n = 0) => (o.on && fl[o.on] && n < floor.length ? base(fl[o.on], n + 1) + fl[o.on].hgt * k : 0);
  for (const o of floor)
    out.loads.push({
      id: o.id,
      x: o.x + o.w / 2,
      z: o.y + o.h / 2,
      w: o.w * 0.94,
      d: o.h * 0.94,
      y: base(o),
      h: Math.max(1, o.hgt * k),
      c: colour(o.type),
    });
  // Pinned loads On the floor – other: at their real size where the plan has a scale, a small block where it hasn't.
  for (const o of pinned) {
    const p = pinBox(o, o.pin, fpu) || { x: o.pin.x - 6, y: o.pin.y - 6, w: 12, h: 12 };
    out.loads.push({
      id: o.id,
      x: p.x + p.w / 2,
      z: p.y + p.h / 2,
      w: p.w,
      d: p.h,
      y: 0,
      h: Math.max(1, (o.h || 40) * k),
      c: colour(o.type),
    });
  }

  for (const d of plan.filter(o => o.kind === "dock"))
    out.docks.push({ x: d.x + d.w / 2, z: d.y + d.h / 2, w: Math.max(d.w, 3), d: Math.max(d.h, 3), y: 0, h: 3 });
  // The walls: low, so the racks inside show over them.
  const wh = Math.max(6, WALL_FT * 12 * k),
    T = Math.max(2, walls.w / 300);
  out.wallBoxes.push(
    { x: walls.x + walls.w / 2, z: walls.y, w: walls.w + T, d: T, y: 0, h: wh },
    { x: walls.x + walls.w / 2, z: walls.y + walls.h, w: walls.w + T, d: T, y: 0, h: wh * 0.5 },
    { x: walls.x, z: walls.y + walls.h / 2, w: T, d: walls.h, y: 0, h: wh },
    { x: walls.x + walls.w, z: walls.y + walls.h / 2, w: T, d: walls.h, y: 0, h: wh },
  );
  out.height = Math.max(wh, ...racks.map(r => levelsOf(r.levels).H), ...shelves.map(s => levelsOf(s.levels).H));
  return out;
}

// Around every shape, for a plan with no walls yet.
function boundsOf(plan) {
  if (!plan.length) return { x: 0, y: 0, w: 600, h: 400 };
  const x = Math.min(...plan.map(o => o.x)),
    y = Math.min(...plan.map(o => o.y));
  return { x, y, w: Math.max(...plan.map(o => o.x + o.w)) - x, h: Math.max(...plan.map(o => o.y + o.h)) - y };
}
