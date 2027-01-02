// Keeps the map and the database in step.
// - Listens to items, rack sizes, the floor plan, the pick list, counts, the company's name and logo and whether you're an admin, so every phone sees changes within a second or two.
// - Sends only what changed (field by field), so two people working on different items never overwrite each other.
// - Works offline: Firestore keeps a copy on the phone and queues changes until the connection is back.
// - Catch-up sync: a visit reads only the items changed since this phone last heard, the rest from its copy (ADR 0016).
import {
  collection, doc, query, where, orderBy, limit, onSnapshot, setDoc, updateDoc, deleteDoc, deleteField, writeBatch, runTransaction,
  getDoc, getDocFromCache, getDocFromServer, getDocs, getDocsFromServer, arrayUnion, arrayRemove, waitForPendingWrites, serverTimestamp, Timestamp,
  terminate, clearIndexedDbPersistence
} from "firebase/firestore";
import { PLAN_VERSION } from "./layout.js";
import { viewsOf, viewKey, emptyView, REQUEST_MAX, REQUEST_NOTE_MAX } from "./storage.js";
import { SHIPMENT_KEEP_DAYS, customerCopyOf } from "./shipments.js";
import { slipDay, slipNo } from "./slip.js";
import { CUSTOMER_EMAILS, LINK_DAYS, TRIP_KEEP_DAYS } from "./trips.js";
import {
  toDoc, diffFields, same, cleanRack, codeFor, numberOf, ITEM_START, BLANK_START, FALLBACK_START, pickExpiredItems, RETENTION_DAYS, goodHold
} from "./model.js";

let db = null, auth = null, user = null, keeps = false, closed = false;
let refusals = 0; // saves the database has refused since the page opened
const known = new Map();          // item id -> the record as last read from or sent to the database
// item id -> how many of this phone's writes to it are still on their way. While any are, the database's answers
// to it are skipped: one can be older than a change this phone has made since, and would undo it on screen and in
// `known` for a moment (so the next change was worked out from the old record). When the last write settles, the
// item is read again from this phone's copy of the database, which by then holds every write and anyone else's change.
const inFlight = new Map();
let baseRacks = {}, knownRacks = null, knownPl = null, knownCounts = null;
let seq = { item: ITEM_START, blank: BLANK_START };
let onData = () => {}, onStatus = () => {}, listening = false; // listening: listen() has started and not stopped
const status = { cache: [true, true, true], pending: [0, 0], error: "" };
let confirming = null;
let isAdmin = false;

// ---- set up (main.js) ----
// keepsCopy: this phone keeps its copy of the database between visits (Firestore's persistent cache), so catch-up sync
// can trust it. Without one (private browsing, an old browser) every visit reads everything, as before.
export function init(d, a, u, { keepsCopy = false } = {}) { db = d; auth = a; user = u; keeps = keepsCopy; }
export const uid = () => (user ? user.uid : "");
// The signed-in email: saved as addedBy on items this person links or adds.
export const email = () => (user && user.email) || "";
// Who did it, as shown in history and "Moved by": first name and last initial.
export function me() {
  const n = (user && user.displayName || "").trim().split(/\s+/).filter(Boolean);
  if (!n.length) return user && user.email ? user.email.split("@")[0].slice(0, 30) : "Someone";
  return n.length > 1 ? `${n[0]} ${n[n.length - 1][0]}.` : n[0];
}
export const newId = () => doc(collection(db, "items")).id;
// The rack sizes the app starts with, so the first save doesn't send every rack.
export function setBaseRacks(r) { baseRacks = pickRacks(r); }
// A rack as it's saved: the depth and the weight limits are left out when none are entered, so it compares equal to
// what cleanRack reads back. Weight limits go in a map beside the levels (BA:4a, see cleanRack in model.js).
// A shelf (BA:6) also carries kind "shelf", its letter, the side it's reached from, and levelsGuess while its levels
// are still the guess.
const rackDoc = x => {
  const mw = Object.fromEntries(x.levels.filter(l => l.maxWeight != null).map(l => [l.id, l.maxWeight]));
  return {
    ...(x.kind === "shelf" || x.shelf ? { kind: "shelf", letter: x.letter, reach: x.reach, ...(x.levelsGuess ? { levelsGuess: true } : {}) } : {}),
    // A rack added on screen (SU:3a): its letters, levelsGuess until its levels are saved, printed once its labels are.
    ...(x.kind === "rack" || x.added ? { kind: "rack", sides: { ...x.sides }, ...(x.levelsGuess ? { levelsGuess: true } : {}), ...(x.gone ? { gone: true } : {}) } : {}),
    len: x.len, ...(x.depth != null ? { depth: x.depth } : {}), ...(x.bay ? { bay: x.bay } : {}), ...(x.bayLevels && Object.keys(x.bayLevels).length ? { bayLevels: bayLevelsDoc(x.bayLevels) } : {}), levels: x.levels.map(l => ({ id: l.id, name: l.name, clear: l.clear })),
    ...(Object.keys(mw).length ? { maxWeight: mw } : {})
  };
};
// Levels per bay (4A): each bay's levels with their weight limits on them (bayLevels is new, so no older app saves it).
const bayLevelsDoc = b => Object.fromEntries(Object.entries(b).map(([n, l]) => [n, l.map(v => ({ id: v.id, name: v.name, clear: v.clear, ...(v.maxWeight != null ? { maxWeight: v.maxWeight } : {}) }))]));
const pickRacks = r => Object.fromEntries(Object.values(r).map(x => [x.id, rackDoc(x)]));
// The map gets its own copy of every record, so changing an item on screen never changes what we last sent.
const copy = v => v == null ? v : JSON.parse(JSON.stringify(v));

// online: the device has a network. live: at least one listener is getting fresh data from the server.
// waiting: our changes not yet confirmed by the server.
function report() {
  const online = !(typeof navigator !== "undefined" && navigator.onLine === false), live = !status.cache.every(Boolean),
    waiting = status.pending[0] + status.pending[1];
  onStatus({ online, live, offline: !online || !live, waiting, error: status.error });
  if (typeof window !== "undefined") window.__netDbg = JSON.stringify(status);
  // The waiting count comes from the lists' snapshots, which can lag behind the server's confirmation.
  // Ask Firestore directly too: when every change made so far is confirmed, nothing is waiting.
  if (online && waiting && db && !confirming) {
    confirming = waitForPendingWrites(db).then(() => {
      confirming = null;
      if (status.pending[0] + status.pending[1]) { status.pending = [0, 0]; report(); }
    }, () => { confirming = null; });
  }
}
// A save the database refused. Firestore keeps trying one that only lacks signal, so an error here is final. The screen
// says it until someone closes it (src/app/data/not-saved.js). what: { words } said as they are, { item } the record
// that wasn't saved, or { ship } (settleShip).
function failed(what) {
  refusals++;
  status.error = "A change wasn't saved. Reload the page, then try again.";
  report();
  onData({ notSaved: what });
}
const send = (p, words, names) => { p.catch(() => failed({ words, names })); };

// ---- catch-up sync (ADR 0016) ----
// Every item saved carries ch, the database's time of its last change (set by the database, so a change sent late
// from an offline phone still counts as new). A phone keeps, in its browser storage, the newest ch it has heard and
// when it last read everything; the next visit reads only items with a newer ch. Read everything at least weekly
// (deleted notes are kept 30 days), and each visit re-reads the last few minutes before the newest ch it heard.
// A backup put back (docs/new-customer.md) brings items back with their old ch, which catching up never asks for. So
// whoever restores writes meta/restored by hand, and a phone that hears a value it hasn't read everything since (kept
// as r) reads everything again.
export const FULL_EVERY = 7 * 864e5, CATCH_UP_OVERLAP = 10 * 60000, DELETED_KEEP_DAYS = 30;
const markKey = () => "wm-sync-" + (db && db.app && db.app.options.projectId || "") + "-" + uid();
function loadMark() {
  try {
    const m = JSON.parse(localStorage.getItem(markKey()) || "null");
    return m && Number.isFinite(m.w) && Number.isFinite(m.full) ? m : null;
  } catch (e) { return null; }
}
function saveMark(w, full, r) { try { localStorage.setItem(markKey(), JSON.stringify({ w, full, r })); } catch (e) { /* private mode: reads everything next time */ } }
// An item as the map knows it: without ch, which only the database sets and the map never compares or sends back.
const itemData = s => { const { ch, ...d } = s.data(); return d; };

