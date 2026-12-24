// Part of the browser test (tests/e2e.mjs): quick rack drawing, and the layout on a computer, a phone and sideways.
import { put, get, list } from "../seed.mjs";
import { devices, SHOTS, toMap, ok, until, person, openList, tapSizes, itemInView, tall44 } from "./tools.mjs";
import { sam, sectionClean } from "./start.mjs";

// ================= quick rack drawing =================
{
  const p = sam.page;
  await p.evaluate(() => { const g = document.querySelector('#planwrap .face[data-face="R1e"]'); g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })); });
  await p.waitForTimeout(100);
  const pre = await p.evaluate(() => document.querySelectorAll("#scroller .it").length);
  ok("pressing a rack side draws it before the click", pre > 0);
  await p.evaluate(() => document.querySelector('#planwrap .face[data-face="R1e"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await p.waitForSelector("#av:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent);
  const onFace = (await list("items")).filter(i => i.rack === "R1" && i.side === "e" && i.status === "stored");
  const drawn = await p.evaluate(() => document.querySelectorAll("#scroller .it").length);
  ok("only the part of the rack near the screen is drawn", drawn > 0 && drawn < onFace.length, `${drawn} of ${onFace.length}`);
  const far = onFace.slice().sort((a, b) => a.at - b.at)[0];  // nearest the back wall: far from the front, where the view starts
  ok("an item at the far end isn't drawn yet", !(await p.locator(`#scroller .it[data-id="${far.id}"]`).count()));
  await p.evaluate(async () => { const s = document.querySelector("#scroller"), dir = s.scrollLeft > 10 ? -1 : 1; for (let k = 0; k < 80; k++) { s.scrollLeft += dir * 60; await new Promise(r => requestAnimationFrame(r)); } });
  await p.waitForTimeout(200);
  ok("scrolling to it draws it", (await p.locator(`#scroller .it[data-id="${far.id}"]`).count()) === 1);
  // Every item whose spot is on screen right now must be drawn: compare with the database.
  const gap = await p.evaluate(items => {
    const s = document.querySelector("#scroller"), svg = s.querySelector("svg"), m = svg.getScreenCTM(), r = s.getBoundingClientRect();
    const sx = Number(svg.getAttribute("width")) / svg.viewBox.baseVal.width || 1, padL = 28, S = (svg.viewBox.baseVal.width - 56) / 1440;
    const missing = [];
    for (const it of items) { const d = 1440 - it.at - Math.min(it.l, it.w), x = m.a * (padL + d * S) + m.e, w = m.a * Math.min(it.l, it.w) * S;
      if (x + w > r.left + 4 && x < r.right - 4 && !s.querySelector(`.it[data-id="${it.id}"]`)) missing.push(it.id); }
    return missing;
  }, onFace);
  ok("whatever is on screen is drawn (no gaps while scrolling)", gap.length === 0, gap.join(","));
  // Search for an item far along another rack: the view opens on it, drawn and centred.
  const target = (await list("items")).filter(i => i.rack === "R3" && i.side === "w" && i.status === "stored").sort((a, b) => a.at - b.at)[1];
  await p.click("#back"); await p.waitForSelector("#av[hidden]", { state: "attached" });
  await p.fill("#q", target.job.replace("Job ", "")); await p.waitForTimeout(250);
  await p.click(`#rlist [data-item="${target.id}"]`, { timeout: 5000 }).catch(e => console.log("   (result click: " + e.message.split("\n")[0] + ")"));
  await p.waitForSelector("#av:not([hidden])", { timeout: 8000 }).catch(() => {}); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(400);
  const box = { inView: await itemInView(p, target.id) };
  ok("a found item far along the rack is drawn and in view", box && box.inView, JSON.stringify(box) + " " + await p.textContent("#avTitle") + " / " + target.job + " " + target.rack + target.side + " res:" + (await p.textContent("#res")).slice(0, 200));
  if (await p.isVisible("#av")) { await p.click("#back"); await p.waitForSelector("#ov:not([hidden])"); }
}

await sectionClean("quick rack drawing");
// ================= layout on desktop, phone and sideways =================
for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", devices["iPhone 13"]], ["sideways", devices["iPhone 13 landscape"]]]) {
  const v = await person("sam@example.com", "Sam Rivera", opts);
  const p = v.page;
  const bad = await p.evaluate(() => {
    const out = [], W = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > W + 1) out.push("page scrolls sideways");
    for (const el of document.querySelectorAll("header.top > *, header.top button")) {
      const b = el.getBoundingClientRect(); if (!b.width) continue;
      if (b.left < -1 || b.right > W + 1) out.push("off screen: " + (el.id || el.className || el.tagName));
    }
    // Header buttons must not sit on top of each other.
    const hs = [...document.querySelectorAll("header.top > *")].filter(e => e.getBoundingClientRect().width);
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const a = hs[i].getBoundingClientRect(), b = hs[j].getBoundingClientRect();
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push("overlap: " + (hs[i].id || hs[i].className) + " / " + (hs[j].id || hs[j].className));
    }
    return out;
  });
  ok(`${name}: nothing off screen or overlapping in the header`, bad.length === 0, bad.join("; "));
  // Who is signed in: name and email on a desktop, name when sideways, initials on an upright phone; the menu has the full email.
  const shown = await p.evaluate(() => { const vis = id => !!document.getElementById(id).offsetParent && document.getElementById(id).getBoundingClientRect().width > 0;
    return { acct: vis("acct"), ini: document.getElementById("acctIn").textContent, name: vis("acctName") && document.getElementById("acctName").textContent, mail: vis("acctMail") && document.getElementById("acctMail").textContent, h: document.getElementById("acct").getBoundingClientRect().height }; });
  const want = { desktop: s => s.name === "Sam R." && s.mail === "sam@example.com", sideways: s => s.name === "Sam R." && !s.mail, phone: s => s.ini === "SR" && !s.name && !s.mail };
  const acct = await tapSizes(p, "#acct");
  ok(`${name}: the header shows who is signed in`, shown.acct && tall44(acct) && want[name](shown), JSON.stringify({ shown, acct }));
  const fitsMenu = () => p.evaluate(() => { const m = document.getElementById("acctMenu"), r = m.getBoundingClientRect(), W = document.documentElement.clientWidth; return { open: !m.hidden, mail: document.getElementById("acctFull").textContent, fits: r.left >= 0 && r.right <= W + 1 && r.width > 0, expanded: document.getElementById("acct").getAttribute("aria-expanded") }; });
  await p.click("#acct");
  const menu = await fitsMenu();
  ok(`${name}: the account menu shows the full email and fits`, menu.open && menu.mail === "sam@example.com" && menu.fits && menu.expanded === "true", JSON.stringify(menu));
  if (name === "phone") {
    // A wide company logo (GK's) on a 412 px phone: Aa, Lights and the account button stay on the logo's row (header B;
    // the account button used to wrap to a second row, where its menu went off the left), and the menu fits.
    await p.keyboard.press("Escape");
    const was = p.viewportSize();
    await p.setViewportSize({ width: 412, height: 915 }); // Pixel 7, as GK's phones: at 360 px the worded buttons happen to fit
    // The logo saved as an admin would (the app shows it from the database), then put back as it was.
    const co = await get("meta/company");
    const logo = await p.evaluate(() => { const c = document.createElement("canvas"); c.width = 480; c.height = 160; const x = c.getContext("2d"); x.fillStyle = "#c00"; x.fillRect(0, 0, 480, 160); return c.toDataURL("image/png"); });
    await put("meta/company", { ...(co || {}), logo });
    await p.waitForFunction(() => document.getElementById("brandLogo").naturalWidth > 0 && !document.getElementById("brandLogo").hidden, null, { timeout: 8000 }).catch(() => {});
    await openList(p); // the search list open too: the account menu closes it (it stayed open over Settings)
    await p.click("#acct");
    const row = await p.evaluate(() => ["brandLogo", "lightBtn", "acct"].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top + document.getElementById(id).getBoundingClientRect().height / 2)));
    const wrapped = { ...(await fitsMenu()), list: await p.isVisible("#res"), row, oneRow: Math.max(...row) - Math.min(...row) <= 4 };
    ok("phone: with a wide logo, the light button and the account button share the logo's row, the account menu fits, and opening it closes the search list", wrapped.open && wrapped.fits && !wrapped.list && wrapped.oneRow, JSON.stringify(wrapped));
    await put("meta/company", co || {});
    await p.setViewportSize(was);
  }
  if (name === "phone") await p.screenshot({ path: SHOTS + "account-menu-phone.png" });
  await p.keyboard.press("Escape");
  ok(`${name}: Escape closes the account menu`, await p.isHidden("#acctMenu"));
  // With the offline pill showing too.
  v.page.__offline = true; await v.ctx.setOffline(true);
  await until(async () => await p.isVisible("#net"), 8000);
  const bad2 = await p.evaluate(() => { const W = document.documentElement.clientWidth, n = document.querySelector("#net").getBoundingClientRect(); return document.documentElement.scrollWidth > W + 1 || n.right > W + 1 || n.left < 0; });
  ok(`${name}: the offline pill fits`, await p.isVisible("#net") && !bad2);
  await p.screenshot({ path: SHOTS + `overview-${name}.png` });
  await p.evaluate(() => scrollTo(0, 600));
  await p.click("#acct"); // sideways the header scrolls with the page, so this brings the page to the top first
  const y0 = await p.evaluate(() => scrollY);
  await p.click("#acctSettings");
  await p.waitForSelector("#settings:not([hidden])", { timeout: 5000 }).catch(() => {});
  await p.waitForSelector("#settings:not(.pg-in)", { timeout: 2000 }).catch(() => {}); // once it has slid in (src/transitions.js)
  const placed = await p.evaluate(() => { const s = document.getElementById("settings").getBoundingClientRect(), h = document.querySelector("header.top").getBoundingClientRect(), b = document.getElementById("setBack").getBoundingClientRect(); return { gap: Math.round(s.top - h.bottom), headerTop: Math.round(h.top), back: Math.round(b.top), bottom: Math.round(innerHeight - s.bottom) }; }).catch(e => ({ err: e.message }));
  ok(`${name}: opened with the map scrolled down, Settings sits right under the header, which shows, with ‹ Map on screen`, placed.gap === 0 && placed.headerTop === 0 && placed.back >= 0 && placed.bottom === 0, JSON.stringify(placed));
  const offS = await p.evaluate(() => { const W = document.documentElement.clientWidth, out = []; for (const el of document.querySelectorAll("#settings button, #settings p, #settings input, #settings h3")) { const b = el.getBoundingClientRect(); if (b.width && (b.left < -1 || b.right > W + 1)) out.push(el.id || el.textContent.trim().slice(0, 20)); } return out; }).catch(e => [e.message]);
  ok(`${name}: nothing on Settings goes off screen (offline too)`, offS.length === 0, offS.join("; "));
  await p.screenshot({ path: SHOTS + `settings-${name}.png` });
  await toMap(p);
  ok(`${name}: ‹ Map puts the map back where it was scrolled`, Math.abs((await p.evaluate(() => scrollY)) - y0) <= 2, `${y0} → ${await p.evaluate(() => scrollY)}`);
  await v.ctx.setOffline(false); v.page.__offline = false;
  if (name === "phone") {
    // QA item 17: this browser has no camera; the scanner says so and offers no Light (torch) button beside it.
    await p.click("#scanFab"); await p.waitForSelector("#scan:not([hidden])");
    await until(async () => /No camera found/.test(await p.textContent("#camNote")), 5000);
    const cam = { open: await p.isVisible("#scan"), note: await p.textContent("#camNote"), light: await p.isVisible("#torch") };
    ok("phone: with no camera, the scanner says so and shows no Light button", cam.open && /No camera found/.test(cam.note) && !cam.light, JSON.stringify(cam));
    await p.click("#scanClose");
  }
  await p.evaluate(() => document.querySelector('#planwrap .face[data-face="R2w"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await p.waitForSelector("#av:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(300);
  await p.screenshot({ path: SHOTS + `aisle-${name}.png` });
  // QA item 5: on a phone the item's details sit under the aisle drawing. An item tapped in the aisle, or opened from
  // search, brings them up under the header: its name, where it is and (phone) its Move button on screen, clear of the Scan
  // bar; the buttons sit above History so Move doesn't end up below it. A desktop doesn't scroll.
  const sideShown = () => p.evaluate(() => {
    const h = document.querySelector("#side h3"), mv = document.querySelector('#side [data-act="move"]'), dd = document.querySelector("#side .dl dd"), fab = document.querySelector(".fabbar");
    if (!h || !mv || !dd) return { title: null };
    const top = Math.max(0, document.querySelector("header.top").getBoundingClientRect().bottom), bot = fab.getClientRects().length ? fab.getBoundingClientRect().top : innerHeight;
    const on = e => { const r = e.getBoundingClientRect(); return r.top >= top - 1 && r.bottom <= bot + 1; };
    return { title: h.textContent, y: Math.round(scrollY), onScreen: on(h) && on(dd), move: on(mv) };
  });
  // An item on screen, not under a word or the Scan bar: tapped where a finger would be.
  const tapAt = await p.evaluate(() => { const sc = document.getElementById("scroller").getBoundingClientRect(); for (const g of document.querySelectorAll("#scroller .it")) { let r = g.getBoundingClientRect(); if (r.left < sc.left + 4 || r.right > sc.right - 4) continue; if (r.top < 0 || r.bottom > innerHeight - 80) { scrollBy(0, r.top + r.height / 2 - innerHeight * 0.4); r = g.getBoundingClientRect(); } const x = r.left + r.width / 2, y = r.top + r.height / 2; if (document.elementFromPoint(x, y)?.closest(".it") === g) return { id: g.dataset.id, x, y }; } return null; });
  const y0a = Math.round(await p.evaluate(() => scrollY));
  if (tapAt) { if (opts.hasTouch) await p.touchscreen.tap(tapAt.x, tapAt.y); else await p.mouse.click(tapAt.x, tapAt.y); }
  await p.waitForTimeout(900);
  const tapped = { tapAt, y0: y0a, ...(await sideShown()) };
  const found = (await list("items")).find(i => i.rack === "R4" && i.status === "stored" && /^Job \d+$/.test(i.job || ""));
  await p.click("#back"); await p.waitForSelector("#ov:not([hidden])"); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(300);
  await p.evaluate(() => scrollTo(0, 0));
  await openList(p); await p.locator("#q").pressSequentially(found.job.replace("Job ", ""));
  await p.click(`#rlist [data-item="${found.id}"]`, { timeout: 5000 }).catch(() => {});
  await p.waitForSelector("#av:not([hidden])", { timeout: 8000 }).catch(() => {}); await p.waitForFunction(() => !document.querySelector("#skip").offsetParent); await p.waitForTimeout(900);
  const searched = await sideShown();
  const details = [tapped.title && tapped.onScreen && searched.title === found.job && searched.onScreen && (name !== "desktop" || (tapped.y === tapped.y0 && searched.y === 0)) && (name !== "phone" || (tapped.move && searched.move)), JSON.stringify({ tapped, searched, want: found.job })];
  if (name === "phone") ok("phone: an item tapped in the aisle or opened from search shows its details and Move button on screen", ...details);
  else if (name === "sideways") ok("sideways: an item tapped in the aisle or opened from search shows its details on screen", ...details);
  else ok("desktop: an item tapped in the aisle or opened from search shows its details beside it, with no scrolling", ...details);
  if (name === "phone") await p.screenshot({ path: SHOTS + "item-details-phone.png" });
  await p.fill("#q", "");
  if (name === "desktop") {
    await p.screenshot({ path: SHOTS + "account-desktop.png", clip: { x: 0, y: 0, width: 1280, height: 80 } });
    await p.click("#acct"); await p.click('#acctMenu [data-acct="out"]');
    ok("Sign out from the account menu goes back to the sign-in screen", !!(await until(async () => (await p.isVisible("#gateBtn")) && /Sign in/.test(await p.textContent("#gateBtn")), 10000)));
  }
  ok(`${name}: no errors in the console`, v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}

// A 320 px phone, the smallest still in use (visual sweep, 2026-12-14): a dialog's title isn't cut ("Coun"), the
// editor's long button stays on screen, and the update prompt never sits on the Scan button, even with items in hand.
{
  const v = await person("sam@example.com", "Sam Rivera", { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  const p = v.page, step = f => f().catch(e => console.log("    320 step: " + String(e.message).split("\n")[0]));
  const cut = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).filter(e => { const b = e.getBoundingClientRect(); return b.left < -1 || b.right > document.documentElement.clientWidth + 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.textContent.trim().slice(0, 30)), sel).catch(e => [e.message]);
  await step(async () => { await p.click("#countOv"); await p.waitForSelector("#count:not([hidden])"); });
  const count = await cut("#count .scanhead h2, #count .scanhead .btn");
  await step(() => p.click('#count [data-close="count"]'));
  await step(async () => { await p.click("#editPlan"); await p.waitForSelector("#edbar:not([hidden])"); });
  const ed = await cut("#edbar .btn");
  await step(() => p.click('#edbar [data-ed-act="cancel"]'));
  const upd = await p.evaluate(() => {
    const f = document.getElementById("scanFab"), b = Object.assign(document.createElement("button"), { id: "updbar", type: "button", className: "updbar", textContent: "A new version is ready. Tap to update." });
    f.textContent = "Scan · 3 in hand"; document.body.appendChild(b);
    const x = f.getBoundingClientRect(), y = b.getBoundingClientRect(), W = document.documentElement.clientWidth;
    const out = { apart: x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top, onScreen: y.left >= 0 && y.right <= W && x.left >= 0 };
    b.remove(); f.textContent = "Scan"; return out;
  });
  ok("320 px phone: Count's title and buttons, the editor's buttons, and the update prompt beside Scan · 3 in hand all fit, nothing cut or covered", count.length === 0 && ed.length === 0 && upd.apart && upd.onScreen, JSON.stringify({ count, ed, upd }));
  ok("320 px phone: no errors in the console", v.errors.length === 0, v.errors.slice(0, 3).join(" | "));
  await v.ctx.close();
}
await sectionClean("layout on desktop, phone and sideways");
