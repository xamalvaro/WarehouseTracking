// Screenshots of every theme in night and day (SU:2c mockups), on the emulator build. Not a test: run with
//   npm run build:emu && firebase emulators:exec --only auth,firestore --project demo-warehouse "node tests/theme-shots.mjs"
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, putMany, warehouse } from "./seed.mjs";
import { THEMES } from "../src/company.js";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)), PORT = 4331, BASE = `http://localhost:${PORT}/`;
const OUT = process.env.SHOTS || fileURLToPath(new URL("../test-results/themes/", import.meta.url));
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
await putMany(warehouse());
const browser = await chromium.launch();
for (const lights of ["night", "day"]) for (const { id } of THEMES) for (const [kind, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", { ...devices["iPhone 13"] }]]) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: "block" });
  await ctx.addInitScript(([l, t]) => { localStorage.setItem("ns-theme", l); localStorage.setItem("ns-mytheme", t); }, [lights, id]);
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(() => window.__testSignIn("sam@example.com", "Sam Rivera"));
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}${id}-${lights}-${kind}-map.png` });
  // The theme pickers, with the search list open on top for the chips and highlighted matches.
  await page.locator("#myThemeCard").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${id}-${lights}-${kind}-pickers.png` });
  await ctx.close();
  console.log("shot", id, lights, kind);
}
await browser.close();
server.close();