// ---- listening ----
// Resolves once the first item list is in (from the server, or from this phone's copy when offline).
export function listen(dataFn, statusFn) {
  onData = dataFn; onStatus = statusFn; listening = true;
  const items = collection(db, "items"), inQ = [new Set(), new Set()];
  // Items in the warehouse, plus anything shipped in the last 8 days (for Trends and Undo).
  const qs = [query(items, where("status", "in", ["stored", "needsSpot"])), query(items, where("shippedAt", ">=", Date.now() - 8 * 864e5))];
  // Catch-up sync (ADR 0016): a phone that read everything within the last week reads both lists from its own copy,
  // and asks the database only for the items changed since it last heard (and the notes of items deleted since).
  // Otherwise both lists are read from the database, as before, which also sets where the next visit catches up from.
  // A phone clock set back can't stretch the week: a full read in the future, or a catch-up point older than the
  // deleted notes are kept, reads everything.
  const now = Date.now(), mark = loadMark(),
    catchUp = keeps && !!mark && mark.w > 0 && mark.full <= now && now - mark.full < FULL_EVERY && now - mark.w < (DELETED_KEEP_DAYS - 5) * 864e5;
  let first = 0, ready, itemUnsubs = [];
  const firstIn = new Promise(r => { ready = r; });
  const listenLists = full => qs.map((q, i) => onSnapshot(q, full ? { includeMetadataChanges: true } : { includeMetadataChanges: true, source: "cache" }, snap => {
    // This phone's copy holds no items at all although it read them before (the browser cleared it): read everything.
    if (!full && i === 0 && !(first & 1) && snap.empty && !lost) { lost = true; restart(); return; }
    const changed = new Map();
    snap.docChanges({ includeMetadataChanges: true }).forEach(ch => {
      const id = ch.doc.id;
      if (ch.type === "removed") { inQ[i].delete(id); if (!inQ[1 - i].has(id)) gone(id); return; }
      inQ[i].add(id);
      // Our own change that hasn't reached the server yet: the map already shows it.
      if ((ch.doc.metadata.hasPendingWrites || inFlight.has(id)) && known.has(id)) return;
      const d = itemData(ch.doc);
      if (same(known.get(id), d) && ch.type !== "added") return;
      known.set(id, d); changed.set(id, copy(d));
    });
    // Read from this phone's copy, the lists are never "live": the catch-up listener says whether the database is heard.
    if (full) {
      status.cache[i] = snap.metadata.fromCache;
      if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) status.error = "";
      heard(snap, i);
    }
    status.pending[i] = snap.docs.filter(d => d.metadata.hasPendingWrites).length;
    if (changed.size) onData({ items: changed });
    report();
    if (!(first & (1 << i))) { first |= 1 << i; if (first === 3) ready(); }
  }, e => {
    // Refused while reading items: this account was taken off the allowed list.
    if (e.code === "permission-denied") { ready(); onStatus({ refused: true }); return; }
    status.error = "Lost the live connection: " + e.message; report(); ready();
  }));
  // Catch-up: the items changed since this phone last heard (a few minutes' overlap, see CATCH_UP_OVERLAP). What the
  // database sends goes into this phone's copy, and the lists above hear it from there, as they hear this phone's own
  // changes. It stays on while the map is open, so other phones' changes arrive within a second or two, as before.
  const listenChanges = () => {
    const from = Timestamp.fromMillis(Math.max(0, mark.w - CATCH_UP_OVERLAP));
    return [
      onSnapshot(query(items, where("ch", ">=", from)), { includeMetadataChanges: true }, snap => {
        status.cache[0] = status.cache[1] = snap.metadata.fromCache;
        if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) status.error = "";
        heard(snap, 2);
        report();
      }, e => {
        if (e.code === "permission-denied") { ready(); onStatus({ refused: true }); return; }
        status.error = "Lost the live connection: " + e.message; report();
      }),
      // Items deleted since (a Needs a spot item's Undo or Delete): the deleted item is still in this phone's copy, so
      // it's read once from the database, which takes it out of the copy and off the map.
      // The catch-up point moves on only once every deleted note heard from the database has been dealt with, so a
      // visit cut short (offline, page closed) hears them again next time.
      onSnapshot(query(collection(db, "deleted"), where("at", ">=", from)), snap => {
        const adds = snap.docChanges().filter(ch => ch.type === "added").map(ch => ch.doc.id);
        if (adds.length) {
          dropping++;
          Promise.all(adds.map(dropDeleted)).then(ok => {
            dropping--;
            if (ok.includes(false)) dropFailed = true;
            else if (!snap.metadata.fromCache) heardDeleted = true;
            keepMark();
          });
        } else if (!snap.metadata.fromCache) { heardDeleted = true; keepMark(); }
      }, () => {}),
    ];
  };
  // The newest change heard from the database (its ch, set by the database's own clock), kept on this phone: the next
  // visit catches up from there. Only once both lists (or the catch-up listener) have heard the database itself.
  let restored = (mark && mark.r) || "", lost = false, seen = 0, heardAll = 0, dropping = 0, dropFailed = false, heardDeleted = false;
  function heard(snap, k) {
    if (snap.metadata.fromCache) return;
    for (const d of snap.docs) {
      if (d.metadata.hasPendingWrites) continue;
      const t = d.get("ch");
      if (t && typeof t.toMillis === "function") seen = Math.max(seen, t.toMillis());
    }
    heardAll |= k === 2 ? 3 : 1 << k;
    keepMark();
  }
  function keepMark() {
    if (heardAll !== 3) return;
    if (catchUpNow && (!heardDeleted || dropping || dropFailed)) return;
    saveMark(seen, catchUpNow ? mark.full : fullAt, restored);
  }
  let catchUpNow = catchUp, fullAt = Date.now();
  if (catchUp) seen = mark.w;
  function restart() {
    itemUnsubs.forEach(u => u()); catchUpNow = false; seen = 0; heardAll = 0; fullAt = Date.now();
    itemUnsubs = listenLists(true);
  }
  itemUnsubs = listenLists(!catchUp);
  if (catchUp) itemUnsubs.push(...listenChanges());
  const unsubs = [() => itemUnsubs.forEach(u => u())];
  // Only the database's own answer counts, not this phone's copy. Both lists read from the database already hear a
  // restore as it happens, so then it is only written down.
  unsubs.push(onSnapshot(doc(db, "meta", "restored"), { includeMetadataChanges: true }, s => {
    if (s.metadata.fromCache) return;
    const at = s.exists() ? JSON.stringify(s.data()) : "";
    if (at === restored) return;
    restored = at;
    if (catchUpNow) restart(); else keepMark();
  }, () => {}));

  unsubs.push(onSnapshot(doc(db, "meta", "racks"), { includeMetadataChanges: true }, s => {
    status.cache[2] = s.metadata.fromCache; report();
    if (s.metadata.hasPendingWrites && knownRacks) return;
    const raw = s.exists() && s.data().racks || {}, out = {};
    knownRacks = { ...baseRacks };
    // A rack's entry only for a rack this app knows; any other id only as a shelf (added in Edit floor plan, BA:6).
    for (const [id, r] of Object.entries(raw)) {
      const c = cleanRack(r);
      // A built-in rack's entry is its sizes only; any other id is a shelf or a rack added on screen (SU:3a).
      const kindOk = baseRacks[id] ? (c && c.kind) === baseRacks[id].kind : c && (c.kind === "shelf" || c.kind === "rack");
      if (c && kindOk && id.length <= 40) { out[id] = c; knownRacks[id] = rackDoc(c); }
    }
    onData({ racks: copy(out) });
  }, () => {}));
  // Racks whose labels were printed (SU:3a): { R1: true }. Anyone on the list may add one (a worker prints labels too).
  notesOut.clear();
  unsubs.push(onSnapshot(doc(db, "meta", "printed"), s => {
    hearPrinted = () => {
      const d = withNotes(s.exists() ? s.data() : {}),
        only = m => Object.fromEntries(Object.keys(m && typeof m === "object" ? m : {}).filter(id => m[id] === true && id.length <= 40).map(id => [id, true])),
        num = v => (Number.isInteger(v) && v >= 0 ? v : 0);
      // The rest (SU:4), for the setup checklist: shelves, floor storage, docks and the last import's item labels.
      onData({
        printed: only(d.racks),
        prints: { faces: only(d.faces), shelves: only(d.shelves), floors: only(d.floors), docks: num(d.docks), importAt: num(d.importAt) },
      });
    };
    hearPrinted();
  }, () => {}));
  // While this phone's own pick list saves are on their way, nothing heard is applied (as items, sendItem): the
  // database's answer to the first of two quick ticks can arrive before the second is in the phone's copy, without
  // "pending writes", and would untick the second (9C's CI run: Ship then left it behind).
  unsubs.push(onSnapshot(doc(db, "meta", "picklist"), { includeMetadataChanges: true }, s => {
    if ((s.metadata.hasPendingWrites || plInFlight) && knownPl) return;
    hearPl(s);
  }, () => {}));
  // Customer requests not yet answered (CR, ADR 0020): shown at the top of the pick list.
  unsubs.push(onSnapshot(query(collection(db, "requests"), where("status", "==", "open")), s => {
    onData({ requests: s.docs.map(d => requestOf(d)).sort((a, b) => a.at - b.at) });
  }, () => onData({ requests: [] })));
  // Drivers who said they will be late (DR:1), for the overview.
  unsubs.push(listenLate(l => onData({ late: l })));
  unsubs.push(onSnapshot(doc(db, "meta", "counts"), { includeMetadataChanges: true }, s => {
    if (s.metadata.hasPendingWrites && knownCounts) return;
    const f = s.exists() && s.data().faces || {};
    knownCounts = JSON.parse(JSON.stringify(f));
    onData({ counts: JSON.parse(JSON.stringify(f)) });
  }, () => {}));
  // Your own allowed-list entry: { admin: true } lets you change rack sizes, the floor plan and the allowed list.
  // While you're an admin, the whole list is heard too (Settings › People, SU:5a); it stops when that ends,
  // since the database would refuse it.
  let people = null, custs = null, alerts = null;
  const stopPeople = () => { if (people) { people(); people = null; } if (custs) { custs(); custs = null; } if (alerts) { alerts(); alerts = null; } };
  unsubs.push(stopPeople);
  if (user && user.email) unsubs.push(onSnapshot(doc(db, "allowed", user.email), s => {
    // Taken off the list (an admin's Remove, SU:5a): the database says so at once, so the phone needn't wait for the
    // next change to an item to be refused. Only the database's own answer counts, never this phone's copy.
    if (!s.exists() && !s.metadata.fromCache) { stopPeople(); onStatus({ refused: true }); return; }
    const admin = s.exists() && s.data().admin === true;
    onData({ admin });
    isAdmin = admin;
    if (!admin) { stopPeople(); onData({ people: null, customers: null, alerts: null }); return; }
    firstIn.then(() => { if (isAdmin) viewsHourly(); });
    if (people) return;
    // Until the database itself has answered once, this phone's copy may hold only some entries (your own, at least):
    // the list is "unknown" then, and Add waits, so nobody is added over an entry this phone hasn't seen.
    let heard = false;
    people = onSnapshot(collection(db, "allowed"), { includeMetadataChanges: true }, ps => {
      if (!ps.metadata.fromCache) heard = true;
      const list = ps.docs.map(d => ({ email: d.id, admin: d.data().admin === true }));
      onData({ people: { list, unknown: !heard } });
    }, () => { people = null; onData({ people: null }); });
    // Customer contacts (CV, Settings › Customer access): heard the same way, while an admin.
    let custHeard = false;
    custs = onSnapshot(collection(db, "customers"), { includeMetadataChanges: true }, cs => {
      if (!cs.metadata.fromCache) custHeard = true;
      const list = cs.docs.map(d => ({ email: d.id, view: String(d.data().view || ""), name: String(d.data().name || ""), emailDrops: d.data().emailDrops !== false }));
      onData({ customers: { list, unknown: !custHeard } });
    }, () => { custs = null; onData({ customers: null }); });
    // Settings › Email alerts (ADR 0021): who is ticked, and when the server part last sent an email or made a backup.
    alerts = onSnapshot(doc(db, "meta", "alerts"), a => {
      const d = a.exists() ? a.data() : {}, num = v => (typeof v === "number" ? v : 0), txt = v => (typeof v === "string" ? v : "");
      onData({ alerts: { to: Array.isArray(d.to) ? d.to.filter(e => typeof e === "string") : [], emailAt: num(d.emailAt), backupAt: num(d.backupAt), emailError: txt(d.emailError), backupError: txt(d.backupError) } });
    }, () => { alerts = null; onData({ alerts: null }); });
  }, () => { stopPeople(); onData({ admin: false, people: null }); }));
  // Settings › Billing (ADR 0027): the rates bills are worked out with, and the supplies price list Add supplies picks
  // from (everyone on the list, billing wave 2A); null until an admin first saves it.
  if (user && user.email) unsubs.push(listenBilling(d => onData({ billing: d })));
  // The floor plan: every phone redraws within seconds of an admin saving it.
  unsubs.push(onSnapshot(doc(db, "meta", "layout"), s => {
    onData({ layout: planOf(s.exists() ? s.data() : {}) });
  }, () => {}));
  // The company's name, logo and theme (SU:2b, SU:2c): the top of the map, the browser tab and the colours follow an admin's save.
  unsubs.push(onSnapshot(doc(db, "meta", "company"), s => {
    const d = s.exists() ? s.data() : {};
    onData({ company: { name: typeof d.name === "string" ? d.name : null, logo: typeof d.logo === "string" ? d.logo : null, theme: typeof d.theme === "string" ? d.theme : null, tooLongDays: d.tooLongDays, contact: d.contact, fields: d.fields } });
  }, () => {}));
  // Everything on hold for a customer or a job (ADR 0033).
  unsubs.push(onSnapshot(doc(db, "meta", "holds"), s => {
    const h = s.exists() ? s.data().holds : null;
    onData({ holds: Object.fromEntries(Object.entries(h || {}).filter(([, v]) => goodHold(v))) });
  }, () => {}));
  unsubs.push(onSnapshot(doc(db, "meta", "seq"), s => {
    const d = s.exists() ? s.data() : {};
    seq = { item: Number.isInteger(d.item) ? d.item : ITEM_START, blank: Number.isInteger(d.blank) ? d.blank : BLANK_START };
  }, () => {}));
  if (typeof window !== "undefined") {
    addEventListener("online", report); addEventListener("offline", report);
    // Customers' pages waiting to be saved are saved when the map is hidden or closed: a phone put away may not come
    // back for hours, and the page would show shipped items as in storage.
    const leaving = () => { if (listening && viewWant.size) saveViews(false, true); };
    addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", () => document.hidden && leaving());
  }
  refill();
  unsubs.push(() => { clearTimeout(viewTimer); viewTimer = 0; clearInterval(viewHour); viewHour = 0; listening = false; });
  return { firstIn, stop: () => unsubs.forEach(u => u()) };
}

