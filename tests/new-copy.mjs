// A new customer's copy (SU:2a, ADR 0015): built with no built-in plan, against the emulators, in a real browser.
// Every screen works with only the walls and no racks, and nothing of GK's shows. Short on purpose: the long checks
// (tests/e2e.mjs) run on GK's copy.
// Run with:  npm run test:copy      (builds dist-copy as a made-up company's copy first)
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { CLOSED_STREAM, COMMIT, REFUSED, RETRIED } from "./emulator-400s.mjs";
import { clearAll, clearAuth, allow, put, get } from "./seed.mjs";
import { codeFor, toDoc } from "../src/model.js";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const DIST = fileURLToPath(new URL("../dist-copy/", import.meta.url)), PORT = 4331, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../test-results/", import.meta.url));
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
// Tap targets (standard 10), measured once animations have finished, as tests/e2e.mjs does.
const tapSizes = (p, sel) => p.evaluate(async sel => {
  const ends = document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}));
  await Promise.race([Promise.all(ends), new Promise(r => setTimeout(r, 2000))]);
  return [...document.querySelectorAll(sel)].map(e => { const b = e.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), what: e.name || e.id || e.textContent.trim().slice(0, 24) }; });
}, sel);
const tall44 = s => s.length > 0 && s.every(x => x.h >= 43.5);
// The setup screen's boxes, choices and buttons on the question showing (TU:1: the others are hidden).
const SU_TAPS = "#setup input:not([type=radio]):not([type=checkbox]):not([type=file]), #setup .supkh, #setup .btn:not([hidden]), #setup .thpick button";
const suTaps = async p => (await tapSizes(p, SU_TAPS)).filter(x => x.w > 0);
// Space between the Company name box and Choose logo under it, in px (negative: they overlap). Null if either isn't showing.
const logoGap = p => p.evaluate(() => { const n = document.getElementById("suName"), c = document.getElementById("suChoose"); if (!n || !c || !n.offsetParent || !c.offsetParent) return null; return Math.round(c.getBoundingClientRect().top - n.getBoundingClientRect().bottom); });
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };

