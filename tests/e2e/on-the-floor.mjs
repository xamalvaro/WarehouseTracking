// Part of the browser test (tests/e2e.mjs): loads on the floor.
import { remove, put, putMany, get, list } from "../seed.mjs";
import { codeFor, BLANK_START } from "../../src/model.js";
import {
  SKETCH, SHOTS, toScanInfo, toMap, exportXlsx, ok, until, openMore, typeCode, openScan, closeScan, search,
  clearSearch, tapSizes, tall44, nsText,
} from "./tools.mjs";
import { seeded, roomy, sam, ana, sectionClean } from "./start.mjs";
import { added } from "./two-people.mjs";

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
  await P.click('#floorBody [data-flag="open"]');
  { const ts = await tapSizes(P, "#floorBody [data-flagform] button"); ok("Flag needs attention asks why, its buttons at least 44 px tall", ts.length === 5 && tall44(ts) && (await get("items/fl3")).flag === false, JSON.stringify(ts)); }
  await P.click('#floorBody [data-flagpick="Can\'t find it"]');
  ok("…one tap says why, and it's listed with it under Needs attention on the other phone", !!(await until(async () => (await get("items/fl3"))?.flag === true && /Floor Load Three.*Can't find it/.test(await A.textContent("#attn")))), await A.textContent("#attn"));
  await P.click('#floorBody [data-flag="clear"]');
  ok("…Clear attention flag takes the flag and the reason off", !!(await until(async () => { const d = await get("items/fl3"); return d?.flag === false && d.note === ""; })), JSON.stringify(await get("items/fl3")));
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
  await P.click('#side [data-act="more"]'); await P.click('#itemMore [data-hold="open"]');
  await P.click('#side [data-holdform] button[type="submit"]');
  ok("hold: putting it on hold with no reason is refused", /Say why/.test(await P.textContent("#side [data-holdform]")) && !(await get(seeded[10][0])).hold);
  { const ts = await tapSizes(P, "#side [data-holdform] button"); ok("…its buttons are at least 44 px tall", ts.length >= 5 && tall44(ts), JSON.stringify(ts)); }
  // Standard 22: the reason box can have the cursor (after a refusal), so a label scanned into it is refused.
  await P.fill('#side [data-holdform] [name="hold"]', seeded[10][1].code); await P.press('#side [data-holdform] [name="hold"]', "Enter");
  ok("hold: a label scanned into the reason box is refused", /That's a label, not a reason/.test(await P.textContent("#side [data-holdform]")) && !(await get(seeded[10][0])).hold);
  await P.click('#side [data-holdpick="Unpaid"]'); await P.click('#side [data-holdform] button[type="submit"]');
  ok("hold: Sam puts it on hold as Unpaid, with its own history line", !!(await until(async () => { const d = await get(seeded[10][0]); return d?.hold === "Unpaid" && d.hist.at(-1).how === "hold"; })));
  ok("…the message names its label, not only the customer and job", (await P.textContent("#toast")).includes(`Label ${seeded[10][1].code.slice(2)} (`), await P.textContent("#toast"));
  ok("…its details say On hold and Put on hold: Unpaid in its history", /On hold Unpaid/.test(await P.textContent("#side")) && /Put on hold: Unpaid/.test(await P.textContent("#side .hist")));
  ok("…and Ana's phone shows it on hold too", !!(await until(async () => /On hold Unpaid/.test(await A.textContent("#side")))));
  { const ts = await tapSizes(P, "#pickAv"); await P.click("#pickAv"); ok("pick list: its button is over an aisle too, at least 44 px, and opens the list", tall44(ts) && (await P.isVisible("#pickBody")) && (await P.textContent("#pickAv")) === (await P.textContent("#pickOv")), JSON.stringify(ts)); await P.click('#pick [data-close="pick"]'); }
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
  // It came back: off the pick list, where it was still ticked. Then put down, so it stays shipped here.
  const tickedStill = (await get("meta/picklist")).picked.includes(others[0]);
  await P.click('#sstate [data-sc="unship"]');
  ok("shipped item: It came back also takes it off the pick list, so a dock label can't ship it again",
    tickedStill && !!(await until(async () => { const d = await get("meta/picklist"); return !d.ids.includes(others[0]) && !d.picked.includes(others[0]); })) && /is off the pick list now/.test(await P.textContent("#sstate")));
  await P.click(`#sstate [data-putdown="${others[0]}"]`).catch(() => {}); // in hand now, instead of the held item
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

// Everything of one customer on hold (ADR 0033): Sam holds it from one of its items; an item that arrives later is held
// too, Ana can't ship it, and it is released from the Storage report.
{
  const P = sam.page, A = ana.page;
  const base = { customer: "Holdall Glass", po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "A", flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "stored" };
  await putMany([["items/ha1", { ...base, code: codeFor(BLANK_START + 81), job: "Pier One" }], ["items/ha2", { ...base, code: codeFor(BLANK_START + 82), job: "Pier Two" }]]);
  await search(P, "Pier One"); await P.click('#rlist [data-item="ha1"]');
  await P.click('#floorBody [data-hold="open"]');
  const said = await P.textContent("#floorBody .holdscope").catch(() => "");
  { const ts = await tapSizes(P, "#floorBody .holdscope label"); ok("hold all: the form offers only this item, its job or everything of its customer, each at least 44 px tall", ts.length === 3 && tall44(ts) && /Only this item, label/.test(said) && /Holdall Glass · Pier One1 item now/.test(said) && /Everything for Holdall Glass2 items now/.test(said), said + JSON.stringify(ts)); }
  await P.click('#floorBody .holdscope label:last-child'); await P.click('#floorBody [data-holdpick="Unpaid"]');
  await P.screenshot({ path: SHOTS + "hold-all-desktop.png" });
  await P.click('#floorBody [data-holdform] button[type="submit"]');
  const saved = await until(async () => { const h = Object.values((await get("meta/holds"))?.holds || {}); return h.length === 1 && h[0]; });
  ok("…Everything for the customer is on hold, said with how many, and no item is changed", saved?.customer === "Holdall Glass" && !saved.job && saved.why === "Unpaid" && /Everything for Holdall Glass is on hold: Unpaid\. 2 items now/.test(await P.textContent("#toast")) && !(await get("items/ha2")).hold, JSON.stringify(saved) + (await P.textContent("#toast")));
  await P.click("#floorClose");
  await put("items/ha3", { ...base, customer: "HOLDALL  glass", code: codeFor(BLANK_START + 83), job: "Pier Three", t: Date.now(), addedAt: Date.now() });
  await search(A, "Pier Three"); await A.click('#rlist [data-item="ha3"]');
  ok("…an item that arrives later is on hold too, on Ana's phone, with no button to release it", !!(await until(async () => /On hold Everything for Holdall Glass: Unpaid/.test(await A.textContent("#floorBody")))) && (await A.locator("#floorBody [data-holdall]").count()) === 0, await A.textContent("#floorBody"));
  await A.screenshot({ path: SHOTS + "hold-all-phone.png" });
  await A.click("#floorClose"); await clearSearch(A);
  await openScan(A); await typeCode(A, codeFor(BLANK_START + 83)); await typeCode(A, "D-1");
  ok("…and a dock label leaves it in hand", /On hold: not shipped/.test(await A.textContent("#sstate")) && (await get("items/ha3")).status === "stored", await A.textContent("#sstate"));
  await clearSearch(P); await P.click("#acct"); await P.click("#acctStore");
  { const ts = await tapSizes(P, "#store [data-holdall]"); ok("hold all: the Storage report lists it, with Release at least 44 px tall", ts.length === 1 && tall44(ts), JSON.stringify(ts)); }
  await P.screenshot({ path: SHOTS + "hold-all-storage-desktop.png" });
  await P.click("#store [data-holdall]");
  ok("…released there, it goes for every item", !!(await until(async () => Object.keys((await get("meta/holds")).holds).length === 0)) && (await P.locator("#store .holdbox").count()) === 0 && (await P.locator("#store .stcust").count()) > 0);
  await toMap(P);
  await until(async () => !/On hold/.test(await A.textContent("#inhand").catch(() => "")));
  await A.waitForTimeout(500); await typeCode(A, "D-1");
  ok("…and it ships", !!(await until(async () => (await get("items/ha3")).status === "shipped")), await A.textContent("#sstate"));
  await closeScan(A);
  for (const id of ["ha1", "ha2", "ha3"]) await remove("items/" + id);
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

// Undo with the item's details open (the demo's errors of 2026-12-21): Sam moves an item that needs a spot into the
// aisle on screen, so its details open; Undo takes it off the rack again, and there is nothing left to draw them from.
{
  const P = sam.page, errs = sam.errors.length;
  await put("items/undoOpen", { code: codeFor(BLANK_START + 72), customer: "Test Builders", job: "Undo Open Job", po: "", type: "box", l: 20, w: 20, h: 20, rack: null, flag: false, by: "Kim L.", t: Date.now(), addedAt: Date.now(), addedBy: "kim@example.com", note: "", status: "needsSpot" });
  await until(async () => /Undo Open Job/.test(await nsText(P)));
  await P.click('#nsList [data-ns="undoOpen"]');
  await P.click('#nsList [data-nsdo="spot"]');
  await P.waitForSelector("#spot:not([hidden])");
  await P.click('#spotList [data-spot="0"]:not([data-do="move"])'); // Show: its aisle opens
  await until(() => P.isVisible("#spotAv"));
  await P.click("#spotAv");
  await P.click('#spotList [data-spot="0"][data-do="move"]');
  ok("Undo with details open: moved into the aisle on screen, the item's details open", !!(await until(async () => /Undo Open Job/.test(await P.textContent("#side")) && (await P.isVisible('#side [data-act="move"]')))) && !!(await until(async () => (await get("items/undoOpen"))?.rack)));
  await P.click("#toast [data-undo]");
  ok("…Undo says so and closes the details, without an error", !!(await until(async () => /^Undone\./.test(await P.textContent("#toast")))) && !(await P.isVisible('#side [data-act="move"]')) && sam.errors.length === errs, (await P.textContent("#toast")) + " " + sam.errors.slice(errs).join(" | "));
  ok("…and the item needs a spot again", !!(await until(async () => (await get("items/undoOpen"))?.rack === null)) && /Undo Open Job/.test(await nsText(P)));
  if (await P.isVisible("#av")) { await P.click("#back"); await P.waitForSelector("#ov:not([hidden])"); }
  await remove("items/undoOpen");
  await until(async () => !/Undo Open Job/.test(await nsText(P)));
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
