// Part of the browser test (tests/e2e.mjs): first-time tours, and errors on phones reaching Alvaro.
import { allow, disallow } from "../seed.mjs";
import { devices, ok, until, person, tapSizes, tall44 } from "./tools.mjs";
import { sectionClean } from "./start.mjs";

// ================= first-time tours (TR, src/tour.js) =================
// The first time someone opens the map on a phone or computer, a tour: a worker's daily work, an admin's then the admin
// part. Seen is kept on that phone (Alvaro's pick), so a reload doesn't show it again; Help › Tours plays it again.
{
  const step = f => f().catch(e => console.log("    tour step: " + String(e.message).split("\n")[0]));
  const card = p => p.waitForSelector("#tourCard:not([hidden])", { timeout: 8000 }).then(() => true).catch(() => false);
  const title = p => p.evaluate(() => document.getElementById("tourTitle")?.textContent || "");
  // The ring is showing and sits on the first showing element of sel.
  const ringOn = (p, sel) => p.evaluate(sel => {
    const r = document.querySelector(".tourring"), el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length);
    if (!r || r.hidden || !el) return false;
    const a = r.getBoundingClientRect(), b = el.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2 && b.width > 0;
  }, sel);
  const press = (p, what) => p.click(`#tourCard [data-tour="${what}"]`);
  await allow("tia@example.com");
  await allow("ada@example.com", { admin: true });

  // A worker, on a phone: the tour shows by itself, eight stops with no admin one, the ring on Scan at stop 2.
  const W = await person("tia@example.com", "Tia Worker", { ...devices["Pixel 7"] }, { tour: true });
  let shown = false, scanRing = false, stops = [], tags = 0, sizes = [];
  await step(async () => {
    shown = (await card(W.page)) && /^Hi Tia, welcome/.test(await title(W.page));
    sizes = await tapSizes(W.page, "#tourCard .btn");
    await press(W.page, "next");
    scanRing = await ringOn(W.page, "#scanFab");
    stops.push(await title(W.page));
    for (let k = 0; k < 10 && (await W.page.locator('#tourCard [data-tour="next"]').count()); k++) {
      tags += await W.page.locator("#tourCard .ttag").count();
      await press(W.page, "next");
      stops.push(await title(W.page));
    }
    tags += await W.page.locator("#tourCard .ttag").count();
    await press(W.page, "end");
  });
  ok("tours: a worker's first visit shows the tour by itself: a welcome and 3 stops, none for admins, the ring on Scan, buttons 44 px", shown && scanRing && stops.length === 3 && stops[0] === "Scan does most of the work" && stops[1] === "Find any item" && stops[2] === "Pick and ship" && tags === 0 && sizes.length >= 2 && tall44(sizes), JSON.stringify({ shown, scanRing, stops, tags, sizes }));
  // Seen on this phone: a reload shows no tour. Help › Tours (Help showing, standard 30): no admin part for a worker,
  // and Take the tour plays it again over the map.
  let again = true, helpOk = false, replay = false;
  await step(async () => {
    await W.page.reload();
    await W.page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
    await W.page.waitForTimeout(3500);
    again = await W.page.isVisible("#tourCard");
    await W.page.click("#acct"); await W.page.click("#acctHelp");
    helpOk = (await W.page.isVisible("#tourAll")) && !(await W.page.isVisible("#tourAdmin")) && !(await W.page.isVisible("#support"));
    await W.page.click("#tourAll");
    replay = (await card(W.page)) && (await W.page.isHidden("#settings")) && /^Hi Tia/.test(await title(W.page));
  });
  ok("tours: …not again after a reload; Help › Take the tour plays it again over the map, with no admin part and no Contact support for a worker", !again && helpOk && replay, JSON.stringify({ again, helpOk, replay }));
  ok("no errors in the console (tours, worker)", W.errors.length === 0, W.errors.slice(0, 3).join(" | "));
  await W.ctx.close();

  // An admin, on a computer: Just the admin part, Edit floor plan, Bills in the account menu, then People on Settings.
  // Esc there ends only the tour: Settings stays (standard 31).
  const A = await person("ada@example.com", "Ada Admin", {}, { tour: true });
  let a = {};
  await step(async () => {
    a.shown = await card(A.page);
    await press(A.page, "adminpart");
    a.intro = await title(A.page);
    await press(A.page, "next");
    a.edit = await ringOn(A.page, "#editPlan");
    await press(A.page, "next");
    a.bills = (await A.page.isVisible("#acctMenu")) && (await ringOn(A.page, "#acctBills"));
    await press(A.page, "next");
    a.people = (await A.page.isVisible("#setMain")) && (await A.page.isHidden("#acctMenu")) && (await ringOn(A.page, "#peopleCard"));
    await A.page.keyboard.press("Escape");
    await A.page.waitForTimeout(300);
    a.esc = (await A.page.locator("#tourCard").count()) === 0 && (await A.page.isVisible("#setMain"));
  });
  ok("tours: an admin's Just the admin part rings Edit floor plan, Bills in the menu and People on Settings; Esc ends only the tour", a.shown && a.intro === "Now what only admins can do" && a.edit && a.bills && a.people && a.esc, JSON.stringify(a));
  ok("no errors in the console (tours, admin)", A.errors.length === 0, A.errors.slice(0, 3).join(" | "));
  await A.ctx.close();
  await disallow("tia@example.com");
  await disallow("ada@example.com");
}

await sectionClean("first-time tours (TR)");
// ================= errors on phones reach Alvaro (src/errors.js, docs/error-alerts.md) =================
// The server part isn't running here: its reportError is answered by the test, which keeps what each call sent.
{
  await allow("eve@example.com");
  const v = await person("eve@example.com", "Eve Test");
  const got = [];
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
  await v.page.route("**/reportError", r => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    got.push(JSON.parse(r.request().postData() || "{}").data);
    r.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: '{"result":{"ok":true}}' });
  });
  // Thrown twice from the same place in the page's own script, as an app bug in a loop would.
  // (A file of the site's, not written into the page: the browser policy stops those.)
  await v.page.route("**/boom.js?*", r => r.fulfill({ contentType: "text/javascript", body: `for (let i = 0; i < 2; i++) setTimeout(() => { throw new Error(${JSON.stringify(decodeURIComponent(r.request().url().split("?")[1]))}); });` }));
  const boom = msg => v.page.evaluate(m => { const s = document.createElement("script"); s.src = "/boom.js?" + encodeURIComponent(m); document.body.append(s); }, msg);
  await boom("Test error one");
  await until(() => got.length, 5000);
  await v.page.waitForTimeout(500);
  ok("errors: an error the app didn't catch is sent to the server once, with what it says and where, and no email", got.length === 1 && got[0].message === "Test error one" && got[0].page === "/" && /Test error one/.test(got[0].stack) && !JSON.stringify(got).includes("example.com"), JSON.stringify(got).slice(0, 300));
  await v.ctx.setOffline(true);
  await boom("Test error two");
  await v.page.waitForTimeout(800);
  const whileOff = got.length;
  await v.ctx.setOffline(false);
  await until(() => got.length > 1, 5000);
  ok("errors: one that happens offline is kept on the phone and sent once it's back online", whileOff === 1 && got.length === 2 && got[1].message === "Test error two" && got[1].online === false, `${whileOff} then ${JSON.stringify(got.slice(1)).slice(0, 200)}`);
  await v.ctx.close();
  await disallow("eve@example.com");
}

await sectionClean("errors on phones");
