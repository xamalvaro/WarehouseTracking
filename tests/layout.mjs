// The layout check (retro 2026-12-14, visual sweep): every screen at phone to desktop widths, in light and dark, with a
// wide company logo, measuring everything on it. Fails on anything that runs off the screen, is cut by its box, spills
// out of its box, or is covered where it should be tapped. What floats over the page on purpose (the Scan button, the
// update prompt, a toast, the search list over the page, the floor plan's own drawing) is left out.
// Run with:  npm run test:layout   (about 10 minutes). Screenshots of every screen go to test-results/layout/.
// In CI it runs on pull requests that change src/style.css, src/truck.css or index.html, and on every 3rd publish to main.
// Add --only=w360,pixel7 to run some sizes. Shown failing on the code before the sweep's fixes: 76 problems.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { clearAll, clearAuth, allow, put, putMany, warehouse } from "./seed.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)),
  PORT = 4332,
  BASE = `http://localhost:${PORT}/`;
const SHOTS = fileURLToPath(new URL("../test-results/layout/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);
const ONLY = arg("only").split(",").filter(Boolean);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));

await clearAll();
await clearAuth();
await allow("sam@example.com", { admin: true });
await putMany(warehouse());
const browser = await chromium.launch();
{
  // A wide logo, as GK's: on a phone it pushes the account button onto a second header row.
  const p = await browser.newPage();
  const logo = await p.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 360; c.height = 240;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 360, 240); x.fillStyle = "#c00"; x.font = "bold 150px sans-serif"; x.fillText("GK", 30, 170);
    return c.toDataURL("image/png");
  });
  await put("meta/company", { name: "GK Logistics", logo });
  await p.close();
}

const SIZES = [
  ["w320", { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }],
  ["w360", { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true }],
  ["iphone13", devices["iPhone 13"]],
  ["pixel7", devices["Pixel 7"]],
  ["ipad", { viewport: { width: 768, height: 1024 }, hasTouch: true }],
  ["w1024", { viewport: { width: 1024, height: 768 } }],
  ["w1280", { viewport: { width: 1280, height: 800 } }],
  ["sideways", devices["iPhone 13 landscape"]],
];

