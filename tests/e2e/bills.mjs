// Part of the browser test (tests/e2e.mjs): bills.
import { readFileSync } from "node:fs";
import { remove, put, putMany, get, list } from "../seed.mjs";
import { codeFor, toDoc } from "../../src/model.js";
import { readXlsx, values } from "../xlsx-read.mjs";
import { SHOTS, toSettings, toMap, ok, until, search, clearSearch, tapSizes, tall44 } from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= bills (ADR 0027) =================
// Storage by the pound for a made-up customer: a crate billed at its dimensional weight, one at its actual weight, one
// with no weight (dimensional), a box shipped this month (on the bill, its actual weight), a crate shipped last month
// (on last month's bill, not this one's), one with no customer (on none).
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    bills step: " + String(e.message).split("\n")[0]));
  const now = Date.now(), d0 = new Date(now), m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(),
    longAgo = new Date(d0.getFullYear(), d0.getMonth() - 2, 3).getTime(),
    cust = "Billtest Co", crate = (o = {}) => toDoc({ customer: cust, job: "Bill Job", po: "", type: "crate", l: 40, w: 48, h: 50, flag: false, by: "Lee K.", t: longAgo, note: "", addedAt: longAgo, addedBy: "sam@example.com", rack: null, floor: "A", ...o });
  await putMany([
    ["items/bl1", crate({ code: codeFor(9701), weight: 300 })],
    ["items/bl2", crate({ code: codeFor(9702), weight: 700 })],
    ["items/bl3", crate({ code: codeFor(9703) })],
    ["items/bl4", crate({ code: codeFor(9704), weight: 52, l: 24, w: 20, h: 18, floor: null, status: "shipped", shippedAt: Math.max(m0 + 60000, now - 60000), dock: 1 })],
    ["items/bl5", crate({ code: codeFor(9705), floor: null, status: "shipped", shippedAt: m0 - 2 * 864e5, dock: 1 })],
    ["items/bl6", crate({ code: codeFor(9706), customer: "", job: "No Customer Job" })],
  ]);
  await until(() => P.evaluate(() => !!window.__app?.peek?.("bl3")));
  // A worker: no Bills in the account menu, and no Billing card on Settings (Settings itself showing: standard 30).
  await step(() => toSettings(A));
  ok("bills: Ana, a worker, has no Billing card on Settings and no Bills in the account menu",
    (await A.isVisible("#setMain")) && !(await A.isVisible("#billCard")) && (await A.locator("#acctBills").isHidden()));
  await toMap(A);
  // Settings › Billing: the starting values and the worked example.
  await step(() => toSettings(P));
  ok("bills: Settings › Billing shows Sam, an admin, the starting values ($0.05, divisor 194, full month) and the example (495 lb, $24.75)",
    (await P.isVisible("#billCard")) && (await P.inputValue("#billRate")) === "0.05" && (await P.inputValue("#billDivisor")) === "194" && (await P.isChecked('#billForm [name="billPartial"][value="full"]')) && /495 lb.*\$24\.75/.test(await P.textContent("#billEx")),
    await P.textContent("#billEx").catch(() => ""));
  // The Bills page: this month, the placeholder banner, the customer's total.
  await step(() => toMap(P));
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); });
  const row = () => P.locator("#billBody [data-billcust]", { hasText: cust });
  ok("bills: Account menu › Bills opens this month, says the rates are placeholders, and bills Billtest Co $87.10 (24.75 + 35.00 + 24.75 dimensional + 2.60 shipped this month, nothing for the item shipped last month)",
    !!(await until(async () => /\$87\.10/.test(await row().textContent()))) && (await P.isVisible("#billPlaceholder")) && /Open/.test(await P.textContent("#billState")),
    await P.textContent("#billBody").catch(() => ""));
  ok("…and says an item with no customer is on no bill", /no customer \(Not set\)/.test(await P.textContent("#billNoCust").catch(() => "")));
  const billCols = () => P.$$eval("#billBody .bhead span", ss => ss.map(x => x.textContent)).catch(() => []);
  ok("bills: while Storage is the only section, the list has one column, Total (storage), not Storage and Total the same (visual 11)", JSON.stringify(await billCols()) === '["Customer","Total (storage)"]' && (await row().locator(".bc").count()) === 1, JSON.stringify(await billCols()));
  // One customer's bill, line by line.
  await step(() => row().click());
  const body = () => P.textContent("#billBody").catch(() => "");
  ok("bills: the customer's bill shows each item's actual, dimensional and billed weight, and which was used",
    !!(await until(async () => (await P.locator("#billBody .bline[data-billline]").count()) === 4)) &&
      /300 lb.*495 lb.*495 lb\s*dimensional/.test(await P.textContent(`#billBody [data-billline="${codeFor(9701)}"]`)) &&
      /700 lb.*495 lb.*700 lb\s*actual/.test(await P.textContent(`#billBody [data-billline="${codeFor(9702)}"]`)) &&
      /not entered.*495 lb/.test(await P.textContent(`#billBody [data-billline="${codeFor(9703)}"]`)) &&
      /out /.test(await P.textContent(`#billBody [data-billline="${codeFor(9704)}"]`)),
    await body());
  // Add a charge: a wrong amount is refused; what is typed stays while another phone's change redraws the bill.
  await step(() => P.fill("#billAmt", "abc"));
  await step(() => P.locator("#billDesc").pressSequentially("Forklift"));
  await step(() => P.click("#billAddBtn"));
  ok("bills: an amount that isn't one is refused, nothing saved", /Type an amount/.test(await P.textContent("#billAddMsg")) && !(await list("charges")).length);
  await step(() => P.fill("#billAmt", "85"));
  await step(() => P.locator("#billDesc").focus());
  await put("items/bl1", { ...(await get("items/bl1")), weight: 310, t: Date.now() }); // another phone's change
  await until(async () => /310 lb/.test(await body()));
  ok("…another phone's change redraws the bill, and what is typed stays, the cursor in its box (standard 23)",
    /310 lb/.test(await body()) && (await P.inputValue("#billAmt")) === "85" && (await P.inputValue("#billDesc")) === "Forklift" && (await P.evaluate(() => document.activeElement?.id)) === "billDesc");
  await step(() => P.locator("#billDesc").pressSequentially(" and two people for an hour"));
  await step(() => P.click("#billAddBtn"));
  const ch = await until(async () => (await list("charges"))[0]);
  ok("bills: Add charge saves it on the ledger for this month and customer, and the total grows to $172.10",
    ch && ch.cents === 8500 && ch.kind === "manual" && ch.desc === "Forklift and two people for an hour" && ch.customer === cust && ch.by === "Sam R." &&
      !!(await until(async () => /\$172\.10/.test(await P.textContent("#billCustTotal")))),
    JSON.stringify(ch));
  { const ts = await tapSizes(P, "#billBody button, #billAdd input, #billAdd button"); ok("…the page's buttons and boxes are at least 44 px tall", ts.length >= 5 && tall44(ts), JSON.stringify(ts)); }
  await P.evaluate(() => document.getElementById("settings").scrollTo(0, 0)); await P.screenshot({ path: SHOTS + "bills-customer-desktop.png" }).catch(() => {});
  // Download Excel: the customer's sheet, line by line.
  const [dl] = await Promise.all([P.waitForEvent("download", { timeout: 15000 }), P.click('#billBody [data-billfocus="xlsx1"]')]).catch(() => [null]);
  const book = dl ? readXlsx(readFileSync(await dl.path())) : { sheets: [] },
    sh = book.sheets[0] ? values(book.sheets[0]) : [];
  ok("bills: Download Excel gives the customer's bill: each item's weights, the charge, the total",
    book.sheets.length === 1 && sh.some(r => r[0] === codeFor(9703) && r[7] === 495 && r[9] === "Dimensional" && r[13] === 24.75) && sh.some(r => r[1] === "Forklift and two people for an hour" && r[5] === 85) && sh.some(r => r[0] === "Total for " + new Date(m0).toLocaleDateString("en-US", { month: "long", year: "numeric" }) && r.includes(172.1)),
    JSON.stringify(sh.slice(0, 8)));
  await step(() => P.click(`#billBody [data-billremove="${ch?.id}"]`));
  ok("bills: Remove takes the charge off", !!(await until(async () => !(await list("charges")).length && /\$87\.10/.test(await P.textContent("#billCustTotal")))));
  // Supplies (wave 2A): Sam puts a blanket on the price list; Ana, a worker, adds 2 to a load from its pop-up; the bill
  // lists them under Supplies; Ana's Undo takes them off.
  await step(() => P.click("#billPlaceholder [data-billgo]"));
  await step(() => P.click("#supNew"));
  await step(() => P.fill("#supRows .suprow:last-child [data-supname]", "Blanket"));
  await step(() => P.fill("#supRows .suprow:last-child [data-supprice]", "15"));
  await step(() => P.click("#supSave"));
  const sl = await until(async () => (await get("meta/billing"))?.supplies);
  ok("bills: Sam adds Blanket at $15.00 to Settings › Billing's supplies list (and storage stays on the placeholder rates)",
    JSON.stringify(sl) === JSON.stringify([{ name: "Blanket", cents: 1500 }]) && !("divisor" in ((await get("meta/billing")) || {})), JSON.stringify(sl));
  // The loads above were written with no ch (the database's time of the change), so a phone already open never hears
  // them (catch-up sync, ADR 0016): this one is saved again with one, as the app saves.
  await put("items/bl3", { ...(await get("items/bl3")), ch: new Date() });
  await until(() => A.evaluate(() => !!window.__app?.peek?.("bl3")));
  await until(async () => { await search(A, "Bill Job"); return A.isVisible('#rlist [data-item="bl3"]'); });
  await step(async () => { await A.click('#rlist [data-item="bl3"]'); await A.waitForSelector('#floorDlg [data-supitem="bl3"]', { timeout: 5000 }); });
  await step(() => A.click('#floorDlg [data-supitem="bl3"]'));
  ok("bills: Ana's Add supplies says whose bill it goes on", !!(await until(() => A.isVisible("#supply"))) && /Billtest Co's bill/.test(await A.textContent("#supFor")), await A.textContent("#supFor").catch(() => ""));
  { const ts = await tapSizes(A, "#supply button, #supply select, #supply input"); ok("…its buttons and boxes are at least 44 px tall", ts.length >= 3 && tall44(ts), JSON.stringify(ts)); }
  await A.screenshot({ path: SHOTS + "supplies-add-phone.png" }).catch(() => {});
  await step(() => A.fill("#supQty", "2"));
  await step(() => A.click("#supAdd"));
  const sc = await until(async () => (await list("charges")).find(c => c.kind === "supplies"));
  ok("bills: Add to bill saves Blanket × 2, $30.00, on Billtest Co's bill for this month, with the load's label and who added it",
    sc && sc.cents === 3000 && sc.qty === 2 && sc.unit === 1500 && sc.item === codeFor(9703) && sc.by === "Ana T." && sc.customer === cust, JSON.stringify(sc));
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); await row().click(); });
  ok("bills: Sam's bill lists it under Supplies, with the label, and the total grows to $117.10",
    !!(await until(async () => /Blanket × 2/.test(await P.textContent('#billBody [data-billsec="supplies"]').catch(() => "")) && /\$117\.10/.test(await P.textContent("#billCustTotal")))) &&
      (await P.textContent('#billBody [data-billsec="supplies"]')).includes("on " + codeFor(9703).slice(2)),
    await P.textContent('#billBody [data-billsec="supplies"]').catch(() => ""));
  await P.screenshot({ path: SHOTS + "supplies-bill-desktop.png" }).catch(() => {});
  await step(() => A.click('#floorDlg [data-supitem="bl3"]'));
  await A.screenshot({ path: SHOTS + "supplies-undo-phone.png" }).catch(() => {});
  await step(() => A.click("#supRecent [data-supundo]"));
  ok("bills: Ana's Undo takes it off the bill", !!(await until(async () => !(await list("charges")).length && /\$87\.10/.test(await P.textContent("#billCustTotal")))));
  await step(async () => { await A.keyboard.press("Escape"); await A.keyboard.press("Escape"); await clearSearch(A); await toMap(A); });
  // Settings › Billing held open while another admin changes the divisor: saving the rate leaves their divisor (standard 7).
  await step(() => P.click("#billPlaceholder [data-billgo]"));
  await step(() => P.waitForSelector("#billCard", { timeout: 5000 }));
  await step(() => P.fill("#billRate", "0.1"));
  await step(() => P.fill("#bill-out-crate", "7.50"));
  await put("meta/billing", { method: "lb", rates: { lb: 0.05 }, divisor: 166, partial: "full" });
  const followed = !!(await until(async () => (await P.inputValue("#billDivisor")) === "166"));
  await step(() => P.click("#billSave"));
  const bs = await until(async () => { const d = await get("meta/billing"); return d?.rates?.lb === 0.1 && d; });
  ok("bills: saving the rate keeps another admin's newer divisor, and the box followed it while unchanged here (standard 7)", followed && bs && bs.divisor === 166 && bs.partial === "full", JSON.stringify(bs));
  ok("…and saves the crate's out price for handling", bs && bs.handling?.crate?.out === 7.5, JSON.stringify(bs?.handling));
  await P.evaluate(() => document.getElementById("billCard").scrollIntoView()); await P.screenshot({ path: SHOTS + "billing-handling-desktop.png" }).catch(() => {});
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); });
  ok("bills: with saved rates the placeholder note goes, and the bill uses them ($0.10 a lb, divisor 166: 579 lb dimensional)",
    !!(await until(async () => /\$/.test((await row().textContent().catch(() => "")) || "") && !(await P.isVisible("#billPlaceholder")))) && !!(await until(async () => { await row().click().catch(() => {}); return /579 lb/.test(await body()); })),
    await body());
  ok("bills: Handling lists the crate shipped this month at its out price, $7.50", /Handling[\s\S]*\$7\.50/.test(await P.textContent('#billBody [data-billsec="handling"]').catch(() => "")), await body());
  // Last month: ended, not closed. Close it: each customer's bill saved; Reopen deletes them again.
  await step(() => P.click("#billBody [data-billback]"));
  ok("…and the list then has Storage, Handling and Total columns", !!(await until(async () => JSON.stringify(await billCols()) === '["Customer","Storage","Handling","Total"]')), JSON.stringify(await billCols()));
  await step(() => P.click('#billBody [data-billmonth="-1"]'));
  ok("bills: last month says it has ended and isn't closed, with Close and the day to close it by", !!(await until(async () => /Ended, not closed/.test(await P.textContent("#billState")) && (await P.isVisible("#billBody [data-billclose]")) && /Close it by \w+ \d+/.test(await P.textContent("#billDue")))));
  await step(() => P.click("#billBody [data-billclose]"));
  const closed = await until(async () => (await list("bills")).find(b => b.customer === cust));
  ok("bills: Close saves each customer's bill with its lines and the rates used, and the page says Closed",
    closed && closed.sections.storage.lines.length === 5 && closed.sections.storage.rate === 0.1 && closed.sections.handling?.cents === 750 && closed.by === "Sam R." && !!(await until(async () => /Closed/.test(await P.textContent("#billState")))),
    JSON.stringify(closed && { cents: closed.cents, n: closed.sections.storage.lines.length }));
  // Due date and how to pay: one box saved leaves another admin's newer one (standard 7); the closed bill shows the day.
  await step(() => toSettings(P));
  await step(() => P.fill("#billDays", "30"));
  await put("meta/billing", { ...(await get("meta/billing")), pay: "By check" });
  await until(async () => (await P.inputValue("#billPay")) === "By check");
  await step(() => P.click("#billPaySave"));
  const terms = await until(async () => { const d = await get("meta/billing"); return d?.due === 30 && d; });
  ok("bills: Settings › Billing saves the days to pay and keeps another admin's newer how to pay", terms && terms.pay === "By check" && terms.divisor === 166, JSON.stringify(terms));
  await step(async () => { await P.click("#acct"); await P.click("#acctBills"); await P.click('#billBody [data-billmonth="-1"]'); });
  await until(async () => /Closed/.test(await P.textContent("#billState")));
  await step(() => row().click());
  ok("…and the closed bill shows its number, the day it's due and how to pay", !!(await until(async () => /Bill number \d{4}-\w{4} · Due \w+ \d+.*How to pay: By check/s.test(await P.textContent("#billBody")))), await P.textContent("#billNo").catch(() => ""));
  ok("…a closed month's bill can't take a new charge", !!(await until(() => P.isVisible("#billWho"))) && !(await P.isVisible("#billAdd")));
  await step(() => P.click("#billBody [data-billback]"));
  await step(() => P.click('#billBody [data-billreopen=""]'));
  ok("bills: Reopen asks first, saying shipped items over 60 days old drop off", /60 days/.test(await P.textContent("#billReopenAsk").catch(() => "")) && !!(await list("bills")).length);
  await step(() => P.click('#billBody [data-billreopen="yes"]'));
  ok("…and Reopen deletes the saved bills", !!(await until(async () => !(await list("bills")).length && /Ended, not closed/.test(await P.textContent("#billState")))));
  // Screenshots for the PR: the month on a phone (Sam's page made phone-sized), in day lights.
  { const vp = P.viewportSize(); await P.setViewportSize({ width: 390, height: 844 }); await step(() => P.click('#billBody [data-billmonth="1"]')); await P.waitForTimeout(400); await P.screenshot({ path: SHOTS + "bills-month-phone.png" }).catch(() => {}); await step(() => row().click()); await P.waitForTimeout(300); await P.screenshot({ path: SHOTS + "bills-customer-phone.png" }).catch(() => {}); await P.setViewportSize(vp); }
  await step(() => toMap(P));
  // Put back: the starting rates, the test items shipped.
  await remove("meta/billing");
  for (const id of ["bl1", "bl2", "bl3", "bl6"]) await put("items/" + id, { ...(await get("items/" + id)), status: "shipped", floor: null, shippedAt: Date.now(), dock: 1 });
}
await sectionClean("bills (ADR 0027)");
