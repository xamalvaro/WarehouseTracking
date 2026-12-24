// The driver's page's own database file (DR:1, ADR 0032; standard 4). The map's, src/sync.js, would bring the whole map
// with it. Nobody signs in here: the trip's id is what lets the page read and write (firestore.rules, trips).
import { initializeApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  waitForPendingWrites,
  writeBatch,
} from "firebase/firestore";

const EMU = import.meta.env.VITE_EMULATORS === "1";
const settings = Object.values(import.meta.glob("../firebase.js", { eager: true }))[0];
let db = null,
  trip = null;

// false when the site has no Firebase settings.
export function connect(id) {
  const config = EMU ? { projectId: "demo-warehouse", apiKey: "fake-key" } : settings?.firebaseConfig;
  if (!config) return false;
  // An app of its own name: on a staff member's phone the map's sign-in and its saved copy aren't used or touched.
  const app = initializeApp(config, "driver");
  try {
    // What is pressed with no signal is kept through a reload, and sent when it is back.
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (e) {
    db = getFirestore(app);
  }
  if (EMU) connectFirestoreEmulator(db, "127.0.0.1", 8080);
  trip = doc(db, "trips", id);
  return true;
}

const ms = t => t?.toMillis?.() ?? null;
const markOf = s => {
  const d = s.data({ serverTimestamps: "estimate" }) || {};
  return {
    done: d.done ?? null,
    late: d.late ?? null,
    at: ms(d.at),
    waiting: s.metadata.hasPendingWrites,
  };
};
// The trip and what was pressed, as they are now and at each change. onTrip(trip or null, fromPhone): null when there is
// none; fromPhone: read from this phone's copy, the database hasn't answered. onRefused(): the link doesn't work.
export function listen({ onTrip, onMarks, onRefused }) {
  const all = { includeMetadataChanges: true },
    no = e => onRefused(e.code === "permission-denied");
  onSnapshot(
    trip,
    all,
    s => {
      const d = s.data({ serverTimestamps: "estimate" });
      onTrip(
        d
          ? {
              company: String(d.company),
              theme: String(d.theme),
              name: String(d.name),
              stops: d.stops.map(x => ({ name: String(x.name), n: Number(x.n) })),
              made: ms(d.made),
              off: d.off,
              doneAt: ms(d.doneAt),
            }
          : null,
        s.metadata.fromCache,
      );
    },
    no,
  );
  onSnapshot(collection(trip, "marks"), all, s => onMarks(Object.fromEntries(s.docs.map(x => [x.id, markOf(x)]))), no);
}
// Saves what the driver pressed on stop k: only what changed, { done } or { late } (standard 7). last: this was the last
// stop left (true), or no longer is (false). Made by anyone with the link. The promise settles when the database answers;
// with no signal it waits.
export function press(k, change, last) {
  const b = writeBatch(db);
  b.set(doc(trip, "marks", String(k)), { ...change, at: serverTimestamp() }, { merge: true });
  if (last !== undefined) b.update(trip, { doneAt: last ? serverTimestamp() : null });
  return b.commit();
}
// Everything pressed on an earlier visit has been answered, taken or not.
export const allAnswered = () => waitForPendingWrites(db);
export const markInDatabase = async k => markOf(await getDocFromServer(doc(trip, "marks", String(k))));
