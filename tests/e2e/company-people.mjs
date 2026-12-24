// Part of the browser test (tests/e2e.mjs): the company's name and logo, people, email alerts and passwords.
import { allow, disallow, remove, put, get, list } from "../seed.mjs";
import { devices, BASE, SHOTS, toSettings, ok, until, OFFLINE_NOISE, person, tapSizes, tall44 } from "./tools.mjs";
import { sam, ana, sectionClean } from "./start.mjs";

// ================= company name and logo (SU:2b) =================
{
  const P = sam.page, A = ana.page;
  // Standard 14: a step that can't be done (a button missing because the app is broken) fails its checks, never stops the run.
  const step = f => f().catch(e => console.log("    company step: " + String(e.message).split("\n")[0]));
  const top = p => p.evaluate(() => ({ name: document.querySelector(".brand .brandtx span")?.textContent || "", title: document.title, logo: (l => (l && !l.hidden && l.getAttribute("src")) || "")(document.querySelector("#brandLogo")) }));
  const coMsg = () => P.textContent("#coMsg").catch(() => ""), logoMsg = () => P.textContent("#coLogoMsg").catch(() => "");
  await step(() => toSettings(A)); // on Settings, so "doesn't see" means the card is hidden, not Settings
  ok("company: someone who isn't an admin doesn't see Company", (await A.isVisible("#settings")) && (await A.isHidden("#companyCard")) && (await A.isHidden('#setList [data-setsec="company"]')));
  await step(() => toSettings(P));
  ok("company: an admin sees Company on Settings, the name box holding the starting name", await P.isVisible("#coName") && (await P.inputValue("#coName").catch(() => "")) === "GK Logistics");
  ok("company: until an admin saves one, the top of the map and the tab show the copy's starting name", ((t) => t.name === "GK Logistics" && t.title === "Warehouse map · GK Logistics" && !t.logo)(await top(A)), JSON.stringify(await top(A)));
  ok("company: its buttons and the name and contact boxes are at least 44 px tall", tall44(await tapSizes(P, "#companyCard .btn:not([hidden]), #coName, #coContact")), JSON.stringify(await tapSizes(P, "#companyCard .btn:not([hidden]), #coName, #coContact")));
  // A name: saved, shown at the top and in the tab on both phones.
  await step(() => P.fill("#coName", "  Acme   Storage "));
  await step(() => P.click("#coSave"));
  ok("company: Save name saves the name, tidied", !!(await until(async () => (await get("meta/company"))?.name === "Acme Storage")), JSON.stringify(await get("meta/company")));
  ok("…says so, and the top of the map and the tab show it", /Saved/.test(await coMsg()) && ((t) => t.name === "Acme Storage" && t.title === "Warehouse map · Acme Storage")(await top(P)), JSON.stringify(await top(P)));
  ok("…and on the other phone", !!(await until(async () => { const t = await top(A); return t.name === "Acme Storage" && t.title === "Warehouse map · Acme Storage"; })), JSON.stringify(await top(A)));
  await step(() => P.fill("#coName", "   "));
  await step(() => P.click("#coSave"));
  ok("company: an empty name says so and saves nothing", /Type the company's name/.test(await coMsg()) && (await get("meta/company"))?.name === "Acme Storage", await coMsg());
  await step(() => P.locator("#coName").pressSequentially("A"));
  ok("…and the message goes once something is typed", (await coMsg()) === "", await coMsg());
  // Standards 7 and 23: another admin's save follows into the box only while this admin hasn't changed it.
  await step(() => P.fill("#coName", "Acme Storage"));
  await put("meta/company", { name: "Bolt Freight" });
  ok("company: another admin's new name shows in the box while it is unchanged here", !!(await until(async () => (await P.inputValue("#coName")) === "Bolt Freight")), await P.inputValue("#coName").catch(() => ""));
  await step(() => P.fill("#coName", "Typed Here"));
  await put("meta/company", { name: "Cedar Supply" });
  ok("…but what this admin typed stays, while the top of the map follows the new name", !!(await until(async () => (await top(P)).name === "Cedar Supply")) && (await P.inputValue("#coName").catch(() => "")) === "Typed Here");
  // A picture far over 100 KB (random dots don't pack small), made in the browser as a PNG file.
  const big = Buffer.from(await P.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
    const g = c.getContext("2d"), d = g.createImageData(1600, 900);
    for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 256) | 0;
    g.putImageData(d, 0, 0);
    return c.toDataURL("image/png").split(",")[1];
  }), "base64");
  await step(() => P.setInputFiles("#coFile", { name: "logo.png", mimeType: "image/png", buffer: big }));
  const saved = await until(async () => { const d = await get("meta/company"); return d?.logo && d; }, 15000);
  ok(`company: Choose logo shrinks a ${Math.round(big.length / 1024)} KB picture on the phone to at most 100 KB and saves it`, !!saved && big.length > 1024 * 1024 && /^data:image\/(png|webp);base64,/.test(saved.logo) && saved.logo.length <= 137000, saved ? saved.logo.slice(0, 40) + " " + saved.logo.length : "none");
  ok("…keeping the name another admin saved (only the logo is sent)", saved?.name === "Cedar Supply", saved?.name);
  const dims = await P.evaluate(() => { const l = document.querySelector("#brandLogo"); return l ? { w: l.naturalWidth, h: l.naturalHeight, shown: l.getBoundingClientRect().height, vis: l.checkVisibility() } : {}; }).catch(() => ({}));
  ok("…kept at most 480 × 120 and shown at the top at most 40 px tall", /Saved/.test(await logoMsg()) && dims.vis && dims.w <= 480 && dims.h <= 120 && dims.h >= 40 && dims.shown > 20 && dims.shown <= 40.5, JSON.stringify(dims) + " " + await logoMsg());
  ok("…and the other phone shows it, at most 40 px tall, the top bar not wider than the phone", !!(await until(async () => (await top(A)).logo === saved?.logo)) && await A.evaluate(() => { const l = document.querySelector("#brandLogo"), b = l?.getBoundingClientRect() || { height: 0 }, t = document.querySelector(".top"); return b.height > 10 && b.height <= 40.5 && t.scrollWidth <= t.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }).catch(() => false));
  await A.screenshot({ path: SHOTS + "company-phone.png" });
  await P.screenshot({ path: SHOTS + "company-desktop.png" });
  ok("company: Remove logo shows once there is one", await P.isVisible("#coRemove"));
  // Files that aren't a picture, or are over 10 MB, say why and change nothing.
  await step(() => P.setInputFiles("#coFile", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }));
  ok("company: a file that isn't a picture says so and saves nothing", !!(await until(async () => /Choose a picture/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.setInputFiles("#coFile", { name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }));
  ok("company: a picture over 10 MB says so and saves nothing", !!(await until(async () => /over 10 MB/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.setInputFiles("#coFile", { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture at all") }));
  ok("company: a broken picture says it couldn't be read and saves nothing", !!(await until(async () => /couldn't be read/.test(await logoMsg()))) && (await get("meta/company"))?.logo === saved?.logo, await logoMsg());
  await step(() => P.click("#coRemove"));
  ok("company: Remove logo removes it from the database, keeping the name", !!(await until(async () => { const d = await get("meta/company"); return d && !("logo" in d) && d.name === "Cedar Supply"; })));
  ok("…and from the top of both phones", !!(await until(async () => !(await top(A)).logo)) && !(await top(P)).logo && await P.isHidden("#coRemove"));
  // Who to contact on the not-authorized page (Settings › Company): saved tidied, without touching the name.
  await step(() => P.fill("#coContact", "  Maria  L., maria@example.com "));
  await step(() => P.click("#coContactSave"));
  ok("company: Save contact saves who to contact, tidied, keeping the name", !!(await until(async () => { const d = await get("meta/company"); return d?.contact === "Maria L., maria@example.com" && d.name === "Cedar Supply"; })) && /Saved/.test(await P.textContent("#coContactMsg").catch(() => "")), JSON.stringify(await get("meta/company")));
  // Someone not on the allowed list sees the company's name and who to contact on the not-authorized page.
  {
    const out = await person(null, null, {}, { signIn: false });
    await out.page.evaluate(() => window.__testSignIn("eve@example.com", "Eve Stranger")).catch(() => {});
    await out.page.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).catch(() => {});
    const na = await out.page.evaluate(() => ({ co: document.getElementById("co")?.textContent || "", shown: !document.getElementById("co")?.hidden, title: document.title, ask: document.getElementById("ask")?.textContent || "", contact: document.getElementById("contact")?.textContent || "" })).catch(() => ({}));
    ok("company: the not-authorized page shows the company's name, in the tab too", na.shown && na.co === "Cedar Supply" && na.title === "Not authorized · Cedar Supply", JSON.stringify(na));
    ok("…and who to contact, as an admin saved it", na.contact === "Maria L., maria@example.com" && /please contact Maria L\., maria@example\.com and ask them to add this account/.test(na.ask), JSON.stringify(na));
    await out.ctx.close();
  }
  // Offline (standard 20: a phone that never chose a logo or saved a name before): both are kept on the phone and shown
  // at once, then sent when the connection is back. The shrinking code comes from the copy saved when the app was installed.
  {
    await allow("dee@example.com", { admin: true });
    const D = await person("dee@example.com", "Dee Admin", { ...devices["Pixel 7"] });
    await D.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    await D.page.waitForSelector("#companyCard:not([hidden])", { timeout: 8000 }).catch(() => {});
    await toSettings(D.page, "company").catch(e => console.log("    company step: " + String(e.message).split("\n")[0]));
    D.page.__offline = true;
    await D.ctx.setOffline(true);
    await D.page.fill("#coName", "Offline Storage").catch(() => {});
    await D.page.click("#coSave").catch(() => {});
    await D.page.setInputFiles("#coFile", { name: "logo.png", mimeType: "image/png", buffer: big }).catch(() => {});
    const shown = await until(async () => { const t = await top(D.page); return t.name === "Offline Storage" && t.logo && t; }, 15000);
    ok("company offline: a name and a logo saved offline show at the top at once", !!shown && !(await get("meta/company"))?.logo, JSON.stringify(shown).slice(0, 120));
    await D.ctx.setOffline(false);
    D.page.__offline = false;
    ok("…and reach the database once back online", !!(await until(async () => { const d = await get("meta/company"); return d?.name === "Offline Storage" && d.logo === shown?.logo; }, 20000)));
    ok("company offline: no errors in the console", D.errors.filter(e => !OFFLINE_NOISE.test(e)).length === 0, D.errors.slice(0, 3).join(" | "));
    await D.ctx.close();
    await disallow("dee@example.com");
  }
  await put("meta/company", { name: "GK Logistics" });
  await until(async () => (await top(A)).name === "GK Logistics");
  await step(() => P.fill("#coName", "GK Logistics"));
}
await sectionClean("company name and logo (SU:2b)");
// ================= people (SU:5a) =================
// Admins add, change and remove who can open the map on Settings › People. The database rules are tested in
// tests/emulator.test.js; here everything is done through the screen, and each change is seen on the person's phone.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    people step: " + String(e.message).split("\n")[0]));
  const rows = p => p.$$eval("#ppList [data-pp]", rs => rs.map(r => ({ email: r.dataset.pp, role: r.querySelector("small")?.textContent || "", btns: [...r.querySelectorAll("button")].map(b => b.textContent) }))).catch(() => []);
  const row = (p, email) => p.locator(`#ppList [data-pp="${email}"]`);
  const msg = () => P.textContent("#ppMsg").catch(() => "");
  const add = async (email, admin = false) => { await P.fill("#ppEmail", email); await P.setChecked("#ppAdmin", admin); await P.click("#ppAdd"); };
  await step(() => toSettings(A)); // on Settings, so "doesn't see" means the card is hidden, not Settings
  ok("people: someone who isn't an admin doesn't see People", (await A.isVisible("#settings")) && (await A.isHidden("#peopleCard")) && (await A.isHidden('#setList [data-setsec="people"]')));
  await step(() => toSettings(P));
  const first = await until(async () => { const r = await rows(P); return r.length === 2 && r; });
  ok("people: an admin sees the list, themselves first with no buttons, then each worker with Make admin and Remove",
    JSON.stringify(first) === JSON.stringify([{ email: "sam@example.com", role: "Admin · You", btns: [] }, { email: "ana@example.com", role: "Worker", btns: ["Make admin", "Remove"] }]) && /On the list \(2\)/.test(await P.textContent("#ppHead")), JSON.stringify(first));
  { const ts = await tapSizes(P, "#peopleCard .btn, #ppEmail, #peopleCard .chk"); ok("people: its buttons, the email box and the Admin tick are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  for (const [typed, want, why] of [["  ", /Type the person's email/, "an empty email"], ["jo park", /isn't an email/, "something that isn't an email"], ["Sam@Example.com", /That's you/, "your own email"], ["ANA@example.com ", /already on the list/, "someone already on it"]]) {
    await step(() => add(typed));
    ok(`people: ${why} says so and adds nothing`, want.test(await msg()) && (await list("allowed")).length === 2, await msg());
  }
  // Added as an admin, tidied to lower case; the box empties for the next one.
  await step(() => add("  Jo.Park@Acme.com ", true));
  ok("people: Add person saves the email in lower case, with Admin as ticked", !!(await until(async () => (await get("allowed/jo.park@acme.com"))?.admin === true)), JSON.stringify(await list("allowed")));
  ok("…says to tell them, empties the box and the tick, and lists them as an admin", /Added jo\.park@acme\.com as an admin\. Tell them/.test(await msg()) && (await P.inputValue("#ppEmail")) === "" && !(await P.isChecked("#ppAdmin"))
    && !!(await until(async () => (await rows(P)).some(r => r.email === "jo.park@acme.com" && r.role === "Admin" && r.btns.join() === "Make worker,Remove"))), JSON.stringify(await rows(P)));
  {
    // Send invite (8A): a link to the admin's own email app on each row but their own, written to that person.
    const inv = await P.$$eval("#ppList [data-pp]", rs => rs.map(r => ({ email: r.dataset.pp, href: r.querySelector("a[data-inv]")?.href || "" }))).catch(() => []);
    const jo = inv.find(r => r.email === "jo.park@acme.com"), u = jo?.href ? new URL(jo.href) : null, body = u?.searchParams.get("body") || "";
    ok("people: Send invite by each person but you opens an email to them: the map's address, as an admin, how to sign in (8A)",
      !!u && u.protocol === "mailto:" && u.pathname === "jo.park@acme.com" && /GK Logistics/.test(u.searchParams.get("subject")) && body.includes(new URL(P.url()).origin + "/") && /as an admin/.test(body) && /Sign in with Google/.test(body) && /First time\? Create a password/.test(body)
        && inv.find(r => r.email === "sam@example.com")?.href === "" && inv.filter(r => r.href).length === inv.length - 1, JSON.stringify(inv).slice(0, 400));
  }
  // Jo can now open the map on a phone, as an admin, and sees Sam's row with buttons but not their own.
  let J = null;
  try { J = await person("jo.park@acme.com", "Jo Park", { ...devices["iPhone 13"] }); } catch (e) { console.log("    people step: Jo couldn't open the map: " + String(e.message).split("\n")[0]); }
  ok("people: the person added opens the map", !!J);
  // The checks below always print, failing when Jo couldn't open the map (standard 14: a check that never runs proves nothing).
  const JP = J ? J.page : null;
  if (JP) await step(() => toSettings(JP, "people"));
  {
    const jr = JP && await until(async () => { const r = await rows(JP); return r.length === 3 && r; });
    ok("…as an admin, with People showing them first with no buttons", !!jr && jr[0].email === "jo.park@acme.com" && jr[0].btns.length === 0 && jr.find(r => r.email === "sam@example.com")?.btns.join() === "Make worker,Remove", JSON.stringify(jr));
    // Make worker: saved, and Jo's phone loses People within seconds.
    await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="role"]').click());
    ok("people: Make worker takes admin away in the database", !!(await until(async () => (await get("allowed/jo.park@acme.com"))?.admin === false)));
    ok("…says so, keeps the cursor on that row's button (now Make admin), and Jo's phone no longer shows People",
      /is a worker now/.test(await msg()) && (await P.evaluate(() => document.activeElement?.textContent)) === "Make admin" && !!JP && !!(await until(async () => (await JP.isHidden("#peopleCard")) && (await JP.isVisible("#setList")))), await msg());
  }
  // Make admin on Ana: her phone shows People; then back to a worker.
  await step(() => row(P, "ana@example.com").locator('[data-ppact="role"]').click());
  const anaSees = !!(await until(async () => (await get("allowed/ana@example.com"))?.admin === true)) && !!(await until(() => A.isVisible('#setList [data-setsec="people"]')));
  await step(() => toSettings(A, "people"));
  ok("people: Make admin makes Ana an admin, and her phone shows People within seconds", anaSees && (await A.isVisible("#peopleCard")));
  await step(() => row(P, "ana@example.com").locator('[data-ppact="role"]').click());
  ok("…and Make worker hides it again, her phone back on Settings' list", !!(await until(async () => (await get("allowed/ana@example.com"))?.admin === false)) && !!(await until(async () => (await A.isHidden("#peopleCard")) && (await A.isVisible("#setList")))));
  // Remove asks once, in the row; Cancel keeps them, with the cursor back on Remove.
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="remove"]').click());
  ok("people: Remove asks first, in the row, with the cursor on its Remove", /Remove jo\.park@acme\.com\? They can't open the map/.test(await row(P, "jo.park@acme.com").textContent().catch(() => "")) && (await P.evaluate(() => document.activeElement?.dataset.ppact)) === "yes");
  // Standard 23: another admin's change arriving redraws the list but leaves the question and the typed email alone.
  await step(() => P.fill("#ppEmail", "typed@example.com"));
  await allow("kim@example.com", { admin: false });
  ok("people: another admin's change shows within seconds, the question and the typed email staying", !!(await until(async () => (await rows(P)).some(r => r.email === "kim@example.com")))
    && /Remove jo\.park/.test(await row(P, "jo.park@acme.com").textContent().catch(() => "")) && (await P.inputValue("#ppEmail")) === "typed@example.com");
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="no"]').click());
  ok("people: Cancel removes nobody and puts the cursor back on Remove", (await get("allowed/jo.park@acme.com")) !== null && (await P.evaluate(() => document.activeElement?.closest("[data-pp]")?.dataset.pp + " " + document.activeElement?.dataset.ppact)) === "jo.park@acme.com remove");
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="remove"]').click());
  const went = []; // the pages their phone asks for from here
  JP?.on("request", r => { if (r.isNavigationRequest() && r.frame() === JP.mainFrame()) went.push(new URL(r.url()).pathname); });
  await step(() => row(P, "jo.park@acme.com").locator('[data-ppact="yes"]').click());
  ok("people: Remove takes them off the list in the database and on screen", !!(await until(async () => (await get("allowed/jo.park@acme.com")) === null)) && !(await rows(P)).some(r => r.email === "jo.park@acme.com") && /Removed jo\.park@acme\.com/.test(await msg()));
  ok("…and their phone is sent to the not-authorized page within seconds", !!JP && !!(await JP.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  ok("…straight there: signing them out doesn't reload the map on the way", went.length === 1 && went[0] === "/not-authorized.html", JSON.stringify(went));
  if (J) await J.ctx.close();
  await P.screenshot({ path: SHOTS + "people-desktop.png" });
  // Offline (standard 20: a phone that never changed the list before): someone added shows at once, and is saved
  // once the connection is back.
  {
    await allow("dee@example.com", { admin: true });
    const D = await person("dee@example.com", "Dee Admin", { ...devices["Pixel 7"] });
    await step(() => toSettings(D.page, "people"));
    await until(async () => (await rows(D.page)).length === 4);
    { const ts = await tapSizes(D.page, "#peopleCard .btn, #ppEmail, #peopleCard .chk"); ok("people on a phone: buttons, the email box and the tick are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
    ok("people on a phone: the card isn't wider than the screen", await D.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("#ppList .pprow")].every(r => r.scrollWidth <= r.clientWidth + 1)).catch(() => false));
    D.page.__offline = true;
    await D.ctx.setOffline(true);
    await D.page.fill("#ppEmail", "lin@example.com").catch(() => {});
    await D.page.click("#ppAdd").catch(() => {});
    ok("people offline: someone added shows on the list at once", !!(await until(async () => (await rows(D.page)).some(r => r.email === "lin@example.com"), 5000)) && (await get("allowed/lin@example.com")) === null);
    await D.ctx.setOffline(false);
    D.page.__offline = false;
    ok("…and is saved once back online", !!(await until(async () => (await get("allowed/lin@example.com"))?.admin === false, 20000)));
    ok("people offline: no errors in the console", D.errors.filter(e => !OFFLINE_NOISE.test(e)).length === 0, D.errors.slice(0, 3).join(" | "));
    await D.ctx.close();
  }
  for (const e of ["dee@example.com", "kim@example.com", "lin@example.com"]) await disallow(e);
  await step(() => P.fill("#ppEmail", ""));
  await until(async () => (await rows(P)).length === 2);
}
await sectionClean("people (SU:5a)");
// ================= email alerts (ADR 0021) =================
// Settings › Email alerts: an admin ticks which admins get the server part's emails. The emails themselves are tested in
// tests/functions.test.mjs; here the ticks are made through the screen, and another admin's change arrives while open.
{
  const P = sam.page, A = ana.page;
  const step = f => f().catch(e => console.log("    email alerts step: " + String(e.message).split("\n")[0]));
  const rows = () => P.$$eval("#alList [data-al]", rs => rs.map(r => r.dataset.al + (r.querySelector("input").checked ? " on" : " off"))).catch(() => []);
  await remove("meta/alerts");
  await allow("dee@example.com", { admin: true });
  await step(() => toSettings(A));
  ok("email alerts: someone who isn't an admin doesn't see Email alerts", (await A.isVisible("#settings")) && (await A.isHidden("#alertCard")) && (await A.isHidden('#setList [data-setsec="people"]')));
  await step(() => toSettings(P));
  ok("email alerts: an admin sees each admin unticked, themselves first, and that emails aren't turned on yet",
    !!(await until(async () => (await rows()).join() === "sam@example.com off,dee@example.com off")) && /aren't turned on for this map yet/.test(await P.textContent("#alState")), JSON.stringify(await rows()));
  { const ts = await tapSizes(P, "#alList .chk"); ok("email alerts: each tick is at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  await step(() => P.locator('#alList [data-al="sam@example.com"] input').check());
  ok("email alerts: ticking yourself saves your email and says so", !!(await until(async () => (await get("meta/alerts"))?.to?.join() === "sam@example.com")) && /sam@example\.com gets the emails/.test(await P.textContent("#alMsg")));
  // Standard 23: another admin's tick and the server's note arrive; the ticks follow, the cursor stays on Sam's box.
  await put("meta/alerts", { to: ["sam@example.com", "dee@example.com"], emailAt: Date.now() });
  ok("email alerts: another admin's tick and the last email show within seconds, the cursor staying on your tick",
    !!(await until(async () => (await rows()).join() === "sam@example.com on,dee@example.com on")) && /Last email: today/.test(await P.textContent("#alState"))
      && (await P.evaluate(() => document.activeElement?.closest("[data-al]")?.dataset.al)) === "sam@example.com", JSON.stringify(await rows()));
  await step(() => P.locator('#alList [data-al="dee@example.com"] input').uncheck());
  ok("email alerts: unticking another admin keeps your own tick", !!(await until(async () => (await get("meta/alerts"))?.to?.join() === "sam@example.com")));
  await disallow("dee@example.com");
  await remove("meta/alerts");
}
await sectionClean("email alerts (ADR 0021)");
// ================= password sign-in (SU:5b) =================
// Sign in with an email and password: Create a password (with a name), Confirm your email, Sign in, Forgot password?,
// Switch account. Done through the screen; the confirmation and reset links are read from the auth emulator's outbox.
{
  const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}`;
  const outbox = async () => ((await (await fetch(`${AUTH}/emulator/v1/projects/demo-warehouse/oobCodes`)).json()).oobCodes || []);
  const mails = async (email, type) => (await outbox()).filter(o => o.email === email && o.requestType === type);
  const accounts = async () => ((await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-warehouse/accounts:query`, { method: "POST", headers: { Authorization: "Bearer owner", "content-type": "application/json" }, body: "{}" })).json()).userInfo || []);
  // Opening the link in the email: the emulator applies its code (confirm an email, or choose a new password).
  const openLink = (code, extra = {}) => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${extra.newPassword ? "resetPassword" : "update"}?key=fake-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ oobCode: code, ...extra }) }).then(r => r.ok);
  const step = f => f().catch(e => console.log("    password step: " + String(e.message).split("\n")[0]));
  const shown = (p, id) => p.isVisible("#" + id).catch(() => false);
  const words = (p, id) => p.textContent("#" + id).catch(() => "");
  const locked = p => p.evaluate(() => document.body.classList.contains("locked") && !document.getElementById("gate").hidden).catch(() => false);
  const opened = p => p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).then(() => true).catch(() => false);
  // Signing out while the map is still reserving its label numbers gets that request refused (a 403, harmless; it
  // happens with Google too). Before signing out, wait until this phone holds its numbers.
  const settled = p => until(() => p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith("wm-codes-") && JSON.parse(localStorage.getItem(k) || "[]").length > 0)), 10000);
  const signInWith = async (p, email, pw) => { await p.fill("#gSignInForm [name=email]", email); await p.fill("#gSignInForm [name=password]", pw); await p.click('#gSignInForm [type="submit"]'); };
  await allow("jo.park@example.com");
  const PW = "warehouse-jo-1", PW2 = "new-pass-for-jo";

  // The sign-in screen: Google first, then email and password, on a computer and a phone.
  const out = await person(null, null, {}, { signIn: false });
  const O = out.page;
  await step(() => O.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));
  ok("password: the sign-in screen shows Sign in with Google, then Email, Password, Sign in, Forgot password? and First time? Create a password",
    await shown(O, "gateBtn") && await shown(O, "gSignInForm") && /or with email/.test(await words(O, "gSignIn")) && /Forgot password\?/.test(await words(O, "gSignIn")) && /First time\? Create a password/.test(await words(O, "gSignIn")) && await locked(O));
  // Try the demo shows on a demo copy only: tests/demo.mjs measures it there.
  // Terms of service and Privacy policy: linked under it, readable before signing in, each a template for a lawyer.
  {
    const L = await O.context().newPage();
    const read = async href => { await L.goto(BASE); await L.click(`#gateLegal a[href="${href}"]`); await L.waitForURL("**" + href); return L.textContent("main"); };
    const terms = await read("/terms.html").catch(() => ""), priv = await read("/privacy.html").catch(() => "");
    const tmpl = t => /Template\..*reviewed by a lawyer/.test(t) && !/%COPY_NAME%/.test(t);
    ok("terms and privacy: the sign-in screen links to both; each is marked a template for a lawyer, and the privacy policy names Firebase, Resend, the US and 30-day backups",
      /Terms of service/.test(terms) && tmpl(terms) && /Privacy policy/.test(priv) && tmpl(priv) && /Firebase/.test(priv) && /Resend/.test(priv) && /United States/.test(priv) && /kept for 30 days/.test(priv), (terms + priv).slice(0, 200));
    await L.close();
  }
  { const ts = await tapSizes(O, "#gSignIn button:not(#gDemoBtn), #gSignIn input, #gateLegal a"); ok("password: its buttons, links and boxes are at least 44 px tall on a computer", tall44(ts), JSON.stringify(ts)); }
  await O.screenshot({ path: SHOTS + "signin-desktop.png" });

  // Create a password, refused until it's right: nothing is created.
  await step(() => O.click('[data-gate="create"]'));
  ok("password: First time? opens Create a password with the cursor in Your name", await shown(O, "gCreate") && /Create a password/.test(await words(O, "gateTitle")) && await O.evaluate(() => document.activeElement?.name === "name"));
  { const ts = await tapSizes(O, "#gCreate button, #gCreate input"); ok("password: Create a password's buttons and boxes are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  const create = async (name, email, pw) => { await O.fill("#gCreate [name=name]", name); await O.fill("#gCreate [name=email]", email); await O.fill("#gCreate [name=password]", pw); await O.click('#gCreate [type="submit"]'); };
  for (const [args, want, box, why] of [[["  ", "jo.park@example.com", PW], /Type your name/, "name", "no name"], [["Jo Park", "jo park", PW], /isn't an email/, "email", "something that isn't an email"], [["Jo Park", "jo.park@example.com", "short12"], /at least 8 characters/, "password", "a password of 7 characters"]]) {
    await step(() => create(...args));
    ok(`password: ${why} says so, puts the cursor in that box and creates nothing`, want.test(await words(O, "gCreateMsg")) && await O.evaluate(b => document.activeElement?.name === b, box) && !(await accounts()).some(a => a.email === "jo.park@example.com"), await words(O, "gCreateMsg") + " cursor in " + await O.evaluate(() => document.activeElement?.name));
  }
  // Typed with capitals: saved as the lower-case email an admin added.
  await step(() => create("  Jo   Park ", "Jo.Park@Example.com", PW));
  ok("password: Create password makes the sign-in in lower case, with the name typed", !!(await until(async () => (await accounts()).some(a => a.email === "jo.park@example.com" && a.displayName === "Jo Park"))), JSON.stringify((await accounts()).map(a => [a.email, a.displayName])));
  ok("…then shows Confirm your email with the email, and the map stays covered", !!(await until(async () => await shown(O, "gVerify") && /We sent a link to jo\.park@example\.com/.test(await words(O, "gateMsg")))) && await locked(O), await words(O, "gateMsg"));
  ok("…with the cursor on I've confirmed it", await O.evaluate(() => document.activeElement?.id === "gConfirmed"));
  ok("…and the confirmation email was sent", !!(await until(async () => (await mails("jo.park@example.com", "VERIFY_EMAIL")).length === 1)));
  await step(() => O.click("#gConfirmed"));
  ok("password: I've confirmed it before the link is opened says not yet, and the map stays covered", !!(await until(async () => /Not confirmed yet/.test(await words(O, "gVerifyMsg")))) && await locked(O), await words(O, "gVerifyMsg"));
  await step(() => O.click("#gResend"));
  ok("password: Send it again sends another email and says so", !!(await until(async () => /Sent again to jo\.park@example\.com/.test(await words(O, "gVerifyMsg")))) && (await mails("jo.park@example.com", "VERIFY_EMAIL")).length === 2, await words(O, "gVerifyMsg"));
  { const ts = await tapSizes(O, "#gVerify button"); ok("password: Confirm your email's buttons are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  // The link opened (on any phone), then I've confirmed it: the map opens, as Jo P.
  const link = (await mails("jo.park@example.com", "VERIFY_EMAIL")).pop();
  ok("password: the link in the email confirms it", !!link && await openLink(link.oobCode));
  await step(() => O.click("#gConfirmed"));
  ok("…and I've confirmed it opens the map", await opened(O) && !(await locked(O)), await words(O, "gVerifyMsg"));
  ok("…with the name typed: Jo P. on Settings", !!(await until(async () => /Jo P\. \(jo\.park@example\.com\)/.test(await words(O, "who")))), await words(O, "who"));

  // Switch account goes back to the sign-in screen (no Google chooser for a password account).
  await step(async () => { await settled(O); await O.click("#acct"); await O.click('#acctMenu [data-acct="switch"]'); });
  ok("password: Switch account goes back to the sign-in screen", !!(await until(async () => await shown(O, "gSignInForm") && await locked(O), 10000)));
  // A wrong password: refused, says so. Then the right one, typed with capitals.
  await step(() => signInWith(O, "jo.park@example.com", "not-the-password"));
  ok("password: a wrong password says the email and password don't match, and the map stays covered", !!(await until(async () => /don't match/.test(await words(O, "gSignInMsg")))) && await locked(O), await words(O, "gSignInMsg"));
  await step(() => signInWith(O, "JO.PARK@Example.com", PW));
  ok("password: the right password, the email typed with capitals, opens the map", await opened(O) && !(await locked(O)), await words(O, "gSignInMsg"));
  await step(async () => { await settled(O); await O.click("#acct"); await O.click('#acctMenu [data-acct="out"]'); });
  await step(() => O.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));

  // Forgot password?: the same words for anyone; only an account gets a link; the link sets a new password.
  await step(async () => { await O.fill("#gSignInForm [name=email]", "Jo.Park@example.com"); await O.click('[data-gate="forgot"]'); });
  ok("password: Forgot password? keeps the email typed", await shown(O, "gForgot") && (await O.inputValue("#gForgot [name=email]")) === "Jo.Park@example.com");
  { const ts = await tapSizes(O, "#gForgot button, #gForgot input"); ok("password: Forgot password?'s buttons and box are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  await step(() => O.click('#gForgot [type="submit"]'));
  ok("password: Send the link says it's on its way if that email can use the map, and sends a link", !!(await until(async () => /If jo\.park@example\.com can use the map, the link is on its way/.test(await words(O, "gForgotMsg")))) && !!(await until(async () => (await mails("jo.park@example.com", "PASSWORD_RESET")).length === 1)), await words(O, "gForgotMsg"));
  await step(async () => { await O.fill("#gForgot [name=email]", "nobody@example.com"); await O.click('#gForgot [type="submit"]'); });
  ok("…an email with no password gets the same words and no link", !!(await until(async () => /If nobody@example\.com can use the map/.test(await words(O, "gForgotMsg")))) && !(await mails("nobody@example.com", "PASSWORD_RESET")).length, await words(O, "gForgotMsg"));
  const reset = (await mails("jo.park@example.com", "PASSWORD_RESET")).pop();
  ok("password: the link in the reset email sets a new password", !!reset && await openLink(reset.oobCode, { newPassword: PW2 }));
  await step(() => O.click('#gForgot [data-gate="signin"]'));
  ok("password: Back goes to the sign-in screen with the cursor on Forgot password?", await shown(O, "gSignInForm") && await O.evaluate(() => document.activeElement?.dataset.gate === "forgot"));
  await step(() => signInWith(O, "jo.park@example.com", PW));
  ok("…the old password no longer works", !!(await until(async () => /don't match/.test(await words(O, "gSignInMsg")))) && await locked(O), await words(O, "gSignInMsg"));
  await step(() => signInWith(O, "jo.park@example.com", PW2));
  ok("…and the new one opens the map", await opened(O) && !(await locked(O)));
  // Expected: the auth emulator's 400 for the wrong password (twice) and for Forgot password? with no account.
  const AUTH_400 = /status of 400 .* @ http:\/\/127\.0\.0\.1:9099\/identitytoolkit\.googleapis\.com\/v1\/accounts:(signInWithPassword|sendOobCode)\?/;
  ok("password: no errors on the computer", !out.errors.filter(e => !AUTH_400.test(e)).length, out.errors.slice(0, 3).join(" | "));
  await out.ctx.close();

  // On a phone: the screens fit, and a stranger who creates a password lands on the not-authorized page.
  const ph = await person(null, null, { ...devices["iPhone 13"] }, { signIn: false });
  const F = ph.page;
  await step(() => F.waitForSelector("#gSignInForm [name=email]", { timeout: 10000 }));
  { const ts = await tapSizes(F, "#gSignIn button:not(#gDemoBtn), #gSignIn input"); ok("password: on a phone the sign-in screen's buttons, links and boxes are at least 44 px tall", tall44(ts), JSON.stringify(ts)); }
  ok("password: on a phone the sign-in screen fits the width", await F.evaluate(() => { const b = document.querySelector(".gatebox").getBoundingClientRect(); return b.left >= 0 && b.right <= document.documentElement.clientWidth + 1; }));
  await F.screenshot({ path: SHOTS + "signin-phone.png" });
  // Offline: says so, nothing else happens.
  ph.page.__offline = true; await ph.ctx.setOffline(true);
  await step(() => signInWith(F, "jo.park@example.com", PW2));
  ok("password: signing in offline says signing in needs a connection", !!(await until(async () => /offline/i.test(await words(F, "gSignInMsg")))) && await locked(F), await words(F, "gSignInMsg"));
  await ph.ctx.setOffline(false); ph.page.__offline = false;
  await step(() => F.click('[data-gate="create"]'));
  await step(async () => { await F.fill("#gCreate [name=name]", "Eve Stranger"); await F.fill("#gCreate [name=email]", "eve.s@example.com"); await F.fill("#gCreate [name=password]", "strangers-pw"); await F.click('#gCreate [type="submit"]'); });
  await step(() => F.waitForSelector("#gVerify", { state: "visible", timeout: 10000 }));
  await F.screenshot({ path: SHOTS + "confirm-email-phone.png" });
  // Use a different account goes back to the sign-in screen; signing in again shows Confirm your email again.
  await step(() => F.click('#gVerify [data-gate="out"]'));
  ok("password: Use a different account on Confirm your email goes back to the sign-in screen", !!(await until(async () => await shown(F, "gSignInForm"))));
  await step(() => signInWith(F, "eve.s@example.com", "strangers-pw"));
  ok("…and signing in before confirming shows Confirm your email again", !!(await until(async () => await shown(F, "gVerify") && /eve\.s@example\.com/.test(await words(F, "gateMsg")))));
  const ev = (await mails("eve.s@example.com", "VERIFY_EMAIL")).pop();
  // The link opened in the mail app, then back to the map's tab: it checks by itself, no button pressed.
  await step(async () => { if (ev) await openLink(ev.oobCode); await F.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); });
  ok("password: a stranger who confirms the link and comes back to the tab lands on the not-authorized page", !!ev && !!(await F.waitForURL(/\/not-authorized\.html$/, { timeout: 15000 }).then(() => true).catch(() => false)));
  // Expected: offline noise, and the database refusing the stranger (403 or permission-denied) before they're sent away.
  ok("password: no errors on the phone", !ph.errors.filter(e => !OFFLINE_NOISE.test(e) && !/status of 403 .* @ http:\/\/127\.0\.0\.1:8080\/|permission-denied|Missing or insufficient permissions/.test(e)).length, ph.errors.slice(0, 3).join(" | "));
  await ph.ctx.close();
  await disallow("jo.park@example.com");
}
await sectionClean("password sign-in (SU:5b)");
