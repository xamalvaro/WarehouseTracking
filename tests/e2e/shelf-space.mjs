// Part of the browser test (tests/e2e.mjs): shelf space, and what's too deep for a rack or shelf.
import { put, get } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { newShelf } from "../../src/racks.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import {
  SHOTS, exportXlsx, ok, until, editDetails, typeCode, openScan, closeScan, clearSearch, openList, wordsUnderShading,
  tapSizes, tall44, shelfTxt, settle, toOverview,
} from "./tools.mjs";
import { SETUP, sam, ana, errSeen, sectionClean } from "./start.mjs";

// ================= shelf space, fill, empty space and Find a spot (BA:6c) =================
// GK's built-in measured plan, every shelf empty, its levels the guess (4 × 18 in). A 24 × 24 × 12 in box needs a spot
// (a 36 in box is too deep for a 24 in shelf): Sam's Find a spot offers Shelf 1 first and he moves it there. Ana's phone:
// the Space card's Shelf space (Shelf 1: 4 levels of 73 × 24 in = 12 sq ft each, 48; used 24 × 24 / 144 = 4; free 44;
// check this), the fill row (24 of 292 in, 8%) and the Empty space list and plan change. A pallet is offered a rack. The Excel Space sheet has the same rows.
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: {} });
  const T0 = Date.now() - 60000;
  await put("items/s6c1", toDoc({ code: codeFor(9880), customer: "Test Builders", job: "Shelf Space Box", po: "", type: "box", l: 24, w: 24, h: 12, rack: null, flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", t: T0 }));
  // Shelf 4 stands the other way and is reached from the back (its right side): a box at its inch 0 sits at its bottom end.
  await put("items/s6c3", toDoc({ code: codeFor(9882), customer: "Test Builders", job: "Shelf Four Box", po: "", type: "box", l: 24, w: 24, h: 12, rack: "TS", side: "b", level: "l1", at: 0, flag: false, by: "Lee K.", note: "", t: T0 }));
  await toOverview(A);
  // Ana's Space card: the Shelf space table, Shelf 1's row; the fill card's Shelf 1 row; the Empty space list's.
  const shelfRow = (p, id) => p.evaluate(id => {
    const b = document.querySelector(`#space .spshelf [data-sprack="${id}"]`), tr = b && b.closest("tr");
    return tr ? { name: b.textContent.replace(/[▸▾]/g, "").trim(), nums: [...tr.querySelectorAll("td.num")].map(t => t.textContent), check: /check this/.test(tr.textContent) } : null;
  }, id);
  const fillRow = p => p.evaluate(() => { const b = document.querySelector('#fill [data-face="S1f"]'); return b ? b.textContent : ""; });
  const r0 = await until(() => shelfRow(A, "S1"));
  ok("BA:6c: the Space card has a Shelf space table after Rack space", !!r0 && await A.evaluate(() => { const t = [...document.querySelectorAll("#space table")].map(t => t.querySelector("th").textContent); return t.indexOf("Shelf space") === t.indexOf("Rack space") + 1; }));
  ok("…Shelf 1: 48 sq ft, none used, 48 free, marked check this (its levels are a guess)", !!r0 && JSON.stringify(r0.nums) === JSON.stringify(["48", "0", "48", "0%"]) && r0.check && r0.name === "Shelf 1", JSON.stringify(r0));
  ok("…the fill card is called Fill by aisle, shelf and floor storage, with a row per shelf after the aisles", /Fill by aisle, shelf and floor storage/.test(await A.textContent("#ovside")) && await A.evaluate(() => { const r = [...document.querySelectorAll("#fill .row")].map(b => b.dataset.face || "fv:" + b.dataset.fv); return JSON.stringify(r.filter(x => /^S|^TS/.test(x))) === JSON.stringify(["S1f", "S2f", "S3f", "TSb", "S5f"]) && r.indexOf("S1f") > r.indexOf("R5w") && r.indexOf("S5f") < r.indexOf("fv:A"); }));
  ok("…Shelf 1's fill row: 0 items, 0%", /Shelf 1[^]*0 items[^]*0%$/.test(await fillRow(A)), await fillRow(A));
  ok("…the shelf rows are 44 px tall", tall44(await tapSizes(A, '#fill .row[data-face^="S"], #fill .row[data-face^="T"]')), JSON.stringify(await tapSizes(A, '#fill .row[data-face^="S"]')));

  // Ana's Empty space list is open while Sam moves the box: Shelf 1's row changes there by itself.
  await clearSearch(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  const e0 = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && t; });
  ok("Ana's Empty space list: Shelf 1 · 24 ft free (4 levels of 73 in) before the box", !!e0 && e0.startsWith("Shelf 1 · 24 ft free"), e0 || "");
  // Sam: Find a spot for the box offers shelves first, Shelf 1 at the top; he moves it there.
  await toOverview(P);
  await openList(P);
  await P.locator("#q").pressSequentially("Shelf Space Box");
  await P.click('#res [data-item="s6c1"]').catch(() => {});
  await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const spots = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent));
  ok("Find a spot offers a small box a shelf first: Shelf 1, level 1, unit 1", spots[0] === "Shelf 1 · level 1 · unit 1" && /Shelves first, then racks/.test(await txt(P, "#spotList")), JSON.stringify(spots) + " " + (await txt(P, "#spotList")).slice(0, 160));
  ok("…its shelf spot says the side it's reached from", /Reached from the front/.test(await txt(P, "#spotList .spots li")), await txt(P, "#spotList .spots li"));
  await P.click('#spotList [data-spot="0"][data-do="move"]');
  const on = await until(async () => { const d = await get("items/s6c1"); return d && d.rack === "S1" && d && d; });
  ok("…Move here puts it on Shelf 1, level 1", !!on && on.side === "f" && on.level === "l1", JSON.stringify(on));
  await toOverview(P);
  // Free on Shelf 1 now: level 1 from 2 in past the box to 73 in (and before it, if Find a spot left 24 in there), levels 2 to 4 all 73.
  const at1 = on?.at || 0, runs1 = [...(at1 - 2 >= 24 ? [[0, at1 - 2]] : []), ...(47 - at1 >= 24 ? [[at1 + 26, 73]] : [])],
    freeIn = runs1.reduce((t, [a, b]) => t + b - a, 0);
  const e1 = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && !t.startsWith("Shelf 1 · 24 ft") && t; });
  ok("…and changes by itself once the box is on it, to its free feet: Shelf · J · 1 item", !!e1 && e1.includes(`Shelf 1 · ${Math.round((freeIn + 219) / 12)} ft free`) && /Shelf · J · 1 item · 4 levels · levels: check this/.test(e1), (e1 || "") + " at " + at1);
  await A.click('#res [data-filter="space"]');
  await clearSearch(A);

  // Ana's phone, without touching anything: Space card, fill row.
  const r1 = await until(async () => { const r = await shelfRow(A, "S1"); return r && r.nums[1] === "4" && r; });
  ok("Ana's Space card: Shelf 1 now 48 sq ft, 4 used, 44 free, 8% (24 × 24 in on one level of four)", !!r1 && JSON.stringify(r1.nums) === JSON.stringify(["48", "4", "44", "8%"]), JSON.stringify(r1 || (await shelfRow(A, "S1"))));
  ok("…the Shelf space Total adds up its rows", await A.evaluate(() => {
    const n = t => +t.textContent.replace(/[^\d]/g, ""), rows = [...document.querySelectorAll("#space .spshelf tbody tr.sprow")], tot = [...document.querySelectorAll("#space .spshelf tfoot td")];
    return rows.length > 0 && tot.length >= 3 && [0, 1, 2].every(k => rows.reduce((t, r) => t + n(r.querySelectorAll("td.num")[k]), 0) === n(tot[k]));
  }));
  ok("…its fill row: 1 item, 8%", /Shelf 1[^]*1 item[^]*8%$/.test(await fillRow(A)), await fillRow(A));
  await A.click('#space [data-sprack="S1"]', { timeout: 3000 }).catch(() => {});
  ok("…tapping Shelf 1 on the Space card shows its levels, top first", JSON.stringify(await A.$$eval("#space .spshelf .splvl td:first-child", t => t.map(x => x.textContent))) === JSON.stringify(["Level 4", "Level 3", "Level 2", "Level 1"]) && (await A.$$eval("#space .spshelf .splvl", t => t[3]?.textContent || "")).includes("4"));
  ok("…its toggle is 44 px tall", tall44(await tapSizes(A, '#space .spshelf .sptog')), JSON.stringify(await tapSizes(A, '#space .spshelf .sptog')));
  await A.click('#space [data-sprack="S1"]', { timeout: 3000 }).catch(() => {});

  // Empty space on Ana's phone: Shelf 1's row and shading.
  await clearSearch(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  const er = await until(async () => { const t = await A.textContent('#res [data-sv="S1"]').catch(() => ""); return t && t; });
  ok("Ana's Empty space list has a row per shelf: Shelf 1's free feet, its letter and items", !!er && er.includes(`Shelf 1 · ${Math.round((freeIn + 219) / 12)} ft free`) && /Shelf · J · 1 item · 4 levels · levels: check this/.test(er), er + " at " + at1);
  ok("…rows for every shelf, after the floor storage rows", await A.evaluate(() => { const r = [...document.querySelectorAll("#rlist button")].map(b => b.dataset.sv || (b.dataset.fv ? "fv" : "gap")); return JSON.stringify(r.filter(x => x !== "fv" && x !== "gap")) === JSON.stringify(["S1", "S2", "S3", "TS", "S5"]) && r.lastIndexOf("fv") < r.indexOf("S1") && r.indexOf("gap") > r.indexOf("S5"); }));
  ok("…they are 44 px tall", tall44(await tapSizes(A, "#rlist [data-sv]")), JSON.stringify(await tapSizes(A, "#rlist [data-sv]")));
  // On the plan: free shelf space shaded on Shelf 1 (one run per level, level 1's shorter), inside the shelf.
  const shadeOf = (p, id) => p.evaluate(id => {
    const g = document.querySelector(`#planwrap [data-sv="${id}"]`), s = g.querySelector(".p-shelf").getBBox();
    const r = [...g.querySelectorAll(".p-shelfgap")].map(e => e.getBBox()).map(b => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
    return { s: { x: s.x, y: s.y, w: s.width, h: s.height }, r, inside: r.every(b => b.x >= s.x - 0.1 && b.y >= s.y - 0.1 && b.x + b.w <= s.x + s.width + 0.1 && b.y + b.h <= s.y + s.height + 0.1) };
  }, id);
  const near = (a, b) => Math.abs(a - b) < 0.3;
  {
    // Shelf 1 is reached from the front: inch 0 at its left on the plan, so level 1's free runs are where the box isn't.
    const { s: S1, r, inside } = await shadeOf(A, "S1"), full = r.filter(b => near(b.w, S1.w)), short = r.filter(b => !near(b.w, S1.w)).sort((a, b) => a.x - b.x);
    ok("…free shelf space is shaded on Shelf 1 on the plan: three whole levels, and level 1's free runs beside the box (from its left)", inside && full.length === 3 && short.length === runs1.length && runs1.every(([a, b], k) => near(short[k].x, S1.x + (a / 73) * S1.w) && near(short[k].w, ((b - a) / 73) * S1.w)), JSON.stringify({ S1, r, runs1 }));
  }
  {
    // Shelf 4 is reached from its right side: inch 0 at its bottom end, so level 1's free run starts at its top and stops 26 in short of the bottom.
    const { s: S4, r, inside } = await shadeOf(A, "TS"), short = r.filter(b => !near(b.h, S4.h));
    ok("…on Shelf 4 (reached from the back, standing the other way) level 1's free run runs from its top to just short of the box at its bottom end", inside && r.length === 4 && short.length === 1 && near(short[0].y, S4.y) && near(short[0].h, (409 / 435) * S4.h), JSON.stringify({ S4, r }));
  }
  ok("…no word on the plan is under that shading (standard 21)", !(await wordsUnderShading(A)).length, JSON.stringify(await wordsUnderShading(A)));
  await A.screenshot({ path: SHOTS + "shelf-space-phone.png" });
  await A.click('#res [data-sv="S1"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("…tapping Shelf 1's row opens its shelf view; the list closes", (await txt(A, "#avTitle")) === "Shelf 1 · J" && await A.isHidden("#res"), await txt(A, "#avTitle"));
  // From the shelf view, another shelf's row opens that one.
  await openList(A);
  await A.click('#res [data-sv="S3"]');
  ok("…and from a shelf view, Shelf 3's row opens Shelf 3", !!(await until(async () => (await txt(A, "#avTitle")) === "Shelf 3 · M" && await A.isVisible("#av"))), await txt(A, "#avTitle"));
  await toOverview(A);
  await openList(A);
  await A.click('#res [data-filter="space"]');
  await clearSearch(A);
  // The fill card's row opens the shelf view too.
  await A.click('#fill [data-face="S1f"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  ok("tapping Shelf 1's fill row opens its shelf view", (await txt(A, "#avTitle")) === "Shelf 1 · J", await txt(A, "#avTitle"));
  await toOverview(A);

  // A pallet (Find a spot by size: 40 × 48 × 48 in) is offered a rack, never a shelf.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm");
  await P.selectOption('#spotForm [name="type"]', "pallet");
  for (const [n, v] of [["l", "40"], ["w", "48"], ["h", "48"]]) await P.fill(`#spotForm [name="${n}"]`, v);
  await P.dispatchEvent('#spotForm [name="h"]', "input");
  const ps = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent));
  ok("Find a spot offers a pallet a rack (too tall and too deep for every shelf)", ps.length > 0 && /^Aisle /.test(ps[0]) && !ps.some(t => /Shelf/.test(t)) && !/Shelves first/.test(await txt(P, "#spotList")), JSON.stringify(ps));
  // Shelves first even where a rack wastes less height (BA:6c): Shelf 2's level saved 80 in clear, a 50 in tall box
  // wastes 30 in there and 10 in on a rack's Middle level, and is still offered Shelf 2 first.
  await put("meta/racks", { racks: { S2: { ...newShelf("K"), levels: [{ id: "l1", name: "Level 1", clear: 80 }], levelsGuess: false } } });
  await P.selectOption('#spotForm [name="type"]', "box");
  for (const [n, v] of [["l", "20"], ["w", "20"], ["h", "50"]]) await P.fill(`#spotForm [name="${n}"]`, v);
  const tall = await until(async () => { await P.dispatchEvent('#spotForm [name="h"]', "input"); const b = await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)); return b[0] === "Shelf 2 · level 1 · unit 1" && b; });
  ok("Find a spot offers a shelf first even when a rack level wastes less height (Shelf 2's 80 in level, a 50 in box)", !!tall && tall.slice(1).some(t => /^Aisle /.test(t)), JSON.stringify(tall || (await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)))));
  await put("meta/racks", { racks: {} });
  await P.click("#spotClose");
  // Standard 21 on the desktop too: no word on the plan under the shelf shading.
  await openList(P);
  await P.click('#res [data-filter="space"]');
  ok("desktop: free shelf space is shaded, and no word on the plan is under any shading (standard 21)", !!(await until(() => P.evaluate(() => document.querySelectorAll('#planwrap [data-sv="S1"] .p-shelfgap').length > 0))) && !(await wordsUnderShading(P)).length, JSON.stringify(await wordsUnderShading(P)));
  await P.click('#res [data-filter="space"]');
  await clearSearch(P);

  // The Excel file's Space sheet: the same Shelf space rows.
  const x = await exportXlsx(P);
  const sh = x.sheet("Space"), at = sh.findIndex(r => r[0] === "Shelf space");
  ok("the Excel Space sheet has the Shelf space table: Shelf 1 48, 4 used, 44 free, levels to check", at > sh.findIndex(r => r[0] === "Rack space") && JSON.stringify(sh[at + 1].slice(0, 5)) === JSON.stringify(["Shelf 1", "All levels (levels: check this)", 48, 4, 44]), JSON.stringify(sh.slice(at, at + 3)));
  await P.screenshot({ path: SHOTS + "shelf-space-desktop.png", fullPage: true });

  // Standard 27 (BA:6c review): Find a spot held open on a shelf spot while another phone turns that shelf around, then
  // deletes it. Every shelf empty first, so Shelf 1, level 1, unit 1 comes first.
  for (const id of ["s6c1", "s6c3"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  await put("items/s6c2", toDoc({ code: codeFor(9881), customer: "Test Builders", job: "Turned Spot Box", po: "", type: "box", l: 20, w: 20, h: 12, rack: null, flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", t: T0 }));
  await openList(P);
  await P.locator("#q").pressSequentially("Turned Spot Box");
  await P.click('#res [data-item="s6c2"]').catch(() => {});
  await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const firstSpot = () => P.evaluate(() => { const li = document.querySelector("#spotList .spots li"); return li ? li.textContent : ""; });
  ok("standard 27: Find a spot is open on Shelf 1, level 1, unit 1, reached from the front", /^Shelf 1 · level 1 · unit 1[^]*Reached from the front/.test(await firstSpot()), await firstSpot());
  await put("meta/racks", { racks: { S1: { ...newShelf("J"), reach: "b" } } });
  ok("…turned around on another phone: the open list follows it (reached from the back)", !!(await until(async () => /^Shelf 1 · level 1 · unit 1[^]*Reached from the back/.test(await firstSpot()))), await firstSpot());
  { const lay = await get("meta/layout"); await put("meta/layout", { ...lay, items: lay.items.filter(i => i.id !== "S1"), rev: lay.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now() }); }
  ok("…deleted on another phone: the open list stops offering it", !!(await until(async () => { const t = await firstSpot(); return t && !/^Shelf 1 /.test(t) && /^Shelf 2 · level 1 · unit 1/.test(t); })), await firstSpot());
  await P.click('#spotList [data-spot="0"][data-do="move"]');
  const put2 = await until(async () => { const d = await get("items/s6c2"); return d && d.rack && d; });
  ok("…Move here then puts it where the list says (Shelf 2), without an error", !!put2 && put2.rack === "S2" && put2.side === "f" && ![...sam.errors.slice(errSeen[0])].length, JSON.stringify(put2) + " " + sam.errors.slice(errSeen[0]).join(" | "));
  await toOverview(P);

  { const d = await get("items/s6c2"); await put("items/s6c2", toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("shelf space, fill, empty space and Find a spot (BA:6c)");
// ================= too deep for a rack or shelf =================
// An item's longer side goes into a rack side or shelf, or, when only its shorter one fits, it is turned (Alvaro
// 2026-12-16); either may hang over by 3 in (OVERHANG, Alvaro 2026-12-11). GK's built-in measured plan: every shelf 24 in
// deep (takes up to 27 in), every rack side given 50 in (up to 53 in). Deep Box (36 × 30 in) is offered racks only and
// refused by a scan of a shelf label; Edge Box (27 × 20 in, exactly the limit) and Turn Box (60 × 20 in, turned) are
// still offered a shelf first; Long Crate (60 × 56 in) is too deep for every rack and shelf; Over Box (36 × 30 in), on
// Shelf 2 already (written straight to the database), is listed under Needs attention. Then the aisle view's header
// buttons on a phone (they were 40.5 px).
{
  const P = sam.page, A = ana.page, txt = shelfTxt;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  await put("meta/racks", { racks: Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })), depth: 50 }])), updatedBy: "Test", updatedAt: Date.now() });
  const T = Date.now(), base = { customer: "Test Builders", po: "", type: "box", h: 12, flag: false, by: "Lee K.", note: "", addedAt: T, addedBy: "sam@example.com" };
  const D = {
    tdDeep: { job: "Deep Box", l: 36, w: 30, rack: null },
    tdEdge: { job: "Edge Box", l: 27, w: 20, rack: null },
    tdTurn: { job: "Turn Box", l: 60, w: 20, rack: null },
    tdLong: { job: "Long Crate", type: "crate", l: 60, w: 56, h: 30, rack: null },
    tdOver: { job: "Over Box", l: 36, w: 30, rack: "S2", side: "f", level: "l1", at: 0 },
    tdGrow: { job: "Grow Box", l: 30, w: 20, rack: "S3", side: "f", level: "l1", at: 0 },
  };
  let n = 9860;
  const code = {};
  for (const [id, k] of Object.entries(D)) { code[id] = codeFor(n++); await put("items/" + id, toDoc({ ...base, code: code[id], t: T + n, ...k })); }
  await toOverview(P); await toOverview(A);
  // Find a spot for one item, opened from search as a person would: its spots and its words.
  const spotsFor = async (id, job) => {
    await toOverview(P);
    await clearSearch(P);
    await openList(P);
    await P.locator("#q").pressSequentially(job);
    await P.click(`#res [data-item="${id}"]`).catch(() => {});
    await P.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
    const r = { spots: await P.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)), text: await txt(P, "#spotList") };
    await P.click("#spotClose").catch(() => {});
    await clearSearch(P);
    return r;
  };
  const deep = await spotsFor("tdDeep", "Deep Box");
  ok("too deep: Find a spot offers a 36 × 30 in box no shelf (24 in deep takes up to 27 in), only racks", deep.spots.length > 0 && deep.spots.every(t => /^Aisle /.test(t)) && !/Shelves first/.test(deep.text), JSON.stringify(deep.spots));
  const edge = await spotsFor("tdEdge", "Edge Box");
  ok("…a 27 in box (exactly 24 + 3 in) is still offered a shelf first", edge.spots[0] === "Shelf 1 · level 1 · unit 1", JSON.stringify(edge.spots));
  const turn = await spotsFor("tdTurn", "Turn Box");
  ok("…a 60 × 20 in box (too deep one way, not the other) is turned and still offered a shelf first", turn.spots[0] === "Shelf 1 · level 1 · unit 1", JSON.stringify(turn.spots));
  const long = await spotsFor("tdLong", "Long Crate");
  ok("…a 60 × 56 in crate is too deep for every rack side (50 in takes up to 53 in) and shelf, and Find a spot says so", /No rack or shelf level takes it: too tall, too heavy or too deep for every level\./.test(long.text) && !long.spots.some(t => /^(Aisle|Shelf) /.test(t)), long.text.slice(0, 300));
  ok("…an item already on a shelf it's too deep for is listed under Needs attention, saying why", !!(await until(async () => /Over Box/.test(await txt(P, "#attn")) && /Too deep for Shelf 2 \(30 in, limit 27 in\)/.test(await txt(P, "#attn")))), await txt(P, "#attn"));
  // Sam widens Grow Box (on Shelf 3) to 36 in in Edit details: saved, and he's told it no longer fits there.
  await openList(P);
  await P.locator("#q").pressSequentially("Grow Box");
  await P.click('#res [data-item="tdGrow"]').catch(() => {});
  await P.waitForSelector('#side [data-act="move"]', { timeout: 5000 }).catch(() => {});
  await editDetails(P, { timeout: 5000 }).catch(() => {});
  await P.fill('#detForm [name="w"]', "36", { timeout: 5000 }).catch(() => {}); await P.click('#detForm button[type="submit"]', { timeout: 5000 }).catch(() => {});
  ok("…a size typed in Edit details that makes an item too deep for its shelf is saved, and says to move it", !!(await until(async () => (await get("items/tdGrow"))?.w === 36)) && /Too deep for Shelf 3 \(30 in, limit 27 in\): move it\./.test(await txt(P, "#toast")), await txt(P, "#toast"));
  await P.click('#side [data-act="close"]').catch(() => {});
  await toOverview(P);
  await clearSearch(P);
  // Ana scans Deep Box, then Shelf 1's level 1 label: refused, saying why; no other spot on that shelf is offered.
  await openScan(A);
  await typeCode(A, code.tdDeep);
  await typeCode(A, "L-J1-01");
  const said = (await until(async () => { const t = await txt(A, "#sstate"); return /too deep/.test(t) && t; })) || (await txt(A, "#sstate"));
  ok("…scanning it, then a shelf label (L-J1-01), is refused: too deep for Shelf 1, and why", /Deep Box is too deep for Shelf 1/.test(said) && /Deep Box is 30 in on its shorter side, so it won't go in even turned; Shelf 1 is 24 in deep and takes up to 27 in\./.test(said) && !(await get("items/tdDeep")).rack, said);
  ok("…its card offers Find a spot, not another level of the same shelf", !(await A.locator('#sstate [data-sc="alt"]').count()) && (await A.locator('#sstate [data-sc="spot"]').count()) === 1, await txt(A, "#sstate"));
  await A.click('#sstate [data-sc="spot"]', { timeout: 3000 }).catch(() => {});
  await A.waitForSelector("#spot:not([hidden])", { timeout: 5000 }).catch(() => {});
  const fs = await A.$$eval("#spotList .spots li b", b => b.map(x => x.textContent)).catch(() => []);
  ok("…Find a spot opens for it, offering racks only, and says how deep it is (36 in front to back)", await A.isVisible("#spot") && fs.length > 0 && fs.every(t => /^Aisle /.test(t)) && /36 in front to back/.test(await txt(A, "#spotBody")), JSON.stringify(fs));
  await A.click("#spotClose").catch(() => {});
  await openScan(A);
  await A.click('#sstate [data-putdown="tdDeep"]').catch(() => {});
  await closeScan(A);
  // A phone's aisle view: its header buttons are 44 px tall, as the shelf and floor views' are.
  await toOverview(A);
  await A.evaluate(() => document.querySelector('#fill [data-face="R2w"]').click());
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await settle(A);
  const avb = await tapSizes(A, "#av .avtop .btn:not([hidden])");
  ok("phone: the aisle view's header buttons are 44 px tall", await A.evaluate(() => !document.querySelector("#av").classList.contains("shelfv")) && tall44(avb), JSON.stringify(avb));
  await toOverview(A);

  for (const id of Object.keys(D)) { const d = await get("items/" + id); if (d) await put("items/" + id, toDoc({ ...d, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: ((await get("meta/layout"))?.rev || 0) + 1, updatedAt: Date.now() });
  await put("meta/racks", racksBefore || { racks: {} });
}
await sectionClean("too deep for a rack or shelf");
