// Screenshots of the raised map (3D) and the Lights slider, on the emulator build, for a look before tests. Not a test:
//   npm run build:emu && firebase emulators:exec --only auth,firestore --project demo-warehouse "node tests/tilt-shots.mjs"
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, putMany, warehouse } from "./seed.mjs";
import { codeFor } from "../src/model.js";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)), PORT = 4332, BASE = `http://localhost:${PORT}/`;
const OUT = process.env.SHOTS || fileURLToPath(new URL("../test-results/tilt/", import.meta.url));
mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));
await clearAll(); await clearAuth();
await allow("sam@example.com", { admin: true });
// The warehouse, and a few made-up items on shelves 3 and 4 (the seed fills racks only).
const now = Date.now(), shelf = [];
[["S3", "f", 0], ["S3", "f", 40], ["S3", "f", 90], ["TS", "b", 0], ["TS", "b", 60], ["TS", "b", 200], ["TS", "b", 300]].forEach(([rack, side, at], k) =>
  ["l1", "l2", "l3"].slice(0, 1 + (k % 3)).forEach((level, j) => {
    const n = 9000 + k * 4 + j;
    shelf.push([`items/shelf${n}`, { code: codeFor(n), job: "Job " + n, po: "PO-" + n, type: "box", l: 24, w: 30, h: 10 + ((k + j) % 3) * 3, rack, side, level, at, flag: false, by: "Sam R.", t: now - 6e5, addedAt: now - 864e5, note: "", status: "stored" }]);
  }),
);
// Ten loads in floor storage A, every fourth stacked on the one before.
const floor = Array.from({ length: 10 }, (_, k) => [`items/fl${k}`, { code: codeFor(9500 + k), customer: "Test Builders", job: "Floor " + k, po: "", type: k % 3 ? "pallet" : "crate", l: 40 + (k % 3) * 8, w: 48, h: 30 + (k % 4) * 12, rack: null, floor: "A", stacked: k % 4 === 3 || undefined, flag: k === 5, by: "Lee K.", note: "", t: now - k * 1000, addedAt: now - k * 1000, addedBy: "sam@example.com", status: "stored" }]).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined))]);
// Two loads On the floor – other, pinned in walkways (one in each half of the building).
const pins = [[0, 230, 560], [1, 820, 480]].map(([k, x, y]) => [`items/pin${k}`, { code: codeFor(9600 + k), customer: "Test Builders", job: "Pinned " + k, po: "", type: k ? "crate" : "pallet", l: 48, w: 40, h: 50, rack: null, floor: "OTHER", floorNote: "in the walkway", pin: { x, y }, flag: false, by: "Lee K.", note: "", t: now, addedAt: now, addedBy: "sam@example.com", status: "stored" }]);
await putMany([...warehouse(), ...shelf, ...floor, ...pins]);
const browser = await chromium.launch();
for (const lights of ["night", "day"]) for (const [kind, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", { ...devices["Pixel 7"] }]]) for (const tilt of ["3d", "flat"]) {
  if (tilt === "flat" && lights === "day") continue;
  const ctx = await browser.newContext({ ...opts, serviceWorkers: "block" });
  await ctx.addInitScript(([l, t]) => { localStorage.setItem("ns-theme", l); if (t === "flat") localStorage.setItem("ns-tilt", "flat"); }, [lights, tilt]);
  const page = await ctx.newPage();
  page.on("pageerror", e => console.log("ERROR", e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(() => window.__testSignIn("sam@example.com", "Sam Rivera"));
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}${lights}-${kind}-${tilt}.png` });
  await page.locator("#planwrap").screenshot({ path: `${OUT}${lights}-${kind}-${tilt}-map.png` });
  await ctx.close();
  console.log("shot", lights, kind, tilt);
}
await browser.close();
server.close();
