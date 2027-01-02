// Part of the browser test (tests/e2e.mjs): a ship the database refuses, said until it is closed (QA Q2, Q3, Q5). Everything
// ships with no signal, so the answer comes later, as it does on a phone in the back of the warehouse.
import { put, get, list, remove } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import { viewKey } from "../../src/storage.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import { BASE, SHOTS, devices, ok, until, person, tapSizes, tall44, openScan, closeScan, typeCode } from "./tools.mjs";

const CO = "Refusal Test Co", view = viewKey(CO), ids = ["rfA", "rfB", "rfC"], codes = ids.map((_, k) => codeFor(960 + k));
const seed = (o = {}) => Promise.all(ids.map((id, k) => put("items/" + id, { code: codes[k], customer: CO, job: "Refusal " + "ABC"[k], po: "", type: "box", l: 20, w: 20, h: 20, rack: null, floor: "A", flag: false, by: "Sam R.", t: 1, hist: [], addedAt: 1, addedBy: "sam@example.com", status: "stored", ...(o[id] || {}) })));
const slips = async () => (await list("shipments")).filter(r => r.customer === CO);
const copies = async () => (await list(`views/${view}/shipped`).catch(() => []));
await seed();
await put("meta/picklist", { ids, picked: ids });
const ben = await person("ana@example.com", "Ana Torres", { ...devices["iPhone 13"] }), P = ben.page;
const signal = async on => { if (!on) P.__offline = true; await ben.ctx.setOffline(!on); };
const ready = p => p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
const shipAll = async () => { if (await P.isHidden("#pick")) await P.click("#pickOv"); await P.click('#pickBody [data-pk="ship"]'); };
const said = p => p.textContent("#notSavedText");
const allIn = (n = 3) => until(async () => (await Promise.all(ids.map(i => get("items/" + i)))).filter(d => d.status === "shipped").length === n);

