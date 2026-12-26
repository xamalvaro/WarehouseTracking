// Part of the browser test (tests/e2e.mjs): racks refuse what doesn't fit; weight.
import { put, putMany, get, list } from "../seed.mjs";
import { codeFor, BLANK_START } from "../../src/model.js";
import {
  SHOTS, ok, until, editDetails, typeCode, openScan, closeScan, search, clearSearch, tapSizes, tall44, nsText,
} from "./tools.mjs";
import { SETUP, sam, ana, sectionClean } from "./start.mjs";

// ================= racks refuse what doesn't fit; weight (BA:4a) =================
{
  const P = sam.page, A = ana.page;
  // Sam gives Rack 2's Middle level a weight limit of 300 lbs in Edit rack. Levels go bottom first: Middle is the second.
  await P.click('#fill [data-face="R2w"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.click("#editRack");
  await P.fill('#side .rackform [name="m1"]', "300");
  await P.screenshot({ path: SHOTS + "weight-limit-desktop.png" });
  await P.click('#side .rackform button[type="submit"]');
  const r2 = await until(async () => { const r = (await get("meta/racks"))?.racks?.R2; return r?.maxWeight?.middle === 300 && r; });
  ok("an admin's weight limit for a level is saved", !!r2 && r2.levels.length === SETUP.racks.R2.levels.length && !r2.levels.some(l => "maxWeight" in l) && Object.keys(r2.maxWeight).join() === "middle", JSON.stringify(r2));
  ok("…and the aisle's level table shows it", /Middle60 in300 lbs/.test(await P.textContent("#side table")), await P.textContent("#side table"));
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  // Ana's phone, which never had the form open, refuses a 350 lb load on Aisle B's Middle level (L-B2-..).
  const base = { customer: "Test Builders", po: "", type: "pallet", l: 40, w: 48, rack: null, flag: false, by: "Sam R.", t: Date.now(), addedAt: Date.now(), addedBy: "sam@example.com", note: "", status: "needsSpot" };
  await putMany([
    ["items/ba4heavy", { ...base, code: codeFor(960), job: "Heavy Load", h: 40, weight: 350 }],
    ["items/ba4tall", { ...base, code: codeFor(961), job: "Tall Load", h: 70 }],
    ["items/ba4light", { ...base, code: codeFor(962), job: "No Weight Load", h: 40 }],
  ]);
  await until(async () => /No Weight Load/.test(await nsText(A)));
  // A section of Aisle B's Middle level with room for a 40 in item.
  // (the first 52 in of the section free: room for 40 in and the 2 in kept between items)
  const onMid = (await list("items")).filter(i => i.rack === "R2" && i.side === "w" && i.level === "middle" && i.status !== "shipped"),
    roomOn = sec => onMid.every(i => i.at >= (sec - 1) * 96 + 52 || i.at + Math.min(i.l, i.w) + 2 <= (sec - 1) * 96);
  let sec = 1; while (!roomOn(sec) && sec * 96 < SETUP.racks.R2.len) sec++;
  const label = `L-B2-${String(sec).padStart(2, "0")}`;
  // Put-away (UX 3, 9): one item in hand offers the best spot, Show opens it to place; picking up another while it
  // still needs a spot says so, and Carry both keeps both.
  await openScan(A);
  await typeCode(A, codeFor(962));
  const best = (await until(async () => { const t = await A.textContent("#bestSpot").catch(() => ""); return /^Best spot: /.test(t) && t; })) || "";
  ok("put-away: one item in hand shows the best spot, with its aisle or shelf, level and bay", /^Best spot: (Aisle [A-Z]|.+) · .*level.* · (bay|unit) \d+/.test(best), best);
  await typeCode(A, codeFor(961));
  const still = (await until(async () => { const t = await A.textContent("#sstate"); return /still needs a spot/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("put-away: picking up another while one still needs a spot says so", /Test Builders · No Weight Load still needs a spot\..*Now carrying Test Builders · Tall Load\./.test(still) && tall44(await tapSizes(A, '#sstate [data-sc="both"], #sstate [data-sc="okay"], #bestSpot .btn')), still);
  await A.click('#sstate [data-sc="both"]').catch(() => {});
  const inHand = (await A.locator("#sstate .inhand small").allTextContents()).join("|");
  ok("…Carry both turns on Move several and keeps both in hand, each with its label's code", [961, 962].every(n => inHand.includes("label " + codeFor(n).slice(2))) && (await A.isChecked("#multi")) && (await A.locator("#sstate [data-putdown]").count()) === 2 && !(await A.locator("#bestSpot").count()), inHand);
  await A.uncheck("#multi");
  await A.click('#sstate [data-sc="best"]').catch(() => {});
  const placing = await until(async () => /Pick a spot for Test Builders · Tall Load/.test(await A.textContent("#msg").catch(() => "")) && (await A.isHidden("#scan")));
  ok("…Show opens the best spot on the rack, ready to place the item in hand", !!placing, await A.textContent("#msg").catch(() => ""));
  await A.keyboard.press("Escape");
  if (await A.isVisible("#av")) { await A.click("#back").catch(() => {}); await A.waitForSelector("#ov:not([hidden])").catch(() => {}); }
  await openScan(A);
  for (const x of await A.locator("#sstate [data-putdown]").all()) await x.click();
  await typeCode(A, codeFor(960)); await typeCode(A, label);
  const heavySaid = (await until(async () => { const t = await A.textContent("#sstate"); return /too heavy/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("a load heavier than a level's weight limit is refused there, on another phone", /Test Builders · Heavy Load is too heavy for the Middle level/.test(heavySaid) && /Heavy Load weighs 350 lbs; this level takes up to 300 lbs\./.test(heavySaid), heavySaid);
  await A.screenshot({ path: SHOTS + "too-heavy-phone.png" });
  ok("…it stays where it was, and there's no button to put it there anyway", (await get("items/ba4heavy")).status === "needsSpot" && !(await A.locator('#sstate [data-sc="force"]').count()) && !/anyway/i.test(heavySaid));
  const alt = await A.textContent('#sstate [data-sc="alt"]').catch(() => "");
  await A.click('#sstate [data-sc="alt"]').catch(() => {});
  const altPlaced = await until(async () => { const d = await get("items/ba4heavy"); return d?.status === "stored" && d; });
  ok("…the suggested level takes it, isn't the Middle level, and its button names the aisle (UX 10)", !!altPlaced && altPlaced.level !== "middle" && /^Put it in Aisle B, (Bottom|Top) level, bay \d+$/.test(alt), JSON.stringify([alt, altPlaced && altPlaced.level]));
  // Too tall is refused too now (it used to have a Place anyway button).
  await typeCode(A, codeFor(961)); await typeCode(A, label);
  const tallSaid = (await until(async () => { const t = await A.textContent("#sstate"); return /too tall/.test(t) && t; })) || (await A.textContent("#sstate"));
  ok("an item too tall for a level is refused there, with no Place anyway", /Tall Load is too tall for the Middle level/.test(tallSaid) && /Tall Load is 70 in tall; this level fits up to 60 in\./.test(tallSaid) && !/anyway/i.test(tallSaid) && (await get("items/ba4tall")).status === "needsSpot", tallSaid);
  for (const x of await A.locator("#sstate [data-putdown]").all()) await x.click();
  // No weight entered: never refused by weight.
  await typeCode(A, codeFor(962)); await typeCode(A, label);
  const light = await until(async () => { const d = await get("items/ba4light"); return d?.status === "stored" && d; });
  ok("an item with no weight entered goes on the weight-limited level", !!light && light.rack === "R2" && light.level === "middle", JSON.stringify([label, light, await A.textContent("#sstate")]));
  await closeScan(A);
  // Sam gives the load standing on the 300 lb level a weight in Edit details.
  // Once Sam's phone has heard it was placed: before that it still needs a spot there, and opens Find a spot (CI, PR 130).
  await until(async () => { await search(P, "No Weight Load"); return !/Needs a spot/.test(await P.textContent('#res [data-item="ba4light"]', { timeout: 1000 })); });
  await P.click('#res [data-item="ba4light"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.waitForSelector('#side [data-act="move"]');
  await editDetails(P);
  await P.fill('#detForm [name="weight"]', "0"); await P.click('#detForm button[type="submit"]');
  ok("Edit details refuses a weight of 0", /Weight must be whole pounds from 1 to 10,000/.test(await P.textContent("#detMsg")));
  await P.fill('#detForm [name="weight"]', "420"); await P.click('#detForm button[type="submit"]');
  ok("a weight typed in Edit details is saved", !!(await until(async () => (await get("items/ba4light"))?.weight === 420)));
  ok("…and says it no longer fits where it stands", /weight changed\. Too heavy for the Middle level \(420 lbs, limit 300 lbs\): move it\./.test(await P.textContent("#toast")), await P.textContent("#toast"));
  ok("…and the item standing on the 300 lb level is marked too heavy", /Too heavy for the Middle level \(420 lbs, limit 300 lbs\)/.test(await P.textContent("#side")), await P.textContent("#side"));
  ok("…and the other phone sees its weight", !!(await until(async () => (await A.evaluate(() => window.__app.peek("ba4light")?.weight)) === 420)));
  // Dragging the 350 lb load (on Bottom or Top since the scan above) up or down onto the Middle level: refused.
  {
    const at = await P.evaluate(() => {
      const g = document.querySelector('#scroller .it[data-id="ba4heavy"]'), mid = document.querySelector('#scroller .lvl[data-level="middle"]');
      if (!g || !mid) return null;
      const b = g.getBoundingClientRect(), m = mid.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, tx: b.x + b.width * 1.8, ty: m.bottom - 12 };
    });
    if (at) {
      await P.mouse.move(at.x, at.y); await P.mouse.down();
      for (let k = 1; k <= 8; k++) await P.mouse.move(at.x + ((at.tx - at.x) * k) / 8, at.y + ((at.ty - at.y) * k) / 8);
      await P.mouse.up();
    }
    await P.waitForTimeout(500);
    const said = await P.textContent("#msg");
    ok("dragging a load onto a level it's too heavy for is refused", !!at && /Can't go there: too heavy for the Middle level: 350 lbs, limit 300 lbs\./.test(said) && (await get("items/ba4heavy")).level !== "middle", JSON.stringify([at, said]));
  }
  await editDetails(P);
  await P.fill('#detForm [name="weight"]', ""); await P.click('#detForm button[type="submit"]');
  ok("emptying the weight in Edit details deletes it", !!(await until(async () => { const d = await get("items/ba4light"); return d && !("weight" in d); })));
  ok("…and its details say Weight Not entered", /WeightNot entered/.test(await P.textContent("#side")), await P.textContent("#side"));
  // Damaged on arrival (7A) in Edit details: ticked with nothing said is refused; saved, it shows in the details and the
  // history; unticked, it is cleared to null (never deleted: keepsDamage) and the history says so.
  await editDetails(P);
  await P.check('#detForm [name="dmg"]');
  ok("damaged on arrival: ticking it in Edit details shows the What's damaged box", await P.isVisible('#detForm [name="damage"]'));
  await P.click('#detForm button[type="submit"]');
  ok("…and saving with nothing said is refused", /Say what's damaged/.test(await P.textContent("#detMsg")) && !(await get("items/ba4light")).damage);
  await P.fill('#detForm [name="damage"]', "  Wrap   torn "); await P.click('#detForm button[type="submit"]');
  ok("…saved tidied, with its own history line, and flagged for Needs attention", !!(await until(async () => { const d = await get("items/ba4light"); return d?.damage === "Wrap torn" && d.flag && d.hist.at(-1).how === "damage" && d; })));
  const side = await P.textContent("#side");
  ok("…and the item's details say Damaged on arrival and Marked damaged in its history", /Damaged on arrival Wrap torn/.test(side) && /Marked damaged: Wrap torn/.test(side), side);
  await editDetails(P); await P.uncheck('#detForm [name="dmg"]'); await P.click('#detForm button[type="submit"]');
  ok("…unticked, it is cleared with its flag, and the history says so", !!(await until(async () => { const d = await get("items/ba4light"); return d && "damage" in d && d.damage === null && !d.flag; })) && /Damage mark cleared/.test(await P.textContent("#side")) && !(await P.isVisible("#side .dmgbox")));
  await P.click('#side [data-act="close"]').catch(() => {});
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  await clearSearch(P);
  // Find a spot leaves out the levels a load is too heavy for: fewer sections for a 350 lb load than for one with no weight.
  await P.click("#spotOv");
  await P.waitForSelector("#spotForm");
  await P.fill('#spotForm [name="h"]', "40");
  const count = async () => +((await P.textContent("#spotList .rcount")).match(/^(\d+)/) || [0, 0])[1];
  await P.dispatchEvent('#spotForm [name="h"]', "input");
  const free = await count();
  await P.locator('#spotForm [name="weight"]').pressSequentially("350");
  const heavy = await count();
  // Too tall for every level: Find a spot says so, rather than "make room".
  await P.fill('#spotForm [name="weight"]', ""); await P.fill('#spotForm [name="h"]', ""); await P.locator('#spotForm [name="h"]').pressSequentially("199");
  const none = await P.textContent("#spotList .rcount");
  ok("Find a spot says when no rack level takes an item at all", /No rack or shelf level takes this: too tall, too heavy or too deep for every level\./.test(none), none);
  ok("Find a spot leaves out levels a load is too heavy for", free > 0 && heavy > 0 && heavy < free && !/Aisle [BC] · Middle/.test(await P.textContent("#spotList")), JSON.stringify([free, heavy]));
  await P.click("#spotClose");
  // A new arrival's weight, typed when linking a blank label on the phone.
  await openScan(A); await typeCode(A, codeFor(BLANK_START + 5)); await A.waitForSelector("#newForm");
  await A.fill('#newForm [name="customer"]', "Test Builders"); await A.fill('#newForm [name="job"]', "Weighed Arrival");
  await A.fill('#newForm [name="l"]', "42"); await A.fill('#newForm [name="w"]', "44"); await A.fill('#newForm [name="h"]', "50");
  await A.locator('#newForm [name="weight"]').pressSequentially("125");
  // …marked damaged on arrival (7A) by Ana, a worker.
  await A.check('#newForm [name="dmg"]'); await A.fill('#newForm [name="damage"]', "Corner crushed");
  await A.click('#newForm button[type="submit"]');
  const arrival = await until(async () => (await list("items")).find(i => i.code === codeFor(BLANK_START + 5)));
  ok("a weight typed when linking a blank label is saved", arrival && arrival.weight === 125, JSON.stringify(arrival));
  ok("damaged on arrival: ticked when linking a blank label, it is saved with what was damaged and a history line, and flagged for Needs attention", arrival?.damage === "Corner crushed" && arrival.flag && arrival.hist?.[0]?.how === "damage" && arrival.hist[0].what === "Corner crushed", JSON.stringify(arrival));
  await A.click('#sstate [data-sc="undo"]').catch(() => {});
  // Receiving (UX 1): the next blank label offers Same as last, and Customer suggests names as it's typed.
  await typeCode(A, codeFor(BLANK_START + 6)); await A.waitForSelector("#newForm");
  const same = await A.textContent('#newForm [data-sc="samelast"]').catch(() => "");
  await A.click('#newForm [data-sc="samelast"]').catch(() => {});
  ok("receiving: the next blank label offers Same as last, and it fills Customer, Job, type, size and weight, never damage", /Same as last: Test Builders · Weighed Arrival/.test(same) && /42×44×50 in/.test(same) && /125 lb/.test(same) && (await A.inputValue('#newForm [name="l"]')) === "42" && (await A.inputValue('#newForm [name="w"]')) === "44" && (await A.inputValue('#newForm [name="h"]')) === "50" && (await A.inputValue('#newForm [name="weight"]')) === "125" && !(await A.isChecked('#newForm [name="dmg"]')) && (await A.inputValue('#newForm [name="customer"]')) === "Test Builders" && (await A.inputValue('#newForm [name="job"]')) === "Weighed Arrival" && tall44(await tapSizes(A, '#newForm [data-sc="samelast"]')), same);
  await A.fill('#newForm [name="customer"]', ""); await A.locator('#newForm [name="customer"]').pressSequentially("Test");
  const sugg = await A.evaluate(() => [...document.querySelectorAll("#dlCust option")].map(o => `${o.value} (${o.label})`).join("; "));
  ok("receiving: Customer suggests the customers already stored, with their item counts", (await A.getAttribute('#newForm [name="customer"]', "list")) === "dlCust" && /Test Builders \(\d+ items?\)/.test(sugg), sugg);
  // The rack scanned before Save, then another phone's change arriving: the form stays as typed, and says what to do.
  await A.fill('#newForm [name="customer"]', "Test Bilders");
  await typeCode(A, label); await A.evaluate(() => document.activeElement.blur());
  await put("items/ba4light", { ...(await get("items/ba4light")), note: "moved a bit", t: Date.now() });
  await until(() => A.evaluate(() => window.__app.peek("ba4light")?.note === "moved a bit"));
  const early = await A.evaluate(() => { const f = document.querySelector("#newForm"); return f && { customer: f.customer.value, job: f.job.value, l: f.l.value, msg: document.querySelector("#newMsg").textContent }; });
  await A.screenshot({ path: SHOTS + "save-this-item-first-phone.png" });
  ok("receiving: a rack scanned before Save keeps the new item form as typed and says to save first", early?.customer === "Test Bilders" && early.job === "Weighed Arrival" && early.l === "42" && /Save this item first/.test(early.msg), JSON.stringify(early));
  // A customer nearly like one already stored is asked about, once, and nothing is saved until it's answered.
  const code6 = codeFor(BLANK_START + 6), saved6 = async () => (await list("items")).find(i => i.code === code6);
  await A.click('#newForm button[type="submit"]', { timeout: 3000 }).catch(() => {});
  const asked = await A.textContent("#newForm .didyou", { timeout: 3000 }).catch(() => ""), tooSoon = await saved6();
  await A.screenshot({ path: SHOTS + "did-you-mean-phone.png" });
  await A.click("#newForm .didyou .go", { timeout: 3000 }).catch(() => {});
  const meant = await until(saved6);
  ok("receiving: a customer spelled nearly like one stored asks Did you mean, and Yes saves it under that one", /Did you mean Test Builders\?/.test(asked) && !tooSoon && meant?.customer === "Test Builders", JSON.stringify([asked, meant]));
  await A.click('#sstate [data-sc="undo"]').catch(() => {});
  // Cancel leaves the form, and a mistyped code says so instead of opening one.
  await typeCode(A, code6); await A.waitForSelector("#newForm"); await A.fill('#newForm [name="job"]', "Wrong label");
  await A.click('#newForm [data-sc="newcancel"]', { timeout: 3000 }).catch(() => {});
  const left = await A.isVisible("#newForm");
  await typeCode(A, codeFor(BLANK_START + 90000).slice(2));
  const slip = await A.textContent("#sstate"), opened = await A.isVisible("#newForm");
  await A.screenshot({ path: SHOTS + "no-label-found-phone.png" });
  await A.click('#sstate [data-sc="newlabel"]', { timeout: 3000 }).catch(() => {});
  ok("receiving: Cancel leaves the new item form; a mistyped code says No label found, and opens the form only when told it's new", !left && /No label .... found/.test(slip) && !opened && (await A.isVisible("#newForm")), JSON.stringify([left, slip, opened]));
  await closeScan(A);
  // Sam empties the weight limit again in the rack form: it's deleted from the database, and nothing else of Rack 2 changes.
  await P.click('#fill [data-face="R2w"]');
  await P.waitForSelector("#av:not([hidden])");
  await P.click("#editRack");
  await P.fill('#side .rackform [name="m1"]', "");
  await P.click('#side .rackform button[type="submit"]');
  ok("emptying a weight limit in the rack form deletes it", !!(await until(async () => { const r = (await get("meta/racks"))?.racks?.R2; return r && !("middle" in (r.maxWeight || {})) && r.len === 1300 && r; })), JSON.stringify((await get("meta/racks"))?.racks?.R2));
  await P.click("#back"); await P.waitForSelector("#ov:not([hidden])");
  // Out of the way of later checks.
  for (const id of ["ba4heavy", "ba4tall", "ba4light"]) await put("items/" + id, { ...(await get("items/" + id)), status: "shipped", shippedAt: Date.now() });
  // Wait until both phones have those changes, so they don't redraw the map in the middle of the next checks.
  for (const p of [P, A]) await until(() => p.evaluate(ids => ids.every(id => window.__app.peek(id)?.shippedAt), ["ba4heavy", "ba4tall", "ba4light"]));
}

await sectionClean("racks refuse what doesn't fit; weight (BA:4a)");
