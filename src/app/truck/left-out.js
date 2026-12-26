// Why an item isn't on the truck, in words, and the list of them (Not on this truck).
import { goodWeight } from "../../model.js";
import { labelWords } from "../../storage.js";
import { esc, plural } from "../base/dom.js";
import { holdWhy } from "../base/holds.js";
import { TYPES, itemName } from "../base/items.js";
import { wordsFor } from "./van-words.js";

const lbs = n => n.toLocaleString("en-US") + " lbs";
// An item as the truck page names it: its job, then its type.
export const jobOf = it => (it.unknown ? "Unknown item" : it.job || itemName(it));
export const nameHtml = it => `<b>${esc(jobOf(it))}</b> · ${esc(TYPES[it.type].name)}`;
// "047M Lobby 2 crate": its label too, where only words say which item is meant.
export const shortName = it => `${labelWords(it.code)} ${jobOf(it)} ${TYPES[it.type].name.toLowerCase()}`;
export const sizeWords = it =>
  `${it.l} × ${it.w} × ${it.h} in · ${goodWeight(it.weight) ? lbs(it.weight) : "no weight entered"}`;

const sized = it => it.l > 0 && it.w > 0 && it.h > 0;
// "door" and "size", with the figures. An item goes in upright, either way round, so its shorter side is what counts.
const whyWords = (it, why, t) => wordsFor(t, whyNot(it, why, t));
function whyNot(it, why, t) {
  const short = Math.min(it.l, it.w),
    long = Math.max(it.l, it.w);
  if (why === "weight") return `Too heavy for this truck: ${lbs(it.weight)}, the limit is ${lbs(t.maxLbs)}`;
  if (!sized(it)) return "No size entered: add it in the item's details";
  if (why === "door") {
    if (it.h > t.doorH) return `Too tall for the door: ${it.h} in, the door is ${t.doorH} in`;
    if (short > t.doorW) return `Too wide for the door: ${short} in, the door is ${t.doorW} in`;
    return `Doesn't go through the door: ${it.l} × ${it.w} in, the door is ${t.doorW} in wide`;
  }
  if (why === "between")
    return `Too big to go past the wheel wells: ${it.l} × ${it.w} in, there are ${t.between} in between them`;
  if (it.h > t.h) return `Too tall for the truck: ${it.h} in, it is ${t.h} in inside`;
  if (long > t.l) return `Too long for the truck: ${long} in, it is ${t.l} in inside`;
  if (short > t.w) return `Too wide for the truck: ${short} in, it is ${t.w} in inside`;
  return `Too big for the truck: ${it.l} × ${it.w} in, it is ${t.l} × ${t.w} in inside`;
}
// Too heavy by itself: no truck of this kind takes it, so it is listed on its own, not with those another truck takes.
const alone = (x, t) => ["door", "size", "between"].includes(x.why) || (x.why === "weight" && x.it.weight > t.maxLbs);