await until(async () => (await P.textContent("#pickOv")).includes("3"));
await signal(false);
await shipAll();
ok("refused ship: with no signal it still says Shipped, and offers the slip", /Shipped 3 items/.test(await P.textContent("#toast")) && /Shipped 3 items/.test(await P.textContent("#pickBody .slipsdone")));
{
  const t = await P.evaluate(() => { const r = document.querySelector("#toast").getBoundingClientRect(), f = document.querySelector("#toast"); f.firstChild.textContent = "A long message about where an item went, which took four lines in half the screen. "; const w = f.getBoundingClientRect(); return { left: w.left, right: w.right, wide: innerWidth, was: r.width }; });
  ok("phone messages: a long one uses the phone's full width", t.left <= 13 && t.right >= t.wide - 13 && t.right <= t.wide, JSON.stringify(t));
}
// Put on hold meanwhile, on the office's computer: the phone can't know.
await put("items/rfB", { ...(await get("items/rfB")), hold: "Unpaid" });
await signal(true);
ok("refused ship: the phone says which item didn't ship, by name", !!(await until(async () => /didn't ship.*still in stock.*Refusal B/s.test(await said(P)), 20000)) && !/Refusal [AC]/.test(await said(P)) && !/database|permission|sync/i.test(await said(P)), await said(P));
ok("…the others ship, and it stays in stock", !!(await allIn(2)) && (await get("items/rfB")).status === "stored");
const left = await until(async () => { const r = await slips(), c = await copies(); return r.length === 1 && c.length === 1 && r[0].items.length === 2 && c[0].items.length === 2 && { r: r[0], c: c[0] }; });
ok("…one packing slip, and one on the customer's page, without it", !!left && !JSON.stringify(left).includes(codes[1]), JSON.stringify([await slips(), await copies()]).slice(0, 400));
ok("…on the phone too: the slip it offers, its pick list and the message with Undo", !!(await until(async () => /Shipped 2 items/.test(await P.textContent("#pickBody .slipsdone")) && /Refusal B.*On hold: Unpaid/s.test(await P.textContent("#pickBody")))) && /^Shipped 2 items/.test(await P.textContent("#toast")), await P.textContent("#pickBody"));
await P.screenshot({ path: SHOTS + "phone-not-saved.png" });
{
  const b = await P.evaluate(() => ["notSaved", "toast"].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; }));
  ok("…it doesn't cover the message with Undo, and its Close is at least 44 px", b[1].h > 0 && b[1].bottom <= b[0].top && tall44(await tapSizes(P, "#notSavedOk")), JSON.stringify(b));
}
await P.click('#toast [data-undo]');
ok("…Undo puts the others back and takes the slip away", !!(await allIn(0)) && !!(await until(async () => !(await slips()).length && !(await copies()).length)));
await P.waitForTimeout(4200);
ok("…it is still there until Close is pressed", await P.isVisible("#notSaved"));
await P.click('#pick [data-close="pick"]');
{
  const [m, f] = await P.evaluate(() => ["notSaved", "scanFab"].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
  ok("…above the Scan button, never on it", m.bottom <= f.top, JSON.stringify([m, f]));
}
await P.click("#notSavedOk");
ok("…and then it goes", await P.isHidden("#notSaved"));

// Every item refused, from the scanner.
await seed();
await P.waitForTimeout(800);
await signal(false);
await openScan(P); await typeCode(P, codes[1]); await typeCode(P, "D-1");
ok("refused ship, scanner: it says Shipped with no signal", /✓ Shipped/.test(await P.textContent("#sstate")));
await put("items/rfB", { ...(await get("items/rfB")), hold: "Unpaid" });
await signal(true);
ok("…then Not shipped, and no slip is left", !!(await until(async () => /Not shipped/.test(await P.textContent("#sstate")) && /Refusal B/.test(await said(P)), 20000)) && !!(await until(async () => !(await slips()).length && !(await copies()).length)), await P.textContent("#sstate"));
await P.click("#notSavedOk"); await closeScan(P);

// The map closed before the answer: the next visit says it.
await seed();
await put("meta/picklist", { ids, picked: ids });
await until(async () => /3/.test(await P.textContent("#pickOv")));
await P.waitForTimeout(800);
await signal(false);
await shipAll();
await P.waitForTimeout(500);
await P.close();
await put("items/rfC", { ...(await get("items/rfC")), hold: "Unpaid" });
await ben.ctx.setOffline(false);
const Q = await ben.ctx.newPage();
await Q.goto(BASE); await ready(Q);
ok("refused after the map was closed: the next visit says which item didn't ship", !!(await until(async () => /didn't ship.*Refusal C/s.test(await said(Q)), 20000)), await said(Q));
ok("…and the slip is right, once", !!(await allIn(2)) && !!(await until(async () => { const r = await slips(); return r.length === 1 && r[0].items.length === 2 && (await copies()).length === 1; })), JSON.stringify(await slips()).slice(0, 300));
await Q.click("#notSavedOk");
await Q.reload(); await ready(Q); await Q.waitForTimeout(1500);
ok("…said once: not again on the visit after", await Q.isHidden("#notSaved") && (await slips()).length === 1);

// Hiding the map straight after a ship saves the customer's page (it waits a minute otherwise).
await put("items/rfC", { ...(await get("items/rfC")), hold: null, ch: new Date() }); // ch: this visit reads only what changed
await until(async () => (await Q.textContent("#pickOv")).includes("3"));
await Q.click("#pickOv");
await until(async () => /Ship 1 picked item/.test(await Q.textContent("#pickBody")));
await Q.click('#pickBody [data-pk="ship"]');
await allIn(3);
const before = (await get("views/" + view))?.count;
await Q.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
ok("hiding the map right after shipping saves the customer's page", before !== 0 && !!(await until(async () => (await get("views/" + view))?.count === 0, 5000)), JSON.stringify([before, (await get("views/" + view))?.count]));

// A floor plan with no dock yet: nothing can ship from "Dock 0", whose packing slip the database refuses (found on the Test copy, 2027-01-01).
{
  const was = await get("meta/layout"), rev = was?.rev || 0, items = was?.items || normalize(DEFAULT_LAYOUT).items;
  const plan = (items, n) => put("meta/layout", { v: 3, items, rev: rev + n, updatedBy: "Test", updatedAt: Date.now() });
  await seed({ ch: new Date() });
  await put("meta/picklist", { ids, picked: ids });
  ok("no dock: with docks on the plan, Ship is there", !!(await until(async () => /Ship 3 picked items/.test(await Q.textContent("#pickBody")))));
  await plan(items.filter(i => i.kind !== "dock"), 1);
  ok("…with none, the pick list says to add one, and has no Ship button", !!(await until(async () => /no dock yet.*Edit floor plan/s.test(await Q.textContent("#pickBody")) && !(await Q.$('#pickBody [data-pk="ship"]')))), (await Q.textContent("#pickBody")).slice(-200));
  await plan(items, 2);
  ok("…and a dock added by someone else brings Ship back", !!(await until(async () => !/no dock yet/.test(await Q.textContent("#pickBody")) && !!(await Q.$('#pickBody [data-pk="ship"]')))));
  if (was) await put("meta/layout", { ...was, rev: rev + 3, updatedAt: Date.now() });
  else await remove("meta/layout");
}

await ben.ctx.close();
for (const r of await slips()) { await remove(`views/${view}/shipped/${r.id}`).catch(() => {}); await remove("shipments/" + r.id); }
for (const id of ids) await remove("items/" + id);
await remove("views/" + view).catch(() => {});
await put("meta/picklist", { ids: [], picked: [] });
