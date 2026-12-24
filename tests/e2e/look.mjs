// Part of the browser test (tests/e2e.mjs): themes, the raised map, the Lights slider and the 3D view.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { put, get, list } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import { THEMES } from "../../src/company.js";
import {
  DIST, SHOTS, toSettings, ok, until, clearSearch, openList, wordsUnderShading, tapSizes, tall44, big44,
} from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= themes (SU:2c) =================
// A theme is the accent colour (THEMES in src/company.js), in both Lights. The admin sets the company's; anyone may pick
// their own phone's on Settings. Left on Teal for the company, so every later section's checks (44 px
// included) run once in a theme that isn't the starting one; the SU:2b section puts the starting theme back.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    theme step: " + String(e.message).split("\n")[0]));
  const shown = p => p.evaluate(() => document.documentElement.dataset.theme || "").catch(() => "");
  const pressed = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.textContent.trim()), sel).catch(() => []);
  // Text contrast (WCAG): every theme in both Lights, on its main pairs, read from the page's own colours.
  const pairs = await P.evaluate(async ids => {
    const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(n => n / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const h = document.documentElement, was = { t: h.dataset.theme, l: h.dataset.lights };
    // Real elements carry the pairs: a Save button (writing on the accent) and accent-coloured writing on a card, the page and the floor.
    const probe = document.createElement("div");
    probe.innerHTML = '<button class="btn go">Save</button><div class="card"><span class="linkbtn">a</span></div><span class="linkbtn" id="pgT">b</span>';
    document.body.append(probe);
    const out = [];
    for (const lights of ["night", "day"]) for (const t of ids) {
      h.dataset.lights = lights; h.dataset.theme = t;
      const go = getComputedStyle(probe.querySelector(".btn.go")), cs = getComputedStyle(h), v = k => { const e = document.createElement("i"); e.style.color = cs.getPropertyValue(k); probe.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
      const T = getComputedStyle(probe.querySelector(".card .linkbtn")).color;
      out.push({ t, lights, bg: go.backgroundColor, go: ratio(go.color, go.backgroundColor), card: ratio(T, getComputedStyle(probe.querySelector(".card")).backgroundColor), page: ratio(getComputedStyle(probe.querySelector("#pgT")).color, v("--bg")), floor: ratio(T, v("--floor")) });
    }
    probe.remove(); h.dataset.theme = was.t; h.dataset.lights = was.l;
    return out;
  }, THEMES.map(t => t.id)).catch(e => [{ err: e.message }]);
  const low = pairs.filter(x => !(x.go >= 4.5 && x.card >= 4.5 && x.page >= 4.5 && x.floor >= 4.5));
  ok("themes: every theme in night and day keeps 4.5:1 text contrast (writing on a Save button, accent writing on a card, the page and the floor)", pairs.length === THEMES.length * 2 && !low.length && new Set(pairs.map(x => x.bg)).size === THEMES.length, JSON.stringify(low.length ? low : pairs).slice(0, 400));
  ok("themes: the map opens in the starting theme, Amber, on both phones", (await shown(P)) === "amber" && (await shown(A)) === "amber", (await shown(P)) + " " + (await shown(A)));
  await step(() => Promise.all([toSettings(P), toSettings(A, "phone")]));
  ok("themes: an admin sees Company's theme, Amber pressed; someone who isn't an admin sees only Theme on this phone", (await P.isVisible("#coTheme")) && JSON.stringify(await pressed(P, "#coTheme button")) === '["Amber"]' && (await A.isHidden("#coTheme")) && (await A.isVisible("#myTheme")));
  ok("themes: every theme button is at least 44 px tall, on a computer and a phone", tall44(await tapSizes(P, "#coTheme button, #myTheme button")) && tall44(await tapSizes(A, "#myTheme button")), JSON.stringify(await tapSizes(A, "#myTheme button")));
  ok("themes: Theme on this phone starts on Company's theme (Amber)", JSON.stringify(await pressed(A, "#myTheme button")) === '["Company\'s theme (Amber)"]', JSON.stringify(await pressed(A, "#myTheme button")));
  // The admin sets Blue: saved, and the other phone follows.
  await step(() => P.click('#coTheme [data-cotheme="blue"]'));
  ok("themes: an admin's Company's theme › Blue is saved, sending only the theme", !!(await until(async () => JSON.stringify(await get("meta/company")) === '{"theme":"blue"}')), JSON.stringify(await get("meta/company")));
  ok("…this phone shows it at once and says so", (await shown(P)) === "blue" && /Every phone on the company's theme shows Blue/.test(await P.textContent("#coThemeMsg").catch(() => "")), await P.textContent("#coThemeMsg").catch(() => ""));
  ok("…and the other phone follows within seconds, its Save buttons in the new colour", !!(await until(async () => (await shown(A)) === "blue")) && (await A.evaluate(() => { const b = document.createElement("button"); b.className = "btn go"; document.body.append(b); const c = getComputedStyle(b).backgroundColor; b.remove(); return c; })) === "rgb(106, 174, 255)");
  ok("…where Theme on this phone now reads Company's theme (Blue)", !!(await until(async () => JSON.stringify(await pressed(A, "#myTheme button")) === '["Company\'s theme (Blue)"]')), JSON.stringify(await pressed(A, "#myTheme button")));
  // A phone's own choice goes first, and isn't saved to the database.
  await step(() => A.click('#myTheme [data-mytheme="purple"]'));
  ok("themes: picking Purple on a phone shows it on that phone only, and saves nothing to the database", (await shown(A)) === "purple" && (await shown(P)) === "blue" && (await get("meta/company"))?.theme === "blue" && /This phone shows Purple/.test(await A.textContent("#myThemeMsg").catch(() => "")));
  // Standard 23: another admin's change moves which button is pressed, never the one someone is on.
  await step(() => A.focus('#myTheme [data-mytheme="purple"]'));
  await step(() => P.click('#coTheme [data-cotheme="teal"]'));
  ok("themes: the company's next theme (Teal) leaves that phone on Purple, its Company's theme button now reading Teal", !!(await until(async () => JSON.stringify(await pressed(A, "#myTheme button")) === '["Purple"]' && /Company's theme \(Teal\)/.test(await A.textContent("#myTheme")))) && (await shown(A)) === "purple");
  ok("…and the cursor stays on the button it was on", await A.evaluate(() => document.activeElement?.dataset.mytheme === "purple").catch(() => false));
  // Reopened, the page shows the phone's own theme before the app has loaded: index.html's first script (run again
  // here on its own, the theme taken off first) reads it from the phone.
  const opening = p => p.evaluate(() => { const h = document.documentElement, s = [...document.querySelectorAll("head script:not([src])")].find(x => /ns-mytheme/.test(x.textContent)); delete h.dataset.theme; if (s) new Function(s.textContent)(); return h.dataset.theme || ""; }).catch(() => "");
  ok("themes: a phone's own theme shows as the page opens, before the app has loaded", (await opening(A)) === "purple", await shown(A));
  await step(() => A.click('#myTheme [data-mytheme=""]'));
  ok("themes: Company's theme puts the phone back on the company's (Teal)", (await shown(A)) === "teal" && /follows the company's theme \(Teal\)/.test(await A.textContent("#myThemeMsg").catch(() => "")));
  ok("…and the page then opens in the company's last theme heard, Teal, before the app has loaded", (await opening(A)) === "teal", await shown(A));
  await A.screenshot({ path: SHOTS + "theme-teal-phone.png" });
  await P.screenshot({ path: SHOTS + "theme-teal-desktop.png" });
  await step(() => P.evaluate(() => scrollTo(0, 0)));
  await step(() => A.evaluate(() => scrollTo(0, 0)));
}
await sectionClean("themes (SU:2c)");

// ================= raised map (3D) and the Lights slider (2026-12-15) =================
// 3D is each phone's own and on until turned off: the plan leans back, racks and shelves stand up, and the side you see
// shows each level's items, live. It lies flat while the floor plan is edited. Shelves show their items from above.
// Lights is a three-stop slider: sun (on), auto (follow the phone), moon (night shift).
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    3D step: " + String(e.message).split("\n")[0]));
  const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const drop = id => fetch(`http://${FS}/v1/projects/demo-warehouse/databases/(default)/documents/items/${id}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  const leaned = p => p.evaluate(() => { const s = document.querySelector("#planwrap svg"); return !!s && getComputedStyle(s).transform !== "none"; }).catch(() => null);
  const raisedCount = (p, id, sel = ".p-rload") => p.locator(`#planwrap [data-raised="${id}"] ${sel}`).count().catch(() => -1);
  // Lights (UI review R3): one button at the top, 44 px each way; auto in the account menu.
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    ok(`Lights (${what}): one light button at the top, 44 px wide and tall, with its icon`, big44(await tapSizes(p, "#lightBtn")) && !!(await p.$("#lightBtn svg")), JSON.stringify(await tapSizes(p, "#lightBtn")));
  }
  const lightsNow = p => p.evaluate(() => ({ lights: document.documentElement.dataset.lights, pref: document.documentElement.dataset.pref, saved: localStorage.getItem("ns-theme"), says: document.querySelector("#lightBtn").getAttribute("aria-label"), auto: document.querySelector("#lightsAuto").getAttribute("aria-checked") })).catch(() => ({}));
  // The new look comes in with a short circle wipe (src/transitions.js): read it once that has ended.
  const lightsDone = p => p.waitForFunction(() => !document.documentElement.classList.contains("vt-lights")).catch(() => {});
  let L = await lightsNow(A);
  const first = L.lights;
  await step(() => A.click("#lightBtn"));
  await lightsDone(A);
  L = await lightsNow(A);
  ok("Lights: the button switches night and day, kept on this phone, saying what it does next", !!first && L.lights === (first === "day" ? "night" : "day") && L.saved === L.lights && L.says === (L.lights === "day" ? "Night shift" : "Lights on") && L.auto === "false", JSON.stringify(L));
  await step(() => A.click("#lightBtn"));
  await lightsDone(A);
  L = await lightsNow(A);
  ok("…and back again", L.lights === first && L.saved === first, JSON.stringify(L));
  await step(() => A.click("#acct"));
  await step(() => A.click("#lightsAuto"));
  L = await lightsNow(A);
  ok("…Lights follow this phone in the account menu: auto, ticked, nothing kept", L.pref === "auto" && L.saved === null && L.auto === "true", JSON.stringify(L));
  await step(() => A.keyboard.press("Escape"));
  // 3D: on from the start, on both phones.
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    ok(`3D (${what}): Tilted from the start, pressed in the view switch (Flat not), the plan leaning back`, (await p.getAttribute("#tilt", "aria-pressed").catch(() => "")) === "true" && (await p.getAttribute("#viewFlat", "aria-pressed").catch(() => "")) === "false" && (await leaned(p)) === true);
  }
  // Standard 21 in 3D: no word on the plan is under a raised side or front drawn after it (measured on screen).
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    const under = await p.evaluate(() => {
      // Everything on the plan hit-tested for a moment, so a side (drawn letting taps through) shows in the stack.
      const css = document.createElement("style");
      css.textContent = "#planwrap *{pointer-events:all!important}";
      document.head.append(css);
      const out = [...document.querySelectorAll("#planwrap text")].flatMap(t => {
        const r = t.getBoundingClientRect();
        if (!r.width) return [];
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const stack = document.elementsFromPoint(x, y), at = stack.indexOf(t);
        return at > 0 && stack.slice(0, at).some(e => e.matches(".p-rside, .p-rfront, .p-lface")) ? [t.textContent] : [];
      });
      css.remove();
      return out;
    }).catch(e => ["error: " + e.message]);
    ok(`3D (${what}): no word on the plan is under a raised side or front drawn after it`, under.length === 0, JSON.stringify(under));
  }
  ok("3D: the view switch's buttons are 44 px tall on a phone", tall44(await tapSizes(A, ".vsw .btn")), JSON.stringify(await tapSizes(A, ".vsw .btn")));
  // The side you see shows the items: Rack 2's east side, facing the middle of the building (Aisle C), each item that is on the rack once.
  const items = await list("items").catch(() => []);
  const onC = items.filter(i => i.status === "stored" && i.rack === "R2" && i.side === "e" && i.at + Math.min(i.l, i.w) <= 1200);
  ok("3D: Rack 2's raised side shows every item on Aisle C, each once", onC.length > 5 && (await raisedCount(P, "R2")) === onC.length, `${await raisedCount(P, "R2")} drawn, ${onC.length} on Aisle C`);
  // Live: an item put on Aisle C on another phone stands on Rack 2's side within seconds, and goes when it goes.
  const lvl = ["bottom", "middle", "top"].map(level => {
    const runs = onC.filter(i => i.level === level).map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
    let end = 0, gap = null;
    for (const [a, b] of [...runs, [1200, 1200]]) { if (gap === null && a - end >= 30) gap = end + 3; end = Math.max(end, b); }
    return gap === null ? null : { level, at: gap };
  }).find(Boolean);
  await step(() => put("items/raised1", { code: codeFor(9701), job: "Job Raised", po: "PO-9701", type: "stock", l: 20, w: 20, h: 14, rack: "R2", side: "e", level: lvl.level, at: lvl.at, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("3D: an item put on Aisle C on another phone stands on Rack 2's side within seconds (live, not a set picture)", !!(await until(async () => (await raisedCount(P, "R2")) === onC.length + 1)), String(await raisedCount(P, "R2")));
  // The Stock items filter lights the stock on the raised side as on the plan.
  await step(() => clearSearch(P));
  await step(() => openList(P));
  await step(() => P.click('#res [data-filter="stock"]'));
  const stockC = onC.filter(i => i.type === "stock").length + 1;
  ok("…a filter lights its items on the raised side too (Stock items)", !!(await until(async () => (await raisedCount(P, "R2", ".p-rload.match")) === stockC)), `${await raisedCount(P, "R2", ".p-rload.match")} lit, ${stockC} stock on Aisle C`);
  await step(() => P.click('#fbar [data-unfilter="all"]'));
  await step(() => clearSearch(P));
  await step(() => drop("raised1"));
  ok("…and it goes when the item goes", !!(await until(async () => (await raisedCount(P, "R2")) === onC.length)), String(await raisedCount(P, "R2")));
  // Shelves: their items from above, flat or not, and on the raised side.
  await step(() => put("items/raised2", { code: codeFor(9702), job: "Job Shelfed", po: "PO-9702", type: "box", l: 24, w: 20, h: 10, rack: "S3", side: "f", level: "l2", at: 10, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("shelves: an item on Shelf 3 is drawn on it, seen from above", !!(await until(async () => (await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()) === 1)), String(await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()));
  ok("…and on its raised front in 3D", (await raisedCount(P, "S3")) === 1, String(await raisedCount(P, "S3")));
  await step(() => drop("raised2"));
  await until(async () => (await P.locator('#planwrap .shelfv[data-sv="S3"] .p-shelfload').count()) === 0);
  // 2026-12-16: loads in floor storage stand up (sides shown, top lifted by its height), a stacked one on the one under
  // it; the walls are under what stands up, and the Back wall word rises only where something pokes above the wall.
  const fl = (id, n, o) => put(`items/${id}`, { code: codeFor(n), customer: "Test Builders", job: "Job " + n, po: "", type: "pallet", l: 40, w: 48, h: 40, rack: null, floor: "A", flag: false, by: "Lee K.", note: "", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", status: "stored", ...o });
  await step(() => fl("raised3", 9703, {}));
  await step(() => fl("raised4", 9704, { stacked: true, t: Date.now() + 1 }));
  const standing = () => P.evaluate(() => {
    const ly = id => { const g = document.querySelector(`#planwrap [data-load="${id}"]`)?.closest(".lift"); return g ? parseFloat(g.style.getPropertyValue("--ly")) : null; };
    return { sides: document.querySelectorAll("#planwrap [data-floor] .p-raised .p-lside").length, base: ly("raised3"), top: ly("raised4") };
  }).catch(e => ({ error: e.message }));
  const st = await until(async () => { const v = await standing(); return v.base && v.top ? v : null; }) || (await standing());
  ok("3D: loads in floor storage stand up, a stacked one on top of the one under it", st.sides >= 2 && st.base < 0 && st.top < st.base * 1.9, JSON.stringify(st));
  const walls = await P.evaluate(() => {
    const shown = [...document.querySelectorAll("#planwrap .p-wall")].filter(w => getComputedStyle(w.closest("g.flatonly, g.tiltonly") || w).display !== "none");
    const raised = document.querySelector("#planwrap [data-raised]");
    const word = [...document.querySelectorAll("#planwrap .p-tag")].find(t => t.textContent === "Back wall");
    return { n: shown.length, under: shown.every(w => !!(w.compareDocumentPosition(raised) & Node.DOCUMENT_POSITION_FOLLOWING)), wordLifted: !!word?.closest(".lift") };
  }).catch(e => ({ error: e.message }));
  ok("3D: the walls are drawn under the racks, and the Back wall word sits on the wall (nothing pokes above it there)", walls.n === 1 && walls.under && !walls.wordLifted, JSON.stringify(walls));
  // Flat while editing the floor plan (its taps must land exactly), leaning again after. Floor A's two loads stay for it:
  // standing up before, flat while edited.
  const upNow = () => P.evaluate(() => {
    const L = [...document.querySelectorAll("#planwrap .lift")];
    return { lifts: L.length, lifted: L.filter(g => getComputedStyle(g).transform !== "none").length, rising: L.filter(g => parseFloat(g.style.getPropertyValue("--ly") || 0) !== 0).length, standing: document.querySelectorAll("#planwrap .p-raised").length };
  }).catch(e => ({ error: e.message }));
  const up0 = await upNow();
  await step(() => P.click("#editPlan"));
  ok("3D: the plan lies flat while the floor plan is edited", !!(await until(async () => (await P.isVisible("#edbar")) && (await leaned(P)) === false)));
  // Retro 2026-12-16 (3D fixes, standard 36): nothing on the plan is lifted or standing up while it is edited, not only
  // the plan's lean: no top moved, none drawn to rise, no sides drawn (all there just before, in 3D).
  ok("…and nothing on it is lifted or standing up while it is edited", up0.lifted > 0 && up0.rising > 0 && up0.standing > 0 && !!(await until(async () => { const u = await upNow(); return u.lifted === 0 && u.rising === 0 && u.standing === 0; })), JSON.stringify([up0, await upNow()]));
  await step(() => P.click('#edbar [data-ed-act="cancel"]'));
  ok("…and leans back again after", !!(await until(async () => (await P.isHidden("#edbar")) && (await leaned(P)) === true)));
  await step(() => drop("raised3"));
  await step(() => drop("raised4"));
  // Off: kept on that phone only, through a reload; the other phone stays in 3D.
  await step(() => A.click("#viewFlat"));
  ok("3D: Flat in the view switch turns it off on that phone: flat, Flat pressed, nothing raised showing, kept on the phone", !!(await until(async () => (await leaned(A)) === false)) && (await A.getAttribute("#tilt", "aria-pressed")) === "false" && (await A.getAttribute("#viewFlat", "aria-pressed")) === "true" && (await A.evaluate(() => localStorage.getItem("ns-tilt"))) === "flat" && (await A.evaluate(() => getComputedStyle(document.querySelector("#planwrap .p-raised")).opacity)) === "0");
  ok("…the other phone stays in 3D", (await leaned(P)) === true);
  // Retro 2026-12-15: with 3D on from the start, every other word check runs in 3D; standard 21 once on the flat plan
  // too (Empty space on, for its shading; shelf names above their shelves again).
  await step(() => clearSearch(A));
  await step(() => openList(A));
  await step(() => A.click('#res [data-filter="space"]'));
  await step(() => A.evaluate(() => document.querySelector("#q").blur()));
  { const bad = await wordsUnderShading(A); ok("3D off (phone): no word on the flat plan is under shading drawn after it (standard 21)", bad.length === 0, JSON.stringify(bad)); }
  // Empty space off again, by its own chip, so later sections start from no filter.
  await step(() => openList(A));
  if ((await A.getAttribute('#res [data-filter="space"]', "aria-pressed").catch(() => "")) === "true") await step(() => A.click('#res [data-filter="space"]'));
  ok("…and Empty space is off again", !!(await until(async () => (await A.getAttribute('#res [data-filter="space"]', "aria-pressed").catch(() => "")) === "false")));
  await step(() => clearSearch(A));
  // Opened again (a second tab on that phone): still off.
  {
    const A2 = await A.context().newPage();
    await step(() => A2.goto(A.url()));
    await step(() => A2.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }));
    ok("…and it is still off when the map is opened again", (await leaned(A2)) === false && (await A2.getAttribute("#tilt", "aria-pressed").catch(() => "")) === "false");
    await A2.close().catch(() => {});
  }
  await step(() => A.click("#tilt"));
  ok("…Tilted leans it back again and nothing is kept", !!(await until(async () => (await leaned(A)) === true)) && (await A.evaluate(() => localStorage.getItem("ns-tilt"))) === null);
  await step(() => P.evaluate(() => scrollTo(0, 0)));
  await step(() => A.evaluate(() => scrollTo(0, 0)));
}
await sectionClean("raised map (3D) and the Lights slider");
// ================= the 3D view (2026-12-16) =================
// A model of the floor to turn and zoom, opened from the floor plan. Kept fast: three.js in its own file, fetched only
// when it is opened; drawn only when something changes; one batch per kind of box; at most 1.5 pixels per CSS pixel.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    3D view step: " + String(e.message).split("\n")[0]));
  const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const drop = id => fetch(`http://${FS}/v1/projects/demo-warehouse/databases/(default)/documents/items/${id}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  // The 3D view and the 3D truck share three.js, in a file of its own (vite.config.js).
  const LAZY3D = /\b(three|floor3d|truck3d)-/;
  const files = readdirSync(join(DIST, "assets")),
    mainJs = files.filter(f => f.endsWith(".js") && !LAZY3D.test(f)),
    withThree = mainJs.filter(f => /WebGLRenderer/.test(readFileSync(join(DIST, "assets", f), "utf8"))),
    swText = readFileSync(join(DIST, "sw.js"), "utf8");
  ok("3D view: three.js is in its own file only, never in the map's download nor saved ahead by the service worker", ["three-", "floor3d-"].every(n => files.some(f => f.startsWith(n))) && withThree.length === 0 && !LAZY3D.test(readFileSync(join(DIST, "index.html"), "utf8")) && !LAZY3D.test(swText), JSON.stringify(withThree));
  const fetched3d = p => p.evaluate(() => performance.getEntriesByType("resource").some(r => /\b(three|floor3d|truck3d)-/.test(r.name))).catch(() => null);
  ok("…and neither phone has fetched it before the 3D view is opened", (await fetched3d(P)) === false && (await fetched3d(A)) === false);
  ok("3D view: its button shows on both phones, 44 px tall on a phone", (await P.isVisible("#open3d")) && (await A.isVisible("#open3d")) && tall44(await tapSizes(A, "#open3d")), JSON.stringify(await tapSizes(A, "#open3d")));
  const v3d = (p, f, a) => p.evaluate(f, a).catch(e => ({ error: e.message }));
  for (const [p, what] of [[P, "computer"], [A, "phone"]]) {
    await step(() => p.click("#open3d"));
    const ready = await until(async () => (await v3d(p, () => window.__app.v3d()?.count())) > 0, 20000);
    ok(`3D view (${what}): opens with every load drawn`, !!ready && (await p.isVisible("#v3d canvas")), JSON.stringify(await v3d(p, () => document.querySelector("#v3dMsg")?.textContent)));
    // 2026-12-17 (Alvaro: full screen "limits the user on what they can do"): it opens in the floor plan's place, the
    // flat map out of sight under it, and search, Scan and the fill list stay in reach (nothing made inert, the page scrolls).
    const inPlace = await v3d(p, () => {
      const v = document.querySelector("#v3d"), q = s => document.querySelector(s), r = v.getBoundingClientRect(), c = q(".plancard").getBoundingClientRect();
      return { inCard: !!v.closest(".plancard") && !v.classList.contains("full"), inside: r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1, flat: getComputedStyle(q("#planwrap")).visibility, reach: ["#q", "#scanTop", "#fill"].map(s => q(s) && !q(s).closest("[inert]")), locked: document.documentElement.classList.contains("v3d-on"), pressed: q("#open3d").getAttribute("aria-pressed") };
    });
    ok(`…(${what}) in the floor plan's place, the flat map out of sight, search, Scan and the fill list still in reach`, inPlace.inCard && inPlace.inside && inPlace.flat === "hidden" && inPlace.reach.every(Boolean) && !inPlace.locked && inPlace.pressed === "true" && (await p.isVisible("#q")) && (await p.isVisible("#fill")), JSON.stringify(inPlace));
  }
  ok("3D view: its buttons are 44 px tall on a phone", tall44(await tapSizes(A, "#v3dHome, #v3dDown, #v3dFull, #v3dClose")), JSON.stringify(await tapSizes(A, "#v3dHome, #v3dDown, #v3dFull, #v3dClose")));
  { const h = await v3d(A, () => [document.querySelector("#v3d").getBoundingClientRect().height, innerHeight]);
    ok("…and on a phone it's shorter than the screen, so the page around it can still be scrolled to", h[0] >= 300 && h[0] < h[1] * 0.75, JSON.stringify(h)); }
  // Full screen (the first version) is one tap away: over the whole page, everything under it out of reach, the view
  // kept as it was. Esc (or the button again) puts it back in the floor plan's place, still open, the view still kept.
  {
    // Turned a little by hand first: a view nobody has moved is fitted again to the new screen's shape (src/floor3d.js),
    // and how close that comes to the old fit depends on the two shapes.
    { const c = await P.locator("#v3dStage canvas").boundingBox().catch(() => null);
      if (c) await step(async () => { await P.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await P.mouse.down(); await P.mouse.move(c.x + c.width / 2 + 40, c.y + c.height / 2, { steps: 4 }); await P.mouse.up(); }); }
    await P.waitForTimeout(300);
    const aim0 = await v3d(P, () => JSON.stringify(window.__app.v3d().aim()));
    await step(() => P.click("#v3dFull"));
    // The model takes its new size a frame or two after the page changes: read once the view has settled.
    await until(async () => (await v3d(P, () => JSON.stringify(window.__app.v3d().aim()))) === aim0, 2000);
    const full = await v3d(P, () => { const v = document.querySelector("#v3d"), r = v.getBoundingClientRect(); return { full: v.classList.contains("full"), cover: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight, under: !!document.querySelector("#q").closest("[inert]"), dialog: v.getAttribute("role") === "dialog" && v.getAttribute("aria-modal") === "true", said: document.querySelector("#v3dFull").textContent, aim: JSON.stringify(window.__app.v3d().aim()) }; });
    ok("3D view: Full screen covers the whole page, everything under it out of reach, the view kept as it was", full.full && full.cover && full.under && full.dialog && full.said === "Exit full screen" && full.aim === aim0, JSON.stringify(full));
    await step(() => P.keyboard.press("Escape"));
    const back = await until(async () => { const b = await v3d(P, () => ({ full: document.querySelector("#v3d").classList.contains("full"), inCard: !!document.querySelector("#v3d").closest(".plancard"), open: !document.querySelector("#v3d").hidden, under: !!document.querySelector("#q").closest("[inert]"), locked: document.documentElement.classList.contains("v3d-on"), focus: document.activeElement?.id, aim: JSON.stringify(window.__app.v3d()?.aim()) })); return !b.full && b.open ? b : null; });
    ok("…Esc puts it back in the floor plan's place, still open, the view kept, the page in reach again, the cursor on Full screen", !!back && back.inCard && !back.under && !back.locked && back.focus === "v3dFull" && back.aim === aim0, JSON.stringify(back));
  }
  // Speed: a phone's 3x screen is drawn at 1.5; all the loads in one batch, not one draw each; nothing drawn while it sits still.
  const perf = await v3d(A, async () => { const v = window.__app.v3d(), f0 = v.frames(); await new Promise(r => setTimeout(r, 1200)); return { ratio: v.ratio(), calls: v.calls(), loads: v.count(), idle: v.frames() - f0 }; });
  ok("3D view: kept fast on a phone: drawn at 1.5 pixels, a few batches for every load, nothing drawn while it sits still", perf.ratio === 1.5 && perf.calls <= 25 && perf.loads > 50 && perf.idle === 0, JSON.stringify(perf));
  // QA item 18 (2026-12-16): on an upright phone the whole building starts on screen, as wide as the screen allows
  // (it used to sit in a thin band, its sides cut off). Edges of the screen are -1 and 1.
  const fitA = await v3d(A, () => window.__app.v3d().extent());
  ok("3D view: on an upright phone the whole building starts on screen, filling its width", fitA.x0 >= -1 && fitA.x1 <= 1 && fitA.y0 >= -1 && fitA.y1 <= 1 && fitA.x1 - fitA.x0 > 1.8 && !fitA.behind, JSON.stringify(fitA));
  // Live: an item put on a rack on another phone is drawn within seconds, and goes when it goes.
  const n0 = await v3d(P, () => window.__app.v3d().count());
  // Somewhere free on Aisle F's top level (Rack 4), so nothing else is drawn where it is.
  const onF = (await list("items").catch(() => [])).filter(i => i.status === "stored" && i.rack === "R4" && i.side === "w" && i.level === "top").map(i => [i.at, i.at + Math.min(i.l, i.w)]).sort((a, b) => a[0] - b[0]);
  let freeAt = null;
  { let end = 0; for (const [a, b] of [...onF, [568, 568]]) { if (freeAt === null && a - end >= 30) freeAt = end + 3; end = Math.max(end, b); } }
  await step(() => put("items/v3d1", { code: codeFor(9711), job: "Job Turned", po: "PO-9711", type: "crate", l: 20, w: 20, h: 14, rack: "R4", side: "w", level: "top", at: freeAt ?? 2, flag: false, by: "Lee K.", t: Date.now(), addedAt: Date.now(), note: "", status: "stored" }));
  ok("3D view: an item put on a rack on another phone is drawn within seconds", !!(await until(async () => (await v3d(P, () => window.__app.v3d().count())) === n0 + 1)), String(await v3d(P, () => window.__app.v3d().count())));
  // Tap it (through the screen, where it shows): the pin moves to it and the chip says what and where it is. In full
  // screen, where the 3D view fades away over its aisle (QA item 20, below); in the floor plan's place, under tapIn3d.
  await step(() => P.click("#v3dFull"));
  await step(() => P.click("#v3dDown"));
  await P.waitForTimeout(300);
  const at = await v3d(P, () => window.__app.v3d().screenOf("v3d1"));
  await step(() => P.mouse.click(at.x, at.y));
  ok("3D view: tapping a load moves the pin to it and says what and where it is", !!(await until(async () => (await P.isVisible("#v3dChip")) && /Job Turned/.test(await P.textContent("#v3dChip")) && /Aisle F · Top level · bay \d/.test(await P.textContent("#v3dChip")))) && (await v3d(P, () => window.__app.v3d().picked())) === "v3d1", JSON.stringify([at, await P.textContent("#v3dChip").catch(() => "")]));
  // QA item 20 (2026-12-16): leaving for it doesn't jump. Every frame until the 3D view is gone: is it still showing, is
  // the aisle showing under it, how far back the camera is, and how see-through the 3D view is.
  const far0 = await v3d(P, () => {
    const log = (window.__leave = []), q = s => document.querySelector(s);
    const tick = () => { const on = !q("#v3d").hidden; log.push({ on, av: !q("#av").hidden, far: window.__app.v3d()?.aim().far ?? null, op: +getComputedStyle(q("#v3d")).opacity }); if (on) requestAnimationFrame(tick); };
    tick();
    return window.__app.v3d().aim().far;
  });
  await step(() => P.click("#v3dOpen"));
  {
    await until(async () => P.isHidden("#v3d"));
    const log = (await v3d(P, () => window.__leave)) || [], firstFade = log.findIndex(f => f.op < 0.95);
    const glided = firstFade > 0 && log.slice(0, firstFade).some(f => f.far < far0 * 0.6), blended = log.some(f => f.on && f.av && f.op > 0.05 && f.op < 0.95);
    ok("…the camera glides in to it first, then the 3D view fades away over its aisle (no jump)", glided && blended, JSON.stringify({ far0, glided, blended, frames: log.length, at: log[firstFade] }));
  }
  ok("…Open it closes the 3D view and walks into its aisle, the item found", !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#av")) && (await P.locator('#av [data-id="v3d1"].found').count()) > 0)) && (await P.locator("#v3d canvas").count()) === 0);
  ok("…full screen ended too: back in the floor plan's card, the page in reach again", await v3d(P, () => { const v = document.querySelector("#v3d"); return !v.classList.contains("full") && !!v.closest(".plancard") && !document.querySelector("#q").closest("[inert]") && !document.documentElement.classList.contains("v3d-on"); }));
  await step(() => P.click("#back"));
  await P.waitForSelector("#ov:not([hidden])").catch(() => {});
  // A shelf and a floor storage can be tapped too (Alvaro, 2026-12-16: "I click on the rack or shelf or floor storage and
  // nothing pops up"): the bar says which, and its button opens it as a tap on the map does.
  const tapIn3d = async (id, words, button, view, back) => {
    await step(() => P.click("#open3d"));
    await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
    await step(() => P.click("#v3dDown"));
    await P.waitForTimeout(300);
    const pt = await v3d(P, id => window.__app.v3d().screenOf(id), id);
    await step(() => P.mouse.click(pt.x, pt.y));
    const said = !!(await until(async () => (await P.isVisible("#v3dChip")) && words.test(await P.textContent("#v3dWhat")) && (await P.textContent("#v3dOpen")) === button)),
      shown = JSON.stringify([pt, await P.textContent("#v3dChip").catch(() => "")]);
    // In the floor plan's place: every frame until it closes, how far back the camera is and whether its view is showing.
    const far0 = await v3d(P, view => {
      const log = (window.__leave = []), q = s => document.querySelector(s);
      const tick = () => { const on = !q("#v3d").hidden; log.push({ on, view: !q(view).hidden, far: window.__app.v3d()?.aim().far ?? null }); if (on) requestAnimationFrame(tick); };
      tick();
      return window.__app.v3d().aim().far;
    }, view);
    await step(() => P.click("#v3dOpen"));
    const opened = !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible(view))));
    const log = (await v3d(P, () => window.__leave)) || [], glided = log.some(f => f.on && !f.view && f.far < far0 * 0.6);
    await step(() => P.click(back));
    await P.waitForSelector("#ov:not([hidden])").catch(() => {});
    return { said, opened, shown, glided, far0, frames: log.length };
  };
  let tap = await tapIn3d("face:S5f", /Shelf 5/, "Open Shelf 5", "#av", "#back");
  ok("3D view: tapping a shelf says which, with a button to open it", tap.said, tap.shown);
  ok("…which opens its shelf view", tap.opened);
  ok("…in the floor plan's place, the camera glides in to it before its view opens", tap.glided, JSON.stringify(tap));
  // Admins (Alvaro, 2026-12-16: "a delete button for admin use"): a tapped shelf's bar has Delete in Edit floor plan,
  // which opens the editor with that shelf picked and the cursor on its Delete. Someone who isn't an admin has no such button.
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => P.click("#v3dDown"));
  await P.waitForTimeout(300);
  { const pt = await v3d(P, () => window.__app.v3d().screenOf("face:S5f")); await step(() => P.mouse.click(pt.x, pt.y)); }
  await until(async () => P.isVisible("#v3dChip"));
  await step(() => P.click("#v3dDel"));
  const picked = await until(async () => (await P.isVisible("#edbar")) && (await P.isHidden("#v3d")) && (await P.getAttribute('#planwrap [data-ed="S5"]', "aria-pressed").catch(() => "")) === "true" && (await P.evaluate(() => document.activeElement?.dataset.edAct)) === "delete");
  ok("3D view (admin): Delete in Edit floor plan opens the editor with that shelf picked, the cursor on its Delete", !!picked, JSON.stringify(await P.evaluate(() => [document.activeElement?.outerHTML.slice(0, 80), document.querySelector('#planwrap [aria-pressed="true"]')?.dataset.ed]).catch(() => "")));
  await step(() => P.click('#edbar [data-ed-act="cancel"]'));
  await until(async () => P.isHidden("#edbar"));
  // With it in the floor plan's place, search is in reach: a result opens as from the flat map, the 3D view closed
  // first (anything shown on the map goes through leaveSettings, standard 31).
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => P.fill("#q", ""));
  await step(() => P.locator("#q").pressSequentially("Job Turned", { delay: 30 }));
  await step(() => P.click('#res [data-item="v3d1"]', { timeout: 5000 }));
  ok("3D view: searching while it's open opens the result as from the flat map, the 3D view closed and freed", !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#av")) && (await P.locator('#av [data-id="v3d1"].found').count()) > 0)) && (await P.locator("#v3d canvas").count()) === 0 && (await P.evaluate(() => !document.querySelector(".plancard").classList.contains("v3d-in"))));
  await step(() => P.click("#back"));
  await P.waitForSelector("#ov:not([hidden])").catch(() => {});
  await step(() => clearSearch(P));
  // The view switch (UI review 2): 3D pressed while the 3D view is open, Tilted not; Tilted closes it, the map tilted again.
  await step(() => P.click("#open3d"));
  await until(async () => (await v3d(P, () => window.__app.v3d()?.count())) > 0, 20000);
  const sw3d = [await P.getAttribute("#open3d", "aria-pressed"), await P.getAttribute("#tilt", "aria-pressed")];
  await step(() => P.click("#tilt"));
  ok("3D view: the view switch shows 3D while it is open, and Tilted closes it, the tilted map back", JSON.stringify(sw3d) === '["true","false"]' && !!(await until(async () => (await P.isHidden("#v3d")) && (await P.isVisible("#planwrap svg")))) && (await P.getAttribute("#open3d", "aria-pressed")) === "false" && (await P.getAttribute("#tilt", "aria-pressed")) === "true" && (await P.evaluate(() => document.querySelector("#planwrap").classList.contains("tilt"))) && (await P.locator("#v3d canvas").count()) === 0, JSON.stringify(sw3d));
  // (Ana's 3D view is still open from above, and stays open for the checks after this.)
  await step(() => A.click("#v3dDown"));
  await A.waitForTimeout(300);
  { const pt = await v3d(A, () => window.__app.v3d().screenOf("face:S5f")); await step(() => A.mouse.click(pt.x, pt.y)); }
  ok("…someone who isn't an admin gets the shelf's bar without it", !!(await until(async () => A.isVisible("#v3dChip"))) && (await A.isHidden("#v3dDel")));
  tap = await tapIn3d("fv:A", /Floor A/, "Open Floor A", "#fv", "#fvBack");
  ok("3D view: tapping a floor storage says which, with a button to open it", tap.said, tap.shown);
  ok("…which opens its floor view", tap.opened);
  await step(() => drop("v3d1"));
  ok("…and it goes from the model when the item goes", !!(await until(async () => (await v3d(A, () => window.__app.v3d().count())) === n0)), String(await v3d(A, () => window.__app.v3d().count())));
  // Esc closes it, and frees what it drew (its canvas gone), the cursor back on its button.
  await step(() => A.keyboard.press("Escape"));
  ok("3D view: Esc closes it, everything it drew freed, the cursor back on its button", !!(await until(async () => (await A.isHidden("#v3d")) && (await A.locator("#v3d canvas").count()) === 0)) && (await A.evaluate(() => document.activeElement?.id)) === "open3d");
  ok("…and the map's own page scrolls again", (await A.evaluate(() => document.documentElement.classList.contains("v3d-on"))) === false);
  // Standard 31: with Settings open over it, Esc closes only Settings; the 3D view stays open in the floor plan's place.
  await step(() => A.click("#open3d"));
  await until(async () => (await v3d(A, () => window.__app.v3d()?.count())) > 0, 20000);
  await step(() => toSettings(A));
  const setOpen = await A.isVisible("#setMain");
  await step(() => A.keyboard.press("Escape"));
  ok("3D view: Esc with Settings open over it closes only Settings, the 3D view still open", setOpen && !!(await until(async () => A.isHidden("#settings"))) && (await A.isVisible("#v3d canvas")), JSON.stringify({ setOpen }));
  await step(() => A.click("#v3dClose"));
  ok("…and Close closes it, the cursor back on its button", !!(await until(async () => A.isHidden("#v3d"))) && (await A.evaluate(() => document.activeElement?.id)) === "open3d");
}
await sectionClean("3D view");
