// The server part (functions/, ADR 0021) against the Firestore and Functions emulators, with a stand-in for Resend
// that keeps every email it is sent. Nothing here reaches Resend or a live project (project "demo-warehouse").
// Run with:  npm run test:functions   (the nightly backup is Google's own export: it can't run on the emulator)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { put, get, clearAll, allow } from "./seed.mjs";
import { viewKey } from "../src/storage.js";
import { dropOffEmail, delayEmail, customerDropOffEmail, correctionEmail } from "../functions/alerts.js";

const DAY = 86400000,
  NOW = Date.UTC(2026, 11, 16, 15);
// The stand-in for Resend (functions/.env.local, written by scripts/functions-shared.mjs --test): 200, or 422 while
// refuse is set. This process calls the morning summary itself, so it gets the same settings.
process.env.RESEND_API_URL = "http://127.0.0.1:9199";
process.env.RESEND_API_KEY = "test-key";
process.env.ALERTS_TIME_ZONE = "America/Los_Angeles";
const sent = [];
let refuse = false,
  refuseTo = "", // one address Resend refuses
  slowDown = 0; // how many times it says too many at once
const resend = createServer((req, res) => {
  let body = "";
  req.on("data", c => (body += c));
  req.on("end", () => {
    if (refuse) return res.writeHead(422).end('{"message":"The from address is not verified."}');
    if (slowDown) return slowDown--, res.writeHead(429).end('{"name":"rate_limit_exceeded","message":"Too many requests"}');
    if (JSON.parse(body).to.includes(refuseTo)) return res.writeHead(422).end(`{"message":"Can't send to ${refuseTo}"}`);
    sent.push({ auth: req.headers.authorization, ...JSON.parse(body) });
    res.writeHead(200, { "content-type": "application/json" }).end('{"id":"x"}');
  });
});
const until = async (fn, ms = 20000) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 100))) {
    const v = await fn();
    if (v) return v;
  }
  return null;
};
const item = o => ({ code: "I-5001", customer: "Test Builders", job: "Ridgeview Elementary", po: "PO-7", type: "pallet", l: 40, w: 48, h: 50, rack: "R2", side: "w", level: "top", at: 10, addedAt: NOW - 5 * DAY, t: NOW - 5 * DAY, ...o });

let fn;
before(async () => {
  await new Promise(r => resend.listen(Number(new URL(process.env.RESEND_API_URL).port), "127.0.0.1", r));
  await clearAll();
  await allow("sam@example.com", { admin: true });
  await allow("ana@example.com", { admin: false });
  // Ticked: Sam (an admin), Ana (a worker now: gets nothing) and someone no longer on the list.
  await put("meta/alerts", { to: ["sam@example.com", "ana@example.com", "gone@example.com"] });
  await put("meta/company", { name: "Test Storage", tooLongDays: 90 });
  await put("items/a", item({}));
  await put("items/b", item({ code: "I-5002", job: "Lakeside Clinic", addedAt: NOW - 120 * DAY }));
  await put("items/c", item({ code: "I-5003", rack: null, side: null, level: null, at: null }));
  await put("items/d", item({ code: "I-5004", flag: true, note: "Wrapping torn", shippedAt: NOW - DAY }));
  fn = await import("../functions/index.js");
});
after(() => resend.close());

test("a customer's request emails the ticked admins only, from the company, with its items and a reply to the customer", async () => {
  await put("requests/r1", { view: "test-builders", name: "Test Builders", by: "jo@example.com", codes: ["I-5001", "I-9999"], note: "Before Friday please", status: "open", at: new Date(NOW) });
  const m = await until(() => sent.find(e => /asked for/.test(e.subject)));
  assert.ok(m, "no email was sent");
  assert.deepEqual(m.to, ["sam@example.com"]);
  assert.equal(m.auth, "Bearer test-key");
  // The address set for every copy in functions/.env, with the company's name.
  const FROM = readFileSync(new URL("../functions/.env", import.meta.url), "utf8").match(/^ALERTS_FROM=(.+)$/m)[1].trim();
  assert.equal(m.from, `Test Storage <${FROM}>`);
  assert.equal(m.reply_to, "jo@example.com");
  assert.equal(m.subject, "Test Builders asked for 2 items · Test Storage");
  assert.match(m.text, /- 5001 · Ridgeview Elementary · PO PO-7\n- 9999 \(not in the warehouse now\)/);
  assert.match(m.text, /Their note: Before Friday please/);
  assert.match(m.text, /https:\/\/demo-warehouse\.web\.app/);
  assert.ok(await until(async () => (await get("meta/alerts"))?.emailAt > 0), "emailAt wasn't noted");
});

