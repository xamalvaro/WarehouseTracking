// The browser test's first part: fills the database, checks who gets in, then signs in Sam (an admin, on a computer)
// and Ana (on a phone), who stay signed in for the parts after it.
import { clearAll, clearAuth, allow, put, putMany, warehouse } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import { DEFAULT_RACK_SETUP, buildRacks } from "../../src/racks.js";
import { DEFAULT_LAYOUT, normalize } from "../../src/layout.js";
import { devices, SHOTS, toMap, ok, person } from "./tools.mjs";

// ================= setup =================
await clearAll(); await clearAuth();
await allow("sam@example.com", { admin: true }); await allow("ana@example.com"); // Sam is an admin, Ana isn't
const seeded = warehouse();
await putMany(seeded);
// Something shipped 61 days ago: the 60-day cleanup should remove it when the first person opens the map.
await put("items/oldship", { code: codeFor(900), job: "Job 1", po: "None", type: "box", l: 10, w: 10, h: 10, rack: "R2", side: "w", level: "top", at: 0, flag: false, by: "Lee K.", t: 1, status: "shipped", shippedAt: Date.now() - 61 * 864e5 });
const first = seeded[0][1], firstId = seeded[0][0].split("/")[1];   // Job 4100, Rack 1, Aisle A, bottom
// A section with room for a 48 in wide item: [aisle letter, level number, section, rack, side, level id].
// Rack sides, letters, lengths and levels come from the rack setup the app uses.
const SETUP = buildRacks(DEFAULT_RACK_SETUP, normalize(DEFAULT_LAYOUT).items);
function roomy(items, skip = [], notFace = "") {
  for (const { id: face, rack, side, letter } of Object.values(SETUP.faces)) for (const [li, lv] of SETUP.racks[rack].levels.entries()) {
    if (face === notFace) continue;
    const on = items.filter(i => i.rack === rack && i.side === side && i.level === lv.id && i.status !== "shipped").map(i => [i.at, i.at + Math.min(i.l, i.w)]);
    for (let sec = 1; sec * 96 <= SETUP.racks[rack].len; sec++) {
      const key = letter + (li + 1) + "-" + sec; if (skip.includes(key)) continue;
      for (let x = (sec - 1) * 96; x + 50 <= sec * 96; x += 2) if (on.every(([a, b]) => x + 52 <= a || x >= b + 2)) return { code: `L-${letter}${li + 1}-${String(sec).padStart(2, "0")}`, rack, side, level: lv.id, sec, letter, key, name: `Aisle ${letter} · ${lv.name} level · bay ${sec}` }; // as the screen writes it (UX 5)
    }
  }
  return null;
}
const dest = roomy(seeded.map(([, d]) => d), [], first.rack + first.side);

// ================= who gets in =================
{
  const out = await person(null, null, {}, { signIn: false });
  await out.page.waitForSelector("#gateBtn:not([hidden])");
  ok("signed out: the sign-in button shows and the map is covered", await out.page.isVisible("#gateBtn") && await out.page.evaluate(() => document.body.classList.contains("locked")));
  await out.page.screenshot({ path: SHOTS + "gate-desktop.png" });
  // The offline helper takes over first, so the check below shows it never saves the "not authorized" page as the map.
  await out.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  await out.page.evaluate(() => window.__testSignIn("eve@example.com", "Eve Stranger"));
  await out.page.waitForURL(/\/not-authorized\.html$/, { timeout: 10000 }).catch(() => {});
  const na = await out.page.evaluate(() => ({ url: location.pathname, h: document.querySelector("h1")?.textContent || "", who: document.getElementById("who")?.textContent || "", ask: document.getElementById("ask")?.textContent || "", tiles: !!document.getElementById("tiles"), html: document.documentElement.outerHTML }));
  ok("someone not on the allowed list lands on the not-authorized page", na.url === "/not-authorized.html" && /not authorized to use this site/.test(na.h), JSON.stringify({ url: na.url, h: na.h }));
  ok("…which shows the refused account, and with no contact saved, says to ask whoever runs the map", /eve@example\.com/.test(na.who) && /ask whoever runs the warehouse map/.test(na.ask) && !/_{3}/.test(na.html), na.ask);
  ok("…and no warehouse data", !na.tiles && !/items on racks|Firestore/i.test(na.html));
  ok("…and the offline copy of the map is still the map", await out.page.evaluate(async () => { if (!navigator.serviceWorker.controller) return false; const r = await caches.match("/"); return !!r && /id="tiles"/.test(await r.text()); }));
  await out.page.screenshot({ path: SHOTS + "not-authorized-desktop.png" });
  await out.page.click("#again");
  await out.page.waitForSelector("#gateBtn:not([hidden])", { timeout: 10000 }).catch(() => {});
  ok("…they were signed out: Sign in with another account shows the sign-in button", await out.page.isVisible("#gateBtn") && new URL(out.page.url()).pathname === "/");
  await out.ctx.close();
}

// ================= two people at once =================
const sam = await person("sam@example.com", "Sam Rivera");
const ana = await person("ana@example.com", "Ana Torres", { ...devices["iPhone 13"] });
// Retro 2026-12-09: page errors are checked at the end of every section too, so a crash is pinned to its section
// (the last two checks of the file still cover everything).
let errSeen = [0, 0];
const sectionClean = async name => {
  await Promise.all([sam, ana].map(p => toMap(p.page).catch(e => console.log("    back to the map: " + String(e.message).split("\n")[0]))));
  const fresh = [...sam.errors.slice(errSeen[0]), ...ana.errors.slice(errSeen[1])];
  ok(`${name}: no page errors on either phone`, fresh.length === 0, fresh.slice(0, 3).join(" | "));
  errSeen = [sam.errors.length, ana.errors.length];
  const bad = await Promise.all([sam, ana].map(p => p.page.evaluate(() => (window.__badSvg || []).splice(0)).catch(() => [])));
  ok(`${name}: no SVG size negative or not a number on either phone, even for a moment`, !bad.flat().length, bad.flat().slice(0, 3).join(" | "));
};

export { seeded, first, firstId, SETUP, roomy, dest, sam, ana, errSeen, sectionClean };
