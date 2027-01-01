// What every part of the browser test uses: the page's little web server, signing a person in, ok() and the shared
// ways to tap, search and measure. Loaded once, so its counts and its browser are the same for every part.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { CLOSED_STREAM, COMMIT, REFUSED, RETRIED } from "../emulator-400s.mjs";
import { normalize } from "../../src/layout.js";
import { SKETCH_LAYOUT } from "../sketch-plan.mjs";
import { readXlsx, values } from "../xlsx-read.mjs";

// GK's plan as drawn by eye before BA:5a: a sketch floor plan, as live sites saved before BA:5a still have. The checks
// of editing by dragging (corners too) and of BA:1 to BA:4c's square feet run on it; BA:5a's on the built-in plan.
const SKETCH = normalize(SKETCH_LAYOUT).items;

const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch (e) { console.error("Playwright is missing: run npm install, then npx playwright install chromium"); process.exit(2); }
const { chromium, devices } = pw;
const DIST = fileURLToPath(new URL("../../dist-emu/", import.meta.url)), PORT = 4330, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../../test-results/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
// Settings (ST:1): opened through the account menu, left with ‹ Map. Each section that opens it is left on the map
// again by sectionClean.
// On a phone Settings opens as a list of its sections (visual 16): sec ("phone", "company", "people", "billing", "data")
// opens that one there; wider, every section shows and sec changes nothing.
async function toSettings(page, sec) {
  if (!(await page.isVisible("#setMain"))) {
    await page.click("#acct");
    await page.click("#acctSettings");
    await page.waitForSelector("#setMain:not([hidden])", { timeout: 5000 });
  }
  // An admin's section shows in the list once the phone has heard they are one.
  if (sec && (await page.isVisible("#setList")) && (await page.waitForSelector(`#setList [data-setsec="${sec}"]:not([hidden])`, { timeout: 8000 }).catch(() => null))) {
    await page.click(`#setList [data-setsec="${sec}"]`);
    await page.waitForSelector(`#set-${sec}.on`, { timeout: 5000 });
  }
}
// Scanning info (how scanning works, and Print labels): the same layer as Settings, its other page.
async function toScanInfo(page) {
  if (!(await page.isVisible("#scanPage"))) {
    await page.click("#acct");
    await page.click("#acctScan");
    await page.waitForSelector("#scanPage:not([hidden])", { timeout: 5000 });
  }
  await page.locator("#labels > .card").scrollIntoViewIfNeeded();
}
async function toMap(page) {
  if (!(await page.isVisible("#settings").catch(() => false))) return;
  // A section of Settings open on a phone: ‹ Settings first, back to the list.
  if (await page.isVisible("#setUp")) {
    await page.click("#setUp");
    await page.waitForSelector("#setList", { timeout: 5000 });
  }
  await page.click("#settings .setin:not([hidden]) .avtop .btn:visible"); // that page's ‹ Map
  await page.waitForSelector("#settings", { state: "hidden", timeout: 5000 });
}
// Export to Excel: press the button, read the downloaded file back (tests/xlsx-read.mjs).
exportXlsx.n = 0;
async function exportXlsx(page) {
  const was = await page.isVisible("#settings");
  await toSettings(page, "data");
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.click("#xlsxBtn")]);
  if (!was) await toMap(page);
  await dl.saveAs(`${SHOTS}export-${++exportXlsx.n}.xlsx`); // kept with the screenshots, to open by hand
  const book = readXlsx(readFileSync(await dl.path()));
  return { name: dl.suggestedFilename(), sheet: n => values(book.sheets.find(s => s.name === n)), names: book.sheets.map(s => s.name) };
}
const MUT = (process.argv.find(a => a.startsWith("--mutate=")) || "").slice(9);

