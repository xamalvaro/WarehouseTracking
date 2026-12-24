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
import {writeFileSync,mkdirSync} from 'node:fs';import {Worker} from 'node:worker_threads';mkdirSync('diag',{recursive:true});
// The machine watched on its own, apart from the browser: a thread that wakes every 5 ms and notes when it woke late, and the share of time the host took away (steal).
const W=new Worker(`const {parentPort}=require('worker_threads');const fs=require('fs');let l=performance.timeOrigin+performance.now();const g=[],st=[];let ls=0,n=0;setInterval(()=>{const t=performance.timeOrigin+performance.now();if(t-l>30)g.push([t,Math.round(t-l)]);l=t;if(++n%10===0){const s=+fs.readFileSync('/proc/stat','utf8').split('\\n')[0].split(/ +/)[8];if(s-ls>2&&ls)st.push([t,s-ls]);ls=s}},5);parentPort.on('message',()=>parentPort.postMessage([g,st]))`,{eval:true});
const machine=()=>new Promise(o=>{W.once('message',o);W.postMessage(1)});
const PROVE = process.argv.includes("--prove");

await clearAll(); await clearAuth(); await allow("sam@example.com"); await putMany(warehouse());
// A full floor storage (BA:5): 30 loads on Floor A of the built-in plan, every fifth one stacked.
await putMany(Array.from({ length: 30 }, (_, k) => [`items/fload${k}`, { code: "I-F" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Floor " + (5000 + k), po: "", type: k % 3 ? "pallet" : "crate", l: 40 + (k % 4) * 12, w: 48, h: 40, rack: null, floor: "A", stacked: k % 5 === 4 || undefined, flag: k === 7, by: "Lee K.", note: "", t: 1000 + k, status: "stored" }]).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined))]));
// Pinned loads On the floor – other (FP:2): 20 pins in front of the docks and along the walkway by Rack 3, drawn on the
// overview plan in every step below; then a search that zooms the map to one.
{
  const { DEFAULT_LAYOUT, normalize } = await import("../src/layout.js");
  const L = normalize(DEFAULT_LAYOUT).items, D1 = L.find(i => i.id === "D1"), R3 = L.find(i => i.id === "R3");
  await putMany(Array.from({ length: 20 }, (_, k) => [`items/pin${k}`, { code: "I-P" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Pinned " + (6000 + k), po: "", type: "pallet", l: 48, w: 40, h: 40, rack: null, floor: "OTHER", floorNote: "by Dock 1", seenAt: Date.now(), flag: false, by: "Sam R.", t: Date.now() - k, status: "stored", pin: k < 10 ? { x: D1.x + k * 12, y: D1.y - 20 } : { x: R3.x - 15, y: R3.y + (k - 10) * 25 + 20 } }]));
}

const RECORDER = () => {
  window.__rec = { on: false, fr: [], lt: [] };
  new PerformanceObserver(l => { if (window.__rec.on) for (const e of l.getEntries()) (window.__rec.lt.push(e.duration), (window.__rec.at ||= []).push([Math.round(e.startTime + performance.timeOrigin), Math.round(e.duration)])); }).observe({ type: "longtask", buffered: false });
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
    const T3 = /3D/.test(label); if (T3) await b.startTracing(p, { categories: ['devtools.timeline','v8','gpu','toplevel','disabled-by-default-v8.gc'] });
    await p.evaluate(() => { window.__rec.fr = []; window.__rec.lt = []; window.__rec.on = true; });
    const moved = await fn(); await p.waitForTimeout(settle);
    const r = await p.evaluate(() => { window.__rec.on = false; return { fr: window.__rec.fr, lt: window.__rec.lt }; });
    const tr = T3 ? (await b.stopTracing()).toString() : '{"traceEvents":[]}';
 const hit=(await p.evaluate(()=>{const a=window.__rec.at||[];window.__rec.at=[];return a})).filter(e=>e[1]>(+process.env.MIN||150));
 if(hit.length){console.log('HIT',name,label,'page age',Math.round((await p.evaluate(()=>performance.now()))/1000)+'s');const [gaps,steal]=await machine();const j=JSON.parse(tr).traceEvents;const nm={},pn={};j.forEach(e=>{if(e.name==='thread_name')nm[e.pid+':'+e.tid]=e.args.name;if(e.name==='process_name')pn[e.pid]=e.args.name});
  for(const [t,d] of hit){console.log('  FREEZE',d+'ms','machine woke late:',JSON.stringify(gaps.filter(x=>x[0]>t-50&&x[0]-x[1]<t+d+50).map(x=>[Math.round(x[0]-t),x[1]])),'steal ticks:',JSON.stringify(steal.filter(x=>x[0]>t-50&&x[0]<t+d+100).map(x=>[Math.round(x[0]-t),x[1]])));
   const main=j.filter(e=>e.ph==='X'&&nm[e.pid+':'+e.tid]==='CrRendererMain'&&e.dur>d*700).sort((x,y)=>Math.abs(x.dur/1000-d)-Math.abs(y.dur/1000-d))[0];if(!main)continue;
   const s0=main.ts,s1=main.ts+main.dur;const big=j.filter(e=>e.ph==='X'&&e.dur>8000&&e.ts<s1&&e.ts+e.dur>s0).sort((x,y)=>y.dur-x.dur).slice(0,30);
   for(const e of big)console.log('    @'+((e.ts-s0)/1000).toFixed(0),(e.dur/1000).toFixed(0)+'ms cpu',((e.tdur||0)/1000).toFixed(0),(pn[e.pid]||'')+'/'+(nm[e.pid+':'+e.tid]||''),e.name,JSON.stringify(e.args).slice(0,160))}
}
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
    await p.mouse.click(r.x, r.y); await p.waitForSelector("#v3dChip:not([hidden])");
    await measure("gliding from 3D into a rack side", async () => { await p.click("#v3dOpen"); await p.waitForSelector("#v3d", { state: "hidden" }); });
    await p.click("#back"); await p.waitForSelector("#ov:not([hidden])");
  }
  {
    // The 3D truck (TP:2): Floor A's 30 loads in a 53 ft trailer, turned. The last column is how many frames it drew.
    await p.click("#pickOv");
    await p.fill("#pickIn", Array.from({ length: 30 }, (_, k) => "Floor " + (5000 + k)).join(", ")); await p.click('#pickAdd [type="submit"]');
    await p.click('[data-pk="truck"]'); await p.click('[data-truck="trailer53"]');
    await p.waitForFunction(() => window.__app.truck3d()?.count() > 10, null, { timeout: 20000 });
    await p.waitForTimeout(500);
    const frames = () => p.evaluate(() => window.__app.truck3d().frames());
    await measure("turning the 3D truck", async () => { const a = await frames(); await turn("#tk3dStage canvas"); return await frames() - a; }, 900);
    await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
  }

  console.log(`\n${name}`);
  console.log("  " + "what".padEnd(32) + "fps".padStart(5) + "  on time".padStart(9) + "  missed".padStart(8) + "  p95 ms".padStart(8) + "  worst ms".padStart(10) + "  long tasks (longest ms)  scrolled px");
  for (const r of results) console.log("  " + r.label.padEnd(32) + String(r.fps).padStart(5) + `${r.smooth}%`.padStart(9) + String(r.missed).padStart(8) + String(r.p95).padStart(8) + String(r.worst).padStart(10) + `  ${r.longTasks} (${r.longest})`.padEnd(25) + (r.moved == null ? "" : Math.round(r.moved)));
  await b.close();
  return results;
}

// A shared machine can stall for a moment on its own. If any step misses, run that device again (up to 3 runs)
// and judge each step on all its frames together: a one-off hiccup averages out, jank that happens every run doesn't.
const REPORT_ONLY_RUN = { "Desktop 1280×800": ["turning the 3D view", "gliding from 3D into a rack side", "turning the 3D truck"] };
async function judged(name, opts) {
  const runs = [await run(name, opts)];
  while (runs.length < 3 && runs[runs.length - 1].some(r => r.smooth < 95 && !(REPORT_ONLY_RUN[name] || []).includes(r.label))) runs.push(await run(`${name}, run ${runs.length + 1} of up to 3`, opts));
  return runs[0].map((r, i) => {
    const all = runs.map(x => x[i]), n = all.reduce((a, x) => a + x.n, 0), missed = all.reduce((a, x) => a + x.missed, 0);
    return { ...r, runs: runs.length, missed, smooth: Math.floor(n / (n + missed) * 100), moved: all.some(x => x.moved != null) ? Math.min(...all.filter(x => x.moved != null).map(x => x.moved)) : undefined };
  });
}
const endAt = Date.now() + (+process.env.SECS || 60) * 1000; let done = 0;
while (Date.now() < endAt) { const ph = done % 2; const r = await run(ph ? 'phone' : 'desktop', ph ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 800 } }); done++; }
{ const [g, st] = await machine(); console.log('DEVICE RUNS', done, 'machine late over 100 ms', JSON.stringify(g.filter(x => x[1] > 100).map(x => x[1])), 'steal', st.length); }
process.exit(0);
