// Loading step by step (TP:5): one item at a time in the plan's order, where to get it and where to put it. It goes on
// with the plan it started with, kept on this phone (KEPT.loading in kept.js), so what is loaded never moves; a change
// from another phone is said, with an offer to start again with the new plan. What is loaded is ticked on the pick list,
// and after the last one Ship sends what is on this truck, and nothing else that is ticked.
// The sums and the words for a place are in steps.js; the page around it is truck-page.js.
import { LAYOUT } from "../../floorplan.js";
import { goodWeight, onFloor } from "../../model.js";
import { labelWords } from "../../storage.js";
import { $, esc, listWords, plural, toast } from "../base/dom.js";
import { TYPES } from "../base/items.js";
import { sameHeld } from "../../ourtrucks.js";
import { sideDoorOf } from "../../packer.js";
import { findAny } from "../base/item-lists.js";
import { placeText, whereText } from "../base/places.js";
import { persist } from "../data/saving.js";
import { changed } from "../data/redraw.js";
import { shipItems } from "../items/moves.js";
import { SLIPS, printSlips, slipsBtn } from "../lists/packing-slips.js";
import { isPicked, pickLoaded, renderPick, unpickLoaded } from "../lists/pick-list.js";
import { renderInHand } from "../scan/scan-sheet.js";
import { mayLoad } from "./axle-weights.js";
import {
  KEPT,
  OPEN,
  begun,
  behindOf,
  goneWhy,
  isBehind,
  isHeard,
  saveKept,
  setLoadingOpen,
  stepsNow,
  stopKey,
} from "./kept.js";
import { jobOf, leftHtml, leftReasons, nameHtml, shortName, sizeWords } from "./left-out.js";
import { HOLD_IT } from "./holding.js";
import { stopColor } from "./stops.js";
import { wordsFor } from "./van-words.js";
import { carryOver, putWords, sameStart, startOf, wayWords } from "./steps.js";

let on = false,
  shown = [], // the changes said on screen now, by key
  nowId, // the item to load on screen, and when it last changed by itself (another phone shipped the one that was)
  movedAt = -Infinity,
  pressing = false;
export const loadingOn = () => on;
function setOn(v) {
  on = v;
  setLoadingOpen(v);
}

// ---------- The plan it goes by ----------
const FACTS = ["code", "type", "l", "w", "h", "weight", "job", "customer", "unknown"];
const factsOf = it => Object.fromEntries(FACTS.filter(k => it[k] != null).map(k => [k, it[k]]));
// What a person chose for the plan, to tell when it was changed here since.
const setupOf = truck => ({
  truck,
  by: KEPT.by,
  order: KEPT.order[KEPT.by],
  stackOn: KEPT.stackOn,
  sideDoor: KEPT.sideDoor && !!sideDoorOf(truck),
  held: KEPT.held,
});
// P: planNow() in truck-page.js. The items' own facts are kept too: one shipped long ago is still in the drawing.
function planOf(P) {
  return {
    truck: P.truck,
    trucks: P.trucks,
    stops: P.several ? P.stops.map(({ key, name, who }) => ({ key, name, who })) : [],
    loads: P.loads.map((p, k) => {
      const { id, x, y, z, l, w, h, on, c, via } = p;
      return { id, x, y, z, l, w, h, on, c, via, n: k + 1, stop: P.stopAt.get(id), it: factsOf(findAny(id)) };
    }),
    left: P.left.map(({ it, why }) => ({ id: it.id, why, it: factsOf(it) })),
    held: P.held.map(it => it.id),
    setup: setupOf(P.truck),
    done: [],
    off: [], // loaded, but somewhere else than this plan has them (a new plan taken up part way)
    // Not found, or not going: { id, after: how many were loaded when it was left, was: it was ticked on the pick list }.
    behind: [],
    seen: [], // the changes already said
    ticks: {}, // what loading each item did to the pick list: { id: "added" or "ticked" }
  };
}
// Starts, or goes on where it was. A loading with nothing loaded yet has nothing to keep to: it takes the plan as it is.
export function startLoading(P) {
  if (!begun(KEPT.loading)) KEPT.loading = planOf(P);
  else if (isHeard()) {
    // Closed right after Loaded, next, the map may not have sent the tick, while this phone knows the item is loaded.
    for (const id of KEPT.loading.done) if (!goneWhy(id)) tick(KEPT.loading, id);
    listChanged();
  }
  nowId = undefined;
  setOn(true);
  saveKept();
}
export function stopLoading() {
  setOn(false);
}
export function forgetLoading() {
  const L = KEPT.loading;
  if (L) untick(L, [...L.done, ...L.off]);
  KEPT.loading = null;
  saveKept();
  listChanged();
}
// ---------- The pick list goes along ----------
function tick(L, id) {
  const did = pickLoaded(id);
  if (did) L.ticks = { [id]: did, ...L.ticks };
}
// Not on the truck after all: only what loading it here did is taken back, never a tick someone made by hand.
function untick(L, ids) {
  for (const id of ids) {
    unpickLoaded(id, L.ticks?.[id]);
    if (L.ticks) delete L.ticks[id];
  }
}
function listChanged() {
  persist();
  renderInHand();
  if (!$("#pick").hidden) renderPick();
}
// What Ship would send now: loaded here and able to go (shipItems leaves the rest, as for the pick list's Ship).
const toShip = L =>
  L.done.filter(id => {
    const it = findAny(id);
    return it && !goneWhy(id, L.done) && (it.rack || onFloor(it));
  });
