// The truck page (TP:3) in a real browser against the Firebase emulators: a worker on a phone plans a truck from the
// pick list while someone else on a computer ships from the same list. How items are packed is tests/packer.test.js.
// Run with:  npm run test:truck      Screenshots go to test-results/.
import http from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { clearAll, clearAuth, allow, putMany, get } from "./seed.mjs";
import { codeFor } from "../src/model.js";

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
const JOBS = WHO.map(w => w[1]).join(", ");

const browser = await chromium.launch();
async function person(email, name, opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__testSignIn);
  await page.evaluate(([e, n]) => window.__testSignIn(e, n), [email, name]);
  await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 });
  return { page, errors };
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
const small = p => p.evaluate(() => [...document.querySelectorAll("#truck button, #truck input")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map(e => e.textContent || e.name));
const counts = async p => { const m = /^(\d+) of (\d+) items? fits?/.exec(await text(p, "#tkTiles")); return m && { fit: +m[1], of: +m[2] }; };

try {
  await clearAll();
  await clearAuth();
  await allow("ana@example.com");
  await allow("sam@example.com", { admin: true });
  await putMany(ITEMS);
  const [{ page: A, errors: aErr }, { page: S, errors: sErr }] = await Promise.all([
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
  ok("…the ones left out add up, each with why", (await text(A, "#tkOutN")) === String(17 - box.fit) && /Too tall for the door: 88 in, the door is 82 in/.test(await text(A, "#tkLeft")) && /On hold: Unpaid/.test(await text(A, "#tkLeft")) && /No room left on the floor.*A second truck would take them\./.test(await text(A, "#tkLeft")), await text(A, "#tkLeft"));
  ok("…the ones with no weight are counted", /\d+ items? ha(s|ve) no weight entered/.test(await text(A, "#tkNoWt")));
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

  // ---- another truck, then a lower door typed ----
  await A.click('[data-truck="trailer53"]');
  const trailer = await counts(A), far = await numbers(A);
  await A.click("#tkSizeBtn");
  const tiny = await small(A);
  ok("…Truck size's boxes and buttons and Open it are at least 44 px tall", (await A.isVisible("#tkOpen")) && (await A.isVisible("#tkUsual")) && !tiny.length, tiny.join());
  await A.click("#tkSizeBtn");
  ok("The 53 ft trailer takes every item not on hold, the tall one too", trailer.fit === 16 && trailer.of === 17, JSON.stringify(trailer));
  ok("…its numbers are inside their items on a phone, small boxes too", far.n > 10 && !far.bad.length, JSON.stringify(far));
  await A.click("#tkSizeBtn");
  await A.fill('#tkSize [name="doorH"]', "200");
  await A.click('#tkSize [type="submit"]');
  ok("A door size no truck has is refused, saying what is allowed", /Door height: whole inches from 24 to 132/.test(await text(A, "#tkSizeMsg")) && (await counts(A)).fit === 16);
  await A.fill('#tkSize [name="doorH"]', "71");
  await A.click('#tkSize [type="submit"]');
  ok("A lower door leaves out what is now too tall for it", /72 in, the door is 71 in/.test(await text(A, "#tkLeft")) && !(await A.isVisible("#tkSize")) && (await counts(A)).fit === 14, await text(A, "#tkLeft"));

  // ---- live: Sam ships one while Ana has another picked and is typing a size ----
  const rows = () => A.evaluate(() => [...document.querySelectorAll("#tkOrder [data-tload]")].map(b => b.dataset.tload));
  const [keepIt, gone] = await rows();
  await A.click(`#tkOrder [data-tload="${keepIt}"]`);
  await A.click("#tkSizeBtn");
  await A.locator('#tkSize [name="l"]').press("End");
  await A.locator('#tkSize [name="l"]').pressSequentially("9");
  const typed = await A.inputValue('#tkSize [name="l"]'),
    scroll = await A.evaluate(() => (document.querySelector("#truck").scrollTop = 150));
  await S.click("#pickOv");
  const ship = async id => {
    await S.check(`#pickBody [data-pk="tick"][data-id="${id}"]`);
    await S.click('[data-pk="ship"]');
    return until(async () => (await get(`items/${id}`)).shippedAt);
  };
  await ship(gone);
  ok("Another phone ships an item: it leaves the plan", !!(await until(async () => !(await rows()).includes(gone) && (await counts(A)).of === 16)));
  const after = await A.evaluate(() => ({ v: document.activeElement.name, picked: document.querySelector('#tkOrder [aria-pressed="true"]')?.dataset.tload, scroll: document.querySelector("#truck").scrollTop }));
  ok("…the picked item, the box being typed in and the scroll stay", after.v === "l" && (await A.inputValue('#tkSize [name="l"]')) === typed && after.picked === keepIt && Math.abs(after.scroll - scroll) < 2, JSON.stringify({ after, typed, scroll, keepIt }));
  const off = (await rows())[1];
  await S.click(`#pickBody [data-pk="rm"][data-id="${off}"]`);
  ok("…one taken off the list on another phone leaves the plan too", !!(await until(async () => !(await rows()).includes(off) && (await counts(A)).of === 15)));
  await A.focus("#tkOpen");
  await ship(keepIt);
  ok("…and when the picked one ships, nothing is picked and Open it goes", !!(await until(async () => !(await rows()).includes(keepIt))) && !(await A.isVisible("#tkOpen")) && /Tap an item/.test(await text(A, "#tkWhat")) && (await A.evaluate(() => document.activeElement.textContent === "Close")));

  // ---- Esc, Close, and the truck kept on this phone ----
  await A.keyboard.press("Escape");
  ok("Esc closes Truck size first, not the page", (await A.isHidden("#tkSize")) && (await A.isVisible("#truck")));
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
  await A.click("#tkSizeBtn");
  ok("The truck and its typed size are kept on this phone", (await A.getAttribute('[data-truck="trailer53"]', "aria-pressed")) === "true" && (await A.inputValue('#tkSize [name="doorH"]')) === "71");
  ok("…and so is Flat", (await A.isVisible("#tkDraw svg")) && (await A.getAttribute("#tkFlat", "aria-pressed")) === "true");
  await A.click("#tkUsual");
  ok("Use the usual size puts the starting size back", (await A.inputValue('#tkSize [name="doorH"]')) === "105" && !/the door is 71/.test(await text(A, "#tkLeft")));
  await A.keyboard.press("Escape");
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
  await S.click('[data-truck="trailer53"]');
  ok("On a computer, another truck chosen is drawn in 3D too", !!(await until(() => in3d(S, n => window.__app.truck3d().count() > n, n3d))), String(n3d));
  await S.waitForTimeout(500);
  await S.screenshot({ path: SHOTS + "truck-desktop-night-3d-trailer.png" });
  await S.click('[data-truck="box26"]');
  await S.click("#tkFlat");
  const wide = await numbers(S);
  ok("On a computer the numbers are inside their items too", wide.n > 5 && !wide.bad.length, JSON.stringify(wide));
  await S.screenshot({ path: SHOTS + "truck-desktop-night.png" });
  await S.click("#tkSizeBtn");
  await S.fill('#tkSize [name="doorH"]', "24");
  await S.fill('#tkSize [name="doorW"]', "24");
  await S.click('#tkSize [type="submit"]');
  await S.waitForSelector("#tkDraw svg", { timeout: 2000 }).catch(() => {});
  ok("A door only the small box fits leaves just that one", (await counts(S)).fit === 1, await text(S, "#tkTiles"));
  await S.click("#tkSizeBtn");
  await S.fill('#tkSize [name="h"]', "36");
  await S.fill('#tkSize [name="maxLbs"]', "1");
  await S.click('#tkSize [type="submit"]');
  const small1 = await S.evaluate(() => document.querySelector("#tkOrder [data-tload]").dataset.tload);
  await S.click('#truck [data-close="truck"]');
  await S.click(`#pickBody [data-pk="rm"][data-id="${small1}"]`);
  await S.click('[data-pk="truck"]');
  ok("An empty truck says why instead of a bare box", /Nothing can go on this truck: .*too big for/.test(await text(S, "#tkDraw")) && !(await S.$("#tkDraw svg")), await text(S, "#tkDraw"));
  ok("No errors on either screen", !aErr.length && !sErr.length, [...aErr, ...sErr].slice(0, 3).join(" | "));
} catch (e) {
  ok("the test ran to its end", false, e.stack.split("\n").slice(0, 4).join(" "));
}
console.log(`\nTruck page: ${pass} passed, ${fail} failed.`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
