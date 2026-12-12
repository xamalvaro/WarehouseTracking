// A new customer's copy (SU:2a, ADR 0015): built with no built-in plan, against the emulators, in a real browser.
// Every screen works with only the walls and no racks, and nothing of GK's shows. Short on purpose: the long checks
// (tests/e2e.mjs) run on GK's copy.
// Run with:  npm run test:copy      (builds dist-copy as a made-up company's copy first)
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, put, get } from "./seed.mjs";
import { codeFor, toDoc } from "../src/model.js";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const DIST = new URL("../dist-copy/", import.meta.url).pathname, PORT = 4331, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || new URL("../test-results/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
// The made-up company this copy is built for (package.json, test:copy). Never a real customer's name (standard 2).
const NAME = "Example Storage Co";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end("not found"); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", "cache-control": "no-cache" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };

const browser = await chromium.launch();
async function person(email, name, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; dispatchEvent(new Event("afterprint")); }; });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { const url = (m.location() && m.location().url) || ""; if (m.type() === "error" && !/apis\.google\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) errors.push(m.text()); });
  page.on("pageerror", e => errors.push("page error: " + e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(([e, n]) => window.__testSignIn(e, n), [email, name]);
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
  return { ctx, page, errors };
}
// Words of GK's that must never show on another company's copy: its name, tenants, racks' aisle letters on screen.
const GK_WORDS = /GK|JK\b|HumRo|24hrOffice|Rack [1-5]\b|Forklift charging|Truck pickup/;
const pageWords = p => p.evaluate(() => document.title + "\n" + document.body.innerText + "\n" + [...document.querySelectorAll("svg text, svg title")].map(t => t.textContent).join("\n"));

try {
  await clearAll(); await clearAuth();
  await allow("kim@example.com", { admin: true }); await allow("lou@example.com");

  // ---- an admin on a computer opens the new copy for the first time ----
  const kim = await person("kim@example.com", "Kim Admin");
  const P = kim.page;
  ok("a new copy opens the map", await P.evaluate(() => !!(window.__app && window.__app.ready)));
  ok("…its company name at the top and in the sign-in box, nothing of GK's", (await P.textContent(".brand span")) === NAME && (await P.textContent(".gatebrand")) === NAME);
  ok("…the floor plan has the walls only: no racks, shelves, docks, areas or floor storage",
    await P.evaluate(() => document.querySelectorAll("#planwrap [data-rack], #planwrap [data-shelf], #planwrap [data-floor], #planwrap .p-area, #planwrap .p-dock").length === 0));
  ok("the tiles say no rack space rather than a broken number", !/NaN|Infinity/.test(await P.textContent("#tiles")), await P.textContent("#tiles"));
  const words = await pageWords(P);
  ok("…no GK name, tenant, rack or shelf anywhere on the page", !GK_WORDS.test(words), (words.match(GK_WORDS) || [""])[0]);
  ok("…the page's description isn't GK's", !/GK/.test(await P.getAttribute('meta[name="description"]', "content")));
  await P.screenshot({ path: SHOTS + "new-copy-desktop.png" });

  // ---- searching, the space card and filters work with nothing in the warehouse ----
  await P.fill("#q", "pallet"); await P.waitForTimeout(250);
  ok("search finds nothing, without an error", /no|nothing/i.test(await P.textContent("#res")) || (await P.$$("#rlist li")).length === 0);
  await P.fill("#q", ""); await P.press("#q", "Escape");
  // Find a spot and Count with nothing to put things on yet.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm", { timeout: 5000 });
  ok("Find a spot with no racks or shelves says there's no level for it", /No rack or shelf level takes this/.test(await P.textContent("#spotList")), (await P.textContent("#spotList")).slice(0, 120));
  await P.keyboard.press("Escape");
  await P.click("#countOv");
  await P.waitForTimeout(300);
  await P.keyboard.press("Escape");
  ok("…and Count opens, without an error", kim.errors.length === 0, kim.errors.slice(0, 3).join(" | "));

  // ---- Edit floor plan: GK's measured sizes aren't offered; a shelf can be added and saved ----
  await P.click("#editPlan").catch(() => {});
  await until(() => P.isVisible("#edbar"), 5000);
  // The walls are picked by their edge (the back wall, x 500, y 52 on the plan), as in tests/e2e.mjs.
  const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 500 + m.e, m.d * 52 + m.f]; });
  await P.mouse.click(at[0], at[1]);
  await P.waitForTimeout(300);
  ok("Edit floor plan: no 'Use GK's measured sizes' on the walls' panel", (await P.$('[data-ed-act="builtin"]')) === null);
  ok("…the walls' panel is there (real length and width)", await P.isVisible("#edLenFt"));

  // Add a shelf and save: the copy's first place to put items.
  await P.click('#edbar [data-ed-act="add"]');
  await P.click('#edbar [data-ed-add="shelf"]');
  ok("…Add › Shelf names the first shelf Shelf 1", (await P.inputValue("#edName")) === "Shelf 1");
  await P.click('#edbar [data-ed-act="save"]');
  ok("…Save keeps it: the shelf is on the plan and in the database", !!(await until(() => P.evaluate(() => !!document.querySelector("#planwrap [data-sv]")), 8000))
    && !!(await until(async () => ((await get("meta/layout"))?.items || []).some(i => i.kind === "shelf"), 8000)));

  // Find a spot, labels and the Excel export, with no racks.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm", { timeout: 5000 });
  // A 20 × 20 × 10 in box: the new shelf is 24 in deep, its levels 18 in (a guess until checked).
  for (const [n, v] of [["l", "20"], ["w", "20"], ["h", "10"]]) { await P.fill(`#spotForm [name="${n}"]`, v); await P.dispatchEvent(`#spotForm [name="${n}"]`, "input"); }
  await P.waitForTimeout(300);
  ok("Find a spot opens and lists places on the new shelf", /Shelf 1/.test(await P.textContent("#spotList")), (await P.textContent("#spotList")).slice(0, 120));
  await P.keyboard.press("Escape");
  await P.locator("#labels").scrollIntoViewIfNeeded();
  const kinds = await P.$$eval("#labWhat option", o => o.map(x => x.value));
  ok("Print labels offers shelf labels", kinds.includes("shelf"), JSON.stringify(kinds));
  await P.selectOption("#labWhat", "shelf");
  const shelfOpt = await until(async () => (await P.textContent("#labShelf")).trim(), 5000); // drawn once the section is in view
  ok("…Shelf labels lists the new shelf with the first letter, A", shelfOpt === "Shelf 1 · A", String(shelfOpt));
  await P.click("#labPrint");
  ok("…and print", !!(await until(() => P.evaluate(() => window.__printed >= 1), 5000)));
  // An item on the new shelf (made-up customer, standard 2): search finds it, and the export has it.
  await put("items/copy1", toDoc({ code: codeFor(1), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "S1", side: "f", level: "l1", at: 0, flag: false, by: "Kim A.", t: Date.now(), status: "stored" }));
  await until(async () => { await P.fill("#q", "Harbor"); await P.waitForTimeout(250); return /Harbor Lofts/.test(await P.textContent("#res")); }, 8000);
  ok("an item on the new shelf is found by search, on Shelf 1", /Harbor Lofts[\s\S]*Shelf 1/.test(await P.textContent("#res")), (await P.textContent("#res")).slice(0, 160));
  await P.fill("#q", ""); await P.press("#q", "Escape");
  // Export is on Settings (ST:1), opened from the account menu.
  await P.click("#acct"); await P.click("#acctSettings");
  const [dl] = await Promise.all([P.waitForEvent("download", { timeout: 15000 }).catch(() => null), P.click("#xlsxBtn")]);
  ok("Export to Excel (on Settings) gives a file", !!dl && /\.xlsx$/.test(dl.suggestedFilename()));
  await P.click("#setBack");

  // Count and the pick list open with nothing to count or pick.
  await P.click("#countOv");
  await P.waitForTimeout(400);
  ok("Count opens and offers the new shelf", /Shelf 1/.test(await P.evaluate(() => document.body.innerText)));
  await P.keyboard.press("Escape");
  await P.click("#pickOv").catch(() => {});
  await P.waitForTimeout(300);
  await P.keyboard.press("Escape");

  ok("no errors on the admin's computer", kim.errors.length === 0, kim.errors.slice(0, 3).join(" | "));

  // ---- a worker on a phone ----
  const lou = await person("lou@example.com", "Lou Worker", { ...devices["iPhone 13"] });
  ok("a worker's phone opens the new copy", await lou.page.evaluate(() => !!(window.__app && window.__app.ready)));
  const lw = await pageWords(lou.page);
  ok("…nothing of GK's on the phone", !GK_WORDS.test(lw), (lw.match(GK_WORDS) || [""])[0]);
  await lou.page.screenshot({ path: SHOTS + "new-copy-phone.png" });
  ok("no errors on the worker's phone", lou.errors.length === 0, lou.errors.slice(0, 3).join(" | "));
  await kim.ctx.close(); await lou.ctx.close();
} catch (e) {
  fail++; console.log("FAIL the test stopped: " + (e && e.stack || e));
} finally {
  await browser.close(); server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
