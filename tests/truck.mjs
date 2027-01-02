// The truck page (TP:3) in a real browser against the Firebase emulators: a worker on a phone plans a truck from the
// pick list while someone else on a computer ships from the same list. How items are packed is tests/packer.test.js.
// Run with:  npm run test:truck      Screenshots go to test-results/.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, put, putMany, get, list } from "./seed.mjs";
import { codeFor } from "../src/model.js";
import { TRUCKS, packTruck } from "../src/packer.js";
import { AXLES, legWeights } from "../src/axles.js";
import { holdingOf } from "../src/app/truck/holding.js";
import { sheetHtml } from "../src/app/truck/sheet.js";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const DIST = fileURLToPath(new URL("../dist-emu/", import.meta.url)),
  PORT = 4333,
  BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL("../test-results/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let no3d = false; // the 3D code can't be fetched, as with no signal
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, BASE).pathname);
  if (no3d && /\/(three|truck3d)-/.test(p)) return q.socket.destroy();
  if (p === "/") p = "/index.html";
  const f = join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
  r.end(readFileSync(f));
});
await new Promise(ok => server.listen(PORT, ok));

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };

// Made-up items on Floor A: 15 that can go, one too tall for the box truck's door (88 in) and one on hold.
const WHO = [["Test Builders", "Ridgeview Elementary"], ["Northside Demo", "Lobby 2"], ["Acme Interiors", "Suite 410"]];
const KINDS = [["pallet", 48, 40, 52, 640], ["pallet", 48, 40, 60, 820], ["crate", 96, 48, 58, 1150], ["pallet", 48, 40, 44, 510], ["crate", 72, 44, 66, 980], ["box", 36, 30, 34, 120], ["pallet", 48, 40, 48, 0], ["unpal", 84, 24, 40, 260], ["pallet", 48, 40, 70, 900], ["stock", 40, 36, 42, 210], ["crate", 60, 42, 72, 870], ["box", 14, 12, 12, 0], ["pallet", 48, 40, 56, 700], ["pallet", 48, 40, 38, 430]];
const item = (k, [type, l, w, h, weight], [customer, job], o = {}) => [`items/truck${String(k).padStart(2, "0")}`, { code: codeFor(9000 + k), customer, job, po: "", type, l, w, h, ...(weight ? { weight } : {}), rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", status: "stored", ...o }];
const ITEMS = [
  ...Array.from({ length: 15 }, (_, k) => item(k, KINDS[k % KINDS.length], WHO[k % 3])),
  item(15, ["crate", 60, 48, 88, 760], WHO[0]),
  item(16, ["pallet", 48, 40, 48, 500], WHO[2], { hold: "Unpaid", holdBy: "sam@example.com", holdAt: Date.now() }),
];
// For stops and stacking (TP:4): two jobs of six crates, ten of which fill a box truck's floor, and a third job's pallet.
const crate = (k, who, weight = 500) => item(k, ["crate", 60, 42, 40, weight], who);
const STOPS = [
  ...Array.from({ length: 6 }, (_, k) => crate(20 + k, ["Test Builders", "Harbor Library"])),
  ...Array.from({ length: 6 }, (_, k) => crate(30 + k, ["Northside Demo", "Annex 3"])),
  item(40, ["pallet", 48, 40, 48, 0], ["Test Builders", "Depot 9"]),
  item(41, ["box", 12, 12, 12, 0], ["Test Builders", "Attic 2"]), // added for a moment, to have its weight entered elsewhere
];
// For moving items by hand (TP:7): two jobs of three crates, which leave most of the floor free. By the front wall they
// are too much for the front axle (WD:3), so they are packed farther back (WD:4).
const BYHAND = [...[50, 51, 52].map(k => crate(k, ["Test Builders", "Pier 5"], 1500)), ...[53, 54, 55].map(k => crate(k, ["Northside Demo", "Gate 2"], 1500))];
// For a van (SV:3): two jobs, one with "truck" in its name, and a crate too big to go past the wheel wells.
const VAN = [
  item(60, ["pallet", 48, 40, 48, 600], ["Test Builders", "Truck Parts Depot"]),
  item(61, ["pallet", 48, 40, 44, 500], ["Test Builders", "Truck Parts Depot"]),
  item(62, ["crate", 36, 20, 34, 300], ["Test Builders", "Truck Parts Depot"]),
  item(63, ["crate", 60, 54, 40, 400], ["Test Builders", "Truck Parts Depot"]),
  item(64, ["crate", 24, 24, 30, 900], ["Northside Demo", "Quay 7"]),
  item(65, ["box", 30, 24, 30, 150], ["Northside Demo", "Quay 7"]),
];
// For the side door (SV:4): three stops, of which the Sprinter 3500 takes one pallet by its rear doors.
const SIDE = [
  item(70, ["pallet", 48, 40, 50, 520], ["Test Builders", "Dock Street Library"]),
  item(71, ["pallet", 48, 40, 46, 480], ["Northside Demo", "Lobby 9"]),
  item(72, ["pallet", 48, 40, 48, 450], ["Acme Interiors", "Suite 512"]),
  item(73, ["crate", 36, 24, 36, 160], ["Acme Interiors", "Suite 512"]),
];
const JOBS = WHO.map(w => w[1]).join(", ");

const browser = await chromium.launch();
async function person(email, name, opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
  // Said where it happens too: the check after it often fails because of it.
  page.on("pageerror", e => { errors.push(e.message); console.log(`     page error (${name}): ${e.message}`); });
  // Clear list asks first, and leaving a plan with changes not saved: answered yes, or no while says.no is set.
  const says = { no: false, last: "" };
  page.on("dialog", d => { says.last = d.message(); return says.no ? d.dismiss() : d.accept(); });
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(([e, n]) => window.__testSignIn(e, n), [email, name]);
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  return { page, errors, says, ctx };
}
const text = (p, sel) => p.evaluate(s => document.querySelector(s).textContent.replace(/\s+/g, " ").trim(), sel);
// Every number in the drawing: how many there are, and those not wholly inside their own item or hidden there
// (standard 21).
const numbers = p => p.evaluate(() => {
  const all = [...document.querySelectorAll("#tkDraw text")];
  return {
    n: all.length,
    bad: all.filter(t => {
      t.scrollIntoView({ block: "center" });
      const a = t.getBoundingClientRect(), b = t.parentElement.querySelector("rect").getBoundingClientRect();
      const top = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
      return a.left < b.left || a.right > b.right || a.top < b.top - 1 || a.bottom > b.bottom + 1 || top?.closest("[data-tload]") !== t.parentElement;
    }).map(t => t.textContent),
  };
});
const small = p => p.evaluate(() => [...document.querySelectorAll("#truck button, #truck input:not([type=checkbox]), #truck label.chk")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map(e => e.textContent || e.name));
// How many of them can be seen.
const seen = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.checkVisibility()).length, sel);
const counts = async p => { const m = /^(\d+) of (\d+) items? fits?/.exec(await text(p, "#tkTiles")); return m && { fit: +m[1], of: +m[2] }; };
// Which truck?: its rows as they read, and picking one.
const truckRows = async p => { if (!(await p.isVisible("#tkWhich"))) await p.click("#tkTruckBtn"); return p.evaluate(() => [...document.querySelectorAll("#tkTruckList li")].map(l => (l.querySelector("b") || l).textContent + (l.matches(".here") ? "*" : ""))); };
const pickTruck = async (p, name) => { await truckRows(p); await p.locator("#tkTruckList .tkrow").filter({ has: p.locator(`b:text-is("${name}")`) }).click(); };
const typeTruck = async (p, o) => { for (const [k, v] of Object.entries(o)) await p.fill(`#tkSize [name="${k}"]`, String(v)); await p.click('#tkSize [type="submit"]'); };

try {
  await clearAll();
  await clearAuth();
  await allow("ana@example.com");
  await allow("sam@example.com", { admin: true });
  await putMany([...ITEMS, ...STOPS, ...BYHAND, ...VAN, ...SIDE]);
  const [{ page: A, errors: aErr, ctx: aCtx }, { page: S, errors: sErr, says }] = await Promise.all([
    person("ana@example.com", "Ana Torres", { ...devices["Pixel 7"], colorScheme: "light" }),
    person("sam@example.com", "Sam Rivera", { viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, colorScheme: "dark" }),
  ]);

  // ---- a worker on a phone: add the jobs, Plan truck ----
  await A.click("#pickOv");
  ok("Plan truck isn't offered on an empty pick list", (await A.isVisible("#pickIn")) && !(await A.isVisible('[data-pk="truck"]')));
  await A.fill("#pickIn", JOBS);
  await A.click('#pickAdd [type="submit"]');
  // ---- it opens in 3D (TP:2), or flat when the 3D can't be fetched the first time ----
  const in3d = (p, f, a) => p.evaluate(f, a).catch(() => null);
  no3d = true;
  await A.click('[data-pk="truck"]');
  ok("3D that can't be fetched: the flat view, with a line saying so", !!(await until(() => A.isVisible("#tkDraw svg"))) && /3D view couldn't load/.test(await text(A, "#tkWhyFlat")));
  no3d = false;
  // The map opened again, not 3D pressed: some browsers remember a file they couldn't fetch until then.
  // Once the pick list is saved: opened again within half a second of adding to it, the map had not saved it yet.
  await until(async () => (await get("meta/picklist"))?.ids?.length === ITEMS.length);
  await A.reload();
  await A.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await A.click("#pickOv");
  await A.click('[data-pk="truck"]');
  ok("The truck is drawn in 3D, every item that fits", !!(await until(async () => { const n = await in3d(A, () => window.__app.truck3d()?.count()); return n > 5 && n === (await counts(A)).fit; }, 20000)), await text(A, "#truck .tkstage"));
  await A.screenshot({ path: SHOTS + "truck-phone-day-3d.png" });
  const top = await A.evaluate(() => { const id = document.querySelectorAll("#tkOrder [data-tload]")[0].dataset.tload; return { id, ...window.__app.truck3d().screenOf(id) }; });
  await A.touchscreen.tap(top.x, top.y);
  ok("…tapping an item in it says which in the bar and the list", !!(await until(async () => /Loads 1 of/.test(await text(A, "#tkWhat")))) && (await in3d(A, () => window.__app.truck3d().picked())) === top.id, await text(A, "#tkWhat"));
  await A.waitForTimeout(500);
  const still = await A.evaluate(async () => { const v = window.__app.truck3d(), n = v.frames(); await new Promise(r => setTimeout(r, 500)); return { drawn: v.frames() - n, ratio: v.ratio(), batches: v.calls() }; });
  ok("…kept fast: nothing drawn while it sits still, a few batches, at most 1.5 pixels", still.drawn === 0 && still.batches < 12 && still.ratio <= 1.5, JSON.stringify(still));
  ok("…its buttons are at least 44 px tall", (await A.isVisible("#tk3dHome")) && !(await small(A)).length, (await small(A)).join());
  const at = () => A.evaluate(id => { const { x, y } = window.__app.truck3d().screenOf(id); return [x, y]; }, top.id),
    moved = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    first = await at(), stage = await A.locator("#tk3dStage").boundingBox(), touch = await A.context().newCDPSession(A);
  const finger = (type, dx) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: stage.x + 200 + dx, y: stage.y + 180 }] });
  await finger("touchStart", 0);
  for (const dx of [30, 60, 90]) await finger("touchMove", dx);
  await finger("touchEnd");
  await A.waitForTimeout(900);
  const turned = await at();
  await A.click("#tk3dDown");
  await A.waitForTimeout(300);
  const above = await at();
  await A.click("#tk3dHome");
  await A.waitForTimeout(300);
  const back = await at();
  ok("…a finger turns it, Look down shows it from above and Reset view puts it back", moved(first, turned) > 10 && moved(turned, above) > 10 && moved(above, back) > 10 && moved(first, back) < 2, JSON.stringify({ first, turned, above, back }));
  await A.click("#tkFlat");
  ok("Flat puts the flat view in its place and frees the 3D", (await A.isVisible("#tkDraw svg")) && (await A.isHidden("#tk3dBox")) && (await in3d(A, () => window.__app.truck3d())) === null && !(await A.$("#tk3dStage canvas")));
  const box = await counts(A);
  ok("Plan truck: how many of the pick list's items fit, the one on hold counted", box?.of === 17 && box.fit > 5 && box.fit < 16, JSON.stringify(box));
  ok("…the ones left out add up, each with why", (await text(A, "#tkOutN")) === String(17 - box.fit) && /Too tall for the door: 88 in, the door is 82 in/.test(await text(A, "#tkLeft")) && /On hold: Unpaid/.test(await text(A, "#tkLeft")) && /No room left on the floor.*A second truck would take (them|it)\./.test(await text(A, "#tkLeft")), await text(A, "#tkLeft"));
  ok("…while some have no weight, no axle is said to be OK (WD:3)", /^Can't tell: \d+ items? ha(s|ve) no weight/.test(await text(A, "#tkNoWt")) && /can't tell/.test(await text(A, "#tkAxleRows")) && !/OK|close/.test(await text(A, "#tkAxleRows")), (await text(A, "#tkNoWt")) + (await text(A, "#tkAxleRows")));
  ok("…every button is at least 44 px tall", !(await small(A)).length, (await small(A)).join());
  const flat = await numbers(A);
  ok("…numbers in the drawing are inside their items and not covered", flat.n > 5 && !flat.bad.length, JSON.stringify(flat));
  await A.click('[data-tshow="room"]');
  ok("…Show lists the items there is no room for", (await A.locator("#tkLeft .tkmore li").count()) === 17 - box.fit - 2);
  await A.click('[data-tshow="room"]');

  // ---- pick an item in the flat view: the drawing, the list and the bar agree ----
  await A.locator('#tkDraw [data-tload]:has(text:text-is("4"))').click();
  const picked = await A.evaluate(() => ({ row: [...document.querySelectorAll('#tkOrder [aria-pressed="true"]')].map(b => b.querySelector("u").textContent).join(), id: document.querySelector('#tkOrder [aria-pressed="true"]')?.dataset.tload, rings: document.querySelectorAll("#tkDraw .tkring").length }));
  ok("Tapping item 4 in the drawing picks it in the list, both drawings and the bar", picked.row === "4" && picked.rings === 2 && new RegExp(`Loads 4 of ${box.fit}`).test(await text(A, "#tkWhat")), JSON.stringify(picked) + (await text(A, "#tkWhat")));
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.screenshot({ path: SHOTS + "truck-phone-day.png", fullPage: false });

  // ---- another truck, then one of our own that an admin adds (TP:6) ----
  await pickTruck(A, "53 ft trailer");
  const trailer = await counts(A), far = await numbers(A);
  ok("The 53 ft trailer takes every item not on hold, the tall one too", trailer.fit === 16 && trailer.of === 17, JSON.stringify(trailer));
  ok("…its numbers are inside their items on a phone, small boxes too", far.n > 10 && !far.bad.length, JSON.stringify(far));
  const none = await truckRows(A);
  ok("Which truck? on a worker's phone: no trucks of ours yet, the usual sizes, nothing to add or change, 44 px", /^Our trucks,None yet\. An admin can add them here\.,Usual sizes,26 ft box truck,53 ft trailer\*,Sprinter 2500,Sprinter 3500$/.test(none.join()) && !(await seen(A, "#tkAddTruck")) && !(await small(A)).length, none.join() + (await small(A)).join());
  await S.click("#pickOv");
  await S.click('[data-pk="truck"]');
  await S.click("#tkTruckBtn");
  await S.click("#tkAddTruck");
  await S.click('[data-tkind="trailer"]');
  await typeTruck(S, { name: "Reefer trailer", doorH: 200 });
  ok("An admin adds a truck: a door size no truck has is refused, saying what is allowed", /Door height: whole inches from 24 to 132/.test(await text(S, "#tkSizeMsg")) && !(await get("meta/trucks")));
  await typeTruck(S, { doorH: 109 });
  ok("…so is a door taller than the inside", /can't be taller than the inside/.test(await text(S, "#tkSizeMsg")) && !(await get("meta/trucks")));
  // Its axles (WD:2): the usual numbers are in the boxes, and are saved only once one is changed.
  const usual = await S.inputValue('#tkSize [name="driveMax"]');
  await typeTruck(S, { doorH: 71, driveEmpty: 34000 });
  ok("Weight on the axles has a trailer's usual numbers; an axle too heavy empty is refused, and the boxes are at least 44 px", usual === "34000" && !(await seen(S, '#tkSize [name="frontMax"]')) && /Drive axles, empty: this must be less than its limit/.test(await text(S, "#tkSizeMsg")) && !(await small(S)).length && !(await get("meta/trucks")), usual + (await text(S, "#tkSizeMsg")) + (await small(S)).join());
  // Its liftgate (WD:5): none on a usual trailer, so nothing is too heavy for it until a limit is typed.
  const noLift = await S.inputValue('#tkSize [name="trailerLift"]');
  await typeTruck(S, { driveEmpty: 14000, trailerLift: 1100 });
  await until(async () => (await truckRows(A)).includes("Reefer trailer"));
  const canChange = await seen(A, "#tkAddTruck, [data-tchange]");
  await pickTruck(A, "Reefer trailer");
  ok("…saved, a worker's phone can pick it, and what is too tall for its door is left out", (await text(A, "#tkTruckName")) === "Reefer trailer" && /72 in, the door is 71 in/.test(await text(A, "#tkLeft")) && (await counts(A)).fit === 14 && !canChange, canChange + (await text(A, "#tkLeft")));
  const lift = await text(A, "#tkLiftList");
  ok("…with its liftgate limit, and what is heavier is listed: use a dock or a forklift (WD:5)", noLift === "0" && (await get("meta/trucks").then(d => Object.values(d.trucks)[0].liftgate)) === 1100 && /^Suite 410 · crate, 1,150 lbs ?This truck's liftgate takes 1,100\. Use a dock or a forklift at both ends\.$/.test(lift), noLift + lift);
  // Standard 7: Change held open while another admin saves the same truck.
  await S.click("#tkTruckBtn");
  await S.click("[data-tchange]");
  const saved = await get("meta/trucks"), [tid] = Object.keys(saved.trucks);
  await put("meta/trucks", { ...saved, trucks: { [tid]: { ...saved.trucks[tid], maxLbs: 41000, axles: { ...AXLES.trailer53, maxTotal: 78000 } } } });
  await until(async () => /of 41,000/.test(await text(A, "#tkTiles")));
  await typeTruck(S, { name: "Reefer 1", trailerApart: 440 });
  const both = await until(async () => { const t = (await get("meta/trucks")).trucks[tid]; return t.name === "Reefer 1" && t; });
  ok("A truck's form held open while another admin changes it keeps their change", !saved.trucks[tid].axles && both?.maxLbs === 41000 && both.doorH === 71 && both.axles.maxTotal === 78000 && both.axles.rear === 476 && !!(await until(async () => (await text(A, "#tkTruckName")) === "Reefer 1")), JSON.stringify(both));
  await S.click("#tkTruckBtn");
  await S.click("#tkAddTruck");
  await typeTruck(S, { name: "reefer 1" });
  ok("…and two trucks can't have the same name, whatever the capitals", /already a truck called Reefer 1/.test(await text(S, "#tkSizeMsg")));
  await S.keyboard.press("Escape");
  await S.click('#truck [data-close="truck"]');

  // ---- live: Sam ships one while Ana has another picked and is typing a name ----
  const rows = () => A.evaluate(() => [...document.querySelectorAll("#tkOrder [data-tload]")].map(b => b.dataset.tload));
  const [keepIt, gone] = await rows();
  await A.click(`#tkOrder [data-tload="${keepIt}"]`);
  await A.click("#tkSave");
  await A.locator("#tkNameIn").press("End");
  await A.locator("#tkNameIn").pressSequentially("9");
  const typed = await A.inputValue("#tkNameIn"),
    scroll = await A.evaluate(() => (document.querySelector("#truck").scrollTop = 150));
  const ship = async id => {
    await S.check(`#pickBody [data-pk="tick"][data-id="${id}"]`);
    await S.click('[data-pk="ship"]');
    return until(async () => (await get(`items/${id}`)).shippedAt);
  };
  await ship(gone);
  ok("Another phone ships an item: it leaves the plan", !!(await until(async () => !(await rows()).includes(gone) && (await counts(A)).of === 16)));
  const after = await A.evaluate(() => ({ v: document.activeElement.id, picked: document.querySelector('#tkOrder [aria-pressed="true"]')?.dataset.tload, scroll: document.querySelector("#truck").scrollTop }));
  ok("…the picked item, the box being typed in and the scroll stay", after.v === "tkNameIn" && /9$/.test(typed) && (await A.inputValue("#tkNameIn")) === typed && after.picked === keepIt && Math.abs(after.scroll - scroll) < 2, JSON.stringify({ after, typed, scroll, keepIt }));
  const off = (await rows())[1];
  await S.click(`#pickBody [data-pk="rm"][data-id="${off}"]`);
  ok("…one taken off the list on another phone leaves the plan too", !!(await until(async () => !(await rows()).includes(off) && (await counts(A)).of === 15)));
  await A.focus("#tkOpen");
  await ship(keepIt);
  ok("…and when the picked one ships, nothing is picked and Open it goes", !!(await until(async () => !(await rows()).includes(keepIt))) && !(await A.isVisible("#tkOpen")) && /Tap an item/.test(await text(A, "#tkWhat")) && (await A.evaluate(() => document.activeElement.textContent === "Close")));

  // ---- Esc, Close, and the truck kept on this phone ----
  await A.keyboard.press("Escape");
  ok("Esc closes the open panel first, not the page", (await A.isHidden("#tkName")) && (await A.isVisible("#truck")));
  await A.evaluate(() => document.querySelector("#truck").click());
  await A.keyboard.type("D-2");
  await A.keyboard.press("Enter");
  ok("A tap on blank space or a dock label scanned with a scanner gun leaves the page open, and says to close it first", (await A.isVisible("#truck")) && (await A.isHidden("#scan")) && /Close the truck page first/.test(await text(A, "#toast")), await text(A, "#toast"));
  await A.setViewportSize({ width: 863, height: 360 });
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 120));
  await A.locator("#tkDraw [data-tload]").first().click();
  ok("On a phone held sideways, tapping an item shows its bar on screen", await A.evaluate(() => { const b = document.querySelector("#tkOpen").getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }));
  await A.setViewportSize({ width: 412, height: 839 });
  await A.click('#truck [data-close="truck"]');
  ok("Close goes back to the pick list, the cursor on Plan truck", (await A.isHidden("#truck")) && (await A.isVisible("#pickBody")) && (await A.evaluate(() => document.activeElement.dataset.pk === "truck" && !document.querySelector("#pick").inert)));
  await A.reload();
  await A.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await A.click("#pickOv");
  await A.click('[data-pk="truck"]');
  ok("The truck picked is kept on this phone", (await text(A, "#tkTruckName")) === "Reefer 1");
  ok("…and so is Flat", (await A.isVisible("#tkDraw svg")) && (await A.getAttribute("#tkFlat", "aria-pressed")) === "true");
  // A size typed on this phone before TP:6 isn't lost. (Closed first: the page keeps the truck picked as it hears of it.)
  await A.click('#truck [data-close="truck"]');
  await A.evaluate(() => localStorage.setItem("ns-truck", JSON.stringify({ truck: "box26", sizes: { box26: { l: 288, w: 96, h: 90, doorW: 92, doorH: 71, maxLbs: 9500 } } })));
  await A.reload();
  await A.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  await A.click("#pickOv");
  await A.click('[data-pk="truck"]');
  ok("A size typed on this phone before is still picked, listed as your size", (await truckRows(A)).includes("26 ft box truck, your size*") && /72 in, the door is 71 in/.test(await text(A, "#tkLeft")), (await truckRows(A)).join());
  await pickTruck(A, "53 ft trailer");
  await A.keyboard.press("Escape");
  ok("Esc on the page closes only it: the pick list is still open", (await A.isHidden("#truck")) && (await A.isVisible("#pickBody")));

  // ---- Open it ----
  await A.click('[data-pk="truck"]');
  await A.locator("#tkOrder [data-tload]").first().click();
  await A.click("#tkOpen");
  ok("Open it leaves for the item, as search does", !!(await until(() => A.isVisible("#floorDlg"))) && (await A.isHidden("#truck")) && (await A.isHidden("#pick")));

  // ---- a computer, and a truck nothing can go in ----
  await S.click('[data-pk="truck"]');
  await S.locator("#tkOrder [data-tload]").nth(3).click();
  await until(() => in3d(S, () => window.__app.truck3d()?.count() > 0), 20000);
  await S.waitForTimeout(500);
  await S.screenshot({ path: SHOTS + "truck-desktop-night-3d.png" });
  const n3d = await in3d(S, () => window.__app.truck3d().count());
  await pickTruck(S, "53 ft trailer");
  ok("On a computer, another truck chosen is drawn in 3D too", !!(await until(() => in3d(S, n => window.__app.truck3d().count() > n, n3d))), String(n3d));
  await S.waitForTimeout(500);
  await S.screenshot({ path: SHOTS + "truck-desktop-night-3d-trailer.png" });
  await pickTruck(S, "26 ft box truck");
  await S.click("#tkFlat");
  const wide = await numbers(S);
  ok("On a computer the numbers are inside their items too", wide.n > 5 && !wide.bad.length, JSON.stringify(wide));
  await S.screenshot({ path: SHOTS + "truck-desktop-night.png" });
  await truckRows(S);
  await S.click("#tkAddTruck");
  await typeTruck(S, { name: "Tiny", doorH: 24, doorW: 24 });
  await S.waitForSelector("#tkDraw svg", { timeout: 2000 }).catch(() => {});
  ok("A door only the small box fits leaves just that one", (await counts(S)).fit === 1, await text(S, "#tkTiles"));
  await truckRows(S);
  await S.click('[aria-label="Change Tiny"]');
  await typeTruck(S, { h: 36, maxLbs: 1 });
  const small1 = await S.evaluate(() => document.querySelector("#tkOrder [data-tload]").dataset.tload);
  await S.click('#truck [data-close="truck"]');
  await S.click(`#pickBody [data-pk="rm"][data-id="${small1}"]`);
  await S.click('[data-pk="truck"]');
  ok("An empty truck says why instead of a bare box", /Nothing can go on this truck: .*too big for/.test(await text(S, "#tkDraw")) && !(await S.$("#tkDraw svg")), await text(S, "#tkDraw"));
  await truckRows(S);
  await S.click('[aria-label="Change Tiny"]');
  await S.click("#tkDelTruck");
  ok("A deleted truck goes for everyone, and who had it picked is back on the usual box truck", (await text(S, "#tkTruckName")) === "26 ft box truck" && !!(await until(async () => Object.values((await get("meta/trucks")).trucks).map(t => t.name).join() === "Reefer 1")));

  // ---- stops (TP:4): two jobs, moved into another order ----
  const add = async (p, words) => { await p.fill("#pickIn", words); await p.click('#pickAdd [type="submit"]'); };
  const stops = p => p.evaluate(() => [...document.querySelectorAll("#tkStops li")].map(l => l.querySelector("b").textContent + (l.querySelector(".tkmiss") ? " | " + l.querySelector(".tkmiss").textContent : "")).join(" / "));
  // The first item loaded: its job, its colour in the drawing, and whether that is its stop's.
  const firstOn = p => p.evaluate(() => { const b = document.querySelector("#tkOrder [data-tload]"), job = b.querySelector("b").textContent, c = e => getComputedStyle(e); return { job, fill: c(document.querySelector(`#tkDraw [data-tload="${b.dataset.tload}"] rect`)).fill, stop: c([...document.querySelectorAll("#tkStops li")].find(l => l.querySelector("b").textContent === job).querySelector(".tkstop")).backgroundColor }; });
  const reopen = async p => { await p.reload(); await p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }); await p.click("#pickOv"); };
  await S.click('#truck [data-close="truck"]');
  await S.click('[data-pk="clear"]');
  await until(async () => !(await get("meta/picklist"))?.ids?.length);
  await reopen(A);
  await add(A, "Harbor Library");
  await A.click('[data-pk="truck"]');
  await pickTruck(A, "26 ft box truck");
  ok("One job: no Stops list, the page as it was", (await A.isVisible("#tkOrder [data-tload]")) && (await A.isHidden("#tkStopBox")) && !(await A.$("#tkOrder .cthead")) && !/Stop \d/.test(await text(A, "#tkSide")));
  await A.click('#truck [data-close="truck"]');
  await add(A, "Annex 3");
  await A.click('[data-pk="truck"]');
  const before = await stops(A), on1 = await firstOn(A);
  ok("Two jobs are two stops, in the order they were added; a full truck leaves the first one short, by name", before === "Harbor Library | Short 2 items: no room left / Annex 3" && /Harbor Library\. A second truck/.test(await text(A, "#tkLeft")), before + (await text(A, "#tkLeft")));
  ok("…the last stop loads first, in its own colour", on1.job === "Annex 3" && on1.fill === on1.stop && /^Stop 2 · Annex 3$/.test(await text(A, "#tkOrder li")), JSON.stringify(on1));
  await A.click('[data-tmove="1"][aria-label^="Move Harbor Library down"]');
  const now = await stops(A), on2 = await firstOn(A), cur = await A.evaluate(() => document.activeElement.getAttribute("aria-label"));
  ok("A stop moved down: the other is short now, and the drawing and the order follow", now === "Annex 3 | Short 2 items: no room left / Harbor Library" && on2.job === "Harbor Library" && on2.fill === on2.stop && on2.fill === on1.fill, now + JSON.stringify(on2));
  ok("…the cursor goes to its Up, as Down can't be pressed at the end", /^Move Harbor Library up, now stop 2 of 2$/.test(cur), cur);

  // ---- what is OK to stack on ----
  await A.locator("#tkOrder [data-tload]").first().click();
  await A.click("#tkOk");
  ok("OK to stack on, on the picked crate: another goes on it, and the list says so", (await A.getAttribute("#tkOk", "aria-pressed")) === "true" && (await counts(A)).fit === 11 && /On top of \d+/.test(await text(A, "#tkOrder")) && /^1 item OK to stack on ?1 item is stacked$/.test(await text(A, "#tkStackN")), (await text(A, "#tkStackN")) + JSON.stringify(await counts(A)));
  const pair = await numbers(A), tops = await A.evaluate(() => [...document.querySelectorAll("#tkDraw text")].map(t => t.textContent).filter(t => t.includes("+")));
  ok("…the drawing has both numbers on the one on top, bottom first, inside it", tops.length === 1 && +tops[0].split("+")[0] < +tops[0].split("+")[1] && pair.n === 10 && !pair.bad.length, JSON.stringify({ tops, pair }));
  await A.click("#tkChoose");
  ok("Choose lists every item to tick, at least 44 px tall", (await A.locator("#tkPick [data-tok]").count()) === 12 && (await A.locator("#tkPick [data-tok]:checked").count()) === 1 && (await A.evaluate(() => document.querySelector("#tkPick [data-tall]").indeterminate)) && !(await small(A)).length, (await small(A)).join());
  await A.focus('#tkPick [data-tall="crate"]');
  await A.keyboard.press("Space");
  const ticks = await A.locator("#tkPick [data-tok]:checked").count();
  await A.keyboard.type("D-2");
  await A.keyboard.press("Enter");
  ok("…a dock label scanned with the cursor on a tick box says to close the page first", !!(await until(() => A.evaluate(() => { const t = document.querySelector("#toast"); return !t.hidden && /Close the truck page first/.test(t.textContent); }), 3000)) && (await A.isVisible("#truck")) && (await A.locator("#tkPick [data-tok]:checked").count()) === ticks);
  ok("…all of a type with one tick: now everything fits and no stop is short", (await A.locator("#tkPick [data-tok]:checked").count()) === 12 && (await counts(A)).fit === 12 && !/Short/.test(await stops(A)) && (await A.evaluate(() => document.activeElement.dataset.tall)) === "crate");

  // ---- another phone adds a third job ----
  const sees = () => A.evaluate(() => ({ cur: JSON.stringify(document.activeElement.dataset), picked: document.querySelector('#tkOrder [aria-pressed="true"]')?.dataset.tload, top: Math.round(document.activeElement.getBoundingClientRect().top), ticks: document.querySelectorAll("#tkPick [data-tok]:checked").length }));
  await A.focus('#tkPick [data-tok]:not([data-tok="truck20"])');
  const had = await sees();
  await add(S, "Depot 9");
  ok("Another phone adds a job: it is the last stop", !!(await until(async () => (await stops(A)) === "Annex 3 / Harbor Library / Depot 9")), await stops(A));
  const has = await sees();
  ok("…the ticks, the picked item and the cursor stay, the list where it was on screen", had.ticks === 12 && !!had.picked && JSON.stringify(had) === JSON.stringify(has), JSON.stringify({ had, has }));
  ok("…its pallet has no weight, so it can't be ticked, and says why", (await A.isDisabled('#tkPick [data-tok="truck40"]')) && /No weight entered, so nothing can go on it/.test(await text(A, "#tkPick")));
  // How it works (TP:9): the guide over the page, its own Esc, and the page under it as it was.
  await A.click('#tkPlanBtns [data-guide="truck"]');
  const guide = !!(await until(() => A.evaluate(() => { const s = document.querySelector("#g-truck summary"), r = s.getBoundingClientRect(); return document.querySelector("#g-truck").open && document.activeElement === s && s.contains(document.elementFromPoint(r.left + 40, r.top + r.height / 2)); }))); // it scrolls there a frame later
  await A.keyboard.press("Escape");
  ok("How it works opens the guide at Plan and load a truck, over the page; Esc closes only the guide", guide && (await A.isHidden("#guide")) && (await A.isVisible("#tkPick")) && (await A.evaluate(() => document.activeElement.textContent)) === "How it works", String(guide));
  await A.keyboard.press("Escape");
  ok("Esc closes Choose first, not the page", (await A.isHidden("#tkPick")) && (await A.isVisible("#truck")));
  await A.click('[data-tby="customer"]');
  ok("By customer: a customer's two jobs are one stop", (await stops(A)) === "Test Builders / Northside Demo" && /2 jobs · 7 items/.test(await text(A, "#tkStops")), await text(A, "#tkStops"));
  await A.click('[data-tby="job"]');
  // The 3D truck: as many items, and the first and last loaded in the colours the flat view has.
  const ends = () => A.evaluate(() => { const r = [...document.querySelectorAll("#tkOrder [data-tload]")]; return [r[0], r.at(-1)].map(b => b.dataset.tload); });
  const colors3d = async () => A.evaluate(ids => ids.map(id => window.__app.truck3d()?.colorOf(id)), await ends());
  await A.click("#tk3d");
  await until(() => in3d(A, () => window.__app.truck3d()?.count() > 0), 20000);
  const in3 = await in3d(A, () => window.__app.truck3d()?.count()), was3 = await colors3d();
  await A.click('[data-tmove="-1"][data-tstop="depot 9"]');
  await A.click('[data-tmove="-1"][data-tstop="depot 9"]');
  const now3 = await colors3d();
  ok("In 3D too: every item, in its stop's colour, and again once a stop is moved", in3 === (await counts(A)).fit && was3.join() === "#7a62b3,#2f79b0" && now3.join() === "#7a62b3,#2f79b0" && (await in3d(A, () => window.__app.truck3d().colorOf("truck40"))) === "#2f79b0", JSON.stringify({ in3, was3, now3 }));
  await A.click('[data-tmove="1"][data-tstop="depot 9"]');
  await A.click('[data-tmove="1"][data-tstop="depot 9"]');
  await A.click("#tkFlat");
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.screenshot({ path: SHOTS + "truck-phone-day-stops.png" });
  await reopen(A);
  await A.click('[data-pk="truck"]');
  ok("The order and the ticks are kept on this phone", (await stops(A)) === "Annex 3 / Harbor Library / Depot 9" && /^12 items OK/.test(await text(A, "#tkStackN")), (await stops(A)) + (await text(A, "#tkStackN")));
  // The one with no weight, entered here (WD:3). What is being typed stays when another phone's change is drawn.
  await add(S, "Attic 2");
  await until(async () => /2 items have no weight/.test(await text(A, "#tkNoWt")));
  await A.click("#tkEnter");
  await A.fill('[data-twt="truck40"]', "0");
  await A.keyboard.press("Enter");
  const refused = /whole pounds from 1 to 10,000/.test(await text(A, "#tkWts")) && !(await small(A)).length;
  await A.fill('[data-twt="truck40"]', "64");
  await put("items/truck41", { ...(await get("items/truck41")), weight: 51, ch: new Date() });
  await until(async () => (await seen(A, "[data-twt]")) === 1);
  await A.locator('[data-twt="truck40"]').press("End");
  await A.keyboard.type("0");
  await A.keyboard.press("Enter");
  const weighed = await until(async () => { const i = await get("items/truck40"); return i.weight && i; });
  ok("A weight that's missing is entered on the page, and then the axles are OK", refused && weighed?.weight === 640 && weighed.hist?.at(-1).what === "weight" && (await A.isHidden("#tkNoWt")) && /Front axle .* OK.*Whole truck .* OK/.test(await text(A, "#tkAxleRows")), JSON.stringify(weighed) + (await text(A, "#tkAxleRows")) + (await small(A)).join());
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="clear"]');
  await add(A, "Harbor Library, Annex 3");
  await A.click('[data-pk="truck"]');
  ok("…and forgotten once the list is cleared", /^Harbor Library.* \/ Annex 3/.test(await stops(A)) && /^Nothing is stacked/.test(await text(A, "#tkStackN")), (await stops(A)) + (await text(A, "#tkStackN")));
  // ---- loading step by step (TP:5): ten of the twelve crates, two stops ----
  const plan = await rows(), at1 = () => text(A, "#tkProgN"), step = () => text(A, "#tkStep"), news = async () => ((await A.isVisible("#tkNews")) ? text(A, "#tkNewsSay") : "");
  const press = async sel => { await A.waitForTimeout(400); await A.click(sel); }; // pressed again sooner, it counts once
  const label = async id => (await get(`items/${id}`)).code.replace("I-", "");
  const drawn = () => A.evaluate(() => { const g = [...document.querySelector("#tkDraw svg").querySelectorAll(".tkitem")], later = g.filter(e => e.matches(".later")); return { solid: g.length - later.length, later: later.length, words: later.filter(e => e.querySelector("text")).length, now: g.filter(e => e.matches(".now")).map(e => e.dataset.tload).join() }; });
  await A.click("#tkStart");
  ok("Start loading: the first item, where to get it, where it goes, which way and its stop", (await at1()) === "1 of 10" && (await step()).includes(await label(plan[0])) && /Get it from ?Floor A.*Put it ?(Left|Right) side, against the front wall ?Which way ?Long side (along|across) the truck ?Stop ?2 ?Annex 3/.test(await step()), await step());
  ok("…the truck, its size and the stops can't be changed, Back can't be pressed yet, buttons at least 44 px", (await A.isVisible("#tkStop")) && !(await seen(A, "#tkTruckBtn, #tkPlanBtns, #tkSide, #truck .dclose")) && (await A.isDisabled("#tkBack")) && !(await small(A)).length, (await small(A)).join());
  await A.setViewportSize({ width: 375, height: 667 });
  const low = await A.evaluate(() => ({ foot: document.querySelector("#tkFoot").getBoundingClientRect().top, lines: [...document.querySelectorAll("#tkStep .tksthead, #tkStep dd")].map(e => e.getBoundingClientRect().bottom) }));
  ok("On a small phone in Flat every line of the step is above the buttons, without scrolling (TP:10)", (await A.isVisible("#tkDraw svg")) && low.lines.length === 5 && low.lines.every(y => y <= low.foot), JSON.stringify(low));
  await A.setViewportSize({ width: 412, height: 839 });
  await A.locator("#tkNext").dblclick();
  ok("…pressed twice at once, Loaded, next counts once", (await at1()) === "2 of 10", await at1());
  await press("#tkNext");
  const d3 = await drawn();
  ok("Two loaded: they and this one are drawn whole, the seven after it as outlines without numbers", (await at1()) === "3 of 10" && d3.solid === 3 && d3.later === 7 && !d3.words && d3.now === plan[2], JSON.stringify(d3));
  await A.click("#tk3d");
  await until(() => in3d(A, () => window.__app.truck3d()?.count() > 0), 20000);
  const t3 = await in3d(A, p => { const v = window.__app.truck3d(); return { n: v.count(), later: v.later(), now: v.picked() === p[2], first: v.colorOf(p[0]), last: v.colorOf(p[9]) }; }, plan);
  ok("…in 3D too, what is loaded in its stop's colour and this one lit", JSON.stringify(t3) === JSON.stringify({ n: 10, later: 7, now: true, first: "#ad5f22", last: null }), JSON.stringify(t3));
  const seen1 = await A.evaluate(id => window.__app.truck3d().screenOf(id), plan[0]);
  await A.touchscreen.tap(seen1.x, seen1.y);
  await A.waitForTimeout(200);
  ok("…a tap on another item leaves this one lit", (await in3d(A, () => window.__app.truck3d().picked())) === plan[2] && (await at1()) === "3 of 10");
  await A.click("#tkFlat");
  await press("#tkBack");
  ok("Back goes one back", (await at1()) === "2 of 10" && (await drawn()).later === 8);
  await A.keyboard.type("D-2");
  await A.keyboard.press("Enter");
  ok("…a dock label scanned while loading says to close the page first", !!(await until(async () => /Close the truck page first/.test(await text(A, "#toast")) && (await A.isVisible("#toast")), 3000)) && (await at1()) === "2 of 10");
  const pickedNow = async () => (await get("meta/picklist")).picked || [];
  const oneTick = await until(async () => (await pickedNow()).join() === plan[0]);
  ok("…what is loaded is ticked on the pick list, Back took its tick off, and nothing shipped", oneTick && !(await get(`items/${plan[0]}`)).shippedAt, JSON.stringify(await pickedNow()));

  // ---- another phone ships one that is still to load ----
  // Straight to the database: the pick list's Ship would send everything ticked, and so what is loaded here too.
  const shipOne = async id => { await put(`items/${id}`, { ...(await get(`items/${id}`)), status: "shipped", shippedAt: Date.now(), dock: 1, ch: new Date() }); return A.waitForFunction(i => window.__app.peek(i)?.shippedAt, id); };
  const nextAt = () => A.evaluate(() => Math.round(document.querySelector("#tkNext").getBoundingClientRect().top));
  await A.focus("#tkNext");
  const y1 = await nextAt();
  await shipOne(plan[4]);
  ok("Another phone ships a later item: it is said by name, with an offer of the new plan", !!(await until(async () => /The plan has changed/.test(await news()))) && (await news()).includes(`${await label(plan[4])} Annex 3 crate has shipped`) && (await A.isVisible("#tkAgain")), await news());
  ok("…the step, the cursor and the button stay where they were", (await at1()) === "2 of 10" && Math.abs((await nextAt()) - y1) < 2 && (await A.evaluate(() => document.activeElement.id)) === "tkNext" && (await drawn()).later === 7, String([y1, await nextAt()]));
  await A.screenshot({ path: SHOTS + "truck-phone-loading-news.png" });
  await press("#tkKeepOn");
  for (let k = 0; k < 3; k++) await press("#tkNext");
  ok("Keep going: said once, and the steps go on past the one that shipped, on the numbers they had", (await news()) === "" && (await at1()) === "6 of 10", (await at1()) + (await news()));

  // ---- stop, open the map again, and go on ----
  await A.keyboard.press("Escape");
  ok("Esc while loading goes back to the plan, not off the page", (await A.isVisible("#tkSide")) && (await A.isHidden("#tkSteps")) && /^4 of 9 loaded\./.test(await text(A, "#tkGot")) && (await text(A, "#tkStart")) === "Continue loading", await text(A, "#tkGot"));
  await reopen(A);
  await A.click('[data-pk="truck"]');
  await until(async () => /^4 of 9 loaded\./.test(await text(A, "#tkGot")));
  // The map closed right after Loaded, next: the phone knows the item is loaded, but its tick was never sent.
  const pl5 = await get("meta/picklist");
  await put("meta/picklist", { ...pl5, picked: pl5.picked.filter(id => id !== plan[3]) });
  await A.waitForTimeout(500);
  await A.click("#tkStart");
  ok("Continue loading ticks what is loaded and lost its tick when the map was closed", !!(await until(async () => (await pickedNow()).includes(plan[3]), 4000)), JSON.stringify(await pickedNow()));
  ok("Continue loading picks up where it was, the map opened again in between", (await at1()) === "6 of 10" && (await news()) === "", (await at1()) + (await news()));
  await shipOne(plan[7]);
  await until(news);
  await press("#tkAgain");
  const again = await at1();
  ok("Start again with the new plan: what is loaded and stays in place counts, what moves is said to come off", / of 10$/.test(again) && (again === "5 of 10" || /Take off the truck first/.test(await news())), again + (await news()));
  if (await A.isVisible("#tkKeepOn")) await press("#tkKeepOn");
  // ---- what is loaded ships while the rest is loaded ----
  while (+(await at1()).split(" ")[0] < 7) await press("#tkNext");
  const inIt = await A.evaluate(() => { const g = [...document.querySelector("#tkDraw svg").querySelectorAll(".tkitem")]; return { on: g.filter(e => !e.matches(".later, .now")).map(e => e.dataset.tload), now: g.find(e => e.matches(".now")).dataset.tload }; });
  await shipOne(inIt.on[0]);
  await A.waitForTimeout(500);
  ok("Something loaded ships: nothing to say, and it stays in the drawing", inIt.on.length === 6 && (await at1()) === "7 of 10" && (await news()) === "" && (await drawn()).solid === 7, (await at1()) + (await news()));
  await shipOne(inIt.now);
  await until(news);
  ok("…then a new plan isn't offered, as it would put others in its place", (await at1()) === "8 of 10" && !(await A.isVisible("#tkAgain")) && (await A.isVisible("#tkKeepOn")) && /can't be made again/.test(await news()), (await at1()) + (await news()));
  await press("#tkKeepOn");
  await press("#tkStop");
  ok("…and stopped half way, it is still remembered", /^6 of 9 loaded\./.test(await text(A, "#tkGot")), await text(A, "#tkGot"));
  await A.click("#tkStart");
  for (let k = 0; k < 10 && (await A.isVisible("#tkNext")); k++) await press("#tkNext");
  ok("After the last one: all are loaded, and Close goes back to the plan", /^All 9 items are loaded/.test(await step()) && (await A.isVisible("#tkEnd")), await step());
  // ---- Ship on the last screen: this truck's items only, with Undo ----
  {
    const toGo = +(await text(A, "#tkShipGo")).match(/\d+/)[0], left = async l => (await Promise.all(l.picked.map(id => get(`items/${id}`)))).filter(i => !i.shippedAt).length;
    const pl = (await until(async () => { const l = await get("meta/picklist"); return (await left(l)) === toGo && l; }, 5000)) || (await get("meta/picklist")), other = "truck40";
    await put("meta/picklist", { ...pl, ids: [...pl.ids, other], picked: [...pl.picked, other] }); // ticked on another phone, for another truck
    const all = async () => Promise.all(pl.picked.map(id => get(`items/${id}`))), stay = async () => (await all()).filter(i => !i.shippedAt).length;
    const n = await stay(), says = await text(A, "#tkShipGo"), tiny = await small(A);
    await A.screenshot({ path: SHOTS + "truck-phone-loading-end.png" });
    await A.selectOption("#tkDock", "2");
    await A.waitForTimeout(500); // the last Loaded, next and this can't be one press
    await press("#tkShipGo");
    const went = await until(async () => (await stay()) === 0);
    ok("Ship on the last screen: what is on this truck goes, from the dock chosen, and what else is ticked stays", went && n > 1 && says === `Ship ${n} items` && !tiny.length && !(await get(`items/${other}`)).shippedAt && (await all()).some(i => i.dock === 2) && (await A.isHidden("#tkShip")) && /^Shipped\./.test(await text(A, "#tkThen")) && /^Print packing slip/.test(await text(A, "#tkSlips")) && (await A.isVisible("#tkSlips")), JSON.stringify({ says, n, tiny, other, stay: await stay() }));
    await A.click("#toast [data-undo]");
    ok("…Undo brings them back, and Ship is offered again", !!(await until(async () => (await stay()) === n)) && (await text(A, "#tkShipGo")) === says);
    await put("meta/picklist", pl);
    await until(async () => !(await A.isVisible("#tkNews")));
  }
  await press("#tkEnd");
  ok("…which still says so", /^9 of 9 loaded\./.test(await text(A, "#tkGot")) && (await A.isVisible("#tkOver")), await text(A, "#tkGot"));

  // ---- the printed loading sheet ----
  await A.evaluate(() => (window.print = () => (window.__sheet = document.querySelector("#printArea").innerHTML)));
  await A.click("#tkOver"); // asks first
  ok("Start over begins the plan as it is now, from the first item", /^1 of \d+$/.test(await at1()) && (await A.isDisabled("#tkBack")), await at1());
  // ---- one that can't be found ----
  {
    const gone = (await drawn()).now, all = (await rows()).length, said = await label(gone);
    await press("#tkLeave");
    const next = await at1(), then = await text(A, "#tkThen"), tiny = await small(A);
    await A.screenshot({ path: SHOTS + "truck-phone-left-behind.png" });
    await press("#tkBack");
    const back = await at1();
    await press("#tkLeave");
    for (let k = 0; k < 20 && ((await A.isVisible("#tkNext")) || (await A.isVisible("#tkNews"))); k++) await press((await A.isVisible("#tkNews")) ? "#tkKeepOn" : "#tkNext");
    const pl = await until(async () => { const l = await get("meta/picklist"); return l.picked.length >= all - 1 && l; });
    ok("Leave it behind: on to the next, Back brings it back; at the end it is said, isn't ticked, and isn't shipped with the rest", /^[2-9] of/.test(next) && then.startsWith(`Left behind: ${said} `) && !tiny.length && /^1 of/.test(back) && (await step()).includes("Left behind while loading") && pl?.ids.includes(gone) && !pl.picked.includes(gone) && (await text(A, "#tkShipGo")) === `Ship ${all - 1} items`, JSON.stringify({ next, then, tiny, back, step: await step(), ship: await text(A, "#tkShipGo"), all }));
    await A.screenshot({ path: SHOTS + "truck-phone-left-behind-end.png" });
    await press("#tkEnd");
    ok("…and the plan's page lists it as left behind too", /Left behind while loading/.test(await text(A, "#tkLeft")), await text(A, "#tkLeft"));
    await A.click("#tkOver");
  }
  await press("#tkStop");
  await A.click("#tkPrint");
  const codes = await Promise.all((await rows()).map(label)),
    sheet = await A.evaluate(() => { const d = document.createElement("div"); d.innerHTML = window.__sheet || ""; return { items: [...d.querySelectorAll("tbody tr:not(.shhead)")].map(r => r.cells[2].textContent.split(" ")[0]), heads: [...d.querySelectorAll(".shhead")].map(r => r.textContent) }; });
  ok("The loading sheet has every item on the truck once, in order, under its stop", codes.length > 5 && sheet.items.join() === codes.join() && sheet.heads.join(" / ") === "Stop 2 · Annex 3 · Northside Demo / Stop 1 · Harbor Library · Test Builders", JSON.stringify(sheet));
  // A normal truck, 17 items for three stops and three left out, is one letter page, with large text on this phone too.
  const load = Array.from({ length: 17 }, (_, k) => { const [, l, w, h, weight] = [["crate", 60, 42, 40, 670], ["pallet", 48, 40, 48, 640], ["box", 40, 36, 30, 210]][k % 3]; return { id: `n${k}`, l, w, h, weight, stop: k % 3 }; }),
    pack = packTruck({ truck: TRUCKS.box26, items: load, stops: [0, 1, 2], stackOn: load.map(i => i.id) }),
    page1 = sheetHtml({
      truck: TRUCKS.box26, weights: legWeights({ truck: TRUCKS.box26, placed: pack.placed, items: load, stops: [0, 1, 2] }), // The longest box: both bars, straps and a liftgate that takes none of them.
      holding: holdingOf({ truck: { ...TRUCKS.box26, liftgate: 1 }, placed: pack.placed.map(p => ({ ...p, x: p.x + 1 })), items: load, stops: [0, 1, 2] }), totals: pack.totals, name: "GK Logistics", stops: WHO.map(([who, name]) => ({ key: name, name, who })), left: [{ why: "Would go over the weight limit", names: ["0M4K Ridgeview Elementary box", "0X5R Ridgeview Elementary crate", "0C6P Ridgeview Elementary pallet"] }],
      rows: pack.placed.map((p, k) => { const i = load.find(x => x.id === p.id); return { ...p, n: k + 1, stop: i.stop, label: `0A${10 + k}`, type: "Un-palletized", size: `${i.l}×${i.w}×${i.h}`, weight: i.weight, from: "Aisle C, Bottom level, bay 12", put: "Right side, 13 ft 10 in from front" }; }),
    });
  const pagesAt = async big => {
    await S.evaluate(([h, b]) => { document.documentElement.dataset.text = b ? "big" : ""; document.querySelector("#printArea").innerHTML = h; document.body.classList.add("printing"); }, [page1, big]);
    const pdf = (await S.pdf({ preferCSSPageSize: true })).toString("latin1");
    await S.evaluate(() => { document.body.classList.remove("printing"); document.querySelector("#printArea").innerHTML = ""; });
    return (pdf.match(/\/Type\s*\/Page\b/g) || []).length;
  };
  const sheets = [await pagesAt(false), await pagesAt(true)];
  ok("A normal truck's loading sheet prints on one page, large text on or off", pack.placed.length === 17 && sheets.join() === "1,1", `${pack.placed.length} items, pages ${sheets}`);

  // ---- saved plans (TP:6): a worker saves one, the pick list is cleared, someone else opens it ----
  const sub = p => text(p, "#tkSub"), planDocs = () => list("plans"), planRow = (p, name) => p.locator("#tkPlanList li").filter({ has: p.locator(`b:text-is("${name}")`) });
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="clear"]');
  await add(A, "Harbor Library, Annex 3");
  await A.click('[data-pk="truck"]');
  await A.click('[data-tmove="1"][aria-label^="Move Harbor Library down"]');
  const mine = await counts(A), order = await stops(A);
  await A.click("#tkSave");
  const offered = await A.inputValue("#tkNameIn");
  await A.keyboard.type(codeFor(9020));
  await A.keyboard.press("Enter");
  ok("Save plan offers the stops' names, and a label scanned into the box isn't taken as the name (standard 22)", offered === "Annex 3, Harbor Library" && /That's a label/.test(await text(A, "#tkNameMsg")) && !(await planDocs()).length && !(await small(A)).length, offered + (await small(A)).join());
  await A.fill("#tkNameIn", "Thursday, north route");
  await A.keyboard.press("Enter");
  const doc1 = await until(async () => (await planDocs())[0]);
  ok("…saved by a worker: what it is worked out from, and the page says so", doc1?.name === "Thursday, north route" && doc1.ids.length === mine.of && doc1.truck.name === "26 ft box truck" && doc1.fit === mine.fit && !doc1.placed && /^Thursday, north route · \d+ items · saved$/.test(await sub(A)) && (await text(A, "#tkSave")) === "Saved", (await sub(A)) + JSON.stringify(doc1));
  // ---- on a second phone Plan truck opens that plan, and says so when the pick list has changed; after picking, loading is next ----
  if (await S.isVisible("#truck")) await S.click('#truck [data-close="truck"]');
  const onList = await get("meta/picklist"), lastOne = doc1.ids[0];
  await S.click('[data-pk="truck"]');
  ok("Plan truck on a second phone opens the saved plan of the same items, its stops in the order set", !!(await until(async () => /^Thursday, north route .* saved$/.test(await sub(S)), 3000)) && (await stops(S)) === order && (await S.isHidden("#tkListed")), (await sub(S)) + (await stops(S)));
  await S.click('#truck [data-close="truck"]');
  await put("meta/picklist", { ...onList, ids: [...onList.ids.slice(1), "truck40", "truck00"] });
  await until(async () => (await S.locator('#pickBody [data-id="truck40"]').count()) > 0);
  await S.click('[data-pk="truck"]');
  const differs = await S.textContent("#tkListedSay", { timeout: 1000 }).catch(() => ""), ownPlan = await sub(S), lineTiny = await small(S);
  await S.screenshot({ path: SHOTS + "truck-desktop-list-differs.png" });
  await S.click("#tkListedGo", { timeout: 1000 }).catch(() => {});
  ok("…the pick list changed since: its own plan, with a line saying how the saved one differs and a button that opens it", differs === "The pick list isn't the same as Thursday, north route, a saved plan: 2 items aren't in the plan, 1 item isn't on the list." && /^From the pick list/.test(ownPlan) && !lineTiny.length && /^Thursday, north route/.test(await sub(S)), differs + ownPlan + lineTiny.join());
  await S.click('#truck [data-close="truck"]');
  await put("meta/picklist", { ...onList, picked: onList.ids.filter(id => id !== lastOne) });
  await until(async () => (await S.locator('#pickBody [data-pk="tick"]:checked').count()) === onList.ids.length - 1 && !(await S.locator('#pickBody [data-id="truck40"]').count()));
  await S.click('[data-pk="scan"]');
  await S.fill("#codeIn", (await get(`items/${lastOne}`)).code.slice(2));
  await S.press("#codeIn", "Enter");
  const said = await text(S, "#sstate");
  await S.screenshot({ path: SHOTS + "truck-desktop-all-picked.png" });
  await S.click('#sstate [data-sc="load"]', { timeout: 1000 }).catch(() => {});
  ok("All picked with a saved truck plan: the scanner offers Start loading, not a dock label, and the first item is already picked", /All picked: load the truck next\./.test(said) && !/dock label/.test(said) && /Get it ?Already picked/.test(await text(S, "#tkStep")) && /, already picked$/.test(await text(S, "#tkThen")), said + (await text(S, "#tkStep")));
  await S.screenshot({ path: SHOTS + "truck-desktop-already-picked.png" });
  if (await S.isVisible("#tkStop")) await S.click("#tkStop");
  if (await S.isVisible("#truck")) await S.click('#truck [data-close="truck"]');
  await S.screenshot({ path: SHOTS + "truck-desktop-pick-list-load.png" });
  await S.click('[data-pk="clear"]');
  await S.click('[data-pk="plans"]');
  await until(() => planRow(S, "Thursday, north route").isVisible());
  await S.screenshot({ path: SHOTS + "truck-desktop-night-plans.png" });
  await planRow(S, "Thursday, north route").locator("button").click();
  const theirs = await counts(S);
  ok("The pick list cleared, someone else opens it: as many items, the same stops, and the list stays empty", JSON.stringify(theirs) === JSON.stringify(mine) && (await stops(S)) === order && !(await get("meta/picklist")).ids?.length, JSON.stringify({ mine, theirs }) + (await stops(S)));

  // ---- both change it ----
  await S.click('[data-tmove="1"][aria-label^="Move Annex 3 down"]');
  says.no = true;
  await S.click('#truck [data-close="truck"]');
  ok("A change isn't saved by itself, and leaving asks first", /changes not saved/.test(await sub(S)) && /Leave without saving/.test(says.last) && (await S.isVisible("#truck")), (await sub(S)) + says.last);
  says.no = false;
  await pickTruck(A, "53 ft trailer");
  await A.click("#tkSave");
  await until(async () => (await planDocs())[0].truck.kind === "trailer");
  await S.waitForTimeout(500);
  await S.click("#tkSave");
  ok("Someone saved it meanwhile: it says who, and nothing is overwritten", /^Ana T\. saved Thursday, north route/.test(await text(S, "#tkClashSay")) && (await S.isVisible("#tkMine")) && (await planDocs())[0].truck.kind === "trailer", await text(S, "#tkClashSay"));
  await S.click("#tkMine");
  await S.fill("#tkNameIn", "South route");
  await S.keyboard.press("Enter");
  const two = await until(async () => { const l = await planDocs(); return l.length === 2 && l; });
  ok("…saving mine as a new plan keeps both", two && two.find(p => p.name === "South route").truck.kind === "box" && two.find(p => p.name === "Thursday, north route").truck.kind === "trailer" && /^South route .* saved$/.test(await sub(S)), await sub(S));

  // ---- one of its items ships ----
  const out = doc1.ids[0];
  await put(`items/${out}`, { ...(await get(`items/${out}`)), status: "shipped", rack: null, shippedAt: Date.now(), ch: new Date() });
  await S.click("#tkPlansBtn");
  ok("An item that ships leaves the plan, and the list says so", !!(await until(async () => (await counts(S)).of === mine.of - 1)) && /1 item has shipped since/.test(await planRow(S, "Thursday, north route").textContent()) && / saved$/.test(await sub(S)), (await text(S, "#tkPlanList")) + (await sub(S)));
  await planRow(S, "South route").getByText("Rename").click();
  await S.fill("#tkNameIn", "South, second truck");
  await S.keyboard.press("Enter");
  ok("Rename", !!(await until(async () => (await planDocs()).some(p => p.name === "South, second truck" && p.who === "Sam R."))));
  await S.click("#tkPlansBtn");
  await planRow(S, "South, second truck").getByText("Delete").click();
  const goneNow = await until(async () => (await planDocs()).length === 1);
  await S.click("#toast [data-undo]");
  ok("Delete, and its Undo puts it back", !!goneNow && !!(await until(async () => (await planDocs()).some(p => p.name === "South, second truck" && p.ids.length))) && /^From the pick list/.test(await sub(S)), await sub(S));
  await A.click("#tkPlansBtn");
  ok("…the list on a phone: every button at least 44 px", (await A.locator("#tkPlanList .tkacts button").count()) === 3 && !(await small(A)).length, (await small(A)).join());
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.screenshot({ path: SHOTS + "truck-phone-day-plans.png" });
  await A.keyboard.press("Escape");

  // ---- the plan open here follows a save made elsewhere, what was unticked too: the next save would put it back ----
  const NAME = "Thursday, north route", stacked = p => text(p, "#tkStackN"), thursday = async () => (await planDocs()).find(p => p.name === NAME);
  const openPlan = async p => { if (!(await p.isVisible("#tkPlans"))) await p.click("#tkPlansBtn"); await planRow(p, NAME).locator("button").first().click(); };
  await openPlan(S);
  await S.locator("#tkOrder [data-tload]").first().click();
  await S.click("#tkOk");
  await S.click("#tkSave");
  const ticked = await until(async () => /^1 item OK/.test(await stacked(A)));
  await S.click("#tkOk");
  await S.click("#tkSave");
  ok("What someone else ticks or unticks as OK to stack on, and saves, is so on a phone with the plan open", ticked && !!(await until(async () => /^Nothing is stacked/.test(await stacked(A)))) && / saved$/.test(await sub(A)), await stacked(A));

  // ---- one of our trucks made from the size typed on this phone, and deleted while someone has a plan open ----
  await S.evaluate(() => localStorage.setItem("ns-truck", JSON.stringify({ truck: "box26", sizes: { box26: { l: 288, w: 96, h: 90, doorW: 92, doorH: 71, maxLbs: 9500 } } })));
  await reopen(S);
  await S.click('[data-pk="plans"]');
  await openPlan(S);
  await S.click("#tkTruckBtn");
  await S.click("[data-tmine]");
  await typeTruck(S, { name: "Old box" });
  await until(async () => Object.values((await get("meta/trucks")).trucks).some(t => t.name === "Old box"));
  says.no = false;
  await S.click('#truck [data-close="truck"]');
  await S.click('[data-pk="plans"]');
  ok("Save as one of our trucks, with a saved plan open: the pick list's plan has the truck too, and your size is gone", (await truckRows(S)).join() === "Our trucks,Old box*,Reefer 1,Usual sizes,26 ft box truck,53 ft trailer,Sprinter 2500,Sprinter 3500", (await truckRows(S)).join());
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="plans"]');
  await A.keyboard.press("Escape");
  await pickTruck(A, "Old box");
  await openPlan(A);
  await S.click('[aria-label="Change Old box"]');
  await S.click("#tkDelTruck");
  const told = await until(async () => /Old box was deleted/.test(await text(A, "#toast")));
  ok("One of our trucks deleted elsewhere: the saved plan open here keeps its own, the pick list's plan goes back to the usual one", told && (await text(A, "#tkTruckName")) === "53 ft trailer" && / saved$/.test(await sub(A)), (await text(A, "#tkTruckName")) + (await sub(A)));

  // ---- loading a saved plan: how far it got is kept by plan ----
  await A.click("#tkStart");
  await press("#tkNext");
  await press("#tkNext");
  await A.keyboard.press("Escape");
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="plans"]');
  await until(() => planRow(A, NAME).isVisible());
  const planList = await until(async () => { const l = await get("meta/picklist"); return l.picked?.length === 2 && l; });
  ok("Loaded from a saved plan: what wasn't on the pick list is added to it, ticked", !!planList && planList.picked.every(id => planList.ids.includes(id)), JSON.stringify(await get("meta/picklist")));
  const listGot = [await A.isVisible("#tkGot"), await text(A, "#tkPlanList")];
  await openPlan(A);
  await A.click("#tkStart");
  await press("#tkNext");
  await reopen(A);
  await A.click('[data-pk="plans"]');
  await openPlan(A);
  ok("How far a saved plan is loaded is kept on this phone, for that plan only, and goes on from there", !listGot[0] && /2 of \d+ loaded, on this phone/.test(listGot[1]) && /^3 of \d+ loaded\./.test(await text(A, "#tkGot")), listGot[1] + (await text(A, "#tkGot")));

  // ---- saved with no signal, the page closed, and someone else saves it first ----
  await aCtx.setOffline(true);
  await A.locator('[data-tmove="1"]:not([disabled])').first().click();
  const mineNow = await A.evaluate(() => document.querySelector("#tkStops [data-tstop]").dataset.tstop);
  await A.click("#tkSave");
  const later = await text(A, "#toast");
  await A.click('#truck [data-close="truck"]');
  await openPlan(S);
  await pickTruck(S, "26 ft box truck");
  await S.click("#tkSave");
  await until(async () => (await thursday()).truck.kind === "box");
  await aCtx.setOffline(false);
  const kept = await until(async () => (await planDocs()).find(p => p.name === `${NAME} (mine)`), 40000);
  ok("Saved offline while someone else saved it: theirs stays, and mine is kept beside it", /will be saved for everyone when you're back online/.test(later) && (await thursday()).truck.kind === "box" && kept?.truck.kind === "trailer" && kept.order[0] === mineNow, later + JSON.stringify(kept));

  // ---- the same, but the whole map was closed before the signal came back ----
  await A.click('[data-pk="plans"]');
  await openPlan(A);
  await aCtx.setOffline(true);
  await A.locator('[data-tmove="1"]:not([disabled])').first().click();
  const mine2 = await A.evaluate(() => document.querySelector("#tkStops [data-tstop]").dataset.tstop);
  await A.click("#tkSave");
  await A.waitForTimeout(500); // the phone writes it down
  await A.goto("about:blank");
  await pickTruck(S, "53 ft trailer");
  await S.click("#tkSave");
  await until(async () => (await thursday()).truck.kind === "trailer");
  const copies = async () => (await planDocs()).filter(p => p.name === `${NAME} (mine)`), was = (await copies()).length;
  await aCtx.setOffline(false);
  await A.goto(BASE);
  const kept2 = await until(async () => (await copies()).length > was && (await copies()).find(p => p.id !== kept?.id && p.save !== kept?.save), 15000),
    toldIt = await until(async () => /Someone else changed Thursday, north route first/.test(await text(A, "#toast")), 3000);
  ok("…the same when the map itself was closed before the signal came back: opened again, it keeps mine beside theirs and says so", kept2?.truck.kind === "box" && kept2.order[0] === mine2 && toldIt && (await thursday()).truck.kind === "trailer", JSON.stringify([kept2, await text(A, "#toast")]));
  await reopen(A);
  await A.waitForTimeout(1500);
  ok("…once only, however often the map is opened", (await copies()).length === was + 1);

  // ---- moving items by hand (TP:7): a finger, the arrows only, one on another, and someone else opens the plan ----
  await put("meta/picklist", { ids: [], picked: [] }); // what was loaded from the saved plan
  await until(async () => /The list is empty/.test(await text(A, "#pickBody")));
  await add(A, "Pier 5, Gate 2");
  await A.click('[data-pk="truck"]');
  await pickTruck(A, "26 ft box truck");
  await A.click("#tkFlat");
  // Balance (WD:4): 9,000 lbs by the front wall is too much on the front axle, so the load starts farther back.
  const axles = () => text(A, "#tkAxleRows");
  await A.evaluate(() => (window.print = () => (window.__sheet = document.querySelector("#printArea").innerHTML)));
  const paper = async () => { await A.click("#tkPrint"); return A.evaluate(() => { const d = document.createElement("div"); d.innerHTML = window.__sheet || ""; return [".shaxles", ".shhold"].map(s => d.querySelector(s)?.textContent || "").join(" "); }); };
  const slid = await text(A, "#tkHoldList"), feet = /^Bar at (\d ft(?: \d+ in)?) from the front wall/.exec(slid)?.[1], slidOver = await axles(), slidPaper = await paper();
  await A.locator("#tkAxleRows").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "truck-phone-day-slid.png" });
  await A.click("#tkStart");
  const step1 = await step();
  await press("#tkStop");
  ok("A load too heavy by the front wall starts farther back: the page and the sheet say where the bars go and how strong the straps are (WD:5), and the first loading step says the distance and to hold it", !!feet && /^Bar at .*In front of items? 1\b.*: the load starts here, to take weight off the front axle\. ?Bar at .* from the front wall ?Behind items? .*\d\. Move it up after each stop\. ?Straps rated for 4,500 lbs in all ?Half of the 9,000 lbs/.test(slid) && !/over/.test(slidOver) && slidPaper.includes(`a bar at ${feet} from the front wall, in front of`) && /moved up after each stop · straps rated for 4,500 lbs in all\./.test(slidPaper) && /from the front wall ?Hold it with a load bar or straps\./.test(step1) && new RegExp(`Put it ?(Left|Right) side, ${feet} from the front wall`).test(step1), [slid, slidOver, slidPaper, step1].join(" | "));
  // Too much on the front axle (WD:3), until stop 1 is off: every crate moved to the front wall by hand.
  const go1 = async (id, way) => { await A.click(`#tkOrder [data-tload="${id}"]`); await A.click(`[data-tway="${way}"]`); };
  const six = await rows();
  await A.click("#tkMove");
  ok("Move items: Done in place of Close, nothing picked yet, every button at least 44 px", (await text(A, "#truckTitle")) === "Move items" && (await A.isVisible("#tkDone")) && (await A.isHidden('#truck [data-close="truck"]')) && (await A.getAttribute("#tkOnto", "aria-disabled")) === "true" && !(await small(A)).length, (await small(A)).join());
  for (const id of six) await go1(id, "front");
  const mvOver = await text(A, "#tkMvAxles");
  await A.click("#tkDone");
  const full = await axles(), overBox = await text(A, "#tkAxOver"), onPaper = await paper();
  await A.locator("#tkAxleRows").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "truck-phone-day-axles.png" });
  await A.click('[data-tleg="1"]');
  const after1 = await axles();
  ok("Too much on the front axle: it says so in words, by how much and which way to move it, and what is left after stop 1", /^Front axle 10,\d\d0 of 10,000 lbs · over ?Rear axle .* · OK ?Whole truck 25,300 of 26,000 lbs · close$/.test(full) && /^Front axle over by \d+ lbs ?A weigh station can make you reload\. Move heavy items toward the doors\.$/.test(overBox) && /over/.test(await text(A, '[data-tleg="0"]')) && !/over/.test(await text(A, '[data-tleg="1"]')) && /Front axle 9,\d\d0 of 10,000 lbs · close.*Whole truck 20,800/.test(after1), [full, overBox, after1].join(" | "));
  const below = await A.evaluate(() => ["#tkAxOver", "#tkStops", "#tkStart", "#tkAxleRows", "#tkOrder"].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top)));
  ok("On a phone the axle that is over is said first, then the stops, Start loading, the weights and the order (review 8)", below.every((t, i) => !i || t > below[i - 1]), below.join());
  ok("…and the loading sheet has it", onPaper.includes(/Front axle (.*? over)/.exec(full)?.[1]) && /Weigh a heavy load/.test(onPaper), onPaper);
  await A.click('[data-tleg="0"]');
  await A.click("#tkMove");
  for (const id of six.slice(-2)) await go1(id, "doors");
  ok("Moved toward the doors, the front axle isn't over any more, and that is in sight while moving (WD:3)", /^Front over by/.test(mvOver) && !/over/.test(await axles()) && (await A.isHidden("#tkAxOver")) && !/In front of/.test(await text(A, "#tkHoldList")) && /^Front (OK|close) · Rear OK · Total close$/.test(await text(A, "#tkMvAxles")) && (await A.isVisible("#tkMvAxles")), mvOver + (await axles()) + (await text(A, "#tkMvAxles")));
  await A.click("#tkRepack");
  await A.click("#tkDone");
  // Where each item is in the view from above, as drawn: "x,y" in inches.
  const spots = p => p.evaluate(() => Object.fromEntries([...document.querySelector("#tkDraw svg").querySelectorAll(".tkitem")].map(g => { const r = g.querySelector("rect"); return [g.dataset.tload, [r, r].map((e, k) => Math.round(e.getAttribute("xy"[k]) - 0.4)).join()]; })));
  const others = (o, id) => JSON.stringify(Object.entries(o).filter(([k]) => k !== id).sort());
  const packed = await spots(A), [first1, second1, third1] = await rows(), fits = p => text(p, "#tkFits");
  await A.click("#tkMove");
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  const inDraw = id => A.locator("#tkDraw svg").first().locator(`[data-tload="${id}"]`);
  const inch = await A.evaluate(() => document.querySelector("#tkDraw .tkwall").getBoundingClientRect().width / 311);
  await inDraw(first1).click();
  // A finger from the middle of an item, by inches toward the doors and up the drawing. mid: what is said before it is let go.
  const drag = async (id, dx, dy, cancel = false) => {
    const b = await inDraw(id).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2,
      send = (type, k) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: k === null ? [] : [{ x: x + dx * inch * k, y: y - dy * inch * k }] });
    await send("touchStart", 0);
    for (let k = 1; k <= 6; k++) await send("touchMove", k / 6);
    const mid = { say: await fits(A), bad: await A.evaluate(() => document.querySelector("#tkDraw svg").matches(".bad")), scroll: await A.evaluate(() => document.querySelector("#truck").scrollTop) };
    if (cancel) await A.keyboard.press("Escape");
    await send("touchEnd", null);
    await A.waitForTimeout(80);
    return mid;
  };
  const [x0, y0] = packed[first1].split(",").map(Number), size = await A.evaluate(id => { const r = document.querySelector(`#tkDraw [data-tload="${id}"] rect`); return [r.getAttribute("width"), r.getAttribute("height")].map(n => Math.round(+n + 0.8)); }, first1);
  // Let go 2 inches short of the doors: flush against them.
  const fine = await drag(first1, 311 - size[0] - x0 - 2, 0), put1 = await spots(A);
  ok("A finger drags the picked item in the view from above: it says it fits, goes flush against the doors' end, and the page doesn't scroll", /^Fits here: left side, \d+ ft/.test(fine.say) && !fine.bad && fine.scroll === 0 && put1[first1] === `${311 - size[0]},${y0}` && others(put1, first1) === others(packed, first1), JSON.stringify({ fine, packed, put1 }));
  ok("…every place is held, and says so", / · 1 item moved by hand$/.test(await text(A, "#tkSub")) && (await rows()).at(-1) === first1);
  ok("…and it warns that the last stop's item is in the way of the first's", (await text(A, "#tkBehind")) === "Stop 1 is behind stop 2Gate 2 item 6 has to come off before Pier 5 item 4.", await text(A, "#tkBehind"));
  await A.screenshot({ path: SHOTS + "truck-phone-day-moving.png" });
  const [sx, sy] = put1[second1].split(",").map(Number), over = await drag(first1, sx + 10 - (311 - size[0]), y0 - sy), back1 = await spots(A);
  ok("Dropped over another item it is refused, says why and goes back", /^It doesn't fit here: it would overlap another item\. Let go and it goes back\.$/.test(over.say) && over.bad && /^It went back: it would overlap/.test(await fits(A)) && JSON.stringify(back1) === JSON.stringify(put1), JSON.stringify({ over, back1 }) + (await fits(A)));
  const called = await drag(first1, -20, 0, true);
  ok("Esc in the middle of a drag calls it off, and stays in Move items", /^Fits here/.test(called.say) && JSON.stringify(await spots(A)) === JSON.stringify(put1) && (await A.isVisible("#tkDone")), called.say);
  await A.click("#tkUndo");
  ok("Undo: where it was packed, nothing moved by hand", JSON.stringify(await spots(A)) === JSON.stringify(packed) && / · nothing moved yet$/.test(await text(A, "#tkSub")));

  // ---- moved in a trailer, then a smaller truck is picked: Pack again is on the page (TP:10) ----
  await A.click("#tkDone");
  await pickTruck(A, "53 ft trailer");
  await A.click("#tkMove");
  const lone = (await rows()).at(-1), packHere = () => A.isVisible("#tkPackAgain"), lost = async () => /Needs a place/.test(await text(A, "#tkLeft"));
  await A.click(`#tkOrder [data-tload="${lone}"]`);
  await A.click('[data-tway="doors"]');
  await A.click("#tkDone");
  const early = await packHere();
  await pickTruck(A, "26 ft box truck");
  const stuck = (await lost()) && (await packHere()) && (await counts(A)).fit < 6;
  await A.locator("#tkPackAgain").scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  await A.screenshot({ path: SHOTS + "truck-phone-pack-again.png" });
  await A.click("#tkPackAgain", { timeout: 2000 }).catch(() => {});
  const whole = (await counts(A)).fit === 6 && !(await packHere()) && /Undo is in Move items/.test(await text(A, "#toast"));
  await A.click("#tkMove");
  await A.click("#tkUndo", { timeout: 2000 }).catch(() => {});
  ok("A smaller truck leaves a moved item without a place: Pack again is offered then, packs it, and Undo in Move items brings the move back", !early && stuck && whole && (await lost()) && !(await packHere()), JSON.stringify({ early, stuck, whole }) + (await text(A, "#tkLeft")));
  await A.click("#tkRepack");

  // ---- the arrows only, no dragging ----
  const xOf = async id => +(await spots(A))[id].split(",")[0], last1 = (await rows()).at(-1);
  await A.click(`#tkOrder [data-tload="${last1}"]`);
  await A.click('[data-tway="doors"]');
  const atEnd = await xOf(last1);
  await A.locator('[data-tway="front"]').click({ delay: 520 });
  const inch1 = await xOf(last1);
  await A.keyboard.press("Shift+ArrowLeft");
  const inch2 = await xOf(last1);
  await A.keyboard.press("ArrowRight");
  ok("The arrows: to the doors, an inch back with a long press or Shift, and the arrow keys do the same", atEnd === 311 - size[0] && inch1 === atEnd - 1 && inch2 === atEnd - 2 && (await xOf(last1)) === atEnd, JSON.stringify([atEnd, inch1, inch2, await xOf(last1)]));
  await A.click('[data-tway="doors"]');
  ok("…it says when it can go no farther", /^It can't go farther toward the doors\.$/.test(await fits(A)), await fits(A));
  await A.focus("#tkOnto");
  await A.keyboard.type("D-2");
  await A.keyboard.press("Enter");
  ok("…a dock label scanned with the cursor on a button only says to close the page first (standard 42)", !!(await until(async () => /Close the truck page first/.test(await text(A, "#toast")), 3000)) && (await A.getAttribute("#tkOnto", "aria-pressed")) === "false");

  // ---- one on another, which isn't marked OK to stack on yet ----
  await A.click("#tkOnto");
  await A.click(`#tkOrder [data-tload="${second1}"]`);
  const asked = await fits(A);
  await A.click("#tkMark");
  ok("Put on top asks before marking the one under it OK to stack on, then puts it there", /isn't marked OK to stack on/.test(asked) && /^On top of \d+$/.test(await fits(A)) && /^1 item OK to stack on/.test(await text(A, "#tkStackN")) && (await spots(A))[last1] === packed[second1], asked + (await fits(A)));
  await A.click("#tkDone");
  ok("Done goes back to the plan, the cursor on Move items", (await text(A, "#truckTitle")) === "Plan truck" && (await A.evaluate(() => document.activeElement.id)) === "tkMove" && /^1 item moved by hand\./.test(await text(A, "#tkHand")), await text(A, "#tkHand"));

  // ---- another phone ships the one under it ----
  const held1 = await spots(A);
  await put(`items/${second1}`, { ...(await get(`items/${second1}`)), status: "shipped", rack: null, shippedAt: Date.now(), ch: new Date() });
  await until(async () => !(await rows()).includes(second1));
  const left1 = await spots(A);
  ok("The one under it ships: its place stays empty, what was on it needs a place, and nothing else moves", !left1[last1] && Object.keys(left1).length === 4 && Object.entries(left1).every(([k, v]) => held1[k] === v) && /Needs a place: what it was on is gone/.test(await text(A, "#tkLeft")), JSON.stringify({ held1, left1 }) + (await text(A, "#tkLeft")));
  await A.click(`[data-tplace="${last1}"]`);
  ok("…Place it puts it at the first free place from the front wall", (await spots(A))[last1] === `0,${packed[second1].split(",")[1]}` && (await A.isVisible("#tkDone")), JSON.stringify(await spots(A)));

  // ---- one drag in 3D, along the floor ----
  // How far from the front wall an item is, as kept on this phone.
  const xAt = id => A.evaluate(i => JSON.parse(localStorage.getItem("ns-truck-stops")).held.at.find(p => p.id === i).x, id);
  await A.click("#tk3d");
  await until(() => in3d(A, () => window.__app.truck3d()?.count() === 5), 20000);
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.waitForTimeout(300);
  const farthest = (await rows()).at(-1), pull = async (from, to) => {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let k = 1; k <= 6; k++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * k) / 6, y: from.y + ((to.y - from.y) * k) / 6 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await A.waitForTimeout(500);
  };
  const see = (id, dx = 0) => A.evaluate(([i, x]) => window.__app.truck3d().screenOf(i, x), [id, dx]), near3 = await see(farthest);
  await A.touchscreen.tap(near3.x, near3.y);
  await until(async () => (await in3d(A, () => window.__app.truck3d().picked())) === farthest);
  const rest3 = await see(first1), from3 = await xAt(farthest);
  await pull(await see(farthest), await see(farthest, 50));
  const to3 = await xAt(farthest), rest4 = await see(first1);
  ok("In 3D a drag that starts on the picked item moves it along the floor, and the truck doesn't turn", Math.abs(to3 - from3 - 50) <= 2 && moved([rest3.x, rest3.y], [rest4.x, rest4.y]) < 0.5, JSON.stringify({ from3, to3, rest3, rest4 }) + (await fits(A)));
  await A.click("#tkFlat");
  const flat3 = await spots(A);
  await A.click("#tkDone");

  // ---- saved, and opened by someone else ----
  await A.click("#tkSave");
  await A.fill("#tkNameIn", "By hand");
  await A.keyboard.press("Enter");
  await until(async () => (await planDocs()).some(p => p.name === "By hand"));
  if (!(await S.isVisible("#tkPlans"))) await S.click("#tkPlansBtn");
  await until(() => planRow(S, "By hand").isVisible());
  await planRow(S, "By hand").locator("button").first().click();
  if (await S.isVisible("#tk3dBox")) await S.click("#tkFlat");
  ok("Saved and opened by someone else: every item in the same place, as many moved by hand", JSON.stringify(Object.entries(await spots(S)).sort()) === JSON.stringify(Object.entries(flat3).sort()) && (await text(S, "#tkHand")) === (await text(A, "#tkHand")) && / saved$/.test(await sub(S)), JSON.stringify({ a: flat3, s: await spots(S) }) + (await sub(S)));
  await S.click("#tkMove");
  await S.click("#tkRepack");
  const again1 = await text(S, "#tkSub");
  await S.click("#tkUndo");
  ok("Pack again asks and packs as usual, and Undo brings the moves back", /^Pack again\?/.test(says.last) && / · nothing moved yet$/.test(again1) && JSON.stringify(Object.entries(await spots(S)).sort()) === JSON.stringify(Object.entries(flat3).sort()), says.last + again1);
  await S.click("#tkDone");
  await S.click("#tkStart");
  await S.click("#tkNext");
  // The item's tick on the pick list comes back from the database and draws the page again, just as someone goes to tap.
  const moveAt = () => S.evaluate(() => Math.round(document.querySelector("#tkMove").getBoundingClientRect().top));
  await S.evaluate(() => document.querySelector("#tkStop").click());
  const y3 = await moveAt();
  await S.waitForTimeout(600);
  ok("Back on the plan with the cursor on a button, a change from elsewhere doesn't move the page", Math.abs((await moveAt()) - y3) < 2, `${y3} then ${await moveAt()}`);
  await S.click("#tkMove", { force: true });
  ok("Not while a loading is under way: it says to start over first", /Press Start over first/.test(await text(S, "#toast")) && (await S.isHidden("#tkDone")), await text(S, "#toast"));

  // ---- the truck leaves, one item left behind ----
  await A.click("#tkMove");
  const [stays, ...go] = await rows();
  await A.click(`#tkOrder [data-tload="${stays}"]`);
  await A.click('[data-tact="off"]');
  const off1 = await text(A, "#tkLeft");
  await A.click("#tkDone");
  for (const id of go) await put(`items/${id}`, { ...(await get(`items/${id}`)), status: "shipped", rack: null, shippedAt: Date.now(), ch: new Date() });
  ok("Everything that had a place has shipped: what was taken off is packed for the next truck, not left off an empty one", /Taken off by hand/.test(off1) && !!(await until(async () => { const c = await counts(A); return c.fit === 1 && c.of === 1; })) && (await A.isHidden("#tkHand")), off1 + (await text(A, "#tkTiles")));

  // ---- a van (SV:3): one path from the list to the sheet, then one of our own ----
  // What the page says of a van, in words and for screen readers: "truck" is left only in the page's own names.
  const slips = p => p.evaluate(() => {
    const page = document.querySelector("#truck"), seen = [page.innerText];
    for (const e of page.querySelectorAll("[aria-label], [title]")) if (e.checkVisibility()) seen.push(e.getAttribute("aria-label") || "", e.title);
    return seen.join("\n").replace(/Truck Parts Depot|Plan truck|Which truck\?|^Truck$|^Truck (?=Sprinter)/gm, "").match(/.*(front wall|truck).*/gi) || [];
  });
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="clear"]');
  await add(A, "Truck Parts Depot, Quay 7");
  await A.click('[data-pk="truck"]');
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await pickTruck(A, "Sprinter 2500");
  const onWell = await A.evaluate(() => {
    const top = document.querySelector("#tkDraw svg"), box = e => ["x", "y", "width", "height"].map(k => +e.getAttribute(k)),
      wells = [...top.querySelectorAll(".tkwell")].map(box), items = [...top.querySelectorAll(".tkitem rect")].map(box);
    return { wells: wells.length, items: items.length, on: items.filter(([x, y, w, h]) => wells.some(([X, Y, W, H]) => x < X + W && X < x + w && y < Y + H && Y < y + h)).length, side: document.querySelectorAll("#tkDraw svg")[1].querySelectorAll(".tkwell").length };
  });
  ok("A usual van is picked: the wheel wells are in both drawings, nothing on the floor is on one, and the side door is named", onWell.wells === 2 && onWell.side === 2 && onWell.items === 5 && !onWell.on && (await text(A, "#tkDraw .tksidedoor")) === "Side door", JSON.stringify(onWell));
  ok("…what can't go past the wheel wells is left out, saying so", /Too big to go past the wheel wells: 60 × 54 in, there are 53 in between them/.test(await text(A, "#tkLeft")) && /Short 1 item: too big to go past the wheel wells/.test(await text(A, "#tkStops")), (await text(A, "#tkLeft")) + (await text(A, "#tkStops")));
  ok("…side to side is under the axles", /Whole van .*Side to side left \d+% · right \d+% · (OK|too heavy on the (left|right))/.test(await axles()), await axles());
  const vanSlips = await slips(A);
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.screenshot({ path: SHOTS + "truck-phone-day-van-flat.png", fullPage: false });
  // The heavy crate by hand onto a wheel well, then against each wall in turn: one of them is too much on that side.
  await A.click("#tkMove");
  await A.click('#tkOrder [data-tload="truck64"]');
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  const vin = await A.evaluate(() => document.querySelector("#tkDraw .tkwall").getBoundingClientRect().width / 174),
    from1 = (await spots(A)).truck64.split(",").map(Number),
    b64 = await inDraw("truck64").boundingBox(),
    mid64 = { x: b64.x + b64.width / 2, y: b64.y + b64.height / 2 };
  await pull(mid64, { x: mid64.x + (100 - from1[0]) * vin, y: mid64.y - from1[1] * vin });
  const well = await fits(A);
  ok("…an item moved onto a wheel well goes back, and it says why", /^It went back: a wheel well is in the way\.$/.test(well), well);
  vanSlips.push(...(await slips(A)));
  const lean = [];
  for (const way of ["left", "right"]) {
    for (let k = 0; k < 6; k++) await A.click(`[data-tway="${way}"]`);
    lean.push(await axles());
  }
  ok("…against one wall it is too heavy on that side, with what to move, and against the other it isn't", lean.some(t => /too heavy on the (left|right) ?Move something heavy to the (right|left)\./.test(t)) && lean.some(t => /Side to side .* OK$/.test(t)), lean.join(" | "));
  vanSlips.push(...(await slips(A)), await fits(A).then(t => (/truck|front wall/.test(t) ? t : "")));
  await A.click("#tkDone");
  await A.click("#tkPrint");
  const vanSheet = await A.evaluate(() => { const d = document.createElement("div"); d.innerHTML = window.__sheet || ""; return { wells: d.querySelectorAll(".shwell").length, words: d.textContent.replace(/Truck Parts Depot/g, "") }; });
  ok("The van's loading sheet has the wheel wells, the side door, side to side and the partition, and says truck nowhere", vanSheet.wells === 2 && /Side door/.test(vanSheet.words) && /Side to side left \d+%/.test(vanSheet.words) && /Partition/.test(vanSheet.words) && !/truck|front wall/i.test(vanSheet.words), JSON.stringify(vanSheet));
  await A.click("#tkStart");
  const vanStep = await step();
  vanSlips.push(...(await slips(A)));
  // A van is wider for its length than a truck, so its drawing would push the step under the buttons (TP:10).
  const lowVan = [];
  for (const [width, height] of [[375, 667], [412, 839]]) {
    await A.setViewportSize({ width, height });
    await A.waitForTimeout(150);
    lowVan.push(await A.evaluate(() => Math.round(document.querySelector("#tkFoot").getBoundingClientRect().top - Math.max(...[...document.querySelectorAll("#tkStep .tksthead, #tkStep dd")].map(e => e.getBoundingClientRect().bottom)))));
  }
  ok("…in Flat on a phone every line of a van's step is above the buttons, without scrolling", (await A.isVisible("#tkDraw svg")) && lowVan.every(room => room >= 0), lowVan.join());
  await A.click("#tkStop");
  await A.click("#tk3d");
  await until(() => in3d(A, () => window.__app.truck3d()?.count() === 5), 20000);
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.waitForTimeout(500);
  await A.screenshot({ path: SHOTS + "truck-phone-day-van-3d.png" });
  const tags3 = await A.evaluate(() => [...document.querySelectorAll(".tk3dtag")].map(t => t.textContent).join()), calls3 = await in3d(A, () => window.__app.truck3d().calls());
  ok("…the first loading step and the 3D say partition, the 3D in as few batches as a truck", /partition/.test(vanStep) && tags3 === "Partition,Doors" && calls3 < 12, vanStep + tags3 + calls3);
  ok("Nothing on the page calls a van a truck, or its partition a front wall", !vanSlips.filter(Boolean).length, vanSlips.filter(Boolean).join(" | "));
  // One of our own, from the form an admin has; a worker's plan for it is saved and opened by the admin.
  if (await S.isHidden("#truck")) await S.click('[data-pk="truck"], [data-pk="plans"]');
  await truckRows(S);
  await S.click("#tkAddTruck");
  await S.click('[data-tkind="van"]');
  const vanForm = { say: await text(S, "#tkAxlesSay"), l: await S.inputValue('#tkSize [name="l"]'), go: await text(S, "#tkSaveTruck") };
  await typeTruck(S, { name: "White Sprinter", between: 50 });
  const vanDoc = await until(async () => Object.values((await get("meta/trucks")).trucks).find(t => t.name === "White Sprinter"));
  ok("An admin adds a van with the form: the usual van's numbers are in it, and the room between its wheel wells is saved", /usual numbers for a van/.test(vanForm.say) && vanForm.l === "174" && vanForm.go === "Save van" && vanDoc?.kind === "van" && vanDoc.between === 50, JSON.stringify({ vanForm, vanDoc }));
  await until(async () => (await truckRows(A)).includes("White Sprinter"));
  await pickTruck(A, "White Sprinter");
  await A.click("#tkSave");
  await A.fill("#tkNameIn", "Van run");
  await A.keyboard.press("Enter");
  const vanPlan = await until(async () => (await planDocs()).find(p => p.name === "Van run"));
  if (!(await S.isVisible("#tkPlans"))) await S.click("#tkPlansBtn");
  await until(() => planRow(S, "Van run").isVisible());
  await planRow(S, "Van run").locator("button").first().click();
  ok("…a worker's plan for it is saved, and the admin opens it as a van", vanPlan?.truck.kind === "van" && vanPlan.truck.between === 50 && (await text(S, "#tkTruckName")) === "White Sprinter" && /Whole van/.test(await text(S, "#tkAxleRows")), JSON.stringify(vanPlan?.truck) + (await text(S, "#tkAxleRows")));
  if (await S.isVisible("#tkFlat")) await S.click("#tk3d");
  await until(() => in3d(S, () => window.__app.truck3d()?.count() > 0), 20000);
  await S.waitForTimeout(500);
  await S.screenshot({ path: SHOTS + "truck-desktop-night-van-3d.png" });

  // ---- the side door (SV:4): offered, used, loaded, on the sheet, saved and opened by someone else ----
  await A.click('#truck [data-close="truck"]');
  await A.click('[data-pk="clear"]');
  await add(A, "Dock Street Library, Lobby 9, Suite 512");
  await A.click('[data-pk="truck"]');
  await A.click("#tkFlat");
  await pickTruck(A, "Sprinter 3500");
  const sideBox = async p => ((await p.isVisible("#tkSideBox")) ? await text(p, "#tkSideBox") : ""),
    fitsNow = async p => Object.values((await counts(p)) || {}).join(" of ");
  const rearOnly = await fitsNow(A);
  ok("The side door is offered when more items fit with it, and nothing goes in by it until it is tapped", rearOnly === "2 of 4" && /4 of 4 items fit with the side door ?You need a forklift on that side, not a dock\. ?Use it$/.test(await sideBox(A)) && (await text(A, "#tkDraw .tksidedoor")) === "Side door", rearOnly + (await sideBox(A)));
  await A.locator("#tkSideBox").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "side-door-phone-1-offer.png", style: "#toast{visibility:hidden}" });
  await A.click("#tkSideGo");
  ok("…Use it: they all fit, and it says which items go in by it, by the door and in the list too", (await fitsNow(A)) === "4 of 4" && /Items 3 and 4 go in through the side door ?You need a forklift on that side, here and at their stops\. ?Rear doors only$/.test(await sideBox(A)) && (await text(A, "#tkDraw .tksidedoor")) === "Side door 3, 4" && (await A.locator("#tkOrder b:text-is('Side door')").count()) === 2 && (await A.isHidden("#tkBehind")), (await fitsNow(A)) + (await sideBox(A)) + (await text(A, "#tkOrder")));
  await A.locator("#tkSideBox").scrollIntoViewIfNeeded();
  await A.screenshot({ path: SHOTS + "side-door-phone-2-used.png", style: "#toast{visibility:hidden}" });
  const narrow = [];
  for (const width of [320, 412]) {
    await A.setViewportSize({ width, height: 839 });
    await A.waitForTimeout(150);
    narrow.push(await A.evaluate(() => { const t = document.querySelector("#truck"), b = document.querySelector("#tkSideBox .tkstack"); return Math.max(t.scrollWidth - t.clientWidth, b.scrollWidth - b.clientWidth); }));
  }
  ok("…its button is 44 px, and nothing sticks out on a 320 px phone", !(await small(A)).length && narrow.every(n => n <= 0), narrow.join() + (await small(A)).join());
  await A.click("#tkSideGo");
  const back2 = [await fitsNow(A), await A.evaluate(() => document.activeElement.id)];
  await A.click("#tkSideGo");
  await pickTruck(A, "26 ft box truck");
  const boxOne = await sideBox(A);
  await pickTruck(A, "Sprinter 3500");
  ok("…Rear doors only puts it back, the cursor staying on the button; a box truck has no side door to say anything of", back2.join() === "2 of 4,tkSideGo" && boxOne === "" && (await fitsNow(A)) === "4 of 4", back2.join() + boxOne);
  // Moved by hand it stays as it is, one that goes in by the side door too.
  await A.click("#tkMove");
  await A.locator("#tkOrder [data-tload]").nth(3).click();
  await A.click('[data-tway="right"]');
  const byDoor = await fits(A);
  await A.click("#tkDone");
  ok("…an item that goes in by it can be moved by hand, and keeps its door", /^Right side, against the partition, in by the side door$/.test(byDoor) && (await fitsNow(A)) === "4 of 4" && /^Side doorItems 3 and 4 go/.test(await sideBox(A)), byDoor + (await sideBox(A)));
  await A.click("#tkSave");
  await A.fill("#tkNameIn", "Side door run");
  await A.keyboard.press("Enter");
  const sidePlan = await until(async () => (await planDocs()).find(p => p.name === "Side door run"));
  await A.click("#tkPrint");
  const sideSheet = await A.evaluate(() => { const d = document.createElement("div"); d.innerHTML = window.__sheet || ""; return d.textContent.replace(/\s+/g, " "); });
  ok("The loading sheet says it by the door and where each goes", /Side door: 3, 4/.test(sideSheet) && (sideSheet.match(/Side door: (left|right) side/g) || []).length === 2, sideSheet);
  await A.evaluate(() => (document.querySelector("#truck").scrollTop = 0));
  await A.click("#tkStart");
  const goBy = [], roomBy = [];
  for (let k = 0; k < 4; k++) {
    goBy.push(/Go in by ?(Side door|Rear doors)/.exec(await step())?.[1]);
    if (k === 2) {
      for (const [width, height] of [[320, 640], [375, 667], [412, 839]]) {
        await A.setViewportSize({ width, height });
        await A.waitForTimeout(150);
        roomBy.push(await A.evaluate(() => Math.round(document.querySelector("#tkFoot").getBoundingClientRect().top - Math.max(...[...document.querySelectorAll("#tkStep .tksthead, #tkStep dd")].map(e => e.getBoundingClientRect().bottom)))));
      }
      await A.screenshot({ path: SHOTS + "side-door-phone-4-loading.png", style: "#toast{visibility:hidden}" });
    }
    await A.click("#tkNext");
    await A.waitForTimeout(400);
  }
  ok("Loading says which door each goes in by, the side door last, every line above the buttons", goBy.join() === "Rear doors,Rear doors,Side door,Side door" && roomBy.slice(1).every(n => n >= 0), goBy.join() + roomBy.join());
  await A.click("#tkEnd");
  if (!(await S.isVisible("#tkPlans"))) await S.click("#tkPlansBtn");
  await until(() => planRow(S, "Side door run").isVisible());
  await planRow(S, "Side door run").locator("button").first().click();
  ok("A worker's plan that uses the side door is saved, and opens the same for someone else", sidePlan?.truck.sideDoor === true && (await fitsNow(S)) === "4 of 4" && /^Side doorItems 3 and 4 go/.test(await sideBox(S)) && (await text(S, "#tkSave")) === "Saved", JSON.stringify(sidePlan?.truck) + (await sideBox(S)) + (await text(S, "#tkSave")));
  await until(() => in3d(S, () => window.__app.truck3d()?.count() === 4), 20000);
  await S.waitForTimeout(500);
  await S.screenshot({ path: SHOTS + "side-door-desktop-night.png", style: "#toast{visibility:hidden}" });
  // The pick list still uses the side door too. All of it ships but what was added since: the next truck.
  await A.click('#truck [data-close="truck"]');
  await add(A, "Quay 7");
  const listSide = () => A.evaluate(() => { const k = JSON.parse(localStorage.getItem("ns-truck-stops")); return `${k.sideDoor} ${!!k.held}`; }), sideWas = await listSide();
  for (const [path] of SIDE) await put(path, { ...(await get(path)), status: "shipped", rack: null, shippedAt: Date.now(), ch: new Date() });
  ok("That truck has gone: the next one is asked about the side door again", sideWas === "true true" && !!(await until(async () => (await listSide()) === "false false")), sideWas + ", " + (await listSide()));

  ok("No errors on either screen", !aErr.length && !sErr.length, [...aErr, ...sErr].slice(0, 3).join(" | "));
} catch (e) {
  ok("the test ran to its end", false, e.stack.split("\n").slice(0, 4).join(" "));
}
console.log(`\nTruck page: ${pass} passed, ${fail} failed.`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
