// What the server part's emails say (ADR 0021), and sending one through Resend. No Firebase here, so it is unit-tested
// (tests/unit/). Plain text only: nothing a customer typed can become a link or markup in an admin's inbox.
// Stored too long and Still here? come from the map's own src/model.js (copied to shared/ by
// scripts/functions-shared.mjs), so the email and the Needs attention card count them the same way (standard 35).
import { flagWords, goodTooLong, TOO_LONG_DAYS, onFloor, storedTooLong, storedTooLongWords, stillHereDue, stillHereWords } from "./shared/model.js";
import { labelWords, NO_CUSTOMER } from "./shared/storage.js";
import { CUSTOMER_EMAILS, LATE_WHY, doneCount, doneTime, lateWords, markOf, nextStop } from "./shared/trips.js";
import { atWords, timeWords } from "./shared/dates.js";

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
  if (it.flag) p.push(it.note || it.damage ? `Flagged: ${flagWords(it)}` : "Flagged");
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

// At most this many request emails for one customer in 24 hours (index.js counts them).
export const REQUEST_EMAILS = 10;

// A customer's request (requests/{id}, ADR 0020): { subject, text }. items: the items with the request's labels.
// last: this is the last one emailed for this customer for now.
export function requestEmail({ request, items, company, site, last }) {
  const byCode = new Map(items.map(it => [it.code, it])),
    n = request.codes.length,
    lines = [`${request.name} (${request.by}) asked for ${n === 1 ? "this item" : `these ${n} items`} to be sent:`, ""];
  for (const code of request.codes) {
    const it = byCode.get(code);
    lines.push(`- ${it ? [labelWords(code), it.job, it.po && `PO ${it.po}`].filter(Boolean).join(" · ") : `${labelWords(code)} (not in the warehouse now)`}`);
  }
  if (request.note) lines.push("", `Their note: ${request.note}`);
  if (last)
    lines.push("", `That's ${REQUEST_EMAILS} request emails for ${request.name} in 24 hours, the most that are sent. Later requests from them are on the pick list, but may not be emailed for up to 24 hours.`);
  lines.push(
    "",
    `Open the pick list to add them or answer: ${site}`,
    `Reply to this email to write to ${request.name}.`,
    "",
    "You get this email because an admin ticked you in Settings › Email alerts.",
  );
  return { subject: `${request.name} asked for ${plural(n, "item")} · ${companyName(company)}`, text: lines.join("\n") };
}

// ---- what a driver pressed (DR:2) ----
// Anyone with a trip's link can press as often as they like, and all copies share one email allowance.
export const DELAY_EMAILS = 3, // about one stop's delays
  TRIP_EMAILS = 40; // about one trip, of any kind
// How many of those may have been sent when a delay still is: the rest are kept for the drop-offs, one for each stop.
export const delayRoom = trip => TRIP_EMAILS - Math.min(trip.stops.length, 30);
const SENT_LATE = 10 * 60000; // a press that came in this much later says when it came in too

// A name or a note on one line: a line break in it can't start a line of its own, or a new header in the subject. Nor
// can a sign that turns the writing around change how the rest of it reads.
const oneLine = s => String(s ?? "").replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();
const small = s => s[0].toLowerCase() + s.slice(1);
const tripLines = (trip, next = "") => [
  "",
  `Trip: ${oneLine(trip.name)}`,
  `${doneCount(trip)} of ${plural(trip.stops.length, "stop")} done.${next}`,
];

