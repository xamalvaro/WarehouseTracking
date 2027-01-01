// Send to driver (DR:1, ADR 0032): a saved plan's link for its driver, as a code to point a camera at or a link to
// text, and This trip: what the driver pressed at each stop, live, with Mark not done for a wrong press (DR:2). The sums are src/trips.js; the driver's own page is
// src/driver/. It is about the saved plan open on the page (OPEN), whose items may have shipped by now.
import {
  CUSTOMER_EMAILS,
  STOP_NAME_MAX,
  allDone,
  doneCount,
  doneTime,
  emailedNow,
  lateWords,
  leftOut,
  linkEnds,
  linkWorks,
  loadedStops,
  markOf,
  nextStops,
  notShipped,
  planChanged,
  stoppedWords,
  whyWords,
} from "../../trips.js";
import { atWords, timeWords } from "../../dates.js";
import * as Sync from "../../sync.js";
import { $, esc, listWords, plural, toast } from "../base/dom.js";
import { COMPANY } from "../base/company-now.js";
import { findAny } from "../base/item-lists.js";
import { qrSvg } from "../scan/print-labels.js";
import { OPEN } from "./kept.js";
import { panelOpen, showPanel } from "./panels.js";
import { planSaved } from "./plans.js";
import { stopColor } from "./stops.js";

let plan = "", // the saved plan listened to
  trips = null, // its trips, newest first; null until heard
  refused = false,
  busy = false, // a link is being made or turned off, or a stop marked not done
  asked = null, // the stop Mark not done was pressed for: { id: its trip's, k, at: when it was marked, as shown, told: toldWords as shown, again }
  stopListening = null,
  page = { planNow: () => null, draw: () => {} };

export function leaveTrip() {
  stopListening?.();
  stopListening = null;
  plan = "";
  trips = null;
  refused = false;
  asked = null;
}
function follow(id) {
  if (id === plan) return;
  leaveTrip();
  if (!id) return;
  plan = id;
  stopListening = Sync.listenTrips(id, l => {
    refused = !l;
    trips = l || [];
    page.draw();
  });
}
const last = () => trips?.[0] || null;
export const linkOn = () => !!last() && linkWorks(last());
// Nobody can say yet whether a driver has a link: the database hasn't answered.
export const linkUnknown = () => !!plan && !trips;

// ---------- What would be sent ----------
const whereIs = id => {
  const it = findAny(id);
  return !it ? "gone" : it.shippedAt ? "shipped" : "here";
};
const onTruck = P => loadedStops(P.stops, new Set(P.loads.map(p => p.id)));
const toSend = P => nextStops(onTruck(P), trips || [], whereIs);
// What the driver's link has that didn't ship with the truck: how many items, and at which stops. "" when nothing.
function shortWords() {
  const short = notShipped(trips, whereIs),
    n = short.reduce((a, s) => a + s.items.length, 0);
  return n
    ? `${plural(n, "item", "items")} on the driver's link ${n === 1 ? "hasn't" : "haven't"} shipped (${listWords(short.map(s => s.name))})`
    : "";
}
// The driver's link isn't what a new one would be.
const isOld = P =>
  leftOut(onTruck(P), trips, whereIs).length > 0 || planChanged(onTruck(P), trips, whereIs) || !!shortWords();
const linkOf = id => `${location.origin}/driver/#${id}`;

// ---------- The button and its panel ----------
const undoBtn = (t, s, k) =>
  `<button class="btn" type="button" data-tundo="${esc(t.id)}/${k}" aria-label="Mark ${esc(s.name)} not done">Mark not done</button>`;
