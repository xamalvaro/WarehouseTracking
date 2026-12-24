// The 3D view (2026-12-16): the floor plan as a model you can turn, tilt and zoom, like the 3D view of a map app.
// Loaded only when someone opens it (import() in src/app/map/view-3d.js), so three.js is never part of the map's own download.
// Kept fast (Alvaro's picks 1 to 7):
// - Drawn only when something changes: a drag, a zoom, the view gliding to a stop, or new data. Nothing runs while it
//   sits still, so it uses no battery between touches.
// - Every box of one kind (uprights, beams, boards, loads, docks, walls) is drawn in one batch (an InstancedMesh).
// - Plain boxes and flat colours with simple light; no live shadows: the soft shadow under each rack is painted once
//   onto the floor, with the zones, floor storage and their names (one picture for the whole floor).
// - At most 1.5 screen pixels per CSS pixel (a 3x phone screen draws a quarter of the pixels), and half of that (at
//   least 0.75) while it is being turned or glides (sharp again the moment it stops). Two thirds wasn't enough: a phone
//   drawing 3D without a graphics chip (the frame-rate check on GitHub) kept only 88 to 92% of frames on time. A device
//   still too slow at that (LATE_MAX late frames) moves at 0.5 for as long as the view stays open.
// - Closing it frees everything it put on the graphics chip.
// - Glide in (glideTo): drawn every frame for its 0.7 s only, at the lighter pixel count, then still again.
// sceneOf (src/scene3d.js) works out the boxes; this file only draws them.
import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  BoxGeometry,
  PlaneGeometry,
  SphereGeometry,
  ConeGeometry,
  InstancedMesh,
  Mesh,
  Group,
  Object3D,
  MeshLambertMaterial,
  MeshBasicMaterial,
  HemisphereLight,
  DirectionalLight,
  CanvasTexture,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Raycaster,
  Vector2,
  Vector3,
  Color,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export const MAX_RATIO = 1.5;
const LATE = 25, // ms between two frames that should have been 17 apart
  LATE_MAX = 3;
const DOWN = Math.PI / 2 - 1e-3; // Look down: straight down, all but (a hair off, so the controls know which way is up)
const POST = "#2f62c9",
  BEAM = "#e8792b";

