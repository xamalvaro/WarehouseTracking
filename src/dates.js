// Dates and times as every screen writes them. No page and no Firebase here.
// A date as every screen writes it: "Aug 18", with the year when it isn't this year ("Aug 18, 2025"), so a date more
// than a year back is never taken for this year's (QA 15). The customer page, the Storage report and "Not moved since".
export function dateWords(ms, now = Date.now()) {
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}),
  });
}
// A time today is "2:14 PM"; on another day its date goes first: "Dec 24, 2:14 PM".
export function timeWords(ms, now = Date.now()) {
  const d = new Date(ms),
    t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? t : `${dateWords(ms, now)}, ${t}`;
}
