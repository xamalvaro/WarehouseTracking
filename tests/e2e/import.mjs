// Part of the browser test (tests/e2e.mjs): import items from a file.
import { readFileSync } from "node:fs";
import { remove, put, get, list } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { toXlsx } from "../../src/xlsx.js";
import { readXlsx, values, unzip } from "../xlsx-read.mjs";
import { toSettings, toScanInfo, toMap, ok, until, clearSearch, openList, tapSizes, tall44 } from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= import items from a CSV file (SU:1) =================
{
  const P = sam.page, A = ana.page;
  const T0 = Date.now();
  await put("items/impDup", toDoc({ customer: "Test Builders", job: "Import Duplicate", po: "PO-7", type: "box", l: 20, w: 20, h: 10, rack: null, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9850), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("impDup")));
  const csv = rows => ({ name: "items.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n") + "\r\n") });
  const FILE = csv([
    "Customer,Job,PO,Item #,Type,Length (in),Width (in),Height (in),Weight (lbs),Notes,Label,Qty",
    // Alpha is read leniently but needs no word (II): letters in its item #, its length in feet and inches.
    'Test Builders,Import Alpha,PO-1,AB-1,Pallet,"3\' 4""",48,50,"1,200",Top heavy,X,3',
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
  // QA 4: an empty file, or headings with no rows, says so.
  const emptied = async file => {
    await step(() => P.setInputFiles("#importFile", csv(["a,b", "1,2"])));
    await until(async () => /column headings/.test(await box()));
    await step(() => P.setInputFiles("#importFile", file));
    return !!(await until(async () => (await box()) === "This file is empty.", 5000));
  };
  await step(() => toSettings(P, "data"));
  ok("import: an empty file says it is empty", await emptied({ name: "empty.csv", mimeType: "text/csv", buffer: Buffer.alloc(0) }), await box());
  ok("import: a file with headings and no rows says it is empty", await emptied(csv(["Customer,Job,Type,Length,Width,Height"])), await box());
  // QA 4: a customer spelled almost like one on the map (Test Builders, put there above) is asked about once.
  const TYPO = csv(["Customer,Job,Type,Length,Width,Height", ...[1, 2, 3].map(n => `Test Bulders,Import Typo ${n},Box,20,20,20`)]);
  const custs = () => P.$$eval("#importBox .implist li", l => l.map(e => e.textContent));
  for (const [answer, says] of [["keep", "Test Bulders"], ["use", "Test Builders"]]) {
    await P.setInputFiles("#importFile", TYPO);
    const q = await until(async () => /3 items ready to import/.test(await box()) && box());
    ok("import: a misspelled customer on three rows is asked about once, before importing", !!q && (await P.locator("#importBox .didyou").count()) === 1 && /Did you mean Test Builders\?3 rows say Test Bulders/.test(q) && /Until you answer, they are imported as typed/.test(q) && (await goText()) === "Import 3 items", q || (await box()));
    ok("…its buttons are at least 44 px tall", tall44(await tapSizes(P, "#importBox .didyou .btn")), JSON.stringify(await tapSizes(P, "#importBox .didyou .btn")));
    await step(() => P.click(`#importBox [data-imp=${answer}]`));
    const after = await box();
    ok(answer === "use" ? "import: Yes lists every changed row in the check" : "import: No changes nothing", !(await P.locator("#importBox .didyou").count()) && (answer === "use" ? (await custs()).filter(t => /Customer "Test Bulders" changed to "Test Builders"/.test(t)).length === 3 : !/changed/.test(after)), after);
    await step(() => P.click("#importBox [data-imp=go]"));
    const typo = await until(async () => { const l = (await list("items")).filter(i => /^Import Typo/.test(i.job) && i.status !== "shipped"); return l.length === 3 && l; });
    ok(`…and all three are imported under ${says}`, !!typo && typo.every(i => i.customer === says), JSON.stringify((typo || []).map(i => i.customer)));
    for (const i of typo || []) await remove("items/" + i.id);
    await until(() => P.evaluate(ids => ids.every(id => !window.__app?.peek?.(id)), (typo || []).map(i => i.id)));
    await step(() => toSettings(P));
  }
  // An Excel file is read as it is (II): its first sheet, checked as a CSV would be.
  await P.setInputFiles("#importFile", { name: "stock.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(toXlsx([{ name: "Stock", rows: [["Customer", "Job", "Part #", "Length", "Width", "Height"], ["Test Builders", "Import Excel", "AB-7", 40, 48, 50]] }])) });
  ok("import: an Excel file is checked from its first sheet, as a CSV is", !!(await until(async () => /stock\.xlsx: 1 item ready to import/.test(await box()))) && (await goText()) === "Import 1 item", await box());
  await step(() => P.click("#importBox [data-imp=cancel]"));
  const before = (await list("items")).length;
  await P.setInputFiles("#importFile", FILE);
  const chk = await until(async () => /2 items ready to import/.test(await box()) && box());
  ok("import: the file is checked first: ready rows, rows that can't be imported with their row and why, rows read with a change, skipped rows, columns not read", !!chk && /1 row can't be imported/.test(chk) && /Row 3: Length is missing/.test(chk) && /1 row is imported with a change/.test(chk) && /Row 4: Type "Drum" isn't one the map has: imported as Stock items/.test(chk) && /1 row has the same customer, job, PO and item #/.test(chk) && /Row 5: Test Builders · Import Duplicate · PO PO-7/.test(chk) && /Columns not read: Label/.test(chk), chk || await box());
  ok("import: a row with a quantity of 3 says it adds only 1 item", !!chk && /1 row has a quantity, but each row adds only 1 item/.test(chk) && /Row 2: Qty says 3, but it adds 1 item/.test(chk), chk || await box());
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
  ok("…and the other phone finds it by searching any one of its codes, its label shown", !!byCode && /label [A-Z0-9]{4}/.test(byCode), await A.textContent("#res"));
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