// ---- a tiny web server for dist-emu; /sw.js can be changed on the fly to test updates ----
let swExtra = "";
const setSwExtra = js => { swExtra = js; };
// Cache headers come from firebase.json, the same rules the live site is served with.
const HOSTING = JSON.parse(readFileSync(new URL("../../firebase.json", import.meta.url), "utf8")).hosting;
if (MUT === "swcache") HOSTING.headers.forEach(h => h.headers.forEach(x => { if (x.value === "no-cache") x.value = "public, max-age=600"; }));
// Firebase-style globs: ** any folders, * one name, @(a|b) one of.
const globRe = g => new RegExp("^" + g.split(/(\*\*\/|\*\*|\*|@\([^)]*\))/).map(t =>
  t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t.startsWith("@(") ? "(?:" + t.slice(2, -1) + ")" : t.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("") + "$");
// The browser policy only reports on the live site. Here it is enforced (the emulators added), so a screen it would stop
// fails its own check before the policy is ever switched on.
const headerFor = (paths, key) => { let v = ""; for (const h of HOSTING.headers) if (paths.some(p => globRe(h.source).test(p))) for (const x of h.headers) if (x.key.toLowerCase() === key) v = x.value; return v; };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  const asked = decodeURIComponent(new URL(q.url, BASE).pathname);
  let p = asked; if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end("not found"); }
  let body = readFileSync(f);
  if (p === "/sw.js") body = body.toString() + swExtra;
  const cc = headerFor([asked, p], "cache-control"), policy = headerFor([asked, p], "content-security-policy-report-only");
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", ...(cc ? { "cache-control": cc } : {}), ...(policy ? { "content-security-policy": policy.replace("connect-src", "connect-src http://127.0.0.1:*") } : {}) });
  r.end(body);
});
await new Promise(ok => server.listen(PORT, ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 120)); } };
// An item's details keep Edit details, Find a spot, Delete item and the rest under More (UX 8): opened first, once.
const openMore = async p => { if ((await p.isVisible('#side [data-act="more"]')) && (await p.isHidden("#itemMore"))) await p.click('#side [data-act="more"]'); };
const editDetails = async (p, o) => { await openMore(p); await p.click('#side [data-act="details"]', o); };
const OFFLINE_NOISE = /Could not reach Cloud Firestore|ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR|WebChannelConnection|transport errored|Failed to load resource/i;

