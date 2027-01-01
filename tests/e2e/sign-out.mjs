// Part of the browser test (tests/e2e.mjs): signing out, switching account and being removed leave nothing of the
// person's on the device (ADR 0034). Each on a context of its own, so the other parts' two phones aren't signed out.
import { allow, disallow, get, put, remove } from "../seed.mjs";
import { devices, SHOTS, ok, until, person, OFFLINE_NOISE, tapSizes, tall44, search, openMore } from "./tools.mjs";
import { seeded, sectionClean } from "./start.mjs";

const MAP_COPY = "firestore/[DEFAULT]/demo-warehouse/main";
const copies = p => p.evaluate(async () => (await indexedDB.databases()).map(d => d.name)).catch(() => []);
const hasCopy = async p => (await copies(p)).includes(MAP_COPY);
const left = p => p.evaluate(() => Object.keys(localStorage).filter(k => /^(wm-local|wm-sync-|wm-views-|wm-ok-|wm-had-|wm-wipe|ns-truck$|ns-truck-stops|ns-truck-loads|ns-recent|ns-lastlink)/.test(k))).catch(() => ["?"]);
const signInShown = p => p.waitForSelector("#gSignIn:visible", { timeout: 20000 }).then(() => true, () => false);
const ready = p => p.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 20000 }).then(() => true, () => false);
const signIn = (p, email, name) => p.evaluate(([e, n]) => window.__testSignIn(e, n), [email, name]).then(() => ready(p));
const signOutTap = async p => { await p.click("#acct"); await p.click('#acctMenu [data-acct="out"], [role="menuitem"][data-acct="out"]'); };
const gateSays = p => p.textContent("#gateMsg").catch(() => "");
const step = f => f().catch(e => console.log("    sign out step: " + String(e.message).split("\n")[0]));
// Two items in stock that aren't on the pick list, and a way to add one from its details, as a person does.
const picked = async () => (await get("meta/picklist"))?.ids || [];
const spare = [];
for (const [path] of seeded) {
  const id = path.split("/").pop(), d = await get(`items/${id}`);
  if (d?.status === "stored" && !(await picked()).includes(id)) spare.push({ id, code: d.code });
  if (spare.length === 3) break;
}
const addToPickList = async (p, item) => {
  await search(p, item.code.slice(2));
  await p.press("#q", "Enter");
  await p.click('#side [data-act="addpick"]', { timeout: 5000 });
};
const realErrors = errors => errors.filter(e => !OFFLINE_NOISE.test(e));