function stopRow(t, s, k, no) {
  const m = markOf(t, k),
    [cls, words] =
      m.done !== null
        ? ["ok", `Done ${timeWords(doneTime(m, t.made))}`]
        : m.late
          ? ["late", lateWords(m.late)]
          : ["notyet", "Not yet"],
    sub = m.done === null && m.late ? `${whyWords(m.late)} · said ${timeWords(m.at)}` : plural(s.n, "item", "items");
  return `<li><i class="tkstop" style="background:${stopColor(no)}">${no + 1}</i><span>${esc(s.name)}<small>${esc(sub)}</small></span><b class="${cls}">${words}</b>${m.done !== null ? undoBtn(t, s, k) : ""}</li>`;
}
// Each stop's number and colour are the plan's, as on the drawing (a new link leaves out stops done already). Once some
// have shipped and left the plan: their places in the trip.
function numbersOf(t, P) {
  const at = t.stops.map(s => P.stops.findIndex(x => x.name.slice(0, STOP_NAME_MAX) === s.name));
  return at.includes(-1) ? t.stops.map((s, k) => k) : at;
}
// Stops done with an earlier link of this plan aren't in the newest one: they are listed first.
const earlierRows = () =>
  trips
    .slice(1)
    .reverse()
    .flatMap(t => t.stops.map((s, k) => ({ s, m: markOf(t, k), t, k })).filter(x => x.m.done !== null))
    .map(
      ({ s, m, t, k }) =>
        `<li><span>${esc(s.name)}<small>With an earlier link</small></span><b class="ok">Done ${timeWords(doneTime(m, t.made))}</b>${undoBtn(t, s, k)}</li>`,
    );
function sayWords(t, P, works) {
  if (!works) return stoppedWords(t);
  const back = leftOut(onTruck(P), trips, whereIs).map(s => esc(s.name)),
    news = back.length
      ? `<b>${listWords(back)} ${back.length === 1 ? "is" : "are"} left to do again. The driver's link doesn't have ${back.length === 1 ? "it" : "them"}: make a new one.</b> `
      : planChanged(onTruck(P), trips, whereIs)
        ? "<b>The plan has changed. The driver still has the stops from before.</b> "
        : shortWords()
          ? `<b>${esc(shortWords())}. If the truck has left, ${toSend(P).length ? "make a new link" : "turn off the link: it has nothing else to deliver"}.</b> `
          : "";
  return `${news}The driver points their camera at this, or you text them the link. It works until ${timeWords(linkEnds(t))}.`;
}
// The question Mark not done asks, about the stop as it was shown (standard 24). A stop no longer done has nothing to ask.
const askedStop = () => {
  const t = asked && trips?.find(x => x.id === asked.id);
  return t ? { t, name: t.stops[asked.k].name, m: markOf(t, asked.k) } : null;
};
// Whose customers were emailed that it is there, and what they get now (DR:3). "" when nobody was.
function toldWords(t, k) {
  const all = emailedNow(t, k),
    names = l => listWords(l.map(c => esc(c.name))),
    more = all.filter(c => c.more),
    full = all.filter(c => !c.more);
  if (!all.length) return "";
  return [
    `${names(all)} ${all.length === 1 ? "was" : "were"} emailed ${atWords(Math.min(...all.map(c => c.at)))}.`,
    more.length && `${full.length ? names(more) : "They"} get an email saying it was a mistake.`,
    full.length && `${names(full)} had ${CUSTOMER_EMAILS} emails about this stop and get no more: call them.`,
  ]
    .filter(Boolean)
    .join(" ");
}
const AGAIN = {
  driver: a => `The driver changed it since you were asked: done ${timeWords(doneTime(a.m, a.t.made))}.`,
  told: () => "This changed since you were asked.",
};
function drawAsked(put) {
  let a = askedStop();
  if (asked && !busy && a?.m.done == null) {
    if (a) toast(`${a.name} isn't marked done any more.`);
    a = asked = null;
  }
  $("#tkTripAsk").hidden = !a;
  if (!a || busy) return;
  const told = toldWords(a.t, asked.k);
  const sees = a.t === last() && linkWorks({ ...a.t, doneAt: null });
  put("#tkTripAskH", `Mark ${esc(a.name)} not done?`);
  put(
    "#tkTripAskSay",
    `${asked.again ? `<b>${AGAIN[asked.again](a)}</b> ` : ""}${told && told + " "}${
      sees
        ? told
          ? ""
          : "The driver sees it as a stop left to do."
        : "The driver's link doesn't show this stop any more. To send it again, make a new link."
    }`,
  );
}
// P: the plan on the page. Called by renderTruck, after the plans are drawn.
export function renderTrip(P, put) {
  follow(OPEN && !OPEN.gone ? OPEN.id : "");
  const t = last(),
    btn = $("#tkTripBtn");
  btn.hidden = !t && !P.loads.length;
  btn.setAttribute("aria-disabled", String(busy));
  put(
    "#tkTripBtn",
    busy ? "One moment…" : t ? `Driver <em>${doneCount(t)} of ${t.stops.length} done</em>` : "Send to driver",
  );
  if (panelOpen() !== "#tkTrip") return;
  if (!t) return showPanel(null);
  const works = linkWorks(t),
    no = numbersOf(t, P),
    on = document.activeElement;
  put("#tkTripSay", sayWords(t, P, works));
  put("#tkTripQr", works ? qrSvg(linkOf(t.id)) : "");
  $("#tkTripShare").hidden = $("#tkTripOff").hidden = !works;
  $("#tkTripNew").hidden = !toSend(P).length || (works && !isOld(P));
  put("#tkTripStops", [...earlierRows(), ...t.stops.map((s, k) => stopRow(t, s, k, no[k]))].join(""));
  drawAsked(put);
  // Drawn again because the driver pressed something: the cursor stays on the button it was on (standard 23).
  if (on.dataset.tundo && !on.isConnected)
    ($(`[data-tundo="${CSS.escape(on.dataset.tundo)}"]`) || $("#tkTripH")).focus({ preventScroll: true });
  if ($("#tkTrip").contains(on) && !on.checkVisibility()) $("#tkTripH").focus({ preventScroll: true });
}

