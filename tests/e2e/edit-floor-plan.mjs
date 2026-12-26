// Part of the browser test (tests/e2e.mjs): Edit floor plan.
import { allow, put, get, list } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import {
  SKETCH, devices, SHOTS, exportXlsx, ok, until, person, typeCode, openScan, closeScan, tapSizes, tall44, big44,
} from "./tools.mjs";
import { SETUP, roomy, sam, ana, sectionClean } from "./start.mjs";

// ================= edit floor plan (admins) =================
{
  const P = sam.page;
  // The selected item's outline on screen, in plan units: [x, y, w, h].
  const selBox = () => P.evaluate(() => { const r = document.querySelector("#planwrap .ed-sel"); return r && ["x", "y", "width", "height"].map(a => +r.getAttribute(a)); });
  const scale = p => p.evaluate(() => document.querySelector("#planwrap svg").getScreenCTM().a); // screen px per plan unit
  const drag = async (p, sel, dx, dy) => {
    // A live change can redraw the plan just then: wait for the element to be back on screen.
    const b = await until(() => p.locator(sel).first().boundingBox());
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.mouse.move(x, y); await p.mouse.down();
    for (let k = 1; k <= 6; k++) await p.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6);
    await p.mouse.up();
  };
  // Shelves drawn on someone's map (not editing): x of each, by name.
  const shelfXs = p => p.evaluate(() => [...document.querySelectorAll("#planwrap .p-shelf")].map(r => +r.getAttribute("x")));
  const walkNames = p => p.evaluate(() => [...document.querySelectorAll("#planwrap .p-letter")].map(t => t.textContent));
  const edAct = a => P.click(`#edbar [data-ed-act="${a}"]`);
  const saved = () => get("meta/layout");

  // Editing by dragging is checked on GK's sketch plan (BA:5a: the built-in plan is measured, its sizes typed, not
  // dragged; checked further down). Saved as revision 0, so the first save from the editor is still revision 1.
  await put("meta/layout", { v: 3, items: SKETCH, rev: 0, updatedBy: "Test", updatedAt: Date.now() });
  for (const p of [P, ana.page]) await until(async () => (await shelfXs(p)).includes(153));
  ok("an admin sees Edit floor plan", await P.isVisible("#editPlan") && await P.isEnabled("#editPlan"));
  // SU:4: the setup checklist is for new copies only; GK's overview (showing, standard 30) has none, nor Settings' card.
  ok("GK's copy: an admin's overview has no setup checklist, and Settings no Setup checklist card (SU:4)", (await P.isVisible("#planwrap svg")) && (await P.isHidden("#sck")) && (await P.evaluate(() => document.querySelector("#sckCard").hidden && !document.querySelector("#importCard").hidden)));
  ok("someone who isn't an admin doesn't see Edit floor plan", await ana.page.isHidden("#editPlan"));
  await P.click("#editPlan");
  ok("Edit floor plan opens the editor, and racks stop opening aisles", await P.isVisible("#edbar") && (await P.locator("#planwrap .face").count()) === 0 && (await P.locator("#planwrap [data-ed]").count()) === SKETCH.length);

  // Select, then drag to move.
  await P.click('#planwrap [data-ed="S1"]');
  ok("tapping a shelf selects it", /Shelf 1/.test(await P.textContent("#edSel")) && JSON.stringify(await selBox()) === "[153,437,68,14]", JSON.stringify(await selBox()));
  const k = await scale(P);
  await drag(P, '#planwrap [data-ed="S1"]', 80, -40);
  const m = await selBox();
  ok("dragging moves it, by as much as the pointer moved", Math.abs(m[0] - (153 + 80 / k)) <= 1.5 && Math.abs(m[1] - (437 - 40 / k)) <= 1.5 && m[2] === 68 && m[3] === 14, JSON.stringify(m));
  // A corner handle resizes it; the opposite corner stays.
  await drag(P, '#planwrap [data-corner="se"] .ed-hh', 40, 20);
  const r = await selBox();
  ok("dragging a corner handle resizes it", r[0] === m[0] && r[1] === m[1] && Math.abs(r[2] - (68 + 40 / k)) <= 1.5 && Math.abs(r[3] - (14 + 20 / k)) <= 1.5, JSON.stringify(r));
  // Arrow keys nudge it: 1, or 10 with Shift.
  await P.keyboard.press("ArrowRight"); await P.keyboard.press("Shift+ArrowDown");
  const n = await selBox();
  ok("arrow keys nudge it (Shift moves 10)", n[0] === r[0] + 1 && n[1] === r[1] + 10, JSON.stringify([r, n]));
  // Undo steps back, one change at a time.
  await edAct("undo");
  ok("Undo takes back the last change", JSON.stringify(await selBox()) === JSON.stringify([r[0] + 1, r[1], r[2], r[3]]));
  await P.keyboard.press("Control+z");
  ok("…and Ctrl+Z the one before", JSON.stringify(await selBox()) === JSON.stringify(r));
  await P.keyboard.press("Escape");
  ok("Escape lets go of the selection", (await selBox()) === null && /Select anything/.test(await P.textContent("#edSel")));
  await P.click('#planwrap [data-ed="S1"]');
  // Changes show only on this screen until Save.
  ok("nothing is saved and the other phone's map doesn't change before Save", (await saved()).rev === 0 && (await shelfXs(ana.page)).includes(153));
  // Walking into an aisle is held off while editing.
  await P.click('#fill [data-face="R2w"]');
  ok("walking into an aisle while editing asks to save or cancel first", await P.isHidden("#av") && /Save or cancel/.test(await P.textContent("#toast")));
  await edAct("cancel");
  ok("Cancel throws the changes away", await P.isHidden("#edbar") && (await P.locator("#planwrap .ed").count()) === 0 && (await shelfXs(P)).includes(153) && (await saved()).rev === 0);

  // Save: every phone redraws within seconds, without reloading, with walkways worked out again.
  await ana.page.evaluate(() => { window.__sameLoad = true; });
  ok("GK's walkways before: G and H share one", (await walkNames(ana.page)).includes("G · H"));
  await P.click("#editPlan");
  await drag(P, '#planwrap [data-ed="R4"]', -200 * k, 0); // Rack 4 moves 200 to the left: too far from Rack 5 to share a walkway
  await edAct("save");
  const s1 = await until(async () => { const d = await saved(); return d && d.rev === 1 && d; });
  const R4 = s1 && s1.items.find(i => i.id === "R4");
  ok("Save sends the floor plan (revision 1, saved by Sam)", !!R4 && Math.abs(R4.x - 603) <= 2 && s1.updatedBy === "Sam R." && await P.isHidden("#edbar"), JSON.stringify(R4));
  ok("the other phone redraws the new floor plan without reloading", !!(await until(async () => { const w = await walkNames(ana.page); return w.includes("G") && w.includes("H") && !w.includes("G · H"); }, 10000)) && await ana.page.evaluate(() => window.__sameLoad === true), JSON.stringify(await walkNames(ana.page)));

  // Someone else saves while Sam is editing: he's told, and chooses whose version to keep.
  // Lee, another admin, saves from his own phone (written straight to the database here).
  const lee = (d, change) => put("meta/layout", { v: 3, items: d.items.map(i => (i.id in change ? { ...i, ...change[i.id] } : i)), rev: d.rev + 1, updatedBy: "Lee K.", updatedAt: Date.now(), prev: { items: d.items, rev: d.rev, updatedBy: d.updatedBy } }); // as the app saves
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S2"]'); await P.keyboard.press("Shift+ArrowLeft");
  await lee(s1, { S3: { x: 300 } });
  ok("Sam is told that Lee saved while he was editing", !!(await until(async () => /Lee K\. saved the floor plan/.test(await P.textContent("#edbar")))));
  await edAct("save");
  ok("Save asks whose version to keep", !!(await until(async () => (await P.isVisible('#edbar [data-ed-act="mine"]')) && /Keep Lee K\.'s/.test(await P.textContent("#edbar")))) && (await saved()).rev === 2);
  await edAct("mine");
  const s3 = await until(async () => { const d = await saved(); return d && d.rev === 3 && d; });
  ok("Keep mine saves Sam's version on top, and Lee's becomes the version before", !!s3 && s3.items.find(i => i.id === "S2").x === 205 && s3.items.find(i => i.id === "S3").x === 340 && s3.prev && s3.prev.updatedBy === "Lee K." && s3.prev.items.find(i => i.id === "S3").x === 300);
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S2"]'); await P.keyboard.press("Shift+ArrowDown");
  await lee(s3, { S2: { x: 500 } });
  await until(async () => /Lee K\. saved/.test(await P.textContent("#edbar")));
  await edAct("save"); await P.waitForSelector('#edbar [data-ed-act="theirs"]');
  await edAct("theirs");
  ok("Keep Lee's throws Sam's change away and shows Lee's", await P.isHidden("#edbar") && (await shelfXs(P)).includes(500) && (await saved()).rev === 4);

  // The version before the last save can be brought back.
  await P.click("#editPlan");
  await edAct("prev");
  ok("the version before the last save loads into the editor", /before the last save/.test(await P.textContent("#edbar")));
  await edAct("save");
  const s5 = await until(async () => { const d = await saved(); return d && d.rev === 5 && d; });
  ok("…and Save brings it back for everyone", !!s5 && s5.items.find(i => i.id === "S2").x === 205 && !!(await until(async () => (await shelfXs(ana.page)).includes(205) && !(await shelfXs(ana.page)).includes(500))));

  // A rack made wider than it is long isn't saved (racks can't be turned: their sides would swap).
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="R2"]');
  // SU:3a: racks are added and deleted only on a copy with no built-in plan; GK's stay as they are.
  ok("GK's copy: a selected rack has Edit rack but no Delete (SU:3a)", /Rack 2/.test(await P.textContent("#edpanel h3")) && (await P.isVisible("#edpanel .rackform")) && (await P.$('#edpanel [data-ed-act="delete"]')) === null);
  await drag(P, '#planwrap [data-corner="se"] .ed-hh', 320 * k, -230 * k);
  await edAct("save");
  ok("a rack wider than it is long can't be saved", /Rack 2 is wider than it is long/.test(await P.textContent("#edbar")) && (await saved()).rev === 5);
  await P.screenshot({ path: SHOTS + "edit-floor-plan-desktop.png" });
  await edAct("cancel");

  // Offline: saving waits for a connection, and the changes stay on screen.
  await P.click("#editPlan");
  await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("Shift+ArrowUp");
  P.__offline = true; await sam.ctx.setOffline(true);
  await edAct("save");
  ok("offline, Save says to connect first and keeps the changes", !!(await until(async () => /offline/i.test(await P.textContent("#edbar")))) && (await P.isVisible("#edbar")) && JSON.stringify(await selBox()) === "[311,422,68,14]" && (await saved()).rev === 5);
  // Offline errors can reach the console just after the connection is back: wait for them before counting errors again.
  await sam.ctx.setOffline(false); await P.waitForTimeout(1500); P.__offline = false;
  // Online but the database can't be reached (Wi-Fi with no internet): after a while Save says so, and Cancel works again.
  await P.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true })); // the phone thinks it's online
  P.__offline = true; await sam.ctx.setOffline(true);
  await edAct("save");
  // Firestore gives up with an error, or (on a very slow link) the editor says it's still trying after 15 s: never stuck.
  ok("a save that can't get through says so, and Cancel works", !!(await until(async () => /couldn't be saved|Still trying to save/.test(await P.textContent("#edbar")) && await P.isEnabled('#edbar [data-ed-act="cancel"]'), 25000)), await P.textContent("#edbar"));
  await edAct("cancel");
  await P.evaluate(() => delete navigator.onLine);
  await sam.ctx.setOffline(false); await P.waitForTimeout(1500); P.__offline = false;
  ok("…and nothing was saved", (await saved()).rev === 5);
  if (await P.isVisible("#edbar")) await edAct("cancel");

  // ---- ticket 3: Add, rename, turn, delete; area colour and tenant area or zone; a rack's length and levels ----
  {
    const addOne = async what => { await edAct("add"); await P.click(`#edbar [data-ed-add="${what}"]`); };
    const planTexts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
    const panelText = () => P.textContent("#edpanel");
    // BA:3: Floor A, floor storage in the top right, is on the map on a desktop and a phone, its words inside it.
    for (const [who, page] of [["desktop", P], ["phone", ana.page]]) {
      const f = await page.evaluate(() => {
        const r = document.querySelector("#planwrap .p-store"), b = r && r.getBoundingClientRect();
        const t = [...document.querySelectorAll("#planwrap text")].filter(t => ["Floor storage", "Floor A"].includes(t.textContent));
        return r && { n: document.querySelectorAll("#planwrap .p-store").length, x: +r.getAttribute("x"), texts: t.map(e => e.textContent),
          inside: t.every(e => { const q = e.getBoundingClientRect(); return q.left >= b.left - 0.5 && q.right <= b.right + 0.5 && q.top >= b.top - 0.5 && q.bottom <= b.bottom + 0.5; }) };
      });
      ok(`${who}: Floor A, floor storage, is drawn in the top right with its name and letter inside it`, !!f && f.n === 1 && f.x === 716 && f.texts.join() === "Floor storage,Floor A" && f.inside, JSON.stringify(f));
    }
    await ana.page.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-phone.png" });
    await P.click("#editPlan");
    ok("the side panel opens with the editor and says nothing is selected", await P.isVisible("#edpanel") && /Nothing selected/.test(await panelText()));
    await edAct("add");
    const choices = await P.locator("#edbar [data-ed-add]").allTextContents();
    ok("Add offers shelf, stage zone, tenant area, zone, floor storage, floor text and dock", JSON.stringify(choices) === JSON.stringify(["Shelf", "Stage zone", "Tenant area", "Zone", "Floor storage", "Floor text", "Dock"]), JSON.stringify(choices));
    const before = await P.locator("#planwrap [data-ed]").count();
    await P.click('#edbar [data-ed-add="shelf"]');
    ok("Add › Shelf puts a new shelf on the plan, selected, with its name in the side panel", (await P.locator("#planwrap [data-ed]").count()) === before + 1 && /Shelf 6/.test(await P.textContent("#edSel")) && (await P.inputValue("#edName")) === "Shelf 6" && (await P.isHidden("#edbar [data-ed-add]")));
    ok("…placed in the middle of the warehouse", JSON.stringify(await selBox()) === JSON.stringify([519, 333, 68, 14]), JSON.stringify(await selBox()));
    ok("…with keyboard focus on it, so arrow keys move it", (await P.evaluate(() => document.activeElement?.dataset?.ed)) === "S4");
    // Rename: the plan shows the new name as it's typed (one letter at a time, as a person types).
    await P.fill("#edName", ""); await P.locator("#edName").pressSequentially("Returns shelf");
    ok("renaming a shelf shows the new name on the plan", (await planTexts(P)).includes("Returns shelf") && /Returns shelf/.test(await P.textContent("#edpanel h3")));
    // Turn a quarter turn: around its middle.
    await P.click('#edpanel [data-ed-act="turn"]');
    ok("Turn a quarter turn stands the shelf on end around its middle", JSON.stringify(await selBox()) === JSON.stringify([546, 306, 14, 68]), JSON.stringify(await selBox()));
    await P.keyboard.press("Control+z"); // keyboard focus is still on the Turn button
    ok("Ctrl+Z from the side panel's Turn button turns it back", JSON.stringify(await selBox()) === JSON.stringify([519, 333, 68, 14]), JSON.stringify(await selBox()));
    await edAct("undo");
    ok("…and the next Undo takes back the whole name at once", (await planTexts(P)).includes("Shelf 6") && !(await planTexts(P)).includes("Returns shelf") && (await P.inputValue("#edName")) === "Shelf 6");
    await P.fill("#edName", "Returns shelf");
    // Delete, and Undo brings it back.
    await P.click('#planwrap [data-ed="S2"]');
    await P.click('#edpanel [data-ed-act="delete"]');
    ok("Delete takes a shelf off the plan", (await P.locator('#planwrap [data-ed="S2"]').count()) === 0 && /Shelf 2 deleted/.test(await P.textContent("#edbar")) && /Nothing selected/.test(await panelText()));
    await edAct("undo");
    ok("…and Undo brings it back", (await P.locator('#planwrap [data-ed="S2"]').count()) === 1);
    // A tenant area: filled, with a colour; switched to a zone it's outlined and has no colour.
    await addOne("tenant");
    ok("Add › Tenant area gives a filled area with a colour", /Tenant area/.test(await panelText()) && await P.isVisible("#edColor") && (await P.inputValue("#edName")) === "New tenant area");
    await P.fill("#edName", "Test Builders");
    await P.fill("#edColor", "#aa3300");
    ok("its colour shows on the plan", (await P.locator('#planwrap rect[fill="#aa3300"]').count()) === 1);
    await P.check('#edpanel [name="edFill"][value="0"]');
    ok("switched to a zone it's outlined, without a colour", await P.isHidden("#edColor") && (await P.locator('#planwrap rect[fill="#aa3300"]').count()) === 0 && /Zone/.test(await P.textContent("#edpanel .edkind")));
    await P.check('#edpanel [name="edFill"][value="1"]');
    await addOne("zone");
    ok("Add › Zone gives an outlined area", (await P.inputValue("#edName")) === "New zone" && await P.isHidden("#edColor"));
    await P.fill("#edName", "Overflow");
    // Floor storage (BA:3): the next letter, B; renamed and turned, it keeps its letter.
    await addOne("floor");
    ok("Add › Floor storage gives Floor B, named Floor storage, with its letter in the side panel", /Floor storage · Floor B/.test(await P.textContent("#edpanel h3")) && (await P.inputValue("#edName")) === "Floor storage" && /Known as Floor B/.test(await panelText()));
    await P.fill("#edName", ""); await P.locator("#edName").pressSequentially("By Rack 2");
    await P.click('#edpanel [data-ed-act="turn"]');
    ok("renamed and turned, it keeps its letter, on the plan and in the side panel", (await planTexts(P)).includes("By Rack 2") && (await planTexts(P)).includes("Floor B") && /By Rack 2 · Floor B/.test(await P.textContent("#edpanel h3")));
    await P.click('#edpanel [data-ed-act="turn"]');
    // Delete takes it off; Undo brings it back with the same letter.
    const fb = await P.evaluate(() => document.activeElement?.dataset?.ed || document.querySelector("#planwrap [data-ed][aria-pressed=true]")?.dataset.ed);
    await P.click('#edpanel [data-ed-act="delete"]');
    const gone = (await P.locator(`#planwrap [data-ed="${fb}"]`).count()) === 0 && !(await planTexts(P)).includes("Floor B");
    await edAct("undo");
    ok("floor storage can be deleted, and Undo brings it back as Floor B", !!fb && gone && (await planTexts(P)).includes("Floor B"), fb);
    // A zone can be deleted too (and floor text turned, below).
    await addOne("zone");
    const z2 = await P.evaluate(() => document.activeElement?.dataset?.ed);
    await P.click('#edpanel [data-ed-act="delete"]');
    ok("an area can be deleted", !!z2 && (await P.locator(`#planwrap [data-ed="${z2}"]`).count()) === 0, z2);
    await addOne("label");
    await P.fill("#edName", "Fire exit");
    const ft = await selBox();
    await P.click('#edpanel [data-ed-act="turn"]');
    const ft2 = await selBox();
    ok("floor text can be turned (it then reads downward)", ft2[2] === ft[3] && ft2[3] === ft[2], JSON.stringify([ft, ft2]));
    // Typing in the panel, then tapping the plan: the arrow keys nudge again.
    await P.fill("#edName", "Fire exit");
    await P.click('#planwrap [data-ed="S5"]');
    const s5 = await selBox();
    await P.keyboard.press("ArrowRight");
    const nudged = await selBox();
    await P.keyboard.press("ArrowLeft");
    ok("after typing a name, tapping the plan lets the arrow keys nudge again", nudged[0] === s5[0] + 1, JSON.stringify([s5, nudged]));
    await addOne("stage");
    ok("Add › Stage zone gets the next stage zone number", (await P.inputValue("#edName")) === "Stage zone 3");
    // A dock: the next number, and it can't be renamed, turned or deleted.
    await addOne("dock");
    ok("Add › Dock gives Dock 5, which can't be renamed, turned or deleted", /Dock 5/.test(await P.textContent("#edpanel h3")) && (await P.locator("#edpanel #edName, #edpanel [data-ed-act]").count()) === 0 && /never|not renamed or deleted/.test(await panelText()));
    // Racks and the walls can't be turned or deleted either.
    await P.click('#planwrap [data-ed="R2"]');
    ok("a rack can't be renamed, turned or deleted", (await P.locator("#edpanel #edName, #edpanel [data-ed-act]").count()) === 0);
    // A selected rack opens its length and levels form; Save rack saves it straight away, the plan stays a draft.
    const racks0 = await get("meta/racks");
    ok("a selected rack opens its length and levels form", (await P.inputValue('#edpanel .rackform [name="len"]')) === "1300");
    await P.click('#edpanel .rackform [data-rk="addlvl"]');
    ok("…which can add a level", (await P.locator("#edpanel .rackform .lvrow").count()) === SETUP.racks.R2.levels.length + 1);
    await P.click('#edpanel .rackform [data-rk="rmlvl"][data-i="' + SETUP.racks.R2.levels.length + '"]');
    await P.fill('#edpanel .rackform [name="len"]', "1250");
    await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("ArrowUp"); await P.click('#planwrap [data-ed="R2"]');
    const kept = await P.inputValue('#edpanel .rackform [name="len"]');
    await P.click('#edpanel [data-rk="putback"]', { timeout: 3000 }).catch(() => {});
    ok("selected again, a rack's form has what was typed, not saved yet; Put back the saved sizes drops it", kept === "1250" && (await P.inputValue('#edpanel .rackform [name="len"]')) === "1300" && (await P.locator('#edpanel [data-rk="putback"]').count()) === 0 && (await get("meta/racks"))?.racks?.R2?.len !== 1250, kept);
    await P.fill('#edpanel .rackform [name="len"]', "1250");
    await edAct("undo"); // takes back the nudge of Shelf 5, R2 still selected
    ok("Undo doesn't wipe a half-filled rack form", (await P.inputValue('#edpanel .rackform [name="len"]')) === "1250");
    await P.click('#edpanel .rackform button[type="submit"]');
    ok("Save rack saves the rack's length while the floor plan is still being edited", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.len === 1250)) && await P.isVisible("#edbar") && (await saved()).rev === 5 && (await P.inputValue('#edpanel .rackform [name="len"]')) === "1250");
    // A blank name can't be saved.
    await P.click('#planwrap [data-ed="S3"]');
    await P.fill("#edName", "");
    await edAct("save");
    ok("a shelf with no name can't be saved", /needs a name/.test(await P.textContent("#edbar")) && (await saved()).rev === 5);
    await P.fill("#edName", "Shelf 3 "); // a space at the end, then straight to Save
    await P.screenshot({ path: SHOTS + "edit-floor-plan-add-desktop.png" });
    // Save: every phone shows what was added and renamed.
    await edAct("save");
    const s6 = await until(async () => { const d = await saved(); return d && d.rev === 6 && d; });
    const kinds = s6 ? s6.items.filter(i => !SKETCH.some(o => o.id === i.id)).map(i => `${i.kind}:${i.name}${i.kind === "area" ? ":" + i.fill + ":" + i.color : ""}${i.kind === "floor" ? ":" + i.code : ""}`) : [];
    ok("a name typed with a space at the end saves on the first press, without the space", !!s6 && s6.items.find(i => i.id === "S3").name === "Shelf 3");
    ok("Save sends what was added, named as typed", JSON.stringify(kinds) === JSON.stringify(["shelf:Returns shelf", "area:Test Builders:true:#aa3300", "area:Overflow:false:#8a9499", "floor:By Rack 2:B", "label:Fire exit", "stage:Stage zone 3", "dock:Loading zone"]), JSON.stringify(kinds));
    ok("the other phone shows them without reloading", !!(await until(async () => { const t = await planTexts(ana.page); return ["Returns shelf", "Test Builders", "Overflow", "By Rack 2", "Floor B", "Fire exit", "Stage zone 3"].every(n => t.includes(n)); })) && (await ana.page.locator("#planwrap .p-dock").count()) === 5);
    // Docks are never taken away: the version before the last save had 4.
    await P.click("#editPlan");
    await edAct("prev");
    ok("the version before Dock 5 was added can't be brought back", /Docks can't be taken away/.test(await P.textContent("#edbar")) && (await P.locator('#planwrap [data-ed="D5"]').count()) === 1);
    // Nine docks is the most a dock label can number.
    for (let d = 6; d <= 9; d++) await addOne("dock");
    await edAct("add");
    ok("Add › Dock is turned off at 9 docks", await P.isDisabled('#edbar [data-ed-add="dock"]') && /9 is the most/.test(await P.textContent('#edbar [data-ed-add="dock"]')));
    // Floor A to Floor Z: Add › Floor storage is turned off at 26.
    await edAct("add"); // closes the Add menu the dock check left open
    for (let n = 3; n <= 26; n++) await addOne("floor");
    await edAct("add");
    ok("Add › Floor storage is turned off at 26, Floor A to Z", await P.isDisabled('#edbar [data-ed-add="floor"]') && /Floor A to Z are all used/.test(await P.textContent('#edbar [data-ed-add="floor"]')) && (await planTexts(P)).includes("Floor Z"));
    // Taken off the admins mid-edit: the rack form goes, and the message stays through later changes.
    await P.click('#planwrap [data-ed="R2"]');
    await allow("sam@example.com");
    await until(async () => /no longer an admin/.test(await P.textContent("#edbar")));
    await P.click('#planwrap [data-ed="S5"]'); await P.keyboard.press("ArrowUp"); await P.click('#planwrap [data-ed="R2"]');
    ok("an admin taken off mid-edit loses the rack form, and keeps being told", /no longer an admin/.test(await P.textContent("#edbar")) && (await P.locator("#edpanel .rackform").count()) === 0);
    await allow("sam@example.com", { admin: true });
    await until(async () => await P.isVisible("#editPlan") || await P.isVisible("#edbar"));
    await edAct("cancel");
    await put("meta/racks", racks0);
  }

  // On a phone: the corner handles are big enough for a thumb, and the editor fits the screen.
  {
    const v = await person("sam@example.com", "Sam Rivera", { ...devices["iPhone 13"] });
    const p = v.page;
    await p.waitForSelector("#editPlan:not([hidden]):not([disabled])");
    await p.click("#editPlan");
    await p.click('#planwrap [data-ed="R3"]');
    const hs = await tapSizes(p, "#planwrap .ed-hh");
    ok("phone: corner handles are at least 44 px", hs.length === 4 && big44(hs), JSON.stringify(hs));
    const wide = await p.evaluate(() => { const W = document.documentElement.clientWidth; return document.documentElement.scrollWidth > W + 1 || [...document.querySelectorAll("#edbar button")].some(b => b.getBoundingClientRect().right > W + 1); });
    ok("phone: the editor fits the screen", !wide);
    await p.click('#planwrap [data-ed="S1"]');
    const pn = await p.evaluate(() => { const W = document.documentElement.clientWidth, P = document.getElementById("edpanel"); return { fits: P.getBoundingClientRect().right <= W + 1 && document.documentElement.scrollWidth <= W + 1 }; });
    pn.tall = tall44(await tapSizes(p, "#edpanel button, #edpanel input"));
    ok("phone: the side panel fits the screen, its buttons and fields 44 px tall", pn.fits && pn.tall, JSON.stringify(pn));
    await p.click('#planwrap [data-ed="R3"]');
    const rm = await tapSizes(p, "#edpanel .lvrow button");
    await p.locator("#edpanel").scrollIntoViewIfNeeded(); await p.screenshot({ path: SHOTS + "edit-floor-plan-panel-phone.png" });
    ok("phone: a rack's remove-level buttons are 44 px", big44(rm), JSON.stringify(rm));
    // Each level row holds name, height, weight limit (BA:4a) and remove: all inside the panel, 44 px tall, and the
    // number boxes wide enough to read "10000".
    const lr = await p.evaluate(() => { const P = document.getElementById("edpanel").getBoundingClientRect(); return [...document.querySelectorAll("#edpanel .lvrow")].map(r => [...r.querySelectorAll("input, button")].map(e => { const b = e.getBoundingClientRect(); return { n: e.name || "x", in: b.left >= P.left - 0.5 && b.right <= P.right + 0.5, w: b.width }; })); });
    const lrs = await tapSizes(p, "#edpanel .lvrow input, #edpanel .lvrow button");
    ok("phone: a rack's level rows fit the panel, 44 px tall, with a weight limit box on each", lr.length > 0 && lr.every(r => r.length === 4 && r.every(e => e.in) && r[2].n.startsWith("m") && r[2].w >= 64 && r[0].w >= 80) && tall44(lrs), JSON.stringify({ lr, lrs }));
    await p.screenshot({ path: SHOTS + "edit-floor-plan-phone.png" });
    await p.click('#edbar [data-ed-act="cancel"]');
    ok("phone: no errors in the console (editor)", v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
    await v.ctx.close();
  }

  // Back to GK's floor plan for the checks that follow.
  await put("meta/layout", { v: 3, items: SKETCH, rev: 7, updatedBy: "Test", updatedAt: Date.now() });
  await until(async () => (await walkNames(ana.page)).includes("G · H") && (await walkNames(P)).includes("G · H"));

  // BA:1 The building's real size: square feet for tenant space and for space that can't be used.
  // Expected numbers worked out by hand: 300 × 180 ft = 54,000 sq ft over walls drawn 950 × 576 units, so one square
  // unit is 54,000 / 547,200 sq ft. JK 179 × 263 = 47,077 → 4,646. HumRo 107 × 132 + 239 × 172 = 55,232 → 5,451.
  // Totals add the rounded rows: not usable 5,720 + 5,354 + 258 + 172 = 11,504.
  {
    const texts = p => p.evaluate(() => [...document.querySelectorAll("#planwrap text")].map(t => t.textContent));
    const rows = p => p.evaluate(() => [...document.querySelectorAll("#space .sptenant, #space .spnotuse")].map(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" "))));
    ok("before the building's size is entered, the Space card says how to enter it, with no square feet anywhere", /select the warehouse walls/.test(await ana.page.textContent("#space")) && !(await texts(ana.page)).some(t => /sq ft/.test(t)));
    await P.click("#editPlan");
    // The walls are picked by their edge: the top wall between Rack 1 and Rack 2 (x 170, y 52 on the plan), nothing else there.
    const at = await P.evaluate(() => { const m = document.querySelector("#planwrap svg").getScreenCTM(); return [m.a * 170 + m.e, m.d * 52 + m.f]; });
    await P.mouse.click(at[0], at[1]);
    ok("selecting the warehouse walls shows empty real length and width fields", await P.isVisible("#edLenFt") && await P.isVisible("#edWidFt") && (await P.inputValue("#edLenFt")) === "" && (await P.inputValue("#edWidFt")) === "");
    await P.locator("#edLenFt").pressSequentially("300");
    await edAct("save");
    ok("half a size can't be saved", /both the real length and width/.test(await P.textContent("#edbar")) && !(await saved()).items[0].lengthFt);
    await P.locator("#edWidFt").pressSequentially("1e"); // the number box can't read this yet
    await edAct("save");
    ok("a width the number box can't read isn't dropped: Save says what's wrong", /between 1 and 5,000 feet/.test(await P.textContent("#edbar")) && !(await saved()).items[0].lengthFt);
    await P.fill("#edWidFt", "");
    await P.locator("#edWidFt").pressSequentially("180");
    ok("as the width is typed, the plan shows each tenant area's square feet", (await texts(P)).includes("about 4,646 sq ft") && (await P.inputValue("#edWidFt")) === "180");
    await edAct("save");
    const sv = await until(async () => { const d = await saved(); const W = d && d.items.find(i => i.kind === "building"); return W && W.lengthFt === 300 && W.widthFt === 180 && d; });
    ok("Save keeps the real size with the floor plan", !!sv);
    const want = [["JK 4,646", "24hrOffice 1,383", "HumRo 5,451", "Total 11,480"], ["Office space 5,720", "Truck pickup 5,354", "Forklift charging 258", "Dock 4 loading 172", "Total 11,504"]];
    const got = await until(async () => { const r = await rows(ana.page); return JSON.stringify(r) === JSON.stringify(want) && r; });
    ok("the other phone's Space card shows tenant space (HumRo's two areas added up) and space that can't be used", !!got, JSON.stringify(await rows(ana.page)));
    ok("…with the building's size", /300 × 180 ft · 54,000 sq ft/.test(await ana.page.textContent("#space")));
    await ana.page.waitForTimeout(300);
    await P.locator("#planwrap").screenshot({ path: SHOTS + "space-plan-desktop.png" });
    ok("…and its floor plan shows JK's square feet, counted only for JK's own rectangle", (await texts(ana.page)).includes("about 4,646 sq ft"));
    // BA:3: Floor A is 250 × 55 plan units inside walls of 950 × 576 for 300 × 180 ft:
    // 13,750 × 54,000 / 547,200 = 1,356.9 → 1,357 sq ft. Floor storage is floor space: the tables above don't change.
    ok("…and Floor A's square feet", (await texts(ana.page)).includes("about 1,357 sq ft"), JSON.stringify((await texts(ana.page)).filter(t => /sq ft/.test(t))));
    // Ana is on a phone: the card fits the screen.
    await ana.page.locator("#spaceCard").scrollIntoViewIfNeeded();
    const fits = await ana.page.evaluate(() => { const W = document.documentElement.clientWidth, c = document.getElementById("spaceCard").getBoundingClientRect(); return c.right <= W + 1 && document.documentElement.scrollWidth <= W + 1 && c.width > 0; });
    await ana.page.screenshot({ path: SHOTS + "space-card-phone.png" });
    ok("phone: the Space card fits the screen", fits);
    await ana.page.evaluate(() => scrollTo(0, 0));
    await P.locator("#spaceCard").scrollIntoViewIfNeeded();
    await P.screenshot({ path: SHOTS + "space-card-desktop.png", fullPage: true });
    // Rows of the BA:1 tables only (tenant space, not usable); BA:2's tables are checked below.
    await put("meta/layout", { v: 3, items: SKETCH, rev: sv.rev + 1, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => /select the warehouse walls/.test(await ana.page.textContent("#space")));
  }

  // BA:2 Rack space (shelf area on every level) and floor space. Worked out by hand, every rack 3 levels:
  //   Rack 1 is 1,440 in = 120 ft long with one side; depth 42 in = 3.5 ft: shelf area 120 × 3.5 × 3 = 1,260 sq ft.
  //   Each level 420 sq ft. Rack 2: 100 ft, two sides: 100 × 3.5 × 2 × 3 = 2,100.
  //   A 40 in long item placed on Rack 1 adds 40 × 42 / 144 = 11.7 sq ft to its used.
  //   Floor space, building 300 × 180 ft = 54,000 sq ft over walls drawn 950 × 576, every rack 42 in deep:
  //   racks' floor (120 × 3.5) + 3 × (100 × 3.5 × 2) + (100 × 3.5) = 2,870; areas 232,886 and shelves 5,668 square
  //   units = 238,554 × 54,000 / 547,200 = 23,541.5 (shelves 559). The rows are shown rounded and floor space is what's
  //   left, so they add up to the building: 54,000 − 2,870 − 559 − 11,480 − 11,504 = 27,587.
  //   Rack 3 at 48 in: 100 × 4 × 2 × 3 = 2,400.
  {
    const base = Object.fromEntries(Object.values(SETUP.racks).map(r => [r.id, { len: r.len, levels: r.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })) }]));
    await put("meta/racks", { racks: base, updatedBy: "Test", updatedAt: Date.now() });
    const rackRows = p => p.evaluate(() => [...document.querySelectorAll("#space .sprack tbody tr, #space .sprack tfoot tr")].map(r => [...r.children].map(c => c.textContent.replace(/[▸▾]/g, "").trim()).join(" | ")));
    const row = async (p, name) => (await rackRows(p)).find(r => r.startsWith(name + " |")) || "";
    await until(async () => /Rack 1 \| Depth not entered/.test((await rackRows(ana.page)).join("\n")));
    ok("before any depth is entered, Rack space says so for each rack and names them", (await rackRows(ana.page)).filter(r => /Depth not entered/.test(r)).length === 5 && /No depth yet for Rack 1, Rack 2, Rack 3, Rack 4 and Rack 5/.test(await ana.page.textContent("#space")));
    await P.click("#editPlan");
    await P.click('#planwrap [data-ed="R1"]');
    const depthBox = '#edpanel .rackform [name="depth"]', saveRack = '#edpanel .rackform button[type="submit"]';
    ok("a selected rack's form has an empty depth field, 44 px tall", (await P.inputValue(depthBox)) === "" && tall44(await tapSizes(P, depthBox)));
    await P.locator(depthBox).pressSequentially("1e"); // the number box can't read this
    await P.click(saveRack);
    ok("a depth the number box can't read isn't dropped: Save rack says what's wrong", /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")) && !("depth" in ((await get("meta/racks")).racks.R1)));
    const lvBefore = await P.locator("#edpanel .rackform .lvrow").count();
    await P.click('#edpanel .rackform [data-rk="addlvl"]');
    ok("…nor wiped by adding a level: the form says what's wrong and doesn't redraw", (await P.locator("#edpanel .rackform .lvrow").count()) === lvBefore && /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")));
    await P.fill(depthBox, "8");
    await P.click(saveRack);
    ok("a depth under 12 in can't be saved", /whole inches between 12 and 120/.test(await P.textContent("#edpanel .rackmsg")) && !("depth" in ((await get("meta/racks")).racks.R1)));
    await P.fill(depthBox, "42");
    await P.click(saveRack);
    ok("Save rack saves the depth", !!(await until(async () => (await get("meta/racks"))?.racks?.R1?.depth === 42)));
    const r1 = await until(async () => { const r = await row(ana.page, "Rack 1"); return /^Rack 1 \| 1,260 \|/.test(r) && r; });
    ok("the other phone's Space card shows Rack 1's shelf area, used, free and % used", !!r1 && r1.split(" | ").length === 5, JSON.stringify(await rackRows(ana.page)));
    ok("…the racks without a depth still say so, and the total counts only Rack 1", /Rack 2 \| Depth not entered/.test((await rackRows(ana.page)).join("\n")) && /^Total \| 1,260 \|/.test(await row(ana.page, "Total")));
    // Emptied again: not entered (deleted from the database, not left behind by the merge).
    await P.fill(depthBox, "");
    await P.click(saveRack);
    ok("an emptied depth is taken out of the database", !!(await until(async () => { const r = (await get("meta/racks"))?.racks?.R1; return r && !("depth" in r); })));
    ok("…and the other phone says Depth not entered again", !!(await until(async () => /^Rack 1 \| Depth not entered/.test(await row(ana.page, "Rack 1")))));
    await P.fill(depthBox, "42");
    await P.click(saveRack);
    await until(async () => (await get("meta/racks"))?.racks?.R1?.depth === 42);
    // A form open before another admin saved a depth and a height: saving a different change keeps theirs. It is saved
    // with the floor plan's own Save, which saves the open rack too, and stops on a number that can't be saved.
    await P.click('#planwrap [data-ed="R3"]');
    ok("…Rack 3's form opens with no depth", (await P.inputValue(depthBox)) === "");
    const rk = (await get("meta/racks")).racks;
    await put("meta/racks", { racks: { ...rk, R3: { ...rk.R3, depth: 48, levels: rk.R3.levels.map((l, i) => (i ? l : { ...l, clear: l.clear + 1 })) } }, updatedBy: "Lee K.", updatedAt: Date.now() });
    await until(async () => /^Rack 3 \| 2,400 \|/.test(await row(P, "Rack 3")));
    await P.fill('#edpanel .rackform [name="len"]', "5");
    await P.click('#edbar [data-ed-act="save"]');
    ok("the floor plan's Save stops on a rack number that can't be saved, and says which rack", /Rack 3 isn't saved yet.*Rack length must be between/.test(await P.textContent("#edbar")) && (await P.inputValue('#edpanel .rackform [name="len"]', { timeout: 3000 }).catch(() => "")) === "5" && (await get("meta/racks")).racks.R3.len === rk.R3.len, await P.textContent("#edbar"));
    await P.fill('#edpanel .rackform [name="len"]', "1210", { timeout: 3000 }).catch(() => {});
    await P.click('#planwrap [data-ed="R1"]', { timeout: 3000 }).catch(() => {}); // another shape tapped: still saved
    await P.click('#edbar [data-ed-act="save"]', { timeout: 3000 }).catch(() => {});
    const r3 = await until(async () => { const r = (await get("meta/racks"))?.racks?.R3; return r && r.len === 1210 && r; });
    ok("the floor plan's Save saves a rack typed in before another shape was tapped, and keeps the depth and height another admin saved while its form was open", !!r3 && r3.depth === 48 && r3.levels[0].clear === rk.R3.levels[0].clear + 1 && (await P.isHidden("#edbar")), JSON.stringify(r3));
    if (await P.isVisible("#edbar")) await P.click('#edbar [data-ed-act="cancel"]');
    // Edit rack in an aisle saves the depth too.
    await P.click('#fill [data-face="R2w"]');
    await P.waitForSelector("#av:not([hidden])");
    await P.click("#editRack");
    await P.fill('#side .rackform [name="depth"]', "36");
    await P.click('#side .rackform button[type="submit"]');
    ok("Edit rack in an aisle saves the depth", !!(await until(async () => (await get("meta/racks"))?.racks?.R2?.depth === 36)));
    await P.click("#back");
    await P.waitForSelector("#ov:not([hidden])");
    // Tapping a rack opens its levels, top first; it stays open when the card is drawn again by a live change.
    await until(async () => /^Rack 1 \| 1,260/.test(await row(ana.page, "Rack 1")));
    await ana.page.locator("#spaceCard").scrollIntoViewIfNeeded();
    await ana.page.click('#space [data-sprack="R1"]');
    const lv = await rackRows(ana.page);
    ok("tapping a rack shows its levels, top first, each with its shelf area", lv.slice(1, 4).map(r => r.split(" | ").slice(0, 2).join(" ")).join(",") === "Top 420,Middle 420,Bottom 420" && (await ana.page.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) === "true", JSON.stringify(lv));
    ok("…and one line per level across the racks", /Top: \d+% used · Middle: \d+% used · Bottom: \d+% used/.test(await ana.page.textContent("#space .splv")));
    // Placing an item on Rack 1 (scan the item, then a rack label) raises Rack 1's used. 40 × 44 in: 44 in front to
    // back fits a 42 in rack side (up to 45 in; a 48 in side would be too deep).
    const usedOf = r => +r.split(" | ")[2].replace(/,/g, "");
    const before = usedOf(await row(ana.page, "Rack 1"));
    await put("items/ba2", { code: codeFor(950), customer: "Test Builders", job: "Rack Space", po: "", type: "box", l: 40, w: 44, h: 20, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" });
    await until(async () => /Rack Space/.test(await sam.page.textContent("#nsList"))); // Sam's phone knows the item
    const spot = roomy((await list("items")).filter(i => i.rack === "R1"), [], "");
    await openScan(sam.page);
    await typeCode(sam.page, codeFor(950));
    await typeCode(sam.page, spot.code);
    const placed = await until(async () => (await get("items/ba2"))?.rack === "R1");
    const scanSaid = await sam.page.textContent("#scan");
    await closeScan(sam.page);
    const after = await until(async () => { const u = usedOf(await row(ana.page, "Rack 1")); return u !== before && u; });
    ok("placing a 40 in item on Rack 1 adds about 12 sq ft to its used", after !== null && Math.abs(after - before - 11.7) <= 1, JSON.stringify([before, after, spot && spot.code, placed, scanSaid.slice(0, 200)]));
    ok("…and Rack 1 stays open on the other phone after that change", (await ana.page.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) === "true" && (await rackRows(ana.page)).some(r => r.startsWith("Top |")));
    // Floor space: once the building's size and every rack's depth are in.
    const all42 = Object.fromEntries(Object.entries(base).map(([id, r]) => [id, { ...r, depth: 42 }]));
    await put("meta/racks", { racks: all42, updatedBy: "Test", updatedAt: Date.now() });
    const sized = SKETCH.map(i => (i.kind === "building" ? { ...i, lengthFt: 300, widthFt: 180 } : i));
    await put("meta/layout", { v: 3, items: sized, rev: 50, updatedBy: "Test", updatedAt: Date.now() });
    const split = p => p.evaluate(() => [...document.querySelectorAll("#space .spsplit tbody tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" ")));
    const wantSplit = ["Floor space 28,057", "Racks 2,400", "Shelves 559", "Tenant space 11,480", "Not usable 11,504"];
    const gotSplit = await until(async () => { const r = await split(ana.page); return JSON.stringify(r) === JSON.stringify(wantSplit) && r; });
    ok("the building is split into floor space, racks, shelves, tenant space and not usable", !!gotSplit, JSON.stringify(await split(ana.page)));
    // The "Of building" column, pinned for this plan (retro BA:2b: a refactor changed shares unnoticed). Each share is
    // its sq ft over 54,000: the split and the totals from the shown sq ft, an area from its exact sq ft (the unit test
    // "an area's share of the building is from its exact square feet" covers where those two differ).
    // Racks 42 in deep: Rack 1 120 ft × 3.5 = 420, Racks 2 and 3 100 × 7 = 700 each, Rack 4 47.33 × 7 = 331.3, Rack 5
    // 71 × 3.5 = 248.5: 2,400 (4 and 6 bays of 142 in; 2,870 when they were 100 ft).
    //   Split: 28,057 52% · 2,400 4% · 559 1% · 11,480 21% · 11,504 21%. Tenant: JK 4,646 9% · 24hrOffice 1,383 3% ·
    //   HumRo 5,451 10% · Total 21%. Not usable: Office space 5,720 11% · Truck pickup 5,354 10% · Forklift charging
    //   258 and Dock 4 loading 172 under 1% · Total 21%.
    const shares = await ana.page.evaluate(() => [...document.querySelectorAll("#space .spsplit, #space .sptenant, #space .spnotuse")].flatMap(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => `${r.children[0].textContent} ${r.children[2]?.textContent}`)));
    const wantShares = ["Floor space 52%", "Racks 4%", "Shelves 1%", "Tenant space 21%", "Not usable 21%", "JK 9%", "24hrOffice 3%", "HumRo 10%", "Total 21%",
      "Office space 11%", "Truck pickup 10%", "Forklift charging under 1%", "Dock 4 loading under 1%", "Total 21%"];
    ok("the Space card's shares of the building are as worked out by hand", JSON.stringify(shares) === JSON.stringify(wantShares), JSON.stringify(shares));
    // Every table on the Space card adds up: rows to their Total row, a rack's levels to the rack, Free = Sq ft − Used,
    // and the building split to the building (retro: rounding mismatches came up in both BA:1 and BA:2).
    const sums = await ana.page.evaluate(() => {
      const n = t => +String(t).replace(/[^0-9.]/g, ""), bad = [];
      const cells = r => [...r.children].slice(1).map(c => c.textContent);
      for (const t of document.querySelectorAll("#space .sptbl")) {
        const top = [...t.querySelectorAll("tbody tr:not(.splvl)")].filter(r => r.children.length > 2), foot = t.querySelector("tfoot tr");
        const isRack = t.classList.contains("sprack") || t.classList.contains("spshelf"), cols = isRack ? [0, 1, 2] : [0];
        const sumOf = (rows, k) => rows.reduce((a, r) => a + n(cells(r)[k]), 0);
        if (foot) for (const k of cols) if (sumOf(top, k) !== n(cells(foot)[k])) bad.push(`${t.querySelector("th").textContent} column ${k + 1}: rows ${sumOf(top, k)}, total ${n(cells(foot)[k])}`);
        if (isRack) for (const r of t.querySelectorAll("tbody tr, tfoot tr")) { const c = cells(r); if (c.length === 4 && n(c[0]) - n(c[1]) !== n(c[2])) bad.push(`${r.children[0].textContent}: ${c.join(" ")}`); }
        if (isRack) for (const r of t.querySelectorAll("tbody tr.sprow")) {
          const lv = []; let x = r.nextElementSibling; while (x && x.classList.contains("splvl")) { lv.push(x); x = x.nextElementSibling; }
          if (lv.length) for (const k of [0, 1, 2]) if (sumOf(lv, k) !== n(cells(r)[k])) bad.push(`${r.children[0].textContent} levels column ${k + 1}`);
        }
        if (t.classList.contains("spsplit")) { const b = n(document.querySelector("#space .spsize b").textContent); if (sumOf(top, 0) !== b) bad.push(`split ${sumOf(top, 0)} vs building ${b}`); }
      }
      return bad;
    });
    ok("every table on the Space card adds up (totals, a rack's levels, free, the building split)", sums.length === 0, sums.join("; "));
    // Export to Excel on Sam's computer (Ana's first export is offline, below): the Space sheet holds the card's
    // numbers, row for row. Rack 1 is opened, so its levels are on the card too.
    {
      await until(async () => JSON.stringify(await split(P)) === JSON.stringify(wantSplit));
      if ((await P.getAttribute('#space [data-sprack="R1"]', "aria-expanded")) !== "true") await P.click('#space [data-sprack="R1"]');
      const x = await exportXlsx(P), sp = x.sheet("Space"), fmt = n => (typeof n === "number" ? n.toLocaleString("en-US") : String(n)),
        pcText = f => { const p = f * 100; return p > 0 && p < 1 ? "under 1%" : Math.round(p) + "%"; },
        from = title => sp.slice(sp.findIndex(r => r[0] === title && typeof r[1] === "string" && r[1]) + 1).filter((r, i, a) => !a.slice(0, i + 1).some(q => !q.length)); // from a heading row (its other cells are words) to the next blank row
      const sheetSplit = from("The building").slice(0, 5).map(r => `${r[0]} ${fmt(r[1])}`);
      const sheetRacks = from("Rack space").filter(r => r[1] === "All levels" || r[0] === "Total" || r[0] === "Rack 1")
        .map(r => [r[1] === "All levels" || r[0] === "Total" ? r[0] : r[1], ...r.slice(2, 5).map(fmt), pcText(r[5])].join(" | "));
      const cardOthers = await P.evaluate(() => [...document.querySelectorAll("#space .sptenant, #space .spnotuse")].flatMap(t => [...t.querySelectorAll("tbody tr, tfoot tr")].map(r => [...r.children].slice(0, 2).map(c => c.textContent).join(" "))));
      const sheetOthers = [...from("Tenant space"), ...from("Not usable")].map(r => `${r[0]} ${fmt(r[1])}`);
      const card = { split: await split(P), racks: await rackRows(P), others: cardOthers }, sheet = { split: sheetSplit, racks: sheetRacks, others: sheetOthers };
      ok("Export to Excel downloads an .xlsx with an Items sheet, a Space sheet and a Storage sheet", /^warehouse-\d{4}-\d\d-\d\d\.xlsx$/.test(x.name) && x.names.join() === "Items,Space,Storage", `${x.name} ${x.names}`);
      ok("…the Space sheet has the Space card's numbers, row for row (the split, every rack, Rack 1's levels, tenant space, not usable)", JSON.stringify(card) === JSON.stringify(sheet), JSON.stringify({ card, sheet }));
    }
    ok("…and floor space says how much loads use (none on the floor yet)", /Used: 0 sq ft \(0% of the building\), by loads in floor storage/.test(await ana.page.textContent("#space")), await ana.page.textContent("#space"));
    // Ana is on a phone: the card fits, and the rack buttons are big enough for a thumb.
    const fit = await ana.page.evaluate(() => { const W = document.documentElement.clientWidth, c = document.getElementById("spaceCard").getBoundingClientRect(); return { fits: c.right <= W + 1 && document.documentElement.scrollWidth <= W + 1 }; });
    fit.tall = tall44(await tapSizes(ana.page, "#space .sptog"));
    await ana.page.locator("#space .sprack").scrollIntoViewIfNeeded();
    await ana.page.screenshot({ path: SHOTS + "rack-space-phone.png" });
    ok("phone: the Space card with rack space fits the screen; rack buttons are 44 px tall", fit.fits && fit.tall, JSON.stringify(fit));
    await P.locator("#spaceCard").scrollIntoViewIfNeeded();
    await P.screenshot({ path: SHOTS + "rack-space-desktop.png", fullPage: true });
    // BA:3 review: floor storage of awkward shapes keeps its words inside it, on a desktop and a phone (measured on
    // screen, real fonts). One small, one turned thin, one with a very long name, one short and wide, and one drawn
    // wholly over JK, which has no square feet of its own (JK's): it says nothing rather than "0 sq ft".
    const odd = [
      { id: "F2", kind: "floor", name: "Floor storage", code: "B", x: 150, y: 380, w: 40, h: 20 },
      { id: "F3", kind: "floor", name: "By Rack 2", code: "C", x: 270, y: 60, w: 30, h: 160 },
      { id: "F4", kind: "floor", name: "Overflow for the oversize crates from the Harbor Clinic job", code: "D", x: 160, y: 520, w: 120, h: 60 },
      { id: "F5", kind: "floor", name: "Floor storage", code: "E", x: 300, y: 600, w: 250, h: 14 },
      { id: "F6", kind: "floor", name: "On JK", code: "F", x: 580, y: 200, w: 100, h: 60 },
    ];
    await put("meta/layout", { v: 3, items: [...sized, ...odd], rev: 51, updatedBy: "Test", updatedAt: Date.now() });
    const floorFit = p => p.evaluate(() => [...document.querySelectorAll("#planwrap [data-floor]")].map(g => {
      const r = g.querySelector("rect").getBoundingClientRect(), t = [...g.querySelectorAll("text")];
      return { id: g.dataset.floor, words: t.map(e => e.textContent), out: t.filter(e => { const q = e.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5; }).map(e => e.textContent) };
    }));
    for (const [who, page] of [["desktop", P], ["phone", ana.page]]) {
      const got = await until(async () => { const f = await floorFit(page); return f.length === 6 && f; });
      const by = id => (got || []).find(f => f.id === id) || { words: [], out: ["missing"] };
      ok(`${who}: floor storage of any shape keeps its words inside it, and always shows its letter`, !!got && got.every(f => !f.out.length && f.words.some(w => /^Floor [A-F]$/.test(w))), JSON.stringify(got));
      ok(`${who}: …a very long name is cut short; floor storage drawn over a tenant area shows no square feet`, /…$/.test(by("F4").words[0]) && !by("F6").words.some(w => /sq ft/.test(w)) && by("F1").words.includes("about 1,357 sq ft"), JSON.stringify([by("F4"), by("F6"), by("F1")]));
    }
    await ana.page.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-shapes-phone.png" });
    await P.locator("#planwrap").screenshot({ path: SHOTS + "floor-storage-shapes-desktop.png" });
    await put("meta/racks", { racks: base, updatedBy: "Test", updatedAt: Date.now() });
    await put("meta/layout", { v: 3, items: SKETCH, rev: 52, updatedBy: "Test", updatedAt: Date.now() });
    await until(async () => /select the warehouse walls/.test(await ana.page.textContent("#space")));
  }
}

await sectionClean("edit floor plan (admins)");
