// All database reads and writes for boxes.
// Reuses the Firebase app that firebase.js already set up.
import { getApp } from "firebase/app";
import { getFirestore, collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, onSnapshot, query, where } from "firebase/firestore";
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