const browser = await chromium.launch();
async function person(email, name, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; dispatchEvent(new Event("afterprint")); }; });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { const url = (m.location() && m.location().url) || ""; if (m.type() === "error" && !/apis\.google\.com|fonts\.(googleapis|gstatic)\.com/.test(url) && !CLOSED_STREAM.test(url) && !(COMMIT.test(url) && /status of (400|409)/.test(m.text()))) errors.push(m.text() + " @ " + url); });
  // As tests/e2e.mjs: a write refused for any reason but the retried label numbers is still an error, with what was sent.
  page.on("response", async r => {
    if (!REFUSED.includes(r.status()) || !COMMIT.test(r.url())) return;
    const body = await r.text().catch(() => ""), sent = r.request().postData() || "";
    if (!RETRIED(body, sent)) errors.push("refused write: " + sent.slice(0, 600) + " -> " + body.slice(0, 200));
  });
  page.on("pageerror", e => errors.push("page error: " + e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(([e, n]) => window.__testSignIn(e, n), [email, name]);
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
  return { ctx, page, errors };
}
// Words of GK's that must never show on another company's copy: its name, tenants, racks' aisle letters on screen.
const GK_WORDS = /GK|JK\b|HumRo|24hrOffice|Rack [1-5]\b|Forklift charging|Truck pickup/,
  // Once this copy has added racks of its own (SU:3a), "Rack 1" is its own: the rest still mustn't show.
  GK_NAMES = /GK|JK\b|HumRo|24hrOffice|Forklift charging|Truck pickup/;
const pageWords = p => p.evaluate(() => document.title + "\n" + document.body.innerText + "\n" + [...document.querySelectorAll("svg text, svg title")].map(t => t.textContent).join("\n"));

try {
  await clearAll(); await clearAuth();
  await allow("kim@example.com", { admin: true }); await allow("lou@example.com");

  // ---- an admin on a computer opens the new copy for the first time ----
  const kim = await person("kim@example.com", "Kim Admin");
  const P = kim.page;

  // ---- Set up your warehouse (SU:3b): the admin's first visit; a worker meanwhile ----
  // Every step gives up quietly, so a sabotaged one fails its check instead of stopping the run (standard 14).
  const softly = f => (...a) => f(...a).catch(() => {}),
    sClick = softly((sel, o) => P.click(sel, { timeout: 3000, ...o })),
    sFill = softly((sel, v) => P.fill(sel, v, { timeout: 3000 })),
    sCheck = softly(sel => P.check(sel, { timeout: 3000 })),
    sTxt = sel => P.textContent(sel, { timeout: 2000 }).then(t => t || "", () => ""),
    setupShown = () => P.isVisible("#setup");
  ok("SU:3b: an admin's first visit shows Set up your warehouse over the map, the company's name filled in", !!(await until(setupShown, 8000)) && (await P.inputValue("#suName").catch(() => "")) === NAME && (await P.evaluate(() => document.activeElement.id)) === "suTitle");
  ok("SU:3b: …the map underneath can't take the cursor", await P.evaluate(() => !document.querySelector("#setup").hidden && document.querySelector("#stage").inert === true));
  // One question at a time (TU:1): each step's boxes, choices and buttons measured as it shows.
  const suStepNow = () => P.evaluate(() => +(document.querySelector("#setup [data-sustep]:not([hidden])") || {}).dataset?.sustep || 0);
  const suSizes = await suTaps(P);
  const lg = await logoGap(P);
  ok("SU:3b: …Choose logo sits under the Company name box, clear of it, on a computer", lg !== null && lg >= 8, String(lg));
  await P.screenshot({ path: SHOTS + "setup-desktop.png" });
  ok("TU:1: the setup screen asks one question at a time: Company first, Step 1 of 4, no Back", (await suStepNow()) === 1 && /Step 1 of 4/.test(await sTxt("#suCount")) && !(await P.isVisible("#suBack")) && /Next/.test(await sTxt("#suGo")));
  await sClick("#suGo");
  suSizes.push(...(await suTaps(P)));
  await P.screenshot({ path: SHOTS + "setup-start-desktop.png" });
  await sClick("#suGo");
  await sCheck('[name="suSize"][value="yes"]');
  suSizes.push(...(await suTaps(P)));
  ok("SU:3b: …its boxes, choices and buttons are at least 44 px tall on a computer", tall44(suSizes), JSON.stringify(suSizes.filter(x => x.h < 43.5)));
  await sClick("#suGo");
  ok("SU:3b: …Yes with no building size is refused, saying why, staying on that question, and nothing is saved", /real length and width, or choose Not yet/.test(await sTxt("#suMsg")) && (await suStepNow()) === 3 && !(await get("meta/layout")) && (await setupShown()), await sTxt("#suMsg"));
  // Back keeps what was typed: the length typed on step 3, the name typed on step 1.
  await sFill("#suLen", "200");
  await sClick("#suBack"); await sClick("#suBack");
  const backAt1 = (await suStepNow()) === 1;
  await sFill("#suName", NAME + " X");
  await sClick("#suGo"); await sClick("#suGo");
  const at3 = (await suStepNow()) === 3;
  await sClick("#suBack"); await sClick("#suBack");
  const nameKept = (await P.inputValue("#suName").catch(() => "")) === NAME + " X";
  await sFill("#suName", NAME);
  await sClick("#suGo"); await sClick("#suGo");
  ok("TU:1: Back and Next keep what was typed (the name on Company, the length on Building size, Yes still chosen)", backAt1 && at3 && nameKept && (await suStepNow()) === 3 && (await P.inputValue("#suLen").catch(() => "")) === "200" && (await P.isChecked('[name="suSize"][value="yes"]').catch(() => false)));
  // A worker meanwhile: the walls-only map (it is showing: its walls are drawn), no setup screen.
  const lou0 = await person("lou@example.com", "Lou Worker");
  await lou0.page.waitForTimeout(2000); // the floor plan heard from the database (none saved yet)
  ok("SU:3b: a worker meanwhile sees the walls-only map, never the setup screen", (await lou0.page.evaluate(() => !!document.querySelector("#planwrap svg .p-floor") && !document.querySelector("#planwrap [data-rack], #planwrap [data-floor]"))) && !(await lou0.page.isVisible("#setup")) && !(await lou0.page.isVisible("#setupOpen")));
  ok("…no errors on the worker's computer", lou0.errors.length === 0, lou0.errors.slice(0, 3).join(" | "));
  await lou0.ctx.close();
  // Settings opens over it (People can be added before setting up); ‹ Map goes back to it.
  await sClick("#acct"); await sClick("#acctSettings");
  const overIt = await P.isVisible("#settings");
  await sClick("#setBack");
  ok("SU:3b: Settings opens over the setup screen, and ‹ Map goes back to it, the map still covered", overIt && !(await P.isVisible("#settings")) && (await setupShown()) && (await P.evaluate(() => document.querySelector("#stage").inert === true)));
  // Another admin renames the company while the setup screen is open: the box follows (nothing typed in it), and Set up
  // the map doesn't put the old name back (standards 7 and 23).
  await put("meta/company", { name: "Example Storage East" });
  await until(async () => (await P.inputValue("#suName").catch(() => "")) === "Example Storage East", 5000);
  // An empty sketch (Not yet: no building size, though a length was typed under Yes): saved as the floor plan's first
  // save, then Edit floor plan opens.
  await sClick("#suBack");
  await sCheck('[name="suStart"][value="empty"]');
  await sClick("#suGo");
  await sCheck('[name="suSize"][value="no"]');
  await sClick("#suGo");
  const suSizes4 = await suTaps(P);
  ok("TU:1: What you track's boxes and buttons are at least 44 px tall on a computer", tall44(suSizes4), JSON.stringify(suSizes4.filter(x => x.h < 43.5)));
  // What you track (wave 5): Item # off, BOL added.
  await sClick("#suTrack [data-tkadd]");
  await sFill("#suTrack .tkrow [data-tkname]", "BOL");
  await P.uncheck('#suTrack [data-tk="itemNo"]').catch(() => {});
  await P.locator("#suTrack").locator("xpath=..").screenshot({ path: SHOTS + "setup-what-you-track.png" }).catch(() => {});
  await sClick("#suGo");
  const L1 = await until(async () => { const l = await get("meta/layout"); return l && l.rev === 1 ? l : null; }, 8000);
  ok("SU:3b: Set up the map (an empty sketch, Not yet) saves the walls only, with no size, and opens Edit floor plan", !!L1 && L1.items.length === 1 && L1.items[0].lengthFt == null && L1.items[0].widthFt == null && !L1.items[0].measured && !!(await until(() => P.isVisible("#edbar"), 5000)) && !(await setupShown()), JSON.stringify(L1 && L1.items));
  await sClick('#edbar [data-ed-act="cancel"]');
  await until(async () => !(await P.isVisible("#edbar")), 5000);
  ok("SU:3b: …it doesn't come back once the map is set up (the floor plan shows, with no way back to it)", (await P.isVisible("#planwrap svg")) && !(await setupShown()) && !(await P.isVisible("#setupOpen")));
  // Saved just after the floor plan, so waited for (CI, PR 130), and read before the name check: both are in that save.
  const tracks = f => f?.po === true && f.itemNo === false && JSON.stringify(f.own?.map(o => [o.id, o.name, o.on])) === JSON.stringify([["c1", "BOL", true]]);
  ok("wave 5: …and saves what you track: PO on, Item # off, BOL", !!(await until(async () => tracks((await get("meta/company"))?.fields))), JSON.stringify((await get("meta/company"))?.fields));
  ok("SU:3b: …another admin's newer company name isn't put back by Set up the map (standard 7)", (await get("meta/company"))?.name === "Example Storage East" && (await P.textContent(".brand span")) === "Example Storage East");
  await put("meta/company", { name: NAME });
  await until(async () => (await P.textContent(".brand span")) === NAME, 5000);
  // The setup checklist (SU:4) on this empty sketch: 9 steps (no Measure every shape), Draw your racks and shelves next.
  await until(() => P.isVisible("#sck"), 5000);
  const sk = await P.evaluate(() => [...document.querySelectorAll("#sck li")].map(l => l.textContent));
  ok("SU:4: on an empty sketch the setup checklist has 9 steps (Add people already ticked: Lou is on the list), no Measure every shape, and Draw your racks and shelves is next", /1 of 9 done/.test(await sTxt("#sck .sckh")) && sk.length === 9 && !sk.some(t => /Measure every shape/.test(t)) && /^Draw your racks and shelves/.test(await sTxt("#sck li.next")), JSON.stringify(sk));
  // Show me on a step waiting for racks (depth) shows the step it waits on: Add.
  await sClick('#sck [data-sck-show="depth"]');
  await until(() => P.isVisible(".coach"), 5000);
  const waitRing = await P.evaluate(() => { const r = document.querySelector(".coach"), el = document.querySelector('#edbar [data-ed-act="add"]'); if (!r || !el) return false; const a = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1; });
  ok("SU:4: …Show me on a step that waits for racks (depth) points at Add instead", (await P.isVisible("#edbar")) && waitRing);
  await P.keyboard.press("Escape");
  await sClick('#edbar [data-ed-act="cancel"]');
  await until(async () => !(await P.isVisible("#edbar")), 5000);
  await sClick('#sck [data-sck-show="draw"]');
  await until(() => P.isVisible(".coach"), 5000);
  const drawRing = await P.evaluate(() => { const r = document.querySelector(".coach"), el = document.querySelector('#edbar [data-ed-act="add"]'); if (!r || !el) return false; const a = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1; });
  ok("SU:4: Show me (draw) opens Edit floor plan and rings Add", (await P.isVisible("#edbar")) && drawRing);
  await P.keyboard.press("Escape");
  await sClick('#edbar [data-ed-act="cancel"]');
  await until(async () => !(await P.isVisible("#edbar")), 5000);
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
  // Print labels is on Scanning info, opened from the account menu.
  await P.click("#acct"); await P.click("#acctScan");
  await P.locator("#labels > .card").scrollIntoViewIfNeeded();
  const kinds = await P.$$eval("#labWhat option", o => o.map(x => x.value));
  ok("Print labels offers shelf labels", kinds.includes("shelf"), JSON.stringify(kinds));
  await P.selectOption("#labWhat", "shelf");
  const shelfOpt = await until(async () => (await P.textContent("#labShelf")).trim(), 5000); // drawn once the section is in view
  ok("…Shelf labels lists the new shelf with the first letter, A", shelfOpt === "Shelf 1 · A", String(shelfOpt));
  await P.click("#labPrint");
  ok("…and print", !!(await until(() => P.evaluate(() => window.__printed >= 1), 5000)));
  await P.click("#scanBack");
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

  // ---- add and delete racks (SU:3a) ----
  // The shelf above has the letter A, so the racks' letters start at B.
  // A sabotaged step must fail its check, never stop the run (standard 14): every action here gives up quietly.
  const quiet = f => (...a) => f(...a).catch(() => {}),
    tap = quiet((sel, o) => P.click(sel, { timeout: 3000, ...o })),
    tapCheck = quiet(sel => P.check(sel, { timeout: 3000 })),
    tapFill = quiet((sel, v) => P.fill(sel, v, { timeout: 3000 })),
    tapPress = quiet((sel, k) => P.press(sel, k, { timeout: 3000 })),
    tapSelect = quiet((sel, v) => P.selectOption(sel, v, { timeout: 3000 })),
    txt = sel => P.textContent(sel, { timeout: 2000 }).then(t => t || "", () => "");
  const racksDoc = async () => (await get("meta/racks"))?.racks || {};
  const edOpen = async () => { await P.evaluate(() => document.querySelector("#planwrap").scrollIntoView()); if (!(await P.isVisible("#edbar"))) await tap("#editPlan"); await until(() => P.isVisible("#edbar"), 5000); };
  const edSave = async () => { await tap('#edbar [data-ed-act="save"]'); await until(async () => !(await P.isVisible("#edbar")), 8000); };
  const pick = async id => { await P.focus(`#planwrap [data-ed="${id}"]`, { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(250); };
  const panel = () => txt("#edpanel");
  const askRack = async () => { await tap('#edbar [data-ed-act="add"]'); await tap('#edbar [data-ed-add="rack"]'); };
  const addRack = async (sides, len = "1200") => { await askRack(); await tapCheck(`[name="edRackSides"][value="${sides}"]`); await tapFill("#edRackLen", len); await tap('#edbar [data-ed-act="addrack"]'); };
  const onPlan = id => P.evaluate(id => !!document.querySelector(`#planwrap [data-ed="${id}"]`), id);
  await edOpen();
  await tap('#edbar [data-ed-act="add"]');
  ok("SU:3a: Add offers Rack first on a new copy", (await txt("#edbar [data-ed-add]")) === "Rack");
  await tap('#edbar [data-ed-add="rack"]');
  ok("SU:3a: Add › Rack asks the length, levels and aisles, with the cursor in Length", (await P.evaluate(() => document.activeElement.id)) === "edRackLen" && (await P.isVisible("#edRackLv")) && (await P.locator('[name="edRackSides"]').count()) === 3);
  ok("SU:3a: …it says the letters it gets, left side first: B and C after the shelf's A", /\(here B and C\)/.test(await txt("#edRackNext")), await txt("#edRackNext"));
  await tapCheck('[name="edRackSides"][value="e"]');
  ok("SU:3a: …one side only: one letter, B", /letter \(here B\)/.test(await txt("#edRackNext")), await txt("#edRackNext"));
  ok("SU:3a: …its boxes, choices and buttons are at least 44 px tall on a computer", tall44(await tapSizes(P, "#edAddSize input:not([type=radio]), #edAddSize .chk, #edAddSize .btn")), JSON.stringify(await tapSizes(P, "#edAddSize input:not([type=radio]), #edAddSize .chk, #edAddSize .btn")));
  await tapCheck('[name="edRackSides"][value="both"]');
  await tapFill("#edRackLen", "11");
  await tap('#edbar [data-ed-act="addrack"]');
  ok("SU:3a: …a length under 12 in is refused and nothing is added", /whole inches, 12 to 10,000/.test(await txt("#edbar")) && !(await onPlan("R1")));
  await tapFill("#edRackLen", "10001");
  await tap('#edbar [data-ed-act="addrack"]');
  ok("SU:3a: …and one over 10,000 in", /whole inches, 12 to 10,000/.test(await txt("#edbar")) && !(await onPlan("R1")));
  await tapFill("#edRackLen", "1200");
  await tap('#edbar [data-ed-act="addrack"]');
  ok("SU:3a: …Add rack puts Rack 1 on the plan, selected, saying it gets aisles B and C when saved", (await onPlan("R1")) && /Rack 1/.test(await txt("#edpanel h3")) && /gets aisles B and C when the floor plan is saved/.test(await panel()), (await panel()).slice(0, 200));
  await edSave();
  const r1 = (await until(async () => (await racksDoc()).R1, 8000)) || {};
  ok("SU:3a: Save gives Rack 1 aisles B and C in the database, 1,200 in, 3 levels marked check this", r1.kind === "rack" && r1.sides?.w === "B" && r1.sides?.e === "C" && r1.len === 1200 && r1.levels?.length === 3 && r1.levelsGuess === true, JSON.stringify(r1));
  ok("SU:3a: …the fill card lists Aisle B and Aisle C on Rack 1", /Aisle B\s*Rack 1[\s\S]*Aisle C\s*Rack 1/.test(await txt("#fill")), (await txt("#fill")).slice(0, 160));
  await edOpen();
  await addRack("e");
  await edSave();
  ok("SU:3a: a rack with only a right side gets one letter, D", (await until(async () => (await racksDoc()).R2?.sides?.e === "D", 8000)) && !(await racksDoc()).R2.sides.w);

  // An item on Rack 2: it can't be deleted.
  await put("items/copy2", toDoc({ code: codeFor(2), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "R2", side: "e", level: "l1", at: 0, flag: false, by: "Kim A.", t: Date.now(), status: "stored" }));
  await until(() => P.evaluate(() => /1 item/.test(document.querySelector("#fill").textContent)), 8000);
  await edOpen();
  await pick("R2");
  ok("SU:3a: a saved rack's panel names its aisle and says its letters can still be given back", /Known as Rack 2 · aisle D\. Its rack labels haven't been printed/.test(await panel()), (await panel()).slice(0, 200));
  await tap('#edpanel [data-ed-act="delete"]');
  ok("SU:3a: …a rack with an item on it can't be deleted", /Move the 1 item off Rack 2 first/.test(await txt("#edbar")) && (await onPlan("R2")));
  await tap('#edbar [data-ed-act="cancel"]');

  // Rack 1's labels printed: from now on B and C are never given again.
  await tap("#acct"); await tap("#acctScan");
  await tapSelect("#labWhat", "rack");
  await until(async () => (await P.$$eval("#labFace option", o => o.map(x => x.value))).includes("R1w"), 5000);
  ok("SU:3a: Print labels › Rack labels lists the new racks' aisles", JSON.stringify(await P.$$eval("#labFace option", o => o.map(x => x.value))) === JSON.stringify(["R1w", "R1e", "R2e"]), JSON.stringify(await P.$$eval("#labFace option", o => o.map(x => x.value))));
  await tapSelect("#labFace", "R1w");
  await tap("#labPrint");
  const printedDoc = async () => (await get("meta/printed"))?.racks || {};
  ok("SU:3a: …printing Rack 1's labels marks it printed", !!(await until(async () => (await printedDoc()).R1 === true, 8000)) && !(await printedDoc()).R2);

  await tap("#scanBack");
  // Rack 2 emptied and deleted (its labels never printed): D is given back. Undo brings it back first.
  await put("items/copy2", toDoc({ code: codeFor(2), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "S1", side: "f", level: "l1", at: 0, flag: false, by: "Kim A.", t: Date.now(), status: "stored" }));
  await until(() => P.evaluate(() => !/Rack 2 · 1 item/.test(document.querySelector("#fill").textContent)), 8000);
  await edOpen();
  await pick("R2");
  await tap('#edpanel [data-ed-act="delete"]');
  ok("SU:3a: an empty rack never printed is deleted at once, saying aisle D is given back when saved", !(await onPlan("R2")) && /aisle D is given back for the next rack/.test(await txt("#edbar")));
  await tap('#edbar [data-ed-act="undo"]');
  ok("SU:3a: …Undo brings it back", await onPlan("R2"));
  await pick("R2");
  await tap('#edpanel [data-ed-act="delete"]');

  // Rack 1 (printed) asks first; Keep it keeps it; an item put on it after the question makes Delete refuse.
  await pick("R1");
  await tap('#edpanel [data-ed-act="delete"]');
  ok("SU:3a: a rack whose labels were printed asks before it's deleted, naming B and C", /Delete Rack 1\? Its labels were printed, so B and C are never given to another rack/.test(await txt("#edpanel .edask")) && (await onPlan("R1")));
  await tap('#edpanel [data-ed-act="keeprack"]');
  ok("SU:3a: …Keep it keeps it, the question gone", (await onPlan("R1")) && !(await P.$("#edpanel .edask")) && (await P.evaluate(() => document.activeElement.dataset.edAct)) === "delete");
  await tap('#edpanel [data-ed-act="delete"]');
  await put("items/copy3", toDoc({ code: codeFor(3), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "R1", side: "w", level: "l1", at: 0, flag: false, by: "Lou W.", t: Date.now(), status: "stored" }));
  await until(() => P.evaluate(() => /Rack 1 · 1 item/.test(document.querySelector("#fill").textContent)), 8000);
  await tap('#edpanel [data-ed-act="delrack"]');
  ok("SU:3a: …an item put on it after the question: Delete Rack 1 refuses, nothing deleted (standard 24)", (await onPlan("R1")) && /Move the 1 item off Rack 1 first/.test(await txt("#edbar")));
  await put("items/copy3", toDoc({ code: codeFor(3), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "S1", side: "f", level: "l1", at: 30, flag: false, by: "Lou W.", t: Date.now(), status: "stored" }));
  await until(() => P.evaluate(() => !/Rack 1 · 1 item/.test(document.querySelector("#fill").textContent)), 8000);
  await pick("R1");
  await tap('#edpanel [data-ed-act="delete"]');
  await tap('#edpanel [data-ed-act="delrack"]');
  ok("SU:3a: …asked again and Delete Rack 1 pressed: deleted, saying to take its labels down", !(await onPlan("R1")) && /Take its labels down/.test(await txt("#edbar")));

  // A new rack now gets D (given back) and E, never B or C (printed).
  await addRack("both");
  ok("SU:3a: a new rack gets D (given back) and E, never B or C (printed)", /gets aisles D and E when the floor plan is saved/.test(await panel()), (await panel()).slice(0, 200));
  await edSave();
  const rs = await until(async () => { const r = await racksDoc(); return r.R3 && r.R2?.gone ? r : null; }, 8000) || await racksDoc();
  ok("SU:3a: …saved: the new rack has D and E, the old Rack 2 is marked gone, Rack 1 keeps B and C", rs.R3?.sides?.w === "D" && rs.R3?.sides?.e === "E" && rs.R2?.gone === true && rs.R1?.sides?.w === "B" && (await printedDoc()).R1 === true, JSON.stringify(rs));
  ok("SU:3a: …the fill card lists Aisle D and Aisle E, and no B or C", /Aisle D[\s\S]*Aisle E/.test(await txt("#fill")) && !/Aisle [BC]\b/.test(await txt("#fill")));
  // One of deleted Rack 1's labels scanned: it says to take them down.
  await tap((await P.isVisible("#scanFab")) ? "#scanFab" : "#scanTop");
  await P.waitForSelector("#scan:not([hidden])", { timeout: 3000 }).catch(() => {});
  await tapFill("#codeIn", "L-B1-01"); await tapPress("#codeIn", "Enter");
  ok("SU:3a: …scanning a deleted rack's printed label says to take its labels down", !!(await until(async () => /Aisle B's rack isn't on the floor plan any more\. Take its labels down/.test(await txt("#scan")), 5000)), (await txt("#scan")).slice(0, 200));
  await tap("#scanClose");

  // A rack deleted before its labels were printed, its letter then given to a new shelf: the rack is marked gone too
  // (review: going back to an older plan brought back a rack whose letter a shelf had).
  await edOpen();
  await addRack("e");
  await edSave();
  const r4 = await until(async () => Object.entries(await racksDoc()).find(([, r]) => r.sides?.e === "F" && !r.sides.w)?.[0], 8000);
  await edOpen();
  await pick(r4);
  await tap('#edpanel [data-ed-act="delete"]');
  await edSave();
  await edOpen();
  await tap('#edbar [data-ed-act="add"]'); await tap('#edbar [data-ed-add="shelf"]');
  ok("SU:3a: a new shelf takes F, given back by a rack deleted before its labels were printed", /gets the letter F when the floor plan is saved/.test(await panel()), (await panel()).slice(0, 200));
  await edSave();
  ok("SU:3a: …saved: that rack is marked gone, so an older plan can't bring it back with F", !!(await until(async () => (await racksDoc())[r4]?.gone === true, 8000)), JSON.stringify((await racksDoc())[r4]));

  // A new copy's sketch shows no square feet (SU:3b): only Rack space and Shelf space, then to measure the map. Floor A
  // added first, so its square feet have somewhere to show.
  await edOpen();
  await tap('#edbar [data-ed-act="add"]'); await tap('#edbar [data-ed-add="floor"]');
  await edSave();
  await until(() => P.evaluate(() => /Floor A/.test(document.querySelector("#fill").textContent)), 8000);
  ok("SU:3b: …and Floor A's row on the fill card has no square feet", await P.evaluate(() => /Floor A[\s\S]*0 loads/.test(document.querySelector("#fill").textContent) && !/sq ft/.test(document.querySelector("#fill").textContent)), await txt("#fill"));
  ok("SU:3b: a new copy's sketch Space card shows only Rack space and Shelf space, then says to measure the map", await P.evaluate(() => {
    const sp = document.querySelector("#space");
    return /Measure your map to see floor and building square feet\./.test(sp.innerText) && !!sp.querySelector(".sprack") && !!sp.querySelector(".spshelf") && !sp.querySelector(".spsplit, .sptenant, .spnotuse, .spfloor") && !/Building:/.test(sp.innerText);
  }), (await txt("#space")).slice(0, 200));

  // ---- Sketch to measured (SU:3b): asked first; once a measured plan is saved, Sketch isn't offered ----
  const walls = async () => { const w = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 500 + m.e, m.d * 52 + m.f]; }); await P.mouse.click(w[0], w[1]); await P.waitForTimeout(300); };
  await edOpen();
  await walls();
  // The setup screen's Not yet left the walls with no size: typed here first (Measured needs it).
  await tapFill("#edLenFt", "200");
  await tapFill("#edWidFt", "150");
  await tapCheck('[name="edMeasured"][value="1"]');
  ok("SU:3b: choosing Measured on a sketch asks first, changing nothing", /This redraws your map from the sizes you type\. Each shape is marked check this until its size is typed\. Continue\?/.test(await txt("#edpanel .edmask")) && (await P.isChecked('[name="edMeasured"][value="0"]').catch(() => false)), await txt("#edpanel"));
  await tap('#edpanel [data-ed-act="keepsketch"]');
  ok("SU:3b: …Keep the sketch: the question goes, still a sketch", !(await P.$("#edpanel .edmask")) && (await P.isChecked('[name="edMeasured"][value="0"]').catch(() => false)));
  await tapCheck('[name="edMeasured"][value="1"]');
  await P.locator("#edLenFt").pressSequentially("0", { timeout: 3000 }).catch(() => {});
  ok("SU:3b: …typing the building's size while it asks takes the question away (standard 24)", !!(await P.$("#edLenFt")) && !(await P.$("#edpanel .edmask")) && ["0200", "2000"].includes(await P.inputValue("#edLenFt").catch(() => "")), JSON.stringify([await P.inputValue("#edLenFt").catch(() => "?"), await txt("#edpanel .edmask")]));
  await tapFill("#edLenFt", "");
  await P.locator("#edLenFt").pressSequentially("200", { timeout: 3000 }).catch(() => {});
  await tapCheck('[name="edMeasured"][value="1"]');
  await tap('#edpanel [data-ed-act="measure"]');
  ok("SU:3b: …asked again, Continue makes it measured", (await P.isChecked('[name="edMeasured"][value="1"]').catch(() => false)) && !(await P.$("#edpanel .edmask")));
  await edSave();
  ok("SU:3b: …saved: the Space card shows the building's square feet", !!(await until(async () => /Building: 200 × 150 ft/.test(await txt("#space")), 8000)), (await txt("#space")).slice(0, 200));
  await edOpen();
  await walls();
  ok("SU:3b: once a measured plan is saved, Sketch isn't offered", /Measured floor plan: every shape has its real size in feet/.test(await panel()) && (await P.locator('[name="edMeasured"]').count()) === 0, (await panel()).slice(0, 300));
  await tap('#edbar [data-ed-act="cancel"]');

  ok("no errors on the admin's computer", kim.errors.length === 0, kim.errors.slice(0, 3).join(" | "));

  // ---- a worker on a phone ----
  const lou = await person("lou@example.com", "Lou Worker", { ...devices["iPhone 13"] });
  ok("a worker's phone opens the new copy", await lou.page.evaluate(() => !!(window.__app && window.__app.ready)));
  const lw = await pageWords(lou.page);
  ok("…nothing of GK's on the phone", !GK_NAMES.test(lw), (lw.match(GK_NAMES) || [""])[0]);
  await lou.page.screenshot({ path: SHOTS + "new-copy-phone.png" });
  ok("SU:3a: the worker's phone lists the added racks' aisles D and E", /Aisle D[\s\S]*Aisle E/.test(await lou.page.textContent("#fill")));
  // A worker prints the new rack's labels: recorded (review: only admins could write it, so a worker's print was lost).
  const L = lou.page;
  await L.click("#acct", { timeout: 3000 }).catch(() => {}); await L.click("#acctScan", { timeout: 3000 }).catch(() => {});
  await L.selectOption("#labWhat", "rack", { timeout: 3000 }).catch(() => {});
  await until(async () => (await L.$$eval("#labFace option", o => o.map(x => x.textContent))).some(t => /Aisle D/.test(t)), 5000);
  const dFace = await L.$$eval("#labFace option", o => (o.find(x => /Aisle D/.test(x.textContent)) || {}).value);
  await L.selectOption("#labFace", dFace || "", { timeout: 3000 }).catch(() => {});
  await L.click("#labPrint", { timeout: 3000 }).catch(() => {});
  const r3 = Object.entries(await racksDoc()).find(([, r]) => r.sides?.w === "D")?.[0];
  ok("SU:3a: a worker printing a new rack's labels marks it printed", !!(await until(async () => (await printedDoc())[r3] === true, 8000)), JSON.stringify(await printedDoc()));
  // An admin's phone: Add › Rack fits, 44 px tall.
  const kimPhone = await person("kim@example.com", "Kim Admin", { ...devices["iPhone 13"] });
  const Q = kimPhone.page;
  await Q.evaluate(() => document.querySelector("#planwrap").scrollIntoView());
  await Q.click("#editPlan"); await until(() => Q.isVisible("#edbar"), 5000);
  await Q.click('#edbar [data-ed-act="add"]'); await Q.click('#edbar [data-ed-add="rack"]');
  const qs = await tapSizes(Q, "#edAddSize input:not([type=radio]), #edAddSize .chk, #edAddSize .btn");
  ok("SU:3a: Add › Rack on a phone: boxes, choices and buttons at least 44 px tall, nothing past the screen's edge", tall44(qs) && (await Q.evaluate(() => [...document.querySelectorAll("#edAddSize *")].every(e => e.getBoundingClientRect().right <= innerWidth + 1))), JSON.stringify(qs));
  await Q.screenshot({ path: SHOTS + "add-rack-phone.png" });
  await Q.click('#edbar [data-ed-act="cancel"]');
  ok("no errors on the admin's phone", kimPhone.errors.length === 0, kimPhone.errors.slice(0, 3).join(" | "));
  await kimPhone.ctx.close();
  ok("no errors on the worker's phone", lou.errors.length === 0, lou.errors.slice(0, 3).join(" | "));
  await kim.ctx.close(); await lou.ctx.close();

  // ---- another new copy: the sample warehouse, measured, set up on a phone (SU:3b) ----
  await clearAll(); await clearAuth();
  await allow("kim@example.com", { admin: true });
  const kp = await person("kim@example.com", "Kim Admin", { ...devices["iPhone 13"] });
  const R = kp.page,
    rSoft = f => (...a) => f(...a).catch(() => {}),
    rClick = rSoft((sel, o) => R.click(sel, { timeout: 3000, ...o })),
    rFill = rSoft((sel, v) => R.fill(sel, v, { timeout: 3000 }));
  await until(() => R.isVisible("#setup"), 8000);
  const rs2 = await suTaps(R);
  ok("SU:3b: on a phone: the setup screen shows, at least 44 px tall to tap, nothing past the screen's edge", (await R.isVisible("#setup")) && tall44(rs2) && (await R.evaluate(() => [...document.querySelectorAll("#setup *")].every(e => e.getBoundingClientRect().right <= innerWidth + 1))), JSON.stringify(rs2.filter(x => x.h < 43.5)));
  const rlg = await logoGap(R);
  ok("SU:3b: on a phone: Choose logo sits under the Company name box, clear of it", rlg !== null && rlg >= 8, String(rlg));
  await R.screenshot({ path: SHOTS + "setup-phone.png" });
  await rFill("#suName", "Example Storage West");
  await rClick('#suTheme [data-sutheme="blue"]');
  // A 1 × 1 px picture as the logo.
  await R.setInputFiles("#suFile", { name: "logo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") }).catch(() => {});
  await until(() => R.isVisible("#suLogo"), 5000);
  // Next stays on screen while the question is longer than the phone (TU:1): stuck to the bottom.
  const nextSeen = async () => R.evaluate(() => { const b = document.querySelector("#suGo").getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + 1; });
  const next1 = await nextSeen();
  await rClick("#suGo");
  ok("SU:3b: …a sample warehouse is the starting choice", await R.isChecked('[name="suStart"][value="sample"]').catch(() => false));
  rs2.push(...(await suTaps(R)));
  const next2 = await nextSeen();
  await R.screenshot({ path: SHOTS + "setup-start-phone.png" });
  await rClick("#suGo");
  await R.check('[name="suSize"][value="yes"]', { timeout: 3000 }).catch(() => {});
  await rFill("#suLen", "200");
  await rFill("#suWid", "150");
  rs2.push(...(await suTaps(R)));
  ok("TU:1: on a phone: Next stays on screen on every question, and every step's buttons are at least 44 px tall", next1 && next2 && (await nextSeen()) && tall44(rs2), JSON.stringify([next1, next2, rs2.filter(x => x.h < 43.5)]));
  await R.screenshot({ path: SHOTS + "setup-size-phone.png" });
  await rClick("#suGo");
  await rClick("#suGo");
  const L2 = await until(async () => { const l = await get("meta/layout"); return l && l.rev === 1 ? l : null; }, 8000);
  const L2items = (L2 && L2.items) || [], kindsOf = k => L2items.filter(i => i.kind === k);
  ok("SU:3b: the sample warehouse, measured: Rack 1 to 4, Dock 1 and 2, Floor A and an Office zone, shapes marked check this", kindsOf("rack").map(i => i.name).join() === "Rack 1,Rack 2,Rack 3,Rack 4" && kindsOf("dock").length === 2 && kindsOf("floor").map(f => f.code).join() === "A" && kindsOf("area").map(a => a.name).join() === "Office" && L2items[0].measured === true && [...kindsOf("floor"), ...kindsOf("area")].every(i => i.ftGuess === true), JSON.stringify(L2items.map(i => [i.id, i.name, i.ftGuess])));
  ok("SU:3b: …Edit floor plan opens on it", !!(await until(() => R.isVisible("#edbar"), 5000)) && !(await R.isVisible("#setup")));
  const sr = await until(async () => { const r = (await get("meta/racks"))?.racks || {}; return ["R1", "R2", "R3", "R4"].every(id => r[id]) ? r : null; }, 8000) || {};
  ok("SU:3b: …the sample's racks get aisles A to F, left to right, their levels marked check this", ["R1", "R2", "R3", "R4"].map(id => sr[id] ? `${sr[id].sides.w || "-"}${sr[id].sides.e || "-"}` : "").join() === "-A,BC,DE,F-" && ["R1", "R2", "R3", "R4"].every(id => sr[id].levelsGuess === true && sr[id].len >= 100), JSON.stringify(sr));
  const co = await until(async () => { const c = await get("meta/company"); return c && c.logo ? c : null; }, 8000) || {};
  ok("SU:3b: …the company's name, theme and logo are saved", co.name === "Example Storage West" && co.theme === "blue" && /^data:image\//.test(co.logo || ""), JSON.stringify({ ...co, logo: (co.logo || "").slice(0, 30) }));
  await R.screenshot({ path: SHOTS + "setup-sample-phone.png" });
  ok("no errors on the phone that set up the sample warehouse", kp.errors.length === 0, kp.errors.slice(0, 3).join(" | "));
  await kp.ctx.close();

  // ---- the setup checklist (SU:4): the sample warehouse just set up (measured, on the phone above), on a computer ----
  // Every step gives up quietly, so a sabotaged one fails its check instead of stopping the run (standard 14).
  const kd = await person("kim@example.com", "Kim Admin"), D = kd.page,
    dSoft = f => (...a) => f(...a).catch(() => {}),
    dClick = dSoft((sel, o) => D.click(sel, { timeout: 3000, ...o })),
    dTxt = sel => D.textContent(sel, { timeout: 2000 }).then(t => t || "", () => ""),
    rows = () => D.evaluate(() => [...document.querySelectorAll("#sck li")].map(l => ({ done: l.classList.contains("done"), next: l.classList.contains("next"), text: [...l.querySelector(".nm").childNodes].filter(n => !n.classList?.contains("sckwatch")).map(n => n.textContent).join(""), show: !!l.querySelector("[data-sck-show]") }))),
    rowOf = async title => (await rows()).find(r => r.text.startsWith(title)) || {},
    ringOn = sel => D.evaluate(sel => { const r = document.querySelector(".coach"), el = document.querySelector(sel); if (!r || !el) return false; const a = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return a.width > 0 && a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1; }, sel),
    coachGone = () => D.evaluate(() => !document.querySelector(".coach") && !document.querySelector(".coachtip"));
  await until(() => D.isVisible("#sck"), 8000);
  const r0 = await rows();
  ok("SU:4: an admin's overview shows the setup checklist at the top of the right-hand column on a computer, under the tiles (UI review 3), 1 of 10 done", (await D.isVisible("#sck")) && (await D.evaluate(() => document.querySelector("#ovside").firstElementChild.id === "tiles" && document.querySelector("#sck").previousElementSibling.id === "tiles")) && r0.length === 10 && /1 of 10 done/.test(await dTxt("#sck .sckh")), JSON.stringify(r0));
  ok("SU:4: …the sample's racks tick Draw your racks and shelves; the depth step is next and names what's left", (await rowOf("Draw your racks")).done === true && /4 racks/.test((await rowOf("Draw your racks")).text) && (await rowOf("Type each rack's depth")).next === true && /Not entered yet: Rack 1, Rack 2, Rack 3 and 1 more/.test((await rowOf("Type each rack's depth")).text), JSON.stringify(r0.slice(0, 2)));
  const stg = await D.evaluate(() => [...document.querySelectorAll("#sck .sckstage")].map(h => h.textContent));
  ok("SU:4: …in 3 stages, each with its count: Build your map 1 of 4, Invite your team 0 of 1, Bring items in 0 of 5", JSON.stringify(stg) === JSON.stringify(["1 · Build your map1 of 4", "2 · Invite your team0 of 1", "3 · Bring items in0 of 5"]), JSON.stringify(stg));
  ok("SU:4: …measured: Measure every shape names the shapes still to check", /Check this: .*Floor A/.test((await rowOf("Measure every shape")).text), (await rowOf("Measure every shape")).text);
  const sckSizes = await tapSizes(D, "#sck .btn");
  ok("SU:4: …its buttons are at least 44 px tall on a computer", tall44(sckSizes), JSON.stringify(sckSizes.filter(x => x.h < 43.5)));
  // The first task (TU:2): Edit floor plan opens with it in place of "Nothing selected"; the first Save ends it.
  await dClick("#editPlan");
  await until(() => D.isVisible("#edpanel .edtask"), 5000);
  const ftOn = /Make the map look like your warehouse/.test(await dTxt("#edpanel")) && (await D.isVisible('#edpanel [data-ed-act="ftshow"]'));
  // On a laptop, where a long rack leaves no room above or below it: Got it is all on screen, and not over the rack.
  await D.setViewportSize({ width: 1366, height: 650 });
  // The plan redrawn (the new screen size, a save heard back) ends Show me: pressed again until its note stays.
  const gotIt = await until(async () => {
    await dClick('#edpanel [data-ed-act="ftshow"]');
    await until(() => D.isVisible(".coachtip"), 3000);
    await D.waitForTimeout(400);
    return D.evaluate(() => { const [b, t, r] = [".coachtip [data-coach=ok]", ".coachtip", ".coach"].map(s => document.querySelector(s)?.getBoundingClientRect()); return b && { bottom: b.bottom, tipBottom: t.bottom, over: t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top }; });
  }, 12000);
  ok("TU:2: on a laptop, Show me step 1's Got it is whole on screen, beside the rack", !!gotIt && gotIt.bottom <= 650 && gotIt.bottom <= gotIt.tipBottom && !gotIt.over, JSON.stringify(gotIt));
  await D.screenshot({ path: SHOTS + "first-task-laptop.png" });
  await dClick(".coachtip [data-coach=ok]");
  await D.setViewportSize({ width: 1280, height: 800 });
  await D.focus('#planwrap [data-ed="R4"]').catch(() => {});
  await D.keyboard.press("ArrowLeft");
  await dClick('#edbar [data-ed-act="save"]');
  await until(async () => (await get("meta/layout"))?.rev === 2, 5000);
  await dClick("#editPlan");
  await until(() => D.isVisible("#edpanel h3"), 5000);
  ok("TU:2: Edit floor plan first shows Make the map look like your warehouse, and the first Save ends it", ftOn && (await get("meta/layout"))?.rev === 2 && /Nothing selected/.test(await dTxt("#edpanel h3")), await dTxt("#edpanel h3"));
  await dClick('#edbar [data-ed-act="cancel"]');
  await until(() => D.isVisible("#sck"), 5000);
  // Show me (depth): Edit floor plan opens, Rack 1 selected, its depth box ringed with the cursor in it.
  await dClick('#sck [data-sck-show="depth"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (depth) opens Edit floor plan on Rack 1 and rings its depth box, with the cursor in it", (await D.isVisible("#edbar")) && /Rack 1/.test(await dTxt("#edpanel h3")) && (await ringOn('#edpanel .rackform input[name="depth"]')) && (await D.evaluate(() => document.activeElement && document.activeElement.name === "depth")) && /Rack 1 of 4/.test(await dTxt(".coachtip")));
  ok("SU:4: …the checklist steps aside while the floor plan is being edited", !(await D.isVisible("#sck")));
  // Rack 1's depth typed and saved through the form: Show me carries on to Rack 2 (TU:2), and the step names it next.
  await D.fill('#edpanel .rackform input[name="depth"]', "50").catch(() => {});
  await dClick('#edpanel .rackform button[type="submit"]');
  await until(async () => ((await get("meta/racks"))?.racks?.R1?.depth) === 50, 5000);
  await until(async () => /Rack 2 of 4/.test(await dTxt(".coachtip")), 5000);
  ok("TU:2: after Save rack, Show me moves to Rack 2 and rings its depth box (Rack 2 of 4)", /Rack 2/.test(await dTxt("#edpanel h3")) && (await ringOn('#edpanel .rackform input[name="depth"]')) && /Rack 2 of 4/.test(await dTxt(".coachtip")), await dTxt(".coachtip"));
  await dClick(".coachtip [data-coach=skip]");
  await until(async () => /Rack 3 of 4/.test(await dTxt(".coachtip")), 5000);
  const skipped = /Rack 3/.test(await dTxt("#edpanel h3")) && (await ringOn('#edpanel .rackform input[name="depth"]'));
  await dClick(".coachtip [data-coach=stop]");
  ok("TU:2: Skip Rack 2 goes on to Rack 3; Stop ends Show me and leaves the editor open", skipped && (await coachGone()) && (await D.isVisible("#edbar")));
  await dClick('#edbar [data-ed-act="cancel"]');
  await until(() => D.isVisible("#sck"), 5000);
  // Show me for the other steps: each opens its screen and rings its box.
  await dClick('#sck [data-sck-show="levels"]');
  await until(() => D.isVisible(".coach"), 5000);
  // Rack 1's depth was saved, its heights never looked at: it is still to check, until The heights are right.
  ok("SU:4: Show me (levels) rings the first rack still to check (Rack 1: saving its depth didn't check its heights), the cursor in its first level's name", /Rack 1/.test(await dTxt("#edpanel h3")) && (await ringOn("#edpanel .rackform .lvbox")) && (await D.evaluate(() => document.activeElement && document.activeElement.name === "n0")), `${await dTxt("#edpanel h3")} ${await D.evaluate(() => document.activeElement && (document.activeElement.name || document.activeElement.id))}`);
  await D.screenshot({ path: SHOTS + "levels-check-laptop.png" });
  await dClick('#edpanel [data-rk="lvok"]');
  await until(async () => /Rack 2 of 4/.test(await dTxt(".coachtip")), 5000);
  const lvR = (await get("meta/racks"))?.racks || {};
  ok("SU:4: …The heights are right checks Rack 1 and goes on to Rack 2", !!lvR.R1 && !("levelsGuess" in lvR.R1) && lvR.R2?.levelsGuess === true && /Rack 2 of 4/.test(await dTxt(".coachtip")), JSON.stringify(lvR.R1));
  await D.keyboard.press("Escape");
  ok("SU:4: …Esc ends Show me (the ring and its note go), and leaves the editor open", (await coachGone()) && (await D.isVisible("#edbar")));
  await dClick('#edbar [data-ed-act="cancel"]');
  await until(() => D.isVisible("#sck"), 5000);
  await dClick('#sck [data-sck-show="measure"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (measure) selects the first shape to check and rings its length and width", (await D.isVisible("#edbar")) && (await ringOn("#edLen")) && (await ringOn("#edWid")));
  await D.keyboard.press("Escape");
  await dClick('#edbar [data-ed-act="cancel"]');
  await until(() => D.isVisible("#sck"), 5000);
  await dClick('#sck [data-sck-show="items"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (items) opens Settings and rings Choose a CSV file", (await D.isVisible("#settings")) && (await ringOn("#importChoose")));
  await D.keyboard.press("Escape");
  ok("SU:4: …Esc ends Show me and leaves Settings open", (await coachGone()) && (await D.isVisible("#settings")));
  await dClick("#setBack");
  await until(() => D.isVisible("#sck"), 5000);
  await dClick('#sck [data-sck-show="scan"]');
  await until(() => D.isVisible(".coach"), 5000);
  const scanRing = await ringOn('#ov [data-guide="move"]');
  await dClick('#ov [data-guide="move"]');
  await D.waitForTimeout(500);
  ok("SU:4: Show me (scan) rings How to scan; opening the guide ends the ring", scanRing && (await coachGone()));
  await D.keyboard.press("Escape");
  ok("SU:4: …a depth saved ticks nothing yet but the step names what's left: Rack 2, Rack 3, Rack 4", /Not entered yet: Rack 2, Rack 3, Rack 4/.test((await rowOf("Type each rack's depth")).text), (await rowOf("Type each rack's depth")).text);
  // The rest of the depths, rack by rack: after the last one the editor closes and the checklist is back.
  await dClick('#sck [data-sck-show="depth"]');
  for (const n of [2, 3, 4]) {
    await until(async () => new RegExp(`Rack ${n - 1} of 3`).test(await dTxt(".coachtip")), 5000);
    await D.fill('#edpanel .rackform input[name="depth"]', "50", { timeout: 3000 }).catch(() => {});
    await dClick('#edpanel .rackform button[type="submit"]');
  }
  await until(() => D.isVisible("#sck"), 5000);
  ok("TU:2: after the last rack's depth, Show me goes back to the checklist, the levels not ticked by the depths", !!(await until(() => D.evaluate(() => { const b = document.querySelector("#sckTitle")?.getBoundingClientRect(); return !!b && b.top > 60 && b.bottom < innerHeight; }), 3000)) && (await D.isVisible("#sck")) && !(await D.isVisible("#edbar")) && (await rowOf("Check each rack's")).done === false && /Check this: Rack 2, Rack 3, Rack 4/.test((await rowOf("Check each rack's")).text), (await rowOf("Check each rack's")).text);
  await D.screenshot({ path: SHOTS + "checklist-after-depths-laptop.png", fullPage: true });
  await until(async () => (await rowOf("Type each rack's depth")).done === true, 5000);
  ok("SU:4: …once every rack has its depth, the step ticks itself (no click), and Show me goes from it", (await rowOf("Type each rack's depth")).done === true && !(await rowOf("Type each rack's depth")).show);
  // Show me (people): Settings opens, the email box ringed; a person added there ticks the step.
  await dClick('#sck [data-sck-show="people"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (people) opens Settings and rings the Email box", (await D.isVisible("#settings")) && (await ringOn("#ppEmail")));
  await dClick(".coachtip [data-coach]");
  ok("SU:4: …Got it ends it, the cursor in the Email box", (await coachGone()) && (await D.evaluate(() => document.activeElement && document.activeElement.id === "ppEmail")));
  await D.fill("#ppEmail", "lou@example.com").catch(() => {});
  await dClick("#ppAdd");
  await until(async () => !!(await get("allowed/lou@example.com")), 5000);
  await dClick("#setBack");
  await until(async () => (await rowOf("Add people")).done === true, 5000);
  ok("SU:4: …a person added in Settings ticks Add people", (await rowOf("Add people")).done === true && /1 person added/.test((await rowOf("Add people")).text), (await rowOf("Add people")).text);
  // A worker never sees it (their overview is showing first: standard 30).
  const lw4 = await person("lou@example.com", "Lou Worker");
  await lw4.page.waitForTimeout(1500);
  ok("SU:4: a worker's overview shows no setup checklist", (await lw4.page.isVisible("#planwrap svg")) && !(await lw4.page.isVisible("#sck")));
  ok("…no errors on the worker's computer", lw4.errors.length === 0, lw4.errors.slice(0, 3).join(" | "));
  await lw4.ctx.close();
  // Show me (labels): Print labels opens on Rack 1's aisle; printing marks it; floor storage and docks the same.
  await dClick('#sck [data-sck-show="places"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (places) opens Print labels on Rack 1's rack labels and rings Print", (await D.inputValue("#labWhat").catch(() => "")) === "rack" && (await ringOn("#labPrint")) && /Rack 1/.test(await dTxt(".coachtip")));
  await dClick("#labPrint");
  await D.selectOption("#labWhat", "floor").catch(() => {}); await dClick("#labPrint");
  await D.selectOption("#labWhat", "dock").catch(() => {}); await dClick("#labPrint");
  const pr = await until(async () => { const p = await get("meta/printed"); return p && p.docks === 2 && p.floors?.A ? p : null; }, 5000) || {};
  ok("SU:4: …printing rack, floor storage and dock labels notes each for everyone (meta/printed)", pr.faces?.R1e === true && pr.floors?.A === true && pr.docks === 2, JSON.stringify(pr));
  ok("SU:4: …the step then names only what's left: Rack 2's, 3's and 4's labels", /Not printed yet: Rack 2, Rack 3, Rack 4$/.test((await rowOf("Print labels for racks")).text), (await rowOf("Print labels for racks")).text);
  // Rack 2 has two aisles: one sheet printed leaves it to print.
  await put("meta/printed", { ...pr, faces: { R1e: true, R2w: true, R3w: true, R3e: true, R4w: true } });
  await until(async () => /Not printed yet: Rack 2$/.test((await rowOf("Print labels for racks")).text), 5000);
  ok("SU:4: …a rack with two aisles is printed once both are", /Not printed yet: Rack 2$/.test((await rowOf("Print labels for racks")).text), (await rowOf("Print labels for racks")).text);
  // Printing everything sends a note for each rack; the step must not untick while they are heard back one by one.
  await D.evaluate(() => {
    const done = () => [...document.querySelectorAll("#sck li")].some(l => l.classList.contains("done") && /Print labels for racks/.test(l.textContent));
    window.__ticks = [done()];
    window.__tickWatch = new MutationObserver(() => { if (done() !== window.__ticks.at(-1)) window.__ticks.push(done()); });
    window.__tickWatch.observe(document.querySelector("#sck"), { childList: true, subtree: true, attributes: true });
  });
  await D.selectOption("#labWhat", "all").catch(() => {}); await dClick("#labPrint");
  await until(async () => (await rowOf("Print labels for racks")).done === true, 5000);
  await until(async () => (await get("meta/printed")).faces?.R2e === true, 5000);
  await D.waitForTimeout(500);
  const ticks = await D.evaluate(() => { window.__tickWatch.disconnect(); return window.__ticks; });
  ok("SU:4: …every place's labels printed ticks it", (await rowOf("Print labels for racks")).done === true);
  ok("SU:4: …once, without unticking while the notes are on their way", ticks.join() === "false,true", ticks.join());
  await dClick("#scanBack");
  // Hide for now: on this phone, kept after a reload; Settings › Show it on the overview brings it back.
  await dClick('#sck [data-sck="hide"]');
  ok("SU:4: Hide for now hides it", !(await D.isVisible("#sck")) && (await D.isVisible("#planwrap svg")));
  await D.reload(); await D.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {}); await D.waitForTimeout(1500);
  ok("SU:4: …it stays hidden after a reload (kept on this phone)", (await D.isVisible("#planwrap svg")) && !(await D.isVisible("#sck")));
  await dClick("#acct"); await dClick("#acctSettings");
  ok("SU:4: …Settings has Setup checklist for an admin on a new copy", (await D.isVisible("#settings")) && (await D.isVisible("#sckShow")));
  await dClick("#sckShow");
  await until(() => D.isVisible("#sck"), 5000);
  ok("SU:4: …Show it on the overview brings it back, Settings closed, the cursor on its title", (await D.isVisible("#sck")) && !(await D.isVisible("#settings")) && (await D.evaluate(() => document.activeElement && document.activeElement.id === "sckTitle")));
  // Items: imported ones (two in Needs a spot), their labels printed from Labels for the last import.
  const imp = Date.now() - 60000;
  for (const n of [11, 12])
    await put(`items/su4-${n}`, toDoc({ code: codeFor(n), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: null, side: null, level: null, at: 0, flag: false, by: "Kim A.", t: imp, hist: [{ how: "import", from: "", to: "Needs a spot", by: "Kim A.", t: imp }] }));
  await until(async () => /2 items need a spot/.test((await rowOf("Put the items away")).text), 5000);
  ok("SU:4: items imported tick Add or import items; their labels and putting them away are still to do", (await rowOf("Add or import items")).done === true && (await rowOf("Print the items' labels")).done === false && /2 items need a spot/.test((await rowOf("Put the items away")).text), JSON.stringify(await rows()));
  // The import was this phone's (Print labels › Labels for the last import lists it).
  await D.evaluate(() => localStorage.setItem("wm-import-" + window.__app.uid(), JSON.stringify(["su4-11", "su4-12"]))).catch(() => {});
  await dClick('#sck [data-sck-show="itemlabels"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (itemlabels) opens Labels for the last import and rings Print", (await D.inputValue("#labWhat").catch(() => "")) === "import" && (await ringOn("#labPrint")));
  await dClick("#labPrint");
  const pr2 = await until(async () => { const p = await get("meta/printed"); return p && p.importAt === imp ? p : null; }, 5000);
  await until(async () => (await rowOf("Print the items' labels")).done === true, 5000);
  ok("SU:4: …printing them notes the import (meta/printed) and ticks the step", !!pr2 && (await rowOf("Print the items' labels")).done === true, JSON.stringify(await get("meta/printed")));
  await dClick("#scanBack");
  // Show me (away) rings the first item in Needs a spot.
  await dClick('#sck [data-sck-show="away"]');
  await until(() => D.isVisible(".coach"), 5000);
  ok("SU:4: Show me (away) rings an item in Needs a spot", await ringOn("#nsList button"));
  await D.keyboard.press("Escape");
  // Everything else done (another admin's phone): levels and sizes checked, items stored, one moved by a scan.
  const lay = await get("meta/layout");
  await put("meta/layout", { ...lay, items: lay.items.map(i => { const { ftGuess, ...rest } = i; return rest; }), rev: lay.rev + 1 });
  const rk2 = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: Object.fromEntries(Object.entries(rk2).map(([id, r]) => { const { levelsGuess, ...rest } = r; return [id, rest]; })) });
  for (const n of [11, 12])
    await put(`items/su4-${n}`, toDoc({ code: codeFor(n), customer: "Test Builders", job: "Harbor Lofts", po: "", type: "box", l: 20, w: 20, h: 10, rack: "R2", side: "w", level: "l1", at: n === 11 ? 0 : 40, flag: false, by: "Kim A.", t: Date.now(), hist: [{ how: "import", from: "", to: "Needs a spot", by: "Kim A.", t: imp }, ...(n === 11 ? [{ how: "scan", from: "Needs a spot", to: "Aisle B", by: "Kim A.", t: Date.now() }] : [])] }));
  await until(async () => !(await D.isVisible("#sck")), 8000);
  ok("SU:4: once every step ticks itself, the checklist goes away, saying so", !(await D.isVisible("#sck")) && /Setup checklist done/.test(await dTxt("#toast")), await dTxt("#toast"));
  await D.reload(); await D.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {}); await D.waitForTimeout(1500);
  ok("SU:4: …and doesn't come back on its own after a reload", (await D.isVisible("#planwrap svg")) && !(await D.isVisible("#sck")));
  await dClick("#acct"); await dClick("#acctSettings"); await dClick("#sckShow");
  await until(() => D.isVisible("#sck"), 5000);
  ok("SU:4: …Settings shows it again, every step ticked (10 of 10), no Show me left", /10 of 10 done/.test(await dTxt("#sck .sckh")) && (await rows()).every(r => r.done && !r.show));
  // Done, then a step un-ticked (a new rack side to print, say): Settings still shows it, 9 of 10.
  await dClick('#sck [data-sck="hide"]');
  await D.reload(); await D.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {}); await D.waitForTimeout(1500);
  await put("meta/printed", { ...(await get("meta/printed")), faces: { R1e: true } });
  await D.waitForTimeout(800);
  await dClick("#acct"); await dClick("#acctSettings"); await dClick("#sckShow");
  await until(() => D.isVisible("#sck"), 5000);
  ok("SU:4: …with a step no longer ticked, Settings still brings it back (9 of 10)", (await D.isVisible("#sck")) && /9 of 10 done/.test(await dTxt("#sck .sckh")), await dTxt("#sck .sckh"));
  ok("no errors on the computer that went through the setup checklist", kd.errors.length === 0, kd.errors.slice(0, 3).join(" | "));
  await kd.ctx.close();
  // ---- on a phone: only the next step, above the floor plan; All 10 steps opens the list ----
  await put("meta/printed", { racks: { R1: true } }); // labels to print again: not every step done
  let Q4;
  const q4rows = () => Q4.evaluate(() => [...document.querySelectorAll("#sck li")].map(l => l.textContent));
  const kph = await person("kim@example.com", "Kim Admin", { ...devices["iPhone 13"] });
  Q4 = kph.page;
  await Q4.evaluate(() => localStorage.clear()).catch(() => {}); await Q4.reload(); await Q4.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).catch(() => {});
  await until(() => Q4.isVisible("#sck"), 8000);
  const q4line = () => Q4.evaluate(() => document.querySelector("#sck .sckwhat")?.textContent || "").catch(() => "");
  await until(async () => /^Next: Print labels/.test(await q4line()), 5000); // the list of people heard first
  // UI review 1: on a phone it is one line (Setup · n of 10 done, the next step, Show me), so the floor plan shows.
  ok("SU:4: on a phone: one line with the next step and Show me, above the floor plan, under 130 px tall (was about 290)", (await q4rows()).length === 0 && /^Next: Print labels for racks/.test(await q4line()) && /^Setup · \d+ of 10 done$/.test(await Q4.textContent("#sck .sckmore").catch(() => "")) && (await Q4.isVisible('#sck [data-sck-show="places"]')) && (await Q4.evaluate(() => { const r = document.querySelector("#sck").getBoundingClientRect(); return r.bottom <= document.querySelector(".plancard").getBoundingClientRect().top && r.height < 130; })), await q4line());
  await Q4.screenshot({ path: SHOTS + "su4-oneline-phone.png" });
  const q4s = await tapSizes(Q4, "#sck .btn, #sck .sckmore");
  ok("SU:4: …its buttons are at least 44 px tall, nothing past the screen's edge", tall44(q4s) && (await Q4.evaluate(() => [...document.querySelectorAll("#sck *")].every(e => e.getBoundingClientRect().right <= innerWidth + 1))), JSON.stringify(q4s.filter(x => x.h < 43.5)));
  await Q4.click('#sck [data-sck="all"]', { timeout: 3000 }).catch(() => {});
  ok("SU:4: …a tap on Setup · n of 10 done opens the whole list in place, the cursor on Only the next step", (await q4rows()).length === 10 && (await Q4.evaluate(() => document.activeElement && document.activeElement.dataset.sck === "all")));
  await Q4.click('#sck [data-sck-show="places"]', { timeout: 3000 }).catch(() => {});
  await until(() => Q4.isVisible(".coach"), 5000);
  const tipIn = await Q4.evaluate(() => { const t = document.querySelector(".coachtip").getBoundingClientRect(); return t.left >= 0 && t.right <= innerWidth && t.top >= 0 && t.bottom <= innerHeight; }).catch(() => false);
  ok("SU:4: …Show me on a phone rings Print, its note on screen", (await Q4.isVisible(".coach")) && tipIn);
  await Q4.screenshot({ path: SHOTS + "su4-showme-phone.png" });
  ok("no errors on the phone with the setup checklist", kph.errors.length === 0, kph.errors.slice(0, 3).join(" | "));
  await kph.ctx.close();
} catch (e) {
  fail++; console.log("FAIL the test stopped: " + (e && e.stack || e));
} finally {
  await browser.close(); server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