// Not once something on the truck has shipped: a new plan is made of what is still to go, and would put others there.
const canStartAgain = (L, P) => P.loads.length > 0 && ![...L.done, ...L.off].some(id => goneWhy(id) === "shipped");
function startAgain(P) {
  const was = KEPT.loading,
    // Places set by hand stay as they are.
    loads = was.done.length && !KEPT.held ? sameStart(was.loads, { ...P.load, placed: P.loads }) : P.loads,
    next = planOf({ ...P, loads });
  KEPT.loading = { ...next, ...carryOver(was.loads, was.done, next.loads), ticks: was.ticks };
  // They stay behind. Back can't bring one back: it has no place in the new plan.
  KEPT.loading.behind = behindOf(was).map(b => ({ ...b, after: -1 }));
  untick(KEPT.loading, KEPT.loading.off);
  // What had to come off before and is still not where the plan has it.
  const here = new Set(KEPT.loading.done);
  KEPT.loading.off = [...new Set([...was.off, ...KEPT.loading.off])].filter(id => !here.has(id));
  saveKept();
  listChanged();
}
// The last thing pressed was Leave it behind: Back takes that back first.
const justLeft = L => (behindOf(L).at(-1)?.after === L.done.length ? L.behind.at(-1) : null);
const itemOf = p => findAny(p.id) || p.it;
// On the plan's page: "3 of 17 loaded", or "" when no loading was begun.
export function loadedWords() {
  const L = KEPT.loading;
  return begun(L) ? `${L.done.length} of ${stepsNow(L).steps.length} loaded` : "";
}

// ---------- What changed since it started ----------
const GONE = {
  shipped: "has shipped",
  off: "was taken off the pick list",
  lost: "isn't on the map any more",
  hold: "is on hold",
};
// Only what both have, in its order: a stop or an item that came or went is said by itself.
const sameOrder = (a, b) =>
  JSON.stringify(a.filter(x => b.includes(x))) === JSON.stringify(b.filter(x => a.includes(x)));
