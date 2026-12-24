// Send to driver (DR:1, ADR 0032): a saved plan's link for its driver, as a code to point a camera at or a link to
// text, and This trip: what the driver pressed at each stop, live. The sums are src/trips.js; the driver's own page is
// src/driver/. It is about the saved plan open on the page (OPEN), whose items may have shipped by now.
import {
  STOP_NAME_MAX,
  allDone,
  doneCount,
  doneTime,
  lateWords,
  linkEnds,
  linkWorks,
  loadedStops,
  markOf,
  nextStops,
  planChanged,
  stoppedWords,
  whyWords,
} from "../../trips.js";
import { timeWords } from "../../dates.js";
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
  busy = false, // a link is being made or turned off
  stopListening = null,
  page = { planNow: () => null, draw: () => {} };

export function leaveTrip() {
  stopListening?.();
  stopListening = null;
  plan = "";
  trips = null;
  refused = false;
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
const linkOf = id => `${location.origin}/driver/#${id}`;

// ---------- The button and its panel ----------
function stopRow(t, s, k, no) {
  const m = markOf(t, k),
    [cls, words] =
      m.done !== null
        ? ["ok", `Done ${timeWords(doneTime(m, t.made))}`]
        : m.late
          ? ["late", lateWords(m.late)]
          : ["notyet", "Not yet"],
    sub = m.done === null && m.late ? `${whyWords(m.late)} · said ${timeWords(m.at)}` : plural(s.n, "item", "items");
  return `<li><i class="tkstop" style="background:${stopColor(no)}">${no + 1}</i><span>${esc(s.name)}<small>${esc(sub)}</small></span><b class="${cls}">${words}</b></li>`;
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
    .flatMap(t => t.stops.map((s, k) => ({ s, m: markOf(t, k), t })).filter(x => x.m.done !== null))
    .map(
      ({ s, m, t }) =>
        `<li><span>${esc(s.name)}<small>With an earlier link</small></span><b class="ok">Done ${timeWords(doneTime(m, t.made))}</b></li>`,
    );
function sayWords(t, P, works) {
  if (!works) return stoppedWords(t);
  const news = planChanged(onTruck(P), trips, whereIs)
    ? "<b>The plan has changed. The driver still has the stops from before.</b> "
    : "";
  return `${news}The driver points their camera at this, or you text them the link. It works until ${timeWords(linkEnds(t))}.`;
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
    changed = planChanged(onTruck(P), trips, whereIs),
    no = numbersOf(t, P),
    on = document.activeElement;
  put("#tkTripSay", sayWords(t, P, works));
  put("#tkTripQr", works ? qrSvg(linkOf(t.id)) : "");
  $("#tkTripShare").hidden = $("#tkTripOff").hidden = !works;
  $("#tkTripNew").hidden = works ? !changed : !toSend(P).length;
  put("#tkTripStops", [...earlierRows(), ...t.stops.map((s, k) => stopRow(t, s, k, no[k]))].join(""));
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
    toast(
      e?.code === "permission-denied"
        ? `${failed}: the database refused it.`
        : e?.message === "done-since"
          ? "The driver just marked a stop done. Look at the list, then make the new link."
          : `${failed}. Check the connection and try again.`,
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
// Shows the panel once the new trip has come in, if its plan is still the one on the page.
function openTrip(id, tries = 20) {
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
    showPanel(panelOpen() === "#tkTrip" ? null : "#tkTrip");
    page.draw();
  });
  $("#tkTripNew").addEventListener("click", makeLink);
  $("#tkTripOff").addEventListener("click", turnOff);
  $("#tkTripShare").addEventListener("click", share);
}
