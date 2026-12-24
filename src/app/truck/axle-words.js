// The words for the weight on each axle (WD:3), from the sums in src/axles.js: `w` below is what legWeights hands back.
// No page and no Firebase here, so tests/axles.test.js checks them, and the printed sheet (sheet.js) uses the same ones.
import { FRONT_AXLES, legWeights } from "../../axles.js";
import { feetWords, startOf } from "./steps.js";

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
export const legName = k => (k ? `After stop ${k}` : "Full truck");

// While a weight is missing nothing is said to be OK, or close: only what is over already is known.
const stateWord = (c, w) => (isOver(c) ? "over" : w.noWeight ? "can't tell" : c.state === "ok" ? "OK" : "close");
// One line for each check of a leg: { name, words, state, part: how full its bar is, 0 to 100 }.
export const linesOf = (w, k) =>
  checksOf(w.legs[k]).map(c => ({
    name: NAMES[c.key],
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
    const words = `${NAMES[c.key]} ${overBy(c)}`;
    return named ? `${legName(k)}: ${lower(words)}` : words;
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
  return { heads: oversOf(w, at, at > 0 || k > 0), say: `A weigh station can make you reload. ${wayOut(w.legs[at])}` };
}
export const missingWords = w => (w.noWeight ? `Can't tell: ${items(w.noWeight)} no weight` : "");

// A load that starts away from the front wall (WD:4), in HTML; "" when it doesn't. It names the axle that would be over
// with the load against the wall, when one would. That it has to be held is always said: braking slides it forward.
// trip: { truck, placed, items, stops }, as legWeights takes them.
export function startHtml(trip) {
  const from = startOf(trip.placed);
  if (!from) return "";
  const against = legWeights({ ...trip, placed: trip.placed.map(p => ({ ...p, x: p.x - from })) }),
    [most] = against.legs
      .flatMap(leg => leg.axles)
      .filter(c => isOver(c) && FRONT_AXLES.includes(c.key))
      .sort((a, b) => b.lbs - b.max - (a.lbs - a.max)),
    why = most ? `, to take weight off the ${lower(NAMES[most.key])}` : "";
  return `Starts ${feetWords(from)} from the front wall${why}. <b>Hold it with a load bar or straps:</b> nothing is in front of it.`;
}

// The same in one line, in sight while items are moved by hand: [{ words, over }].
const SHORT = { front: "Front", rear: "Rear", steer: "Steer", drive: "Drive", trailer: "Trailer", total: "Total" };
export function shortLine(w) {
  const all = checksOf(w.legs[0]).map(c => ({
      words: `${SHORT[c.key]} ${isOver(c) ? overBy(c) : stateWord(c, w)}`,
      over: isOver(c),
    })),
    out = w.noWeight ? all.filter(x => x.over) : all;
  if (!out.some(x => x.over) && w.worst) out.push({ words: worstWords(w), over: true });
  if (w.noWeight) out.push({ words: missingWords(w), over: false });
  return out;
}

export const estimateWords = truck =>
  `An estimate${truck.axles ? "" : " with the usual numbers for this truck"}. Weigh a heavy load before the highway. A state can be stricter.`;
