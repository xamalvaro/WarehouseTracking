// Part of the browser test (tests/e2e.mjs): on the floor – other, Find a spot and counting.
import { put, putMany, get, list } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import {
  SKETCH, SHOTS, exportXlsx, ok, until, typeCode, openScan, closeScan, search, clearSearch, tapSizes, tall44,
  refusesLabel, nsText,
} from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= on the floor – other; Find a spot; counting (BA:4c) =================
{
  const P = sam.page, A = ana.page;
  const sized = SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
  await put("meta/layout", { v: 3, items: [...sized, { id: "F2", kind: "floor", name: "By Dock 2", code: "B", x: 150, y: 380, w: 40, h: 20 }], rev: 55, updatedBy: "Test", updatedAt: Date.now() });
  // Floor A has 1,357 sq ft and Floor B about 79 (BA:4b's checks above). Loads (sq ft = l × w / 144):
  //   One 48 × 40 = 13.33, Two 60 × 48 = 20, Tall Crate 40 × 48 × 100 in tall (13.33; every level fits up to 90 in at most),
  //   Big One and Big Two 400 × 400 × 100 = 1,111.11 each.
  // After Tall Crate and Big One are on Floor A, it has 1,357 − 13 − 1,111 = 233 free: Big Two (1,111) fits nowhere.
  const base = { customer: "Test Builders", po: "", type: "pallet", h: 40, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" };
  await putMany([
    ["items/ot1", { ...base, code: codeFor(980), job: "Other Load One", l: 48, w: 40 }],
    ["items/ot2", { ...base, code: codeFor(981), job: "Other Load Two", l: 60, w: 48 }],
    ["items/tall", { ...base, code: codeFor(982), job: "Tall Crate", type: "crate", l: 40, w: 48, h: 100 }],
    ["items/big1", { ...base, code: codeFor(983), job: "Big One", type: "crate", l: 400, w: 400, h: 100 }],
    ["items/big2", { ...base, code: codeFor(984), job: "Big Two", type: "crate", l: 400, w: 400, h: 100 }],
  ]);
  await until(async () => /Big Two/.test(await nsText(A)) && /Big Two/.test(await nsText(P)));
  // Ana scans Other Load One, then the F-OTHER label: it asks where on the floor. Nothing is saved without a note.
  await openScan(A);
  await typeCode(A, "F-OTHER");
  ok("F-OTHER scanned with nothing in hand says what it's for", /On the floor – other: 0 loads\. To put something here, scan the item first, then this label\./.test(await A.textContent("#sstate")), await A.textContent("#sstate"));
  await typeCode(A, codeFor(980)); await typeCode(A, "F-OTHER");
  await A.waitForSelector('#sstate [name="floorNote"]');
  ok("scanning an item, then F-OTHER, asks where on the floor", /On the floor – other/.test(await A.textContent("#sstate")) && /Where on the floor\?/.test(await A.textContent("#sstate")));
  await A.click('#sstate form.flnote button[type="submit"]');
  ok("…with no note it says to type one, and nothing is saved", /Type where it is on the floor/.test(await A.textContent("#sstate")) && (await get("items/ot1")).status === "needsSpot");
  // Review 2026-12-09: a scanner gun types into whatever box has the cursor and presses Enter. The next item's label
  // scanned into the note box must not become the note.
  ok("…a label scanned into the note box isn't taken as the note (standard 22)", (await refusesLabel(A, "#sstate", codeFor(981))) && (await get("items/ot1")).status === "needsSpot", await A.textContent("#sstate"));
  await A.locator('#sstate [name="floorNote"]').pressSequentially("by Dock 2");
  await A.click('#sstate form.flnote button[type="submit"]');
  const o1 = await until(async () => { const d = await get("items/ot1"); return d?.floor === "OTHER" && d; });
  ok("…typed, the load is stored on the floor – other with its note", !!o1 && o1.status === "stored" && o1.rack === null && o1.floorNote === "by Dock 2" && o1.hist?.at(-1)?.to === "On the floor – other: by Dock 2", JSON.stringify(o1));
  ok("…the scan card says so, with Stacked and Undo", /Put Test Builders · Other Load One on the floor – other \(by Dock 2\)/.test(await A.textContent("#sstate")) && (await A.isVisible('#sstate [data-sc="stack"]')) && (await A.isVisible('#sstate [data-sc="undo"]')));
  const found = await until(async () => { const t = await search(P, "dock 2"); return /Other Load One/.test(t) && t; });
  ok("…and the other phone finds it by searching its note", !!found && /On the floor – other: by Dock 2/.test(found) && !/On the floor · On the floor/.test(found), await P.textContent("#res"));
  await clearSearch(P);
  // The second, typed "other": the last note used is one tap.
  await typeCode(A, codeFor(981)); await typeCode(A, "other");
  await A.waitForSelector('#sstate [data-notepick="by Dock 2"]');
  const nb = await tapSizes(A, '#sstate [data-notepick="by Dock 2"]');
  ok("…typing \"other\" asks too, with the last note used as a button (44 px tall on a phone)", tall44(nb), JSON.stringify(nb));
  await A.click('#sstate [data-notepick="by Dock 2"]');
  ok("…tapping it puts the load there with that note", !!(await until(async () => { const d = await get("items/ot2"); return d?.floor === "OTHER" && d.floorNote === "by Dock 2"; })));
  // Space card: a row for On the floor – other, used only (13 + 20 = 33); stacked takes none.
  const otherRow = p => p.evaluate(() => [...document.querySelectorAll("#space .spfloor tbody tr")].map(r => [...r.children].map(x => x.textContent)).find(r => r[0].startsWith("On the floor – other")));
  ok("the Space card has a row for On the floor – other: its loads' used, no size", !!(await until(async () => JSON.stringify(await otherRow(P)) === JSON.stringify(["On the floor – other · 2 loads", "–", "33", "–", "–"]))), JSON.stringify(await otherRow(P)));
  ok("…counted in floor space used", /Used: 33 sq ft/.test(await P.textContent("#space")), (await P.textContent("#space")).match(/Used: [^)]*\)/)?.[0]);
  await A.check('#sstate [data-sc="stack"]');
  ok("…a stacked one takes none", !!(await until(async () => (await otherRow(P))?.[2] === "13")), JSON.stringify(await otherRow(P)));
  await closeScan(A);
  // Change note from the pop-up (Sam), seen by search on Ana's phone.
  await search(P, "Other Load One");
  await P.click('#rlist [data-item="ot1"]');
  await P.waitForSelector("#floorDlg:not([hidden])");
  ok("a load's pop-up says where on the floor and offers Change note", /now On the floor – other: by Dock 2/.test(await P.textContent("#floorBody")) && (await P.isVisible('#floorBody [data-fl="renote"]')));
  await P.click('#floorBody [data-fl="renote"]');
  const box = P.locator('#floorBody [name="floorNote"]');
  ok("…Change note opens the note box with the note in it", (await box.inputValue()) === "by Dock 2");
  // Review 2026-12-09: a half-typed (or emptied) note survives the pop-up being redrawn by a live update.
  await box.fill("");
  await P.click("#floorTitle"); // the cursor leaves the box, so a live update redraws the pop-up
  await put("items/ot2", { ...(await get("items/ot2")), flag: true, note: "Live update" });
  await until(async () => /Live update/.test(await A.textContent("#attn")));
  await P.waitForTimeout(300);
  ok("…an emptied note box stays empty when the pop-up is redrawn", (await box.inputValue()) === "", await box.inputValue());
  await box.pressSequentially("behind Ra");
  await P.click("#floorTitle");
  await put("items/ot2", { ...(await get("items/ot2")), flag: false, note: "" });
  await until(async () => !/Live update/.test(await A.textContent("#attn")));
  await P.waitForTimeout(300);
  ok("…and a half-typed note survives it", (await box.inputValue()) === "behind Ra", await box.inputValue());
  await box.press("End"); // a person taps the end of the box to go on typing; a focus from a test lands at the start
  await box.pressSequentially("ck 5");
  await P.click('#floorBody form.flnote button[type="submit"]');
  ok("…saving it changes the note, written in its history", !!(await until(async () => { const d = await get("items/ot1"); return d?.floorNote === "behind Rack 5" && d.hist.at(-1).to === "On the floor – other: behind Rack 5" && d.by === "Sam R."; })) && /Note changed to "behind Rack 5"/.test(await P.textContent("#floorBody")), JSON.stringify((await get("items/ot1"))?.hist?.at(-1)));
  ok("…and the other phone finds it by the new note", !!(await until(async () => /On the floor – other: behind Rack 5/.test(await search(A, "behind rack")))), await A.textContent("#res"));
  await clearSearch(A);
  await P.click('#floorBody [data-fl="undo"]');
  ok("…Undo puts the old note back", !!(await until(async () => (await get("items/ot1"))?.floorNote === "by Dock 2")));
  // (Undo closes the pop-up.) Change it again for the checks below.
  await search(P, "Other Load One");
  await P.click('#rlist [data-item="ot1"]');
  await P.click('#floorBody [data-fl="renote"]');
  await P.locator('#floorBody [name="floorNote"]').fill("");
  await P.locator('#floorBody [name="floorNote"]').pressSequentially("behind Rack 5");
  await P.click('#floorBody form.flnote button[type="submit"]');
  await until(async () => (await get("items/ot1"))?.floorNote === "behind Rack 5");
  await P.click("#floorClose");
  await clearSearch(P);
  // Find a spot: Tall Crate is too tall for every level, so floor storage with room is offered, most free first.
  await P.click('#nsList [data-ns="tall"]');
  await P.click('#nsList [data-nsdo="spot"]');
  await P.waitForSelector("#spot:not([hidden])");
  const sp = await P.textContent("#spotList");
  const order = await P.evaluate(() => [...document.querySelectorAll("#spotList [data-spotfloor]")].map(b => b.dataset.spotfloor));
  ok("Find a spot: no rack level takes it, so it offers floor storage with room, most free first, then On the floor – other", /No rack or shelf level takes it/.test(sp) && /Floor storage with room for it, most free first/.test(sp) && JSON.stringify(order) === JSON.stringify(["A", "B", "OTHER"]), JSON.stringify(order) + " " + sp.slice(0, 300));
  await P.click('#spotList [data-spotfloor="A"]');
  ok("…Put it here puts it on Floor A, and its pop-up says so", !!(await until(async () => (await get("items/tall"))?.floor === "A")) && /Put Test Builders · Tall Crate on Floor A/.test(await P.textContent("#floorBody")));
  await P.click("#floorClose");
  // Big One (1,111 sq ft) only fits Floor A; then Big Two fits nowhere: every floor storage looks full, it warns first.
  await P.click('#nsList [data-ns="big1"]'); await P.click('#nsList [data-nsdo="spot"]');
  const order1 = await P.evaluate(() => [...document.querySelectorAll("#spotList [data-spotfloor]")].map(b => b.dataset.spotfloor));
  ok("…floor storage without room for it isn't offered while another has room", JSON.stringify(order1) === JSON.stringify(["A", "OTHER"]), JSON.stringify(order1));
  await P.click('#spotList [data-spotfloor="A"]');
  await until(async () => (await get("items/big1"))?.floor === "A");
  await P.click("#floorClose");
  await P.click('#nsList [data-ns="big2"]'); await P.click('#nsList [data-nsdo="spot"]');
  const sp2 = await P.textContent("#spotList");
  ok("…with no room anywhere it says so and lists every floor storage as looking full", /No floor storage has room for it/.test(sp2) && /Floor A[^]*looks full: 233 sq ft free/.test(sp2) && /Floor B · By Dock 2[^]*looks full/.test(sp2), sp2.slice(0, 400));
  await P.waitForTimeout(300); // the dialog fades in
  await P.screenshot({ path: SHOTS + "find-spot-floor-desktop.png" });
  await P.click('#spotList [data-spotfloor="A"]');
  ok("…Put it here warns first, and nothing is saved", /Floor A looks full: 233 sq ft free, this needs 1,111\./.test(await P.textContent("#spotList")) && (await get("items/big2")).status === "needsSpot");
  await P.click("#spotList [data-spotnowarn]");
  // On the floor – other from Find a spot asks for the note.
  await P.click('#spotList [data-spotfloor="OTHER"]');
  await P.waitForSelector('#floorBody [name="floorNote"]');
  await P.locator('#floorBody [name="floorNote"]').pressSequentially("by Dock 4");
  await P.press('#floorBody [name="floorNote"]', "Enter");
  ok("…and On the floor – other from Find a spot asks where, then puts it there", !!(await until(async () => { const d = await get("items/big2"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })));
  await P.click("#floorClose");
  // Put on the floor › Other, from the Needs a spot card: no needs-a-spot loads left, so from a load's pop-up instead.
  await search(P, "Big One");
  await P.click('#rlist [data-item="big1"]');
  await P.click('#floorBody [data-fl="choose"]');
  ok("Put on the floor lists On the floor – other last", /On the floor – other/.test(await P.textContent("#floorBody")) && (await P.isVisible('#floorBody [data-fl="other"]')));
  await P.click("#floorClose");
  await clearSearch(P);
  // Counting Floor A (Tall Crate, Big One): Ana scans them, and Other Load One, which the map says is elsewhere.
  await A.click("#countOv");
  await A.selectOption("#ctForm [name=f]", "F-A");
  ok("Count: floor storage can be chosen, with no Levels box", await A.isHidden("#ctForm [name=lv]"));
  await A.click('#ctForm button[type="submit"]');
  const ct = await A.textContent("#countBody");
  ok("…the count lists the loads on Floor A", /Tall Crate/.test(ct) && /Big One/.test(ct) && !/Other Load/.test(ct) && /0 of 2 checked/.test(ct), ct.slice(0, 300));
  await A.click('#countBody [data-ct="scan"]');
  await A.waitForSelector("#scan:not([hidden])");
  await typeCode(A, codeFor(982));
  ok("…scanning one counts it", /Counted Test Builders · Tall Crate/.test(await A.textContent("#sstate")));
  await typeCode(A, codeFor(980));
  ok("…scanning a load from elsewhere says it's out of place", /out of place/.test(await A.textContent("#sstate")));
  await A.click('#sstate [data-sc="tasklist"]');
  await A.click('#countBody [data-ct="fix"][data-id="ot1"]');
  ok("…Move it here on the map puts it on Floor A, and it's counted as here", !!(await until(async () => { const d = await get("items/ot1"); return d?.floor === "A" && d.floorNote === null; })) && !!(await until(async () => /2 of 3 checked/.test(await A.textContent("#countBody")))), await A.textContent("#countBody"));
  await A.click(`#countBody [data-ct="here"][data-id="big1"]`);
  await A.click('#countBody [data-ct="finish"]');
  await A.click('#countBody [data-ct="save"]');
  ok("…saved, it's the last count of Floor A for everyone", !!(await until(async () => { const c = (await get("meta/counts"))?.faces?.["F-A"]; return c && c.found === 3 && c.total === 3; })), JSON.stringify((await get("meta/counts"))?.faces));
  ok("…and listed under Last counts", /Floor A\s*just now · 3 of 3 found|Floor A[^]{0,40}3 of 3 found/.test(await A.textContent("#countBody")), await A.textContent("#countBody"));
  // UX 7: Last counts oldest first (Floor A, just counted, last), each row's Count starts it; All here marks a bay.
  {
    const rows = await A.$$eval("#countBody .cthist li", ls => ls.map(l => [l.querySelector("[data-ctstart]")?.dataset.ctstart, /Not counted yet/.test(l.textContent)]));
    const by = {};
    for (const d of await list("items")) if (d.rack && !d.shippedAt) by[d.rack + d.side] = (by[d.rack + d.side] || 0) + 1;
    const face = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
    await A.click(`#countBody [data-ctstart="${face}"]`).catch(() => {});
    const started = await A.isVisible('#countBody [data-ct="finish"]');
    await A.click('#countBody [data-ct="allhere"]').catch(() => {});
    const bay = await A.evaluate(() => {
      const out = [];
      for (const li of document.querySelectorAll("#countBody .ctlist li")) li.classList.contains("cthead") ? out.push([]) : out.length && out[out.length - 1].push(li.classList.contains("here"));
      return { first: out[0] || [], rest: out.slice(1).flat(), spent: !!document.querySelector('#countBody .cthead [data-ct="allhere"]:disabled'), bar: document.querySelector("#countBody .ctbar span")?.textContent || "" };
    });
    ok("Count (UX 7): Last counts lists the oldest first, Floor A just counted last, and Count on a row starts that place's count; All here marks every item in that bay here and no other",
      rows.length > 2 && rows.at(-1)[0] === "F-A" && rows[0][1] && started && bay.first.length > 0 && bay.first.every(Boolean) && !bay.rest.some(Boolean) && bay.spent && bay.bar.includes(`${bay.first.length} here`), JSON.stringify({ rows: rows.slice(-2), face, started, bay }));
    await A.click('#countBody [data-ct="cancel"]').catch(() => {});
  }
  // Counting On the floor – other: listed by note; Tall Crate found there is moved with a note.
  // The save above comes back from the database and redraws the count screen once, resetting Where if it lands between
  // the choice and Count (seen in BA:5a's runs): choose, and check it's still chosen a moment later.
  await until(async () => { await A.selectOption("#ctForm [name=f]", "F-OTHER"); await A.waitForTimeout(400); return (await A.inputValue("#ctForm [name=f]")) === "F-OTHER"; });
  await A.click('#ctForm button[type="submit"]');
  await until(async () => /by Dock 2/.test(await A.textContent("#countBody")));
  const co = await A.textContent("#countBody");
  ok("Count: On the floor – other lists its loads under their notes", /by Dock 2\s*Test Builders · Other Load Two/.test(co) && /by Dock 4\s*Test Builders · Big Two/.test(co), co.slice(0, 400));
  await A.click('#countBody [data-ct="scan"]');
  await typeCode(A, codeFor(982));
  await A.click('#sstate [data-sc="tasklist"]');
  await A.click('#countBody [data-ct="fix"][data-id="tall"]');
  await A.waitForSelector('#countBody [name="floorNote"]');
  ok("…Move it here on the map asks where on the floor, with the last notes", await A.isVisible('#countBody [data-notepick="by Dock 4"]'));
  const cfit = { fits: await A.evaluate(() => [...document.querySelectorAll("#countBody form.flnote input, #countBody form.flnote button")].every(e => e.getBoundingClientRect().right <= innerWidth + 0.5)), sizes: await tapSizes(A, "#countBody form.flnote input, #countBody form.flnote button") };
  ok("…on a phone the note box in the list fits, 44 px tall", cfit.sizes.length >= 3 && tall44(cfit.sizes) && cfit.fits, JSON.stringify(cfit));
  ok("…and a label scanned into it isn't taken as the note (standard 22)", await refusesLabel(A, "#countBody", codeFor(983)) && (await get("items/tall")).floor === "A", await A.textContent("#countBody"));
  await A.click('#countBody [data-notepick="by Dock 4"]');
  ok("…then moves it there, counted as here", !!(await until(async () => { const d = await get("items/tall"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })) && !!(await until(async () => /1 of 3 checked/.test(await A.textContent("#countBody")))), await A.textContent("#countBody"));
  await A.click('#countBody [data-ct="cancel"]');
  await A.click('#count [data-close="count"]');
  // Put on the floor › Other from a load's pop-up (Big One, on Floor A): the note, then it's there.
  await search(P, "Big One");
  await P.click('#rlist [data-item="big1"]');
  await P.click('#floorBody [data-fl="choose"]');
  await P.click('#floorBody [data-fl="other"]');
  await P.click('#floorBody [data-notepick="by Dock 4"]');
  ok("Put on the floor › On the floor – other from a pop-up asks where, then puts it there", !!(await until(async () => { const d = await get("items/big1"); return d?.floor === "OTHER" && d.floorNote === "by Dock 4"; })) && /Put Test Builders · Big One on the floor – other \(by Dock 4\)/.test(await P.textContent("#floorBody")));
  // Review 2026-12-09 (standard 7): Change note held open while another phone changes the note doesn't put the old one back.
  await P.click('#floorBody [data-fl="renote"]');
  await put("items/big1", { ...(await get("items/big1")), floorNote: "by Dock 7" });
  await until(async () => (await P.evaluate(() => window.__app?.peek?.("big1")?.floorNote)) === "by Dock 7");
  await P.click('#floorBody form.flnote button[type="submit"]');
  ok("…Save note on a note changed on another phone meanwhile says so and doesn't put the old one back", /changed on another phone to "by Dock 7"/.test(await P.textContent("#floorBody")) && (await get("items/big1")).floorNote === "by Dock 7" && (await P.inputValue('#floorBody [name="floorNote"]')) === "by Dock 7", await P.textContent("#floorBody"));
  await P.click("#floorClose");
  await clearSearch(P);
  // Pick list and export.
  await P.click("#pickOv");
  await P.fill("#pickIn", "Other Load Two"); await P.press("#pickIn", "Enter");
  ok("the pick list groups a load on the floor – other under it, with its note", !!(await until(async () => /On the floor – other\s*Test Builders · Other Load Two[^]*On the floor – other: by Dock 2, stacked/.test(await P.textContent("#pickBody")))), await P.textContent("#pickBody"));
  await P.click('#pick [data-pk="rm"][data-id="ot2"]');
  await P.click('#pick [data-close="pick"]');
  const x = await exportXlsx(P), xi = x.sheet("Items"), wh = xi[0].indexOf("Where");
  ok("Export to Excel: a load on the floor – other says where, with its note", (xi.find(r => r[4] === codeFor(984)) || [])[wh] === "On the floor – other: by Dock 4", JSON.stringify(xi.find(r => r[4] === codeFor(984))));
  ok("…and the Space sheet has its row, used as on the card", JSON.stringify(x.sheet("Space").find(r => r[0] === "On the floor – other")) === JSON.stringify(["On the floor – other", "", "", Number((await otherRow(P))[2].replace(/,/g, ""))]), JSON.stringify(x.sheet("Space").find(r => r[0] === "On the floor – other")));
  // A phone: the note box fits the screen, its box and buttons 44 px tall.
  await search(A, "Big Two");
  await A.click('#rlist [data-item="big2"]');
  await A.click('#floorBody [data-fl="renote"]');
  const fit = { fits: await A.evaluate(() => [...document.querySelectorAll("#floorBody form.flnote input, #floorBody form.flnote button")].every(e => e.getBoundingClientRect().right <= innerWidth + 0.5)), sizes: await tapSizes(A, "#floorBody form.flnote input, #floorBody form.flnote button") };
  ok("phone: the note box fits the screen; its box and buttons are 44 px tall", fit.sizes.length >= 3 && tall44(fit.sizes) && fit.fits, JSON.stringify(fit));
  await A.screenshot({ path: SHOTS + "floor-other-note-phone.png" });
  ok("…and a label scanned into it isn't taken as the note (standard 22)", await refusesLabel(A, "#floorBody", codeFor(980)) && (await get("items/big2")).floorNote === "by Dock 4", await A.textContent("#floorBody"));
  await A.click('#floorBody [data-notecancel]');
  await A.click("#floorClose");
  await clearSearch(A);
  // Tidy up: the loads leave (shipped), and the built-in plan comes back.
  for (const id of ["ot1", "ot2", "tall", "big1", "big2"]) { const d = await get("items/" + id); await put("items/" + id, { ...d, status: "shipped", shippedAt: Date.now(), dock: 1 }); }
  await put("meta/layout", { v: 3, items: SKETCH, rev: 56, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /select the warehouse walls/.test(await A.textContent("#space")));
}
await sectionClean("on the floor – other; Find a spot; counting (BA:4c)");
