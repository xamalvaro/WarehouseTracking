// The server part (functions/, ADR 0021) against the Firestore and Functions emulators, with a stand-in for Resend
// that keeps every email it is sent. Nothing here reaches Resend or a live project (project "demo-warehouse").
// Run with:  npm run test:functions   (the nightly backup is Google's own export: it can't run on the emulator)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { put, get, clearAll, allow } from "./seed.mjs";

const DAY = 86400000,
  NOW = Date.UTC(2026, 11, 16, 15);
// The stand-in for Resend (functions/.env.local, written by scripts/functions-shared.mjs --test): 200, or 422 while
// refuse is set. This process calls the morning summary itself, so it gets the same settings.
process.env.RESEND_API_URL = "http://127.0.0.1:9199";
process.env.RESEND_API_KEY = "test-key";
const sent = [];
let refuse = false;
const resend = createServer((req, res) => {
  let body = "";
  req.on("data", c => (body += c));
  req.on("end", () => {
    if (refuse) return res.writeHead(422).end('{"message":"The from address is not verified."}');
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
