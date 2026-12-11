// The pin of a load On the floor – other (FP:2, ADR 0014): where on the floor plan it stands, { x, y } in floor plan
// units (the units every shape is stored in). Optional: the floor note stays required.
// Pure: no screen, no database. plan: the floor plan's items (meta/layout's items).

const inside = (o, p) => p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h;
const NOT_A_PLACE = new Set(["building", "label"]);

// Where a pin can't go, and why: on a rack or shelf, outside the walls, on a tenant area or a Not usable zone (any
// zone: Office space, Truck pickup, Forklift charging…), or in floor storage (offered instead: { floor: "A" }).
// Allowed: walkways, stage zones, open floor, in front of docks. Returns null when the spot is fine, or
// { why, on, floor? } (on: the shape's name, for "Its pin is on Rack 3").
export function pinRefusal(plan, p) {
  const W = plan.find(o => o.kind === "building");
  if (!W || !inside(W, p)) return { why: "That's outside the walls.", on: "outside the walls" };
  // The shape drawn on top wins: racks and shelves over floor storage over areas.
  const hit = k => plan.find(o => o.kind === k && inside(o, p));
  const r = hit("rack") || hit("shelf");
  if (r) return { why: `That's on ${r.name}: a load on a ${r.kind} goes on it, not on the floor.`, on: r.name };
  const f = hit("floor");
  if (f) return { why: `That's Floor ${f.code}.`, on: `Floor ${f.code}`, floor: f.code };
  const a = hit("area");
  if (a)
    return a.fill
      ? { why: `That's ${a.name}'s leased area.`, on: a.name }
      : { why: `That's ${a.name}, a Not usable zone.`, on: a.name };
  return null;
}

// A pinned load's line under Needs attention, once a floor plan edit has left its pin where pins aren't allowed:
// "Its pin is on Rack 3: move the pin". "" when the pin is fine (or there is none).
export function pinProblem(plan, pin) {
  if (!pin || !plan.length) return "";
  const r = pinRefusal(plan, pin);
  return r ? `Its pin is on ${r.on}: move the pin` : "";
}

// The load drawn from above at its real size around its pin, in plan units, its longer side across: null when the
// plan has no scale (a sketch floor plan: only the marker is drawn). load: { l, w } inches; fpu: feet per plan unit.
export function pinBox(load, pin, fpu) {
  if (!(fpu > 0) || !pin) return null;
  const a = Math.max(load.l, load.w) / 12 / fpu,
    b = Math.min(load.l, load.w) / 12 / fpu;
  return { x: pin.x - a / 2, y: pin.y - b / 2, w: a, h: b };
}

// Pins following the plan when a whole-plan tool moves every shape (Measured floor plan, the walls' real size, Use GK's
// measured sizes; Alvaro, 2026-12-11): each pin keeps its place beside the shape it was nearest to. The nearest point
// of that shape keeps its share along the shape's sides, and the pin's offset from it grows or shrinks with the walls.
// A shape counts only if it is in both plans (by id). before, after: the plan's items; pins: { id: { x, y } }.
// Returns { id: { x, y } } for the pins that move (rounded to 2 decimals), and only those.
export function followPins(before, after, pins) {
  const now = new Map(after.map(o => [o.id, o])),
    Wb = before.find(o => o.kind === "building"),
    Wa = after.find(o => o.kind === "building"),
    kx = Wb && Wa && Wb.w > 0 ? Wa.w / Wb.w : 1,
    ky = Wb && Wa && Wb.h > 0 ? Wa.h / Wb.h : 1,
    shapes = before.filter(o => !NOT_A_PLACE.has(o.kind) && now.has(o.id) && o.w > 0 && o.h > 0),
    r2 = v => Math.round(v * 100) / 100,
    out = {};
  for (const [id, p] of Object.entries(pins)) {
    if (!p) continue;
    let best = null,
      bd = Infinity;
    for (const o of shapes) {
      const cx = Math.max(o.x, Math.min(p.x, o.x + o.w)),
        cy = Math.max(o.y, Math.min(p.y, o.y + o.h)),
        d = Math.hypot(p.x - cx, p.y - cy);
      if (d < bd) [bd, best] = [d, { o, cx, cy }];
    }
    let q;
    if (best) {
      const { o, cx, cy } = best,
        n = now.get(o.id);
      q = {
        x: n.x + ((cx - o.x) / o.w) * n.w + (p.x - cx) * kx,
        y: n.y + ((cy - o.y) / o.h) * n.h + (p.y - cy) * ky,
      };
    } else if (Wb && Wa) q = { x: Wa.x + (p.x - Wb.x) * kx, y: Wa.y + (p.y - Wb.y) * ky };
    else continue;
    q = { x: r2(q.x), y: r2(q.y) };
    if (q.x !== p.x || q.y !== p.y) out[id] = q;
  }
  return out;
}
