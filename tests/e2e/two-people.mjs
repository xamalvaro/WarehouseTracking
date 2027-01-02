// Part of the browser test (tests/e2e.mjs): two people at once.
import { put, putMany, get, list } from "../seed.mjs";
import { codeFor, BLANK_START } from "../../src/model.js";
import {
  SHOTS, toSettings, toScanInfo, toMap, ok, until, editDetails, person, typeCode, openScan, closeScan, search,
  clearSearch, tiles, tapSizes, itemInView, tall44, nsText,
} from "./tools.mjs";
import { seeded, first, firstId, SETUP, dest, sam, ana, sectionClean } from "./start.mjs";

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
await sam.page.fill('#newForm [name="l"]', "30"); await sam.page.fill('#newForm [name="w"]', "30");
const guessed = await sam.page.inputValue('#newForm [name="h"]');
await sam.page.click('#newForm button[type="submit"]');
ok("a new arrival's height isn't guessed: it starts empty, and saving asks for it", guessed === "" && /Measure the height/.test(await sam.page.textContent("#newMsg")) && !(await list("items")).find(i => i.code === codeFor(BLANK_START + 1)));
await sam.page.fill('#newForm [name="h"]', "30");
await sam.page.click('#newForm button[type="submit"]');
const linked = await until(async () => (await list("items")).find(i => i.code === codeFor(BLANK_START + 1)));
ok("a new arrival is saved as needing a spot, with who linked it", linked && linked.status === "needsSpot" && linked.addedBy === "sam@example.com" && linked.customer === "Test Builders" && linked.job === "9100" && linked.po === "PO-55" && !("itemNo" in linked) && linked.rack === null && linked.by === "Sam R.", JSON.stringify(linked));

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
await sam.page.fill("#q", ""); await sam.page.locator("#q").pressSequentially("where's the Harbor Clinic pallet?", { delay: 30 }); await sam.page.waitForTimeout(250);
ok("…and asked as a question", (await sam.page.locator(`#res [data-item="${anaItem && anaItem.id}"]`).count()) === 1, await sam.page.textContent("#res"));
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
  const m = await P.evaluate(() => [...document.querySelectorAll("#itemMore .btn")].map(b => b.dataset.act || (b.dataset.flag ? "flag" : b.dataset.delitem ? "delete" : "")));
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
// How-to clips (QA wave 4, 4B): Scanning info's All how-to clips opens Help at eleven clips playing on a 12 s loop, moving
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
  ok("how-to clips: How to scan opens the guide with Move an item's clip playing, and every guide topic with a clip has its own", runs(inGuide) && (await P.evaluate(() => { const s = [...document.querySelectorAll("#guide .clipslot")]; return s.length === 10 && s.every(b => b.querySelector(":scope > .clip h4")); })), JSON.stringify(inGuide));
  await P.click('#guide [data-close="guide"]');
  await toScanInfo(P); await P.click("#scanClips");
  // A clip starts once it is seen on screen (a moment after Help shows).
  const c0 = (await until(async () => { const c = await clips(); return c[0]?.running > 0 && c; })) || (await clips()), mv = c0[0] || {};
  ok("how-to clips: All how-to clips opens Help at eleven clips, the first one playing, each moving only by transform and opacity", (await P.evaluate(() => location.hash)) === "#help" && c0.map(c => c.id).join() === "clip-labels,clip-new,clip-move,clip-several,clip-floor,clip-spot,clip-lookup,clip-count,clip-ship,clip-truck,clip-load" && mv.n > 10 && mv.running === mv.n && c0.every(c => c.n > 10 && c.props === "opacity,transform") && (await P.evaluate(() => Math.abs(document.getElementById("howto").getBoundingClientRect().top - document.querySelector(".top").getBoundingClientRect().bottom) < 40)), JSON.stringify(c0));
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

export { added };
