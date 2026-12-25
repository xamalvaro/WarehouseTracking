// Part of the browser test (tests/e2e.mjs): shelves, their labels, and anything open on one.
import { put, get, list } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { newShelf } from "../../src/racks.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import {
  SHOTS, toScanInfo, toMap, exportXlsx, ok, until, typeCode, openScan, closeScan, search, clearSearch, openList,
  tapSizes, itemInView, tall44, shelfTxt, settle, toOverview, openShelf,
} from "./tools.mjs";
import { sam, ana, errSeen, sectionClean } from "./start.mjs";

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
  // Every place at once: as many labels as each kind alone, added up.
  const labCount = async () => +((await txt(P, "#labSum")).match(/^(\d+) label/) || [])[1];
  const face0 = await P.inputValue("#labFace"), shelf0 = await P.inputValue("#labShelf");
  let sum = 0;
  await P.selectOption("#labWhat", "rack");
  for (const v of await P.$$eval("#labFace option", o => o.map(x => x.value))) { await P.selectOption("#labFace", v); sum += await labCount(); }
  await P.selectOption("#labFace", face0);
  await P.selectOption("#labWhat", "shelf");
  for (const v of await P.$$eval("#labShelf option", o => o.map(x => x.value))) { await P.selectOption("#labShelf", v); sum += await labCount(); }
  await P.selectOption("#labShelf", shelf0);
  for (const k of ["dock", "floor"]) { await P.selectOption("#labWhat", k); sum += await labCount(); }
  await P.selectOption("#labWhat", "all");
  const allN = await labCount();
  ok("Print labels › every place: as many labels as every aisle, shelf, dock and floor storage together", allN > 0 && allN === sum, `${allN} vs ${sum}`);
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
