// A trip sent to a driver (DR:1) in real browsers against the Firebase emulators: staff send a saved plan from a computer,
// a driver who isn't signed in opens the link on a phone, and each sees what the other does. The sums are
// tests/trips.test.js; who may read and write what is tests/emulator.test.js.
// Run with:  npm run test:driver      Screenshots go to test-results/.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, put, putMany, get, list } from "./seed.mjs";
import { codeFor } from "../src/model.js";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)),
  PORT = 4334,
  BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../test-results/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 10000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };
const text = (p, sel) => p.evaluate(s => document.querySelector(s).textContent.replace(/\s+/g, " ").trim(), sel);
const says = (p, sel, re, ms) => until(async () => re.test(await text(p, sel)), ms);

// Three stops of two crates each, by job, and one whose name would be a picture if it weren't escaped.
const JOBS = ["Acme Steel", "Harbor Library", "Bluebird <img src=x> Interiors"];
const ITEMS = JOBS.flatMap((job, s) => [0, 1].map(n => [`items/dr${s}${n}`, { code: codeFor(9100 + s * 2 + n), customer: "Test Builders", job, po: "", type: "crate", l: 48, w: 40, h: 40, weight: 500, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", status: "stored" }]));

const browser = await chromium.launch(), errors = [];
const watch = (page, who) => page.on("pageerror", e => errors.push(`${who}: ${e.message}`));
const phone = o => browser.newContext({ ...devices["Pixel 7"], colorScheme: "light", ...o });
// The driver's page: what it shows, a press (a second tap within 0.4 s is ignored, so it waits), and what is wrong with its size.
const page1 = p => text(p, "#main");
const tap = async (p, sel) => { await p.waitForTimeout(450); await p.click(sel); };
const press = (p, what) => tap(p, `[data-do="${what}"]`);
const wrongSize = p => p.evaluate(() => ({
  small: [...document.querySelectorAll("button, input")].filter(b => b.checkVisibility() && b.getBoundingClientRect().height < 43.5).map(b => b.textContent || b.id),
  wide: document.documentElement.scrollWidth > innerWidth,
  off: [...document.querySelectorAll("button")].filter(b => b.checkVisibility() && (b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > innerWidth)).map(b => b.textContent),
}));
const goodSize = s => !s.small.length && !s.wide && !s.off.length;

try {
  await clearAll();
  await clearAuth();
  await allow("ana@example.com");
  await putMany(ITEMS);
  await put("meta/company", { name: "Sample Storage Co", theme: "teal" });

  // ---- a worker plans a truck and sends it ----
  const sCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "dark" });
  await sCtx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE.slice(0, -1) });
  const S = await sCtx.newPage(), asked = { no: false, last: "" };
  watch(S, "staff");
  S.on("dialog", async d => { asked.last = d.message(); await asked.meanwhile?.(); return asked.no ? d.dismiss() : d.accept(); });
  await S.goto(BASE);
  await S.waitForFunction(() => window.__testSignIn);
  await S.evaluate(() => window.__testSignIn("ana@example.com", "Ana Torres"));
  await S.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await S.click("#pickOv");
  for (const j of ["Acme Steel", "Harbor Library", JOBS[2]]) { await S.fill("#pickIn", j); await S.click('#pickAdd [type="submit"]'); }
  await until(async () => (await get("meta/picklist"))?.ids?.length === 6);
  await S.click('[data-pk="truck"]');
  await S.click("#tkFlat");
  await S.click("#tkTripBtn");
  ok("Send to driver on a plan that isn't saved: it says to save it first, and nothing is sent", /Save the plan first/.test(await text(S, "#toast")) && !(await list("trips")).length, await text(S, "#toast"));
  await S.click("#tkSave");
  await S.fill("#tkNameIn", "Thursday, north route");
  await S.keyboard.press("Enter");
  await until(async () => (await list("plans")).length === 1);
  await until(async () => { await S.click("#tkTripBtn"); return (await until(() => S.isVisible("#tkTrip"), 3000)) || null; });
  await S.click("#tkTripShare");
  const link = await S.evaluate(() => navigator.clipboard.readText()), id1 = link.split("#")[1];
  const rows = () => text(S, "#tkTripStops");
  ok("Saved and sent: a code, a link to share and the three stops, none done", (await S.isVisible("#tkTripQr svg")) && new RegExp(`^${BASE}driver/#[0-9A-Za-z]{22}$`).test(link) && /Acme Steel ?2 items ?Not yet.*Harbor Library ?2 items ?Not yet.*Bluebird <img src=x> Interiors ?2 items ?Not yet/.test(await rows()), link + (await rows()));
  await S.screenshot({ path: SHOTS + "driver-staff-send.png" });

  await S.setViewportSize({ width: 320, height: 640 });
  await S.click("#tkTripShare");
  await S.waitForTimeout(300);
  // The message is there, and on none of the buttons (Share link was under it).
  const covered = await S.evaluate(() => {
    const t = document.querySelector("#toast"), a = t.getBoundingClientRect();
    if (t.hidden) return ["no message"];
    return [...document.querySelectorAll("#tkTrip button, #truck .dclose")].filter(b => { const r = b.getBoundingClientRect(); return b.checkVisibility() && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; }).map(b => b.textContent);
  });
  const staffSmall = () => S.evaluate(() => [...document.querySelectorAll("#truck button")].filter(b => b.checkVisibility()).map(b => [b.textContent.trim(), b.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.left < 0 || r.right > innerWidth).map(([t]) => t));
  const small = await staffSmall();
  await S.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await S.screenshot({ path: SHOTS + "driver-staff-phone.png" });
  ok("…on a 320 px phone too: every button at least 44 px and on screen, none under the message", (await S.isVisible("#tkTripQr svg")) && !small.length && !covered.length, [...small, ...covered].join());
  await S.setViewportSize({ width: 1280, height: 860 });

  // ---- the driver, who isn't signed in ----
  const dCtx = await phone(), D = await dCtx.newPage(), files = [];
  watch(D, "driver");
  D.on("request", r => files.push(new URL(r.url()).pathname));
  await D.goto(link);
  await says(D, "#main", /Drop-off done/);
  ok("The driver's page opens with no sign-in: the company, the plan, the first stop, how many items, and the next", (await text(D, "#head")) === "Sample Storage CoThursday, north routeStop 1 of 3" + "Back" && /^Dropping off at ?Acme Steel ?2 items ?Drop-off done ?Report a delay ?Next: Harbor Library, 2 items$/.test(await page1(D)) && (await D.getAttribute("html", "data-theme")) === "teal", (await text(D, "#head")) + " / " + (await page1(D)));
  ok("…and it brings none of the map: not its code, its styles or its 3D", files.some(f => /\/assets\/driver-/.test(f)) && !files.some(f => /\/assets\/(main|app|three|floor3d|truck3d|jsQR)-/.test(f)), files.join());
  await D.evaluate(() => document.fonts.ready);
  await D.screenshot({ path: SHOTS + "driver-phone-1-stop.png" });
  const sizes = {};
  for (const [w, h] of [[320, 568], [863, 360], [412, 839]]) { await D.setViewportSize({ width: w, height: h }); sizes[w] = await wrongSize(D); sizes[w].big = await D.evaluate(() => { const b = document.querySelector(".big").getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }); if (w !== 412) await D.screenshot({ path: SHOTS + `driver-phone-${w}.png` }); }
  ok("…at 320 px, sideways and upright: every button at least 44 px, nothing cut off, the big button all on screen", Object.values(sizes).every(s => goodSize(s) && s.big), JSON.stringify(sizes));

  // ---- another order ----
  await press(D, "pick");
  const picks = await page1(D);
  await tap(D, '[data-stop="2"]');
  ok("The stops can be done in another order, and a name with code in it is only a name", /Which stop are you at\? ?Acme Steel.*Harbor Library.*Bluebird/.test(picks) && /Bluebird <img src=x> Interiors/.test(await page1(D)) && !(await D.$("#main img")) && (await text(D, "#count")) === "Stop 3 of 3", picks + (await page1(D)));
  await press(D, "pick");
  await tap(D, '[data-stop="0"]');

  // ---- done, undone, done again ----
  await D.waitForTimeout(450);
  await D.locator('[data-do="done"]').dblclick();
  const seen = !!(await says(S, "#tkTripStops", /Acme Steel ?2 items ?Done \d+:\d\d [AP]M/));
  ok("Drop-off done, tapped twice as thumbs do: counted once, and the office sees it with the time", seen && /^Acme Steel is done ?\d+:\d\d [AP]M\. The warehouse can see it now\. ?Undo, pressed by mistake ?Next stop ?Harbor Library ?2 items ?Go to next stop$/.test(await page1(D)) && (await text(D, "#count")) === "1 of 3 done", (await page1(D)) + (await rows()));
  await D.screenshot({ path: SHOTS + "driver-phone-2-done.png" });
  await press(D, "undo");
  const undone = !!(await says(S, "#tkTripStops", /Acme Steel ?2 items ?Not yet/));
  ok("Undo takes it back, for the office too", undone && /Dropping off at ?Acme Steel/.test(await page1(D)), await rows());
  await press(D, "done");
  await says(D, "#main", /can see it now/);
  await D.evaluate(() => { const n = Date.now; window.__put = () => (Date.now = n); Date.now = () => n() + 61000; });
  ok("…and is there for 1 minute only", !!(await until(async () => !(await D.isVisible('[data-do="undo"]')))) && /Go to next stop/.test(await page1(D)), await page1(D));
  // The next tap comes after the phone's clock was set back a minute: it must still count.
  await press(D, "next");
  await D.evaluate(() => window.__put());

  // ---- a delay ----
  await press(D, "late");
  await D.waitForTimeout(450);
  await D.click('[data-pick="min"][data-v="60"]');
  await D.fill("#note", "<b>I-10</b> is shut");
  await D.click('#lateForm [type="submit"]');
  const why = await text(D, "#lateMsg");
  // The signal goes, but the phone still says it is online: the form stays, and what was typed.
  await D.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true });
    new MutationObserver(() => (window.__lost ||= !document.querySelector("#note"))).observe(document.querySelector("#main"), { childList: true });
  });
  await dCtx.setOffline(true);
  const weak = !!(await until(() => D.isVisible("#signal"), 20000));
  ok("Signal lost while the phone says it is online: it says so, and the half-filled delay stays on screen", weak && !(await D.evaluate(() => window.__lost)) && (await D.inputValue("#note")) === "<b>I-10</b> is shut", `${weak} ${await page1(D)}`);
  await dCtx.setOffline(false);
  await until(() => D.isHidden("#signal"), 40000);
  await D.evaluate(() => delete navigator.onLine);
  await D.click('[data-pick="why"][data-v="traffic"]');
  const lateSize = await wrongSize(D);
  await D.screenshot({ path: SHOTS + "driver-phone-3-delay.png" });
  ok("A delay needs how late and why; the note typed stays, and it says who sees it", why === "Tap why." && goodSize(lateSize) && (await D.inputValue("#note")) === "<b>I-10</b> is shut" && /This goes to Sample Storage Co only\./.test(await page1(D)), why + JSON.stringify(lateSize));
  await D.click('#lateForm [type="submit"]');
  ok("…sent: the office sees how late, why and the note as typed, and the driver sees what they said", !!(await says(S, "#tkTripStops", /Harbor Library ?Traffic · <b>I-10<\/b> is shut · said \d+:\d\d [AP]M ?1 hour late/)) && !(await S.$("#tkTripStops small b")) && !!(await says(D, "#main", /1 hour late · Traffic · <b>I-10<\/b> is shut ?The warehouse can see it now\./)), (await rows()) + (await page1(D)));
  await S.screenshot({ path: SHOTS + "driver-staff-trip.png" });
  await S.click('#truck [data-close="truck"]');
  await S.click('#pick [data-close="pick"]');
  const lateSays = await text(S, "#lateCard");
  await S.screenshot({ path: SHOTS + "driver-staff-late.png" });
  await S.click("#late button", { timeout: 5000 }).catch(() => {});
  ok("The overview says who is running late, how late and why, and a tap opens This trip", /^Drivers running late ?Harbor Library · 1 hour late ?Traffic · <b>I-10<\/b> is shut · said \d+:\d\d [AP]M · Thursday, north route$/.test(lateSays) && !!(await until(() => S.isVisible("#tkTripQr svg"))) && /1 hour late/.test(await rows()), lateSays);

  // ---- the plan changes, and changes back ----
  const news = () => text(S, "#tkTripSay");
  const before = await news();
  await S.click('#tkTrip [data-tkclose]');
  await S.click('[data-tmove="1"][aria-label^="Move Harbor Library"]');
  await S.click("#tkSave");
  await S.click("#tkTripBtn");
  const after = await news(), offers = await S.isVisible("#tkTripNew");
  // The driver marks a stop done while staff are asked if they are sure.
  asked.meanwhile = () => put(`trips/${id1}/marks/2`, { done: Date.now(), late: null, at: new Date() });
  // The save just before may still be on its way, and then a press only says to save first: pressed again until it is in.
  await until(async () => {
    await S.evaluate(() => (document.querySelector("#toast").textContent = ""));
    await S.click("#tkTripNew");
    await says(S, "#toast", /./);
    return !/Save the plan first/.test(await text(S, "#toast"));
  });
  ok("A stop marked done just as New link is pressed: no new link, or that stop would be sent again", !!(await says(S, "#toast", /The driver just marked a stop done/)) && (await list("trips")).length === 1, await text(S, "#toast"));
  asked.meanwhile = null;
  await put(`trips/${id1}/marks/2`, { done: null, late: null, at: new Date() });
  await says(S, "#tkTripStops", /Bluebird.*Not yet$/);
  await S.click('#tkTrip [data-tkclose]');
  await S.click('[data-tmove="-1"][aria-label^="Move Harbor Library"]');
  await S.click("#tkSave");
  await S.click("#tkTripBtn");
  ok("The plan's stops are changed: it says the driver has the ones from before, with New link, until they are put back", !/has changed/.test(before) && /^The plan has changed\. The driver still has the stops from before\./.test(after) && offers && !/has changed/.test(await news()) && !(await S.isVisible("#tkTripNew")), [before, after, await news()].join(" / "));
  await S.click("#tkPlansBtn");
  await S.click('[data-tplan="delete"]');
  ok("…and a plan whose link works can't be deleted: nobody could turn it off", /Turn off link/.test(await text(S, "#toast")) && (await list("plans")).length === 1, await text(S, "#toast"));

  // ---- everything ships, as it will have by the time the driver presses anything ----
  const ship = async path => put(path, { ...(await get(path)), status: "shipped", rack: null, shippedAt: Date.now(), ch: new Date() });
  for (const [path] of ITEMS.slice(0, -1)) await ship(path);
  await until(async () => /^\d of 1/.test(await text(S, "#tkTiles")));
  await S.click("#tkTripBtn");
  const oneShort = !!(await says(S, "#tkTripSay", /^1 item on the driver's link hasn't shipped \(Bluebird <img src=x> Interiors\)\. If the truck has left, make a new link\./));
  ok("The truck shipped without an item: This trip says which stop is short, and offers a new link", oneShort && (await S.isVisible("#tkTripNew")), await news());
  await S.screenshot({ path: SHOTS + "driver-staff-short.png" });
  await ship(ITEMS.at(-1)[0]);
  await until(async () => /^0/.test(await text(S, "#tkTiles")));
  ok("Every item has shipped and left the plan: This trip is as it was, and isn't called changed", (await S.isVisible("#tkTrip")) && /Acme Steel.*Done .*Harbor Library.*1 hour late/.test(await rows()) && !/has changed|hasn't shipped/.test(await news()) && !(await S.isVisible("#tkTripNew")), (await text(S, "#tkTiles")) + (await rows()) + (await news()));

  // ---- no signal: pressed, reloaded, and sent when it is back ----
  await until(() => D.evaluate(async () => !!(await navigator.serviceWorker.getRegistration("/driver/"))?.active && (await caches.keys()).some(k => /^driver-/.test(k))));
  await dCtx.setOffline(true);
  await press(D, "done");
  ok("With no signal: it says it is saved on this phone, and nothing says the warehouse has it", !!(await says(D, "#main", /^Saved on this phone ?Harbor Library, done at \d+:\d\d [AP]M\. It sends by itself when signal is back\. Keep this page open\./)) && (await D.isVisible("#signal")) && !/can see it/.test(await page1(D)), await page1(D));
  await D.screenshot({ path: SHOTS + "driver-phone-4-no-signal.png" });
  await D.reload();
  ok("…the page opened again with no signal shows the same", !!(await says(D, "#main", /^Saved on this phone ?Harbor Library, done at/)) && (await text(D, "#count")) === "2 of 3 done" && /1 hour late/.test(await rows()), (await page1(D)) + (await rows()));
  await dCtx.setOffline(false);
  ok("…and signal back, it sends by itself: the office sees it, and the page says so", !!(await says(S, "#tkTripStops", /Harbor Library ?2 items ?Done/, 40000)) && !!(await says(D, "#main", /Harbor Library is done ?\d+:\d\d [AP]M\. The warehouse can see it now\./)) && (await D.isHidden("#signal")), (await page1(D)) + (await rows()));

  // ---- staff mark a stop not done, for a press the driver didn't undo (DR:2) ----
  const ask = sel => S.click(`#tkTripStops li:has-text("${sel}") [data-tundo]`), sentence = () => text(S, "#tkTripAsk");
  await ask("Harbor Library");
  const question = await sentence();
  await S.setViewportSize({ width: 320, height: 640 });
  const tight = await staffSmall();
  await S.locator("#tkTripAskNo").scrollIntoViewIfNeeded();
  await S.waitForTimeout(300);
  await S.screenshot({ path: SHOTS + "driver-staff-not-done-phone.png" });
  await S.setViewportSize({ width: 1280, height: 860 });
  await S.locator("#tkTripAskNo").scrollIntoViewIfNeeded();
  await S.screenshot({ path: SHOTS + "driver-staff-not-done.png" });
  await S.click("#tkTripAskNo");
  ok("Mark not done asks first, on a 320 px phone too; Cancel leaves the stop done, the cursor back on its button", question === "Mark Harbor Library not done?The driver sees it as a stop left to do.Mark not doneCancel" && !tight.length && (await S.isHidden("#tkTripAsk")) && (await S.evaluate(() => document.activeElement.ariaLabel)) === "Mark Harbor Library not done" && (await get(`trips/${id1}/marks/1`)).done !== null, question + tight.join());
  await ask("Harbor Library");
  const was = await get(`trips/${id1}/marks/1`);
  // Its customer is emailed while the question is open (DR:3): what the server part saves, as it saves it.
  const sentAt = Date.UTC(2026, 11, 20, 22, 16);
  await put(`trips/${id1}/staff/told`, { total: 0, waits: 1, stops: { 1: { customers: { "c-acme-steel-x": { name: "Acme Steel", items: 2, sent: 1, done: was.at, at: sentAt, to: ["a", "b"], bad: ["b"] } } } } });
  const saysMail = !!(await says(S, "#tkTripAsk", /Acme Steel was emailed Dec 20, (2026, )?\d+:16 [AP]M\. They get an email saying it was a mistake\./));
  await S.click("#tkTripAskGo");
  ok("Mark not done says when the stop's customer was emailed and that they get a correction; emailed since it was asked: it asks again", saysMail && !!(await says(S, "#tkTripAsk", /This changed since you were asked\. Acme Steel was emailed/)) && (await get(`trips/${id1}/marks/1`)).done !== null, await sentence());
  await S.screenshot({ path: SHOTS + "driver-staff-not-done-emailed.png" });
  await S.click("#tkTripAskNo");
  await ask("Harbor Library");
  await put(`trips/${id1}/marks/1`, { ...was, done: Date.now() + 60000, at: new Date(Date.now() + 1000) });
  await S.waitForTimeout(1000);
  await S.click("#tkTripAskGo");
  const again = !!(await says(S, "#tkTripAsk", /The driver changed it since you were asked: done \d+:\d\d [AP]M\./)), kept1 = (await get(`trips/${id1}/marks/1`)).done !== null;
  if (await S.isVisible("#tkTripAskGo")) await S.click("#tkTripAskGo");
  const m1 = await until(async () => { const m = await get(`trips/${id1}/marks/1`); return m.done === null && m; });
  ok("…the driver changed it meanwhile: asked again, then it is marked not done, keeping the delay, and the driver sees it as left to do", again && kept1 && m1?.late?.min === 60 && !!(await says(S, "#tkTripStops", /Harbor Library ?Traffic .* ?1 hour late/)) && (await S.isHidden("#tkTripAsk")) && !!(await says(D, "#main", /Dropping off at ?Harbor Library/)) && (await text(D, "#count")) === "Stop 2 of 3", `${again} ${kept1} ${await rows()} ${await page1(D)}`);
  await press(D, "done");
  await says(S, "#tkTripStops", /Harbor Library ?2 items ?Done/);

  // ---- a second phone with the same link; a link opened on a staff member's own phone ----
  const M = await sCtx.newPage();
  watch(M, "staff phone");
  await M.goto(link);
  ok("Opened by a staff member in the browser they use the map in: the same trip, and the map's worker leaves the page alone", !!(await says(M, "#main", /Bluebird/)) && (await until(() => M.evaluate(async () => { const all = await navigator.serviceWorker.getRegistrations(); return all.length === 2 && !!all.find(r => r.scope.endsWith("/driver/"))?.active; }))) && (await M.evaluate(async () => { for (const k of (await caches.keys()).filter(k => k.startsWith("wm-"))) for (const r of await (await caches.open(k)).keys()) if (/\/driver/.test(new URL(r.url).pathname)) return false; return true; })));
  await M.close();
  ok("…who is still signed in to the map", await S.evaluate(() => !!window.__app.uid()));

  // ---- turned off while the driver is out of signal ----
  await press(D, "next");
  await dCtx.setOffline(true);
  await press(D, "done");
  await says(D, "#main", /That was the last stop\. Keep this page open until it has sent\./);
  asked.no = true;
  await S.click("#tkTripOff");
  const first = asked.last, still = !(await get("trips/" + id1)).off;
  asked.no = false;
  await S.click("#tkTripOff");
  await until(async () => (await get("trips/" + id1)).off);
  ok("Turn off link asks first, saying what isn't done yet, then turns it off", /Turn off this link\?.*1 stop isn't done yet/.test(first) && still && !!(await says(S, "#tkTripSay", /^This link is turned off\.$/)) && !(await S.isVisible("#tkTripQr svg")) && !(await S.isVisible("#tkTripShare")), first + (await news()));
  await dCtx.setOffline(false);
  ok("The driver is told the link doesn't work, that a press may not have been sent, and nothing of the trip", !!(await says(D, "#main", /^This link doesn't work any more ?Ask the warehouse for a new one\. Something you pressed may not have been sent: call them to check\.$/, 40000)) && (await D.isHidden("#head")) && !/Acme|Harbor|Bluebird/.test(await text(D, "main")), await page1(D));

  // ---- a new link, for what is left ----
  await S.click("#tkTripNew");
  const t2 = await until(async () => (await list("trips")).find(t => !t.off));
  ok("New link, once everything has shipped: only the stop that isn't done, and the ones done stay in the list", /Acme Steel and Harbor Library are done already/.test(asked.last) && t2?.stops.length === 1 && /^Bluebird/.test(t2.stops[0].name) && !!(await says(S, "#tkTripStops", /^Acme Steel ?With an earlier link ?Done .*Harbor Library ?With an earlier link ?Done .*Bluebird .*Not yet$/)), asked.last + (await rows()));
  await D.goto(`${BASE}driver/#${t2.id}`);
  await says(D, "#main", /Bluebird/);
  await press(D, "done");
  ok("The last stop: all done, and the link stops a day later", !!(await says(D, "#main", /can see it now\..*All done\. You can close this page\.$/)) && !!(await until(async () => (await get("trips/" + t2.id)).doneAt)) && !!(await says(S, "#tkTripBtn", /^Driver 1 of 1 done$/)), (await page1(D)) + (await text(S, "#tkTripBtn")));

  // ---- a press the database refuses while the link works: marked by another phone, then undone too late ----
  await put("trips/" + t2.id + "/marks/0", { done: Date.now(), late: null, at: new Date(Date.now() - 90000) });
  await press(D, "undo");
  ok("An Undo the database refuses says so, and who to call", !!(await says(D, "#failed", /is still marked as done\. Call Sample Storage Co to tell them it isn't\./)) && /is done/.test(await page1(D)), (await text(D, "#failed")) + (await page1(D)));

  await ask("Bluebird");
  await S.click("#tkTripAskGo");
  ok("…and that goes away once staff have marked it not done", !!(await until(() => D.isHidden("#failed"))) && !!(await says(D, "#main", /Dropping off at ?Bluebird/)), (await text(D, "#failed")) + (await page1(D)));

  // ---- a stop done with an earlier link, marked not done: only a new link can have it ----
  await ask("Acme Steel");
  const off = await sentence();
  await S.click("#tkTripAskGo");
  const told = !!(await says(S, "#tkTripSay", /^Acme Steel is left to do again\. The driver's link doesn't have it: make a new one\./));
  await S.click("#tkTripNew");
  const t3 = await until(async () => (await list("trips")).find(t => !t.off && t.id !== t2.id));
  ok("A stop done with an earlier link is marked not done: it says the driver's link doesn't have it, and a new one does", /doesn't show this stop any more/.test(off) && told && t3?.stops.map(s => s.name.slice(0, 8)).join() === "Acme Ste,Bluebird" && !!(await until(async () => !/left to do again/.test(await news()))), `${off} ${told} ${JSON.stringify(t3?.stops)} ${await news()}`);

  // ---- a wrong link, and one opened for the first time with no signal ----
  const W = await (await phone()).newPage();
  watch(W, "wrong link");
  await W.goto(`${BASE}driver/#${"x".repeat(22)}`);
  const wrong = !!(await says(W, "#main", /^This link doesn't work any more ?Ask the warehouse for a new one\.$/));
  await until(() => W.evaluate(async () => (await caches.keys()).some(k => /^driver-/.test(k)) && !!(await navigator.serviceWorker.getRegistration("/driver/"))?.active));
  await W.context().setOffline(true);
  await W.goto(`${BASE}driver/?new#${t3.id}`);
  ok("A wrong link says so; a good one opened the first time with no signal says it needs signal once", wrong && !!(await says(W, "#main", /^No signal ?This page needs signal the first time it opens/)), await page1(W));

  ok("No errors on any screen", !errors.length, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok("the test ran to its end", false, e.stack.split("\n").slice(0, 4).join(" "));
}
console.log(`\nDriver's page: ${pass} passed, ${fail} failed.`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
