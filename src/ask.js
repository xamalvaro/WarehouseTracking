// Ask (ADR 0035): a question typed in the Ask panel, turned into a lookup by an AI on the server part (functions/ask.js),
// then answered here from the items this phone or page already holds. The AI never sees an item and never writes an
// answer: it only says what to look for, which cleanLookup checks before anything is shown.
// No page and no Firebase here: the server part, the unit tests and the AI's own test (tests/ask/) use this file too.
import { closeCustomer, daysStored, dateWords } from "./storage.js";

export const ASK_MAX = 300; // letters in one question
// The pages Ask can point to. Which of them a person can open, and what its button says, is up to each screen.
export const ASK_PAGES = ["items", "bills", "trucks", "pick_list", "requests", "shipped", "storage_report", "space", "today", "counts", "settings", "help"];
const KINDS = ["items", "page", "no", "unsure"],
  TYPES = ["pallet", "crate", "box", "unpalletized", "stock"],
  ONLY = ["hold", "damaged", "needs_spot"],
  WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// ---- what the AI is told, and the shape its answer must have ----
// Changed only together with a run of tests/ask/ (README there): small changes here have made it much worse.
const orNull = s => ({ anyOf: [s, { type: "null" }] }),
  pick = xs => orNull({ type: "string", enum: xs });
const PROPS = {
  kind: { type: "string", enum: KINDS },
  page: pick(ASK_PAGES),
  find: { type: "array", items: { type: "string" } },
  type: pick(TYPES),
  place: orNull({ type: "string" }),
  list: { type: "string", enum: ["here", "shipped"] },
  only: pick(ONLY),
  over_days: orNull({ type: "integer" }),
  under_days: orNull({ type: "integer" }),
  shipped_from: orNull({ type: "string" }),
  shipped_to: orNull({ type: "string" }),
  longest_first: { type: "boolean" },
};
export const ASK_SCHEMA = { type: "object", properties: PROPS, required: Object.keys(PROPS), additionalProperties: false };
export const askPrompt = today => `You turn a question typed in a warehouse app's search box into a lookup. You never answer the question; the app shows the real items.
Today is ${today}, a ${WEEKDAYS[new Date(`${today}T12:00:00Z`).getUTCDay()]}. Weeks start on Monday. A month is 30 days. Questions can be in any language.

First choose kind, one of four:
- "items": it asks about stored or shipped items, one or many. A question about a named item that its record would show (weight, when it came in, who moved or shipped it, whether or why it is on hold or can't ship) counts; who shipped it is list "shipped".
- "page": it asks about something else that one of these pages shows. Put that page in page.
  bills: bills, charges, what is owed and why it changed, rates, supplies used. trucks: truck plans, loading order, our trucks, where a driver, truck or delivery is, when it arrives, drop-offs, delays. pick_list: what to pull. requests: what customers asked to be sent. shipped: packing slips and who signed. storage_report: how much each customer stores. space: where there is an empty spot or room, how full. today: who did what or the most today. counts: stock counts. settings: people and access. help: how to use the app.
- "no": it asks to change, move, ship, send, print or delete something, or about something no page shows.
- "unsure": you would have to guess what they mean. It points at something without naming it ("it", "that one", "the other ones") or could mean two different lookups. Put the likeliest page in page ("items" is what is in storage). Short or misspelled is fine when the meaning is clear: a lone name or number is a clear "items", and so is a question about everything they have.
The same in every language. Unless kind is "items", leave every field below empty: [], null, "here", false.

- find: each customer, job, PO, label or jobsite named, as typed, without words like "job", "PO" or "label". [] when none is named. Never guess one.
- type: the kind of item, only when asked for.
- place: an aisle, rack, shelf, floor storage or dock (for shipped items, the dock they left from), in English lowercase like "aisle c", "rack 4", "floor a".
- list: "shipped" when it asks about what shipped, left or went out, including whether something has. Otherwise "here".
- only: "hold" for on hold, "damaged" for damaged on arrival, "needs_spot" for not put away yet.
- over_days: stored longer than this many days. under_days: came in within this many days. Only when the question asks to filter by it, not when someone mentions in passing how long it has been.
- shipped_from, shipped_to: the first and last day asked about, as YYYY-MM-DD. "Since" a day ends today. What shipped is always in the past, so a day with no month is the last one that has been. null when no day or period is given.
- longest_first: true when it asks for the oldest or what has been here longest.`;

