// What the server part's emails say (ADR 0021), and sending one through Resend. No Firebase here, so it is unit-tested
// (tests/unit.test.js). Plain text only: nothing a customer typed can become a link or markup in an admin's inbox.
// Stored too long and Still here? come from the map's own src/model.js (copied to shared/ by
// scripts/functions-shared.mjs), so the email and the Needs attention card count them the same way (standard 35).
import { goodTooLong, TOO_LONG_DAYS, onFloor, storedTooLong, storedTooLongWords, stillHereDue, stillHereWords } from "./shared/model.js";
import { labelWords, NO_CUSTOMER } from "./shared/storage.js";

export const LIST_MAX = 50; // lines of Needs attention in one email; the rest is "…and 12 more"
export const TO_MAX = 20; // people ticked in Settings › Email alerts (firestore.rules, meta/alerts)

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const itemWords = it =>
  [labelWords(it.code) || "No label", it.customer || NO_CUSTOMER, it.job].filter(Boolean).join(" · ");

// The lines of the morning summary for one item, as the Needs attention card words them. Only what the server can
// tell from the item alone: flagged, unknown, Stored too long and Still here?. Anything about racks and shelves (too
// tall, too deep, past the end) is worked out by the map from the floor plan, so the email points there for it.
export function attentionLines(it, tooLongDays, now) {
  if (it.shippedAt) return [];
  const p = [];
  if (it.flag) p.push(it.note ? `Flagged: ${it.note}` : "Flagged");
  if (it.unknown) p.push("Unknown item: fill in its details");
  if ((it.rack || onFloor(it)) && storedTooLong(it, tooLongDays, now)) p.push(storedTooLongWords(it, tooLongDays, now));
  if (stillHereDue(it, now)) p.push(stillHereWords(it, now));
  return p;
}

// The morning summary: { subject, text }, or null when there is nothing to say (no email that day).
// items: every item document's fields; requests: open customer requests; company: meta/company's fields.
export function summaryEmail({ items, requests, company, site, now }) {
  const limit = company && goodTooLong(company.tooLongDays) ? company.tooLongDays : TOO_LONG_DAYS;
  const attn = items
    .map(it => ({ it, p: attentionLines(it, limit, now) }))
    .filter(x => x.p.length)
    .sort((a, b) => (a.it.customer || "").localeCompare(b.it.customer || "") || String(a.it.code).localeCompare(String(b.it.code)));
  const spot = items.filter(it => !it.shippedAt && !it.rack && !onFloor(it)).length;
  if (!attn.length && !spot && !requests.length) return null;
  const name = companyName(company),
    lines = [`Good morning. This is what the ${name} map lists today.`, ""];
  if (attn.length) {
    lines.push(`Needs attention (${attn.length})`);
    attn.slice(0, LIST_MAX).forEach(x => lines.push(`- ${itemWords(x.it)}: ${x.p.join(". ")}`));
    if (attn.length > LIST_MAX) lines.push(`…and ${attn.length - LIST_MAX} more on the map.`);
    lines.push("");
  }
  if (spot) lines.push(`Needs a spot: ${plural(spot, "item")} labelled but not on a rack yet.`);
  if (requests.length)
    lines.push(`Customer requests not answered yet: ${requests.length} (${[...new Set(requests.map(r => r.name))].join(", ")}).`);
  lines.push(
    "",
    `Open the map: ${site}`,
    "The Needs attention card there has the full list, with anything that doesn't fit its rack or shelf.",
    "",
    "You get this email because an admin ticked you in Settings › Email alerts.",
  );
  const head = [attn.length && `${attn.length} need attention`, spot && `${spot} need a spot`, requests.length && plural(requests.length, "request")].filter(Boolean);
  return { subject: `${name}: ${head.join(", ")}`, text: lines.join("\n") };
}

// A customer's request (requests/{id}, ADR 0020): { subject, text }. items: the items with the request's labels.
export function requestEmail({ request, items, company, site }) {
  const byCode = new Map(items.map(it => [it.code, it])),
    n = request.codes.length,
    lines = [`${request.name} (${request.by}) asked for ${n === 1 ? "this item" : `these ${n} items`} to be sent:`, ""];
  for (const code of request.codes) {
    const it = byCode.get(code);
    lines.push(`- ${it ? [labelWords(code), it.job, it.po && `PO ${it.po}`].filter(Boolean).join(" · ") : `${labelWords(code)} (not in the warehouse now)`}`);
  }
  if (request.note) lines.push("", `Their note: ${request.note}`);
  lines.push(
    "",
    `Open the pick list to add them or answer: ${site}`,
    `Reply to this email to write to ${request.name}.`,
    "",
    "You get this email because an admin ticked you in Settings › Email alerts.",
  );
  return { subject: `${request.name} asked for ${plural(n, "item")} · ${companyName(company)}`, text: lines.join("\n") };
}

export const companyName = company => (company && typeof company.name === "string" && company.name.trim()) || "warehouse";

// Who gets an email: the emails ticked in meta/alerts.to that are admins on the allowed list now (someone made a
// worker or removed keeps their tick, but gets nothing). people: { email: allowed entry's fields }.
export const recipients = (to, people) =>
  [...new Set(Array.isArray(to) ? to : [])].filter(e => people[e] && people[e].admin === true).slice(0, TO_MAX);

// Sends one email (Resend's API). The sender's name is the company's; its address is ALERTS_FROM. Throws on a refusal,
// with Resend's own words, so it shows in the function's log and in meta/alerts.emailError.
export async function sendEmail({ key, from, name, to, replyTo, subject, text, api = "https://api.resend.com" }) {
  const res = await fetch(`${api}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `${name.replace(/[<>"]/g, "")} <${from}>`, to, subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`Resend refused the email (${res.status}): ${(await res.text()).slice(0, 300)}`);
}

// The nightly backup's bucket location for the database's: a multi-region database (nam5, eur3) goes to the matching
// multi-region, any other to its own region.
export const bucketLocation = db => ({ nam5: "US", nam7: "US", eur3: "EU" })[db] || db;
// The folder of one night's backup: 2026-12-16 (UTC).
export const backupFolder = ms => new Date(ms).toISOString().slice(0, 10);
export const BACKUP_DAYS = 30;
