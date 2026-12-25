// First-time tours (TR, 2026-12-18): the first time someone opens the map on a phone or computer, a card walks them
// through the real screen, one stop at a time, with a ring around the button it talks about (the look of Show me).
// Workers get the daily work; admins get that, then what only admins can do. Next, Back and End tour; Esc ends it too.
// Replayed from Help › Tours. Customer contacts on their own page get none.
//
// Seen is kept on each phone or computer, per person (Alvaro's pick: no database change): localStorage
// `wm-tour:<email>` = "worker" or "admin", saved as soon as the tour shows, so a reload never shows it again. Someone
// who saw the worker tour and is made an admin later gets the admin part once.
//
// The stops are plain data (unit-tested); initTour draws the card and is handed what it needs from src/app/settings/tours.js.
// Made-up names only (coding standard 2).

// A stop: at, where to put the ring (the first of these showing; none: the card in the middle, the rest dimmed);
// open, the screen it needs ("menu": the account menu, "settings": Settings, otherwise the map); clip, a how-to clip
// (src/clips.js) its Watch opens on Help.
export const WORKER_STOPS = [
  {
    id: "hi",
    title: "Hi {name}, welcome to the warehouse map",
    words:
      "<p>A one-minute tour of your day here:</p><ul><li>Scan to put away and move</li><li>Find any item</li><li>The floor plan and aisles</li><li>Pick and ship</li><li>Plan a truck</li><li>What needs attention</li><li>Your menu and Help</li></ul>",
  },
  {
    id: "scan",
    at: ["#scanFab", "#scanTop"],
    title: "Scan does most of the work",
    words:
      "<p>Scan an item's label, then the rack, shelf or floor label where you set it down. That puts it away or moves it.</p><p>Scan a rack label alone to see what's in that bay.</p>",
    clip: "new",
  },
  {
    id: "find",
    at: ["#q"],
    title: "Find any item",
    words: "<p>Type a customer, job, PO or item type. Tap a result to see exactly where it is on the map.</p>",
  },
  {
    id: "plan",
    at: [".planhead"],
    title: "The floor plan",
    words:
      "<p>Tap either side of a rack to walk into that aisle, or a shelf or floor storage to look inside. <b>Find a spot</b> shows where a new load fits, <b>Count</b> checks an aisle and <b>Flat · Tilted · 3D</b> changes how the plan shows.</p>",
    clip: "spot",
  },
  {
    id: "pick",
    at: ["#pickOv"],
    title: "Pick and ship",
    words:
      "<p>The pick list holds what's going out. Customer requests show at the top. Tick each item as you pull it, then press <b>Ship</b> and print the packing slips.</p>",
    clip: "ship",
  },
  {
    id: "truck",
    // Plan truck itself is only there once something is on the list.
    at: ["#pickOv"],
    title: "Plan a truck",
    words:
      "<p>With items on the pick list, press <b>Plan truck</b> there. See in 3D how they fit in your truck or van, and put the stops in order.</p><p><b>Start loading</b> then goes item by item, or print the loading sheet.</p>",
    clip: "truck",
  },
  {
    id: "attn",
    at: ["#attnCard"],
    title: "Needs attention",
    words:
      "<p>Check here first: items with no spot, items not found in a count, loads on the floor nobody has seen lately, things stored too long or on hold.</p>",
    clip: "floor",
  },
  {
    id: "menu",
    at: ["#acctMenu"],
    open: "menu",
    title: "Your menu",
    words:
      "<p>Tap your initials for <b>Labels and scanning</b>, the reports (<b>Storage report</b>, <b>Shipped</b>) and <b>Help</b>. Help has the how-to clips and this tour again.</p>",
  },
];

