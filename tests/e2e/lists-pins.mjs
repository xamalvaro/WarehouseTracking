// Part of the browser test (tests/e2e.mjs): the lists, Still here?, Stored too long and pins.
import { put, putMany, get } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import {
  SHOTS, toSettings, toMap, exportXlsx, ok, until, typeCode, openScan, closeScan, search, clearSearch, openList, tapSizes,
  tall44, big44, refusesLabel,
} from "./tools.mjs";
import { first, sam, ana, sectionClean } from "./start.mjs";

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
  // A shipped label: nothing in the warehouse has it, so search says when it left, and opens Shipped searched for it.
  const shipLab = codeFor(9815).slice(2);
  await openList(A);
  await A.locator("#q").pressSequentially(shipLab);
  const gone = !!(await until(async () => (t => t.includes("Not in the warehouse now") && t.includes(job("ekShip")) && /shipped .* from Dock 1/.test(t))(await txt(A, "#rlist"))));
  const goneWas = await txt(A, "#rlist");
  await A.screenshot({ path: SHOTS + "search-shipped-phone.png" }).catch(() => {});
  await A.locator(`#rlist [data-shipq="${shipLab}"]`).first().click({ timeout: 3000 }).catch(() => {});
  ok("search: a shipped label says when it shipped, and opens Shipped with it typed", gone && (await A.isVisible("#shipPage")) && (await A.inputValue("#shipQ")) === shipLab, goneWas);
  await A.fill("#shipQ", "");
  await toMap(A);
  await clearSearch(A);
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
