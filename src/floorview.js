// Loads on the floor drawn inside their floor storage, seen from above (BA:5): on the overview plan and, larger, in the
// floor view. The map knows which floor storage a load is in, not where in it, so loads are laid out in rows in the
// order they were put there (oldest first), left to right, then the next row down.
// - To scale when the plan has one (a measured floor plan with the building's size: feet per unit) and they all fit;
//   otherwise shrunk to fit, all together (the same scale for every load, so sizes still compare).
// - A load's longer side runs along the floor storage's longer side.
// - A stacked load sits on the load put down just before it, offset, and takes no row space of its own. A stacked load
//   with nothing before it (the first) is set down like any other.
// Pure: no screen, no database. Sizes in inches; places and sizes out in plan units from the floor storage's top left.

// Inches between loads, and from the floor storage's edge: a little walking room, scaled with the loads.
export const FLOOR_GAP = 6;
// With no scale known, the largest a load is drawn: its longer side a quarter of the floor storage's shorter side.
const NO_SCALE_SHARE = 0.25;
const E = 1e-9;

const byPutDown = (a, b) => (a.t || 0) - (b.t || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// box: { w, h } the floor storage's drawn size; loads: [{ id, l, w, stacked, t }] (inches; t: when it was put there);
// fpu: feet per plan unit, or null (no scale). Returns { toScale, k (plan units per inch), spots: [{ id, x, y, w, h,
// stacked, on (the id it sits on, or null) }] } in put-down order.
export function floorLayout(box, loads, fpu) {
  const order = loads.slice().sort(byPutDown),
    across = box.w >= box.h,
    dims = order.map(o => {
      const a = Math.max(o.l, o.w),
        b = Math.min(o.l, o.w);
      return across ? [a, b] : [b, a];
    }),
    real = fpu > 0 ? 1 / (12 * fpu) : null;
  if (!order.length || !(box.w > 0) || !(box.h > 0)) return { toScale: !!real, k: real || 0, spots: [] };
  // The spots at s plan units per inch, or null when they don't all fit.
  const place = s => {
    const m = FLOOR_GAP * s,
      spots = [];
    let x = m,
      y = m,
      rowH = 0;
    for (let i = 0; i < order.length; i++) {
      const w = dims[i][0] * s,
        h = dims[i][1] * s;
      if (w > box.w - 2 * m + E || h > box.h - 2 * m + E) return null;
      if (order[i].stacked && i > 0) {
        // On the one before: offset down and right by a fifth of that one's shorter side, kept inside the floor storage.
        const b = spots[i - 1],
          off = Math.min(b.w, b.h) * 0.2;
        spots.push({
          id: order[i].id,
          x: Math.max(m, Math.min(b.x + off, box.w - m - w)),
          y: Math.max(m, Math.min(b.y + off, box.h - m - h)),
          w,
          h,
          stacked: true,
          on: order[i - 1].id,
        });
        continue;
      }
      if (x > m + E && x + w > box.w - m + E) {
        y += rowH + m;
        x = m;
        rowH = 0;
      }
      spots.push({ id: order[i].id, x, y, w, h, stacked: !!order[i].stacked, on: null });
      x += w + m;
      rowH = Math.max(rowH, h);
    }
    return y + rowH > box.h - m + E ? null : spots;
  };
  if (real) {
    const spots = place(real);
    if (spots) return { toScale: true, k: real, spots };
  }
  const longest = Math.max(...dims.map(d => Math.max(d[0], d[1]))),
    hi = real || (Math.min(box.w, box.h) * NO_SCALE_SHARE) / longest;
  let lo = 0,
    top = hi,
    spots = place(hi);
  if (!spots) {
    // The largest scale below hi at which they all fit (lo always fits: at 0 everything does).
    for (let n = 0; n < 40; n++) {
      const mid = (lo + top) / 2;
      if (place(mid)) lo = mid;
      else top = mid;
    }
    spots = place(lo);
  } else lo = hi;
  return { toScale: false, k: lo, spots };
}

// Each load's place in its floor storage on the plan (absolute plan units), by floor storage letter:
// { A: { toScale, spots } }. plan: the floor plan's items; loads: [{ id, floor, l, w, stacked, t }].
export function floorLayouts(plan, loads, fpu) {
  const out = {};
  for (const f of plan.filter(i => i.kind === "floor")) {
    const L = floorLayout(
      f,
      loads.filter(l => l.floor === f.code),
      fpu,
    );
    out[f.code] = { ...L, spots: L.spots.map(s => ({ ...s, x: f.x + s.x, y: f.y + s.y })) };
  }
  return out;
}