export const ADMIN_STOPS = [
  {
    id: "admin",
    title: "Now what only admins can do",
    words:
      "<p>You've seen the daily work. As an admin you can also:</p><ul><li>Change racks and the floor plan</li><li>See bills and set prices</li><li>Add people and give customers access</li><li>Company, alerts, import and backups</li><li>Hold or delete an item</li><li>Add your own trucks and their sizes on the truck page</li></ul>",
  },
  {
    id: "edit",
    at: ["#editPlan"],
    title: "Edit floor plan",
    words:
      "<p>Move, add or resize racks, shelves, floor storage and docks, then Save. Tap a rack inside an aisle and press <b>Edit rack</b> for its length and levels.</p>",
    clip: "labels",
  },
  {
    id: "bills",
    at: ["#acctBills"],
    open: "menu",
    title: "Bills",
    words:
      "<p><b>Bills</b> shows each customer's bill for the month, line by line: storage, handling in and out, supplies and other charges. Close the month when it's right.</p><p>Prices are set in <b>Settings › Billing</b>.</p>",
  },
  {
    id: "people",
    at: ["#peopleCard"],
    open: "settings",
    sec: "people",
    title: "People and customer access",
    words:
      "<p>In <b>Settings</b>: add people and send them an invite, make someone an admin, and under <b>Customer access</b> give a customer contact their own page.</p>",
  },
  {
    id: "settings",
    at: ["#companyCard"],
    open: "settings",
    sec: "company",
    title: "The rest is in Settings",
    words:
      "<p>Company name and logo, What you track, Stored too long, Email alerts, Import items and Download everything.</p><p>In an item's details you can also <b>Put on hold</b> or <b>Delete</b> it.</p>",
  },
];

// The end of the tour on a demo copy only (ADR 0026, Alvaro 2026-12-22): a buyer imports the sample file
// (src/demofile.js, 6 made-up items) and has items of their own to try things with. The ring goes round the button,
// then round the file's check and its Import button once it shows.
export const DEMO_STOPS = [
  {
    id: "sample",
    at: ["#importBox:not(:empty)", "#importSample"],
    open: "settings",
    sec: "data",
    title: "Import a few items to try",
    words:
      "<p>Press <b>Use a sample file</b>: 6 made-up items. The map checks the file first, as it would your own Excel list. Press <b>Import 6 items</b>, then <b>Next</b>.</p>",
  },
  {
    id: "try",
    at: ["#q"],
    title: "Now try things with them",
    words:
      "<p>Type <b>Blue Heron</b> here to find what you imported. Tap an item to see it on its rack, move it or put it on the pick list.</p><p>Two have no spot yet: look for them on the <b>Needs a spot</b> card.</p>",
  },
];

// The stops for this person: part "all" (a worker's tour, then the admin part for an admin) or "admin" (the admin
// part only). An admin's welcome says the tour has two parts. Each stop is a copy with `admin` set on admin-only ones.
// demo: a demo copy, whose admin part ends with DEMO_STOPS.
export function tourStops(admin, part = "all", demo = false) {
  const adm = admin ? [...ADMIN_STOPS, ...(demo ? DEMO_STOPS : [])].map(s => ({ ...s, admin: true })) : [];
  if (part === "admin") return adm;
  const w = WORKER_STOPS.map(s => ({ ...s }));
  if (admin)
    w[0].words =
      "<p>A two-minute tour: first the daily work everyone does, then what only admins can do.</p><ul><li>Scan, find, the floor plan</li><li>Pick, ship, plan a truck, needs attention</li><li>Then: editing the floor plan, bills, people, settings</li>" +
      (demo ? "<li>Last: import 6 sample items to try things with</li>" : "") +
      "</ul>";
  return [...w, ...adm];
}

// Which tour is due, from what this phone has seen for this person (null, "worker" or "admin"): "all", "admin" (made an
// admin since) or null.
export function tourDue(seen, admin) {
  if (seen !== "worker" && seen !== "admin") return "all";
  return admin && seen === "worker" ? "admin" : null;
}

export const tourKey = email => "wm-tour:" + String(email || "").toLowerCase();

// ---- the card ----
// d: { $, esc, demo (a demo copy), admin(), email(), name(), acctMenu(open), showSettings(page, section), leaveSettings(how), modalOpen(),
//      coachEnd(), clipTitle(id), openClip(id), canStart() }
let D = null;
const T = { stops: null, i: 0, el: null, ring: null, dim: null, card: null, timer: 0, away: false };

const seenNow = () => {
  try {
    return localStorage.getItem(tourKey(D.email()));
  } catch (e) {
    return "admin"; // private mode: never shown by itself (Help still plays it)
  }
};
function markSeen() {
  try {
    localStorage.setItem(tourKey(D.email()), D.admin() ? "admin" : "worker");
  } catch (e) {
    /* private mode */
  }
}

export const touring = () => !!T.card;

// The first of the stop's places that is showing, or null.
function target(s) {
  for (const sel of s.at || []) {
    const el = document.querySelector(sel);
    if (el && el.getClientRects().length && !el.closest("[hidden]")) return el;
  }
  return null;
}

