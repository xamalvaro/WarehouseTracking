// Part of the browser test (tests/e2e.mjs): what a customer sees.
import { remove, put, get, list } from "../seed.mjs";
import { codeFor, BLANK_START } from "../../src/model.js";
import { devices, SHOTS, toSettings, toMap, ok, until, person, tapSizes, tall44, big44 } from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= customer access (CV) =================
// An admin gives a customer contact access in Settings › Customer access; the contact signs in and sees only their
// customer's items (with weight and days stored), read-only, never the map, another customer or who moved what.
{
  const shown = (p, sel) => p.isVisible(sel).catch(() => false);
  const cv = { po: "", rack: null, flag: false, by: "Sam R.", t: Date.now(), addedBy: "sam@example.com", note: "Call Sam before moving", status: "needsSpot" };
  await put("items/cv1", { ...cv, code: codeFor(BLANK_START + 41), customer: "Acme Steel", job: "Riverside Lofts", damage: "Corner crushed", type: "pallet", l: 48, w: 40, h: 50, weight: 640, addedAt: Date.now() - 40 * 864e5 });
  await put("items/cv2", { ...cv, code: codeFor(BLANK_START + 42), customer: "acme  steel", job: "Harbor Point Tower", type: "box", l: 24, w: 18, h: 18, addedAt: Date.now() - 864e5 });
  await put("items/cv3", { ...cv, code: codeFor(BLANK_START + 43), customer: "Cortez Flooring", job: "Oak Street Clinic", type: "crate", l: 96, w: 48, h: 40, weight: 900, addedAt: Date.now() });
  await toSettings(sam.page);
  await until(() => sam.page.evaluate(() => { document.getElementById("cuPick").dispatchEvent(new FocusEvent("focus")); return [...document.querySelectorAll("#cuPick option")].some(o => o.value === "Cortez Flooring"); }));
  ok("customer access: the Customer access card shows on Settings for an admin", await shown(sam.page, "#custCard"));
  await sam.page.focus("#cuPick");
  const pick = await sam.page.evaluate(() => [...document.querySelectorAll("#cuPick option")].map(o => o.value).filter(Boolean));
  const chosen = pick.find(n => /^acme steel$/i.test(n)) || "";
  ok("…its customer list holds the customers with items in the warehouse, names differing only in spaces or capitals once", pick.filter(n => /^acme +steel$/i.test(n)).length === 1 && pick.includes("Cortez Flooring"), JSON.stringify(pick));
  await sam.page.fill("#cuEmail", "dana@example.com");
  await sam.page.selectOption("#cuPick", chosen).catch(() => {});
  await sam.page.click("#cuAdd");
  const link = await until(() => get("customers/dana@example.com"));
  ok("customer access: Give access saves the contact with the customer chosen", !!link && link.name === chosen, JSON.stringify(link));
  const view = await until(async () => { const v = link && (await get("views/" + link.view)); return v && v.count > 0 && v; });
  ok("…and that customer's list is saved for them", !!view && view.name === chosen);
  ok("…which holds the item rows only, no one who moved them and no place", !!view && view.items.every(r => !("by" in r) && !("rack" in r) && !("hist" in r)) && !/@example\.com/.test(JSON.stringify(view)));
  { const ts = await tapSizes(sam.page, "#custCard button, #custCard a.btn"); ok("customer access: its buttons are at least 44 px tall", tall44(ts) && ts.length >= 3, JSON.stringify(ts)); }
  {
    // Send invite (8A): by each contact, an email to them saying which customer's goods they can see.
    const h = await until(() => sam.page.getAttribute('#cuRows [data-cu="dana@example.com"] a[data-inv]', "href").catch(() => "")), u = h ? new URL(h) : null;
    ok("customer access: Send invite by the contact opens an email to them about their customer's goods, with the map's address (8A)",
      !!u && u.pathname === "dana@example.com" && (u.searchParams.get("body") || "").includes(`see ${chosen}'s goods`) && (u.searchParams.get("body") || "").includes(new URL(sam.page.url()).origin + "/"), h);
  }
  {
    // Email them drop-offs (DR:3): ticked from the start, and an admin's untick is there after a reload. On a phone of
    // its own: a reload starts Sam's from what it saved, which the parts after this don't expect.
    const A = await person("sam@example.com", "Sam Rivera");
    await toSettings(A.page);
    const box = '#cuRows [data-cu="dana@example.com"] input', was = (await until(() => A.page.$(box))) && await A.page.isChecked(box).catch(() => null);
    await A.page.click('#cuRows [data-cu="dana@example.com"] .chk').catch(() => {});
    const saved = !!(await until(async () => (await get("customers/dana@example.com")).emailDrops === false));
    await A.page.locator("#custCard").screenshot({ path: SHOTS + "customer-access-tick.png" }).catch(() => {});
    { const ts = await tapSizes(A.page, "#cuRows .chk"); ok("customer access: Email them drop-offs is at least 44 px tall", ts.length >= 1 && tall44(ts), JSON.stringify(ts)); }
    await A.page.reload();
    await toSettings(A.page);
    await until(() => A.page.$(box));
    ok("customer access: Email them drop-offs starts ticked; an admin unticks it and it stays so after a reload (DR:3)", was === true && saved && (await A.page.isChecked(box).catch(() => null)) === false, `${was} ${saved}`);
    await A.ctx.close();
  }
  await toMap(sam.page);

  // The contact signs in on a phone: their page, not the map.
  const all = await list("items"), fold = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const mine = all.filter(i => fold(i.customer) === fold(chosen) && !i.shippedAt),
    theirsOnly = [...new Set(all.filter(i => fold(i.customer) !== fold(chosen)).map(i => i.job))].filter(j => j && !mine.some(m => m.job === j));
  // Who to contact (8A): the same Settings › Company line as the not-authorized page.
  const coWas = await get("meta/company");
  await put("meta/company", { ...coWas, contact: "Maria L., maria@example.com" });
  const cu = await person(null, null, { ...devices["iPhone 13"] }, { signIn: false });
  await cu.page.evaluate(() => window.__testSignIn("dana@example.com", "Dana Ruiz"));
  const opened = await cu.page.waitForFunction(() => window.__customer && window.__customer.ready && document.querySelector("#cuList li, #cuNone"), null, { timeout: 20000 }).then(() => true).catch(() => false);
  ok("customer access: the contact signs in and gets their customer's page", opened && /\S/.test(await cu.page.textContent("#cuName").catch(() => "")) && !(await shown(cu.page, "#scanTop")) && !(await shown(cu.page, "#q")));
  const pg = await cu.page.evaluate(() => ({ n: document.querySelectorAll(".culist li").length, text: document.getElementById("cust")?.innerText || "", tiles: document.getElementById("cuTiles")?.innerText || "" })).catch(() => ({ n: -1, text: "", tiles: "" }));
  ok("…with every item of that customer, as the report counts them", pg.n === Math.min(mine.length, 3000) && pg.tiles.includes(String(mine.length)), `${pg.n} rows, ${mine.length} in the database`);
  ok("…and weight shown (a total, and lbs or a dash on each item)", /Weight/.test(pg.tiles) && /lbs|—/.test(pg.text));
  ok("…and nothing of any other customer", theirsOnly.length > 0 && !theirsOnly.some(j => pg.text.includes(j)), theirsOnly.filter(j => pg.text.includes(j)).slice(0, 3).join(", "));
  ok("…and nobody's email or name from the warehouse, and no notes", !/sam@example|ana@example|Sam R|Ana T|Call Sam/.test(pg.text));
  ok("…an item still needing a spot shows Not put away yet", /Not put away yet/.test(pg.text));
  ok("…an item damaged on arrival says so, with what was damaged (7A)", /Damaged on arrival: Corner crushed/.test(pg.text));
  { const ts = await tapSizes(cu.page, "#cuNow .cutools button, #cuNow .cutools input, #cust .cuwho button, #cuLegal a"); ok("customer access: the customer page's buttons and box are at least 44 px tall on a phone", tall44(ts), JSON.stringify(ts)); }
  ok("customer access: the customer page links to the Terms of service and Privacy policy", (await shown(cu.page, '#cuLegal a[href="/terms.html"]')) && (await shown(cu.page, '#cuLegal a[href="/privacy.html"]')));
  ok("customer access: the customer page fits a phone's width", await cu.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  ok("customer access: the page says who to contact, as an admin saved it in Settings › Company (8A)", !!(await until(async () => (await shown(cu.page, "#cuContact")) && (await cu.page.textContent("#cuContact")) === "Questions? Contact Maria L., maria@example.com.")), await cu.page.textContent("#cuContact").catch(() => ""));
  if (coWas) await put("meta/company", coWas); else await remove("meta/company");
  await cu.page.screenshot({ path: SHOTS + "customer-phone.png" });
  // Search: finds by job; nothing of anyone else even when searched for.
  if (mine[0]) await cu.page.fill("#cuQ", mine[0].job);
  ok("customer access: search finds their item by job", !!mine[0] && (await cu.page.textContent("#cuList")).includes(mine[0].job));
  const ask = async q => { await cu.page.fill("#cuQ", ""); await cu.page.locator("#cuQ").pressSequentially(q); return cu.page.textContent("#cuList"); };
  ok("customer access: …and asked as a question", !!mine[0] && !/Nothing matches/.test(await ask(`Where is ${mine[0].job}?`)) && (await cu.page.textContent("#cuList li")).includes(mine[0].job));
  if (theirsOnly[0]) await cu.page.fill("#cuQ", theirsOnly[0]);
  ok("…and another customer's job finds nothing", !!theirsOnly[0] && /Nothing matches/.test(await cu.page.textContent("#cuList")));
  ok("…nor asked as a question", !!theirsOnly[0] && /Nothing matches/.test(await ask(`Where is ${theirsOnly[0]}?`)));
  // Customer requests (CR, ADR 0020): the contact ticks two items and sends them with a note; a worker sees it at the
  // top of the pick list and adds it; the items are on the list "Requested by" the customer; the contact sees it.
  await cu.page.fill("#cuQ", "");
  const plWas = await get("meta/picklist");
  const ticks = (await cu.page.$$eval(".culist [data-tick]", xs => xs.map(x => x.dataset.tick))).slice(0, 2);
  for (const c of ticks) await cu.page.click(`.culist .cutick:has([data-tick="${c}"])`);
  await cu.page.fill("#cuNote", "Monday morning please");
  await cu.page.locator("#cuAsk").screenshot({ path: SHOTS + "customer-send-bar-phone.png" });
  { const ts = await tapSizes(cu.page, ".culist .cutick, #cuAsk button, #cuAsk input, #cuAll"); ok("customer requests: the ticks, Tick all shown and the send bar are at least 44 px on a phone", ts.length >= 5 && tall44(ts) && big44(ts.filter(t => t.what === "cutick")), JSON.stringify(ts)); }
  await cu.page.click("#cuSend");
  const sent = await until(async () => (await list("requests")).find(r => r.view === link.view));
  ok("customer requests: ticking two items and Send request saves one request with them and the note, from the contact",
    !!sent && ticks.length === 2 && JSON.stringify([...sent.codes].sort()) === JSON.stringify([...ticks].sort()) && sent.note === "Monday morning please" && sent.by === "dana@example.com" && sent.status === "open", JSON.stringify(sent));
  ok("…and both show Requested on their page, under Your requests too, with no tick left to send again",
    !!(await until(() => cu.page.evaluate(t => t.every(c => !document.querySelector(`[data-tick="${c}"]`) && /Requested/.test(document.querySelector(`.culist li[data-code="${c}"]`)?.innerText || "")) && /Requested/.test(document.getElementById("cuReqs").innerText) && document.getElementById("cuAsk").hidden, ticks))));
  { const rq = await cu.page.textContent("#cuReqList li").catch(() => "");
    ok("customer requests (UX 12): the request under Your requests lists both items by label and job, and says what comes next", ticks.length === 2 && ticks.every(c => { const m = mine.find(x => x.code === c); return !!m && rq.includes(`${c.slice(2)} · ${m.job}`); }) && /add these to their next pick list/.test(rq), rq); }
  await toMap(ana.page);
  ok("customer requests: a worker's Pick list button says a request came in", !!(await until(async () => /1 request/.test(await ana.page.textContent("#pickOv")))));
  await ana.page.click("#pickOv"); // the overview's own request line went in UI review R1: the button's count says it
  ok("…and the pick list shows it at the top: who, the note and both items", !!(await until(async () => { const t = await ana.page.textContent("#pickBody .reqs").catch(() => ""); return new RegExp(`${chosen}\\s*asked for 2 items`, "i").test(t) && t.includes("Monday morning please") && ticks.every(c => t.includes(c.slice(2))); })));
  await ana.page.click('#pickBody [data-rq="add"]');
  const ids = mine.filter(m => ticks.includes(m.code)).map(m => m.id);
  ok("customer requests: Add to pick list puts both items on the shared list, each Requested by the customer",
    !!(await until(async () => { const d = await get("meta/picklist"); return d && ids.every(id => d.ids.includes(id) && d.asked && d.asked[id] === chosen + "\nMonday morning please"); })), JSON.stringify(await get("meta/picklist")));
  ok("…shown on the list with the tag, and the request marked added (not who did it: the customer reads it)",
    (await ana.page.locator("#pickBody .ctlist .reqtag").count()) === 2 && (await ana.page.locator("#pickBody .ctlist .reqsaid").allTextContents()).join() === "“Monday morning please”,“Monday morning please”" && !(await shown(ana.page, "#pickBody .reqs")) && !!(await until(async () => { const r = await get("requests/" + sent.id); return r && r.status === "added" && !("doneBy" in r); })));
  await ana.page.locator("#pick").screenshot({ path: SHOTS + "pick-list-note-phone.png" }).catch(() => {});
  const printed = await ana.page.evaluate(() => window.__printed || 0);
  await ana.page.click('#pickBody [data-pk="print"]');
  ok("customer requests: the printed pick list says who asked and their note",
    !!(await until(() => ana.page.evaluate(([n, t]) => (window.__printed || 0) > n && window.__printedHtml.includes(t), [printed, `Requested by ${chosen}: “Monday morning please”`]))));
  const tagOf = c => cu.page.evaluate(c => document.querySelector(`.culist li[data-code="${c}"] .cureq`)?.textContent || "", c);
  ok("…and the contact's page says Accepted, and On the pick list on both items",
    !!(await until(async () => /Accepted/.test(await cu.page.textContent("#cuReqs")) && (await tagOf(ticks[0])) === "On the pick list" && (await tagOf(ticks[1])) === "On the pick list")));
  // QA wave 3: an item staff take off the list stops saying On the pick list (its row says, not the request), and can
  // be asked for again; the other still says it.
  await ana.page.click(`#pickBody [data-pk="rm"][data-id="${ids[0]}"]`).catch(() => {});
  ok("customer requests: an item taken off the pick list stops saying On the pick list on the contact's page, and can be ticked again",
    !!(await until(async () => (await tagOf(ticks[0])) === "" && (await cu.page.$(`.culist [data-tick="${ticks[0]}"]`)) !== null)) && (await tagOf(ticks[1])) === "On the pick list");
  { const rq = await cu.page.textContent("#cuReqList li").catch(() => "");
    ok("customer requests: …and their request says which item isn't on the pick list now", /1 of 2 items isn't on .* pick list now/.test(rq) && (await cu.page.locator("#cuReqList li .cureqits .cutag").count()) === 1 && (await cu.page.textContent("#cuReqList .cureqits li:has(.cutag)")).includes(ticks[0].slice(2)), rq); }
  await cu.page.locator("#cuReqs").screenshot({ path: SHOTS + "request-item-off-phone.png" }).catch(() => {});
  // A request whose items have all shipped since: Mark as already shipped (not only Dismiss), and the customer sees it.
  const gone = codeFor(BLANK_START + 44);
  await put("items/cv4", { ...cv, code: gone, customer: chosen, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10, addedAt: Date.now() - 864e5, status: "shipped", shippedAt: Date.now() });
  await put("requests/crShip", { view: link.view, name: chosen, by: "dana@example.com", codes: [gone], note: "", status: "open", at: new Date() });
  const shipBtn = await until(() => shown(ana.page, '#pickBody [data-rq="shipped"]'));
  ok("customer requests: a request whose items have all shipped offers Mark as already shipped instead of Add to pick list",
    !!shipBtn && !(await shown(ana.page, '#pickBody .req:has([data-rq="shipped"]) [data-rq="add"]')) && /Already shipped/.test(await ana.page.textContent("#pickBody .reqs")));
  await ana.page.locator('#pickBody .req:has([data-rq="shipped"])').screenshot({ path: SHOTS + "request-already-shipped.png" }).catch(() => {});
  await ana.page.click('#pickBody [data-rq="shipped"]').catch(() => {});
  ok("…which marks it shipped, and the customer sees Already shipped",
    !!(await until(async () => (await get("requests/crShip"))?.status === "shipped")) && !!(await until(async () => /Already shipped/.test(await cu.page.textContent("#cuReqs")))));
  await cu.page.locator("#cuReqs").screenshot({ path: SHOTS + "customer-requests-phone.png" }).catch(() => {});
  // Dismiss is asked once more; the customer then sees Not taken.
  await put("requests/crDis", { view: link.view, name: chosen, by: "dana@example.com", codes: [ticks[0]], note: "", status: "open", at: new Date() });
  await until(() => shown(ana.page, '#pickBody [data-rq="ask"]'));
  { const ts = await tapSizes(ana.page, "#pickBody .req button"); ok("customer requests: a request's buttons on the pick list are at least 44 px tall", ts.length >= 2 && tall44(ts), JSON.stringify(ts)); }
  await ana.page.click('#pickBody [data-rq="ask"]');
  const asked = await shown(ana.page, '#pickBody [data-rq="dismiss"]') && (await get("requests/crDis")).status === "open";
  await ana.page.click('#pickBody [data-rq="dismiss"]').catch(() => {});
  ok("customer requests: Dismiss asks once more, then marks it dismissed, and the customer sees Not taken",
    asked && !!(await until(async () => (await get("requests/crDis"))?.status === "dismissed")) && !!(await until(async () => /Not taken/.test(await cu.page.textContent("#cuReqs")))));
  // An accepted request says once its items have shipped, from the customer's copies of the shipping record.
  {
    const two = [codeFor(BLANK_START + 46), codeFor(BLANK_START + 47)], said = () => cu.page.textContent("#cuReqList li:first-child").catch(() => "");
    const ship = (id, code) => put(`views/${link.view}/shipped/${id}`, { at: Date.now(), dock: 2, items: [{ code, job: "Left Job", type: "box", l: 10, w: 10, h: 10 }], saved: new Date() });
    await put("requests/crLeft", { view: link.view, name: chosen, by: "dana@example.com", codes: two, note: "", status: "added", at: new Date() });
    await ship("csReqA", two[0]);
    ok("customer requests: an accepted request with one of two items shipped says 1 of 2 shipped, and points to Shipped",
      !!(await until(async () => /1 of 2 shipped/.test(await said()) && /under Shipped|see Shipped/i.test(await said()))), await said());
    await ship("csReqB", two[1]);
    ok("customer requests: …and once both have shipped it says Shipped, not Accepted",
      !!(await until(async () => (await cu.page.textContent("#cuReqList li:first-child .cust-shipped").catch(() => "")) === "Shipped")) && !/Accepted/.test(await said()), await said());
    await cu.page.locator("#cuReqs").screenshot({ path: SHOTS + "request-shipped-phone.png" }).catch(() => {});
    for (const id of ["csReqA", "csReqB"]) await remove(`views/${link.view}/shipped/${id}`);
    await remove("requests/crLeft");
  }
  await ana.page.click('#pick [data-close="pick"]');
  await put("meta/picklist", plWas || { ids: [], picked: [] });
  // Shipped history (6B): the Shipped tab lists their customer's copies of the shipping record, newest first: when,
  // dock, packing slip, the items; never who shipped or where from. (The emulator test saves them through a worker's ship.)
  const leftCode = codeFor(BLANK_START + 45);
  await put("shipments/csOld", { at: Date.now() - 40 * 864e5, dock: 1, by: "Sam R.", email: "sam@example.com", customer: chosen, view: link.view, items: [{ id: "x", code: gone, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10, from: "Floor A" }], saved: new Date() });
  await put(`views/${link.view}/shipped/csOld`, { at: Date.now() - 40 * 864e5, dock: 1, slip: "PS-20261107-002", items: [{ code: gone, job: "Shipped Job", type: "box", l: 10, w: 10, h: 10 }], saved: new Date() });
  await cu.page.click("#cuTabShip");
  ok("shipped history: the Shipped tab lists a shipment: when, which dock, how many and its packing slip number",
    !!(await until(async () => { const t = await cu.page.textContent("#cuShipList").catch(() => ""); return /Dock 1 · 1 item/.test(t) && t.includes("PS-20261107-002") && t.includes("Shipped Job") && t.includes(gone.slice(2)); })) && (await shown(cu.page, "#cuShip")) && !(await shown(cu.page, "#cuNow")));
  await put("shipments/csNew", { at: Date.now(), dock: 3, by: "Ana T.", email: "ana@example.com", customer: chosen, view: link.view, items: [{ id: "y", code: leftCode, job: "Riverside Lofts", type: "pallet", l: 48, w: 40, h: 50, weight: 640, c1: "BOL-9", from: "Aisle A" }], saved: new Date() });
  await put(`views/${link.view}/shipped/csNew`, { at: Date.now(), dock: 3, items: [{ code: leftCode, job: "Riverside Lofts", type: "pallet", l: 48, w: 40, h: 50, weight: 640 }], drops: [{ key: "k", at: Date.now(), codes: [leftCode] }], saved: new Date() });
  ok("…a new shipment shows at the top while the page is open, and nothing says who shipped it or where from",
    !!(await until(async () => /Dock 3/.test(await cu.page.textContent("#cuShipList .cushp:first-child").catch(() => "")))) && !/Sam R|Ana T|@example|Aisle A|Floor A|BOL-9/.test(await cu.page.textContent("#cuShip")));
  ok("shipped history: a shipment dropped off says when, one that wasn't says nothing (DR:3)", (await cu.page.locator("#cuShipList .cudrop").allTextContents()).join().match(/^✓ Dropped off today \d+:\d\d [AP]M$/) !== null, (await cu.page.locator("#cuShipList .cudrop").allTextContents()).join());
  await cu.page.fill("#cuSQ", gone.slice(2));
  ok("shipped history: searching a label keeps only the shipment it left in", (await cu.page.locator("#cuShipList .cushp").count()) === 1 && /Dock 1/.test(await cu.page.textContent("#cuShipList")));
  await cu.page.fill("#cuSQ", "");
  { const ts = await tapSizes(cu.page, "#cust .cutabs button, #cuShip input"); ok("shipped history: the tabs and the search box are at least 44 px tall on a phone", ts.length >= 3 && tall44(ts), JSON.stringify(ts)); }
  ok("shipped history: the Shipped tab fits a phone's width", await cu.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  await cu.page.screenshot({ path: SHOTS + "customer-shipped-phone.png", fullPage: true }).catch(() => {});
  { const vp = cu.page.viewportSize(); await cu.page.setViewportSize({ width: 1280, height: 900 }); await cu.page.locator("#cuShip").screenshot({ path: SHOTS + "customer-shipped-desktop.png" }).catch(() => {}); await cu.page.setViewportSize(vp); }
  // Saved values show as the words they are: one of each kind (an id, a size, a count), looked at by an admin and the
  // customer. Looked for in the page itself, not by running, so the browser rules can't hide a screen that forgot esc().
  {
    const ODD = 'x"><i class="oddvalue">odd', seen = p => p.evaluate(() => document.querySelectorAll(".oddvalue").length).catch(() => -1),
      row = { code: gone, job: "Shipped Job", type: "box", l: ODD, w: 10, h: 10 }, cBefore = await get("meta/counts"), id = "items/" + encodeURIComponent(ODD),
      said = [];
    await put(`views/${link.view}/shipped/csOld`, { at: Date.now() - 40 * 864e5, dock: 1, items: [row], saved: new Date() });
    await put("shipments/csOld", { at: Date.now() - 40 * 864e5, dock: 1, by: "Sam R.", email: "sam@example.com", customer: chosen, view: link.view, items: [{ id: "x", ...row }], saved: new Date() });
    await put("meta/counts", { faces: { ...(cBefore?.faces || {}), "F-OTHER": { t: 1, found: ODD, total: ODD, missing: ODD, extra: ODD } } });
    await put(id, { ...cv, code: codeFor(BLANK_START + 48), customer: chosen, job: "Odd Job", type: "box", l: 10, w: 10, h: 10, addedAt: Date.now() });
    const size = await until(async () => /oddvalue/.test(await cu.page.textContent("#cuShipList")));
    said.push(["customer, Shipped", !!size, await seen(cu.page)]);
    const spot = await until(async () => /Odd Job/.test(await sam.page.textContent("#nsList")));
    said.push(["admin, Needs a spot", !!spot, await seen(sam.page)]);
    await sam.page.click("#countOv");
    said.push(["admin, Last counts", !!(await until(async () => /On the floor – other.* of .* found/.test(await sam.page.textContent("#countBody")))), await seen(sam.page)]);
    await sam.page.click('#count [data-close="count"]');
    await sam.page.click("#acct");
    await sam.page.click("#acctShip");
    said.push(["admin, Shipped", !!(await until(async () => /oddvalue/.test(await sam.page.textContent("#shipList")))), await seen(sam.page)]);
    await sam.page.click("#shipBack");
    ok("saved values: an id, a size and a count with odd characters show as text, for an admin and a customer", said.every(([, there, n]) => there && n === 0), JSON.stringify(said));
    await remove(id);
    if (cBefore) await put("meta/counts", cBefore); else await remove("meta/counts");
  }
  await cu.page.click("#cuTabNow");
  ok("…and In storage brings their list back", (await shown(cu.page, "#cuNow")) && !(await shown(cu.page, "#cuShip")));
  // Access taken away while the page is open: it goes, and they land on the not-authorized page.
  await toSettings(sam.page);
  await until(() => sam.page.$('#cuRows [data-cu="dana@example.com"] [data-cuact="remove"]'));
  await sam.page.click('#cuRows [data-cu="dana@example.com"] [data-cuact="remove"]').catch(() => {});
  await sam.page.click('#cuRows [data-cuact="yes"]').catch(() => {});
  ok("customer access: Remove takes the contact off", !!(await until(async () => (await get("customers/dana@example.com")) === null)));
  ok("…and their open page goes to the not-authorized page", !!(await cu.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  for (const id of ["cv1", "cv2", "cv3", "cv4"]) await remove("items/" + id).catch(() => {});
  for (const id of ["csOld", "csNew"]) { await remove(`views/${link.view}/shipped/${id}`).catch(() => {}); await remove("shipments/" + id).catch(() => {}); }
  ok("customer access: no errors on the customer's phone", !cu.errors.filter(e => !/status of 403 .* @ http:\/\/127\.0\.0\.1:8080\/|permission-denied|Missing or insufficient permissions/.test(e)).length, cu.errors.slice(0, 3).join(" | "));
  await cu.ctx.close();
}
await sectionClean("customer access (CV)");
