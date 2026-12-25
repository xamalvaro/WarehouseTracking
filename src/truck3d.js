// The truck in 3D (TP:2): a truck plan as a model to turn and zoom, with the item picked in the theme's colour.
// Loaded only when a truck is first shown in 3D (import()), so three.js is never part of the map's own download, and
// left out of what the service worker saves ahead (vite.config.js). Kept fast the way the 3D view is (ADR 0019): drawn
// only when something changes, boxes in batches, at most 1.5 screen pixels per CSS pixel and half that while it moves,
// everything freed on close. Where each item goes is worked out by packTruck (src/packer.js); this file only draws it.
// Inches throughout: x from the front wall to the doors, y up, z from the right wall to the left wall (left and right
// facing the front wall, so packTruck's y runs the other way: across()), the middle of the truck's floor at 0, 0, 0.
import {
  WebGLRenderer,
  Scene,
  Group,
  Plane,
  PerspectiveCamera,
  BoxGeometry,
  CylinderGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Mesh,
  LineSegments,
  LineBasicMaterial,
  MeshLambertMaterial,
  HemisphereLight,
  DirectionalLight,
  Object3D,
  Raycaster,
  Vector2,
  Vector3,
  Color,
  BackSide,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AXLES } from "./axles.js";
import { kindOf } from "./ourtrucks.js";
import { WELL_L, sideDoorOf, wellsOf } from "./packer.js";
import { wordsFor } from "./app/truck/van-words.js";

const MAX_RATIO = 1.5;
const DOWN = new Vector3(0, 1, 0);
// The truck's own colours, by day and by night (the approved pictures).
const DAY = {
  boards: "#c9a777",
  gaps: "#a98a5e",
  frame: "#3a4358",
  body: "#aab4c6",
  glass: "#27324a",
  line: "#5f6b86",
  tyre: "#2b3142",
  wall: 0.45,
};
const NIGHT = {
  boards: "#6d5a42",
  gaps: "#4d3f2e",
  frame: "#2f3a55",
  body: "#4a587a",
  glass: "#1a2338",
  line: "#8794b3",
  tyre: "#39445f",
  wall: 0.5,
};
const HUB = "#8794b3",
  SKID = "#5d4426",
  EDGE = "#2a1f10";

// A box's 12 edges, as pairs of its corners (each corner's x, y, z: 0 or 1).
const EDGES = [0, 1, 2].flatMap(a =>
  [0, 1].flatMap(p =>
    [0, 1].flatMap(q =>
      [0, 1].map(e => {
        const v = [0, 0, 0];
        v[a] = e;
        v[(a + 1) % 3] = p;
        v[(a + 2) % 3] = q;
        return v;
      }),
    ),
  ),
);