export function endTour() {
  if (!T.card) return;
  clearInterval(T.timer);
  const menu = T.stops[T.i] && T.stops[T.i].open === "menu";
  for (const x of [T.ring, T.dim, T.card]) x && x.remove();
  Object.assign(T, { stops: null, i: 0, ring: null, dim: null, card: null, timer: 0, away: false });
  removeEventListener("resize", place);
  removeEventListener("scroll", place, true);
  if (menu) D.acctMenu(false);
}

// part: "all" or "admin". Started by itself (the first time) or from Help.
export function startTour(part = "all") {
  if (!D) return;
  endTour();
  D.coachEnd();
  const stops = tourStops(D.admin(), part, D.demo);
  if (!stops.length) return;
  markSeen();
  T.stops = stops;
  T.card = document.createElement("div");
  T.card.className = "tourcard";
  T.card.id = "tourCard";
  T.card.setAttribute("role", "dialog");
  T.card.setAttribute("aria-labelledby", "tourTitle");
  T.ring = Object.assign(document.createElement("div"), { className: "coach tourring" });
  T.ring.setAttribute("aria-hidden", "true");
  T.dim = Object.assign(document.createElement("div"), { className: "tourdim" });
  T.dim.setAttribute("aria-hidden", "true");
  document.body.append(T.dim, T.ring, T.card);
  T.card.addEventListener("click", onCard);
  addEventListener("resize", place);
  addEventListener("scroll", place, true);
  T.timer = setInterval(place, 300);
  show(0);
}

// Puts the screen the stop needs in place: the account menu open or closed, Settings open or the map uncovered.
function screenFor(s) {
  const set = !document.querySelector("#settings").hidden;
  if (s.open === "settings") {
    D.acctMenu(false);
    // On a phone, the stop's section of Settings opens on its own page (visual 16).
    if (!set || D.$("#setMain").hidden || D.$("#setMain").dataset.sec !== s.sec) D.showSettings("settings", s.sec);
  } else {
    if (set) D.leaveSettings("button");
    D.acctMenu(s.open === "menu");
  }
}

function show(i) {
  T.i = i;
  T.away = false;
  const s = T.stops[i],
    n = T.stops.length,
    last = i === n - 1,
    first = i === 0,
    admin = D.admin(),
    part = T.stops[0].id === "admin" ? "admin" : "all";
  screenFor(s);
  const label = s.id === "hi" ? "Welcome" : s.id === "admin" ? "Admin part" : `${i + 1} of ${n}`;
  const dots = T.stops.map((x, k) => `<i class="${k === i ? "on" : ""}${x.admin ? " adm" : ""}"></i>`).join("");
  const title = D.esc(s.title.replace("{name}", D.name() || "there"));
  const clip = s.clip && D.clipTitle(s.clip);
  const btns =
    s.id === "hi"
      ? `<button class="btn go" type="button" data-tour="next">Start the tour</button>${admin && part === "all" ? '<button class="btn" type="button" data-tour="adminpart">Just the admin part</button>' : ""}<button class="btn" type="button" data-tour="end">Not now</button>`
      : `<button class="btn go" type="button" data-tour="${last ? "end" : "next"}">${last ? "Done" : s.id === "admin" ? "Show me" : "Next"}</button>${first ? "" : '<button class="btn" type="button" data-tour="back">Back</button>'}${last ? "" : '<button class="btn" type="button" data-tour="end">End tour</button>'}`;
  T.card.innerHTML = `<div class="tstep"><span>${label}</span><span class="tdots" aria-hidden="true">${dots}</span></div><h2 id="tourTitle" tabindex="-1">${title}${s.admin && s.at ? ' <span class="ttag">Admins</span>' : ""}</h2>${s.words}${clip ? `<button class="twatch" type="button" data-tour="watch"><span aria-hidden="true">▶</span> Watch: ${D.esc(clip)}</button>` : ""}<div class="tbtns">${btns}</div>`;
  bringUp((T.el = target(s)));
  place();
  T.card.querySelector("#tourTitle").focus({ preventScroll: true });
}

// Brings a stop's place up under the header (sticky on a phone), so the card has room below it.
function bringUp(el) {
  if (!el || el.closest(".top, .fabbar, #acctMenu")) return;
  el.style.scrollMarginTop = Math.round(D.$(".top").getBoundingClientRect().bottom + 12) + "px";
  el.scrollIntoView({ block: "start", behavior: "auto" });
  el.style.scrollMarginTop = "";
}