// An item left both lists: deleted (an undone link, an admin's delete, the 60-day cleanup) or shipped more than 8 days ago.
// Asked once at a time per item (catch-up's deleted note and the lists can both ask).
const asking = new Set();
// true when the database answered (deleted or not), false when it couldn't be asked.
async function gone(id) {
  if (asking.has(id)) return true;
  asking.add(id);
  let s = null;
  try { s = await getDoc(doc(db, "items", id)); } catch (e) { return false; } finally { asking.delete(id); }
  if (s.exists()) return true;
  known.delete(id); onData({ items: new Map([[id, null]]) });
  return true;
}
// A deleted note heard on catch-up: only an item still in this phone's copy is read again (free when it isn't).
// true once the item is off this phone (or never was on it); false when the database couldn't be asked.
async function dropDeleted(id) {
  try { if (!(await getDocFromCache(doc(db, "items", id))).exists()) return true; } catch (e) { /* not in the copy */ return true; }
  return gone(id);
}

// ---- sending ----
// The pick list as heard from the database (meta/picklist).
let plInFlight = 0;
function hearPl(s) {
  const d = s.exists() ? s.data() : {}, ids = Array.isArray(d.ids) ? d.ids.filter(x => typeof x === "string") : [];
  knownPl = { ids, picked: (Array.isArray(d.picked) ? d.picked : []).filter(x => ids.includes(x)), asked: askedOf(d.asked, null) };
  onData({ pl: { ids: knownPl.ids.slice(), picked: knownPl.picked.slice(), asked: askedOf(d.asked, ids) } });
}
// A pick list save: once the last one on its way is done, the phone's copy (with any change from another phone heard
// meanwhile) is applied.
function sendPl(p) {
  plInFlight++;
  p.catch(() => failed({ words: "Your change to the pick list wasn't saved." })).finally(async () => {
    if (--plInFlight) return;
    let c = null;
    try { c = await getDocFromCache(doc(db, "meta", "picklist")); } catch (e) { return; /* not in the phone's copy: the listener brings it */ }
    if (!plInFlight) hearPl(c); // another save started meanwhile: its own end applies it
  });
}
// d: the item as sent. ship: the ship on its way this save belongs to (shipOnItsWay), which tells of a refusal itself.
// Refused, the item goes back to what the database has before anything is said.
async function sendItem(ref, p, d, ship) {
  const id = ref.id;
  inFlight.set(id, (inFlight.get(id) || 0) + 1);
  const ok = await p.then(() => true, () => false);
  await heardBack(ref);
  if (ship) ship.tell(id, ok);
  else if (!ok) failed({ item: { ...d, id } });
  // Its customer's page may have been saved with the change in it.
  if (!ok) touchViews([d.customer, known.get(id) && known.get(id).customer]);
}
async function heardBack(ref) {
  const id = ref.id, n = inFlight.get(id) - 1;
  if (n > 0) { inFlight.set(id, n); return; }
  inFlight.delete(id);
  let s = null;
  try { s = await getDocFromCache(ref); } catch (e) { return; }
  if (inFlight.has(id) || !known.has(id)) return;
  const d = s.exists() ? itemData(s) : null;
  if (!d || same(known.get(id), d)) return;
  known.set(id, d); onData({ items: new Map([[id, copy(d)]]) });
}
// Notes of labels printed, sent and not answered yet. One print can send several, and the phone hears each one back
// before the next is in its copy: without the ones still on their way, the checklist's step would untick for a moment.
const notesOut = new Set();
let hearPrinted = null; // what was last heard, told again
function withNotes(d) {
  const out = { ...d };
  for (const what of notesOut)
    for (const [k, v] of Object.entries(what)) out[k] = typeof v === "object" ? { ...out[k], ...v } : Math.max(v, out[k] || 0);
  return out;
}
function sendNote(what) {
  if (!db) return;
  notesOut.add(what);
  setDoc(doc(db, "meta", "printed"), what, { merge: true }).then(
    () => notesOut.delete(what),
    () => { if (notesOut.delete(what) && hearPrinted) hearPrinted(); failed({ words: "Which labels were printed wasn't saved." }); }, // refused: not printed after all
  );
}
// Rack labels printed for a rack added on screen (SU:3a): saved on its own, never with the rack's sizes (a print isn't
// an edit, so it can't put back a length or levels another admin changed), and only ever added.
export function markPrinted(id) {
  sendNote({ racks: { [id]: true } });
}
// Labels printed on a new copy, for the setup checklist (SU:4; anyone on the list, workers too): { faces: { R1e: true } },
// { shelves: { S1: true } },
// { floors: { A: true } }, { docks: 2 } or { importAt: time }. Only ever added; a number only ever made bigger (the
// caller sends one bigger than it has heard of).
export function markPrints(what) {
  sendNote(what);
}
const COUNT_LOST = "Your count wasn't saved.";
export function push({ items, racks, pl, counts }) {
  if (!db || closed) return;
  for (const it of items) {
    const d = toDoc(it), k = known.get(it.id), df = diffFields(k, d);
    if (!df.changed) continue;
    known.set(it.id, copy(d));
    touchViews([k && k.customer, d.customer]);
    const ref = doc(db, "items", it.id), ship = shipOnItsWay(it.id, k, d);
    // ch: when the database got this change (catch-up sync, ADR 0016); the rules refuse an item change without it.
    if (!k) sendItem(ref, setDoc(ref, { ...d, ch: serverTimestamp() }), d, ship);
    else { const u = { ...df.set, ch: serverTimestamp() }; df.removed.forEach(f => { u[f] = deleteField(); }); sendItem(ref, updateDoc(ref, u), d, ship); }
  }

  if (racks && knownRacks) {
    const now = pickRacks(racks), set = {};
    for (const [id, r] of Object.entries(now)) if (!same(knownRacks[id], r)) {
      // Saved with merge, and only what changed since this phone last heard: a depth or weight limit another admin
      // saved meanwhile isn't sent back as it was (standard 7). An emptied one is deleted on purpose; an older app,
      // which never sends either, leaves them alone.
      const k = knownRacks[id] || {}, out = { len: r.len, levels: r.levels };
      // A shelf's letter and kind are sent every time (they never change); levelsGuess goes once its levels are saved.
      if (r.kind === "shelf") {
        Object.assign(out, { kind: "shelf", letter: r.letter, reach: r.reach });
        if (!!r.levelsGuess !== !!k.levelsGuess) out.levelsGuess = r.levelsGuess ? true : deleteField();
      }
      // A rack added on screen (SU:3a): kind and letters every time (they never change once given); printed is only
      // ever added, never taken off (its labels may be up).
      if (r.kind === "rack") {
        Object.assign(out, { kind: "rack", sides: r.sides });
        if (!!r.levelsGuess !== !!k.levelsGuess) out.levelsGuess = r.levelsGuess ? true : deleteField();
        // gone: deleted before its labels were printed, and its letters given to another rack since.
        if (!!r.gone !== !!k.gone) out.gone = r.gone ? true : deleteField();
      }
      if (r.depth !== k.depth) out.depth = r.depth == null ? deleteField() : r.depth;
      // Bay length (4A, admins in Edit rack): only when changed here, like depth.
      if (r.bay !== k.bay) out.bay = r.bay == null ? deleteField() : r.bay;
      // Levels per bay (4A, admins in Edit rack): only the bays changed here, each whole, so a bay another admin saved
      // meanwhile stays as they saved it (standard 7).
      const wasB = k.bayLevels || {}, nowB = r.bayLevels || {}, bl = {};
      for (const n of new Set([...Object.keys(wasB), ...Object.keys(nowB)]))
        if (!same(wasB[n], nowB[n])) bl[n] = nowB[n] || deleteField();
      if (Object.keys(bl).length) out.bayLevels = bl;
      const was = k.maxWeight || {}, nowW = r.maxWeight || {}, mw = {};
      for (const l of new Set([...Object.keys(was), ...Object.keys(nowW)]))
        if (was[l] !== nowW[l]) mw[l] = nowW[l] == null ? deleteField() : nowW[l];
      if (Object.keys(mw).length) out.maxWeight = mw;
      set[id] = out;
      knownRacks[id] = r;
    }
    if (Object.keys(set).length) send(setDoc(doc(db, "meta", "racks"), { racks: set, updatedBy: me(), updatedAt: Date.now() }, { merge: true }), "Your change to the racks wasn't saved.");
  }
  if (pl && knownPl) {
    // asked (CR): only for items still on the list. was holds every entry saved, so one left behind (an older app's
    // Clear list, two phones at once) is deleted with the next change instead of piling up to the rules' 500.
    const asked = askedOf(pl.asked, pl.ids), was = knownPl.asked || {};
    const askSet = {};
    for (const id of new Set([...Object.keys(asked), ...Object.keys(was)])) if (asked[id] !== was[id]) askSet[id] = asked[id] ?? deleteField();
    const add = pl.ids.filter(x => !knownPl.ids.includes(x)), rem = knownPl.ids.filter(x => !pl.ids.includes(x));
    const addP = pl.picked.filter(x => !knownPl.picked.includes(x)), remP = knownPl.picked.filter(x => !pl.picked.includes(x));
    if (add.length + rem.length + addP.length + remP.length + Object.keys(askSet).length) {
      const ref = doc(db, "meta", "picklist"), b = writeBatch(db), up = {}, down = {};
      if (add.length) up.ids = arrayUnion(...add);
      if (addP.length) up.picked = arrayUnion(...addP);
      if (rem.length) down.ids = arrayRemove(...rem);
      if (remP.length) down.picked = arrayRemove(...remP);
      if (Object.keys(askSet).length) up.asked = askSet;
      if (Object.keys(up).length) b.set(ref, up, { merge: true });
      if (Object.keys(down).length) b.set(ref, down, { merge: true });
      knownPl = { ids: pl.ids.slice(), picked: pl.picked.slice(), asked };
      sendPl(b.commit());
      // Their customers' views say which items are on the list.
      if (add.length + rem.length) touchViews([...add, ...rem].map(id => known.get(id) && known.get(id).customer), PICK_WAIT);
    }
  }
  if (counts && knownCounts) {
    const set = {}, del = {};
    for (const [f, c] of Object.entries(counts)) if (!same(knownCounts[f], c)) set[f] = c;
    for (const f of Object.keys(knownCounts)) if (!(f in counts)) del["faces." + f] = deleteField();
    if (Object.keys(set).length) send(setDoc(doc(db, "meta", "counts"), { faces: set }, { merge: true }), COUNT_LOST);
    if (Object.keys(del).length) send(updateDoc(doc(db, "meta", "counts"), del), COUNT_LOST);
    knownCounts = JSON.parse(JSON.stringify(counts));
  }
}

// Deletes one item: one that needs a spot (Undo of a link, or Delete on the Needs a spot card), or any item that hasn't
// shipped (Delete item, 9B, an admin only). Items are never deleted just because they dropped out of a phone's list. If the database refuses (linked over 2 hours ago, by someone else),
// the promise fails so the screen can say why, and Firestore hands the item back to the listener, which puts it back
// on the map (checked in tests/emulator.test.js).
// A deleted note (deleted/<id>, its time) goes with it, so phones catching up take it off their map too (ADR 0016).
// Written by anyone on the list (a worker's Undo of a link) or an admin (Delete on the Needs a spot card, Delete item).
export function deleteItem(id) {
  const k = known.get(id);
  known.delete(id);
  if (k) touchViews([k.customer]);
  const b = writeBatch(db);
  b.delete(doc(db, "items", id));
  b.set(doc(db, "deleted", id), { at: serverTimestamp() });
  return counted(b.commit());
}

