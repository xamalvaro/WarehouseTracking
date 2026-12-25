// The words for the weight on each axle (WD:3), from the sums in src/axles.js: `w` below is what legWeights hands back.
// No page and no Firebase here, so tests/axles.test.js checks them, and the printed sheet (sheet.js) uses the same ones.
import { FRONT_AXLES, legWeights } from "../../axles.js";
import { kindOf, usualNumbers } from "../../ourtrucks.js";
import { startOf } from "./steps.js";
import { wordsFor } from "./van-words.js";

const NAMES = {
  front: "Front axle",
  rear: "Rear axle",
  steer: "Steer axle",
  drive: "Drive axles",
  trailer: "Trailer axles",
  total: "Whole truck",
};
const lower = s => s[0].toLowerCase() + s.slice(1);
const num = n => n.toLocaleString("en-US");
const items = n => (n === 1 ? "1 item has" : `${n} items have`);

// Pounds to the nearest 10, but never so that the words disagree: what is over is shown over its limit, by 10 at least,
// and what isn't over never past it.
const tens = n => Math.round(n / 10) * 10;
const shownLbs = ({ lbs, max, state }) =>
  state !== "over" ? Math.min(tens(lbs), max) : tens(lbs) > max ? tens(lbs) : Math.floor(max / 10) * 10 + 10;
const overBy = c => `over by ${num(Math.max(10, tens(c.lbs - c.max)))} lbs`;

// A leg's axles and the whole truck: [{ key, lbs, max, state }].
export const checksOf = leg => [...leg.axles, { key: "total", ...leg.total }];
const isOver = c => c.state === "over";
export const legOver = leg => checksOf(leg).some(isOver);
export const legName = (k, truck) => (k ? `After stop ${k}` : wordsFor(truck, "Full truck"));

// While a weight is missing nothing is said to be OK, or close: only what is over already is known.
const stateWord = (c, w) => (isOver(c) ? "over" : w.noWeight ? "can't tell" : c.state === "ok" ? "OK" : "close");
// One line for each check of a leg: { name, words, state, part: how full its bar is, 0 to 100 }.
export const linesOf = (w, k) =>
  checksOf(w.legs[k]).map(c => ({
    name: wordsFor(w.truck, NAMES[c.key]),
    words: `${num(shownLbs(c))} of ${num(c.max)} lbs · ${stateWord(c, w)}`,
    state: isOver(c) ? "over" : w.noWeight ? "unknown" : c.state,
    part: Math.min(100, Math.max(0, (100 * c.lbs) / c.max)),
  }));

// What is over on a leg, the most first: "Front axle over by 1,090 lbs", or "After stop 1: front axle over by …". named:
// the full truck is named too.
export function oversOf(w, k, named = k > 0) {
  const overs = checksOf(w.legs[k])
    .filter(isOver)
    .sort((a, b) => b.lbs - b.max - (a.lbs - a.max));
  return overs.map(c => {
    const words = `${wordsFor(w.truck, NAMES[c.key])} ${overBy(c)}`;
    return named ? `${legName(k, w.truck)}: ${lower(words)}` : words;
  });
}
// The most over on the whole trip, in words; "" when nothing is.
export const worstWords = w => (w.worst ? oversOf(w, w.worst.leg)[0] : "");
// Which way to move heavy items. Both ends over, moving only passes the weight from one to the other.
function wayOut(leg) {
  const over = checksOf(leg)
      .filter(isOver)
      .map(c => c.key),
    front = over.some(key => FRONT_AXLES.includes(key)),
    rear = over.some(key => ["rear", "trailer"].includes(key)),
    move = front === rear ? "" : `ove heavy items toward the ${front ? "doors" : "front wall"}.`;
  if (!over.includes("total")) return move ? `M${move}` : "Take something off.";
  return move ? `Take something off, and m${move}` : "Take something off.";
}
// The box for leg k: what is over on it, else the leg that is the most over. null: nothing is, on any leg.
export function overBox(w, k) {
  const at = legOver(w.legs[k]) ? k : w.worst?.leg;
  if (at === undefined) return null;
  return {
    heads: oversOf(w, at, at > 0 || k > 0),
    say: wordsFor(w.truck, `A weigh station can make you reload. ${wayOut(w.legs[at])}`),
  };
}
export const missingWords = w => (w.noWeight ? `Can't tell: ${items(w.noWeight)} no weight` : "");

// ---------- Side to side, for a van only (SV:3) ----------
// The share of the whole van's weight on the left wheels, in whole percent, never so that the words disagree: a side with
// too much is shown past the 52% it may carry, and one without never is.
function leftShown({ left, state }) {
  const n = Math.round(left);
  return state === "left" ? Math.max(53, n) : state === "right" ? Math.min(47, n) : n;
}
const heavySide = side => (["left", "right"].includes(side?.state) ? side.state : null);
// { name, words, state } for a leg, as linesOf; null for a truck.
export function sideLine(w, k) {
  const { side } = w.legs[k];
  if (!side) return null;
  const left = leftShown(side),
    heavy = heavySide(side),
    say = heavy ? `too heavy on the ${heavy}` : side.state === "ok" ? "OK" : "can't tell";
  return {
    name: "Side to side",
    words: `left ${left}% · right ${100 - left}% · ${say}`,
    state: heavy ? "heavy" : side.state,
  };
}
// What to do about it: on leg k, else on the first leg that has too much on one side; "" when none has.
export function sideAdvice(w, k) {
  const at = heavySide(w.legs[k].side) ? k : w.legs.findIndex(l => heavySide(l.side));
  if (at < 0) return "";
  const heavy = heavySide(w.legs[at].side),
    move = `ove something heavy to the ${heavy === "left" ? "right" : "left"}.`;
  return at === k ? `M${move}` : `${legName(at, w.truck)}: too heavy on the ${heavy}. M${move}`;
}

// The axle a load that starts away from the front wall was slid back for (WD:4): the one the most over its limit with the
// load against the wall, "front axle"; "" when none would be. trip: { truck, placed, items, stops }, as legWeights takes them.
export function axleOff(trip) {
  const from = startOf(trip.placed),
    against = legWeights({ ...trip, placed: trip.placed.map(p => ({ ...p, x: p.x - from })) }),
    [most] = against.legs
      .flatMap(leg => leg.axles)
      .filter(c => isOver(c) && FRONT_AXLES.includes(c.key))
      .sort((a, b) => b.lbs - b.max - (a.lbs - a.max));
  return most ? lower(NAMES[most.key]) : "";
}

// The same in one line, in sight while items are moved by hand: [{ words, over }].
const SHORT = { front: "Front", rear: "Rear", steer: "Steer", drive: "Drive", trailer: "Trailer", total: "Total" };
export function shortLine(w) {
  const all = checksOf(w.legs[0]).map(c => ({
      words: `${SHORT[c.key]} ${isOver(c) ? overBy(c) : stateWord(c, w)}`,
      over: isOver(c),
    })),
    out = w.noWeight ? all.filter(x => x.over) : all;
  const side = heavySide(w.legs[0].side);
  if (side || (w.legs[0].side && !w.noWeight))
    out.push({ words: side ? `Too heavy on the ${side}` : "Sides OK", over: false });
  if (!out.some(x => x.over) && w.worst) out.push({ words: worstWords(w), over: true });
  if (w.noWeight) out.push({ words: missingWords(w), over: false });
  return out;
}

export const estimateWords = truck =>
  wordsFor(
    truck,
    `An estimate${usualNumbers(kindOf(truck), truck.axles) ? " with the usual numbers for this truck" : ""}. Weigh a heavy load before the highway. A state can be stricter.`,
  );