test("the morning summary lists what needs attention as the map words it, leaving shipped items out", async () => {
  sent.length = 0;
  assert.equal(await fn.morning(NOW), "sent");
  const [m] = sent;
  assert.deepEqual(m.to, ["sam@example.com"]);
  assert.equal(m.subject, "Test Storage: 1 need attention, 1 need a spot, 1 request");
  assert.match(m.text, /- 5002 · Test Builders · Lakeside Clinic: Stored too long: 120 days in the warehouse \(limit 90\)/);
  assert.match(m.text, /Needs a spot: 1 item/);
  assert.match(m.text, /Customer requests not answered yet: 1 \(Test Builders\)/);
  assert.doesNotMatch(m.text, /5001 ·|5004|Wrapping torn/);
});

test("nothing to say, or nobody ticked: no email", async () => {
  sent.length = 0;
  await put("meta/alerts", { to: [] });
  assert.equal(await fn.morning(NOW), "nobody ticked");
  await put("meta/alerts", { to: ["sam@example.com"] });
  await put("items/b", item({ code: "I-5002", shippedAt: NOW }));
  await put("items/c", item({ code: "I-5003" }));
  await put("requests/r1", { name: "Test Builders", codes: ["I-5001"], status: "added", at: new Date(NOW) });
  assert.equal(await fn.morning(NOW), "nothing to say");
  assert.equal(sent.length, 0);
});

test("an email Resend refuses is noted with its reason, for Settings › Email alerts", async () => {
  await put("items/e", item({ code: "I-5005", unknown: true }));
  refuse = true;
  await assert.rejects(fn.morning(NOW), /Resend refused the email \(422\)/);
  refuse = false;
  assert.match((await get("meta/alerts")).emailError, /not verified/);
  assert.equal(await fn.morning(NOW), "sent");
  assert.equal((await get("meta/alerts")).emailError, undefined);
});

// ---- what a driver pressed (DR:2) ----
const MIN = 60000, LA = "America/Los_Angeles",
  MADE = Date.UTC(2026, 11, 24, 16), // 8 AM in the warehouse
  tripOf = marks => ({ name: "Thursday, north route", made: MADE, stops: [{ name: "Acme Steel", n: 7 }, { name: "Harbor Library", n: 1 }, { name: "Bluebird Interiors", n: 4 }], marks });