function sameSetup(L, P) {
  const now = setupOf(P.truck),
    was = L.setup,
    ticked = s => L.loads.filter(p => !goneWhy(p.id) && s.stackOn.includes(p.id)).map(p => p.id);
  return (
    JSON.stringify(was.truck) === JSON.stringify(now.truck) &&
    was.by === now.by &&
    !was.sideDoor === !now.sideDoor &&
    sameOrder(was.order, now.order) &&
    JSON.stringify(ticked(was)) === JSON.stringify(ticked(now)) &&
    sameHeld(
      was.held,
      now.held,
      [...L.loads, ...L.left].map(p => p.id).filter(id => !goneWhy(id)),
    )
  );
}
const resized = p => ["l", "w", "h", "weight"].some(k => (itemOf(p)[k] || 0) !== (p.it[k] || 0));
// [{ key, words }], in the plan's order. An item loaded and then shipped is what should happen: nothing to say.
function changesOf(L, P, { noPlace }) {
  if (!isHeard()) return [];
  const out = [],
    say = (id, what, words) => out.push({ key: `${id}:${what}`, words }),
    num = id => L.loads.find(p => p.id === id).n;
  if (L.off.length)
    say(
      L.off.join(),
      "takeoff",
      `${wordsFor(L.truck, "Take off the truck first")}, the plan has ${L.off.length === 1 ? "it" : "them"} somewhere else now: ${listWords(L.off.map(id => (findAny(id) ? shortName(findAny(id)) : "an item no longer on the map")))}`,
    );
  if (!sameSetup(L, P))
    say(
      JSON.stringify(setupOf(P.truck)),
      "setup",
      wordsFor(P.truck, "The truck, the stops, what is stacked or where items go was changed"),
    );
  for (const p of L.loads) {
    if (isBehind(L, p.id)) continue;
    const it = itemOf(p),
      why = goneWhy(p.id),
      done = L.done.includes(p.id);
    if (why && !(done && why === "shipped"))
      say(
        p.id,
        why,
        `${shortName(it)} ${OPEN && why === "off" ? "isn't in the plan any more" : GONE[why]}${done ? wordsFor(L.truck, ", and it is on the truck") : ""}`,
      );
    else if (!why && !done && resized(p)) say(p.id, `size${sizeWords(it)}`, `${shortName(it)} is now ${sizeWords(it)}`);
  }
  for (const p of L.loads)
    if (
      L.stops.length &&
      !goneWhy(p.id) &&
      !isBehind(L, p.id) &&
      stopKey[L.setup.by](itemOf(p)) !== L.stops[p.stop].key
    )
      say(
        p.id,
        `stop${stopKey[L.setup.by](itemOf(p))}`,
        `${shortName(itemOf(p))} is for another stop now, not ${L.stops[p.stop].name}`,
      );
  for (const p of L.left)
    if (!goneWhy(p.id) && resized(p))
      say(p.id, `size${sizeWords(itemOf(p))}`, `${shortName(itemOf(p))} is now ${sizeWords(itemOf(p))}`);
  for (const p of noPlace)
    say(
      p.id,
      "place",
      `${shortName(itemOf(p))} needs a place: ${p.on === null ? "others are loaded in front of where it was to go" : `it was to go on top of ${num(p.on)}`}`,
    );
  for (const it of newOnes(L, P))
    say(
      it.id,
      "new",
      `${shortName(it)} ${L.held.includes(it.id) ? "is off hold" : OPEN ? "is in the plan now" : "was added to the pick list"}`,
    );
  return out;
}
// Items that can go and weren't in the plan it started with, nor left out of it.
function newOnes(L, P) {
  const known = new Set([...L.loads, ...L.left].map(p => p.id));
  return P.going.filter(it => !known.has(it.id));
}
const MOST = 4; // changes named at once; the rest are counted
function newsHtml(news, again, truck) {
  const more = news.length - MOST;
  return `<b>The plan has changed</b><ul>${news
    .slice(0, MOST)
    .map(c => `<li>${esc(c.words)}.</li>`)
    .join(
      "",
    )}${more > 0 ? `<li>And ${plural(more, "more change", "more changes")}.</li>` : ""}</ul>${again ? "" : wordsFor(truck, "<p>Some of what is loaded has shipped, so this plan can't be made again around it. For an empty truck, stop loading and press Start over.</p>")}`;
}

