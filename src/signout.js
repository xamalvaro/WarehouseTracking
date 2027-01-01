// Sign out, Switch account and being removed from People leave nothing of this person's behind (ADR 0034): what waits is
// sent first, then the database is stopped, its saved copy deleted and what their work left in this browser removed.
// Who calls this: src/main.js. The database itself is src/sync.js (standard 4).
import * as Sync from "./sync.js";

const SEND_WAIT = 60000,  // how long waiting changes get to be sent before the person is asked
  NO_SIGNAL_WAIT = 3000,  // with no signal and nothing waiting: only small jobs are left
  BLOCKED_WAIT = 3000;    // the copy should be gone by then, unless another tab is holding it
// Set from just before the account changes until the copy is gone, so every tab, and the next visit of one that was
// closed half way, finishes the job before anyone's database starts. Its value: { how, uid } (see forgetWork).
export const FLAG = "wm-wipe";
const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; /* private mode */ } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

// What this person's work left in this browser. The device's own choices stay (theme, text size, motion, tour seen).
const WORK = ["wm-local-v1", "ns-truck-stops", "ns-truck-loads", "ns-truck", "ns-recent", "ns-lastlink"];
const WORK_STARTING = ["wm-sync-", "wm-views-", "wm-ok-", "wm-had-", "wm-import-"];
// how: "" signed out with everything sent; "lose" they chose to lose what wasn't; "removed" taken off the map.
// A shipment the database hasn't answered (wm-ships-) and a truck plan save it hasn't (ns-truck-saves) are kept until
// they are settled, the next time that person signs in (coding standard 45). Only this person's go: theirs they chose
// to lose, or, removed, both. Anyone else's stay.
function forgetWork({ how, uid }) {
  try {
    for (const k of Object.keys(localStorage)) {
      if (WORK.includes(k) || WORK_STARTING.some(p => k.startsWith(p))) localStorage.removeItem(k);
      else if (how === "removed" && k.startsWith("wm-ships-") && k.endsWith("-" + uid)) localStorage.removeItem(k);
    }
    if (how !== "lose" && how !== "removed") return;
    const saves = Object.entries(JSON.parse(get("ns-truck-saves") || "{}")).filter(([, e]) => e && e.uid !== uid);
    put("ns-truck-saves", saves.length ? JSON.stringify(Object.fromEntries(saves)) : null);
  } catch (e) { /* private mode: nothing was kept */ }
}

// One tab deletes at a time; the others wait their turn, then find it done.
const locked = fn => (navigator.locks ? navigator.locks.request(FLAG, fn) : fn());
// screen(title, msg): the gate. Deletes the saved copy and the work. false when the copy couldn't be deleted: the flag
// still goes, because left set it would delete whatever the next person here hadn't sent.
async function wipe(db, screen, job) {
  const t = setTimeout(() => screen("Signing out…", "Close the map's other tabs to finish signing out."), BLOCKED_WAIT);
  let gone = true;
  try { await Sync.clearCopy(db); }
  catch (e) {
    gone = false;
    try { sessionStorage.setItem("wm-copy-left", "1"); } catch (x) { /* private mode */ }
  } finally { clearTimeout(t); }
  forgetWork(job);
  put(FLAG, null);
  return gone;
}
// On every visit, before anyone is signed in or the database starts: a job another tab, or an earlier visit, began.
export async function finishSignOut(db, screen) {
  if (get(FLAG) == null) return;
  screen("Signing out…", "Clearing this device.");
  await locked(async () => {
    let job = null;
    try { job = JSON.parse(get(FLAG)); } catch (e) { /* spoilt: the copy and the work still go */ }
    if (get(FLAG) != null) await wipe(db, screen, job || {});
  });
}
// job: { how, uid } (forgetWork). next: what changes the account (sign out, or sign in as the next person). out: sign
// out, used instead when next fails (no signal, a chooser's answer grown old) or when the copy couldn't be deleted, so
// nobody else's map opens on top of it. Returns { switched, gone }.
export function clearDevice(db, screen, job, next, out) {
  return locked(async () => {
    put(FLAG, JSON.stringify(job));
    let switched = true;
    try { await next(); }
    catch (e) {
      switched = false;
      try { await out(); } catch (x) { put(FLAG, null); throw x; }
    }
    const gone = await wipe(db, screen, job);
    if (!gone) await out();
    return { switched, gone };
  });
}

const words = n => (n == null ? "Some changes made on this device haven't been sent." : n === 1 ? "1 change made on this device hasn't been sent." : `${n} changes made on this device haven't been sent.`);
const more = (now, shown) => now != null && shown != null && now > shown;

// Sends what waits. ui: { screen(title, msg), buttons(which, onStay, onLose), title }; which: "wait" (Stay signed in)
// or "ask" (also Sign out and lose them). extra: more to settle (the map's truck plan saves).
// Resolves "" (all sent), "lose" (they chose to lose the rest) or null (stay signed in).
export async function sendFirst(ui, extra, wait = SEND_WAIT) {
  const before = Sync.refused();
  let stay, lose, give;
  const chosen = new Promise(r => { stay = () => r("stay"); lose = () => r("lose"); });
  ui.screen(ui.title, "Sending your changes first.");
  ui.buttons("wait", stay, lose);
  let count = await Sync.waitingCount();
  const sent = Sync.settle(extra).then(() => "sent", () => "not sent");
  // With no signal there is nothing to wait for. Signal lost while waiting ends the wait too.
  const noSignal = new Promise(r => { give = () => r("no signal"); });
  let t = 0;
  const timeUp = new Promise(r => { t = setTimeout(() => r("time"), wait); });
  addEventListener("offline", give);
  if (!navigator.onLine) setTimeout(give, count === 0 ? NO_SIGNAL_WAIT : 0);
  const first = await Promise.race([chosen, sent, noSignal, timeUp]);
  removeEventListener("offline", give);
  clearTimeout(t);
  if (first === "stay") return null;
  // A change the database refused while we waited: its notice is on screen, and signing out would take it away.
  if (Sync.refused() !== before) return null;
  count = await Sync.waitingCount();
  if (count === 0 || (count == null && first === "sent")) return "";
  for (;;) {
    ui.screen(ui.title, `${navigator.onLine ? "" : "No signal. "}${words(count)} If you sign out now, ${count === 1 ? "it is" : "they are"} lost.`);
    let pick;
    const answer = new Promise(r => { pick = r; });
    ui.buttons("ask", () => pick("stay"), () => pick("lose"));
    if ((await answer) === "stay") return null;
    // Only what the warning named is lost (coding standard 24): more since then, and it asks again.
    const now = await Sync.waitingCount();
    if (now === 0) return "";
    if (!more(now, count)) return "lose";
    count = now;
  }
}