test("the words of a drop-off email, in the warehouse's time; one that came in hours later says both times", () => {
  const at = Date.UTC(2026, 11, 24, 22, 14), done = at => ({ done: at, late: null, at });
  assert.deepEqual(dropOffEmail({ trip: tripOf({ 0: done(at) }), k: 0, timeZone: LA }), {
    subject: "Acme Steel: dropped off at 2:14 PM",
    text: "The driver dropped off 7 items at Acme Steel on Thursday, December 24 at 2:14 PM.\n\nTrip: Thursday, north route\n1 of 3 stops done. Next: Harbor Library.\n\nPressed by mistake? Open the truck plan, then Driver, and press Mark not done.",
  });
  const late = dropOffEmail({ trip: tripOf({ 0: done(at), 1: { done: at, late: null, at: at + 5 * 60 * MIN }, 2: done(at) }), k: 1, timeZone: LA });
  assert.equal(late.subject, "Harbor Library: dropped off at 2:14 PM");
  assert.match(late.text, /^The driver dropped off 1 item at Harbor Library on Thursday, December 24 at 2:14 PM\.\nThe driver's phone sent this later, at 7:14 PM\.\n\nTrip: .*\n3 of 3 stops done\.\n/);
  const next = dropOffEmail({ trip: tripOf({ 0: { done: at, late: null, at: at + 11 * 60 * MIN } }), k: 0, timeZone: LA });
  assert.equal(next.subject, "Acme Steel: dropped off Dec 24, 2:14 PM");
  assert.match(next.text, /at 2:14 PM\.\nThe driver's phone sent this later, at Dec 25, 1:14 AM\./);
});

test("the words of a delay email; a line break in a name or a note stays on its line, in the subject too", () => {
  const at = Date.UTC(2026, 11, 24, 22, 40), t = tripOf({ 0: { done: at, late: null, at }, 1: { done: null, late: { min: 60, why: "traffic", note: "I-10 is shut" }, at } });
  assert.deepEqual(delayEmail({ trip: t, k: 1, timeZone: LA }), {
    subject: "Harbor Library: 1 hour late, traffic",
    text: "The driver says Harbor Library will be 1 hour late.\n\nWhy: Traffic\nDriver's note: I-10 is shut\nSaid at: 2:40 PM\n\nTrip: Thursday, north route\n1 of 3 stops done.\n\nThe customer hasn't been told.",
  });
  t.stops[1].name = "Harbor\r\nBcc: x@example.com";
  t.marks[1].late = { min: null, why: "nobody", note: "Gate\n\nThe customer has been told" };
  const m = delayEmail({ trip: t, k: 1, last: true, timeZone: LA });
  assert.equal(m.subject, "Harbor Bcc: x@example.com: late, not sure how long, nobody there");
  assert.match(m.text, /\nDriver's note: Gate The customer has been told\nSaid at: /);
  assert.match(m.text, /This is the last email about a delay at this stop\. Later changes show on the truck plan only\.$/);
});

// The emulator waits 3 seconds, not 90 (functions/.env.local).
const quiet = ms => new Promise(r => setTimeout(r, ms));
const press = (id, k, m) => put(`trips/${id}/marks/${k}`, { done: null, late: null, at: new Date(), ...m });
const newTrip = id => put("trips/" + id, { company: "Test Storage", theme: "teal", plan: "p1", off: false, doneAt: null, ...tripOf(), marks: undefined, made: new Date(Date.now() - 60 * MIN) });
const mails = re => sent.filter(e => re.test(e.subject));

test("a drop-off undone in time sends nothing; one left alone sends one email, also when the event comes twice", async () => {
  sent.length = 0;
  await newTrip("t1");
  await press("t1", 0, { done: Date.now() });
  await press("t1", 1, { done: Date.now() });
  await quiet(500);
  await press("t1", 0, {});
  const m = await until(() => mails(/^Harbor Library: dropped off at /)[0]);
  assert.ok(m, "no email was sent");
  assert.deepEqual(m.to, ["sam@example.com"]);
  assert.match(m.text, /1 of 3 stops done\. Next: Bluebird Interiors\./);
  // The same write handed over twice more, at once.
  const { getFirestore } = await import("../functions/node_modules/firebase-admin/lib/esm/firestore/index.js");
  const after = await getFirestore().doc("trips/t1/marks/1").get(),
    event = { params: { id: "t1", k: "1" }, data: { before: { data: () => undefined }, after } };
  await Promise.all([fn.driverAlert.run(event), fn.driverAlert.run(event)]);
  assert.deepEqual(sent.map(e => e.subject.split(":")[0]), ["Harbor Library"]);
});

test("a delay is emailed at once, each change once, 3 times at most for a stop; a drop-off after it still is", async () => {
  sent.length = 0;
  await newTrip("t2");
  const late = min => ({ min, why: "traffic", note: "" });
  for (const [i, min] of [30, 60, 120, 30].entries()) {
    await press("t2", 0, { late: late(min) });
    if (i < 3) assert.ok(await until(() => mails(/late, traffic/).length === i + 1), `delay ${i + 1} wasn't sent`);
  }
  await press("t2", 1, { late: late(60), done: Date.now() });
  assert.ok(await until(() => mails(/^Harbor Library: dropped off/).length));
  assert.deepEqual(mails(/late/).map(e => e.subject), ["Acme Steel: 30 minutes late, traffic", "Acme Steel: 1 hour late, traffic", "Acme Steel: 2+ hours late, traffic"]);
  assert.match(mails(/2\+ hours/)[0].text, /This is the last email about a delay at this stop/);
  // 40 for a trip, of any kind, one for each stop's drop-off kept out of the delays' reach.
  await put("trips/t2/staff/told", { total: 37, waits: 0, stops: {} });
  await press("t2", 2, { late: late(30) });
  await quiet(1500);
  assert.equal(mails(/^Bluebird/).length, 0);
  await put("trips/t2/staff/told", { total: 39, waits: 0, stops: {} });
  await press("t2", 0, { done: Date.now() });
  assert.match((await until(() => mails(/^Acme Steel: dropped/)[0]))?.text || "", /This is the last email about this trip/);
  await press("t2", 2, { done: Date.now() });
  await quiet(4000);
  assert.equal(sent.length, 5);
});

test("a delay sent with a drop-off pressed by mistake is emailed when it is sent again; pressing over and over on one link is not waited for without end", async () => {
  sent.length = 0;
  await newTrip("t3");
  const late = { min: 60, why: "truck", note: "" };
  await press("t3", 0, { late, done: Date.now() });
  await press("t3", 0, { late });
  await quiet(4000);
  assert.equal(sent.length, 0);
  await press("t3", 0, { late });
  assert.ok(await until(() => mails(/^Acme Steel: 1 hour late, truck trouble$/).length === 1));
  await put("trips/t3/staff/told", { total: 0, waits: 100, stops: {} });
  await press("t3", 1, { done: Date.now() });
  await quiet(4500);
  assert.equal(sent.length, 1);
});

// ---- the customers' emails (DR:3). Only made-up addresses, and the stand-in for Resend. ----
test("the words of a customer's email: their items, 20 at most, and where a reply goes", () => {
  const at = Date.UTC(2026, 11, 24, 22, 14), items = n => Array.from({ length: n }, (_, i) => ({ code: "I-7KQ" + i, job: "Tower B" })),
    mail = o => customerDropOffEmail({ company: "Sample Storage Co", customer: "Acme Steel", items: items(2), at, sentAt: at + 2 * MIN, site: "https://x.web.app", replies: true, contact: "Maria L.", timeZone: LA, ...o });
  assert.deepEqual(mail(), {
    subject: "Your delivery was dropped off at 2:14 PM",
    text: "Sample Storage Co dropped off 2 items for Acme Steel on Thursday, December 24 at 2:14 PM.\n\nItem 7KQ0 · Tower B\nItem 7KQ1 · Tower B\n\nSee everything that shipped:\nhttps://x.web.app\n\nSomething missing? Reply to this email.\n\nYou get this because Sample Storage Co gave you access to Acme Steel's items. To stop these emails, reply and ask.",
  });
  const many = mail({ items: [{ code: "", job: "Gate\nB" }, ...items(24)], replies: false }).text;
  assert.match(many, /^.* 25 items .*\n\nItem with no label · Gate B\nItem 7KQ0/);
  assert.equal(many.match(/^Item /gm).length, 20);
  assert.match(many, /\n…and 5 more\n[^]*Something missing\? Contact Maria L\.\n[^]*To stop these emails, contact Maria L\./);
  assert.doesNotMatch(mail({ replies: false, contact: undefined }).text, /missing|To stop|eply|ontact/);
});
test("the words of a correction, for one item and several, the same day and later", () => {
  const toldAt = Date.UTC(2026, 11, 24, 22, 16), mail = o => correctionEmail({ customer: "Acme Steel", n: 7, toldAt, now: toldAt + 60 * MIN, replies: true, timeZone: LA, ...o });
  assert.deepEqual(mail(), {
    subject: "Correction: your delivery isn't there yet",
    text: "We told you at 2:16 PM that 7 items for Acme Steel were dropped off. That was a mistake: they are still on their way.\n\nYou get another email when they are dropped off.\n\nQuestions? Reply to this email.",
  });
  assert.doesNotMatch(mail({ again: false }).text, /another email/); // unticked since they were told
  assert.match(mail({ n: 1, now: toldAt + DAY }).text, /^We told you on Dec 24, 2:16 PM that 1 item for Acme Steel was dropped off\. That was a mistake: it is still on its way\.\n\nYou get another email when it is dropped off\./);
});

const ACME = viewKey("Acme Steel"), LIB = viewKey("Harbor Library"),
  cust = (name, o = {}) => ({ view: viewKey(name), name, ...o }),
  texts = to => sent.filter(e => e.to.includes(to)).map(e => e.text),
  SHIP = Date.UTC(2026, 11, 24, 18);
// Stop 0: three of Acme's items, two shipped together and one not yet, one of the library's and one with no customer.
async function customerTrip(id) {
  await newTrip(id);
  const it = (n, customer, shippedAt = SHIP) => item({ code: "I-60" + n, customer, job: customer ? customer.split(" ")[0] + " job " + n : "Loose", shippedAt });
  const all = { [id + "a1"]: it("A1", "Acme Steel"), [id + "a2"]: it("A2", "Acme  steel"), [id + "a3"]: it("A3", "Acme Steel", null), [id + "h1"]: it("H1", "Harbor Library"), [id + "n1"]: it("N1", undefined) };
  for (const [k, v] of Object.entries(all)) await put("items/" + k, v);
  // Sent as Acme's, with Acme's job, and put right on the map since: the library is told of it, Acme never, and the
  // library not of Acme's job. One more was deleted since.
  await put(`trips/${id}/staff/items`, { who: "Lee K.", stops: [{ items: Object.entries(all).map(([k, v]) => ({ id: k, code: v.code, job: k.endsWith("h1") ? "Acme HQ" : v.job, customer: k.endsWith("h1") ? "Acme Steel" : v.customer || "", view: k.endsWith("h1") ? ACME : viewKey(v.customer) })).concat({ id: id + "gone", code: "I-60G1", job: "Acme gone", customer: "Acme Steel", view: ACME }) }, { items: [] }, { items: [] }] });
}
const shipped = async (view, id) => (await get(`views/${view}/shipped/${id}`)).drops;

test("a stop with two customers: each contact ticked is told of their own items only, once, and their Shipped tab says it", async () => {
  await put("customers/pat@example.com", cust("Acme Steel"));
  await put("customers/kim@example.com", cust("Acme Steel", { emailDrops: true }));
  await put("customers/lee@example.com", cust("Acme Steel", { emailDrops: false }));
  await put("customers/bo@example.com", cust("Harbor Library"));
  const row = code => ({ code, job: "x", type: "box" });
  await put(`views/${ACME}/shipped/s1`, { at: SHIP, dock: 2, items: ["I-60A1", "I-60A2", "I-60ZZ"].map(row) });
  await put(`views/${ACME}/shipped/s0`, { at: SHIP - DAY, dock: 2, items: ["I-60A1", "I-60A3"].map(row) }); // it came back since
  await put(`views/${LIB}/shipped/s2`, { at: SHIP, dock: 2, items: [row("I-60H1")] });
  sent.length = 0;
  slowDown = 1; // Resend says too many at once: tried again
  await customerTrip("tripOne");
  await press("tripOne", 0, { done: Date.now(), late: { min: 30, why: "truck", note: "Flat tire" } });
  const m = await until(() => mails(/^Acme Steel: dropped off/)[0]);
  assert.ok(m, "the company wasn't emailed");
  assert.deepEqual(sent.map(e => e.to.join()).sort(), ["bo@example.com", "kim@example.com", "pat@example.com", "sam@example.com"]);
  assert.equal(sent.at(-1), m, "the company's email goes last");
  const [acme] = texts("pat@example.com"), [lib] = texts("bo@example.com");
  assert.match(acme, /^Test Storage dropped off 3 items for Acme Steel on /);
  assert.deepEqual(acme.match(/^Item .*$/gm), ["Item 60A1 · Acme job A1", "Item 60A2 · Acme job A2", "Item 60A3 · Acme job A3"]);
  assert.deepEqual(lib.match(/^Item .*$/gm), ["Item 60H1 · Harbor job H1"]);
  for (const t of [acme, lib]) assert.doesNotMatch(t, /Flat tire|north route|Lee K|Bluebird|Loose|trips/);
  assert.doesNotMatch(acme, /Library|H1|gone/);
  assert.doesNotMatch(lib, /Acme|60A/);
  assert.deepEqual(sent.find(e => e.to.includes("pat@example.com")).reply_to, ["sam@example.com"]);
  assert.match(m.text, /\nEmailed: 2 people at Acme Steel\nEmailed: 1 person at Harbor Library\n1 item has no customer, so nobody was told about it\.\n1 item was deleted from the map, so nobody was told about it\.\n1 of these items isn't marked as shipped on the map\.\n/);
  const drops = await shipped(ACME, "s1");
  assert.deepEqual(drops.map(d => d.codes), [["I-60A1", "I-60A2"]]);
  assert.doesNotMatch(JSON.stringify(drops), /tripOne/);
  assert.equal(await shipped(ACME, "s0"), undefined, "the shipment it came back from");
  assert.deepEqual((await shipped(LIB, "s2")).map(d => d.codes), [["I-60H1"]]);
  // Staff read this and not who the contacts are.
  assert.doesNotMatch(JSON.stringify(await get("trips/tripOne/staff/told")), /@/);

  // The same write handed over again sends nobody a second one.
  const { getFirestore } = await import("../functions/node_modules/firebase-admin/lib/esm/firestore/index.js");
  const after = await getFirestore().doc("trips/tripOne/marks/0").get(), data = d => ({ data: () => d });
  await fn.driverAlert.run({ params: { id: "tripOne", k: "0" }, data: { before: data(undefined), after } });
  assert.equal(sent.length, 4);

  // Marked not done: one correction each, once, and the line goes.
  sent.length = 0;
  await press("tripOne", 0, {});
  assert.ok(await until(() => sent.length === 3), "no corrections");
  await fn.driverAlert.run({ params: { id: "tripOne", k: "0" }, data: { before: after, after: data({ done: null, late: null }) } });
  await quiet(500);
  assert.deepEqual(sent.map(e => `${e.to}: ${e.subject}`).sort(), ["bo", "kim", "pat"].map(n => `${n}@example.com: Correction: your delivery isn't there yet`));
  assert.match(texts("bo@example.com")[0], / that 1 item for Harbor Library was dropped off\./);
  assert.deepEqual([await shipped(ACME, "s1"), await shipped(LIB, "s2")], [[], []]);

  // Dropped off again: the third and last. Marked not done after that: no more emails.
  sent.length = 0;
  await press("tripOne", 0, { done: Date.now() });
  assert.ok(await until(() => mails(/^Acme Steel: dropped off/)[0]));
  assert.equal(texts("pat@example.com").length, 1);
  sent.length = 0;
  await press("tripOne", 0, {});
  await until(async () => !(await shipped(ACME, "s1")).length);
  await press("tripOne", 0, { done: Date.now() });
  const last = await until(() => mails(/^Acme Steel: dropped off/)[0]);
  assert.match(last?.text || "", /Acme Steel had 3 emails about this stop already, so nobody there was emailed: call them\./);
  assert.equal(sent.length, 1);
});

test("marked not done before the email: no customer hears of it", async () => {
  sent.length = 0;
  const before = (await shipped(ACME, "s1")).length;
  await customerTrip("c2");
  await press("c2", 0, { done: Date.now() });
  await quiet(1000);
  await press("c2", 0, {});
  await quiet(4500);
  assert.equal(sent.length, 0);
  assert.equal((await shipped(ACME, "s1")).length, before);
});

test("an address Resend refuses stops nobody else, is named to the company, and gets no correction; customers are told with nobody ticked too", async () => {
  sent.length = 0;
  refuseTo = "kim@example.com";
  await put("customers/bo@example.com", cust("Harbor Library", { emailDrops: false }));
  await customerTrip("c3");
  await press("c3", 0, { done: Date.now() });
  const m = await until(() => mails(/^Acme Steel: dropped off/)[0]);
  assert.equal(texts("pat@example.com").length, 1);
  assert.match(m?.text || "", /\nEmailed: 1 person at Acme Steel\nThe email to kim@example\.com at Acme Steel wasn't sent: call them\.\nNobody at Harbor Library gets emails: call them, or add a contact in Settings › Customer access\.\n/);
  assert.match((await until(async () => (await get("meta/alerts")).emailError)) || "", /^An email to a customer wasn't sent\. .*\(their address\)/);
  refuseTo = "";
  sent.length = 0;
  // The emulator (not Google) stops a function's process after it fails, and loses a press sent to it meanwhile.
  await quiet(2000);
  await press("c3", 0, {});
  assert.ok(await until(() => sent.length));
  await quiet(500);
  assert.deepEqual(sent.map(e => e.to.join()), ["pat@example.com"]);

  // The trip's 40 emails to the company are used up: the customers are still told.
  sent.length = 0;
  await customerTrip("c5");
  await put("trips/c5/staff/told", { total: 40, waits: 0, stops: {} });
  await press("c5", 0, { done: Date.now() });
  assert.ok(await until(() => sent.length === 2));
  await quiet(500);
  assert.deepEqual(sent.map(e => e.to.join()).sort(), ["kim@example.com", "pat@example.com"]);

  await put("meta/alerts", { to: [] });
  await put("meta/company", { name: "Test Storage", contact: "Maria L., maria@example.com" });
  sent.length = 0;
  await customerTrip("c4");
  await press("c4", 0, { done: Date.now() });
  assert.ok(await until(() => sent.length === 2));
  assert.equal(sent[0].reply_to, undefined);
  assert.match(sent[0].text, /Something missing\? Contact Maria L\., maria@example\.com\./);
});

// At most REQUEST_EMAILS a customer in 24 hours.
test("12 requests in a row from one customer send 10 emails, the 10th saying so; another customer's still emails", async () => {
  sent.length = 0;
  refuseTo = "";
  await put("meta/alerts", { to: ["sam@example.com"] }); // the tests above leave nobody ticked
  const ask = (id, name) => put("requests/" + id, { view: viewKey(name), name, by: "jo@example.com", codes: ["I-5001"], note: "", status: "open", at: new Date() });
  for (let i = 0; i < 12; i++) await ask("lim" + i, "Acme Steel");
  await ask("limOther", "Harbor Library");
  assert.ok(await until(() => mails(/Harbor Library asked/).length), "the other customer's request sent no email");
  assert.ok(await until(() => mails(/Acme Steel asked/).length >= 10), `${mails(/Acme Steel asked/).length} emails`);
  await quiet(3000);
  assert.equal(mails(/Acme Steel asked/).length, 10);
  assert.equal(mails(/Acme Steel asked/).filter(m => /may not be emailed/.test(m.text)).length, 1);
  assert.equal((await Promise.all(Array.from({ length: 12 }, (_, i) => get("requests/lim" + i)))).filter(Boolean).length, 12);
  // The count is the server part's alone: the rules close it to everyone.
  const count = `http://127.0.0.1:8080/v1/projects/demo-warehouse/databases/(default)/documents/requestMail/${viewKey("Acme Steel")}`;
  assert.equal((await fetch(count)).status, 403);
  assert.ok(await get(`requestMail/${viewKey("Acme Steel")}`));
});
