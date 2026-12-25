// Dates and times as every screen writes them. No page and no Firebase here.
// timeZone: the server part's (functions/), whose machine isn't in the warehouse's; left out, this phone's own.
const dayOf = (d, timeZone) => (timeZone ? d.toLocaleDateString("en-US", { timeZone }) : d.toDateString()); // both end in the year
// A date as every screen writes it: "Aug 18", with the year when it isn't this year ("Aug 18, 2025"), so a date more
// than a year back is never taken for this year's (QA 15). The customer page, the Storage report and "Not moved since".
export function dateWords(ms, now = Date.now(), timeZone) {
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone,
    ...(dayOf(d, timeZone).slice(-4) !== dayOf(new Date(now), timeZone).slice(-4) ? { year: "numeric" } : {}),
  });
}
// A time today is "2:14 PM"; on another day its date goes first: "Dec 24, 2:14 PM".
export function timeWords(ms, now = Date.now(), timeZone) {
  const d = new Date(ms),
    t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return dayOf(d, timeZone) === dayOf(new Date(now), timeZone) ? t : `${dateWords(ms, now, timeZone)}, ${t}`;
}
// In a sentence, after "dropped off" or "was emailed": "at 2:14 PM", or "Dec 24, 2:14 PM" on another day.
export function atWords(ms, now = Date.now(), timeZone) {
  const t = timeWords(ms, now, timeZone);
  return t === timeWords(ms, ms, timeZone) ? `at ${t}` : t;
}