// Watch: Help at the clip; the card shrinks to "Back to the tour" so it doesn't cover the clip.
function away(clip) {
  T.away = true;
  D.acctMenu(false);
  D.openClip(clip);
  T.card.innerHTML = `<div class="tstep"><span>Tour paused</span></div><h2 id="tourTitle" tabindex="-1" class="sr">Tour paused</h2><div class="tbtns"><button class="btn go" type="button" data-tour="resume">Back to the tour</button><button class="btn" type="button" data-tour="end">End tour</button></div>`;
  place();
}

function onCard(e) {
  const b = e.target.closest("[data-tour]");
  // The page's own taps (closing the account menu) don't see the card's: each stop opens or closes it itself.
  e.stopPropagation();
  if (!b) return;
  const a = b.dataset.tour;
  if (a === "next") return show(T.i + 1);
  if (a === "back") return show(T.i - 1);
  if (a === "resume") return show(T.i);
  if (a === "adminpart") {
    const k = T.stops.findIndex(s => s.id === "admin");
    return show(k < 0 ? T.i : k);
  }
  if (a === "watch") return away(T.stops[T.i].clip);
  if (a === "end") {
    const set = !D.$("#settings").hidden && T.stops[T.i].open === "settings";
    endTour();
    // Ended on Settings: it stays open (Esc or ‹ Map leaves). Otherwise the cursor goes back to the map's header.
    if (!set) D.$("#acct").focus({ preventScroll: true });
  }
}

// The ring on the stop's place (none while a pop-up covers the page, or the place isn't showing), and the card beside
// it: below or above, whichever it fits; on a phone it spans the screen.
function place() {
  if (!T.card) return;
  const s = T.stops[T.i],
    el = T.away ? null : target(s),
    cover = D.modalOpen(),
    W = document.documentElement.clientWidth,
    H = innerHeight,
    phone = W < 700;
  // The stop's place changed while it shows (the sample file's check came up): that is brought up too.
  if (el && el !== T.el && !cover) bringUp((T.el = el));
  T.card.hidden = cover;
  T.dim.hidden = cover || !!el || T.away;
  const r = el && !cover ? el.getBoundingClientRect() : null;
  T.ring.hidden = !r;
  if (r)
    Object.assign(T.ring.style, {
      left: r.left + "px",
      top: r.top + "px",
      width: r.width + "px",
      height: r.height + "px",
    });
  if (cover) return;
  const w = Math.min(phone ? W - 16 : 400, W - 16);
  T.card.style.width = w + "px";
  const h = T.card.offsetHeight,
    topLimit = Math.max(8, D.$(".top").getBoundingClientRect().bottom + 8),
    bar = D.$("#scanBar"),
    botLimit = H - 8 - (bar && bar.getClientRects().length && !(r && bar.contains(el)) ? bar.offsetHeight : 0);
  let left = phone ? (W - w) / 2 : r ? Math.max(8, Math.min(r.left, W - w - 8)) : (W - w) / 2,
    top;
  if (T.away) top = botLimit - h;
  else if (!r) top = Math.max(8, (H - h) / 2);
  else if (r.bottom + 14 + h <= botLimit) top = r.bottom + 14;
  else if (r.top - 14 - h >= topLimit) top = r.top - 14 - h;
  else if (!phone && r.right + 20 + w <= W - 8)
    [left, top] = [r.right + 20, Math.max(topLimit, Math.min(r.top, botLimit - h))];
  else if (!phone && r.left - 20 - w >= 8)
    [left, top] = [r.left - 20 - w, Math.max(topLimit, Math.min(r.top, botLimit - h))];
  else top = Math.max(topLimit, botLimit - h);
  T.card.style.left = Math.round(left) + "px";
  T.card.style.top = Math.round(Math.max(8, top)) + "px";
}

// Starts the tour by itself once it's due and nothing else is in the way (checked every 1.5 s, cheap).
function check() {
  if (T.card || !D.email() || !D.canStart()) return;
  const due = tourDue(seenNow(), D.admin());
  if (due) startTour(due);
}

export function initTour(deps) {
  D = deps;
  setInterval(check, 1500);
  document.addEventListener(
    "keydown",
    e => {
      if (!T.card || e.key !== "Escape" || D.modalOpen()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      endTour();
    },
    true,
  );
}
