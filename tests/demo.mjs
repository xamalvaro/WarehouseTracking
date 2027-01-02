// The demo copy for buyers (9C, ADR 0026): built as a made-up demo copy, against the Auth, Firestore and Functions
// emulators, in a real browser. Try the demo signs in as the shared demo admin on the sample warehouse; the nightly
// reset puts it back; nothing is done on a copy that isn't a demo. Short on purpose: the map itself is checked by
// tests/e2e.mjs and tests/new-copy.mjs.
// Run with:  npm run test:demo      (builds dist-demo and readies the server part first)
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, put, get, list, PROJECT } from "./seed.mjs";
import { demoData, DEMO_EMAIL, DEMO_UID } from "../src/demo.js";
import { viewKey } from "../src/storage.js";
import { askPrompt, dayOf } from "../src/ask.js";
import { SAMPLE_COUNT, SAMPLE_CUSTOMER } from "../src/demofile.js";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
// The server part's own firebase-admin (functions/node_modules), pointed at the emulators by emulators:exec.
const fnRequire = createRequire(new URL("../functions/package.json", import.meta.url));
fnRequire("firebase-admin/app").initializeApp({ projectId: PROJECT });
const auth = fnRequire("firebase-admin/auth").getAuth(),
  db = fnRequire("firebase-admin/firestore").getFirestore();
const { demoToken, resetDemo, TRIPS_MAX } = await import("../functions/demo.js");
const { claimQuestion, ASK_COPY_MAX, ASK_PERSON_MAX } = await import("../functions/ask.js");
const DEMO_COPIES = [{ id: "sample", project: PROJECT, name: "Sample Storage Co", builtInPlan: false, demo: true }],
  REAL_COPIES = [{ id: "sample", project: PROJECT, name: "Sample Storage Co", builtInPlan: false }];

const DIST = fileURLToPath(new URL("../dist-demo/", import.meta.url)), PORT = 4332, BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../test-results/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end("not found"); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", "cache-control": "no-cache" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));

// The AI's stand-in (functions/.env.local, ASK_API_URL): answers each question with what ANSWERS says for it, and keeps
// what it was sent. "slow…" waits; a question it has no answer for gets an error.
const asked = [], ANSWERS = {};
const ai = http.createServer((q, r) => {
  let b = "";
  q.on("data", d => (b += d)).on("end", async () => {
    const body = JSON.parse(b), text = body.messages[0].content, a = ANSWERS[text];
    asked.push({ key: q.headers.authorization, body, text });
    if (/^slow/.test(text)) await new Promise(ok => setTimeout(ok, 1500));
    r.writeHead(a ? 200 : 400, { "content-type": "application/json" });
    const full = { kind: "items", page: null, find: [], type: null, place: null, list: "here", only: null, over_days: null, under_days: null, shipped_from: null, shipped_to: null, longest_first: false, ...a };
    r.end(JSON.stringify(a ? { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: JSON.stringify(full) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } : { type: "error", error: { type: "invalid_request_error", message: "no" } }));
  });
});
await new Promise(ok => ai.listen(9198, "127.0.0.1", ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };
const tapSizes = (p, sel) => p.evaluate(async sel => {
  const ends = document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}));
  await Promise.race([Promise.all(ends), new Promise(r => setTimeout(r, 2000))]);
  return [...document.querySelectorAll(sel)].map(e => { const b = e.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), what: e.id }; });
}, sel);

// What the sample puts on racks (the first tile on the overview), worked out from the sample itself.
const SAMPLE = demoData(),
  ON_RACKS = SAMPLE.docs.filter(([p, d]) => p.startsWith("items/") && d.rack && !d.shippedAt).length;
const rackTile = p => p.evaluate(() => Number((document.querySelector("#tiles .tile b") || {}).textContent));

