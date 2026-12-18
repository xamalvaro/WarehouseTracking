// What's new (8C): the short card a phone shows once after it takes a new version.
//
// HOW TO ADD A LINE: a pull request that changes what people see adds ONE entry at the TOP of WHATS_NEW, with the next
// number. Never add to an entry that's already merged: phones that saw it won't see the new line.
//   n:        the next whole number (one more than the entry below it).
//   map:      lines for people who use the map (workers and admins). Plain, short, sentence case, at most 90 characters.
//   customer: lines for customer contacts on their own page. Leave it out when the change isn't on their page.
// One to three lines in all. Say what someone can now do, not how it was built ("Admins can delete an item", not
// "Added a delete rule"). tests/unit.test.js checks the shape.
export const WHATS_NEW = [
  {
    n: 13,
    map: ["New here? Help › Tours walks you through the map. Admins get a part of their own."],
  },
  {
    n: 12,
    map: ["Admins: the setup checklist comes in 3 stages, each step saying where it's done."],
  },
  {
    n: 11,
    map: ["How-to clips play slower, and each one is now in the guide at its task.", "Four new clips: new arrivals, several at once, what's in a section, rack labels."],
  },
  {
    n: 10,
    map: ["Add supplies on an item or a shipment puts them on the customer's bill. Admins set prices."],
  },
  {
    n: 9,
    map: ["Admins: Settings › Billing has in and out handling prices per item type."],
  },
  {
    n: 8,
    map: ["Admins: Account menu › Bills shows each customer's monthly bill, line by line."],
  },
  {
    n: 7,
    map: ["The 3D view opens in the floor plan's box, with Full screen one tap away."],
  },
  {
    n: 6,
    map: ["Account menu › Shipped: find what shipped, for any customer, and reprint its slip."],
  },
  {
    n: 5,
    map: ["Admins can delete an item that hasn't shipped, from its details. Undo brings it back."],
  },
  {
    n: 4,
    map: ["Animations play even with Reduce motion on; Settings › Animations can turn them off."],
  },
  {
    n: 3,
    map: [
      "Admins can put an item on hold (Unpaid, Customer asked): it can't be picked or shipped.",
      "After Ship, print a packing slip per customer, with signature lines for the driver.",
    ],
    customer: ["You can now reprint the packing slip of anything that shipped."],
  },
  {
    n: 2,
    map: ["Admins: Send invite (Settings › People, Customer access) emails how to sign in."],
    customer: ["Your page now says who to contact with questions."],
  },
  {
    n: 1,
    map: ["After an update, a short card like this one says what changed."],
  },
];

export const NEWS_LINE_MAX = 90;
export const NEWS_SHOWN_MAX = 4;

// Which lines a phone shows now, and the number to save as seen.
// seen: the number saved on this phone (null when it has never saved one).
// who: "map" or "customer".
// knownPhone: this phone opened the map before (it had a version from before What's new existed). A phone that has
// never seen a card and isn't known is new: it starts at the newest entry and shows nothing.
export function newsToShow(seen, who, knownPhone, list = WHATS_NEW) {
  const newest = list.reduce((m, e) => Math.max(m, e.n), 0);
  if (seen == null && !knownPhone) return { lines: [], more: 0, mark: newest };
  const from = Number.isInteger(seen) ? seen : 0;
  const all = list.filter(e => e.n > from).sort((a, b) => b.n - a.n).flatMap(e => e[who] || []);
  return { lines: all.slice(0, NEWS_SHOWN_MAX), more: Math.max(0, all.length - NEWS_SHOWN_MAX), mark: Math.max(newest, from) };
}
