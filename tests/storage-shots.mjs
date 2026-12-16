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
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)), PORT = 4333, BASE = `http://localhost:${PORT}/`;
const OUT = process.env.SHOTS || fileURLToPath(new URL("../test-results/storage/", import.meta.url));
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
const now = Date.now(), CUST = ["Ridgeview Builders", "Acme Steel", "Harbor Glass", "Summit Electric", "Pacific Millwork", "Cortez Flooring"];
const items = warehouse().map(([p, d], k) => [p, { ...d, customer: k % 23 === 0 ? undefined : CUST[(k * 7) % 6], addedAt: now - ((k * 37) % 95) * 864e5 - 3600e3, ...(k % 5 ? { weight: 80 + ((k * 53) % 900) } : {}) }]);
await putMany(items);
const browser = await chromium.launch();
for (const [kind, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", { ...devices["Pixel 7"] }], ["phone-day", { ...devices["Pixel 7"] }]]) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: "block" });
  if (kind === "phone-day") await ctx.addInitScript(() => localStorage.setItem("ns-theme", "day"));
  const page = await ctx.newPage();
  page.on("pageerror", e => console.log("ERROR", e.message));
  page.on("console", m => m.type() === "error" && console.log("CONSOLE", m.text()));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(() => window.__testSignIn("sam@example.com", "Sam Rivera"));
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.click("#acct");
  await page.screenshot({ path: `${OUT}${kind}-menu.png` });
  await page.click("#acctStore");
  await page.waitForSelector("#storePage:not([hidden])");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${kind}-report.png` });
  await page.click('[data-stcust="Acme Steel"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}${kind}-open.png` });
  const over = await page.evaluate(() => [...document.querySelectorAll("#storePage *")].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest(".tblwrap")).length);
  const wrap = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(kind, "off screen:", over, "table", wrap, "hash", await page.evaluate(() => location.hash));
  await ctx.close();
}
await browser.close();
server.close();