// host: the element to draw in (position: relative). plan: { truck, loads }: loads are packTruck's `placed`, each with
// its colour c, pallet: true for one that stands on a pallet, and later: true for one not loaded yet (TP:5), drawn as
// an outline only. plan.fixed: a tap picks nothing. plan.moving: the picked item can be dragged along the floor (TP:7).
// opts: { colors: { bg, accent, bad }, still (reduced motion), onPick(id), onLost(), drag: { start() → the ids that move,
// or null; move(dx, dy) → { dx, dy, dz, bad }, how far to draw them from their place; end(drop) } }, in packTruck's x and y.
export function openTruck(host, plan, opts) {
  const ratio = Math.min(devicePixelRatio || 1, MAX_RATIO),
    gl = new WebGLRenderer({ antialias: true, powerPreference: "low-power" }),
    S = new Scene(),
    cam = new PerspectiveCamera(32, 1, 5, 30000),
    ctl = new OrbitControls(cam, gl.domElement),
    cube = new BoxGeometry(1, 1, 1),
    drum = new CylinderGeometry(1, 1, 1, 28).rotateX(Math.PI / 2),
    o3 = new Object3D(),
    owned = new Set(); // what update() rebuilds and close() frees
  gl.setPixelRatio(ratio);
  gl.domElement.className = "tk3dcanvas";
  host.append(gl.domElement);
  S.add(new HemisphereLight("#eef2ff", "#3a4256", 2.1));
  const sun = new DirectionalLight("#fff6e8", 1.8);
  sun.position.set(0.6, 1, 0.75);
  S.add(sun);
  // The item picked: a glowing box in the theme's colour, a hair bigger than the item it covers.
  const glow = new Mesh(cube, new MeshLambertMaterial({ emissiveIntensity: 0.55 }));
  glow.visible = false;
  S.add(glow);
  let { truck: K, loads } = plan,
    C = opts.colors,
    loadMesh = null,
    solid = [], // the items drawn whole, in loadMesh's order
    fixed = !!plan.fixed,
    moving = !!plan.moving,
    drag = null, // the item being dragged: { from: where it was taken hold of, x, y: on screen, ids: once it moves, bad }
    sel = null,
    looking = null, // which view it was last fitted to: "home" or "down"
    touched = false, // turned or zoomed by hand since then
    held = false,
    queued = false,
    closed = false;

  // The two ends' names, kept upright and readable whichever way the truck is turned.
  const tags = [0, 1].map(() => {
    const e = document.createElement("span");
    e.className = "tk3dtag";
    host.append(e);
    return e;
  });
  // Each sits over the top of its end. Seen from above that is where the items are, so there it moves off the truck: past
  // its end when the truck runs up the screen, above its end when it runs across.
  function placeTags() {
    const w = host.clientWidth,
      h = host.clientHeight,
      above = Math.min(
        1,
        Math.max(0, (cam.position.y - ctl.target.y) / cam.position.distanceTo(ctl.target) - 0.85) / 0.13,
      ),
      spot = (x, y, z) => {
        const p = new Vector3(x, y, z).project(cam);
        return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, seen: Math.abs(p.z) <= 1 };
      },
      ends = [-K.l / 2, K.l / 2].map(x => ({
        mid: spot(x, K.h + 12, 0),
        corners: [spot(x, K.h, -K.w / 2), spot(x, K.h, K.w / 2)],
      })),
      dy = ends[1].mid.y - ends[0].mid.y,
      upright = Math.abs(dy) > Math.abs(ends[1].mid.x - ends[0].mid.x);
    tags.forEach((e, k) => {
      const { mid, corners } = ends[k],
        hw = e.offsetWidth / 2 + 4,
        hh = e.offsetHeight / 2 + 4,
        ys = corners.map(c => c.y),
        off = upright && dy > 0 === (k === 1) ? Math.max(...ys) + hh : Math.min(...ys) - hh,
        x = Math.max(hw, Math.min(w - hw, mid.x)),
        y = Math.max(hh, Math.min(h - hh, mid.y + (off - mid.y) * above));
      e.style.visibility = mid.seen ? "" : "hidden";
      e.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }

  // Draw at the next frame, once, however many changes ask for it; keep drawing only while the view glides to a stop.
  const frame = () => {
    queued = false;
    if (closed) return;
    const moving = ctl.update(),
      want = held || moving ? Math.max(0.75, ratio * 0.5) : ratio;
    if (gl.getPixelRatio() !== want) gl.setPixelRatio(want);
    gl.render(S, cam);
    placeTags();
    if (moving) draw();
  };
  const draw = () => {
    if (queued || closed) return;
    queued = true;
    requestAnimationFrame(frame);
  };
  // Moved by hand, not just tapped: a tap moves nothing.
  ctl.addEventListener("change", () => ((touched ||= held), draw()));
  ctl.addEventListener("start", () => ((held = true), draw()));
  ctl.addEventListener("end", () => ((held = false), draw()));
  ctl.enableDamping = !opts.still;
  ctl.dampingFactor = 0.12;
  ctl.maxPolarAngle = 1.5;

  // How far the truck reaches in front of the front wall. A van's nose ends 42 in before its front wheels, which stay in
  // front of the partition in the drawing whatever numbers were typed.
  const wheelsAt = () => Math.min(-40, (K.axles || AXLES[K.id]).front),
    noseOf = () => ({ box: 108, trailer: 0, van: 42 - wheelsAt() })[kindOf(K)];
  // The view from `dir`, as close as the whole truck fits, and centred: worked out from where its corners land, for any
  // screen shape. foot: pixels to leave free at the bottom.
  function fit(dir, foot = 0) {
    const pts = [];
    for (const x of [-noseOf(), K.l])
      for (const y of [-40, K.h]) for (const z of [0, K.w]) pts.push(new Vector3(x - K.l / 2, y, z - K.w / 2));
    const at = new Vector3(),
      right = new Vector3(),
      up = new Vector3(),
      t = Math.tan((cam.fov * Math.PI) / 360),
      low = Math.max(-0.86, -1 + (2 * foot) / Math.max(1, host.clientHeight));
    // A glide left over from a finger's flick is dropped, or it would carry on from the new view.
    ctl.enableDamping = false;
    ctl.update();
    ctl.enableDamping = !opts.still;
    let d;
    const see = () => {
      cam.position.copy(dir).multiplyScalar(d).add(at);
      cam.lookAt(at);
      cam.updateMatrixWorld();
      const q = pts.map(p => p.clone().project(cam)),
        xs = q.map(p => p.x),
        ys = q.map(p => p.y);
      return {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
        behind: q.some(p => p.z > 1),
      };
    };
    for (let pass = 0; pass < 5; pass++) {
      let lo = K.l * 0.2,
        hi = K.l * 20;
      for (let i = 0; i < 24; i++) {
        d = (lo + hi) / 2;
        const e = see();
        if (e.x0 > -0.93 && e.x1 < 0.93 && e.y0 > low && e.y1 < 0.86 && !e.behind) hi = d;
        else lo = d;
      }
      d = hi;
      const e = see();
      if (pass === 4) break; // the last pass only fits the distance, so the margin holds
      right.setFromMatrixColumn(cam.matrixWorld, 0);
      up.setFromMatrixColumn(cam.matrixWorld, 1);
      at.addScaledVector(right, ((e.x0 + e.x1) / 2) * t * d * cam.aspect);
      at.addScaledVector(up, ((e.y0 + e.y1 - low - 0.86) / 2) * t * d);
    }
    ctl.target.copy(at);
    ctl.minDistance = 60;
    ctl.maxDistance = Math.max(d * 1.6, K.l * 5); // far enough for a narrower screen too, once the phone is turned
    ctl.update();
    touched = false;
    draw();
  }
  // From the doors' end on the left wall's side, as in the pictures; steeper and more end-on where there is less width.
  function home() {
    looking = "home";
    fit((cam.aspect < 1.3 ? new Vector3(0.95, 0.8, 0.75) : new Vector3(0.8, 0.62, 1)).normalize());
  }
  // Straight down, all but a hair, which says which way is up: the front wall on the left as in the flat view, or at the
  // top on a screen taller than it is wide. There the doors' name and the page's buttons need the bottom.
  function lookDown() {
    const tall = cam.aspect < 1;
    looking = "down";
    fit(
      DOWN.clone()
        .add(tall ? new Vector3(1e-3, 0, 0) : new Vector3(0, 0, 1e-3))
        .normalize(),
      tall ? 104 : 0,
    );
  }

  // What is being dragged is drawn in batches of its own, so a move only shifts them.
  const lifted = new Group();
  S.add(lifted);
  // Kept until it closes: three.js throws a material's drawing program away with the last one that uses it, and making it
  // again freezes a phone for a moment each time the truck is built again, at the start and end of every drag too.
  const paint = new MeshLambertMaterial(),
    glass = new MeshLambertMaterial({ side: BackSide, transparent: true, depthWrite: false }),
    pens = new Map(), // a line's material, by its colour and opacity
    pen = (color, opacity) => {
      const key = `${color} ${opacity}`;
      if (!pens.has(key)) pens.set(key, new LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
      return pens.get(key);
    };
  const add = (o, to = S) => (to.add(o), owned.add(o), o);
  // Many boxes (or wheels) as one batch. list: { x, y, z: the corner nearest zero, l, h, w, c }, x and z from the truck's corner.
  function batch(shape, list, to) {
    if (!list.length) return null;
    const m = new InstancedMesh(shape, paint, list.length);
    list.forEach((b, i) => {
      setBox(o3, b);
      o3.updateMatrix();
      m.setMatrixAt(i, o3.matrix);
      m.setColorAt(i, new Color(b.c));
    });
    return add(m, to);
  }
  function setBox(o, b, grow = 0) {
    o.position.set(b.x + b.l / 2 - K.l / 2, b.y + b.h / 2, b.z + b.w / 2 - K.w / 2);
    o.scale.set(b.l + grow, b.h + grow, b.w + grow);
  }
  // The edges of many boxes as one batch of lines.
  function outline(list, color, opacity = 1, to = S) {
    const pos = list.flatMap(b =>
      EDGES.flatMap(([x, y, z]) => [b.x + x * b.l - K.l / 2, b.y + y * b.h, b.z + z * b.w - K.w / 2]),
    );
    const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3));
    add(new LineSegments(g, pen(color, opacity)), to);
  }
  function free(o) {
    o.removeFromParent();
    if (o.geometry !== cube && o.geometry !== drum) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
  }

  // Where an item starts across the truck here, from the right wall; packTruck's y is from the left wall.
  const across = p => K.w - p.y - p.w;
  // An item as drawn: a hair smaller than its place, so two side by side show as two.
  const boxOf = p => ({ x: p.x + 0.6, y: p.z, z: across(p) + 0.6, l: p.l - 1.2, h: p.h, w: p.w - 1.2, c: p.c });

  function build() {
    for (const o of owned) free(o);
    owned.clear();
    const bg = new Color(C.bg),
      T = bg.getHSL({}).l > 0.5 ? DAY : NIGHT,
      { l, w, h } = K,
      body = [],
      wheels = [],
      put = (x, y, z, l, h, w, c) => (body.push({ x, y, z, l, h, w, c }), body[body.length - 1]);
    S.background = bg;
    put(0, -5, 0, l, 5, w, T.boards);
    for (let k = 1; k < 8; k++) put(0, 0.05, (k * w) / 8 - 0.4, l, 0.3, 0.8, T.gaps);
    put(0, -17, w * 0.3, l, 12, w * 0.4, T.frame);
    // size: how big a wheel is; wide: how wide; out: how far it stands out of the side.
    const axle = (x, size = 40, wide = 18, out = -2) => {
      const hub = size / 2;
      for (const z of [-out, w + out - wide]) {
        wheels.push({ x: x - hub, y: -size, z, l: size, h: size, w: wide, c: T.tyre });
        wheels.push({ x: x - hub / 2, y: -size * 0.75, z: z - 0.4, l: hub, h: hub, w: wide + 0.8, c: HUB });
      }
    };
    tags[0].textContent = wordsFor(K, "Front wall");
    tags[1].textContent = "Doors";
    const wells = wellsOf(K).map(q => ({ x: q.x, y: 0, z: across(q), l: q.l, h: q.h, w: q.w }));
    if (kindOf(K) === "van") {
      // From the partition forward: the cab, as high as the roof, the lower body and the hood.
      const nose = noseOf(),
        roof = Math.max(62, h - 3);
      put(-nose + 24, -12, 1, nose - 26, 46, w - 2, T.body);
      put(-nose, -12, 4, 24, 30, w - 8, T.body);
      put(-52, 34, 2, 50, roof - 34, w - 4, T.body);
      put(-60, 35, 7, 9, roof - 42, w - 14, T.glass);
      put(-44, 38, 1.2, 26, roof - 50, w - 2.4, T.glass);
      axle(wheelsAt(), 28, 10, 1);
      axle(wells[0].x + WELL_L / 2, 28, 10, 1);
      for (const q of wells) put(q.x, q.y, q.z, q.l, q.h, q.w, T.tyre);
      const door = sideDoorOf(K);
      outline([{ x: door.x, y: 0.5, z: 0, l: door.l, h: door.h - 0.5, w: 0.2 }], C.accent);
    } else if (kindOf(K) === "box") {
      put(-74, -14, 6, 66, 62, w - 12, T.body);
      outline([put(-68, 42, 9, 56, 34, w - 18, T.glass)], T.body);
      put(-70, 76, 8, 62, 5, w - 16, T.body);
      put(-104, -14, 8, 32, 38, w - 16, T.body);
      axle(-66);
      axle(l * 0.73);
    } else {
      // Wheels 80 and 130 in from the doors, the legs 96 in from the front wall; closer together in a short one.
      axle(l - Math.min(130, l * 0.4));
      axle(l - Math.min(80, l * 0.2));
      for (const z of [14, w - 20]) put(Math.min(96, l * 0.2), -40, z, 6, 36, 6, T.frame);
    }
    const up = loads.filter(p => drag?.ids?.includes(p.id)),
      skid = p => ({ x: p.x, y: p.z, z: across(p), l: p.l, h: Math.min(5, p.h), w: p.w, c: SKID });
    solid = loads.filter(p => !p.later && !up.includes(p));
    body.push(...solid.filter(p => p.pallet).map(skid));
    batch(cube, [...up.map(boxOf), ...up.filter(p => p.pallet).map(skid)], lifted);
    if (up.length) {
      outline(up.map(boxOf), EDGE, 0.55, lifted);
      outline(up.filter(p => p.id === sel).map(boxOf), T.line); // where it was
    } else lifted.position.set(0, 0, 0);
    batch(cube, body);
    // The drum is 1 across its half, a box's side is 1 whole: a wheel's length and height are halved.
    batch(
      drum,
      wheels.map(b => ({ ...b, x: b.x + b.l / 4, y: b.y + b.h / 4, l: b.l / 2, h: b.h / 2 })),
    );
    const boxes = solid.map(boxOf),
      later = loads.filter(p => p.later).map(boxOf);
    loadMesh = batch(cube, boxes);
    if (boxes.length) outline(boxes, EDGE, 0.55);
    if (later.length) outline(later, T.line, 0.6);
    // See-through walls: only their far sides are drawn, so nothing is ever in front of the items.
    // Half an inch up, clear of the floor boards: two faces in one place flicker.
    const inside = { x: 0, y: 0.5, z: 0, l, h: h - 0.5, w },
      walls = add(new Mesh(cube, glass));
    glass.color.set(T.body);
    glass.opacity = T.wall;
    setBox(walls, inside);
    outline([inside, ...wells], T.line);
    light();
  }
  // The glow over the item picked, or none when it isn't in the truck.
  function light() {
    const p = loads.find(o => o.id === sel);
    glow.visible = !!p;
    for (const c of [glow.material.color, glow.material.emissive]) c.set(drag?.bad ? C.bad : C.accent);
    if (p) setBox(glow, boxOf(p), 0.9);
    glow.position.add(lifted.position);
  }
  function pick(id) {
    sel = id;
    light();
    draw();
  }

  const size = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    gl.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // The screen changed shape and nobody has moved the view: fitted again.
    if (!touched) (looking === "down" ? lookDown : home)();
    draw();
  };
  const watch = new ResizeObserver(size);

  // A tap (not a drag) on an item picks it.
  const ray = new Raycaster(),
    v = new Vector2();
  const aim = e => {
    const r = gl.domElement.getBoundingClientRect();
    v.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, cam);
  };
  // A drag that starts on the picked item moves it along the floor; any other turns the truck. Heard before the controls.
  const level = new Plane(),
    spot = new Vector3();
  const takeHold = e => {
    if (drag) return e.stopPropagation(); // a second finger
    if (!moving || !sel || !loadMesh || !e.isPrimary || e.button || e.target !== gl.domElement) return;
    aim(e);
    const hit = ray.intersectObject(loadMesh)[0];
    if (!hit || solid[hit.instanceId].id !== sel) return;
    e.stopPropagation();
    host.setPointerCapture(e.pointerId);
    drag = { from: hit.point, x: e.clientX, y: e.clientY, pointer: e.pointerId, ids: null, bad: false };
  };
  const pull = e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (!drag.ids) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.ids = opts.drag.start();
      if (!drag.ids) return (drag = null);
      held = true;
      build();
    }
    // As far as the finger went at the height it took hold of the item.
    level.set(DOWN, -drag.from.y);
    aim(e);
    if (!ray.ray.intersectPlane(level, spot)) return; // above the horizon
    const far = (n, max) => Math.max(-max, Math.min(max, n)),
      to = opts.drag.move(far(spot.x - drag.from.x, K.l), far(drag.from.z - spot.z, K.l));
    drag.bad = to.bad;
    lifted.position.set(to.dx, to.dz, -to.dy);
    light();
    draw();
  };
  const letGo = drop => {
    const was = drag;
    if (!was) return;
    drag = null;
    if (!was.ids) return;
    held = false;
    build();
    draw();
    opts.drag.end(drop);
  };
  const onLift = e => drag && e.pointerId === drag.pointer && letGo(true),
    onCancel = e => drag && e.pointerId === drag.pointer && letGo(false);
  const DRAGS = [
    ["pointerdown", takeHold],
    ["pointermove", pull],
    ["pointerup", onLift],
    ["pointercancel", onCancel],
  ];
  for (const [ev, f] of DRAGS) host.addEventListener(ev, f, true);

  let down = null;
  const onDown = e => (down = e.isPrimary ? [e.clientX, e.clientY] : null);
  const onUp = e => {
    if (!down || !loadMesh || fixed || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
    aim(e);
    const hit = ray.intersectObject(loadMesh)[0];
    if (!hit) return;
    pick(solid[hit.instanceId].id);
    opts.onPick(sel);
  };
  const onLost = e => {
    e.preventDefault();
    opts.onLost();
  };
  gl.domElement.addEventListener("pointerdown", onDown);
  gl.domElement.addEventListener("pointerup", onUp);
  gl.domElement.addEventListener("webglcontextlost", onLost);

  build();
  size();
  watch.observe(host);

  return {
    // The plan worked out again (an item shipped on another phone, another truck), or new colours (the Lights changed).
    // The view stays where it is unless the truck itself changed.
    update(next, colors) {
      const shape = () => [K.id, K.l, K.w, K.h, noseOf()].join(),
        was = shape();
      ({ truck: K, loads } = next);
      fixed = !!next.fixed;
      moving = !!next.moving;
      if (colors) C = colors;
      build();
      if (shape() !== was) home();
      draw();
    },
    pick,
    home,
    lookDown,
    cancelDrag: () => letGo(false),
    // For the browser test: how many items are drawn, which is picked, how many frames were drawn, in how many batches
    // and at what sharpness, and where the middle of an item's top shows on the page.
    count: () => loads.length,
    later: () => loads.length - (loadMesh ? loadMesh.count : 0), // how many of them are outlines
    // The colour an item is drawn in, "#rrggbb".
    colorOf(id) {
      const k = solid.findIndex(o => o.id === id),
        c = new Color();
      if (k < 0) return null;
      loadMesh.getColorAt(k, c);
      return "#" + c.getHexString();
    },
    picked: () => (glow.visible ? sel : null),
    frames: () => gl.info.render.frame,
    calls: () => gl.info.render.calls,
    ratio: () => gl.getPixelRatio(),
    // Moved dx, dy inches along and across the truck, where it would be.
    screenOf(id, dx = 0, dy = 0) {
      const p = loads.find(o => o.id === id);
      if (!p) return null;
      const q = new Vector3(p.x + dx + p.l / 2 - K.l / 2, p.z + p.h, across(p) - dy + p.w / 2 - K.w / 2).project(cam),
        r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
    },
    close() {
      closed = true;
      watch.disconnect();
      ctl.dispose();
      for (const [ev, f] of DRAGS) host.removeEventListener(ev, f, true);
      gl.domElement.removeEventListener("pointerdown", onDown);
      gl.domElement.removeEventListener("pointerup", onUp);
      gl.domElement.removeEventListener("webglcontextlost", onLost);
      for (const o of owned) free(o);
      owned.clear();
      for (const m of [glow.material, paint, glass, ...pens.values()]) m.dispose();
      cube.dispose();
      drum.dispose();
      gl.dispose();
      gl.forceContextLoss();
      gl.domElement.remove();
      tags.forEach(e => e.remove());
    },
  };
}
