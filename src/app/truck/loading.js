// Loading step by step (TP:5): one item at a time in the plan's order, where to get it and where to put it. It goes on
// with the plan it started with, kept on this phone (KEPT.loading in kept.js), so what is loaded never moves; a change
// from another phone is said, with an offer to start again with the new plan. Nothing here ticks the pick list or ships.
// The sums and the words for a place are in steps.js; the page around it is truck-page.js.
import { onHold } from "../../model.js";
import { labelWords } from "../../storage.js";
import { $, esc, listWords, plural } from "../base/dom.js";
import { TYPES } from "../base/items.js";
import { findAny } from "../base/item-lists.js";
import { placeText, whereText } from "../base/places.js";
import { PL } from "../lists/pick-list.js";
import { KEPT, isHeard, saveKept, setLoadingOpen } from "./kept.js";
import { jobOf, leftHtml, nameHtml, shortName, sizeWords } from "./left-out.js";
import { stopColor } from "./stops.js";
import { carryOver, putWords, stepsOf, wayWords } from "./steps.js";

let on = false,
  shown = []; // the changes said on screen now, by key
export const loadingOn = () => on;
function setOn(v) {
  on = v;
  setLoadingOpen(v);
}

// ---------- The plan it goes by ----------
const FACTS = ["code", "type", "l", "w", "h", "weight", "job", "customer", "unknown"];
const factsOf = it => Object.fromEntries(FACTS.filter(k => it[k] != null).map(k => [k, it[k]]));
// What a person chose for the plan, to tell when it was changed here since.
const setupOf = truck => ({ truck, by: KEPT.by, order: KEPT.order[KEPT.by], stackOn: KEPT.stackOn });
// P: planNow() in truck-page.js. The items' own facts are kept too: one shipped long ago is still in the drawing.
function planOf(P) {
  return {
    truck: P.truck,
    trucks: P.trucks,
    stops: P.several ? P.stops.map(s => s.name) : [],
    loads: P.loads.map((p, k) => {
      const { id, x, y, z, l, w, h, on, c } = p;
      return { id, x, y, z, l, w, h, on, c, n: k + 1, stop: P.stopAt.get(id), it: factsOf(findAny(id)) };
    }),
    left: P.left.map(({ it, why }) => ({ id: it.id, why })),
    held: P.held.map(it => it.id),
    setup: setupOf(P.truck),
    done: [],
    off: [], // loaded, but somewhere else than this plan has them (a new plan taken up part way)
    seen: [], // the changes already said
  };
}
// Starts, or goes on where it was. A loading with nothing loaded yet has nothing to keep to: it takes the plan as it is.
export function startLoading(P) {
  if (!KEPT.loading?.done.length) KEPT.loading = planOf(P);
  setOn(true);
  saveKept();
}
export function stopLoading() {
  setOn(false);
}
export function forgetLoading() {
  KEPT.loading = null;
  saveKept();
}
function startAgain(P) {
  const was = KEPT.loading,
    next = planOf(P);
  KEPT.loading = { ...next, ...carryOver(was.loads, was.done, next.loads) };
  // What had to come off before and is still not where the plan has it.
  const here = new Set([...KEPT.loading.done]);
  KEPT.loading.off = [...new Set([...was.off, ...KEPT.loading.off])].filter(id => !here.has(id) && !shippedOff(id));
  saveKept();
}
const shippedOff = id => !!findAny(id)?.shippedAt;

