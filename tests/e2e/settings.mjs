// Part of the browser test (tests/e2e.mjs): Settings.
import { readFileSync } from "node:fs";
import { remove, put, putMany, get, list } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import {
  devices, SHOTS, toSettings, toScanInfo, toMap, ok, until, person, search, clearSearch, tapSizes, tall44,
} from "./tools.mjs";
import { first, firstId, sectionClean } from "./start.mjs";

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
  // Five topic sections (visual 13), Billing in four cards (visual 15), each section's cards in two columns (visual 14).
  const secs = await P.$$eval("#setMain .setsec", ss => ss.filter(x => x.getClientRects().length).map(x => ({ name: x.querySelector(".setgroup").textContent, cards: [...x.querySelectorAll(".card")].filter(c => c.getClientRects().length).map(c => c.id), cols: new Set([...x.querySelectorAll(".card")].filter(c => c.getClientRects().length).map(c => Math.round(c.getBoundingClientRect().left))).size }))).catch(() => []);
  ok("settings: an admin sees five sections in order, each card in its own (This phone, Company, People and access, Billing in four cards, Your data), each in two columns",
    JSON.stringify(secs.map(x => [x.name, x.cards.join()])) === JSON.stringify([["This phone", "accountCard,myThemeCard,motionCard"], ["Company", "companyCard,trackCard,longCard"], ["People and access", "peopleCard,custCard,alertCard"], ["Billing", "billCard,supCard,billPayCard,billSendCard"], ["Your data", "exportCard,importCard,backupCard"]]) && secs.every(x => x.cols === 2) && (await P.isHidden("#setList")),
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
  // Download Excel under a customer: their list alone, without who added it.
  const [cl] = await Promise.all([P.waitForEvent("download", { timeout: 15000 }), P.click('#store [data-stxlsx="c:storage check co"]', { timeout: 8000 })]).catch(() => [null]),
    clRows = cl ? values(readXlsx(readFileSync(await cl.path())).sheets[0]) : [];
  ok("storage report: Download Excel under a customer gives that customer's items alone, with no staff names",
    /^Storage Check Co storage .*\.xlsx$/.test(cl?.suggestedFilename() || "") && clRows.length === 4 && clRows[3][0] === codeFor(777001) && clRows[3][1] === "Job SR" && !JSON.stringify(clRows).includes("Ana T."), JSON.stringify(clRows));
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