const GROUPS = [
  ["room", "No room left on the floor"],
  ["weight", "Would go over the weight limit"],
  // Only once items were moved by hand (TP:7): what a person did, and why a place can't be held any more.
  ["packed", "Didn't fit when the truck was packed"],
  ["hand", "Taken off by hand"],
  ["behind", "Left behind while loading"],
  ["new", "Added since"],
  ["under", "Needs a place: what it was on is gone"],
  ["overlap", "Needs a place: another item is in the way of its size now"],
  ["out", "Needs a place: it would stick out of the truck now"],
  ["off", "Needs a place: it is bigger now than what it was on"],
  ["tall", "Needs a place: it would be higher than the inside now"],
  ["well", "Needs a place: a wheel well is in the way of it now"],
  ["pass", "Needs a place: it is too wide now to go past the wheel wells"],
  ["side", "Needs a place: it can't go in where it was by either door"],
  ["inway", "Needs a place: it would shut in an item that goes by the side door"],
  ["turn", "Needs a place: that way round it doesn't go through the door"],
  ["mark", "Needs a place: what it was on isn't OK to stack on any more"],
  ["noweight", "Needs a place: it was stacked, and a weight is missing now"],
  ["heavy", "Needs a place: too heavy now for what it was on"],
];
export const isWhy = why => GROUPS.some(([w]) => w === why);
// It had a place, and can't be there any more: packing again may give it another.
export const needsPlace = why => /^Needs a place/.test(GROUPS.find(([w]) => w === why)?.[1]);
export const NO_ROOM = ["room", "weight", "packed"]; // another truck would take these
// The same for the printed sheet (TP:5): [{ why, names }], one for each reason.
export function leftReasons({ left, held, truck }) {
  const by = new Map(),
    add = (why, it) => by.set(why, [...(by.get(why) || []), shortName(it)]);
  for (const x of left)
    add(alone(x, truck) ? whyWords(x.it, x.why, truck) : wordsFor(truck, GROUPS.find(([w]) => w === x.why)[1]), x.it);
  for (const it of held) add(`On hold: ${holdWhy(it)}`, it);
  return [...by].map(([why, names]) => ({ why, names }));
}
// left: [{ it, why }] from packTruck; held: items on hold; trucks: how many trucks the ones that can go would take;
// open: the groups showing their items; stopOf: an item's stop, by name, when there are several. place: with Place it on
// each item that can go (TP:7); then a few alike are listed one by one.
export function leftHtml({ left, held, truck, trucks, open, stopOf, place = false }) {
  const one = left.filter(x => alone(x, truck)),
    rest = left.filter(x => !alone(x, truck)),
    groups = GROUPS.map(([why, words]) => ({
      why,
      words: wordsFor(truck, words),
      its: rest.filter(x => x.why === why).map(x => x.it),
    })).filter(g => g.its.length),
    noRoom = rest.filter(x => NO_ROOM.includes(x.why)).length,
    last = groups.findLast(g => NO_ROOM.includes(g.why)),
    them = noRoom > (last?.its.length || 0) ? `all ${noRoom}` : noRoom === 1 ? "it" : "them",
    more = wordsFor(
      truck,
      trucks === 2 ? `A second truck would take ${them}.` : `It would take ${trucks} trucks in all.`,
    );
  return [
    ...one.map(
      x => `<li class="miss"><span>${nameHtml(x.it)}<small>${esc(whyWords(x.it, x.why, truck))}</small></span></li>`,
    ),
    ...groups.map(g => {
      const { why, words, its } = g,
        btn = it =>
          place
            ? `<button class="btn" type="button" data-tplace="${esc(it.id)}" aria-label="Place ${esc(shortName(it))}">Place it</button>`
            : "";
      if (place && its.length <= 3)
        return its
          .map(
            (it, n) =>
              `<li class="miss"><span>${nameHtml(it)}<small>${words}${g === last && n === its.length - 1 ? `. ${more}` : ""}</small></span>${btn(it)}</li>`,
          )
          .join("");
      const on = open.has(why),
        names = stopOf
          ? [...new Set(its.map(stopOf))]
          : its.map(it => `${jobOf(it)} ${TYPES[it.type].name.toLowerCase()}`),
        say = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "") + ".";
      return `<li class="miss"><span><b>${plural(its.length, "item", "items")}</b> · ${words}<small>${esc(say)}${g === last ? ` ${more}` : ""}</small></span><button class="btn" type="button" data-tshow="${why}" aria-expanded="${on}">${on ? "Hide" : "Show"}</button>${
        on
          ? `<ul class="tkmore">${its.map(it => `<li><span>${nameHtml(it)}<small>${sizeWords(it)}</small></span>${btn(it)}</li>`).join("")}</ul>`
          : ""
      }</li>`;
    }),
    ...held.map(it => `<li><span>${nameHtml(it)}<small>On hold: ${esc(holdWhy(it))}</small></span></li>`),
  ].join("");
}

// Nothing goes on the truck: why, instead of an empty drawing.
// noList: the pick list has nothing on it (the page was opened for its saved plans, TP:6).
// saved: a saved plan is open.
// byHand: places are held, and all of them were taken off.
export function emptyWords({ left, held, truck, noList, saved, byHand }) {
  if (noList) return "The pick list is empty. Open a saved plan, or close this page and add a job to the list.";
  if (!left.length && !held.length)
    return `Nothing left to load: everything ${saved ? "in this plan has shipped or been deleted" : "on the pick list has shipped or was taken off it"}.`;
  if (byHand && left.some(x => !alone(x, truck)))
    return wordsFor(truck, "The truck is empty. In Move items, place items from the list, or press Pack again.");
  const n = f => left.filter(f).length,
    why = [
      [n(x => x.why === "door"), "too big for the door"],
      [n(x => x.why === "between"), "too big to go past the wheel wells"],
      [n(x => x.why === "size" && sized(x.it)), "too big for the truck"],
      [n(x => x.why === "size" && !sized(x.it)), "missing a size"],
      [n(x => x.why === "weight" && x.it.weight > truck.maxLbs), "over the weight limit"],
      [held.length, "on hold"],
    ].filter(([k]) => k);
  return wordsFor(
    truck,
    `Nothing can go on this truck: ${why.map(([k, words]) => `${plural(k, "item is", "items are")} ${words}`).join(", ")}.`,
  );
}