// ---- checking what came back ----
const isDay = d => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(`${d}T12:00:00Z`)),
  isCount = n => Number.isInteger(n) && n >= 0 && n <= 3650,
  words = (s, n) => String(s).replace(/\s+/g, " ").trim().slice(0, n);
// The same day a month or a year before, or null when there isn't one (the 31st).
const back = (d, months) => {
  const t = new Date(`${d}T12:00:00Z`),
    day = t.getUTCDate();
  t.setUTCMonth(t.getUTCMonth() - months);
  return t.getUTCDate() === day ? t.toISOString().slice(0, 10) : null;
};
// Today as this phone's calendar has it, "2027-01-01".
export const dayOf = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const NOT_SURE = { kind: "unsure", page: null };
// The AI's answer, with everything that isn't as it should be left out; not sure when it makes no sense at all.
// Nothing ships in the future: "the 23rd" said on the 1st is last month's, and "Feb 1" said in January is last year's.
export function cleanLookup(raw, today) {
  if (!raw || typeof raw !== "object" || !KINDS.includes(raw.kind)) return NOT_SURE;
  const page = ASK_PAGES.includes(raw.page) ? raw.page : null;
  if (raw.kind === "no") return { kind: "no" };
  if (raw.kind === "page") return page ? { kind: "page", page } : { kind: "no" };
  if (raw.kind === "unsure") return { kind: "unsure", page };
  let from = isDay(raw.shipped_from) ? raw.shipped_from : null,
    to = isDay(raw.shipped_to) ? raw.shipped_to : null;
  if (from && from > today) {
    const months = from.slice(0, 7) === today.slice(0, 7) ? 1 : 12;
    [from, to] = [back(from, months), to && back(to, months)];
    if (!from) return NOT_SURE;
  }
  if (to && to > today) to = today;
  if (from && to && from > to) return NOT_SURE;
  return {
    kind: "items",
    find: (Array.isArray(raw.find) ? raw.find : []).filter(x => typeof x === "string").map(x => words(x, 80)).filter(Boolean).slice(0, 5),
    type: TYPES.includes(raw.type) ? raw.type : null,
    place: typeof raw.place === "string" ? words(raw.place, 40) || null : null,
    list: raw.list === "shipped" || from || to ? "shipped" : "here",
    only: ONLY.includes(raw.only) ? raw.only : null,
    over: isCount(raw.over_days) ? raw.over_days : null,
    under: isCount(raw.under_days) ? raw.under_days : null,
    from,
    to,
    longest: raw.longest_first === true,
  };
}

