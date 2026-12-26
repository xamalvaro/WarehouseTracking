// The truck's stops (TP:4): one per job or per customer, in delivery order, each with its colour, and the Stops list.
import { esc, plural } from "../base/dom.js";
import { goodWeight } from "../../model.js";
import { KEPT, saveKept, stopKey } from "./kept.js";
import { wordsFor } from "./van-words.js";

// The approved picture's colours, a little darker: white writing on each is at least 4.5 to 1. All are darker than
// every theme's colour (it marks the picked item) and unlike each other. A seventh stop starts over; its number tells it apart.
const COLORS = ["#2f79b0", "#ad5f22", "#7a62b3", "#33805a", "#ad4777", "#6d7024"];
export const stopColor = k => COLORS[k % COLORS.length];

const NONE = { job: "No job", customer: "No customer" };
const names = (its, field) => [...new Set(its.map(it => (it[field] || "").trim()).filter(Boolean))];
// The stops of these items, first delivery first: [{ key, name, who, sub, its }]. who: its customer, or its jobs.
export function stopsOf(its, by = KEPT.by) {
  const at = new Map();
  for (const it of its) {
    const key = stopKey[by](it);
    if (at.has(key)) at.get(key).push(it);
    else at.set(key, [it]);
  }
  const place = key => KEPT.order[by].indexOf(key);
  return [...at]
    .sort(([a], [b]) => place(a) - place(b))
    .map(([key, own]) => {
      const others = names(own, by === "job" ? "customer" : "job"),
        who = others.length > 1 && by === "customer" ? `${others.length} jobs` : others.join(", "),
        n = plural(own.length, "item", "items");
      return {
        key,
        name: key ? own[0][by].trim() : NONE[by],
        who,
        sub: who ? `${who} · ${n}` : n,
        its: own,
      };
    });
}
// Moves a stop past the one shown before it (-1) or after it (1). Stops not shown now (all shipped or on hold) keep
// their place.
export function moveStop(stops, key, by) {
  const next = stops[stops.findIndex(s => s.key === key) + by];
  if (!next) return;
  const order = KEPT.order[KEPT.by].filter(k => k !== key);
  order.splice(order.indexOf(next.key) + (by > 0 ? 1 : 0), 0, key);
  KEPT.order[KEPT.by] = order;
  saveKept();
}

const WHY = {
  room: "no room left",
  weight: "over the weight limit",
  door: "too big for the door",
  size: "too big for the truck",
  between: "too big to go past the wheel wells",
  none: "no size entered",
  packed: "no room left",
  hand: "taken off by hand",
  behind: "left behind",
  new: "added since",
};
// "Short 4 items: no room left"; several reasons each say how many. left: the stop's own [{ it, why }].
function shortWords(left, truck) {
  const n = {};
  for (const { it, why } of left) {
    const w =
      why === "size" && !(it.l > 0 && it.w > 0 && it.h > 0)
        ? WHY.none
        : why === "weight" && goodWeight(it.weight) && it.weight > truck.maxLbs
          ? "too heavy for this truck"
          : WHY[why] || "without a place";
    n[w] = (n[w] || 0) + 1;
  }
  const all = Object.entries(n);
  return wordsFor(
    truck,
    `Short ${plural(left.length, "item", "items")}: ${all.map(([w, k]) => (all.length > 1 ? `${k} ${w}` : w)).join(", ")}`,
  );
}
const ARROW = { "-1": "M5 12l5-5 5 5", 1: "M5 8l5 5 5-5" };
export function stopsHtml(stops, left, truck) {
  return stops
    .map((s, k) => {
      const short = left.filter(x => s.its.includes(x.it)),
        btn = by => {
          const to = k + by,
            end = to < 0 || to >= stops.length;
          return `<button class="btn" type="button" data-tmove="${by}" data-tstop="${esc(s.key)}" aria-label="Move ${esc(s.name)} ${by < 0 ? "up" : "down"}, now stop ${k + 1} of ${stops.length}"${end ? " disabled" : ""}><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${ARROW[by]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
        };
      return `<li${short.length ? ` class="miss"` : ""}><i class="tkstop" style="background:${stopColor(k)}">${k + 1}</i><span><b>${esc(s.name)}</b><small>${esc(s.sub)}</small>${short.length ? `<small class="tkmiss">${shortWords(short, truck)}</small>` : ""}</span>${btn(-1)}${btn(1)}</li>`;
    })
    .join("");
}