const browser = await chromium.launch();
// One person on one device: signs in through the emulator and waits for the map.
async function person(email, name, ctxOpts = {}, { signIn = true, tour = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  // Retro 2026-12-09 (BA:5a): an SVG size that goes negative or isn't a number, even for a moment (the walls were
  // drawn at a negative height while "200" was typed), is noted and fails the section's check.
  await ctx.addInitScript(() => {
    window.__badSvg = [];
    const SIZES = ["width", "height", "r", "rx", "ry"];
    const look = el => {
      if (!(el instanceof SVGElement)) return;
      for (const a of SIZES) {
        const v = el.getAttribute(a);
        if (v !== null && v !== "" && !/%$/.test(v) && !(parseFloat(v) >= 0)) window.__badSvg.push(`<${el.tagName} ${el.getAttribute("class") || el.dataset.ed || ""}> ${a}="${v}"`);
      }
    };
    new MutationObserver(rs => {
      for (const r of rs) {
        if (r.type === "attributes") look(r.target);
        else for (const n of r.addedNodes) if (n.nodeType === 1) { look(n); if (n.querySelectorAll) n.querySelectorAll("[width],[height],[r],[rx],[ry]").forEach(look); }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: SIZES });
  });
  await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; window.__printedHtml = document.getElementById("printArea")?.innerHTML || ""; dispatchEvent(new Event("afterprint")); /* like a real browser once its print dialog closes */ }; window.confirm = () => true; });
  const page = await ctx.newPage();
  const errors = [];
  // Sign-in preloads Google's script from apis.google.com; this test machine can't reach it (the live site can).
  page.on("console", m => { const url = (m.location() && m.location().url) || ""; // An invalid SVG attribute is only a console warning in some browsers: counted as an error (retro 2026-12-09).
  if ((m.type() === "error" || (m.type() === "warning" && /attribute|<(svg|rect|path|text|line|circle|polygon|g)\b/i.test(m.text()))) && !(page.__offline && OFFLINE_NOISE.test(m.text())) && !/apis\.google\.com|fonts\.(googleapis|gstatic)\.com/.test(url) && !CLOSED_STREAM.test(url) && !(COMMIT.test(url) && /status of (400|409)/.test(m.text()))) errors.push(m.text() + " @ " + url); });
  page.on("pageerror", e => errors.push("page error: " + e.message));
  // A write the database emulator refuses as malformed (400 on :commit) has shown up now and then (P5, ticket 3):
  // say which write it was, so the cause can be found when it happens again.
  page.on("response", async r => {
    // A listen channel refused has failed "no errors in the console" once (2026-12-24, sideways, just back from offline):
    // the emulator's own words go in the log, so the cause can be found when it happens again.
    if (r.status() === 400 && /Firestore\/Listen\/channel/.test(r.url())) console.log("   (listen channel refused: " + (await r.text().catch(() => "")).slice(0, 200) + ")");
    if (!REFUSED.includes(r.status()) || !COMMIT.test(r.url())) return;
    const sent = String(r.request().postData() || ""), body = await r.text().catch(() => "");
    if (!RETRIED(body, sent)) errors.push("refused write: " + sent.slice(0, 600) + " -> " + body.slice(0, 200));
  });
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  if (signIn) {
    await page.evaluate(([e, n, tour]) => window.__testSignIn(e, n, { tour }), [email, name, tour]);
    await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  }
  return { ctx, page, errors };
}
const typeCode = async (p, c) => { await p.fill("#codeIn", c); await p.press("#codeIn", "Enter"); };
const openScan = async p => { if (await p.isHidden("#scan")) await p.click((await p.isVisible("#scanTop")) ? "#scanTop" : "#scanFab"); await p.waitForSelector("#scan:not([hidden])"); };
const closeScan = async p => { if (await p.isVisible("#scan")) await p.click("#scanClose"); };
const search = async (p, q) => { await p.fill("#q", q); await p.waitForTimeout(250); return p.textContent("#res"); };
const clearSearch = async p => { await p.fill("#q", ""); await p.press("#q", "Escape"); };
// Opens the search list with its filters, as a tap on the search box does (retro 2026-12-10, BA:5b): Escape leaves the
// cursor in the box, and a tap on a box that already has it opens nothing, so out of it first. Every tap on the search
// box goes through here (tests/unit/ refuses one on its own).
const openList = async p => { await p.evaluate(() => document.querySelector("#q").blur()); await p.click("#q"); await p.waitForSelector("#res:not([hidden])", { timeout: 5000 }).catch(() => {}); };
// Words on the overview plan under see-through shading drawn after them (standard 21, retro 2026-12-10, BA:5b): shading
// ignores taps, so what's on screen at a word's middle can't catch it. Lists each word that a later .p-free or .p-gap
// overlaps on screen.
const wordsUnderShading = p => p.evaluate(() => {
  const shade = [...document.querySelectorAll("#planwrap .p-free, #planwrap .p-gap")].map(f => [f, f.getBoundingClientRect()]);
  return [...document.querySelectorAll("#planwrap text")].flatMap(t => {
    const r = t.getBoundingClientRect();
    if (!r.width) return [];
    return shade.filter(([f, b]) => (t.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top).map(() => t.textContent);
  });
});
const tiles = p => p.textContent("#tiles");
// Tap targets (standard 10): every element matching sel, measured on screen once the page's animations have finished.
// A pop-up still scaling in reads small half way (retro 2026-12-09); a target shrunk for good is still caught. Every
// 44 px check goes through here (tests/unit/ refuses one that measures on its own).
const tapSizes = (p, sel) => p.evaluate(async sel => {
  const ends = document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}));
  await Promise.race([Promise.all(ends), new Promise(r => setTimeout(r, 2000))]);
  return [...document.querySelectorAll(sel)].map(e => { const b = e.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), what: e.name || e.getAttribute("data-ed") || e.textContent.trim().slice(0, 24) || e.className.baseVal || e.className }; });
}, sel);
// An item on a rack side in view (retro 2026-12-10, P6): drawn, its rack side visible, a real size, and within the
// scroller from side to side. A hidden screen measures 0 × 0 and used to pass. Every such check goes through here
// (tests/unit/ refuses one that measures on its own).
const itemInView = (p, id) => p.evaluate(id => {
  const sc = document.querySelector("#scroller"), g = sc && sc.querySelector(`.it[data-id="${id}"]`);
  if (!g || !sc.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const b = g.getBoundingClientRect(), s = sc.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && s.width > 0 && b.left >= s.left - 2 && b.right <= s.right + 2;
}, id);
const tall44 = s => s.length > 0 && s.every(x => x.h >= 43.5); // at least 44 px tall
const big44 = s => s.length > 0 && s.every(x => x.w >= 43.5 && x.h >= 43.5); // at least 44 px both ways
// Standard 22: a box the app gives the cursor while scanning refuses a label's code (a scanner gun types into it and
// presses Enter). Types a label's code into the box in `root`, then Enter: it must be refused, and the box emptied.
const refusesLabel = async (p, root, code) => {
  await p.fill(`${root} [name="floorNote"]`, code);
  await p.press(`${root} [name="floorNote"]`, "Enter");
  return /That's a label, not where it is/.test(await p.textContent(root)) && (await p.inputValue(`${root} [name="floorNote"]`)) === "";
};

const nsText = p => p.textContent("#nsList").catch(() => "");

// Shelf helpers (BA:6a, BA:6b): back to the overview, and a shelf opened by tapping it on the plan.
const shelfTxt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
const settle = p => p.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
const toOverview = async p => {
  if (await p.isVisible("#res")) await clearSearch(p);
  if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); await settle(p); }
};
// Tapped where a person would: on the shelf, in the middle of the screen.
// A tap that didn't open the shelf view (the plan redrawn or still sliding under it: CI, PR 124) is tried again, up to
// 3 times, so the checks after it test the shelf view and not a missed tap.
const openShelf = async (p, id) => {
  for (let k = 0; k < 3; k++) { await openShelfOnce(p, id); if (await p.isVisible("#av")) return; }
};
const openShelfOnce = async (p, id) => {
  await toOverview(p);
  await until(() => p.evaluate(id => !!document.querySelector(`#planwrap [data-sv="${id}"]`), id));
  // A floor plan just saved (put) may still arrive and redraw the plan: wait until the shelf stays where it is for
  // half a second, or the tap lands on whatever is drawn there next (CI, PR 39: it opened Aisle A instead).
  const at = () => p.evaluate(id => { const r = document.querySelector(`#planwrap [data-sv="${id}"] .p-shelf`)?.getBoundingClientRect(); return r ? [r.left + scrollX, r.top + scrollY, r.width, r.height].map(Math.round).join() : ""; }, id);
  await until(async () => { const a = await at(); await p.waitForTimeout(500); return a && a === (await at()); }, 8000);
  const g = await p.evaluate(id => { const el = document.querySelector(`#planwrap [data-sv="${id}"] .p-shelf`); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, e = document.elementFromPoint(x, y); return [x, y, e && !e.closest(`[data-sv="${id}"]`) ? e.outerHTML.slice(0, 100) : ""]; }, id);
  if (g[2]) console.log("   (the shelf is covered where it's tapped: " + g[2] + ")");
  await p.mouse.click(g[0], g[1]);
  await p.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
  await settle(p);
};

export {
  SKETCH, devices, DIST, BASE, SHOTS, toSettings, toScanInfo, toMap, exportXlsx, setSwExtra, server, pass, fail, ok,
  until, openMore, editDetails, OFFLINE_NOISE, browser, person, typeCode, openScan, closeScan, search, clearSearch,
  openList, wordsUnderShading, tiles, tapSizes, itemInView, tall44, big44, refusesLabel, nsText, shelfTxt, settle,
  toOverview, openShelf,
};
