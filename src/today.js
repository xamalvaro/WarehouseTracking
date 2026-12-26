// Today's activity: everything moved, added or shipped today, grouped by the person who did it. Worked out from what
// every item already carries (its history, addedAt and addedBy), so it reads nothing from the database of its own.
// No page and no Firebase here, so all of it is unit-tested (tests/unit/).

// Not moves: details changed, Still here (FP:1) and pins (FP:2). As in the Trends chart (trendData in src/app/map/trends.js).
const NOT_MOVES = ["details", "seen", "pin", "damage", "hold", "flag"];
const DAY = 86400000;

// Midnight at the start of today on this phone, and of tomorrow.
export function todaySpan(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const start = d.getTime();
  d.setDate(d.getDate() + 1); // the next midnight, a 23 or 25 hour day when the clocks change
  return { start, end: Math.max(d.getTime(), start + DAY / 2) };
}

// The name an item's adder is shown by. Moves carry a name (`by`); an item carries only its adder's email (addedBy).
// An item never moved since it was added still has its adder's name as `by`, so the same email on such an item
// names them; this phone's own email is `you`. Otherwise the part of the email before the @.
export function adderNames(items) {
  const names = new Map();
  for (const it of items)
    if (it && it.addedBy && typeof it.by === "string" && it.by && !(it.hist || []).length) names.set(it.addedBy, it.by);
  return names;
}
function adderOf(it, names, you) {
  const h = it.hist || [];
  if (!h.length && it.by) return it.by;
  if (it.addedBy && you && you.email === it.addedBy && you.name) return you.name;
  if (it.addedBy && names.has(it.addedBy)) return names.get(it.addedBy);
  return it.addedBy ? String(it.addedBy).split("@")[0] : it.by || "Someone";
}

// Every event today, newest first, as { kind: "moved" | "added" | "shipped", id, t, who, from, to, how }.
// `where(it)` is where the item is now ("Rack 2 · A, middle"): where an item added today and never moved since was
// put. One moved since was added where its first move started (from).
// The first history line that is a move (a damage mark from linking comes before it, 7A).
const firstMove = h => h.find(e => e && !NOT_MOVES.includes(e.how));
export function todayEvents(items, { now = Date.now(), where = () => "", you = null } = {}) {
  const { start, end } = todaySpan(now),
    today = t => typeof t === "number" && t >= start && t < end,
    names = adderNames(items),
    out = [];
  for (const it of items) {
    if (!it || !it.id) continue;
    const h = Array.isArray(it.hist) ? it.hist : [],
      imported = h[0] && h[0].how === "import";
    // Added: linked to a blank label, added on a rack, or imported (its first history line says so, with who).
    if (imported && today(h[0].t))
      out.push({ kind: "added", id: it.id, t: h[0].t, who: h[0].by || "Someone", from: "", to: h[0].to || "", how: "import" });
    else if (!imported && today(it.addedAt))
      out.push({ kind: "added", id: it.id, t: it.addedAt, who: adderOf(it, names, you), from: "", to: firstMove(h) ? firstMove(h).from || "" : where(it), how: "" });
    for (const e of h) {
      if (!e || !today(e.t) || NOT_MOVES.includes(e.how) || e.how === "import") continue;
      out.push({ kind: e.how === "ship" ? "shipped" : "moved", id: it.id, t: e.t, who: e.by || "Someone", from: e.from || "", to: e.to || "", how: e.how || "" });
    }
  }
  return out.sort((a, b) => b.t - a.t);
}

// The day's events grouped by person: the busiest first (then A to Z), each with their events newest first and how
// many of each kind. `total` counts the whole day the same way.
export function todayActivity(items, opts = {}) {
  const events = todayEvents(items, opts),
    count = list => ({
      moved: list.filter(e => e.kind === "moved").length,
      added: list.filter(e => e.kind === "added").length,
      shipped: list.filter(e => e.kind === "shipped").length,
    }),
    byWho = new Map();
  for (const e of events) {
    if (!byWho.has(e.who)) byWho.set(e.who, []);
    byWho.get(e.who).push(e);
  }
  const people = [...byWho].map(([who, list]) => ({ who, events: list, ...count(list) }));
  people.sort((a, b) => b.events.length - a.events.length || (a.who < b.who ? -1 : a.who > b.who ? 1 : 0));
  return { people, total: { ...count(events), all: events.length } };
}

// "12 moved · 2 added · 1 shipped", leaving out what is none; "Nothing yet" for an empty day.
export function countWords(c) {
  const w = [c.moved && `${c.moved} moved`, c.added && `${c.added} added`, c.shipped && `${c.shipped} shipped`].filter(Boolean);
  return w.length ? w.join(" · ") : "Nothing yet";
}