const browser = await chromium.launch();
// A visitor opens the site and presses Try the demo.
async function visitor(ctxOpts = { viewport: { width: 1280, height: 800 } }, o = {}) {
  const ctx = await browser.newContext(ctxOpts);
  // The first-time tour (src/tour.js) marked seen, so it doesn't cover what a check taps; { tour: true } leaves it due.
  if (!o.tour) await ctx.addInitScript(() => localStorage.setItem("wm-tour:demo@example.com", "admin"));
  const page = await ctx.newPage(), errors = [];
  // Firestore's channel cut by a reload, and its network check (www.google.com), aren't the page's errors.
  page.on("console", m => { const url = (m.location() && m.location().url) || ""; if (m.type() === "error" && !/apis\.google\.com|fonts\.(googleapis|gstatic)\.com|www\.google\.com|Firestore\/Listen\/channel/.test(url)) errors.push(m.text()); });
  page.on("pageerror", e => errors.push("page error: " + e.message));
  if (process.env.DEMO_DEBUG) page.on("response", r => { if (r.status() >= 400) console.log("DEBUG", r.status(), r.url().slice(0, 160)); });
  if (process.env.DEMO_DEBUG) page.on("requestfailed", r => console.log("DEBUG failed", r.url().slice(0, 160)));
  await page.goto(BASE);
  await page.waitForSelector("#gDemoBtn", { state: "visible", timeout: 15000 }).catch(() => {});
  return { ctx, page, errors };
}
const tryIt = async p => {
  await p.click("#gDemoBtn", { timeout: 5000 }).catch(() => {});
  return !!(await p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 30000 }).catch(() => null));
};