// customers: what each customer with items on the stop was told, as driver-alerts.js's tellCustomers has it.
function customerLines({ customers, noCustomer = 0, deleted = 0, notShipped = 0, broken = false }) {
  const lines = broken ? ["Something went wrong telling the customers, so some may not have been emailed: call them."] : [];
  for (const c of customers) {
    const name = oneLine(c.name);
    if (c.sent) lines.push(`Emailed: ${plural(c.sent, "person", "people")} at ${name}`);
    for (const { email, unsure } of c.failed)
      lines.push(`The email to ${email} at ${name} ${unsure ? "may not have been" : "wasn't"} sent: call them.`);
    if (c.full) lines.push(`${name} had ${CUSTOMER_EMAILS} emails about this stop already, so nobody there was emailed: call them.`);
    else if (!c.sent && !c.failed.length)
      lines.push(`Nobody at ${name} gets emails: call them, or add a contact in Settings › Customer access.`);
  }
  if (noCustomer) lines.push(`${plural(noCustomer, "item has", "items have")} no customer, so nobody was told about ${noCustomer === 1 ? "it" : "them"}.`);
  if (deleted) lines.push(`${plural(deleted, "item was", "items were")} deleted from the map, so nobody was told about ${deleted === 1 ? "it" : "them"}.`);
  if (notShipped)
    lines.push(`${notShipped} of these items ${notShipped === 1 ? "isn't" : "aren't"} marked as shipped on the map.`);
  return lines.length ? ["", ...lines] : [];
}

// trip: as src/trips.js has it, times in ms; k: the stop's place in it; timeZone: the warehouse's (this machine's clock
// is somewhere else). last: no more emails of its kind come after this one. Each gives { subject, text }.
export function dropOffEmail({ trip, k, last, timeZone, told = { customers: [] } }) {
  const m = markOf(trip, k),
    at = doneTime(m, trip.made),
    name = oneLine(trip.stops[k].name),
    day = new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone }),
    clock = timeWords(at, at, timeZone),
    next = nextStop(trip, k);
  return {
    // On the day it came in "at 2:14 PM", else with its date: the email is read then.
    subject: `${name}: dropped off ${atWords(at, m.at, timeZone)}`,
    text: [
      `The driver dropped off ${plural(trip.stops[k].n, "item")} at ${name} on ${day} at ${clock}.`,
      ...(m.at - at > SENT_LATE ? [`The driver's phone sent this later, at ${timeWords(m.at, at, timeZone)}.`] : []),
      ...tripLines(trip, next < 0 ? "" : ` Next: ${oneLine(trip.stops[next].name)}.`),
      ...customerLines(told),
      "",
      "Pressed by mistake? Open the truck plan, then Driver, and press Mark not done.",
      ...(last ? ["", "This is the last email about this trip. Anything later shows on the truck plan only."] : []),
    ].join("\n"),
  };
}
export function delayEmail({ trip, k, last, timeZone }) {
  const { late, at } = markOf(trip, k),
    name = oneLine(trip.stops[k].name),
    note = oneLine(late.note),
    how = small(lateWords(late));
  return {
    subject: `${name}: ${how}, ${small(LATE_WHY[late.why])}`,
    text: [
      `The driver says ${name} will be ${how}.`,
      "",
      `Why: ${LATE_WHY[late.why]}`,
      ...(note ? [`Driver's note: ${note}`] : []),
      `Said at: ${timeWords(at, at, timeZone)}`,
      ...tripLines(trip),
      "",
      "The customer hasn't been told.",
      ...(last ? ["", "This is the last email about a delay at this stop. Later changes show on the truck plan only."] : []),
    ].join("\n"),
  };
}

// ---- to the customer (DR:3) ----
// One customer's own items only: never the driver's note, a delay, the plan's name, another stop or who sent the trip.
export const CUSTOMER_LINES = 20; // items named; the rest is "…and 5 more"

// Where a reply goes, in words: the admins ticked in Settings › Email alerts (replies), or else Settings › Company's
// contact, or else nowhere, and then it isn't said.
const askWords = (start, { replies, contact }) =>
  replies ? `${start} Reply to this email.` : contact ? `${start} Contact ${oneLine(contact).replace(/\.$/, "")}.` : "";

