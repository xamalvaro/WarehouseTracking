// Part of the browser test (tests/e2e.mjs): offline use, installing and updates.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { get, list } from "../seed.mjs";
import { WHATS_NEW } from "../whats-new-files.mjs";
import {
  DIST, BASE, SHOTS, exportXlsx, setSwExtra, ok, until, typeCode, openScan, closeScan, search, clearSearch, tiles,
  tapSizes, big44,
} from "./tools.mjs";
import { seeded, roomy, dest, sam, ana, sectionClean } from "./start.mjs";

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
ok("offline: the scanner says the scan is saved on this phone and not sent yet", !!(await until(async () => /✓ Moved/.test(await ana.page.textContent("#sstate")) && await ana.page.isVisible("#scanNet") && /No signal.*saved on this phone/.test(await ana.page.textContent("#scanNet")))), await ana.page.textContent("#scanbox"));
await ana.page.screenshot({ path: SHOTS + "phone-offline-scan.png" });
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
ok("back online: the pill goes away, and the scanner's line", !!(await until(async () => await ana.page.isHidden("#net") && !(await ana.page.textContent("#scanNet")), 20000)), await ana.page.evaluate(() => { const n = document.querySelector("#net"); return JSON.stringify({ text: n.textContent, hidden: n.hidden, title: n.title, online: navigator.onLine, dbg: window.__netDbg }); }));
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
  setSwExtra("\n// deploy 2\n");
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
