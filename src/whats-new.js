// What's new (8C): the short card a phone shows once after it takes a new version.
//
// HOW TO ADD A LINE: a pull request that changes what people see adds ONE new file to src/whats-new/, named by the
// date and time it was written, YYYYMMDDHHMM.json (like 202612181930.json); that number is the entry's n, so two pull
// requests open at once never take the same number or edit the same lines. Never edit an entry that's already merged:
// phones that saw it won't see the new line. (Entries 1 to 13 came before this and keep their small numbers.)
//   map:      lines for people who use the map (workers and admins). Plain, short, sentence case, at most 90 characters.
//   customer: lines for customer contacts on their own page. Leave it out when the change isn't on their page.
// One to three lines in all. Say what someone can now do, not how it was built ("Admins can delete an item", not
// "Added a delete rule"). tests/unit.test.js checks the shape.

// The entries, newest first, from the files: { "<path>/<n>.json": { map, customer } } (Vite's import.meta.glob in the
// app, a folder read in the tests).
export function newsEntries(files) {
  return Object.entries(files)
    .map(([path, e]) => ({ n: Number(path.match(/(\d+)\.json$/)[1]), ...e }))
    .sort((a, b) => b.n - a.n);
}

export const NEWS_LINE_MAX = 90;
export const NEWS_SHOWN_MAX = 4;

// Which lines a phone shows now, and the number to save as seen.
// seen: the number saved on this phone (null when it has never saved one).
// who: "map" or "customer".
// knownPhone: this phone opened the map before (it had a version from before What's new existed). A phone that has
// never seen a card and isn't known is new: it starts at the newest entry and shows nothing.
export function newsToShow(seen, who, knownPhone, list) {
  const newest = list.reduce((m, e) => Math.max(m, e.n), 0);
  if (seen == null && !knownPhone) return { lines: [], more: 0, mark: newest };
  const from = Number.isInteger(seen) ? seen : 0;
  const all = list.filter(e => e.n > from).sort((a, b) => b.n - a.n).flatMap(e => e[who] || []);
  return { lines: all.slice(0, NEWS_SHOWN_MAX), more: Math.max(0, all.length - NEWS_SHOWN_MAX), mark: Math.max(newest, from) };
}