// ---- the shipping record (5B, ADR 0023) ----
// Saves the records src/shipments.js made for items just shipped (queued while offline, like every change). Made by
// anyone on the list (a worker ships from the pick list or a dock label). A record with a customer also gets its
// customer's copy (shipped history, 6B: customerCopyOf), same id, in the same batch, so there is never one without the
// other. Returns [{ id, view }] for Undo (view "" for no customer: no copy).
// A batch each, as the database limits how many other documents one batch may look up (a copy looks up its record).
//
// The items are saved on their own (push), so the database can refuse some of them, minutes later after no signal. The
// record is sent with them rather than after them: a ship it accepts is then complete even if the phone is put away at
// once. For one it refuses, the record is taken back and saved again without the items that stayed (settleShip). Until
// every answer is in, the ship is written down on this phone, so one answered after the map was closed is looked at the
// next time it opens (checkShips, standard 45). The items and their records aren't one batch: the emulator allows it, but
// the limits on a whole batch in the real database couldn't be tried, and one refused item would hold back the rest.
export function recordShipments(list) {
  if (!db || !list.length) return [];
  const recs = list.map(rec => ({ id: newId(), redo: newId(), rec }));
  const ids = recs.flatMap(r => r.rec.items.map(x => x.id)), ship = { key: recs[0].id, recs }, went = new Set();
  const waiting = new Set(ids);
  let all;
  const items = new Promise(done => { all = done; });
  ship.at = list[0].at;
  ship.waits = id => waiting.has(id);
  ship.tell = (id, ok) => { if (ok) went.add(id); if (waiting.delete(id) && !waiting.size) all(); };
  onItsWay.set(ship.key, ship);
  keepShip({ key: ship.key, recs });
  const saved = recs.map(({ id, rec }) => { const b = writeBatch(db); saveBoth(b, id, rec); return b.commit().then(() => true, () => false); });
  Promise.all([Promise.all(saved), items]).then(([saved]) => settleShip(ship, went, saved));
  return recs.map(({ id, rec }) => ({ id, view: copyView(rec) }));
}
const copyView = rec => (customerCopyOf(rec) ? rec.view : "");
// saved: the database's time, as against at (the phone's time when it shipped, which may be offline a while).
function saveBoth(b, id, rec) {
  const copy = customerCopyOf(rec);
  b.set(doc(db, "shipments", id), { ...rec, saved: serverTimestamp() });
  if (copy) b.set(doc(db, "views", rec.view, "shipped", id), { ...copy, saved: serverTimestamp() });
}
// A record and its customer's copy, deleted together (firestore.rules refuses a copy's delete while its record stays).
function dropBoth(b, id, view) {
  b.delete(doc(db, "shipments", id));
  if (view) b.delete(doc(db, "views", view, "shipped", id));
}
// Ships the database hasn't answered in full. onItsWay: made since this page opened. In the browser storage, by key:
// { key, recs: [{ id, redo: the id of the record saved instead, rec }], told: what stayed was said already }.
const onItsWay = new Map();
const shipsKey = () => "wm-ships-" + (db && db.app && db.app.options.projectId || "") + "-" + uid();
function loadShips() {
  try { const m = JSON.parse(localStorage.getItem(shipsKey()) || "null"); return m && typeof m === "object" ? m : {}; } catch (e) { return {}; }
}
function saveShips(m) { try { localStorage.setItem(shipsKey(), JSON.stringify(m)); } catch (e) { /* private mode, or full: only while the page stays open */ } }
function keepShip(s) { saveShips({ ...loadShips(), [s.key]: s }); }
function forgetShip(key) { const m = loadShips(); onItsWay.delete(key); if (m[key]) { delete m[key]; saveShips(m); } }
// The ship this save of an item is part of, if it is the one that ships it.
function shipOnItsWay(id, was, d) {
  if (d.status !== "shipped" || (was && was.shippedAt === d.shippedAt)) return null;
  return [...onItsWay.values()].find(s => s.at === d.shippedAt && s.waits(id)) || null;
}
// Every item and record of a ship is answered. went: the ids of the items that shipped. saved: for each record, whether
// it is in the database. Records lose the items that stayed, and the screen is told.
function settleShip(ship, went, saved) {
  const mine = loadShips()[ship.key] || onItsWay.get(ship.key);
  if (!mine) return; // undone meanwhile, and its records went with it
  const stayed = [], moved = [], noSlip = [], sent = [];
  ship.recs.forEach(({ id, redo, rec }, k) => {
    const rows = rec.items.filter(r => went.has(r.id)), off = rec.items.filter(r => !went.has(r.id));
    stayed.push(...off.map(r => ({ ...r, customer: rec.customer })));
    if (!saved[k]) { if (rows.length) noSlip.push(rec.slip || ""); return; }
    if (!off.length) return;
    const b = writeBatch(db), view = copyView(rec);
    dropBoth(b, id, view);
    if (rows.length) saveBoth(b, redo, { ...rec, items: rows });
    sent.push(b.commit());
    moved.push({ was: id, now: rows.length ? { id: redo, view } : null });
  });
  // Written down until the records are right, so closing the map now doesn't leave one behind. Refused when another tab
  // did it first, or the ship is over 8 days old: nothing more can be done here.
  if (sent.length) { keepShip({ key: mine.key, recs: mine.recs, told: true }); Promise.allSettled(sent).then(r => {
    if (r.every(x => x.status === "fulfilled" || (x.reason && x.reason.code === "permission-denied"))) forgetShip(ship.key);
    // The database takes a record back for 8 days only (firestore.rules): a phone without signal for longer.
    if (r.some(x => x.status === "rejected") && Date.now() - ship.recs[0].rec.at > 8 * 864e5) failed({ words: "A packing slip still lists items that didn't ship." });
  }); }
  else forgetShip(ship.key);
  if (mine.told || !(stayed.length || noSlip.length)) return;
  failed({ ship: { at: ship.recs[0].rec.at, dock: ship.recs[0].rec.dock, stayed, moved, noSlip } });
  touchViews(stayed.map(r => r.customer));
}
// Once the map has opened (src/app.js): ships made on this phone whose answers came, or will come, after the map was
// closed. With no signal it waits for it.
export async function checkShips() {
  const open = Object.values(loadShips()).filter(s => s && Array.isArray(s.recs) && !onItsWay.has(s.key));
  if (!open.length) return;
  try {
    await waitForPendingWrites(db);
    for (const s of open) {
      const went = new Set(), { at } = s.recs[0].rec;
      await Promise.all(s.recs.flatMap(({ rec }) => rec.items.map(async ({ id }) => {
        const d = await getDocFromServer(doc(db, "items", id)), x = d.exists() ? d.data() : null;
        // Shipped then, even if it came back since (its history says so), or shipped so long ago the cleanup took it.
        if (x ? x.shippedAt === at || (x.hist || []).some(h => h && h.how === "ship" && h.slip && h.slip === rec.slip) : Date.now() - at > 59 * 864e5) went.add(id);
      })));
      const saved = await Promise.all(s.recs.map(async ({ id }) => (await getDocFromServer(doc(db, "shipments", id))).exists()));
      settleShip(s, went, saved);
    }
  } catch (e) { if (typeof window !== "undefined") addEventListener("online", checkShips, { once: true }); /* no signal: looked at again when it is back, or the next time the map opens */ }
}
// Undo of a ship: it didn't ship, so its records and their copies go. Only by the person who shipped, within 8 days
// (firestore.rules, as long as a phone keeps shipped items). Refused later than that, the record stays and nothing is
// said: the item's own history shows it back. list: what recordShipments returned (an older app saved bare ids).
export function dropShipments(list) {
  if (!db || !list || !list.length) return;
  const gone = list.map(x => (typeof x === "string" ? { id: x, view: "" } : x));
  for (const s of [...Object.values(loadShips()), ...onItsWay.values()])
    if (s.recs.some(r => gone.some(x => x.id === r.id || x.id === r.redo))) forgetShip(s.key);
  for (const { id, view } of gone) { const b = writeBatch(db); dropBoth(b, id, view); b.commit().catch(() => {}); }
}

// ---- the floor plan (meta/layout): saved whole, with a revision number (ADR 0008) ----
// items: null means nothing saved yet (the built-in plan). prev: the version before the last save, if any.
function planOf(d) {
  return {
    items: Array.isArray(d.items) ? copy(d.items) : null, rev: Number.isInteger(d.rev) ? d.rev : 0,
    by: typeof d.updatedBy === "string" ? d.updatedBy : "", at: typeof d.updatedAt === "number" ? d.updatedAt : 0,
    prev: d.prev && Array.isArray(d.prev.items) ? copy(d.prev.items) : null
  };
}
// Saves the whole floor plan, if nobody else has saved since baseRev (the revision editing started from).
// Returns { rev } when saved, or { conflict: <their plan> } without saving, so the admin can choose whose to keep:
// keeping yours is saving again with baseRev = conflict.rev. The plan it replaces is kept as prev.
export async function saveLayout(items, baseRev) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("You're offline. Connect to the internet to save the floor plan; your changes are still here.");
  const ref = doc(db, "meta", "layout");
  const go = runTransaction(db, async tx => {
    const s = await tx.get(ref), d = s.exists() ? s.data() : {}, cur = planOf(d);
    if (cur.rev !== baseRev) return { conflict: cur };
    const out = { v: PLAN_VERSION, items: copy(items), rev: cur.rev + 1, updatedBy: me(), updatedAt: Date.now() };
    if (cur.items) {
      out.prev = { items: d.items, rev: cur.rev, updatedBy: cur.by || "Someone" };
      if (cur.at) out.prev.updatedAt = cur.at;
    }
    tx.set(ref, out);
    return { rev: out.rev };
  });
  // No time limit: a save given up on too early could still go through afterwards. Firestore retries, then fails.
  try { return await go; }
  catch (e) {
    if (e && e.code === "permission-denied") throw new Error("The floor plan couldn't be saved. Check you're still an admin, then try again.");
    throw new Error("The floor plan couldn't be saved. Check the connection and press Save again; your changes are still here.");
  }
}

// ---- the company's name, logo, theme and Stored too long's limit (meta/company, SU:2b, SU:2c; admins only) ----
// Sends only what changed: { name }, { logo } (logo null removes it), { theme }, { tooLongDays }, { contact } or { fields }, so an admin saving the name never
// puts back an older logo or theme, or the other way round (standard 7). Kept on the phone and sent later when offline, like other changes.
// Not who saved it: anyone signed in can read meta/company, strangers too.
export function saveCompany(ch) {
  const out = {};
  if ("name" in ch) out.name = ch.name;
  if ("logo" in ch) out.logo = ch.logo == null ? deleteField() : ch.logo;
  if ("theme" in ch) out.theme = ch.theme;
  // Stored too long's limit (admins, Settings › Stored too long): whole days, 0 for off.
  if ("tooLongDays" in ch) out.tooLongDays = ch.tooLongDays;
  // Who to contact on the not-authorized page (Settings › Company); "" removes it.
  if ("contact" in ch) out.contact = ch.contact ? ch.contact : deleteField();
  // What you track (admins, set up and Settings): the whole choice, { po, itemNo, own } (checkFields in src/fields.js).
  if ("fields" in ch) out.fields = ch.fields;
  send(setDoc(doc(db, "meta", "company"), out, { merge: true }), "Your change to the company's settings wasn't saved.");
}

