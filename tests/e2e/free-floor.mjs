// Part of the browser test (tests/e2e.mjs): free floor.
import { put, putMany, get } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import { SHOTS, ok, until, clearSearch, openList, wordsUnderShading, tapSizes } from "./tools.mjs";
import { SETUP, sam, ana, errSeen, sectionClean } from "./start.mjs";

// ================= free floor (BA:5b) =================
// GK's built-in measured plan. One 96 × 96 in pallet (64 sq ft) on Floor A and a 72 × 48 in crate (24 sq ft) on the floor –
// other. Sam (desktop) and Ana (phone) turn on Empty space: the floor is shaded, the total above the walls is the Space
// card's floor space less used, the Other line says what isn't on the map, and the list starts with the floor storage.
{
  const P = sam.page, A = ana.page;
  const layoutBefore = await get("meta/layout"), racksBefore = await get("meta/racks");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  // Every rack 50 in deep a side (as measured), or floor space, and so free floor, can't be worked out.
  await put("meta/racks", { racks: Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })), ...(racksBefore?.racks?.[r.id] || {}), depth: 50 }])), updatedBy: "Test", updatedAt: Date.now() });
  const T0 = Date.now() - 60000;
  const load = (id, n, job, o) => [`items/${id}`, toDoc({ code: codeFor(n), customer: "Test Builders", job, po: "", type: "pallet", h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", ...o })];
  await putMany([
    load("ff1", 9801, "FF Pallet", { l: 96, w: 96, t: T0 }),
    load("ff2", 9802, "FF Other", { type: "crate", l: 72, w: 48, t: T0 + 1000, floor: "OTHER", floorNote: "by Dock 2" }),
  ]);
  const toOverview = async p => {
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); }
  };
  const emptyOn = async p => {
    await toOverview(p);
    await clearSearch(p);
    await openList(p);
    await p.click('#res [data-filter="space"]');
    await p.waitForSelector("#planwrap .p-freetot", { timeout: 5000 }).catch(() => {});
  };
  // The Space card's floor space and used, and what the plan and the list say.
  const read = p => p.evaluate(() => {
    const n = t => +String(t).replace(/[^\d]/g, "");
    const fs = [...document.querySelectorAll("#space .spsplit tbody tr")].find(r => r.children[0].textContent === "Floor space"),
      used = (document.querySelector("#space").textContent.match(/Used: ([\d,]+) sq ft/) || [])[1];
    return {
      floor: fs ? n(fs.children[1].textContent) : null, used: used ? n(used) : null,
      total: document.querySelector("#planwrap .p-freetot")?.textContent || "",
      other: document.querySelector("#planwrap .p-freeother")?.textContent || "",
      count: document.querySelector("#rcount")?.textContent || "",
      bar: document.querySelector("#fbar .cnt")?.textContent || "",
      shaded: document.querySelectorAll("#planwrap .p-free").length,
      masked: document.querySelectorAll("#planwrap #freemask rect[fill='#000']").length,
      shapes: ["area", "shelf", "stage", "floor"],
    };
  });
  // Both phones have both loads before anything is read.
  {
    const t0 = Date.now(), has = p => p.evaluate(() => window.__app.lists("ff1").includes("FLOOR_LOADS") && window.__app.lists("ff2").includes("FLOOR_LOADS"));
    const both = await until(async () => (await has(P)) && (await has(A)), 60000);
    console.log(`    (BA:5b: both phones had the loads after ${Date.now() - t0} ms${both ? "" : ": not in 60 s, desktop " + (await has(P)) + ", phone " + (await has(A))})`);
  }
  await emptyOn(P);
  await emptyOn(A);
  const want = r => `${(r.floor - r.used).toLocaleString("en-US")} sq ft free floor`;
  for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
    const r = await until(async () => { const r = await read(p); return r.total && r.floor !== null && r.total === want(r) && r; }) || (await read(p));
    ok(`BA:5b (${what}): with Empty space on, the plan's total is the Space card's floor space less used`, r.total === want(r) && r.used === 64 + 24, JSON.stringify(r) + (r.used === 64 + 24 ? "" : " · why: " + JSON.stringify({ db: [await get("items/ff1"), await get("items/ff2")], lists: await p.evaluate(() => [window.__app.lists("ff1"), window.__app.lists("ff2")]), net: await p.textContent("#net").catch(() => ""), view: await p.evaluate(() => [...document.querySelectorAll(".view")].filter(v => !v.hidden).map(v => v.id)), errors: [...sam.errors.slice(errSeen[0]), ...ana.errors.slice(errSeen[1])].slice(0, 3) })));
    ok(`…(${what}) the floor is shaded: the floor inside the walls less areas, shelves and racks, and each stage zone and floor storage`, r.shaded === 1 + 2 + 1 && r.masked === normalize(DEFAULT_LAYOUT).items.filter(i => ["area", "shelf", "rack"].includes(i.kind)).length, JSON.stringify(r));
    ok(`…(${what}) a line says the load on the floor – other is taken off but not on the map`, r.other === "Less 24 sq ft for 1 load on the floor – other (not on the map)", r.other);
    ok(`…(${what}) the list starts with the total`, r.count.startsWith(r.total + " (less 24 sq ft"), r.count);
    ok(`…(${what}) the filter bar says it too, at full size`, r.bar.startsWith(r.total + " · ") && /empty spaces? shown$/.test(r.bar), r.bar);
  }
  // Floor A's shading is under its loads, and the list has a row for it: its free as the Space card's, 44 px, and
  // tapping it opens its floor view.
  ok("…Floor A's shading is drawn under its loads", await P.evaluate(() => { const g = document.querySelector('#planwrap [data-fv="A"]'), f = g.querySelector(".p-free"), l = g.querySelector("[data-load]"); return !!f && !!l && !!(f.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  {
    const sp = await P.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("Floor A")));
    const row = await P.textContent('#rlist [data-fv="A"]').catch(() => "");
    ok("…the list has a row for Floor A first, its free as on the Space card", !!sp && row.startsWith(`Floor A · ${sp[3]} sq ft free`) && /1 load/.test(row) && await P.locator("#rlist li").first().locator('[data-fv="A"]').count() === 1, JSON.stringify({ row, sp }));
    for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
      const small = (await tapSizes(p, "#rlist [data-fv]")).filter(b => b.h < 44);
      ok(`…(${what}) its row is at least 44 px tall`, small.length === 0, JSON.stringify(small));
    }
  }
  // Standard 21: no shading is drawn after a word on the plan where it overlaps it; and the total and the Other line
  // are what's on screen at their middle (the search list closed first: Empty space stays on).
  for (const [p, what] of [[P, "desktop"], [A, "phone"]]) {
    await clearSearch(p);
    await p.evaluate(() => document.querySelector("#q").blur());
    const bad = await wordsUnderShading(p);
    ok(`…(${what}) no word on the plan is under shading drawn after it`, bad.length === 0, JSON.stringify(bad));
    const seen = await p.evaluate(() => [".p-freetot", ".p-freeother"].map(sel => { const t = document.querySelector("#planwrap " + sel); if (!t) return false; t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === t; }));
    ok(`…(${what}) the total and the Other line are not hidden`, seen.every(Boolean), JSON.stringify(seen));
  }
  await P.screenshot({ path: SHOTS + "free-floor-desktop.png" });
  // A load put on Floor A from the desktop: the phone's total goes down by its 25 sq ft (60 × 60 in).
  {
    const before = (await read(A)).floor - (await read(A)).used;
    // Standard 23: the keyboard's place on the filter bar stays while its words change.
    await A.focus('#fbar [data-unfilter="all"]');
    await putMany([load("ff3", 9803, "FF Second", { l: 60, w: 60, t: T0 + 2000 })]);
    const after = await until(async () => { const r = await read(A); return r.total === `${(before - 25).toLocaleString("en-US")} sq ft free floor` && r.bar.startsWith(r.total) && r; });
    ok("…a load put on Floor A takes 25 sq ft off the other phone's total, on the plan and in the filter bar", !!after, JSON.stringify(await read(A)));
    ok("…and the keyboard's place on the filter bar's Clear filters stays (standard 23)", await A.evaluate(() => document.activeElement?.matches('#fbar [data-unfilter="all"]')), await A.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
  }
  // On the phone, from inside an aisle (the search box is there in every view): tapping Floor A's row in the list goes
  // back out and opens its floor view, and the list closes.
  await A.evaluate(() => document.querySelector('#planwrap .face[data-face="R1e"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  await openList(A);
  await A.click('#rlist [data-fv="A"]');
  await A.waitForSelector("#fv:not([hidden])", { timeout: 8000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…(phone) from inside an aisle, tapping Floor A's row in the list opens its floor view, and the list closes", await A.isVisible("#fv") && await A.isHidden("#av") && /Floor A/.test(await A.textContent("#fvTitle")) && await A.isHidden("#res"));
  await toOverview(A);
  if (await A.isVisible("#res")) await clearSearch(A);
  // The plan's top just under the sticky header, for the screenshot.
  await A.evaluate(() => { const h = document.querySelector(".top").offsetHeight, t = document.querySelector("#planwrap").getBoundingClientRect().top; window.scrollTo(0, scrollY + t - h - 8); });
  await A.screenshot({ path: SHOTS + "free-floor-phone.png" });
  await openList(A);
  await A.screenshot({ path: SHOTS + "free-floor-phone-list.png" });
  await clearSearch(A);
  // The overview's cards (Alvaro, 2026-12-10): on a desktop the Space card is in the wide left column, under Recently
  // moved and Needs attention, its tables side by side; on a phone it comes after Fill and before Trends.
  {
    const box = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top + scrollY), b: Math.round(b.bottom + scrollY) }; }, sel);
    const [plan, two, space, fill] = [await box(P, ".plancard"), await box(P, ".two"), await box(P, "#spaceCard"), await box(P, ".fillcard")];
    const lefts = await P.evaluate(() => new Set([...document.querySelectorAll("#space .sptbl")].map(t => Math.round(t.getBoundingClientRect().left))).size);
    ok("desktop: the Space card is in the left column, under Recently moved and Needs attention", space.l === plan.l && space.r === plan.r && space.t >= two.b && fill.l > plan.r, JSON.stringify({ plan, two, space, fill }));
    const split = await P.evaluate(() => [...document.querySelectorAll("#space .spgrp")].filter(g => new Set([...g.children].map(c => Math.round(c.getBoundingClientRect().left))).size > 1).map(g => g.textContent.slice(0, 30)));
    ok("…its tables side by side, each kept with the notes under it", lefts >= 2 && split.length === 0, JSON.stringify({ lefts, split }));
    const [pl, at, f, sp, tr, rc] = [await box(A, ".plancard"), await box(A, "#attnCard"), await box(A, ".fillcard"), await box(A, "#spaceCard"), await box(A, ".trends"), await box(A, ".two>.card:has(#recent)")];
    ok("phone: Needs attention is right under the floor plan (review 5), then Fill, Space, Trends and Recently moved", at.t >= pl.b && f.t >= at.b && sp.t >= f.b && tr.t >= sp.b && rc.t >= tr.b, JSON.stringify({ pl, at, f, sp, tr, rc }));
  }
  // Empty space off: no shading, no total.
  for (const p of [P, A]) {
    if (await p.isHidden("#res")) await openList(p);
    await p.click('#res [data-filter="space"]');
    await clearSearch(p);
  }
  ok("…turning Empty space off takes the shading and the total away", !!(await until(async () => (await read(P)).shaded === 0 && !(await read(P)).total && (await read(A)).shaded === 0)));
  // Tidy up: the loads leave (shipped), and the plan goes back to the one before.
  for (const id of ["ff1", "ff2", "ff3"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, floor: null, floorNote: null, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: (layoutBefore.rev || 0) + 4, updatedAt: Date.now() });
  if (racksBefore) await put("meta/racks", racksBefore);
  await until(async () => !(await A.evaluate(() => document.querySelector('#planwrap [data-load="ff1"]'))));
}
await sectionClean("free floor (BA:5b)");
