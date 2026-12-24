// Part of the browser test (tests/e2e.mjs): the measured floor plan.
import { put, get } from "../seed.mjs";
import { SKETCH, SHOTS, ok, until, tapSizes, tall44 } from "./tools.mjs";
import { SETUP, sam, ana, sectionClean } from "./start.mjs";

// ================= measured floor plan (BA:5a) =================
{
  const P = sam.page, A = ana.page;
  const saved = () => get("meta/layout");
  const edAct = a => P.click(`#edbar [data-ed-act="${a}"]`);
  const texts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
  const wallBox = p => p.evaluate(() => { const r = document.querySelector("#planwrap .p-floor"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); });
  const box = (p, id) => p.evaluate(id => { const r = document.querySelector(`#planwrap [data-ed="${id}"]`); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }, id);
  const selectWalls = async () => {
    // The walls are picked by their edge: the back wall between Rack 1 and Rack 2 (x 170, y 52 on the plan).
    const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 170 + m.e, m.d * 52 + m.f]; });
    await P.mouse.click(at[0], at[1]);
    await P.waitForSelector('[name="edMeasured"]');
  };
  const drag = async (sel, dx, dy) => {
    const b = await until(() => P.locator(sel).first().boundingBox());
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await P.mouse.move(x, y); await P.mouse.down();
    for (let k = 1; k <= 6; k++) await P.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6);
    await P.mouse.up();
  };
  // GK's sketch plan with the building's real size, 195 × 175 ft: walls drawn 950 × 576 units, not the building's shape.
  // JK is drawn 179 × 263 units: 179 × 263 × 34,125 / (950 × 576) = 2,936 sq ft, about.
  const start = await saved();
  await put("meta/layout", { v: 3, items: SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i)), rev: start.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
  const jkAbout = `about ${Math.round((179 * 263 * 34125) / (950 * 576)).toLocaleString("en-US")} sq ft`;
  ok("a sketch floor plan shows square feet as about", !!(await until(async () => (await texts(A)).includes(jkAbout) && (await texts(P)).includes(jkAbout))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
  ok("…and the Space card says it's a sketch", /Sketch floor plan: these square feet are about right/.test(await A.textContent("#space")));

  // Use GK's measured sizes (the live site's plan was saved as a sketch before BA:5a): one tap on the walls' panel
  // makes it the built-in measured plan. JK becomes 45.5 × 110 ft = 5,005 sq ft, no longer "about"; Save keeps it.
  {
    await P.click("#editPlan");
    await selectWalls();
    ok("phone-sized targets: Use GK's measured sizes is 44 px tall", tall44(await tapSizes(P, '#edpanel [data-ed-act="builtin"]')), JSON.stringify(await tapSizes(P, '#edpanel [data-ed-act="builtin"]')));
    await P.click('#edpanel [data-ed-act="builtin"]');
    ok("Use GK's measured sizes makes the plan measured: JK reads 5,005 sq ft, not about", !!(await until(async () => (await texts(P)).includes("5,005 sq ft"))) && (await P.isChecked('[name="edMeasured"][value="1"]')), JSON.stringify((await texts(P)).filter(t => /sq ft/.test(t))));
    ok("…and the walls take the building's shape (852.56 units tall)", Math.abs((await wallBox(P))[3] - 852.56) < 0.05, JSON.stringify(await wallBox(P)));
    const r0 = (await saved()).rev;
    await edAct("save");
    const kept = await until(async () => { const l = await saved(); return l.rev > r0 && l; });
    const jk = kept && kept.items.find(i => i.id === "t1");
    ok("…Save keeps GK's sizes: JK 45.5 × 110 ft, measured walls, Dock 4 loading gone", !!jk && jk.lengthFt === 45.5 && jk.widthFt === 110 && !jk.ftGuess && kept.items[0].measured === true && !kept.items.some(i => i.id === "LZ4"), JSON.stringify(jk));
    ok("…and the other phone shows JK at 5,005 sq ft", !!(await until(async () => (await texts(A)).includes("5,005 sq ft"))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
    // Back to the sketch plan for the checks below.
    const now = await saved();
    await put("meta/layout", { v: 3, items: SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 195, widthFt: 175 } : i)), rev: now.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => (await texts(A)).includes(jkAbout) && (await texts(P)).includes(jkAbout));
  }

  // Measured on: the walls take the building's shape, 950 × 175 / 195 = 852.56 units tall, and everything inside
  // stretches with them; Undo takes it back.
  await P.click("#editPlan");
  await selectWalls();
  const r1Before = await box(P, "R1");
  await P.check('[name="edMeasured"][value="1"]');
  const tall = await until(async () => { const b = await wallBox(P); return b && Math.abs(b[3] - 852.56) < 0.05 && b; });
  const r1After = await box(P, "R1");
  ok("turning Measured on stretches the walls to the building's real shape", !!tall && /stretched to the building's real shape/.test(await P.textContent("#edbar")), JSON.stringify(await wallBox(P)));
  ok("…and everything inside stretches with them: Rack 1 starts the same share of the way down", !!r1After && Math.abs((r1After[1] - 52) / 852.56 - (r1Before[1] - 52) / 576) < 0.002, JSON.stringify([r1Before, r1After]));
  await edAct("undo");
  ok("…and Undo takes it back", (await wallBox(P))[3] === 576 && (await P.isChecked('[name="edMeasured"][value="0"]')));
  await P.check('[name="edMeasured"][value="1"]');
  await until(async () => Math.abs((await wallBox(P))[3] - 852.56) < 0.05);
  ok("phone-sized targets: the Measured and Sketch choices are 44 px tall", tall44(await tapSizes(P, "#edpanel .edmeasured .chk")));
  // The walls' size typed in a measured plan: emptied on the way (the review found the bar crashed), then 200 ft deep:
  // the plan stretches again (950 × 200 / 195 = 974.36 units); Undo takes it back.
  await P.fill("#edWidFt", "");
  ok("emptying the walls' width while measured leaves the editor working", /Warehouse walls/.test(await P.textContent("#edSel")) && await P.isVisible("#edWidFt"));
  await P.locator("#edWidFt").pressSequentially("200");
  ok("typing the walls' size in a measured plan stretches it again", !!(await until(async () => Math.abs((await wallBox(P))[3] - 974.36) < 0.05)), JSON.stringify(await wallBox(P)));
  await P.click("#planwrap svg", { position: { x: 5, y: 5 } }); // let go of the walls, so Ctrl+Z is the plan's
  await edAct("undo");
  ok("…and Undo takes it back", !!(await until(async () => Math.abs((await wallBox(P))[3] - 852.56) < 0.05)), JSON.stringify(await wallBox(P)));

  // JK: sizes are typed, not dragged. Its size was worked out from the drawing, marked "check this".
  await P.click('#planwrap [data-ed="t1"]');
  ok("a shape's size starts as worked out from the drawing, marked check this", /check this/.test(await P.textContent("#edpanel")) && (await P.inputValue("#edLen")) !== "");
  ok("its corners can't be dragged in a measured plan: no corner handles, and the panel says to type its size", (await P.locator("#planwrap [data-corner]").count()) === 0 && /Type its length and width/.test(await P.textContent("#edSel")));
  await P.fill("#edLen", "");
  await P.locator("#edLen").pressSequentially("45.5");
  // Standard 7: Lee saves the floor plan from his phone while Sam's panel is open, half typed.
  const mid = await saved();
  await put("meta/layout", { ...mid, items: mid.items.map(i => (i.id === "S3" ? { ...i, x: 300 } : i)), rev: mid.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now() });
  await until(async () => /Lee K\. saved the floor plan/.test(await P.textContent("#edbar")));
  ok("another admin's save while the panel is open doesn't wipe what's typed in it", (await P.inputValue("#edLen")) === "45.5" && /JK/.test(await P.textContent("#edpanel h3")));
  await P.fill("#edWid", "");
  await P.locator("#edWid").pressSequentially("110");
  ok("typing JK's size 45.5 × 110 shows 5,005 sq ft in the panel, and it's no longer marked check this", /45\.5 × 110 ft · 5,005 sq ft/.test(await P.textContent("#edpanel")) && !/check this/.test(await P.textContent("#edpanel")));
  const fpu = 195 / 950, jk = await box(P, "t1");
  ok("…and it's drawn at that size", Math.abs(jk[2] * fpu - 45.5) < 0.05 && Math.abs(jk[3] * fpu - 110) < 0.05, JSON.stringify(jk));
  await drag('#planwrap [data-ed="t1"]', -30, 0);
  const jk2 = await box(P, "t1");
  ok("…and it can still be moved: the place changes, the size doesn't", jk2[0] < jk[0] - 5 && jk2[2] === jk[2] && jk2[3] === jk[3], JSON.stringify([jk, jk2]));

  ok("phone-sized targets: the size boxes are 44 px tall", tall44(await tapSizes(P, "#edLen, #edWid")));
  // "The size is right" takes the check this mark off without typing.
  await P.click('#planwrap [data-ed="F1"]');
  ok("phone-sized targets: The size is right is 44 px tall", tall44(await tapSizes(P, '#edpanel [data-ed-act="sizeok"]')));
  await P.click('#edpanel [data-ed-act="sizeok"]');
  ok("The size is right takes the check this mark off", !(await P.isVisible('#edpanel [data-ed-act="sizeok"]')) && /size checked/.test(await P.textContent("#edbar")));
  // Turning swaps length and width. (A stage zone: a shelf's size comes from its Edit shelf form since BA:6a.)
  await P.click('#planwrap [data-ed="SZ1"]');
  const s3 = [await P.inputValue("#edLen"), await P.inputValue("#edWid")];
  await P.click('#edpanel [data-ed-act="turn"]');
  ok("turning a shape swaps its length and width", JSON.stringify([await P.inputValue("#edLen"), await P.inputValue("#edWid")]) === JSON.stringify([s3[1], s3[0]]), JSON.stringify(s3));
  await edAct("undo");
  // Add asks for the size first; Back goes back to the Add menu.
  await edAct("add");
  await P.click('#edbar [data-ed-add="shelf"]');
  ok("phone-sized targets: Add's size boxes and buttons are 44 px tall", tall44(await tapSizes(P, '#edNewLen, #edNewWid, #edbar [data-ed-act="addsized"], #edbar [data-ed-act="addback"]')));
  await edAct("addback");
  ok("Back goes back to the Add menu", await P.isVisible('#edbar [data-ed-add="tenant"]') && !(await P.isVisible("#edNewLen")));
  await edAct("add");
  // Add asks for the size first; a size typed wrong is refused.
  await edAct("add");
  await P.click('#edbar [data-ed-add="tenant"]');
  ok("Add asks for the size first in a measured plan", await P.isVisible("#edNewLen") && await P.isVisible("#edNewWid") && (await P.evaluate(() => document.activeElement.id)) === "edNewLen");
  await P.fill("#edNewLen", "20"); await P.fill("#edNewWid", "0");
  await edAct("addsized");
  ok("…a size of 0 is refused, saying what's wanted", /between 0\.1 and 5,000/.test(await P.textContent("#edbar")) && await P.isVisible("#edNewWid"));
  await P.fill("#edNewWid", "10");
  await P.press("#edNewWid", "Enter");
  const added = await until(async () => /New tenant area/.test(await P.textContent("#edpanel h3")) && (await P.evaluate(() => [...document.querySelectorAll("#planwrap [data-ed]")].map(e => e.dataset.ed).find(id => /^A\d+$/.test(id)))));
  // Its drawn size: the selection outline (a tap target is at least 44 px, so bigger than a small shape).
  const nb = added && (await P.evaluate(() => { const r = document.querySelector("#planwrap .ed-sel"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); }));
  ok("…then it's added at that size: 20 × 10 ft", !!nb && Math.abs(nb[2] * fpu - 20) < 0.05 && Math.abs(nb[3] * fpu - 10) < 0.05 && /20 × 10 ft · 200 sq ft/.test(await P.textContent("#edpanel")), JSON.stringify(nb));
  // Drawn over JK: both are outlined and the panel says so; each keeps its whole size.
  const jkNow = await box(P, "t1"), k = await P.evaluate(() => document.querySelector("#planwrap svg").getScreenCTM().a);
  await drag(`#planwrap [data-ed="${added}"]`, (jkNow[0] + 30 - (nb[0] + nb[2] / 2)) * k, (jkNow[1] + 60 - (nb[1] + nb[3] / 2)) * k);
  ok("two shapes drawn over each other are both outlined, and the panel says to drag them apart", !!(await until(async () => (await P.locator(`#planwrap .ed-over[data-over="t1"]`).count()) === 1 && (await P.locator(`#planwrap .ed-over[data-over="${added}"]`).count()) === 1)) && /Overlaps JK[^]*drag them apart/.test(await P.textContent("#edOver")), await P.textContent("#edOver"));

  // A shape with no size: Save lists it, and still saves. (A stage zone: a shelf's size comes from its setup, BA:6a.)
  await P.click('#planwrap [data-ed="SZ1"]');
  await P.fill("#edLen", "");
  ok("emptying a size says it isn't counted", /No size yet/.test(await P.textContent("#edpanel .edsqft")));
  await edAct("save");
  await P.waitForSelector('#edbar [data-ed-act="mine"]');
  await edAct("mine");
  const sv = await until(async () => { const d = await saved(); return d && d.rev === mid.rev + 2 && d; });
  ok("Save lists what has no size yet, and still saves", !!sv && /Still to measure: Stage zone 1 has no size yet;[^]*Rack 1 has no depth/.test(await P.textContent("#toast")), await P.textContent("#toast"));
  const W = sv && sv.items[0], JK = sv && sv.items.find(i => i.id === "t1");
  ok("…the measured plan is saved with JK's typed size", !!W && W.measured === true && JK.lengthFt === 45.5 && JK.widthFt === 110 && !JK.ftGuess && sv.v === 3, JSON.stringify([W, JK]));

  // The other phone: JK reads 5,005 sq ft on the plan and the Space card; the overlapping area keeps its whole size.
  ok("the other phone's plan shows JK's 5,005 sq ft", !!(await until(async () => (await texts(A)).includes("5,005 sq ft"))), JSON.stringify((await texts(A)).filter(t => /sq ft/.test(t))));
  const sp = await A.textContent("#space");
  ok("…and its Space card: JK 5,005 and the new area's whole 200, though they overlap", /JK5,005/.test(sp.replace(/\s+/g, "")) && /Newtenantarea200/.test(sp.replace(/\s+/g, "")), sp.slice(sp.indexOf("Tenant space")));
  ok("…and it says what isn't measured yet, with floor space left blank", /Not measured yet: Stage zone 1/.test(sp) && /Floor spaceNeeds every size/.test(sp.replace(/\s+/g, " ").replace(/Floor space\s+Needs/, "Floor spaceNeeds")), sp.slice(0, 600));
  ok("…and which sizes are still to check (not Floor A: its size was confirmed)", /not checked yet: [^.]*Stage zone 2/.test(sp) && !/not checked yet: [^.]*Floor A/.test(sp), sp.slice(0, 500));

  // Standard 21: words stay inside floor storage after the stretch, on a desktop and a phone.
  const floorFit = p => p.evaluate(() => [...document.querySelectorAll("#planwrap [data-floor]")].map(g => {
    const r = g.querySelector("rect").getBoundingClientRect(), t = [...g.querySelectorAll("text")];
    return { id: g.dataset.floor, words: t.map(e => e.textContent), out: t.filter(e => { const q = e.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5; }).map(e => e.textContent) };
  }));
  for (const [who, page] of [["desktop", P], ["phone", A]]) {
    const f = await until(async () => { const x = await floorFit(page); return x.length && x; });
    ok(`${who}: floor storage keeps its words inside it once the plan is measured`, !!f && f.every(x => !x.out.length && x.words.includes("Floor A")), JSON.stringify(f));
  }
  await P.locator("#planwrap").screenshot({ path: SHOTS + "measured-plan-desktop.png" });
  await A.locator("#planwrap").screenshot({ path: SHOTS + "measured-plan-phone.png" });
  await A.locator("#spaceCard").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "measured-space-phone.png" });
  await A.evaluate(() => scrollTo(0, 0));
  // A rack's depth saved in the rack form: a measured plan draws it at its depth × sides (Rack 2: 2 × 50 in = 8.33 ft).
  const racksBefore = await get("meta/racks");
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="R2"]');
  // The inches typed read back in feet under the box as they're typed (1400 in is 116 ft 8 in), so inches aren't taken for feet.
  await P.locator('#edpanel [name="len"]').fill("");
  await P.locator('#edpanel [name="len"]').pressSequentially("1400");
  const feetWords = n => P.evaluate(n => document.querySelector(`#edpanel .rackform [name="${n}"]`)?.parentElement.querySelector(".infeet")?.textContent ?? "", n);
  ok("a rack's length in inches reads back in feet as it's typed", (await feetWords("len")) === "= 116 ft 8 in", await feetWords("len"));
  // A rack longer than the old 4,000 in cap saves (up to 10,000 in, 2026-12-14); put back to its length after.
  await P.locator('#edpanel [name="len"]').fill("6000");
  await P.fill('#edpanel [name="depth"]', "50");
  ok("…and its depth", (await feetWords("depth")) === "= 4 ft 2 in", await feetWords("depth"));
  await P.click('#edpanel .rackform button[type="submit"]');
  ok("a rack 6,000 in long saves (no 4,000 in cap)", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.len === 6000)), await P.textContent("#edpanel .rackmsg").catch(() => "no form"));
  await P.locator('#edpanel [name="len"]').fill(String(SETUP.racks.R2.len));
  await P.click('#edpanel .rackform button[type="submit"]');
  await until(async () => (await get("meta/racks"))?.racks?.R2?.len === SETUP.racks.R2.len);
  ok("a rack is redrawn at its real depth once Save rack is pressed", !!(await until(async () => { const r = await P.evaluate(() => { const e = document.querySelector("#planwrap .ed-sel"); return e && +e.getAttribute("width"); }); return r && Math.abs(r * (195 / 950) - 100 / 12) < 0.05; })), String(await P.evaluate(() => document.querySelector("#planwrap .ed-sel")?.getAttribute("width"))));
  ok("…on the other phone too", !!(await until(async () => A.evaluate(() => { const r = [...document.querySelectorAll("#planwrap .p-rack")].map(e => +e.getAttribute("width")); return r.some(w => Math.abs(w * (195 / 950) - 100 / 12) < 0.05); }))));
  // Standard 23: another admin's rack save redraws this phone's open plan, but leaves its draft unchanged (Cancel
  // doesn't ask) and the cursor, with what's typed, where it was: here in Add's size boxes.
  await edAct("add");
  await P.click('#edbar [data-ed-add="tenant"]');
  await P.locator("#edNewLen").pressSequentially("1");
  const rk = await get("meta/racks");
  await put("meta/racks", { ...rk, racks: { ...rk.racks, R3: { ...(rk.racks?.R3 || { len: SETUP.racks.R3.len, levels: SETUP.racks.R3.levels }), depth: 60 } } });
  // Rack 3 at 60 in a side is 10 ft across: no other rack is drawn that wide.
  const redrawn = await until(async () => P.evaluate(() => [...document.querySelectorAll("#planwrap .p-rack")].some(e => Math.abs(+e.getAttribute("width") * (195 / 950) - 10) < 0.05)));
  ok("another admin's rack save redraws the open plan, leaving the cursor and what's typed in Add's size box", !!redrawn && (await P.evaluate(() => [document.activeElement.id, document.activeElement.value].join(" "))) === "edNewLen 1", await P.evaluate(() => [document.activeElement.id, document.activeElement.value].join(" ")));
  await P.evaluate(() => { window.__asked = 0; window.confirm = () => (window.__asked++, true); });
  await edAct("addback");
  await edAct("cancel");
  ok("…and the plan isn't changed by it: Cancel doesn't ask", (await P.evaluate(() => window.__asked)) === 0 && await P.isHidden("#edbar"));
  await P.click("#editPlan");
  // Turning Measured off: a sketch again, its corners dragged, its square feet about.
  await selectWalls();
  await P.check('[name="edMeasured"][value="0"]');
  ok("turning Measured off makes it a sketch again: the walls' corners can be dragged", (await P.locator("#planwrap [data-corner]").count()) === 4 && /about [\d,]+ sq ft/.test((await texts(P)).join(" ")));
  await edAct("cancel");
  if (racksBefore) await put("meta/racks", racksBefore);
  // Back to the sketch plan for the checks that follow.
  await put("meta/layout", { v: 3, items: SKETCH, rev: sv.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => /select the warehouse walls/.test(await A.textContent("#space")));
}

await sectionClean("measured floor plan (BA:5a)");