// A group hold (ADR 0033), put on (hold: { customer, job?, why, by, t }) or released (null) by an admin, from an item's
// details, a load's pop-up or the Storage report. One a save, so two admins' holds both stay.
export const saveHold = (key, hold) =>
  send(setDoc(doc(db, "meta", "holds"), { holds: { [key]: hold || deleteField() }, last: key }, { merge: true }), "Your change to what's on hold wasn't saved.");

// The allowed list (SU:5a, admins only; the rules refuse anyone else and anyone's change to their own entry).
// Adding someone already on it only sets their admin flag; the screen says so before it gets here.
const PEOPLE_LOST = "Your change to who can use the map wasn't saved.", CUSTOMERS_LOST = "Your change to customer access wasn't saved.";
export const addPerson = (email, admin) => send(setDoc(doc(db, "allowed", email), { admin: !!admin }, { merge: true }), PEOPLE_LOST);
export const setAdmin = (email, admin) => send(updateDoc(doc(db, "allowed", email), { admin: !!admin }), PEOPLE_LOST);
export const removePerson = email => send(deleteDoc(doc(db, "allowed", email)), PEOPLE_LOST);
// Settings › Email alerts (ADR 0021), admins: tick or untick one email, keeping any other admin's tick made meanwhile.
export const setAlert = (email, on) => send(setDoc(doc(db, "meta", "alerts"), { to: on ? arrayUnion(email) : arrayRemove(email) }, { merge: true }), "Your change to email alerts wasn't saved.");

// ---- customer access (CV, ADR 0018) ----
// Customer contacts (Settings › Customer access, admins only; the rules refuse anyone else, and an email on the
// allowed list). view: the customer's key (viewKey in src/storage.js); name: the customer's name as shown.
// Merged, so giving a contact another customer keeps their emailDrops tick.
export const addCustomer = (email, name) => send(setDoc(doc(db, "customers", email), { view: viewKey(name), name: String(name).replace(/\s+/g, " ").trim().slice(0, 80) }, { merge: true }), CUSTOMERS_LOST);
// Email them drop-offs (DR:3), admins. emailDrops: true or false; a contact without it is ticked.
export const setCustomerEmails = (email, on) => send(updateDoc(doc(db, "customers", email), { emailDrops: on }), CUSTOMERS_LOST);
export const removeCustomer = email => send(deleteDoc(doc(db, "customers", email)), CUSTOMERS_LOST);

// Customer views: staff phones (anyone on the list) save each customer's summary from the items they hold, so a
// customer's visit reads one document and never an item. Saved VIEW_WAIT after this phone changes a customer's item
// (a run of moves makes one save), and by an admin's phone at most hourly for every customer. A view is saved only
// when it differs from what this phone saved last (kept in its browser storage), so most passes write nothing.
export let VIEW_WAIT = 60000;
export const VIEW_EVERY = 3600000;
export function viewWait(ms) { VIEW_WAIT = ms; } // the browser test and the emulator tests wait less
let viewTimer = 0, viewHour = 0, viewDue = 0;
const viewWant = new Map(); // key -> the customer's name, for views waiting to be saved
const viewsKey = () => "wm-views-" + (db && db.app && db.app.options.projectId || "") + "-" + uid();
function viewMarks() {
  try { const m = JSON.parse(localStorage.getItem(viewsKey()) || "null"); return m && typeof m === "object" && m.v ? m : { v: {}, all: 0 }; }
  catch (e) { return { v: {}, all: 0 }; }
}
function keepMarks(m) { try { localStorage.setItem(viewsKey(), JSON.stringify(m)); } catch (e) { /* private mode: saves again next time */ } }
// A short fingerprint of a view, to tell whether it changed (FNV-1a).
function print(v) {
  const t = JSON.stringify(v);
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + "." + t.length;
}
// wait: VIEW_WAIT after an item change; PICK_WAIT after the pick list's change (QA wave 3), so a customer whose
// request was just added sees "On the pick list" on their items in seconds, not a minute.
const PICK_WAIT = 1500;
function touchViews(names, wait = VIEW_WAIT) {
  let any = false;
  for (const n of names) { const k = viewKey(n); if (k) { viewWant.set(k, n); any = true; } }
  if (!any || !db) return;
  // A save already due sooner stays sooner.
  const due = Date.now() + Math.min(wait, VIEW_WAIT);
  if (viewTimer && viewDue <= due) return;
  clearTimeout(viewTimer);
  viewDue = due;
  viewTimer = setTimeout(() => saveViews(false), due - Date.now());
}
// all: every customer this phone knows of, and every view it saved before (so a customer whose items all left
// empties); else only those waiting. Returns how many were saved.
// leaving: the map is being hidden or closed, so the save may be cut off. Its mark is left open ("") then, as for one
// the database refused, and the next pass saves it again.
export function saveViews(all = false, leaving = false) {
  // Not once signed out, or switched: the page is about to start again.
  if (!db || closed || (auth && auth.currentUser?.uid !== uid())) return 0;
  clearTimeout(viewTimer);
  viewTimer = 0;
  // Rows say whether they're on the pick list: not saved while listening before the list is heard, or every row
  // would say no.
  if (!knownPl && listening) { viewDue = Date.now() + 2000; viewTimer = setTimeout(() => saveViews(all), 2000); return 0; }
  const built = viewsOf([...known.values()], Date.now(), knownPl ? knownPl.ids.map(id => known.has(id) && known.get(id).code) : []), m = viewMarks(), keys = new Set(all ? [...built.keys(), ...Object.keys(m.v)] : viewWant.keys());
  let n = 0;
  for (const k of keys) {
    const was = m.v[k], v = built.get(k) || emptyView(viewWant.get(k) || (was && was.n)), f = print(v);
    if (was && was.f === f) continue;
    const p = setDoc(doc(db, "views", k), { ...v, at: serverTimestamp() });
    p.catch(() => { const now = viewMarks(); now.v[k] = { f: "", n: v.name }; keepMarks(now); });
    send(p, "These customers' pages weren't updated:", [v.name || "No name"]);
    if (leaving) m.v[k] = { f: "", n: v.name };
    else if (v.count) m.v[k] = { f, n: v.name };
    else delete m.v[k];
    n++;
  }
  viewWant.clear();
  if (all) m.all = Date.now();
  keepMarks(m);
  return n;
}
// An admin's phone: every customer's view, now if the last pass was over an hour ago, then hourly while open.
function viewsHourly() {
  if (!viewHour) viewHour = setInterval(() => { if (isAdmin) saveViews(true); }, VIEW_EVERY);
  const last = viewMarks().all;
  if (!(last > 0 && Date.now() - last < VIEW_EVERY && last <= Date.now())) saveViews(true);
}

// A customer contact's page (CV, src/customer.js). Their own entry, or null when there is none (not a customer).
// Throws when the database couldn't be asked (offline).
export async function customerLink(email) {
  const s = await getDoc(doc(db, "customers", email));
  if (!s.exists()) return null;
  const d = s.data();
  return { view: String(d.view || ""), name: String(d.name || "") };
}
// Listens to the contact's entry and their customer's view. fn({ view }) on each change; fn({ gone: true }) once the
// entry is removed or pointed elsewhere (the page reloads), fn({ error }) when the database refuses.
export function listenView(email, key, fn) {
  const offs = [
    onSnapshot(doc(db, "customers", email), s => {
      if (s.metadata.fromCache) return;
      if (!s.exists() || s.data().view !== key) fn({ gone: true });
      // Not when signing out stopped the database: the page would start again half way, still signed in.
    }, () => closed || fn({ gone: true })),
    onSnapshot(doc(db, "views", key), s => {
      if (!s.exists()) return fn({ view: null });
      const d = s.data();
      fn({ view: { ...d, at: d.at && d.at.toMillis ? d.at.toMillis() : 0 } });
    }, e => fn({ error: e && e.code })),
  ];
  return () => offs.forEach(o => o());
}

// Shipped history (6B): a customer contact's own customer's shipments, newest first, at most n of them (their page
// asks for more with Show older). since: only those shipped after that time (ms). fn(list) on each change, list: [{ id, at, dock, slip, items, drops }]; fn(null) when the
// database refuses. drops: written by the server part only (DR:3, functions/driver-alerts.js).
export function listenShipped(key, n, fn, since) {
  const after = since ? [where("at", ">", since)] : [];
  return onSnapshot(query(collection(db, "views", key, "shipped"), ...after, orderBy("at", "desc"), limit(n)), s => {
    fn(s.docs.map(d => {
      const x = d.data();
      return { id: d.id, at: Number(x.at) || 0, dock: Number(x.dock) || 0, slip: String(x.slip || ""), items: Array.isArray(x.items) ? x.items : [], drops: Array.isArray(x.drops) ? x.drops : [] };
    }));
  }, () => fn(null));
}

// Shipped (9A): every customer's shipping records, newest first, at most n of them (staff's Shipped page asks for more
// with Show older). Read by anyone on the list (firestore.rules shipments). fn(list) on each change, list:
// [{ id, at, dock, by, customer, slip, items }]; fn(null) when the database refuses. Returns the stop function.
const shipmentOf = d => {
  const x = d.data();
  return { id: d.id, at: Number(x.at) || 0, dock: Number(x.dock) || 0, by: String(x.by || ""), customer: String(x.customer || ""), slip: String(x.slip || ""), items: Array.isArray(x.items) ? x.items : [] };
};
export function listenShipments(n, fn) {
  return onSnapshot(query(collection(db, "shipments"), orderBy("at", "desc"), limit(n)), s => fn(s.docs.map(shipmentOf)), () => fn(null));
}
// Ask (ADR 0035): a question, read by the AI on the server part (functions/index.js askQuestion): what to look for.
let fns = null;
export async function askServer(q, today) {
  const F = await import("firebase/functions");
  if (!fns) {
    fns = F.getFunctions(db.app);
    if (import.meta.env?.VITE_EMULATORS === "1") F.connectFunctionsEmulator(fns, "127.0.0.1", 5001);
  }
  return (await F.httpsCallable(fns, "askQuestion", { timeout: 40000 })({ q, today })).data;
}
// Shipments read once for Ask, newest first: those of the days from and to ("2027-01-02", or null), at most
// ASK_SHIPS. key: a customer contact's own copies, else every customer's. { list, more (there may be older ones) }.
const ASK_SHIPS = 200;
export async function shipmentsBetween(from, to, key = "") {
  const at = [];
  if (from) at.push(where("at", ">=", new Date(`${from}T00:00:00`).getTime()));
  if (to) at.push(where("at", "<=", new Date(`${to}T23:59:59.999`).getTime()));
  const col = key ? collection(db, "views", key, "shipped") : collection(db, "shipments");
  const list = (await getDocs(query(col, ...at, orderBy("at", "desc"), limit(ASK_SHIPS)))).docs.map(shipmentOf);
  return { list, more: list.length === ASK_SHIPS };
}
// The records with this packing slip number (PS-20261217-014), however old: a slip number asked about on the phone
// may be older than the shipments the page has loaded. Resolves [] when none or the database can't be reached.
export function findSlip(no) {
  return getDocs(query(collection(db, "shipments"), where("slip", "==", no), limit(5))).then(s => s.docs.map(shipmentOf), () => []);
}