// ---------- On screen ----------
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
const stopBadge = k => `<i class="tkstop" style="background:${stopColor(k)}">${k + 1}</i>`;
function stepHtml(L, p, steps) {
  const it = itemOf(p),
    way = wayWords(p, L.truck),
    under = p.on === null ? 0 : L.loads.find(q => q.id === p.on).n,
    from = startOf(steps),
    lines = [
      // Picked by hand or by scan: it isn't where the map has it any more.
      isPicked(p.id) ? ["Get it", "Already picked"] : ["Get it from", esc(placeText(it))],
      L.loads.some(q => q.via) && ["Go in by", p.via ? `<b class="tkvia">Side door</b>` : "Rear doors"],
      ["Put it", `<b>${putWords(p, L.truck, under)}</b>`, p === steps.find(q => q.x === from) && from > 0 && HOLD_IT],
      way && ["Which way", way],
      L.stops.length && ["Stop", `${stopBadge(p.stop)} ${esc(L.stops[p.stop].name)}`],
    ].filter(Boolean);
  return `<div class="tksthead"><u>${p.n}</u><span>${nameHtml(it)}<small>${esc(labelWords(it.code))} · ${sizeWords(it)}</small></span></div><dl class="tkstdl">${lines.map(([k, v, more]) => `<dt>${k}</dt><dd>${v}</dd>${more ? `<dd class="tkholdit">${more}.</dd>` : ""}`).join("")}</dl>`;
}
const withItems = steps => steps.map(p => ({ ...p, it: itemOf(p) }));
// What is on the truck as legWeights and holdingOf take it. loads: the items in loading order, each with its item, `it`.
export const tripOf = ({ truck, stops, loads }) => ({
  truck,
  placed: loads,
  items: loads.map(p => ({ id: p.id, weight: goodWeight(p.it.weight) ? p.it.weight : 0, stop: p.stop })),
  stops: stops.map((s, k) => k),
});
// What isn't on the truck: left out of the plan, on hold, and with no place in it (come too late, or a size changed).
function notOn(L, P, noPlace) {
  const behind = L.loads.filter(p => isBehind(L, p.id)).map(p => ({ ...p, why: "behind" })),
    out = [...L.left, ...behind].filter(x => !goneWhy(x.id) && findAny(x.id));
  return {
    left: out.filter(x => !resized(x)).map(x => ({ it: findAny(x.id), why: x.why })),
    held: P.held.filter(it => !L.done.includes(it.id)),
    late: [...noPlace.map(itemOf), ...newOnes(L, P), ...out.filter(resized).map(itemOf)],
  };
}
// The loading sheet of the plan being loaded by, for printSheet in truck-page.js: null when none was begun.
export function loadingSheet(P) {
  const L = KEPT.loading;
  if (!begun(L)) return null;
  const { steps, noPlace } = stepsNow(L),
    { left, held, late } = notOn(L, P, noPlace),
    lbs = steps.map(p => (goodWeight(itemOf(p).weight) ? itemOf(p).weight : 0));
  return {
    truck: L.truck,
    stops: L.stops.length ? L.stops : [{ key: "", name: "", who: "" }],
    byHand: !!L.setup.held,
    loads: withItems(steps).map(p => ({ ...p, under: p.on === null ? 0 : L.loads.find(q => q.id === p.on).n })),
    left: [
      ...(late.length ? [{ why: "No place in this plan", names: late.map(shortName) }] : []),
      ...leftReasons({ left, held, truck: L.truck }),
    ],
    totals: { lbs: lbs.reduce((a, b) => a + b, 0), noWeight: lbs.filter(n => !n).length },
  };
}
// After the last one: what isn't on the truck, as the plan's page says it, and what lost its place or came too late.
function endHtml(L, P, { steps, noPlace }, open) {
  const { left, held, late } = notOn(L, P, noPlace),
    out = left.length + late.length + held.length;
  return (
    `<h3>${steps.length === 1 ? "The one item is" : `All ${steps.length} items are`} loaded</h3>` +
    (out
      ? `<h4>${wordsFor(L.truck, "Not on this truck")} <em>${out}</em></h4><ul class="ctlist">${late.map(it => `<li class="miss"><span>${nameHtml(it)}<small>${esc(labelWords(it.code))} · no place in this plan</small></span></li>`).join("")}${leftHtml({ left, held, truck: L.truck, trucks: L.trucks, open })}</ul>`
      : `<p>Everything ${OPEN ? "in the plan" : "on the pick list"} that can go is ${wordsFor(L.truck, "on the truck")}.</p>`)
  );
}
// Draws the steps and hands back what the drawing shows, or null when there is nothing left to load or loaded: every
// item is gone. P: the plan as it would be now. open: the left-out groups showing their items.
export function renderLoading(P, open) {
  const L = KEPT.loading,
    S = stepsNow(L),
    { steps, now } = S;
  if (!steps.length) return null;
  const k = L.done.length,
    next = steps[k + 1],
    last = L.loads.at(-1).n,
    changes = changesOf(L, P, S);
  // One that is no longer so is forgotten: should it happen again, it is said again.
  if (isHeard()) L.seen = L.seen.filter(key => changes.some(c => c.key === key));
  const news = changes.filter(c => !L.seen.includes(c.key));
  shown = news.map(c => c.key);
  saveKept();
  $("#tkSub").textContent = L.truck.name + (L.stops.length ? ` · ${plural(L.stops.length, "stop", "stops")}` : "");
  $("#tkProgN").textContent = now ? `${now.n} of ${last}` : "All loaded";
  $("#tkProgBar").style.width = `${((100 * k) / steps.length).toFixed(1)}%`;
  const inNews = $("#tkNews").contains(document.activeElement);
  $("#tkNews").hidden = !news.length;
  const again = canStartAgain(L, P);
  put("#tkNewsSay", news.length ? newsHtml(news, again || !P.loads.length, L.truck) : "");
  $("#tkAgain").hidden = !again || shown.every(key => key.endsWith(":takeoff"));
  if (nowId !== undefined && !pressing && nowId !== (now?.id ?? null)) movedAt = performance.now();
  nowId = now?.id ?? null;
  const show = $("#tkStep").contains(document.activeElement) && document.activeElement.dataset.tshow;
  put("#tkStep", now ? stepHtml(L, now, steps) : endHtml(L, P, S, open));
  if (show) ($(`#tkStep [data-tshow="${show}"]`) || $("#tkEnd")).focus({ preventScroll: true });
  const foot = $("#tkFoot").contains(document.activeElement);
  const left = justLeft(L),
    lastShipped = k > 0 && goneWhy(L.done[k - 1]) === "shipped"; // that one can't come off the truck here
  $("#tkBack").disabled = left ? !now && lastShipped : !k || lastShipped;
  $("#tkNext").hidden = $("#tkLeave").hidden = !now;
  $("#tkEnd").hidden = !!now;
  const go = now ? 0 : toShip(L).length,
    docks = LAYOUT.filter(o => o.kind === "dock").length;
  $("#tkShip").hidden = !go || !docks;
  // This truck's slips, right after its Ship: in Back's place, which can't be pressed then, and clear of the message with Undo.
  const slips =
    !now && !go && $("#tkBack").disabled && !!SLIPS?.recs.some(r => r.items.some(row => L.done.includes(row.id)));
  $("#tkSlips").hidden = !slips;
  $("#tkBack").hidden = slips;
  if (slips) $("#tkSlips").textContent = slipsBtn();
  $("#tkEnd").classList.toggle("go", $("#tkShip").hidden && !slips); // one main button at a time
  put("#tkDock", Array.from({ length: docks }, (_, d) => `<option value="${d + 1}">Dock ${d + 1}</option>`).join(""));
  $("#tkShipGo").textContent = `Ship ${plural(go, "item", "items")}`;
  const leftIt = left && findAny(left.id);
  $("#tkThen").textContent =
    leftIt && !$("#tkBack").disabled
      ? `Left behind: ${shortName(leftIt)}. Back brings it back.${go ? " What is loaded is ticked on the pick list." : ""}`
      : !now
        ? go
          ? docks
            ? "They are ticked on the pick list. Not leaving yet? Close, and ship from the pick list later."
            : "Nothing is shipped yet: ship from the pick list as usual."
          : steps.some(p => goneWhy(p.id) === "shipped")
            ? `Shipped. The packing slips are ${slips ? "also " : ""}at the top of the pick list.`
            : ""
        : next
          ? `Next: ${next.n} · ${jobOf(itemOf(next))} ${TYPES[itemOf(next).type].name.toLowerCase()}, ${isPicked(next.id) ? "already picked" : `from ${whereText(itemOf(next))}`}`
          : "This is the last one.";
  // A button that went from under the cursor hands it to the one to press next.
  const lost = !document.activeElement?.checkVisibility() || document.activeElement.disabled;
  if ((inNews || foot) && (lost || document.activeElement === document.body)) focusNext();
  const isDone = new Set(L.done);
  return {
    truck: L.truck,
    picked: now?.id ?? null,
    // What isn't loaded yet is drawn as an outline.
    loads: steps.map(p => ({ ...p, type: p.it.type, now: p === now, later: p !== now && !isDone.has(p.id) })),
  };
}
export const focusNext = () =>
  $(KEPT.loading && $("#tkNext").hidden ? "#tkEnd" : "#tkNext").focus({ preventScroll: true });