// company: its name; customer: theirs; items: [{ code, job }]; at: when it was dropped off, sentAt: when the press came
// in (ms). Each gives { subject, text }.
export function customerDropOffEmail({ company, customer, items, at, sentAt, site, replies, contact, timeZone }) {
  const us = oneLine(company),
    them = oneLine(customer),
    day = new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone }),
    missing = askWords("Something missing?", { replies, contact }),
    stop = replies
      ? " To stop these emails, reply and ask."
      : contact
        ? ` To stop these emails, contact ${oneLine(contact).replace(/\.$/, "")}.`
        : "";
  return {
    subject: `Your delivery was dropped off ${atWords(at, sentAt, timeZone)}`,
    text: [
      `${us} dropped off ${plural(items.length, "item")} for ${them} on ${day} at ${timeWords(at, at, timeZone)}.`,
      "",
      ...items
        .slice(0, CUSTOMER_LINES)
        .map(it => [it.code ? `Item ${oneLine(labelWords(it.code))}` : "Item with no label", oneLine(it.job)].filter(Boolean).join(" · ")),
      ...(items.length > CUSTOMER_LINES ? [`…and ${items.length - CUSTOMER_LINES} more`] : []),
      "",
      "See everything that shipped:",
      site,
      ...(missing ? ["", missing] : []),
      "",
      `You get this because ${us} gave you access to ${them}'s items.${stop}`,
    ].join("\n"),
  };
}
// Staff marked the stop not done after its customer was emailed. toldAt: when they were; n: how many items it said. again: they get the
// next drop-off's email too (their tick is still on).
export function correctionEmail({ customer, n, toldAt, now, again = true, replies, contact, timeZone }) {
  const one = n === 1,
    ask = askWords("Questions?", { replies, contact }),
    at = atWords(toldAt, now, timeZone);
  return {
    subject: "Correction: your delivery isn't there yet",
    text: [
      `We told you ${at.startsWith("at ") ? at : `on ${at}`} that ${plural(n, "item")} for ${oneLine(customer)} ${one ? "was" : "were"} dropped off. That was a mistake: ${one ? "it is" : "they are"} still on ${one ? "its" : "their"} way.`,
      ...(again ? ["", `You get another email when ${one ? "it is" : "they are"} dropped off.`] : []),
      ...(ask ? ["", ask] : []),
    ].join("\n"),
  };
}

export const companyName = company => (company && typeof company.name === "string" && company.name.trim()) || "warehouse";

// Who gets an email: the emails ticked in meta/alerts.to that are admins on the allowed list now (someone made a
// worker or removed keeps their tick, but gets nothing). people: { email: allowed entry's fields }.
export const recipients = (to, people) =>
  [...new Set(Array.isArray(to) ? to : [])].filter(e => people[e] && people[e].admin === true).slice(0, TO_MAX);

// Sends one email (Resend's API). The sender's name is the company's; its address is ALERTS_FROM. Resend takes only a few
// a second for all copies together: told to slow down, it waits and tries again, 5 times at most (a refused email was
// never sent, so nobody gets two). Throws on any other refusal, with Resend's own words, so it shows in the function's
// log and in meta/alerts.emailError.
export async function sendEmail({ key, from, name, to, replyTo, subject, text, api = "https://api.resend.com" }, tries = 5) {
  const res = await fetch(`${api}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `${name.replace(/[<>"]/g, "")} <${from}>`, to, subject, text, ...(replyTo?.length ? { reply_to: replyTo } : {}) }),
  });
  if (res.ok) return;
  const why = await res.text();
  if (res.status === 429 && /rate_limit_exceeded/.test(why) && tries > 0) {
    await new Promise(r => setTimeout(r, 1000 + Math.random() * 500));
    return sendEmail({ key, from, name, to, replyTo, subject, text, api }, tries - 1);
  }
  // refused: it was certainly not sent. Anything else that goes wrong leaves that open.
  throw Object.assign(new Error(`Resend refused the email (${res.status}): ${why.slice(0, 300)}`), { refused: res.status < 500 });
}

// The nightly backup's bucket location for the database's: a multi-region database (nam5, eur3) goes to the matching
// multi-region, any other to its own region.
export const bucketLocation = db => ({ nam5: "US", nam7: "US", eur3: "EU" })[db] || db;
// The folder of one night's backup: 2026-12-16 (UTC).
export const backupFolder = ms => new Date(ms).toISOString().slice(0, 10);
export const BACKUP_DAYS = 30;
