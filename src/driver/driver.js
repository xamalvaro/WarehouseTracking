// The driver's page (DR:1, docs/specs/driver-dropoff.md): one stop at a time, a big button for Drop-off done and a small
// one for a delay. No account. The database is link.js; what a trip and a press mean is src/trips.js.
import "./driver.css";
import { LATE_MIN, LATE_WHY, NOTE_MAX, UNDO_MS, allDone, doneCount, doneTime, isDone, lateWords, linkWorks, markOf, nextStop, whyWords } from "../trips.js"; // prettier-ignore
import { COPY } from "../copy.js";
import { timeWords } from "../dates.js";
import { allAnswered, connect, listen, markInDatabase, press } from "./link.js";

const $ = id => document.getElementById(id);
const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const items = n => `${n} ${n === 1 ? "item" : "items"}`;
const icon = path =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHECK = "M5 12.5l4.5 4.5L19 7",
  CHECKED = "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zM8 12.3l2.8 2.8L16 9.8",
  CLOCK = "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zM12 7v5l3 2";

const id = location.hash.slice(1),
  KEEP = "wm-driver:" + id,
  SLOW = 2500, // an answer that takes longer than this means there is no signal
  TWICE = 400; // a second tap this soon was meant for the button that was there before

let trip = null, // { company, theme, name, stops, made, off, doneAt }; null until heard
  marks = null,
  fromPhone = true, // the database hasn't answered: this is the phone's copy
  refused = false, // the database says the link doesn't work
  broken = false,
  view = "stop", // "stop", "done", "late" or "pick", about stop k
  k = -1,
  drawnAt = 0, // on the page's own clock: the phone's may be set back when signal returns
  opened = false, // the trip has been on screen: from then on a slow answer never takes it away
  quietSince = Date.now(), // since when the database hasn't answered, or null
  timer = 0;
// Kept through a reload: the stop on screen and when it was pressed; what was pressed and not answered yet; what the
// database refused; and that the link stopped.
let kept = { k: -1, at: 0, sent: [], failed: [], stopped: false };
const save = () => {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ ...kept, t: Date.now() }));
  } catch (e) {
    /* private mode: until the page closes */
  }
};
function loadKept() {
  try {
    for (const x of Object.keys(localStorage).filter(x => x.startsWith("wm-driver:"))) {
      const d = JSON.parse(localStorage.getItem(x));
      if (x === KEEP) kept = { ...kept, ...d };
      else if (!(Date.now() - d.t < 8 * 864e5)) localStorage.removeItem(x);
    }
  } catch (e) {
    /* private mode */
  }
}

// ---------- What was pressed ----------
// rec: { k, what: "done" | "undo" | "late", at, late? }. Only the newest press of a kind on a stop still matters.
const kind = r => (r.what === "late" ? "late" : "done");
const matters = r => kept.sent.includes(r);
function send(what, stop, late) {
  const rec = { k: stop, what, at: Date.now(), ...(late ? { late } : {}) },
    left = trip.stops.filter((s, i) => i !== stop && !isDone(now(), i)).length;
  kept.sent = [...kept.sent.filter(r => r.k !== stop || kind(r) !== kind(rec)), rec];
  save();
  const change = what === "late" ? { late } : { done: what === "done" ? rec.at : null };
  press(stop, change, what === "done" && !left ? true : what === "undo" && trip.doneAt ? false : undefined).then(
    () => answered(rec, true),
    () => check(rec),
  );
}
function answered(rec, taken) {
  if (!matters(rec)) return;
  kept.sent = kept.sent.filter(r => r !== rec);
  // Pressed again, and this time it went: there is nothing to call about any more.
  kept.failed = kept.failed.filter(f => f.k !== rec.k || kind(f) !== kind(rec));
  if (!taken) kept.failed.push({ k: rec.k, what: rec.what });
  save();
  draw();
}
// Refused, or pressed on an earlier visit: it counts as taken when the database has it as pressed (another phone with the
// link may have marked the same stop first).
async function check(rec) {
  if (!matters(rec)) return;
  let has = null;
  try {
    has = await markInDatabase(rec.k);
  } catch (e) {
    // No answer says nothing about the press: asked again. Refused: the link stopped, and nobody can say.
    if (e.code !== "permission-denied") return void setTimeout(check, 5000, rec);
  }
  const same = (a, b) => a && a.min === b.min && a.why === b.why && a.note === b.note;
  answered(
    rec,
    !!has && (rec.what === "late" ? same(has.late, rec.late) : (has.done !== null) === (rec.what === "done")),
  );
}