// Why an item can't be loaded now, or "". Until the pick list has come in nothing is known to be gone (standard 44).
function goneWhy(id) {
  if (!isHeard()) return "";
  const it = findAny(id);
  if (it?.shippedAt) return "shipped";
  if (!PL.ids.includes(id)) return "off";
  if (!it) return "lost";
  return onHold(it) ? "hold" : "";
}
const itemOf = p => findAny(p.id) || p.it;
const stepsNow = L => stepsOf(L.loads, L.done, id => !!goneWhy(id));
// On the plan's page: "3 of 17 loaded", or "" when no loading was begun.
export function loadedWords() {
  const L = KEPT.loading;
  return L?.done.length ? `${L.done.length} of ${stepsNow(L).steps.length} loaded` : "";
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
    sameOrder(was.order, now.order) &&
    JSON.stringify(ticked(was)) === JSON.stringify(ticked(now))
  );
}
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
      `Take off the truck first, the plan has ${L.off.length === 1 ? "it" : "them"} somewhere else now: ${listWords(L.off.map(id => (findAny(id) ? shortName(findAny(id)) : "an item no longer on the map")))}`,
    );
  if (!sameSetup(L, P))
    say(JSON.stringify(setupOf(P.truck)), "setup", "The truck, the stops or what is stacked was changed on this phone");
  for (const p of L.loads) {
    const it = itemOf(p),
      why = goneWhy(p.id),
      done = L.done.includes(p.id);
    if (why && !(done && why === "shipped"))
      say(p.id, why, `${shortName(it)} ${GONE[why]}${done ? ", and it is on the truck" : ""}`);
    else if (!why && !done && ["l", "w", "h", "weight"].some(k => (it[k] || 0) !== (p.it[k] || 0)))
      say(p.id, `size${sizeWords(it)}`, `${shortName(it)} is now ${sizeWords(it)}`);
  }
  for (const p of noPlace)
    say(
      p.id,
      "place",
      `${shortName(itemOf(p))} needs a place: ${p.on === null ? "others are loaded in front of where it was to go" : `it was to go on top of ${num(p.on)}`}`,
    );
  for (const it of newOnes(L, P))
    say(it.id, "new", `${shortName(it)} ${L.held.includes(it.id) ? "is off hold" : "was added to the pick list"}`);
  return out;
}
// Items that can go and weren't in the plan it started with, nor left out of it.
function newOnes(L, P) {
  const known = new Set([...L.loads, ...L.left].map(p => p.id));
  return P.going.filter(it => !known.has(it.id));
}
const MOST = 4; // changes named at once; the rest are counted
function newsHtml(news) {
  const more = news.length - MOST;
  return `<b>The plan has changed</b><ul>${news
    .slice(0, MOST)
    .map(c => `<li>${esc(c.words)}.</li>`)
    .join("")}${more > 0 ? `<li>And ${plural(more, "more change", "more changes")}.</li>` : ""}</ul>`;
}

// ---------- On screen ----------
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
const stopBadge = k => `<i class="tkstop" style="background:${stopColor(k)}">${k + 1}</i>`;
function stepHtml(L, p) {
  const it = itemOf(p),
    way = wayWords(p),
    under = p.on === null ? 0 : L.loads.find(q => q.id === p.on).n,
    lines = [
      ["Get it from", esc(placeText(it))],
      ["Put it", `<b>${putWords(p, L.truck, under)}</b>`],
      way && ["Which way", way],
      L.stops.length && ["Stop", `${stopBadge(p.stop)} ${esc(L.stops[p.stop])}`],
    ].filter(Boolean);
  return `<div class="tksthead"><u>${p.n}</u><span>${nameHtml(it)}<small>${esc(labelWords(it.code))} · ${sizeWords(it)}</small></span></div><dl class="tkstdl">${lines.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
// After the last one: what isn't on the truck, as the plan's page says it, and what lost its place or came too late.
function endHtml(L, P, { steps, noPlace }, open) {
  const left = L.left.filter(x => !goneWhy(x.id) && findAny(x.id)).map(x => ({ it: findAny(x.id), why: x.why })),
    late = [...noPlace.map(itemOf), ...newOnes(L, P)],
    out = left.length + late.length + P.held.length;
  return (
    `<h3>${steps.length === 1 ? "The one item is" : `All ${steps.length} items are`} loaded</h3>` +
    (out
      ? `<h4>Not on this truck <em>${out}</em></h4><ul class="ctlist">${late.map(it => `<li class="miss"><span>${nameHtml(it)}<small>${esc(labelWords(it.code))} · no place in this plan</small></span></li>`).join("")}${leftHtml({ left, held: P.held, truck: L.truck, trucks: L.trucks, open })}</ul>`
      : `<p>Everything on the pick list that can go is on the truck.</p>`)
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
  put("#tkNewsSay", news.length ? newsHtml(news) : "");
  $("#tkAgain").hidden = !P.loads.length || shown.every(key => key.endsWith(":takeoff"));
  put("#tkStep", now ? stepHtml(L, now) : endHtml(L, P, S, open));
  const foot = $("#tkFoot").contains(document.activeElement);
  $("#tkBack").disabled = !k;
  $("#tkNext").hidden = !now;
  $("#tkEnd").hidden = !!now;
  $("#tkThen").textContent = !now
    ? "Nothing is shipped yet: ship from the pick list as usual."
    : next
      ? `Next: ${next.n} · ${jobOf(itemOf(next))} ${TYPES[itemOf(next).type].name.toLowerCase()}, from ${whereText(itemOf(next))}`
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
  // Pressed twice by a gloved finger, it counts once: the second would pass over an item.
  const once = f => () => {
    if (performance.now() - pressed < 350) return;
    pressed = performance.now();
    f();
    draw();
  };
  $("#tkNext").addEventListener(
    "click",
    once(() => {
      const { now } = stepsNow(KEPT.loading);
      if (now) KEPT.loading.done.push(now.id);
    }),
  );
  $("#tkBack").addEventListener(
    "click",
    once(() => KEPT.loading.done.pop()),
  );
  $("#tkAgain").addEventListener(
    "click",
    once(() => startAgain(planNow())),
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
  $("#tkEnd").addEventListener("click", () => performance.now() - pressed > 350 && stop());
  $("#tkStop").addEventListener("click", stop);
}