// Everything on screen, measured. Returns one line per problem.
const CHECK = () => {
  const W = document.documentElement.clientWidth, H = innerHeight, out = new Set();
  // Floating on purpose, or the floor plan's drawing (it pans, zooms and is drawn under its own words).
  const FLOATS = "#scanBar, #updbar, .toast, #skip";
  // Stay in reach while the truck page scrolls under them: what is behind one is scrolled out from under it.
  const STAYS = ".tkhead, .tkbar";
  const skip = el => el.closest("svg, #planwrap, #miniSvg") || el.closest(FLOATS);
  const nm = el => (el.id ? "#" + el.id : el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "")) + (el.textContent ? ` "${el.textContent.trim().replace(/\s+/g, " ").slice(0, 28)}"` : "");
  if (document.documentElement.scrollWidth > W + 1) out.add(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
  for (const el of document.body.querySelectorAll("*")) {
    if (skip(el) || ["SCRIPT", "STYLE", "TEMPLATE", "BR", "OPTION"].includes(el.tagName)) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    let a = el.parentElement, clip = null;
    while (a && a !== document.body) { const cs = getComputedStyle(a); if (cs.overflowX !== "visible" || cs.overflowY !== "visible") { clip = a; break; } a = a.parentElement; }
    const ccs = clip && getComputedStyle(clip), scrolls = ccs && /auto|scroll/.test(ccs.overflowX), s = getComputedStyle(el);
    if (!scrolls && (r.left < -1 || r.right > W + 1)) out.add(`off the screen: ${nm(el)}`);
    if (s.position === "fixed" && r.height < H && (r.top < -1 || r.bottom > H + 1)) out.add(`off the top or bottom: ${nm(el)}`);
    if (clip && ccs.overflowX === "hidden" && el.tagName !== "IMG") {
      const c = clip.getBoundingClientRect();
      if ((r.right > c.right + 1 || r.left < c.left - 1) && r.width < c.width * 3) out.add(`cut by its box: ${nm(el)}`);
    }
    // Text (or a box) wider than the box it's in, with nothing to scroll or cut it on purpose. The search box's list is wider on purpose.
    if (s.overflowX === "visible" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && !["IMG", "INPUT", "SELECT", "TEXTAREA", "CANVAS", "VIDEO"].includes(el.tagName) && !/^(inline|contents)$/.test(s.display) && !el.matches(".srch")) out.add(`spills out of its box: ${nm(el)}`);
    if (s.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && !el.matches(".acmail, .labform select")) out.add(`cut short with …: ${nm(el)}`);
  }
  // The Scan bar (phones, QA 3): hidden on pages with nothing to scan, and docked, so at the end of the page nothing
  // is left under it. Measured in page terms, wherever the page is scrolled to now.
  const bar = document.getElementById("scanBar");
  if (bar.checkVisibility()) {
    if (document.documentElement.matches(".insettings, .insetup")) out.add("the Scan bar shows on a page with nothing to scan");
    const end = document.documentElement.scrollHeight - bar.getBoundingClientRect().height;
    for (const el of document.querySelectorAll(".wrap button, .wrap input, .wrap p, .wrap li")) {
      if (!el.checkVisibility() || el.closest("[hidden], .setpage")) continue;
      let f = el; while (f && getComputedStyle(f).position !== "fixed") f = f.parentElement;
      if (!f && el.getBoundingClientRect().bottom + scrollY > end + 1) { out.add(`under the Scan bar at the end of the page: ${nm(el)}`); break; }
    }
  }
  // Covered: on top only what's open (a pop-up, a menu, the search list), else the page.
  const open = [...document.querySelectorAll('[aria-modal="true"], .qmenu:not([hidden]), #res:not([hidden])')].filter(d => d.getClientRects().length && d.checkVisibility()).pop();
  for (const el of (open || document.body).querySelectorAll("button, a[href], input, select, textarea")) {
    if (skip(el) || el.closest("[inert]") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    // Only what's inside its scroller's visible part can be tapped (a list scrolled past isn't covered).
    let sc = el.parentElement;
    while (sc && sc !== document.body && !/auto|scroll/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    // A row that scrolls sideways (the floor plan's tools, search's filters on a phone) clips at its sides too.
    const v = sc && sc !== document.body ? sc.getBoundingClientRect() : { top: 0, bottom: H, left: 0, right: W };
    for (const [x, y] of [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2]]) {
      if (x < Math.max(0, v.left) || x > Math.min(W, v.right) || y < Math.max(0, v.top) || y > Math.min(H, v.bottom)) continue;
      const t = document.elementFromPoint(x, y);
      if (t && t !== el && !el.contains(t) && !t.contains(el) && !t.closest(FLOATS) && !(t.closest(STAYS) && !el.closest(STAYS)) && !el.closest("label")?.contains(t)) { out.add(`covered: ${nm(el)} by ${nm(t).slice(0, 50)}`); break; }
    }
  }
  return [...out];
};

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
for (const [size, dev] of SIZES) for (const scheme of ["light", "dark"]) {
  if (ONLY.length && !ONLY.includes(size)) continue;
  const key = `${size} ${scheme}`, ctx = await browser.newContext({ ...dev, colorScheme: scheme }), p = await ctx.newPage(), errs = [];
  p.on("pageerror", e => errs.push(e.message));
  await p.goto(BASE);
  await p.waitForFunction(() => window.__testSignIn);
  await p.evaluate(() => window.__testSignIn("sam@example.com", "Sam Rivera"));
  await p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await p.waitForTimeout(600);
  const look = async (screen, open, { full = false, close = true } = {}) => {
    let bad;
    try {
      await open();
      // Wait for pop-ups to finish opening.
      await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))]));
      await p.waitForTimeout(150);
      // And for the page to stop scrolling: an item's details glide into view, and what goes by is under the header.
      await p.evaluate(() => new Promise(done => { let y = scrollY, still = 0; const end = Date.now() + 3000, frame = () => { still = scrollY === y ? still + 1 : 0; y = scrollY; still >= 5 || Date.now() > end ? done() : requestAnimationFrame(frame); }; requestAnimationFrame(frame); }));
      bad = await p.evaluate(CHECK);
      await p.screenshot({ path: `${SHOTS}${size}-${scheme}-${screen}.png`, fullPage: full });
    } catch (e) { bad = ["couldn't open it: " + String(e.message).split("\n")[0]]; }
    ok(`${key}: ${screen}`, bad.length === 0, bad.slice(0, 6).join("; ") + (bad.length > 6 ? ` (and ${bad.length - 6} more)` : ""));
    if (close) { await p.keyboard.press("Escape").catch(() => {}); await p.waitForTimeout(150); }
  };
  const goBack = async () => { if (await p.isVisible("#setUp").catch(() => false)) { await p.click("#setUp").catch(() => {}); await p.waitForSelector("#setList", { timeout: 3000 }).catch(() => {}); } for (const b of ["#setBack", "#scanBack", "#storeBack", "#helpBack", "#scanClose", "#back", "#fvBack"]) if (await p.isVisible(b).catch(() => false)) await p.click(b).catch(() => {}); };
  await look("overview", async () => {}, { full: true });
  // QA 12: a phone held sideways shows the floor plan, not mostly header and buttons.
  if (size === "sideways") ok(`${key}: the floor plan starts in the top 45% of the screen (it was 70%)`, await p.evaluate(() => document.querySelector("#planwrap svg").getBoundingClientRect().top < innerHeight * 0.45), String(await p.evaluate(() => document.querySelector("#planwrap svg").getBoundingClientRect().top)));
  await look("account menu", () => p.click("#acct"));
  await look("update prompt", () => p.evaluate(() => { const b = Object.assign(document.createElement("button"), { id: "updbar", type: "button", className: "updbar", textContent: "A new version is ready. Tap to update." }); document.body.appendChild(b); }), { close: false });
  // The update prompt mustn't sit on the Scan button (it floats, so the general check leaves it out).
  const upd = await p.evaluate(() => { const f = document.getElementById("scanFab"), b = document.getElementById("updbar"); f.textContent = "Scan · 3 in hand"; const x = f.getBoundingClientRect(), y = b.getBoundingClientRect(); const apart = !x.width || x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top; b.remove(); f.textContent = "Scan"; return apart; });
  ok(`${key}: the update prompt isn't on the Scan button`, upd);
  await look("search list", async () => { await p.click("#q"); await p.waitForSelector("#res:not([hidden])"); });
  await p.fill("#q", "").catch(() => {});
  await look("search results", async () => { await p.fill("#q", "Job 41"); await p.waitForTimeout(300); });
  await p.fill("#q", "").catch(() => {});
  await p.evaluate(() => document.activeElement?.blur());
  await look("settings", async () => { await p.click("#acct"); await p.click("#acctSettings"); await p.waitForSelector("#settings:not([hidden])"); }, { close: false });
  // On a phone Settings is a list of sections (visual 16): Billing, the longest, on its own page too.
  if (await p.isVisible("#setList").catch(() => false)) await look("settings billing", () => p.click('#setList [data-setsec="billing"]'), { close: false });
  await goBack();
  await look("scanning info", async () => { await p.click("#acct"); await p.click("#acctScan"); await p.waitForSelector("#scanPage:not([hidden])"); }, { close: false });
  await goBack();
  await look("help", async () => { await p.click("#acct"); await p.click("#acctHelp"); await p.waitForSelector("#helpPage:not([hidden])"); }, { close: false });
  await goBack();
  await look("storage report", async () => { await p.click("#acct"); await p.click("#acctStore"); await p.waitForSelector("#storePage:not([hidden])"); await p.click("#store [data-stcust]"); }, { close: false });
  await goBack();
  await look("find a spot", () => p.click("#spotOv"));
  await look("count", () => p.click("#countOv"));
  await look("pick list", () => p.click("#pickOv"));
  // The truck page (TP:3), opened from a pick list with three jobs on it; again with each panel open.
  await look("truck page", async () => {
    await p.click("#pickOv");
    if (!(await p.isVisible('[data-pk="truck"]'))) { await p.fill("#pickIn", "Job 4100, Job 4101, Job 4110"); await p.click('#pickAdd [type="submit"]'); }
    await p.click('[data-pk="truck"]');
    await p.locator("#tkOrder [data-tload]").first().click();
    if (await p.isVisible("#tk3dBox")) await p.waitForFunction(() => window.__app.truck3d()?.count() > 0, null, { timeout: 20000 });
  }, { close: false });
  await look("truck page, flat", async () => { if (await p.isVisible("#tkFlat")) await p.click("#tkFlat"); }, { close: false });
  // Which truck?, a truck's form (Sam is an admin) and the saved plans (TP:6).
  await look("truck page, which truck", () => p.click("#tkTruckBtn"), { close: false });
  await look("truck page, add a truck", () => p.click("#tkAddTruck"));
  await look("truck page, add a van", async () => { await p.click("#tkTruckBtn"); await p.click("#tkAddTruck"); await p.click('[data-tkind="van"]'); }); // SV:3
  // A van's flat view, then the box truck again.
  const truckIs = async id => { await p.click("#tkTruckBtn"); await p.click(`[data-tpick="${id}"]`); };
  await look("truck page, a van", () => truckIs("sprinter2500"), { close: false });
  await truckIs("box26");
  await look("truck page, save plan", () => p.click("#tkSave"));
  await look("truck page, saved plans", () => p.click("#tkPlansBtn"));
  await look("truck page, how it works", () => p.click('#tkPlanBtns [data-guide="truck"]')); // TP:9
  await look("truck page, choosing what is OK to stack on", () => p.click("#tkChoose"));
  await look("truck page, entering weights", () => p.click("#tkEnter")); // WD:3
  // Moving items by hand (TP:7), with one picked and with nothing said yet; Esc goes back to the plan.
  await look("truck page, moving items", async () => { await p.click("#tkMove"); await p.locator("#tkOrder [data-tload]").first().click(); await p.click('[data-tway="front"]'); });
  await look("loading step by step", async () => { await p.click("#tkStart"); await p.waitForSelector("#tkNext"); }); // TP:5; Esc goes back to the plan
  await p.keyboard.press("Escape").catch(() => {}); // the truck page
  await p.keyboard.press("Escape").catch(() => {}); // the pick list
  await look("how to scan", () => p.click('.tools [data-guide="move"]'));
  await look("scan", async () => { await p.click((await p.isVisible("#scanTop")) ? "#scanTop" : "#scanFab"); await p.waitForSelector("#scan:not([hidden])"); }, { close: false });
  await goBack();
  await look("aisle", async () => {
    await p.evaluate(() => document.querySelector('#planwrap .face[data-face="R2w"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await p.waitForSelector("#av:not([hidden])");
    await p.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 8000 });
  }, { close: false });
  await look("item menu", () => p.evaluate(() => { const g = document.querySelector("#scroller .it"), b = g.getBoundingClientRect(); g.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: b.left + 5, clientY: b.top + 5 })); }));
  await look("item selected", () => p.evaluate(() => document.querySelector("#scroller .it").dispatchEvent(new MouseEvent("click", { bubbles: true }))), { full: true, close: false });
  await goBack();
  // Measured without the company's logo, which hides the title on phones.
  const titleH = () => p.evaluate(() => { const l = document.getElementById("brandLogo"), was = l.hidden; l.hidden = true; const h = document.querySelector(".brand b").getBoundingClientRect().height; l.hidden = was; return h; });
  const plainTitle = await titleH();
  // Larger text is a tick in the account menu (UI review R3).
  const bigText = async () => { await p.click("#acct"); await p.click("#textSize"); await p.keyboard.press("Escape"); };
  await look("larger text", bigText, { full: true, close: false });
  // QA 13: larger text doesn't wrap "Warehouse map" onto more lines than it had.
  ok(`${key}: larger text keeps the title on as many lines`, (await titleH()) < plainTitle * 1.5, `${plainTitle} -> ${await titleH()}`);
  await bigText().catch(() => {});
  await look("edit floor plan", async () => { await p.click("#editPlan"); await p.waitForSelector("#edbar:not([hidden])"); }, { close: false });
  ok(`${key}: no errors in the console`, errs.length === 0, errs.slice(0, 3).join(" | "));
  await ctx.close();
}
console.log(`\nLayout check: ${pass} passed, ${fail} failed. Screenshots in test-results/layout/.`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
