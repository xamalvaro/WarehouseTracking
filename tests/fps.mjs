// Frame-rate check: does the map keep up with 60 frames a second while people use it?
// Drives real input (clicks, taps, wheel and touch scrolls) and times every frame the browser paints.
// Run against the emulators with dist-emu served:  node tests/fps.mjs http://localhost:4320/
// "on time" is the share of 60 Hz screen refreshes (every 16.7 ms) that showed a new frame; a 50 ms stall misses 2.
import { createRequire } from "node:module";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { clearAll, clearAuth, allow, putMany, warehouse } from "./seed.mjs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
// With no address given, serves the emulator build (dist-emu) itself.
let BASE = process.argv.find(a => a.startsWith("http")), server = null;
if (!BASE) {
  const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)), TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  server = http.createServer((q, r) => {
    let f = join(DIST, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (f.endsWith("/")) f += "index.html";
    if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f));
  });
  await new Promise(ok => server.listen(4331, ok)); BASE = "http://localhost:4331/";
}
// --prove adds a 60 ms freeze every half second, to show the meter catches missed frames.
const PROVE = process.argv.includes("--prove");

await clearAll(); await clearAuth(); await allow("sam@example.com"); await putMany(warehouse());
// A full floor storage (BA:5): 30 loads on Floor A of the built-in plan, every fifth one stacked.
await putMany(Array.from({ length: 30 }, (_, k) => [`items/fload${k}`, { code: "I-F" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Floor " + (5000 + k), po: "", type: k % 3 ? "pallet" : "crate", l: 40 + (k % 4) * 12, w: 48, h: 40, rack: null, floor: "A", stacked: k % 5 === 4 || undefined, flag: k === 7, by: "Lee K.", note: "", t: 1000 + k, status: "stored" }]).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined))]));
// 60 small crates for one truck, to move one of them by hand (TP:7).
await putMany(Array.from({ length: 60 }, (_, k) => [`items/tload${k}`, { code: "I-T" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Truck load", po: "", type: "crate", l: 36, w: 24, h: 40, rack: null, floor: "OTHER", floorNote: "by Dock 1", seenAt: Date.now(), flag: false, by: "Lee K.", note: "", t: 2000 + k, status: "stored" }]));
// Pinned loads On the floor – other (FP:2): 20 pins in front of the docks and along the walkway by Rack 3, drawn on the
// overview plan in every step below; then a search that zooms the map to one.
{
  const { DEFAULT_LAYOUT, normalize } = await import("../src/layout.js");
  const L = normalize(DEFAULT_LAYOUT).items, D1 = L.find(i => i.id === "D1"), R3 = L.find(i => i.id === "R3");
  await putMany(Array.from({ length: 20 }, (_, k) => [`items/pin${k}`, { code: "I-P" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Pinned " + (6000 + k), po: "", type: "pallet", l: 48, w: 40, h: 40, rack: null, floor: "OTHER", floorNote: "by Dock 1", seenAt: Date.now(), flag: false, by: "Sam R.", t: Date.now() - k, status: "stored", pin: k < 10 ? { x: D1.x + k * 12, y: D1.y - 20 } : { x: R3.x - 15, y: R3.y + (k - 10) * 25 + 20 } }]));
}

const RECORDER = () => {
  window.__rec = { on: false, fr: [], lt: [] };
  new PerformanceObserver(l => { if (window.__rec.on) for (const e of l.getEntries()) window.__rec.lt.push(e.duration); }).observe({ type: "longtask", buffered: false });
  let last = 0;
  const tick = t => { if (window.__rec.on && last) window.__rec.fr.push(t - last); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
};
const FREEZER = () => { setInterval(() => { const t = performance.now(); while (performance.now() - t < 60); }, 500); };

async function run(name, ctxOpts, throttle) {
  const b = await chromium.launch({ args: ["--disable-gpu-vsync=false"] });
  const ctx = await b.newContext(ctxOpts);
  await ctx.addInitScript(RECORDER);
  if (PROVE) await ctx.addInitScript(FREEZER);
  const p = await ctx.newPage();
  await p.goto(BASE); await p.waitForFunction(() => window.__testSignIn);
  await p.evaluate(() => window.__testSignIn("sam@example.com", "Sam Rivera"));
  await p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  if (throttle) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  const touch = !!ctxOpts.hasTouch;
  const results = [];
  const measure = async (label, fn, settle = 600) => {
    await p.evaluate(() => { window.__rec.fr = []; window.__rec.lt = []; window.__rec.on = true; });
    const moved = await fn(); await p.waitForTimeout(settle);
    const r = await p.evaluate(() => { window.__rec.on = false; return { fr: window.__rec.fr, lt: window.__rec.lt }; });
    r.moved = moved;
    const fr = r.fr, n = fr.length;
    const missed = fr.reduce((a, x) => a + Math.max(0, Math.round(x / 16.67) - 1), 0);
    const sorted = [...fr].sort((a, b) => a - b), p95 = sorted[Math.floor(n * 0.95)] || 0;
    const secs = fr.reduce((a, x) => a + x, 0) / 1000;
    results.push({ label, n, moved: r.moved, fps: Math.round(n / secs), smooth: Math.floor(n / (n + missed) * 100), missed, p95: Math.round(p95 * 10) / 10, worst: Math.round(Math.max(...fr)), longTasks: r.lt.length, longest: Math.round(Math.max(0, ...r.lt)) });
  };
  // dx, dy: how far to scroll the content (the finger or wheel travels the other way).
  // Phones: a real finger drag (Chrome's synthetic touch gesture doesn't scroll here). Desktop: the mouse wheel.
  const scrollGesture = async (x, y, dx, dy, reach = 300) => {
    if (!touch) return cdp.send("Input.synthesizeScrollGesture", { x, y, xDistance: -dx, yDistance: -dy, speed: 1200, gestureSourceType: "mouse", repeatCount: 1 });
    for (let left = 1; left > 0; ) {   // one thumb swipe at a time, kept inside the area being scrolled (reach)
      const n = 18, sx = Math.sign(dx) * Math.min(reach, Math.abs(dx)), sy = Math.sign(dy) * Math.min(reach, Math.abs(dy));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + sx / 2, y: y + sy / 2 }] });
      for (let k = 1; k <= n; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + sx / 2 - sx * k / n, y: y + sy / 2 - sy * k / n }] }); await p.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await p.waitForTimeout(60);
      dx -= sx; dy -= sy; left = Math.abs(dx) + Math.abs(dy);
    }
  };
  const vp = p.viewportSize();
  // Turning a 3D drawing: one drag across its middle, by finger or mouse.
  const turn = async canvas => {
    const c = await p.locator(canvas).boundingBox(), x = c.x + c.width / 2, y = c.y + c.height / 2;
    const n = 40, at = k => ({ x: x - 120 + (240 * k) / n, y: y + 30 * Math.sin(k / 6) });
    if (touch) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at(0)] });
      for (let k = 1; k <= n; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at(k)] }); await p.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await p.mouse.move(at(0).x, at(0).y); await p.mouse.down();
      for (let k = 1; k <= n; k++) { await p.mouse.move(at(k).x, at(k).y); await p.waitForTimeout(16); }
      await p.mouse.up();
    }
  };
  // A real tap: the finger (or mouse button) stays down about 100 ms.
  const tap = async (x, y) => {
    if (touch) { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await p.waitForTimeout(100); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    else { await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(100); await p.mouse.up(); }
  };

  await measure("sitting still", () => p.waitForTimeout(1500));
  const pageY = () => p.evaluate(() => scrollY), rackX = () => p.evaluate(() => document.querySelector("#scroller").scrollLeft);
  await measure("scrolling the overview page", async () => { const a = await pageY(); await scrollGesture(vp.width / 2, vp.height * 0.6, 0, 1400); const m = await pageY() - a; await scrollGesture(vp.width / 2, vp.height * 0.4, 0, -1400); return m; });
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  for (const face of ["R2w", "R4e"]) {
    const strip = p.locator(`#planwrap .face[data-face="${face}"] rect`).first();   // the tappable strip beside the rack
    await strip.scrollIntoViewIfNeeded(); const box = await strip.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await measure(`walking into rack side ${face}`, async () => {
      await tap(x, y);
      await p.waitForSelector("#av:not([hidden])");
    }, 1500);
    const sc = await p.locator("#scroller").boundingBox();
    const dir = (await rackX()) > 10 ? -1 : 1;
    const along = d => async () => { const a = await rackX(); await scrollGesture(sc.x + sc.width / 2, Math.max(sc.y + 60, Math.min(sc.y + sc.height / 2, vp.height - 160)), d * (touch ? 900 : 4500), 0, sc.width * 0.7); return Math.abs(await rackX() - a); };
    await measure(`scrolling along rack side ${face}`, along(dir));
    await measure(`scrolling back along ${face}`, along(-dir));
    // QA item 5: an item tapped in the aisle; on a phone its details glide up under the header (a page scroll).
    if (face === "R2w") {
      await p.evaluate(() => scrollTo(0, 0));
      // An item on the top level (clear of the Scan bar) whose middle is its own, not under a word or another item.
      const it = await p.evaluate(() => { const sc = document.getElementById("scroller").getBoundingClientRect(); return [...document.querySelectorAll("#scroller .it")].map(g => [g, g.getBoundingClientRect()]).filter(([, r]) => r.left > sc.left + 4 && r.right < sc.right - 4 && r.top > 0).sort((a, b) => a[1].top - b[1].top).map(([g, r]) => ({ g, x: r.x + r.width / 2, y: r.y + r.height / 2 })).filter(o => document.elementFromPoint(o.x, o.y)?.closest(".it") === o.g).map(({ x, y }) => ({ x, y }))[0]; });
      if (it) await measure("tapping an item (details glide up)", async () => {
        const y0 = await pageY();
        await tap(it.x, it.y);
        if (touch) await p.waitForFunction(y0 => Math.abs(scrollY - y0) > 50, y0, { timeout: 3000 }).catch(() => {}); // a slower runner starts it later
        await p.waitForTimeout(700);
        return touch ? (await pageY()) - y0 : undefined; // a desktop shows them beside the aisle: nothing to scroll
      }, 600);
    }
    await p.evaluate(() => scrollTo(0, 0));
    await measure("back to the overview", async () => { await p.click("#back"); await p.waitForSelector("#av", { state: "hidden" }); }, 1200);
  }
  {
    // Zooming into a full floor storage's floor view, and back (BA:5).
    const fa = p.locator('#planwrap [data-fv="A"] .p-store');
    await fa.scrollIntoViewIfNeeded(); const box = await fa.boundingBox();
    const x = box.x + 8, y = box.y + box.height - 8;
    await measure("zooming into Floor A (30 loads)", async () => {
      await tap(x, y);
      await p.waitForSelector("#fv:not([hidden])");
    }, 1500);
    await p.evaluate(() => scrollTo(0, 0));
    await measure("back out of Floor A", async () => { await p.click("#fvBack"); await p.waitForSelector("#fv", { state: "hidden" }); }, 1200);
  }
  {
    // Zooming into Shelf 1's shelf view, and back (BA:6a): tapped in its middle.
    const sh = p.locator('#planwrap [data-sv="S1"] .p-shelf');
    await sh.scrollIntoViewIfNeeded(); const box = await sh.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await measure("zooming into Shelf 1", async () => {
      await tap(x, y);
      await p.waitForSelector("#av:not([hidden])");
    }, 1500);
    await p.evaluate(() => scrollTo(0, 0));
    await measure("back out of Shelf 1", async () => { await p.click("#back"); await p.waitForSelector("#av", { state: "hidden" }); }, 1200);
  }
  await measure("showing a pin (search)", async () => {
    await p.click("#q"); await p.keyboard.type("6003", { delay: 60 }); await p.waitForSelector('#res [data-item="pin3"]', { timeout: 5000 }).catch(() => {});
    await p.click('#res [data-item="pin3"]').catch(() => {}); await p.waitForTimeout(600);
    await p.click('#pinbar [data-pinact="whole"]').catch(() => {}); await p.waitForTimeout(400);
  }, 900);
  await p.fill("#q", ""); await p.keyboard.press("Escape").catch(() => {});
  await measure("typing a search", async () => { await p.click("#q"); await p.keyboard.type("4212", { delay: 120 }); });
  await p.fill("#q", ""); await p.keyboard.press("Escape").catch(() => {});
  await measure("opening and closing Scan", async () => {
    await p.click((await p.isVisible("#scanTop")) ? "#scanTop" : "#scanFab"); await p.waitForSelector("#scan:not([hidden])"); await p.waitForTimeout(500);
    await p.click("#scanClose");
  }, 900);
  await measure("switching the lights", async () => { await p.click("#lightBtn"); await p.waitForTimeout(500); await p.click("#lightBtn"); }, 900);
  // How-to clips on Help (QA wave 4, 4B): five drawings playing on a loop (SVG, drawn on the main thread), the page
  // still. Its last column is how many of their movements were running, so a clip that stopped measures nothing.
  await p.click("#acct"); await p.click("#acctHelp"); await p.waitForSelector("#helpPage:not([hidden])");
  await measure("the how-to clips playing", async () => { await p.waitForTimeout(2500); return p.evaluate(() => document.getElementById("clips").getAnimations({ subtree: true }).filter(a => a.playState === "running").length); });
  await p.click("#helpBack"); await p.waitForSelector("#settings", { state: "hidden" });
  {
    // The 3D view (2026-12-16): opened (its code fetched, not measured), then turned by a finger or mouse drag.
    await p.evaluate(() => scrollTo(0, 0));
    await p.click("#open3d");
    await p.waitForFunction(() => window.__app.v3d() && window.__app.v3d().count() > 0, null, { timeout: 20000 });
    await p.waitForTimeout(500);
    await measure("turning the 3D view", () => turn("#v3d canvas"), 900);
    // QA item 20: a rack side tapped, then Walk into: the camera glides in to it and the 3D view fades over its aisle.
    await p.click("#v3dDown"); await p.waitForTimeout(400);
    // Rack 4 is at the bottom of the model: on a phone it can sit under the Scan bar, so the page is scrolled to bring
    // it up first (as a person would), or the tap lands on the bar.
    let r = await p.evaluate(() => window.__app.v3d().screenOf("face:R4w"));
    if (await p.evaluate(({ x, y }) => !document.elementFromPoint(x, y)?.closest("#v3d canvas"), r)) {
      await p.evaluate(y => scrollBy(0, y - innerHeight / 2), r.y); await p.waitForTimeout(300);
      r = await p.evaluate(() => window.__app.v3d().screenOf("face:R4w"));
    }
    // Measured on its own, to the end: the pin's first drawing froze it, and could run on into the glide (2026-12-24).
    await measure("tapping a rack side in 3D", async () => { await p.mouse.click(r.x, r.y); await p.waitForSelector("#v3dChip:not([hidden])"); });
    await measure("gliding from 3D into a rack side", async () => { await p.click("#v3dOpen"); await p.waitForSelector("#v3d", { state: "hidden" }); });
    await p.click("#back"); await p.waitForSelector("#ov:not([hidden])");
  }
  {
    // The 3D truck (TP:2): Floor A's 30 loads in a 53 ft trailer, turned. The last column is how many frames it drew.
    await p.click("#pickOv");
    await p.fill("#pickIn", Array.from({ length: 30 }, (_, k) => "Floor " + (5000 + k)).join(", ")); await p.click('#pickAdd [type="submit"]');
    await p.click('[data-pk="truck"]'); await p.click("#tkTruckBtn"); await p.click('[data-tpick="trailer53"]');
    await p.waitForFunction(() => window.__app.truck3d()?.count() > 10, null, { timeout: 20000 });
    await p.waitForTimeout(500);
    const frames = () => p.evaluate(() => window.__app.truck3d().frames());
    await measure("turning the 3D truck", async () => { const a = await frames(); await turn("#tk3dStage canvas"); return await frames() - a; }, 900);
    // An item dragged along the floor by hand (TP:7), with 60 in the truck. The last column is how far it went, in pixels.
    await p.click('#truck [data-close="truck"]'); p.once("dialog", d => d.accept()); await p.click('[data-pk="clear"]');
    await p.fill("#pickIn", "Truck load"); await p.click('#pickAdd [type="submit"]'); await p.click('[data-pk="truck"]');
    await p.waitForFunction(() => window.__app.truck3d()?.count() === 60, null, { timeout: 20000 });
    await p.click("#tkMove"); await p.locator("#tkOrder [data-tload]").last().click(); await p.evaluate(() => { document.querySelector("#truck").scrollTop = 0; });
    await p.waitForTimeout(700);
    const where = x => p.evaluate(x => window.__app.truck3d().screenOf(document.querySelector('#tkOrder [aria-pressed="true"]').dataset.tload, x), x);
    await measure("dragging an item in the 3D truck", async () => {
      const a = await where(0), b = await where(50), n = 50, at = k => { const s = Math.sin((k / n) * Math.PI * 2.5); return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s }; };
      const go = (type, k) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [at(k)] });
      if (touch) await go("touchStart", 0); else { await p.mouse.move(a.x, a.y); await p.mouse.down(); }
      for (let k = 1; k <= n; k++) { if (touch) await go("touchMove", k); else await p.mouse.move(at(k).x, at(k).y); await p.waitForTimeout(16); }
      if (touch) await go("touchEnd"); else await p.mouse.up();
      const c = await where(0); return Math.round(Math.hypot(c.x - a.x, c.y - a.y));
    }, 900);
    await p.keyboard.press("Escape"); await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
  }

  console.log(`\n${name}`);
  console.log("  " + "what".padEnd(32) + "fps".padStart(5) + "  on time".padStart(9) + "  missed".padStart(8) + "  p95 ms".padStart(8) + "  worst ms".padStart(10) + "  long tasks (longest ms)  scrolled px");
  for (const r of results) console.log("  " + r.label.padEnd(32) + String(r.fps).padStart(5) + `${r.smooth}%`.padStart(9) + String(r.missed).padStart(8) + String(r.p95).padStart(8) + String(r.worst).padStart(10) + `  ${r.longTasks} (${r.longest})`.padEnd(25) + (r.moved == null ? "" : Math.round(r.moved)));
  await b.close();
  return results;
}

