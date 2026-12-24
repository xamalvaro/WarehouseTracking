// The browser test's last part: someone taken off the list, the old map's boxes, then the errors seen all along.
// It empties the database, so it stays last.
import { clearAll, allow, disallow, put, list } from "../seed.mjs";
import { codeFor } from "../../src/model.js";
import { ok, person, tiles } from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= taken off the allowed list while using the map =================
{
  await allow("carl@example.com");
  const v = await person("carl@example.com", "Carl Test");
  await disallow("carl@example.com");
  await put("items/nudge", { code: codeFor(901), job: "Nudge", po: "", type: "box", l: 10, w: 10, h: 10, rack: null, flag: false, by: "Sam R.", t: Date.now(), status: "needsSpot" }); // a change, so the map hears from the database
  const sent = !!(await v.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false));
  // Failed once on GitHub (2026-12-07, not reproduced here in 22 tries): say what the page was doing if it happens again.
  const why = sent ? "" : await v.page.evaluate(() => JSON.stringify({ url: location.pathname, sync: window.__netDbg || "none", gate: document.getElementById("gateTitle")?.textContent || "", gateShown: !document.getElementById("gate")?.hidden, nudgeReachedPage: !!(window.__app && window.__app.peek("nudge")) })).catch(e => "page gone: " + e.message);
  ok("someone taken off the allowed list is sent to the not-authorized page", sent, why + " errors: " + v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

await sectionClean("taken off the allowed list while using the map");
// ================= old map's boxes: not brought over (ADR 0009) =================
{
  await clearAll(); await allow("sam@example.com");
  await put("boxes/b1", { label: "Job 1", shape: "square", status: "stored", spot: "R2", side: "w", level: "top", pos: .3, movedBy: "Sam" });
  const v = await person("sam@example.com", "Sam Rivera");
  await v.page.waitForTimeout(1500);
  ok("Bring over is gone: no button, and the old boxes stay out of the map", !(await v.page.locator("#importBtn").count()) && !/Bring over/i.test(await v.page.textContent("body")) && (await tiles(v.page)).startsWith("0"));
  ok("…and the old boxes are left untouched", (await list("boxes")).length === 1 && (await list("items")).length === 0);
  ok(`no errors in the console (old boxes)`, v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

await sectionClean("old map's boxes: not brought over (ADR 0009)");
ok("no errors in the console (Sam)", sam.errors.length === 0, sam.errors.slice(0, 3).join(" | "));
ok("no errors in the console (Ana)", ana.errors.length === 0, ana.errors.slice(0, 3).join(" | "));
