// All database reads and writes for boxes.
// Reuses the Firebase app that firebase.js already set up.
import { getApp } from "firebase/app";
import { getFirestore, collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, onSnapshot, query, where, runTransaction } from "firebase/firestore";
import { pickExpired, RETENTION_DAYS } from "./retention.js";

// The database is looked up on first use, so tests can hand in their own (see tests/emulator.test.js).
let db = null;
const D = () => db || (db = getFirestore(getApp()));
export const _useDb = d => { db = d; };
const boxes = () => collection(D(), "boxes");
const snapBoxes = s => s.docs.map(d => ({ id: d.id, ...d.data() }));

// Boxes currently in the warehouse. Updates live.
export const watchStored = (ok, err) => onSnapshot(query(boxes(), where("status", "==", "stored")), s => ok(snapBoxes(s)), err);

// Shipped boxes. Loaded only when someone asks for them.
export const getShipped = async () => snapBoxes(await getDocs(query(boxes(), where("status", "==", "shipped"))));

export const addBox = async d => (await addDoc(boxes(), d)).id;
export const updateBox = (id, d) => updateDoc(doc(D(), "boxes", id), d);

export const deleteBox = id => deleteDoc(doc(D(), "boxes", id));

// Removes shipped boxes older than the retention window.
// Runs when someone opens the app, at most about once a day. Returns how many boxes were removed.
export async function runCleanup(days = RETENTION_DAYS) {
  const ref = doc(D(), "meta", "cleanup");
  const last = await getDoc(ref);
  const t = last.exists() ? Date.parse(last.data().lastRun) : 0;
  if (Number.isFinite(t) && Date.now() - t < 20 * 3600000) return 0;
  await setDoc(ref, { lastRun: new Date().toISOString() }); // claim first so two people don't both clean
  const old = pickExpired(await getShipped(), Date.now(), days);
  let n = 0;
  for (const b of old) { try { await deleteBox(b.id); n++; } catch (e) { /* try again next run */ } }
  return n;
}

// The floor plan (racks, shelves, areas). One document, meta/layout. Updates live.
// Calls ok(null) when nobody has saved a layout yet, so the app shows the built-in one.
export const watchLayout = (ok, err) => onSnapshot(doc(D(), "meta", "layout"), s => ok(s.exists() ? s.data() : null), err);

// Saves a new floor plan. baseRev is the version the editor started from: if someone else saved
// in the meantime, this fails with code "layout/conflict" instead of silently overwriting their work,
// unless force is true. The layout being replaced is kept as "prev" so it can be restored.
export async function saveLayout(items, baseRev, by, force = false) {
  const ref = doc(D(), "meta", "layout");
  return runTransaction(D(), async tx => {
    const cur = await tx.get(ref), old = cur.exists() ? cur.data() : null;
    const rev = old && Number.isInteger(old.rev) ? old.rev : 0;
    if (!force && rev !== baseRev) { const e = new Error("Someone else changed the layout while you were editing."); e.code = "layout/conflict"; throw e; }
    const now = new Date().toISOString();
    tx.set(ref, {
      v: 1, rev: rev + 1, items, updatedBy: by, updatedAt: now,
      prev: old ? { items: old.items || [], updatedBy: old.updatedBy || "", updatedAt: old.updatedAt || "" } : null
    });
    return rev + 1;
  });
}