// ---- finding the items ----
const plain = s =>
  String(s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
// Each name or number asked for is in one of the item's own texts: as whole words, or (part) inside longer ones.
const named = (find, texts, part) => {
  const t = texts.filter(Boolean).map(x => ` ${plain(x)} `);
  return find.every(f => {
    const w = plain(f).split(" ").filter(Boolean);
    return w.length > 0 && t.some(x => w.every(y => x.includes(part ? y : ` ${y} `)));
  });
};
// A row: { names (customer, job, PO, item number, label), texts (anything else on it: notes, a hold's reason), customer,
// type, places (where it is, each way of saying it), dock, hold, damaged, spot, since (ms or null), at (shipped, ms) }.
//
// What the names asked for mean, worked out from every row before anything else narrows them, or "job 41 over 90 days"
// would list job 4100 once job 41 is filtered out. In order: as whole words, inside longer ones ("41" in "4100"), with a
// customer's name one or two letters out put right, then in an item's other texts. "job 4100 and job 5210" means either
// of them, as two customers do; a customer and a job that isn't theirs is nothing, not both lists.
// { rows, find (as put right), exact (whole words, in the names), loose (only in other texts) }.
export function byName(rows, find) {
  if (!find.length) return { rows, find, exact: true, loose: false };
  const near = find.map(f => closeCustomer(f, rows.map(r => r.customer)) || f);
  for (const [f, part, loose] of [[find, false, false], [find, true, false], [near, false, false], [near, true, false], [find, false, true]]) {
    const hit = rows.filter(r => named(f, loose ? [...r.names, ...(r.texts || [])] : r.names, part));
    if (hit.length) return { rows: hit, find: f, exact: f === find && !part && !loose, loose };
  }
  const none = { rows: [], find, exact: false, loose: false };
  if (find.length < 2) return none;
  const each = find.map(f => byName(rows, [f])),
    byCustomer = each.map(m => m.rows.every(r => named(m.find, [r.customer], true)));
  if (each.some(m => !m.rows.length || m.loose) || new Set(byCustomer).size > 1) return none;
  return { rows: [...new Set(each.flatMap(m => m.rows))], find: each.flatMap(m => m.find), exact: each.every(m => m.exact), loose: false };
}
// Those of the rows that are as asked in every other way, in order: the longest here first, or the newest shipped first.
export function narrow(look, rows, now = Date.now()) {
  const type = look.type === "unpalletized" ? "unpal" : look.type,
    start = new Date(now).setHours(0, 0, 0, 0),
    shipped = look.list === "shipped",
    dock = shipped && /^dock (\d+)$/i.exec(look.place || "");
  return rows
    .filter(r => {
      if (type && r.type !== type) return false;
      if (shipped) return !((look.from && dayOf(r.at) < look.from) || (look.to && dayOf(r.at) > look.to) || (dock && r.dock !== +dock[1]));
      if (look.place && !r.places.some(p => ` ${plain(p)} `.includes(` ${plain(look.place)} `))) return false;
      if (look.only === "hold" && !r.hold) return false;
      if (look.only === "damaged" && !r.damaged) return false;
      if (look.only === "needs_spot" && !r.spot) return false;
      if (look.over !== null && !(r.since !== null && daysStored(r.since, now) > look.over)) return false;
      return look.under === null || (r.since !== null && r.since >= start - look.under * 864e5);
    })
    .sort((a, b) => (shipped ? b.at - a.at : (a.since ?? Infinity) - (b.since ?? Infinity)));
}

// ---- saying what was understood ----
const TYPE_MANY = { pallet: "pallets", crate: "crates", box: "boxes", unpalletized: "un-palletized", stock: "stock items" },
  ONLY_WORDS = { hold: "on hold", damaged: "damaged on arrival", needs_spot: "needs a spot" },
  dayWords = (d, now) => dateWords(new Date(`${d}T12:00:00`).getTime(), now);
// "Cedar Ridge · crates · over 90 days", shown above the items so a misread question is easy to spot.
export function askedFor(look, now = Date.now()) {
  const days = n => `${n} ${n === 1 ? "day" : "days"}`,
    when = look.from && look.to ? (look.from === look.to ? dayWords(look.from, now) : `${dayWords(look.from, now)} to ${dayWords(look.to, now)}`) : look.from ? `since ${dayWords(look.from, now)}` : look.to ? `up to ${dayWords(look.to, now)}` : "";
  const out = [
    ...look.find,
    look.type && TYPE_MANY[look.type],
    look.place,
    look.only && ONLY_WORDS[look.only],
    look.over !== null && `over ${days(look.over)}`,
    look.under !== null && (look.under ? `came in the last ${days(look.under)}` : "came in today"),
    look.list === "shipped" && `shipped${when ? ` ${when}` : ""}`,
  ].filter(Boolean);
  const s = out.length ? out.join(" · ") : "Everything in storage";
  return s[0].toUpperCase() + s.slice(1);
}
// What the lookup asks that shipping records don't hold, in words: it isn't answered, or the list would pass for it.
export const notOnRecords = look =>
  look.list !== "shipped"
    ? ""
    : [look.only && `which were ${ONLY_WORDS[look.only]}`, (look.over !== null || look.under !== null) && "how long each was here", look.place && !/^dock \d+$/i.test(look.place) && "where each was"].filter(Boolean).join(", or ");