try {
  await clearAll();
  await clearAuth();

  // ---- Try the demo, the first press on a copy just published ----
  const A = await visitor(), P = A.page;
  const shown = await P.evaluate(() => ({ demo: !document.getElementById("gDemo").hidden, googleGo: document.getElementById("gateBtn").classList.contains("go"), words: document.getElementById("gateMsg").textContent }));
  ok("9C: the demo's sign-in screen offers Try the demo, with staff sign-in folded behind a link", shown.demo && (await P.isHidden("#gateBtn")) && (await P.isHidden("#gSignInForm")) && (await P.isVisible("#gStaffShow")) && !shown.googleGo && /^See where every pallet is/.test(shown.words), JSON.stringify(shown));
  const sz = await tapSizes(P, "#gDemoBtn, #gStaffShow");
  ok("9C: …both buttons are at least 44 px tall", sz.length === 2 && sz.every(s => s.h >= 43.5), JSON.stringify(sz));
  ok("the demo's first screen has Get this for my warehouse, a link out, at least 44 px tall", (await tapSizes(P, "#gDemoBuy")).every(s => s.h >= 43.5) && /^https:/.test(await P.getAttribute("#gDemoBuy", "href")) && (await P.isVisible("#gDemoBuy")));
  await P.screenshot({ path: SHOTS + "demo-signin-desktop.png" });
  const opened = await tryIt(P);
  ok("9C: Try the demo opens the map as the demo admin, the sample written on the first press", opened && (await P.evaluate(() => document.getElementById("acctFull").textContent)).includes(DEMO_EMAIL) && (await until(async () => (await rackTile(P)) === ON_RACKS, 10000)), `${await rackTile(P)} on racks, want ${ON_RACKS}`);
  ok("9C: …no setup screen (the sample is set up), and the demo card says what this is", !(await P.isVisible("#setup")) && (await P.isVisible("#demoCard")) && /made up/.test(await P.textContent("#demoCard")));
  await P.screenshot({ path: SHOTS + "demo-map-desktop.png" });
  await P.click("#demoOk");
  ok("…a buyer's map has no setup checklist, and the account menu has Get this for my warehouse", (await P.isHidden("#sck")) && (await P.click("#acct"), await P.isVisible("#acctBuy")));
  await P.click("#acctSettings");
  ok("9C: …the visitor is an admin: Settings shows People, with the made-up staff, People and the company locked", !!(await until(async () => (await P.isVisible("#peopleCard")) && /sam@example\.com/.test(await P.textContent("#peopleCard")), 8000))
    && (await P.isDisabled("#ppAdd")) && (await P.isDisabled("#coSave")) && !(await P.$("#ppList [data-ppact]")) && /Locked on the demo/.test(await P.textContent("#companyCard")));
  await P.click("#setBack").catch(() => {});

  // ---- the nightly reset ----
  // A visitor's changes: a new item, the company renamed, someone added to the list, a password sign-in of their own.
  await put("items/visitor1", { code: "I-ZZZZ", customer: "Visitor Co", job: "Test job", po: "", type: "box", l: 20, w: 20, h: 20, rack: null, flag: false, by: "Demo", t: Date.now(), status: "needsSpot", addedAt: Date.now(), addedBy: DEMO_EMAIL });
  await put("meta/company", { name: "Renamed By A Visitor" });
  // A trip they sent to a driver, with what is under it (DR:1).
  const TRIP = "trips/Ab3dEf6hIj9kLm2nOp5qRs";
  await put(TRIP, { company: "Visitor Co", theme: "amber", name: "Test", plan: "p1", stops: [{ name: "Test job", n: 1 }], made: new Date(), off: false, doneAt: null });
  await put(TRIP + "/marks/0", { done: Date.now(), at: new Date() });
  await put(TRIP + "/staff/items", { who: "Demo", stops: [{ items: [] }] });
  await put("allowed/someone@example.com", { admin: true });
  await auth.createUser({ email: "visitor@example.com", password: "visitor-pass-1" });
  await until(() => P.evaluate(() => !!window.__app.peek("visitor1")), 5000);
  let refused = "";
  try { await resetDemo({ auth, db, copies: REAL_COPIES, project: PROJECT }); } catch (e) { refused = e.message; }
  ok("9C: the reset refuses a copy that isn't marked demo in copies.json, deleting nothing", /isn't a demo copy/.test(refused) && !!(await get("items/visitor1")) && (await get("meta/company")).name === "Renamed By A Visitor", refused);
  const said = await resetDemo({ auth, db, copies: DEMO_COPIES, project: PROJECT });
  const users = (await auth.listUsers()).users.map(u => u.uid);
  ok("9C: …a trip sent to a driver and what is under it goes too (DR:1)", !(await list("trips")).length && !(await get(TRIP + "/marks/0")) && !(await get(TRIP + "/staff/items")));
  ok("9C: the reset puts the sample back: the visitor's item gone (with a deleted note), the company and the list as the sample has them, only the demo sign-in left", !(await get("items/visitor1")) && !!(await get("deleted/visitor1")) && !(await get("meta/company")).name && !(await get("allowed/someone@example.com")) && (await get(`allowed/${DEMO_EMAIL}`)).admin === true && users.length === 1 && users[0] === DEMO_UID, said + " " + JSON.stringify(users));
  // The phone that had the demo open comes back to it (a reload: its saved copy catches up).
  await P.reload();
  await P.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 30000 }).catch(() => {});
  const back = !!(await until(async () => !(await P.evaluate(() => window.__app.peek("visitor1"))) && (await rackTile(P)) === ON_RACKS, 10000));
  if (!back) await P.screenshot({ path: SHOTS + "demo-after-reset.png" });
  ok("9C: …a phone that had it open shows the sample again after a reload: the visitor's item gone, every rack item there", back,
    JSON.stringify(await P.evaluate(() => ({ page: location.pathname, gate: !!document.getElementById("gate") && !document.getElementById("gate").hidden && document.getElementById("gateTitle").textContent + ": " + document.getElementById("gateMsg").textContent, ready: !!(window.__app && window.__app.ready), visitor: !!(window.__app && window.__app.peek("visitor1")), tile: (document.querySelector("#tiles .tile b") || {}).textContent }))) + ` want ${ON_RACKS}`);
  ok("no errors on the first visitor's computer", A.errors.length === 0, A.errors.slice(0, 3).join(" | "));
  await A.ctx.close();

  // ---- a visitor changed the demo account itself: the next press puts it right ----
  await auth.updateUser(DEMO_UID, { email: "taken@example.com", displayName: "Not the demo" });
  // A buyer's own phone, new to the map: the first-time tour (TR) comes once the demo card is closed.
  const B = await visitor({ ...devices["Pixel 7"] }, { tour: true });
  await B.page.screenshot({ path: SHOTS + "demo-signin-phone.png" });
  // Opened, the screen is taller than the phone: its last links are reached by scrolling.
  await B.page.click("#gStaffShow");
  const staffUp = (await B.page.isVisible("#gateBtn")) && (await B.page.isVisible("#gSignInForm"));
  await B.page.click('#gSignIn [data-gate="forgot"]', { timeout: 3000 }).catch(() => {});
  ok("on a phone, Sign in with an account opens staff sign-in, and Forgot password? at its end can be reached", staffUp && (await B.page.isVisible("#gForgot")));
  await B.page.click('#gForgot [data-gate="signin"]', { timeout: 3000 }).catch(() => {});
  ok("9C: on a phone, after a visitor changed the demo account's email, Try the demo still opens the map as the demo admin", (await tryIt(B.page)) && (await auth.getUser(DEMO_UID)).email === DEMO_EMAIL);
  const card = await B.page.evaluate(() => { const c = document.getElementById("demoCard"); if (!c) return null; const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
  ok("9C: …the demo card fits the phone's screen", card === true);
  await B.page.screenshot({ path: SHOTS + "demo-map-phone.png" });
  await B.page.click("#demoTour");
  const tour = await B.page.waitForSelector("#tourCard", { state: "visible", timeout: 8000 }).then(t => t.textContent()).catch(() => "");
  ok("TR: …its Take the tour starts the first-time tour at its first stop, without a second welcome", /^\s*1 of \d+\s*Scan does most of the work/.test(tour), tour.slice(0, 120));
  // The end of the demo's tour (DEMO_STOPS): the sample file, imported through the screen, then found by search.
  const T = B.page, press = what => T.click(`#tourCard [data-tour="${what}"]`, { timeout: 5000 }), im = {};
  // The ring round it, and all of it on the phone's screen with the tour's card not over it.
  const clear = sel => until(() => T.evaluate(sel => {
    const e = document.querySelector(sel), r = e && e.getBoundingClientRect(), g = document.querySelector(".tourring").getBoundingClientRect(), c = document.getElementById("tourCard").getBoundingClientRect();
    return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && g.top <= r.top + 1 && g.bottom >= r.bottom - 1 && (c.top >= r.bottom || c.bottom <= r.top);
  }, sel), 4000);
  try {
    for (let k = 0; k < 14 && !/Import a few/.test(await T.textContent("#tourTitle")); k++) await press("next");
    im.button = !!(await clear("#importSample"));
    im.tall = (await tapSizes(T, "#importSample")).every(s => s.h >= 43.5);
    await T.screenshot({ path: SHOTS + "demo-sample-phone.png" });
    await T.click("#importSample", { timeout: 5000 });
    im.go = !!(await clear("#importBox [data-imp=go]"));
    im.check = await T.textContent("#importBox");
    await T.screenshot({ path: SHOTS + "demo-sample-check-phone.png" });
    await T.click("#importBox [data-imp=go]", { timeout: 5000 });
    const mine = async () => (await list("items")).filter(i => i.customer === SAMPLE_CUSTOMER);
    im.saved = !!(await until(async () => (await mine()).length === SAMPLE_COUNT, 8000));
    im.placed = (await mine()).filter(i => i.rack).length;
    await T.screenshot({ path: SHOTS + "demo-sample-done-phone.png" });
    await press("next");
    im.onMap = !(await T.isVisible("#settings"));
    await T.screenshot({ path: SHOTS + "demo-sample-try-phone.png" });
    await press("end");
    await T.click("#q");
    await T.locator("#q").pressSequentially("Blue Heron");
    im.found = !!(await until(async () => /Blue Heron/.test(await T.textContent("#res")), 5000));
  } catch (e) { im.stopped = String(e.message).split("\n")[0]; }
  ok("the demo's tour ends with the sample file: the ring on its button, then on its check; 6 items imported, 4 on racks, and found by search", im.button && im.tall && im.go && /4 go where the file says/.test(im.check) && im.saved && im.placed === 4 && im.onMap && im.found, JSON.stringify(im));
  ok("no errors on the phone", B.errors.length === 0, B.errors.slice(0, 3).join(" | "));
  await B.ctx.close();
  // ---- Take a look: Client, Driver and Billing, from the sign-in screen ----
  const C = await visitor({ ...devices["Pixel 7"] }), cp = C.page;
  const looks = await cp.evaluate(() => [...document.querySelectorAll("[data-demo]")].map(b => { const r = b.getBoundingClientRect(); return r.height >= 43.5 && r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth; }));
  ok("the demo's sign-in screen on a phone: Client, Driver and Billing, each at least 44 px tall and whole", looks.length === 3 && looks.every(Boolean), JSON.stringify(looks));
  await cp.click('[data-demo="client"]');
  const theirs = SAMPLE.docs.filter(([p, d]) => p.startsWith("items/") && d.customer === "Harbor Glass Co" && !d.shippedAt).length;
  ok("…Client opens the customer's own page with their items and last month's bill, though nobody has opened the map since the reset",
    !!(await until(async () => (await cp.textContent("#cuName")) === "Harbor Glass Co" && (await cp.textContent("#cuTiles b")) === String(theirs), 15000)) && !!(await until(() => cp.isVisible("#cuTabBills"), 5000)));
  await cp.screenshot({ path: SHOTS + "demo-client-phone.png" });
  ok("…with a way back to the demo and the button to get it, in one line at the top", await cp.evaluate(() => { const [a, b] = [...document.querySelectorAll(".cudemo > *")].map(x => x.getBoundingClientRect()); return !!b && a.height >= 43.5 && b.height >= 43.5 && a.left >= 0 && b.right <= innerWidth && Math.abs(a.top - b.top) < 3 && document.querySelector(".cudemo a").href.startsWith("https://alvaroscustomsoftware.com"); }));
  await cp.click("#cuTabBills");
  await cp.click("#cuBillList button");
  ok("…their bill has its number, storage, handling, supplies and the other charge, when it is due and how to pay", /Bill number \d{4}-\w{4}.*Storage.*Handling.*Supplies.*Stretch wrap.*Saturday delivery.*Due \w+ \d+.*How to pay.*Check payable/s.test(await cp.textContent("#cuBill")));
  await cp.screenshot({ path: SHOTS + "demo-client-bill-phone.png" });
  await cp.click('#cust .cuwho [data-acct="out"]');
  ok("…Sign out goes back to the demo's sign-in screen", !!(await cp.waitForSelector('[data-demo="driver"]', { state: "visible", timeout: 15000 }).catch(() => null)));
  await cp.click('[data-demo="driver"]');
  const atStop = !!(await cp.waitForSelector('[data-do="done"]', { timeout: 15000 }).catch(() => null)), first = atStop && (await cp.textContent("#main h1"));
  await cp.screenshot({ path: SHOTS + "demo-driver-phone.png" });
  await new Promise(r => setTimeout(r, 500)); // a tap this soon after the page is drawn is taken for a double tap
  await cp.click('[data-do="done"]').catch(() => {});
  const mark = await until(() => get(`trips/${new URL(cp.url()).hash.slice(1)}/marks/0`), 8000);
  ok("…Driver opens a trip at its first stop, and Drop-off done is saved", first === "Ridgeview Elementary" && !!mark?.done, `${first} ${JSON.stringify(mark)}`);
  const one = cp.url();
  await cp.click(".demoback");
  await cp.click('[data-demo="driver"]', { timeout: 15000 });
  ok("…pressed again, it is a new trip with no stop done", !!(await until(async () => cp.url().includes("/driver/") && cp.url() !== one && (await cp.textContent("#main h1")) === "Ridgeview Elementary", 15000)));
  let latest = "";
  for (let k = 0; k < TRIPS_MAX; k++) latest = (await demoToken({ auth, db, copies: DEMO_COPIES, project: PROJECT, as: "driver" })).trip;
  ok("…at most 20 trips at once: the oldest goes, with its plan and what was pressed", (await list("trips")).length === TRIPS_MAX && (await list("plans")).length === TRIPS_MAX && !(await get(`trips/${new URL(one).hash.slice(1)}/marks/0`)));
  ok("no errors on that phone", C.errors.length === 0, C.errors.slice(0, 3).join(" | "));
  await C.ctx.close();
  // ---- Ask (ADR 0035): the button with the star, its panel, and the server part behind it ----
  const Q = await visitor({ ...devices["Pixel 7"] }, { tour: true }), qp = Q.page;
  await tryIt(qp);
  await qp.click("#demoOk");
  ok("TR: Look around on the demo card: no tour follows it", (await qp.evaluate(() => localStorage.getItem("wm-tour:demo@example.com"))) === "admin" && !(await qp.$("#tourCard")));
  const answer = p => until(async () => { const t = await p.textContent("#askAns"); return !/Looking/.test(t) && t; }, 15000);
  const ask = async (p, q, a) => { if (a) ANSWERS[q] = a; await p.fill("#askQ", q); await p.press("#askQ", "Enter"); return (await answer(p)) || ""; };
  await qp.click("#q");
  await qp.click("#askBtn");
  ok("Ask: its button opens the panel with the cursor in its box, and the search list closes", (await qp.isVisible("#askPan")) && (await qp.isHidden("#res")) && (await qp.evaluate(() => document.activeElement.id)) === "askQ");
  const asz = await tapSizes(qp, "#askBtn, #askQ, #askGo, #askX, [data-try]");
  ok("Ask: …everything in it to tap is at least 44 px, and it fits the phone", asz.length === 7 && asz.every(s => s.h >= 43.5 && s.w >= 43.5) && (await qp.evaluate(() => { const r = document.getElementById("askPan").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), JSON.stringify(asz));
  const nTry = asked.length, tried = [];
  for (let k = 0; k < 3; k++) { await qp.click(`[data-try="${k}"]`); tried.push((await answer(qp)) || ""); await qp.click("#askX"); await qp.click("#askBtn"); }
  ok("Ask: …its three questions to try each find items at a tap, without asking the AI", asked.length === nTry && /Over 90 days\d+ items/.test(tried[0]) && /Shipped .*items/.test(tried[1]) && /On hold1 item/.test(tried[2]), JSON.stringify(tried.map(x => x.slice(0, 80))));
  const beside = (p, box, btn) => p.evaluate(([box, btn]) => { const a = document.querySelector(box).getBoundingClientRect(), b = document.querySelector(btn).getBoundingClientRect(); return Math.abs(a.top - b.top) < 6 && b.right <= innerWidth - 6 && a.width > 100; }, [box, btn]);
  const full = qp.viewportSize();
  await qp.setViewportSize({ width: 320, height: 568 });
  await qp.evaluate(() => (document.documentElement.dataset.text = "big"));
  ok("Ask: …on the smallest phone with larger text, the button stays beside the search box", await beside(qp, "#q", "#askBtn"));
  await qp.evaluate(() => delete document.documentElement.dataset.text);
  await qp.setViewportSize(full);
  await qp.screenshot({ path: SHOTS + "ask-open-phone.png" });
  const stored = SAMPLE.docs.filter(([p, d]) => p.startsWith("items/") && !d.shippedAt).map(([, d]) => d), harbor = stored.filter(d => d.customer === "Harbor Glass Co");
  let t = await ask(qp, "what does harber glass have here?", { find: ["harber glass co"], longest_first: true });
  ok("Ask: the items a question is about are listed from the map's own records, a customer's name put right", t.includes(`of ${harbor.length} items, longest here first`) && (await qp.$$("#askPan [data-item]")).length === 50, t.slice(0, 200));
  ok("Ask: …a long list ends above the phone's Scan button", await qp.evaluate(() => document.getElementById("askPan").getBoundingClientRect().bottom <= document.getElementById("scanBar").getBoundingClientRect().top));
  await qp.screenshot({ path: SHOTS + "ask-found-phone.png" });
  const sent = asked.at(-1);
  ok("Ask: …the AI is sent the question and the day, nothing from the warehouse, and its key stays on the server", sent.key === "Bearer test-ask-key" && sent.body.model === "claude-haiku-5-5" && sent.body.messages.length === 1 && sent.text === "what does harber glass have here?" && sent.body.system === askPrompt(dayOf()));
  await qp.click("#askPan [data-item]");
  ok("Ask: …an item tapped opens, and the panel closes", (await qp.isHidden("#askPan")) && !!(await until(async () => (await qp.isVisible("#av")) || (await qp.isVisible("#floorDlg")) || (await qp.isVisible("#spot")), 8000)));
  await qp.reload();
  await qp.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 30000 });
  await qp.click("#demoOk", { timeout: 2000 }).catch(() => {});
  await qp.click("#askBtn");
  t = await ask(qp, "did it go out yet", { kind: "unsure", page: "shipped" });
  ok("Ask: not sure says so, lists nothing and offers the page", /I'm not sure what you mean/.test(t) && !(await qp.$("#askPan [data-item]")) && (await qp.textContent("#askOpen")) === "Open Shipped", t);
  await qp.screenshot({ path: SHOTS + "ask-unsure-phone.png" });
  t = await ask(qp, "what does Harbor Glass owe?", { kind: "page", page: "bills" });
  await qp.click("#askOpen");
  ok("Ask: a question about a bill opens Bills", /Bills can/.test(t) && !!(await until(() => qp.isVisible("#billPage"), 5000)) && (await qp.isHidden("#askPan")));
  await qp.click("#askBtn");
  await qp.keyboard.press("Escape");
  ok("Ask: Esc closes the panel alone, with the cursor back on its button", (await qp.isHidden("#askPan")) && (await qp.isVisible("#billPage")) && (await qp.evaluate(() => document.activeElement.id)) === "askBtn");
  await qp.click("#askBtn");
  t = await ask(qp, "what is on rack 1?", { place: "rack 1" });
  ok("Ask: a rack is found by its own name", !!(await qp.$("#askPan [data-item]")), t);
  t = await ask(qp, "which truck has job 7?", { kind: "page", page: "trucks" });
  await qp.click("#askOpen");
  ok("Ask: a question about a truck opens the pick list, over the map", await qp.isVisible("#pick"), t);
  await qp.keyboard.press("Escape");
  await qp.click("#askBtn");
  t = await ask(qp, "hmm", { kind: "unsure" });
  await qp.click("#askOpen");
  ok("Ask: not sure with no page in mind leads to the search box", (await qp.evaluate(() => document.activeElement.id)) === "q" && (await qp.isHidden("#askPan")), t);
  await qp.click("#askBtn");
  const before = asked.length, label = harbor[0].code;
  t = await ask(qp, label);
  ok("Ask: a label scanned into the box is looked up as it is, with no AI", asked.length === before && t.includes("1 item") && !!(await qp.$("#askPan [data-item]")), t);
  t = await ask(qp, "L-A1-01");
  ok("Ask: …and a place's label isn't taken as a question", asked.length === before && /label for a place/.test(t) && (await qp.inputValue("#askQ")) === "");
  ANSWERS["slow one"] = { find: ["Harbor Glass"] };
  await qp.fill("#askQ", "slow one"); await qp.press("#askQ", "Enter");
  await qp.click("#askX"); await qp.click("#askBtn");
  await new Promise(r => setTimeout(r, 2500));
  ok("Ask: an answer that comes after the panel was closed isn't shown", /Ask where something is/.test(await qp.textContent("#askAns")));
  t = await ask(qp, "a question the AI fails on");
  ok("Ask: when the AI doesn't answer, it says to try again", /couldn't answer just now/.test(t), t);
  await put("askCount/today", { day: new Date().toISOString().slice(0, 10), n: ASK_COPY_MAX, by: {} });
  const n0 = asked.length;
  t = await ask(qp, "what does harber glass have here?");
  ok("Ask: past the day's limit the AI isn't asked, and it says so", asked.length === n0 && /all the questions for today/.test(t), t);
  await db.doc("askCount/today").delete();
  ok("Ask: one person's limit counts on a copy that isn't a demo, and a new day starts again", await (async () => {
    const day = Date.UTC(2027, 0, 5, 12), at = { now: day };
    await db.doc("askCount/today").set({ day: "2027-01-05", n: 150, by: { a: ASK_PERSON_MAX } });
    const r = [await claimQuestion(db, "a", at), await claimQuestion(db, "b", at), await claimQuestion(db, "a", { ...at, perPerson: false }), await claimQuestion(db, "a", { now: day + 864e5 })];
    await db.doc("askCount/today").delete();
    return r.join() === "false,true,true,true";
  })());
  const call = async (token, data) => (await fetch(`http://127.0.0.1:5001/${PROJECT}/us-central1/askQuestion`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).status;
  const signUp = async (email, emailVerified) => { const u = await auth.createUser({ email, emailVerified, password: "made-up-pass-1" }); return (await (await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: u.email, password: "made-up-pass-1", returnSecureToken: true }) })).json()).idToken; };
  const n1 = asked.length, stranger = await signUp("stranger@example.com", true), unproven = await signUp("new@example.com", false);
  await put("allowed/new@example.com", { admin: false });
  ok("Ask: nobody signed out, off the list or with an unconfirmed email can ask", [await call("", { q: "hi" }), await call(stranger, { q: "hi" }), await call(unproven, { q: "hi" })].join() === "401,403,403" && asked.length === n1);
  await put("allowed/stranger@example.com", { admin: false });
  ok("Ask: …an empty question or one over 300 letters is refused too", [await call(stranger, { q: " " }), await call(stranger, { q: "x".repeat(301) })].join() === "400,400" && asked.length === n1);
  await db.doc("allowed/new@example.com").delete();
  await db.doc("allowed/stranger@example.com").delete();
  ok("no errors on Ask's phone", Q.errors.filter(e => !/status of (400|429|503)/.test(e)).length === 0, Q.errors.slice(0, 3).join(" | "));
  await Q.ctx.close();
  const R = await visitor({ viewport: { width: 1280, height: 800 } }), rp = R.page;
  await rp.click('[data-demo="client"]');
  await rp.waitForSelector(".cutools .askbtn", { timeout: 15000 });
  await until(async () => (await rp.textContent("#cuTiles b")) === String(theirs), 15000);
  await rp.click(".cutools .askbtn");
  t = await ask(rp, "what do I have here?", { find: [] });
  ok("Ask on a customer's page: lists their own items only", t.includes(`${theirs} items`), t.slice(0, 120));
  // Scrolled down a long answer, the page's top bar stays on top of the panel (Alvaro, 2027-01-01).
  const barOnTop = () => rp.evaluate(() => {
    const pan = document.getElementById("askPan"), bar = document.querySelector("#cust .top");
    scrollTo(0, scrollY + pan.getBoundingClientRect().top + 60);
    const r = bar.getBoundingClientRect(), under = pan.getBoundingClientRect();
    return under.top < r.top && under.bottom > r.bottom && [0.05, 0.3, 0.5, 0.7, 0.95].every(x => bar.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)));
  });
  const wide = await barOnTop();
  await rp.screenshot({ path: SHOTS + "ask-customer-scrolled-desktop.png" });
  await rp.setViewportSize({ width: 390, height: 844 });
  ok("Ask on a customer's page: …scrolled down a long answer, the top bar stays over the panel, on a computer and a phone", wide && (await barOnTop()));
  await rp.setViewportSize({ width: 320, height: 568 });
  ok("Ask on a customer's page: …on the smallest phone, its button is beside the search box and the panel right under them", (await beside(rp, "#cuQ", ".cutools .askbtn")) && (await rp.evaluate(() => document.getElementById("askPan").getBoundingClientRect().top < document.querySelector(".cutools .cuseg").getBoundingClientRect().top)));
  await rp.setViewportSize({ width: 1280, height: 800 });
  await rp.screenshot({ path: SHOTS + "ask-customer-desktop.png" });
  t = await ask(rp, "what does Summit Millwork have?", { find: ["Summit Millwork"] });
  ok("Ask on a customer's page: …another customer's items are never found", /Nothing found/.test(t), t);
  t = await ask(rp, "what is on hold?", { only: "hold" });
  ok("Ask on a customer's page: …what the page doesn't show, it says", /doesn't show what's on hold/.test(t), t);
  await put(`views/${viewKey("Harbor Glass Co")}/shipped/askship`, { at: Date.now() - 36e5, dock: 2, slip: "PS-20270101-900", items: [{ code: "I-9ASK", job: "Ask job", type: "crate", l: 40, w: 40, h: 40 }] });
  const day = dayOf();
  t = await ask(rp, "what shipped lately?", { list: "shipped", type: "crate", shipped_from: dayOf(Date.now() - 864e5), shipped_to: day });
  ok("Ask on a customer's page: …what shipped is read from their own copies, by day", /9ASK/.test(t) && /from Dock 2/.test(t), t);
  const csz = await tapSizes(rp, ".cutools .askbtn, #askQ, #askGo, #askX");
  ok("Ask on a customer's page: …everything to tap is at least 44 px", csz.length === 4 && csz.every(s => s.h >= 43.5), JSON.stringify(csz));
  t = await ask(rp, "what do I owe?", { kind: "page", page: "bills" });
  await rp.click("#askOpen");
  ok("Ask on a customer's page: …a bill question opens their bills", await rp.isVisible("#cuBills"), t);
  await rp.click('.cudemo [data-acct="out"]');
  ok("…Back to the demo goes to the demo's first screen", !!(await rp.waitForSelector('[data-demo="driver"]', { state: "visible", timeout: 15000 }).catch(() => null)));
  await R.ctx.close();
  const M = await visitor(), mp = M.page;
  await mp.screenshot({ path: SHOTS + "demo-look-desktop.png" });
  await mp.click('[data-demo="billing"]');
  ok("…Billing opens the Bills page as the demo admin, on last month's closed bills, real prices and no card over it", !!(await until(async () => (await mp.isVisible("#billPage")) && /Closed/.test(await mp.textContent("#billBody .billbar")) && /Harbor Glass Co/.test(await mp.textContent("#billBody")), 30000)) && !(await mp.$("#billPlaceholder")) && !(await mp.$("#demoCard")));
  await mp.screenshot({ path: SHOTS + "demo-billing-desktop.png" });
  // A delay the driver reports shows on the map and leads to the plan.
  await put(`trips/${latest}/marks/1`, { done: null, late: { min: 30, why: "traffic", note: "" }, at: new Date() });
  await mp.goto(BASE);
  await mp.click("#late [data-late]", { timeout: 30000 }).catch(() => {});
  ok("…a driver's delay shows on the map, and a tap opens that trip's truck plan, nothing on it out of date", !!(await until(() => mp.evaluate(() => /Send to driver[^]*It works until[^]*Pine Valley Library[^]*30 minutes late/.test(document.body.innerText) && !/left to do again|plan has changed/.test(document.body.innerText)), 8000)));
  await mp.screenshot({ path: SHOTS + "demo-late-desktop.png" });
  ok("no errors on that computer", M.errors.length === 0, M.errors.slice(0, 3).join(" | "));
  await M.ctx.close();

  // Nothing the visitors did reached a collection the sample doesn't write.
  ok("9C: the sample's requests and shipping record are there for the pick list and Shipped", (await list("requests")).length === 1 && (await list("shipments")).length === 5);
} catch (e) {
  fail++; console.log("FAIL the test stopped: " + (e && e.stack || e));
} finally {
  await browser.close(); server.close(); ai.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