// host: the element to draw in. scene: from sceneOf. opts: { plan (the floor plan's items), fpu, colors: { bg, floor,
// line, steel, steel2, ink, mist, accent }, still (reduced motion), onPick(id), onLost() }.
export function open3d(host, scene, opts) {
  const ratio = Math.min(devicePixelRatio || 1, MAX_RATIO),
    gl = new WebGLRenderer({ antialias: ratio < 1.5, powerPreference: "low-power" });
  gl.setPixelRatio(ratio);
  gl.domElement.className = "v3dcanvas";
  host.append(gl.domElement);
  const S = new Scene(),
    cam = new PerspectiveCamera(40, 1, 1, 10000),
    ctl = new OrbitControls(cam, gl.domElement),
    box = new BoxGeometry(1, 1, 1),
    o3 = new Object3D(),
    owned = new Set(); // what update() rebuilds and close() frees
  let D = scene,
    C = opts.colors,
    W = D.walls,
    cx = W.x + W.w / 2,
    cz = W.y + W.h / 2,
    loadMesh = null,
    spotMesh = null,
    sel = null,
    floorKey = "",
    floorMesh = null,
    fitted = null, // the up angle the view was last fitted at
    far = 0, // how far back that fit put the camera (half as far again is as far as it zooms out)
    queued = false,
    closed = false;
  S.add(new HemisphereLight("#e6ecff", "#3a4256", 2.2));
  const sun = new DirectionalLight("#fff6e8", 1.6);
  sun.position.set(-0.5, 1, 0.45);
  S.add(sun);
  // The pin over the load picked: a ball on a point, in the theme's colour.
  const pinMat = new MeshBasicMaterial({ color: C.accent }),
    pin = new Group(),
    head = new Mesh(new SphereGeometry(1, 20, 12), pinMat),
    tip = new Mesh(new ConeGeometry(0.62, 1.6, 16), pinMat);
  head.position.y = 2.2;
  tip.rotation.x = Math.PI;
  tip.position.y = 0.8;
  head.frustumCulled = tip.frustumCulled = false; // or the first frame would skip it, out of sight
  pin.add(head, tip);
  pin.visible = false;
  S.add(pin);

  // Draw at the next frame, once, however many changes ask for it; keep drawing only while the view glides to a stop.
  const frame = () => {
    queued = false;
    if (closed) return;
    let moving = ctl.update();
    if (glide) moving = glide.step(performance.now()) || moving;
    // While a finger or the mouse turns it, and while it glides to a stop, it is drawn at half the pixel ratio (at least
    // 0.75, or 0.5 on a device that was late at that); the frame where it comes to rest is drawn sharp again.
    const now = performance.now();
    if (movedAt && now - movedAt > LATE) late++;
    movedAt = moving ? now : 0; // only frames that follow straight on: a finger held still draws none
    const want = held || moving || parting ? (late >= LATE_MAX ? 0.5 : Math.max(0.75, ratio * 0.5)) : ratio;
    if (gl.getPixelRatio() !== want) gl.setPixelRatio(want);
    // The pin is drawn once with the very first frame, out of sight under the floor: the first time a shape is drawn the
    // browser has to prepare it, which froze the first tap on a load or rack side (2026-12-24).
    if (!warm) ((pin.visible = true), pin.position.set(0, -span(), 0));
    gl.render(S, cam);
    if (!warm) ((warm = true), place());
    if (moving) draw();
  };
  const draw = () => {
    if (!queued && !closed) {
      queued = true;
      requestAnimationFrame(frame);
    }
  };
  let held = false,
    warm = false, // the pin has been drawn once
    late = 0, // frames that came late while it moved
    movedAt = 0, // when the last frame was drawn, if the next one was due straight after
    touched = false, // turned or zoomed by hand since the view was last fitted to the screen
    parting = false, // glided in to leave: kept at the lighter pixel count, never sharpened (a heavy frame) on the way out
    glide = null; // the camera gliding in to what was picked (glideTo): { step(now) → still moving }
  ctl.addEventListener("change", draw);
  ctl.addEventListener("start", () => ((held = true), (touched = true), draw()));
  ctl.addEventListener("end", () => ((held = false), draw()));
  ctl.enableDamping = !opts.still;
  ctl.dampingFactor = 0.12;
  ctl.maxPolarAngle = 1.38;
  ctl.screenSpacePanning = false;

  const span = () => Math.max(W.w, W.h);
  // A tall screen (a phone held upright) and a wide building, or the other way round: the view starts from the
  // building's side, so its long side runs along the screen's long side instead of sitting in a thin band.
  const turned = () => host.clientWidth < host.clientHeight !== W.w < W.h;
  // The building's corners, at the floor and at the top of the tallest thing in it (what has to fit on screen).
  function corners() {
    let top = 0;
    for (const list of [D.posts, D.loads, D.wallBoxes]) for (const b of list) top = Math.max(top, b.y + b.h);
    const out = [];
    for (const x of [-W.w / 2, W.w / 2])
      for (const z of [-W.h / 2, W.h / 2]) for (const y of [0, top]) out.push(new Vector3(x, y, z));
    return out;
  }
  // Where the corners show on screen: the box they fill, -1 to 1 each way (the screen's edges).
  function extent(pts = corners()) {
    cam.updateMatrixWorld();
    const e = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, behind: false };
    for (const p of pts) {
      const q = p.clone().project(cam);
      if (Math.abs(q.z) > 1) e.behind = true; // behind the camera (or past its far end): not on screen at all
      ((e.x0 = Math.min(e.x0, q.x)),
        (e.x1 = Math.max(e.x1, q.x)),
        (e.y0 = Math.min(e.y0, q.y)),
        (e.y1 = Math.max(e.y1, q.y)));
    }
    return e;
  }
  // The view from up (radians above the floor), from the front or (turned) the side, as close as the whole
  // building fits with a small margin, and centred: worked out from where its corners land, for any screen shape.
  function fit(up) {
    const pts = corners(),
      side = turned(),
      dir = new Vector3(side ? Math.cos(up) : 0, Math.sin(up), side ? 0 : Math.cos(up)),
      fwd = new Vector3(-dir.x, 0, -dir.z).normalize(), // up the screen, along the floor
      right = new Vector3(-fwd.z, 0, fwd.x),
      t = Math.tan((cam.fov * Math.PI) / 360),
      at = new Vector3(),
      M = 0.96;
    let d = span();
    const put = () => (cam.position.copy(dir).multiplyScalar(d).add(at), cam.lookAt(at));
    for (let pass = 0; pass < 4; pass++) {
      let lo = span() * 0.06,
        hi = span() * 6; // a tall, narrow screen needs it far back: its view is narrow across
      for (let i = 0; i < 22; i++) {
        d = (lo + hi) / 2;
        put();
        const e = extent(pts),
          fits = e.x0 > -M && e.x1 < M && e.y0 > -M && e.y1 < M && !e.behind;
        if (fits) hi = d;
        else lo = d;
      }
      d = hi;
      put();
      if (pass === 3) break; // the last pass only fits the distance, so the margin holds
      const e = extent(pts);
      at.addScaledVector(fwd, (((e.y0 + e.y1) / 2) * d * t) / Math.max(0.2, Math.sin(up)));
      at.addScaledVector(right, ((e.x0 + e.x1) / 2) * d * t * cam.aspect);
    }
    ctl.target.copy(at);
    far = d * 1.5;
    ctl.maxDistance = Math.max(span() * 2.6, far);
    ctl.update();
    fitted = up;
    touched = false;
    refloor();
    draw();
  }
  // About 40 degrees above the floor on a wide screen, steeper on a tall one, where there's height to fill.
  const homeUp = () => (host.clientWidth / Math.max(1, host.clientHeight) < 0.9 ? 1.1 : 0.72),
    home = () => fit(homeUp());
  const lookDown = () => fit(DOWN);

  // Many boxes of one kind as one batch. list: boxes from sceneOf; c: one colour for all, or each box's own.
  function batch(list, c) {
    if (!list.length) return null;
    const m = new InstancedMesh(box, new MeshLambertMaterial({ color: c ? new Color(c) : 0xffffff }), list.length);
    list.forEach((b, i) => {
      o3.position.set(b.x - cx, b.y + b.h / 2, b.z - cz);
      o3.scale.set(b.w, b.h, b.d);
      o3.updateMatrix();
      m.setMatrixAt(i, o3.matrix);
      if (!c) m.setColorAt(i, new Color(b.c));
    });
    S.add(m);
    owned.add(m);
    return m;
  }

  // The floor as one picture: concrete, a 10 ft grid (a measured plan), zones, tenant space, floor storage, stage zones,
  // their names, and a soft shadow under each rack and shelf (painted once, so nothing works it out while turning).
  function paintFloor(side) {
    const P = opts.plan,
      xs = P.map(o => [o.x, o.x + o.w])
        .flat()
        .concat([W.x, W.x + W.w]),
      ys = P.map(o => [o.y, o.y + o.h])
        .flat()
        .concat([W.y, W.y + W.h]),
      m = span() * 0.04,
      R = { x: Math.min(...xs) - m, y: Math.min(...ys) - m },
      big = Math.min(2048, gl.capabilities.maxTextureSize),
      px = Math.min(3, big / Math.max(Math.max(...xs) - R.x + m, Math.max(...ys) - R.y + m));
    R.w = Math.max(...xs) + m - R.x;
    R.h = Math.max(...ys) + m - R.y;
    const cv = document.createElement("canvas");
    cv.width = Math.round(R.w * px);
    cv.height = Math.round(R.h * px);
    const g = cv.getContext("2d"),
      X = v => (v - R.x) * px,
      Y = v => (v - R.y) * px,
      rect = (o, fill, stroke, dash) => {
        if (fill) ((g.fillStyle = fill), g.fillRect(X(o.x), Y(o.y), o.w * px, o.h * px));
        if (stroke) {
          g.setLineDash(dash ? dash.map(n => n * px) : []);
          g.strokeStyle = stroke;
          g.lineWidth = 1.5 * px;
          g.strokeRect(X(o.x), Y(o.y), o.w * px, o.h * px);
          g.setLineDash([]);
        }
      },
      word = (t, x, y, size, col, turned) => {
        g.save();
        g.translate(X(x), Y(y));
        if (turned) g.rotate(-Math.PI / 2);
        g.font = `700 ${size * px}px Oxanium, system-ui, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 3 * px;
        g.strokeStyle = C.floor;
        g.strokeText(t, 0, 0);
        g.fillStyle = col;
        g.fillText(t, 0, 0);
        g.restore();
      },
      fitWord = (o, t, col, max = 18) => {
        // Turned with the view when it starts from the side, so the words read across the screen.
        const turned = side || o.h > o.w * 1.6,
          room = (turned ? o.h : o.w) - 8,
          size = Math.max(7, Math.min(max, room / (t.length * 0.6), (turned ? o.w : o.h) * 0.4));
        word(t, o.x + o.w / 2, o.y + o.h / 2, size, col, turned);
      };
    g.fillStyle = C.bg;
    g.fillRect(0, 0, cv.width, cv.height);
    rect(W, C.floor);
    const step = opts.fpu > 0 ? 10 / opts.fpu : 48;
    g.strokeStyle = C.line;
    g.globalAlpha = 0.55;
    g.lineWidth = Math.max(1, 0.6 * px);
    g.beginPath();
    for (let x = W.x + step; x < W.x + W.w; x += step) (g.moveTo(X(x), Y(W.y)), g.lineTo(X(x), Y(W.y + W.h)));
    for (let y = W.y + step; y < W.y + W.h; y += step) (g.moveTo(X(W.x), Y(y)), g.lineTo(X(W.x + W.w), Y(y)));
    g.stroke();
    g.globalAlpha = 1;
    for (const o of P) {
      if (o.kind === "area" && o.fill) {
        g.globalAlpha = 0.24;
        rect(o, o.color || C.steel);
        g.globalAlpha = 0.8;
        rect(o, null, o.color || C.steel);
        g.globalAlpha = 1;
      } else if (o.kind === "area") rect(o, null, C.steel2, [8, 6]);
      else if (o.kind === "floor") {
        g.globalAlpha = 0.18;
        rect(o, C.steel);
        g.globalAlpha = 1;
        rect(o, null, C.steel);
      } else if (o.kind === "stage") {
        g.globalAlpha = 0.14;
        rect(o, C.steel2);
        g.globalAlpha = 1;
        rect(o, null, C.steel2, [4, 4]);
      }
    }
    // Shadows: each rack's and shelf's, toward the front right, softer the taller it stands.
    g.save();
    g.fillStyle = "rgba(0,0,0,.5)";
    for (const s of D.shades) {
      g.filter = `blur(${Math.max(2, s.H * 0.12 * px).toFixed(1)}px)`;
      g.fillRect(X(s.x + s.H * 0.18), Y(s.z + s.H * 0.08), s.w * px, s.d * px);
    }
    g.restore();
    g.filter = "none";
    for (const o of P) {
      if (o.kind === "area" && o.name) fitWord(o, o.name, o.fill ? C.ink : C.mist);
      if (o.kind === "floor") fitWord(o, `Floor ${o.code || ""}`.trim(), C.ink, 16);
      if (o.kind === "stage" && o.name) fitWord(o, o.name, C.mist, 12);
      if (o.kind === "label" && o.name) fitWord(o, o.name, C.mist, 14);
    }
    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    const mesh = new Mesh(new PlaneGeometry(R.w, R.h), new MeshBasicMaterial({ map: tex }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(R.x + R.w / 2 - cx, 0, R.y + R.h / 2 - cz);
    return mesh;
  }

  // A rack's or shelf's name, always facing the camera.
  function label(t, x, y, z, small) {
    const cv = document.createElement("canvas"),
      g = cv.getContext("2d"),
      f = "700 44px Oxanium, system-ui, sans-serif";
    g.font = f;
    cv.width = Math.ceil(g.measureText(t).width) + 28;
    cv.height = 60;
    g.font = f;
    g.fillStyle = C.bg;
    g.globalAlpha = 0.82;
    g.beginPath();
    g.roundRect(0, 0, cv.width, cv.height, 14);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = C.ink;
    g.textBaseline = "middle";
    g.fillText(t, 14, 32);
    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    const sp = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true })),
      h = span() * (small ? 0.018 : 0.024);
    sp.scale.set((cv.width / cv.height) * h, h, 1);
    sp.position.set(x - cx, y + h, z - cz);
    sp.renderOrder = 9;
    S.add(sp);
    owned.add(sp);
  }

  function free(o) {
    S.remove(o);
    if (o.geometry && o.geometry !== box) o.geometry.dispose();
    if (o.material) {
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    }
    if (o.dispose && o.isInstancedMesh) o.dispose();
  }

  // The floor picture is painted again only when the plan, what stands on it, or the way the view is turned changed,
  // not for every item moved.
  function refloor() {
    const side = turned(),
      key = JSON.stringify([opts.plan, D.shades, C, side]);
    if (key === floorKey) return;
    if (floorMesh) free(floorMesh);
    floorMesh = paintFloor(side);
    S.add(floorMesh);
    floorKey = key;
  }

  function build() {
    for (const o of owned) free(o);
    owned.clear();
    W = D.walls;
    cx = W.x + W.w / 2;
    cz = W.y + W.h / 2;
    refloor();
    S.background = new Color(C.bg);
    batch(D.wallBoxes, C.steel2);
    batch(D.posts, POST);
    batch(D.beams, BEAM);
    batch(D.boards, C.steel);
    batch(D.docks, C.accent);
    loadMesh = batch(D.loads);
    // What else can be tapped (rack sides, shelves, floor storage): boxes never drawn, only hit by a tap.
    spotMesh = batch(D.spots, "#000");
    if (spotMesh) spotMesh.visible = false;
    for (const l of D.labels) label(l.text, l.x, l.y, l.z, l.small);
    const k = span() * 0.02;
    pin.scale.set(k, k, k);
    cam.near = span() / 200;
    cam.far = span() * 10;
    cam.updateProjectionMatrix();
    ctl.minDistance = span() * 0.06;
    ctl.maxDistance = Math.max(span() * 2.6, far);
    place();
  }
  // A load, or a rack side, shelf or floor storage, by id.
  const find = id => D.loads.find(o => o.id === id) || D.spots.find(o => o.id === id);
  // The pin over what was picked, or hidden when it's gone.
  function place() {
    const b = sel && find(sel);
    pin.visible = !!b;
    if (b) pin.position.set(b.x - cx, b.y + b.h + pin.scale.y * 0.3, b.z - cz);
  }

  const size = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    gl.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // The screen changed shape (the phone turned, the page settled) and nobody has moved the view: fitted again.
    if (fitted != null && !touched) fit(fitted === DOWN ? DOWN : homeUp());
    draw();
  };
  const watch = new ResizeObserver(size);
  watch.observe(host);

  // A tap (not a drag) on a load picks it: the pin moves to it.
  const ray = new Raycaster(),
    v = new Vector2();
  let down = null;
  const onDown = e => (down = e.isPrimary ? [e.clientX, e.clientY] : null);
  const onUp = e => {
    if (glide || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
    const r = gl.domElement.getBoundingClientRect();
    v.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, cam);
    // A load first, even inside a rack side's box; otherwise the rack side, shelf or floor storage.
    const hit = loadMesh && ray.intersectObject(loadMesh)[0],
      at = !hit && spotMesh && ray.intersectObject(spotMesh)[0],
      id = hit ? D.loads[hit.instanceId].id : at ? D.spots[at.instanceId].id : null;
    if (id) {
      select(id);
      opts.onPick(sel);
    }
  };
  gl.domElement.addEventListener("pointerdown", onDown);
  gl.domElement.addEventListener("pointerup", onUp);
  const onLost = e => {
    e.preventDefault();
    opts.onLost();
  };
  gl.domElement.addEventListener("webglcontextlost", onLost);

  // Glide in to what was picked (a rack side, a shelf, a floor storage or a load), so opening its view carries on from
  // here instead of jumping: the camera eases round to face it from its aisle (a rack's west side from the west, its
  // east side from the east; anything else from the side the camera is already on), a little above it, close enough
  // that it fills the screen. Resolves when it arrives; at once with reduced motion. Only the camera moves.
  function glideTo(id, ms = 700) {
    const b = find(id);
    if (!b || opts.still || closed) return Promise.resolve();
    // Hands off, and any glide still left from a finger's flick dropped, so the two don't fight.
    ctl.enabled = false;
    parting = true;
    ctl.enableDamping = false;
    ctl.update();
    ctl.enableDamping = true;
    const aim = new Vector3(b.x - cx, b.y + b.h / 2, b.z - cz),
      from = cam.position.clone().sub(ctl.target),
      side = id.startsWith("face:") ? id.slice(-1) : "",
      long = b.d >= b.w; // its long side runs down the plan: faced from the left or right
    let dir = long ? new Vector3(Math.sign(from.x) || 1, 0, 0) : new Vector3(0, 0, Math.sign(from.z) || 1);
    if (long && side === "w") dir.x = -1;
    if (long && side === "e") dir.x = 1;
    const tV = Math.tan((cam.fov * Math.PI) / 360),
      tH = tV * cam.aspect,
      dist = Math.max(ctl.minDistance, (Math.max(b.w, b.d) / 2 / tH) * 1.15, (b.h / 2 / tV) * 1.4),
      up = 0.38,
      to = dir.multiplyScalar(Math.cos(up)).setY(Math.sin(up)).multiplyScalar(dist),
      // Turned the short way round: angles about the up axis and above the floor, and the distance, each eased.
      a0 = Math.atan2(from.x, from.z),
      a1 = a0 + ((((Math.atan2(to.x, to.z) - a0 + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI,
      p0 = Math.asin(from.y / from.length()),
      r0 = from.length(),
      t0 = ctl.target.clone(),
      start = performance.now(),
      ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    return new Promise(done => {
      glide = {
        done, // closed mid-glide: whoever waits on it is let go
        step(now) {
          const t = Math.min(1, (now - start) / ms),
            k = ease(t),
            a = a0 + (a1 - a0) * k,
            p = p0 + (up - p0) * k,
            r = r0 * Math.pow(dist / r0, k); // distance eased by ratio: as quick near as far
          ctl.target.lerpVectors(t0, aim, k);
          cam.position
            .set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p))
            .multiplyScalar(r)
            .add(ctl.target);
          cam.lookAt(ctl.target);
          if (t < 1) return true;
          glide = null;
          touched = true;
          ctl.enabled = true;
          done();
          return false;
        },
      };
      draw();
    });
  }

  function select(id) {
    sel = id;
    place();
    draw();
  }

  build();
  size();
  home();

  return {
    // New data (an item moved on any phone, the plan saved, the Lights changed): rebuilt and drawn once. plan: { plan, fpu }.
    update(scene2, colors, plan) {
      D = scene2;
      if (colors) C = colors;
      if (plan) ((opts.plan = plan.plan), (opts.fpu = plan.fpu));
      pinMat.color = new Color(C.accent);
      build();
      draw();
    },
    select,
    glideTo,
    // Where the camera looks and how far back it is (for the browser test).
    aim: () => ({ at: ctl.target.toArray(), far: cam.position.distanceTo(ctl.target) }),
    picked: () => (sel && find(sel) ? sel : null),
    home,
    lookDown,
    // Where the building shows on screen, -1 to 1 each way (for the browser test).
    extent: () => extent(),
    // Where the top of a load (or a rack side, shelf or floor storage) shows on screen (page pixels), or null.
    screenOf(id) {
      const b = find(id);
      if (!b) return null;
      const p = new Vector3(b.x - cx, b.y + b.h, b.z - cz).project(cam),
        r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
    },
    // How many loads are drawn, and how many batches the last frame needed (for the browser test).
    count: () => D.loads.length,
    ids: () => D.loads.map(o => o.id),
    calls: () => gl.info.render.calls,
    frames: () => gl.info.render.frame,
    ratio: () => gl.getPixelRatio(),
    close() {
      closed = true;
      if (glide) glide.done();
      watch.disconnect();
      ctl.dispose();
      gl.domElement.removeEventListener("pointerdown", onDown);
      gl.domElement.removeEventListener("pointerup", onUp);
      gl.domElement.removeEventListener("webglcontextlost", onLost);
      for (const o of owned) free(o);
      owned.clear();
      if (floorMesh) free(floorMesh);
      for (const o of [head, tip]) o.geometry.dispose();
      pinMat.dispose();
      box.dispose();
      gl.dispose();
      gl.forceContextLoss();
      gl.domElement.remove();
    },
  };
}
