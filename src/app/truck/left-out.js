// Why an item isn't on the truck, in words, and the list of them (Not on this truck).
import { goodWeight } from "../../model.js";
import { labelWords } from "../../storage.js";
import { esc, plural } from "../base/dom.js";
import { TYPES, itemName } from "../base/items.js";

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
function whyWords(it, why, t) {
  const short = Math.min(it.l, it.w),
    long = Math.max(it.l, it.w);
  if (why === "weight") return `Too heavy for this truck: ${lbs(it.weight)}, the limit is ${lbs(t.maxLbs)}`;
  if (!sized(it)) return "No size entered: add it in the item's details";
  if (why === "door") {
    if (it.h > t.doorH) return `Too tall for the door: ${it.h} in, the door is ${t.doorH} in`;
    if (short > t.doorW) return `Too wide for the door: ${short} in, the door is ${t.doorW} in`;
    return `Doesn't go through the door: ${it.l} × ${it.w} in, the door is ${t.doorW} in wide`;
  }
  if (it.h > t.h) return `Too tall for the truck: ${it.h} in, it is ${t.h} in inside`;
  if (long > t.l) return `Too long for the truck: ${long} in, it is ${t.l} in inside`;
  if (short > t.w) return `Too wide for the truck: ${short} in, it is ${t.w} in inside`;
  return `Too big for the truck: ${it.l} × ${it.w} in, it is ${t.l} × ${t.w} in inside`;
}
// Too heavy by itself: no truck of this kind takes it, so it is listed on its own, not with those another truck takes.
const alone = (x, t) => x.why === "door" || x.why === "size" || (x.why === "weight" && x.it.weight > t.maxLbs);

const GROUPS = [
  ["room", "No room left on the floor"],
  ["weight", "Would go over the weight limit"],
];
// The same for the printed sheet (TP:5): [{ why, names }], one for each reason.
export function leftReasons({ left, held, truck }) {
  const by = new Map(),
    add = (why, it) => by.set(why, [...(by.get(why) || []), shortName(it)]);
  for (const x of left)
    add(alone(x, truck) ? whyWords(x.it, x.why, truck) : GROUPS.find(([w]) => w === x.why)[1], x.it);
  for (const it of held) add(`On hold: ${it.hold}`, it);
  return [...by].map(([why, names]) => ({ why, names }));
}
// left: [{ it, why }] from packTruck; held: items on hold; trucks: how many trucks the ones that can go would take;
// open: the groups showing their items; stopOf: an item's stop, by name, when there are several.
export function leftHtml({ left, held, truck, trucks, open, stopOf }) {
  const one = left.filter(x => alone(x, truck)),
    rest = left.filter(x => !alone(x, truck)),
    groups = GROUPS.map(([why, words]) => ({ why, words, its: rest.filter(x => x.why === why).map(x => x.it) })).filter(
      g => g.its.length,
    ),
    them = groups.length > 1 ? `all ${rest.length}` : rest.length === 1 ? "it" : "them",
    more = trucks === 2 ? `A second truck would take ${them}.` : `It would take ${trucks} trucks in all.`;
  return [
    ...one.map(
      x => `<li class="miss"><span>${nameHtml(x.it)}<small>${esc(whyWords(x.it, x.why, truck))}</small></span></li>`,
    ),
    ...groups.map(({ why, words, its }, k) => {
      const on = open.has(why),
        names = stopOf
          ? [...new Set(its.map(stopOf))]
          : its.map(it => `${jobOf(it)} ${TYPES[it.type].name.toLowerCase()}`),
        say = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "") + ".";
      return `<li class="miss"><span><b>${plural(its.length, "item", "items")}</b> · ${words}<small>${esc(say)}${k === groups.length - 1 ? ` ${more}` : ""}</small></span><button class="btn" type="button" data-tshow="${why}" aria-expanded="${on}">${on ? "Hide" : "Show"}</button>${
        on
          ? `<ul class="tkmore">${its.map(it => `<li>${nameHtml(it)}<small>${sizeWords(it)}</small></li>`).join("")}</ul>`
          : ""
      }</li>`;
    }),
    ...held.map(it => `<li><span>${nameHtml(it)}<small>On hold: ${esc(it.hold)}</small></span></li>`),
  ].join("");
}

// Nothing goes on the truck: why, instead of an empty drawing.
// noList: the pick list has nothing on it (the page was opened for its saved plans, TP:6).
// saved: a saved plan is open.
export function emptyWords({ left, held, truck, noList, saved }) {
  if (noList) return "The pick list is empty. Open a saved plan, or close this page and add a job to the list.";
  if (!left.length && !held.length)
    return `Nothing left to load: everything ${saved ? "in this plan has shipped or been deleted" : "on the pick list has shipped or was taken off it"}.`;
  const n = f => left.filter(f).length,
    why = [
      [n(x => x.why === "door"), "too big for the door"],
      [n(x => x.why === "size" && sized(x.it)), "too big for the truck"],
      [n(x => x.why === "size" && !sized(x.it)), "missing a size"],
      [n(x => x.why === "weight" && x.it.weight > truck.maxLbs), "over the weight limit"],
      [held.length, "on hold"],
    ].filter(([k]) => k);
  return `Nothing can go on this truck: ${why.map(([k, words]) => `${plural(k, "item is", "items are")} ${words}`).join(", ")}.`;
}