// Taps. planNow: the plan as it would be now; draw: draws the page again; stop: back to the plan. Called by wireTruck.
export function wireLoading({ planNow, draw, stop }) {
  let pressed = 0;
  // Another phone shipped the item just as a finger came down: the press was meant for that one, not the next.
  const justMoved = () => performance.now() - movedAt < 700;
  // Pressed twice by a gloved finger, it counts once: the second would pass over an item.
  const once = f => () => {
    if (performance.now() - pressed < 350) return;
    pressed = performance.now();
    f();
    pressing = true;
    draw();
    pressing = false;
  };
  $("#tkNext").addEventListener(
    "click",
    once(() => {
      const L = KEPT.loading,
        { now } = stepsNow(L);
      if (!now || justMoved()) return;
      L.done.push(now.id);
      L.off = L.off.filter(id => id !== now.id); // taken off, and in its new place now
      tick(L, now.id);
      listChanged();
    }),
  );
  $("#tkBack").addEventListener(
    "click",
    once(() => {
      const L = KEPT.loading,
        left = justLeft(L);
      if (left) {
        L.behind.pop();
        if (left.was) pickLoaded(left.id);
      } else untick(L, [L.done.pop()]);
      listChanged();
    }),
  );
  // Its tick goes too, or Ship on the pick list would send it.
  $("#tkLeave").addEventListener(
    "click",
    once(() => {
      const L = KEPT.loading,
        { now } = stepsNow(L);
      if (!now || justMoved()) return;
      L.behind = [...behindOf(L), { id: now.id, after: L.done.length, was: isPicked(now.id) }];
      unpickLoaded(now.id, "ticked");
      listChanged();
    }),
  );
  $("#tkAgain").addEventListener(
    "click",
    once(() => {
      const P = planNow();
      if (mayLoad(P)) startAgain(P);
    }),
  );
  $("#tkKeepOn").addEventListener(
    "click",
    once(() => {
      const L = KEPT.loading;
      L.seen.push(...shown);
      // Said and read: they are off, or stay where they are on purpose.
      if (shown.some(key => key.endsWith(":takeoff"))) L.off = [];
    }),
  );
  // Never the same press as the last Loaded, next. Only this truck's items go: the list may hold another truck's too.
  $("#tkShipGo").addEventListener("click", () => {
    if (performance.now() - pressed < 700 || justMoved()) return;
    pressed = performance.now();
    const dock = +$("#tkDock").value,
      moved = shipItems(toShip(KEPT.loading), dock);
    if (!moved.length) return;
    changed();
    toast(`Shipped ${plural(moved.length, "item", "items")} from Dock ${dock}.`, { undo: true });
    focusNext();
  });
  // Not on the second tap of a double one.
  $("#tkSlips").addEventListener("click", () => performance.now() - pressed > 700 && SLIPS && printSlips(SLIPS.recs));
  $("#tkEnd").addEventListener("click", () => performance.now() - pressed > 350 && !justMoved() && stop());
  $("#tkStop").addEventListener("click", stop);
}