await allow("kit@example.com", { admin: false });
{
  const K = await person("kit@example.com", "Kit Worker", { ...devices["Pixel 7"] }), p = K.page;
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  await p.evaluate(() => { localStorage.setItem("ns-theme", "night"); localStorage.setItem("ns-text", "big"); localStorage.setItem("ns-recent", "[]"); });
  const had = await hasCopy(p), itemsBefore = await p.evaluate(() => window.__app.lists());
  await step(() => signOutTap(p));
  ok("sign out: the sign-in screen shows", await signInShown(p));
  ok("sign out: no saved copy of the map is left in the browser", had && !(await hasCopy(p)), JSON.stringify(await copies(p)));
  ok("sign out: what the person's work left is gone, the device's own look and text size stay", (await left(p)).length === 0 && (await p.evaluate(() => localStorage.getItem("ns-theme") === "night" && localStorage.getItem("ns-text") === "big")), JSON.stringify(await left(p)));
  ok("sign out: signing back in opens the whole map again", await signIn(p, "kit@example.com", "Kit Worker") && JSON.stringify(await p.evaluate(() => window.__app.lists())) === JSON.stringify(itemsBefore));

  // ---- a change made with no signal ----
  p.__offline = true;
  await K.ctx.setOffline(true);
  await step(() => addToPickList(p, spare[0]));
  await step(() => signOutTap(p));
  const warned = await until(async () => /1 change made on this device hasn't been sent/.test(await gateSays(p)));
  ok("sign out with no signal: it says how many changes haven't been sent, and offers to stay or lose them", !!warned && (await p.isVisible("#gStay")) && (await p.isVisible("#gLose")), await gateSays(p));
  ok("…with buttons at least 44 px tall", tall44(await tapSizes(p, "#gLeave .btn")));
  await p.screenshot({ path: SHOTS + "sign-out-waiting-phone.png" });
  await step(() => p.click("#gStay"));
  ok("…Stay signed in goes back to the map, which can be used again", (await p.isHidden("#gate")) && (await p.evaluate(() => !document.querySelector("#acct").closest("[inert]"))));
  await K.ctx.setOffline(false);
  p.__offline = false;
  ok("…and the change is sent on reconnecting", !!(await until(async () => (await picked()).includes(spare[0].id), 20000)));

  // ---- lose them ----
  p.__offline = true;
  await K.ctx.setOffline(true);
  await step(() => addToPickList(p, spare[1]));
  await step(() => signOutTap(p));
  await step(() => p.click("#gLose", { timeout: 10000 }));
  ok("sign out and lose them: signed out, the copy deleted", (await signInShown(p)) && !(await hasCopy(p)));
  await K.ctx.setOffline(false);
  p.__offline = false;
  ok("…and that change never reaches the map", await signIn(p, "kit@example.com", "Kit Worker") && !(await picked()).includes(spare[1].id));

  // ---- a second tab of the map ----
  const two = await K.ctx.newPage();
  await two.goto(p.url().split("#")[0]);
  await ready(two);
  await step(() => signOutTap(p));
  ok("sign out with the map open in another tab: both sign out and the copy is deleted", (await signInShown(p)) && (await signInShown(two)) && !(await hasCopy(p)), JSON.stringify(await copies(p)));
  await two.close();

  // ---- a tab that won't let go of the copy (one the phone put to sleep) ----
  await signIn(p, "kit@example.com", "Kit Worker");
  const holder = await K.ctx.newPage();
  await holder.goto(new URL("/privacy.html", p.url()).href);
  await holder.evaluate(name => new Promise(yes => { const r = indexedDB.open(name); r.onsuccess = () => { window.held = r.result; yes(); }; }), MAP_COPY);
  await step(() => signOutTap(p));
  ok("sign out held up by another tab: it says to close it", !!(await until(async () => /Close the map's other tabs/.test(await gateSays(p)), 15000)), await gateSays(p));
  await holder.close();
  ok("…and finishes once it is closed", (await signInShown(p)) && !(await hasCopy(p)));

  // ---- removed from People ----
  await signIn(p, "kit@example.com", "Kit Worker");
  const hadAgain = await hasCopy(p);
  await p.evaluate(() => {
    localStorage.setItem("wm-ships-demo-warehouse-someone-else", "{}");
    localStorage.setItem("ns-truck-saves", JSON.stringify({ a: { uid: "someone-else", saves: [], t: Date.now() } }));
  });
  await disallow("kit@example.com");
  await p.waitForURL(/\/not-authorized\.html$/, { timeout: 20000 }).catch(() => {});
  ok("removed from People: the not-authorized page, with no saved copy left", hadAgain && /not-authorized/.test(p.url()) && !(await hasCopy(p)) && (await left(p)).length === 0, p.url() + " " + JSON.stringify(await copies(p)) + JSON.stringify(await left(p)));
  ok("…and another person's unanswered shipment and plan save stay", await p.evaluate(() => !!localStorage.getItem("wm-ships-demo-warehouse-someone-else") && /someone-else/.test(localStorage.getItem("ns-truck-saves") || "")));
  ok("sign out: no errors in the console", realErrors(K.errors).length === 0, K.errors.slice(0, 3).join(" | "));
  await K.ctx.close();
}
// ---- a delete still waiting out its Undo ----
await allow("max@example.com", { admin: true });
{
  const M = await person("max@example.com", "Max Admin"), p = M.page;
  p.on("dialog", d => d.accept());
  const gone = spare[2];
  await step(async () => {
    await search(p, gone.code.slice(2));
    await p.press("#q", "Enter");
    await openMore(p);
    await p.click(`#side [data-delitem="${gone.id}"]`, { timeout: 5000 });
  });
  await step(() => signOutTap(p));
  ok("sign out right after Delete item: the delete is sent first", (await signInShown(p)) && !(await get(`items/${gone.id}`)));
  await M.ctx.close();
}
await disallow("max@example.com");

// ---- Switch account: Google's chooser is stood in for (window.__testChooser), as this machine can't reach Google ----
await allow("kit@example.com", { admin: false });
await allow("lee@example.com", { admin: false });
{
  const K = await person("kit@example.com", "Kit Worker"), p = K.page;
  const switchTap = async () => { if (!(await p.isVisible("#acctMenu"))) await p.click("#acct"); await p.click('#acctMenu [data-acct="switch"], [role="menuitem"][data-acct="switch"]'); };
  await p.evaluate(() => { window.__testChooser = async () => { window.__asked = 1; throw { code: "auth/popup-closed-by-user" }; }; });
  await step(switchTap);
  await p.waitForTimeout(1000);
  ok("switch account: closing Google's chooser leaves the person signed in, the map and its copy as they were", (await p.evaluate(() => window.__asked === 1)) && (await p.isHidden("#gate")) && (await hasCopy(p)) && (await p.evaluate(() => window.__app && window.__app.ready)), await gateSays(p));
  await p.evaluate(() => localStorage.setItem("ns-recent", '["kit-was-here"]'));
  await p.evaluate(() => { window.__testChooser = () => window.__testChoose("lee@example.com"); });
  await step(switchTap);
  const inAs = await until(async () => (await p.evaluate(() => window.__app && window.__app.ready && document.body.textContent.includes("lee@example.com"))), 25000);
  ok("switch account: the next person's map opens, with nothing of the last person's left", !!inAs && (await p.evaluate(() => localStorage.getItem("ns-recent"))) !== '["kit-was-here"]' && (await left(p)).every(k => !k.includes("kit")), JSON.stringify(await left(p)));
  ok("switch account: no errors in the console", realErrors(K.errors).length === 0, K.errors.slice(0, 3).join(" | "));
  // The next person's sign-in can't be used after all: nobody is left half signed out.
  await p.evaluate(() => { window.__testChooser = async () => ({ user: { uid: "someone" }, cred: { providerId: "google.com", signInMethod: "google.com" } }); });
  await step(switchTap);
  ok("switch account that fails: signed out, the copy deleted, and it says to sign in again", (await signInShown(p)) && !(await hasCopy(p)) && !!(await until(async () => /Couldn't switch account/.test(await p.textContent("#gSignInMsg")))), await p.textContent("#gSignInMsg").catch(() => ""));
  await K.ctx.close();
}
await disallow("kit@example.com");
await disallow("lee@example.com");
// ---- the customer's page ----
{
  await put("customers/cus@example.com", { view: "test-builders", name: "Test Builders" });
  const C = await person(null, null, { ...devices["Pixel 7"] }, { signIn: false }), p = C.page;
  await p.evaluate(() => window.__testSignIn("cus@example.com", "Cus Contact"));
  await p.waitForFunction(() => window.__customer && window.__customer.ready, null, { timeout: 20000 }).catch(() => {});
  const had = await hasCopy(p);
  await step(() => p.click('#cust [data-acct="out"]'));
  const out = await signInShown(p);
  ok("sign out: the customer's page does the same", out && had && !(await hasCopy(p)) && (await left(p)).length === 0, JSON.stringify({ out, had }) + JSON.stringify(await copies(p)) + JSON.stringify(await left(p)) + (await gateSays(p)) + C.errors.slice(0, 3).join(" | "));
  await p.evaluate(() => window.__testSignIn("cus@example.com", "Cus Contact"));
  await p.waitForFunction(() => window.__customer && window.__customer.ready, null, { timeout: 20000 }).catch(() => {});
  await remove("customers/cus@example.com");
  await p.waitForURL(/\/not-authorized\.html$/, { timeout: 20000 }).catch(() => {});
  ok("a customer contact who is removed: no saved copy left", /not-authorized/.test(p.url()) && !(await hasCopy(p)), p.url() + " " + JSON.stringify(await copies(p)));
  await C.ctx.close();
}
await sectionClean("signing out clears the device");
