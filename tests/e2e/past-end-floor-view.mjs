// Part of the browser test (tests/e2e.mjs): items past the end of a rack, and loads drawn on the map's floor.
import { put, putMany, get, list } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import { SHOTS, ok, until, search, clearSearch, tapSizes, itemInView, tall44 } from "./tools.mjs";
import { first, firstId, SETUP, sam, ana, sectionClean } from "./start.mjs";

// ================= items past the end of a shortened rack (P6) =================
// Two items near the end of Rack 3, one on each side. Sam shortens the rack under them: Save rack warns first and lists
// them; Shorten anyway saves. Each side then draws a past-the-end stretch, where the item is seen, tapped, opened and
// moved to a free place (Sam on the desktop, Ana on her phone), after which it no longer needs attention.
{
  const P = sam.page, A = ana.page, R = "R3", LEN0 = SETUP.racks.R3.len, LEN = LEN0 - 150;
  const racksBefore = await get("meta/racks");
  const p6 = (id, side, job) => [`items/${id}`, { code: codeFor(id === "p6w" ? 9601 : 9602), customer: "Test Builders", job, po: "None", type: "pallet", l: 40, w: 48, h: 40, rack: R, side, level: "top", at: LEN0 - 60, flag: false, by: "Lee K.", t: Date.now(), note: "", status: "stored" }];
  await putMany([p6("p6w", "w", "Past End West"), p6("p6e", "e", "Past End East")]);
  const atOf = async id => (await get("items/" + id))?.at;
  // Short waits that fail a check rather than stop the run (the code before P6 has no warning to wait for).
  const txt = (p, sel) => p.textContent(sel, { timeout: 1500 }).catch(() => "");
  const tap = (p, sel) => p.click(sel, { timeout: 4000 }).catch(e => console.log("   (click " + sel + ": " + e.message.split("\n")[0] + ")"));
  await until(async () => /Past End West/.test(await search(P, "Past End West")));
  await clearSearch(P);
  // Sam walks into Aisle D (Rack 3, west side) and shortens the rack in Edit rack.
  await P.evaluate(() => document.querySelector('#fill [data-face="R3w"]').click());
  await P.waitForSelector("#av:not([hidden])"); await P.waitForFunction(() => !document.querySelector("#skip").offsetParent);
  await P.click("#editRack");
  await P.fill('#side .rackform [name="len"]', String(LEN));
  await P.click('#side .rackform button[type="submit"]');
  const warn = await until(async () => { const t = await txt(P, "#side .rackmsg"); return /2 items would run past the new end/.test(t) && t; }, 3000);
  ok("P6: shortening a rack under items warns first and names them", !!warn && /Past End West/.test(warn) && /Past End East/.test(warn), String(warn || await txt(P, "#side .rackmsg")));
  ok("…and saves nothing yet", (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  ok("…its Shorten anyway and Keep the old length buttons are 44 px tall", tall44(await tapSizes(P, '#side .rackmsg button')), JSON.stringify(await tapSizes(P, '#side .rackmsg button')));
  // Standard 7/23: another admin's rack save while the warning is open leaves it, and the typed length, alone.
  { const rk = await get("meta/racks"); await put("meta/racks", { ...rk, racks: { ...(rk?.racks || {}), R2: { ...(rk?.racks?.R2 || { len: SETUP.racks.R2.len, levels: SETUP.racks.R2.levels }), depth: 44 } } }); }
  await until(async () => P.evaluate(() => window.__app && true), 1500); await P.waitForTimeout(1200);
  ok("…another admin's rack save meanwhile leaves the warning and the typed length", /would run past the new end/.test(await txt(P, "#side .rackmsg").catch(() => "")) && (await P.inputValue('#side .rackform [name="len"]', { timeout: 1500 }).catch(() => "")) === String(LEN));
  // A length typed after the warning is checked again: Shorten anyway only ever confirms the length it warned about.
  await P.fill('#side .rackform [name="len"]', String(LEN - 50));
  await tap(P, '#side .rackmsg [data-rk="shorten"]');
  await P.waitForTimeout(800);
  ok("…a length typed after the warning isn't saved by Shorten anyway: it warns again for that length", (await get("meta/racks"))?.racks?.R3?.len !== LEN - 50 && /would run past the new end/.test(await txt(P, "#side .rackmsg")));
  await tap(P, '#side .rackmsg [data-rk="keeplen"]');
  ok("Keep the old length puts the saved length back and clears the warning", (await P.inputValue('#side .rackform [name="len"]', { timeout: 1500 }).catch(() => "")) === String(LEN0) && !(await txt(P, "#side .rackmsg")) && (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  await P.fill('#side .rackform [name="len"]', String(LEN));
  await P.click('#side .rackform button[type="submit"]');
  await P.waitForTimeout(500);
  ok("…Save rack warns again after Keep the old length (nothing approved earlier carries over)", /2 items would run past the new end/.test(await txt(P, "#side .rackmsg")) && (await get("meta/racks"))?.racks?.R3?.len !== LEN);
  await tap(P, '#side .rackmsg [data-rk="shorten"]');
  ok("Shorten anyway saves the shorter length", !!(await until(async () => (await get("meta/racks"))?.racks?.R3?.len === LEN)));
  // The past-the-end stretch, with the item on it, inside the picture (it used to be drawn off the picture's edge).
  const onStretch = (p, id) => p.evaluate(id => {
    const svg = document.querySelector("#scroller svg"), st = svg && svg.querySelector(".e-past"), it = svg && svg.querySelector(`.it[data-id="${id}"]`);
    if (!st || !it) return { stretch: !!st, item: !!it };
    const W = +svg.getAttribute("width"), b = it.getBBox(), r = st.querySelector("rect").getBBox(), words = svg.querySelector(".e-pastw");
    const sb = st.querySelector("rect").getBoundingClientRect(), wb = words ? words.getBoundingClientRect() : null;
    return { stretch: true, item: true, inPicture: b.x >= 0 && b.x + b.width <= W, onIt: b.x >= r.x - 0.5 && b.x + b.width <= r.x + r.width + 0.5,
      words: words ? words.textContent : "", wordsIn: !!wb && wb.left >= sb.left - 0.5 && wb.right <= sb.right + 0.5 && wb.top >= sb.top - 0.5 && wb.bottom <= sb.bottom + 0.5 };
  }, id);
  const st1 = await until(async () => { const s = await onStretch(P, "p6w"); return s.inPicture && s; });
  ok("desktop: a past-the-end stretch is drawn and the item past the end is on it, inside the picture", !!st1 && st1.onIt && /Past the end/.test(st1.words), JSON.stringify(st1 || await onStretch(P, "p6w")));
  ok("…its words stay inside the stretch (standard 21)", !!st1 && st1.wordsIn);
  ok("…the strip above the rack shows it inside the strip", await P.evaluate(() => [...document.querySelectorAll("#miniSvg rect")].every(r => +r.getAttribute("x") >= 0 && +r.getAttribute("x") + +r.getAttribute("width") <= 1000.5)));
  // On the overview, its attention mark is drawn at the rack's end, not off it.
  await P.click("#back"); await P.waitForSelector("#av[hidden]", { state: "attached" }); await P.waitForTimeout(300);
  const dot = await P.evaluate(() => {
    const c = [...document.querySelectorAll("#planwrap .p-attn")].find(e => /Past End West/.test(e.textContent)), rk = document.querySelector('#planwrap [data-face="R3w"]');
    if (!c || !rk) return null;
    const a = c.getBoundingClientRect(), b = rk.getBoundingClientRect();
    return { cy: a.top + a.height / 2, top: b.top, bottom: b.bottom };
  });
  ok("overview: the attention mark of an item past the end is drawn at the rack's end, not off it", !!dot && dot.cy <= dot.bottom + 0.5 && dot.cy >= dot.top, JSON.stringify(dot));
  // Found from search: the view opens on it, on the stretch, in view.
  await P.fill("#q", "Past End West"); await P.waitForTimeout(250);
  await tap(P, '#rlist [data-item="p6w"]');
  await P.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await P.waitForTimeout(800);
  ok("found from search, the view opens on it, on the stretch", await itemInView(P, "p6w"));
  // Tapped, opened, moved to a free place on the rack.
  const moveToFree = async (p, id, side) => {
    if (await p.isVisible('#side [data-act="close"]')) await tap(p, '#side [data-act="close"]'); // so the tap is what opens it
    await tap(p, `#scroller .it[data-id="${id}"]`);
    const opened = /Runs past the end of the rack/.test(await txt(p, "#side"));
    await tap(p, '#side [data-act="move"]');
    // Pointing at the stretch: nothing goes there (it says to point at the rack, and nothing moves).
    const sb = await p.evaluate(() => { const r = document.querySelector("#scroller .e-past rect"); if (!r) return null; r.scrollIntoView({ block: "center", inline: "center" }); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height * 0.3 }; });
    if (sb) { await p.waitForTimeout(300); await p.mouse.click(sb.x, sb.y); await p.waitForTimeout(500); }
    const refused = !!sb && /Point at a level on the rack/.test(await txt(p, "#msg")) && (await get("items/" + id))?.at === LEN0 - 60;
    // A free run of 44 in on this side's top level, inside the new length (from the database).
    const on = (await list("items")).filter(i => i.rack === R && i.side === side && i.level === "top" && i.status === "stored" && i.id !== id).map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
    let at = null;
    for (let x = 2; x + 44 <= LEN; x += 2) if (on.every(([a, b]) => x + 44 <= a || x >= b)) { at = x + 2; break; }
    const pt = await p.evaluate(([at, side, len]) => {
      const sc = document.querySelector("#scroller"), svg = sc.querySelector("svg"), lim = svg && svg.querySelector(".e-limit");
      if (!lim) return null;
      const x1 = +lim.getAttribute("x1"), s = (+lim.getAttribute("x2") - x1) / len, beams = [...svg.querySelectorAll(".e-beam")].map(b => +b.getAttribute("y")).sort((a, b) => a - b);
      const d = side === "w" ? at : len - at - 40, x = x1 + (d + 20) * s, y = beams[0] - 12; // the top level sits on the highest beam
      sc.scrollLeft = x - sc.clientWidth / 2;
      sc.scrollIntoView({ block: "center" });
      return { x, y };
    }, [at, side, LEN]);
    if (!pt) return { opened, d: null, at };
    await p.waitForTimeout(300);
    const scr = await p.evaluate(({ x, y }) => { const m = document.querySelector("#scroller svg").getScreenCTM(); return { x: m.a * x + m.e, y: m.d * y + m.f }; }, pt);
    await p.mouse.click(scr.x, scr.y);
    const d = await until(async () => { const v = await get("items/" + id); return v && v.at + 40 <= LEN && v.at !== LEN0 - 60 && v; });
    await p.waitForTimeout(400);
    const seen = await itemInView(p, id);
    return { opened, d, at, refused, seen, msg: d ? "" : await txt(p, "#msg") };
  };
  const mw = await moveToFree(P, "p6w", "w");
  ok("desktop: the item on the stretch is tapped and opened (Runs past the end of the rack)", mw.opened);
  ok("…pointing at the stretch to move it there says to point at the rack, and moves nothing", mw.refused);
  ok("…and moved to a free place on the rack", !!mw.d, JSON.stringify({ at: mw.at, now: await atOf("p6w"), msg: mw.msg }));
  ok("…after which it no longer needs attention, and the stretch is gone from that side", !!(await until(async () => !/Runs past the end/.test(await txt(P, "#side")) && !(await P.locator("#scroller .e-past").count()))));
  if (await P.isVisible("#av")) { await P.click("#back"); await P.waitForSelector("#av[hidden]", { state: "attached" }); }
  // Ana, on her phone, finds the east-side one from search and moves it.
  await A.fill("#q", "Past End East"); await A.waitForTimeout(250);
  await tap(A, '#rlist [data-item="p6e"]');
  await A.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {}); await A.waitForTimeout(800);
  const st2 = await until(async () => { const s = await onStretch(A, "p6e"); return s.inPicture && s; });
  ok("phone: the other side's item past the end is on its stretch, inside the picture", !!st2 && st2.onIt && st2.wordsIn, JSON.stringify(st2 || await onStretch(A, "p6e")));
  await A.screenshot({ path: SHOTS + "past-end-phone.png" });
  const me = await moveToFree(A, "p6e", "e");
  ok("phone: pointing at the stretch moves nothing", me.refused);
  ok("…once moved, the east side's picture doesn't jump as its stretch goes: the item is still in view", me.seen);
  ok("phone: tapped, opened and moved to a free place", me.opened && !!me.d, JSON.stringify({ opened: me.opened, at: me.at, now: await atOf("p6e"), msg: me.msg }));
  ok("…seen on the desktop: nothing on Rack 3 needs attention for running past the end", !!(await until(async () => P.evaluate(() => ![...document.querySelectorAll("#planwrap .p-attn")].some(e => /Past End/.test(e.textContent))))));
  if (await A.isVisible("#av")) { await A.click("#back"); await A.waitForSelector("#ov:not([hidden])"); }
  await clearSearch(A); await clearSearch(P);
  if (racksBefore) await put("meta/racks", racksBefore);
}

await sectionClean("items past the end of a shortened rack (P6)");
// ================= floor view: loads on the floor drawn on the map (BA:5) =================
// GK's built-in measured plan (195 ft across). Three loads on Floor A, put there oldest first: a 96 × 96 in pallet, a
// 48 × 40 in crate stacked on it, and a 60 × 48 in pallet flagged as needing attention. Both phones see them drawn in
// Floor A; Sam (desktop) and Ana (phone) zoom into its floor view, tap a load for its pop-up, and see changes from the
// other phone arrive while it's open.
{
  const P = sam.page, A = ana.page;
  const layoutBefore = await get("meta/layout");
  await put("meta/layout", { v: 3, items: normalize(DEFAULT_LAYOUT).items, rev: (layoutBefore?.rev || 0) + 1, updatedBy: "Test", updatedAt: Date.now() });
  const T0 = Date.now() - 60000;
  // Written as the app itself writes them (toDoc): a record in any other shape is tidied by the next phone that saves
  // a change, which would show up as an extra waiting change later (the offline checks).
  const load = (id, n, job, o) => [`items/${id}`, toDoc({ code: codeFor(n), customer: "Test Builders", job, po: "", type: "pallet", h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", addedAt: T0, addedBy: "sam@example.com", ...o })];
  await putMany([
    load("fv1", 9701, "FV Base", { l: 96, w: 96, t: T0 }),
    load("fv2", 9702, "FV Stacked", { type: "crate", l: 48, w: 40, t: T0 + 1000, stacked: true }),
    load("fv3", 9703, "FV Flagged", { l: 60, w: 48, t: T0 + 2000, flag: true, note: "Wrapping torn" }),
  ]);
  const drawn = (p, id) => p.evaluate(id => { const r = document.querySelector(`#planwrap [data-fv="A"] [data-load="${id}"] rect`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }, id);
  ok("BA:5: a load on the floor is drawn inside its floor storage on the plan", !!(await until(() => drawn(P, "fv1"))) && !!(await until(() => drawn(A, "fv1"))), "desktop " + JSON.stringify(await drawn(P, "fv1")) + ", phone " + JSON.stringify(await drawn(A, "fv1")));
  {
    const [r1, r2, r3, fa, walls] = await P.evaluate(() => [...["fv1", "fv2", "fv3"].map(id => { const r = document.querySelector(`#planwrap [data-load="${id}"] rect`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }),
      ["x", "y", "width", "height"].map(a => +document.querySelector('#planwrap [data-fv="A"] .p-store').getAttribute(a)), +document.querySelector("#planwrap .p-floor").getAttribute("width")]);
    // The walls are 195 ft across: a 96 in load is 8 ft, so 8 × walls / 195 units wide.
    const want = (8 * walls) / 195;
    ok("…to scale: a 96 in load is 8 ft against the plan's 195 ft", !!r1 && Math.abs(r1[2] - want) < 0.05 && Math.abs(r1[3] - want) < 0.05, JSON.stringify({ r1, want }));
    const inside = r => r && r[0] >= fa[0] - 0.01 && r[1] >= fa[1] - 0.01 && r[0] + r[2] <= fa[0] + fa[2] + 0.01 && r[1] + r[3] <= fa[1] + fa[3] + 0.01;
    ok("…every load is inside Floor A", inside(r1) && inside(r2) && inside(r3), JSON.stringify({ r1, r2, r3, fa }));
    ok("…in rows, oldest first: the third load comes after the first along the row", !!r3 && r3[0] > r1[0] + r1[2] - 0.01, JSON.stringify({ r1, r3 }));
    const order = await P.evaluate(() => [...document.querySelectorAll('#planwrap [data-fv="A"] [data-load]')].map(g => g.dataset.load));
    ok("…a stacked load is drawn on top of the one put down before it, offset", !!r2 && r2[0] > r1[0] && r2[1] > r1[1] && r2[0] < r1[0] + r1[2] && order.indexOf("fv2") > order.indexOf("fv1") && await P.locator('#planwrap [data-load="fv2"].stk').count() === 1, JSON.stringify({ r1, r2, order }));
    ok("…a load that needs attention has the attention mark", await P.locator('#planwrap [data-mark="fv3"] .p-attn').count() === 1 && await P.locator('#planwrap [data-mark="fv1"] .p-attn').count() === 0);
  }
  // The fill card: a row for Floor A after the aisles, its % as the Space card's used of sq ft.
  {
    const row = await until(async () => { const t = await P.textContent('#fill [data-fv="A"]').catch(() => ""); return /3 loads/.test(t) && t; });
    const sp = await P.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("Floor A")));
    const sq = sp ? +sp[1].replace(/,/g, "") : NaN, used = sp ? +sp[2].replace(/,/g, "") : NaN;
    ok("the fill card's Floor A row: loads, used of sq ft, and its % (as the Space card)", !!row && row.includes(`${used.toLocaleString("en-US")} of ${sq.toLocaleString("en-US")} sq ft`) && row.trim().endsWith(`${Math.round((used / sq) * 100)}%`) && await P.locator("#fill .row").last().getAttribute("data-fv") === "A", JSON.stringify({ row, sp }));
    ok("…the card is called Fill by aisle, shelf and floor storage", /Fill by aisle, shelf and floor storage/.test(await P.textContent("#ovside")));
  }
  // Sam taps Floor A on the plan: it zooms in to its floor view.
  const openFv = async p => {
    // From wherever the last section left this phone (Ana was still in an aisle): back to the overview first.
    if (await p.isHidden("#ov")) { await p.click((await p.isVisible("#fvBack")) ? "#fvBack" : "#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); }
    // The search list left open by the last section covers the plan on a phone: closed first, as a person would.
    if (await p.isVisible("#res")) await clearSearch(p);
    // Floor A is at the top of the plan: scrolled to the middle of the screen, clear of the sticky header.
    await p.evaluate(() => document.querySelector('#planwrap [data-fv="A"]').scrollIntoView({ block: "center" }));
    const g = await p.evaluate(() => { const r = document.querySelector('#planwrap [data-fv="A"] .p-store').getBoundingClientRect(), x = r.left + 6, y = r.bottom - 6, e = document.elementFromPoint(x, y); return [x, y, e && !e.closest('[data-fv="A"]') ? e.outerHTML.slice(0, 100) : ""]; });
    if (g[2]) console.log("   (Floor A is covered where it's tapped: " + g[2] + ")");
    await p.mouse.click(g[0], g[1]);
    await p.waitForSelector("#fv:not([hidden])", { timeout: 5000 }).catch(() => {});
    await p.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  };
  await openFv(P);
  ok("tapping Floor A on the plan opens its floor view", await P.isVisible("#fv") && await P.isHidden("#ov") && /Floor A/.test(await P.textContent("#fvTitle")), await P.textContent("#fvTitle").catch(() => ""));
  ok("…its header says the loads and sq ft used", /^3 loads · \d+ of [\d,]+ sq ft used$/.test(await P.textContent("#fvSub")), await P.textContent("#fvSub"));
  ok("…drawn to scale, every load drawn large, in the list too", /Drawn to scale/.test(await P.textContent("#fvNote")) && await P.locator("#fvPlan .fload[data-fload]").count() === 3 && await P.locator("#fvList [data-fload]").count() === 3);
  // Standard 21: words on a load stay inside it, on desktop and phone.
  // …and none is hidden by another load or its words: what's on screen at the middle of each is that load's own mark.
  // (Scrolled into view first: what's on screen at a point can only be read on screen.)
  const wordsInside = p => p.evaluate(() => (document.querySelector("#fvPlan").scrollIntoView({ block: "center" }), [...document.querySelectorAll("#fvPlan .fmark")].flatMap(g => { const body = document.querySelector(`#fvPlan .fload[data-fload="${g.dataset.mark}"] .p-fload`); if (!body) return [{ t: g.textContent, ok: false, seen: false }]; const b = body.getBoundingClientRect(); return [...g.querySelectorAll("text")].map(t => { const r = t.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { t: t.textContent, ok: r.width > 0 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5, seen: !!top && top.closest(".fmark") === g }; }); })));
  {
    const w = await wordsInside(P);
    ok("…the stacked load has its Stacked tag, and its customer's short form and label on its plate (visual 8), each inside its load and none hidden (desktop)", w.some(x => x.t === "Stacked") && w.some(x => x.t === "TB · " + codeFor(9701).slice(2)) && w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  // A real tap on the load's middle, where its own job plate sits on top (the plate opens the same load).
  await P.locator('#fvPlan .fload[data-fload="fv3"]').click({ force: true });
  await P.waitForSelector("#floorDlg:not([hidden])", { timeout: 3000 }).catch(() => {});
  ok("tapping a load in the floor view opens its pop-up", await P.isVisible("#floorDlg") && /FV Flagged/.test(await P.textContent("#floorBody")) && /Wrapping torn/.test(await P.textContent("#floorBody")));
  await P.click("#floorClose");
  await P.click('#countFv');
  ok("Count this floor storage opens the count on Floor A", await P.isVisible("#count") && (await P.inputValue("#ctForm [name=f]").catch(() => "")) === "F-A");
  await P.click('#count [data-close="count"]');
  await P.click("#spotFv");
  ok("Find a spot opens from the floor view", await P.isVisible("#spot"));
  await P.click("#spotClose");
  await P.click("#fvBack");
  await P.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("‹ Overview zooms back out, to Floor A on the plan", await P.isVisible("#ov") && await P.isHidden("#fv") && await P.evaluate(() => document.activeElement?.dataset?.fv === "A"));
  // The fill card row opens it too.
  await P.evaluate(() => document.querySelector('#fill [data-fv="A"]').click());
  await P.waitForSelector("#fv:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("tapping Floor A's row on the fill card opens its floor view", await P.isVisible("#fv") && /Floor A/.test(await P.textContent("#fvTitle")));
  // A search result on a rack, from the floor view, walks into its aisle.
  await search(P, first.job.replace("Job ", ""));
  await P.click(`#res [data-item="${firstId}"]`).catch(() => {});
  await P.waitForSelector("#av:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…a search result on a rack opens its aisle from the floor view", await P.isVisible("#av") && await P.isHidden("#fv") && await itemInView(P, firstId));
  await clearSearch(P);
  await P.click("#back");
  await P.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await P.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});

  // Ana, on her phone: the same floor view, the list's tap targets 44 px, and a load put there by Sam arriving.
  await openFv(A);
  ok("Ana's phone: tapping Floor A opens its floor view", await A.isVisible("#fv") && await A.locator("#fvPlan .fload[data-fload]").count() === 3);
  ok("…its list of loads and its buttons are 44 px tall", tall44(await tapSizes(A, "#fvList button")) && tall44(await tapSizes(A, "#fv .avtop .btn")), JSON.stringify([...(await tapSizes(A, "#fvList button")), ...(await tapSizes(A, "#fv .avtop .btn"))]));
  ok("…the drawing fits the phone's screen", await A.evaluate(() => { const b = document.querySelector("#fvPlan svg").getBoundingClientRect(); return b.width > 100 && b.left >= -1 && b.right <= innerWidth + 1; }));
  {
    const w = await wordsInside(A);
    ok("…words on its loads stay inside them, none hidden (phone)", w.length > 0 && w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  await A.screenshot({ path: SHOTS + "floor-view-phone.png" });
  await A.click('#fvList [data-fload="fv1"]');
  await A.waitForSelector("#floorDlg:not([hidden])", { timeout: 3000 }).catch(() => {});
  ok("…tapping a load in the list opens its pop-up", await A.isVisible("#floorDlg") && /FV Base/.test(await A.textContent("#floorBody")));
  await A.click("#floorClose");
  await put(...load("fv4", 9704, "WWMM Late Arrival", { l: 40, w: 40, t: Date.now() }));
  ok("…a load Sam's side puts on Floor A appears in Ana's open floor view", !!(await until(async () => (await A.locator('#fvPlan .fload[data-fload="fv4"]').count()) === 1 && /WWMM Late Arrival/.test(await A.textContent("#fvList")))) && /^4 loads/.test(await A.textContent("#fvSub")));
  {
    // Standard 21: a small load with a long job of wide letters keeps its words inside it, or shows none.
    const w = await wordsInside(A);
    ok("…a small load with a long, wide job keeps its words inside it", w.every(x => x.ok && x.seen), JSON.stringify(w));
  }
  ok("…and on Sam's plan", !!(await until(() => drawn(P, "fv4"))));
  // Unticking Stacked on Sam's phone draws it in its own place on Ana's.
  await put("items/fv2", toDoc({ ...(await get("items/fv2")), stacked: false }));
  ok("…a load no longer stacked moves off the one under it", !!(await until(async () => A.evaluate(() => { const r = n => document.querySelector(`#fvPlan [data-fload="${n}"] .p-fload`)?.getBoundingClientRect(); const a = r("fv1"), b = r("fv2"); return a && b && (b.left >= a.right - 0.5 || b.top >= a.bottom - 0.5) && !document.querySelector('#fvPlan [data-fload="fv2"].stk'); }))));
  // Deleted from the floor plan while open (an admin's save elsewhere): it says so.
  const fvPlan = normalize(DEFAULT_LAYOUT).items;
  await put("meta/layout", { v: 3, items: fvPlan.filter(i => !(i.kind === "floor" && i.code === "A")), rev: (layoutBefore?.rev || 0) + 2, updatedBy: "Test", updatedAt: Date.now() });
  ok("…if Floor A is taken off the floor plan meanwhile, the floor view says so", !!(await until(async () => /Not on the floor plan any more/.test(await A.textContent("#fvSub")))));
  await put("meta/layout", { v: 3, items: fvPlan, rev: (layoutBefore?.rev || 0) + 3, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /Floor A/.test(await A.textContent("#fvTitle")) && /4 loads/.test(await A.textContent("#fvSub")));
  await A.click("#fvBack");
  await A.waitForSelector("#ov:not([hidden])", { timeout: 5000 }).catch(() => {});
  await A.waitForFunction(() => !document.querySelector("#skip").offsetParent, null, { timeout: 5000 }).catch(() => {});
  ok("…‹ Overview on the phone goes back to the plan", await A.isVisible("#ov") && await A.isHidden("#fv"));
  await P.screenshot({ path: SHOTS + "floor-plan-loads-desktop.png" });
  // Tidy up: the loads leave (shipped), and the plan goes back to the one before.
  for (const id of ["fv1", "fv2", "fv3", "fv4"]) { const d = await get("items/" + id); await put("items/" + id, toDoc({ ...d, floor: null, shippedAt: Date.now(), dock: 1 })); }
  if (layoutBefore) await put("meta/layout", { ...layoutBefore, rev: (layoutBefore.rev || 0) + 4, updatedAt: Date.now() });
  await until(async () => !(await drawn(A, "fv1")));
}

await sectionClean("floor view (BA:5)");