// ---- customer requests (CR, ADR 0020) ----
// A request as the screens use it: { id, view, name, by, codes, note, status, at (ms) }.
function requestOf(s) {
  const d = s.data({ serverTimestamps: "estimate" });
  return {
    id: s.id, view: String(d.view || ""), name: String(d.name || ""), by: String(d.by || ""),
    codes: Array.isArray(d.codes) ? d.codes.filter(c => typeof c === "string") : [], note: String(d.note || ""),
    status: String(d.status || ""), at: d.at && d.at.toMillis ? d.at.toMillis() : 0,
  };
}
// The pick list's "Requested by" names, only for items on the list (ids null: every entry).
const askedOf = (a, ids) => Object.fromEntries(Object.entries(a && typeof a === "object" ? a : {}).filter(([id, n]) => (!ids || ids.includes(id)) && typeof n === "string"));
export const REQUEST_KEEP_DAYS = 60;
// Made by a customer contact, from their page: the labels they ticked and an optional note. link: their { view, name }.
// Resolves once the database has it; rejects when it is refused or can't be reached.
export function sendRequest(link, by, codes, note) {
  return counted(setDoc(doc(collection(db, "requests")), {
    view: link.view, name: link.name, by, codes: [...new Set(codes)].slice(0, REQUEST_MAX),
    note: String(note || "").trim().slice(0, REQUEST_NOTE_MAX), status: "open", at: serverTimestamp(),
  }));
}
// A customer contact's own customer's requests, newest first. fn(list) on each change.
export function listenRequests(key, fn) {
  return onSnapshot(query(collection(db, "requests"), where("view", "==", key)), s => {
    fn(s.docs.map(d => requestOf(d)).sort((a, b) => b.at - a.at));
  }, () => {});
}
// Staff, from the pick list (anyone on the list): "added" once its items are on the pick list, or "dismissed".
// Who answered isn't saved: the customer reads the request, and never learns who did what (ADR 0018).
export const answerRequest = (id, status) => send(updateDoc(doc(db, "requests", id), { status }), "Your answer to the customer's request wasn't saved.");

// ---- signing out (src/signout.js, ADR 0034) ----
export const refused = () => refusals;
// For a save whose screen hears of a refusal itself: signing out must still not hide it.
const counted = p => { p.catch(() => { refusals++; }); return p; };
// How many changes made on this device the database hasn't taken yet, whoever made them; null when it can't be told.
// Firestore has no count of its own, so its list of waiting writes is read (the browser test checks the number). A
// customer's page saved along with a change isn't counted: it is worked out again from the items.
export async function waitingCount() {
  if (!db || !keeps) return null;
  // Never more than 3 seconds: a copy another tab is deleting can't be opened, and the buttons mustn't wait for it.
  return Promise.race([readWaiting(), new Promise(r => setTimeout(r, 3000, null))]);
}
async function readWaiting() {
  const name = `firestore/${db.app.name}/${db.app.options.projectId}/main`;
  try {
    const idb = await new Promise((yes, no) => {
      const r = indexedDB.open(name);
      r.onupgradeneeded = () => r.transaction.abort(); // none there: don't make an empty one
      r.onsuccess = () => yes(r.result);
      r.onerror = () => no(r.error);
    });
    try {
      const rows = await new Promise((yes, no) => {
        const r = idb.transaction("mutations").objectStore("mutations").getAll();
        r.onsuccess = () => yes(r.result);
        r.onerror = () => no(r.error);
      });
      const path = m => (m.update && m.update.name) || m.delete || (m.transform && m.transform.document) || "";
      return rows.filter(row => row.mutations.some(m => !path(m).includes("/documents/views/"))).length;
    } finally { idb.close(); }
  } catch (e) { return null; }
}
// Resolves once everything made here is sent, answered and followed up: customers' pages due, ships (packing slips put
// right) and whatever extra adds. With no signal it waits.
export async function settle(extra) {
  if (viewWant.size) saveViews(false);
  await waitForPendingWrites(db);
  await checkShips();
  const busy = () => inFlight.size || onItsWay.size || plInFlight;
  for (let i = 0; i < 50 && busy(); i++) await new Promise(r => setTimeout(r, 100));
  if (extra) await extra();
  await waitForPendingWrites(db);
}
// Stops the database for good: nothing is read or sent after this, and the page has to start again.
export async function close() {
  closed = true;
  listening = false;
  clearTimeout(viewTimer);
  clearInterval(viewHour);
  viewTimer = viewHour = 0;
  viewWant.clear();
  await terminate(db);
}
// The copy kept on this device. Only before the database starts, or after close(). It waits while another tab holds it.
export const clearCopy = d => clearIndexedDbPersistence(d);

// ---- label numbers ----
// Each phone keeps a few item-label numbers reserved, so it can label new arrivals offline.
const codesKey = () => "wm-codes-" + uid();
function loadCodes() { try { const l = JSON.parse(localStorage.getItem(codesKey()) || "[]"); return Array.isArray(l) ? l.filter(Number.isInteger) : []; } catch (e) { return []; } }
function saveCodes(l) { try { localStorage.setItem(codesKey(), JSON.stringify(l)); } catch (e) { /* private mode: numbers are reserved again next time */ } }
async function reserve(field, n, start) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
  const ref = doc(db, "meta", "seq");
  const go = runTransaction(db, async tx => {
    const s = await tx.get(ref), d = s.exists() ? s.data() : {};
    const at = Number.isInteger(d[field]) ? d[field] : start;
    tx.set(ref, { [field]: at + n }, { merge: true });
    return at;
  });
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 12000));
  return Promise.race([go, timeout]);
}
let refilling = null;
function refill() {
  if (refilling || !db || loadCodes().length >= 8) return refilling;
  refilling = reserve("item", 20, ITEM_START)
    .then(at => { saveCodes([...loadCodes(), ...Array.from({ length: 20 }, (_, k) => at + k)]); })
    .catch(() => {}).finally(() => { refilling = null; });
  return refilling;
}
export function takeCode(isUsed) {
  const list = loadCodes();
  while (list.length) { const c = codeFor(list.shift()); saveCodes(list); if (!isUsed(c)) { refill(); return c; } }
  refill();
  // Offline with no reserved numbers left: a random number from a range nobody hands out.
  for (;;) { const c = codeFor(FALLBACK_START + Math.floor(Math.random() * (BLANK_START - FALLBACK_START))); if (!isUsed(c)) return c; }
}
// Import items (SU:1): `n` item-label codes at once, claimed from the database so no other phone gets them.
// Codes another item already has (an offline phone's fallback code) are passed over and more are claimed.
export async function reserveItems(n, isUsed) {
  const out = [];
  try {
    while (out.length < n) {
      const want = n - out.length, at = await reserve("item", want, ITEM_START);
      for (let k = 0; k < want; k++) { const c = codeFor(at + k); if (!isUsed(c) && !out.includes(c)) out.push(c); }
    }
  } catch (e) { throw new Error("Connect to the internet to import items, so no two items get the same label."); }
  return out;
}
export const blankNext = () => seq.blank;
// Has a label with this code been handed out, as far as this phone has heard? (Not one printed since it lost signal.)
export function labelKnown(code) {
  const n = numberOf(code);
  return (n >= ITEM_START && n < seq.item) || (n >= BLANK_START && n < seq.blank);
}
export async function reserveBlank(n) {
  try { const at = await reserve("blank", n, BLANK_START); seq.blank = Math.max(seq.blank, at + n); return at; }
  catch (e) { throw new Error("Connect to the internet to print blank labels, so no two sheets get the same numbers."); }
}

// ---- packing slip numbers (6A, src/slip.js) ----
// PS-date-count: each phone keeps a few of today's counts, taken from meta/seq (slipDay, slip) a few at a time, so a
// ship offline still gets a number at once. Counts another phone took are skipped, so a day's slips may jump (001,
// 002, 004). Offline with none left for today: a count from 900 to 999, which the database never hands out.
const SLIP_BLOCK = 3;
const slipsKey = () => "wm-slips-" + (db && db.app && db.app.options.projectId || "") + "-" + uid();
function loadSlips(day) {
  try { const s = JSON.parse(localStorage.getItem(slipsKey()) || "{}"); return s.day === day && Array.isArray(s.n) ? s.n.filter(Number.isInteger) : []; }
  catch (e) { return []; }
}
function saveSlips(day, n) { try { localStorage.setItem(slipsKey(), JSON.stringify({ day, n })); } catch (e) { /* private mode: taken again next time */ } }
let slipRefill = null;
// Takes SLIP_BLOCK more of today's counts when fewer than SLIP_BLOCK are kept. Called when the pick list or the
// scanner opens, and after a ship.
export function refillSlips(day = slipDay()) {
  if (slipRefill || !db || loadSlips(day).length >= SLIP_BLOCK) return slipRefill;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const ref = doc(db, "meta", "seq");
  const go = runTransaction(db, async tx => {
    const s = await tx.get(ref), d = s.exists() ? s.data() : {};
    const at = d.slipDay === day && Number.isInteger(d.slip) ? d.slip : 0;
    if (at + SLIP_BLOCK > 899) return [];
    tx.set(ref, { slipDay: day, slip: at + SLIP_BLOCK }, { merge: true });
    return Array.from({ length: SLIP_BLOCK }, (_, k) => at + k + 1);
  });
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 12000));
  slipRefill = Promise.race([go, timeout])
    .then(n => { if (slipDay() === day) saveSlips(day, [...loadSlips(day), ...n]); })
    .catch(() => {}).finally(() => { slipRefill = null; });
  return slipRefill;
}
// n slip numbers for items shipping now, at once (never waits).
export function takeSlips(n, now = Date.now()) {
  const day = slipDay(now), kept = loadSlips(day), out = [];
  while (out.length < n && kept.length) out.push(slipNo(day, kept.shift()));
  saveSlips(day, kept);
  while (out.length < n) { const no = slipNo(day, 900 + Math.floor(Math.random() * 100)); if (!out.includes(no)) out.push(no); }
  refillSlips(day);
  return out;
}

// ---- Download everything (admins, Settings) ----
// Reads every document of this copy from the database itself, not the phone's copy, so the file is complete and
// current; offline it throws. Admins only: the rules let only admins list the allowed list. Costs one read per
// document, once per press. Database times become { $timestamp: "…Z" } (to the millisecond) in data.json. Any other
// kind of database value (bytes, a place, a reference: none are saved today) stops the file rather than write it wrong.
const plainValue = v => {
  if (v instanceof Timestamp) return { $timestamp: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(plainValue);
  if (v === null || typeof v !== "object") return v;
  if (Object.getPrototypeOf(v) !== Object.prototype) throw new Error("Download everything: a value it can't write");
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainValue(x)]));
};
// collections, metas, under: the names to read (BACKUP_COLLECTIONS, BACKUP_META, BACKUP_UNDER in src/backup.js, which is loaded only on a press).
export async function readEverything(collections, metas, under = {}) {
  const all = async name =>
    Object.fromEntries((await getDocsFromServer(collection(db, name))).docs.map(d => [d.id, plainValue(d.data())]));
  const [lists, snaps] = await Promise.all([
    Promise.all(collections.map(all)),
    Promise.all(metas.map(id => getDocFromServer(doc(db, "meta", id)))),
  ]);
  // What is under a trip (BACKUP_UNDER) goes beside it, by its path: "<trip id>/marks/0".
  await Promise.all(Object.entries(under).map(async ([c, subs]) => {
    const all = lists[collections.indexOf(c)];
    await Promise.all(Object.keys(all).flatMap(id => subs.map(async sub => {
      for (const d of (await getDocsFromServer(collection(db, c, id, sub))).docs) all[`${id}/${sub}/${d.id}`] = plainValue(d.data());
    })));
  }));
  return {
    ...Object.fromEntries(collections.map((c, i) => [c, lists[i]])),
    meta: Object.fromEntries(snaps.filter(s => s.exists()).map(s => [s.id, plainValue(s.data())])),
  };
}
export const projectId = () => (db ? db.app.options.projectId : "");

