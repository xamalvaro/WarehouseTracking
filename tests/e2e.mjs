// End-to-end checks of the built app (npm run build:emu) against the Firebase emulators, in a real browser.
// Two people on two devices at once, scanning, offline use, installing, and the layout on desktop and phones.
// Run with:  npm run test:e2e      (first time on a computer: npx playwright install chromium)
// Add --mutate=<name> to break one thing on purpose and see the checks catch it.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, disallow, remove, put, putMany, get, list, warehouse } from "./seed.mjs";
import { codeFor, BLANK_START, toDoc } from "../src/model.js";
import { toXlsx } from "../src/xlsx.js";
import { DEFAULT_RACK_SETUP, buildRacks, newShelf } from "../src/racks.js";
import { DEFAULT_LAYOUT, normalize } from "../src/layout.js";
import { SKETCH_LAYOUT } from "./sketch-plan.mjs";
import { THEMES } from "../src/company.js";
import { WHATS_NEW } from "./whats-new-files.mjs";
// GK's plan as drawn by eye before BA:5a: a sketch floor plan, as live sites saved before BA:5a still have. The checks
// of editing by dragging (corners too) and of BA:1 to BA:4c's square feet run on it; BA:5a's on the built-in plan.
const SKETCH = normalize(SKETCH_LAYOUT).items;
import { readXlsx, values, unzip } from "./xlsx-read.mjs";

const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch (e) { console.error("Playwright is missing: run npm install, then npx playwright install chromium"); process.exit(2); }
const { chromium, devices } = pw;
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)), PORT = 4330, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../test-results/", import.meta.url));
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
// Cache headers come from firebase.json, the same rules the live site is served with.
const HOSTING = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8")).hosting;
if (MUT === "swcache") HOSTING.headers.forEach(h => h.headers.forEach(x => { if (x.value === "no-cache") x.value = "public, max-age=600"; }));
// Firebase-style globs: ** any folders, * one name, @(a|b) one of.
const globRe = g => new RegExp("^" + g.split(/(\*\*\/|\*\*|\*|@\([^)]*\))/).map(t =>
  t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t.startsWith("@(") ? "(?:" + t.slice(2, -1) + ")" : t.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("") + "$");
const cacheFor = paths => { let v = ""; for (const h of HOSTING.headers) if (paths.some(p => globRe(h.source).test(p))) for (const x of h.headers) if (x.key.toLowerCase() === "cache-control") v = x.value; return v; };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  const asked = decodeURIComponent(new URL(q.url, BASE).pathname);
  let p = asked; if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end("not found"); }
  let body = readFileSync(f);
  if (p === "/sw.js") body = body.toString() + swExtra;
  const cc = cacheFor([asked, p]);
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", ...(cc ? { "cache-control": cc } : {}) });
  r.end(body);
});
await new Promise(ok => server.listen(PORT, ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 120)); } };
// An item's details keep Edit details, Find a spot, Delete item and the rest under More (UX 8): opened first, once.
const openMore = async p => { if ((await p.isVisible('#side [data-act="more"]')) && (await p.isHidden("#itemMore"))) await p.click('#side [data-act="more"]'); };
const editDetails = async (p, o) => { await openMore(p); await p.click('#side [data-act="details"]', o); };
// The emulator answers 400 to a phone closing its write stream (TYPE=terminate) when it has already dropped that stream;
// nothing is lost, the phone is leaving it anyway. It made "no page errors" checks fail now and then (BA:1 to PR 65).
const CLOSED_STREAM = /Firestore\/Write\/channel\?[^ ]*TYPE=terminate/;
// A transaction (label numbers, meta/seq) sent while another phone's changed the same document is answered 400
// FAILED_PRECONDITION (its currentDocument no longer matches) and the phone runs it again: nothing is refused or lost.
// Two phones opening at once both reserve label numbers, so "no page errors" failed now and then (P5, ticket 3; found
// 2026-12-18, billing wave 2A). Every other 400 on a commit is still reported, by the response listener below.
const COMMIT = /\/documents:commit/;
const RETRIED = (body, sent) => /FAILED_PRECONDITION/.test(body) && /"currentDocument"/.test(sent);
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
  if ((m.type() === "error" || (m.type() === "warning" && /attribute|<(svg|rect|path|text|line|circle|polygon|g)\b/i.test(m.text()))) && !(page.__offline && OFFLINE_NOISE.test(m.text())) && !/apis\.google\.com|fonts\.(googleapis|gstatic)\.com/.test(url) && !CLOSED_STREAM.test(url) && !(COMMIT.test(url) && /status of 400/.test(m.text()))) errors.push(m.text() + " @ " + url); });
  page.on("pageerror", e => errors.push("page error: " + e.message));
  // A write the database emulator refuses as malformed (400 on :commit) has shown up now and then (P5, ticket 3):
  // say which write it was, so the cause can be found when it happens again.
  page.on("response", async r => {
    if (r.status() !== 400 || !COMMIT.test(r.url())) return;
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
// box goes through here (tests/unit.test.js refuses one on its own).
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
// 44 px check goes through here (tests/unit.test.js refuses one that measures on its own).
const tapSizes = (p, sel) => p.evaluate(async sel => {
  const ends = document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}));
  await Promise.race([Promise.all(ends), new Promise(r => setTimeout(r, 2000))]);
  return [...document.querySelectorAll(sel)].map(e => { const b = e.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), what: e.name || e.getAttribute("data-ed") || e.textContent.trim().slice(0, 24) || e.className.baseVal || e.className }; });
}, sel);
// An item on a rack side in view (retro 2026-12-10, P6): drawn, its rack side visible, a real size, and within the
// scroller from side to side. A hidden screen measures 0 × 0 and used to pass. Every such check goes through here
// (tests/unit.test.js refuses one that measures on its own).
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

// ================= setup =================
await clearAll(); await clearAuth();
await allow("sam@example.com", { admin: true }); await allow("ana@example.com"); // Sam is an admin, Ana isn't
const seeded = warehouse();
await putMany(seeded);
// Something shipped 61 days ago: the 60-day cleanup should remove it when the first person opens the map.
await put("items/oldship", { code: codeFor(900), job: "Job 1", po: "None", type: "box", l: 10, w: 10, h: 10, rack: "R2", side: "w", level: "top", at: 0, flag: false, by: "Lee K.", t: 1, status: "shipped", shippedAt: Date.now() - 61 * 864e5 });
const first = seeded[0][1], firstId = seeded[0][0].split("/")[1];   // Job 4100, Rack 1, Aisle A, bottom
// A section with room for a 48 in wide item: [aisle letter, level number, section, rack, side, level id].
// Rack sides, letters, lengths and levels come from the rack setup the app uses.
const SETUP = buildRacks(DEFAULT_RACK_SETUP, normalize(DEFAULT_LAYOUT).items);
function roomy(items, skip = [], notFace = "") {
  for (const { id: face, rack, side, letter } of Object.values(SETUP.faces)) for (const [li, lv] of SETUP.racks[rack].levels.entries()) {
    if (face === notFace) continue;
    const on = items.filter(i => i.rack === rack && i.side === side && i.level === lv.id && i.status !== "shipped").map(i => [i.at, i.at + Math.min(i.l, i.w)]);
    for (let sec = 1; sec * 96 <= SETUP.racks[rack].len; sec++) {
      const key = letter + (li + 1) + "-" + sec; if (skip.includes(key)) continue;
      for (let x = (sec - 1) * 96; x + 50 <= sec * 96; x += 2) if (on.every(([a, b]) => x + 52 <= a || x >= b + 2)) return { code: `L-${letter}${li + 1}-${String(sec).padStart(2, "0")}`, rack, side, level: lv.id, sec, letter, key, name: `Aisle ${letter} · ${lv.name} level · bay ${sec}` }; // as the screen writes it (UX 5)
    }
  }
  return null;
}
const dest = roomy(seeded.map(([, d]) => d), [], first.rack + first.side);

// ================= who gets in =================
{
  const out = await person(null, null, {}, { signIn: false });
  await out.page.waitForSelector("#gateBtn:not([hidden])");
  ok("signed out: the sign-in button shows and the map is covered", await out.page.isVisible("#gateBtn") && await out.page.evaluate(() => document.body.classList.contains("locked")));
  await out.page.screenshot({ path: SHOTS + "gate-desktop.png" });
  // The offline helper takes over first, so the check below shows it never saves the "not authorized" page as the map.
  await out.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  await out.page.evaluate(() => window.__testSignIn("eve@example.com", "Eve Stranger"));
  await out.page.waitForURL(/\/not-authorized\.html$/, { timeout: 10000 }).catch(() => {});
  const na = await out.page.evaluate(() => ({ url: location.pathname, h: document.querySelector("h1")?.textContent || "", who: document.getElementById("who")?.textContent || "", ask: document.getElementById("ask")?.textContent || "", tiles: !!document.getElementById("tiles"), html: document.documentElement.outerHTML }));
  ok("someone not on the allowed list lands on the not-authorized page", na.url === "/not-authorized.html" && /not authorized to use this site/.test(na.h), JSON.stringify({ url: na.url, h: na.h }));
  ok("…which shows the refused account, and with no contact saved, says to ask whoever runs the map", /eve@example\.com/.test(na.who) && /ask whoever runs the warehouse map/.test(na.ask) && !/_{3}/.test(na.html), na.ask);
  ok("…and no warehouse data", !na.tiles && !/items on racks|Firestore/i.test(na.html));
  ok("…and the offline copy of the map is still the map", await out.page.evaluate(async () => { if (!navigator.serviceWorker.controller) return false; const r = await caches.match("/"); return !!r && /id="tiles"/.test(await r.text()); }));
  await out.page.screenshot({ path: SHOTS + "not-authorized-desktop.png" });
  await out.page.click("#again");
  await out.page.waitForSelector("#gateBtn:not([hidden])", { timeout: 10000 }).catch(() => {});
  ok("…they were signed out: Sign in with another account shows the sign-in button", await out.page.isVisible("#gateBtn") && new URL(out.page.url()).pathname === "/");
  await out.ctx.close();
}

// ================= two people at once =================
const sam = await person("sam@example.com", "Sam Rivera");
const ana = await person("ana@example.com", "Ana Torres", { ...devices["iPhone 13"] });
// Retro 2026-12-09: page errors are checked at the end of every section too, so a crash is pinned to its section
// (the last two checks of the file still cover everything).
let errSeen = [0, 0];
const sectionClean = async name => {
  await Promise.all([sam, ana].map(p => toMap(p.page).catch(e => console.log("    back to the map: " + String(e.message).split("\n")[0]))));
  const fresh = [...sam.errors.slice(errSeen[0]), ...ana.errors.slice(errSeen[1])];
  ok(`${name}: no page errors on either phone`, fresh.length === 0, fresh.slice(0, 3).join(" | "));
  errSeen = [sam.errors.length, ana.errors.length];
  const bad = await Promise.all([sam, ana].map(p => p.page.evaluate(() => (window.__badSvg || []).splice(0)).catch(() => [])));
  ok(`${name}: no SVG size negative or not a number on either phone, even for a moment`, !bad.flat().length, bad.flat().slice(0, 3).join(" | "));
};
ok("the map shows every item from the database", (await tiles(sam.page)).startsWith(seeded.length + "items on racks"), await tiles(sam.page) + " vs " + seeded.length);
ok("the 60-day cleanup removed the item shipped 61 days ago", await until(async () => !(await get("items/oldship"))));
ok("signed-in name shows on Settings", /Sam R\. \(sam@example\.com\)/.test(await sam.page.textContent("#who")) && /Sam R\. \(sam@example\.com\)/.test(await sam.page.textContent("#whoCard")));

// Sam scans an item, then a rack label.
await openScan(sam.page);
await typeCode(sam.page, first.code);
await typeCode(sam.page, dest.code);
const moved = await until(async () => { const d = await get("items/" + firstId); return d && d.rack === dest.rack && d.level === dest.level && d; });
ok("a scanned move is saved to the database", !!moved);
ok("the move records who did it and how", moved && moved.by === "Sam R." && moved.hist && moved.hist.length === 1 && moved.hist[0].how === "scan" && moved.hist[0].by === "Sam R.", JSON.stringify(moved && moved.hist));
ok("it landed inside the scanned section", moved && moved.side === dest.side && moved.at >= (dest.sec - 1) * 96 && moved.at + Math.min(first.l, first.w) <= dest.sec * 96, JSON.stringify(dest));
const seenByAna = await until(async () => (await search(ana.page, first.job.replace("Job ", ""))).includes(dest.name), 8000);
ok("the other phone sees the move within seconds, without reloading", !!seenByAna, await ana.page.textContent("#res"));
await sam.page.click('#sstate [data-sc="undo"]');
ok("Undo puts it back in the database", !!(await until(async () => { const d = await get("items/" + firstId); return d && d.rack === "R1" && d.level === "bottom" && d.at === first.at && (d.hist || []).length === 0; })), JSON.stringify(await get("items/" + firstId)));
ok("…and on the other phone", !!(await until(async () => /Aisle A · Bottom level · bay \d+ \(/.test(await search(ana.page, first.job.replace("Job ", ""))))));
ok("the search list says where things are in plain words", /near the back wall|middle of the rack|near the front/.test(await ana.page.textContent("#res")));
await clearSearch(ana.page);

// Ship from a dock, then undo.
await typeCode(sam.page, first.code); await typeCode(sam.page, "D-1");
const shipped = await until(async () => { const d = await get("items/" + firstId); return d && d.status === "shipped" && d; });
ok("scanning a dock label ships it", shipped && typeof shipped.shippedAt === "number" && shipped.dock === 1);
// The shipping record (5B, ADR 0023): kept 2 years, after the item itself is deleted.
const shipRec = await until(async () => (await list("shipments")).find(r => (r.items || []).some(i => i.id === firstId)));
ok("…and keeps a shipping record of it: when, which dock, who, and the item as it left", !!shipRec && shipRec.dock === 1 && shipRec.at === shipped.shippedAt && shipRec.email === "sam@example.com" && !!shipRec.by && shipRec.items.length === 1 && shipRec.items[0].code === first.code && /^Aisle A/.test(shipRec.items[0].from || "") && !("note" in shipRec.items[0]) && !("hist" in shipRec.items[0]), JSON.stringify(shipRec));
await sam.page.click('#sstate [data-sc="undo"]');
const back = await until(async () => { const d = await get("items/" + firstId); return d && d.status === "stored" && d; });
ok("Undo un-ships it and clears the ship date", back && !("shippedAt" in back) && !("dock" in back));
ok("…and takes its shipping record back (it didn't ship)", !!shipRec && !!(await until(async () => !(await get("shipments/" + shipRec.id)))));
await closeScan(sam.page);

// Blank labels: numbers are claimed in the database when printed; scanning one links a new arrival.
await toScanInfo(sam.page);
await sam.page.selectOption("#labWhat", "blank"); await sam.page.fill("#labCount", "3"); await sam.page.dispatchEvent("#labCount", "input");
const pv = await sam.page.locator("#pgwrap .lab").first().getAttribute("data-code");
ok("the blank label preview starts at the next free number", pv === codeFor(BLANK_START), pv);
ok("blank labels in the preview can't be tapped as scans (their numbers aren't claimed yet)", !(await sam.page.locator("#pgwrap .lab[role=button]").count()));
await sam.page.click("#labPrint");
{
  // The database counter changes when the server saves it; the page prints only after its own copy of
  // that save is confirmed, a moment later. So wait for both, not just the counter.
  const claimed = await until(async () => (await get("meta/seq"))?.blank === BLANK_START + 3);
  await until(() => sam.page.evaluate(() => window.__printed >= 1));
  const seq = await get("meta/seq"), printed = await sam.page.evaluate(() => window.__printed);
  ok("printing claims the label numbers", !!claimed && printed === 1, `meta/seq.blank=${seq && seq.blank} (want ${BLANK_START + 3}), printed=${printed}`);
}
const nextPv = await until(async () => { const c = await sam.page.locator("#pgwrap .lab").first().getAttribute("data-code"); return c === codeFor(BLANK_START + 3) && c; });
ok("the next sheet gets new numbers", !!nextPv);
await toMap(sam.page);
ok("the map shows again as soon as printing is done", await sam.page.evaluate(() => !document.body.classList.contains("printing") && !!document.querySelector("#planwrap").offsetParent));
await openScan(sam.page);
await typeCode(sam.page, codeFor(BLANK_START + 1));
await sam.page.waitForSelector("#newForm");
ok("the Scan screen calls an unlinked label a Blank label", /Blank label /.test(await sam.page.textContent("#sstate")) && !/New label/.test(await sam.page.textContent("#sstate")));
await sam.page.click('#newForm button[type="submit"]');
ok("a new arrival needs a customer and job", /customer and job/.test(await sam.page.textContent("#newMsg")) && !(await list("items")).find(i => i.code === codeFor(BLANK_START + 1)));
await sam.page.fill('#newForm [name="customer"]', "Test Builders"); await sam.page.fill('#newForm [name="job"]', "9100"); await sam.page.fill('#newForm [name="po"]', "PO-55"); await sam.page.selectOption('#newForm [name="type"]', "crate");
await sam.page.fill('#newForm [name="l"]', "30"); await sam.page.fill('#newForm [name="w"]', "30"); await sam.page.fill('#newForm [name="h"]', "30");
await sam.page.click('#newForm button[type="submit"]');
const linked = await until(async () => (await list("items")).find(i => i.code === codeFor(BLANK_START + 1)));
ok("a new arrival is saved as needing a spot, with who linked it", linked && linked.status === "needsSpot" && linked.addedBy === "sam@example.com" && linked.customer === "Test Builders" && linked.job === "9100" && linked.po === "PO-55" && !("itemNo" in linked) && linked.rack === null && linked.by === "Sam R.", JSON.stringify(linked));
const nsText = p => p.textContent("#nsList").catch(() => "");
ok("…and the other phone's Needs a spot card shows it", !!(await until(async () => /Test Builders · 9100/.test(await nsText(ana.page)) && await ana.page.isVisible("#nsCard"))));
await sam.page.click('#sstate [data-sc="undo"]', { timeout: 3000 }).catch(() => {});
ok("Undo of a wrongly linked label deletes it", !!(await until(async () => !(await list("items")).find(i => i.code === codeFor(BLANK_START + 1)))));
ok("…and it leaves the other phone's card", !!(await until(async () => !/9100/.test(await nsText(ana.page)) && await ana.page.isHidden("#nsCard"))));
await closeScan(sam.page);

// Needs a spot: Ana links a blank label on her phone and walks away. The overview's card lists it; search finds it.
const linkBlank = async (p, n, customer, job) => {
  await openScan(p); await typeCode(p, codeFor(BLANK_START + n)); await p.waitForSelector("#newForm");
  await p.fill('#newForm [name="customer"]', customer); await p.fill('#newForm [name="job"]', job);
  await p.fill('#newForm [name="l"]', "30"); await p.fill('#newForm [name="w"]', "30"); await p.fill('#newForm [name="h"]', "30");
  await p.click('#newForm button[type="submit"]');
  return until(async () => (await list("items")).find(i => i.code === codeFor(BLANK_START + n)));
};
const anaItem = await linkBlank(ana.page, 0, "Test Builders", "Harbor Clinic");
ok("a coworker's link saves her email as addedBy", anaItem && anaItem.addedBy === "ana@example.com" && anaItem.status === "needsSpot", JSON.stringify(anaItem));
await closeScan(ana.page);
ok("the Needs a spot card lists it with how long ago it was linked", !!(await until(async () => /Test Builders · Harbor Clinic · Pallet[\s\S]*linked just now/.test(await nsText(sam.page)))), await nsText(sam.page));
await ana.page.locator("#nsCard").scrollIntoViewIfNeeded();
await ana.page.screenshot({ path: SHOTS + "needs-a-spot-phone.png" });
await sam.page.fill("#q", ""); await sam.page.locator("#q").pressSequentially("harbor", { delay: 30 }); await sam.page.waitForTimeout(250);
ok("search finds an item that needs a spot, marked Needs a spot", /Harbor Clinic[\s\S]*Needs a spot/.test(await sam.page.textContent("#res")), await sam.page.textContent("#res"));
await sam.page.click(`#res [data-item="${anaItem && anaItem.id}"]`, { timeout: 3000 }).catch(() => {});
ok("…and tapping it there offers Find a spot", await sam.page.isVisible("#spot") && /Harbor Clinic/.test(await sam.page.textContent("#spotBody")) && (await sam.page.locator('#spotList [data-do="move"]').count()) > 0);
await sam.page.click("#spotClose").catch(() => {});
await clearSearch(sam.page);
// Show on a spot (Find a spot), on a phone: the aisle opens already at that spot, marked, and stays there; it doesn't
// open at the start of the rack and jump once its fade ends (Alvaro, 2026-12-21: "starts me from the left side").
// Then a tap on a load there (it can't go on top) draws its outline in red, gone again soon: a finger has no hover
// to clear it, so it stayed on the rack like a load that isn't there.
{
  const A = ana.page;
  await A.fill("#q", "harbor"); await A.waitForTimeout(250);
  await A.click(`#res [data-item="${anaItem && anaItem.id}"]`, { timeout: 3000 }).catch(() => {});
  await A.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const lefts = A.evaluate(() => new Promise(ok => { const seen = [], t0 = performance.now(); const tick = () => { const sc = document.getElementById("scroller"); if (!document.getElementById("av").hidden) seen.push(Math.round(sc.scrollLeft)); if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else ok(seen); }; requestAnimationFrame(tick); }));
  await A.locator('#spotList [data-do="show"]').last().click();
  const seen = await lefts, at = new Set(seen);
  const marked = await A.evaluate(() => { const m = document.querySelector("#scroller .secmark"), sc = document.getElementById("scroller"); if (!m) return false; const r = m.getBoundingClientRect(), b = sc.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; });
  ok("Find a spot › Show (phone): the aisle opens at the spot, marked, and doesn't jump", seen.length > 5 && at.size === 1 && marked, `${at.size} places over ${seen.length} frames: ${[...at].join(", ")}; marked in view: ${marked}`);
  const load = await A.evaluate(() => { const sc = document.getElementById("scroller"), g = sc.querySelector(".it"); if (!g) return null; const [x] = g.dataset.b.split(",").map(Number); sc.scrollLeft = x - 40; return true; });
  if (load) {
    await A.waitForTimeout(300);
    const loadAt = () => A.evaluate(() => { const sc = document.getElementById("scroller"), b = sc.getBoundingClientRect(), r = [...sc.querySelectorAll(".it")].map(e => e.getBoundingClientRect()).find(r => r.left > b.left && r.right < b.right && r.width > 8); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    let pt = await loadAt();
    if (pt) { await A.evaluate(y => scrollBy(0, y - innerHeight / 2), pt.y); await A.waitForTimeout(300); pt = await loadAt(); } // above the Scan bar
    if (pt) await A.touchscreen.tap(pt.x, pt.y);
    const drawn = await A.evaluate(() => document.getElementById("ghost")?.innerHTML.length || 0);
    await A.waitForTimeout(1800);
    const after = await A.evaluate(() => document.getElementById("ghost")?.innerHTML.length || 0);
    ok("…a tap on a load there shows its outline, gone again by itself", !!pt && drawn > 0 && after === 0, JSON.stringify({ pt, drawn, after }));
  } else ok("…a tap on a load there shows its outline, gone again by itself", false, "no load drawn in that aisle");
  await A.click("#back"); await A.waitForSelector("#ov:not([hidden])");
  await clearSearch(A);
}
// Someone else's item: Ana's own phone offers Delete (hers, just linked); Sam is an admin so he sees it too. A coworker who didn't link it doesn't.
await put("items/samsSpot", { code: codeFor(BLANK_START + 2), customer: "Test Builders", job: "Lakeside Depot", po: "", type: "box", l: 20, w: 20, h: 20, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now() - 5 * 60000, addedBy: "sam@example.com", note: "", status: "needsSpot" });
await until(async () => /Lakeside Depot/.test(await nsText(ana.page)));
await ana.page.click('#nsList [data-ns="samsSpot"]');
ok("a coworker sees Find a spot but no Delete on someone else's item", await ana.page.isVisible('#nsList [data-nsdo="spot"]') && !(await ana.page.locator('#nsList [data-nsdo="del"]').count()));
await ana.page.click(`#nsList [data-ns="${anaItem && anaItem.id}"]`);
ok("…and Delete on her own, just linked", (await ana.page.locator('#nsList [data-nsdo="del"]').count()) === 1);
{ const ts = await tapSizes(ana.page, "#nsList button"); ok("the rows and their buttons are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
// Find a spot from the card places it, and it leaves the card.
await sam.page.click(`#nsList [data-ns="${anaItem && anaItem.id}"]`);
ok("an admin sees Delete on anyone's item", (await sam.page.locator('#nsList [data-nsdo="del"]').count()) === 1);
await sam.page.locator("#nsCard").scrollIntoViewIfNeeded();
await sam.page.screenshot({ path: SHOTS + "needs-a-spot-desktop.png" });
await sam.page.click('#nsList [data-nsdo="spot"]');
await sam.page.waitForSelector("#spot:not([hidden])");
await sam.page.click('#spotList [data-do="move"]');
const placedNs = await until(async () => { const d = await get("items/" + (anaItem && anaItem.id)); return d && d.status === "stored" && d; });
ok("Find a spot from the card places it on a rack", !!placedNs && placedNs.addedBy === "ana@example.com", JSON.stringify(placedNs));
ok("…and it leaves the card", !!(await until(async () => !/Harbor Clinic/.test(await nsText(sam.page)) && !/Harbor Clinic/.test(await nsText(ana.page)))));
if (await sam.page.isVisible("#av")) await sam.page.click("#back").catch(() => {});
// An admin deletes one from the card, any time (this one was linked 3 hours ago).
await put("items/oldSpot", { code: codeFor(BLANK_START + 3), customer: "Test Builders", job: "Mill Road", po: "", type: "box", l: 20, w: 20, h: 20, rack: null, flag: false, by: "Ana T.", t: Date.now(), addedAt: Date.now() - 3 * 3600000, addedBy: "ana@example.com", note: "", status: "needsSpot" });
await until(async () => /Mill Road/.test(await nsText(sam.page)));
await sam.page.click('#nsList [data-ns="oldSpot"]');
await sam.page.click('#nsList [data-nsdo="del"]');
ok("an admin's Delete removes it from the database", !!(await until(async () => !(await get("items/oldSpot")))));
ok("…and from the other phone's card", !!(await until(async () => !/Mill Road/.test(await nsText(ana.page)))));
// A link undone over 2 hours later is refused by the database: the item comes back and Ana is told why.
const late = await linkBlank(ana.page, 4, "Test Builders", "Pine Street");
const { id: lateId0, ...lateDoc } = late || {};
await putMany([["items/" + lateId0, { ...lateDoc, addedAt: Date.now() - 3 * 3600000 }]]);
await until(() => ana.page.evaluate(id => (window.__app.peek(id) || {}).addedAt < Date.now() - 2 * 3600000, lateId0));
await ana.page.click('#sstate [data-sc="undo"]');
const lateId = (await list("items")).find(i => i.job === "Pine Street")?.id;
ok("a refused Undo says why", !!(await until(async () => /linked over 2 hours ago, so it can't be undone\. An admin can delete it/.test(await ana.page.textContent("#sstate")))), await ana.page.textContent("#sstate"));
await ana.page.waitForTimeout(800);
ok("…the item is still in the database", !!lateId && (await get("items/" + lateId))?.status === "needsSpot");
await closeScan(ana.page);
ok("…and back on her map", !!(await until(async () => /Pine Street/.test(await nsText(ana.page)))));
await put("items/" + lateId, { ...(await get("items/" + lateId)), status: "shipped", shippedAt: Date.now() }); // out of the way of later checks

// Add item here: customer and job are required, PO and item number optional; the label number comes from the database.
await sam.page.locator("#planwrap").scrollIntoViewIfNeeded();
await sam.page.click('#planwrap .face[data-face="R2e"]', { force: true });
await sam.page.waitForSelector("#av:not([hidden])"); await sam.page.waitForFunction(() => !document.querySelector("#skip").offsetParent);
await sam.page.click("#addHere");
// The form fits inside its panel (it used to run off the right edge).
const spill = await sam.page.evaluate(() => { const r = document.querySelector("#side").getBoundingClientRect(); return [...document.querySelectorAll("#side input, #side select, #side p, #side label")].filter(e => e.getBoundingClientRect().right > r.right + 0.5).map(e => e.id || e.tagName); });
ok("the Add item here form fits inside its panel", spill.length === 0, spill.join(", "));
await sam.page.screenshot({ path: SHOTS + "add-form-desktop.png" });
const emptySpot = async () => sam.page.evaluate(() => {
  // A spot on the top level with nothing on it, in screen coordinates.
  const svg = document.querySelector("#scroller svg"), top = svg.querySelector('.lvl[data-level="top"]'), sc = document.querySelector("#scroller");
  const taken = [...top.querySelectorAll(".it")].map(g => g.dataset.b.split(",").map(Number));
  const vb = sc.getBoundingClientRect(), m = svg.getScreenCTM();
  const y0 = Math.min(...taken.map(b => b[1] + b[3])) - 20;
  for (let x = sc.scrollLeft + 60; x < sc.scrollLeft + vb.width - 60; x += 8) if (taken.every(b => x + 60 < b[0] || x - 60 > b[0] + b[2])) return { x: m.a * x + m.e, y: m.d * y0 + m.f };
  return null;
});
let spot = await emptySpot();
if (!spot) { await sam.page.evaluate(() => { const s = document.querySelector("#scroller"); s.scrollLeft = s.scrollWidth / 2; }); await sam.page.waitForTimeout(300); spot = await emptySpot(); }
ok("found an empty spot to add into", !!spot);
const before = (await list("items")).length;
if (spot) await sam.page.mouse.click(spot.x, spot.y);
ok("without customer and job, nothing is added and the customer box is pointed out", /Fill in the customer and job/.test(await sam.page.textContent("#msg")) && (await list("items")).length === before && await sam.page.evaluate(() => document.activeElement.id) === "pCust");
await sam.page.fill("#pCust", "Test Builders"); await sam.page.fill("#pJob", "Ridgeview Elementary");
await sam.page.fill("#pPO", "PO-77"); await sam.page.fill("#pItem", "12");
// Too tall for the Top level (75 in): refused, nothing added (BA:4a; it used to be placed and marked).
{
  const h0 = await sam.page.inputValue("#pH");
  await sam.page.fill("#pH", ""); await sam.page.locator("#pH").pressSequentially("80");
  if (spot) await sam.page.mouse.click(spot.x, spot.y);
  await sam.page.waitForTimeout(400);
  ok("Add item here refuses an item too tall for the level", /Too tall for the Top level: 80 in, limit 75 in\. Pick another level\./.test(await sam.page.textContent("#msg")) && (await list("items")).length === before, await sam.page.textContent("#msg"));
  await sam.page.fill("#pH", ""); await sam.page.locator("#pH").pressSequentially(h0);
  await sam.page.locator("#pWt").pressSequentially("220");
}
if (spot) await sam.page.mouse.click(spot.x, spot.y);
const added = await until(async () => (await list("items")).find(i => i.job === "Ridgeview Elementary"));
ok("Add item here saves the item with its customer, job, PO, item number and weight", added && added.customer === "Test Builders" && added.po === "PO-77" && added.itemNo === "12" && added.weight === 220 && added.rack === "R2" && added.side === "e" && added.status === "stored", JSON.stringify(added) + " msg: " + await sam.page.textContent("#msg") + " spot " + JSON.stringify(spot));
await sam.page.screenshot({ path: SHOTS + "added-desktop.png" });
const reservedCodes = new Set(Array.from({ length: 80 }, (_, k) => codeFor(5000 + k)));
ok("its label number was handed out by the database", added && reservedCodes.has(added.code), added && added.code);
ok("…and the other phone sees it", !!(await until(async () => /Test Builders · Ridgeview Elementary/.test(await search(ana.page, "Ridgeview")))));
ok("its details show customer, job, PO and item number", await sam.page.evaluate(() => { const t = document.querySelector("#side").innerText; return /Customer\s+Test Builders/.test(t) && /Job\s+Ridgeview Elementary\n/.test(t) && /PO\s+PO-77\n/.test(t) && /Item #\s+12/.test(t); }));
ok("a search finds it by customer too", /Ridgeview Elementary/.test(await search(ana.page, "test builders")));
{
  // UX 5 and 8: Where says the bay, and where along the rack in brackets; Move and Add to pick list up front, the rest
  // under More (Delete item last, apart), each row 44 px tall.
  const P = sam.page, d = await P.evaluate(() => ({ where: document.querySelector("#side .dl dd")?.textContent, front: [...(document.querySelector('#side [data-act="move"]')?.parentElement.children || [])].map(b => b.dataset.act).join(), shut: !!document.querySelector("#itemMore")?.hidden }));
  await P.click('#side [data-act="more"]');
  const m = await P.evaluate(() => [...document.querySelectorAll("#itemMore .btn")].map(b => b.dataset.act || (b.dataset.delitem ? "delete" : "")));
  const ts = await tapSizes(P, "#itemMore .btn");
  ok("UX 5 and 8: its details say the bay and where along the rack, Move and Add to pick list up front, the rest under More, Delete item last", /^Aisle C · .+ · bay \d+ \((near the back wall|middle of the rack|near the front)\)$/.test(d.where) && d.front === "move,addpick,more,close" && d.shut && m[0] === "details" && m.includes("flag") && m.at(-1) === "delete" && tall44(ts), JSON.stringify([d, m, ts]));
  await P.click('#side [data-act="more"]');
}

await clearSearch(ana.page);

// Edit details: Cancel changes nothing; Save sends only what you changed, so another phone's change to another field stays.
const histLen = (added.hist || []).length;
await editDetails(sam.page);
await sam.page.fill('#detForm [name="job"]', "Not this");
await sam.page.click('#side [data-act="detcancel"]');
ok("Cancel on Edit details changes nothing", /Job\s+Ridgeview Elementary\n/.test(await sam.page.innerText("#side")) && (await get("items/" + added.id)).job === "Ridgeview Elementary");
await editDetails(sam.page);
await sam.page.fill('#detForm [name="customer"]', "Acme Test Co"); await sam.page.fill('#detForm [name="po"]', ""); await sam.page.fill('#detForm [name="h"]', "50");
await sam.page.screenshot({ path: SHOTS + "edit-details-desktop.png" });
await putMany([["items/" + added.id, { ...(await get("items/" + added.id)), note: "from Ana" }]]); // Ana changes the notes meanwhile
await sam.page.waitForTimeout(1200);
ok("the open Edit details form survives a live update", (await sam.page.inputValue('#detForm [name="customer"]').catch(() => "")) === "Acme Test Co");
await sam.page.click('#detForm button[type="submit"]');
const edited = await until(async () => { const d = await get("items/" + added.id); return d && d.customer === "Acme Test Co" && d; });
ok("Edit details saves customer, empty PO and size", edited && edited.po === "" && edited.h === 50 && edited.job === "Ridgeview Elementary", JSON.stringify(edited));
ok("…keeps the other phone's change to the notes", edited && edited.note === "from Ana");
ok("…and writes it in the history", edited && (edited.hist || []).length === histLen + 1 && edited.hist.at(-1).how === "details" && /customer/.test(edited.hist.at(-1).what));
ok("…shows PO as None", /PO\s+None/.test(await sam.page.innerText("#side")));
ok("…and the other phone sees the new customer", !!(await until(async () => /Acme Test Co · Ridgeview Elementary/.test(await search(ana.page, "Ridgeview")))));
await clearSearch(ana.page);

// An unknown item: nothing needed but its size; it needs attention until its details are filled in.
await sam.page.click('#side [data-act="close"]');
await sam.page.click("#addHere");
await sam.page.check("#pUnk");
const spot2 = await emptySpot();
const before2 = (await list("items")).length;
if (spot2) await sam.page.mouse.click(spot2.x, spot2.y);
const unk = await until(async () => (await list("items")).find(i => i.unknown === true));
ok("an unknown item saves with no customer, job or PO", unk && unk.job === "" && unk.po === "" && !("customer" in unk) && (await list("items")).length === before2 + 1, JSON.stringify(unk) + " " + await sam.page.textContent("#msg"));
ok("…shows as Unknown item and needs attention", /Unknown item/.test(await sam.page.innerText("#side")) && /fill in its details/.test(await sam.page.innerText("#side")));
await sam.page.screenshot({ path: SHOTS + "unknown-desktop.png" });
ok("…and a search for unknown finds it", /Unknown item/.test(await search(ana.page, "unknown")));
await clearSearch(ana.page);
await editDetails(sam.page);
await sam.page.fill('#detForm [name="customer"]', "Test Builders"); await sam.page.fill('#detForm [name="job"]', "Ridgeview Elementary");
await sam.page.fill('#detForm [name="note"]', "temp"); await sam.page.click('#detForm button[type="submit"]');
await editDetails(sam.page); await sam.page.fill('#detForm [name="note"]', ""); // clearing the notes keeps an empty note
await sam.page.click('#detForm button[type="submit"]');
ok("clearing the notes saves an empty note and search still works", !!(await until(async () => (await get("items/" + unk.id))?.note === "")) && /Ridgeview/.test(await search(sam.page, "ridgeview")));
await clearSearch(sam.page);
ok("filling in customer and job makes it a known item", !!(await until(async () => { const d = await get("items/" + unk.id); return d && !("unknown" in d) && d.customer === "Test Builders"; })));
await sam.page.click('#side [data-act="close"]').catch(() => {});

// A change from someone else doesn't wipe what you're typing.
await sam.page.click("#addHere").catch(() => {});
if (await sam.page.isHidden("#pJob")) await sam.page.click("#addHere");
await sam.page.fill("#pJob", "93");
await putMany([[`items/${seeded[5][0].split("/")[1]}`, { ...seeded[5][1], flag: true, note: "checked by Ana" }]]);
await sam.page.waitForTimeout(1500);
ok("typing in a form survives a live update", await sam.page.inputValue("#pJob").catch(() => "") === "93");
await sam.page.keyboard.press("Escape");

// Rack size edited on one device shows on the other.
await sam.page.click('[data-act="cancel"]').catch(() => {});
ok("an admin sees Edit rack", await sam.page.isVisible("#editRack"));
await sam.page.click("#editRack");
// The form's own buttons: add a level, remove it again, Cancel; then open it again.
{
  const rows = () => sam.page.locator("#side .rackform .lvrow").count(), n = await rows();
  await sam.page.click('#side .rackform [data-rk="addlvl"]');
  const added = await rows();
  await sam.page.click(`#side .rackform [data-rk="rmlvl"][data-i="${n}"]`);
  const removed = await rows();
  await sam.page.click('#side .rackform [data-act="cancel"]');
  ok("Edit rack: add a level, remove it, Cancel closes the form", added === n + 1 && removed === n && (await sam.page.locator("#side .rackform").count()) === 0, JSON.stringify([n, added, removed]));
  await sam.page.click("#editRack");
}
await sam.page.fill('#side .rackform [name="len"]', "1300"); await sam.page.click('#side .rackform button[type="submit"]');
ok("an edited rack length is saved", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.len === 1300)));
await ana.page.evaluate(() => document.querySelector('#fill [data-face="R2w"]').click());
await ana.page.waitForSelector("#av:not([hidden])");
ok("the other phone uses the new rack length", !!(await until(async () => /1,300 in long/.test(await ana.page.textContent("#side")))));
ok("someone who isn't an admin doesn't see Edit rack", await ana.page.isHidden("#editRack"));
await ana.page.click("#back"); await ana.page.waitForSelector("#ov:not([hidden])");

// Visual 9: an aisle opens at its first items from the front, not on the empty racks before them. On Ana's phone, the
// rack side whose front stretch is emptiest (a few hundred inches with nothing on it: the front alone shows none).
{
  const A = ana.page, saved = (await get("meta/racks"))?.racks || {}, all = await list("items");
  const onPlan = await A.evaluate(() => [...document.querySelectorAll("#fill [data-face]")].map(b => b.dataset.face));
  const sides = Object.values(SETUP.faces).filter(F => onPlan.includes(F.id)).map(F => {
    const len = saved[F.rack]?.len || SETUP.racks[F.rack].len,
      on = all.filter(i => i.rack === F.rack && i.side === F.side && i.status === "stored" && i.at + Math.min(i.l, i.w) <= len),
      first = on.reduce((a, i) => (!a || i.at + Math.min(i.l, i.w) > a.at + Math.min(a.l, a.w) ? i : a), null);
    return { f: F.id, w: F.side === "w", first, gap: first ? len - first.at - Math.min(first.l, first.w) : 0 };
  }).sort((a, b) => b.gap - a.gap);
  const S = sides[0];
  if (S && S.first) {
    // Once the walk back out of the last aisle has finished (a tap while it runs is ignored).
    await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
    await A.evaluate(f => document.querySelector(`#fill [data-face="${f}"]`)?.click(), S.f);
    await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
    await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  }
  const sc = await A.evaluate(() => { const s = document.querySelector("#scroller"); return s ? { left: s.scrollLeft, max: s.scrollWidth - s.clientWidth } : null; });
  const offFront = !!sc && (S?.w ? sc.left < sc.max - 1 : sc.left > 1);
  ok("visual 9: an aisle opens scrolled to its first items from the front, not on empty racks", !!S?.first && S.gap >= 300 && offFront && (await itemInView(A, S.first.id)), JSON.stringify({ f: S?.f, gap: S?.gap, sc, onPlan, av: await A.isVisible("#av") }));
  if (await A.isVisible("#back")) { await A.click("#back"); await A.waitForSelector("#ov:not([hidden])"); }
}


// The size check looks at the levels of every rack, not just one: give Rack 4 a tall level for a moment.
await sam.page.click("#back"); await sam.page.waitForSelector("#ov:not([hidden])");
{
  const lv = SETUP.racks.R4.levels, R2 = { len: 1300, levels: SETUP.racks.R2.levels };
  await put("meta/racks", { racks: { R2, R4: { len: SETUP.racks.R4.len, levels: [...lv, { id: "l9", name: "Tall", clear: 150 }] } } });
  // Typed again until the new level has arrived from the database.
  // The size check is on Help (QA 3C), opened from the account menu; the map itself ends at Needs attention.
  await sam.page.click("#acct"); await sam.page.click("#acctHelp");
  ok("Help: opens from the account menu with the item looks and the size check, and they're no longer under the map", (await sam.page.isVisible("#helpPage #sheet .obj")) && (await sam.page.isVisible("#helpPage #ckH")) && (await sam.page.evaluate(() => location.hash)) === "#help" && (await sam.page.evaluate(() => !document.querySelector("#stage ~ *:not(script)"))));
ok("Help: an admin sees Contact support, pointing to alvaroscustomsoftware.com", (await sam.page.isVisible("#support")) && (await sam.page.getAttribute("#support .legallinks a", "href")) === "https://alvaroscustomsoftware.com");
  ok("the size check finds a level on any rack", !!(await until(async () => { await sam.page.fill("#ckH", "120"); return /Fits on: Tall\./.test(await sam.page.textContent("#ckOut")); })));
  await sam.page.fill("#ckH", "48");
  await toMap(sam.page);
  await put("meta/racks", { racks: { R2, R4: { len: SETUP.racks.R4.len, levels: lv } } });
}
// iPhone speed (2026-12-22): a tap counts at once on a touch screen, and Fastest shows what was tapped with nothing moving.
{
  const Q = (await person("sam@example.com", "Sam Rivera", { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })).page;
  // An iPhone zooms in on a box with writing under 16 px and stays zoomed, and a zoomed page waits for a second tap.
  const small = await Q.evaluate(() => [...document.querySelectorAll("input:not([type=checkbox],[type=radio],[type=file]),select,textarea")].map(e => [e.id || e.name || e.type, parseFloat(getComputedStyle(e).fontSize)]));
  ok("iPhone speed: every box on a touch screen has writing of 16 px or more, so an iPhone doesn't zoom in on it", small.length > 20 && small.every(x => x[1] >= 16), JSON.stringify(small.filter(x => x[1] < 16)));
  ok("iPhone speed: a tap never waits for a second one (touch-action: manipulation on the page)", (await Q.evaluate(() => getComputedStyle(document.documentElement).touchAction)) === "manipulation");
  await toSettings(Q, "phone");
  await Q.click('#motionPick [data-anim="quick"]');
  ok("animations: Fastest says so and is kept on this phone", /at once/.test(await Q.textContent("#motionMsg")) && (await Q.evaluate(() => localStorage.getItem("ns-motion") === "quick" && document.documentElement.dataset.motion === "quick")) && tall44(await tapSizes(Q, "#motionPick button")));
  await toMap(Q);
  // Pressed in the page, then read with no frame in between: what shows, and any move still running.
  const press = (sel, shown, gone) => Q.evaluate(async ([sel, shown, gone]) => {
    const vis = s => !document.querySelector(s).hidden, was = !vis(shown) && vis(gone);
    document.querySelector(sel).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    for (let k = 0; k < 20; k++) await null;
    return { was, shown: vis(shown), gone: !vis(gone), moves: document.getAnimations().filter(a => a.playState === "running" && !a.effect.target.closest(".clip")).length };
  }, [sel, shown, gone]);
  const at = r => r.was && r.shown && r.gone && r.moves === 0;
  const steps = [await press('#fill [data-face="R2w"]', "#av", "#ov"), await press("#back", "#ov", "#av"), await press('#fill [data-fv="A"]', "#fv", "#ov"), await press("#fvBack", "#ov", "#fv")];
  ok("animations: on Fastest a rack side, a floor storage and the map each show at once, nothing moving", steps.every(at), JSON.stringify(steps));
  await Q.click("#acct"); await Q.click("#acctHelp");
  const under = () => Q.evaluate(() => ({ inert: !!document.querySelector("#ov").closest("[inert]"), held: document.documentElement.classList.contains("insettings"), bar: document.querySelector("#scanBar").checkVisibility() }));
  const on = await until(async () => { const u = await under(); return u.inert && u.held && !u.bar && u; });
  await Q.locator("#clips .clip").first().scrollIntoViewIfNeeded(); // a clip plays while it is on screen
  const plays = await until(() => Q.evaluate(() => document.getElementById("clips").getAnimations({ subtree: true }).some(a => a.playState === "running")));
  ok("animations: on Fastest the how-to clips still play, and the map under Help is out of reach", !!on && !!plays, JSON.stringify(on || (await under())));
  await Q.click("#helpBack");
  ok("animations: ...and in reach again after ‹ Map, with the Scan bar back", !!(await until(async () => { const u = await under(); return !u.inert && !u.held && u.bar; })), JSON.stringify(await under()));
  // The page behind a pop-up is held still a moment after it opens, and let go after it closes.
  const lock = () => Q.evaluate(() => document.body.style.overflow);
  await Q.click("#scanFab"); const held = await until(async () => (await lock()) === "hidden");
  await Q.click("#scanClose"); const free = await until(async () => (await lock()) === "");
  ok("animations: on Fastest the page behind Scan doesn't scroll while it is open, and does after", !!held && !!free);
  await Q.context().close();
}
// How-to clips (QA wave 4, 4B): Scanning info's All how-to clips opens Help at nine clips playing on a 12 s loop, moving
// only by transform and opacity (standard 11); Pause stops one, Play starts it again; with motion turned off each stops
// at its still frame with every step listed; Full steps opens the step-by-step guide at that task. Each clip also plays
// where its task is explained (2026-12-18): the scanning one on Scanning info, each guide topic's at its top.
{
  const P = sam.page;
  const clips = () => P.evaluate(() => [...document.querySelectorAll("#clips .clip")].map(c => {
    const as = c.getAnimations({ subtree: true });
    return { id: c.id, n: as.length, running: as.filter(a => a.playState === "running").length, props: [...new Set(as.flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k))))].filter(k => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort().join() };
  })).catch(() => []);
  const playsOf = sel => P.evaluate(sel => { const c = document.querySelector(sel), as = c ? c.getAnimations({ subtree: true }) : []; return { n: as.length, running: as.filter(a => a.playState === "running").length, loop: as[0]?.effect.getComputedTiming().duration }; }, sel).catch(() => ({}));
  const runs = r => r.n > 10 && r.running === r.n;
  await toScanInfo(P);
  await P.locator("#labels-clip-move").scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const onScan = (await until(async () => { const r = await playsOf("#labels-clip-move"); return runs(r) && r; })) || (await playsOf("#labels-clip-move"));
  ok("how-to clips: the scanning clip plays on Scanning info itself, on a 12 s loop", runs(onScan) && onScan.loop === 12000, JSON.stringify(onScan));
  await toMap(P); await P.click('#ov [data-guide="move"]');
  const inGuide = (await until(async () => { const r = await playsOf("#g-move-clip-move"); return runs(r) && r; })) || (await playsOf("#g-move-clip-move"));
  ok("how-to clips: How to scan opens the guide with Move an item's clip playing, and every guide topic with a clip has its own", runs(inGuide) && (await P.evaluate(() => { const s = [...document.querySelectorAll("#guide .clipslot")]; return s.length === 8 && s.every(b => b.querySelector(":scope > .clip h4")); })), JSON.stringify(inGuide));
  await P.click('#guide [data-close="guide"]');
  await toScanInfo(P); await P.click("#scanClips");
  // A clip starts once it is seen on screen (a moment after Help shows).
  const c0 = (await until(async () => { const c = await clips(); return c[0]?.running > 0 && c; })) || (await clips()), mv = c0[0] || {};
  ok("how-to clips: All how-to clips opens Help at nine clips, the first one playing, each moving only by transform and opacity", (await P.evaluate(() => location.hash)) === "#help" && c0.map(c => c.id).join() === "clip-labels,clip-new,clip-move,clip-several,clip-floor,clip-spot,clip-lookup,clip-count,clip-ship" && mv.n > 10 && mv.running === mv.n && c0.every(c => c.n > 10 && c.props === "opacity,transform") && (await P.evaluate(() => Math.abs(document.getElementById("howto").getBoundingClientRect().top - document.querySelector(".top").getBoundingClientRect().bottom) < 40)), JSON.stringify(c0));
  ok("how-to clips: Pause and Full steps are at least 44 px tall", tall44(await tapSizes(P, "#clips .btn")));
  await P.locator("#clip-move").scrollIntoViewIfNeeded();
  await P.click("#clip-move .clippause");
  const paused = (await clips()).find(c => c.id === "clip-move") || {}, pw = await P.textContent("#clip-move .clippause");
  await P.click("#clip-move .clippause");
  const again = (await until(async () => { const c = (await clips()).find(c => c.id === "clip-move"); return c?.running === c?.n && c; })) || {};
  ok("how-to clips: Pause stops the clip and says Play; Play starts it again", paused.n > 10 && paused.running === 0 && pw === "Play" && again.running === again.n && (await P.textContent("#clip-move .clippause")) === "Pause", JSON.stringify([paused, pw, again]));
  // 9D: the phone's Reduce motion alone doesn't stop them (Animations on this phone: Always on, the default)...
  await P.emulateMedia({ reducedMotion: "reduce" });
  await P.waitForTimeout(300);
  const playing = (await clips()).find(c => c.id === "clip-move") || {};
  ok("animations: with the phone's Reduce motion on, the clips still play (Always on, the default)", playing.n > 10 && playing.running === playing.n && !(await P.evaluate(() => document.documentElement.dataset.motion)), JSON.stringify(playing));
  // ...Settings › Animations on this phone › Follow device does.
  await toSettings(P);
  await P.click('#motionPick [data-anim="device"]');
  ok("animations: Follow device turns them off while Reduce motion is on, and says so", (await P.evaluate(() => document.documentElement.dataset.motion === "calm" && localStorage.getItem("ns-motion") === "device")) && /Reduce motion is on/.test(await P.textContent("#motionMsg")) && tall44(await tapSizes(P, "#motionPick button")));
  await toScanInfo(P); await P.click("#scanClips");
  // Read until the clip has stopped at its still frame.
  const readStill = () => P.evaluate(() => {
    const c = document.getElementById("clip-move"), done = [...c.querySelectorAll("svg .pop")].find(g => /Moved to/.test(g.textContent));
    return { running: c.getAnimations({ subtree: true }).filter(a => a.playState === "running").length, moved: done ? +getComputedStyle(done).opacity : -1, steps: [...c.querySelectorAll(".clipsteps li")].map(l => +getComputedStyle(l).opacity), pause: c.querySelector(".clippause").checkVisibility() };
  });
  const still = (await until(async () => { const r = await readStill(); return r.moved > 0.9 && r; })) || (await readStill());
  ok("how-to clips: with motion turned off a clip stands still on its last step (✓ Moved), every step listed and no Pause", still.running === 0 && still.moved > 0.9 && still.steps.length === 5 && still.steps.every(o => o === 1) && !still.pause, JSON.stringify(still));
  await toSettings(P);
  await P.click('#motionPick [data-anim="always"]');
  await P.emulateMedia({ reducedMotion: "no-preference" });
  await toScanInfo(P); await P.click("#scanClips");
  await P.click('#clip-ship [data-guide="pick"]');
  ok("how-to clips: Full steps opens the step-by-step guide at that task", (await P.isVisible("#guide")) && (await P.evaluate(() => document.getElementById("g-pick").open)));
  await P.click('#guide [data-close="guide"]');
  await toMap(P);
}

await sectionClean("two people at once");
// ================= themes (SU:2c) =================
// A theme is the accent colour (THEMES in src/company.js), in both Lights. The admin sets the company's; anyone may pick
// their own phone's on Settings. Left on Teal for the company, so every later section's checks (44 px
// included) run once in a theme that isn't the starting one; the SU:2b section puts the starting theme back.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    theme step: " + String(e.message).split("\n")[0]));
  const shown = p => p.evaluate(() => document.documentElement.dataset.theme || "").catch(() => "");
  const pressed = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.textContent.trim()), sel).catch(() => []);
  // Text contrast (WCAG): every theme in both Lights, on its main pairs, read from the page's own colours.
  const pairs = await P.evaluate(async ids => {
    const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(n => n / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const h = document.documentElement, was = { t: h.dataset.theme, l: h.dataset.lights };
    // Real elements carry the pairs: a Save button (writing on the accent) and accent-coloured writing on a card, the page and the floor.
    const probe = document.createElement("div");
    probe.innerHTML = '<button class="btn go">Save</button><div class="card"><span class="linkbtn">a</span></div><span class="linkbtn" id="pgT">b</span>';
    document.body.append(probe);
    const out = [];
    for (const lights of ["night", "day"]) for (const t of ids) {
      h.dataset.lights = lights; h.dataset.theme = t;
      const go = getComputedStyle(probe.querySelector(".btn.go")), cs = getComputedStyle(h), v = k => { const e = document.createElement("i"); e.style.color = cs.getPropertyValue(k); probe.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
      const T = getComputedStyle(probe.querySelector(".card .linkbtn")).color;
      out.push({ t, lights, bg: go.backgroundColor, go: ratio(go.color, go.backgroundColor), card: ratio(T, getComputedStyle(probe.querySelector(".card")).backgroundColor), page: ratio(getComputedStyle(probe.querySelector("#pgT")).color, v("--bg")), floor: ratio(T, v("--floor")) });
    }
    probe.remove(); h.dataset.theme = was.t; h.dataset.lights = was.l;
    return out;
  }, THEMES.map(t => t.id)).catch(e => [{ err: e.message }]);
  const low = pairs.filter(x => !(x.go >= 4.5 && x.card >= 4.5 && x.page >= 4.5 && x.floor >= 4.5));
  ok("themes: every theme in night and day keeps 4.5:1 text contrast (writing on a Save button, accent writing on a card, the page and the floor)", pairs.length === THEMES.length * 2 && !low.length && new Set(pairs.map(x => x.bg)).size === THEMES.length, JSON.stringify(low.length ? low : pairs).slice(0, 400));
  ok("themes: the map opens in the starting theme, Amber, on both phones", (await shown(P)) === "amber" && (await shown(A)) === "amber", (await shown(P)) + " " + (await shown(A)));
  await step(() => Promise.all([toSettings(P), toSettings(A, "phone")]));
  ok("themes: an admin sees Company's theme, Amber pressed; someone who isn't an admin sees only Theme on this phone", (await P.isVisible("#coTheme")) && JSON.stringify(await pressed(P, "#coTheme button")) === '["Amber"]' && (await A.isHidden("#coTheme")) && (await A.isVisible("#myTheme")));
  ok("themes: every theme button is at least 44 px tall, on a computer and a phone", tall44(await tapSizes(P, "#coTheme button, #myTheme button")) && tall44(await tapSizes(A, "#myTheme button")), JSON.stringify(await tapSizes(A, "#myTheme button")));
  ok("themes: Theme on this phone starts on Company's theme (Amber)", JSON.stringify(await pressed(A, "#myTheme button")) === '["Company\'s theme (Amber)"]', JSON.stringify(await pressed(A, "#myTheme button")));
  // The admin sets Blue: saved, and the other phone follows.
  await step(() => P.click('#coTheme [data-cotheme="blue"]'));
  ok("themes: an admin's Company's theme › Blue is saved, sending only the theme", !!(await until(async () => JSON.stringify(await get("meta/company")) === '{"theme":"blue"}')), JSON.stringify(await get("meta/company")));
  ok("…this phone shows it at once and says so", (await shown(P)) === "blue" && /Every phone on the company's theme shows Blue/.test(await P.textContent("#coThemeMsg").catch(() => "")), await P.textContent("#coThemeMsg").catch(() => ""));
  ok("…and the other phone follows within seconds, its Save buttons in the new colour", !!(await until(async () => (await shown(A)) === "blue")) && (await A.evaluate(() => { const b = document.createElement("button"); b.className = "btn go"; document.body.append(b); const c = getComputedStyle(b).backgroundColor; b.remove(); return c; })) === "rgb(106, 174, 255)");
  ok("…where Theme on this phone now reads Company's theme (Blue)", !!(await until(async () => JSON.stringify(await pressed(A, "#myTheme button")) === '["Company\'s theme (Blue)"]')), JSON.stringify(await pressed(A, "#myTheme button")));
  // A phone's own choice goes first, and isn't saved to the database.
  await step(() => A.click('#myTheme [data-mytheme="purple"]'));
  ok("themes: picking Purple on a phone shows it on that phone only, and saves nothing to the database", (await shown(A)) === "purple" && (await shown(P)) === "blue" && (await get("meta/company"))?.theme === "blue" && /This phone shows Purple/.test(await A.textContent("#myThemeMsg").catch(() => "")));
  // Standard 23: another admin's change moves which button is pressed, never the one someone is on.
  await step(() => A.focus('#myTheme [data-mytheme="purple"]'));
  await step(() => P.click('#coTheme [data-cotheme="teal"]'));
  ok("themes: the company's next theme (Teal) leaves that phone on Purple, its Company's theme button now reading Teal", !!(await until(async () => JSON.stringify(await pressed(A, "#myTheme button")) === '["Purple"]' && /Company's theme \(Teal\)/.test(await A.textContent("#myTheme")))) && (await shown(A)) === "purple");
  ok("…and the cursor stays on the button it was on", await A.evaluate(() => document.activeElement?.dataset.mytheme === "purple").catch(() => false));
  // Reopened, the page shows the phone's own theme before the app has loaded: index.html's first script (run again
  // here on its own, the theme taken off first) reads it from the phone.
  const opening = p => p.evaluate(() => { const h = document.documentElement, s = [...document.querySelectorAll("head script:not([src])")].find(x => /ns-mytheme/.test(x.textContent)); delete h.dataset.theme; if (s) new Function(s.textContent)(); return h.dataset.theme || ""; }).catch(() => "");
  ok("themes: a phone's own theme shows as the page opens, before the app has loaded", (await opening(A)) === "purple", await shown(A));
  await step(() => A.click('#myTheme [data-mytheme=""]'));
  ok("themes: Company's theme puts the phone back on the company's (Teal)", (await shown(A)) === "teal" && /follows the company's theme \(Teal\)/.test(await A.textContent("#myThemeMsg").catch(() => "")));
  ok("…and the page then opens in the company's last theme heard, Teal, before the app has loaded", (await opening(A)) === "teal", await shown(A));
  await A.screenshot({ path: SHOTS + "theme-teal-phone.png" });
  await P.screenshot({ path: SHOTS + "theme-teal-desktop.png" });
  await step(() => P.evaluate(() => scrollTo(0, 0)));
  await step(() => A.evaluate(() => scrollTo(0, 0)));
}
await sectionClean("themes (SU:2c)");

// ================= raised map (3D) and the Lights slider (2026-12-15) =================
// 3D is each phone's own and on until turned off: the plan leans back, racks and shelves stand up, and the side you see
// shows each level's items, live. It lies flat while the floor plan is edited. Shelves show their items from above.
// Lights is a three-stop slider: sun (on), auto (follow the phone), moon (night shift).
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    3D step: " + String(e.message).split("\n")[0]));
  const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const drop = id => fetch(`http://${FS}/v1/projects/demo-warehouse/databases/(default)/documents/items/${id}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  const leaned = p => p.evaluate(() => { const s = document.querySelector("#planwrap svg"); return !!s && getComputedStyle(s).transform !== "none"; }).catch(() => null);
  const raisedCount = (p, id, sel = ".p-rload") => p.locator(`#planwrap [data-raised="${id}"] ${sel}`).count().catch(() => -1);
  // Lights (UI review R3): one button at the top, 44 px each way; auto in the account menu.
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    ok(`Lights (${what}): one light button at the top, 44 px wide and tall, with its icon`, big44(await tapSizes(p, "#lightBtn")) && !!(await p.$("#lightBtn svg")), JSON.stringify(await tapSizes(p, "#lightBtn")));
  }
  const lightsNow = p => p.evaluate(() => ({ lights: document.documentElement.dataset.lights, pref: document.documentElement.dataset.pref, saved: localStorage.getItem("ns-theme"), says: document.querySelector("#lightBtn").getAttribute("aria-label"), auto: document.querySelector("#lightsAuto").getAttribute("aria-checked") })).catch(() => ({}));
  // The new look comes in with a short circle wipe (src/transitions.js): read it once that has ended.
  const lightsDone = p => p.waitForFunction(() => !document.documentElement.classList.contains("vt-lights")).catch(() => {});
  let L = await lightsNow(A);
  const first = L.lights;
  await step(() => A.click("#lightBtn"));
  await lightsDone(A);
  L = await lightsNow(A);
  ok("Lights: the button switches night and day, kept on this phone, saying what it does next", !!first && L.lights === (first === "day" ? "night" : "day") && L.saved === L.lights && L.says === (L.lights === "day" ? "Night shift" : "Lights on") && L.auto === "false", JSON.stringify(L));
  await step(() => A.click("#lightBtn"));
  await lightsDone(A);
  L = await lightsNow(A);
  ok("…and back again", L.lights === first && L.saved === first, JSON.stringify(L));
  await step(() => A.click("#acct"));
  await step(() => A.click("#lightsAuto"));
  L = await lightsNow(A);
  ok("…Lights follow this phone in the account menu: auto, ticked, nothing kept", L.pref === "auto" && L.saved === null && L.auto === "true", JSON.stringify(L));
  await step(() => A.keyboard.press("Escape"));
  // 3D: on from the start, on both phones.
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    ok(`3D (${what}): Tilted from the start, pressed in the view switch (Flat not), the plan leaning back`, (await p.getAttribute("#tilt", "aria-pressed").catch(() => "")) === "true" && (await p.getAttribute("#viewFlat", "aria-pressed").catch(() => "")) === "false" && (await leaned(p)) === true);
  }
  // Standard 21 in 3D: no word on the plan is under a raised side or front drawn after it (measured on screen).
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    const under = await p.evaluate(() => {
      // Everything on the plan hit-tested for a moment, so a side (drawn letting taps through) shows in the stack.
      const css = document.createElement("style");
      css.textContent = "#planwrap *{pointer-events:all!important}";
      document.head.append(css);
      const out = [...document.querySelectorAll("#planwrap text")].flatMap(t => {
        const r = t.getBoundingClientRect();
        if (!r.width) return [];
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const stack = document.elementsFromPoint(x, y), at = stack.indexOf(t);
        return at > 0 && stack.slice(0, at).some(e => e.matches(".p-rside, .p-rfront, .p-lface")) ? [t.textContent] : [];
      });
      css.remove();
      return out;
    }).catch(e => ["error: " + e.message]);
    ok(`3D (${what}): no word on the plan is under a raised side or front drawn after it`, under.length === 0, JSON.stringify(under));
  }
  ok("3D: the view switch's buttons are 44 px tall on a phone", tall44(await tapSizes(A, ".vsw .btn")), JSON.stringify(await tapSizes(A, ".vsw .btn")));
  // The side you see shows the items: Rack 2's east side, facing the middle of the building (Aisle C), each item that is on the rack once.
  const items = await list("items").catch(() => []);
  const onC = items.filter(i => i.status === "stored" && i.rack === "R2" && i.side === "e" && i.at + Math.min(i.l, i.w) <= 1200);
  ok("3D: Rack 2's raised side shows every item on Aisle C, each once", onC.length > 5 && (await raisedCount(P, "R2")) === onC.length, `${await raisedCount(P, "R2")} drawn, ${onC.length} on Aisle C`);
  // Live: an item put on Aisle C on another phone stands on Rack 2's side within seconds, and goes when it goes.
  const lvl = ["bottom", "middle", "top"].map(level => {
    const runs = onC.filter(i => i.level === level).map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
    let end = 0, gap = null;
    for (const [a, b] of [...runs, [1200, 1200]]) { if (gap === null && a - end >= 30) gap = end + 3; end = Math.max(end, b); }
    return gap === null ? null : { level, at: gap };
  }).find(Boolean);
  await step(() => put("items/raised1", { code: codeFor(9701), job: "Job Raised", po: "PO-9701", type: "stock", l: 20, w: 20, h: 14, rack: "R2", side: "e", level: lvl.level, at: lvl.at, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("3D: an item put on Aisle C on another phone stands on Rack 2's side within seconds (live, not a set picture)", !!(await until(async () => (await raisedCount(P, "R2")) === onC.length + 1)), String(await raisedCount(P, "R2")));
  // The Stock items filter lights the stock on the raised side as on the plan.
  await step(() => clearSearch(P));
  await step(() => openList(P));
  await step(() => P.click('#res [data-filter="stock"]'));
  const stockC = onC.filter(i => i.type === "stock").length + 1;
  ok("…a filter lights its items on the raised side too (Stock items)", !!(await until(async () => (await raisedCount(P, "R2", ".p-rload.match")) === stockC)), `${await raisedCount(P, "R2", ".p-rload.match")} lit, ${stockC} stock on Aisle C`);
  await step(() => P.click('#fbar [data-unfilter="all"]'));
  await step(() => clearSearch(P));
  await step(() => drop("raised1"));
  ok("…and it goes when the item goes", !!(await until(async () => (await raisedCount(P, "R2")) === onC.length)), String(await raisedCount(P, "R2")));
  // Shelves: their items from above, flat or not, and on the raised side.
  await step(() => put("items/raised2", { code: codeFor(9702), job: "Job Shelfed", po: "PO-9702", type: "box", l: 24, w: 20, h: 10, rack: "S3", side: "f", level: "l2", at: 10, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("shelves: an item on Shelf 3 is drawn on it, seen from above", !!(await until(async () => (await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()) === 1)), String(await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()));
  ok("…and on its raised front in 3D", (await raisedCount(P, "S3")) === 1, String(await raisedCount(P, "S3")));
  await step(() => drop("raised2"));
  await until(async () => (await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()) === 0);
  // 2026-12-16: loads in floor storage stand up (sides shown, top lifted by its height), a stacked one on the one under
  // it; the walls are under what stands up, and the Back wall word rises only where something pokes above the wall.
  const fl = (id, n, o) => put(`items/${id}`, { code: codeFor(n), customer: "Test Builders", job: "Job " + n, po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", status: "stored", ...o });
  await step(() => fl("raised3", 9703, {}));
  await step(() => fl("raised4", 9704, { stacked: true, t: Date.now() + 1 }));
  const standing = () => P.evaluate(() => {
    const ly = id => { const g = document.querySelector(`#planwrap [data-load="${id}"]`)?.closest(".lift"); return g ? parseFloat(g.style.getPropertyValue("--ly")) : null; };
    return { sides: document.querySelectorAll("#planwrap [data-floor] .p-raised .p-lside").length, base: ly("raised3"), top: ly("raised4") };
  }).catch(e => ({ error: e.message }));
  const st = await until(async () => { const v = await standing(); return v.base && v.top ? v : null; }) || (await standing());
  ok("3D: loads in floor storage stand up, a stacked one on top of the one under it", st.sides >= 2 && st.base < 0 && st.top < st.base * 1.9, JSON.stringify(st));
  const walls = await P.evaluate(() => {
    const shown = [...document.querySelectorAll("#planwrap .p-wall")].filter(w => getComputedStyle(w.closest("g.flatonly, g.tiltonly") || w).display !== "none");
    const raised = document.querySelector("#planwrap [data-raised]");
    const word = [...document.querySelectorAll("#planwrap .p-tag")].find(t => t.textContent === "Back wall");
    return { n: shown.length, under: shown.every(w => !!(w.compareDocumentPosition(raised) & Node.DOCUMENT_POSITION_FOLLOWING)), wordLifted: !!word?.closest(".lift") };
  }).catch(e => ({ error: e.message }));
  ok("3D: the walls are drawn under the racks, and the Back wall word sits on the wall (nothing pokes above it there)", walls.n === 1 && walls.under && !walls.wordLifted, JSON.stringify(walls));
  // Flat while editing the floor plan (its taps must land exactly), leaning again after. Floor A's two loads stay for it:
  // standing up before, flat while edited.
  const upNow = () => P.evaluate(() => {
    const L = [...document.querySelectorAll("#planwrap .lift")];
    return { lifts: L.length, lifted: L.filter(g => getComputedStyle(g).transform !== "none").length, rising: L.filter(g => parseFloat(g.style.getPropertyValue("--ly") || 0) !== 0).length, standing: document.querySelectorAll("#planwrap .p-raised").length };
  }).catch(e => ({ error: e.message }));
  const up0 = await upNow();
  await step(() => P.click("#editPlan"));
  ok("3D: the plan lies flat while the floor plan is edited", !!(await until(async () => (await P.isVisible("#edbar")) && (await leaned(P)) === false)));
  // Retro 2026-12-16 (3D fixes, standard 36): nothing on the plan is lifted or standing up while it is edited, not only
  // the plan's lean: no top moved, none drawn to rise, no sides drawn (all there just before, in 3D).
  ok("…and nothing on it is lifted or standing up while it is edited", up0.lifted > 0 && up0.rising > 0 && up0.standing > 0 && !!(await until(async () => { const u = await upNow(); return u.lifted === 0 && u.rising === 0 && u.standing === 0; })), JSON.stringify([up0, await upNow()]));
  await step(() => P.click('#edbar [data-ed-act="cancel"]'));
  ok("…and leans back again after", !!(await until(async () => (await P.isHidden("#edbar")) && (await leaned(P)) === true)));
  await step(() => drop("raised3"));
  await step(() => drop("raised4"));
  // Off: kept on that phone only, through a reload; the other phone stays in 3D.
  await step(() => A.click("#viewFlat"));
  ok("3D: Flat in the view switch turns it off on that phone: flat, Flat pressed, nothing raised showing, kept on the phone", !!(await until(async () => (await leaned(A)) === false)) && (await A.getAttribute("#tilt", "aria-pressed")) === "false" && (await A.getAttribute("#viewFlat", "aria-pressed")) === "true" && (await A.evaluate(() => localStorage.getItem("ns-tilt"))) === "flat" && (await A.evaluate(() => getComputedStyle(document.querySelector("#planwrap .p-raised")).opacity)) === "0");
  ok("…the other phone stays in 3D", (await leaned(P)) === true);
  // Retro 2026-12-15: with 3D on from the start, every other word check runs in 3D; standard 21 once on the flat plan
  // too (Empty space on, for its shading; shelf names above their shelves again).
  await step(() => clearSearch(A));
  await step(() => openList(A));
  await step(() => A.click('#res [data-filter="space"]'));
  await step(() => A.evaluate(() => document.querySelector("#q").blur()));
  { const bad = await wordsUnderShading(A); ok("3D off (phone): no word on the flat plan is under shading drawn after it (standard 21)", bad.length === 0, JSON.stringify(bad)); }
  // Empty space off again, by its own chip, so later sections start from no filter.
  await step(() => openList(A));
  if ((await A.getAttribute('#res [data-filter="space"]', "aria-pressed").catch(() => "")) === "true") await step(() => A.click('#res [data-filter="space"]'));
  ok("…and Empty space is off again", !!(await until(async () => (await A.getAttribute('#res [data-filter="space"]', "aria-pressed").catch(() => "")) === "false")));
  await step(() => clearSearch(A));
  // Opened again (a second tab on that phone): still off.
  {
    const A2 = await A.context().newPage();
    await step(() => A2.goto(A.url()));
    await step(() => A2.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }));
    ok("…and it is still off when the map is opened again", (await leaned(A2)) === false && (await A2.getAttribute("#tilt", "aria-pressed").catch(() => "")) === "false");
    await A2.close().catch(() => {});
  }
  await step(() => A.click("#tilt"));
  ok("…Tilted leans it back again and nothing is kept", !!(await until(async () => (await leaned(A)) === true)) && (await A.evaluate(() => localStorage.getItem("ns-tilt"))) === null);
  await step(() => P.evaluate(() => scrollTo(0, 0)));
  await step(() => A.evaluate(() => scrollTo(0, 0)));
}
await sectionClean("raised map (3D) and the Lights slider");
// ================= the 3D view (2026-12-16) =================
// A model of the floor to turn and zoom, opened from the floor plan. Kept fast: three.js in its own file, fetched only
// when it is opened; drawn only when something changes; one batch per kind of box; at most 1.5 pixels per CSS pixel.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    3D view step: " + String(e.message).split("\n")[0]));
  const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const drop = id => fetch(`http://${FS}/v1/projects/demo-warehouse/databases/(default)/documents/items/${id}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  // The 3D view and the 3D truck share three.js, in a file of its own (vite.config.js).
  const LAZY3D = /\b(three|floor3d|truck3d)-/;
  const files = readdirSync(join(DIST, "assets")),
    mainJs = files.filter(f => f.endsWith(".js") && !LAZY3D.test(f)),
    withThree = mainJs.filter(f => /WebGLRenderer/.test(readFileSync(join(DIST, "assets", f), "utf8"))),
    swText = readFileSync(join(DIST, "sw.js"), "utf8");
  ok("3D view: three.js is in its own file only, never in the map's download nor saved ahead by the service worker", ["three-", "floor3d-"].every(n => files.some(f => f.startsWith(n))) && withThree.length === 0 && !LAZY3D.test(readFileSync(join(DIST, "index.html"), "utf8")) && !LAZY3D.test(swText), JSON.stringify(withThree));
  const fetched3d = p => p.evaluate(() => performance.getEntriesByType("resource").some(r => /\b(three|floor3d|truck3d)-/.test(r.name))).catch(() => null);
  ok("…and neither phone has fetched it before the 3D view is opened", (await fetched3d(P)) === false && (await fetched3d(A)) === false);
  ok("3D view: its button shows on both phones, 44 px tall on a phone", (await P.isVisible("#open3d")) && (await A.isVisible("#open3d")) && tall44(await tapSizes(A, "#open3d")), JSON.stringify(await tapSizes(A, "#open3d")));
  const v3d = (p, f, a) => p.evaluate(f, a).catch(e => ({ error: e.message }));
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    await step(() => p.click("#open3d"));
    const ready = await until(async () => (await v3d(p, () => window.__app.v3d()?.count())) > 0, 20000);
    ok(`3D view (${what}): opens with every load drawn`, !!ready && (await p.isVisible("#v3d canvas")), JSON.stringify(await v3d(p, () => document.querySelector("#v3dMsg")?.textContent)));
    // 2026-12-17 (Alvaro: full screen "limits the user on what they can do"): it opens in the floor plan's place, the
    // flat map out of sight under it, and search, Scan and the fill list stay in reach (nothing made inert, the page scrolls).
    const inPlace = await v3d(p, () => {
      const v = document.querySelector("#v3d"), q = s => document.querySelector(s), r = v.getBoundingClientRect(), c = q(".plancard").getBoundingClientRect();
      return { inCard: !!v.closest(".plancard") && !v.classList.contains("full"), inside: r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1, flat: getComputedStyle(q("#planwrap")).visibility, reach: ["#q", "#scanTop", "#fill"].map(s => q(s) && !q(s).closest("[inert]")), locked: document.documentElement.classList.contains("v3d-on"), pressed: q("#open3d").getAttribute("aria-pressed") };
    });
    ok(`…(${what}) in the floor plan's place, the flat map out of sight, search, Scan and the fill list still in reach`, inPlace.inCard && inPlace.inside && inPlace.flat === "hidden" && inPlace.reach.every(Boolean) && !inPlace.locked && inPlace.pressed === "true" && (await p.isVisible("#q")) && (await p.isVisible("#fill")), JSON.stringify(inPlace));
  }
  ok("3D view: its buttons are 44 px tall on a phone", tall44(await tapSizes(A, "#v3dHome, #v3dDown, #v3dFull, #v3dClose")), JSON.stringify(await tapSizes(A, "#v3dHome, #v3dDown, #v3dFull, #v3dClose")));
  { const h = await v3d(A, () => [document.querySelector("#v3d").getBoundingClientRect().height, innerHeight]);
    ok("…and on a phone it's shorter than the screen, so the page around it can still be scrolled to", h[0] >= 300 && h[0] < h[1] * 0.75, JSON.stringify(h)); }
  // Full screen (the first version) is one tap away: over the whole page, everything under it out of reach, the view
  // kept as it was. Esc (or the button again) puts it back in the floor plan's place, still open, the view still kept.
  {
    // Turned a little by hand first: a view nobody has moved is fitted again to the new screen's shape (src/floor3d.js),
    // and how close that comes to the old fit depends on the two shapes.
    { const c = await P.locator("#v3dStage canvas").boundingBox().catch(() => null);
      if (c) await step(async () => { await P.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await P.mouse.down(); await P.mouse.move(c.x + c.width / 2 + 40, c.y + c.height / 2, { steps: 4 }); await P.mouse.up(); }); }
    await P.waitForTimeout(300);
    const aim0 = await v3d(P, () => JSON.stringify(window.__app.v3d().aim()));
    await step(() => P.click("#v3dFull"));
    // The model takes its new size a frame or two after the page changes: read once the view has settled.
    await until(async () => (await v3d(P, () => JSON.stringify(window.__app.v3d().aim()))) === aim0, 2000);
    const full = await v3d(P, () => { const v = document.querySelector("#v3d"), r = v.getBoundingClientRect(); return { full: v.classList.contains("full"), cover: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight, under: !!document.querySelector("#q").closest("[inert]"), dialog: v.getAttribute("role") === "dialog" && v.getAttribute("aria-modal") === "true", said: document.querySelector("#v3dFull").textContent, aim: JSON.stringify(window.__app.v3d().aim()) }; });
    ok("3D view: Full screen covers the whole page, everything under it out of reach, the view kept as it was", full.full && full.cover && full.under && full.dialog && full.said === "Exit full screen" && full.aim === aim0, JSON.stringify(full));
    await step(() => P.keyboard.press("Escape"));
    const back = await until(async () => { const b = await v3d(P, () => ({ full: document.querySelector("#v3d").classList.contains("full"), inCard: !!document.querySelector("#v3d").closest(".plancard"), open: !document.querySelector("#v3d").hidden, under: !!document.querySelector("#q").closest("[inert]"), locked: document.documentElement.classList.contains("v3d-on"), focus: document.activeElement?.id, aim: JSON.stringify(window.__app.v3d()?.aim()) })); return !b.full && b.open ? b : null; });
    ok("…Esc puts it back in the floor plan's place, still open, the view kept, the page in reach again, the cursor on Full screen", !!back && back.inCard && !back.under && !back.locked && back.focus === "v3dFull" && back.aim === aim0, JSON.stringify(back));
  }
  // Speed: a phone's 3x screen is drawn at 1.5; all the loads in one batch, not one draw each; nothing drawn while it sits still.
  const perf = await v3d(A, async () => { const v = window.__app.v3d(), f0 = v.frames(); await new Promise(r => setTimeout(r, 1200)); return { ratio: v.ratio(), calls: v.calls(), loads: v.count(), idle: v.frames() - f0 }; });
  ok("3D view: kept fast on a phone: drawn at 1.5 pixels, a few batches for every load, nothing drawn while it sits still", perf.ratio === 1.5 && perf.calls <= 25 && perf.loads > 50 && perf.idle === 0, JSON.stringify(perf));
  // QA item 18 (2026-12-16): on an upright phone the whole building starts on screen, as wide as the screen allows
  // (it used to sit in a thin band, its sides cut off). Edges of the screen are -1 and 1.
  const fitA = await v3d(A, () => window.__app.v3d().extent());
  ok("3D view: on an upright phone the whole building starts on screen, filling its width", fitA.x0 >= -1 && fitA.x1 <= 1 && fitA.y0 >= -1 && fitA.y1 <= 1 && fitA.x1 - fitA.x0 > 1.8 && !fitA.behind, JSON.stringify(fitA));
  // Live: an item put on a rack on another phone is drawn within seconds, and goes when it goes.
  const n0 = await v3d(P, () => window.__app.v3d().count());
  // Somewhere free on Aisle F's top level (Rack 4), so nothing else is drawn where it is.
  const onF = (await list("items").catch(() => [])).filter(i => i.status === "stored" && i.rack === "R4" && i.side === "w" && i.level === "top").map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
  let freeAt = null;
  { let end = 0; for (const [a, b] of [...onF, [568, 568]]) { if (freeAt === null && a - end >= 30) freeAt = end + 3; end = Math.max(end, b); } }
  await step(() => put("items/v3d1", { code: codeFor(9711), job: "Job Turned", po: "PO-9711", type: "crate", l: 20, w: 20, h: 14, rack: "R4", side: "w", level: "top", at: freeAt ?? 2, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("3D view: an item put on a rack on another phone is drawn within seconds", !!(await until(async () => (await v3d(P, () => window.__app.v3d().count())) === n0 + 1)), String(await v3d(P, () => window.__app.v3d().count())));
  // Tap it (through the screen, where it shows): the pin moves to it and the chip says what and where it is. In full
  // screen, where the 3D view fades away over its aisle (QA item 20, below); in the floor plan's place, under tapIn3d.
  await step(() => P.click("#v3dFull"));
  await step(() => P.click("#v3dDown"));
  await P.waitForTimeout(300);
  const at = await v3d(P, () => window.__app.v3d().screenOf("v3d1"));
  await step(() => P.mouse.click(at.x, at.y));
  ok("3D view: tapping a load moves the pin to it and says what and where it is", !!(await until(async () => (await P.isVisible("#v3dChip")) && /Job Turned/.test(await P.textContent("#v3dChip")) && /Aisle F · Top level · bay \d/.test(await P.textContent("#v3dChip")))) && (await v3d(P, () => window.__app.v3d().picked())) === "v3d1", JSON.stringify([at, await P.textContent("#v3dChip").catch(() => "")]));
  // QA item 20 (2026-12-16): leaving for it doesn't jump. Every frame until the 3D view is gone: is it still showing, is
  // the aisle showing under it, how far back the camera is, and how see-through the 3D view is.
  const far0 = await v3d(P, () => {
    const log = (window.__leave = []), q = s => document.querySelector(s);
    const tick = () => { const on = !q("#v3d").hidden; log.push({ on, av: !q("#av").hidden, far: window.__app.v3d()?.aim().far ?? null, op: +getComputedStyle(q("#v3d")).opacity }); if (on) requestAnimationFrame(tick); };
    tick();
    return window.__app.v3d().aim().far;
  });
  await step(() => P.click("#v3dOpen"));
  {
    await until(async () => P.isHidden("#v3d"));
    const log = (await v3d(P, () => window.__leave)) || [], firstFade = log.findIndex(f => f.op < 0.95);
    const glided = firstFade > 0 && log.slice(0, firstFade).some(f => f.far < far0 * 0.6), blended = log.some(f => f.on && f.av && f.op > 0.05 && f.op < 0.95);
    ok("…the camera glides in to it first, then the 3D view fades away over its aisle (no jump)", glided && blended, JSON.stringify({ far0, glided, blended, frames: log.length, at: log[firstFade] }));
  }
  ok("…Open it closes the 3D view and walks into its aisle, the item found", !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#av")) && (await P.locator('#av [data-id="v3d1"].found').count()) > 0)) && (await P.locator("#v3d canvas").count()) === 0);
  ok("…full screen ended too: back in the floor plan's card, the page in reach again", await v3d(P, () => { const v = document.querySelector("#v3d"); return !v.classList.contains("full") && !!v.closest(".plancard") && !document.querySelector("#q").closest("[inert]") && !document.documentElement.classList.contains("v3d-on"); }));
  await step(() => P.click("#back"));
  await P.waitForSelector("#ov:not([hidden])").catch(() => {});
  // A shelf and a floor storage can be tapped too (Alvaro, 2026-12-16: "I click on the rack or shelf or floor storage and
  // nothing pops up"): the bar says which, and its button opens it as a tap on the map does.
  const tapIn3d = async (id, words, button, view, back) => {
    await step(() => P.click("#open3d"));
    await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
    await step(() => P.click("#v3dDown"));
    await P.waitForTimeout(300);
    const pt = await v3d(P, id => window.__app.v3d().screenOf(id), id);
    await step(() => P.mouse.click(pt.x, pt.y));
    const said = !!(await until(async () => (await P.isVisible("#v3dChip")) && words.test(await P.textContent("#v3dWhat")) && (await P.textContent("#v3dOpen")) === button)),
      shown = JSON.stringify([pt, await P.textContent("#v3dChip").catch(() => "")]);
    // In the floor plan's place: every frame until it closes, how far back the camera is and whether its view is showing.
    const far0 = await v3d(P, view => {
      const log = (window.__leave = []), q = s => document.querySelector(s);
      const tick = () => { const on = !q("#v3d").hidden; log.push({ on, view: !q(view).hidden, far: window.__app.v3d()?.aim().far ?? null }); if (on) requestAnimationFrame(tick); };
      tick();
      return window.__app.v3d().aim().far;
    }, view);
    await step(() => P.click("#v3dOpen"));
    const opened = !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible(view))));
    const log = (await v3d(P, () => window.__leave)) || [], glided = log.some(f => f.on && !f.view && f.far < far0 * 0.6);
    await step(() => P.click(back));
    await P.waitForSelector("#ov:not([hidden])").catch(() => {});
    return { said, opened, shown, glided, far0, frames: log.length };
  };
  let tap = await tapIn3d("face:S5f", /Shelf 5/, "Open Shelf 5", "#av", "#back");
  ok("3D view: tapping a shelf says which, with a button to open it", tap.said, tap.shown);
  ok("…which opens its shelf view", tap.opened);
  ok("…in the floor plan's place, the camera glides in to it before its view opens", tap.glided, JSON.stringify(tap));
  // Admins (Alvaro, 2026-12-16: "a delete button for admin use"): a tapped shelf's bar has Delete in Edit floor plan,
  // which opens the editor with that shelf picked and the cursor on its Delete. Someone who isn't an admin has no such button.
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => P.click("#v3dDown"));
  await P.waitForTimeout(300);
  { const pt = await v3d(P, () => window.__app.v3d().screenOf("face:S5f")); await step(() => P.mouse.click(pt.x, pt.y)); }
  await until(async () => P.isVisible("#v3dChip"));
  await step(() => P.click("#v3dDel"));
  const picked = await until(async () => (await P.isVisible("#edbar")) && (await P.isHidden("#v3d")) && (await P.getAttribute('#planwrap [data-ed="S5"]', "aria-pressed").catch(() => "")) === "true" && (await P.evaluate(() => document.activeElement?.dataset.edAct)) === "delete");
  ok("3D view (admin): Delete in Edit floor plan opens the editor with that shelf picked, the cursor on its Delete", !!picked, JSON.stringify(await P.evaluate(() => [document.activeElement?.outerHTML.slice(0, 80), document.querySelector('#planwrap [aria-pressed="true"]')?.dataset.ed]).catch(() => "")));
  await step(() => P.click('#edbar [data-ed-act="cancel"]'));
  await until(async () => P.isHidden("#edbar"));
  // With it in the floor plan's place, search is in reach: a result opens as from the flat map, the 3D view closed
  // first (anything shown on the map goes through leaveSettings, standard 31).
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => P.fill("#q", ""));
  await step(() => P.locator("#q").pressSequentially("Job Turned", { delay: 30 }));
  await step(() => P.click('#res [data-item="v3d1"]', { timeout: 5000 }));
  ok("3D view: searching while it's open opens the result as from the flat map, the 3D view closed and freed", !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#av")) && (await P.locator('#av [data-id="v3d1"].found').count()) > 0)) && (await P.locator("#v3d canvas").count()) === 0 && (await P.evaluate(() => !document.querySelector(".plancard").classList.contains("v3d-in"))));
  await step(() => P.click("#back"));
  await P.waitForSelector("#ov:not([hidden])").catch(() => {});
  await step(() => clearSearch(P));
  // The view switch (UI review 2): 3D pressed while the 3D view is open, Tilted not; Tilted closes it, the map tilted again.
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  const sw3d = [await P.getAttribute("#open3d", "aria-pressed"), await P.getAttribute("#tilt", "aria-pressed")];
  await step(() => P.click("#tilt"));
  ok("3D view: the view switch shows 3D while it is open, and Tilted closes it, the tilted map back", JSON.stringify(sw3d) === '["true","false"]' && !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#planwrap svg")))) && (await P.getAttribute("#open3d", "aria-pressed")) === "false" && (await P.getAttribute("#tilt", "aria-pressed")) === "true" && (await P.evaluate(() => document.querySelector("#planwrap").classList.contains("tilt"))) && (await P.locator("#v3d canvas").count()) === 0, JSON.stringify(sw3d));
  // (Ana's 3D view is still open from above, and stays open for the checks after this.)
  await step(() => A.click("#v3dDown"));
  await A.waitForTimeout(300);
  { const pt = await v3d(A, () => window.__app.v3d().screenOf("face:S5f")); await step(() => A.mouse.click(pt.x, pt.y)); }
  ok("…someone who isn't an admin gets the shelf's bar without it", !!(await until(async () => A.isVisible("#v3dChip"))) && (await A.isHidden("#v3dDel")));
  tap = await tapIn3d("fv:A", /Floor A/, "Open Floor A", "#fv", "#fvBack");
  ok("3D view: tapping a floor storage says which, with a button to open it", tap.said, tap.shown);
  ok("…which opens its floor view", tap.opened);
  await step(() => drop("v3d1"));
  ok("…and it goes from the model when the item goes", !!(await until(async () => (await v3d(A, () => window.__app.v3d().count())) === n0)), String(await v3d(A, () => window.__app.v3d().count())));
  // Esc closes it, and frees what it drew (its canvas gone), the cursor back on its button.
  await step(() => A.keyboard.press("Escape"));
  ok("3D view: Esc closes it, everything it drew freed, the cursor back on its button", !!(await until(async () => (await A.isHidden("#v3d")) && (await A.locator("#v3d canvas").count()) === 0)) && (await A.evaluate(() => document.activeElement?.id)) === "open3d");
  ok("…and the map's own page scrolls again", (await A.evaluate(() => document.documentElement.classList.contains("v3d-on"))) === false);
  // Standard 31: with Settings open over it, Esc closes only Settings; the 3D view stays open in the floor plan's place.
  await step(() => A.click("#open3d"));
  await until(async () => (await v3d(A, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => toSettings(A));
  const setOpen = await A.isVisible("#setMain");
  await step(() => A.keyboard.press("Escape"));
  ok("3D view: Esc with Settings open over it closes only Settings, the 3D view still open", setOpen && !!(await until(async () => A.isHidden("#settings"))) && (await A.isVisible("#v3d canvas")), JSON.stringify({ setOpen }));
  await step(() => A.click("#v3dClose"));
  ok("…and Close closes it, the cursor back on its button", !!(await until(async () => A.isHidden("#v3d"))) && (await A.evaluate(() => document.activeElement?.id)) === "open3d");
}
await sectionClean("3D view");
// ================= racks refuse what doesn't fit; weight (BA:4a) =================
{
  const P = sam.page, A = ana.page;
  // Sam gives Rack 2's Middle level a weight limit of 300 lbs in Edit rack. Levels go bottom first: Middle is the second.
  await P.click('#fill [data-face="R2w"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.click("#editRack");
  await P.fill('#side .rackform [name="m1"]', "300");
  await P.screenshot({ path: SHOTS + "weight-limit-desktop.png" });
  await P.click('#side .rackform button[type="submit"]');
  const r2 = await until(async () => { const r = (await get("meta/racks"))?.racks?.R2; return r?.maxWeight?.middle === 300 && r; });
  ok("an admin's weight limit for a level is saved", !!r2 && r2.levels.length === SETUP.racks.R2.levels.length && !r2.levels.some(l => "maxWeight" in l) && Object.keys(r2.maxWeight).join() === "middle", JSON.stringify(r2));
  ok("…and the aisle's level table shows it", /Middle60 in300 lbs/.test(await P.textContent("#side table")), await P.textContent("#side table"));
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  // Ana's phone, which never had the form open, refuses a 350 lb load on Aisle B's Middle level (L-B2-..).
  const base = { customer: "Test Builders", po: "", type: "pallet", l: 40, w: 48, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" };
  await putMany([
    ["items/ba4heavy", { ...base, code: codeFor(960), job: "Heavy Load", h: 40, weight: 350 }],
    ["items/ba4tall", { ...base, code: codeFor(961), job: "Tall Load", h: 70 }],
    ["items/ba4light", { ...base, code: codeFor(962), job: "No Weight Load", h: 40 }],
  ]);
  await until(async () => /No Weight Load/.test(await nsText(A)));
  // A section of Aisle B's Middle level with room for a 40 in item.
  // (the first 52 in of the section free: room for 40 in and the 2 in kept between items)
  const onMid = (await list("items")).filter(i => i.rack === "R2" && i.side === "w" && i.level === "middle" && i.status !== "shipped"),
    roomOn = sec => onMid.every(i => i.at >= (sec - 1) * 96 + 52 || i.at + Math.min(i.l, i.w) + 2 <= (sec - 1) * 96);
  let sec = 1; while (!roomOn(sec) && sec * 96 < SETUP.racks.R2.len) sec++;
  const label = `L-B2-${String(sec).padStart(2, "0")}`;
  // Put-away (UX 3, 9): one item in hand offers the best spot, Show opens it to place; picking up another while it
  // still needs a spot says so, and Carry both keeps both.
  await openScan(A);
  await typeCode(A, codeFor(962));
  const best = (await until(async () => { const t = await A.textContent("#bestSpot").catch(() => ""); return /^Best spot: /.test(t) && t; })) || "";
  ok("put-away: one item in hand shows the best spot, with its aisle or shelf, level and bay", /^Best spot: (Aisle [A-Z]|.+) · .*level.* · (bay|unit) \d+/.test(best), best);
  await typeCode(A, codeFor(961));
  const still = (await until(async () => { const t = await A.textContent("#sstate"); return /still needs a spot/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("put-away: picking up another while one still needs a spot says so", /Test Builders · No Weight Load still needs a spot\..*Now carrying Test Builders · Tall Load\./.test(still) && tall44(await tapSizes(A, '#sstate [data-sc="both"], #sstate [data-sc="okay"], #bestSpot .btn')), still);
  await A.click('#sstate [data-sc="both"]').catch(() => {});
  ok("…Carry both turns on Move several and keeps both in hand", (await A.isChecked("#multi")) && (await A.locator("#sstate [data-putdown]").count()) === 2 && !(await A.locator("#bestSpot").count()));
  await A.uncheck("#multi");
  await A.click('#sstate [data-sc="best"]').catch(() => {});
  const placing = await until(async () => /Pick a spot for Test Builders · Tall Load/.test(await A.textContent("#msg").catch(() => "")) && (await A.isHidden("#scan")));
  ok("…Show opens the best spot on the rack, ready to place the item in hand", !!placing, await A.textContent("#msg").catch(() => ""));
  await A.keyboard.press("Escape");
  if (await A.isVisible("#av")) { await A.click("#back").catch(() => {}); await A.waitForSelector("#ov:not([hidden])").catch(() => {}); }
  await openScan(A);
  for (const x of await A.locator("#sstate [data-putdown]").all()) await x.click();
  await typeCode(A, codeFor(960)); await typeCode(A, label);
  const heavySaid = (await until(async () => { const t = await A.textContent("#sstate"); return /too heavy/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("a load heavier than a level's weight limit is refused there, on another phone", /Test Builders · Heavy Load is too heavy for the Middle level/.test(heavySaid) && /Heavy Load weighs 350 lbs; this level takes up to 300 lbs\./.test(heavySaid), heavySaid);
  await A.screenshot({ path: SHOTS + "too-heavy-phone.png" });
  ok("…it stays where it was, and there's no button to put it there anyway", (await get("items/ba4heavy")).status === "needsSpot" && !(await A.locator('#sstate [data-sc="force"]').count()) && !/anyway/i.test(heavySaid));
  const alt = await A.textContent('#sstate [data-sc="alt"]').catch(() => "");
  await A.click('#sstate [data-sc="alt"]').catch(() => {});
  const altPlaced = await until(async () => { const d = await get("items/ba4heavy"); return d?.status === "stored" && d; });
  ok("…the suggested level takes it, isn't the Middle level, and its button names the aisle (UX 10)", !!altPlaced && altPlaced.level !== "middle" && /^Put it in Aisle B, (Bottom|Top) level, bay \d+$/.test(alt), JSON.stringify([alt, altPlaced && altPlaced.level]));
  // Too tall is refused too now (it used to have a Place anyway button).
  await typeCode(A, codeFor(961)); await typeCode(A, label);
  const tallSaid = (await until(async () => { const t = await A.textContent("#sstate"); return /too tall/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("an item too tall for a level is refused there, with no Place anyway", /Tall Load is too tall for the Middle level/.test(tallSaid) && /Tall Load is 70 in tall; this level fits up to 60 in\./.test(tallSaid) && !/anyway/i.test(tallSaid) && (await get("items/ba4tall")).status === "needsSpot", tallSaid);
  for (const x of await A.locator("#sstate [data-putdown]").all()) await x.click();
  // No weight entered: never refused by weight.
  await typeCode(A, codeFor(962)); await typeCode(A, label);
  const light = await until(async () => { const d = await get("items/ba4light"); return d?.status === "stored" && d; });
  ok("an item with no weight entered goes on the weight-limited level", !!light && light.rack === "R2" && light.level === "middle", JSON.stringify([label, light, await A.textContent("#sstate")]));
  await closeScan(A);
  // Sam gives the load standing on the 300 lb level a weight in Edit details.
  // Once Sam's phone has heard it was placed: before that it still needs a spot there, and opens Find a spot (CI, PR 130).
  await until(async () => { await search(P, "No Weight Load"); return !/Needs a spot/.test(await P.textContent('#res [data-item="ba4light"]', { timeout: 1000 })); });
  await P.click('#res [data-item="ba4light"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.waitForSelector('#side [data-act="move"]');
  await editDetails(P);
  await P.fill('#detForm [name="weight"]', "0"); await P.click('#detForm button[type="submit"]');
  ok("Edit details refuses a weight of 0", /Weight must be whole pounds from 1 to 10,000/.test(await P.textContent("#detMsg")));
  await P.fill('#detForm [name="weight"]', "420"); await P.click('#detForm button[type="submit"]');
  ok("a weight typed in Edit details is saved", !!(await until(async () => (await get("items/ba4light"))?.weight === 420)));
  ok("…and says it no longer fits where it stands", /weight changed\. Too heavy for the Middle level \(420 lbs, limit 300 lbs\): move it\./.test(await P.textContent("#toast")), await P.textContent("#toast"));
  ok("…and the item standing on the 300 lb level is marked too heavy", /Too heavy for the Middle level \(420 lbs, limit 300 lbs\)/.test(await P.textContent("#side")), await P.textContent("#side"));
  ok("…and the other phone sees its weight", !!(await until(async () => (await A.evaluate(() => window.__app.peek("ba4light")?.weight)) === 420)));
  // Dragging the 350 lb load (on Bottom or Top since the scan above) up or down onto the Middle level: refused.
  {
    const at = await P.evaluate(() => {
      const g = document.querySelector('#scroller .it[data-id="ba4heavy"]'), mid = document.querySelector('#scroller .lvl[data-level="middle"]');
      if (!g || !mid) return null;
      const b = g.getBoundingClientRect(), m = mid.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, tx: b.x + b.width * 1.8, ty: m.bottom - 12 };
    });
    if (at) {
      await P.mouse.move(at.x, at.y); await P.mouse.down();
      for (let k = 1; k <= 8; k++) await P.mouse.move(at.x + ((at.tx - at.x) * k) / 8, at.y + ((at.ty - at.y) * k) / 8);
      await P.mouse.up();
    }
    await P.waitForTimeout(500);
    const said = await P.textContent("#msg");
    ok("dragging a load onto a level it's too heavy for is refused", !!at && /Can't go there: too heavy for the Middle level: 350 lbs, limit 300 lbs\./.test(said) && (await get("items/ba4heavy")).level !== "middle", JSON.stringify([at, said]));
  }
  await editDetails(P);
  await P.fill('#detForm [name="weight"]', ""); await P.click('#detForm button[type="submit"]');
  ok("emptying the weight in Edit details deletes it", !!(await until(async () => { const d = await get("items/ba4light"); return d && !("weight" in d); })));
  ok("…and its details say Weight Not entered", /WeightNot entered/.test(await P.textContent("#side")), await P.textContent("#side"));
  // Damaged on arrival (7A) in Edit details: ticked with nothing said is refused; saved, it shows in the details and the
  // history; unticked, it is cleared to null (never deleted: keepsDamage) and the history says so.
  await editDetails(P);
  await P.check('#detForm [name="dmg"]');
  ok("damaged on arrival: ticking it in Edit details shows the What's damaged box", await P.isVisible('#detForm [name="damage"]'));
  await P.click('#detForm button[type="submit"]');
  ok("…and saving with nothing said is refused", /Say what's damaged/.test(await P.textContent("#detMsg")) && !(await get("items/ba4light")).damage);
  await P.fill('#detForm [name="damage"]', "  Wrap   torn "); await P.click('#detForm button[type="submit"]');
  ok("…saved tidied, with its own history line", !!(await until(async () => { const d = await get("items/ba4light"); return d?.damage === "Wrap torn" && d.hist.at(-1).how === "damage" && d; })));
  const side = await P.textContent("#side");
  ok("…and the item's details say Damaged on arrival and Marked damaged in its history", /Damaged on arrival Wrap torn/.test(side) && /Marked damaged: Wrap torn/.test(side), side);
  await editDetails(P); await P.uncheck('#detForm [name="dmg"]'); await P.click('#detForm button[type="submit"]');
  ok("…unticked, it is cleared and the history says so", !!(await until(async () => { const d = await get("items/ba4light"); return d && "damage" in d && d.damage === null; })) && /Damage mark cleared/.test(await P.textContent("#side")) && !(await P.isVisible("#side .dmgbox")));
  await P.click('#side [data-act="close"]').catch(() => {});
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  await clearSearch(P);
  // Find a spot leaves out the levels a load is too heavy for: fewer sections for a 350 lb load than for one with no weight.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm");
  await P.fill('#spotForm [name="h"]', "40");
  const count = async () => +((await P.textContent("#spotList .rcount")).match(/^(\d+)/) || [0, 0])[1];
  await P.dispatchEvent('#spotForm [name="h"]', "input");
  const free = await count();
  await P.locator('#spotForm [name="weight"]').pressSequentially("350");
  const heavy = await count();
  // Too tall for every level: Find a spot says so, rather than "make room".
  await P.fill('#spotForm [name="weight"]', ""); await P.fill('#spotForm [name="h"]', ""); await P.locator('#spotForm [name="h"]').pressSequentially("199");
  const none = await P.textContent("#spotList .rcount");
  ok("Find a spot says when no rack level takes an item at all", /No rack or shelf level takes this: too tall, too heavy or too deep for every level\./.test(none), none);
  ok("Find a spot leaves out levels a load is too heavy for", free > 0 && heavy > 0 && heavy < free && !/Aisle [BC] · Middle/.test(await P.textContent("#spotList")), JSON.stringify([free, heavy]));
  await P.click("#spotClose");
  // A new arrival's weight, typed when linking a blank label on the phone.
  await openScan(A); await typeCode(A, codeFor(BLANK_START + 5)); await A.waitForSelector("#newForm");
  await A.fill('#newForm [name="customer"]', "Test Builders"); await A.fill('#newForm [name="job"]', "Weighed Arrival");
  await A.locator('#newForm [name="weight"]').pressSequentially("125");
  // …marked damaged on arrival (7A) by Ana, a worker.
  await A.check('#newForm [name="dmg"]'); await A.fill('#newForm [name="damage"]', "Corner crushed");
  await A.click('#newForm button[type="submit"]');
  const arrival = await until(async () => (await list("items")).find(i => i.code === codeFor(BLANK_START + 5)));
  ok("a weight typed when linking a blank label is saved", arrival && arrival.weight === 125, JSON.stringify(arrival));
  ok("damaged on arrival: ticked when linking a blank label, it is saved with what was damaged and a history line", arrival?.damage === "Corner crushed" && arrival.hist?.[0]?.how === "damage" && arrival.hist[0].what === "Corner crushed", JSON.stringify(arrival));
  await A.click('#sstate [data-sc="undo"]').catch(() => {});
  // Receiving (UX 1): the next blank label offers Same as last, and Customer suggests names as it's typed.
  await typeCode(A, codeFor(BLANK_START + 6)); await A.waitForSelector("#newForm");
  const same = await A.textContent('#newForm [data-sc="samelast"]').catch(() => "");
  await A.click('#newForm [data-sc="samelast"]').catch(() => {});
  ok("receiving: the next blank label offers Same as last, and it fills Customer and Job", /Same as last: Test Builders · Weighed Arrival/.test(same) && (await A.inputValue('#newForm [name="customer"]')) === "Test Builders" && (await A.inputValue('#newForm [name="job"]')) === "Weighed Arrival" && tall44(await tapSizes(A, '#newForm [data-sc="samelast"]')), same);
  await A.fill('#newForm [name="customer"]', ""); await A.locator('#newForm [name="customer"]').pressSequentially("Test");
  const sugg = await A.evaluate(() => [...document.querySelectorAll("#dlCust option")].map(o => `${o.value} (${o.label})`).join("; "));
  ok("receiving: Customer suggests the customers already stored, with their item counts", (await A.getAttribute('#newForm [name="customer"]', "list")) === "dlCust" && /Test Builders \(\d+ items?\)/.test(sugg), sugg);
  await closeScan(A);
  // Sam empties the weight limit again in the rack form: it's deleted from the database, and nothing else of Rack 2 changes.
  await P.click('#fill [data-face="R2w"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.click("#editRack");
  await P.fill('#side .rackform [name="m1"]', "");
  await P.click('#side .rackform button[type="submit"]');
  ok("emptying a weight limit in the rack form deletes it", !!(await until(async () => { const r = (await get("meta/racks"))?.racks?.R2; return r && !("middle" in (r.maxWeight || {})) && r.len === 1300 && r; })), JSON.stringify((await get("meta/racks"))?.racks?.R2));
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  // Out of the way of later checks.
  for (const id of ["ba4heavy", "ba4tall", "ba4light"]) await put("items/" + id, { ...(await get("items/" + id)), status: "shipped", shippedAt: Date.now() });
  // Wait until both phones have those changes, so they don't redraw the map in the middle of the next checks.
  for (const p of [P, A]) await until(() => p.evaluate(ids => ids.every(id => window.__app.peek(id)?.shippedAt), ["ba4heavy", "ba4tall", "ba4light"]));
}

await sectionClean("racks refuse what doesn't fit; weight (BA:4a)");
// ================= edit floor plan (admins) =================
{
  const P = sam.page;
  // The selected item's outline on screen, in plan units: [x, y, w, h].
  const selBox = () => P.evaluate(() => { const r = document.querySelector("#planwrap .ed-sel"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); });
  const scale = p => p.evaluate(() => document.querySelector("#planwrap svg").getScreenCTM().a); // screen px per plan unit
  const drag = async (p, sel, dx, dy) => {
    // A live change can redraw the plan just then: wait for the element to be back on screen.
    const b = await until(() => p.locator(sel).first().boundingBox());
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.mouse.move(x, y); await p.mouse.down();
    for (let k = 1; k <= 6; k++) await p.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6);
    await p.mouse.up();
  };
  // Shelves drawn on someone's map (not editing): x of each, by name.
  const shelfXs = p => p.evaluate(() => [...document.querySelectorAll("#planwrap .p-shelf")].map(r => +r.getAttribute("x")));
  const walkNames = p => p.evaluate(() => [...document.querySelectorAll("#planwrap .p-letter")].map(t => t.textContent));
  const edAct = a => P.click(`#edbar [data-ed-act="${a}"]`);
  const saved = () => get("meta/layout");

  // Editing by dragging is checked on GK's sketch plan (BA:5a: the built-in plan is measured, its sizes typed, not
  // dragged; checked further down). Saved as revision 0, so the first save from the editor is still revision 1.
  await put("meta/layout", { v: 3, items: SKETCH, rev: 0, updatedBy: "Test", updatedAt: Date.now() });
  for (const p of [P, ana.page]) await until(async () => (await shelfXs(p)).includes(153));
  ok("an admin sees Edit floor plan", await P.isVisible("#editPlan") && await P.isEnabled("#editPlan"));
  // SU:4: the setup checklist is for new copies only; GK's overview (showing, standard 30) has none, nor Settings' card.
  ok("GK's copy: an admin's overview has no setup checklist, and Settings no Setup checklist card (SU:4)", (await P.isVisible("#planwrap svg")) && (await P.isHidden("#sck")) && (await P.evaluate(() => document.querySelector("#sckCard").hidden && !document.querySelector("#importCard").hidden)));
  ok("someone who isn't an admin doesn't see Edit floor plan", await ana.page.isHidden("#editPlan"));
  await P.click("#editPlan");
  ok("Edit floor plan opens the editor, and racks stop opening aisles", await P.isVisible("#edbar") && (await P.locator("#planwrap .face").count()) === 0 && (await P.locator("#planwrap [data-ed]").count()) === SKETCH.length);

  // Select, then drag to move.
  await P.click('#planwrap [data-ed="S1"]');
  ok("tapping a shelf selects it", /Shelf 1/.test(await P.textContent("#edSel")) && JSON.stringify(await selBox()) === "[153,437,68,14]", JSON.stringify(await selBox()));
  const k = await scale(P);
  await drag(P, '#planwrap [data-ed="S1"]', 80, -40);
  const m = await selBox();
  ok("dragging moves it, by as much as the pointer moved", Math.abs(m[0] - (153 + 80 / k)) <= 1.5 && Math.abs(m[1] - (437 - 40 / k)) <= 1.5 && m[2] === 68 && m[3] === 14, JSON.stringify(m));
  // A corner handle resizes it; the opposite corner stays.
  await drag(P, '#planwrap [data-corner="se"] .ed-hh', 40, 20);
  const r = await selBox();
  ok("dragging a corner handle resizes it", r[0] === m[0] && r[1] === m[1] && Math.abs(r[2] - (68 + 40 / k)) <= 1.5 && Math.abs(r[3] - (14 + 20 / k)) <= 1.5, JSON.stringify(r));
  // Arrow keys nudge it: 1, or 10 with Shift.
  await P.keyboard.press("ArrowRight"); await P.keyboard.press("Shift+ArrowDown");
  const n = await selBox();
  ok("arrow keys nudge it (Shift moves 10)", n[0] === r[0] + 1 && n[1] === r[1] + 10, JSON.stringify([r, n]));
  // Undo steps back, one change at a time.
  await edAct("undo");
  ok("Undo takes back the last change", JSON.stringify(await selBox()) === JSON.stringify([r[0] + 1, r[1], r[2], r[3]]));
  await P.keyboard.press("Control+z");
  ok("…and Ctrl+Z the one before", JSON.stringify(await selBox()) === JSON.stringify(r));
  await P.keyboard.press("Escape");
  ok("Escape lets go of the selection", (await selBox()) === null && /Select anything/.test(await P.textContent("#edSel")));
  await P.click('#planwrap [data-ed="S1"]');
  // Changes show only on this screen until Save.
  ok("nothing is saved and the other phone's map doesn't change before Save", (await saved()).rev === 0 && (await shelfXs(ana.page)).includes(153));
  // Walking into an aisle is held off while editing.
  await P.click('#fill [data-face="R2w"]');
  ok("walking into an aisle while editing asks to save or cancel first", await P.isHidden("#av") && /Save or cancel/.test(await P.textContent("#toast")));
  await edAct("cancel");
  ok("Cancel throws the changes away", await P.isHidden("#edbar") && (await P.locator("#planwrap .ed").count()) === 0 && (await shelfXs(P)).includes(153) && (await saved()).rev === 0);

  // Save: every phone redraws within seconds, without reloading, with walkways worked out again.
  await ana.page.evaluate(() => { window.__sameLoad = true; });
  ok("GK's walkways before: G and H share one", (await walkNames(ana.page)).includes("G · H"));
  await P.click("#editPlan");
  await drag(P, '#planwrap [data-ed="R4"]', -200 * k, 0); // Rack 4 moves 200 to the left: too far from Rack 5 to share a walkway
  await edAct("save");
  const s1 = await until(async () => { const d = await saved(); return d && d.rev === 1 && d; });
  const R4 = s1 && s1.items.find(i => i.id === "R4");
  ok("Save sends the floor plan (revision 1, saved by Sam)", !!R4 && Math.abs(R4.x - 603) <= 2 && s1.updatedBy === "Sam R." && await P.isHidden("#edbar"), JSON.stringify(R4));
  ok("the other phone redraws the new floor plan without reloading", !!(await until(async () => { const w = await walkNames(ana.page); return w.includes("G") && w.includes("H") && !w.includes("G · H"); }, 10000)) && await ana.page.evaluate(() => window.__sameLoad === true), JSON.stringify(await walkNames(ana.page)));

  // Someone else saves while Sam is editing: he's told, and chooses whose version to keep.
  // Lee, another admin, saves from his own phone (written straight to the database here).
  const lee = (d, change) => put("meta/layout", { v: 3, items: d.items.map(i => (i.id in change ? { ...i, ...change[i.id] } : i)), rev: d.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now(), prev: { items: d.items, rev: d.rev, updatedBy: d.updatedBy } }); // as the app saves
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S2"]'); await P.keyboard.press("Shift+ArrowLeft");
  await lee(s1, { S3: { x: 300 } });
  ok("Sam is told that Lee saved while he was editing", !!(await until(async () => /Lee K\. saved the floor plan/.test(await P.textContent("#edbar")))));
  await edAct("save");
  ok("Save asks whose version to keep", !!(await until(async () => (await P.isVisible('#edbar [data-ed-act="mine"]')) && /Keep Lee K\.'s/.test(await P.textContent("#edbar")))) && (await saved()).rev === 2);
  await edAct("mine");
  const s3 = await until(async () => { const d = await saved(); return d && d.rev === 3 && d; });
  ok("Keep mine saves Sam's version on top, and Lee's becomes the version before", !!s3 && s3.items.find(i => i.id === "S2").x === 205 && s3.items.find(i => i.id === "S3").x === 340 && s3.prev && s3.prev.updatedBy === "Lee K." && s3.prev.items.find(i => i.id === "S3").x === 300);
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S2"]'); await P.keyboard.press("Shift+ArrowDown");
  await lee(s3, { S2: { x: 500 } });
  await until(async () => /Lee K\. saved/.test(await P.textContent("#edbar")));
  await edAct("save"); await P.waitForSelector('#edbar [data-ed-act="theirs"]');
  await edAct("theirs");
  ok("Keep Lee's throws Sam's change away and shows Lee's", await P.isHidden("#edbar") && (await shelfXs(P)).includes(500) && (await saved()).rev === 4);

  // The version before the last save can be brought back.
  await P.click("#editPlan");
  await edAct("prev");
  ok("the version before the last save loads into the editor", /before the last save/.test(await P.textContent("#edbar")));
  await edAct("save");
  const s5 = await until(async () => { const d = await saved(); return d && d.rev === 5 && d; });
  ok("…and Save brings it back for everyone", !!s5 && s5.items.find(i => i.id === "S2").x === 205 && !!(await until(async () => (await shelfXs(ana.page)).includes(205) && !(await shelfXs(ana.page)).includes(500))));

  // A rack made wider than it is long isn't saved (racks can't be turned: their sides would swap).
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="R2"]');
  // SU:3a: racks are added and deleted only on a copy with no built-in plan; GK's stay as they are.
  ok("GK's copy: a selected rack has Edit rack but no Delete (SU:3a)", /Rack 2/.test(await P.textContent("#edpanel h3")) && (await P.isVisible("#edpanel .rackform")) && (await P.$('#edpanel [data-ed-act="delete"]')) === null);
  await drag(P, '#planwrap [data-corner="se"] .ed-hh', 320 * k, -230 * k);
  await edAct("save");
  ok("a rack wider than it is long can't be saved", /Rack 2 is wider than it is long/.test(await P.textContent("#edbar")) && (await saved()).rev === 5);
  await P.screenshot({ path: SHOTS + "edit-floor-plan-desktop.png" });
  await edAct("cancel");

  // Offline: saving waits for a connection, and the changes stay on screen.
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("Shift+ArrowUp");
  P.__offline = true; await sam.ctx.setOffline(true);
  await edAct("save");
  ok("offline, Save says to connect first and keeps the changes", !!(await until(async () => /offline/i.test(await P.textContent("#edbar")))) && (await P.isVisible("#edbar")) && JSON.stringify(await selBox()) === "[311,422,68,14]" && (await saved()).rev === 5);
  // Offline errors can reach the console just after the connection is back: wait for them before counting errors again.
  await sam.ctx.setOffline(false); await P.waitForTimeout(1500); P.__offline = false;
  // Online but the database can't be reached (Wi-Fi with no internet): after a while Save says so, and Cancel works again.
  await P.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true })); // the phone thinks it's online
  P.__offline = true; await sam.ctx.setOffline(true);
  await edAct("save");
  // Firestore gives up with an error, or (on a very slow link) the editor says it's still trying after 15 s: never stuck.
  ok("a save that can't get through says so, and Cancel works", !!(await until(async () => /couldn't be saved|Still trying to save/.test(await P.textContent("#edbar")) && await P.isEnabled('#edbar [data-ed-act="cancel"]'), 25000)), await P.textContent("#edbar"));
  await edAct("cancel");
  await P.evaluate(() => delete navigator.onLine);
  await sam.ctx.setOffline(false); await P.waitForTimeout(1500); P.__offline = false;
  ok("…and nothing was saved", (await saved()).rev === 5);
  if (await P.isVisible("#edbar")) await edAct("cancel");

  // ---- ticket 3: Add, rename, turn, delete; area colour and tenant area or zone; a rack's length and levels ----
  {
    const addOne = async what => { await edAct("add"); await P.click(`#edbar [data-ed-add="${what}"]`); };
    const planTexts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
    const panelText = () => P.textContent("#edpanel");
    // BA:3: Floor A, floor storage in the top right, is on the map on a desktop and a phone, its words inside it.
    for (const [who, page] of [["desktop", P], ["phone", ana.page]]) {
      const f = await page.evaluate(() => {
        const r = document.querySelector("#planwrap .p-store"), b = r && r.getBoundingClientRect();
        const t = [...document.querySelectorAll("#planwrap text")].filter(t => ["Floor storage", "Floor A"].includes(t.textContent));
        return r && { n: document.querySelectorAll("#planwrap .p-store").length, x: +r.getAttribute("x"), texts: t.map(e => e.textContent),
          inside: t.every(e => { const q = e.getBoundingClientRect(); return q.left >= b.left - 0.5 && q.right <= b.right + 0.5 && q.top >= b.top - 0.5 && q.bottom <= b.bottom + 0.5; }) };
      });
      ok(`${who}: Floor A, floor storage, is drawn in the top right with its name and letter inside it`, !!f && f.n === 1 && f.x === 716 && f.texts.join() === "Floor storage,Floor A" && f.inside, JSON.stringify(f));
    }
    await ana.page.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-phone.png" });
    await P.click("#editPlan");
    ok("the side panel opens with the editor and says nothing is selected", await P.isVisible("#edpanel") && /Nothing selected/.test(await panelText()));
    await edAct("add");
    const choices = await P.locator("#edbar [data-ed-add]").allTextContents();
    ok("Add offers shelf, stage zone, tenant area, zone, floor storage, floor text and dock", JSON.stringify(choices) === JSON.stringify(["Shelf", "Stage zone", "Tenant area", "Zone", "Floor storage", "Floor text", "Dock"]), JSON.stringify(choices));
    const before = await P.locator("#planwrap [data-ed]").count();
    await P.click('#edbar [data-ed-add="shelf"]');
    ok("Add › Shelf puts a new shelf on the plan, selected, with its name in the side panel", (await P.locator("#planwrap [data-ed]").count()) === before + 1 && /Shelf 6/.test(await P.textContent("#edSel")) && (await P.inputValue("#edName")) === "Shelf 6" && (await P.isHidden("#edbar [data-ed-add]")));
    ok("…placed in the middle of the warehouse", JSON.stringify(await selBox()) === JSON.stringify([519, 333, 68, 14]), JSON.stringify(await selBox()));
    ok("…with keyboard focus on it, so arrow keys move it", (await P.evaluate(() => document.activeElement?.dataset?.ed)) === "S4");
    // Rename: the plan shows the new name as it's typed (one letter at a time, as a person types).
    await P.fill("#edName", ""); await P.locator("#edName").pressSequentially("Returns shelf");
    ok("renaming a shelf shows the new name on the plan", (await planTexts(P)).includes("Returns shelf") && /Returns shelf/.test(await P.textContent("#edpanel h3")));
    // Turn a quarter turn: around its middle.
    await P.click('#edpanel [data-ed-act="turn"]');
    ok("Turn a quarter turn stands the shelf on end around its middle", JSON.stringify(await selBox()) === JSON.stringify([546, 306, 14, 68]), JSON.stringify(await selBox()));
    await P.keyboard.press("Control+z"); // keyboard focus is still on the Turn button
    ok("Ctrl+Z from the side panel's Turn button turns it back", JSON.stringify(await selBox()) === JSON.stringify([519, 333, 68, 14]), JSON.stringify(await selBox()));
    await edAct("undo");
    ok("…and the next Undo takes back the whole name at once", (await planTexts(P)).includes("Shelf 6") && !(await planTexts(P)).includes("Returns shelf") && (await P.inputValue("#edName")) === "Shelf 6");
    await P.fill("#edName", "Returns shelf");
    // Delete, and Undo brings it back.
    await P.click('#planwrap [data-ed="S2"]');
    await P.click('#edpanel [data-ed-act="delete"]');
    ok("Delete takes a shelf off the plan", (await P.locator('#planwrap [data-ed="S2"]').count()) === 0 && /Shelf 2 deleted/.test(await P.textContent("#edbar")) && /Nothing selected/.test(await panelText()));
    await edAct("undo");
    ok("…and Undo brings it back", (await P.locator('#planwrap [data-ed="S2"]').count()) === 1);
    // A tenant area: filled, with a colour; switched to a zone it's outlined and has no colour.
    await addOne("tenant");
    ok("Add › Tenant area gives a filled area with a colour", /Tenant area/.test(await panelText()) && await P.isVisible("#edColor") && (await P.inputValue("#edName")) === "New tenant area");
    await P.fill("#edName", "Test Builders");
    await P.fill("#edColor", "#aa3300");
    ok("its colour shows on the plan", (await P.locator('#planwrap rect[fill="#aa3300"]').count()) === 1);
    await P.check('#edpanel [name="edFill"][value="0"]');
    ok("switched to a zone it's outlined, without a colour", await P.isHidden("#edColor") && (await P.locator('#planwrap rect[fill="#aa3300"]').count()) === 0 && /Zone/.test(await P.textContent("#edpanel .edkind")));
    await P.check('#edpanel [name="edFill"][value="1"]');
    await addOne("zone");
    ok("Add › Zone gives an outlined area", (await P.inputValue("#edName")) === "New zone" && await P.isHidden("#edColor"));
    await P.fill("#edName", "Overflow");
    // Floor storage (BA:3): the next letter, B; renamed and turned, it keeps its letter.
    await addOne("floor");
    ok("Add › Floor storage gives Floor B, named Floor storage, with its letter in the side panel", /Floor storage · Floor B/.test(await P.textContent("#edpanel h3")) && (await P.inputValue("#edName")) === "Floor storage" && /Known as Floor B/.test(await panelText()));
    await P.fill("#edName", ""); await P.locator("#edName").pressSequentially("By Rack 2");
    await P.click('#edpanel [data-ed-act="turn"]');
    ok("renamed and turned, it keeps its letter, on the plan and in the side panel", (await planTexts(P)).includes("By Rack 2") && (await planTexts(P)).includes("Floor B") && /By Rack 2 · Floor B/.test(await P.textContent("#edpanel h3")));
    await P.click('#edpanel [data-ed-act="turn"]');
    // Delete takes it off; Undo brings it back with the same letter.
    const fb = await P.evaluate(() => document.activeElement?.dataset?.ed || document.querySelector("#planwrap [data-ed][aria-pressed=true]")?.dataset.ed);
    await P.click('#edpanel [data-ed-act="delete"]');
    const gone = (await P.locator(`#planwrap [data-ed="${fb}"]`).count()) === 0 && !(await planTexts(P)).includes("Floor B");
    await edAct("undo");
    ok("floor storage can be deleted, and Undo brings it back as Floor B", !!fb && gone && (await planTexts(P)).includes("Floor B"), fb);
    // A zone can be deleted too (and floor text turned, below).
    await addOne("zone");
    const z2 = await P.evaluate(() => document.activeElement?.dataset?.ed);
    await P.click('#edpanel [data-ed-act="delete"]');
    ok("an area can be deleted", !!z2 && (await P.locator(`#planwrap [data-ed="${z2}"]`).count()) === 0, z2);
    await addOne("label");
    await P.fill("#edName", "Fire exit");
    const ft = await selBox();
    await P.click('#edpanel [data-ed-act="turn"]');
    const ft2 = await selBox();
    ok("floor text can be turned (it then reads downward)", ft2[2] === ft[3] && ft2[3] === ft[2], JSON.stringify([ft, ft2]));
    // Typing in the panel, then tapping the plan: the arrow keys nudge again.
    await P.fill("#edName", "Fire exit");
    await P.click('#planwrap [data-ed="S5"]');
    const s5 = await selBox();
    await P.keyboard.press("ArrowRight");
    const nudged = await selBox();
    await P.keyboard.press("ArrowLeft");
    ok("after typing a name, tapping the plan lets the arrow keys nudge again", nudged[0] === s5[0] + 1, JSON.stringify([s5, nudged]));
    await addOne("stage");
    ok("Add › Stage zone gets the next stage zone number", (await P.inputValue("#edName")) === "Stage zone 3");
    // A dock: the next number, and it can't be renamed, turned or deleted.
    await addOne("dock");
    ok("Add › Dock gives Dock 5, which can't be renamed, turned or deleted", /Dock 5/.test(await P.textContent("#edpanel h3")) && (await P.locator("#edpanel #edName, #edpanel [data-ed-act]").count()) === 0 && /never|not renamed or deleted/.test(await panelText()));
    // Racks and the walls can't be turned or deleted either.
    await P.click('#planwrap [data-ed="R2"]');
    ok("a rack can't be renamed, turned or deleted", (await P.locator("#edpanel #edName, #edpanel [data-ed-act]").count()) === 0);
    // A selected rack opens its length and levels form; Save rack saves it straight away, the plan stays a draft.
    const racks0 = await get("meta/racks");
    ok("a selected rack opens its length and levels form", (await P.inputValue('#edpanel .rackform [name="len"]')) === "1300");
    await P.click('#edpanel .rackform [data-rk="addlvl"]');
    ok("…which can add a level", (await P.locator("#edpanel .rackform .lvrow").count()) === SETUP.racks.R2.levels.length + 1);
    await P.click('#edpanel .rackform [data-rk="rmlvl"][data-i="' + SETUP.racks.R2.levels.length + '"]');
    await P.fill('#edpanel .rackform [name="len"]', "1250");
    await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("ArrowUp"); await P.click('#planwrap [data-ed="R2"]');
    ok("selected again, a rack's form starts from what's saved", (await P.inputValue('#edpanel .rackform [name="len"]')) === "1300");
    await P.fill('#edpanel .rackform [name="len"]', "1250");
    await edAct("undo"); // takes back the nudge of Shelf 5, R2 still selected
    ok("Undo doesn't wipe a half-filled rack form", (await P.inputValue('#edpanel .rackform [name="len"]')) === "1250");
    await P.click('#edpanel .rackform button[type="submit"]');
    ok("Save rack saves the rack's length while the floor plan is still being edited", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.len === 1250)) && await P.isVisible("#edbar") && (await saved()).rev === 5 && (await P.inputValue('#edpanel .rackform [name="len"]')) === "1250");
    // A blank name can't be saved.
    await P.click('#planwrap [data-ed="S3"]');
    await P.fill("#edName", "");
    await edAct("save");
    ok("a shelf with no name can't be saved", /needs a name/.test(await P.textContent("#edbar")) && (await saved()).rev === 5);
    await P.fill("#edName", "Shelf 3 "); // a space at the end, then straight to Save
    await P.screenshot({ path: SHOTS + "edit-floor-plan-add-desktop.png" });
    // Save: every phone shows what was added and renamed.
    await edAct("save");
    const s6 = await until(async () => { const d = await saved(); return d && d.rev === 6 && d; });
    const kinds = s6 ? s6.items.filter(i => !SKETCH.some(o => o.id === i.id)).map(i => `${i.kind}:${i.name}${i.kind === "area" ? ":" + i.fill + ":" + i.color : ""}${i.kind === "floor" ? ":" + i.code : ""}`) : [];
    ok("a name typed with a space at the end saves on the first press, without the space", !!s6 && s6.items.find(i => i.id === "S3").name === "Shelf 3");
    ok("Save sends what was added, named as typed", JSON.stringify(kinds) === JSON.stringify(["shelf:Returns shelf", "area:Test Builders:true:#aa3300", "area:Overflow:false:#8a9499", "floor:By Rack 2:B", "label:Fire exit", "stage:Stage zone 3", "dock:Loading zone"]), JSON.stringify(kinds));
    ok("the other phone shows them without reloading", !!(await until(async () => { const t = await planTexts(ana.page); return ["Returns shelf", "Test Builders", "Overflow", "By Rack 2", "Floor B", "Fire exit", "Stage zone 3"].every(n => t.includes(n)); })) && (await ana.page.locator("#planwrap .p-dock").count()) === 5);
    // Docks are never taken away: the version before the last save had 4.
    await P.click("#editPlan");
    await edAct("prev");
    ok("the version before Dock 5 was added can't be brought back", /Docks can't be taken away/.test(await P.textContent("#edbar")) && (await P.locator('#planwrap [data-ed="D5"]').count()) === 1);
    // Nine docks is the most a dock label can number.
    for (let d = 6; d <= 9; d++) await addOne("dock");
    await edAct("add");
    ok("Add › Dock is turned off at 9 docks", await P.isDisabled('#edbar [data-ed-add="dock"]') && /9 is the most/.test(await P.textContent('#edbar [data-ed-add="dock"]')));
    // Floor A to Floor Z: Add › Floor storage is turned off at 26.
    await edAct("add"); // closes the Add menu the dock check left open
    for (let n = 3; n <= 26; n++) await addOne("floor");
    await edAct("add");
    ok("Add › Floor storage is turned off at 26, Floor A to Z", await P.isDisabled('#edbar [data-ed-add="floor"]') && /Floor A to Z are all used/.test(await P.textContent('#edbar [data-ed-add="floor"]')) && (await planTexts(P)).includes("Floor Z"));
    // Taken off the admins mid-edit: the rack form goes, and the message stays through later changes.
    await P.click('#planwrap [data-ed="R2"]');
    await allow("sam@example.com");
    await until(async () => /no longer an admin/.test(await P.textContent("#edbar")));
    await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("ArrowUp"); await P.click('#planwrap [data-ed="R2"]');
    ok("an admin taken off mid-edit loses the rack form, and keeps being told", /no longer an admin/.test(await P.textContent("#edbar")) && (await P.locator("#edpanel .rackform").count()) === 0);
    await allow("sam@example.com", { admin: true });
    await until(async () => await P.isVisible("#editPlan") || await P.isVisible("#edbar"));
    await edAct("cancel");
    await put("meta/racks", racks0);
  }

  // On a phone: the corner handles are big enough for a thumb, and the editor fits the screen.
  {
    const v = await person("sam@example.com", "Sam Rivera", { ...devices["iPhone 13"] });
    const p = v.page;
    await p.waitForSelector("#editPlan:not([hidden]):not([disabled])");
    await p.click("#editPlan");
    await p.click('#planwrap [data-ed="R3"]');
    const hs = await tapSizes(p, "#planwrap .ed-hh");
    ok("phone: corner handles are at least 44 px", hs.length === 4 && big44(hs), JSON.stringify(hs));
    const wide = await p.evaluate(() => { const W = document.documentElement.clientWidth; return document.documentElement.scrollWidth > W + 1 || [...document.querySelectorAll("#edbar button")].some(b => b.getBoundingClientRect().right > W + 1); });
    ok("phone: the editor fits the screen", !wide);
    await p.click('#planwrap [data-ed="S1"]');
    const pn = await p.evaluate(() => { const W = document.documentElement.clientWidth, P = document.getElementById("edpanel"); return { fits: P.getBoundingClientRect().right <= W + 1 && document.documentElement.scrollWidth <= W + 1 }; });
    pn.tall = tall44(await tapSizes(p, "#edpanel button, #edpanel input"));
    ok("phone: the side panel fits the screen, its buttons and fields 44 px tall", pn.fits && pn.tall, JSON.stringify(pn));
    await p.click('#planwrap [data-ed="R3"]');
    const rm = await tapSizes(p, "#edpanel .lvrow button");
    await p.locator("#edpanel").scrollIntoViewIfNeeded(); await p.screenshot({ path: SHOTS + "edit-floor-plan-panel-phone.png" });
    ok("phone: a rack's remove-level buttons are 44 px", big44(rm), JSON.stringify(rm));
    // Each level row holds name, height, weight limit (BA:4a) and remove: all inside the panel, 44 px tall, and the
    // number boxes wide enough to read "10000".
    const lr = await p.evaluate(() => { const P = document.getElementById("edpanel").getBoundingClientRect(); return [...document.querySelectorAll("#edpanel .lvrow")].map(r => [...r.querySelectorAll("input, button")].map(e => { const b = e.getBoundingClientRect(); return { n: e.name || "x", in: b.left >= P.left - 0.5 && b.right <= P.right + 0.5, w: b.width }; })); });
    const lrs = await tapSizes(p, "#edpanel .lvrow input, #edpanel .lvrow button");
    ok("phone: a rack's level rows fit the panel, 44 px tall, with a weight limit box on each", lr.length > 0 && lr.every(r => r.length === 4 && r.every(e => e.in) && r[2].n.startsWith("m") && r[2].w >= 64 && r[0].w >= 80) && tall44(lrs), JSON.stringify({ lr, lrs }));
    await p.screenshot({ path: SHOTS + "edit-floor-plan-phone.png" });
    await p.click('#edbar [data-ed-act="cancel"]');
    ok("phone: no errors in the console (editor)", v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
    await v.ctx.close();
  }

  // Back to GK's floor plan for the checks that follow.
  await put("meta/layout", { v: 3, items: SKETCH, rev: 7, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => (await walkNames(ana.page)).includes("G · H") && (await walkNames(P)).includes("G · H"));

  // BA:1 The building's real size: square feet for tenant space and for space that can't be used.
  // Expected numbers worked out by hand: 300 × 180 ft = 54,000 sq ft over walls drawn 950 × 576 units, so one square
  // unit is 54,000 / 547,200 sq ft. JK 179 × 263 = 47,077 → 4,646. HumRo 107 × 132 + 239 × 172 = 55,232 → 5,451.
  // Totals add the rounded rows: not usable 5,720 + 5,354 + 258 + 172 = 11,504.
  {
    const texts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
    const rows = p => p.evaluate(() => [...document.querySelectorAll("#space .sptenant, #space .spnotuse")].map(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" "))));
    ok("before the building's size is entered, the Space card says how to enter it, with no square feet anywhere", /select the warehouse walls/.test(await ana.page.textContent("#space")) && !(await texts(ana.page)).some(t => /sq ft/.test(t)));
    await P.click("#editPlan");
    // The walls are picked by their edge: the top wall between Rack 1 and Rack 2 (x 170, y 52 on the plan), nothing else there.
    const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 170 + m.e, m.d * 52 + m.f]; });
    await P.mouse.click(at[0], at[1]);
    ok("selecting the warehouse walls shows empty real length and width fields", await P.isVisible("#edLenFt") && await P.isVisible("#edWidFt") && (await P.inputValue("#edLenFt")) === "" && (await P.inputValue("#edWidFt")) === "");
    await P.locator("#edLenFt").pressSequentially("300");
    await edAct("save");
    ok("half a size can't be saved", /both the real length and width/.test(await P.textContent("#edbar")) && !(await saved()).items[0].lengthFt);
    await P.locator("#edWidFt").pressSequentially("1e"); // the number box can't read this yet
    await edAct("save");
    ok("a width the number box can't read isn't dropped: Save says what's wrong", /between 1 and 5,000 feet/.test(await P.textContent("#edbar")) && !(await saved()).items[0].lengthFt);
    await P.fill("#edWidFt", "");
    await P.locator("#edWidFt").pressSequentially("180");
    ok("as the width is typed, the plan shows each tenant area's square feet", (await texts(P)).includes("about 4,646 sq ft") && (await P.inputValue("#edWidFt")) === "180");
    await edAct("save");
    const sv = await until(async () => { const d = await saved(); const W = d && d.items.find(i => i.kind === "building"); return W && W.lengthFt === 300 && W.widthFt === 180 && d; });
    ok("Save keeps the real size with the floor plan", !!sv);
    const want = [["JK 4,646", "24hrOffice 1,383", "HumRo 5,451", "Total 11,480"], ["Office space 5,720", "Truck pickup 5,354", "Forklift charging 258", "Dock 4 loading 172", "Total 11,504"]];
    const got = await until(async () => { const r = await rows(ana.page); return JSON.stringify(r) === JSON.stringify(want) && r; });
    ok("the other phone's Space card shows tenant space (HumRo's two areas added up) and space that can't be used", !!got, JSON.stringify(await rows(ana.page)));
    ok("…with the building's size", /300 × 180 ft · 54,000 sq ft/.test(await ana.page.textContent("#space")));
    await ana.page.waitForTimeout(300);
    await P.locator("#planwrap").screenshot({ path: SHOTS + "space-plan-desktop.png" });
    ok("…and its floor plan shows JK's square feet, counted only for JK's own rectangle", (await texts(ana.page)).includes("about 4,646 sq ft"));
    // BA:3: Floor A is 250 × 55 plan units inside walls of 950 × 576 for 300 × 180 ft:
    // 13,750 × 54,000 / 547,200 = 1,356.9 → 1,357 sq ft. Floor storage is floor space: the tables above don't change.
    ok("…and Floor A's square feet", (await texts(ana.page)).includes("about 1,357 sq ft"), JSON.stringify((await texts(ana.page)).filter(t => /sq ft/.test(t))));
    // Ana is on a phone: the card fits the screen.
    await ana.page.locator("#spaceCard").scrollIntoViewIfNeeded();
    const fits = await ana.page.evaluate(() => { const W = document.documentElement.clientWidth, c = document.getElementById("spaceCard").getBoundingClientRect(); return c.right <= W + 1 && document.documentElement.scrollWidth <= W + 1 && c.width > 0; });
    await ana.page.screenshot({ path: SHOTS + "space-card-phone.png" });
    ok("phone: the Space card fits the screen", fits);
    await ana.page.evaluate(() => scrollTo(0, 0));
    await P.locator("#spaceCard").scrollIntoViewIfNeeded();
    await P.screenshot({ path: SHOTS + "space-card-desktop.png", fullPage: true });
    // Rows of the BA:1 tables only (tenant space, not usable); BA:2's tables are checked below.
    await put("meta/layout", { v: 3, items: SKETCH, rev: sv.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => /select the warehouse walls/.test(await ana.page.textContent("#space")));
  }

  // BA:2 Rack space (shelf area on every level) and floor space. Worked out by hand, every rack 3 levels:
  //   Rack 1 is 1,440 in = 120 ft long with one side; depth 42 in = 3.5 ft: shelf area 120 × 3.5 × 3 = 1,260 sq ft.
  //   Each level 420 sq ft. Rack 2: 100 ft, two sides: 100 × 3.5 × 2 × 3 = 2,100.
  //   A 40 in long item placed on Rack 1 adds 40 × 42 / 144 = 11.7 sq ft to its used.
  //   Floor space, building 300 × 180 ft = 54,000 sq ft over walls drawn 950 × 576, every rack 42 in deep:
  //   racks' floor (120 × 3.5) + 3 × (100 × 3.5 × 2) + (100 × 3.5) = 2,870; areas 232,886 and shelves 5,668 square
  //   units = 238,554 × 54,000 / 547,200 = 23,541.5 (shelves 559). The rows are shown rounded and floor space is what's
  //   left, so they add up to the building: 54,000 − 2,870 − 559 − 11,480 − 11,504 = 27,587.
  //   Rack 3 at 48 in: 100 × 4 × 2 × 3 = 2,400.
  {
    const base = Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })) }]));
    await put("meta/racks", { racks: base, updatedBy: "Test", updatedAt: Date.now() });
    const rackRows = p => p.evaluate(() => [...document.querySelectorAll("#space .sprack tbody tr, #space .sprack tfoot tr")].map(r => [...r.children].map(c => c.textContent.replace(/[▸▾]/g, "").trim()).join(" | ")));
    const row = async (p, name) => (await rackRows(p)).find(r => r.startsWith(name + " |")) || "";
    await until(async () => /Rack 1 \| Depth not entered/.test((await rackRows(ana.page)).join("\n")));
    ok("before any depth is entered, Rack space says so for each rack and names them", (await rackRows(ana.page)).filter(r => /Depth not entered/.test(r)).length === 5 && /No depth yet for Rack 1, Rack 2, Rack 3, Rack 4 and Rack 5/.test(await ana.page.textContent("#space")));
    await P.click("#editPlan");
    await P.click('#planwrap [data-ed="R1"]');
    const depthBox = '#edpanel .rackform [name="depth"]', saveRack = '#edpanel .rackform button[type="submit"]';
    ok("a selected rack's form has an empty depth field, 44 px tall", (await P.inputValue(depthBox)) === "" && tall44(await tapSizes(P, depthBox)));
    await P.locator(depthBox).pressSequentially("1e"); // the number box can't read this
    await P.click(saveRack);
    ok("a depth the number box can't read isn't dropped: Save rack says what's wrong", /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")) && !("depth" in ((await get("meta/racks")).racks.R1)));
    const lvBefore = await P.locator("#edpanel .rackform .lvrow").count();
    await P.click('#edpanel .rackform [data-rk="addlvl"]');
    ok("…nor wiped by adding a level: the form says what's wrong and doesn't redraw", (await P.locator("#edpanel .rackform .lvrow").count()) === lvBefore && /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")));
    await P.fill(depthBox, "8");
    await P.click(saveRack);
    ok("a depth under 12 in can't be saved", /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")) && !("depth" in ((await get("meta/racks")).racks.R1)));
    await P.fill(depthBox, "42");
    await P.click(saveRack);
    ok("Save rack saves the depth", !!(await until(async () => (await get("meta/racks"))?.racks?.R1?.depth === 42)));
    const r1 = await until(async () => { const r = await row(ana.page, "Rack 1"); return /^Rack 1 \| 1,260 \|/.test(r) && r; });
    ok("the other phone's Space card shows Rack 1's shelf area, used, free and % used", !!r1 && r1.split(" | ").length === 5, JSON.stringify(await rackRows(ana.page)));
    ok("…the racks without a depth still say so, and the total counts only Rack 1", /Rack 2 \| Depth not entered/.test((await rackRows(ana.page)).join("\n")) && /^Total \| 1,260 \|/.test(await row(ana.page, "Total")));
    // Emptied again: not entered (deleted from the database, not left behind by the merge).
    await P.fill(depthBox, "");
    await P.click(saveRack);
    ok("an emptied depth is taken out of the database", !!(await until(async () => { const r = (await get("meta/racks"))?.racks?.R1; return r && !("depth" in r); })));
    ok("…and the other phone says Depth not entered again", !!(await until(async () => /^Rack 1 \| Depth not entered/.test(await row(ana.page, "Rack 1")))));
    await P.fill(depthBox, "42");
    await P.click(saveRack);
    await until(async () => (await get("meta/racks"))?.racks?.R1?.depth === 42);
    // A form open before another admin saved a depth: saving a different change keeps their depth.
    await P.click('#planwrap [data-ed="R3"]');
    ok("…Rack 3's form opens with no depth", (await P.inputValue(depthBox)) === "");
    const rk = (await get("meta/racks")).racks;
    await put("meta/racks", { racks: { ...rk, R3: { ...rk.R3, depth: 48 } }, updatedBy: "Lee K.", updatedAt: Date.now() });
    await until(async () => /^Rack 3 \| 2,400 \|/.test(await row(P, "Rack 3")));
    await P.fill('#edpanel .rackform [name="len"]', "1210");
    await P.click(saveRack);
    const r3 = await until(async () => { const r = (await get("meta/racks"))?.racks?.R3; return r && r.len === 1210 && r; });
    ok("a rack form open before another admin saved a depth keeps their depth when it saves", !!r3 && r3.depth === 48, JSON.stringify(r3));
    await P.click('#edbar [data-ed-act="cancel"]');
    // Edit rack in an aisle saves the depth too.
    await P.click('#fill [data-face="R2w"]');
    await P.waitForSelector("#av:not([hidden])");
    await P.click("#editRack");
    await P.fill('#side .rackform [name="depth"]', "36");
    await P.click('#side .rackform button[type="submit"]');
    ok("Edit rack in an aisle saves the depth", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.depth === 36)));
    await P.click("#back");
    await P.waitForSelector("#ov:not([hidden])");
    // Tapping a rack opens its levels, top first; it stays open when the card is drawn again by a live change.
    await until(async () => /^Rack 1 \| 1,260/.test(await row(ana.page, "Rack 1")));
    await ana.page.locator("#spaceCard").scrollIntoViewIfNeeded();
    await ana.page.click('#space [data-sprack="R1"]');
    const lv = await rackRows(ana.page);
    ok("tapping a rack shows its levels, top first, each with its shelf area", lv.slice(1, 4).map(r => r.split(" | ").slice(0, 2).join(" ")).join(",") === "Top 420,Middle 420,Bottom 420" && (await ana.page.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) === "true", JSON.stringify(lv));
    ok("…and one line per level across the racks", /Top: \d+% used · Middle: \d+% used · Bottom: \d+% used/.test(await ana.page.textContent("#space .splv")));
    // Placing an item on Rack 1 (scan the item, then a rack label) raises Rack 1's used. 40 × 44 in: 44 in front to
    // back fits a 42 in rack side (up to 45 in; a 48 in side would be too deep).
    const usedOf = r => +r.split(" | ")[2].replace(/,/g, "");
    const before = usedOf(await row(ana.page, "Rack 1"));
    await put("items/ba2", { code: codeFor(950), customer: "Test Builders", job: "Rack Space", po: "", type: "box", l: 40, w: 44, h: 20, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" });
    await until(async () => /Rack Space/.test(await sam.page.textContent("#nsList"))); // Sam's phone knows the item
    const spot = roomy((await list("items")).filter(i => i.rack === "R1"), [], "");
    await openScan(sam.page);
    await typeCode(sam.page, codeFor(950));
    await typeCode(sam.page, spot.code);
    const placed = await until(async () => (await get("items/ba2"))?.rack === "R1");
    const scanSaid = await sam.page.textContent("#scan");
    await closeScan(sam.page);
    const after = await until(async () => { const u = usedOf(await row(ana.page, "Rack 1")); return u !== before && u; });
    ok("placing a 40 in item on Rack 1 adds about 12 sq ft to its used", after !== null && Math.abs(after - before - 11.7) <= 1, JSON.stringify([before, after, spot && spot.code, placed, scanSaid.slice(0, 200)]));
    ok("…and Rack 1 stays open on the other phone after that change", (await ana.page.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) === "true" && (await rackRows(ana.page)).some(r => r.startsWith("Top |")));
    // Floor space: once the building's size and every rack's depth are in.
    const all42 = Object.fromEntries(Object.entries(base).map(([id, r]) => [id, { ...r, depth: 42 }]));
    await put("meta/racks", { racks: all42, updatedBy: "Test", updatedAt: Date.now() });
    const sized = SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
    await put("meta/layout", { v: 3, items: sized, rev: 50, updatedBy: "Test", updatedAt: Date.now() });
    const split = p => p.evaluate(() => [...document.querySelectorAll("#space .spsplit tbody tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" ")));
    const wantSplit = ["Floor space 28,057", "Racks 2,400", "Shelves 559", "Tenant space 11,480", "Not usable 11,504"];
    const gotSplit = await until(async () => { const r = await split(ana.page); return JSON.stringify(r) === JSON.stringify(wantSplit) && r; });
    ok("the building is split into floor space, racks, shelves, tenant space and not usable", !!gotSplit, JSON.stringify(await split(ana.page)));
    // The "Of building" column, pinned for this plan (retro BA:2b: a refactor changed shares unnoticed). Each share is
    // its sq ft over 54,000: the split and the totals from the shown sq ft, an area from its exact sq ft (the unit test
    // "an area's share of the building is from its exact square feet" covers where those two differ).
    // Racks 42 in deep: Rack 1 120 ft × 3.5 = 420, Racks 2 and 3 100 × 7 = 700 each, Rack 4 47.33 × 7 = 331.3, Rack 5
    // 71 × 3.5 = 248.5: 2,400 (4 and 6 bays of 142 in; 2,870 when they were 100 ft).
    //   Split: 28,057 52% · 2,400 4% · 559 1% · 11,480 21% · 11,504 21%. Tenant: JK 4,646 9% · 24hrOffice 1,383 3% ·
    //   HumRo 5,451 10% · Total 21%. Not usable: Office space 5,720 11% · Truck pickup 5,354 10% · Forklift charging
    //   258 and Dock 4 loading 172 under 1% · Total 21%.
    const shares = await ana.page.evaluate(() => [...document.querySelectorAll("#space .spsplit, #space .sptenant, #space .spnotuse")].flatMap(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => `${r.children[0].textContent} ${r.children[2]?.textContent}`)));
    const wantShares = ["Floor space 52%", "Racks 4%", "Shelves 1%", "Tenant space 21%", "Not usable 21%", "JK 9%", "24hrOffice 3%", "HumRo 10%", "Total 21%",
      "Office space 11%", "Truck pickup 10%", "Forklift charging under 1%", "Dock 4 loading under 1%", "Total 21%"];
    ok("the Space card's shares of the building are as worked out by hand", JSON.stringify(shares) === JSON.stringify(wantShares), JSON.stringify(shares));
    // Every table on the Space card adds up: rows to their Total row, a rack's levels to the rack, Free = Sq ft − Used,
    // and the building split to the building (retro: rounding mismatches came up in both BA:1 and BA:2).
    const sums = await ana.page.evaluate(() => {
      const n = t => +String(t).replace(/[^0-9.]/g, ""), bad = [];
      const cells = r => [...r.children].slice(1).map(c => c.textContent);
      for (const t of document.querySelectorAll("#space .sptbl")) {
        const top = [...t.querySelectorAll("tbody tr:not(.splvl)")].filter(r => r.children.length > 2), foot = t.querySelector("tfoot tr");
        const isRack = t.classList.contains("sprack") || t.classList.contains("spshelf"), cols = isRack ? [0, 1, 2] : [0];
        const sumOf = (rows, k) => rows.reduce((a, r) => a + n(cells(r)[k]), 0);
        if (foot) for (const k of cols) if (sumOf(top, k) !== n(cells(foot)[k])) bad.push(`${t.querySelector("th").textContent} column ${k + 1}: rows ${sumOf(top, k)}, total ${n(cells(foot)[k])}`);
        if (isRack) for (const r of t.querySelectorAll("tbody tr, tfoot tr")) { const c = cells(r); if (c.length === 4 && n(c[0]) - n(c[1]) !== n(c[2])) bad.push(`${r.children[0].textContent}: ${c.join(" ")}`); }
        if (isRack) for (const r of t.querySelectorAll("tbody tr.sprow")) {
          const lv = []; let x = r.nextElementSibling; while (x && x.classList.contains("splvl")) { lv.push(x); x = x.nextElementSibling; }
          if (lv.length) for (const k of [0, 1, 2]) if (sumOf(lv, k) !== n(cells(r)[k])) bad.push(`${r.children[0].textContent} levels column ${k + 1}`);
        }
        if (t.classList.contains("spsplit")) { const b = n(document.querySelector("#space .spsize b").textContent); if (sumOf(top, 0) !== b) bad.push(`split ${sumOf(top, 0)} vs building ${b}`); }
      }
      return bad;
    });
    ok("every table on the Space card adds up (totals, a rack's levels, free, the building split)", sums.length === 0, sums.join("; "));
    // Export to Excel on Sam's computer (Ana's first export is offline, below): the Space sheet holds the card's
    // numbers, row for row. Rack 1 is opened, so its levels are on the card too.
    {
      await until(async () => JSON.stringify(await split(P)) === JSON.stringify(wantSplit));
      if ((await P.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) !== "true") await P.click('#space [data-sprack="R1"]');
      const x = await exportXlsx(P), sp = x.sheet("Space"), fmt = n => (typeof n === "number" ? n.toLocaleString("en-US") : String(n)),
        pcText = f => { const p = f * 100; return p > 0 && p < 1 ? "under 1%" : Math.round(p) + "%"; },
        from = title => sp.slice(sp.findIndex(r => r[0] === title && typeof r[1] === "string" && r[1]) + 1).filter((r, i, a) => !a.slice(0, i + 1).some(q => !q.length)); // from a heading row (its other cells are words) to the next blank row
      const sheetSplit = from("The building").slice(0, 5).map(r => `${r[0]} ${fmt(r[1])}`);
      const sheetRacks = from("Rack space").filter(r => r[1] === "All levels" || r[0] === "Total" || r[0] === "Rack 1")
        .map(r => [r[1] === "All levels" || r[0] === "Total" ? r[0] : r[1], ...r.slice(2, 5).map(fmt), pcText(r[5])].join(" | "));
      const cardOthers = await P.evaluate(() => [...document.querySelectorAll("#space .sptenant, #space .spnotuse")].flatMap(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" "))));
      const sheetOthers = [...from("Tenant space"), ...from("Not usable")].map(r => `${r[0]} ${fmt(r[1])}`);
      const card = { split: await split(P), racks: await rackRows(P), others: cardOthers }, sheet = { split: sheetSplit, racks: sheetRacks, others: sheetOthers };
      ok("Export to Excel downloads an .xlsx with an Items sheet, a Space sheet and a Storage sheet", /^warehouse-\d{4}-\d\d-\d\d\.xlsx$/.test(x.name) && x.names.join() === "Items,Space,Storage", `${x.name} ${x.names}`);
      ok("…the Space sheet has the Space card's numbers, row for row (the split, every rack, Rack 1's levels, tenant space, not usable)", JSON.stringify(card) === JSON.stringify(sheet), JSON.stringify({ card, sheet }));
    }
    ok("…and floor space says how much loads use (none on the floor yet)", /Used: 0 sq ft \(0% of the building\), by loads in floor storage/.test(await ana.page.textContent("#space")), await ana.page.textContent("#space"));
    // Ana is on a phone: the card fits, and the rack buttons are big enough for a thumb.
    const fit = await ana.page.evaluate(() => { const W = document.documentElement.clientWidth, c = document.getElementById("spaceCard").getBoundingClientRect(); return { fits: c.right <= W + 1 && document.documentElement.scrollWidth <= W + 1 }; });
    fit.tall = tall44(await tapSizes(ana.page, "#space .sptog"));
    await ana.page.locator("#space .sprack").scrollIntoViewIfNeeded();
    await ana.page.screenshot({ path: SHOTS + "rack-space-phone.png" });
    ok("phone: the Space card with rack space fits the screen; rack buttons are 44 px tall", fit.fits && fit.tall, JSON.stringify(fit));
    await P.locator("#spaceCard").scrollIntoViewIfNeeded();
    await P.screenshot({ path: SHOTS + "rack-space-desktop.png", fullPage: true });
    // BA:3 review: floor storage of awkward shapes keeps its words inside it, on a desktop and a phone (measured on
    // screen, real fonts). One small, one turned thin, one with a very long name, one short and wide, and one drawn
    // wholly over JK, which has no square feet of its own (JK's): it says nothing rather than "0 sq ft".
    const odd = [
      { id: "F2", kind: "floor", name: "Floor storage", code: "B", x: 150, y: 380, w: 40, h: 20 },
      { id: "F3", kind: "floor", name: "By Rack 2", code: "C", x: 270, y: 60, w: 30, h: 160 },
      { id: "F4", kind: "floor", name: "Overflow for the oversize crates from the Harbor Clinic job", code: "D", x: 160, y: 520, w: 120, h: 60 },
      { id: "F5", kind: "floor", name: "Floor storage", code: "E", x: 300, y: 600, w: 250, h: 14 },
      { id: "F6", kind: "floor", name: "On JK", code: "F", x: 580, y: 200, w: 100, h: 60 },
    ];
    await put("meta/layout", { v: 3, items: [...sized, ...odd], rev: 51, updatedBy: "Test", updatedAt: Date.now() });
    const floorFit = p => p.evaluate(() => [...document.querySelectorAll("#planwrap [data-floor]")].map(g => {
      const r = g.querySelector("rect").getBoundingClientRect(), t = [...g.querySelectorAll("text")];
      return { id: g.dataset.floor, words: t.map(e => e.textContent), out: t.filter(e => { const q = e.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5; }).map(e => e.textContent) };
    }));
    for (const [who, page] of [["desktop", P], ["phone", ana.page]]) {
      const got = await until(async () => { const f = await floorFit(page); return f.length === 6 && f; });
      const by = id => (got || []).find(f => f.id === id) || { words: [], out: ["missing"] };
      ok(`${who}: floor storage of any shape keeps its words inside it, and always shows its letter`, !!got && got.every(f => !f.out.length && f.words.some(w => /^Floor [A-F]$/.test(w))), JSON.stringify(got));
      ok(`${who}: …a very long name is cut short; floor storage drawn over a tenant area shows no square feet`, /…$/.test(by("F4").words[0]) && !by("F6").words.some(w => /sq ft/.test(w)) && by("F1").words.includes("about 1,357 sq ft"), JSON.stringify([by("F4"), by("F6"), by("F1")]));
    }
    await ana.page.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-shapes-phone.png" });
    await P.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-shapes-desktop.png" });
    await put("meta/racks", { racks: base, updatedBy: "Test", updatedAt: Date.now() });
    await put("meta/layout", { v: 3, items: SKETCH, rev: 52, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => /select the warehouse walls/.test(await ana.page.textContent("#space")));
  }
}

await sectionClean("edit floor plan (admins)");
// ================= on the floor (BA:4b) =================
{
  const P = sam.page, A = ana.page;
  // The built-in plan with the building's size, and a small Floor B by Dock 2.
  const sized = SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
  await put("meta/layout", { v: 3, items: [...sized, { id: "F2", kind: "floor", name: "By Dock 2", code: "B", x: 150, y: 380, w: 40, h: 20 }], rev: 53, updatedBy: "Test", updatedAt: Date.now() });
  const floorRow = (p, c) => p.evaluate(c => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("Floor " + c)), c);
  const bRow = await until(() => floorRow(P, "B"));
  const bSqft = bRow ? +bRow[1].replace(/,/g, "") : NaN; // its own square feet, as worked out in BA:3 (spaceOf)
  // (BA:3's sketch: Floor A's 250 × 55 units are 1,357 sq ft, so Floor B's 40 × 20 are about 79: room for the first load, not both.)
  ok("the Space card has a row per floor storage, Floor B with its own square feet", !!bRow && bSqft > 64 + 13 && bSqft < 64 + 20, JSON.stringify(bRow));
  // Three loads that need a spot: 96 × 96 in (64 sq ft), 60 × 48 in (20 sq ft) and 30 × 120 in (25 sq ft; 30 in along a rack).
  const base = { customer: "Test Builders", po: "", type: "pallet", h: 40, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" };
  await putMany([
    ["items/fl1", { ...base, code: codeFor(970), job: "Floor Load One", l: 96, w: 96 }],
    ["items/fl2", { ...base, code: codeFor(971), job: "Floor Load Two", l: 60, w: 48 }],
    ["items/fl3", { ...base, code: codeFor(972), job: "Floor Load Three", l: 30, w: 120 }],
  ]);
  await until(async () => /Floor Load Three/.test(await nsText(A)) && /Floor Load Three/.test(await nsText(P)));
  // Ana scans the first load, then Floor B's label: it's on the floor, stored, with no rack.
  await openScan(A);
  await typeCode(A, codeFor(970)); await typeCode(A, "F-B");
  const f1 = await until(async () => { const d = await get("items/fl1"); return d?.floor === "B" && d; });
  ok("scanning an item, then a floor storage label, puts it in that floor storage", !!f1 && f1.status === "stored" && f1.rack === null && !("level" in f1) && f1.hist?.at(-1)?.to === "Floor B" && f1.hist.at(-1).how === "scan", JSON.stringify(f1));
  ok("…the scan card says so", /Put Test Builders · Floor Load One on Floor B/.test(await A.textContent("#sstate")));
  const seen = await until(async () => { const t = await search(P, "Floor Load One"); return /On the floor · Floor B/.test(t) && t; });
  ok("…and the other phone finds it by search, on the floor in Floor B", !!seen, await P.textContent("#res"));
  await clearSearch(P);
  // The second load needs 20 sq ft; Floor B has bSqft − 64 left: it warns, and nothing is saved until Put it there anyway.
  await typeCode(A, codeFor(971)); await typeCode(A, "fb"); // typed short
  const warn = (await until(async () => { const t = await A.textContent("#sstate"); return /looks full/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("floor storage that looks full warns, saying what's free and what's needed", /Floor B looks full: \d+ sq ft free, this needs 20\./.test(warn) && (await get("items/fl2")).status === "needsSpot", warn);
  const freeSaid = +(warn.match(/full: (\d+) sq ft free/) || [])[1];
  ok("…the free square feet are Floor B's less the first load's, as on the Space card", freeSaid === bSqft - 64, JSON.stringify([freeSaid, bSqft]));
  // Choose another: the list of floor storage, for the load in hand. Closed again, the load is still in hand.
  await A.click('#sstate [data-sc="floorchoose"]');
  await A.waitForSelector("#floorDlg:not([hidden])");
  ok("…Choose another lists the floor storage for it", /Put on the floor/.test(await A.textContent("#floorTitle")) && /Floor Load Two/.test(await A.textContent("#floorBody")) && /Floor B · By Dock 2/.test(await A.textContent("#floorBody")));
  await A.click("#floorClose");
  await openScan(A);
  await typeCode(A, "Floor B");
  await until(async () => /looks full/.test(await A.textContent("#sstate")));
  await A.click('#sstate [data-sc="floorany"]');
  ok("Put it there anyway puts it there", !!(await until(async () => (await get("items/fl2"))?.floor === "B")));
  ok("…and Floor B's used is both loads, on the other phone's Space card", !!(await until(async () => (await floorRow(P, "B"))?.[2] === "84")), JSON.stringify(await floorRow(P, "B")));
  // Stacked on the first: it takes no floor space.
  await A.check('#sstate [data-sc="stack"]');
  ok("Stacked on another load is saved", !!(await until(async () => (await get("items/fl2"))?.stacked === true)));
  ok("…and a stacked load isn't counted in used", !!(await until(async () => (await floorRow(P, "B"))?.[2] === "64")), JSON.stringify(await floorRow(P, "B")));
  ok("…floor space used says so too", /Used: 64 sq ft/.test(await P.textContent("#space")));
  await A.screenshot({ path: SHOTS + "floor-scan-phone.png" });
  await closeScan(A);
  // Put on the floor from the Needs a spot card: choose Floor A from the list.
  await P.click(`#nsList [data-ns="fl3"]`);
  await P.click('#nsList [data-nsdo="floor"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  const choose = await P.textContent("#floorBody");
  ok("Put on the floor lists every floor storage with what's free", /Floor A/.test(choose) && /Floor B · By Dock 2/.test(choose) && /2 loads · looks full/.test(choose) && /1,357 sq ft free/.test(choose), choose);
  await P.waitForTimeout(300); // the pop-up fades in
  await P.screenshot({ path: SHOTS + "floor-choose-desktop.png" });
  await P.click('#floorBody [data-flput="A"]');
  ok("…choosing one puts it there", !!(await until(async () => { const d = await get("items/fl3"); return d?.floor === "A" && d.status === "stored"; })));
  ok("…then its menu offers Stacked on another load", await P.isVisible('#floorBody [data-fl="stack"]') && /Put Test Builders · Floor Load Three on Floor A/.test(await P.textContent("#floorBody")));
  await P.check('#floorBody [data-fl="stack"]');
  ok("…ticked there, it's saved as stacked", !!(await until(async () => (await get("items/fl3"))?.stacked === true)));
  await P.uncheck('#floorBody [data-fl="stack"]');
  ok("…and unticked, it isn't any more", !!(await until(async () => { const d = await get("items/fl3"); return d && !("stacked" in d); })));
  await P.click('#floorBody [data-fl="flag"]');
  ok("Flag needs attention from a load's menu: it's listed under Needs attention on the other phone", !!(await until(async () => (await get("items/fl3"))?.flag === true && /Floor Load Three/.test(await A.textContent("#attn")))), await A.textContent("#attn"));
  await P.click('#floorBody [data-fl="flag"]');
  await until(async () => (await get("items/fl3"))?.flag === false);
  await P.click("#floorClose");
  // A load's pop-up from search: move it to Floor B, which looks full, then Put it there anyway; then Undo.
  await search(P, "Floor Load Three");
  await P.click('#rlist [data-item="fl3"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  ok("tapping a load on the floor in search opens its pop-up", /On the floor/.test(await P.textContent("#floorTitle")) && /now Floor A/.test(await P.textContent("#floorBody")));
  await P.click('#floorBody [data-fl="choose"]');
  await P.click('#floorBody [data-flput="B"]');
  ok("…a full floor storage in the list warns first", /Floor B looks full/.test(await P.textContent("#floorBody")) && (await get("items/fl3")).floor === "A");
  await P.click('#floorBody [data-anyway]');
  ok("…and Put it there anyway moves it", !!(await until(async () => (await get("items/fl3"))?.floor === "B")));
  await P.click('#floorBody [data-fl="undo"]');
  ok("…Undo puts it back on Floor A", !!(await until(async () => (await get("items/fl3"))?.floor === "A")));
  // Retro 2026-12-09: two quick changes to one load both stick on screen. The database's answer to the first change
  // must never put the box back while the second is on its way (the stale-answer bug fixed in src/sync.js).
  await search(P, "Floor Load Three");
  await P.click('#rlist [data-item="fl3"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  const flips = await P.evaluate(async () => {
    const box = () => document.querySelector('#floorBody [data-fl="stack"]'), wait = ms => new Promise(r => setTimeout(r, ms));
    const seen = [];
    for (const gap of [0, 20, 50, 80, 120, 160, 220, 300]) {
      box().click(); // ticked
      await wait(gap);
      box().click(); // unticked again
      for (const t = Date.now(); Date.now() - t < 700; await wait(5)) if (!box() || box().checked) { seen.push(gap); break; }
    }
    return seen;
  });
  ok("two quick changes to one load both stick: ticked then unticked, it never shows ticked again", flips.length === 0, "flipped back after gaps of " + flips.join(", ") + " ms");
  ok("…and the database ends unticked too", !!(await until(async () => { const d = await get("items/fl3"); return d && !("stacked" in d) && d.floor === "A"; })), JSON.stringify(await get("items/fl3")));
  await P.click("#floorClose");
  // Retro 2026-12-09: every list and print path survives loads on the floor (three review findings were crashes here).
  // Now Floor B has Floor Load One and Two (stacked) and Floor A has Floor Load Three.
  {
    const e0 = [sam.errors.length, ana.errors.length];
    const popup = async (id, name) => { await search(P, name); await P.click(`#rlist [data-item="${id}"]`); await P.waitForSelector("#floorDlg:not([hidden])"); };
    for (const [who, p] of [["Sam", P], ["Ana", A]]) {
      ok(`${who}: Recently moved lists loads on the floor`, !!(await until(async () => /Floor Load Three/.test(await p.textContent("#recent")))), await p.textContent("#recent"));
      ok(`${who}: the Space card and Trends draw with loads on the floor`, (await p.locator("#space .spfloor").count()) === 1 && (await p.textContent("#trends")).trim().length > 0);
      const t = await search(p, "Floor Load");
      ok(`${who}: search finds every load on the floor`, (t.match(/On the floor · Floor/g) || []).length === 3, t);
      await clearSearch(p);
    }
    // Every load on the floor on the pick list, printed, then taken off.
    for (const [id, name] of [["fl1", "Floor Load One"], ["fl2", "Floor Load Two"], ["fl3", "Floor Load Three"]]) {
      await popup(id, name);
      await P.click('#floorBody [data-fl="pick"]');
      await P.click("#floorClose");
    }
    await clearSearch(P);
    await P.click("#pickOv");
    const pk = await P.textContent("#pickBody");
    ok("the pick list groups every load on the floor by its floor storage", /Floor A/.test(pk) && /Floor B/.test(pk) && ["One", "Two", "Three"].every(n => pk.includes("Floor Load " + n)), pk);
    const pr = await P.evaluate(() => window.__printed || 0);
    await P.click('#pick [data-pk="print"]');
    ok("…and prints", !!(await until(async () => (await P.evaluate(() => window.__printed || 0)) > pr)));
    for (const id of ["fl1", "fl2", "fl3"]) await P.click(`#pick [data-pk="rm"][data-id="${id}"]`);
    await P.click('#pick [data-close="pick"]');
    // Print label from a load's pop-up: one label, printed.
    await popup("fl3", "Floor Load Three");
    await P.click('#floorBody [data-fl="print"]');
    ok("Print label from a load's pop-up shows its one label, on Scanning info", (await P.isVisible("#scanPage")) && /One label for/.test(await P.textContent("#labSum")) && (await P.locator("#pgwrap .lab").count()) === 1, await P.textContent("#labSum"));
    const lp = await P.evaluate(() => window.__printed || 0);
    await P.click("#labPrint");
    ok("…and prints it", !!(await until(async () => (await P.evaluate(() => window.__printed || 0)) > lp)));
    await toMap(P);
    // Find a spot on a rack from a load's pop-up.
    await popup("fl3", "Floor Load Three");
    await P.click('#floorBody [data-fl="spot"]');
    ok("Find a spot on a rack from a load's pop-up lists spots for it", await P.isVisible("#spot") && /Floor Load Three/.test(await P.textContent("#spotBody")), (await P.textContent("#spotBody")).slice(0, 300));
    await P.click("#spotClose");
    // Count opens with loads on the floor.
    await clearSearch(P);
    await P.click("#countOv");
    ok("Count opens with loads on the floor", await P.isVisible("#count") && (await P.textContent("#countBody")).trim().length > 0);
    await P.click('#count [data-close="count"]');
    // Export: every load on the floor is in the Items sheet.
    const xi = (await exportXlsx(P)).sheet("Items"), whc = xi[0].indexOf("Where");
    ok("Export to Excel has every load on the floor", [970, 971, 972].every(n => /^Floor [AB]/.test(String((xi.find(r => r[4] === codeFor(n)) || [])[whc]))));
    // Pick up to scan from a load's pop-up: the scan screen opens with it in hand (used by the rack scan below).
    await popup("fl3", "Floor Load Three");
    await P.click('#floorBody [data-fl="pickup"]');
    ok("Pick up to scan from a load's pop-up opens the scan screen with it in hand", await P.isVisible("#scan") && /Floor Load Three/.test(await P.textContent("#scan")));
    const fresh = [...sam.errors.slice(e0[0]), ...ana.errors.slice(e0[1])];
    ok("every list and print path survives loads on the floor: no page errors on either phone", fresh.length === 0, fresh.slice(0, 3).join(" | "));
  }
  // Moving off the floor is a scan of a rack label: floor stays as null (never deleted, ADR 0011).
  const spot = roomy((await list("items")).filter(i => i.status !== "shipped"));
  await openScan(P);
  await typeCode(P, codeFor(972)); await typeCode(P, spot.code);
  const off = await until(async () => { const d = await get("items/fl3"); return d?.rack && d; });
  ok("scanning a load on the floor, then a rack label, moves it onto the rack; floor is kept as null", !!off && off.floor === null && !("stacked" in off) && off.status === "stored", JSON.stringify(off));
  await closeScan(P);
  // From an aisle: the item's menu (press and hold, or right-click) has Put on the floor. Floor B looks full: anyway.
  await search(P, "Floor Load Three");
  await P.click('#rlist [data-item="fl3"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.locator('#scroller .it[data-id="fl3"]').click({ button: "right" });
  await P.click('#qmenu [data-q="floor"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  await P.click('#floorBody [data-flput="B"]');
  await P.click("#floorBody [data-anyway]");
  ok("Put on the floor from an item's menu in an aisle takes it off the rack", !!(await until(async () => { const d = await get("items/fl3"); return d?.floor === "B" && d.rack === null; })), JSON.stringify(await get("items/fl3")));
  await P.click("#floorClose");
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  // Shipping from the floor, and Undo.
  await openScan(P);
  await typeCode(P, codeFor(970)); await typeCode(P, "D-1");
  ok("a load on the floor ships from a dock", !!(await until(async () => (await get("items/fl1"))?.status === "shipped")));
  await P.click('#sstate [data-sc="undo"]');
  ok("…and Undo brings it back to Floor B", !!(await until(async () => { const d = await get("items/fl1"); return d?.status === "stored" && d.floor === "B" && !("shippedAt" in d); })));
  await closeScan(P);
  // Floor storage labels: one per floor storage.
  await toScanInfo(P);
  await P.selectOption("#labWhat", "floor");
  const labs = await P.evaluate(() => [...document.querySelectorAll("#pgwrap .lab")].map(l => l.dataset.code));
  ok("Print labels › Floor storage labels: one label per floor storage, then On the floor – other (BA:4c)", JSON.stringify(labs) === JSON.stringify(["F-A", "F-B", "F-OTHER"]), JSON.stringify(labs));
  await P.selectOption("#labWhat", "rack");
  await toMap(P);
  // The pick list groups loads on the floor under their floor storage.
  await P.click("#pickOv");
  const listsBefore = await P.evaluate(() => window.__app.lists("fl1"));
  await P.fill("#pickIn", "Floor Load One"); await P.press("#pickIn", "Enter");
  ok("the pick list takes a load on the floor, under its floor storage", !!(await until(async () => /Floor B\s*Test Builders · Floor Load One/.test(await P.textContent("#pickBody")))),
    (await P.textContent("#pickBody")) + " | Sam's lists before: " + JSON.stringify(listsBefore) + ", after: " + JSON.stringify(await P.evaluate(() => window.__app?.lists?.("fl1")).catch(e => String(e))) + " | db: " + JSON.stringify(await get("items/fl1")));
  const printed = await P.evaluate(() => window.__printed || 0);
  await P.click('#pick [data-pk="print"]');
  ok("…and the pick list prints with it", !!(await until(async () => (await P.evaluate(() => window.__printed || 0)) > printed)));
  await P.click('#pick [data-pk="rm"][data-id="fl1"]');
  await P.click('#pick [data-close="pick"]');
  // Export: where it is, and the Space sheet's floor storage.
  const x = await exportXlsx(P), it = x.sheet("Items"), wh = it[0].indexOf("Where");
  ok("Export to Excel: a load on the floor says where it is", (it.find(r => r[4] === codeFor(971)) || [])[wh] === "Floor B, stacked", JSON.stringify(it.find(r => r[4] === codeFor(971))));
  ok("…and the Space sheet has floor storage, used as on the card", JSON.stringify(x.sheet("Space").find(r => r[0] === "Floor B")?.slice(0, 4)) === JSON.stringify(["Floor B", "By Dock 2", bSqft, Number((await floorRow(P, "B"))[2])]) && (await floorRow(P, "B"))[2] === "89", JSON.stringify(x.sheet("Space").find(r => r[0] === "Floor B")) + " card " + JSON.stringify(await floorRow(P, "B")));
  // Edit floor plan: floor storage with loads on it can't be deleted.
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="F2"]');
  ok("the side panel says how many loads are on a floor storage", /3 loads are on it/.test(await P.textContent("#edpanel")));
  await P.click('#edpanel [data-ed-act="delete"]');
  ok("deleting floor storage with loads on it is refused", /Floor B can't be deleted: 3 loads are on it\. Move them first\./.test(await P.textContent("#edbar")) && (await P.locator('#planwrap [data-ed="F2"]').count()) === 1);
  // An empty one goes, with a reminder to take its label down.
  await P.click('#planwrap [data-ed="F1"]');
  await P.click('#edpanel [data-ed-act="delete"]');
  ok("deleting an empty one reminds to take its label down", /Take down the Floor A label/.test(await P.textContent("#edbar")), await P.textContent("#edbar"));
  await P.click('#edbar [data-ed-act="cancel"]');
  // Tidy up: the loads leave (shipped), and the built-in plan comes back.
  for (const id of ["fl1", "fl2", "fl3"]) { const d = await get("items/" + id); await put("items/" + id, { ...d, status: "shipped", shippedAt: Date.now(), dock: 1 }); }
  await put("meta/layout", { v: 3, items: SKETCH, rev: 54, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /select the warehouse walls/.test(await A.textContent("#space")));
}

// Pick list is shared.
await sam.page.click("#pickOv");
await sam.page.fill("#pickIn", `${seeded[10][1].job.replace("Job ", "")}, ${seeded[20][1].job.replace("Job ", "")}, ridgeview elementary`); await sam.page.press("#pickIn", "Enter");
// A job adds every item stored for it (UX 2): the unknown item filled in above is Ridgeview Elementary too.
const ridge = (await list("items")).filter(i => i.status === "stored" && (i.rack || i.floor) && i.job === "Ridgeview Elementary").length;
ok("the pick list is saved, with jobs found by number or by name", !!(await until(async () => { const ids = (await get("meta/picklist"))?.ids || []; return ids.length === 2 + ridge && added && ids.includes(added.id); })), JSON.stringify([ridge, (await get("meta/picklist"))?.ids]));
await ana.page.click("#pickOv");
ok("the other phone sees the same pick list", !!(await until(async () => (await ana.page.textContent("#pickBody")).includes(seeded[10][1].job))));
await ana.page.click('#pick [data-close="pick"]'); await sam.page.click('#pick [data-close="pick"]');

// Add jobs (UX 2): a job adds every item stored for it (it added only the first), a customer's name adds every item of
// theirs, and the box suggests both. Scan to pick (UX 4) shows the next item in walking order, and the one after it.
{
  const P = sam.page, ks = [40, 41, 42].map(k => seeded[k][0]), ids = ks.map(k => k.split("/")[1]);
  const was = Object.fromEntries(await Promise.all([...ks, "meta/picklist"].map(async k => [k, await get(k)])));
  await put("meta/picklist", { ids: [], picked: [] });
  for (const [k, job] of [[ks[0], "Cedar Ridge Cabinets"], [ks[1], "Oak Street Lofts"], [ks[2], "Oak Street Lofts"]]) await put(k, { ...was[k], customer: "Harbor Glass Co", job });
  await P.click("#pickOv");
  const opt = v => P.getAttribute(`#pickJobs option[value="${v}"]`, "label").catch(() => null);
  ok("pick list: Add a job or customer suggests each job with its customer and item count, and every item of a customer",
    !!(await until(async () => (await opt("Oak Street Lofts")) === "Harbor Glass Co · 2 items")) && (await opt("Harbor Glass Co")) === "Every Harbor Glass Co item · 3 items" && (await P.getAttribute("#pickIn", "placeholder")) === "Add a job or customer",
    JSON.stringify([await opt("Oak Street Lofts"), await opt("Harbor Glass Co")]));
  await P.fill("#pickIn", "oak street lofts"); await P.press("#pickIn", "Enter");
  ok("pick list: adding a job adds every item stored for it, not just the first", !!(await until(async () => { const l = (await get("meta/picklist"))?.ids || []; return l.length === 2 && ids.slice(1).every(i => l.includes(i)); })), JSON.stringify((await get("meta/picklist"))?.ids));
  await P.fill("#pickIn", "Harbor Glass Co"); await P.press("#pickIn", "Enter");
  ok("…and a customer's name adds every item of theirs", !!(await until(async () => { const l = (await get("meta/picklist"))?.ids || []; return l.length === 3 && ids.every(i => l.includes(i)); })) && /Added 1 item for Harbor Glass Co/.test(await P.textContent("#pickMsg")), await P.textContent("#pickMsg"));
  // The list's own walking order, as it shows it (not the order added: 41, 42, then 40).
  const rows = await P.$$eval("#pickBody .ctlist li:has([data-pk=tick])", ls => ls.map(l => ({ id: l.querySelector("[data-pk=tick]").dataset.id, small: l.querySelector("small").textContent })));
  const where = r => r.small.split(" · label ")[0], lab = r => r.small.split(" · label ")[1];
  await P.click('#pickBody [data-pk="scan"]'); await P.waitForSelector("#scan:not([hidden])");
  const nextOk = async (k, of) => { const t = await P.textContent("#sstate .picknext").catch(() => ""); return t.includes(`Next on the list (${k} of ${of})`) && (await P.textContent("#sstate .picknext .big")) === where(rows[k - 1]) && t.includes("label " + lab(rows[k - 1])) && (!rows[k] || t.includes(`Then: ${where(rows[k])} · label ${lab(rows[k])}`)); };
  ok("Scan to pick: the next item in walking order shows with where it is and its label, then the one after it", rows.length === 3 && (await nextOk(1, 3)), (await P.textContent("#sstate .picknext").catch(() => "none")) + " | " + JSON.stringify(rows));
  await typeCode(P, (await get("items/" + rows[0].id)).code);
  ok("…once it's picked, the next one moves up", /Picked/.test(await P.textContent("#sstate")) && (await nextOk(2, 3)), await P.textContent("#sstate .picknext").catch(() => "none"));
  await closeScan(P);
  for (const [k, d] of Object.entries(was)) await put(k, d);
}

// Hold and packing slips (6A): Sam (an admin) puts an item on the pick list on hold; Ana (a worker) sees why but can't
// change it; the pick list can't tick it, Ship and a dock label leave it; the items that ship get a numbered slip.
{
  const P = sam.page, A = ana.page, hid = seeded[10][0].split("/")[1], hjob = seeded[10][1].job.replace("Job ", "");
  // On the pick list with two others on racks, which ship.
  const others = [seeded[20][0], seeded[30][0]].map(k => k.split("/")[1]), oc = seeded[20][1].code;
  const was = Object.fromEntries(await Promise.all([seeded[10][0], ...others.map(x => "items/" + x), "meta/picklist"].map(async k => [k, await get(k)])));
  await put("meta/picklist", { ids: [hid, ...others], picked: [] });
  await search(A, hjob); await A.click(`#res [data-item="${hid}"]`);
  ok("hold: Ana, a worker, has the item's details open…", !!(await until(() => A.isVisible('#side [data-act="move"]'))));
  ok("…and no Put on hold (admins only)", (await A.locator("#side [data-hold]").count()) === 0);
  await search(P, hjob); await P.click(`#res [data-item="${hid}"]`);
  await P.click('#side [data-hold="open"]');
  await P.click('#side [data-holdform] button[type="submit"]');
  ok("hold: putting it on hold with no reason is refused", /Say why/.test(await P.textContent("#side [data-holdform]")) && !(await get(seeded[10][0])).hold);
  { const ts = await tapSizes(P, "#side [data-holdform] button"); ok("…its buttons are at least 44 px tall", ts.length >= 5 && tall44(ts), JSON.stringify(ts)); }
  // Standard 22: the reason box can have the cursor (after a refusal), so a label scanned into it is refused.
  await P.fill('#side [data-holdform] [name="hold"]', seeded[10][1].code); await P.press('#side [data-holdform] [name="hold"]', "Enter");
  ok("hold: a label scanned into the reason box is refused", /That's a label, not a reason/.test(await P.textContent("#side [data-holdform]")) && !(await get(seeded[10][0])).hold);
  await P.click('#side [data-holdpick="Unpaid"]'); await P.click('#side [data-holdform] button[type="submit"]');
  ok("hold: Sam puts it on hold as Unpaid, with its own history line", !!(await until(async () => { const d = await get(seeded[10][0]); return d?.hold === "Unpaid" && d.hist.at(-1).how === "hold"; })));
  ok("…its details say On hold and Put on hold: Unpaid in its history", /On hold Unpaid/.test(await P.textContent("#side")) && /Put on hold: Unpaid/.test(await P.textContent("#side .hist")));
  ok("…and Ana's phone shows it on hold too", !!(await until(async () => /On hold Unpaid/.test(await A.textContent("#side")))));
  for (const p of [A, P]) { await p.click('#side [data-act="close"]').catch(() => {}); await p.click("#back"); await p.waitForSelector("#ov:not([hidden])"); await clearSearch(p); }
  await P.click("#pickOv");
  await until(async () => (await P.locator('#pickBody [data-pk="tick"]').count()) === 3);
  const heldRow = `#pickBody li:has([data-pk="tick"][data-id="${hid}"])`;
  ok("pick list: the held item says On hold: Unpaid and can't be ticked", /On hold: Unpaid/.test(await P.textContent(heldRow)) && (await P.isDisabled(`${heldRow} [data-pk="tick"]`)));
  for (const c of await P.locator('#pickBody [data-pk="tick"]:not([disabled])').all()) await c.check();
  await P.click('#pickBody [data-pk="ship"]');
  ok("…Ship ships the picked items and leaves the held one where it is", others.length === 2 && !!(await until(async () => (await Promise.all(others.map(x => get("items/" + x)))).every(d => d?.status === "shipped"))) && (await get(seeded[10][0])).status === "stored",
    JSON.stringify([others, ...(await Promise.all(others.map(x => get("items/" + x)))).map(d => [d?.job, d?.status, d?.rack, d?.floor])]));
  const day = (() => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; })();
  const recs = await until(async () => { const r = (await list("shipments")).filter(x => x.items.some(i => others.includes(i.id))); return r.length && r.every(x => x.slip) && r; });
  ok("packing slips: each shipping record has its own slip number, PS-date-count", !!recs && recs.every(r => new RegExp(`^PS-${day}-\\d{3}$`).test(r.slip)) && new Set(recs.map(r => r.slip)).size === recs.length, JSON.stringify(recs && recs.map(r => r.slip)));
  ok("…and the pick list offers to print them", /Shipped 2 items from Dock 1/.test(await P.textContent("#pickBody .slipsdone").catch(() => "")) && /Print packing slip/.test(await P.textContent("#pickBody .slipsdone")), await P.textContent("#pickBody .slipsdone").catch(() => "none"));
  { const ts = await tapSizes(P, "#pickBody .slipsdone button"); ok("…its buttons are at least 44 px tall", ts.length >= 2 && tall44(ts), JSON.stringify(ts)); }
  const pr = await P.evaluate(() => window.__printed || 0);
  await P.click('#pickBody [data-pk="slips"]');
  const slipHtml = await until(async () => (await P.evaluate(() => window.__printed || 0)) > pr && P.evaluate(() => window.__printedHtml));
  ok("…printed, a slip names the customer, its number, each item's label and the Shipper, Consignee and Driver signatures and Carrier / truck #",
    !!slipHtml && /Packing slip/.test(slipHtml) && recs.every(r => slipHtml.includes(r.slip)) && slipHtml.includes(oc.slice(2)) && ["Shipper signature", "Consignee signature", "Driver signature", "Carrier / truck #"].every(w => slipHtml.includes(w)), (slipHtml || "").slice(0, 300));
  await P.click('#pick [data-close="pick"]');
  // A dock label: the held item stays in hand.
  await openScan(P); await typeCode(P, seeded[10][1].code); await typeCode(P, "D-1");
  ok("hold: scanning a dock label refuses an item on hold, and it stays", /On hold: not shipped/.test(await P.textContent("#sstate")) && (await get(seeded[10][0])).status === "stored");
  // Its slip again, from a shipped item's label.
  await typeCode(P, oc);
  const slip = (recs || []).find(r => r.items.some(i => i.id === others[0]))?.slip || "no slip";
  ok("packing slips: scanning a shipped item names its slip and prints it again", new RegExp(slip).test(await P.textContent("#sstate")));
  const pr2 = await P.evaluate(() => window.__printed || 0);
  await P.click('#sstate [data-sc="reslip"]');
  ok("…the same slip", !!(await until(async () => (await P.evaluate(() => window.__printed || 0)) > pr2 && (await P.evaluate(() => window.__printedHtml)).includes(slip))));
  await P.click(`#sstate [data-putdown="${hid}"]`).catch(() => {}); // the held item, still in hand
  await closeScan(P);
  // Released, it can ship again.
  await search(P, hjob); await P.click(`#res [data-item="${hid}"]`);
  { const ts = await tapSizes(P, '#side [data-hold="release"]'); ok("hold: Release hold is at least 44 px tall", ts.length === 1 && tall44(ts), JSON.stringify(ts)); }
  await P.click('#side [data-hold="release"]');
  ok("hold: Release hold clears it to null, with a history line", !!(await until(async () => { const d = await get(seeded[10][0]); return d && "hold" in d && d.hold === null && d.hist.at(-1).how === "hold"; })) && /Hold released/.test(await P.textContent("#side .hist")) && !(await P.isVisible("#side .holdbox")));
  await P.click('#side [data-act="close"]').catch(() => {}); await P.click("#back"); await P.waitForSelector("#ov:not([hidden])"); await clearSearch(P);
  // Shipped (9A): Ana, a worker, finds those shipments under Account menu › Shipped, for any customer, and reprints a slip.
  const r0 = (recs || [])[0] || { slip: "no slip", customer: "none", by: "none", items: [] };
  await A.click("#acct"); await A.click("#acctShip");
  ok("Shipped: Ana, a worker, opens Account menu › Shipped and sees the shipments, each with its customer, slip and who shipped",
    !!(await until(async () => { const t = await A.textContent("#shipList").catch(() => ""); return (recs || []).every(r => t.includes(r.slip) && t.includes(r.customer || "No customer")) && t.includes(r0.by); })) && (await A.isVisible("#shipPage").catch(() => false)),
    await A.textContent("#shipList").catch(() => "none"));
  await A.locator("#shipQ").pressSequentially(r0.slip.toLowerCase());
  ok("Shipped: a slip number keeps only its shipment", !!(await until(async () => (await A.locator("#shipList .cushp").count()) === 1 && (await A.textContent("#shipList")).includes(r0.slip))));
  { const ts = await tapSizes(A, "#shipPage .cutools input, #shipList button"); ok("…its search box and Reprint slip are at least 44 px tall", ts.length >= 2 && tall44(ts), JSON.stringify(ts)); }
  await A.screenshot({ path: SHOTS + "shipped-staff-phone.png" }).catch(() => {});
  { const vp = A.viewportSize(); await A.setViewportSize({ width: 1280, height: 900 }); await A.screenshot({ path: SHOTS + "shipped-staff-desktop.png" }).catch(() => {}); await A.setViewportSize(vp); }
  const pr3 = await A.evaluate(() => window.__printed || 0);
  await A.click("#shipList [data-reprint]");
  ok("…and Reprint slip prints that slip, with who shipped it",
    !!(await until(async () => (await A.evaluate(() => window.__printed || 0)) > pr3 && (await A.evaluate(() => window.__printedHtml)).includes(r0.slip))) && (await A.evaluate(() => window.__printedHtml)).includes("Shipped by"));
  // Older than the 30 loaded: 30 newer shipments, then a whole slip number from a year ago is still found.
  const newer = Array.from({ length: 30 }, (_, k) => [`shipments/sx${k}`, { at: Date.now() + 1000 + k, dock: 2, by: "Kim L.", email: "kim@example.com", customer: "Oak Co", view: "", items: [{ id: "z" + k, code: codeFor(BLANK_START + 200 + k), job: "Filler Job", type: "box", l: 10, w: 10, h: 10 }], saved: new Date() }]);
  await putMany([...newer, ["shipments/sxOld", { at: Date.now() - 365 * 864e5, dock: 4, by: "Jo K.", email: "jo@example.com", customer: "Test Builders", view: "", slip: "PS-20251112-003", items: [{ id: "old", code: codeFor(BLANK_START + 240), job: "Last Year Job", type: "crate", l: 20, w: 20, h: 20 }], saved: new Date() }]]);
  await A.fill("#shipQ", "last year");
  ok("Shipped: a search with nothing among the latest 30 says so and offers Show older", !!(await until(async () => /No shipment shown has/.test(await A.textContent("#shipList")) && (await A.isVisible("#shipMore").catch(() => false)))));
  await A.fill("#shipQ", "");
  await A.locator("#shipQ").pressSequentially("PS-20251112-003");
  ok("…while a whole packing slip number is found however old", !!(await until(async () => /Last Year Job/.test(await A.textContent("#shipList")))));
  await toMap(A);
  ok("…and ‹ Map goes back to the map", await A.isHidden("#settings"));
  await Promise.all([...newer.map(([k]) => k), "shipments/sxOld"].map(k => remove(k)));
  // Tidy up: the items and the pick list as they were, the records gone.
  await Promise.all(Object.entries(was).map(([k, v]) => put(k, v)));
  await Promise.all(recs.map(r => remove("shipments/" + r.id)));
  await until(async () => (await get("items/" + others[0]))?.status !== "shipped");
}

// Delete item (9B): Sam (an admin) deletes an item on a rack from its details; Ana (a worker) never sees Delete item.
// Undo puts it back; once the Undo has gone it is deleted, with its deleted note, and leaves the pick list and Ana's map.
{
  const P = sam.page, A = ana.page, did = seeded[10][0].split("/")[1], djob = seeded[10][1].job.replace("Job ", "");
  const was = Object.fromEntries(await Promise.all([seeded[10][0], "meta/picklist"].map(async k => [k, await get(k)])));
  await put("meta/picklist", { ids: [did], picked: [] });
  await search(A, djob); await A.click(`#res [data-item="${did}"]`);
  ok("delete: Ana, a worker, has the item's details open…", !!(await until(() => A.isVisible('#side [data-act="move"]'))));
  ok("…and no Delete item (admins only)", (await A.locator("#side [data-delitem]").count()) === 0);
  await search(P, djob); await P.click(`#res [data-item="${did}"]`);
  await until(() => P.isVisible('#side [data-act="more"]')); await openMore(P);
  await until(() => P.isVisible("#side [data-delitem]"));
  { const ts = await tapSizes(P, "#side [data-delitem]"); ok("delete: Sam sees Delete item, at least 44 px tall", ts.length === 1 && tall44(ts), JSON.stringify(ts)); }
  await P.click("#side [data-delitem]");
  ok("delete: it leaves Sam's map and details at once", !(await P.evaluate(id => !!window.__app.peek(id), did)) && !(await P.isVisible('#side [data-act="move"]')));
  await P.click("#toast [data-undo]");
  ok("…Undo puts it back on his map and the pick list", (await P.evaluate(id => !!window.__app.peek(id), did)) && !!(await until(async () => ((await get("meta/picklist"))?.ids || []).includes(did))));
  ok("…and nothing was deleted", !!(await get(seeded[10][0])) && !(await get("deleted/" + did)));
  await search(P, djob); await P.click(`#res [data-item="${did}"]`);
  await P.waitForSelector('#side [data-act="more"]'); await openMore(P);
  await P.click("#side [data-delitem]");
  ok("delete: once the Undo has gone it is deleted, with its deleted note", !!(await until(async () => !(await get(seeded[10][0])) && !!(await get("deleted/" + did)), 15000)));
  ok("…off the pick list", !((await get("meta/picklist"))?.ids || []).includes(did));
  ok("…and off Ana's map", !!(await until(() => A.evaluate(id => !window.__app.peek(id), did))));
  await clearSearch(A); await clearSearch(P);
  if (await P.isVisible("#av")) { await P.click("#back"); await P.waitForSelector("#ov:not([hidden])"); }
  if (await A.isVisible("#av")) { await A.click("#back"); await A.waitForSelector("#ov:not([hidden])"); }
  // Tidy up: the item and the pick list as they were.
  await remove("deleted/" + did);
  await Promise.all(Object.entries(was).map(([k, v]) => put(k, v)));
  await until(() => A.evaluate(id => !!window.__app.peek(id), did));
}

// Today's activity: everything moved, added or shipped today, by person, from what the items already carry.
{
  const P = sam.page, day = new Date(); day.setHours(0, 0, 0, 0);
  const now = Date.now(), yest = day.getTime() - 3600000, path = seeded[30][0], rackDoc = await get(path);
  // An item on a rack Ana T. moved today (and Jo K. yesterday), one Kim L. linked today and one Kim L. shipped today.
  await putMany([
    [path, { ...rackDoc, job: "Today Moved Job", hist: [{ from: "Needs a spot", to: "Rack 9", by: "Jo K.", t: yest, how: "screen" }, { from: "Rack 9", to: "Rack 1 · A, middle", by: "Ana T.", t: now - 60000, how: "scan" }] }],
    ["items/tdAdd", { code: codeFor(BLANK_START + 70), customer: "Test Builders", job: "Today Added Job", po: "", type: "box", l: 20, w: 20, h: 20, rack: null, flag: false, by: "Kim L.", t: now - 120000, addedAt: now - 120000, addedBy: "kim@example.com", note: "", status: "needsSpot" }],
    ["items/tdShip", { code: codeFor(BLANK_START + 71), customer: "Test Builders", job: "Today Shipped Job", po: "", type: "crate", l: 40, w: 40, h: 40, rack: null, flag: false, by: "Kim L.", t: yest, addedAt: yest, addedBy: "kim@example.com", note: "", status: "shipped", shippedAt: now - 30000, dock: 1, hist: [{ from: "Floor A", to: "Shipped", by: "Kim L.", t: now - 30000, how: "ship" }] }],
  ]);
  await until(async () => /Today Added Job/.test(await nsText(P)));
  await P.click("#todayOpen");
  await P.waitForSelector("#today:not([hidden])");
  const txt = async () => (await P.textContent("#todayBody")) || "",
    group = who => P.evaluate(who => { const out = []; let on = false; for (const li of document.querySelectorAll("#todayBody li")) { if (li.classList.contains("cthead")) on = li.querySelector(".twho").textContent === who; else if (on) out.push(li.textContent); } return out; }, who);
  const ana1 = await group("Ana T."), kim = await group("Kim L.");
  ok("Today's activity: a move today is listed under who made it, with where to and from", ana1.some(r => /Today Moved Job/.test(r) && /Moved to Rack 1 · A, middle from Rack 9/.test(r) && /scanned/.test(r)), JSON.stringify(ana1));
  ok("…a move yesterday isn't, nor its person", !(await group("Jo K.")).length && !/Jo K\./.test(await txt()));
  ok("…an item linked today is listed as added under who linked it, and one shipped today as shipped", kim.some(r => /Today Added Job/.test(r) && /Added · needs a spot/.test(r)) && kim.some(r => /Today Shipped Job/.test(r) && /Shipped from Floor A/.test(r)), JSON.stringify(kim));
  ok("…each person's line counts their day", /1 added · 1 shipped/.test((await P.textContent('#todayBody li.cthead:has(.twho:text-is("Kim L."))')) || ""));
  { const ts = await tapSizes(P, "#todayBody button"); ok("…its rows are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  // Another phone's move arrives while it is open: the list takes it in without being closed.
  const linked = await get("items/tdAdd");
  await put("items/tdAdd", { ...linked, hist: [{ from: "Needs a spot", to: "Floor A", by: "Ana T.", t: Date.now(), how: "screen" }] });
  ok("…a move made on another phone shows up while it's open", !!(await until(async () => (await group("Ana T.")).some(r => /Today Added Job/.test(r) && /Moved to Floor A/.test(r)))), JSON.stringify(await group("Ana T.")));
  await put("items/tdAdd", linked);
  // A shipped item can't be opened; one on a rack opens in its aisle, and the list closes.
  ok("…a shipped item's row isn't a button", (await P.locator('#todayBody button:has-text("Today Shipped Job")').count()) === 0 && (await P.locator('#todayBody li:has-text("Today Shipped Job")').count()) === 1);
  await P.click('#todayBody button:has-text("Today Moved Job")');
  ok("…tapping an item on a rack closes the list and opens its aisle", !!(await until(async () => (await P.isHidden("#today")) && (await P.isVisible("#av")))));
  await P.click("#back");
  await P.waitForSelector("#ov:not([hidden])");
  await put(path, rackDoc);
  await Promise.all(["items/tdAdd", "items/tdShip"].map(remove));
  await until(async () => !/Today Added Job/.test(await nsText(P)));
}

// Export to Excel: the Items sheet. One item has the word "None" saved as its PO, as older items may: it means no PO.
{
  const nonePath = seeded[11][0], noneDoc = await get(nonePath);
  await put(nonePath, { ...noneDoc, po: "None", weight: 125 });
  await until(async () => (await sam.page.evaluate(id => window.__app?.peek?.(id)?.po, nonePath.split("/")[1]).catch(() => null)) === "None");
  const items = (await exportXlsx(sam.page)).sheet("Items"), inWh = (await list("items")).filter(i => i.status !== "shipped").length;
  ok("Export to Excel: the Items sheet has every item in the warehouse", items.length === 1 + inWh && items[0][0] === "Customer", `${items.length} rows for ${inWh} items`);
  ok("…including items that need a spot (it used to break on them)", items.some(r => r.includes("Lakeside Depot") && r.includes("Needs a spot")));
  const one = seeded[10][1], row = items.find(r => r[4] === one.code) || [];
  const noneRow = items.find(r => r[4] === noneDoc.code) || [];
  ok("…a PO saved as the word None is exported empty", noneRow.length > 0 && noneRow[2] === "", JSON.stringify(noneRow));
  await put(nonePath, noneDoc);
  ok("…sizes are numbers and text stays text", row[7] === one.l && row[8] === one.w && row[9] === one.h && row[1] === one.job && typeof row[items[0].indexOf("Section")] === "number", JSON.stringify(row));
  ok("…and a weight is a number in the Weight (lbs) column", items[0][10] === "Weight (lbs)" && noneRow[10] === 125 && row[10] === "", JSON.stringify([items[0][10], noneRow, row]));
}

await sectionClean("on the floor (BA:4b)");
// ================= on the floor – other; Find a spot; counting (BA:4c) =================
{
  const P = sam.page, A = ana.page;
  const sized = SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
  await put("meta/layout", { v: 3, items: [...sized, { id: "F2", kind: "floor", name: "By Dock 2", code: "B", x: 150, y: 380, w: 40, h: 20 }], rev: 55, updatedBy: "Test", updatedAt: Date.now() });
  // Floor A has 1,357 sq ft and Floor B about 79 (BA:4b's checks above). Loads (sq ft = l × w / 144):
  //   One 48 × 40 = 13.33, Two 60 × 48 = 20, Tall Crate 40 × 48 × 100 in tall (13.33; every level fits up to 90 in at most),
  //   Big One and Big Two 400 × 400 × 100 = 1,111.11 each.
  // After Tall Crate and Big One are on Floor A, it has 1,357 − 13 − 1,111 = 233 free: Big Two (1,111) fits nowhere.
  const base = { customer: "Test Builders", po: "", type: "pallet", h: 40, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" };
  await putMany([
    ["items/ot1", { ...base, code: codeFor(980), job: "Other Load One", l: 48, w: 40 }],
    ["items/ot2", { ...base, code: codeFor(981), job: "Other Load Two", l: 60, w: 48 }],
    ["items/tall", { ...base, code: codeFor(982), job: "Tall Crate", type: "crate", l: 40, w: 48, h: 100 }],
    ["items/big1", { ...base, code: codeFor(983), job: "Big One", type: "crate", l: 400, w: 400, h: 100 }],
    ["items/big2", { ...base, code: codeFor(984), job: "Big Two", type: "crate", l: 400, w: 400, h: 100 }],
  ]);
  await until(async () => /Big Two/.test(await nsText(A)) && /Big Two/.test(await nsText(P)));
  // Ana scans Other Load One, then the F-OTHER label: it asks where on the floor. Nothing is saved without a note.
  await openScan(A);
  await typeCode(A, "F-OTHER");
  ok("F-OTHER scanned with nothing in hand says what it's for", /On the floor – other: 0 loads\. To put something here, scan the item first, then this label\./.test(await A.textContent("#sstate")), await A.textContent("#sstate"));
  await typeCode(A, codeFor(980)); await typeCode(A, "F-OTHER");
  await A.waitForSelector('#sstate [name="floorNote"]');
  ok("scanning an item, then F-OTHER, asks where on the floor", /On the floor – other/.test(await A.textContent("#sstate")) && /Where on the floor\?/.test(await A.textContent("#sstate")));
  await A.click('#sstate form.flnote button[type="submit"]');
  ok("…with no note it says to type one, and nothing is saved", /Type where it is on the floor/.test(await A.textContent("#sstate")) && (await get("items/ot1")).status === "needsSpot");
  // Review 2026-12-09: a scanner gun types into whatever box has the cursor and presses Enter. The next item's label
  // scanned into the note box must not become the note.
  ok("…a label scanned into the note box isn't taken as the note (standard 22)", (await refusesLabel(A, "#sstate", codeFor(981))) && (await get("items/ot1")).status === "needsSpot", await A.textContent("#sstate"));
  await A.locator('#sstate [name="floorNote"]').pressSequentially("by Dock 2");
  await A.click('#sstate form.flnote button[type="submit"]');
  const o1 = await until(async () => { const d = await get("items/ot1"); return d?.floor === "OTHER" && d; });
  ok("…typed, the load is stored on the floor – other with its note", !!o1 && o1.status === "stored" && o1.rack === null && o1.floorNote === "by Dock 2" && o1.hist?.at(-1)?.to === "On the floor – other: by Dock 2", JSON.stringify(o1));
  ok("…the scan card says so, with Stacked and Undo", /Put Test Builders · Other Load One on the floor – other \(by Dock 2\)/.test(await A.textContent("#sstate")) && (await A.isVisible('#sstate [data-sc="stack"]')) && (await A.isVisible('#sstate [data-sc="undo"]')));
  const found = await until(async () => { const t = await search(P, "dock 2"); return /Other Load One/.test(t) && t; });
  ok("…and the other phone finds it by searching its note", !!found && /On the floor – other: by Dock 2/.test(found) && !/On the floor · On the floor/.test(found), await P.textContent("#res"));
  await clearSearch(P);
  // The second, typed "other": the last note used is one tap.
  await typeCode(A, codeFor(981)); await typeCode(A, "other");
  await A.waitForSelector('#sstate [data-notepick="by Dock 2"]');
  const nb = await tapSizes(A, '#sstate [data-notepick="by Dock 2"]');
  ok("…typing \"other\" asks too, with the last note used as a button (44 px tall on a phone)", tall44(nb), JSON.stringify(nb));
  await A.click('#sstate [data-notepick="by Dock 2"]');
  ok("…tapping it puts the load there with that note", !!(await until(async () => { const d = await get("items/ot2"); return d?.floor === "OTHER" && d.floorNote === "by Dock 2"; })));
  // Space card: a row for On the floor – other, used only (13 + 20 = 33); stacked takes none.
  const otherRow = p => p.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("On the floor – other")));
  ok("the Space card has a row for On the floor – other: its loads' used, no size", !!(await until(async () => JSON.stringify(await otherRow(P)) === JSON.stringify(["On the floor – other · 2 loads", "–", "33", "–", "–"]))), JSON.stringify(await otherRow(P)));
  ok("…counted in floor space used", /Used: 33 sq ft/.test(await P.textContent("#space")), (await P.textContent("#space")).match(/Used: [^)]*\)/)?.[0]);
  await A.check('#sstate [data-sc="stack"]');
  ok("…a stacked one takes none", !!(await until(async () => (await otherRow(P))?.[2] === "13")), JSON.stringify(await otherRow(P)));
  await closeScan(A);
  // Change note from the pop-up (Sam), seen by search on Ana's phone.
  await search(P, "Other Load One");
  await P.click('#rlist [data-item="ot1"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  ok("a load's pop-up says where on the floor and offers Change note", /now On the floor – other: by Dock 2/.test(await P.textContent("#floorBody")) && (await P.isVisible('#floorBody [data-fl="renote"]')));
  await P.click('#floorBody [data-fl="renote"]');
  const box = P.locator('#floorBody [name="floorNote"]');
  ok("…Change note opens the note box with the note in it", (await box.inputValue()) === "by Dock 2");
  // Review 2026-12-09: a half-typed (or emptied) note survives the pop-up being redrawn by a live update.
  await box.fill("");
  await P.click("#floorTitle"); // the cursor leaves the box, so a live update redraws the pop-up
  await put("items/ot2", { ...(await get("items/ot2")), flag: true, note: "Live update" });
  await until(async () => /Live update/.test(await A.textContent("#attn")));
  await P.waitForTimeout(300);
  ok("…an emptied note box stays empty when the pop-up is redrawn", (await box.inputValue()) === "", await box.inputValue());
  await box.pressSequentially("behind Ra");
  await P.click("#floorTitle");
  await put("items/ot2", { ...(await get("items/ot2")), flag: false, note: "" });
  await until(async () => !/Live update/.test(await A.textContent("#attn")));
  await P.waitForTimeout(300);
  ok("…and a half-typed note survives it", (await box.inputValue()) === "behind Ra", await box.inputValue());
  await box.press("End"); // a person taps the end of the box to go on typing; a focus from a test lands at the start
  await box.pressSequentially("ck 5");
  await P.click('#floorBody form.flnote button[type="submit"]');
  ok("…saving it changes the note, written in its history", !!(await until(async () => { const d = await get("items/ot1"); return d?.floorNote === "behind Rack 5" && d.hist.at(-1).to === "On the floor – other: behind Rack 5" && d.by === "Sam R."; })) && /Note changed to "behind Rack 5"/.test(await P.textContent("#floorBody")), JSON.stringify((await get("items/ot1"))?.hist?.at(-1)));
  ok("…and the other phone finds it by the new note", !!(await until(async () => /On the floor – other: behind Rack 5/.test(await search(A, "behind rack")))), await A.textContent("#res"));
  await clearSearch(A);
  await P.click('#floorBody [data-fl="undo"]');
  ok("…Undo puts the old note back", !!(await until(async () => (await get("items/ot1"))?.floorNote === "by Dock 2")));
  // (Undo closes the pop-up.) Change it again for the checks below.
  await search(P, "Other Load One");
  await P.click('#rlist [data-item="ot1"]');
  await P.click('#floorBody [data-fl="renote"]');
  await P.locator('#floorBody [name="floorNote"]').fill("");
  await P.locator('#floorBody [name="floorNote"]').pressSequentially("behind Rack 5");
  await P.click('#floorBody form.flnote button[type="submit"]');
  await until(async () => (await get("items/ot1"))?.floorNote === "behind Rack 5");
  await P.click("#floorClose");
  await clearSearch(P);
  // Find a spot: Tall Crate is too tall for every level, so floor storage with room is offered, most free first.
  await P.click('#nsList [data-ns="tall"]');
  await P.click('#nsList [data-nsdo="spot"]');
  await P.waitForSelector("#spot:not([hidden])");
  const sp = await P.textContent("#spotList");
  const order = await P.evaluate(() => [...document.querySelectorAll("#spotList [data-spotfloor]")].map(b => b.dataset.spotfloor));
  ok("Find a spot: no rack level takes it, so it offers floor storage with room, most free first, then On the floor – other", /No rack or shelf level takes it/.test(sp) && /Floor storage with room for it, most free first/.test(sp) && JSON.stringify(order) === JSON.stringify(["A", "B", "OTHER"]), JSON.stringify(order) + " " + sp.slice(0, 300));
  await P.click('#spotList [data-spotfloor="A"]');
  ok("…Put it here puts it on Floor A, and its pop-up says so", !!(await until(async () => (await get("items/tall"))?.floor === "A")) && /Put Test Builders · Tall Crate on Floor A/.test(await P.textContent("#floorBody")));
  await P.click("#floorClose");
  // Big One (1,111 sq ft) only fits Floor A; then Big Two fits nowhere: every floor storage looks full, it warns first.
  await P.click('#nsList [data-ns="big1"]'); await P.click('#nsList [data-nsdo="spot"]');
  const order1 = await P.evaluate(() => [...document.querySelectorAll("#spotList [data-spotfloor]")].map(b => b.dataset.spotfloor));
  ok("…floor storage without room for it isn't offered while another has room", JSON.stringify(order1) === JSON.stringify(["A", "OTHER"]), JSON.stringify(order1));
  await P.click('#spotList [data-spotfloor="A"]');
  await until(async () => (await get("items/big1"))?.floor === "A");
  await P.click("#floorClose");
  await P.click('#nsList [data-ns="big2"]'); await P.click('#nsList [data-nsdo="spot"]');
  const sp2 = await P.textContent("#spotList");
  ok("…with no room anywhere it says so and lists every floor storage as looking full", /No floor storage has room for it/.test(sp2) && /Floor A[^]*looks full: 233 sq ft free/.test(sp2) && /Floor B · By Dock 2[^]*looks full/.test(sp2), sp2.slice(0, 400));
  await P.waitForTimeout(300); // the dialog fades in
  await P.screenshot({ path: SHOTS + "find-spot-floor-desktop.png" });
  await P.click('#spotList [data-spotfloor="A"]');
  ok("…Put it here warns first, and nothing is saved", /Floor A looks full: 233 sq ft free, this needs 1,111\./.test(await P.textContent("#spotList")) && (await get("items/big2")).status === "needsSpot");
  await P.click("#spotList [data-spotnowarn]");
  // On the floor – other from Find a spot asks for the note.
  await P.click('#spotList [data-spotfloor="OTHER"]');
  await P.waitForSelector('#floorBody [name="floorNote"]');
  await P.locator('#floorBody [name="floorNote"]').pressSequentially("by Dock 4");
  await P.press('#floorBody [name="floorNote"]', "Enter");
  ok("…and On the floor – other from Find a spot asks where, then puts it there", !!(await until(async () => { const d = await get("items/big2"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })));
  await P.click("#floorClose");
  // Put on the floor › Other, from the Needs a spot card: no needs-a-spot loads left, so from a load's pop-up instead.
  await search(P, "Big One");
  await P.click('#rlist [data-item="big1"]');
  await P.click('#floorBody [data-fl="choose"]');
  ok("Put on the floor lists On the floor – other last", /On the floor – other/.test(await P.textContent("#floorBody")) && (await P.isVisible('#floorBody [data-fl="other"]')));
  await P.click("#floorClose");
  await clearSearch(P);
  // Counting Floor A (Tall Crate, Big One): Ana scans them, and Other Load One, which the map says is elsewhere.
  await A.click("#countOv");
  await A.selectOption("#ctForm [name=f]", "F-A");
  ok("Count: floor storage can be chosen, with no Levels box", await A.isHidden("#ctForm [name=lv]"));
  await A.click('#ctForm button[type="submit"]');
  const ct = await A.textContent("#countBody");
  ok("…the count lists the loads on Floor A", /Tall Crate/.test(ct) && /Big One/.test(ct) && !/Other Load/.test(ct) && /0 of 2 checked/.test(ct), ct.slice(0, 300));
  await A.click('#countBody [data-ct="scan"]');
  await A.waitForSelector("#scan:not([hidden])");
  await typeCode(A, codeFor(982));
  ok("…scanning one counts it", /Counted Test Builders · Tall Crate/.test(await A.textContent("#sstate")));
  await typeCode(A, codeFor(980));
  ok("…scanning a load from elsewhere says it's out of place", /out of place/.test(await A.textContent("#sstate")));
  await A.click('#sstate [data-sc="tasklist"]');
  await A.click('#countBody [data-ct="fix"][data-id="ot1"]');
  ok("…Move it here on the map puts it on Floor A, and it's counted as here", !!(await until(async () => { const d = await get("items/ot1"); return d?.floor === "A" && d.floorNote === null; })) && !!(await until(async () => /2 of 3 checked/.test(await A.textContent("#countBody")))), await A.textContent("#countBody"));
  await A.click(`#countBody [data-ct="here"][data-id="big1"]`);
  await A.click('#countBody [data-ct="finish"]');
  await A.click('#countBody [data-ct="save"]');
  ok("…saved, it's the last count of Floor A for everyone", !!(await until(async () => { const c = (await get("meta/counts"))?.faces?.["F-A"]; return c && c.found === 3 && c.total === 3; })), JSON.stringify((await get("meta/counts"))?.faces));
  ok("…and listed under Last counts", /Floor A\s*just now · 3 of 3 found|Floor A[^]{0,40}3 of 3 found/.test(await A.textContent("#countBody")), await A.textContent("#countBody"));
  // UX 7: Last counts oldest first (Floor A, just counted, last), each row's Count starts it; All here marks a bay.
  {
    const rows = await A.$$eval("#countBody .cthist li", ls => ls.map(l => [l.querySelector("[data-ctstart]")?.dataset.ctstart, /Not counted yet/.test(l.textContent)]));
    const by = {};
    for (const d of await list("items")) if (d.rack && !d.shippedAt) by[d.rack + d.side] = (by[d.rack + d.side] || 0) + 1;
    const face = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
    await A.click(`#countBody [data-ctstart="${face}"]`).catch(() => {});
    const started = await A.isVisible('#countBody [data-ct="finish"]');
    await A.click('#countBody [data-ct="allhere"]').catch(() => {});
    const bay = await A.evaluate(() => {
      const out = [];
      for (const li of document.querySelectorAll("#countBody .ctlist li")) li.classList.contains("cthead") ? out.push([]) : out.length && out[out.length - 1].push(li.classList.contains("here"));
      return { first: out[0] || [], rest: out.slice(1).flat(), spent: !!document.querySelector('#countBody .cthead [data-ct="allhere"]:disabled'), bar: document.querySelector("#countBody .ctbar span")?.textContent || "" };
    });
    ok("Count (UX 7): Last counts lists the oldest first, Floor A just counted last, and Count on a row starts that place's count; All here marks every item in that bay here and no other",
      rows.length > 2 && rows.at(-1)[0] === "F-A" && rows[0][1] && started && bay.first.length > 0 && bay.first.every(Boolean) && !bay.rest.some(Boolean) && bay.spent && bay.bar.includes(`${bay.first.length} here`), JSON.stringify({ rows: rows.slice(-2), face, started, bay }));
    await A.click('#countBody [data-ct="cancel"]').catch(() => {});
  }
  // Counting On the floor – other: listed by note; Tall Crate found there is moved with a note.
  // The save above comes back from the database and redraws the count screen once, resetting Where if it lands between
  // the choice and Count (seen in BA:5a's runs): choose, and check it's still chosen a moment later.
  await until(async () => { await A.selectOption("#ctForm [name=f]", "F-OTHER"); await A.waitForTimeout(400); return (await A.inputValue("#ctForm [name=f]")) === "F-OTHER"; });
  await A.click('#ctForm button[type="submit"]');
  await until(async () => /by Dock 2/.test(await A.textContent("#countBody")));
  const co = await A.textContent("#countBody");
  ok("Count: On the floor – other lists its loads under their notes", /by Dock 2\s*Test Builders · Other Load Two/.test(co) && /by Dock 4\s*Test Builders · Big Two/.test(co), co.slice(0, 400));
  await A.click('#countBody [data-ct="scan"]');
  await typeCode(A, codeFor(982));
  await A.click('#sstate [data-sc="tasklist"]');
  await A.click('#countBody [data-ct="fix"][data-id="tall"]');
  await A.waitForSelector('#countBody [name="floorNote"]');
  ok("…Move it here on the map asks where on the floor, with the last notes", await A.isVisible('#countBody [data-notepick="by Dock 4"]'));
  const cfit = { fits: await A.evaluate(() => [...document.querySelectorAll("#countBody form.flnote input, #countBody form.flnote button")].every(e => e.getBoundingClientRect().right <= innerWidth + 0.5)), sizes: await tapSizes(A, "#countBody form.flnote input, #countBody form.flnote button") };
  ok("…on a phone the note box in the list fits, 44 px tall", cfit.sizes.length >= 3 && tall44(cfit.sizes) && cfit.fits, JSON.stringify(cfit));
  ok("…and a label scanned into it isn't taken as the note (standard 22)", await refusesLabel(A, "#countBody", codeFor(983)) && (await get("items/tall")).floor === "A", await A.textContent("#countBody"));
  await A.click('#countBody [data-notepick="by Dock 4"]');
  ok("…then moves it there, counted as here", !!(await until(async () => { const d = await get("items/tall"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })) && !!(await until(async () => /1 of 3 checked/.test(await A.textContent("#countBody")))), await A.textContent("#countBody"));
  await A.click('#countBody [data-ct="cancel"]');
  await A.click('#count [data-close="count"]');
  // Put on the floor › Other from a load's pop-up (Big One, on Floor A): the note, then it's there.
  await search(P, "Big One");
  await P.click('#rlist [data-item="big1"]');
  await P.click('#floorBody [data-fl="choose"]');
  await P.click('#floorBody [data-fl="other"]');
  await P.click('#floorBody [data-notepick="by Dock 4"]');
  ok("Put on the floor › On the floor – other from a pop-up asks where, then puts it there", !!(await until(async () => { const d = await get("items/big1"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })) && /Put Test Builders · Big One on the floor – other \(by Dock 4\)/.test(await P.textContent("#floorBody")));
  // Review 2026-12-09 (standard 7): Change note held open while another phone changes the note doesn't put the old one back.
  await P.click('#floorBody [data-fl="renote"]');
  await put("items/big1", { ...(await get("items/big1")), floorNote: "by Dock 7" });
  await until(async () => (await P.evaluate(() => window.__app?.peek?.("big1")?.floorNote)) === "by Dock 7");
  await P.click('#floorBody form.flnote button[type="submit"]');
  ok("…Save note on a note changed on another phone meanwhile says so and doesn't put the old one back", /changed on another phone to "by Dock 7"/.test(await P.textContent("#floorBody")) && (await get("items/big1")).floorNote === "by Dock 7" && (await P.inputValue('#floorBody [name="floorNote"]')) === "by Dock 7", await P.textContent("#floorBody"));
  await P.click("#floorClose");
  await clearSearch(P);
  // Pick list and export.
  await P.click("#pickOv");
  await P.fill("#pickIn", "Other Load Two"); await P.press("#pickIn", "Enter");
  ok("the pick list groups a load on the floor – other under it, with its note", !!(await until(async () => /On the floor – other\s*Test Builders · Other Load Two[^]*On the floor – other: by Dock 2, stacked/.test(await P.textContent("#pickBody")))), await P.textContent("#pickBody"));
  await P.click('#pick [data-pk="rm"][data-id="ot2"]');
  await P.click('#pick [data-close="pick"]');
  const x = await exportXlsx(P), xi = x.sheet("Items"), wh = xi[0].indexOf("Where");
  ok("Export to Excel: a load on the floor – other says where, with its note", (xi.find(r => r[4] === codeFor(984)) || [])[wh] === "On the floor – other: by Dock 4", JSON.stringify(xi.find(r => r[4] === codeFor(984))));
  ok("…and the Space sheet has its row, used as on the card", JSON.stringify(x.sheet("Space").find(r => r[0] === "On the floor – other")) === JSON.stringify(["On the floor – other", "", "", Number((await otherRow(P))[2].replace(/,/g, ""))]), JSON.stringify(x.sheet("Space").find(r => r[0] === "On the floor – other")));
  // A phone: the note box fits the screen, its box and buttons 44 px tall.
  await search(A, "Big Two");
  await A.click('#rlist [data-item="big2"]');
  await A.click('#floorBody [data-fl="renote"]');
  const fit = { fits: await A.evaluate(() => [...document.querySelectorAll("#floorBody form.flnote input, #floorBody form.flnote button")].every(e => e.getBoundingClientRect().right <= innerWidth + 0.5)), sizes: await tapSizes(A, "#floorBody form.flnote input, #floorBody form.flnote button") };
  ok("phone: the note box fits the screen; its box and buttons are 44 px tall", fit.sizes.length >= 3 && tall44(fit.sizes) && fit.fits, JSON.stringify(fit));
  await A.screenshot({ path: SHOTS + "floor-other-note-phone.png" });
  ok("…and a label scanned into it isn't taken as the note (standard 22)", await refusesLabel(A, "#floorBody", codeFor(980)) && (await get("items/big2")).floorNote === "by Dock 4", await A.textContent("#floorBody"));
  await A.click('#floorBody [data-notecancel]');
  await A.click("#floorClose");
  await clearSearch(A);
  // Tidy up: the loads leave (shipped), and the built-in plan comes back.
  for (const id of ["ot1", "ot2", "tall", "big1", "big2"]) { const d = await get("items/" + id); await put("items/" + id, { ...d, status: "shipped", shippedAt: Date.now(), dock: 1 }); }
  await put("meta/layout", { v: 3, items: SKETCH, rev: 56, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /select the warehouse walls/.test(await A.textContent("#space")));
}
await sectionClean("on the floor – other; Find a spot; counting (BA:4c)");
// ================= measured floor plan (BA:5a) =================
{
  const P = sam.page, A = ana.page;
  const saved = () => get("meta/layout");
  const edAct = a => P.click(`#edbar [data-ed-act="${a}"]`);
  const texts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
  const wallBox = p => p.evaluate(() => { const r = document.querySelector("#planwrap .p-floor"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); });
  const box = (p, id) => p.evaluate(id => { const r = document.querySelector(`#planwrap [data-ed="${id}"]`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }, id);
  const selectWalls = async () => {
    // The walls are picked by their edge: the back wall between Rack 1 and Rack 2 (x 170, y 52 on the plan).
    const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 170 + m.e, m.d * 52 + m.f]; });
    await P.mouse.click(at[0], at[1]);
    await P.waitForSelector('[name="edMeasured"]');
  };
  const drag = async (sel, dx, dy) => {
    const b = await until(() => P.locator(sel).first().boundingBox());
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await P.mouse.move(x, y); await P.mouse.down();
    for (let k = 1; k <= 6; k++) await P.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6);
    await P.mouse.up();
  };
  // GK's sketch plan with the building's real size, 195 × 175 ft: walls drawn 950 × 576 units, not the building's shape.
  // JK is drawn 179 × 263 units: 179 × 263 × 34,125 / (950 × 576) = 2,936 sq ft, about.
  const start = await saved();
  await put("meta/layout", { v: 3, items: SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i)), rev: start.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
  const jkAbout = `about ${Math.round((179 * 263 * 34125) / (950 * 576)).toLocaleString("en-US")} sq ft`;
  ok("a sketch floor plan shows square feet as about", !!(await until(async () => (await texts(A)).includes(jkAbout) && (await texts(P)).includes(jkAbout))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
  ok("…and the Space card says it's a sketch", /Sketch floor plan: these square feet are about right/.test(await A.textContent("#space")));

  // Use GK's measured sizes (the live site's plan was saved as a sketch before BA:5a): one tap on the walls' panel
  // makes it the built-in measured plan. JK becomes 45.5 × 110 ft = 5,005 sq ft, no longer "about"; Save keeps it.
  {
    await P.click("#editPlan");
    await selectWalls();
    ok("phone-sized targets: Use GK's measured sizes is 44 px tall", tall44(await tapSizes(P, '#edpanel [data-ed-act="builtin"]')), JSON.stringify(await tapSizes(P, '#edpanel [data-ed-act="builtin"]')));
    await P.click('#edpanel [data-ed-act="builtin"]');
    ok("Use GK's measured sizes makes the plan measured: JK reads 5,005 sq ft, not about", !!(await until(async () => (await texts(P)).includes("5,005 sq ft"))) && (await P.isChecked('[name="edMeasured"][value="1"]')), JSON.stringify((await texts(P)).filter(t => /sq ft/.test(t))));
    ok("…and the walls take the building's shape (852.56 units tall)", Math.abs((await wallBox(P))[3] - 852.56) < 0.05, JSON.stringify(await wallBox(P)));
    const r0 = (await saved()).rev;
    await edAct("save");
    const kept = await until(async () => { const l = await saved(); return l.rev > r0 && l; });
    const jk = kept && kept.items.find(i => i.id === "t1");
    ok("…Save keeps GK's sizes: JK 45.5 × 110 ft, measured walls, Dock 4 loading gone", !!jk && jk.lengthFt === 45.5 && jk.widthFt === 110 && !jk.ftGuess && kept.items[0].measured === true && !kept.items.some(i => i.id === "LZ4"), JSON.stringify(jk));
    ok("…and the other phone shows JK at 5,005 sq ft", !!(await until(async () => (await texts(A)).includes("5,005 sq ft"))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
    // Back to the sketch plan for the checks below.
    const now = await saved();
    await put("meta/layout", { v: 3, items: SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i)), rev: now.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => (await texts(A)).includes(jkAbout) && (await texts(P)).includes(jkAbout));
  }

  // Measured on: the walls take the building's shape, 950 × 175 / 195 = 852.56 units tall, and everything inside
  // stretches with them; Undo takes it back.
  await P.click("#editPlan");
  await selectWalls();
  const r1Before = await box(P, "R1");
  await P.check('[name="edMeasured"][value="1"]');
  const tall = await until(async () => { const b = await wallBox(P); return b && Math.abs(b[3] - 852.56) < 0.05 && b; });
  const r1After = await box(P, "R1");
  ok("turning Measured on stretches the walls to the building's real shape", !!tall && /stretched to the building's real shape/.test(await P.textContent("#edbar")), JSON.stringify(await wallBox(P)));
  ok("…and everything inside stretches with them: Rack 1 starts the same share of the way down", !!r1After && Math.abs((r1After[1] - 52) / 852.56 - (r1Before[1] - 52) / 576) < 0.002, JSON.stringify([r1Before, r1After]));
  await edAct("undo");
  ok("…and Undo takes it back", (await wallBox(P))[3] === 576 && (await P.isChecked('[name="edMeasured"][value="0"]')));
  await P.check('[name="edMeasured"][value="1"]');
  await until(async () => Math.abs((await wallBox(P))[3] - 852.56) < 0.05);
  ok("phone-sized targets: the Measured and Sketch choices are 44 px tall", tall44(await tapSizes(P, "#edpanel .edmeasured .chk")));
  // The walls' size typed in a measured plan: emptied on the way (the review found the bar crashed), then 200 ft deep:
  // the plan stretches again (950 × 200 / 195 = 974.36 units); Undo takes it back.
  await P.fill("#edWidFt", "");
  ok("emptying the walls' width while measured leaves the editor working", /Warehouse walls/.test(await P.textContent("#edSel")) && await P.isVisible("#edWidFt"));
  await P.locator("#edWidFt").pressSequentially("200");
  ok("typing the walls' size in a measured plan stretches it again", !!(await until(async () => Math.abs((await wallBox(P))[3] - 974.36) < 0.05)), JSON.stringify(await wallBox(P)));
  await P.click("#planwrap svg", { position: { x: 5, y: 5 } }); // let go of the walls, so Ctrl+Z is the plan's
  await edAct("undo");
  ok("…and Undo takes it back", !!(await until(async () => Math.abs((await wallBox(P))[3] - 852.56) < 0.05)), JSON.stringify(await wallBox(P)));

  // JK: sizes are typed, not dragged. Its size was worked out from the drawing, marked "check this".
  await P.click('#planwrap [data-ed="t1"]');
  ok("a shape's size starts as worked out from the drawing, marked check this", /check this/.test(await P.textContent("#edpanel")) && (await P.inputValue("#edLen")) !== "");
  ok("its corners can't be dragged in a measured plan: no corner handles, and the panel says to type its size", (await P.locator("#planwrap [data-corner]").count()) === 0 && /Type its length and width/.test(await P.textContent("#edSel")));
  await P.fill("#edLen", "");
  await P.locator("#edLen").pressSequentially("45.5");
  // Standard 7: Lee saves the floor plan from his phone while Sam's panel is open, half typed.
  const mid = await saved();
  await put("meta/layout", { ...mid, items: mid.items.map(i => (i.id === "S3" ? { ...i, x: 300 } : i)), rev: mid.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now() });
  await until(async () => /Lee K\. saved the floor plan/.test(await P.textContent("#edbar")));
  ok("another admin's save while the panel is open doesn't wipe what's typed in it", (await P.inputValue("#edLen")) === "45.5" && /JK/.test(await P.textContent("#edpanel h3")));
  await P.fill("#edWid", "");
  await P.locator("#edWid").pressSequentially("110");
  ok("typing JK's size 45.5 × 110 shows 5,005 sq ft in the panel, and it's no longer marked check this", /45\.5 × 110 ft · 5,005 sq ft/.test(await P.textContent("#edpanel")) && !/check this/.test(await P.textContent("#edpanel")));
  const fpu = 195 / 950, jk = await box(P, "t1");
  ok("…and it's drawn at that size", Math.abs(jk[2] * fpu - 45.5) < 0.05 && Math.abs(jk[3] * fpu - 110) < 0.05, JSON.stringify(jk));
  await drag('#planwrap [data-ed="t1"]', -30, 0);
  const jk2 = await box(P, "t1");
  ok("…and it can still be moved: the place changes, the size doesn't", jk2[0] < jk[0] - 5 && jk2[2] === jk[2] && jk2[3] === jk[3], JSON.stringify([jk, jk2]));

  ok("phone-sized targets: the size boxes are 44 px tall", tall44(await tapSizes(P, "#edLen, #edWid")));
  // "The size is right" takes the check this mark off without typing.
  await P.click('#planwrap [data-ed="F1"]');
  ok("phone-sized targets: The size is right is 44 px tall", tall44(await tapSizes(P, '#edpanel [data-ed-act="sizeok"]')));
  await P.click('#edpanel [data-ed-act="sizeok"]');
  ok("The size is right takes the check this mark off", !(await P.isVisible('#edpanel [data-ed-act="sizeok"]')) && /size checked/.test(await P.textContent("#edbar")));
  // Turning swaps length and width. (A stage zone: a shelf's size comes from its Edit shelf form since BA:6a.)
  await P.click('#planwrap [data-ed="SZ1"]');
  const s3 = [await P.inputValue("#edLen"), await P.inputValue("#edWid")];
  await P.click('#edpanel [data-ed-act="turn"]');
  ok("turning a shape swaps its length and width", JSON.stringify([await P.inputValue("#edLen"), await P.inputValue("#edWid")]) === JSON.stringify([s3[1], s3[0]]), JSON.stringify(s3));
  await edAct("undo");
  // Add asks for the size first; Back goes back to the Add menu.
  await edAct("add");
  await P.click('#edbar [data-ed-add="shelf"]');
  ok("phone-sized targets: Add's size boxes and buttons are 44 px tall", tall44(await tapSizes(P, '#edNewLen, #edNewWid, #edbar [data-ed-act="addsized"], #edbar [data-ed-act="addback"]')));
  await edAct("addback");
  ok("Back goes back to the Add menu", await P.isVisible('#edbar [data-ed-add="tenant"]') && !(await P.isVisible("#edNewLen")));
  await edAct("add");
  // Add asks for the size first; a size typed wrong is refused.
  await edAct("add");
  await P.click('#edbar [data-ed-add="tenant"]');
  ok("Add asks for the size first in a measured plan", await P.isVisible("#edNewLen") && await P.isVisible("#edNewWid") && (await P.evaluate(() => document.activeElement.id)) === "edNewLen");
  await P.fill("#edNewLen", "20"); await P.fill("#edNewWid", "0");
  await edAct("addsized");
  ok("…a size of 0 is refused, saying what's wanted", /between 0\.1 and 5,000/.test(await P.textContent("#edbar")) && await P.isVisible("#edNewWid"));
  await P.fill("#edNewWid", "10");
  await P.press("#edNewWid", "Enter");
  const added = await until(async () => /New tenant area/.test(await P.textContent("#edpanel h3")) && (await P.evaluate(() => [...document.querySelectorAll("#planwrap [data-ed]")].map(e => e.dataset.ed).find(id => /^A\d+$/.test(id)))));
  // Its drawn size: the selection outline (a tap target is at least 44 px, so bigger than a small shape).
  const nb = added && (await P.evaluate(() => { const r = document.querySelector("#planwrap .ed-sel"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }));
  ok("…then it's added at that size: 20 × 10 ft", !!nb && Math.abs(nb[2] * fpu - 20) < 0.05 && Math.abs(nb[3] * fpu - 10) < 0.05 && /20 × 10 ft · 200 sq ft/.test(await P.textContent("#edpanel")), JSON.stringify(nb));
  // Drawn over JK: both are outlined and the panel says so; each keeps its whole size.
  const jkNow = await box(P, "t1"), k = await P.evaluate(() => document.querySelector("#planwrap svg").getScreenCTM().a);
  await drag(`#planwrap [data-ed="${added}"]`, (jkNow[0] + 30 - (nb[0] + nb[2] / 2)) * k, (jkNow[1] + 60 - (nb[1] + nb[3] / 2)) * k);
  ok("two shapes drawn over each other are both outlined, and the panel says to drag them apart", !!(await until(async () => (await P.locator(`#planwrap .ed-over[data-over="t1"]`).count()) === 1 && (await P.locator(`#planwrap .ed-over[data-over="${added}"]`).count()) === 1)) && /Overlaps JK[^]*drag them apart/.test(await P.textContent("#edOver")), await P.textContent("#edOver"));

  // A shape with no size: Save lists it, and still saves. (A stage zone: a shelf's size comes from its setup, BA:6a.)
  await P.click('#planwrap [data-ed="SZ1"]');
  await P.fill("#edLen", "");
  ok("emptying a size says it isn't counted", /No size yet/.test(await P.textContent("#edpanel .edsqft")));
  await edAct("save");
  await P.waitForSelector('#edbar [data-ed-act="mine"]');
  await edAct("mine");
  const sv = await until(async () => { const d = await saved(); return d && d.rev === mid.rev + 2 && d; });
  ok("Save lists what has no size yet, and still saves", !!sv && /Still to measure: Stage zone 1 has no size yet;[^]*Rack 1 has no depth/.test(await P.textContent("#toast")), await P.textContent("#toast"));
  const W = sv && sv.items[0], JK = sv && sv.items.find(i => i.id === "t1");
  ok("…the measured plan is saved with JK's typed size", !!W && W.measured === true && JK.lengthFt === 45.5 && JK.widthFt === 110 && !JK.ftGuess && sv.v === 3, JSON.stringify([W, JK]));

  // The other phone: JK reads 5,005 sq ft on the plan and the Space card; the overlapping area keeps its whole size.
  ok("the other phone's plan shows JK's 5,005 sq ft", !!(await until(async () => (await texts(A)).includes("5,005 sq ft"))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
  const sp = await A.textContent("#space");
  ok("…and its Space card: JK 5,005 and the new area's whole 200, though they overlap", /JK5,005/.test(sp.replace(/\s+/g, "")) && /Newtenantarea200/.test(sp.replace(/\s+/g, "")), sp.slice(sp.indexOf("Tenant space")));
  ok("…and it says what isn't measured yet, with floor space left blank", /Not measured yet: Stage zone 1/.test(sp) && /Floor spaceNeeds every size/.test(sp.replace(/\s+/g, " ").replace(/Floor space\s+Needs/, "Floor spaceNeeds")), sp.slice(0, 600));
  ok("…and which sizes are still to check (not Floor A: its size was confirmed)", /not checked yet: [^.]*Stage zone 2/.test(sp) && !/not checked yet: [^.]*Floor A/.test(sp), sp.slice(0, 500));

  // Standard 21: words stay inside floor storage after the stretch, on a desktop and a phone.
  const floorFit = p => p.evaluate(() => [...document.querySelectorAll("#planwrap [data-floor]")].map(g => {
    const r = g.querySelector("rect").getBoundingClientRect(), t = [...g.querySelectorAll("text")];
    return { id: g.dataset.floor, words: t.map(e => e.textContent), out: t.filter(e => { const q = e.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5; }).map(e => e.textContent) };
  }));
  for (const [who, page] of [["desktop", P], ["phone", A]]) {
    const f = await until(async () => { const x = await floorFit(page); return x.length && x; });
    ok(`${who}: floor storage keeps its words inside it once the plan is measured`, !!f && f.every(x => !x.out.length && x.words.includes("Floor A")), JSON.stringify(f));
  }
  await P.locator("#planwrap").screenshot({ path: SHOTS + "measured-plan-desktop.png" });
  await A.locator("#planwrap").screenshot({ path: SHOTS + "measured-plan-phone.png" });
  await A.locator("#spaceCard").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "measured-space-phone.png" });
  await A.evaluate(() => scrollTo(0, 0));
  // A rack's depth saved in the rack form: a measured plan draws it at its depth × sides (Rack 2: 2 × 50 in = 8.33 ft).
  const racksBefore = await get("meta/racks");
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="R2"]');
  // The inches typed read back in feet under the box as they're typed (1400 in is 116 ft 8 in), so inches aren't taken for feet.
  await P.locator('#edpanel [name="len"]').fill("");
  await P.locator('#edpanel [name="len"]').pressSequentially("1400");
  const feetWords = n => P.evaluate(n => document.querySelector(`#edpanel .rackform [name="${n}"]`)?.parentElement.querySelector(".infeet")?.textContent ?? "", n);
  ok("a rack's length in inches reads back in feet as it's typed", (await feetWords("len")) === "= 116 ft 8 in", await feetWords("len"));
  // A rack longer than the old 4,000 in cap saves (up to 10,000 in, 2026-12-14); put back to its length after.
  await P.locator('#edpanel [name="len"]').fill("6000");
  await P.fill('#edpanel [name="depth"]', "50");
  ok("…and its depth", (await feetWords("depth")) === "= 4 ft 2 in", await feetWords("depth"));
  await P.click('#edpanel .rackform button[type="submit"]');
  ok("a rack 6,000 in long saves (no 4,000 in cap)", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.len === 6000)), await P.textContent("#edpanel .rackmsg").catch(() => "no form"));
  await P.locator('#edpanel [name="len"]').fill(String(SETUP.racks.R2.len));
  await P.click('#edpanel .rackform button[type="submit"]');
  await until(async () => (await get("meta/racks"))?.racks?.R2?.len === SETUP.racks.R2.len);
  ok("a rack is redrawn at its real depth once Save rack is pressed", !!(await until(async () => { const r = await P.evaluate(() => { const e = document.querySelector("#planwrap .ed-sel"); return e && +e.getAttribute("width"); }); return r && Math.abs(r * (195 / 950) - 100 / 12) < 0.05; })), String(await P.evaluate(() => document.querySelector("#planwrap .ed-sel")?.getAttribute("width"))));
  ok("…on the other phone too", !!(await until(async () => A.evaluate(() => { const r = [...document.querySelectorAll("#planwrap .p-rack")].map(e => +e.getAttribute("width")); return r.some(w => Math.abs(w * (195 / 950) - 100 / 12) < 0.05); }))));
  // Standard 23: another admin's rack save redraws this phone's open plan, but leaves its draft unchanged (Cancel
  // doesn't ask) and the cursor, with what's typed, where it was: here in Add's size boxes.
  await edAct("add");
  await P.click('#edbar [data-ed-add="tenant"]');
  await P.locator("#edNewLen").pressSequentially("1");
  const rk = await get("meta/racks");
  await put("meta/racks", { ...rk, racks: { ...rk.racks, R3: { ...(rk.racks?.R3 || { len: SETUP.racks.R3.len, levels: SETUP.racks.R3.levels }), depth: 60 } } });
  // Rack 3 at 60 in a side is 10 ft across: no other rack is drawn that wide.
  const redrawn = await until(async () => P.evaluate(() => [...document.querySelectorAll("#planwrap .p-rack")].some(e => Math.abs(+e.getAttribute("width") * (195 / 950) - 10) < 0.05)));
  ok("another admin's rack save redraws the open plan, leaving the cursor and what's typed in Add's size box", !!redrawn && (await P.evaluate(() => [document.activeElement.id, document.activeElement.value].join(" "))) === "edNewLen 1", await P.evaluate(() => [document.activeElement.id, document.activeElement.value].join(" ")));
  await P.evaluate(() => { window.__asked = 0; window.confirm = () => (window.__asked++, true); });
  await edAct("addback");
  await edAct("cancel");
  ok("…and the plan isn't changed by it: Cancel doesn't ask", (await P.evaluate(() => window.__asked)) === 0 && await P.isHidden("#edbar"));
  await P.click("#editPlan");
  // Turning Measured off: a sketch again, its corners dragged, its square feet about.
  await selectWalls();
  await P.check('[name="edMeasured"][value="0"]');
  ok("turning Measured off makes it a sketch again: the walls' corners can be dragged", (await P.locator("#planwrap [data-corner]").count()) === 4 && /about [\d,]+ sq ft/.test((await texts(P)).join(" ")));
  await edAct("cancel");
  if (racksBefore) await put("meta/racks", racksBefore);
  // Back to the sketch plan for the checks that follow.
  await put("meta/layout", { v: 3, items: SKETCH, rev: sv.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /select the warehouse walls/.test(await A.textContent("#space")));
}

await sectionClean("measured floor plan (BA:5a)");
// ================= items past the end of a shortened rack (P6) =================
// Two items near the end of Rack 3, one on each side. Sam shortens the rack under them: Save rack warns first and lists
// them; Shorten anyway saves. Each side then draws a past-the-end stretch, where the item is seen, tapped, opened and
// moved to a free place (Sam on the desktop, Ana on her phone), after which it no longer needs attention.
{
  const P = sam.page, A = ana.page, R = "R3", LEN0 = SETUP.racks.R3.len, LEN = LEN0 - 150;
  const racksBefore = await get("meta/racks");
  const p6 = (id, side, job) => [`items/${id}`, { code: codeFor(id === "p6w" ? 9601 : 9602), customer: "Test Builders", job, po: "None", type: "pallet", l: 40, w: 48, h: 40, rack: R, side, level: "top", at: LEN0 - 60, flag: false, by: "Lee K.", t: Date.now(), note: "", status: "stored" }];
  await putMany([p6("p6w", "w", "Past End West"), p6("p6e", "e", "Past End East")]);
  const atOf = async id => (await get("items/" + id))?.at;
  // Short waits that fail a check rather than stop the run (the code before P6 has no warning to wait for).
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const tap = (p, sel) => p.click(sel, { timeout: 4000 }).catch(e => console.log("   (click " + sel + ": " + e.message.split("\n")[0] + ")"));
  await until(async () => /Past End West/.test(await search(P, "Past End West")));
  await clearSearch(P);
  // Sam walks into Aisle D (Rack 3, west side) and shortens the rack in Edit rack.
  await P.evaluate(() => document.querySelector('#fill [data-face="R3w"]').click());
  await P.waitForSelector("#av:not([hidden])"); await P.waitForFunction(() => !document.querySelector("#skip").offsetParent);
  await P.click("#editRack");
  await P.fill('#side .rackform [name="len"]', String(LEN));
  await P.click('#side .rackform button[type="submit"]');
  const warn = await until(async () => { const t = await txt(P, "#side .rackmsg"); return /2 items would run past the new end/.test(t) && t; }, 3000);
  ok("P6: shortening a rack under items warns first and names them", !!warn && /Past End West/.test(warn) && /Past End East/.test(warn), String(warn || await txt(P, "#side .rackmsg")));
  ok("…and saves nothing yet", (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  ok("…its Shorten anyway and Keep the old length buttons are 44 px tall", tall44(await tapSizes(P, '#side .rackmsg button')), JSON.stringify(await tapSizes(P, '#side .rackmsg button')));
  // Standard 7/23: another admin's rack save while the warning is open leaves it, and the typed length, alone.
  { const rk = await get("meta/racks"); await put("meta/racks", { ...rk, racks: { ...(rk?.racks || {}), R2: { ...(rk?.racks?.R2 || { len: SETUP.racks.R2.len, levels: SETUP.racks.R2.levels }), depth: 44 } } }); }
  await until(async () => P.evaluate(() => window.__app && true), 1500); await P.waitForTimeout(1200);
  ok("…another admin's rack save meanwhile leaves the warning and the typed length", /would run past the new end/.test(await txt(P, "#side .rackmsg").catch(() => "")) && (await P.inputValue('#side .rackform [name="len"]', { timeout: 1500 }).catch(() => "")) === String(LEN));
  // A length typed after the warning is checked again: Shorten anyway only ever confirms the length it warned about.
  await P.fill('#side .rackform [name="len"]', String(LEN - 50));
  await tap(P, '#side .rackmsg [data-rk="shorten"]');
  await P.waitForTimeout(800);
  ok("…a length typed after the warning isn't saved by Shorten anyway: it warns again for that length", (await get("meta/racks"))?.racks?.R3?.len !== LEN - 50 && /would run past the new end/.test(await txt(P, "#side .rackmsg")));
  await tap(P, '#side .rackmsg [data-rk="keeplen"]');
  ok("Keep the old length puts the saved length back and clears the warning", (await P.inputValue('#side .rackform [name="len"]', { timeout: 1500 }).catch(() => "")) === String(LEN0) && !(await txt(P, "#side .rackmsg")) && (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  await P.fill('#side .rackform [name="len"]', String(LEN));
  await P.click('#side .rackform button[type="submit"]');
  await P.waitForTimeout(500);
  ok("…Save rack warns again after Keep the old length (nothing approved earlier carries over)", /2 items would run past the new end/.test(await txt(P, "#side .rackmsg")) && (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  await tap(P, '#side .rackmsg [data-rk="shorten"]');
  ok("Shorten anyway saves the shorter length", !!(await until(async () => (await get("meta/racks"))?.racks?.R3?.len === LEN)));
  // The past-the-end stretch, with the item on it, inside the picture (it used to be drawn off the picture's edge).
  const onStretch = (p, id) => p.evaluate(id => {
    const svg = document.querySelector("#scroller svg"), st = svg && svg.querySelector(".e-past"), it = svg && svg.querySelector(`.it[data-id="${id}"]`);
    if (!st || !it) return { stretch: !!st, item: !!it };
    const W = +svg.getAttribute("width"), b = it.getBBox(), r = st.querySelector("rect").getBBox(), words = svg.querySelector(".e-pastw");
    const sb = st.querySelector("rect").getBoundingClientRect(), wb = words ? words.getBoundingClientRect() : null;
    return { stretch: true, item: true, inPicture: b.x >= 0 && b.x + b.width <= W, onIt: b.x >= r.x - 0.5 && b.x + b.width <= r.x + r.width + 0.5,
      words: words ? words.textContent : "", wordsIn: !!wb && wb.left >= sb.left - 0.5 && wb.right <= sb.right + 0.5 && wb.top >= sb.top - 0.5 && wb.bottom <= sb.bottom + 0.5 };
  }, id);
  const st1 = await until(async () => { const s = await onStretch(P, "p6w"); return s.inPicture && s; });
  ok("desktop: a past-the-end stretch is drawn and the item past the end is on it, inside the picture", !!st1 && st1.onIt && /Past the end/.test(st1.words), JSON.stringify(st1 || await onStretch(P, "p6w")));
  ok("…its words stay inside the stretch (standard 21)", !!st1 && st1.wordsIn);
  ok("…the strip above the rack shows it inside the strip", await P.evaluate(() => [...document.querySelectorAll("#miniSvg rect")].every(r => +r.getAttribute("x") >= 0 && +r.getAttribute("x") + +r.getAttribute("width") <= 1000.5)));
  // On the overview, its attention mark is drawn at the rack's end, not off it.
  await P.click("#back"); await P.waitForSelector("#av[hidden]", { state: "attached" }); await P.waitForTimeout(300);
  const dot = await P.evaluate(() => {
    const c = [...document.querySelectorAll("#planwrap .p-attn")].find(e => /Past End West/.test(e.textContent)), rk = document.querySelector('#planwrap [data-face="R3w"]');
    if (!c || !rk) return null;
    const a = c.getBoundingClientRect(), b = rk.getBoundingClientRect();
    return { cy: a.top + a.height / 2, top: b.top, bottom: b.bottom };
  });
  ok("overview: the attention mark of an item past the end is drawn at the rack's end, not off it", !!dot && dot.cy <= dot.bottom + 0.5 && dot.cy >= dot.top, JSON.stringify(dot));
  // Found from search: the view opens on it, on the stretch, in view.
  await P.fill("#q", "Past End West"); await P.waitForTimeout(250);
  await tap(P, '#rlist [data-item="p6w"]');
  await P.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await P.waitForTimeout(800);
  ok("found from search, the view opens on it, on the stretch", await itemInView(P, "p6w"));
  // Tapped, opened, moved to a free place on the rack.
  const moveToFree = async (p, id, side) => {
    if (await p.isVisible('#side [data-act="close"]')) await tap(p, '#side [data-act="close"]'); // so the tap is what opens it
    await tap(p, `#scroller .it[data-id="${id}"]`);
    const opened = /Runs past the end of the rack/.test(await txt(p, "#side"));
    await tap(p, '#side [data-act="move"]');
    // Pointing at the stretch: nothing goes there (it says to point at the rack, and nothing moves).
    const sb = await p.evaluate(() => { const r = document.querySelector("#scroller .e-past rect"); if (!r) return null; r.scrollIntoView({ block: "center", inline: "center" }); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height * 0.3 }; });
    if (sb) { await p.waitForTimeout(300); await p.mouse.click(sb.x, sb.y); await p.waitForTimeout(500); }
    const refused = !!sb && /Point at a level on the rack/.test(await txt(p, "#msg")) && (await get("items/" + id))?.at === LEN0 - 60;
    // A free run of 44 in on this side's top level, inside the new length (from the database).
    const on = (await list("items")).filter(i => i.rack === R && i.side === side && i.level === "top" && i.status === "stored" && i.id !== id).map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
    let at = null;
    for (let x = 2; x + 44 <= LEN; x += 2) if (on.every(([a, b]) => x + 44 <= a || x >= b)) { at = x + 2; break; }
    const pt = await p.evaluate(([at, side, len]) => {
      const sc = document.querySelector("#scroller"), svg = sc.querySelector("svg"), lim = svg && svg.querySelector(".e-limit");
      if (!lim) return null;
      const x1 = +lim.getAttribute("x1"), s = (+lim.getAttribute("x2") - x1) / len, beams = [...svg.querySelectorAll(".e-beam")].map(b => +b.getAttribute("y")).sort((a, b) => a - b);
      const d = side === "w" ? at : len - at - 40, x = x1 + (d + 20) * s, y = beams[0] - 12; // the top level sits on the highest beam
      sc.scrollLeft = x - sc.clientWidth / 2;
      sc.scrollIntoView({ block: "center" });
      return { x, y };
    }, [at, side, LEN]);
    if (!pt) return { opened, d: null, at };
    await p.waitForTimeout(300);
    const scr = await p.evaluate(({ x, y }) => { const m = document.querySelector("#scroller svg").getScreenCTM(); return { x: m.a * x + m.e, y: m.d * y + m.f }; }, pt);
    await p.mouse.click(scr.x, scr.y);
    const d = await until(async () => { const v = await get("items/" + id); return v && v.at + 40 <= LEN && v.at !== LEN0 - 60 && v; });
    await p.waitForTimeout(400);
    const seen = await itemInView(p, id);
    return { opened, d, at, refused, seen, msg: d ? "" : await txt(p, "#msg") };
  };
  const mw = await moveToFree(P, "p6w", "w");
  ok("desktop: the item on the stretch is tapped and opened (Runs past the end of the rack)", mw.opened);
  ok("…pointing at the stretch to move it there says to point at the rack, and moves nothing", mw.refused);
  ok("…and moved to a free place on the rack", !!mw.d, JSON.stringify({ at: mw.at, now: await atOf("p6w"), msg: mw.msg }));
  ok("…after which it no longer needs attention, and the stretch is gone from that side", !!(await until(async () => !/Runs past the end/.test(await txt(P, "#side")) && !(await P.locator("#scroller .e-past").count()))));
  if (await P.isVisible("#av")) { await P.click("#back"); await P.waitForSelector("#av[hidden]", { state: "attached" }); }
  // Ana, on her phone, finds the east-side one from search and moves it.
  await A.fill("#q", "Past End East"); await A.waitForTimeout(250);
  await tap(A, '#rlist [data-item="p6e"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await A.waitForTimeout(800);
  const st2 = await until(async () => { const s = await onStretch(A, "p6e"); return s.inPicture && s; });
  ok("phone: the other side's item past the end is on its stretch, inside the picture", !!st2 && st2.onIt && st2.wordsIn, JSON.stringify(st2 || await onStretch(A, "p6e")));
  await A.screenshot({ path: SHOTS + "past-end-phone.png" });
  const me = await moveToFree(A, "p6e", "e");
  ok("phone: pointing at the stretch moves nothing", me.refused);
  ok("…once moved, the east side's picture doesn't jump as its stretch goes: the item is still in view", me.seen);
  ok("phone: tapped, opened and moved to a free place", me.opened && !!me.d, JSON.stringify({ opened: me.opened, at: me.at, now: await atOf("p6e"), msg: me.msg }));
  ok("…seen on the desktop: nothing on Rack 3 needs attention for running past the end", !!(await until(async () => P.evaluate(() => ![...document.querySelectorAll("#planwrap .p-attn")].some(e => /Past End/.test(e.textContent))))));
  if (await A.isVisible("#av")) { await A.click("#back"); await A.waitForSelector("#ov:not([hidden])"); }
  await clearSearch(A); await clearSearch(P);
  if (racksBefore) await put("meta/racks", racksBefore);
}

await sectionClean("items past the end of a shortened rack (P6)");
// ================= floor view: loads on the floor drawn on the map (BA:5) =================
// GK's built-in measured plan (195 ft across). Three loads on Floor A, put there oldest first: a 96 × 96 in pallet, a
// 48 × 40 in crate stacked on it, and a 60 × 48 in pallet flagged as needing attention. Both phones see them drawn in
// Floor A; Sam (desktop) and Ana (phone) zoom into its floor view, tap a load for its pop-up, and see changes from the
// other phone arrive while it's open.
{
  const P = sam.page, A = ana.page;
  const layoutBefore = await get("meta/layout");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  const T0 = Date.now() - 60000;
  // Written as the app itself writes them (toDoc): a record in any other shape is tidied by the next phone that saves
  // a change, which would show up as an extra waiting change later (the offline checks).
  const load = (id, n, job, o) => [`items/${id}`, toDoc({ code: codeFor(n), customer: "Test Builders", job, po: "", type: "pallet", h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", ...o })];
  await putMany([
    load("fv1", 9701, "FV Base", { l: 96, w: 96, t: T0 }),
    load("fv2", 9702, "FV Stacked", { type: "crate", l: 48, w: 40, t: T0 + 1000, stacked: true }),
    load("fv3", 9703, "FV Flagged", { l: 60, w: 48, t: T0 + 2000, flag: true, note: "Wrapping torn" }),
  ]);
  const drawn = (p, id) => p.evaluate(id => { const r = document.querySelector(`#planwrap [data-fv="A"] [data-load="${id}"] rect`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }, id);
  ok("BA:5: a load on the floor is drawn inside its floor storage on the plan", !!(await until(() => drawn(P, "fv1"))) && !!(await until(() => drawn(A, "fv1"))), "desktop " + JSON.stringify(await drawn(P, "fv1")) + ", phone " + JSON.stringify(await drawn(A, "fv1")));
  {
    const [r1, r2, r3, fa, walls] = await P.evaluate(() => [...["fv1", "fv2", "fv3"].map(id => { const r = document.querySelector(`#planwrap [data-load="${id}"] rect`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }),
      ["x", "y", "width", "height"].map(a => +document.querySelector('#planwrap [data-fv="A"] .p-store').getAttribute(a)), +document.querySelector("#planwrap .p-floor").getAttribute("width")]);
    // The walls are 195 ft across: a 96 in load is 8 ft, so 8 × walls / 195 units wide.
    const want = (8 * walls) / 195;
    ok("…to scale: a 96 in load is 8 ft against the plan's 195 ft", !!r1 && Math.abs(r1[2] - want) < 0.05 && Math.abs(r1[3] - want) < 0.05, JSON.stringify({ r1, want }));
    const inside = r => r && r[0] >= fa[0] - 0.01 && r[1] >= fa[1] - 0.01 && r[0] + r[2] <= fa[0] + fa[2] + 0.01 && r[1] + r[3] <= fa[1] + fa[3] + 0.01;
    ok("…every load is inside Floor A", inside(r1) && inside(r2) && inside(r3), JSON.stringify({ r1, r2, r3, fa }));
    ok("…in rows, oldest first: the third load comes after the first along the row", !!r3 && r3[0] > r1[0] + r1[2] - 0.01, JSON.stringify({ r1, r3 }));
    const order = await P.evaluate(() => [...document.querySelectorAll('#planwrap [data-fv="A"] [data-load]')].map(g => g.dataset.load));
    ok("…a stacked load is drawn on top of the one put down before it, offset", !!r2 && r2[0] > r1[0] && r2[1] > r1[1] && r2[0] < r1[0] + r1[2] && order.indexOf("fv2") > order.indexOf("fv1") && await P.locator('#planwrap [data-load="fv2"].stk').count() === 1, JSON.stringify({ r1, r2, order }));
    ok("…a load that needs attention has the attention mark", await P.locator('#planwrap [data-mark="fv3"] .p-attn').count() === 1 && await P.locator('#planwrap [data-mark="fv1"] .p-attn').count() === 0);
  }
  // The fill card: a row for Floor A after the aisles, its % as the Space card's used of sq ft.
  {
    const row = await until(async () => { const t = await P.textContent('#fill [data-fv="A"]').catch(() => ""); return /3 loads/.test(t) && t; });
    const sp = await P.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("Floor A")));
    const sq = sp ? +sp[1].replace(/,/g, "") : NaN, used = sp ? +sp[2].replace(/,/g, "") : NaN;
    ok("the fill card's Floor A row: loads, used of sq ft, and its % (as the Space card)", !!row && row.includes(`${used.toLocaleString("en-US")} of ${sq.toLocaleString("en-US")} sq ft`) && row.trim().endsWith(`${Math.round((used / sq) * 100)}%`) && await P.locator("#fill .row").last().getAttribute("data-fv") === "A", JSON.stringify({ row, sp }));
    ok("…the card is called Fill by aisle, shelf and floor storage", /Fill by aisle, shelf and floor storage/.test(await P.textContent("#ovside")));
  }
  // Sam taps Floor A on the plan: it zooms in to its floor view.
  const openFv = async p => {
    // From wherever the last section left this phone (Ana was still in an aisle): back to the overview first.
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); }
    // The search list left open by the last section covers the plan on a phone: closed first, as a person would.
    if (await p.isVisible("#res")) await clearSearch(p);
    // Floor A is at the top of the plan: scrolled to the middle of the screen, clear of the sticky header.
    await p.evaluate(() => document.querySelector('#planwrap [data-fv="A"]').scrollIntoView({ block: "center" }));
    const g = await p.evaluate(() => { const r = document.querySelector('#planwrap [data-fv="A"] .p-store').getBoundingClientRect(), x = r.left + 6, y = r.bottom - 6, e = document.elementFromPoint(x, y); return [x, y, e && !e.closest('[data-fv="A"]') ? e.outerHTML.slice(0, 100) : ""]; });
    if (g[2]) console.log("   (Floor A is covered where it's tapped: " + g[2] + ")");
    await p.mouse.click(g[0], g[1]);
    await p.waitForSelector("#fv:not([hidden])", { timeout: 5000 }).catch(() => {});
    await p.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  };
  await openFv(P);
  ok("tapping Floor A on the plan opens its floor view", await P.isVisible("#fv") && await P.isHidden("#ov") && /Floor A/.test(await P.textContent("#fvTitle")), await P.textContent("#fvTitle").catch(() => ""));
  ok("…its header says the loads and sq ft used", /^3 loads · \d+ of [\d,]+ sq ft used$/.test(await P.textContent("#fvSub")), await P.textContent("#fvSub"));
  ok("…drawn to scale, every load drawn large, in the list too", /Drawn to scale/.test(await P.textContent("#fvNote")) && await P.locator("#fvPlan .fload[data-fload]").count() === 3 && await P.locator("#fvList [data-fload]").count() === 3);
  // Standard 21: words on a load stay inside it, on desktop and phone.
  // …and none is hidden by another load or its words: what's on screen at the middle of each is that load's own mark.
  // (Scrolled into view first: what's on screen at a point can only be read on screen.)
  const wordsInside = p => p.evaluate(() => (document.querySelector("#fvPlan").scrollIntoView({ block: "center" }), [...document.querySelectorAll("#fvPlan .fmark")].flatMap(g => { const body = document.querySelector(`#fvPlan .fload[data-fload="${g.dataset.mark}"] .p-fload`); if (!body) return [{ t: g.textContent, ok: false, seen: false }]; const b = body.getBoundingClientRect(); return [...g.querySelectorAll("text")].map(t => { const r = t.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { t: t.textContent, ok: r.width > 0 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5, seen: !!top && top.closest(".fmark") === g }; }); })));
  {
    const w = await wordsInside(P);
    ok("…the stacked load has its Stacked tag, and its customer's short form and label on its plate (visual 8), each inside its load and none hidden (desktop)", w.some(x => x.t === "Stacked") && w.some(x => x.t === "TB · " + codeFor(9701).slice(2)) && w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  // A real tap on the load's middle, where its own job plate sits on top (the plate opens the same load).
  await P.locator('#fvPlan .fload[data-fload="fv3"]').click({ force: true });
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 3000 }).catch(() => {});
  ok("tapping a load in the floor view opens its pop-up", await P.isVisible("#floorDlg") && /FV Flagged/.test(await P.textContent("#floorBody")) && /Wrapping torn/.test(await P.textContent("#floorBody")));
  await P.click("#floorClose");
  await P.click('#countFv');
  ok("Count this floor storage opens the count on Floor A", await P.isVisible("#count") && (await P.inputValue("#ctForm [name=f]").catch(() => "")) === "F-A");
  await P.click('#count [data-close="count"]');
  await P.click("#spotFv");
  ok("Find a spot opens from the floor view", await P.isVisible("#spot"));
  await P.click("#spotClose");
  await P.click("#fvBack");
  await P.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("‹ Overview zooms back out, to Floor A on the plan", await P.isVisible("#ov") && await P.isHidden("#fv") && await P.evaluate(() => document.activeElement?.dataset?.fv === "A"));
  // The fill card row opens it too.
  await P.evaluate(() => document.querySelector('#fill [data-fv="A"]').click());
  await P.waitForSelector("#fv:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("tapping Floor A's row on the fill card opens its floor view", await P.isVisible("#fv") && /Floor A/.test(await P.textContent("#fvTitle")));
  // A search result on a rack, from the floor view, walks into its aisle.
  await search(P, first.job.replace("Job ", ""));
  await P.click(`#res [data-item="${firstId}"]`).catch(() => {});
  await P.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…a search result on a rack opens its aisle from the floor view", await P.isVisible("#av") && await P.isHidden("#fv") && await itemInView(P, firstId));
  await clearSearch(P);
  await P.click("#back");
  await P.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});

  // Ana, on her phone: the same floor view, the list's tap targets 44 px, and a load put there by Sam arriving.
  await openFv(A);
  ok("Ana's phone: tapping Floor A opens its floor view", await A.isVisible("#fv") && await A.locator("#fvPlan .fload[data-fload]").count() === 3);
  ok("…its list of loads and its buttons are 44 px tall", tall44(await tapSizes(A, "#fvList button")) && tall44(await tapSizes(A, "#fv .avtop .btn")), JSON.stringify([...(await tapSizes(A, "#fvList button")), ...(await tapSizes(A, "#fv .avtop .btn"))]));
  ok("…the drawing fits the phone's screen", await A.evaluate(() => { const b = document.querySelector("#fvPlan svg").getBoundingClientRect(); return b.width > 100 && b.left >= -1 && b.right <= innerWidth + 1; }));
  {
    const w = await wordsInside(A);
    ok("…words on its loads stay inside them, none hidden (phone)", w.length > 0 && w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  await A.screenshot({ path: SHOTS + "floor-view-phone.png" });
  await A.click('#fvList [data-fload="fv1"]');
  await A.waitForSelector("#floorDlg:not([hidden])", { timeout: 3000 }).catch(() => {});
  ok("…tapping a load in the list opens its pop-up", await A.isVisible("#floorDlg") && /FV Base/.test(await A.textContent("#floorBody")));
  await A.click("#floorClose");
  await put(...load("fv4", 9704, "WWMM Late Arrival", { l: 40, w: 40, t: Date.now() }));
  ok("…a load Sam's side puts on Floor A appears in Ana's open floor view", !!(await until(async () => (await A.locator('#fvPlan .fload[data-fload="fv4"]').count()) === 1 && /WWMM Late Arrival/.test(await A.textContent("#fvList")))) && /^4 loads/.test(await A.textContent("#fvSub")));
  {
    // Standard 21: a small load with a long job of wide letters keeps its words inside it, or shows none.
    const w = await wordsInside(A);
    ok("…a small load with a long, wide job keeps its words inside it", w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  ok("…and on Sam's plan", !!(await until(() => drawn(P, "fv4"))));
  // Unticking Stacked on Sam's phone draws it in its own place on Ana's.
  await put("items/fv2", toDoc({ ...(await get("items/fv2")), stacked: false }));
  ok("…a load no longer stacked moves off the one under it", !!(await until(async () => A.evaluate(() => { const r = n => document.querySelector(`#fvPlan [data-fload="${n}"] .p-fload`)?.getBoundingClientRect(); const a = r("fv1"), b = r("fv2"); return a && b && (b.left >= a.right - 0.5 || b.top >= a.bottom - 0.5) && !document.querySelector('#fvPlan [data-fload="fv2"].stk'); }))));
  // Deleted from the floor plan while open (an admin's save elsewhere): it says so.
  const fvPlan = normalize(DEFAULT_LAYOUT).items;
  await put("meta/layout", { v: 3, items: fvPlan.filter(i => !(i.kind === "floor" && i.code === "A")), rev: (layoutBefore?.rev || 0) + 2, updatedBy: "Test", updatedAt: Date.now() });
  ok("…if Floor A is taken off the floor plan meanwhile, the floor view says so", !!(await until(async () => /Not on the floor plan any more/.test(await A.textContent("#fvSub")))));
  await put("meta/layout", { v: 3, items: fvPlan, rev: (layoutBefore?.rev || 0) + 3, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /Floor A/.test(await A.textContent("#fvTitle")) && /4 loads/.test(await A.textContent("#fvSub")));
  await A.click("#fvBack");
  await A.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…‹ Overview on the phone goes back to the plan", await A.isVisible("#ov") && await A.isHidden("#fv"));
  await P.screenshot({ path: SHOTS + "floor-plan-loads-desktop.png" });
  // Tidy up: the loads leave (shipped), and the plan goes back to the one before.
  for (const id of ["fv1", "fv2", "fv3", "fv4"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, floor: null, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: (layoutBefore.rev || 0) + 4, updatedAt: Date.now() });
  await until(async () => !(await drawn(A, "fv1")));
}

await sectionClean("floor view (BA:5)");
// ================= free floor (BA:5b) =================
// GK's built-in measured plan. One 96 × 96 in pallet (64 sq ft) on Floor A and a 72 × 48 in crate (24 sq ft) on the floor –
// other. Sam (desktop) and Ana (phone) turn on Empty space: the floor is shaded, the total above the walls is the Space
// card's floor space less used, the Other line says what isn't on the map, and the list starts with the floor storage.
{
  const P = sam.page, A = ana.page;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  // Every rack 50 in deep a side (as measured), or floor space, and so free floor, can't be worked out.
  await put("meta/racks", { racks: Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })), ...(racksBefore?.racks?.[r.id] || {}), depth: 50 }])), updatedBy: "Test", updatedAt: Date.now() });
  const T0 = Date.now() - 60000;
  const load = (id, n, job, o) => [`items/${id}`, toDoc({ code: codeFor(n), customer: "Test Builders", job, po: "", type: "pallet", h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", ...o })];
  await putMany([
    load("ff1", 9801, "FF Pallet", { l: 96, w: 96, t: T0 }),
    load("ff2", 9802, "FF Other", { type: "crate", l: 72, w: 48, t: T0 + 1000, floor: "OTHER", floorNote: "by Dock 2" }),
  ]);
  const toOverview = async p => {
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); }
  };
  const emptyOn = async p => {
    await toOverview(p);
    await clearSearch(p);
    await openList(p);
    await p.click('#res [data-filter="space"]');
    await p.waitForSelector("#planwrap .p-freetot", { timeout: 5000 }).catch(() => {});
  };
  // The Space card's floor space and used, and what the plan and the list say.
  const read = p => p.evaluate(() => {
    const n = t => +String(t).replace(/[^\d]/g, "");
    const fs = [...document.querySelectorAll("#space .spsplit tbody tr")].find(r => r.children[0].textContent === "Floor space"),
      used = (document.querySelector("#space").textContent.match(/Used: ([\d,]+) sq ft/) || [])[1];
    return {
      floor: fs ? n(fs.children[1].textContent) : null, used: used ? n(used) : null,
      total: document.querySelector("#planwrap .p-freetot")?.textContent || "",
      other: document.querySelector("#planwrap .p-freeother")?.textContent || "",
      count: document.querySelector("#rcount")?.textContent || "",
      bar: document.querySelector("#fbar .cnt")?.textContent || "",
      shaded: document.querySelectorAll("#planwrap .p-free").length,
      masked: document.querySelectorAll("#planwrap #freemask rect[fill='#000']").length,
      shapes: ["area", "shelf", "stage", "floor"],
    };
  });
  // Both phones have both loads before anything is read.
  {
    const t0 = Date.now(), has = p => p.evaluate(() => window.__app.lists("ff1").includes("FLOOR_LOADS") && window.__app.lists("ff2").includes("FLOOR_LOADS"));
    const both = await until(async () => (await has(P)) && (await has(A)), 60000);
    console.log(`    (BA:5b: both phones had the loads after ${Date.now() - t0} ms${both ? "" : ": not in 60 s, desktop " + (await has(P)) + ", phone " + (await has(A))})`);
  }
  await emptyOn(P);
  await emptyOn(A);
  const want = r => `${(r.floor - r.used).toLocaleString("en-US")} sq ft free floor`;
  for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
    const r = await until(async () => { const r = await read(p); return r.total && r.floor !== null && r.total === want(r) && r; }) || (await read(p));
    ok(`BA:5b (${what}): with Empty space on, the plan's total is the Space card's floor space less used`, r.total === want(r) && r.used === 64 + 24, JSON.stringify(r) + (r.used === 64 + 24 ? "" : " · why: " + JSON.stringify({ db: [await get("items/ff1"), await get("items/ff2")], lists: await p.evaluate(() => [window.__app.lists("ff1"), window.__app.lists("ff2")]), net: await p.textContent("#net").catch(() => ""), view: await p.evaluate(() => [...document.querySelectorAll(".view")].filter(v => !v.hidden).map(v => v.id)), errors: [...sam.errors.slice(errSeen[0]), ...ana.errors.slice(errSeen[1])].slice(0, 3) })));
    ok(`…(${what}) the floor is shaded: the floor inside the walls less areas, shelves and racks, and each stage zone and floor storage`, r.shaded === 1 + 2 + 1 && r.masked === normalize(DEFAULT_LAYOUT).items.filter(i => ["area", "shelf", "rack"].includes(i.kind)).length, JSON.stringify(r));
    ok(`…(${what}) a line says the load on the floor – other is taken off but not on the map`, r.other === "Less 24 sq ft for 1 load on the floor – other (not on the map)", r.other);
    ok(`…(${what}) the list starts with the total`, r.count.startsWith(r.total + " (less 24 sq ft"), r.count);
    ok(`…(${what}) the filter bar says it too, at full size`, r.bar.startsWith(r.total + " · ") && /empty spaces? shown$/.test(r.bar), r.bar);
  }
  // Floor A's shading is under its loads, and the list has a row for it: its free as the Space card's, 44 px, and
  // tapping it opens its floor view.
  ok("…Floor A's shading is drawn under its loads", await P.evaluate(() => { const g = document.querySelector('#planwrap [data-fv="A"]'), f = g.querySelector(".p-free"), l = g.querySelector("[data-load]"); return !!f && !!l && !!(f.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  {
    const sp = await P.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("Floor A")));
    const row = await P.textContent('#rlist [data-fv="A"]').catch(() => "");
    ok("…the list has a row for Floor A first, its free as on the Space card", !!sp && row.startsWith(`Floor A · ${sp[3]} sq ft free`) && /1 load/.test(row) && await P.locator("#rlist li").first().locator('[data-fv="A"]').count() === 1, JSON.stringify({ row, sp }));
    for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
      const small = (await tapSizes(p, "#rlist [data-fv]")).filter(b => b.h < 44);
      ok(`…(${what}) its row is at least 44 px tall`, small.length === 0, JSON.stringify(small));
    }
  }
  // Standard 21: no shading is drawn after a word on the plan where it overlaps it; and the total and the Other line
  // are what's on screen at their middle (the search list closed first: Empty space stays on).
  for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
    await clearSearch(p);
    await p.evaluate(() => document.querySelector("#q").blur());
    const bad = await wordsUnderShading(p);
    ok(`…(${what}) no word on the plan is under shading drawn after it`, bad.length === 0, JSON.stringify(bad));
    const seen = await p.evaluate(() => [".p-freetot", ".p-freeother"].map(sel => { const t = document.querySelector("#planwrap " + sel); if (!t) return false; t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === t; }));
    ok(`…(${what}) the total and the Other line are not hidden`, seen.every(Boolean), JSON.stringify(seen));
  }
  await P.screenshot({ path: SHOTS + "free-floor-desktop.png" });
  // A load put on Floor A from the desktop: the phone's total goes down by its 25 sq ft (60 × 60 in).
  {
    const before = (await read(A)).floor - (await read(A)).used;
    // Standard 23: the keyboard's place on the filter bar stays while its words change.
    await A.focus('#fbar [data-unfilter="all"]');
    await putMany([load("ff3", 9803, "FF Second", { l: 60, w: 60, t: T0 + 2000 })]);
    const after = await until(async () => { const r = await read(A); return r.total === `${(before - 25).toLocaleString("en-US")} sq ft free floor` && r.bar.startsWith(r.total) && r; });
    ok("…a load put on Floor A takes 25 sq ft off the other phone's total, on the plan and in the filter bar", !!after, JSON.stringify(await read(A)));
    ok("…and the keyboard's place on the filter bar's Clear filters stays (standard 23)", await A.evaluate(() => document.activeElement?.matches('#fbar [data-unfilter="all"]')), await A.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
  }
  // On the phone, from inside an aisle (the search box is there in every view): tapping Floor A's row in the list goes
  // back out and opens its floor view, and the list closes.
  await A.evaluate(() => document.querySelector('#planwrap .face[data-face="R1e"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  await openList(A);
  await A.click('#rlist [data-fv="A"]');
  await A.waitForSelector("#fv:not([hidden])", { timeout: 8000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…(phone) from inside an aisle, tapping Floor A's row in the list opens its floor view, and the list closes", await A.isVisible("#fv") && await A.isHidden("#av") && /Floor A/.test(await A.textContent("#fvTitle")) && await A.isHidden("#res"));
  await toOverview(A);
  if (await A.isVisible("#res")) await clearSearch(A);
  // The plan's top just under the sticky header, for the screenshot.
  await A.evaluate(() => { const h = document.querySelector(".top").offsetHeight, t = document.querySelector("#planwrap").getBoundingClientRect().top; window.scrollTo(0, scrollY + t - h - 8); });
  await A.screenshot({ path: SHOTS + "free-floor-phone.png" });
  await openList(A);
  await A.screenshot({ path: SHOTS + "free-floor-phone-list.png" });
  await clearSearch(A);
  // The overview's cards (Alvaro, 2026-12-10): on a desktop the Space card is in the wide left column, under Recently
  // moved and Needs attention, its tables side by side; on a phone it comes after Fill and before Trends, as before.
  {
    const box = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top + scrollY), b: Math.round(b.bottom + scrollY) }; }, sel);
    const [plan, two, space, fill] = [await box(P, ".plancard"), await box(P, ".two"), await box(P, "#spaceCard"), await box(P, ".fillcard")];
    const lefts = await P.evaluate(() => new Set([...document.querySelectorAll("#space .sptbl")].map(t => Math.round(t.getBoundingClientRect().left))).size);
    ok("desktop: the Space card is in the left column, under Recently moved and Needs attention", space.l === plan.l && space.r === plan.r && space.t >= two.b && fill.l > plan.r, JSON.stringify({ plan, two, space, fill }));
    const split = await P.evaluate(() => [...document.querySelectorAll("#space .spgrp")].filter(g => new Set([...g.children].map(c => Math.round(c.getBoundingClientRect().left))).size > 1).map(g => g.textContent.slice(0, 30)));
    ok("…its tables side by side, each kept with the notes under it", lefts >= 2 && split.length === 0, JSON.stringify({ lefts, split }));
    const [f, sp, tr, tw] = [await box(A, ".fillcard"), await box(A, "#spaceCard"), await box(A, ".trends"), await box(A, ".two")];
    ok("phone: the Space card comes after Fill and before Trends, then Recently moved", sp.t >= f.b && tr.t >= sp.b && tw.t >= tr.b, JSON.stringify({ f, sp, tr, tw }));
  }
  // Empty space off: no shading, no total.
  for (const p of [P, A]) {
    if (await p.isHidden("#res")) await openList(p);
    await p.click('#res [data-filter="space"]');
    await clearSearch(p);
  }
  ok("…turning Empty space off takes the shading and the total away", !!(await until(async () => (await read(P)).shaded === 0 && !(await read(P)).total && (await read(A)).shaded === 0)));
  // Tidy up: the loads leave (shipped), and the plan goes back to the one before.
  for (const id of ["ff1", "ff2", "ff3"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, floor: null, floorNote: null, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: (layoutBefore.rev || 0) + 4, updatedAt: Date.now() });
  if (racksBefore) await put("meta/racks", racksBefore);
  await until(async () => !(await A.evaluate(() => document.querySelector('#planwrap [data-load="ff1"]'))));
}
await sectionClean("free floor (BA:5b)");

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
// ================= shelves stored on like racks (BA:6a) =================
// GK's built-in measured plan. Sam (desktop, admin) taps Shelf 1 on the plan: its shelf view zooms in. He adds a box
// there (a tall box is refused: too tall for a shelf level), Ana's phone sees it ("Shelf 1, level 1") and opens the same
// shelf view; Sam's Edit shelf saves new levels and Ana's open view redraws; Delete is refused while it holds an item;
// a new shelf gets the letter Q; an item on a shelf this phone doesn't know is listed under Needs attention.
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  // A point on a shelf level: d inches from its left end, just above the level's floor (level 0 = the bottom one).
  const levelPoint = (p, d, lv, len = 73) => p.evaluate(([d, lv, len]) => {
    const sc = document.querySelector("#scroller"), svg = sc.querySelector("svg"), lim = svg.querySelector(".e-limit");
    const x1 = +lim.getAttribute("x1"), s = (+lim.getAttribute("x2") - x1) / len, floor = +svg.querySelector(".e-floor").getAttribute("y");
    const beams = [...svg.querySelectorAll(".e-beam")].map(b => +b.getAttribute("y")).sort((a, b) => b - a);
    const y = (lv === 0 ? floor : beams[lv - 1]) - 10, x = x1 + d * s;
    sc.scrollLeft = x - sc.clientWidth / 2; sc.scrollIntoView({ block: "center" });
    const m = svg.getScreenCTM();
    return { x: m.a * x + m.e, y: m.d * y + m.f };
  }, [d, lv, len]);

  await openShelf(P, "S1");
  ok("BA:6a: tapping Shelf 1 on the plan opens its shelf view", await P.isVisible("#av") && await P.isHidden("#ov") && (await txt(P, "#avTitle")) === "Shelf 1 · J", await txt(P, "#avTitle"));
  ok("…its header says the side it's reached from, its items and how full", /^Reached from the front · 0 items · 0% full$/.test(await txt(P, "#avSub")), await txt(P, "#avSub"));
  ok("…no walkway tabs and no Turn around; Count this shelf (BA:6b)", (await P.locator("#walks button").count()) === 0 && await P.isHidden("#turn") && await P.isVisible("#countAv") && (await txt(P, "#countAv")) === "Count this shelf", await txt(P, "#countAv"));
  ok("…its side panel says its levels are a guess (check this)", /Check this: its levels are a guess/.test(await txt(P, "#side")) && /Shelf 1 · J/.test(await txt(P, "#side h3")));
  ok("…drawn with 4 levels of 18 in, posts every 72.5 in unit", (await P.locator("#scroller .e-beam").count()) === 3 && (await P.locator("#lvlcol text.e-lvlsub", { hasText: "≤ 18 in" }).count()) === 4);
  // A box too tall for a shelf level (30 in, levels 18 in): refused. (A pallet is too deep for a shelf before that.)
  await P.click("#addHere");
  await P.locator("#pCust").pressSequentially("Test Builders");
  await P.locator("#pJob").pressSequentially("Shelf Box");
  await P.selectOption("#pType", "box");
  for (const [id, v] of [["#pL", "20"], ["#pW", "20"], ["#pH", "30"]]) await P.fill(id, v);
  let pt = await levelPoint(P, 30, 0);
  await P.mouse.move(pt.x, pt.y); await P.mouse.click(pt.x, pt.y);
  await P.waitForTimeout(400);
  ok("a tall box is refused on a shelf level: too tall", /Too tall for level 1: \d+ in, limit 18 in/.test(await txt(P, "#msg")) && !(await list("items")).some(i => i.job === "Shelf Box"), await txt(P, "#msg"));
  // A box too deep for the shelf (36 × 30 in: even turned, 30 in goes in; 24 in deep takes up to 27 in): refused, and no other level helps.
  await P.selectOption("#pType", "box");
  for (const [id, v] of [["#pL", "36"], ["#pW", "30"], ["#pH", "12"]]) await P.fill(id, v);
  pt = await levelPoint(P, 30, 0);
  await P.mouse.move(pt.x, pt.y); await P.mouse.click(pt.x, pt.y);
  await P.waitForTimeout(400);
  ok("a box too deep for a shelf is refused there: Too deep for Shelf 1: 30 in, limit 27 in (24 in deep)", /Too deep for Shelf 1: 30 in, limit 27 in \(24 in deep\)\. Pick another rack or shelf\./.test(await txt(P, "#msg")) && !(await list("items")).some(i => i.job === "Shelf Box"), await txt(P, "#msg"));
  // Placed after all (only when the rule is broken): take it off (named apart, so the checks below find the right box)
  // and open the form again, so they still run and fail cleanly (standard 14).
  if (!(await P.isVisible("#pType"))) {
    for (const i of (await list("items")).filter(i => i.job === "Shelf Box")) {
      await put("items/" + i.id, toDoc({ ...i, job: "Shelf Box Too Deep", shippedAt: Date.now(), dock: 1 }));
      await until(() => P.evaluate(id => !document.querySelector(`#scroller .it[data-id="${id}"]`), i.id)); // gone from Sam's shelf view: it doesn't block the next box
    }
    await P.click("#addHere");
    await P.locator("#pCust").pressSequentially("Test Builders");
    await P.locator("#pJob").pressSequentially("Shelf Box");
  }
  await P.selectOption("#pType", "box");
  for (const [id, v] of [["#pL", "20"], ["#pW", "20"], ["#pH", "12"]]) await P.fill(id, v);
  pt = await levelPoint(P, 40, 0);
  await P.mouse.move(pt.x, pt.y); await P.mouse.click(pt.x, pt.y);
  const box = await until(async () => (await list("items")).find(i => i.job === "Shelf Box"));
  ok("a box added on Shelf 1 is saved on the shelf: rack S1, side f, level 1", !!box && box.rack === "S1" && box.side === "f" && box.level === "l1" && box.status === "stored", JSON.stringify(box));
  ok("…and shown there", !!box && !!(await until(() => itemInView(P, box.id))));
  ok("…the header counts it", /· 1 item ·/.test(await txt(P, "#avSub")));
  // On the pick list it comes under its shelf, after the walkways, in its shelf's words.
  await put("meta/picklist", { ids: [box?.id], picked: [] });
  await toOverview(P);
  await until(async () => true, 300);
  await P.click("#pickOv");
  const pk = await until(async () => { const t = await txt(P, "#pickBody"); return /Shelf Box/.test(t) && t; });
  ok("the pick list shows a box on a shelf under Shelf 1, in its words", !!pk && /Shelf 1/.test(pk) && /level 1/.test(pk), pk || "");
  await P.click('#pick [data-close="pick"]');
  await put("meta/picklist", { ids: [], picked: [] });
  await openShelf(P, "S1");
  // Ana's phone: search says where it is in a shelf's words, and the shelf view opens on it.
  await openList(A);
  await A.locator("#q").pressSequentially("Shelf Box");
  const res = await until(async () => { const t = await txt(A, "#res"); return /Shelf 1 · level 1 · unit 1/.test(t) && t; });
  ok("Ana's search finds it on Shelf 1, level 1", !!res, await txt(A, "#res"));
  await A.click(`#res [data-item="${box?.id}"]`).catch(() => {});
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("…tapping it opens Shelf 1's view with it in view", (await txt(A, "#avTitle")) === "Shelf 1 · J" && !!(await until(() => itemInView(A, box?.id))));
  ok("…its pop-up says where: Shelf 1, level 1", /Shelf 1 · level 1 · unit 1/.test(await txt(A, "#side")), await txt(A, "#side"));
  await clearSearch(A);
  await A.click("#back"); await A.waitForSelector("#ov:not([hidden])"); await settle(A);
  ok("…‹ Overview zooms back out to Shelf 1 on the plan", await A.isVisible("#ov") && await A.evaluate(() => document.activeElement?.dataset?.sv === "S1"));
  await openShelf(A, "S1");
  ok("Ana's phone: tapping Shelf 1 opens its shelf view", (await txt(A, "#avTitle")) === "Shelf 1 · J");
  ok("…its buttons are 44 px tall", tall44(await tapSizes(A, "#av .avtop .btn:not([hidden])")), JSON.stringify(await tapSizes(A, "#av .avtop .btn:not([hidden])")));
  // Standard 21: each level's words stay inside its level (between its beams) on the phone.
  const lvWordsIn = p => p.evaluate(() => { const svg = document.querySelector("#lvlcol"), bars = [...svg.querySelectorAll("rect")].map(r => r.getBBox()); return [...svg.querySelectorAll("text")].map(t => { const b = t.getBBox(); return { t: t.textContent, ok: b.width > 0 && b.x >= 0 && b.x + b.width <= +svg.getAttribute("width") + 0.5 && bars.every(r => b.y + b.height <= r.y + 0.5 || b.y >= r.y + r.height - 0.5) }; }); });
  {
    const w = await lvWordsIn(A);
    ok("…each level's words stay inside its level (phone)", w.length === 12 && w.every(x => x.ok), JSON.stringify(w.filter(x => !x.ok)));
  }
  await A.screenshot({ path: SHOTS + "shelf-view-phone.png" });

  // Sam's Edit shelf (Edit floor plan, Shelf 1 selected): Delete refused while it holds the box.
  await toOverview(P);
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S1"]');
  ok("Edit floor plan: Shelf 1's panel shows its letter and the Edit shelf form", /Known as Shelf 1 · J/.test(await txt(P, "#edpanel")) && await P.isVisible('#edpanel .rackform [name="reach"]') && /Save shelf/.test(await txt(P, "#edpanel .rackform")));
  {
    const sz = await tapSizes(P, '#edpanel .rackform [name="len"], #edpanel .rackform [name="depth"], #edpanel .rackform [name="reach"], #edpanel .rackform button[type="submit"]');
    ok("…its length, depth and Reached from boxes and Save shelf are 44 px tall", sz.length === 4 && tall44(sz), JSON.stringify(sz));
  }
  await P.click('#edpanel [data-ed-act="delete"]');
  ok("Delete is refused while it holds an item", /Move the 1 item off Shelf 1 first/.test(await txt(P, "#edbar")) && (await P.locator('#planwrap [data-ed="S1"]').count()) === 1, await txt(P, "#edbar"));
  ok("…and changing the side it's reached from is refused too", await (async () => { await P.selectOption('#edpanel [name="reach"]', "b"); await P.click('#edpanel .rackform button[type="submit"]'); const m = await txt(P, "#edpanel .rackmsg"); await P.selectOption('#edpanel [name="reach"]', "f"); return /Move the 1 item off Shelf 1 first/.test(m); })());
  // Standard 7: a weight limit another admin saves while the form is open isn't wiped by this save.
  const rk1 = await get("meta/racks");
  await put("meta/racks", { ...(rk1 || {}), racks: { ...(rk1?.racks || {}), S1: { ...newShelf("J"), maxWeight: { l2: 40 } } } });
  await until(async () => /40 lbs|40/.test(await P.inputValue('#edpanel [name="m1"]').catch(() => "")) || true, 1500);
  // Standard 24: shortening under the box warns; a length typed after the warning warns again.
  await P.fill('#edpanel [name="len"]', "30");
  await P.click('#edpanel .rackform button[type="submit"]');
  const warned = /run past the new end: Shelf Box/.test(await txt(P, "#edpanel .rackmsg")) || /would run past the new end/.test(await txt(P, "#edpanel .rackmsg"));
  await P.fill('#edpanel [name="len"]', "28");
  await P.click('#edpanel [data-rk="shorten"]');
  await P.waitForTimeout(400);
  ok("Save shelf warns before shortening under the box, and again for a length typed after the warning", warned && /would run past the new end/.test(await txt(P, "#edpanel .rackmsg")) && (await get("meta/racks"))?.racks?.S1?.len !== 28);
  await P.click('#edpanel [data-rk="keeplen"]');
  await P.fill('#edpanel [name="c0"]', "30");
  await P.click('#edpanel .rackform button[type="submit"]');
  const saved = await until(async () => { const r = (await get("meta/racks"))?.racks?.S1; return r && r.levels?.[0]?.clear === 30 && r; });
  ok("Save shelf saves the levels: no longer a guess, letter and side kept, the other admin's weight limit kept", !!saved && saved.kind === "shelf" && saved.letter === "J" && saved.reach === "f" && saved.len === 73 && !("levelsGuess" in saved) && saved.maxWeight?.l2 === 40, JSON.stringify(saved));
  ok("…Ana's open shelf view redraws: level 1 fits up to 30 in", !!(await until(async () => (await A.locator("#lvlcol text.e-lvlsub", { hasText: "≤ 30 in" }).count()) === 1)) && !/Check this/.test(await txt(A, "#side")),
    JSON.stringify({ title: await txt(A, "#avTitle"), av: await A.isVisible("#av"), col: await txt(A, "#lvlcol"), side: (await txt(A, "#side")).slice(0, 160), saved: (await get("meta/racks"))?.racks?.S1?.levels?.[0] }));
  // Add › Shelf: a new shelf gets the next free letter once the floor plan is saved (Q for GK; an earlier section
  // here already added a shelf, so whichever letter no shelf has had yet).
  const had = new Set(Object.values((await get("meta/racks"))?.racks || {}).map(r => r.letter).filter(Boolean));
  const nextLetter = [..."QRSTUVWXYZ"].find(c => !had.has(c));
  await P.click('#edbar [data-ed-act="add"]');
  await P.click('#edbar [data-ed-add="shelf"]');
  if (await P.isVisible("#edNewLen")) { await P.locator("#edNewLen").pressSequentially("6"); await P.locator("#edNewWid").pressSequentially("2"); await P.click('#edbar [data-ed-act="addsized"]'); }
  ok("Add › Shelf: its panel says the letter it will get", new RegExp(`It gets the letter ${nextLetter} when the floor plan is saved`).test(await txt(P, "#edpanel")), nextLetter + " " + (await txt(P, "#edpanel")));
  const newId = await P.evaluate(() => document.querySelector("#planwrap .ed-sel")?.closest("[data-ed]")?.dataset.ed || [...document.querySelectorAll("#planwrap [data-ed]")].map(e => e.dataset.ed).filter(i => /^S\d+$/.test(i)).sort().pop());
  await P.click('#edbar [data-ed-act="save"]');
  const qEntry = await until(async () => { const r = (await get("meta/racks"))?.racks || {}; return Object.entries(r).find(([, v]) => v.letter === nextLetter); });
  ok(`…saved, it has its setup in meta/racks: letter ${nextLetter}, 72 in long, levels a guess`, !!qEntry && qEntry[1].kind === "shelf" && qEntry[1].len === 72 && qEntry[1].levelsGuess === true, JSON.stringify(qEntry));
  // Deleted (empty): its entry stays, so Q is never given again.
  await until(async () => await P.isVisible("#editPlan") && await P.isEnabled("#editPlan"));
  await P.click("#editPlan");
  await P.click(`#planwrap [data-ed="${qEntry?.[0]}"]`);
  await P.click('#edpanel [data-ed-act="delete"]');
  await P.click('#edbar [data-ed-act="save"]');
  await until(async () => !(await get("meta/layout")).items.some(i => i.id === qEntry?.[0]));
  ok("an empty shelf can be deleted; its letter is kept in meta/racks", !(await get("meta/layout")).items.some(i => i.id === qEntry?.[0]) && (await get("meta/racks")).racks[qEntry?.[0]]?.letter === nextLetter, String(newId));
  // An item on a shelf this phone doesn't know (deleted on another phone at the same moment): Needs attention, no break.
  await put("items/lost1", toDoc({ code: codeFor(9801), customer: "Test Builders", job: "Lost Shelf Box", po: "", type: "box", l: 20, w: 20, h: 10, rack: "S77", side: "f", level: "l1", at: 0, flag: false, by: "Lee K.", note: "", t: Date.now() }));
  await toOverview(P);
  ok("an item on a shelf this phone doesn't know is listed under Needs attention", !!(await until(async () => /Lost Shelf Box/.test(await txt(P, "#attn")) && /no longer on the map/.test(await txt(P, "#attn")))), await txt(P, "#attn"));
  await P.click('#attn [data-item="lost1"]');
  ok("…tapping it offers Find a spot", !!(await until(() => P.isVisible("#spot"))));
  // Moved from there (a small box: a shelf first, BA:6c): it's put there, and nothing else drops out of this phone's lists.
  const nsBefore = await P.evaluate(() => document.querySelectorAll("#nsList [data-ns]").length);
  await P.click('#spot [data-do="move"]');
  const moved = await until(async () => { const d = await get("items/lost1"); return d && d.rack && d.rack !== "S77" && d; });
  await P.waitForTimeout(500);
  ok("…Move here puts it on a shelf (shelves first), and no other item drops off the map", !!moved && /^(S\d|TS)/.test(moved.rack) && !/Lost Shelf Box/.test(await txt(P, "#attn")) && (await P.evaluate(() => document.querySelectorAll("#nsList [data-ns]").length)) === nsBefore, JSON.stringify(moved));
  if (await P.isVisible("#spot")) await P.click("#spotClose");
  await P.screenshot({ path: SHOTS + "shelf-plan-desktop.png" });
  // Tidy up: the boxes leave (shipped); plan and racks go back to before.
  for (const id of ["lost1", box?.id].filter(Boolean)) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  // Ana has the (now empty) Shelf 1 open when another admin takes it off the floor plan: back to the overview.
  await openShelf(A, "S1");
  const lay = await get("meta/layout");
  await put("meta/layout", { ...lay, items: lay.items.filter(i => i.id !== "S1"), rev: lay.rev + 1, updatedAt: Date.now() });
  ok("a shelf taken off the plan on another phone closes its open view, back to the overview", !!(await until(async () => await A.isVisible("#ov") && await A.isHidden("#av"))) && /That shelf was taken off the floor plan/.test(await txt(A, "#toast")), await txt(A, "#toast"));
  await toOverview(A);
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
  await until(async () => (await A.locator("#lvlcol").count()) >= 0);
}

await sectionClean("shelves (BA:6a)");
// ================= shelf labels, scanning and counting (BA:6b) =================
// GK's built-in plan. Sam (desktop) prints Shelf 3's labels (two units, four levels: L-M4-01 first) and taps one as a
// scan. Ana (phone) scans a box, then L-J2-01: it goes on Shelf 1, level 2, unit 1; a tall box is refused there (too
// tall). Typed J2-1 with nothing in hand shows that spot and Show on the shelf opens it. A unit that doesn't exist and
// a deleted shelf's label say they are out of date. Sam counts Shelf 1 from its shelf view: one here, one missing, one
// out of place; the last count is saved under J and Ana sees it.
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: {} });
  const T = Date.now(), base = { customer: "Test Builders", po: "", type: "box", l: 20, w: 20, h: 10, flag: false, by: "Lee K.", note: "", addedAt: T, addedBy: "sam@example.com" };
  const B = {
    b6a: { job: "Shelf Scan Box", rack: null },
    b6b: { job: "Shelf Count Box", rack: "S1", side: "f", level: "l1", at: 40 },
    b6c: { job: "Shelf Stray Box", rack: "R2", side: "w", level: "top", at: 500 },
    b6p: { job: "Shelf Tall Box", rack: null, h: 30 },
  };
  let n = 9830;
  const code = {};
  for (const [id, k] of Object.entries(B)) { code[id] = codeFor(n++); await put("items/" + id, toDoc({ ...base, code: code[id], t: T + n, ...k })); }
  await toOverview(P); await toOverview(A);
  await until(() => A.evaluate(() => !!document.querySelector('#planwrap [data-sv="S1"]')));

  // Print labels › Shelf labels.
  await toScanInfo(P);
  await P.selectOption("#labWhat", "shelf");
  ok("BA:6b: Print labels has Shelf labels, with a Shelf box listing every shelf by letter", await P.isVisible("#labShelf") && await P.isHidden("#labFace") &&
    JSON.stringify(await P.$$eval("#labShelf option", o => o.map(x => x.textContent))) === JSON.stringify(["Shelf 1 · J", "Shelf 2 · K", "Shelf 3 · M", "Shelf 4 · N", "Shelf 5 · P"]),
    JSON.stringify(await P.$$eval("#labShelf option", o => o.map(x => x.textContent))));
  await P.selectOption("#labShelf", "S3");
  const labs = await P.$$eval("#pgwrap .lab", l => l.map(x => x.dataset.code));
  ok("…Shelf 3 (two units of four levels): one label per unit and level, top level first, same shape as rack labels", JSON.stringify(labs) === JSON.stringify(["L-M4-01", "L-M3-01", "L-M2-01", "L-M1-01", "L-M4-02", "L-M3-02", "L-M2-02", "L-M1-02"]), JSON.stringify(labs));
  ok("…each says its shelf, level and unit in words", /Shelf 3 · M/.test(await txt(P, "#pgwrap .lab")) && /Level 4/.test(await txt(P, "#pgwrap .lab")) && /Unit 1 of 2/.test(await txt(P, "#pgwrap .lab")), await txt(P, "#pgwrap .lab"));
  ok("…and the sheet is summed up: 8 labels on 1 sheet", /^8 labels on 1 sheet\./.test(await txt(P, "#labSum")), await txt(P, "#labSum"));
  ok("…the Shelf box, and every box of Print labels, is 44 px tall (desktop)", tall44(await tapSizes(P, "#labels .labform label:not([hidden]) select, #labels .labform label:not([hidden]) input")), JSON.stringify(await tapSizes(P, "#labels .labform label:not([hidden]) select, #labels .labform label:not([hidden]) input")));
  const pr = await P.evaluate(() => window.__printed || 0);
  await P.click("#labPrint");
  ok("…and they print", !!(await until(async () => (await P.evaluate(() => window.__printed || 0)) > pr)));
  await P.click('#pgwrap .lab[data-code="L-M2-02"]');
  ok("tapping a shelf label in the preview, nothing in hand: it names its spot", !!(await until(async () => /Shelf 3, level 2, unit 2/.test(await txt(P, "#sstate")))), await txt(P, "#sstate"));
  await closeScan(P);
  await P.selectOption("#labWhat", "rack");
  await toScanInfo(A);
  await A.selectOption("#labWhat", "shelf");
  ok("…the Shelf box, and every box of Print labels, is 44 px tall (phone)", tall44(await tapSizes(A, "#labels .labform label:not([hidden]) select, #labels .labform label:not([hidden]) input")), JSON.stringify(await tapSizes(A, "#labels .labform label:not([hidden]) select, #labels .labform label:not([hidden]) input")));
  await A.selectOption("#labWhat", "rack");
  await toMap(P); await toMap(A);

  // Ana scans the box, then Shelf 1's level 2 label: it goes there.
  await openScan(A);
  await typeCode(A, code.b6a);
  await typeCode(A, "L-J2-01");
  const put1 = await until(async () => { const d = await get("items/b6a"); return d && d.rack === "S1" && d; });
  ok("scanning a box, then L-J2-01, puts it on Shelf 1, level 2, unit 1", !!put1 && put1.side === "f" && put1.level === "l2" && put1.at >= 0 && put1.at + 20 <= 73 && put1.status === "stored", JSON.stringify(put1));
  ok("…the scan screen says so in a shelf's words", /Moved Test Builders · Shelf Scan Box/.test(await txt(A, "#sstate")) && /to Shelf 1, level 2, unit 1\./.test(await txt(A, "#sstate")), await txt(A, "#sstate"));
  ok("…Sam's phone sees it on Shelf 1, level 2", !!(await until(async () => /Shelf 1 · level 2 · unit \d/.test(await search(P, "Shelf Scan Box")))), await txt(P, "#res"));
  await clearSearch(P);
  // A box too tall for a shelf level (30 in, levels 18 in): refused, with another spot or Choose on screen.
  await typeCode(A, code.b6p);
  await typeCode(A, "L-J1-01");
  await A.waitForTimeout(300);
  ok("a tall box scanned to L-J1-01 is refused: too tall for level 1", /Shelf Tall Box is too tall for level 1/.test(await txt(A, "#sstate")) && !(await get("items/b6p")).rack, await txt(A, "#sstate"));
  // Put down (it stays where it was). Typed short, with nothing in hand: the spot and what's on it; Show on the shelf
  // opens Shelf 1 there.
  await A.click('#sstate [data-putdown="b6p"]');
  await typeCode(A, "j2-1");
  const spot = await until(async () => { const t = await txt(A, "#sstate"); return /Shelf 1, level 2, unit 1/.test(t) && t; });
  ok("typed j2-1 names Shelf 1, level 2, unit 1 and the box on it", !!spot && /Shelf Scan Box/.test(spot), await txt(A, "#sstate"));
  ok("…its button says Show on the shelf", /Show on the shelf/.test(await txt(A, "#sstate")));
  // Out of date: a unit Shelf 1 doesn't have, and the label of a shelf deleted from the plan (its letter, Z here, kept).
  await typeCode(A, "L-J2-02");
  ok("a label for a unit Shelf 1 doesn't have: That shelf label is out of date", /That shelf label is out of date/.test(await txt(A, "#sstate")) && /Shelf 1 has only unit 1, so unit 2 no longer exists/.test(await txt(A, "#sstate")), await txt(A, "#sstate"));
  await put("meta/racks", { racks: { S99: { kind: "shelf", letter: "Z", reach: "f", len: 73, depth: 24, levels: [{ id: "l1", name: "Level 1", clear: 18 }] } } });
  const gone = await until(async () => { await typeCode(A, "L-Z1-01"); const t = await txt(A, "#sstate"); return /That shelf label is out of date/.test(t) && t; }, 6000);
  ok("a deleted shelf's label is still read: it says to take its labels down", !!gone && /letter Z isn't on the floor plan any more\. Take its labels down/.test(gone), await txt(A, "#sstate"));
  await typeCode(A, "j2-1");
  await A.click('#sstate [data-sc="show"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("…Show on the shelf opens Shelf 1's view", (await txt(A, "#avTitle")) === "Shelf 1 · J", await txt(A, "#avTitle"));
  await toOverview(A);

  // Export: a box on a shelf has its unit as its section, and no aisle.
  {
    const xi = (await exportXlsx(P)).sheet("Items"), row = xi.find(r => r[4] === code.b6a) || [];
    ok("export: the box on Shelf 1 has section 1 (its unit) and no aisle", row[xi[0].indexOf("Section")] === 1 && !row[xi[0].indexOf("Aisle")], JSON.stringify(row));
  }

  // Sam counts Shelf 1 from its shelf view: Shelf Scan Box here, Shelf Count Box missing, Shelf Stray Box out of place.
  await openShelf(P, "S1");
  await P.click("#countAv");
  ok("Count this shelf opens Count with Shelf 1 chosen", await P.isVisible("#count") && (await P.inputValue("#ctForm [name=f]")) === "S1f");
  const where = await P.$$eval("#ctForm [name=f] option", o => o.map(x => x.value));
  ok("…shelves come after the aisle sides in Where", where.indexOf("S1f") > Math.max(...where.filter(v => /^R\d[we]$/.test(v)).map(v => where.indexOf(v))) && where.indexOf("S1f") < where.indexOf("F-OTHER"), JSON.stringify(where));
  ok("…its Levels box lists Level 4 to Level 1", JSON.stringify(await P.$$eval("#ctForm [name=lv] option", o => o.map(x => x.textContent))) === JSON.stringify(["All levels", "Level 4", "Level 3", "Level 2", "Level 1"]));
  await P.click('#ctForm button[type="submit"]');
  const cl = await until(async () => { const t = await txt(P, "#countBody"); return /0 of 2 checked/.test(t) && t; });
  ok("…the count lists the two boxes on Shelf 1, under Unit 1", !!cl && /Unit 1/.test(cl) && /Shelf Scan Box/.test(cl) && /Shelf Count Box/.test(cl) && /Level 2 · label/.test(cl), await txt(P, "#countBody"));
  await P.click('#countBody [data-ct="scan"]');
  await P.waitForSelector("#scan:not([hidden])");
  await typeCode(P, code.b6a);
  ok("…scanning one counts it", /Counted Test Builders · Shelf Scan Box/.test(await txt(P, "#sstate")), await txt(P, "#sstate"));
  await typeCode(P, code.b6c);
  ok("…scanning a box from a rack says it's out of place", /out of place/.test(await txt(P, "#sstate")), await txt(P, "#sstate"));
  await P.click('#sstate [data-sc="tasklist"]');
  await P.click('#countBody [data-ct="miss"][data-id="b6b"]');
  await P.click('#countBody [data-ct="finish"]');
  await P.click('#countBody [data-ct="save"]');
  const saved = await until(async () => (await get("meta/counts"))?.faces?.J);
  ok("…saved under the shelf's letter J: 1 of 2 found, 1 missing, 1 out of place", !!saved && saved.found === 1 && saved.total === 2 && saved.missing === 1 && saved.extra === 1 && !(await get("meta/counts")).faces.S1f, JSON.stringify((await get("meta/counts"))?.faces));
  ok("…and the missing and out-of-place boxes are flagged", !!(await until(async () => (await get("items/b6b"))?.flag === true && (await get("items/b6c"))?.flag === true)));
  await P.click('#count [data-close="count"]');
  await toOverview(P);
  await A.click("#countOv");
  const lastCounts = async () => (await txt(A, "#countBody")).split("Last counts")[1] || "";
  ok("Ana's Last counts shows Shelf 1's count", !!(await until(async () => /Shelf 1[^]{0,30}1 of 2 found · 1 missing · 1 out of place/.test(await lastCounts()))), await lastCounts());
  await A.click('#count [data-close="count"]');

  // An item whose code looks like a shelf label typed short (J201: Shelf 1, level 2, unit 1) is still found by it.
  let nj = 9900;
  while (!/^I-[JKMNP]\d{3}$/.test(codeFor(nj))) nj++;
  await put("items/b6j", toDoc({ ...base, code: codeFor(nj), job: "Shelf Lookalike", rack: null, t: Date.now() }));
  await until(async () => /Shelf Lookalike/.test(await txt(A, "#nsList")));
  await openScan(A);
  await typeCode(A, codeFor(nj).slice(2));
  ok("typing a short item code that reads like a shelf label (K455) picks up the item", !!(await until(async () => /In hand[^]*Shelf Lookalike/.test(await txt(A, "#sstate")))), await txt(A, "#sstate"));
  await A.click('#sstate [data-putdown="b6j"]').catch(() => {});
  await closeScan(A);

  // Tidy up: the boxes leave (shipped); plan and racks go back to before.
  for (const id of [...Object.keys(B), "b6j"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("shelf labels, scanning and counting (BA:6b)");
// ================= anything open on a shelf, when the shelf is turned around or deleted (standard 27) =================
// Retro 2026-12-10 (BA:6b review): a shelf turned around or deleted on another phone mid-count crashed the scan screen,
// and a label sheet switched to another shelf by itself. Everything that can be held open on one shelf is open here at
// once, on Shelf 2 (K, empty): Ana's shelf view and her count of it with Scan labels open; Sam's label sheet and his
// Edit shelf form (Edit floor plan). Another admin turns Shelf 2 around, then deletes it. A new thing that can be held
// open on a shelf gets a line here. (Find a spot open on a shelf spot: in the BA:6c section, which has a box to place.)
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: {} });
  // Ana: Shelf 2's view, then Count this shelf, Scan labels.
  await openShelf(A, "S2");
  await A.click("#countAv");
  await A.click('#ctForm button[type="submit"]');
  await A.click('#countBody [data-ct="scan"]');
  await A.waitForSelector("#scan:not([hidden])");
  // Sam: Shelf 2's label sheet, and its Edit shelf form with a level height typed but not saved.
  await toOverview(P);
  await toScanInfo(P);
  await P.selectOption("#labWhat", "shelf");
  await P.selectOption("#labShelf", "S2");
  await toMap(P);
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S2"]');
  await P.fill('#edpanel [name="c0"]', "17");
  const errs = () => [...sam.errors.slice(errSeen[0]), ...ana.errors.slice(errSeen[1])];

  // Turned around: reached from the back now.
  await put("meta/racks", { racks: { S2: { ...newShelf("K"), reach: "b" } } });
  ok("standard 27, turned: the shelf view follows it (reached from the back)", !!(await until(async () => (await txt(A, "#avSub")).startsWith("Reached from the back"))) && (await txt(A, "#avTitle")) === "Shelf 2 · K", await txt(A, "#avSub"));
  ok("…the count goes on", /Counting Shelf 2/.test(await txt(A, "#sstate")) && !errs().length, (await txt(A, "#sstate")) + " " + errs().join(" | "));
  ok("…the label sheet stays on it, its labels the same", (await P.inputValue("#labShelf")) === "S2" && (await P.$$eval("#pgwrap .lab", l => l[0]?.dataset.code)) === "L-K4-01", await txt(P, "#labSum"));
  ok("…the open Edit shelf form shows the side it's reached from now, keeping what was typed", !!(await until(async () => (await P.inputValue('#edpanel [name="reach"]').catch(() => "")) === "b")) && (await P.inputValue('#edpanel [name="c0"]')) === "17",
    JSON.stringify([await P.inputValue('#edpanel [name="reach"]').catch(e => String(e)), await P.inputValue('#edpanel [name="c0"]').catch(() => "")]));
  // Another phone puts a box on its new side; Save shelf here saves the typed height and leaves the side alone.
  await put("items/s27a", toDoc({ code: codeFor(9870), customer: "Test Builders", job: "Turned Shelf Box", po: "", type: "box", l: 20, w: 20, h: 10, rack: "S2", side: "b", level: "l2", at: 0, flag: false, by: "Lee K.", note: "", t: Date.now() }));
  await until(async () => /1 item/.test(await txt(A, "#avSub")));
  // Sam's phone, the one saving, knows the box too (else Save shelf's refusal, under test:prove, depended on timing).
  await until(() => P.evaluate(() => !!window.__app.peek("s27a")));
  await P.click('#edpanel .rackform button[type="submit"]');
  const sv = await until(async () => { const r = (await get("meta/racks"))?.racks?.S2; return r && r.levels?.[0]?.clear === 17 && r; });
  ok("…Save shelf on the form saves what was typed, the shelf still reached from the back", !!sv && sv.reach === "b", (await txt(P, "#edpanel .rackmsg")) + " " + JSON.stringify(sv));
  { const d = await get("items/s27a"); await put("items/s27a", toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  await until(async () => /0 items/.test(await txt(A, "#avSub")));

  // Deleted: another admin saves the floor plan without it.
  { const lay = await get("meta/layout"); await put("meta/layout", { ...lay, items: lay.items.filter(i => i.id !== "S2"), rev: lay.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now() }); }
  ok("standard 27, deleted: the shelf view closes, back to the overview", !!(await until(async () => await A.isVisible("#ov") && await A.isHidden("#av"))));
  ok("…the count stops", !/Counting Shelf 2/.test(await txt(A, "#sstate")) && !errs().length, (await txt(A, "#sstate")) + " " + errs().join(" | "));
  await closeScan(A);
  await A.click("#countOv");
  ok("…and Count opens on its choices, not the stopped count", await A.isVisible("#ctForm") && !(await A.locator('#ctForm [name=f] option[value="S2f"]').count()));
  await A.click('#count [data-close="count"]');
  ok("…the editor, still holding Shelf 2 in its own draft, says another admin saved", /Lee K\. saved the floor plan[^]*while you were editing/.test(await txt(P, "#edbar")) && !errs().length, (await txt(P, "#edbar")).slice(0, 200) + " " + errs().join(" | "));
  await P.click('#edbar [data-ed-act="cancel"]');
  await until(async () => await P.isVisible("#editPlan"));
  // While editing, Sam's phone shows his own draft, which still has Shelf 2; once he leaves it, the sheet says it's gone.
  ok("…the label sheet stays on it and says it's gone", /That shelf isn't on the floor plan any more/.test(await txt(P, "#labSum")) && (await P.locator("#pgwrap .lab").count()) === 0, await txt(P, "#labSum"));
  await toScanInfo(P);
  await P.selectOption("#labWhat", "rack");
  await toMap(P);
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("anything open on a shelf, turned around or deleted (standard 27)");
// ================= shelf space, fill, empty space and Find a spot (BA:6c) =================
// GK's built-in measured plan, every shelf empty, its levels the guess (4 × 18 in). A 24 × 24 × 12 in box needs a spot
// (a 36 in box is too deep for a 24 in shelf): Sam's Find a spot offers Shelf 1 first and he moves it there. Ana's phone:
// the Space card's Shelf space (Shelf 1: 4 levels of 73 × 24 in = 12 sq ft each, 48; used 24 × 24 / 144 = 4; free 44;
// check this), the fill row (24 of 292 in, 8%) and the Empty space list and plan change. A pallet is offered a rack. The Excel Space sheet has the same rows.
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: {} });
  const T0 = Date.now() - 60000;
  await put("items/s6c1", toDoc({ code: codeFor(9880), customer: "Test Builders", job: "Shelf Space Box", po: "", type: "box", l: 24, w: 24, h: 12, rack: null, flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", t: T0 }));
  // Shelf 4 stands the other way and is reached from the back (its right side): a box at its inch 0 sits at its bottom end.
  await put("items/s6c3", toDoc({ code: codeFor(9882), customer: "Test Builders", job: "Shelf Four Box", po: "", type: "box", l: 24, w: 24, h: 12, rack: "TS", side: "b", level: "l1", at: 0, flag: false, by: "Lee K.", note: "", t: T0 }));
  await toOverview(A);
  // Ana's Space card: the Shelf space table, Shelf 1's row; the fill card's Shelf 1 row; the Empty space list's.
  const shelfRow = (p, id) => p.evaluate(id => {
    const b = document.querySelector(`#space .spshelf [data-sprack="${id}"]`), tr = b && b.closest("tr");
    return tr ? { name: b.textContent.replace(/[▸▾]/g, "").trim(), nums: [...tr.querySelectorAll("td.num")].map(t => t.textContent), check: /check this/.test(tr.textContent) } : null;
  }, id);
  const fillRow = p => p.evaluate(() => { const b = document.querySelector('#fill [data-face="S1f"]'); return b ? b.textContent : ""; });
  const r0 = await until(() => shelfRow(A, "S1"));
  ok("BA:6c: the Space card has a Shelf space table after Rack space", !!r0 && await A.evaluate(() => { const t = [...document.querySelectorAll("#space table")].map(t => t.querySelector("th").textContent); return t.indexOf("Shelf space") === t.indexOf("Rack space") + 1; }));
  ok("…Shelf 1: 48 sq ft, none used, 48 free, marked check this (its levels are a guess)", !!r0 && JSON.stringify(r0.nums) === JSON.stringify(["48", "0", "48", "0%"]) && r0.check && r0.name === "Shelf 1", JSON.stringify(r0));
  ok("…the fill card is called Fill by aisle, shelf and floor storage, with a row per shelf after the aisles", /Fill by aisle, shelf and floor storage/.test(await A.textContent("#ovside")) && await A.evaluate(() => { const r = [...document.querySelectorAll("#fill .row")].map(b => b.dataset.face || "fv:" + b.dataset.fv); return JSON.stringify(r.filter(x => /^S|^TS/.test(x))) === JSON.stringify(["S1f", "S2f", "S3f", "TSb", "S5f"]) && r.indexOf("S1f") > r.indexOf("R5w") && r.indexOf("S5f") < r.indexOf("fv:A"); }));
  ok("…Shelf 1's fill row: 0 items, 0%", /Shelf 1[^]*0 items[^]*0%$/.test(await fillRow(A)), await fillRow(A));
  ok("…the shelf rows are 44 px tall", tall44(await tapSizes(A, '#fill .row[data-face^="S"], #fill .row[data-face^="T"]')), JSON.stringify(await tapSizes(A, '#fill .row[data-face^="S"]')));

  // Ana's Empty space list is open while Sam moves the box: Shelf 1's row changes there by itself.
  await clearSearch(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  const e0 = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && t; });
  ok("Ana's Empty space list: Shelf 1 · 24 ft free (4 levels of 73 in) before the box", !!e0 && e0.startsWith("Shelf 1 · 24 ft free"), e0 || "");
  // Sam: Find a spot for the box offers shelves first, Shelf 1 at the top; he moves it there.
  await toOverview(P);
  await openList(P);
  await P.locator("#q").pressSequentially("Shelf Space Box");
  await P.click('#res [data-item="s6c1"]').catch(() => {});
  await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const spots = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent));
  ok("Find a spot offers a small box a shelf first: Shelf 1, level 1, unit 1", spots[0] === "Shelf 1 · level 1 · unit 1" && /Shelves first, then racks/.test(await txt(P, "#spotList")), JSON.stringify(spots) + " " + (await txt(P, "#spotList")).slice(0, 160));
  ok("…its shelf spot says the side it's reached from", /Reached from the front/.test(await txt(P, "#spotList .spots li")), await txt(P, "#spotList .spots li"));
  await P.click('#spotList [data-spot="0"][data-do="move"]');
  const on = await until(async () => { const d = await get("items/s6c1"); return d && d.rack === "S1" && d && d; });
  ok("…Move here puts it on Shelf 1, level 1", !!on && on.side === "f" && on.level === "l1", JSON.stringify(on));
  await toOverview(P);
  // Free on Shelf 1 now: level 1 from 2 in past the box to 73 in (and before it, if Find a spot left 24 in there), levels 2 to 4 all 73.
  const at1 = on?.at || 0, runs1 = [...(at1 - 2 >= 24 ? [[0, at1 - 2]] : []), ...(47 - at1 >= 24 ? [[at1 + 26, 73]] : [])],
    freeIn = runs1.reduce((t, [a, b]) => t + b - a, 0);
  const e1 = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && !t.startsWith("Shelf 1 · 24 ft") && t; });
  ok("…and changes by itself once the box is on it, to its free feet: Shelf · J · 1 item", !!e1 && e1.includes(`Shelf 1 · ${Math.round((freeIn + 219) / 12)} ft free`) && /Shelf · J · 1 item · 4 levels · levels: check this/.test(e1), (e1 || "") + " at " + at1);
  await A.click('#res [data-filter="space"]');
  await clearSearch(A);

  // Ana's phone, without touching anything: Space card, fill row.
  const r1 = await until(async () => { const r = await shelfRow(A, "S1"); return r && r.nums[1] === "4" && r; });
  ok("Ana's Space card: Shelf 1 now 48 sq ft, 4 used, 44 free, 8% (24 × 24 in on one level of four)", !!r1 && JSON.stringify(r1.nums) === JSON.stringify(["48", "4", "44", "8%"]), JSON.stringify(r1 || (await shelfRow(A, "S1"))));
  ok("…the Shelf space Total adds up its rows", await A.evaluate(() => {
    const n = t => +t.textContent.replace(/[^\d]/g, ""), rows = [...document.querySelectorAll("#space .spshelf tbody tr.sprow")], tot = [...document.querySelectorAll("#space .spshelf tfoot td")];
    return rows.length > 0 && tot.length >= 3 && [0, 1, 2].every(k => rows.reduce((t, r) => t + n(r.querySelectorAll("td.num")[k]), 0) === n(tot[k]));
  }));
  ok("…its fill row: 1 item, 8%", /Shelf 1[^]*1 item[^]*8%$/.test(await fillRow(A)), await fillRow(A));
  await A.click('#space [data-sprack="S1"]', { timeout: 3000 }).catch(() => {});
  ok("…tapping Shelf 1 on the Space card shows its levels, top first", JSON.stringify(await A.$$eval("#space .spshelf .splvl td:first-child", t => t.map(x => x.textContent))) === JSON.stringify(["Level 4", "Level 3", "Level 2", "Level 1"]) && (await A.$$eval("#space .spshelf .splvl", t => t[3]?.textContent || "")).includes("4"));
  ok("…its toggle is 44 px tall", tall44(await tapSizes(A, '#space .spshelf .sptog')), JSON.stringify(await tapSizes(A, '#space .spshelf .sptog')));
  await A.click('#space [data-sprack="S1"]', { timeout: 3000 }).catch(() => {});

  // Empty space on Ana's phone: Shelf 1's row and shading.
  await clearSearch(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  const er = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && t; });
  ok("Ana's Empty space list has a row per shelf: Shelf 1's free feet, its letter and items", !!er && er.includes(`Shelf 1 · ${Math.round((freeIn + 219) / 12)} ft free`) && /Shelf · J · 1 item · 4 levels · levels: check this/.test(er), er + " at " + at1);
  ok("…rows for every shelf, after the floor storage rows", await A.evaluate(() => { const r = [...document.querySelectorAll("#rlist button")].map(b => b.dataset.sv || (b.dataset.fv ? "fv" : "gap")); return JSON.stringify(r.filter(x => x !== "fv" && x !== "gap")) === JSON.stringify(["S1", "S2", "S3", "TS", "S5"]) && r.lastIndexOf("fv") < r.indexOf("S1") && r.indexOf("gap") > r.indexOf("S5"); }));
  ok("…they are 44 px tall", tall44(await tapSizes(A, "#rlist [data-sv]")), JSON.stringify(await tapSizes(A, "#rlist [data-sv]")));
  // On the plan: free shelf space shaded on Shelf 1 (one run per level, level 1's shorter), inside the shelf.
  const shadeOf = (p, id) => p.evaluate(id => {
    const g = document.querySelector(`#planwrap [data-sv="${id}"]`), s = g.querySelector(".p-shelf").getBBox();
    const r = [...g.querySelectorAll(".p-shelfgap")].map(e => e.getBBox()).map(b => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
    return { s: { x: s.x, y: s.y, w: s.width, h: s.height }, r, inside: r.every(b => b.x >= s.x - 0.1 && b.y >= s.y - 0.1 && b.x + b.w <= s.x + s.width + 0.1 && b.y + b.h <= s.y + s.height + 0.1) };
  }, id);
  const near = (a, b) => Math.abs(a - b) < 0.3;
  {
    // Shelf 1 is reached from the front: inch 0 at its left on the plan, so level 1's free runs are where the box isn't.
    const { s: S1, r, inside } = await shadeOf(A, "S1"), full = r.filter(b => near(b.w, S1.w)), short = r.filter(b => !near(b.w, S1.w)).sort((a, b) => a.x - b.x);
    ok("…free shelf space is shaded on Shelf 1 on the plan: three whole levels, and level 1's free runs beside the box (from its left)", inside && full.length === 3 && short.length === runs1.length && runs1.every(([a, b], k) => near(short[k].x, S1.x + (a / 73) * S1.w) && near(short[k].w, ((b - a) / 73) * S1.w)), JSON.stringify({ S1, r, runs1 }));
  }
  {
    // Shelf 4 is reached from its right side: inch 0 at its bottom end, so level 1's free run starts at its top and stops 26 in short of the bottom.
    const { s: S4, r, inside } = await shadeOf(A, "TS"), short = r.filter(b => !near(b.h, S4.h));
    ok("…on Shelf 4 (reached from the back, standing the other way) level 1's free run runs from its top to just short of the box at its bottom end", inside && r.length === 4 && short.length === 1 && near(short[0].y, S4.y) && near(short[0].h, (409 / 435) * S4.h), JSON.stringify({ S4, r }));
  }
  ok("…no word on the plan is under that shading (standard 21)", !(await wordsUnderShading(A)).length, JSON.stringify(await wordsUnderShading(A)));
  await A.screenshot({ path: SHOTS + "shelf-space-phone.png" });
  await A.click('#res [data-sv="S1"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("…tapping Shelf 1's row opens its shelf view; the list closes", (await txt(A, "#avTitle")) === "Shelf 1 · J" && await A.isHidden("#res"), await txt(A, "#avTitle"));
  // From the shelf view, another shelf's row opens that one.
  await openList(A);
  await A.click('#res [data-sv="S3"]');
  ok("…and from a shelf view, Shelf 3's row opens Shelf 3", !!(await until(async () => (await txt(A, "#avTitle")) === "Shelf 3 · M" && await A.isVisible("#av"))), await txt(A, "#avTitle"));
  await toOverview(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  await clearSearch(A);
  // The fill card's row opens the shelf view too.
  await A.click('#fill [data-face="S1f"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("tapping Shelf 1's fill row opens its shelf view", (await txt(A, "#avTitle")) === "Shelf 1 · J", await txt(A, "#avTitle"));
  await toOverview(A);

  // A pallet (Find a spot by size: 40 × 48 × 48 in) is offered a rack, never a shelf.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm");
  await P.selectOption('#spotForm [name="type"]', "pallet");
  for (const [n, v] of [["l", "40"], ["w", "48"], ["h", "48"]]) await P.fill(`#spotForm [name="${n}"]`, v);
  await P.dispatchEvent('#spotForm [name="h"]', "input");
  const ps = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent));
  ok("Find a spot offers a pallet a rack (too tall and too deep for every shelf)", ps.length > 0 && /^Aisle /.test(ps[0]) && !ps.some(t => /Shelf/.test(t)) && !/Shelves first/.test(await txt(P, "#spotList")), JSON.stringify(ps));
  // Shelves first even where a rack wastes less height (BA:6c): Shelf 2's level saved 80 in clear, a 50 in tall box
  // wastes 30 in there and 10 in on a rack's Middle level, and is still offered Shelf 2 first.
  await put("meta/racks", { racks: { S2: { ...newShelf("K"), levels: [{ id: "l1", name: "Level 1", clear: 80 }], levelsGuess: false } } });
  await P.selectOption('#spotForm [name="type"]', "box");
  for (const [n, v] of [["l", "20"], ["w", "20"], ["h", "50"]]) await P.fill(`#spotForm [name="${n}"]`, v);
  const tall = await until(async () => { await P.dispatchEvent('#spotForm [name="h"]', "input"); const b = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)); return b[0] === "Shelf 2 · level 1 · unit 1" && b; });
  ok("Find a spot offers a shelf first even when a rack level wastes less height (Shelf 2's 80 in level, a 50 in box)", !!tall && tall.slice(1).some(t => /^Aisle /.test(t)), JSON.stringify(tall || (await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)))));
  await put("meta/racks", { racks: {} });
  await P.click("#spotClose");
  // Standard 21 on the desktop too: no word on the plan under the shelf shading.
  await openList(P);
  await P.click('#res [data-filter="space"]');
  ok("desktop: free shelf space is shaded, and no word on the plan is under any shading (standard 21)", !!(await until(() => P.evaluate(() => document.querySelectorAll('#planwrap [data-sv="S1"] .p-shelfgap').length > 0))) && !(await wordsUnderShading(P)).length, JSON.stringify(await wordsUnderShading(P)));
  await P.click('#res [data-filter="space"]');
  await clearSearch(P);

  // The Excel file's Space sheet: the same Shelf space rows.
  const x = await exportXlsx(P);
  const sh = x.sheet("Space"), at = sh.findIndex(r => r[0] === "Shelf space");
  ok("the Excel Space sheet has the Shelf space table: Shelf 1 48, 4 used, 44 free, levels to check", at > sh.findIndex(r => r[0] === "Rack space") && JSON.stringify(sh[at + 1].slice(0, 5)) === JSON.stringify(["Shelf 1", "All levels (levels: check this)", 48, 4, 44]), JSON.stringify(sh.slice(at, at + 3)));
  await P.screenshot({ path: SHOTS + "shelf-space-desktop.png", fullPage: true });

  // Standard 27 (BA:6c review): Find a spot held open on a shelf spot while another phone turns that shelf around, then
  // deletes it. Every shelf empty first, so Shelf 1, level 1, unit 1 comes first.
  for (const id of ["s6c1", "s6c3"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  await put("items/s6c2", toDoc({ code: codeFor(9881), customer: "Test Builders", job: "Turned Spot Box", po: "", type: "box", l: 20, w: 20, h: 12, rack: null, flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", t: T0 }));
  await openList(P);
  await P.locator("#q").pressSequentially("Turned Spot Box");
  await P.click('#res [data-item="s6c2"]').catch(() => {});
  await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const firstSpot = () => P.evaluate(() => { const li = document.querySelector("#spotList .spots li"); return li ? li.textContent : ""; });
  ok("standard 27: Find a spot is open on Shelf 1, level 1, unit 1, reached from the front", /^Shelf 1 · level 1 · unit 1[^]*Reached from the front/.test(await firstSpot()), await firstSpot());
  await put("meta/racks", { racks: { S1: { ...newShelf("J"), reach: "b" } } });
  ok("…turned around on another phone: the open list follows it (reached from the back)", !!(await until(async () => /^Shelf 1 · level 1 · unit 1[^]*Reached from the back/.test(await firstSpot()))), await firstSpot());
  { const lay = await get("meta/layout"); await put("meta/layout", { ...lay, items: lay.items.filter(i => i.id !== "S1"), rev: lay.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now() }); }
  ok("…deleted on another phone: the open list stops offering it", !!(await until(async () => { const t = await firstSpot(); return t && !/^Shelf 1 /.test(t) && /^Shelf 2 · level 1 · unit 1/.test(t); })), await firstSpot());
  await P.click('#spotList [data-spot="0"][data-do="move"]');
  const put2 = await until(async () => { const d = await get("items/s6c2"); return d && d.rack && d; });
  ok("…Move here then puts it where the list says (Shelf 2), without an error", !!put2 && put2.rack === "S2" && put2.side === "f" && ![...sam.errors.slice(errSeen[0])].length, JSON.stringify(put2) + " " + sam.errors.slice(errSeen[0]).join(" | "));
  await toOverview(P);

  { const d = await get("items/s6c2"); await put("items/s6c2", toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("shelf space, fill, empty space and Find a spot (BA:6c)");
// ================= too deep for a rack or shelf =================
// An item's longer side goes into a rack side or shelf, or, when only its shorter one fits, it is turned (Alvaro
// 2026-12-16); either may hang over by 3 in (OVERHANG, Alvaro 2026-12-11). GK's built-in measured plan: every shelf 24 in
// deep (takes up to 27 in), every rack side given 50 in (up to 53 in). Deep Box (36 × 30 in) is offered racks only and
// refused by a scan of a shelf label; Edge Box (27 × 20 in, exactly the limit) and Turn Box (60 × 20 in, turned) are
// still offered a shelf first; Long Crate (60 × 56 in) is too deep for every rack and shelf; Over Box (36 × 30 in), on
// Shelf 2 already (written straight to the database), is listed under Needs attention. Then the aisle view's header
// buttons on a phone (they were 40.5 px).
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })), depth: 50 }])), updatedBy: "Test", updatedAt: Date.now() });
  const T = Date.now(), base = { customer: "Test Builders", po: "", type: "box", h: 12, flag: false, by: "Lee K.", note: "", addedAt: T, addedBy: "sam@example.com" };
  const D = {
    tdDeep: { job: "Deep Box", l: 36, w: 30, rack: null },
    tdEdge: { job: "Edge Box", l: 27, w: 20, rack: null },
    tdTurn: { job: "Turn Box", l: 60, w: 20, rack: null },
    tdLong: { job: "Long Crate", type: "crate", l: 60, w: 56, h: 30, rack: null },
    tdOver: { job: "Over Box", l: 36, w: 30, rack: "S2", side: "f", level: "l1", at: 0 },
    tdGrow: { job: "Grow Box", l: 30, w: 20, rack: "S3", side: "f", level: "l1", at: 0 },
  };
  let n = 9860;
  const code = {};
  for (const [id, k] of Object.entries(D)) { code[id] = codeFor(n++); await put("items/" + id, toDoc({ ...base, code: code[id], t: T + n, ...k })); }
  await toOverview(P); await toOverview(A);
  // Find a spot for one item, opened from search as a person would: its spots and its words.
  const spotsFor = async (id, job) => {
    await toOverview(P);
    await clearSearch(P);
    await openList(P);
    await P.locator("#q").pressSequentially(job);
    await P.click(`#res [data-item="${id}"]`).catch(() => {});
    await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
    const r = { spots: await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)), text: await txt(P, "#spotList") };
    await P.click("#spotClose").catch(() => {});
    await clearSearch(P);
    return r;
  };
  const deep = await spotsFor("tdDeep", "Deep Box");
  ok("too deep: Find a spot offers a 36 × 30 in box no shelf (24 in deep takes up to 27 in), only racks", deep.spots.length > 0 && deep.spots.every(t => /^Aisle /.test(t)) && !/Shelves first/.test(deep.text), JSON.stringify(deep.spots));
  const edge = await spotsFor("tdEdge", "Edge Box");
  ok("…a 27 in box (exactly 24 + 3 in) is still offered a shelf first", edge.spots[0] === "Shelf 1 · level 1 · unit 1", JSON.stringify(edge.spots));
  const turn = await spotsFor("tdTurn", "Turn Box");
  ok("…a 60 × 20 in box (too deep one way, not the other) is turned and still offered a shelf first", turn.spots[0] === "Shelf 1 · level 1 · unit 1", JSON.stringify(turn.spots));
  const long = await spotsFor("tdLong", "Long Crate");
  ok("…a 60 × 56 in crate is too deep for every rack side (50 in takes up to 53 in) and shelf, and Find a spot says so", /No rack or shelf level takes it: too tall, too heavy or too deep for every level\./.test(long.text) && !long.spots.some(t => /^(Aisle|Shelf) /.test(t)), long.text.slice(0, 300));
  ok("…an item already on a shelf it's too deep for is listed under Needs attention, saying why", !!(await until(async () => /Over Box/.test(await txt(P, "#attn")) && /Too deep for Shelf 2 \(30 in, limit 27 in\)/.test(await txt(P, "#attn")))), await txt(P, "#attn"));
  // Sam widens Grow Box (on Shelf 3) to 36 in in Edit details: saved, and he's told it no longer fits there.
  await openList(P);
  await P.locator("#q").pressSequentially("Grow Box");
  await P.click('#res [data-item="tdGrow"]').catch(() => {});
  await P.waitForSelector('#side [data-act="move"]', { timeout: 5000 }).catch(() => {});
  await editDetails(P, { timeout: 5000 }).catch(() => {});
  await P.fill('#detForm [name="w"]', "36", { timeout: 5000 }).catch(() => {}); await P.click('#detForm button[type="submit"]', { timeout: 5000 }).catch(() => {});
  ok("…a size typed in Edit details that makes an item too deep for its shelf is saved, and says to move it", !!(await until(async () => (await get("items/tdGrow"))?.w === 36)) && /Too deep for Shelf 3 \(30 in, limit 27 in\): move it\./.test(await txt(P, "#toast")), await txt(P, "#toast"));
  await P.click('#side [data-act="close"]').catch(() => {});
  await toOverview(P);
  await clearSearch(P);
  // Ana scans Deep Box, then Shelf 1's level 1 label: refused, saying why; no other spot on that shelf is offered.
  await openScan(A);
  await typeCode(A, code.tdDeep);
  await typeCode(A, "L-J1-01");
  const said = (await until(async () => { const t = await txt(A, "#sstate"); return /too deep/.test(t) && t; })) || (await txt(A, "#sstate"));
  ok("…scanning it, then a shelf label (L-J1-01), is refused: too deep for Shelf 1, and why", /Deep Box is too deep for Shelf 1/.test(said) && /Deep Box is 30 in on its shorter side, so it won't go in even turned; Shelf 1 is 24 in deep and takes up to 27 in\./.test(said) && !(await get("items/tdDeep")).rack, said);
  ok("…its card offers Find a spot, not another level of the same shelf", !(await A.locator('#sstate [data-sc="alt"]').count()) && (await A.locator('#sstate [data-sc="spot"]').count()) === 1, await txt(A, "#sstate"));
  await A.click('#sstate [data-sc="spot"]', { timeout: 3000 }).catch(() => {});
  await A.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const fs = await A.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)).catch(() => []);
  ok("…Find a spot opens for it, offering racks only, and says how deep it is (36 in front to back)", await A.isVisible("#spot") && fs.length > 0 && fs.every(t => /^Aisle /.test(t)) && /36 in front to back/.test(await txt(A, "#spotBody")), JSON.stringify(fs));
  await A.click("#spotClose").catch(() => {});
  await openScan(A);
  await A.click('#sstate [data-putdown="tdDeep"]').catch(() => {});
  await closeScan(A);
  // A phone's aisle view: its header buttons are 44 px tall, as the shelf and floor views' are.
  await toOverview(A);
  await A.evaluate(() => document.querySelector('#fill [data-face="R2w"]').click());
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  const avb = await tapSizes(A, "#av .avtop .btn:not([hidden])");
  ok("phone: the aisle view's header buttons are 44 px tall", await A.evaluate(() => !document.querySelector("#av").classList.contains("shelfv")) && tall44(avb), JSON.stringify(avb));
  await toOverview(A);

  for (const id of Object.keys(D)) { const d = await get("items/" + id); if (d) await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("too deep for a rack or shelf");
// ================= every list takes every kind of item =================
// Retro 2026-12-10 (BA:6a): the pick list crashed on an item on a shelf, and lost items were missing from search and
// export. One item of each kind (on a rack, on a shelf, on a shelf the app doesn't know, on the floor, needing a spot,
// shipped) goes through every list on both phones: search, Recently moved, Needs attention, Needs a spot, the pick list, export.
// A new kind of item gets a line here.
{
  const P = sam.page, A = ana.page;
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const layoutBefore = await get("meta/layout");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  const T = Date.now(), base = { customer: "Test Builders", po: "", type: "box", l: 20, w: 20, h: 10, flag: false, by: "Lee K.", note: "", addedAt: T, addedBy: "sam@example.com" };
  const KINDS = {
    ekRack: { job: "Every Kind Rack", rack: "R2", side: "w", level: "top", at: 0 },
    ekShelf: { job: "Every Kind Shelf", rack: "S2", side: "f", level: "l1", at: 0 },
    ekLost: { job: "Every Kind Lost", rack: "S78", side: "f", level: "l1", at: 0 },
    ekFloor: { job: "Every Kind Floor", rack: null, floor: "OTHER", floorNote: "by Dock 3", type: "pallet", l: 40, w: 48, h: 40 },
    ekSpot: { job: "Every Kind Spot", rack: null },
    ekShip: { job: "Every Kind Shipped", rack: "R2", side: "w", level: "top", at: 300, shippedAt: T, dock: 1 },
  };
  let n = 9810;
  for (const [id, k] of Object.entries(KINDS)) await put("items/" + id, toDoc({ ...base, code: codeFor(n++), t: T + n, ...k }));
  const ids = Object.keys(KINDS), live = ids.filter(id => id !== "ekShip"), job = id => KINDS[id].job;
  await put("meta/picklist", { ids, picked: [] });
  for (const [who, p] of [["Sam", P], ["Ana", A]]) {
    if (await p.isVisible("#res")) await clearSearch(p);
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); }
    await openList(p);
    await p.fill("#q", "");
    await p.locator("#q").pressSequentially("Every Kind");
    const res = await until(async () => { const t = await txt(p, "#res"); return live.every(id => t.includes(job(id))) && t; });
    ok(`${who}: search lists an item of every kind`, !!res, await txt(p, "#res"));
    await clearSearch(p);
    ok(`${who}: Recently moved lists the rack, shelf and floor items`, !!(await until(async () => (t => ["ekRack", "ekShelf", "ekFloor"].every(id => t.includes(job(id))))(await txt(p, "#recent")))), await txt(p, "#recent"));
    ok(`${who}: Needs attention lists the lost item`, !!(await until(async () => (await txt(p, "#attn")).includes(job("ekLost")))), await txt(p, "#attn"));
    ok(`${who}: Needs a spot lists the item needing a spot`, !!(await until(async () => (await txt(p, "#nsList")).includes(job("ekSpot")))), await txt(p, "#nsList"));
    await p.click("#pickOv");
    const pk = await until(async () => { const t = await txt(p, "#pickBody"); return live.every(id => t.includes(job(id))) && t; });
    ok(`${who}: the pick list shows an item of every kind`, !!pk, await txt(p, "#pickBody"));
    await p.click('#pick [data-close="pick"]');
  }
  const xi = (await exportXlsx(P)).sheet("Items"), rows = xi.map(r => r.join(" "));
  ok("export lists an item of every kind still in the warehouse", live.every(id => rows.some(r => r.includes(job(id)))), rows.filter(r => /Every Kind/.test(r)).join(" | "));
  await put("meta/picklist", { ids: [], picked: [] });
  for (const id of live) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
}
await sectionClean("every list takes every kind of item");
// ================= Still here? (FP:1) =================
// A load On the floor – other not seen for 2 days is listed under Needs attention; its pop-up offers Still here, Move it
// and Not found. Last seen is also set by putting it there, Change note and a count that finds it.
{
  const P = sam.page, A = ana.page;
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const DAYS = n => Date.now() - n * 864e5;
  const base = { customer: "Test Builders", po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "OTHER", flag: false, by: "Lee K.", note: "", addedAt: Date.now(), addedBy: "sam@example.com" };
  const T3 = DAYS(3), T1h = Date.now() - 3600000;
  await putMany([
    // From before FP:1 (no last seen): put there 3 days ago.
    ["items/sh1", toDoc({ ...base, code: codeFor(9870), job: "Still Old", floorNote: "by Dock 2", t: T3 })],
    // Put there an hour ago: not due.
    ["items/sh2", toDoc({ ...base, code: codeFor(9871), job: "Still Fresh", floorNote: "by Dock 2", t: T1h, seenAt: T1h })],
    // Put there 4 days ago, last seen 3 days ago.
    ["items/sh3", toDoc({ ...base, code: codeFor(9872), job: "Still Gone", floorNote: "by Dock 5", t: DAYS(4), seenAt: DAYS(3) })],
    ["items/sh4", toDoc({ ...base, code: codeFor(9873), job: "Still Counted", floorNote: "behind Rack 5", t: T3, seenAt: T3 })],
    ["items/sh5", toDoc({ ...base, code: codeFor(9874), job: "Still Noted", floorNote: "by Dock 3", t: T3, seenAt: T3 })],
    ["items/sh6", toDoc({ ...base, code: codeFor(9875), job: "Still Put", floor: null, floorNote: undefined, status: "needsSpot", t: T3 })],
  ]);
  for (const p of [P, A]) {
    if (await p.isVisible("#res")) await clearSearch(p);
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back").catch(() => {}); await p.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {}); }
  }
  const attn = p => txt(p, "#attn");
  ok("Still here?: a load on the floor – other put down 3 days ago is under Needs attention, on both phones", !!(await until(async () => [await attn(P), await attn(A)].every(t => /Still Old\s*·[^]*?Still here\? Put down 3 days ago · by Dock 2/.test(t)))), await attn(A));
  ok("…one confirmed since says Last seen", /Still here\? Last seen 3 days ago · by Dock 5/.test(await attn(P)), await attn(P));
  ok("…one put there an hour ago isn't listed", !/Still Fresh/.test(await attn(P)), await attn(P));
  // Ana (phone) taps it under Needs attention: the pop-up asks Still here?
  await A.click('#attn [data-item="sh1"]').catch(() => {});
  await A.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  const q = await txt(A, "#floorBody .stillq");
  ok("…its pop-up asks Still here? with Still here, Move it and Not found", /Still here\?/.test(q) && /Put down 3 days ago · by Dock 2/.test(q) && (await A.locator('#floorBody .stillq [data-fl]').count()) === 3, q);
  ok("…its buttons are 44 px on a phone", tall44(await tapSizes(A, "#floorBody .stillq button")), JSON.stringify(await tapSizes(A, "#floorBody .stillq button")));
  await A.click('#floorBody [data-fl="seen"]').catch(() => {});
  const seen = await until(async () => { const d = await get("items/sh1"); return d && typeof d.seenAt === "number" && Date.now() - d.seenAt < 120000 && d; });
  ok("…Still here: last seen becomes now, written in its history; who moved it last and when stay", !!seen && seen.hist?.at(-1)?.how === "seen" && seen.hist.at(-1).what === "by Dock 2" && seen.hist.at(-1).by === "Ana T." && seen.by === "Lee K." && seen.t === T3, JSON.stringify(seen && { seenAt: seen.seenAt, by: seen.by, t: seen.t, h: seen.hist?.at(-1) }));
  ok("…the pop-up says so and stops asking", /Still here, by Dock 2/.test(await txt(A, "#floorBody")) && !(await A.isVisible("#floorBody .stillq")), await txt(A, "#floorBody"));
  ok("…and the other phone no longer lists it under Needs attention", !!(await until(async () => !/Still Old/.test(await attn(P)))), await attn(P));
  await A.click('#floorBody [data-fl="undo"]').catch(() => {});
  ok("…Undo puts the old last seen back, and it's listed again", !!(await until(async () => { const d = await get("items/sh1"); return d?.seenAt === T3 && d.hist?.at(-1)?.how !== "seen"; })) && !!(await until(async () => /Still Old/.test(await attn(P)))), JSON.stringify(await get("items/sh1")));
  // Sam (desktop): Move it puts the question away and goes to the usual move choices.
  await P.click('#attn [data-item="sh1"]').catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden]) .stillq", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="moveit"]').catch(() => {});
  ok("…Move it: the question goes and the cursor is on Pick up to scan, with the usual move choices", !(await P.isVisible("#floorBody .stillq")) && (await P.evaluate(() => document.activeElement?.dataset?.fl)) === "pickup" && (await P.isVisible('#floorBody [data-fl="choose"]')) && (await P.isVisible('#floorBody [data-fl="renote"]')), await txt(P, "#floorBody"));
  // Put in floor storage from there: it has left the floor – other, so its last seen is null and it isn't due.
  await P.click('#floorBody [data-fl="choose"]').catch(() => {});
  await P.click('#floorBody [data-flput="A"]').catch(() => {});
  if (await P.isVisible("#floorBody [data-anyway]")) await P.click("#floorBody [data-anyway]");
  ok("…moved to Floor A, its last seen becomes null (never deleted) and it isn't listed", !!(await until(async () => { const d = await get("items/sh1"); return d?.floor === "A" && "seenAt" in d && d.seenAt === null; })) && !!(await until(async () => !/Still Old/.test(await attn(A)))), JSON.stringify(await get("items/sh1")));
  await P.click("#floorClose").catch(() => {});
  // Not found: flagged with where and when, as a count does.
  await P.click('#attn [data-item="sh3"]').catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden]) .stillq", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="notfound"]').catch(() => {});
  const day = await P.evaluate(() => new Date().toLocaleDateString([], { month: "short", day: "numeric" }));
  ok("…Not found flags it: \"Not found by Dock 5 on (today)\"", !!(await until(async () => { const d = await get("items/sh3"); return d?.flag === true && d.note === `Not found by Dock 5 on ${day}`; })), JSON.stringify(await get("items/sh3")));
  ok("…and the pop-up no longer offers Not found", (await P.isVisible("#floorBody .stillq")) && !(await P.isVisible('#floorBody [data-fl="notfound"]')) && /Clear attention flag/.test(await txt(P, "#floorBody")), await txt(P, "#floorBody"));
  await P.click("#floorClose").catch(() => {});
  // Checked flagged first, so this can't pass when Not found was never pressed (seen in test:prove).
  const flaggedFirst = (await get("items/sh3"))?.flag === true;
  await P.click("#toast [data-undo]", { timeout: 3000 }).catch(() => {});
  ok("…Undo of Not found puts the flag and note back as they were", flaggedFirst && !!(await until(async () => { const d = await get("items/sh3"); return d?.flag === false && d.note === ""; })), JSON.stringify(await get("items/sh3")));
  // Change note: someone is looking at it, so last seen is now.
  await P.click('#attn [data-item="sh5"]').catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden]) .stillq", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="moveit"]').catch(() => {});
  await P.click('#floorBody [data-fl="renote"]').catch(() => {});
  await P.locator('#floorBody [name="floorNote"]').fill("").catch(() => {});
  await P.locator('#floorBody [name="floorNote"]').pressSequentially("by Dock 4").catch(() => {});
  await P.press('#floorBody [name="floorNote"]', "Enter").catch(() => {});
  ok("…Change note sets last seen to now, and it isn't listed", !!(await until(async () => { const d = await get("items/sh5"); return d?.floorNote === "by Dock 4" && Date.now() - d.seenAt < 120000; })) && !!(await until(async () => !/Still Noted/.test(await attn(A)))), JSON.stringify(await get("items/sh5")));
  await P.click("#floorClose").catch(() => {});
  // Put there by scanning: last seen is when it was put there.
  await openScan(A);
  await typeCode(A, codeFor(9875));
  await typeCode(A, "F-OTHER");
  await A.click('#sstate [data-notepick="by Dock 4"]').catch(() => {});
  ok("…putting a load on the floor – other sets its last seen to when it was put there", !!(await until(async () => { const d = await get("items/sh6"); return d?.floor === "OTHER" && d.seenAt === d.t && Date.now() - d.t < 120000; })), JSON.stringify(await get("items/sh6")));
  await closeScan(A);
  // A count of On the floor – other that finds a load: last seen is now; one not checked stays due.
  await A.click("#countOv").catch(() => {});
  await until(async () => { await A.selectOption("#ctForm [name=f]", "F-OTHER"); await A.waitForTimeout(400); return (await A.inputValue("#ctForm [name=f]")) === "F-OTHER"; });
  await A.click('#ctForm button[type="submit"]').catch(() => {});
  await A.click('#countBody [data-ct="here"][data-id="sh4"]').catch(() => {});
  await A.click('#countBody [data-ct="finish"]').catch(() => {});
  await A.click('#countBody [data-ct="save"]').catch(() => {});
  ok("…a count of On the floor – other that finds it sets last seen to now; the other phone stops listing it", !!(await until(async () => { const d = await get("items/sh4"); return Date.now() - d?.seenAt < 120000; })) && !!(await until(async () => !/Still Counted/.test(await attn(P)))), JSON.stringify(await get("items/sh4")));
  ok("…one the count didn't check stays listed", /Still Gone/.test(await attn(P)), await attn(P));
  await A.click('#count [data-close="count"]').catch(() => {});
  // Tidy up: the loads leave (shipped).
  for (const id of ["sh1", "sh2", "sh3", "sh4", "sh5", "sh6"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
}
await sectionClean("Still here? (FP:1)");
// ================= Stored too long =================
// An item in the warehouse longer than the company's limit (90 days to start) is listed under Needs attention; an
// admin changes the limit in Settings › Stored too long and every phone follows.
{
  const P = sam.page, A = ana.page;
  const attn = p => p.textContent("#attn", { timeout: 1500 }).catch(() => "");
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const D = n => Date.now() - n * 864e5;
  await put("items/tl1", toDoc({ code: codeFor(9876), customer: "Test Builders", job: "Long Stay", po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: D(120), addedAt: D(120), addedBy: "sam@example.com" }));
  ok("Stored too long: an item in for 120 days is under Needs attention on both phones, saying how long and the limit", !!(await until(async () => [await attn(P), await attn(A)].every(t => /Long Stay[^]*?Stored too long: 120 days in the warehouse \(limit 90\)/.test(t)))), await attn(A));
  // Show all (QA 2): with more than 8 the card lists the first 8; the tile and Show all list every one the tile counts,
  // loads on the floor included (the Needs attention search filter only reaches items on racks).
  const more = [2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => "tl" + n);
  for (const [k, id] of more.entries()) await put("items/" + id, toDoc({ code: codeFor(9910 + k), customer: "Test Builders", job: "Long Stay " + (k + 2), po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: D(120), addedAt: D(120), addedBy: "sam@example.com" }));
  const listed = () => A.evaluate(() => [document.querySelectorAll("#attn [data-item]").length, +document.querySelector("#attnTile b").textContent]);
  ok("Show all: with more than 8 needing attention, the card lists 8 and says Show all with the tile's count", !!(await until(async () => { const [n, t] = await listed(); return n === 8 && t > 8 && (await txt(A, "#attnMore")) === `Show all ${t}`; })), JSON.stringify(await listed()));
  await A.click("#attnTile");
  ok("…tapping the tile lists every one it counts, floor loads too, and Show fewer goes back to 8", !!(await until(async () => { const [n, t] = await listed(); return n === t && n >= 10 && /Long Stay 10/.test(await attn(A)); })) && (await A.click("#attnMore").then(() => until(async () => (await listed())[0] === 8))), JSON.stringify(await listed()));
  { const ts = await tapSizes(A, "#attnTile, #attnMore"); ok("…the tile and Show all are at least 44 px tall", ts.length === 2 && tall44(ts), JSON.stringify(ts)); }
  for (const id of more) await put("items/" + id, toDoc({ ...(await get("items/" + id)), shippedAt: Date.now(), dock: 1 }));
  await toSettings(P);
  ok("…an admin sees Stored too long in Settings holding 90, its box and button at least 44 px tall", (await P.isVisible("#longCard")) && (await P.inputValue("#longDays").catch(() => "")) === "90" && tall44(await tapSizes(P, "#longDays, #longSave")), JSON.stringify(await tapSizes(P, "#longDays, #longSave")));
  await P.fill("#longDays", "150");
  await P.click("#longSave");
  ok("…a limit of 150 saved there takes it off Needs attention on the other phone", !!(await until(async () => (await get("meta/company"))?.tooLongDays === 150)) && !!(await until(async () => !/Long Stay/.test(await attn(A)))), await attn(A));
  await P.fill("#longDays", "90");
  await P.click("#longSave");
  await until(async () => (await get("meta/company"))?.tooLongDays === 90);
  await toMap(P);
  const d = await get("items/tl1");
  await put("items/tl1", toDoc({ ...d, shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("Stored too long");
// ================= Pin (FP:2) =================
// A load On the floor – other may have a pin on the floor plan: placed by one click (computer) or two taps (phone),
// refused on racks, zones, tenant areas, floor storage (offered instead) and outside the walls; drawn on both phones;
// moved, removed, shown by search, counted, exported; it follows the plan when the walls' real size changes.
{
  const P = sam.page, A = ana.page;
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const old = await get("meta/layout");
  // GK's measured built-in plan, so pins are drawn at their real size and the points below are known.
  const PLAN = normalize(DEFAULT_LAYOUT).items, by = id => PLAN.find(i => i.id === id), mid = o => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
  await put("meta/layout", { v: 3, items: PLAN, rev: (old?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  const R2 = by("R2"), R3 = by("R3"), D1 = by("D1");
  const WALK = { x: (R2.x + R2.w + R3.x) / 2, y: R3.y + 40 }, DOCK = { x: D1.x + D1.w / 2, y: D1.y - 15 };
  const base = { customer: "Test Builders", po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "OTHER", flag: false, by: "Lee K.", note: "", addedAt: Date.now(), addedBy: "sam@example.com", t: Date.now(), seenAt: Date.now() };
  await putMany([
    // Last seen 3 days ago: placing its pin makes it now.
    ["items/pn1", toDoc({ ...base, code: codeFor(9880), job: "Pin First", floorNote: "by Rack 3", t: Date.now() - 3 * 864e5, seenAt: Date.now() - 3 * 864e5 })],
    ["items/pn2", toDoc({ ...base, code: codeFor(9881), job: "Pin Shown", floorNote: "by Dock 1", pin: DOCK })],
    ["items/pn3", toDoc({ ...base, code: codeFor(9882), job: "Pin Stuck", floorNote: "by Rack 3", pin: mid(R3) })],
    ["items/pn4", toDoc({ ...base, code: codeFor(9883), job: "Pin Phone", floor: null, floorNote: undefined, seenAt: undefined, status: "needsSpot" })],
  ]);
  for (const p of [P, A]) {
    if (await p.isVisible("#res")) await clearSearch(p);
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back").catch(() => {}); await p.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {}); }
  }
  await until(async () => (await P.locator('#planwrap [data-pin="pn2"]').count()) && (await A.locator('#planwrap [data-pin="pn2"]').count()));
  // A plan point on screen (scrolled into view first), and a click or a finger's tap there.
  const scr = async (p, pt) => { await p.evaluate(() => document.querySelector("#planwrap").scrollIntoView({ block: "center" })); return p.evaluate(({ x, y }) => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; }, pt); };
  const tapAt = async (p, pt, touch = false) => { const [x, y] = await scr(p, pt); if (touch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(150); };
  const near = (a, b, e = 0.6) => !!a && !!b && Math.abs(a.x - b.x) < e && Math.abs(a.y - b.y) < e;
  const vbW = p => p.evaluate(() => +document.querySelector("#planwrap svg").getAttribute("viewBox").split(" ")[2]);
  const fullW = await vbW(P);

  // Sam (computer) opens Pin First from search: its pop-up offers Add pin.
  await search(P, "Pin First");
  await P.click('#res [data-item="pn1"]').catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  ok("Pin (FP:2): a load On the floor – other's pop-up offers Add pin", await P.isVisible('#floorBody [data-fl="pin"]') && /Add pin/.test(await txt(P, '#floorBody [data-fl="pin"]')), await txt(P, "#floorBody"));
  await P.click('#floorBody [data-fl="pin"]').catch(() => {});
  await P.waitForSelector("#pinbar:not([hidden])", { timeout: 5000 }).catch(() => {});
  await tapAt(P, mid(R3));
  ok("…a spot on Rack 3 is refused, saying why, and nothing is saved", /That's on Rack 3/.test(await txt(P, "#pinbar")) && (await get("items/pn1"))?.pin == null, await txt(P, "#pinbar"));
  await tapAt(P, mid(by("F1")));
  ok("…in Floor A it offers to put it in Floor A instead", await P.isVisible('#pinbar [data-pinact="floor"]') && /That's Floor A\. Put it in Floor A instead\?/.test(await txt(P, "#pinbar")), await txt(P, "#pinbar"));
  await tapAt(P, WALK);
  const placed = await until(async () => { const d = await get("items/pn1"); return near(d?.pin, WALK, 3) && d; });
  ok("…a click on open floor places it there: pin saved, Pin placed in its history, last seen now", !!placed && placed.hist?.at(-1)?.how === "pin" && placed.hist.at(-1).what === "placed" && Date.now() - placed.seenAt < 120000 && placed.floorNote === "by Rack 3", JSON.stringify(placed && { pin: placed.pin, h: placed.hist?.at(-1) }));
  ok("…the other phone draws it on the plan", !!(await until(async () => (await A.locator('#planwrap [data-pin="pn1"]').count()) === 1)));
  // Drag to adjust, on a computer: no new history line.
  const histN = placed?.hist?.length;
  // In the middle of the window: the top bar stays over the top of the page.
  await P.evaluate(() => document.querySelector('#planwrap [data-pin="pn1"] .p-pin')?.scrollIntoView({ block: "center" }));
  const mk = await until(() => P.locator('#planwrap [data-pin="pn1"] .p-pin').boundingBox());
  if (mk) { await P.mouse.move(mk.x + mk.width / 2, mk.y + mk.height / 2); await P.mouse.down(); await P.mouse.move(mk.x + mk.width / 2, mk.y + mk.height / 2 + 15, { steps: 5 }); await P.mouse.move(mk.x + mk.width / 2, mk.y + mk.height / 2 + 30, { steps: 5 }); await P.mouse.up(); }
  const dragged = await until(async () => { const d = await get("items/pn1"); return d?.pin && d.pin.y > placed.pin.y + 3 && d; });
  ok("…dragging the pin on a computer adjusts it, with no new history line", !!dragged && dragged.hist.length === histN, JSON.stringify({ was: placed?.pin, now: (await get("items/pn1"))?.pin, bar: await txt(P, "#pinbar") }));
  ok("…and the other phone sees it moved", !!(await until(async () => { const c = await A.evaluate(() => +document.querySelector('#planwrap [data-pin="pn1"] .p-pin')?.getAttribute("cy")); return dragged && Math.abs(c - dragged.pin.y) < 0.01; })));
  await P.click('#pinbar [data-pinact="done"]').catch(() => {});
  ok("…Done ends placing", await P.isHidden("#pinbar"));
  // An item moved while walked into an aisle redraws the hidden map: its pins kept their size (Alvaro, 2026-12-16: a
  // pin came back thousands of times too big, the whole map orange and nothing on it clickable).
  // Every pin size the map is drawn with on the way, even one drawn over again a moment later.
  const pinR = () => P.evaluate(() => window.__pinR);
  await P.evaluate(() => {
    const r = () => +document.querySelector('#planwrap [data-pin="pn1"] .p-pinhit')?.getAttribute("r") || 0;
    window.__pinR = [r()];
    new MutationObserver(() => window.__pinR.push(r())).observe(document.querySelector("#planwrap"), { childList: true });
  });
  await P.click('#fill [data-face="R2w"]').catch(() => {});
  // Walked in all the way: the map hidden (a change during the zoom in is drawn on the map still showing).
  await P.waitForSelector("#ov[hidden]", { state: "attached", timeout: 5000 }).catch(() => {});
  await put("items/pn1", { ...(await get("items/pn1")), floorNote: "by Rack 3 " });
  // This phone has the change while still in the aisle: going back draws the map before it is shown.
  const arrived = await until(() => P.evaluate(() => window.__app.peek("pn1")?.floorNote === "by Rack 3 "));
  const walked = (await P.isVisible("#av")) && (await P.isHidden("#ov"));
  await P.click("#back").catch(() => {}); await P.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForTimeout(400);
  const rs = await pinR();
  ok("…a pin drawn while walked into an aisle keeps its size", walked && arrived && rs.length > 1 && rs[0] > 0 && rs.every(r => Math.abs(r - rs[0]) < 0.5), JSON.stringify({ walked, arrived, rs }));
  await put("items/pn1", { ...(await get("items/pn1")), floorNote: "by Rack 3" });
  // Ana (phone): the pin is a 44 px target; tapping it opens its pop-up.
  ok("…on a phone the pin can be tapped: 44 px", big44(await tapSizes(A, '#planwrap [data-pin="pn1"] .p-pinhit')), JSON.stringify(await tapSizes(A, '#planwrap [data-pin="pn1"] .p-pinhit')));
  await A.setViewportSize({ width: 844, height: 390 });
  await A.waitForTimeout(400);
  ok("…and held sideways", big44(await tapSizes(A, '#planwrap [data-pin="pn1"] .p-pinhit')), JSON.stringify(await tapSizes(A, '#planwrap [data-pin="pn1"] .p-pinhit')));
  await A.setViewportSize({ width: 390, height: 664 });
  await A.waitForTimeout(400);
  await tapAt(A, dragged?.pin || WALK, true);
  await A.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  ok("…tapping it on the plan opens its pop-up with Show on the map, Move pin and Remove pin", ["pinshow", "pin", "unpin"].every(Boolean) && (await A.isVisible('#floorBody [data-fl="pinshow"]')) && /Move pin/.test(await txt(A, "#floorBody")) && (await A.isVisible('#floorBody [data-fl="unpin"]')), await txt(A, "#floorBody"));
  await A.click("#floorClose").catch(() => {});
  // Esc while moving keeps the old pin (Sam).
  await P.click('#planwrap [data-pin="pn1"] .p-pinhit', { force: true }).catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="pin"]').catch(() => {});
  await P.waitForSelector("#pinbar:not([hidden])", { timeout: 5000 }).catch(() => {});
  const wasOn = await P.isVisible("#pinbar");
  await P.keyboard.press("Escape");
  await P.waitForTimeout(400);
  ok("…Esc while moving keeps the old pin", wasOn && (await P.isHidden("#pinbar")) && near((await get("items/pn1"))?.pin, dragged?.pin, 0.01));
  // Esc after a new spot was clicked: the old pin comes back.
  await P.click('#planwrap [data-pin="pn1"] .p-pinhit', { force: true }).catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="pin"]').catch(() => {});
  await P.waitForSelector("#pinbar:not([hidden])", { timeout: 5000 }).catch(() => {});
  const ELSE = { x: WALK.x, y: WALK.y + 60 };
  await tapAt(P, ELSE);
  const movedFirst = !!(await until(async () => near((await get("items/pn1"))?.pin, ELSE, 3)));
  await P.keyboard.press("Escape");
  ok("…Esc after a new spot was clicked puts the old pin back", movedFirst && !!(await until(async () => near((await get("items/pn1"))?.pin, dragged?.pin, 0.01))) && (await P.isHidden("#pinbar")), JSON.stringify((await get("items/pn1"))?.pin));
  // Remove pin, then Undo.
  await P.click('#planwrap [data-pin="pn1"] .p-pinhit', { force: true }).catch(() => {});
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.click('#floorBody [data-fl="unpin"]').catch(() => {});
  const removed = await until(async () => { const d = await get("items/pn1"); return d && "pin" in d && d.pin === null && d; });
  ok("…Remove pin clears it (null, the note stays), Pin removed in its history", !!removed && removed.floorNote === "by Rack 3" && removed.hist.at(-1).what === "removed", JSON.stringify(removed?.hist?.at(-1)));
  const goneFirst = !!removed;
  await P.click('#floorBody [data-fl="undo"]').catch(() => {});
  // Its history back to just before Remove pin: an Undo of something older can't pass for it.
  ok("…Undo puts the pin back", goneFirst && !!(await until(async () => { const d = await get("items/pn1"); return near(d?.pin, dragged?.pin, 0.01) && d.hist.length === removed.hist.length - 1; })));
  await P.click("#floorClose").catch(() => {});
  // Ana (phone) scans Pin Phone to F-OTHER, types where, and presses Put it here and add pin: two taps place it.
  await openScan(A);
  await typeCode(A, codeFor(9883));
  await typeCode(A, "F-OTHER");
  await A.locator('#sstate [name="floorNote"]').pressSequentially("by Dock 1").catch(() => {});
  ok("…the note box keeps refusing a label's code (a scanner gun's Enter is unchanged)", await refusesLabel(A, "#sstate", codeFor(9883)));
  await A.locator('#sstate [name="floorNote"]').fill("").catch(() => {});
  await A.locator('#sstate [name="floorNote"]').pressSequentially("by Dock 1").catch(() => {});
  await A.click("#sstate [data-notepin]").catch(() => {});
  ok("…on a phone, Put it here and add pin saves the note first", !!(await until(async () => { const d = await get("items/pn4"); return d?.floor === "OTHER" && d.floorNote === "by Dock 1"; })) && !!(await until(() => A.isVisible("#pinbar"))), await txt(A, "#pinbar"));
  ok("…the pin bar's buttons are 44 px on a phone", tall44(await tapSizes(A, "#pinbar button")), JSON.stringify(await tapSizes(A, "#pinbar button")));
  const w0 = await vbW(A);
  await tapAt(A, DOCK, true);
  ok("…the first tap zooms the plan in", (await vbW(A)) < w0 * 0.5 && /tap the spot/i.test(await txt(A, "#pinbar")), `${w0} → ${await vbW(A)}`);
  await tapAt(A, { x: DOCK.x + 5, y: DOCK.y }, true);
  ok("…the second tap places it", !!(await until(async () => near((await get("items/pn4"))?.pin, { x: DOCK.x + 5, y: DOCK.y }, 1.5))), JSON.stringify((await get("items/pn4"))?.pin));
  ok("…and the other phone draws it", !!(await until(async () => (await P.locator('#planwrap [data-pin="pn4"]').count()) === 1)));
  await A.click('#pinbar [data-pinact="done"]').catch(() => {});
  // Needs attention: a pin on a rack.
  ok("…a pin a plan edit left on a rack is listed under Needs attention", !!(await until(async () => /Pin Stuck[^]*?Its pin is on Rack 3: move the pin/.test(await txt(P, "#attn")))), await txt(P, "#attn"));
  // Search zooms to a pinned load and rings it; Whole plan goes back.
  await search(P, "Pin Shown");
  await P.click('#res [data-item="pn2"]').catch(() => {});
  ok("…search zooms the plan to a pinned load and rings it", !!(await until(async () => (await vbW(P)) < fullW * 0.5 && (await P.locator('#planwrap .pin.on[data-pin="pn2"]').count()) === 1)) && (await P.isHidden("#floorDlg")), `${fullW} → ${await vbW(P)}`);
  await P.click('#pinbar [data-pinact="whole"]').catch(() => {});
  ok("…Whole plan shows the whole plan again", !!(await until(async () => (await vbW(P)) === fullW)));
  // A count of On the floor – other shows its pinned loads on a plan.
  await P.click("#countOv").catch(() => {});
  await until(async () => { await P.selectOption("#ctForm [name=f]", "F-OTHER"); await P.waitForTimeout(300); return (await P.inputValue("#ctForm [name=f]")) === "F-OTHER"; });
  await P.click('#ctForm button[type="submit"]').catch(() => {});
  ok("…a count of On the floor – other shows its pinned loads on a plan", !!(await until(async () => (await P.locator("#countBody .ctpins .p-pin").count()) === 4)), String(await P.locator("#countBody .ctpins .p-pin").count()));
  await P.click('#countBody [data-ct="cancel"]').catch(() => {});
  await P.click('#count [data-close="count"]').catch(() => {});
  // Export: On the map.
  const X = await exportXlsx(P).catch(() => null), rows = X ? X.sheet("Items") : [], col = rows[0]?.indexOf("On the map") ?? -1, row = j => rows.find(r => r.includes(j)) || [];
  ok("…the export says On the map: Yes for a pinned load, blank for one without", col > 0 && row("Pin Shown")[col] === "Yes" && !row(first.job)[col], JSON.stringify(rows[0]));
  // Moving it into floor storage clears the pin.
  await P.evaluate(() => window.scrollTo(0, 0));
  await search(P, "Pin Stuck");
  await P.click('#res [data-item="pn3"]').catch(() => {});
  await P.waitForTimeout(300);
  await P.click('#pinbar [data-pinact="open"]').catch(() => {});
  await P.click('#floorBody [data-fl="pin"]').catch(() => {});
  await P.waitForSelector("#pinbar:not([hidden])", { timeout: 5000 }).catch(() => {});
  await tapAt(P, mid(by("F1")));
  await P.click('#pinbar [data-pinact="floor"]').catch(() => {});
  if (/anyway/.test(await txt(P, '#pinbar [data-pinact="floor"]'))) await P.click('#pinbar [data-pinact="floor"]').catch(() => {});
  ok("…Put it in Floor A from the pin puts it there, its note and pin dropped (null, never deleted)", !!(await until(async () => { const d = await get("items/pn3"); return d?.floor === "A" && "pin" in d && d.pin === null && d.floorNote === null; })) && (await P.isHidden("#pinbar")), JSON.stringify(await get("items/pn3")));
  // The walls' real width changed (the plan stretches): each pin moves with the shape it was nearest to.
  const pin1 = (await get("items/pn1"))?.pin;
  await P.click("#editPlan").catch(() => {});
  const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 170 + m.e, m.d * 52 + m.f]; });
  await P.mouse.click(at[0], at[1]);
  await P.waitForSelector("#edWidFt", { timeout: 5000 }).catch(() => {});
  await P.fill("#edWidFt", "");
  await P.locator("#edWidFt").pressSequentially("210").catch(() => {});
  await P.click('#edbar [data-ed-act="save"]').catch(() => {});
  const R3n = await until(async () => { const L = await get("meta/layout"); const r = L?.items?.find(i => i.id === "R3"); return r && r.y !== R3.y && r; });
  const fol = await until(async () => { const d = await get("items/pn1"); return d?.pin && pin1 && d.pin.y !== pin1.y && d; });
  ok("…a change to the walls' real size moves each pin with the shape it was nearest to, saying so in its history", !!R3n && !!fol && Math.abs((fol.pin.y - R3n.y) - (pin1.y - R3.y) * (R3n.h / R3.h)) < 0.6 && fol.hist.at(-1).what === "followed", JSON.stringify({ was: pin1, now: fol?.pin, R3n: R3n && [R3n.y, R3n.h] }));
  // Tidy up: the loads leave (shipped), and the plan goes back.
  for (const id of ["pn1", "pn2", "pn3", "pn4"]) { const d = await get("items/" + id); if (d) await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  const now = await get("meta/layout");
  await put("meta/layout", old ? { ...old, rev: (now?.rev || 0) + 1, updatedAt: Date.now() } : { v: 3, items: PLAN, rev: (now?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
}
await sectionClean("Pin (FP:2)");
// ================= import items from a CSV file (SU:1) =================
{
  const P = sam.page, A = ana.page;
  const T0 = Date.now();
  await put("items/impDup", toDoc({ customer: "Test Builders", job: "Import Duplicate", po: "PO-7", type: "box", l: 20, w: 20, h: 10, rack: null, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9850), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("impDup")));
  const csv = rows => ({ name: "items.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n") + "\r\n") });
  const FILE = csv([
    "Customer,Job,PO,Item #,Type,Length (in),Width (in),Height (in),Weight (lbs),Notes,Label",
    // Alpha is read leniently but needs no word (II): letters in its item #, its length in feet and inches.
    'Test Builders,Import Alpha,PO-1,AB-1,Pallet,"3\' 4""",48,50,"1,200",Top heavy,X',
    "Test Builders,Import Gamma,PO-2,,Box,,20,20,,,",
    "Test Builders,Import Beta,,,Drum,36,44,30,,,",
    "Test Builders,Import Duplicate,PO-7,,Box,20,20,10,,,",
  ]);
  const box = () => P.textContent("#importBox");
  // Standard 14: a step that can't be done (a button missing because the app is broken) fails its checks, never stops the run.
  const goText = () => P.textContent("#importBox [data-imp=go]", { timeout: 1500 }).catch(() => "");
  const step = f => f().catch(e => console.log("    import step: " + String(e.message).split("\n")[0]));
  await step(() => toSettings(A, "data")); // on Your data, so "doesn't see" means the card is hidden, not Settings
  ok("import: someone who isn't an admin doesn't see Import items", (await A.isVisible("#exportCard")) && (await A.isHidden("#importCard")));
  await step(() => toSettings(P));
  ok("import: an admin sees Import items on Settings, without the demo's sample file", (await P.isVisible("#importChoose")) && !(await P.$("#importSample")));
  // Download everything (admins): the .zip holds warehouse.xlsx and data.json, and data.json holds every document.
  ok("download everything: someone who isn't an admin doesn't see it", (await A.isVisible("#exportCard")) && (await A.isHidden("#backupCard")));
  // Shipped 20 days ago: the phone keeps only 8 days of shipped items, the database 60, and the file must have it.
  // The shipping record (5B): shipped 400 days ago, its item long deleted, and still in the file.
  await put("shipments/dlrec400", { at: Date.now() - 400 * 864e5, dock: 3, by: "Lee K.", email: "lee@example.com", customer: "Test Builders", view: "c-test", items: [{ id: "gone400", code: codeFor(902), job: "Year Old Shipment", type: "crate", l: 20, w: 20, h: 20, from: "Floor A" }], saved: new Date(Date.now() - 400 * 864e5) });
  await put("items/dlship20", { code: codeFor(901), customer: "Test Builders", job: "Old Shipment", po: "PO-20", type: "box", l: 10, w: 10, h: 10, rack: null, flag: false, by: "Lee K.", t: Date.now() - 20 * 864e5, status: "shipped", shippedAt: Date.now() - 20 * 864e5, dock: 2, hist: [{ how: "ship", from: "Aisle B, Top level, section 3", to: "", by: "Lee K.", t: Date.now() - 20 * 864e5 }] });
  {
    const got = await Promise.all([P.waitForEvent("download", { timeout: 15000 }), P.click("#backupBtn")]).catch(e => (console.log("    backup: " + String(e.message).split("\n")[0]), []));
    const files = got[0] ? unzip(readFileSync(await got[0].path()), true) : {},
      j = files["data.json"] ? JSON.parse(files["data.json"].toString("utf8")) : { collections: {} },
      book = files["warehouse.xlsx"] ? readXlsx(files["warehouse.xlsx"]) : { sheets: [] },
      dbItems = await list("items"),
      dbPeople = await list("allowed"),
      C = j.collections,
      sheet = n => values(book.sheets.find(x => x.name === n) || { rows: [] });
    ok("download everything: an admin's press downloads warehouse-backup-<date>.zip with warehouse.xlsx and data.json", !!got[0] && /^warehouse-backup-\d{4}-\d\d-\d\d\.zip$/.test(got[0].suggestedFilename()) && Object.keys(files).join() === "warehouse.xlsx,data.json", got[0] && got[0].suggestedFilename());
    ok("download everything: data.json has every item and person in the database, and the floor plan", Object.keys(C.items || {}).length === dbItems.length && dbItems.length > 0 && Object.keys(C.allowed || {}).length === dbPeople.length && !!(C.meta && C.meta.layout) && j.project === "demo-warehouse", JSON.stringify(j.counts));
    ok("download everything: data.json keeps an item field for field, history too", dbItems.every(it => JSON.stringify((C.items[it.id] || {}).hist || null) === JSON.stringify(it.hist || null) && (C.items[it.id] || {}).job === it.job));
    const ship = dbItems.filter(it => it.shippedAt).length;
    ok("download everything: the Excel file has Items, Shipped, Shipping record, History, People and Space, with every item and person", book.sheets.map(x => x.name).join() === "Items,Shipped,Shipping record,History,People,Space" && sheet("Items").length - 1 + sheet("Shipped").length - 1 === dbItems.length && sheet("Shipped").length - 1 === ship && sheet("People").length - 1 === dbPeople.length, JSON.stringify([sheet("Items").length, sheet("Shipped").length, ship, dbItems.length]));
    ok("download everything: an item shipped 20 days ago is on the Shipped sheet, where it left from, and in History", sheet("Shipped").some(r => r[4] === codeFor(901) && r[14] === "Aisle B, Top level, section 3") && sheet("History").some(r => r[0] === codeFor(901) && r[5] === "Shipped"));
    ok("download everything: the Shipping record sheet has an item shipped 400 days ago, its dock and where it left from, and data.json the record", sheet("Shipping record").some(r => r.includes(codeFor(902)) && r[1] === 3 && r[2] === "Lee K." && r.includes("Year Old Shipment") && r.includes("Crate") && r.at(-1) === "Floor A") && !!(C.shipments && C.shipments.dlrec400), JSON.stringify(sheet("Shipping record").slice(0, 3)));
    ok("download everything: it says what was downloaded, and its button is at least 44 px tall", /^Downloaded: \d+ items? and \d+ (person|people)\.$/.test(await P.textContent("#backupMsg")) && tall44(await tapSizes(P, "#backupBtn")), await P.textContent("#backupMsg"));
    // With no connection it says so and downloads nothing.
    let offDl = false;
    const onDl = () => (offDl = true);
    P.on("download", onDl);
    P.__offline = true;
    await P.context().setOffline(true);
    await P.click("#backupBtn").catch(() => {});
    await P.waitForFunction(() => /internet connection/.test(document.querySelector("#backupMsg").textContent), null, { timeout: 15000 }).catch(() => {});
    ok("download everything: offline, it says it needs an internet connection and downloads nothing", /needs an internet connection/.test(await P.textContent("#backupMsg")) && !offDl, await P.textContent("#backupMsg"));
    await P.context().setOffline(false);
    await P.waitForTimeout(1500);
    P.__offline = false;
    P.off("download", onDl);
    await P.evaluate(() => (document.querySelector("#backupMsg").textContent = ""));
  }
  await remove("items/dlship20"); // out of the way of later checks
  await remove("shipments/dlrec400");
  {
    const [dl] = await Promise.all([P.waitForEvent("download", { timeout: 15000 }), P.click("#importTpl")]);
    const t = readFileSync(await dl.path(), "utf8");
    ok("import: the template downloads as a CSV with the columns", dl.suggestedFilename() === "items-template.csv" && /Customer,Job,PO,Item #,Type,Length \(in\),Width \(in\),Height \(in\),Weight \(lbs\),Notes/.test(t), t.slice(0, 120));
  }
  await P.setInputFiles("#importFile", csv(["a,b", "1,2"]));
  ok("import: a file without the headings says so, and offers nothing to import", !!(await until(async () => /column headings/.test(await box()))) && !(await P.locator("#importBox [data-imp=go]").count()), await box());
  // An Excel file is read as it is (II): its first sheet, checked as a CSV would be.
  await P.setInputFiles("#importFile", { name: "stock.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(toXlsx([{ name: "Stock", rows: [["Customer", "Job", "Part #", "Length", "Width", "Height"], ["Test Builders", "Import Excel", "AB-7", 40, 48, 50]] }])) });
  ok("import: an Excel file is checked from its first sheet, as a CSV is", !!(await until(async () => /stock\.xlsx: 1 item ready to import/.test(await box()))) && (await goText()) === "Import 1 item", await box());
  await step(() => P.click("#importBox [data-imp=cancel]"));
  const before = (await list("items")).length;
  await P.setInputFiles("#importFile", FILE);
  const chk = await until(async () => /2 items ready to import/.test(await box()) && box());
  ok("import: the file is checked first: ready rows, rows that can't be imported with their row and why, rows read with a change, skipped rows, columns not read", !!chk && /1 row can't be imported/.test(chk) && /Row 3: Length is missing/.test(chk) && /1 row is imported with a change/.test(chk) && /Row 4: Type "Drum" isn't one the map has: imported as Stock items/.test(chk) && /1 row has the same customer, job, PO and item #/.test(chk) && /Row 5: Test Builders · Import Duplicate · PO PO-7/.test(chk) && /Columns not read: Label/.test(chk), chk || await box());
  ok("…nothing is saved before Import", (await list("items")).length === before);
  ok("…its button says how many", (await goText()) === "Import 2 items");
  await step(() => P.check("#impAnyway"));
  ok("…Import it anyway adds the skipped row to the count", (await goText()) === "Import 3 items" && (await P.isChecked("#impAnyway", { timeout: 1500 }).catch(() => false)));
  await step(() => P.uncheck("#impAnyway"));
  ok("import: its buttons and the anyway box are at least 44 px tall", tall44(await tapSizes(P, "#importBox .btn, #importBox .chk, #importCard .btns .btn")), JSON.stringify(await tapSizes(P, "#importBox .btn, #importBox .chk")));
  await step(() => P.click("#importBox [data-imp=cancel]"));
  ok("import: Cancel saves nothing and closes the check", (await box()) === "" && (await list("items")).length === before);
  // Standard 24: an item added on another phone after the check changes what is skipped: Import checks again first.
  await P.setInputFiles("#importFile", FILE);
  await until(async () => /2 items ready/.test(await box()));
  await put("items/impBeta", toDoc({ customer: "Test Builders", job: "Import Beta", po: "", type: "crate", l: 36, w: 44, h: 30, rack: null, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9851), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("impBeta")));
  await step(() => P.click("#importBox [data-imp=go]"));
  ok("import: when the map changed since the check, Import shows the new check and saves nothing", !!(await until(async () => /The map changed since the file was checked/.test(await box()) && /1 item ready/.test(await box()))) && (await list("items")).length === before + 1, await box());
  const seqBefore = (await get("meta/seq"))?.item;
  await step(() => P.click("#importBox [data-imp=go]"));
  const made = await until(async () => { const l = (await list("items")).filter(i => i.job === "Import Alpha"); return l.length === 1 && l; });
  const alpha = made && made[0];
  ok("import: Import saves the item, needing a spot, with a new label number claimed from the database", !!alpha && alpha.status === "needsSpot" && alpha.rack === null && /^I-/.test(alpha.code) && alpha.code !== codeFor(9850) && (await get("meta/seq"))?.item > (seqBefore || 0), JSON.stringify([alpha, seqBefore, await get("meta/seq")]));
  ok("…with every value from its row, and who imported it and from which file", !!alpha && alpha.customer === "Test Builders" && alpha.po === "PO-1" && alpha.itemNo === "AB-1" && alpha.type === "pallet" && alpha.l === 40 && alpha.w === 48 && alpha.h === 50 && alpha.weight === 1200 && alpha.note === "Top heavy" && alpha.addedBy === "sam@example.com" && alpha.hist?.[0]?.how === "import" && alpha.hist[0].from === "items.csv", JSON.stringify(alpha));
  ok("…skipped rows aren't added", (await list("items")).filter(i => /Import (Beta|Duplicate)/.test(i.job)).length === 2);
  ok("import: it says how many were imported, and the other phone lists it under Needs a spot", /Imported 1 item/.test(await box()) && !!(await until(async () => /Import Alpha/.test(await A.textContent("#nsList")) && /imported/.test(await A.textContent("#nsList")))), await A.textContent("#nsList"));
  await step(() => P.click("#importBox [data-imp=print]"));
  const labs = await until(async () => { const c = await P.locator("#pgwrap .lab").evaluateAll(l => l.map(e => e.dataset.code)); return c.length === 1 && c; });
  ok("import: Print their labels opens Labels for the last import on Scanning info, with a label for each imported item", (await P.inputValue("#labWhat")) === "import" && (await P.isVisible("#scanPage")) && (await P.isHidden("#setMain")) && (await P.isVisible("#pgwrap")) && !!labs && labs[0] === alpha?.code, JSON.stringify(labs));
  ok("…and its history says it was imported", await P.evaluate(id => { const it = window.__app.peek(id); return !!it && it.hist[0].how === "import"; }, alpha?.id || ""));
  // Several codes in one Item # cell (2026-12-16): each row is one item known by every code in its cell, tidied.
  await step(() => toSettings(P));
  await P.setInputFiles("#importFile", csv(["Customer,Job,Item #,Type,Length,Width,Height", 'Test Builders,Import Codes,"43,56C,23BND",Box,20,20,20', 'Test Builders,Import Codes Two,"012 , 7A",Box,20,20,20']));
  ok("import: an Item # cell with several codes is one item, checked without a change", !!(await until(async () => /2 items ready to import/.test(await box()))) && !/imported with a change/.test(await box()) && (await goText()) === "Import 2 items", await box());
  await step(() => P.click("#importBox [data-imp=go]"));
  const coded = await until(async () => { const l = (await list("items")).filter(i => /^Import Codes/.test(i.job)); return l.length === 2 && l; });
  ok("…saved with every code, tidied, leading zeros kept", !!coded && coded.find(i => i.job === "Import Codes")?.itemNo === "43, 56C, 23BND" && coded.find(i => i.job === "Import Codes Two")?.itemNo === "012, 7A", JSON.stringify((coded || []).map(i => i.itemNo)));
  await step(() => toMap(A));
  await step(() => openList(A));
  await step(() => A.fill("#q", ""));
  await step(() => A.locator("#q").pressSequentially("23bnd", { delay: 30 }));
  const byCode = await until(async () => { const t = await A.textContent("#res"); return /Import Codes/.test(t) && !/Import Codes Two/.test(t) && t; });
  ok("…and the other phone finds it by searching any one of its codes", !!byCode, await A.textContent("#res"));
  await step(() => clearSearch(A));
  // Offline, nothing can be imported: label numbers must come from the database.
  await step(() => toSettings(P));
  P.__offline = true;
  await sam.ctx.setOffline(true);
  await P.setInputFiles("#importFile", csv(["Customer,Job,Type,Length,Width,Height", "Test Builders,Import Offline,Box,1,1,1"]));
  await until(async () => /1 item ready/.test(await box()));
  await step(() => P.click("#importBox [data-imp=go]"));
  ok("import: offline, Import says to connect and saves nothing", !!(await until(async () => /Connect to the internet to import items/.test(await box()))), await box());
  await sam.ctx.setOffline(false);
  P.__offline = false;
  await step(() => P.click("#importBox [data-imp=cancel]"));
  ok("…and nothing was queued to send later", !(await until(async () => (await list("items")).some(i => i.job === "Import Offline"), 3000)));
  await toScanInfo(P);
  await P.selectOption("#labWhat", "rack");
  for (const i of (await list("items")).filter(i => /^Import /.test(i.job) && i.status !== "shipped")) await put("items/" + i.id, toDoc({ ...i, shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("import items from a CSV file (SU:1)");
// ================= the import's Where column (IW) =================
{
  const P = sam.page, A = ana.page;
  const T0 = Date.now();
  const csv = rows => ({ name: "where.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n") + "\r\n") });
  const box = () => P.textContent("#importBox");
  // Standard 14: a step that can't be done fails its checks, never stops the run.
  const step = f => f().catch(e => console.log("    where step: " + String(e.message).split("\n")[0]));
  // Two empty sections on Aisle H's Top level (Rack 5's west side), whatever earlier sections left there.
  const onH = (await list("items")).filter(i => i.rack === "R5" && i.side === "w" && i.level === "top" && i.status === "stored");
  const free = [1, 2, 3, 4, 5, 6, 7, 8].filter(k => !onH.some(i => i.at < k * 96 && i.at + Math.min(i.l, i.w) > (k - 1) * 96));
  const [k, k2] = free;
  const FILE = csv([
    "Customer,Job,Type,Length,Width,Height,Where",
    `Test Builders,Where Label,Box,40,30,30,H3-${k}`,
    `Test Builders,Where Export,Box,40,30,30,"Aisle H, Top level, section ${k}"`,
    "Test Builders,Where Floor,Pallet,40,48,40,F-A",
    'Test Builders,Where Other,Pallet,40,48,40,"On the floor – other: by Dock 2"',
    "Test Builders,Where Shelf,Box,20,20,30,J2-1",
    "Test Builders,Where Nowhere,Box,20,20,20,Q2-3",
    "Test Builders,Where Words,Box,20,20,20,back corner",
    "Test Builders,Where Empty,Box,20,20,20,",
    `Test Builders,Where Full,Box,40,40,30,H3-${k}`,
    `Test Builders,Where Taken,Box,40,30,30,L-H3-0${k2}`,
  ]);
  await step(() => toSettings(P));
  await P.setInputFiles("#importFile", FILE);
  const chk = await until(async () => /10 items ready to import/.test(await box()) && box());
  ok("IW: the check says how many go where the file says, and why each other one goes to Needs a spot", !!chk && /5 go where the file says\. 5 go to Needs a spot/.test(chk) && /Row 6: too tall for level 2: 30 in, limit 18 in/.test(chk) && /Row 7: there's no Aisle Q on the map/.test(chk) && /Row 8: "back corner" isn't a label or a Where from the export/.test(chk) && /Row 9: no Where/.test(chk) && new RegExp(`Row 10: Aisle H, Top level, bay ${k} is full`).test(chk) && !/Columns not read/.test(chk), chk || (await box()));
  // Standard 24: another phone fills a section after the check: Import checks again and says so, saving nothing.
  const before = (await list("items")).length;
  await put("items/iwBlock", toDoc({ customer: "Test Builders", job: "Where Blocker", po: "", type: "pallet", l: 96, w: 96, h: 40, rack: "R5", side: "w", level: "top", at: (k2 - 1) * 96, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9860), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("iwBlock")));
  await step(() => P.click("#importBox [data-imp=go]"));
  const again = await until(async () => /The map changed since the file was checked/.test(await box()) && box());
  ok("IW: when a section filled up since the check, Import shows the new check and saves nothing", !!again && /4 go where the file says\. 6 go to Needs a spot/.test(again) && new RegExp(`Row 11: Aisle H, Top level, bay ${k2} is full`).test(again) && (await list("items")).length === before + 1, again || (await box()));
  await step(() => P.click("#importBox [data-imp=go]"));
  const made = await until(async () => { const l = (await list("items")).filter(i => /^Where /.test(i.job) && i.job !== "Where Blocker"); return l.length === 10 && l; });
  const by = j => (made || []).find(i => i.job === j) || {};
  ok("IW: Import puts the label's row in that section from its start, and the export's row beside it", by("Where Label").status === "stored" && by("Where Label").rack === "R5" && by("Where Label").side === "w" && by("Where Label").level === "top" && by("Where Label").at === (k - 1) * 96 && by("Where Export").at === (k - 1) * 96 + 32, JSON.stringify([by("Where Label"), by("Where Export")]));
  ok("…floor storage and on the floor – other with its note", by("Where Floor").floor === "A" && by("Where Floor").status === "stored" && by("Where Other").floor === "OTHER" && by("Where Other").floorNote === "by Dock 2" && typeof by("Where Other").seenAt === "number", JSON.stringify([by("Where Floor"), by("Where Other")]));
  ok("…and the rest under Needs a spot", ["Where Shelf", "Where Nowhere", "Where Words", "Where Empty", "Where Full", "Where Taken"].every(j => by(j).status === "needsSpot" && by(j).rack === null), JSON.stringify((made || []).map(i => [i.job, i.status])));
  ok("…its history says where it was imported to", by("Where Label").hist?.[0]?.how === "import" && by("Where Label").hist[0].to === `Aisle H, Top level, bay ${k}` && by("Where Empty").hist?.[0]?.to === "Needs a spot", JSON.stringify(by("Where Label").hist));
  ok("IW: it says how many are where the file said and how many need a spot", /Imported 10 items: 4 are where the file said, and 6 are listed under Needs a spot/.test(await box()), await box());
  ok("IW: the other phone sees the imported item on the rack", !!(await until(() => A.evaluate(id => { const it = window.__app?.peek?.(id); return !!it && it.rack === "R5"; }, by("Where Label").id || ""))));
  for (const i of (await list("items")).filter(i => /^Where /.test(i.job) && i.status !== "shipped")) await put("items/" + i.id, toDoc({ ...i, shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("the import's Where column (IW)");
// ================= company name and logo (SU:2b) =================
{
  const P = sam.page, A = ana.page;
  // Standard 14: a step that can't be done (a button missing because the app is broken) fails its checks, never stops the run.
  const step = f => f().catch(e => console.log("    company step: " + String(e.message).split("\n")[0]));
  const top = p => p.evaluate(() => ({ name: document.querySelector(".brand .brandtx span")?.textContent || "", title: document.title, logo: (l => (l && !l.hidden && l.getAttribute("src")) || "")(document.querySelector("#brandLogo")) }));
  const coMsg = () => P.textContent("#coMsg").catch(() => ""), logoMsg = () => P.textContent("#coLogoMsg").catch(() => "");
  await step(() => toSettings(A)); // on Settings, so "doesn't see" means the card is hidden, not Settings
  ok("company: someone who isn't an admin doesn't see Company", (await A.isVisible("#settings")) && (await A.isHidden("#companyCard")) && (await A.isHidden('#setList [data-setsec="company"]')));
  await step(() => toSettings(P));
  ok("company: an admin sees Company on Settings, the name box holding the starting name", await P.isVisible("#coName") && (await P.inputValue("#coName").catch(() => "")) === "GK Logistics");
  ok("company: until an admin saves one, the top of the map and the tab show the copy's starting name", ((t) => t.name === "GK Logistics" && t.title === "Warehouse map · GK Logistics" && !t.logo)(await top(A)), JSON.stringify(await top(A)));
  ok("company: its buttons and the name and contact boxes are at least 44 px tall", tall44(await tapSizes(P, "#companyCard .btn:not([hidden]), #coName, #coContact")), JSON.stringify(await tapSizes(P, "#companyCard .btn:not([hidden]), #coName, #coContact")));
  // A name: saved, shown at the top and in the tab on both phones.
  await step(() => P.fill("#coName", "  Acme   Storage "));
  await step(() => P.click("#coSave"));
  ok("company: Save name saves the name, tidied", !!(await until(async () => (await get("meta/company"))?.name === "Acme Storage")), JSON.stringify(await get("meta/company")));
  ok("…says so, and the top of the map and the tab show it", /Saved/.test(await coMsg()) && ((t) => t.name === "Acme Storage" && t.title === "Warehouse map · Acme Storage")(await top(P)), JSON.stringify(await top(P)));
  ok("…and on the other phone", !!(await until(async () => { const t = await top(A); return t.name === "Acme Storage" && t.title === "Warehouse map · Acme Storage"; })), JSON.stringify(await top(A)));
  await step(() => P.fill("#coName", "   "));
  await step(() => P.click("#coSave"));
  ok("company: an empty name says so and saves nothing", /Type the company's name/.test(await coMsg()) && (await get("meta/company"))?.name === "Acme Storage", await coMsg());
  await step(() => P.locator("#coName").pressSequentially("A"));
  ok("…and the message goes once something is typed", (await coMsg()) === "", await coMsg());
  // Standards 7 and 23: another admin's save follows into the box only while this admin hasn't changed it.
  await step(() => P.fill("#coName", "Acme Storage"));
  await put("meta/company", { name: "Bolt Freight" });
  ok("company: another admin's new name shows in the box while it is unchanged here", !!(await until(async () => (await P.inputValue("#coName")) === "Bolt Freight")), await P.inputValue("#coName").catch(() => ""));
  await step(() => P.fill("#coName", "Typed Here"));
  await put("meta/company", { name: "Cedar Supply" });
  ok("…but what this admin typed stays, while the top of the map follows the new name", !!(await until(async () => (await top(P)).name === "Cedar Supply")) && (await P.inputValue("#coName").catch(() => "")) === "Typed Here");
  // A picture far over 100 KB (random dots don't pack small), made in the browser as a PNG file.
  const big = Buffer.from(await P.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
    const g = c.getContext("2d"), d = g.createImageData(1600, 900);
    for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 256) | 0;
    g.putImageData(d, 0, 0);
    return c.toDataURL("image/png").split(",")[1];
  }), "base64");
  await step(() => P.setInputFiles("#coFile", { name: "logo.png", mimeType: "image/png", buffer: big }));
  const saved = await until(async () => { const d = await get("meta/company"); return d?.logo && d; }, 15000);
  ok(`company: Choose logo shrinks a ${Math.round(big.length / 1024)} KB picture on the phone to at most 100 KB and saves it`, !!saved && big.length > 1024 * 1024 && /^data:image\/(png|webp);base64,/.test(saved.logo) && saved.logo.length <= 137000, saved ? saved.logo.slice(0, 40) + " " + saved.logo.length : "none");
  ok("…keeping the name another admin saved (only the logo is sent)", saved?.name === "Cedar Supply", saved?.name);
  const dims = await P.evaluate(() => { const l = document.querySelector("#brandLogo"); return l ? { w: l.naturalWidth, h: l.naturalHeight, shown: l.getBoundingClientRect().height, vis: l.checkVisibility() } : {}; }).catch(() => ({}));
  ok("…kept at most 480 × 120 and shown at the top at most 40 px tall", /Saved/.test(await logoMsg()) && dims.vis && dims.w <= 480 && dims.h <= 120 && dims.h >= 40 && dims.shown > 20 && dims.shown <= 40.5, JSON.stringify(dims) + " " + await logoMsg());
  ok("…and the other phone shows it, at most 40 px tall, the top bar not wider than the phone", !!(await until(async () => (await top(A)).logo === saved?.logo)) && await A.evaluate(() => { const l = document.querySelector("#brandLogo"), b = l?.getBoundingClientRect() || { height: 0 }, t = document.querySelector(".top"); return b.height > 10 && b.height <= 40.5 && t.scrollWidth <= t.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }).catch(() => false));
  await A.screenshot({ path: SHOTS + "company-phone.png" });
  await P.screenshot({ path: SHOTS + "company-desktop.png" });
  ok("company: Remove logo shows once there is one", await P.isVisible("#coRemove"));
  // Files that aren't a picture, or are over 10 MB, say why and change nothing.
  await step(() => P.setInputFiles("#coFile", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }));
  ok("company: a file that isn't a picture says so and saves nothing", !!(await until(async () => /Choose a picture/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.setInputFiles("#coFile", { name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }));
  ok("company: a picture over 10 MB says so and saves nothing", !!(await until(async () => /over 10 MB/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.setInputFiles("#coFile", { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture at all") }));
  ok("company: a broken picture says it couldn't be read and saves nothing", !!(await until(async () => /couldn't be read/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.click("#coRemove"));
  ok("company: Remove logo removes it from the database, keeping the name", !!(await until(async () => { const d = await get("meta/company"); return d && !("logo" in d) && d.name === "Cedar Supply"; })));
  ok("…and from the top of both phones", !!(await until(async () => !(await top(A)).logo)) && !(await top(P)).logo && await P.isHidden("#coRemove"));
  // Who to contact on the not-authorized page (Settings › Company): saved tidied, without touching the name.
  await step(() => P.fill("#coContact", "  Maria  L., maria@example.com "));
  await step(() => P.click("#coContactSave"));
  ok("company: Save contact saves who to contact, tidied, keeping the name", !!(await until(async () => { const d = await get("meta/company"); return d?.contact === "Maria L., maria@example.com" && d.name === "Cedar Supply"; })) && /Saved/.test(await P.textContent("#coContactMsg").catch(() => "")), JSON.stringify(await get("meta/company")));
  // Someone not on the allowed list sees the company's name and who to contact on the not-authorized page.
  {
    const out = await person(null, null, {}, { signIn: false });
    await out.page.evaluate(() => window.__testSignIn("eve@example.com", "Eve Stranger")).catch(() => {});
    await out.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).catch(() => {});
    const na = await out.page.evaluate(() => ({ co: document.getElementById("co")?.textContent || "", shown: !document.getElementById("co")?.hidden, title: document.title, ask: document.getElementById("ask")?.textContent || "", contact: document.getElementById("contact")?.textContent || "" })).catch(() => ({}));
    ok("company: the not-authorized page shows the company's name, in the tab too", na.shown && na.co === "Cedar Supply" && na.title === "Not authorized · Cedar Supply", JSON.stringify(na));
    ok("…and who to contact, as an admin saved it", na.contact === "Maria L., maria@example.com" && /please contact Maria L\., maria@example\.com and ask them to add this account/.test(na.ask), JSON.stringify(na));
    await out.ctx.close();
  }
  // Offline (standard 20: a phone that never chose a logo or saved a name before): both are kept on the phone and shown
  // at once, then sent when the connection is back. The shrinking code comes from the copy saved when the app was installed.
  {
    await allow("dee@example.com", { admin: true });
    const D = await person("dee@example.com", "Dee Admin", { ...devices["Pixel 7"] });
    await D.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    await D.page.waitForSelector("#companyCard:not([hidden])", { timeout: 8000 }).catch(() => {});
    await toSettings(D.page, "company").catch(e => console.log("    company step: " + String(e.message).split("\n")[0]));
    D.page.__offline = true;
    await D.ctx.setOffline(true);
    await D.page.fill("#coName", "Offline Storage").catch(() => {});
    await D.page.click("#coSave").catch(() => {});
    await D.page.setInputFiles("#coFile", { name: "logo.png", mimeType: "image/png", buffer: big }).catch(() => {});
    const shown = await until(async () => { const t = await top(D.page); return t.name === "Offline Storage" && t.logo && t; }, 15000);
    ok("company offline: a name and a logo saved offline show at the top at once", !!shown && !(await get("meta/company"))?.logo, JSON.stringify(shown).slice(0, 120));
    await D.ctx.setOffline(false);
    D.page.__offline = false;
    ok("…and reach the database once back online", !!(await until(async () => { const d = await get("meta/company"); return d?.name === "Offline Storage" && d.logo === shown?.logo; }, 20000)));
    ok("company offline: no errors in the console", D.errors.filter(e => !OFFLINE_NOISE.test(e)).length === 0, D.errors.slice(0, 3).join(" | "));
    await D.ctx.close();
    await disallow("dee@example.com");
  }
  await put("meta/company", { name: "GK Logistics" });
  await until(async () => (await top(A)).name === "GK Logistics");
  await step(() => P.fill("#coName", "GK Logistics"));
}
await sectionClean("company name and logo (SU:2b)");
// ================= people (SU:5a) =================
// Admins add, change and remove who can open the map on Settings › People. The database rules are tested in
// tests/emulator.test.js; here everything is done through the screen, and each change is seen on the person's phone.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    people step: " + String(e.message).split("\n")[0]));
  const rows = p => p.$$eval("#ppList [data-pp]", rs => rs.map(r => ({ email: r.dataset.pp, role: r.querySelector("small")?.textContent || "", btns: [...r.querySelectorAll("button")].map(b => b.textContent) }))).catch(() => []);
  const row = (p, email) => p.locator(`#ppList [data-pp="${email}"]`);
  const msg = () => P.textContent("#ppMsg").catch(() => "");
  const add = async (email, admin = false) => { await P.fill("#ppEmail", email); await P.setChecked("#ppAdmin", admin); await P.click("#ppAdd"); };
  await step(() => toSettings(A)); // on Settings, so "doesn't see" means the card is hidden, not Settings
  ok("people: someone who isn't an admin doesn't see People", (await A.isVisible("#settings")) && (await A.isHidden("#peopleCard")) && (await A.isHidden('#setList [data-setsec="people"]')));
  await step(() => toSettings(P));
  const first = await until(async () => { const r = await rows(P); return r.length === 2 && r; });
  ok("people: an admin sees the list, themselves first with no buttons, then each worker with Make admin and Remove",
    JSON.stringify(first) === JSON.stringify([{ email: "sam@example.com", role: "Admin · You", btns: [] }, { email: "ana@example.com", role: "Worker", btns: ["Make admin", "Remove"] }]) && /On the list \(2\)/.test(await P.textContent("#ppHead")), JSON.stringify(first));
  { const ts = await tapSizes(P, "#peopleCard .btn, #ppEmail, #peopleCard .chk"); ok("people: its buttons, the email box and the Admin tick are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  for (const [typed, want, why] of [["  ", /Type the person's email/, "an empty email"], ["jo park", /isn't an email/, "something that isn't an email"], ["Sam@Example.com", /That's you/, "your own email"], ["ANA@example.com ", /already on the list/, "someone already on it"]]) {
    await step(() => add(typed));
    ok(`people: ${why} says so and adds nothing`, want.test(await msg()) && (await list("allowed")).length === 2, await msg());
  }
  // Added as an admin, tidied to lower case; the box empties for the next one.
  await step(() => add("  Jo.Park@Acme.com ", true));
  ok("people: Add person saves the email in lower case, with Admin as ticked", !!(await until(async () => (await get("allowed/jo.park@acme.com"))?.admin === true)), JSON.stringify(await list("allowed")));
  ok("…says to tell them, empties the box and the tick, and lists them as an admin", /Added jo\.park@acme\.com as an admin\. Tell them/.test(await msg()) && (await P.inputValue("#ppEmail")) === "" && !(await P.isChecked("#ppAdmin"))
    && !!(await until(async () => (await rows(P)).some(r => r.email === "jo.park@acme.com" && r.role === "Admin" && r.btns.join() === "Make worker,Remove"))), JSON.stringify(await rows(P)));
  {
    // Send invite (8A): a link to the admin's own email app on each row but their own, written to that person.
    const inv = await P.$$eval("#ppList [data-pp]", rs => rs.map(r => ({ email: r.dataset.pp, href: r.querySelector("a[data-inv]")?.href || "" }))).catch(() => []);
    const jo = inv.find(r => r.email === "jo.park@acme.com"), u = jo?.href ? new URL(jo.href) : null, body = u?.searchParams.get("body") || "";
    ok("people: Send invite by each person but you opens an email to them: the map's address, as an admin, how to sign in (8A)",
      !!u && u.protocol === "mailto:" && u.pathname === "jo.park@acme.com" && /GK Logistics/.test(u.searchParams.get("subject")) && body.includes(new URL(P.url()).origin + "/") && /as an admin/.test(body) && /Sign in with Google/.test(body) && /First time\? Create a password/.test(body)
        && inv.find(r => r.email === "sam@example.com")?.href === "" && inv.filter(r => r.href).length === inv.length - 1, JSON.stringify(inv).slice(0, 400));
  }
  // Jo can now open the map on a phone, as an admin, and sees Sam's row with buttons but not their own.
  let J = null;
  try { J = await person("jo.park@acme.com", "Jo Park", { ...devices["iPhone 13"] }); } catch (e) { console.log("    people step: Jo couldn't open the map: " + String(e.message).split("\n")[0]); }
  ok("people: the person added opens the map", !!J);
  // The checks below always print, failing when Jo couldn't open the map (standard 14: a check that never runs proves nothing).
  const JP = J ? J.page : null;
  if (JP) await step(() => toSettings(JP, "people"));
  {
    const jr = JP && await until(async () => { const r = await rows(JP); return r.length === 3 && r; });
    ok("…as an admin, with People showing them first with no buttons", !!jr && jr[0].email === "jo.park@acme.com" && jr[0].btns.length === 0 && jr.find(r => r.email === "sam@example.com")?.btns.join() === "Make worker,Remove", JSON.stringify(jr));
    // Make worker: saved, and Jo's phone loses People within seconds.
    await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="role"]').click());
    ok("people: Make worker takes admin away in the database", !!(await until(async () => (await get("allowed/jo.park@acme.com"))?.admin === false)));
    ok("…says so, keeps the cursor on that row's button (now Make admin), and Jo's phone no longer shows People",
      /is a worker now/.test(await msg()) && (await P.evaluate(() => document.activeElement?.textContent)) === "Make admin" && !!JP && !!(await until(async () => (await JP.isHidden("#peopleCard")) && (await JP.isVisible("#setList")))), await msg());
  }
  // Make admin on Ana: her phone shows People; then back to a worker.
  await step(() => row(P, "ana@example.com").locator('[data-ppact="role"]').click());
  const anaSees = !!(await until(async () => (await get("allowed/ana@example.com"))?.admin === true)) && !!(await until(() => A.isVisible('#setList [data-setsec="people"]')));
  await step(() => toSettings(A, "people"));
  ok("people: Make admin makes Ana an admin, and her phone shows People within seconds", anaSees && (await A.isVisible("#peopleCard")));
  await step(() => row(P, "ana@example.com").locator('[data-ppact="role"]').click());
  ok("…and Make worker hides it again, her phone back on Settings' list", !!(await until(async () => (await get("allowed/ana@example.com"))?.admin === false)) && !!(await until(async () => (await A.isHidden("#peopleCard")) && (await A.isVisible("#setList")))));
  // Remove asks once, in the row; Cancel keeps them, with the cursor back on Remove.
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="remove"]').click());
  ok("people: Remove asks first, in the row, with the cursor on its Remove", /Remove jo\.park@acme\.com\? They can't open the map/.test(await row(P, "jo.park@acme.com").textContent().catch(() => "")) && (await P.evaluate(() => document.activeElement?.dataset.ppact)) === "yes");
  // Standard 23: another admin's change arriving redraws the list but leaves the question and the typed email alone.
  await step(() => P.fill("#ppEmail", "typed@example.com"));
  await allow("kim@example.com", { admin: false });
  ok("people: another admin's change shows within seconds, the question and the typed email staying", !!(await until(async () => (await rows(P)).some(r => r.email === "kim@example.com")))
    && /Remove jo\.park/.test(await row(P, "jo.park@acme.com").textContent().catch(() => "")) && (await P.inputValue("#ppEmail")) === "typed@example.com");
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="no"]').click());
  ok("people: Cancel removes nobody and puts the cursor back on Remove", (await get("allowed/jo.park@acme.com")) !== null && (await P.evaluate(() => document.activeElement?.closest("[data-pp]")?.dataset.pp + " " + document.activeElement?.dataset.ppact)) === "jo.park@acme.com remove");
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="remove"]').click());
  const went = []; // the pages their phone asks for from here
  JP?.on("request", r => { if (r.isNavigationRequest() && r.frame() === JP.mainFrame()) went.push(new URL(r.url()).pathname); });
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="yes"]').click());
  ok("people: Remove takes them off the list in the database and on screen", !!(await until(async () => (await get("allowed/jo.park@acme.com")) === null)) && !(await rows(P)).some(r => r.email === "jo.park@acme.com") && /Removed jo\.park@acme\.com/.test(await msg()));
  ok("…and their phone is sent to the not-authorized page within seconds", !!JP && !!(await JP.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  ok("…straight there: signing them out doesn't reload the map on the way", went.length === 1 && went[0] === "/not-authorized.html", JSON.stringify(went));
  if (J) await J.ctx.close();
  await P.screenshot({ path: SHOTS + "people-desktop.png" });
  // Offline (standard 20: a phone that never changed the list before): someone added shows at once, and is saved
  // once the connection is back.
  {
    await allow("dee@example.com", { admin: true });
    const D = await person("dee@example.com", "Dee Admin", { ...devices["Pixel 7"] });
    await step(() => toSettings(D.page, "people"));
    await until(async () => (await rows(D.page)).length === 4);
    { const ts = await tapSizes(D.page, "#peopleCard .btn, #ppEmail, #peopleCard .chk"); ok("people on a phone: buttons, the email box and the tick are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
    ok("people on a phone: the card isn't wider than the screen", await D.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("#ppList .pprow")].every(r => r.scrollWidth <= r.clientWidth + 1)).catch(() => false));
    D.page.__offline = true;
    await D.ctx.setOffline(true);
    await D.page.fill("#ppEmail", "lin@example.com").catch(() => {});
    await D.page.click("#ppAdd").catch(() => {});
    ok("people offline: someone added shows on the list at once", !!(await until(async () => (await rows(D.page)).some(r => r.email === "lin@example.com"), 5000)) && (await get("allowed/lin@example.com")) === null);
    await D.ctx.setOffline(false);
    D.page.__offline = false;
    ok("…and is saved once back online", !!(await until(async () => (await get("allowed/lin@example.com"))?.admin === false, 20000)));
    ok("people offline: no errors in the console", D.errors.filter(e => !OFFLINE_NOISE.test(e)).length === 0, D.errors.slice(0, 3).join(" | "));
    await D.ctx.close();
  }
  for (const e of ["dee@example.com", "kim@example.com", "lin@example.com"]) await disallow(e);
  await step(() => P.fill("#ppEmail", ""));
  await until(async () => (await rows(P)).length === 2);
}
await sectionClean("people (SU:5a)");
// ================= email alerts (ADR 0021) =================
// Settings › Email alerts: an admin ticks which admins get the server part's emails. The emails themselves are tested in
// tests/functions.test.mjs; here the ticks are made through the screen, and another admin's change arrives while open.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    email alerts step: " + String(e.message).split("\n")[0]));
  const rows = () => P.$$eval("#alList [data-al]", rs => rs.map(r => r.dataset.al + (r.querySelector("input").checked ? " on" : " off"))).catch(() => []);
  await remove("meta/alerts");
  await allow("dee@example.com", { admin: true });
  await step(() => toSettings(A));
  ok("email alerts: someone who isn't an admin doesn't see Email alerts", (await A.isVisible("#settings")) && (await A.isHidden("#alertCard")) && (await A.isHidden('#setList [data-setsec="people"]')));
  await step(() => toSettings(P));
  ok("email alerts: an admin sees each admin unticked, themselves first, and that emails aren't turned on yet",
    !!(await until(async () => (await rows()).join() === "sam@example.com off,dee@example.com off")) && /aren't turned on for this map yet/.test(await P.textContent("#alState")), JSON.stringify(await rows()));
  { const ts = await tapSizes(P, "#alList .chk"); ok("email alerts: each tick is at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  await step(() => P.locator('#alList [data-al="sam@example.com"] input').check());
  ok("email alerts: ticking yourself saves your email and says so", !!(await until(async () => (await get("meta/alerts"))?.to?.join() === "sam@example.com")) && /sam@example\.com gets the emails/.test(await P.textContent("#alMsg")));
  // Standard 23: another admin's tick and the server's note arrive; the ticks follow, the cursor stays on Sam's box.
  await put("meta/alerts", { to: ["sam@example.com", "dee@example.com"], emailAt: Date.now() });
  ok("email alerts: another admin's tick and the last email show within seconds, the cursor staying on your tick",
    !!(await until(async () => (await rows()).join() === "sam@example.com on,dee@example.com on")) && /Last email: today/.test(await P.textContent("#alState"))
      && (await P.evaluate(() => document.activeElement?.closest("[data-al]")?.dataset.al)) === "sam@example.com", JSON.stringify(await rows()));
  await step(() => P.locator('#alList [data-al="dee@example.com"] input').uncheck());
  ok("email alerts: unticking another admin keeps your own tick", !!(await until(async () => (await get("meta/alerts"))?.to?.join() === "sam@example.com")));
  await disallow("dee@example.com");
  await remove("meta/alerts");
}
await sectionClean("email alerts (ADR 0021)");
// ================= password sign-in (SU:5b) =================
// Sign in with an email and password: Create a password (with a name), Confirm your email, Sign in, Forgot password?,
// Switch account. Done through the screen; the confirmation and reset links are read from the auth emulator's outbox.
{
  const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}`;
  const outbox = async () => ((await (await fetch(`${AUTH}/emulator/v1/projects/demo-warehouse/oobCodes`)).json()).oobCodes || []);
  const mails = async (email, type) => (await outbox()).filter(o => o.email === email && o.requestType === type);
  const accounts = async () => ((await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-warehouse/accounts:query`, { method: "POST", headers: { Authorization: "Bearer owner", "content-type": "application/json" }, body: "{}" })).json()).userInfo || []);
  // Opening the link in the email: the emulator applies its code (confirm an email, or choose a new password).
  const openLink = (code, extra = {}) => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${extra.newPassword ? "resetPassword" : "update"}?key=fake-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ oobCode: code, ...extra }) }).then(r => r.ok);
  const step = f => f().catch(e => console.log("    password step: " + String(e.message).split("\n")[0]));
  const shown = (p, id) => p.isVisible("#" + id).catch(() => false);
  const words = (p, id) => p.textContent("#" + id).catch(() => "");
  const locked = p => p.evaluate(() => document.body.classList.contains("locked") && !document.getElementById("gate").hidden).catch(() => false);
  const opened = p => p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).then(() => true).catch(() => false);
  // Signing out while the map is still reserving its label numbers gets that request refused (a 403, harmless; it
  // happens with Google too). Before signing out, wait until this phone holds its numbers.
  const settled = p => until(() => p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith("wm-codes-") && JSON.parse(localStorage.getItem(k) || "[]").length > 0)), 10000);
  const signInWith = async (p, email, pw) => { await p.fill("#gSignInForm [name=email]", email); await p.fill("#gSignInForm [name=password]", pw); await p.click('#gSignInForm [type="submit"]'); };
  await allow("jo.park@example.com");
  const PW = "warehouse-jo-1", PW2 = "new-pass-for-jo";

  // The sign-in screen: Google first, then email and password, on a computer and a phone.
  const out = await person(null, null, {}, { signIn: false });
  const O = out.page;
  await step(() => O.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));
  ok("password: the sign-in screen shows Sign in with Google, then Email, Password, Sign in, Forgot password? and First time? Create a password",
    await shown(O, "gateBtn") && await shown(O, "gSignInForm") && /or with email/.test(await words(O, "gSignIn")) && /Forgot password\?/.test(await words(O, "gSignIn")) && /First time\? Create a password/.test(await words(O, "gSignIn")) && await locked(O));
  // Try the demo shows on a demo copy only: tests/demo.mjs measures it there.
  // Terms of service and Privacy policy: linked under it, readable before signing in, each a template for a lawyer.
  {
    const L = await O.context().newPage();
    const read = async href => { await L.goto(BASE); await L.click(`#gateLegal a[href="${href}"]`); await L.waitForURL("**" + href); return L.textContent("main"); };
    const terms = await read("/terms.html").catch(() => ""), priv = await read("/privacy.html").catch(() => "");
    const tmpl = t => /Template\..*reviewed by a lawyer/.test(t) && !/%COPY_NAME%/.test(t);
    ok("terms and privacy: the sign-in screen links to both; each is marked a template for a lawyer, and the privacy policy names Firebase, Resend, the US and 30-day backups",
      /Terms of service/.test(terms) && tmpl(terms) && /Privacy policy/.test(priv) && tmpl(priv) && /Firebase/.test(priv) && /Resend/.test(priv) && /United States/.test(priv) && /kept for 30 days/.test(priv), (terms + priv).slice(0, 200));
    await L.close();
  }
  { const ts = await tapSizes(O, "#gSignIn button:not(#gDemoBtn), #gSignIn input, #gateLegal a"); ok("password: its buttons, links and boxes are at least 44 px tall on a computer", tall44(ts), JSON.stringify(ts)); }
  await O.screenshot({ path: SHOTS + "signin-desktop.png" });

  // Create a password, refused until it's right: nothing is created.
  await step(() => O.click('[data-gate="create"]'));
  ok("password: First time? opens Create a password with the cursor in Your name", await shown(O, "gCreate") && /Create a password/.test(await words(O, "gateTitle")) && await O.evaluate(() => document.activeElement?.name === "name"));
  { const ts = await tapSizes(O, "#gCreate button, #gCreate input"); ok("password: Create a password's buttons and boxes are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  const create = async (name, email, pw) => { await O.fill("#gCreate [name=name]", name); await O.fill("#gCreate [name=email]", email); await O.fill("#gCreate [name=password]", pw); await O.click('#gCreate [type="submit"]'); };
  for (const [args, want, box, why] of [[["  ", "jo.park@example.com", PW], /Type your name/, "name", "no name"], [["Jo Park", "jo park", PW], /isn't an email/, "email", "something that isn't an email"], [["Jo Park", "jo.park@example.com", "short12"], /at least 8 characters/, "password", "a password of 7 characters"]]) {
    await step(() => create(...args));
    ok(`password: ${why} says so, puts the cursor in that box and creates nothing`, want.test(await words(O, "gCreateMsg")) && await O.evaluate(b => document.activeElement?.name === b, box) && !(await accounts()).some(a => a.email === "jo.park@example.com"), await words(O, "gCreateMsg") + " cursor in " + await O.evaluate(() => document.activeElement?.name));
  }
  // Typed with capitals: saved as the lower-case email an admin added.
  await step(() => create("  Jo   Park ", "Jo.Park@Example.com", PW));
  ok("password: Create password makes the sign-in in lower case, with the name typed", !!(await until(async () => (await accounts()).some(a => a.email === "jo.park@example.com" && a.displayName === "Jo Park"))), JSON.stringify((await accounts()).map(a => [a.email, a.displayName])));
  ok("…then shows Confirm your email with the email, and the map stays covered", !!(await until(async () => await shown(O, "gVerify") && /We sent a link to jo\.park@example\.com/.test(await words(O, "gateMsg")))) && await locked(O), await words(O, "gateMsg"));
  ok("…with the cursor on I've confirmed it", await O.evaluate(() => document.activeElement?.id === "gConfirmed"));
  ok("…and the confirmation email was sent", !!(await until(async () => (await mails("jo.park@example.com", "VERIFY_EMAIL")).length === 1)));
  await step(() => O.click("#gConfirmed"));
  ok("password: I've confirmed it before the link is opened says not yet, and the map stays covered", !!(await until(async () => /Not confirmed yet/.test(await words(O, "gVerifyMsg")))) && await locked(O), await words(O, "gVerifyMsg"));
  await step(() => O.click("#gResend"));
  ok("password: Send it again sends another email and says so", !!(await until(async () => /Sent again to jo\.park@example\.com/.test(await words(O, "gVerifyMsg")))) && (await mails("jo.park@example.com", "VERIFY_EMAIL")).length === 2, await words(O, "gVerifyMsg"));
  { const ts = await tapSizes(O, "#gVerify button"); ok("password: Confirm your email's buttons are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  // The link opened (on any phone), then I've confirmed it: the map opens, as Jo P.
  const link = (await mails("jo.park@example.com", "VERIFY_EMAIL")).pop();
  ok("password: the link in the email confirms it", !!link && await openLink(link.oobCode));
  await step(() => O.click("#gConfirmed"));
  ok("…and I've confirmed it opens the map", await opened(O) && !(await locked(O)), await words(O, "gVerifyMsg"));
  ok("…with the name typed: Jo P. on Settings", !!(await until(async () => /Jo P\. \(jo\.park@example\.com\)/.test(await words(O, "who")))), await words(O, "who"));

  // Switch account goes back to the sign-in screen (no Google chooser for a password account).
  await step(async () => { await settled(O); await O.click("#acct"); await O.click('#acctMenu [data-acct="switch"]'); });
  ok("password: Switch account goes back to the sign-in screen", !!(await until(async () => await shown(O, "gSignInForm") && await locked(O), 10000)));
  // A wrong password: refused, says so. Then the right one, typed with capitals.
  await step(() => signInWith(O, "jo.park@example.com", "not-the-password"));
  ok("password: a wrong password says the email and password don't match, and the map stays covered", !!(await until(async () => /don't match/.test(await words(O, "gSignInMsg")))) && await locked(O), await words(O, "gSignInMsg"));
  await step(() => signInWith(O, "JO.PARK@Example.com", PW));
  ok("password: the right password, the email typed with capitals, opens the map", await opened(O) && !(await locked(O)), await words(O, "gSignInMsg"));
  await step(async () => { await settled(O); await O.click("#acct"); await O.click('#acctMenu [data-acct="out"]'); });
  await step(() => O.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));

  // Forgot password?: the same words for anyone; only an account gets a link; the link sets a new password.
  await step(async () => { await O.fill("#gSignInForm [name=email]", "Jo.Park@example.com"); await O.click('[data-gate="forgot"]'); });
  ok("password: Forgot password? keeps the email typed", await shown(O, "gForgot") && (await O.inputValue("#gForgot [name=email]")) === "Jo.Park@example.com");
  { const ts = await tapSizes(O, "#gForgot button, #gForgot input"); ok("password: Forgot password?'s buttons and box are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  await step(() => O.click('#gForgot [type="submit"]'));
  ok("password: Send the link says it's on its way if that email can use the map, and sends a link", !!(await until(async () => /If jo\.park@example\.com can use the map, the link is on its way/.test(await words(O, "gForgotMsg")))) && !!(await until(async () => (await mails("jo.park@example.com", "PASSWORD_RESET")).length === 1)), await words(O, "gForgotMsg"));
  await step(async () => { await O.fill("#gForgot [name=email]", "nobody@example.com"); await O.click('#gForgot [type="submit"]'); });
  ok("…an email with no password gets the same words and no link", !!(await until(async () => /If nobody@example\.com can use the map/.test(await words(O, "gForgotMsg")))) && !(await mails("nobody@example.com", "PASSWORD_RESET")).length, await words(O, "gForgotMsg"));
  const reset = (await mails("jo.park@example.com", "PASSWORD_RESET")).pop();
  ok("password: the link in the reset email sets a new password", !!reset && await openLink(reset.oobCode, { newPassword: PW2 }));
  await step(() => O.click('#gForgot [data-gate="signin"]'));
  ok("password: Back goes to the sign-in screen with the cursor on Forgot password?", await shown(O, "gSignInForm") && await O.evaluate(() => document.activeElement?.dataset.gate === "forgot"));
  await step(() => signInWith(O, "jo.park@example.com", PW));
  ok("…the old password no longer works", !!(await until(async () => /don't match/.test(await words(O, "gSignInMsg")))) && await locked(O), await words(O, "gSignInMsg"));
  await step(() => signInWith(O, "jo.park@example.com", PW2));
  ok("…and the new one opens the map", await opened(O) && !(await locked(O)));
  // Expected: the auth emulator's 400 for the wrong password (twice) and for Forgot password? with no account.
  const AUTH_400 = /status of 400 .* @ http:\/\/127\.0\.0\.1:9099\/identitytoolkit\.googleapis\.com\/v1\/accounts:(signInWithPassword|sendOobCode)\?/;
  ok("password: no errors on the computer", !out.errors.filter(e => !AUTH_400.test(e)).length, out.errors.slice(0, 3).join(" | "));
  await out.ctx.close();

  // On a phone: the screens fit, and a stranger who creates a password lands on the not-authorized page.
  const ph = await person(null, null, { ...devices["iPhone 13"] }, { signIn: false });
  const F = ph.page;
  await step(() => F.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));
  { const ts = await tapSizes(F, "#gSignIn button:not(#gDemoBtn), #gSignIn input"); ok("password: on a phone the sign-in screen's buttons, links and boxes are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  ok("password: on a phone the sign-in screen fits the width", await F.evaluate(() => { const b = document.querySelector(".gatebox").getBoundingClientRect(); return b.left >= 0 && b.right <= document.documentElement.clientWidth + 1; }));
  await F.screenshot({ path: SHOTS + "signin-phone.png" });
  // Offline: says so, nothing else happens.
  ph.page.__offline = true; await ph.ctx.setOffline(true);
  await step(() => signInWith(F, "jo.park@example.com", PW2));
  ok("password: signing in offline says signing in needs a connection", !!(await until(async () => /offline/i.test(await words(F, "gSignInMsg")))) && await locked(F), await words(F, "gSignInMsg"));
  await ph.ctx.setOffline(false); ph.page.__offline = false;
  await step(() => F.click('[data-gate="create"]'));
  await step(async () => { await F.fill("#gCreate [name=name]", "Eve Stranger"); await F.fill("#gCreate [name=email]", "eve.s@example.com"); await F.fill("#gCreate [name=password]", "strangers-pw"); await F.click('#gCreate [type="submit"]'); });
  await step(() => F.waitForSelector("#gVerify", { state: "visible", timeout: 10000 }));
  await F.screenshot({ path: SHOTS + "confirm-email-phone.png" });
  // Use a different account goes back to the sign-in screen; signing in again shows Confirm your email again.
  await step(() => F.click('#gVerify [data-gate="out"]'));
  ok("password: Use a different account on Confirm your email goes back to the sign-in screen", !!(await until(async () => await shown(F, "gSignInForm"))));
  await step(() => signInWith(F, "eve.s@example.com", "strangers-pw"));
  ok("…and signing in before confirming shows Confirm your email again", !!(await until(async () => await shown(F, "gVerify") && /eve\.s@example\.com/.test(await words(F, "gateMsg")))));
  const ev = (await mails("eve.s@example.com", "VERIFY_EMAIL")).pop();
  // The link opened in the mail app, then back to the map's tab: it checks by itself, no button pressed.
  await step(async () => { if (ev) await openLink(ev.oobCode); await F.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); });
  ok("password: a stranger who confirms the link and comes back to the tab lands on the not-authorized page", !!ev && !!(await F.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  // Expected: offline noise, and the database refusing the stranger (403 or permission-denied) before they're sent away.
  ok("password: no errors on the phone", !ph.errors.filter(e => !OFFLINE_NOISE.test(e) && !/status of 403 .* @ http:\/\/127\.0\.0\.1:8080\/|permission-denied|Missing or insufficient permissions/.test(e)).length, ph.errors.slice(0, 3).join(" | "));
  await ph.ctx.close();
  await disallow("jo.park@example.com");
}
await sectionClean("password sign-in (SU:5b)");
// ================= customer access (CV) =================
// An admin gives a customer contact access in Settings › Customer access; the contact signs in and sees only their
// customer's items (with weight and days stored), read-only, never the map, another customer or who moved what.
{
  const shown = (p, sel) => p.isVisible(sel).catch(() => false);
  const cv = { po: "", rack: null, flag: false, by: "Sam R.", t: Date.now(), addedBy: "sam@example.com", note: "Call Sam before moving", status: "needsSpot" };
  await put("items/cv1", { ...cv, code: codeFor(BLANK_START + 41), customer: "Acme Steel", job: "Riverside Lofts", damage: "Corner crushed", type: "pallet", l: 48, w: 40, h: 50, weight: 640, addedAt: Date.now() - 40 * 864e5 });
  await put("items/cv2", { ...cv, code: codeFor(BLANK_START + 42), customer: "acme  steel", job: "Harbor Point Tower", type: "box", l: 24, w: 18, h: 18, addedAt: Date.now() - 864e5 });
  await put("items/cv3", { ...cv, code: codeFor(BLANK_START + 43), customer: "Cortez Flooring", job: "Oak Street Clinic", type: "crate", l: 96, w: 48, h: 40, weight: 900, addedAt: Date.now() });
  await toSettings(sam.page);
  await until(() => sam.page.evaluate(() => { document.getElementById("cuPick").dispatchEvent(new FocusEvent("focus")); return [...document.querySelectorAll("#cuPick option")].some(o => o.value === "Cortez Flooring"); }));
  ok("customer access: the Customer access card shows on Settings for an admin", await shown(sam.page, "#custCard"));
  await sam.page.focus("#cuPick");
  const pick = await sam.page.evaluate(() => [...document.querySelectorAll("#cuPick option")].map(o => o.value).filter(Boolean));
  const chosen = pick.find(n => /^acme steel$/i.test(n)) || "";
  ok("…its customer list holds the customers with items in the warehouse, names differing only in spaces or capitals once", pick.filter(n => /^acme +steel$/i.test(n)).length === 1 && pick.includes("Cortez Flooring"), JSON.stringify(pick));
  await sam.page.fill("#cuEmail", "dana@example.com");
  await sam.page.selectOption("#cuPick", chosen).catch(() => {});
  await sam.page.click("#cuAdd");
  const link = await until(() => get("customers/dana@example.com"));
  ok("customer access: Give access saves the contact with the customer chosen", !!link && link.name === chosen, JSON.stringify(link));
  const view = await until(async () => { const v = link && (await get("views/" + link.view)); return v && v.count > 0 && v; });
  ok("…and that customer's list is saved for them", !!view && view.name === chosen);
  ok("…which holds the item rows only, no one who moved them and no place", !!view && view.items.every(r => !("by" in r) && !("rack" in r) && !("hist" in r)) && !/@example\.com/.test(JSON.stringify(view)));
  { const ts = await tapSizes(sam.page, "#custCard button, #custCard a.btn"); ok("customer access: its buttons are at least 44 px tall", tall44(ts) && ts.length >= 3, JSON.stringify(ts)); }
  {
    // Send invite (8A): by each contact, an email to them saying which customer's goods they can see.
    const h = await until(() => sam.page.getAttribute('#cuRows [data-cu="dana@example.com"] a[data-inv]', "href").catch(() => "")), u = h ? new URL(h) : null;
    ok("customer access: Send invite by the contact opens an email to them about their customer's goods, with the map's address (8A)",
      !!u && u.pathname === "dana@example.com" && (u.searchParams.get("body") || "").includes(`see ${chosen}'s goods`) && (u.searchParams.get("body") || "").includes(new URL(sam.page.url()).origin + "/"), h);
  }
  await toMap(sam.page);

  // The contact signs in on a phone: their page, not the map.
  const all = await list("items"), fold = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const mine = all.filter(i => fold(i.customer) === fold(chosen) && !i.shippedAt),
    theirsOnly = [...new Set(all.filter(i => fold(i.customer) !== fold(chosen)).map(i => i.job))].filter(j => j && !mine.some(m => m.job === j));
  // Who to contact (8A): the same Settings › Company line as the not-authorized page.
  const coWas = await get("meta/company");
  await put("meta/company", { ...coWas, contact: "Maria L., maria@example.com" });
  const cu = await person(null, null, { ...devices["iPhone 13"] }, { signIn: false });
  await cu.page.evaluate(() => window.__testSignIn("dana@example.com", "Dana Ruiz"));
  const opened = await cu.page.waitForFunction(() => window.__customer && window.__customer.ready && document.querySelector("#cuList li, #cuNone"), null, { timeout: 20000 }).then(() => true).catch(() => false);
  ok("customer access: the contact signs in and gets their customer's page", opened && /\S/.test(await cu.page.textContent("#cuName").catch(() => "")) && !(await shown(cu.page, "#scanTop")) && !(await shown(cu.page, "#q")));
  const pg = await cu.page.evaluate(() => ({ n: document.querySelectorAll(".culist li").length, text: document.getElementById("cust")?.innerText || "", tiles: document.getElementById("cuTiles")?.innerText || "" })).catch(() => ({ n: -1, text: "", tiles: "" }));
  ok("…with every item of that customer, as the report counts them", pg.n === Math.min(mine.length, 3000) && pg.tiles.includes(String(mine.length)), `${pg.n} rows, ${mine.length} in the database`);
  ok("…and weight shown (a total, and lbs or a dash on each item)", /Weight/.test(pg.tiles) && /lbs|—/.test(pg.text));
  ok("…and nothing of any other customer", theirsOnly.length > 0 && !theirsOnly.some(j => pg.text.includes(j)), theirsOnly.filter(j => pg.text.includes(j)).slice(0, 3).join(", "));
  ok("…and nobody's email or name from the warehouse, and no notes", !/sam@example|ana@example|Sam R|Ana T|Call Sam/.test(pg.text));
  ok("…an item still needing a spot shows Not put away yet", /Not put away yet/.test(pg.text));
  ok("…an item damaged on arrival says so, with what was damaged (7A)", /Damaged on arrival: Corner crushed/.test(pg.text));
  { const ts = await tapSizes(cu.page, "#cuNow .cutools button, #cuNow .cutools input, #cust .cuwho button, #cuLegal a"); ok("customer access: the customer page's buttons and box are at least 44 px tall on a phone", tall44(ts), JSON.stringify(ts)); }
  ok("customer access: the customer page links to the Terms of service and Privacy policy", (await shown(cu.page, '#cuLegal a[href="/terms.html"]')) && (await shown(cu.page, '#cuLegal a[href="/privacy.html"]')));
  ok("customer access: the customer page fits a phone's width", await cu.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  ok("customer access: the page says who to contact, as an admin saved it in Settings › Company (8A)", !!(await until(async () => (await shown(cu.page, "#cuContact")) && (await cu.page.textContent("#cuContact")) === "Questions? Contact Maria L., maria@example.com.")), await cu.page.textContent("#cuContact").catch(() => ""));
  if (coWas) await put("meta/company", coWas); else await remove("meta/company");
  await cu.page.screenshot({ path: SHOTS + "customer-phone.png" });
  // Search: finds by job; nothing of anyone else even when searched for.
  if (mine[0]) await cu.page.fill("#cuQ", mine[0].job);
  ok("customer access: search finds their item by job", !!mine[0] && (await cu.page.textContent("#cuList")).includes(mine[0].job));
  if (theirsOnly[0]) await cu.page.fill("#cuQ", theirsOnly[0]);
  ok("…and another customer's job finds nothing", !!theirsOnly[0] && /Nothing matches/.test(await cu.page.textContent("#cuList")));
  // Customer requests (CR, ADR 0020): the contact ticks two items and sends them with a note; a worker sees it at the
  // top of the pick list and adds it; the items are on the list "Requested by" the customer; the contact sees it.
  await cu.page.fill("#cuQ", "");
  const plWas = await get("meta/picklist");
  const ticks = (await cu.page.$$eval(".culist [data-tick]", xs => xs.map(x => x.dataset.tick))).slice(0, 2);
  for (const c of ticks) await cu.page.click(`.culist .cutick:has([data-tick="${c}"])`);
  await cu.page.fill("#cuNote", "Monday morning please");
  await cu.page.locator("#cuAsk").screenshot({ path: SHOTS + "customer-send-bar-phone.png" });
  { const ts = await tapSizes(cu.page, ".culist .cutick, #cuAsk button, #cuAsk input, #cuAll"); ok("customer requests: the ticks, Tick all shown and the send bar are at least 44 px on a phone", ts.length >= 5 && tall44(ts) && big44(ts.filter(t => t.what === "cutick")), JSON.stringify(ts)); }
  await cu.page.click("#cuSend");
  const sent = await until(async () => (await list("requests")).find(r => r.view === link.view));
  ok("customer requests: ticking two items and Send request saves one request with them and the note, from the contact",
    !!sent && ticks.length === 2 && JSON.stringify([...sent.codes].sort()) === JSON.stringify([...ticks].sort()) && sent.note === "Monday morning please" && sent.by === "dana@example.com" && sent.status === "open", JSON.stringify(sent));
  ok("…and both show Requested on their page, under Your requests too, with no tick left to send again",
    !!(await until(() => cu.page.evaluate(t => t.every(c => !document.querySelector(`[data-tick="${c}"]`) && /Requested/.test(document.querySelector(`.culist li[data-code="${c}"]`)?.innerText || "")) && /Requested/.test(document.getElementById("cuReqs").innerText) && document.getElementById("cuAsk").hidden, ticks))));
  { const rq = await cu.page.textContent("#cuReqList li").catch(() => "");
    ok("customer requests (UX 12): the request under Your requests lists both items by label and job, and says what comes next", ticks.length === 2 && ticks.every(c => { const m = mine.find(x => x.code === c); return !!m && rq.includes(`${c.slice(2)} · ${m.job}`); }) && /add these to their next pick list/.test(rq), rq); }
  await toMap(ana.page);
  ok("customer requests: a worker's Pick list button says a request came in", !!(await until(async () => /1 request/.test(await ana.page.textContent("#pickOv")))));
  await ana.page.click("#pickOv"); // the overview's own request line went in UI review R1: the button's count says it
  ok("…and the pick list shows it at the top: who, the note and both items", !!(await until(async () => { const t = await ana.page.textContent("#pickBody .reqs").catch(() => ""); return new RegExp(`${chosen}\\s*asked for 2 items`, "i").test(t) && t.includes("Monday morning please") && ticks.every(c => t.includes(c.slice(2))); })));
  await ana.page.click('#pickBody [data-rq="add"]');
  const ids = mine.filter(m => ticks.includes(m.code)).map(m => m.id);
  ok("customer requests: Add to pick list puts both items on the shared list, each Requested by the customer",
    !!(await until(async () => { const d = await get("meta/picklist"); return d && ids.every(id => d.ids.includes(id) && d.asked && d.asked[id] === chosen); })), JSON.stringify(await get("meta/picklist")));
  ok("…shown on the list with the tag, and the request marked added (not who did it: the customer reads it)",
    (await ana.page.locator("#pickBody .ctlist .reqtag").count()) === 2 && !(await shown(ana.page, "#pickBody .reqs")) && !!(await until(async () => { const r = await get("requests/" + sent.id); return r && r.status === "added" && !("doneBy" in r); })));
  const tagOf = c => cu.page.evaluate(c => document.querySelector(`.culist li[data-code="${c}"] .cureq`)?.textContent || "", c);
  ok("…and the contact's page says Accepted, and On the pick list on both items",
    !!(await until(async () => /Accepted/.test(await cu.page.textContent("#cuReqs")) && (await tagOf(ticks[0])) === "On the pick list" && (await tagOf(ticks[1])) === "On the pick list")));
  // QA wave 3: an item staff take off the list stops saying On the pick list (its row says, not the request), and can
  // be asked for again; the other still says it.
  await ana.page.click(`#pickBody [data-pk="rm"][data-id="${ids[0]}"]`).catch(() => {});
  ok("customer requests: an item taken off the pick list stops saying On the pick list on the contact's page, and can be ticked again",
    !!(await until(async () => (await tagOf(ticks[0])) === "" && (await cu.page.$(`.culist [data-tick="${ticks[0]}"]`)) !== null)) && (await tagOf(ticks[1])) === "On the pick list");
  // A request whose items have all shipped since: Mark as already shipped (not only Dismiss), and the customer sees it.
  const gone = codeFor(BLANK_START + 44);
  await put("items/cv4", { ...cv, code: gone, customer: chosen, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10, addedAt: Date.now() - 864e5, status: "shipped", shippedAt: Date.now() });
  await put("requests/crShip", { view: link.view, name: chosen, by: "dana@example.com", codes: [gone], note: "", status: "open", at: new Date() });
  const shipBtn = await until(() => shown(ana.page, '#pickBody [data-rq="shipped"]'));
  ok("customer requests: a request whose items have all shipped offers Mark as already shipped instead of Add to pick list",
    !!shipBtn && !(await shown(ana.page, '#pickBody .req:has([data-rq="shipped"]) [data-rq="add"]')) && /Already shipped/.test(await ana.page.textContent("#pickBody .reqs")));
  await ana.page.locator('#pickBody .req:has([data-rq="shipped"])').screenshot({ path: SHOTS + "request-already-shipped.png" }).catch(() => {});
  await ana.page.click('#pickBody [data-rq="shipped"]').catch(() => {});
  ok("…which marks it shipped, and the customer sees Already shipped",
    !!(await until(async () => (await get("requests/crShip"))?.status === "shipped")) && !!(await until(async () => /Already shipped/.test(await cu.page.textContent("#cuReqs")))));
  await cu.page.locator("#cuReqs").screenshot({ path: SHOTS + "customer-requests-phone.png" }).catch(() => {});
  // Dismiss is asked once more; the customer then sees Not taken.
  await put("requests/crDis", { view: link.view, name: chosen, by: "dana@example.com", codes: [ticks[0]], note: "", status: "open", at: new Date() });
  await until(() => shown(ana.page, '#pickBody [data-rq="ask"]'));
  { const ts = await tapSizes(ana.page, "#pickBody .req button"); ok("customer requests: a request's buttons on the pick list are at least 44 px tall", ts.length >= 2 && tall44(ts), JSON.stringify(ts)); }
  await ana.page.click('#pickBody [data-rq="ask"]');
  const asked = await shown(ana.page, '#pickBody [data-rq="dismiss"]') && (await get("requests/crDis")).status === "open";
  await ana.page.click('#pickBody [data-rq="dismiss"]').catch(() => {});
  ok("customer requests: Dismiss asks once more, then marks it dismissed, and the customer sees Not taken",
    asked && !!(await until(async () => (await get("requests/crDis"))?.status === "dismissed")) && !!(await until(async () => /Not taken/.test(await cu.page.textContent("#cuReqs")))));
  await ana.page.click('#pick [data-close="pick"]');
  await put("meta/picklist", plWas || { ids: [], picked: [] });
  // Shipped history (6B): the Shipped tab lists their customer's copies of the shipping record, newest first: when,
  // dock, packing slip, the items; never who shipped or where from. (The emulator test saves them through a worker's ship.)
  const leftCode = codeFor(BLANK_START + 45);
  await put("shipments/csOld", { at: Date.now() - 40 * 864e5, dock: 1, by: "Sam R.", email: "sam@example.com", customer: chosen, view: link.view, items: [{ id: "x", code: gone, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10, from: "Floor A" }], saved: new Date() });
  await put(`views/${link.view}/shipped/csOld`, { at: Date.now() - 40 * 864e5, dock: 1, slip: "PS-20261107-002", items: [{ code: gone, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10 }], saved: new Date() });
  await cu.page.click("#cuTabShip");
  ok("shipped history: the Shipped tab lists a shipment: when, which dock, how many and its packing slip number",
    !!(await until(async () => { const t = await cu.page.textContent("#cuShipList").catch(() => ""); return /Dock 1 · 1 item/.test(t) && t.includes("PS-20261107-002") && t.includes("Shipped Job") && t.includes(gone.slice(2)); })) && (await shown(cu.page, "#cuShip")) && !(await shown(cu.page, "#cuNow")));
  await put("shipments/csNew", { at: Date.now(), dock: 3, by: "Ana T.", email: "ana@example.com", customer: chosen, view: link.view, items: [{ id: "y", code: leftCode, job: "Riverside Lofts", type: "pallet", l: 48, w: 40, h: 50, weight: 640, c1: "BOL-9", from: "Aisle A" }], saved: new Date() });
  await put(`views/${link.view}/shipped/csNew`, { at: Date.now(), dock: 3, items: [{ code: leftCode, job: "Riverside Lofts", type: "pallet", l: 48, w: 40, h: 50, weight: 640 }], saved: new Date() });
  ok("…a new shipment shows at the top while the page is open, and nothing says who shipped it or where from",
    !!(await until(async () => /Dock 3/.test(await cu.page.textContent("#cuShipList .cushp:first-child").catch(() => "")))) && !/Sam R|Ana T|@example|Aisle A|Floor A|BOL-9/.test(await cu.page.textContent("#cuShip")));
  await cu.page.fill("#cuSQ", gone.slice(2));
  ok("shipped history: searching a label keeps only the shipment it left in", (await cu.page.locator("#cuShipList .cushp").count()) === 1 && /Dock 1/.test(await cu.page.textContent("#cuShipList")));
  await cu.page.fill("#cuSQ", "");
  { const ts = await tapSizes(cu.page, "#cust .cutabs button, #cuShip input"); ok("shipped history: the tabs and the search box are at least 44 px tall on a phone", ts.length >= 3 && tall44(ts), JSON.stringify(ts)); }
  ok("shipped history: the Shipped tab fits a phone's width", await cu.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  await cu.page.screenshot({ path: SHOTS + "customer-shipped-phone.png", fullPage: true }).catch(() => {});
  { const vp = cu.page.viewportSize(); await cu.page.setViewportSize({ width: 1280, height: 900 }); await cu.page.locator("#cuShip").screenshot({ path: SHOTS + "customer-shipped-desktop.png" }).catch(() => {}); await cu.page.setViewportSize(vp); }
  await cu.page.click("#cuTabNow");
  ok("…and In storage brings their list back", (await shown(cu.page, "#cuNow")) && !(await shown(cu.page, "#cuShip")));
  // Access taken away while the page is open: it goes, and they land on the not-authorized page.
  await toSettings(sam.page);
  await until(() => sam.page.$('#cuRows [data-cu="dana@example.com"] [data-cuact="remove"]'));
  await sam.page.click('#cuRows [data-cu="dana@example.com"] [data-cuact="remove"]').catch(() => {});
  await sam.page.click('#cuRows [data-cuact="yes"]').catch(() => {});
  ok("customer access: Remove takes the contact off", !!(await until(async () => (await get("customers/dana@example.com")) === null)));
  ok("…and their open page goes to the not-authorized page", !!(await cu.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  for (const id of ["cv1", "cv2", "cv3", "cv4"]) await remove("items/" + id).catch(() => {});
  for (const id of ["csOld", "csNew"]) { await remove(`views/${link.view}/shipped/${id}`).catch(() => {}); await remove("shipments/" + id).catch(() => {}); }
  ok("customer access: no errors on the customer's phone", !cu.errors.filter(e => !/status of 403 .* @ http:\/\/127\.0\.0\.1:8080\/|permission-denied|Missing or insufficient permissions/.test(e)).length, cu.errors.slice(0, 3).join(" | "));
  await cu.ctx.close();
}
await sectionClean("customer access (CV)");
// ================= offline =================
await ana.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
ok("the app is installed for offline use (service worker in control)", await ana.page.evaluate(() => !!navigator.serviceWorker.controller));
ana.page.__offline = true;
await ana.ctx.setOffline(true);
ok("offline: the pill says Offline within a second", !!(await until(async () => (await ana.page.isVisible("#net")) && (await ana.page.textContent("#net")) === "Offline", 1000)), await ana.page.textContent("#net"));
const it2 = seeded[30][1], it2Id = seeded[30][0].split("/")[1];
await openScan(ana.page);
const dest2 = roomy(await list("items"), [dest.key], it2.rack + it2.side);
await typeCode(ana.page, it2.code); await typeCode(ana.page, dest2.code);
await closeScan(ana.page);
ok("offline: the pill says changes are waiting", !!(await until(async () => /Offline · 1 waiting/.test(await ana.page.textContent("#net")) && await ana.page.isVisible("#net"))));
await ana.page.screenshot({ path: SHOTS + "phone-offline.png" });
ok("offline: nothing reached the database yet", (await get("items/" + it2Id)).level === it2.level);
// Reload while offline: the saved copy of the page and the data open.
await ana.page.reload();
await ana.page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
ok("offline: the map opens again after a reload", await ana.page.evaluate(() => !!(window.__app && window.__app.ready)) && await ana.page.isHidden("#gate"));
ok("offline: it still shows the warehouse and the waiting move", (await tiles(ana.page)).includes("items on racks") && (await search(ana.page, it2.job.replace("Job ", ""))).includes(dest2.name));
await clearSearch(ana.page);
// Export to Excel offline, after the reload: the file maker is loaded only when pressed. This is Ana's first
// export, so it comes from the copy the app saved when it was installed, not one saved by an earlier export.
{
  let x = null;
  try { x = await exportXlsx(ana.page); } catch (e) { console.log("    offline export: " + e.message); }
  const rows = x && x.sheet("Items"), row = rows && rows.find(r => r[4] === it2.code);
  ok("offline: Export to Excel still downloads the file, with the waiting move in it", !!row && row[rows[0].indexOf("Aisle")] === dest2.letter, JSON.stringify([row, dest2.letter]));
}
await ana.ctx.setOffline(false);
ok("back online: the pill says Back online", !!(await until(async () => /^Back online$/.test(await ana.page.textContent("#net")) && (await ana.page.getAttribute("#net", "class")).includes("on") && await ana.page.isVisible("#net"), 3000)), await ana.page.textContent("#net"));
ok("…and a screen reader hears it", !!(await until(async () => /back online/i.test(await ana.page.textContent("#netLive")), 3000)));
await ana.page.screenshot({ path: SHOTS + "phone-back-online.png" });
ok("back online: the waiting move is sent", !!(await until(async () => { const d = await get("items/" + it2Id); return d.rack === dest2.rack && d.side === dest2.side && d.level === dest2.level && d; }, 20000)));
ok("back online: the pill goes away", !!(await until(async () => await ana.page.isHidden("#net"), 20000)), await ana.page.evaluate(() => { const n = document.querySelector("#net"); return JSON.stringify({ text: n.textContent, hidden: n.hidden, title: n.title, online: navigator.onLine, dbg: window.__netDbg }); }));
ok("back online: a screen reader hears the change was sent", !!(await until(async () => /1 change sent/.test(await ana.page.textContent("#netLive")), 5000)), await ana.page.textContent("#netLive"));
ok("back online: the other person sees it", !!(await until(async () => (await search(sam.page, it2.job.replace("Job ", ""))).includes(dest2.name), 10000)));
ana.page.__offline = false;
await clearSearch(sam.page);

await sectionClean("offline");
// ================= installable app and updates =================
{
  // Phones must always ask for the newest page and worker, or a deploy never reaches them; built files never change.
  const asset = readdirSync(join(DIST, "assets")).find(f => f.endsWith(".js"));
  const cc = async u => (await fetch(BASE + u)).headers.get("cache-control") || "";
  for (const u of ["", "index.html", "sw.js", "manifest.webmanifest"]) ok(`/${u} is checked for a new version on every visit`, /no-cache/.test(await cc(u)), await cc(u));
  ok("built files are kept for a year", /immutable/.test(await cc("assets/" + asset)));
}
{
  const cdp = await ana.ctx.newCDPSession(ana.page);
  const inst = await cdp.send("Page.getInstallabilityErrors").catch(e => ({ installabilityErrors: [{ errorId: e.message }] }));
  ok("Chrome finds nothing stopping an install", inst.installabilityErrors.length === 0, JSON.stringify(inst.installabilityErrors));
  const man = await (await fetch(BASE + "manifest.webmanifest")).json();
  ok("the manifest has a name, a start page and 192 and 512 px icons", man.name && man.start_url === "/" && man.display === "standalone" && ["192x192", "512x512"].every(s => man.icons.some(i => i.sizes === s)));
  for (const i of man.icons) ok(`icon ${i.src} is served`, (await fetch(BASE + i.src.slice(1))).ok);
  // What's new (8C): a phone that started on this version saw no card; pretend the new version adds the newest entry.
  ok("what's new: a phone opening the map for the first time shows no What's new card", (await sam.page.isVisible("#ov")) && !(await sam.page.locator("#newsCard").count()) && (await sam.page.evaluate(() => localStorage.getItem("wm-news"))) === String(WHATS_NEW[0].n));
  await ana.page.evaluate(n => localStorage.setItem("wm-news", String(n)), WHATS_NEW[0].n - 1);
  // A new deploy: the phone offers the update, and taking it reloads into the new version.
  swExtra = "\n// deploy 2\n";
  await ana.page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  const offered = await until(async () => await ana.page.isVisible("#updbar"), 15000);
  ok("a new version is offered with one tap", !!offered);
  const nav = ana.page.waitForEvent("framenavigated", { timeout: 15000 }).catch(() => null);
  if (offered) await ana.page.click("#updbar");
  ok("tapping it reloads into the new version", !!(await nav) && !!(await until(async () => (await ana.page.evaluate(async () => { const r = await fetch("/sw.js"); return r.text(); })).includes("deploy 2"))));
  await ana.page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
  ok("the map works after the update", await ana.page.evaluate(() => !!(window.__app && window.__app.ready)));
  {
    const A = ana.page, card = await until(async () => await A.isVisible("#newsCard"), 5000);
    const lines = await A.locator("#newsCard li").allTextContents();
    ok("what's new: after the update, a What's new card lists the new version's lines", !!card && JSON.stringify(lines) === JSON.stringify(WHATS_NEW[0].map), JSON.stringify(lines));
    const [cb, fb] = await A.evaluate(() => ["newsCard", "scanFab"].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
    ok("what's new: on a phone it sits above the Scan button, and Got it is at least 44 px tall", cb.bottom <= fb.top + 1 && big44(await tapSizes(A, "#newsOk")), JSON.stringify([cb, fb]));
    if (card) await A.click("#newsOk");
    ok("what's new: Got it closes it", !!card && !(await A.locator("#newsCard").count()));
    await A.reload(); await A.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
    ok("what's new: it is shown once per phone: not again after a reload", !!card && (await A.isVisible("#ov")) && !(await A.locator("#newsCard").count()));
  }
  const sw = await (await fetch(BASE + "sw.js")).text();
  ok("the service worker never caches database or sign-in traffic", !/firestore|googleapis\.com\/identity|securetoken/.test(sw) && /u\.origin === location\.origin/.test(sw));
  ok("the page itself is always fetched fresh when online", /r\.mode === "navigate"\) \{ e\.respondWith\(page\(r\)\)/.test(sw) && /async function page\(r\) \{\s*try \{\s*const res = await fetch\(r\)/.test(sw));
}

await sectionClean("installable app and updates");
// ================= quick rack drawing =================
{
  const p = sam.page;
  await p.evaluate(() => { const g = document.querySelector('#planwrap .face[data-face="R1e"]'); g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })); });
  await p.waitForTimeout(100);
  const pre = await p.evaluate(() => document.querySelectorAll("#scroller .it").length);
  ok("pressing a rack side draws it before the click", pre > 0);
  await p.evaluate(() => document.querySelector('#planwrap .face[data-face="R1e"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await p.waitForSelector("#av:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent);
  const onFace = (await list("items")).filter(i => i.rack === "R1" && i.side === "e" && i.status === "stored");
  const drawn = await p.evaluate(() => document.querySelectorAll("#scroller .it").length);
  ok("only the part of the rack near the screen is drawn", drawn > 0 && drawn < onFace.length, `${drawn} of ${onFace.length}`);
  const far = onFace.slice().sort((a, b) => a.at - b.at)[0];  // nearest the back wall: far from the front, where the view starts
  ok("an item at the far end isn't drawn yet", !(await p.locator(`#scroller .it[data-id="${far.id}"]`).count()));
  await p.evaluate(async () => { const s = document.querySelector("#scroller"), dir = s.scrollLeft > 10 ? -1 : 1; for (let k = 0; k < 80; k++) { s.scrollLeft += dir * 60; await new Promise(r => requestAnimationFrame(r)); } });
  await p.waitForTimeout(200);
  ok("scrolling to it draws it", (await p.locator(`#scroller .it[data-id="${far.id}"]`).count()) === 1);
  // Every item whose spot is on screen right now must be drawn: compare with the database.
  const gap = await p.evaluate(items => {
    const s = document.querySelector("#scroller"), svg = s.querySelector("svg"), m = svg.getScreenCTM(), r = s.getBoundingClientRect();
    const sx = Number(svg.getAttribute("width")) / svg.viewBox.baseVal.width || 1, padL = 28, S = (svg.viewBox.baseVal.width - 56) / 1440;
    const missing = [];
    for (const it of items) { const d = 1440 - it.at - Math.min(it.l, it.w), x = m.a * (padL + d * S) + m.e, w = m.a * Math.min(it.l, it.w) * S;
      if (x + w > r.left + 4 && x < r.right - 4 && !s.querySelector(`.it[data-id="${it.id}"]`)) missing.push(it.id); }
    return missing;
  }, onFace);
  ok("whatever is on screen is drawn (no gaps while scrolling)", gap.length === 0, gap.join(","));
  // Search for an item far along another rack: the view opens on it, drawn and centred.
  const target = (await list("items")).filter(i => i.rack === "R3" && i.side === "w" && i.status === "stored").sort((a, b) => a.at - b.at)[1];
  await p.click("#back"); await p.waitForSelector("#av[hidden]", { state: "attached" });
  await p.fill("#q", target.job.replace("Job ", "")); await p.waitForTimeout(250);
  await p.click(`#rlist [data-item="${target.id}"]`, { timeout: 5000 }).catch(e => console.log("   (result click: " + e.message.split("\n")[0] + ")"));
  await p.waitForSelector("#av:not([hidden])", { timeout: 8000 }).catch(() => {}); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(400);
  const box = { inView: await itemInView(p, target.id) };
  ok("a found item far along the rack is drawn and in view", box && box.inView, JSON.stringify(box) + " " + await p.textContent("#avTitle") + " / " + target.job + " " + target.rack + target.side + " res:" + (await p.textContent("#res")).slice(0, 200));
  if (await p.isVisible("#av")) { await p.click("#back"); await p.waitForSelector("#ov:not([hidden])"); }
}

await sectionClean("quick rack drawing");
// ================= layout on desktop, phone and sideways =================
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["iPhone 13"]], ["sideways", devices["iPhone 13 landscape"]]]) {
  const v = await person("sam@example.com", "Sam Rivera", opts);
  const p = v.page;
  const bad = await p.evaluate(() => {
    const out = [], W = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > W + 1) out.push("page scrolls sideways");
    for (const el of document.querySelectorAll("header.top > *, header.top button")) {
      const b = el.getBoundingClientRect(); if (!b.width) continue;
      if (b.left < -1 || b.right > W + 1) out.push("off screen: " + (el.id || el.className || el.tagName));
    }
    // Header buttons must not sit on top of each other.
    const hs = [...document.querySelectorAll("header.top > *")].filter(e => e.getBoundingClientRect().width);
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const a = hs[i].getBoundingClientRect(), b = hs[j].getBoundingClientRect();
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push("overlap: " + (hs[i].id || hs[i].className) + " / " + (hs[j].id || hs[j].className));
    }
    return out;
  });
  ok(`${name}: nothing off screen or overlapping in the header`, bad.length === 0, bad.join("; "));
  // Who is signed in: name and email on a desktop, name when sideways, initials on an upright phone; the menu has the full email.
  const shown = await p.evaluate(() => { const vis = id => !!document.getElementById(id).offsetParent && document.getElementById(id).getBoundingClientRect().width > 0;
    return { acct: vis("acct"), ini: document.getElementById("acctIn").textContent, name: vis("acctName") && document.getElementById("acctName").textContent, mail: vis("acctMail") && document.getElementById("acctMail").textContent, h: document.getElementById("acct").getBoundingClientRect().height }; });
  const want = { desktop: s => s.name === "Sam R." && s.mail === "sam@example.com", sideways: s => s.name === "Sam R." && !s.mail, phone: s => s.ini === "SR" && !s.name && !s.mail };
  const acct = await tapSizes(p, "#acct");
  ok(`${name}: the header shows who is signed in`, shown.acct && tall44(acct) && want[name](shown), JSON.stringify({ shown, acct }));
  const fitsMenu = () => p.evaluate(() => { const m = document.getElementById("acctMenu"), r = m.getBoundingClientRect(), W = document.documentElement.clientWidth; return { open: !m.hidden, mail: document.getElementById("acctFull").textContent, fits: r.left >= 0 && r.right <= W + 1 && r.width > 0, expanded: document.getElementById("acct").getAttribute("aria-expanded") }; });
  await p.click("#acct");
  const menu = await fitsMenu();
  ok(`${name}: the account menu shows the full email and fits`, menu.open && menu.mail === "sam@example.com" && menu.fits && menu.expanded === "true", JSON.stringify(menu));
  if (name === "phone") {
    // A wide company logo (GK's) on a 412 px phone: Aa, Lights and the account button stay on the logo's row (header B;
    // the account button used to wrap to a second row, where its menu went off the left), and the menu fits.
    await p.keyboard.press("Escape");
    const was = p.viewportSize();
    await p.setViewportSize({ width: 412, height: 915 }); // Pixel 7, as GK's phones: at 360 px the worded buttons happen to fit
    // The logo saved as an admin would (the app shows it from the database), then put back as it was.
    const co = await get("meta/company");
    const logo = await p.evaluate(() => { const c = document.createElement("canvas"); c.width = 480; c.height = 160; const x = c.getContext("2d"); x.fillStyle = "#c00"; x.fillRect(0, 0, 480, 160); return c.toDataURL("image/png"); });
    await put("meta/company", { ...(co || {}), logo });
    await p.waitForFunction(() => document.getElementById("brandLogo").naturalWidth > 0 && !document.getElementById("brandLogo").hidden, null, { timeout: 8000 }).catch(() => {});
    await openList(p); // the search list open too: the account menu closes it (it stayed open over Settings)
    await p.click("#acct");
    const row = await p.evaluate(() => ["brandLogo", "lightBtn", "acct"].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top + document.getElementById(id).getBoundingClientRect().height / 2)));
    const wrapped = { ...(await fitsMenu()), list: await p.isVisible("#res"), row, oneRow: Math.max(...row) - Math.min(...row) <= 4 };
    ok("phone: with a wide logo, the light button and the account button share the logo's row, the account menu fits, and opening it closes the search list", wrapped.open && wrapped.fits && !wrapped.list && wrapped.oneRow, JSON.stringify(wrapped));
    await put("meta/company", co || {});
    await p.setViewportSize(was);
  }
  if (name === "phone") await p.screenshot({ path: SHOTS + "account-menu-phone.png" });
  await p.keyboard.press("Escape");
  ok(`${name}: Escape closes the account menu`, await p.isHidden("#acctMenu"));
  // With the offline pill showing too.
  v.page.__offline = true; await v.ctx.setOffline(true);
  await until(async () => await p.isVisible("#net"), 8000);
  const bad2 = await p.evaluate(() => { const W = document.documentElement.clientWidth, n = document.querySelector("#net").getBoundingClientRect(); return document.documentElement.scrollWidth > W + 1 || n.right > W + 1 || n.left < 0; });
  ok(`${name}: the offline pill fits`, await p.isVisible("#net") && !bad2);
  await p.screenshot({ path: SHOTS + `overview-${name}.png` });
  await p.evaluate(() => scrollTo(0, 600));
  await p.click("#acct"); // sideways the header scrolls with the page, so this brings the page to the top first
  const y0 = await p.evaluate(() => scrollY);
  await p.click("#acctSettings");
  await p.waitForSelector("#settings:not([hidden])", { timeout: 5000 }).catch(() => {});
  await p.waitForSelector("#settings:not(.pg-in)", { timeout: 2000 }).catch(() => {}); // once it has slid in (src/transitions.js)
  const placed = await p.evaluate(() => { const s = document.getElementById("settings").getBoundingClientRect(), h = document.querySelector("header.top").getBoundingClientRect(), b = document.getElementById("setBack").getBoundingClientRect(); return { gap: Math.round(s.top - h.bottom), headerTop: Math.round(h.top), back: Math.round(b.top), bottom: Math.round(innerHeight - s.bottom) }; }).catch(e => ({ err: e.message }));
  ok(`${name}: opened with the map scrolled down, Settings sits right under the header, which shows, with ‹ Map on screen`, placed.gap === 0 && placed.headerTop === 0 && placed.back >= 0 && placed.bottom === 0, JSON.stringify(placed));
  const offS = await p.evaluate(() => { const W = document.documentElement.clientWidth, out = []; for (const el of document.querySelectorAll("#settings button, #settings p, #settings input, #settings h3")) { const b = el.getBoundingClientRect(); if (b.width && (b.left < -1 || b.right > W + 1)) out.push(el.id || el.textContent.trim().slice(0, 20)); } return out; }).catch(e => [e.message]);
  ok(`${name}: nothing on Settings goes off screen (offline too)`, offS.length === 0, offS.join("; "));
  await p.screenshot({ path: SHOTS + `settings-${name}.png` });
  await toMap(p);
  ok(`${name}: ‹ Map puts the map back where it was scrolled`, Math.abs((await p.evaluate(() => scrollY)) - y0) <= 2, `${y0} → ${await p.evaluate(() => scrollY)}`);
  await v.ctx.setOffline(false); v.page.__offline = false;
  if (name === "phone") {
    // QA item 17: this browser has no camera; the scanner says so and offers no Light (torch) button beside it.
    await p.click("#scanFab"); await p.waitForSelector("#scan:not([hidden])");
    await until(async () => /No camera found/.test(await p.textContent("#camNote")), 5000);
    const cam = { open: await p.isVisible("#scan"), note: await p.textContent("#camNote"), light: await p.isVisible("#torch") };
    ok("phone: with no camera, the scanner says so and shows no Light button", cam.open && /No camera found/.test(cam.note) && !cam.light, JSON.stringify(cam));
    await p.click("#scanClose");
  }
  await p.evaluate(() => document.querySelector('#planwrap .face[data-face="R2w"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await p.waitForSelector("#av:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(300);
  await p.screenshot({ path: SHOTS + `aisle-${name}.png` });
  // QA item 5: on a phone the item's details sit under the aisle drawing. An item tapped in the aisle, or opened from
  // search, brings them up under the header: its name, where it is and (phone) its Move button on screen, clear of the Scan
  // bar; the buttons sit above History so Move doesn't end up below it. A desktop doesn't scroll.
  const sideShown = () => p.evaluate(() => {
    const h = document.querySelector("#side h3"), mv = document.querySelector('#side [data-act="move"]'), dd = document.querySelector("#side .dl dd"), fab = document.querySelector(".fabbar");
    if (!h || !mv || !dd) return { title: null };
    const top = Math.max(0, document.querySelector("header.top").getBoundingClientRect().bottom), bot = fab.getClientRects().length ? fab.getBoundingClientRect().top : innerHeight;
    const on = e => { const r = e.getBoundingClientRect(); return r.top >= top - 1 && r.bottom <= bot + 1; };
    return { title: h.textContent, y: Math.round(scrollY), onScreen: on(h) && on(dd), move: on(mv) };
  });
  // An item on screen, not under a word or the Scan bar: tapped where a finger would be.
  const tapAt = await p.evaluate(() => { const sc = document.getElementById("scroller").getBoundingClientRect(); for (const g of document.querySelectorAll("#scroller .it")) { let r = g.getBoundingClientRect(); if (r.left < sc.left + 4 || r.right > sc.right - 4) continue; if (r.top < 0 || r.bottom > innerHeight - 80) { scrollBy(0, r.top + r.height / 2 - innerHeight * 0.4); r = g.getBoundingClientRect(); } const x = r.left + r.width / 2, y = r.top + r.height / 2; if (document.elementFromPoint(x, y)?.closest(".it") === g) return { id: g.dataset.id, x, y }; } return null; });
  const y0a = Math.round(await p.evaluate(() => scrollY));
  if (tapAt) { if (opts.hasTouch) await p.touchscreen.tap(tapAt.x, tapAt.y); else await p.mouse.click(tapAt.x, tapAt.y); }
  await p.waitForTimeout(900);
  const tapped = { tapAt, y0: y0a, ...(await sideShown()) };
  const found = (await list("items")).find(i => i.rack === "R4" && i.status === "stored" && /^Job \d+$/.test(i.job || ""));
  await p.click("#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(300);
  await p.evaluate(() => scrollTo(0, 0));
  await openList(p); await p.locator("#q").pressSequentially(found.job.replace("Job ", ""));
  await p.click(`#rlist [data-item="${found.id}"]`, { timeout: 5000 }).catch(() => {});
  await p.waitForSelector("#av:not([hidden])", { timeout: 8000 }).catch(() => {}); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(900);
  const searched = await sideShown();
  const details = [tapped.title && tapped.onScreen && searched.title === found.job && searched.onScreen && (name !== "desktop" || (tapped.y === tapped.y0 && searched.y === 0)) && (name !== "phone" || (tapped.move && searched.move)), JSON.stringify({ tapped, searched, want: found.job })];
  if (name === "phone") ok("phone: an item tapped in the aisle or opened from search shows its details and Move button on screen", ...details);
  else if (name === "sideways") ok("sideways: an item tapped in the aisle or opened from search shows its details on screen", ...details);
  else ok("desktop: an item tapped in the aisle or opened from search shows its details beside it, with no scrolling", ...details);
  if (name === "phone") await p.screenshot({ path: SHOTS + "item-details-phone.png" });
  await p.fill("#q", "");
  if (name === "desktop") {
    await p.screenshot({ path: SHOTS + "account-desktop.png", clip: { x: 0, y: 0, width: 1280, height: 80 } });
    await p.click("#acct"); await p.click('#acctMenu [data-acct="out"]');
    ok("Sign out from the account menu goes back to the sign-in screen", !!(await until(async () => (await p.isVisible("#gateBtn")) && /Sign in/.test(await p.textContent("#gateBtn")), 10000)));
  }
  ok(`${name}: no errors in the console`, v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

// A 320 px phone, the smallest still in use (visual sweep, 2026-12-14): a dialog's title isn't cut ("Coun"), the
// editor's long button stays on screen, and the update prompt never sits on the Scan button, even with items in hand.
{
  const v = await person("sam@example.com", "Sam Rivera", { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  const p = v.page, step = f => f().catch(e => console.log("    320 step: " + String(e.message).split("\n")[0]));
  const cut = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).filter(e => { const b = e.getBoundingClientRect(); return b.left < -1 || b.right > document.documentElement.clientWidth + 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.textContent.trim().slice(0, 30)), sel).catch(e => [e.message]);
  await step(async () => { await p.click("#countOv"); await p.waitForSelector("#count:not([hidden])"); });
  const count = await cut("#count .scanhead h2, #count .scanhead .btn");
  await step(() => p.click('#count [data-close="count"]'));
  await step(async () => { await p.click("#editPlan"); await p.waitForSelector("#edbar:not([hidden])"); });
  const ed = await cut("#edbar .btn");
  await step(() => p.click('#edbar [data-ed-act="cancel"]'));
  const upd = await p.evaluate(() => {
    const f = document.getElementById("scanFab"), b = Object.assign(document.createElement("button"), { id: "updbar", type: "button", className: "updbar", textContent: "A new version is ready. Tap to update." });
    f.textContent = "Scan · 3 in hand"; document.body.appendChild(b);
    const x = f.getBoundingClientRect(), y = b.getBoundingClientRect(), W = document.documentElement.clientWidth;
    const out = { apart: x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top, onScreen: y.left >= 0 && y.right <= W && x.left >= 0 };
    b.remove(); f.textContent = "Scan"; return out;
  });
  ok("320 px phone: Count's title and buttons, the editor's buttons, and the update prompt beside Scan · 3 in hand all fit, nothing cut or covered", count.length === 0 && ed.length === 0 && upd.apart && upd.onScreen, JSON.stringify({ count, ed, upd }));
  ok("320 px phone: no errors in the console", v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}
await sectionClean("layout on desktop, phone and sideways");
// ================= Settings (ST:1) =================
// Everything that was in "Data and account" at the bottom of the map is on Settings, opened from the account menu.
{
  const step = f => f().catch(e => console.log("    settings step: " + String(e.message).split("\n")[0]));
  const D = await person("sam@example.com", "Sam Rivera"), W = await person("ana@example.com", "Ana Torres", { ...devices["iPhone 13"] });
  const P = D.page, A = W.page;
  const cover = p => p.evaluate(() => { const s = document.getElementById("settings"), r = s.getBoundingClientRect(), top = document.querySelector("header.top").getBoundingClientRect(); return { shown: !s.hidden && r.width > 0, top: Math.round(r.top - top.bottom), bottom: Math.round(innerHeight - r.bottom), wide: Math.round(document.documentElement.clientWidth - r.width), focus: document.activeElement?.id || "", hash: location.hash, cols: new Set([...s.querySelectorAll(".setsec .card")].filter(c => c.getClientRects().length).map(c => Math.round(c.getBoundingClientRect().left))).size }; }).catch(e => ({ err: e.message }));
  ok("settings: the old Data and account section is gone from the bottom of the map", await P.evaluate(() => !document.getElementById("data") && !/Data and account/.test(document.body.textContent)));
  await step(() => P.click("#acct"));
  ok("settings: the account menu is grouped (UX 6): Everyday (Labels and scanning, Settings), Reports (Storage report, Shipped, Bills: an admin's), This phone (Larger text, Lights follow this phone: UI review R3), Help and account (Help, Switch account, Sign out), each at least 44 px tall", JSON.stringify(await P.$$eval("#acctMenu [role=group]", gs => gs.map(g => [g.querySelector(".qg").textContent, ...[...g.querySelectorAll("button:not([hidden])")].map(b => b.textContent.trim())])).catch(() => [])) === '[["Everyday","Labels and scanning","Settings"],["Reports","Storage report","Shipped","Bills"],["This phone","Larger text","Lights follow this phone"],["Help and account","Help","Switch account","Sign out"]]' && tall44(await tapSizes(P, "#acctMenu button")));
  await step(() => P.click("#acctSettings"));
  const c1 = await cover(P);
  ok("settings: tapping Settings opens it under the header, covering the map, with the cursor on its title", c1.shown && c1.top === 0 && c1.bottom === 0 && c1.wide === 0 && c1.focus === "setTitle" && (await P.isHidden("#acctMenu")), JSON.stringify(c1));
  ok("settings: on a computer it has two columns", c1.cols === 2, JSON.stringify(c1));
  // Five topic sections (visual 13), Billing in three cards (visual 15), each section's cards in two columns (visual 14).
  const secs = await P.$$eval("#setMain .setsec", ss => ss.filter(x => x.getClientRects().length).map(x => ({ name: x.querySelector(".setgroup").textContent, cards: [...x.querySelectorAll(".card")].filter(c => c.getClientRects().length).map(c => c.id), cols: new Set([...x.querySelectorAll(".card")].filter(c => c.getClientRects().length).map(c => Math.round(c.getBoundingClientRect().left))).size }))).catch(() => []);
  ok("settings: an admin sees five sections in order, each card in its own (This phone, Company, People and access, Billing in three cards, Your data), each in two columns",
    JSON.stringify(secs.map(x => [x.name, x.cards.join()])) === JSON.stringify([["This phone", "accountCard,myThemeCard,motionCard"], ["Company", "companyCard,trackCard,longCard"], ["People and access", "peopleCard,custCard,alertCard"], ["Billing", "billCard,supCard,billSendCard"], ["Your data", "exportCard,importCard,backupCard"]]) && secs.every(x => x.cols === 2) && (await P.isHidden("#setList")),
    JSON.stringify(secs));
  // R2: the longer explanations start folded under How it works; one opened shows its words.
  { const folds = await P.$$eval("#setMain .setmore", ds => ds.filter(d => d.getClientRects().length).map(d => d.open)).catch(() => []), ts = await tapSizes(P, "#setMain .setmore > summary");
    await step(() => P.click("#exportCard .setmore > summary"));
    ok("settings: the longer explanations start folded under How it works, each at least 44 px tall, and one opens to its words", folds.length >= 6 && folds.every(o => !o) && tall44(ts) && (await P.isVisible("#exportCard .setmore > p")) && /60-day delete/.test(await P.textContent("#exportCard .setmore > p").catch(() => "")), JSON.stringify({ folds, ts: ts.slice(0, 2) })); }
  ok("settings: Your account shows who is signed in", /^Sam R\. \(sam@example\.com\)$/.test(await P.textContent("#whoCard").catch(() => "")) && /Signed in as Sam R\./.test(await P.textContent("#who").catch(() => "")));
  { const ts = await tapSizes(P, "#setBack, #accountCard .btn, #exportCard .btn"); ok("settings: ‹ Map and the Your account and Export buttons are at least 44 px tall", tall44(ts) && ts.length === 4, JSON.stringify(ts)); }
  // The mouse wheel scrolls Settings, never the map underneath, even past its end.
  {
    const y0 = await P.evaluate(() => scrollY);
    await step(async () => { await P.mouse.move(640, 500); for (let i = 0; i < 8; i++) { await P.mouse.wheel(0, 600); await P.waitForTimeout(60); } await P.waitForTimeout(300); });
    const sc = await P.evaluate(() => ({ page: scrollY, own: document.getElementById("settings").scrollTop, end: document.getElementById("settings").scrollHeight - document.getElementById("settings").clientHeight })).catch(e => ({ err: e.message }));
    ok("settings: the mouse wheel scrolls Settings to its end and the map underneath stays put", sc.page === y0 && sc.own > 0 && Math.abs(sc.own - sc.end) <= 2, JSON.stringify({ y0, ...sc }));
    await step(() => P.evaluate(() => { document.getElementById("settings").scrollTop = 0; }));
  }
  // Opening an aisle from the header's search while on Settings shows the aisle (Settings gets out of the way).
  await step(() => search(P, first.job.replace("Job ", "")));
  await step(() => P.click(`#rlist [data-item="${firstId}"]`));
  ok("settings: a search result opened while on Settings shows it on the map", !!(await until(async () => (await P.isHidden("#settings")) && (await P.isVisible("#av")))), JSON.stringify(await cover(P)));
  await step(() => clearSearch(P));
  // ‹ Map goes back to where the map was: the aisle stays open underneath.
  await step(() => toSettings(P));
  await step(() => P.click("#setBack"));
  const c2 = await cover(P);
  ok("settings: ‹ Map shows the map where it was (the aisle still open), the cursor on the account button", !c2.shown && (await P.isVisible("#av")) && c2.focus === "acct" && c2.hash === "", JSON.stringify(c2));
  // The same aisle again: it's already open underneath, and Settings still gets out of the way.
  const at = () => P.evaluate(() => navigation.currentEntry.index).catch(() => -1), i0 = await at();
  await step(() => toSettings(P));
  ok("settings: while it's open the map underneath can't take the cursor", await P.evaluate(() => document.getElementById("stage").inert && !document.getElementById("settings").inert));
  await step(() => search(P, first.job.replace("Job ", "")));
  await step(() => P.click(`#rlist [data-item="${firstId}"]`));
  ok("settings: a search result in the aisle already open underneath shows it too", !!(await until(async () => (await P.isHidden("#settings")) && (await P.isVisible("#av")))) && (await P.evaluate(() => !document.getElementById("stage").inert)), JSON.stringify(await cover(P)));
  await step(() => clearSearch(P));
  ok("…and its step in the browser's history is gone back over (Back won't land on the same map again)", !!(await until(async () => (await at()) === i0)) && (await P.isVisible("#av")), `${i0} → ${await at()}`);
  await step(async () => { await P.click("#back"); await P.waitForSelector("#ov:not([hidden])"); });
  // Esc leaves it; with the search list open, Esc closes only the list.
  await step(() => toSettings(P));
  await step(() => P.fill("#q", ""));
  await step(() => P.focus("#q")); // the search list opens (recently viewed)
  const listOpen = await P.waitForSelector("#res:not([hidden])", { timeout: 3000 }).then(() => true).catch(() => false);
  await step(() => P.press("#q", "Escape"));
  ok("settings: Esc with the search list open closes only the list", listOpen && (await P.isHidden("#res")) && (await cover(P)).shown, `list open: ${listOpen}`);
  await step(() => P.focus("#setTitle"));
  await step(() => P.keyboard.press("Escape"));
  // Waits for Settings to finish leaving: read at once, the address could still say #settings (flaky, 2026-12-16).
  const c4 = (await until(async () => { const c = await cover(P); return !c.shown && c.focus === "acct" && c.hash === "" && c; })) || (await cover(P));
  ok("settings: Esc leaves it, the cursor on the account button", !c4.shown && c4.focus === "acct" && c4.hash === "", JSON.stringify(c4));
  // A floor storage opened while on Settings (here, its row in Fill, as a search list would) shows its floor view.
  await step(() => toSettings(P));
  await step(() => P.evaluate(() => document.querySelector('#fill [data-fv]').dispatchEvent(new MouseEvent("click", { bubbles: true }))));
  ok("settings: a floor storage opened while on Settings shows its floor view", !!(await until(async () => (await P.isHidden("#settings")) && (await P.isVisible("#fv")))), JSON.stringify(await cover(P)));
  await step(async () => { await P.click("#fvBack"); await P.waitForSelector("#ov:not([hidden])"); });
  // A pinned load found by search while on Settings: the plan zooms to its pin, in view.
  {
    const PLAN = normalize(DEFAULT_LAYOUT).items, D1 = PLAN.find(i => i.id === "D1");
    await put("items/stpin", toDoc({ customer: "Test Builders", po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "OTHER", flag: false, by: "Lee K.", note: "", addedAt: Date.now(), addedBy: "sam@example.com", t: Date.now(), seenAt: Date.now(), code: codeFor(9890), job: "Settings Pin", floorNote: "by Dock 1", pin: { x: D1.x + D1.w / 2, y: D1.y - 15 } }));
    await until(() => P.evaluate(() => !!window.__app?.peek?.("stpin")));
    await step(() => toSettings(P));
    await step(() => search(P, "Settings Pin"));
    await step(() => P.click('#res [data-item="stpin"]'));
    ok("settings: a pinned load found by search while on Settings shows its pin on the plan", !!(await until(async () => (await P.isHidden("#settings")) && (await P.locator('#planwrap .pin.on[data-pin="stpin"]').count()) === 1)), JSON.stringify(await cover(P)));
    await step(() => clearSearch(P));
    const d = await get("items/stpin"); if (d) await put("items/stpin", { ...toDoc({ ...d, status: "shipped", shippedAt: Date.now(), dock: 1 }), ch: new Date() }); // ch: heard by a phone that catches up later
  }
  // The phone's Back leaves it (in the same page: no reload, which would show the map anyway); reloading on Settings
  // opens it again.
  await step(() => toSettings(P));
  ok("settings: opening it adds #settings to the address", (await cover(P)).hash === "#settings");
  await step(() => P.evaluate(() => { window.__samePage = true; }));
  await step(() => P.goBack());
  ok("settings: the browser's Back goes back to the map", !!(await until(async () => !(await cover(P)).shown && (await P.isVisible("#stage")))) && (await P.evaluate(() => window.__samePage === true).catch(() => false)), JSON.stringify(await cover(P)));
  await step(() => toSettings(P));
  await step(() => P.reload());
  await step(() => P.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }));
  ok("settings: reloaded on Settings, it opens again", !!(await until(async () => (await cover(P)).shown)), JSON.stringify(await cover(P)));
  await step(() => toMap(P));
  // Scanning info: Labels and scanning moved off the bottom of the map onto its own page, the same layer as Settings.
  ok("scanning info: Labels and scanning is no longer at the bottom of the map", await P.evaluate(() => !!document.getElementById("labels").closest("#scanPage") && !document.querySelector("#stage ~ section.sec #labels, .wrap > #labels")));
  const i1 = await at();
  await step(async () => { await P.click("#acct"); await P.click("#acctScan"); });
  const c5 = await cover(P);
  ok("scanning info: Scanning info in the account menu opens it under the header, the cursor on its title, Print labels on it and Settings' cards not", c5.shown && c5.top === 0 && c5.focus === "scanInfoTitle" && c5.hash === "#scanning" && (await P.isVisible("#labPrint")) && (await P.isHidden("#setMain")), JSON.stringify(c5));
  await step(async () => { await P.click("#acct"); await P.click("#acctSettings"); });
  const c6 = await cover(P);
  ok("scanning info: Settings from the menu while on it changes the page in place", c6.shown && c6.focus === "setTitle" && c6.hash === "#settings" && (await P.isHidden("#scanPage")) && (await at()) === i1 + 1, JSON.stringify({ ...c6, i1, now: await at() }));
  await step(() => P.goBack());
  ok("…and Back then goes straight to the map", !!(await until(async () => !(await cover(P)).shown)), JSON.stringify(await cover(P)));
  await step(() => toScanInfo(P));
  await step(() => P.reload());
  await step(() => P.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }));
  ok("scanning info: reloaded on it, it opens again, with its labels drawn", !!(await until(async () => (await cover(P)).shown && (await P.isVisible("#scanPage")) && (await P.locator("#pgwrap .lab").count()) > 0)), JSON.stringify(await cover(P)));
  await step(() => P.click("#scanBack"));
  ok("scanning info: ‹ Map leaves it, the cursor on the account button", !!(await until(async () => !(await cover(P)).shown && (await cover(P)).focus === "acct")), JSON.stringify(await cover(P)));
  // Storage report (SR): the account menu's third page; counts what the database has in the warehouse, and keeps up live.
  await step(async () => { await P.click("#acct"); await P.click("#acctStore"); });
  const c7 = await cover(P),
    inDb = (await list("items")).filter(d => !d.shippedAt).length,
    sumOf = async () => (await P.textContent("#store .stsum")) || "";
  // Every customer opened: each label in the report once, and exactly the database's items that aren't shipped.
  await step(async () => { while (await P.locator('#store [data-stcust][aria-expanded="false"]').count()) await P.locator('#store [data-stcust][aria-expanded="false"]').first().click(); });
  const srLabels = (await P.$$eval("#store .stitem small", ss => ss.map(s => s.textContent.match(/Label (\w+)/)?.[1]))).sort(),
    dbLabels = (await list("items")).filter(d => !d.shippedAt).map(d => d.code.slice(2)).sort();
  ok("storage report: opens from the account menu, a row per customer, every item not shipped once", c7.shown && c7.focus === "storeTitle" && c7.hash === "#storage" && (await sumOf()).startsWith(`${inDb.toLocaleString("en-US")} item`) && srLabels.join() === dbLabels.join(), JSON.stringify({ ...c7, inDb, sum: await sumOf(), onlyReport: srLabels.filter(l => !dbLabels.includes(l)), onlyDb: dbLabels.filter(l => !srLabels.includes(l)) }));
  await step(async () => { while (await P.locator('#store [data-stcust][aria-expanded="true"]').count()) await P.locator('#store [data-stcust][aria-expanded="true"]').first().click(); });
  const srId = "storage-check";
  await step(() => putMany([["items/" + srId, { code: codeFor(777001), customer: "Storage Check Co", job: "Job SR", po: "", type: "pallet", l: 48, w: 40, h: 30, weight: 250, rack: null, flag: false, by: "Ana T.", t: Date.now(), addedAt: Date.now() - 3 * 864e5, note: "", status: "needsSpot", ch: new Date() }]]));
  await step(() => P.locator('#store [data-stcust="c:storage check co"]').click({ timeout: 8000 }));
  const srRow = await P.textContent("#store .stitems").catch(() => "");
  ok("storage report: an item added on another phone shows up; its customer opens to the item's sq ft, lbs and days stored", /Job SR/.test(srRow) && /13\.3/.test(srRow) && /250/.test(srRow) && /3 days/.test(srRow), srRow);
  // Give access (UX 11): an admin's button under the customer's row opens Customer access with the customer chosen.
  await step(() => P.click('#store [data-stacc="c:storage check co"]', { timeout: 8000 }));
  const ga = await P.evaluate(() => ({ settings: !document.getElementById("setMain").hidden, card: document.getElementById("custCard").getBoundingClientRect().height > 0, pick: document.getElementById("cuPick").value, focus: document.activeElement?.id })).catch(e => ({ err: e.message }));
  ok("storage report: Give access on a customer's row opens Settings › Customer access with that customer chosen, the cursor in Email", ga.settings && ga.card && ga.pick === "Storage Check Co" && ga.focus === "cuEmail", JSON.stringify(ga));
  await step(async () => { await remove("items/" + srId); await put("deleted/" + srId, { at: new Date() }); });
  await step(() => P.click("#setBack"));
  // Someone who isn't an admin, on a phone (visual 16): a list of the sections they have, each opening on its own page.
  await step(() => toSettings(A));
  const c3 = await cover(A), lines = await A.$$eval("#setList button", bs => bs.filter(b => b.getClientRects().length).map(b => b.querySelector("b").textContent)).catch(() => []);
  ok("settings: on a phone someone who isn't an admin gets a list of This phone and Your data, no cards yet", c3.shown && c3.cols === 0 && JSON.stringify(lines) === '["This phone","Your data"]', JSON.stringify({ ...c3, lines }));
  await A.screenshot({ path: SHOTS + "settings-list-phone.png" });
  await step(() => A.click('#setList [data-setsec="phone"]'));
  const cSec = await cover(A);
  ok("settings: This phone opens on its own page, ‹ Settings and its name on top, the cursor on it, its cards in one column", cSec.cols === 1 && cSec.focus === "setSecTitle" && (await A.textContent("#setSecTitle")) === "This phone" && (await A.isVisible("#setUp")) && (await A.isHidden("#setBack")) && (await A.isVisible("#accountCard")) && (await A.isVisible("#myThemeCard")) && (await A.isHidden("#exportCard")), JSON.stringify(cSec));
  { const ts = await tapSizes(A, "#setUp, #accountCard .btn, #myTheme button"); ok("settings: on a phone its buttons are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  await A.screenshot({ path: SHOTS + "settings-worker-phone.png" });
  // The phone's Back as the page gets it (Playwright's own goBack leaves the cursor on the page's body, which a phone doesn't).
  await step(() => A.evaluate(() => history.back()));
  ok("settings: the phone's Back goes back to the list, the cursor on This phone", !!(await until(() => A.isVisible("#setList"))) && (await A.evaluate(() => document.activeElement?.dataset.setsec)) === "phone" && (await A.isVisible("#settings")));
  await step(() => A.click('#setList [data-setsec="data"]'));
  ok("settings: Your data has Export but not Import items for someone who isn't an admin", (await A.isVisible("#exportCard")) && (await A.isHidden("#importCard")) && (await A.isHidden("#companyCard")) && (await A.isHidden("#peopleCard")));
  await step(() => A.click("#setUp"));
  ok("settings: ‹ Settings goes back to the list", !!(await until(() => A.isVisible("#setList"))) && (await A.isHidden("#exportCard")));
  { const ts = await tapSizes(A, "#setBack, #setList button:not([hidden])"); ok("settings: ‹ Map and the list's lines are at least 44 px tall", tall44(ts) && ts.length >= 3, JSON.stringify(ts)); }
  await step(() => A.click('#setList [data-setsec="phone"]'));
  await step(() => A.keyboard.press("Escape"));
  ok("settings: Esc on a section leaves Settings, and Back from the map doesn't open it again", !!(await until(async () => (await A.isHidden("#settings")) && (await A.evaluate(() => !history.state?.settings)))));
  // Opened upright with the map scrolled down, then turned sideways (where the header scrolls with the page):
  // the header comes back into view and Settings sits under it, ‹ Map on screen.
  await step(() => toMap(A));
  await step(() => A.evaluate(() => scrollTo(0, 600)));
  await step(() => toSettings(A));
  await step(() => A.setViewportSize({ width: 844, height: 390 }));
  await A.waitForTimeout(400);
  const turned = await A.evaluate(() => { const s = document.getElementById("settings").getBoundingClientRect(), h = document.querySelector("header.top").getBoundingClientRect(), b = document.getElementById("setBack").getBoundingClientRect(); return { sticky: getComputedStyle(document.querySelector("header.top")).position, gap: Math.round(s.top - h.bottom), headerTop: Math.round(h.top), back: Math.round(b.top) }; }).catch(e => ({ err: e.message }));
  ok("settings: turned sideways while open, the header comes back into view with Settings right under it and ‹ Map on screen", turned.sticky === "static" && turned.gap === 0 && turned.headerTop === 0 && turned.back >= 0, JSON.stringify(turned));
  await step(() => A.setViewportSize({ width: 390, height: 664 }));
  // Sign out from Your account (in This phone, on a phone).
  await step(() => toSettings(A, "phone"));
  await step(() => A.click('#accountCard [data-acct="out"]'));
  ok("settings: Sign out on Your account goes back to the sign-in screen, not on Settings", !!(await until(async () => (await A.isVisible("#gateBtn")) && /Sign in/.test(await A.textContent("#gateBtn")), 10000)) && (await A.evaluate(() => location.hash)) === "");
  ok("settings: no errors in the console on either phone", D.errors.length === 0 && W.errors.length === 0, [...D.errors, ...W.errors].slice(0, 3).join(" | "));
  const bad = await P.evaluate(() => (window.__badSvg || []).splice(0)).catch(() => []);
  ok("settings: no SVG size negative or not a number", !bad.length, bad.slice(0, 3).join(" | "));
  await D.ctx.close(); await W.ctx.close();
}

await sectionClean("settings (ST:1)");
// ================= bays (4A): an admin sets a rack's bay length =================
{
  const P = sam.page, T0 = Date.now(), F = "#side .rackform";
  const step = f => f().catch(e => console.log("    bays step: " + String(e.message).split("\n")[0]));
  const rackMsg = () => P.textContent(`${F} .rackmsg`).catch(() => "");
  const bayNow = async () => (await get("meta/racks"))?.racks?.R1?.bay;
  // A box from 120 to 160 in on Aisle A's Bottom level: across an upright at 142 or 150 in, inside a 96 in section.
  await put("items/bayX", toDoc({ customer: "Test Builders", job: "Bay Straddler", po: "", type: "box", l: 40, w: 40, h: 30, rack: "R1", side: "e", level: "bottom", at: 120, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9870), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("bayX")));
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.fill(`${F} [name="bay"]`, "142"));
  ok("bays: the form says what a bay length makes of the rack as it's typed", /bays of 142 in/.test(await P.textContent(`${F} .bayw`).catch(() => "")));
  await step(() => P.click(`${F} button[type="submit"]`));
  ok("bays: a bay length that puts an upright through an item names it and saves nothing", !!(await until(async () => /items? would cross an upright: /.test(await rackMsg()))) && !(await bayNow()), await rackMsg());
  // Standard 24: the box changed after the warning, Save anyway warns again and saves nothing.
  await step(() => P.fill(`${F} [name="bay"]`, "150"));
  await step(() => P.click(`${F} [data-rk="bayok"]`));
  await P.waitForTimeout(600);
  ok("…Save anyway after the box was changed warns again, saving nothing", /cross an upright/.test(await rackMsg()) && !(await bayNow()), await rackMsg());
  await step(() => P.fill(`${F} [name="bay"]`, "142"));
  await step(() => P.click(`${F} button[type="submit"]`));
  await until(() => P.$(`${F} [data-rk="bayok"]`));
  await step(() => P.click(`${F} [data-rk="bayok"]`));
  ok("bays: Save anyway saves the bay length", !!(await until(async () => (await bayNow()) === 142)));
  const len = (await get("meta/racks"))?.racks?.R1?.len;
  const posts = await P.evaluate(() => [...document.querySelectorAll("#scroller .e-post")].map(p => +p.getAttribute("x")).sort((a, b) => a - b));
  const gap = (posts[1] - posts[0]) / (posts[posts.length - 1] - posts[0]);
  ok("bays: the aisle draws an upright every bay", posts.length === Math.ceil(len / 142) + 1 && Math.abs(gap - 142 / len) < 0.002, JSON.stringify([len, posts.length, gap]));
  await step(() => toMap(P));
  await search(P, "Bay Straddler");
  await step(() => P.click('#res [data-item="bayX"]'));
  ok("bays: the item across an upright is marked", !!(await until(async () => /Crosses an upright/.test(await P.textContent("#side")))), await P.textContent("#side").catch(() => ""));
  await clearSearch(P);
  // Labels: one per bay and level, R-A1-01 on; an old 8 ft section label is refused as out of date.
  await step(() => toScanInfo(P));
  await step(() => P.selectOption("#labWhat", "rack"));
  await step(() => P.selectOption("#labFace", "R1e"));
  const labs = await P.evaluate(() => [...document.querySelectorAll("#pgwrap .lab")].map(l => [l.dataset.code, l.textContent]));
  ok("bays: rack labels are one per bay and level, starting R-", labs.length && labs.every(([c]) => /^R-A\d-\d\d$/.test(c)) && labs.some(([c, t]) => c === "R-A1-01" && t.includes(`Bay 1 of ${Math.ceil(len / 142)}`)), JSON.stringify(labs.slice(0, 2)));
  await step(() => toMap(P));
  await step(() => openScan(P));
  await step(() => typeCode(P, "L-A1-02"));
  ok("bays: scanning an old section label says it's out of date", !!(await until(async () => /out of date/.test(await P.textContent("#scan")))), await P.textContent("#scan"));
  await step(() => closeScan(P));
  // Put back: no bay length, so nothing after this section sees bays; the box goes.
  await put("meta/racks", { ...(await get("meta/racks")), racks: { ...(await get("meta/racks")).racks, R1: (({ bay, ...r }) => r)((await get("meta/racks")).racks.R1) } });
  await put("items/bayX", toDoc({ ...(await get("items/bayX")), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("bays (4A)");
// ================= levels per bay (4A, part 2): one bay of a rack gets its own levels =================
{
  const P = sam.page, T0 = Date.now(), F = "#side .rackform";
  const step = f => f().catch(e => console.log("    bay levels step: " + String(e.message).split("\n")[0]));
  const rackMsg = () => P.textContent(`${F} .rackmsg`).catch(() => "");
  const R1 = async () => (await get("meta/racks"))?.racks?.R1;
  // Rack 1 in 142 in bays; bay 3 is 284 to 426 in. A box on its Bottom level, and one needing a spot.
  const rk = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...rk, R1: { ...rk.R1, bay: 142 } }, updatedBy: "Lee K.", updatedAt: Date.now() });
  const box = { customer: "Test Builders", po: "", type: "box", l: 40, w: 40, h: 30, flag: false, by: "Lee K.", t: T0, note: "", addedAt: T0, addedBy: "sam@example.com" };
  await putMany([
    ["items/blvBottom", toDoc({ ...box, job: "Bay Bottom", rack: "R1", side: "e", level: "bottom", at: 290, code: codeFor(9790) })],
    ["items/blvNew", { ...box, job: "Bay Spare", rack: null, status: "needsSpot", code: codeFor(9791) }],
  ]);
  await until(() => P.evaluate(() => !!window.__app?.peek?.("blvNew") && !!window.__app?.peek?.("blvBottom")));
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.selectOption(`${F} [name="lvfor"]`, "3"));
  await step(() => P.click(`${F} [data-rk="ownlv"]`));
  ok("bay levels: Give Bay 3 its own levels starts from the rack's", (await P.inputValue(`${F} [name="n0"]`).catch(() => "")) === "Bottom" && /Bay 3's levels/.test(await P.textContent(F)));
  await step(() => P.fill(`${F} [name="c0"]`, "140"));
  await step(() => P.click(`${F} [data-rk="addlvl"]`));
  await step(() => P.click(`${F} [data-rk="rmlvl"][data-i="0"]`));
  ok("bay levels: removing a bay's level with an item on it is refused", /Move the \d+ items? off the Bottom level of Bay 3 first/.test(await rackMsg()) && (await P.inputValue(`${F} [name="n0"]`)) === "Bottom", await rackMsg());
  await step(() => P.click(`${F} button[type="submit"]`));
  const b3 = await until(async () => (await R1())?.bayLevels?.["3"]);
  const newId = b3 && b3[3]?.id;
  ok("bay levels: saved in meta/racks as bay 3's own, the rack's own levels unchanged", !!b3 && b3.length === 4 && b3[0].clear === 140 && b3[0].id === "bottom" && b3[3].name === "Level 4" && (await R1()).levels.length === 3 && (await R1()).levels[0].clear !== 140, JSON.stringify(await R1()));
  // Drawn with its own beams, its levels named inside it and seen (standard 21).
  const drawn = await P.evaluate(() => {
    const bay = document.querySelector('#scroller .e-ownbay[data-bay="3"]')?.getBoundingClientRect(),
      words = [...document.querySelectorAll("#scroller .e-ownlv")].map(t => ({ t: t.textContent, r: t.getBoundingClientRect() }));
    return { bay: !!bay, words: words.map(w => w.t), inside: !!bay && words.length > 0 && words.every(({ r }) => r.left >= bay.left && r.right <= bay.right && r.top >= bay.top && r.bottom <= bay.bottom) };
  });
  ok("bay levels: the aisle draws bay 3 with its own levels, named inside it", drawn.bay && drawn.inside && drawn.words.includes("Bottom ≤140 in") && drawn.words.includes("Level 4 ≤60 in"), JSON.stringify(drawn));
  // Labels: bay 3 has a level 4, bay 4 doesn't.
  await step(() => toScanInfo(P));
  await step(() => P.selectOption("#labWhat", "rack"));
  await step(() => P.selectOption("#labFace", "R1e"));
  const labs = await P.evaluate(() => Object.fromEntries([...document.querySelectorAll("#pgwrap .lab")].map(l => [l.dataset.code, l.querySelector(".big").textContent])));
  ok("bay levels: labels name each bay's own levels (R-A4-03 is bay 3's Level 4; bay 2 has no level 4)", labs["R-A4-03"] === "Level 4" && labs["R-A3-02"] === "Top" && !labs["R-A4-02"], JSON.stringify([labs["R-A4-03"], labs["R-A3-02"], labs["R-A4-02"]]));
  // An item put on bay 3's Level 4 through the scan screen.
  await step(() => toMap(P));
  await step(() => openScan(P));
  await step(() => typeCode(P, codeFor(9791)));
  await step(() => typeCode(P, "R-A4-03"));
  const placed = await until(async () => { const d = await get("items/blvNew"); return d?.status === "stored" && d; });
  ok("bay levels: an item scanned onto bay 3's own level is stored on it, in bay 3", !!placed && placed.level === newId && placed.at >= 284 && placed.at + 40 <= 426, JSON.stringify(placed));
  await step(() => closeScan(P));
  // Use every bay's levels is refused while an item is on a level only bay 3 has.
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.click(`${F} [data-rk="pickbay"][data-n="3"]`));
  await step(() => P.click(`${F} [data-rk="stdlv"]`));
  ok("bay levels: Use every bay's levels is refused while an item is on a level only that bay has", /Move the 1 item off Bay 3's level 4 first/.test(await rackMsg()) && !!(await P.$(`${F} [name="n3"]`)), await rackMsg());
  // Standard 7: another admin gives bay 5 its own levels while this form is open; saving bay 3 keeps theirs.
  const now = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...now, R1: { ...now.R1, bayLevels: { ...now.R1.bayLevels, 5: [{ id: "bottom", name: "Bottom", clear: 120 }] } } }, updatedBy: "Lee K.", updatedAt: Date.now() });
  await until(() => P.evaluate(() => !!document.querySelector('#scroller .e-ownbay[data-bay="5"]')));
  await step(() => P.fill(`${F} [name="n3"]`, "Spare"));
  await step(() => P.click(`${F} button[type="submit"]`));
  const both = await until(async () => { const r = await R1(); return r?.bayLevels?.["3"]?.[3]?.name === "Spare" && r; });
  ok("bay levels: a form open before another admin saved bay 5's levels keeps them when it saves bay 3", !!both && both.bayLevels["5"]?.[0]?.clear === 120, JSON.stringify(both && both.bayLevels));
  // The raised map (3D): rack 1 stands as tall as its tallest bay, bay 3 (bay 5 is lower), with the bays' own beams.
  const r1 = await R1(), sum = l => l.reduce((n, x) => n + x.clear, 0), wantLy = -0.17 * Math.max(sum(r1.levels), ...Object.values(r1.bayLevels).map(sum));
  if (await P.isVisible("#av")) await step(() => P.click("#back"));
  const raised = await until(() => P.evaluate(() => {
    // The side's corners: floor at the near end first, its top at the near end last; the drop between is its height.
    const pts = document.querySelector('#planwrap [data-raised="R1"] .p-rside')?.getAttribute("points").split(" ").map(q => +q.split(",")[1]);
    const beams = document.querySelectorAll('#planwrap [data-raised="R1"] .p-beam').length;
    return pts && beams > 2 && { ly: pts[3] - pts[0], beams };
  }));
  ok("bay levels: the raised map stands rack 1 as tall as bay 3 and draws bay 3's own beams", !!raised && Math.abs(raised.ly - wantLy) < 0.2 && raised.beams > 2, JSON.stringify({ raised, wantLy }));
  // Put back: no bay length or bay levels; the boxes go.
  const end = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...end, R1: (({ bay, bayLevels, ...r }) => r)(end.R1) }, updatedBy: "Lee K.", updatedAt: Date.now() });
  for (const id of ["blvBottom", "blvNew"]) await put("items/" + id, toDoc({ ...(await get("items/" + id)), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("levels per bay (4A)");
// ================= what you track (wave 5): PO and Item # on or off, and the company's own fields =================
{
  const P = sam.page, A = ana.page, T0 = Date.now();
  const step = f => f().catch(e => console.log("    what you track step: " + String(e.message).split("\n")[0]));
  const msg = () => P.textContent("#trackMsg").catch(() => "");
  await put("items/wyt", toDoc({ customer: "Test Builders", job: "Track Job", po: "PO-9", itemNo: "77", type: "box", l: 30, w: 30, h: 30, flag: false, by: "Lee K.", t: T0, note: "", addedAt: T0, addedBy: "sam@example.com", rack: "R2", side: "w", level: "bottom", at: 400, code: codeFor(9795) }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("wyt")));
  await step(() => toSettings(P));
  ok("what you track: the card shows on Settings for an admin, PO and Item # ticked", (await P.isVisible("#setMain")) && (await P.isVisible("#trackCard")) && (await P.isChecked('#trackBox [data-tk="po"]').catch(() => false)) && (await P.isChecked('#trackBox [data-tk="itemNo"]').catch(() => false)));
  // PO off, BOL added: the name box is typed into a letter at a time (standard 16).
  await step(() => P.uncheck('#trackBox [data-tk="po"]'));
  await step(() => P.click("#trackBox [data-tkadd]"));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().pressSequentially("Job"));
  await step(() => P.click("#trackSave"));
  ok("what you track: a field named Job is refused, nothing saved", /Every item already has a Job/.test(await msg()) && !(await get("meta/company"))?.fields, await msg());
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().fill(""));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().pressSequentially("BOL"));
  await P.locator("#trackCard").screenshot({ path: SHOTS + "what-you-track-card.png" }).catch(() => {});
  await step(() => P.click("#trackSave"));
  const saved = await until(async () => (await get("meta/company"))?.fields);
  ok("what you track: Save saves PO off and BOL as the first own field", saved?.po === false && saved.itemNo === true && JSON.stringify(saved.own?.map(f => [f.id, f.name, f.on])) === JSON.stringify([["c1", "BOL", true]]) && /Saved/.test(await msg()), JSON.stringify(saved) + " " + await msg());
  await P.screenshot({ path: SHOTS + "what-you-track-desktop.png" });
  // Edit details shows BOL, not PO; a BOL saved there is found by search on the other phone.
  await step(() => toMap(P));
  await step(() => search(P, "Track Job"));
  await step(() => P.click('#res [data-item="wyt"]'));
  await step(() => P.waitForSelector('#side [data-act="move"]'));
  ok("what you track: the item's details show Item # but no PO once it is off", await P.evaluate(() => { const t = document.querySelector("#side").innerText; return /Item #\s+77/.test(t) && !/\bPO\b/.test(t); }), await P.innerText("#side").catch(() => ""));
  await step(() => editDetails(P));
  ok("what you track: Edit details has a BOL box and no PO box", (await P.locator('#detForm [name="c1"]').count()) === 1 && !(await P.locator('#detForm [name="po"]').count()) && /BOL \(optional\)/.test(await P.textContent("#detForm").catch(() => "")));
  await step(() => P.locator('#detForm [name="c1"]').pressSequentially("BOL-5521"));
  await P.locator("#side").screenshot({ path: SHOTS + "what-you-track-edit-details.png" }).catch(() => {});
  // Standard 7: another admin turns PO back on while this form (drawn without a PO box) is open: saving keeps the PO.
  await put("meta/company", { ...(await get("meta/company")), fields: { po: true, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }] } });
  await until(() => P.evaluate(() => !!document.querySelector('#trackBox [data-tk="po"]')?.checked));
  await step(() => P.click('#detForm button[type="submit"]'));
  const withBol = await until(async () => { const d = await get("items/wyt"); return d?.c1 === "BOL-5521" && d; });
  ok("what you track: a BOL typed in Edit details is saved, the PO it had kept though PO was turned on meanwhile", !!withBol && withBol.po === "PO-9" && withBol.hist?.at(-1)?.what === "BOL", JSON.stringify(withBol));
  ok("what you track: the other phone finds the item by its BOL", !!(await until(async () => /Track Job/.test(await search(A, "BOL-5521")))));
  await clearSearch(A);
  // Emptying it in Edit details removes it from the database (keepsOwn lets only that through).
  await step(() => editDetails(P));
  await step(() => P.fill('#detForm [name="c1"]', ""));
  await step(() => P.click('#detForm button[type="submit"]'));
  ok("what you track: emptying BOL in Edit details removes it", !!(await until(async () => { const d = await get("items/wyt"); return d && !("c1" in d) && d.hist?.at(-1)?.cleared?.[0] === "c1"; })), JSON.stringify(await get("items/wyt")));
  // A field an item holds can't be removed in Settings, only unticked.
  await put("items/wyt", { ...(await get("items/wyt")), c1: "BOL-7" });
  await until(() => P.evaluate(() => window.__app?.peek?.("wyt")?.c1 === "BOL-7"));
  await step(() => toSettings(P));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").first().fill(""));
  await step(() => P.click("#trackSave"));
  ok("what you track: a field an item holds can't be removed; it says to untick it", /1 item has a BOL, so it can't be removed\. Untick it/.test(await msg()) && (await get("meta/company")).fields.own.length === 1, await msg());
  // Standard 7 and 23: another admin's save while this card is unchanged redraws it; once changed here it stays.
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").first().fill("BOL"));
  await put("meta/company", { ...(await get("meta/company")), fields: { po: false, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }, { id: "c2", name: "Seal #", on: true }] } });
  ok("what you track: another admin's save shows on the card while it is unchanged here", !!(await until(async () => (await P.locator("#trackBox .tkrow").count()) === 2)));
  // Put back: PO and Item # on, no own fields; the item shipped.
  await put("meta/company", (({ fields, ...c }) => c)(await get("meta/company")));
  await put("items/wyt", toDoc({ ...(await get("items/wyt")), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("what you track (wave 5)");
// ================= bills (ADR 0027) =================
// Storage by the pound for a made-up customer: a crate billed at its dimensional weight, one at its actual weight, one
// with no weight (dimensional), a box shipped this month (on the bill, its actual weight), a crate shipped last month
// (on last month's bill, not this one's), one with no customer (on none).
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    bills step: " + String(e.message).split("\n")[0]));
  const now = Date.now(), d0 = new Date(now), m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(),
    longAgo = new Date(d0.getFullYear(), d0.getMonth() - 2, 3).getTime(),
    cust = "Billtest Co", crate = (o = {}) => toDoc({ customer: cust, job: "Bill Job", po: "", type: "crate", l: 40, w: 48, h: 50, flag: false, by: "Lee K.", t: longAgo, note: "", addedAt: longAgo, addedBy: "sam@example.com", rack: null, floor: "A", ...o });
  await putMany([
    ["items/bl1", crate({ code: codeFor(9701), weight: 300 })],
    ["items/bl2", crate({ code: codeFor(9702), weight: 700 })],
    ["items/bl3", crate({ code: codeFor(9703) })],
    ["items/bl4", crate({ code: codeFor(9704), weight: 52, l: 24, w: 20, h: 18, floor: null, status: "shipped", shippedAt: Math.max(m0 + 60000, now - 60000), dock: 1 })],
    ["items/bl5", crate({ code: codeFor(9705), floor: null, status: "shipped", shippedAt: m0 - 2 * 864e5, dock: 1 })],
    ["items/bl6", crate({ code: codeFor(9706), customer: "", job: "No Customer Job" })],
  ]);
  await until(() => P.evaluate(() => !!window.__app?.peek?.("bl3")));
  // A worker: no Bills in the account menu, and no Billing card on Settings (Settings itself showing: standard 30).
  await step(() => toSettings(A));
  ok("bills: Ana, a worker, has no Billing card on Settings and no Bills in the account menu",
    (await A.isVisible("#setMain")) && !(await A.isVisible("#billCard")) && (await A.locator("#acctBills").isHidden()));
  await toMap(A);
  // Settings › Billing: the starting values and the worked example.
  await step(() => toSettings(P));
  ok("bills: Settings › Billing shows Sam, an admin, the starting values ($0.05, divisor 194, full month) and the example (495 lb, $24.75)",
    (await P.isVisible("#billCard")) && (await P.inputValue("#billRate")) === "0.05" && (await P.inputValue("#billDivisor")) === "194" && (await P.isChecked('#billForm [name="billPartial"][value="full"]')) && /495 lb.*\$24\.75/.test(await P.textContent("#billEx")),
    await P.textContent("#billEx").catch(() => ""));
  // The Bills page: this month, the placeholder banner, the customer's total.
  await step(() => toMap(P));
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); });
  const row = () => P.locator("#billBody [data-billcust]", { hasText: cust });
  ok("bills: Account menu › Bills opens this month, says the rates are placeholders, and bills Billtest Co $87.10 (24.75 + 35.00 + 24.75 dimensional + 2.60 shipped this month, nothing for the item shipped last month)",
    !!(await until(async () => /\$87\.10/.test(await row().textContent()))) && (await P.isVisible("#billPlaceholder")) && /Open/.test(await P.textContent("#billState")),
    await P.textContent("#billBody").catch(() => ""));
  ok("…and says an item with no customer is on no bill", /no customer \(Not set\)/.test(await P.textContent("#billNoCust").catch(() => "")));
  const billCols = () => P.$$eval("#billBody .bhead span", ss => ss.map(x => x.textContent)).catch(() => []);
  ok("bills: while Storage is the only section, the list has one column, Total (storage), not Storage and Total the same (visual 11)", JSON.stringify(await billCols()) === '["Customer","Total (storage)"]' && (await row().locator(".bc").count()) === 1, JSON.stringify(await billCols()));
  // One customer's bill, line by line.
  await step(() => row().click());
  const body = () => P.textContent("#billBody").catch(() => "");
  ok("bills: the customer's bill shows each item's actual, dimensional and billed weight, and which was used",
    !!(await until(async () => (await P.locator("#billBody .bline[data-billline]").count()) === 4)) &&
      /300 lb.*495 lb.*495 lb\s*dimensional/.test(await P.textContent(`#billBody [data-billline="${codeFor(9701)}"]`)) &&
      /700 lb.*495 lb.*700 lb\s*actual/.test(await P.textContent(`#billBody [data-billline="${codeFor(9702)}"]`)) &&
      /not entered.*495 lb/.test(await P.textContent(`#billBody [data-billline="${codeFor(9703)}"]`)) &&
      /out /.test(await P.textContent(`#billBody [data-billline="${codeFor(9704)}"]`)),
    await body());
  // Add a charge: a wrong amount is refused; what is typed stays while another phone's change redraws the bill.
  await step(() => P.fill("#billAmt", "abc"));
  await step(() => P.locator("#billDesc").pressSequentially("Forklift"));
  await step(() => P.click("#billAddBtn"));
  ok("bills: an amount that isn't one is refused, nothing saved", /Type an amount/.test(await P.textContent("#billAddMsg")) && !(await list("charges")).length);
  await step(() => P.fill("#billAmt", "85"));
  await step(() => P.locator("#billDesc").focus());
  await put("items/bl1", { ...(await get("items/bl1")), weight: 310, t: Date.now() }); // another phone's change
  await until(async () => /310 lb/.test(await body()));
  ok("…another phone's change redraws the bill, and what is typed stays, the cursor in its box (standard 23)",
    /310 lb/.test(await body()) && (await P.inputValue("#billAmt")) === "85" && (await P.inputValue("#billDesc")) === "Forklift" && (await P.evaluate(() => document.activeElement?.id)) === "billDesc");
  await step(() => P.locator("#billDesc").pressSequentially(" and two people for an hour"));
  await step(() => P.click("#billAddBtn"));
  const ch = await until(async () => (await list("charges"))[0]);
  ok("bills: Add charge saves it on the ledger for this month and customer, and the total grows to $172.10",
    ch && ch.cents === 8500 && ch.kind === "manual" && ch.desc === "Forklift and two people for an hour" && ch.customer === cust && ch.by === "Sam R." &&
      !!(await until(async () => /\$172\.10/.test(await P.textContent("#billCustTotal")))),
    JSON.stringify(ch));
  { const ts = await tapSizes(P, "#billBody button, #billAdd input, #billAdd button"); ok("…the page's buttons and boxes are at least 44 px tall", ts.length >= 5 && tall44(ts), JSON.stringify(ts)); }
  await P.evaluate(() => document.getElementById("settings").scrollTo(0, 0)); await P.screenshot({ path: SHOTS + "bills-customer-desktop.png" }).catch(() => {});
  // Download Excel: the customer's sheet, line by line.
  const [dl] = await Promise.all([P.waitForEvent("download", { timeout: 15000 }), P.click('#billBody [data-billfocus="xlsx1"]')]).catch(() => [null]);
  const book = dl ? readXlsx(readFileSync(await dl.path())) : { sheets: [] },
    sh = book.sheets[0] ? values(book.sheets[0]) : [];
  ok("bills: Download Excel gives the customer's bill: each item's weights, the charge, the total",
    book.sheets.length === 1 && sh.some(r => r[0] === codeFor(9703) && r[7] === 495 && r[9] === "Dimensional" && r[13] === 24.75) && sh.some(r => r[1] === "Forklift and two people for an hour" && r[5] === 85) && sh.some(r => r[0] === "Total for " + new Date(m0).toLocaleDateString("en-US", { month: "long", year: "numeric" }) && r.includes(172.1)),
    JSON.stringify(sh.slice(0, 8)));
  await step(() => P.click(`#billBody [data-billremove="${ch?.id}"]`));
  ok("bills: Remove takes the charge off", !!(await until(async () => !(await list("charges")).length && /\$87\.10/.test(await P.textContent("#billCustTotal")))));
  // Supplies (wave 2A): Sam puts a blanket on the price list; Ana, a worker, adds 2 to a load from its pop-up; the bill
  // lists them under Supplies; Ana's Undo takes them off.
  await step(() => P.click("#billPlaceholder [data-billgo]"));
  await step(() => P.click("#supNew"));
  await step(() => P.fill("#supRows .suprow:last-child [data-supname]", "Blanket"));
  await step(() => P.fill("#supRows .suprow:last-child [data-supprice]", "15"));
  await step(() => P.click("#supSave"));
  const sl = await until(async () => (await get("meta/billing"))?.supplies);
  ok("bills: Sam adds Blanket at $15.00 to Settings › Billing's supplies list (and storage stays on the placeholder rates)",
    JSON.stringify(sl) === JSON.stringify([{ name: "Blanket", cents: 1500 }]) && !("divisor" in ((await get("meta/billing")) || {})), JSON.stringify(sl));
  // The loads above were written with no ch (the database's time of the change), so a phone already open never hears
  // them (catch-up sync, ADR 0016): this one is saved again with one, as the app saves.
  await put("items/bl3", { ...(await get("items/bl3")), ch: new Date() });
  await until(() => A.evaluate(() => !!window.__app?.peek?.("bl3")));
  await until(async () => { await search(A, "Bill Job"); return A.isVisible('#rlist [data-item="bl3"]'); });
  await step(async () => { await A.click('#rlist [data-item="bl3"]'); await A.waitForSelector('#floorDlg [data-supitem="bl3"]', { timeout: 5000 }); });
  await step(() => A.click('#floorDlg [data-supitem="bl3"]'));
  ok("bills: Ana's Add supplies says whose bill it goes on", !!(await until(() => A.isVisible("#supply"))) && /Billtest Co's bill/.test(await A.textContent("#supFor")), await A.textContent("#supFor").catch(() => ""));
  { const ts = await tapSizes(A, "#supply button, #supply select, #supply input"); ok("…its buttons and boxes are at least 44 px tall", ts.length >= 3 && tall44(ts), JSON.stringify(ts)); }
  await A.screenshot({ path: SHOTS + "supplies-add-phone.png" }).catch(() => {});
  await step(() => A.fill("#supQty", "2"));
  await step(() => A.click("#supAdd"));
  const sc = await until(async () => (await list("charges")).find(c => c.kind === "supplies"));
  ok("bills: Add to bill saves Blanket × 2, $30.00, on Billtest Co's bill for this month, with the load's label and who added it",
    sc && sc.cents === 3000 && sc.qty === 2 && sc.unit === 1500 && sc.item === codeFor(9703) && sc.by === "Ana T." && sc.customer === cust, JSON.stringify(sc));
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); await row().click(); });
  ok("bills: Sam's bill lists it under Supplies, with the label, and the total grows to $117.10",
    !!(await until(async () => /Blanket × 2/.test(await P.textContent('#billBody [data-billsec="supplies"]').catch(() => "")) && /\$117\.10/.test(await P.textContent("#billCustTotal")))) &&
      (await P.textContent('#billBody [data-billsec="supplies"]')).includes("on " + codeFor(9703).slice(2)),
    await P.textContent('#billBody [data-billsec="supplies"]').catch(() => ""));
  await P.screenshot({ path: SHOTS + "supplies-bill-desktop.png" }).catch(() => {});
  await step(() => A.click('#floorDlg [data-supitem="bl3"]'));
  await A.screenshot({ path: SHOTS + "supplies-undo-phone.png" }).catch(() => {});
  await step(() => A.click("#supRecent [data-supundo]"));
  ok("bills: Ana's Undo takes it off the bill", !!(await until(async () => !(await list("charges")).length && /\$87\.10/.test(await P.textContent("#billCustTotal")))));
  await step(async () => { await A.keyboard.press("Escape"); await A.keyboard.press("Escape"); await clearSearch(A); await toMap(A); });
  // Settings › Billing held open while another admin changes the divisor: saving the rate leaves their divisor (standard 7).
  await step(() => P.click("#billPlaceholder [data-billgo]"));
  await step(() => P.waitForSelector("#billCard", { timeout: 5000 }));
  await step(() => P.fill("#billRate", "0.1"));
  await step(() => P.fill("#bill-out-crate", "7.50"));
  await put("meta/billing", { method: "lb", rates: { lb: 0.05 }, divisor: 166, partial: "full" });
  const followed = !!(await until(async () => (await P.inputValue("#billDivisor")) === "166"));
  await step(() => P.click("#billSave"));
  const bs = await until(async () => { const d = await get("meta/billing"); return d?.rates?.lb === 0.1 && d; });
  ok("bills: saving the rate keeps another admin's newer divisor, and the box followed it while unchanged here (standard 7)", followed && bs && bs.divisor === 166 && bs.partial === "full", JSON.stringify(bs));
  ok("…and saves the crate's out price for handling", bs && bs.handling?.crate?.out === 7.5, JSON.stringify(bs?.handling));
  await P.evaluate(() => document.getElementById("billCard").scrollIntoView()); await P.screenshot({ path: SHOTS + "billing-handling-desktop.png" }).catch(() => {});
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); });
  ok("bills: with saved rates the placeholder note goes, and the bill uses them ($0.10 a lb, divisor 166: 579 lb dimensional)",
    !!(await until(async () => /\$/.test((await row().textContent().catch(() => "")) || "") && !(await P.isVisible("#billPlaceholder")))) && !!(await until(async () => { await row().click().catch(() => {}); return /579 lb/.test(await body()); })),
    await body());
  ok("bills: Handling lists the crate shipped this month at its out price, $7.50", /Handling[\s\S]*\$7\.50/.test(await P.textContent('#billBody [data-billsec="handling"]').catch(() => "")), await body());
  // Last month: ended, not closed. Close it: each customer's bill saved; Reopen deletes them again.
  await step(() => P.click("#billBody [data-billback]"));
  ok("…and the list then has Storage, Handling and Total columns", !!(await until(async () => JSON.stringify(await billCols()) === '["Customer","Storage","Handling","Total"]')), JSON.stringify(await billCols()));
  await step(() => P.click('#billBody [data-billmonth="-1"]'));
  ok("bills: last month says it has ended and isn't closed, with Close and the day to close it by", !!(await until(async () => /Ended, not closed/.test(await P.textContent("#billState")) && (await P.isVisible("#billBody [data-billclose]")) && /Close it by \w+ \d+/.test(await P.textContent("#billDue")))));
  await step(() => P.click("#billBody [data-billclose]"));
  const closed = await until(async () => (await list("bills")).find(b => b.customer === cust));
  ok("bills: Close saves each customer's bill with its lines and the rates used, and the page says Closed",
    closed && closed.sections.storage.lines.length === 5 && closed.sections.storage.rate === 0.1 && closed.sections.handling?.cents === 750 && closed.by === "Sam R." && !!(await until(async () => /Closed/.test(await P.textContent("#billState")))),
    JSON.stringify(closed && { cents: closed.cents, n: closed.sections.storage.lines.length }));
  await step(() => row().click());
  ok("…a closed month's bill can't take a new charge", !!(await until(() => P.isVisible("#billWho"))) && !(await P.isVisible("#billAdd")));
  await step(() => P.click("#billBody [data-billback]"));
  await step(() => P.click('#billBody [data-billreopen=""]'));
  ok("bills: Reopen asks first, saying shipped items over 60 days old drop off", /60 days/.test(await P.textContent("#billReopenAsk").catch(() => "")) && !!(await list("bills")).length);
  await step(() => P.click('#billBody [data-billreopen="yes"]'));
  ok("…and Reopen deletes the saved bills", !!(await until(async () => !(await list("bills")).length && /Ended, not closed/.test(await P.textContent("#billState")))));
  // Screenshots for the PR: the month on a phone (Sam's page made phone-sized), in day lights.
  { const vp = P.viewportSize(); await P.setViewportSize({ width: 390, height: 844 }); await step(() => P.click('#billBody [data-billmonth="1"]')); await P.waitForTimeout(400); await P.screenshot({ path: SHOTS + "bills-month-phone.png" }).catch(() => {}); await step(() => row().click()); await P.waitForTimeout(300); await P.screenshot({ path: SHOTS + "bills-customer-phone.png" }).catch(() => {}); await P.setViewportSize(vp); }
  await step(() => toMap(P));
  // Put back: the starting rates, the test items shipped.
  await remove("meta/billing");
  for (const id of ["bl1", "bl2", "bl3", "bl6"]) await put("items/" + id, { ...(await get("items/" + id)), status: "shipped", floor: null, shippedAt: Date.now(), dock: 1 });
}
await sectionClean("bills (ADR 0027)");
// ================= first-time tours (TR, src/tour.js) =================
// The first time someone opens the map on a phone or computer, a tour: a worker's daily work, an admin's then the admin
// part. Seen is kept on that phone (Alvaro's pick), so a reload doesn't show it again; Help › Tours plays it again.
{
  const step = f => f().catch(e => console.log("    tour step: " + String(e.message).split("\n")[0]));
  const card = p => p.waitForSelector("#tourCard:not([hidden])", { timeout: 8000 }).then(() => true).catch(() => false);
  const title = p => p.evaluate(() => document.getElementById("tourTitle")?.textContent || "");
  // The ring is showing and sits on the first showing element of sel.
  const ringOn = (p, sel) => p.evaluate(sel => {
    const r = document.querySelector(".tourring"), el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length);
    if (!r || r.hidden || !el) return false;
    const a = r.getBoundingClientRect(), b = el.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2 && b.width > 0;
  }, sel);
  const press = (p, what) => p.click(`#tourCard [data-tour="${what}"]`);
  await allow("tia@example.com");
  await allow("ada@example.com", { admin: true });

  // A worker, on a phone: the tour shows by itself, seven stops with no admin one, the ring on Scan at stop 2.
  const W = await person("tia@example.com", "Tia Worker", { ...devices["Pixel 7"] }, { tour: true });
  let shown = false, scanRing = false, stops = [], tags = 0, sizes = [];
  await step(async () => {
    shown = (await card(W.page)) && /^Hi Tia, welcome/.test(await title(W.page));
    sizes = await tapSizes(W.page, "#tourCard .btn");
    await press(W.page, "next");
    scanRing = await ringOn(W.page, "#scanFab");
    stops.push(await title(W.page));
    for (let k = 0; k < 10 && (await W.page.locator('#tourCard [data-tour="next"]').count()); k++) {
      tags += await W.page.locator("#tourCard .ttag").count();
      await press(W.page, "next");
      stops.push(await title(W.page));
    }
    tags += await W.page.locator("#tourCard .ttag").count();
    await press(W.page, "end");
  });
  ok("tours: a worker's first visit shows the tour by itself: 7 stops, none for admins, the ring on Scan, buttons 44 px", shown && scanRing && stops.length === 6 && stops[5] === "Your menu" && tags === 0 && sizes.length >= 2 && tall44(sizes), JSON.stringify({ shown, scanRing, stops, tags, sizes }));
  // Seen on this phone: a reload shows no tour. Help › Tours (Help showing, standard 30): no admin part for a worker,
  // and Take the tour plays it again over the map.
  let again = true, helpOk = false, replay = false;
  await step(async () => {
    await W.page.reload();
    await W.page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
    await W.page.waitForTimeout(3500);
    again = await W.page.isVisible("#tourCard");
    await W.page.click("#acct"); await W.page.click("#acctHelp");
    helpOk = (await W.page.isVisible("#tourAll")) && !(await W.page.isVisible("#tourAdmin")) && !(await W.page.isVisible("#support"));
    await W.page.click("#tourAll");
    replay = (await card(W.page)) && (await W.page.isHidden("#settings")) && /^Hi Tia/.test(await title(W.page));
  });
  ok("tours: …not again after a reload; Help › Take the tour plays it again over the map, with no admin part and no Contact support for a worker", !again && helpOk && replay, JSON.stringify({ again, helpOk, replay }));
  ok("no errors in the console (tours, worker)", W.errors.length === 0, W.errors.slice(0, 3).join(" | "));
  await W.ctx.close();

  // An admin, on a computer: Just the admin part, Edit floor plan, Bills in the account menu, then People on Settings.
  // Esc there ends only the tour: Settings stays (standard 31).
  const A = await person("ada@example.com", "Ada Admin", {}, { tour: true });
  let a = {};
  await step(async () => {
    a.shown = await card(A.page);
    await press(A.page, "adminpart");
    a.intro = await title(A.page);
    await press(A.page, "next");
    a.edit = await ringOn(A.page, "#editPlan");
    await press(A.page, "next");
    a.bills = (await A.page.isVisible("#acctMenu")) && (await ringOn(A.page, "#acctBills"));
    await press(A.page, "next");
    a.people = (await A.page.isVisible("#setMain")) && (await A.page.isHidden("#acctMenu")) && (await ringOn(A.page, "#peopleCard"));
    await A.page.keyboard.press("Escape");
    await A.page.waitForTimeout(300);
    a.esc = (await A.page.locator("#tourCard").count()) === 0 && (await A.page.isVisible("#setMain"));
  });
  ok("tours: an admin's Just the admin part rings Edit floor plan, Bills in the menu and People on Settings; Esc ends only the tour", a.shown && a.intro === "Now what only admins can do" && a.edit && a.bills && a.people && a.esc, JSON.stringify(a));
  ok("no errors in the console (tours, admin)", A.errors.length === 0, A.errors.slice(0, 3).join(" | "));
  await A.ctx.close();
  await disallow("tia@example.com");
  await disallow("ada@example.com");
}

await sectionClean("first-time tours (TR)");
// ================= errors on phones reach Alvaro (src/errors.js, docs/error-alerts.md) =================
// The server part isn't running here: its reportError is answered by the test, which keeps what each call sent.
{
  await allow("eve@example.com");
  const v = await person("eve@example.com", "Eve Test");
  const got = [];
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
  await v.page.route("**/reportError", r => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    got.push(JSON.parse(r.request().postData() || "{}").data);
    r.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: '{"result":{"ok":true}}' });
  });
  // Thrown twice from the same place in the page's own script, as an app bug in a loop would.
  const boom = msg => v.page.evaluate(m => { const s = document.createElement("script"); s.textContent = `for (let i = 0; i < 2; i++) setTimeout(() => { throw new Error(${JSON.stringify(m)}); });`; document.body.append(s); }, msg);
  await boom("Test error one");
  await until(() => got.length, 5000);
  await v.page.waitForTimeout(500);
  ok("errors: an error the app didn't catch is sent to the server once, with what it says and where, and no email", got.length === 1 && got[0].message === "Test error one" && got[0].page === "/" && /Test error one/.test(got[0].stack) && !JSON.stringify(got).includes("example.com"), JSON.stringify(got).slice(0, 300));
  await v.ctx.setOffline(true);
  await boom("Test error two");
  await v.page.waitForTimeout(800);
  const whileOff = got.length;
  await v.ctx.setOffline(false);
  await until(() => got.length > 1, 5000);
  ok("errors: one that happens offline is kept on the phone and sent once it's back online", whileOff === 1 && got.length === 2 && got[1].message === "Test error two" && got[1].online === false, `${whileOff} then ${JSON.stringify(got.slice(1)).slice(0, 200)}`);
  await v.ctx.close();
  await disallow("eve@example.com");
}

await sectionClean("errors on phones");
// ================= taken off the allowed list while using the map =================
{
  await allow("carl@example.com");
  const v = await person("carl@example.com", "Carl Test");
  await disallow("carl@example.com");
  await put("items/nudge", { code: codeFor(901), job: "Nudge", po: "", type: "box", l: 10, w: 10, h: 10, rack: null, flag: false, by: "Sam R.", t: Date.now(), status: "needsSpot" }); // a change, so the map hears from the database
  const sent = !!(await v.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false));
  // Failed once on GitHub (2026-12-07, not reproduced here in 22 tries): say what the page was doing if it happens again.
  const why = sent ? "" : await v.page.evaluate(() => JSON.stringify({ url: location.pathname, sync: window.__netDbg || "none", gate: document.getElementById("gateTitle")?.textContent || "", gateShown: !document.getElementById("gate")?.hidden, nudgeReachedPage: !!(window.__app && window.__app.peek("nudge")) })).catch(e => "page gone: " + e.message);
  ok("someone taken off the allowed list is sent to the not-authorized page", sent, why + " errors: " + v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

await sectionClean("taken off the allowed list while using the map");
// ================= old map's boxes: not brought over (ADR 0009) =================
{
  await clearAll(); await allow("sam@example.com");
  await put("boxes/b1", { label: "Job 1", shape: "square", status: "stored", spot: "R2", side: "w", level: "top", pos: .3, movedBy: "Sam" });
  const v = await person("sam@example.com", "Sam Rivera");
  await v.page.waitForTimeout(1500);
  ok("Bring over is gone: no button, and the old boxes stay out of the map", !(await v.page.locator("#importBtn").count()) && !/Bring over/i.test(await v.page.textContent("body")) && (await tiles(v.page)).startsWith("0"));
  ok("…and the old boxes are left untouched", (await list("boxes")).length === 1 && (await list("items")).length === 0);
  ok(`no errors in the console (old boxes)`, v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

await sectionClean("old map's boxes: not brought over (ADR 0009)");
ok("no errors in the console (Sam)", sam.errors.length === 0, sam.errors.slice(0, 3).join(" | "));
ok("no errors in the console (Ana)", ana.errors.length === 0, ana.errors.slice(0, 3).join(" | "));
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
