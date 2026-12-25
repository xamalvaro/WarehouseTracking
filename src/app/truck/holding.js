// What holds the load in place, and what is too heavy for the liftgate (WD:5): the sums and the words. No page and no
// Firebase here, so tests/holding.test.js checks them, and the printed sheet (sheet.js) uses the same ones.
// It is advice for the loader, never proof that a load is safe or legal: don't write either word.
import { liftgateOf } from "../../ourtrucks.js";
import { axleOff } from "./axle-words.js";
import { feetWords, startOf } from "./steps.js";
import { wordsFor } from "./van-words.js";

// trip: { truck, placed, items, stops }, as legWeights takes them. byHand: a person moved items, so the places are held (TP:7).
// Returns null for an empty truck, else, items as their numbers in loading order:
//   truck: the same one, for its words,
//   front: { at, items, axle } for a bar in front of the load, null when it starts at the front wall. axle: the one the
//     packer slid the load back for (WD:4), "" once a person moved items: the load may start there because of that,
//   back: { at, items, moves } for a bar behind it, null with no floor left there. moves: up after each stop,
//   straps: { lbs, of, noWeight, count }: what they must be rated for in all, of what weight; how many of the items
//     have no weight,
//   lift: { max, ids, items } for what weighs more than the liftgate takes, null when nothing does.
export function holdingOf(trip, byHand = false) {
  const { truck, placed, items } = trip;
  if (!placed.length) return null;
  const item = new Map(items.map(it => [it.id, it])),
    rows = placed.map((p, k) => ({
      ...p,
      n: p.n ?? k + 1,
      lbs: item.get(p.id).weight || 0,
      stop: item.get(p.id).stop,
    })),
    numbers = list => list.map(p => p.n),
    from = startOf(rows),
    end = Math.max(...rows.map(p => p.x + p.l)),
    first = rows.filter(p => p.x === from),
    of = rows.reduce((sum, p) => sum + p.lbs, 0),
    max = liftgateOf(truck),
    heavy = max ? rows.filter(p => p.lbs > max) : [];
  return {
    truck,
    front: from ? { at: from, items: numbers(first), axle: byHand ? "" : axleOff(trip) } : null,
    back:
      end < truck.l
        ? {
            at: end,
            items: numbers(rows.filter(p => p.x + p.l === end)),
            moves: new Set(rows.map(p => p.stop)).size > 1,
          }
        : null,
    // Half of the cargo's weight (49 CFR 393.106), up to the next 100.
    straps: { lbs: Math.ceil(of / 200) * 100, of, noWeight: rows.filter(p => !p.lbs).length, count: rows.length },
    lift: heavy.length ? { max, ids: heavy.map(p => p.id), items: numbers(heavy) } : null,
  };
}

const num = n => n.toLocaleString("en-US");
const listed = a => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const itemsWord = a => `${a.length === 1 ? "item" : "items"} ${listed(a)}`;
const missing = ({ noWeight }) => (noWeight === 1 ? "1 item has no weight" : `${num(noWeight)} items have no weight`);

// The list on the page: [{ icon, head, say }].
export function holdLines({ truck, front, back, straps }) {
  const least = straps.noWeight ? "at least " : "",
    bar = (at, say) => ({ icon: "bar", head: wordsFor(truck, `Bar at ${feetWords(at)} from the front wall`), say });
  return [
    front &&
      bar(
        front.at,
        `In front of ${itemsWord(front.items)}: the load starts here${front.axle && `, to take weight off the ${front.axle}`}.`,
      ),
    back && bar(back.at, `Behind ${itemsWord(back.items)}.${back.moves ? " Move it up after each stop." : ""}`),
    straps.of
      ? {
          icon: "strap",
          head: `Straps rated for ${least}${num(straps.lbs)} lbs in all`,
          say: `Half of the ${num(straps.of)} lbs ${least ? `entered so far: ${missing(straps)}` : wordsFor(truck, "on the truck")}. The rating is on the strap's label.`,
        }
      : {
          icon: "strap",
          head: "Straps: can't tell",
          say: `${straps.count === 1 ? "The item has" : "The items have"} no weight entered.`,
        },
  ].filter(Boolean);
}
// On the first loading step of a load that doesn't start at the front wall, under where the item goes.
export const HOLD_IT = "Hold it with a load bar or straps";
export const liftWords = ({ max }) => `This truck's liftgate takes ${num(max)}. Use a dock or a forklift at both ends.`;

// The box on the loading sheet, in HTML.
export function holdSheetHtml({ truck, front, back, straps, lift }) {
  const wall = wordsFor(truck, "front wall"),
    at = inches => `<b>${feetWords(inches)}</b>`,
    parts = [
      front && `a bar at ${at(front.at)} from the ${wall}, in front of ${listed(front.items)}`,
      back &&
        `a bar at ${at(back.at)}${front ? "" : ` from the ${wall}`}, behind ${listed(back.items)}${back.moves ? ", moved up after each stop" : ""}`,
      straps.of
        ? `straps rated for ${straps.noWeight ? "at least " : ""}<b>${num(straps.lbs)} lbs</b> in all${straps.noWeight ? ` (${missing(straps)})` : ""}`
        : "straps: can't tell, no weight entered",
    ].filter(Boolean);
  return `<div class="shhold"><p><b>Hold it in place:</b> ${parts.join(" · ")}.</p>${lift ? `<p><b>Too heavy for the liftgate (${num(lift.max)} lbs):</b> ${lift.items.join(", ")}. Use a dock or a forklift.</p>` : ""}</div>`;
}