// ---- our trucks and saved truck plans (TP:6, ADR 0030; the truck page only, while it is open) ----
// Our trucks (meta/trucks), picked by everyone on the list. fn(trucks) on each change, trucks: { id: { name, kind, l, w,
// h, doorW, doorH, maxLbs, axles (WD:2, only when they aren't the usual ones; a van's always), liftgate, between (SV:2, a van's) } }; fn(null) when the database refuses (its rules are older than this app). sure: the database
// itself said so, not this phone's copy. Returns the stop function.
export function listenTrucks(fn) {
  return onSnapshot(doc(db, "meta", "trucks"), { includeMetadataChanges: true }, s => {
    fn(s.exists() ? copy(s.data().trucks) || {} : {}, { sure: !s.metadata.fromCache });
  }, () => fn(null, { sure: true }));
}
// Admins only. ch: a new truck whole, only the fields changed for one there already (two admins may change one each:
// standard 7), or null to delete it. In axles, null takes a number out (changesTo in src/ourtrucks.js). key: its name in small letters, which no two trucks share (firestore.rules); left
// out when the name isn't changed. The promise settles when the database answers; offline it waits.
const nullsOut = v => (v === null ? deleteField() : typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nullsOut(x)])) : v);
export function saveTruck(id, ch, key) {
  return setDoc(doc(db, "meta", "trucks"), {
    trucks: { [id]: nullsOut(ch) }, last: id,
    ...(ch && !key ? {} : { names: { [id]: ch ? key : deleteField() } }),
  }, { merge: true });
}
// A saved plan as the screens use it: { id, name, truck, ids, by, order, stackOn, places, fit, of, stops, who, at (ms), save }.
// places: { at, off } when items were moved by hand (TP:7, placesDoc in src/ourtrucks.js), else null.
function planDocOf(s) {
  const d = s.data({ serverTimestamps: "estimate" }), words = a => (Array.isArray(a) ? a.filter(x => typeof x === "string") : []), num = v => (Number.isInteger(v) ? v : 0);
  return {
    id: s.id, name: String(d.name || ""), truck: d.truck && typeof d.truck === "object" ? d.truck : {}, ids: words(d.ids), by: d.by === "customer" ? "customer" : "job",
    order: words(d.order), stackOn: words(d.stackOn), places: d.places && typeof d.places === "object" ? { at: words(d.places.at), off: words(d.places.off) } : null, fit: num(d.fit), of: num(d.of), stops: num(d.stops),
    who: String(d.who || "Someone"), at: d.at && d.at.toMillis ? d.at.toMillis() : 0, save: String(d.save || ""),
  };
}
// The saved plans, newest change first, at most n of them. fn(list), or fn(null) when the database refuses.
export function listenPlans(n, fn) {
  return onSnapshot(query(collection(db, "plans"), orderBy("at", "desc"), limit(n)), s => fn(s.docs.map(planDocOf)), () => fn(null));
}
// The plan open on the truck page: fn(plan), or fn(null) once the database itself says it is gone.
export function listenPlan(id, fn) {
  return onSnapshot(doc(db, "plans", id), { includeMetadataChanges: true }, s => {
    if (s.exists()) fn(planDocOf(s));
    else if (!s.metadata.fromCache) fn(null);
  }, () => {});
}
// Made, changed and deleted by anyone on the list (a worker plans trucks). d: { name, truck, ids, by, order, stackOn, places,
// fit, of, stops }, or for a rename only { name }. save: this save's own id; was: the save it was made from, "" for a new plan.
// The rules refuse one made from an older save than the one there: the promise rejects. Offline it waits. d.places: null
// takes them out. They carry the save they came with, so an app from before them can't change a plan and leave them there.
export function savePlan(id, d, { save, was }) {
  const ref = doc(db, "plans", id), out = { ...d, who: me().slice(0, 60), at: serverTimestamp(), save, was };
  if (d.places) out.places = { ...d.places, save };
  else if (was && d.places === null) out.places = deleteField();
  else delete out.places;
  return was ? updateDoc(ref, out) : setDoc(ref, out);
}
// For saves made before the map was closed (src/app/truck/waiting.js): every write this phone still had to send has been
// taken or refused; and the save a plan has in the database itself, { save, was }, or null when it isn't there.
export const allAnswered = () => waitForPendingWrites(db);
export async function planOnServer(id) {
  const s = await getDocFromServer(doc(db, "plans", id));
  return s.exists() ? { save: String(s.data().save || ""), was: String(s.data().was || "") } : null;
}
export const deletePlan = id => deleteDoc(doc(db, "plans", id));
export const PLAN_KEEP_DAYS = 60;

// ---- trips (DR:1, ADR 0032; the truck page only): a saved plan sent to a driver as a link ----
// A trip's id is all a driver needs to open it, so it comes from crypto: 22 letters and digits, about 131 bits. Only
// letters and digits, because a texting app may leave a sign at the end out of the link.
const ID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function newTripId() {
  let id = "";
  // A byte of 248 or more is skipped: 62 doesn't go into 256, and the first letters would come up more often.
  while (id.length < 22) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && id.length < 22) id += ID_CHARS[b % 62];
  return id;
}
const tripsOf = plan => query(collection(db, "trips"), where("plan", "==", plan));
// Sends a plan: anyone on the list (a worker plans trucks). d: { plan, name, company, theme, stops: [{ name, items }] },
// stops as loadedStops in src/trips.js makes them, and seen: the stops known to be done ("trip id/stop"): it fails with
// "done-since" when the driver has marked another one meanwhile, which would be sent again, and with
// "undone-since" when one of them isn't done any more, which would be left out. The plan's earlier links are turned off in the same save, so at most one works. A
// transaction, so it is never kept for later: with no signal it fails, and nobody is shown a link that can't be opened.
export async function sendTrip(d) {
  const id = newTripId(), ref = doc(db, "trips", id), old = await getDocsFromServer(tripsOf(d.plan));
  await runTransaction(db, async tx => {
    const on = old.docs.filter(s => !s.data().off);
    const marks = await Promise.all(old.docs.flatMap(s => s.data().stops.map((x, k) => tx.get(doc(s.ref, "marks", String(k))))));
    const done = m => (m.data()?.done ?? null) !== null, seen = m => d.seen.includes(`${m.ref.parent.parent.id}/${m.id}`);
    if (marks.some(m => done(m) && !seen(m))) throw new Error("done-since");
    if (marks.some(m => !done(m) && seen(m))) throw new Error("undone-since");
    for (const s of on) tx.update(s.ref, { off: true });
    tx.set(ref, {
      company: d.company, theme: d.theme, name: d.name, plan: d.plan, stops: d.stops.map(s => ({ name: s.name, n: s.items.length })),
      made: serverTimestamp(), off: false, doneAt: null,
    });
    tx.set(doc(ref, "staff", "items"), {
      who: me().slice(0, 60),
      stops: d.stops.map(s => ({ items: s.items.map(it => ({ id: it.id, code: it.code || "", job: it.job || "", customer: it.customer || "", view: it.customer ? viewKey(it.customer) : "" })) })),
    });
  });
  // Someone else sent the same plan at the same moment: the newer link stays. The link is made by now, whatever this does.
  try {
    const now = (await getDocsFromServer(tripsOf(d.plan))).docs, mine = now.find(s => s.id === id);
    await turnOffTrips(now.filter(s => mine && !s.data().off && s.data().made < mine.data().made).map(s => s.id));
  } catch (e) { /* the signal went: the newest link is the one shown */ }
}
// Anyone on the list. For good, and at once or not at all: a link someone thinks is off must be off.
export const turnOffTrips = ids => runTransaction(db, async tx => { for (const id of ids) tx.update(doc(db, "trips", id), { off: true }); });
// Mark not done (DR:2): anyone on the list. at: when the stop was marked, as the person was shown it (ms): it fails with
// "changed-since" when it has changed since. The delay stays. With no signal it fails, and is never kept for later.
export const markNotDone = (id, k, at) => runTransaction(db, async tx => {
  const trip = doc(db, "trips", id), ref = doc(trip, "marks", String(k)), m = (await tx.get(ref)).data();
  if ((m?.done ?? null) === null || msOf(m.at) !== at) throw new Error("changed-since");
  tx.update(ref, { done: null, at: serverTimestamp() });
  tx.update(trip, { doneAt: null });
});
const msOf = t => (t && t.toMillis ? t.toMillis() : null);
// trips/{id}/staff/told (the server part's) as src/trips.js's emailedNow reads it.
const toldOf = d => Object.fromEntries(Object.entries(d?.stops || {}).map(([k, s]) => [k, Object.values(s.customers || {}).map(c => ({
  name: c.name, at: c.at, done: msOf(c.done), people: c.to.length - c.bad.length, more: c.sent < CUSTOMER_EMAILS,
}))]));
const marksOf = s => Object.fromEntries(s.docs.map(x => { const m = x.data(); return [x.id, { done: m.done ?? null, late: m.late ?? null, at: msOf(m.at) }]; }));
const tripOf = d => ({ name: d.name, stops: d.stops, made: msOf(d.made), off: d.off, doneAt: msOf(d.doneAt) });
// The trips whose link may work and where a driver reported a delay: [{ id, plan, …, marks }], as src/trips.js's lateNow
// takes them. fn only when they change. Listened to by every phone on the list, so only a trip still under way has its
// marks read. Returns the stop function.
function listenLate(fn) {
  const open = new Map(); // trip id -> { d, marks, stop }
  let was = "[]";
  const tell = () => {
    const l = [...open].filter(([, t]) => Object.values(t.marks).some(m => m.late)).map(([id, t]) => ({ id, ...t.d, marks: t.marks })), now = JSON.stringify(l);
    if (now !== was) { was = now; fn(l); }
  };
  const drop = id => { open.get(id)?.stop(); open.delete(id); };
  const stop = onSnapshot(query(collection(db, "trips"), where("made", ">", Timestamp.fromMillis(Date.now() - LINK_DAYS * 864e5))), s => {
    for (const { type, doc: x } of s.docChanges()) {
      const d = x.data();
      if (type === "removed" || d.off || d.doneAt) { drop(x.id); continue; }
      const t = open.get(x.id) || { marks: {} };
      t.d = { plan: d.plan, ...tripOf(d) };
      if (open.has(x.id)) continue;
      open.set(x.id, t);
      t.stop = onSnapshot(collection(db, "trips", x.id, "marks"), m => { t.marks = marksOf(m); tell(); }, () => {});
    }
    tell();
  }, () => {});
  return () => { stop(); for (const id of [...open.keys()]) drop(id); };
}
// A plan's trips, newest first, with what the drivers pressed as it comes in (the shape in src/trips.js). fn(trips), or
// fn(null) when the database refuses (its rules are older than this app). Returns the stop function.
export function listenTrips(plan, fn) {
  const open = new Map(); // trip id -> { d, marks, items, told, stop }
  let heard = false, live = true;
  const tell = () => {
    const all = [...open.entries()];
    if (live && heard && all.every(([, t]) => t.marks && t.items !== undefined && t.told !== undefined))
      fn(all.map(([id, t]) => ({ id, ...t.d, marks: t.marks, items: t.items, told: t.told })).sort((a, b) => b.made - a.made));
  };
  const start = id => {
    const t = { d: null, marks: null, items: undefined, told: undefined, stop: () => {} };
    open.set(id, t);
    const marks = onSnapshot(collection(db, "trips", id, "marks"), s => {
      t.marks = marksOf(s);
      tell();
    }, () => { t.marks = t.marks || {}; tell(); });
    // Listened to, though it never changes: with no signal the first time, it comes in once there is.
    const items = onSnapshot(doc(db, "trips", id, "staff", "items"), s => { t.items = s.data()?.stops?.map(x => x.items) || null; tell(); }, () => { t.items = null; tell(); });
    // Who was emailed (DR:3): Mark not done says so before it is pressed.
    const told = onSnapshot(doc(db, "trips", id, "staff", "told"), s => { t.told = toldOf(s.data()); tell(); }, () => { t.told = t.told || {}; tell(); });
    t.stop = () => { marks(); items(); told(); };
    return t;
  };
  const stop = onSnapshot(tripsOf(plan), { includeMetadataChanges: true }, s => {
    // None on this phone, and the database hasn't answered: there may be one.
    heard = heard || !s.empty || !s.metadata.fromCache;
    for (const c of s.docChanges()) {
      const { id } = c.doc;
      if (c.type === "removed") { open.get(id)?.stop(); open.delete(id); continue; }
      (open.get(id) || start(id)).d = tripOf(c.doc.data());
    }
    tell();
  }, () => live && fn(null));
  return () => { live = false; stop(); for (const t of open.values()) t.stop(); };
}