// A shared machine can stall for a moment on its own. If any step misses, that device is run twice more and each step is
// judged on its middle run: a freeze in one run doesn't fail it, jank in two of the three does. (All the frames used to be
// judged together, but one 300 ms freeze sank a step even with every other frame on time: 2026-12-24.) With no graphics
// chip the page waits for the picture of each 3D frame (ReadPixels), so there a stall shows as one long task.
const REPORT_ONLY_RUN = { "Desktop 1280×800": ["turning the 3D view", "gliding from 3D into a rack side", "turning the 3D truck", "dragging an item in the 3D truck"] };
async function judged(name, opts) {
  const runs = [await run(name, opts)];
  const missed = r => r.smooth < 95 && !(REPORT_ONLY_RUN[name] || []).includes(r.label);
  if (runs[0].some(missed)) for (const k of [2, 3]) runs.push(await run(`${name}, run ${k} of 3`, opts));
  return runs[0].map((r, i) => {
    const all = runs.map(x => x[i]), by = [...all].sort((a, b) => a.smooth - b.smooth), mid = by[by.length >> 1];
    if (mid.smooth >= 95 && by[0].smooth < 95) console.log(`(one run of 3 only) ${name}: ${r.label} kept ${by[0].smooth}% of frames on time, its worst frame ${by[0].worst} ms`);
    return { ...mid, runs: runs.length, moved: all.some(x => x.moved != null) ? Math.min(...all.filter(x => x.moved != null).map(x => x.moved)) : undefined };
  });
}
const all = {
  desktop: await judged("Desktop 1280×800", { viewport: { width: 1280, height: 800 } }),
  phone: await judged("Phone (iPhone 13 screen, touch)", { ...devices["iPhone 13"] }),
  slowPhone: await run("Phone with the CPU slowed 4× (a mid-range phone)", { ...devices["iPhone 13"] }, 4)
};
// Pass: desktop and phone keep at least 95% of frames on time everywhere, and every scroll really moved.
// The slowed-down phone is reported only: it stands in for an older phone, not a target.
// Turning the 3D view or the 3D truck, dragging in it and gliding out of the 3D view on the desktop are reported only too: this browser has no graphics chip and draws 3D on the CPU,
// where drawing an empty 1280-wide model alone takes about 16 ms a frame. The phone's turn (fewer pixels: at most 1.5 per CSS
// pixel) is judged, and stands in for both (ADR 0019).
const REPORT_ONLY = { desktop: ["turning the 3D view", "gliding from 3D into a rack side", "turning the 3D truck", "dragging an item in the 3D truck"] };
let bad = 0;
for (const k of ["desktop", "phone"]) for (const r of all[k]) {
  if (r.smooth < 95 && (REPORT_ONLY[k] || []).includes(r.label)) { console.log(`(reported only) ${k}: ${r.label} kept ${r.smooth}% of frames on time, drawn without a graphics chip`); continue; }
  if (r.smooth < 95) { bad++; console.log(`FAIL ${k}: ${r.label} kept only ${r.smooth}% of frames on time${r.runs > 1 ? ` in the middle one of ${r.runs} runs` : ""}`); }
  if (r.moved === 0) { bad++; console.log(`FAIL ${k}: ${r.label} didn't move, so it measured nothing`); }
}
console.log(bad ? `\n${bad} problem(s)` : "\nok: 60 fps held on desktop and phone");
if (server) server.close();
process.exit(bad ? 1 : 0);