// ---------- Drawing ----------
const now = () => ({ ...trip, marks });
const noSignal = () => !navigator.onLine || (quietSince !== null && Date.now() - quietSince > SLOW) || slowPress();
const slowPress = () => kept.sent.some(r => Date.now() - r.at > SLOW);
const isWaiting = (stop, of) => kept.sent.some(r => r.k === stop && kind(r) === of);
function put(el, html) {
  if (el.shown === html) return;
  el.innerHTML = el.shown = html;
}
const gate = (title, text) => `<div class="gate"><h1 tabindex="-1">${title}</h1><p>${text}</p></div>`;

const WAITING = "It sends by itself when signal is back. Keep this page open.";
function stopHtml(t) {
  const s = t.stops[k],
    { late } = markOf(t, k),
    next = nextStop(t, k),
    said = isWaiting(k, "late")
      ? noSignal()
        ? `Saved on this phone. ${WAITING}`
        : "Sending…"
      : "The warehouse can see it now.";
  return `<div class="stop"><p class="to">Dropping off at</p><h1 tabindex="-1">${esc(s.name)}</h1><p>${items(s.n)}</p>${
    late ? `<p class="late" data-say><b>${lateWords(late)}</b> · ${esc(whyWords(late))}<br>${said}</p>` : ""
  }</div><button class="big" type="button" data-do="done">${icon(CHECK)}Drop-off done</button><div class="foot"><button class="btn" type="button" data-do="late">Report a delay</button>${
    next >= 0 && next !== k
      ? `<button class="next" type="button" data-do="pick" aria-label="Next: ${esc(t.stops[next].name)}, ${items(t.stops[next].n)}. Go to another stop"><span>Next: ${esc(t.stops[next].name)}, ${items(t.stops[next].n)}</span></button>`
      : ""
  }</div>`;
}
function doneHtml(t) {
  const s = t.stops[k],
    m = markOf(t, k),
    next = nextStop(t, k),
    waits = isWaiting(k, "done"),
    time = timeWords(doneTime(m, t.made)),
    saved = waits && noSignal();
  const card = saved
    ? `<div class="card wait">${icon(CLOCK)}<h1 tabindex="-1">Saved on this phone</h1><p data-say>${esc(s.name)}, done at ${time}. ${WAITING}</p></div>`
    : `<div class="card ok">${icon(CHECKED)}<h1 tabindex="-1">${esc(s.name)} is done</h1><p data-say>${time}. ${waits ? "Sending…" : "The warehouse can see it now."}</p></div>`;
  return `${card}${canUndo() ? `<button class="btn" type="button" data-do="undo">Undo, pressed by mistake</button>` : ""}<div class="foot">${
    next >= 0
      ? `<div class="card then"><p class="to">Next stop</p><h2>${esc(t.stops[next].name)}</h2><p>${items(t.stops[next].n)}</p></div><button class="btn go" type="button" data-do="next">Go to next stop</button>`
      : `<p class="end">${kept.sent.length ? "That was the last stop. Keep this page open until it has sent." : "All done. You can close this page."}</p>`
  }</div>`;
}
const choices = (name, list) =>
  `<div class="picks" role="group" aria-labelledby="${name}H">${list.map(([v, words]) => `<button class="btn" type="button" data-pick="${name}" data-v="${v}" aria-pressed="false">${words}</button>`).join("")}</div>`;
const lateHtml = t =>
  `<form class="lateform" id="lateForm"><h2 id="minH" tabindex="-1">How late?</h2>${choices("min", LATE_MIN)}<h2 id="whyH">Why?</h2>${choices("why", Object.entries(LATE_WHY))}<input id="note" type="text" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="Add a note (optional)" aria-label="Add a note (optional)"><div class="foot"><p class="bad" id="lateMsg" role="status"></p><p>This goes to ${esc(t.company)} only.</p><button class="btn go" type="submit">Send delay</button></div></form>`;