// ---------- Making it, turning it off ----------
// go: what to ask the database for. Only one at a time; what fails is said.
async function ask(go, failed) {
  busy = true;
  page.draw();
  try {
    await go();
    return true;
  } catch (e) {
    // What the driver changed first is for now; what wasn't saved stays until it is closed.
    if (e?.message === "done-since")
      toast("The driver just marked a stop done. Look at the list, then make the new link.");
    else if (e?.message === "undone-since")
      toast("A stop was just marked not done. Look at the list, then make the new link.");
    else
      toast(
        `${failed}. ${e?.code === "permission-denied" ? "Reload the page, then try again." : "Check the connection and try again."}`,
        { stay: true },
      );
    return false;
  } finally {
    busy = false;
    page.draw();
  }
}
async function makeLink() {
  if (busy) return;
  if (!navigator.onLine)
    return toast(
      "You're offline. A link needs signal, or the driver couldn't open it. Try again once you're connected.",
    );
  if (!planSaved()) return toast("Save the plan first, then send it to the driver.");
  if (refused) return toast("Links for drivers aren't switched on for this map yet.");
  // Without what was on a stop, one done already could be sent again.
  if (!trips || trips.some(t => !t.items)) return toast("Still loading. Try again in a moment.");
  const stops = toSend(page.planNow()),
    old = last();
  if (!stops.length) return toast("Every stop of this plan is done already.");
  const done = old && !allDone(old) ? old.stops.filter((s, k) => markOf(old, k).done !== null).map(s => s.name) : [],
    words = [
      linkOn() && "The link the driver has stops working.",
      done.length &&
        `${listWords(done)} ${done.length === 1 ? "is" : "are"} done already, so the new one leaves ${done.length === 1 ? "it" : "them"} out.`,
      shortWords() && `${shortWords()}: left out too.`,
    ].filter(Boolean);
  if (words.length && !confirm(`Make a new link? ${words.join(" ")}`)) return;
  const { id, name } = OPEN,
    seen = trips.flatMap(t => t.stops.flatMap((s, k) => (markOf(t, k).done !== null ? [`${t.id}/${k}`] : [])));
  if (
    await ask(
      () => Sync.sendTrip({ plan: id, name, company: COMPANY.name, theme: COMPANY.theme, stops, seen }),
      "The link couldn't be made",
    )
  )
    openTrip(id);
}
// Shows the panel once the trip has come in, if its plan is still the one on the page.
export function openTrip(id, tries = 20) {
  if (OPEN?.id !== id || $("#truck").hidden) return;
  if (!linkOn()) return void (tries && setTimeout(() => openTrip(id, tries - 1), 100));
  showPanel("#tkTrip");
  page.draw();
}
async function turnOff() {
  if (busy) return;
  if (!navigator.onLine) return toast("You're offline, so the link still works. Turn it off once you're connected.");
  const left = last().stops.length - doneCount(last());
  if (
    !confirm(
      `Turn off this link? The driver can't open it any more${left ? `, and ${plural(left, "stop isn't", "stops aren't")} done yet` : ""}.`,
    )
  )
    return;
  const ids = trips.filter(t => !t.off).map(t => t.id);
  if (await ask(() => Sync.turnOffTrips(ids), "The link couldn't be turned off")) toast("The link is turned off.");
}
// Mark not done asks first; then only what was shown is changed.
function askNotDone(id, k) {
  if (busy) return;
  const t = trips.find(t => t.id === id);
  asked = { id, k, at: markOf(t, k).at, told: toldWords(t, k) };
  page.draw();
  $("#tkTripAskH").focus({ preventScroll: true });
  $("#tkTripAsk").scrollIntoView({ block: "nearest" });
}
function closeAsked(was = asked) {
  asked = null;
  page.draw();
  ($(`[data-tundo="${CSS.escape(`${was.id}/${was.k}`)}"]`) || $("#tkTripH")).focus({ preventScroll: true });
}
async function notDone() {
  if (busy || !asked) return;
  if (!navigator.onLine)
    return toast("You're offline. Marking a stop not done needs a connection. Try again once you're connected.");
  const was = asked,
    { name, m } = askedStop();
  // Pressed again since this was drawn: asked again, about what is there now.
  if (m.at !== was.at) return askAgain();
  // Emailed since: what pressing does isn't what the question said (standard 24).
  if (toldWords(askedStop().t, was.k) !== was.told) return askAgain("told");
  let since = false;
  const mark = async () => {
    try {
      await Sync.markNotDone(was.id, was.k, was.at);
      asked = null;
    } catch (e) {
      if (e?.message !== "changed-since") throw e;
      since = true;
    }
  };
  if (!(await ask(mark, `${name} is still marked done`))) return;
  if (since) return askAgain();
  if (panelOpen() === "#tkTrip") closeAsked(was);
  toast(`${name} is marked not done.`);
}
function askAgain(again = "driver") {
  const a = askedStop();
  if (a) asked = { ...asked, at: a.m.at, told: toldWords(a.t, asked.k), again };
  page.draw();
  $("#tkTripAsk").scrollIntoView({ block: "nearest" });
}
async function share() {
  const url = linkOf(last().id);
  if (navigator.share) {
    try {
      return await navigator.share({ title: `${COMPANY.name}: ${OPEN.name}`, url });
    } catch (e) {
      if (e.name === "AbortError") return; // closed without picking anyone
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied. Paste it in a text to the driver.");
  } catch (e) {
    toast("The link couldn't be copied. Let the driver point their camera at the code.");
  }
}

// Taps. planNow: the plan on the page; draw: draws the page again. Called by wireTruck.
export function wireTrip(to) {
  page = to;
  $("#tkTripBtn").addEventListener("click", () => {
    if (!last()) return makeLink();
    asked = null;
    showPanel(panelOpen() === "#tkTrip" ? null : "#tkTrip");
    page.draw();
  });
  $("#tkTripNew").addEventListener("click", makeLink);
  $("#tkTripOff").addEventListener("click", turnOff);
  $("#tkTripShare").addEventListener("click", share);
  $("#tkTripStops").addEventListener("click", e => {
    const [id, k] = e.target.closest("[data-tundo]")?.dataset.tundo.split("/") || [];
    if (id) askNotDone(id, +k);
  });
  $("#tkTripAskGo").addEventListener("click", notDone);
  $("#tkTripAskNo").addEventListener("click", () => closeAsked());
}