// ---- 60-day cleanup: shipped items are deleted 60 days after they ship ----
export async function cleanup(days = RETENTION_DAYS) {
  const ref = doc(db, "meta", "cleanup");
  const last = await getDoc(ref);
  const t = last.exists() ? Date.parse(last.data().lastRun) : 0;
  if (Number.isFinite(t) && Date.now() - t < 20 * 3600000) return 0;
  await setDoc(ref, { lastRun: new Date().toISOString() }); // claim first so two people don't both clean
  const cut = Date.now() - days * 864e5;
  const old = pickExpiredItems((await getDocs(query(collection(db, "items"), where("shippedAt", "<", cut)))).docs.map(d => ({ id: d.id, ...d.data() })), Date.now(), days);
  let n = 0;
  for (const it of old) { try { await deleteDoc(doc(db, "items", it.id)); known.delete(it.id); n++; } catch (e) { /* next run */ } }
  // Deleted notes older than any phone still catches up from (ADR 0016). Anyone on the list (the cleanup runs on any phone).
  const notes = await getDocs(query(collection(db, "deleted"), where("at", "<", Timestamp.fromMillis(Date.now() - DELETED_KEEP_DAYS * 864e5))));
  for (const d of notes.docs) { try { await deleteDoc(d.ref); } catch (e) { /* next run */ } }
  // Customer requests (CR) made over 60 days ago, answered or not.
  const reqs = await getDocs(query(collection(db, "requests"), where("at", "<", Timestamp.fromMillis(Date.now() - REQUEST_KEEP_DAYS * 864e5))));
  for (const d of reqs.docs) { try { await deleteDoc(d.ref); } catch (e) { /* next run */ } }
  // Saved truck plans (TP:6) last changed over 60 days ago.
  const plans = await getDocs(query(collection(db, "plans"), where("at", "<", Timestamp.fromMillis(Date.now() - PLAN_KEEP_DAYS * 864e5)))).catch(() => ({ docs: [] }));
  // One whose driver's link may still work stays, or nobody could turn it off.
  const sent = await getDocs(query(collection(db, "trips"), where("made", ">", Timestamp.fromMillis(Date.now() - LINK_DAYS * 864e5)))).catch(() => ({ docs: [] }));
  const linked = new Set(sent.docs.map(d => d.data().plan));
  for (const d of plans.docs.filter(d => !linked.has(d.id))) { try { await deleteDoc(d.ref); } catch (e) { /* next run */ } }
  // Trips (DR:1) made over 60 days ago, each with its marks and staff part, in one batch.
  const trips = await getDocs(query(collection(db, "trips"), where("made", "<", Timestamp.fromMillis(Date.now() - TRIP_KEEP_DAYS * 864e5)))).catch(() => ({ docs: [] }));
  for (const d of trips.docs) {
    try {
      const b = writeBatch(db);
      for (const m of (await getDocs(collection(d.ref, "marks"))).docs) b.delete(m.ref);
      for (const s of (await getDocs(collection(d.ref, "staff"))).docs) b.delete(s.ref);
      b.delete(d.ref);
      await b.commit();
    } catch (e) { /* next run */ }
  }
  // The shipping record (5B): records of shipments over 2 years ago.
  // Each with its customer's copy (6B), in one batch.
  const ships = await getDocs(query(collection(db, "shipments"), where("at", "<", Date.now() - SHIPMENT_KEEP_DAYS * 864e5)));
  for (const d of ships.docs) {
    const b = writeBatch(db);
    dropBoth(b, d.id, String(d.data().view || ""));
    try { await b.commit(); } catch (e) { /* next run */ }
  }
  return n;
}

// ---- billing (ADR 0027; the Bills page and Settings › Billing, admins) ----
// Settings › Billing: sends only what changed ({ method }, { rates: { lb } }, { divisor }, { partial }, { supplies: the
// whole price list }; merged, so one rate saved never puts back another admin's older divisor: standard 7). Admins only
// (firestore.rules meta/billing). Listened to by everyone on the list (the supplies price list, wave 2A): fn(data) on
// each change, null while nobody has saved it (the starting values). Returns the stop function.
export function listenBilling(fn) {
  return onSnapshot(doc(db, "meta", "billing"), s => fn(s.exists() ? s.data() : null), () => {});
}
export function saveBilling(ch) {
  send(setDoc(doc(db, "meta", "billing"), ch, { merge: true }), "Your change to billing wasn't saved.");
}
// The Bills page, while it shows a month (admins). fn({ shipped }) with the items shipped since the month began (they
// may have been stored in it; the phone keeps only 8 days of shipped items), fn({ charges }) with the ledger's charges
// for the month, fn({ closed }) with its closed bills (a Map key -> bill, empty while open). null for a list the
// database refused or couldn't send. Returns the stop function.
export function listenBills(month, from, fn) {
  const offs = [
    onSnapshot(query(collection(db, "items"), where("shippedAt", ">=", from)), s => fn({ shipped: s.docs.map(d => ({ ...itemData(d), id: d.id })) }), () => fn({ shipped: null })),
    onSnapshot(query(collection(db, "charges"), where("month", "==", month)), s => fn({
      charges: s.docs.map(d => {
        const x = d.data();
        return { id: d.id, month: x.month, key: String(x.key || ""), customer: String(x.customer || ""), kind: String(x.kind || ""), desc: String(x.desc || ""), qty: Number(x.qty) || 0, unit: Number(x.unit) || 0, cents: Number(x.cents) || 0, at: Number(x.at) || 0, by: String(x.by || ""), item: String(x.item || ""), slip: String(x.slip || "") };
      }),
    }), () => fn({ charges: null })),
    // The month's closed bills: only while its mark (bills/{month}) is there, which Close month saves with them.
    onSnapshot(query(collection(db, "bills"), where("month", "==", month)), s => {
      const mark = s.docs.some(d => d.id === month);
      fn({
        closed: new Map(mark ? s.docs.filter(d => d.id !== month).map(d => {
          const x = d.data({ serverTimestamps: "estimate" });
          return [x.key, { customer: String(x.customer || ""), sections: x.sections || {}, cents: Number(x.cents) || 0, closedAt: x.closedAt && x.closedAt.toMillis ? x.closedAt.toMillis() : 0, by: String(x.by || "") }];
        }) : []),
      });
    }, () => fn({ closed: null })),
  ];
  return () => offs.forEach(o => o());
}
// A charge on a customer's bill: Other charges (admins, on the Bills page) and Supplies (anyone on the list, Add
// supplies on an item or a shipment, wave 2A). c: { month, key, customer, kind, desc, qty, unit, cents, item?, slip? };
// who and when are added here. Refused by the rules once the month is closed: the promise rejects then (it settles
// when the database answers; offline, it waits and the change is sent later). id: the new charge's id, known at once
// (for Undo, even offline).
export function addCharge(c) {
  const ref = doc(collection(db, "charges"));
  return Object.assign(setDoc(ref, { ...c, at: Date.now(), by: me().slice(0, 60), email: email() }), { id: ref.id });
}
// Remove (admins, on the Bills page) and Undo of Add supplies (who added it, within SUPPLY_UNDO_MS: firestore.rules).
export const removeCharge = id => send(deleteDoc(doc(db, "charges", id)), "The charge wasn't taken off.");
// Close month (admins): every customer's bill for the month saved as it is shown, in one batch (all or nothing), so its
// rates, weights and lines never change after; bills: closedBills (src/billing.js). Throws when the database refuses.
// Reopen month deletes them again. A month has at most a few hundred customers (a batch takes 500).
export async function closeMonth(month, bills) {
  const b = writeBatch(db);
  b.set(doc(db, "bills", month), { month, closedAt: serverTimestamp(), by: me().slice(0, 60), email: email() });
  for (const x of bills) b.set(doc(db, "bills", `${x.month}_${x.key}`), { ...x, closedAt: serverTimestamp(), by: me().slice(0, 60), email: email() });
  await b.commit();
}
// Reopen month takes back every bill sent to a customer too (sent), in the same batch.
export async function reopenMonth(month, keys) {
  const b = writeBatch(db);
  b.delete(doc(db, "bills", month));
  for (const k of keys) {
    b.delete(doc(db, "bills", `${month}_${k}`));
    b.delete(doc(db, "sent", `${month}_${k}`));
  }
  await b.commit();
}
// ---- sent bills (customers see their bills, ADR 0027) ----
// The Bills page (admins): which of the month's bills are on customers' pages. fn(Map key -> { at: ms, due, pay }) on each
// change, fn(null) when the database refuses. Returns the stop function.
// What a sent bill says about paying it, as sent (customerCopy); none on one sent before there were any.
const termsOf = x => ({ due: Number(x.due) || 0, pay: String(x.pay || "") });
const sentAtOf = x => (x.sentAt && x.sentAt.toMillis ? x.sentAt.toMillis() : 0);
export function listenSent(month, fn) {
  return onSnapshot(query(collection(db, "sent"), where("month", "==", month)), s => fn(new Map(s.docs.map(d => { const x = d.data({ serverTimestamps: "estimate" }); return [String(x.key || ""), { at: sentAtOf(x), ...termsOf(x) }]; }))), () => fn(null));
}
// Check and send: copy is customerCopy's (src/billing.js). Throws when the database refuses.
export async function sendBill(copy) {
  await setDoc(doc(db, "sent", `${copy.month}_${copy.key}`), { ...copy, sentAt: serverTimestamp() });
}
export const takeBackBill = (month, key) => deleteDoc(doc(db, "sent", `${month}_${key}`));
// The customer page: the bills sent to this customer, newest month first. fn(list) on each change, fn(null) when the
// database refuses. Returns the stop function.
export function listenMyBills(key, fn) {
  return onSnapshot(query(collection(db, "sent"), where("key", "==", key)), s => {
    fn(s.docs.map(d => {
      const x = d.data();
      return { month: String(x.month || ""), key, ...termsOf(x), customer: String(x.customer || ""), sections: x.sections && typeof x.sections === "object" ? x.sections : {}, cents: Number(x.cents) || 0, closedAt: Number(x.closedAt) || 0, sentAt: sentAtOf(x) };
    }).sort((a, b) => b.month.localeCompare(a.month)));
  }, () => fn(null));
}