const pickHtml = t =>
  `<div class="stop"><h1 tabindex="-1">Which stop are you at?</h1></div><div class="list">${t.stops
    .map((s, i) =>
      isDone(t, i)
        ? ""
        : `<button class="btn" type="button" data-stop="${i}"><b>${esc(s.name)}</b><span>${items(s.n)}</span></button>`,
    )
    .join("")}</div>`;
const VIEWS = { stop: stopHtml, done: doneHtml, late: lateHtml, pick: pickHtml };
const FAILED = {
  done: (s, co) => `The drop-off at ${s} didn't send. Call ${co} to tell them.`,
  undo: (s, co) => `${s} is still marked as done. Call ${co} to tell them it isn't.`,
  late: (s, co) => `The delay at ${s} didn't send. Call ${co} to tell them.`,
};

const canUndo = () => kept.k === k && Date.now() - kept.at >= 0 && Date.now() - kept.at < UNDO_MS;
// What there is to say instead of a trip, or "".
function gateNow() {
  if (broken) return gate("This page couldn't open", "Close it and open the link again.");
  // With no signal the phone's copy is shown, unless the link has stopped by now.
  if (refused || (trip && fromPhone && !linkWorks(trip)))
    return gate(
      "This link doesn't work any more",
      `Ask the warehouse for a new one.${kept.sent.length + kept.failed.length ? " Something you pressed may not have been sent: call them to check." : ""}`,
    );
  if (trip && marks && (opened || !fromPhone || noSignal())) return "";
  return noSignal() && !trip
    ? gate("No signal", "This page needs signal the first time it opens. It opens by itself when signal is back.")
    : `<div class="gate"><p>Loading…</p></div>`;
}
function draw() {
  clearTimeout(timer);
  const closed = gateNow();
  $("signal").hidden = !noSignal() || refused;
  $("head").hidden = !!closed;
  $("failed").hidden = !!closed || !kept.failed.length;
  timer = setTimeout(draw, 1000);
  if (closed) return put($("main"), closed);
  opened = true;
  const t = now();
  document.documentElement.dataset.theme = /^[a-z]+$/.test(t.theme) ? t.theme : "amber";
  if (k < 0) firstView(t);
  // Undone or done on another phone with the same link.
  if (view === "done" && !isDone(t, k)) show("stop", k, false);
  else if ((view === "stop" || view === "late") && isDone(t, k)) show("done", k, false);
  const late = view === "late";
  put($("company"), late ? "Report a delay" : esc(t.company));
  put($("plan"), late ? `${esc(t.stops[k].name)}, stop ${k + 1} of ${t.stops.length}` : esc(t.name));
  put(
    $("count"),
    late || view === "pick"
      ? ""
      : view === "stop"
        ? `Stop ${k + 1} of ${t.stops.length}`
        : `${doneCount(t)} of ${t.stops.length} done`,
  );
  $("back").hidden = !late && view !== "pick";
  put(
    $("failed"),
    kept.failed.map(f => `<p>${FAILED[f.what](esc(t.stops[f.k].name), esc(t.company))}</p>`).join("") +
      `<button class="btn" type="button" data-do="told">OK</button>`,
  );
  $("main").dataset.view = view;
  // Drawn again under the driver's thumb (Undo goes, a press is confirmed): the cursor stays on its button, or goes to
  // the heading when that is gone.
  const was = document.activeElement,
    inside = $("main").contains(was);
  put($("main"), VIEWS[view](t));
  if (inside && !$("main").contains(document.activeElement))
    (
      (was.dataset.do && $("main").querySelector(`[data-do="${was.dataset.do}"]`)) ||
      $("main").querySelector("h1, h2")
    )?.focus({ preventScroll: true });
  // Sent, or saved on this phone: a line that is never drawn again, so a screen reader reads each change out.
  put($("say"), $("main").querySelector("[data-say]")?.innerHTML || "");
}
// Opened again: the stop just pressed while Undo is there or while it waits to be sent, else the next one left.
function firstView(t) {
  k = kept.k;
  const last = k >= 0 && k < t.stops.length && isDone(t, k);
  if ((last && (canUndo() || isWaiting(k, "done"))) || allDone(t)) {
    view = "done";
    if (!last) k = t.stops.length - 1;
  } else {
    view = "stop";
    if (k < 0 || last || k >= t.stops.length) k = nextStop(t, last ? k : -1);
  }
}
function show(v, stop = k, focus = true) {
  view = v;
  k = stop;
  drawnAt = performance.now();
  if (v === "stop") {
    kept.k = k;
    kept.at = 0;
    save();
  }
  if (!focus) return;
  $("main").shown = null;
  draw();
  scrollTo(0, 0);
  $("main").querySelector("h1, h2")?.focus?.({ preventScroll: true });
}

