// Part of the browser test (tests/e2e.mjs): a rack's bays and their levels, and what you track.
import { put, putMany, get } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import {
  SHOTS, toSettings, toScanInfo, toMap, ok, until, editDetails, typeCode, openScan, closeScan, search, clearSearch,
} from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= bays (4A): an admin sets a rack's bay length =================
{
  const P = sam.page, T0 = Date.now(), F = "#side .rackform";
  const step = f => f().catch(e => console.log("    bays step: " + String(e.message).split("\n")[0]));
  const rackMsg = () => P.textContent(`${F} .rackmsg`).catch(() => "");
  const bayNow = async () => (await get("meta/racks"))?.racks?.R1?.bay;
  // A box from 120 to 160 in on Aisle A's Bottom level: across an upright at 142 or 150 in, inside a 96 in section.
  await put("items/bayX", toDoc({ customer: "Test Builders", job: "Bay Straddler", po: "", type: "box", l: 40, w: 40, h: 30, rack: "R1", side: "e", level: "bottom", at: 120, flag: false, by: "Lee K.", t: T0, note: "", code: codeFor(9870), addedAt: T0, addedBy: "sam@example.com" }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("bayX")));
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.fill(`${F} [name="bay"]`, "142"));
  ok("bays: the form says what a bay length makes of the rack as it's typed", /bays of 142 in/.test(await P.textContent(`${F} .bayw`).catch(() => "")));
  await step(() => P.click(`${F} button[type="submit"]`));
  ok("bays: a bay length that puts an upright through an item names it and saves nothing", !!(await until(async () => /items? would cross an upright: /.test(await rackMsg()))) && !(await bayNow()), await rackMsg());
  // Standard 24: the box changed after the warning, Save anyway warns again and saves nothing.
  await step(() => P.fill(`${F} [name="bay"]`, "150"));
  await step(() => P.click(`${F} [data-rk="bayok"]`));
  await P.waitForTimeout(600);
  ok("…Save anyway after the box was changed warns again, saving nothing", /cross an upright/.test(await rackMsg()) && !(await bayNow()), await rackMsg());
  await step(() => P.fill(`${F} [name="bay"]`, "142"));
  await step(() => P.click(`${F} button[type="submit"]`));
  await until(() => P.$(`${F} [data-rk="bayok"]`));
  await step(() => P.click(`${F} [data-rk="bayok"]`));
  ok("bays: Save anyway saves the bay length", !!(await until(async () => (await bayNow()) === 142)));
  const len = (await get("meta/racks"))?.racks?.R1?.len;
  const posts = await P.evaluate(() => [...document.querySelectorAll("#scroller .e-post")].map(p => +p.getAttribute("x")).sort((a, b) => a - b));
  const gap = (posts[1] - posts[0]) / (posts[posts.length - 1] - posts[0]);
  ok("bays: the aisle draws an upright every bay", posts.length === Math.ceil(len / 142) + 1 && Math.abs(gap - 142 / len) < 0.002, JSON.stringify([len, posts.length, gap]));
  await step(() => toMap(P));
  await search(P, "Bay Straddler");
  await step(() => P.click('#res [data-item="bayX"]'));
  ok("bays: the item across an upright is marked", !!(await until(async () => /Crosses an upright/.test(await P.textContent("#side")))), await P.textContent("#side").catch(() => ""));
  await clearSearch(P);
  // Labels: one per bay and level, R-A1-01 on; an old 8 ft section label is refused as out of date.
  await step(() => toScanInfo(P));
  await step(() => P.selectOption("#labWhat", "rack"));
  await step(() => P.selectOption("#labFace", "R1e"));
  const labs = await P.evaluate(() => [...document.querySelectorAll("#pgwrap .lab")].map(l => [l.dataset.code, l.textContent]));
  ok("bays: rack labels are one per bay and level, starting R-", labs.length && labs.every(([c]) => /^R-A\d-\d\d$/.test(c)) && labs.some(([c, t]) => c === "R-A1-01" && t.includes(`Bay 1 of ${Math.ceil(len / 142)}`)), JSON.stringify(labs.slice(0, 2)));
  await step(() => toMap(P));
  await step(() => openScan(P));
  await step(() => typeCode(P, "L-A1-02"));
  ok("bays: scanning an old section label says it's out of date", !!(await until(async () => /out of date/.test(await P.textContent("#scan")))), await P.textContent("#scan"));
  await step(() => closeScan(P));
  // Put back: no bay length, so nothing after this section sees bays; the box goes.
  await put("meta/racks", { ...(await get("meta/racks")), racks: { ...(await get("meta/racks")).racks, R1: (({ bay, ...r }) => r)((await get("meta/racks")).racks.R1) } });
  await put("items/bayX", toDoc({ ...(await get("items/bayX")), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("bays (4A)");
// ================= levels per bay (4A, part 2): one bay of a rack gets its own levels =================
{
  const P = sam.page, T0 = Date.now(), F = "#side .rackform";
  const step = f => f().catch(e => console.log("    bay levels step: " + String(e.message).split("\n")[0]));
  const rackMsg = () => P.textContent(`${F} .rackmsg`).catch(() => "");
  const R1 = async () => (await get("meta/racks"))?.racks?.R1;
  // Rack 1 in 142 in bays; bay 3 is 284 to 426 in. A box on its Bottom level, and one needing a spot.
  const rk = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...rk, R1: { ...rk.R1, bay: 142 } }, updatedBy: "Lee K.", updatedAt: Date.now() });
  const box = { customer: "Test Builders", po: "", type: "box", l: 40, w: 40, h: 30, flag: false, by: "Lee K.", t: T0, note: "", addedAt: T0, addedBy: "sam@example.com" };
  await putMany([
    ["items/blvBottom", toDoc({ ...box, job: "Bay Bottom", rack: "R1", side: "e", level: "bottom", at: 290, code: codeFor(9790) })],
    ["items/blvNew", { ...box, job: "Bay Spare", rack: null, status: "needsSpot", code: codeFor(9791) }],
  ]);
  await until(() => P.evaluate(() => !!window.__app?.peek?.("blvNew") && !!window.__app?.peek?.("blvBottom")));
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.selectOption(`${F} [name="lvfor"]`, "3"));
  await step(() => P.click(`${F} [data-rk="ownlv"]`));
  ok("bay levels: Give Bay 3 its own levels starts from the rack's", (await P.inputValue(`${F} [name="n0"]`).catch(() => "")) === "Bottom" && /Bay 3's levels/.test(await P.textContent(F)));
  await step(() => P.fill(`${F} [name="c0"]`, "140"));
  await step(() => P.click(`${F} [data-rk="addlvl"]`));
  await step(() => P.click(`${F} [data-rk="rmlvl"][data-i="0"]`));
  ok("bay levels: removing a bay's level with an item on it is refused", /Move the \d+ items? off the Bottom level of Bay 3 first/.test(await rackMsg()) && (await P.inputValue(`${F} [name="n0"]`)) === "Bottom", await rackMsg());
  await step(() => P.click(`${F} button[type="submit"]`));
  const b3 = await until(async () => (await R1())?.bayLevels?.["3"]);
  const newId = b3 && b3[3]?.id;
  ok("bay levels: saved in meta/racks as bay 3's own, the rack's own levels unchanged", !!b3 && b3.length === 4 && b3[0].clear === 140 && b3[0].id === "bottom" && b3[3].name === "Level 4" && (await R1()).levels.length === 3 && (await R1()).levels[0].clear !== 140, JSON.stringify(await R1()));
  // Drawn with its own beams, its levels named inside it and seen (standard 21).
  const drawn = await P.evaluate(() => {
    const bay = document.querySelector('#scroller .e-ownbay[data-bay="3"]')?.getBoundingClientRect(),
      words = [...document.querySelectorAll("#scroller .e-ownlv")].map(t => ({ t: t.textContent, r: t.getBoundingClientRect() }));
    return { bay: !!bay, words: words.map(w => w.t), inside: !!bay && words.length > 0 && words.every(({ r }) => r.left >= bay.left && r.right <= bay.right && r.top >= bay.top && r.bottom <= bay.bottom) };
  });
  ok("bay levels: the aisle draws bay 3 with its own levels, named inside it", drawn.bay && drawn.inside && drawn.words.includes("Bottom ≤140 in") && drawn.words.includes("Level 4 ≤60 in"), JSON.stringify(drawn));
  // Labels: bay 3 has a level 4, bay 4 doesn't.
  await step(() => toScanInfo(P));
  await step(() => P.selectOption("#labWhat", "rack"));
  await step(() => P.selectOption("#labFace", "R1e"));
  const labs = await P.evaluate(() => Object.fromEntries([...document.querySelectorAll("#pgwrap .lab")].map(l => [l.dataset.code, l.querySelector(".big").textContent])));
  ok("bay levels: labels name each bay's own levels (R-A4-03 is bay 3's Level 4; bay 2 has no level 4)", labs["R-A4-03"] === "Level 4" && labs["R-A3-02"] === "Top" && !labs["R-A4-02"], JSON.stringify([labs["R-A4-03"], labs["R-A3-02"], labs["R-A4-02"]]));
  // An item put on bay 3's Level 4 through the scan screen.
  await step(() => toMap(P));
  await step(() => openScan(P));
  await step(() => typeCode(P, codeFor(9791)));
  await step(() => typeCode(P, "R-A4-03"));
  const placed = await until(async () => { const d = await get("items/blvNew"); return d?.status === "stored" && d; });
  ok("bay levels: an item scanned onto bay 3's own level is stored on it, in bay 3", !!placed && placed.level === newId && placed.at >= 284 && placed.at + 40 <= 426, JSON.stringify(placed));
  await step(() => closeScan(P));
  // Use every bay's levels is refused while an item is on a level only bay 3 has.
  await step(() => P.evaluate(() => document.querySelector('#fill [data-face="R1e"]').click()));
  await step(() => P.waitForSelector("#av:not([hidden])"));
  await step(() => P.click("#editRack"));
  await step(() => P.click(`${F} [data-rk="pickbay"][data-n="3"]`));
  await step(() => P.click(`${F} [data-rk="stdlv"]`));
  ok("bay levels: Use every bay's levels is refused while an item is on a level only that bay has", /Move the 1 item off Bay 3's level 4 first/.test(await rackMsg()) && !!(await P.$(`${F} [name="n3"]`)), await rackMsg());
  // Standard 7: another admin gives bay 5 its own levels while this form is open; saving bay 3 keeps theirs.
  const now = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...now, R1: { ...now.R1, bayLevels: { ...now.R1.bayLevels, 5: [{ id: "bottom", name: "Bottom", clear: 120 }] } } }, updatedBy: "Lee K.", updatedAt: Date.now() });
  await until(() => P.evaluate(() => !!document.querySelector('#scroller .e-ownbay[data-bay="5"]')));
  await step(() => P.fill(`${F} [name="n3"]`, "Spare"));
  await step(() => P.click(`${F} button[type="submit"]`));
  const both = await until(async () => { const r = await R1(); return r?.bayLevels?.["3"]?.[3]?.name === "Spare" && r; });
  ok("bay levels: a form open before another admin saved bay 5's levels keeps them when it saves bay 3", !!both && both.bayLevels["5"]?.[0]?.clear === 120, JSON.stringify(both && both.bayLevels));
  // The raised map (3D): rack 1 stands as tall as its tallest bay, bay 3 (bay 5 is lower), with the bays' own beams.
  const r1 = await R1(), sum = l => l.reduce((n, x) => n + x.clear, 0), wantLy = -0.17 * Math.max(sum(r1.levels), ...Object.values(r1.bayLevels).map(sum));
  if (await P.isVisible("#av")) await step(() => P.click("#back"));
  const raised = await until(() => P.evaluate(() => {
    // The side's corners: floor at the near end first, its top at the near end last; the drop between is its height.
    const pts = document.querySelector('#planwrap [data-raised="R1"] .p-rside')?.getAttribute("points").split(" ").map(q => +q.split(",")[1]);
    const beams = document.querySelectorAll('#planwrap [data-raised="R1"] .p-beam').length;
    return pts && beams > 2 && { ly: pts[3] - pts[0], beams };
  }));
  ok("bay levels: the raised map stands rack 1 as tall as bay 3 and draws bay 3's own beams", !!raised && Math.abs(raised.ly - wantLy) < 0.2 && raised.beams > 2, JSON.stringify({ raised, wantLy }));
  // Put back: no bay length or bay levels; the boxes go.
  const end = (await get("meta/racks")).racks;
  await put("meta/racks", { racks: { ...end, R1: (({ bay, bayLevels, ...r }) => r)(end.R1) }, updatedBy: "Lee K.", updatedAt: Date.now() });
  for (const id of ["blvBottom", "blvNew"]) await put("items/" + id, toDoc({ ...(await get("items/" + id)), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("levels per bay (4A)");
// ================= what you track (wave 5): PO and Item # on or off, and the company's own fields =================
{
  const P = sam.page, A = ana.page, T0 = Date.now();
  const step = f => f().catch(e => console.log("    what you track step: " + String(e.message).split("\n")[0]));
  const msg = () => P.textContent("#trackMsg").catch(() => "");
  await put("items/wyt", toDoc({ customer: "Test Builders", job: "Track Job", po: "PO-9", itemNo: "77", type: "box", l: 30, w: 30, h: 30, flag: false, by: "Lee K.", t: T0, note: "", addedAt: T0, addedBy: "sam@example.com", rack: "R2", side: "w", level: "bottom", at: 400, code: codeFor(9795) }));
  await until(() => P.evaluate(() => !!window.__app?.peek?.("wyt")));
  await step(() => toSettings(P));
  ok("what you track: the card shows on Settings for an admin, PO and Item # ticked", (await P.isVisible("#setMain")) && (await P.isVisible("#trackCard")) && (await P.isChecked('#trackBox [data-tk="po"]').catch(() => false)) && (await P.isChecked('#trackBox [data-tk="itemNo"]').catch(() => false)));
  // PO off, BOL added: the name box is typed into a letter at a time (standard 16).
  await step(() => P.uncheck('#trackBox [data-tk="po"]'));
  await step(() => P.click("#trackBox [data-tkadd]"));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().pressSequentially("Job"));
  await step(() => P.click("#trackSave"));
  ok("what you track: a field named Job is refused, nothing saved", /Every item already has a Job/.test(await msg()) && !(await get("meta/company"))?.fields, await msg());
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().fill(""));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").last().pressSequentially("BOL"));
  await P.locator("#trackCard").screenshot({ path: SHOTS + "what-you-track-card.png" }).catch(() => {});
  await step(() => P.click("#trackSave"));
  const saved = await until(async () => (await get("meta/company"))?.fields);
  ok("what you track: Save saves PO off and BOL as the first own field", saved?.po === false && saved.itemNo === true && JSON.stringify(saved.own?.map(f => [f.id, f.name, f.on])) === JSON.stringify([["c1", "BOL", true]]) && /Saved/.test(await msg()), JSON.stringify(saved) + " " + await msg());
  await P.screenshot({ path: SHOTS + "what-you-track-desktop.png" });
  // Edit details shows BOL, not PO; a BOL saved there is found by search on the other phone.
  await step(() => toMap(P));
  await step(() => search(P, "Track Job"));
  await step(() => P.click('#res [data-item="wyt"]'));
  await step(() => P.waitForSelector('#side [data-act="move"]'));
  ok("what you track: the item's details show Item # but no PO once it is off", await P.evaluate(() => { const t = document.querySelector("#side").innerText; return /Item #\s+77/.test(t) && !/\bPO\b/.test(t); }), await P.innerText("#side").catch(() => ""));
  await step(() => editDetails(P));
  ok("what you track: Edit details has a BOL box and no PO box", (await P.locator('#detForm [name="c1"]').count()) === 1 && !(await P.locator('#detForm [name="po"]').count()) && /BOL \(optional\)/.test(await P.textContent("#detForm").catch(() => "")));
  await step(() => P.locator('#detForm [name="c1"]').pressSequentially("BOL-5521"));
  await P.locator("#side").screenshot({ path: SHOTS + "what-you-track-edit-details.png" }).catch(() => {});
  // Standard 7: another admin turns PO back on while this form (drawn without a PO box) is open: saving keeps the PO.
  await put("meta/company", { ...(await get("meta/company")), fields: { po: true, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }] } });
  await until(() => P.evaluate(() => !!document.querySelector('#trackBox [data-tk="po"]')?.checked));
  await step(() => P.click('#detForm button[type="submit"]'));
  const withBol = await until(async () => { const d = await get("items/wyt"); return d?.c1 === "BOL-5521" && d; });
  ok("what you track: a BOL typed in Edit details is saved, the PO it had kept though PO was turned on meanwhile", !!withBol && withBol.po === "PO-9" && withBol.hist?.at(-1)?.what === "BOL", JSON.stringify(withBol));
  ok("what you track: the other phone finds the item by its BOL", !!(await until(async () => /Track Job/.test(await search(A, "BOL-5521")))));
  await clearSearch(A);
  // Emptying it in Edit details removes it from the database (keepsOwn lets only that through).
  await step(() => editDetails(P));
  await step(() => P.fill('#detForm [name="c1"]', ""));
  await step(() => P.click('#detForm button[type="submit"]'));
  ok("what you track: emptying BOL in Edit details removes it", !!(await until(async () => { const d = await get("items/wyt"); return d && !("c1" in d) && d.hist?.at(-1)?.cleared?.[0] === "c1"; })), JSON.stringify(await get("items/wyt")));
  // A field an item holds can't be removed in Settings, only unticked.
  await put("items/wyt", { ...(await get("items/wyt")), c1: "BOL-7" });
  await until(() => P.evaluate(() => window.__app?.peek?.("wyt")?.c1 === "BOL-7"));
  await step(() => toSettings(P));
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").first().fill(""));
  await step(() => P.click("#trackSave"));
  ok("what you track: a field an item holds can't be removed; it says to untick it", /1 item has a BOL, so it can't be removed\. Untick it/.test(await msg()) && (await get("meta/company")).fields.own.length === 1, await msg());
  // Standard 7 and 23: another admin's save while this card is unchanged redraws it; once changed here it stays.
  await step(() => P.locator("#trackBox .tkrow [data-tkname]").first().fill("BOL"));
  await put("meta/company", { ...(await get("meta/company")), fields: { po: false, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }, { id: "c2", name: "Seal #", on: true }] } });
  ok("what you track: another admin's save shows on the card while it is unchanged here", !!(await until(async () => (await P.locator("#trackBox .tkrow").count()) === 2)));
  // Put back: PO and Item # on, no own fields; the item shipped.
  await put("meta/company", (({ fields, ...c }) => c)(await get("meta/company")));
  await put("items/wyt", toDoc({ ...(await get("items/wyt")), shippedAt: Date.now(), dock: 1 }));
}
await sectionClean("what you track (wave 5)");