// ---------- Taps ----------
const DO = {
  done() {
    send("done", k);
    marks = { ...marks, [k]: { ...markOf(now(), k), done: Date.now(), at: Date.now() } }; // until the database's copy says so
    kept.at = Date.now();
    kept.k = k;
    save();
    show("done");
  },
  undo() {
    send("undo", k);
    marks = { ...marks, [k]: { ...markOf(now(), k), done: null } };
    show("stop");
  },
  next: () => show("stop", nextStop(now(), k)),
  late: () => show("late"),
  pick: () => show("pick"),
  told() {
    kept.failed = [];
    save();
    draw();
  },
};
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b || !trip || performance.now() - drawnAt < TWICE) return;
  if (b.id === "back") return show("stop");
  if (b.dataset.do) {
    if (b.dataset.do === "undo" && !canUndo()) return draw();
    return DO[b.dataset.do]();
  }
  if (b.dataset.stop) return show("stop", +b.dataset.stop);
  if (b.dataset.pick) for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
});
document.addEventListener("submit", e => {
  e.preventDefault();
  if (performance.now() - drawnAt < TWICE) return;
  const picked = name => document.querySelector(`[data-pick="${name}"][aria-pressed="true"]`)?.dataset.v,
    min = picked("min"),
    why = picked("why");
  if (!min || !why) {
    $("lateMsg").textContent = !min ? "Tap how late you will be." : "Tap why.";
    return;
  }
  const late = {
    min: min === "null" ? null : +min,
    why,
    note: $("note").value.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX),
  };
  send("late", k, late);
  marks = { ...marks, [k]: { ...markOf(now(), k), late } };
  show("stop");
});

// ---------- Start ----------
const lights = matchMedia("(prefers-color-scheme: light)");
lights.addEventListener("change", () => (document.documentElement.dataset.lights = lights.matches ? "day" : "night"));
addEventListener("online", draw);
addEventListener("offline", draw);
addEventListener("hashchange", () => location.reload()); // another trip's link opened in the same tab
document.addEventListener("visibilitychange", () => document.hidden || draw());
// The link opened in a second tab: the one left behind takes over what the new one keeps, and never writes over it.
addEventListener("storage", e => e.key === KEEP && document.hidden && loadKept());

loadKept();
if (!/^[0-9A-Za-z]{22}$/.test(id)) refused = true;
else if (!connect(id)) broken = true;
else {
  refused = kept.stopped;
  listen({
    onTrip(t, phone) {
      if (phone !== fromPhone) quietSince = phone ? Date.now() : null;
      fromPhone = phone;
      if (t) trip = t;
      if (t && !phone && refused) {
        refused = kept.stopped = false;
        save();
      }
      draw();
    },
    onMarks(m) {
      marks = m;
      // "Still marked as done, call them": they have marked it not done (DR:2).
      const failed = kept.failed.filter(f => !(f.what === "undo" && m[f.k] && !m[f.k].waiting && m[f.k].done === null));
      if (failed.length < kept.failed.length) {
        kept.failed = failed;
        save();
      }
      draw();
    },
    onRefused(stopped) {
      refused = stopped;
      broken = !stopped;
      if (stopped) {
        kept.stopped = true;
        save();
      }
      draw();
    },
  });
  if (kept.sent.length) {
    const before = [...kept.sent];
    allAnswered().then(() => before.forEach(check));
  }
}
draw();
// The demo copy only: the way back to its sign-in screen, where the other views are.
if (COPY.demo)
  document.body.prepend(
    Object.assign(document.createElement("a"), { className: "demoback", href: "/", textContent: "‹ Back to the demo" }),
  );
// The page's own worker (sw-template.js) opens it again with no signal; the letters come after it, never before.
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/driver/sw.js").catch(() => {});
document.head.append(
  Object.assign(document.createElement("link"), {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Oxanium:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap",
  }),
);
