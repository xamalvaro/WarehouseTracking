// Runs the real src/sync.js and the real firestore.rules against the Firebase emulators.
// Nothing here can touch your live project: the project id starts with "demo-".
// Run with:  npm run test:rules
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithCredential, GoogleAuthProvider, createUserWithEmailAndPassword, sendEmailVerification } from "firebase/auth";
import {
  getFirestore, initializeFirestore, memoryLocalCache, memoryLruGarbageCollector, connectFirestoreEmulator, collection, doc, query, where, getDoc, getDocs, setDoc as rawSet, updateDoc as rawUpdate, deleteDoc as rawDelete,
  deleteField, terminate, serverTimestamp, writeBatch, disableNetwork, enableNetwork, collectionGroup, getDocFromServer, getDocsFromServer
} from "firebase/firestore";
import { put, get, list, clearAll, allow, PROJECT } from "./seed.mjs";
import { AXLES } from "../src/axles.js";
import { BACKUP_UNDER } from "../src/backup.js";
import { holdKey } from "../src/model.js";
import { changesTo, planTruckDoc, truckDoc } from "../src/ourtrucks.js";
import { TRUCKS } from "../src/packer.js";
import { codeFor, ITEM_START, BLANK_START } from "../src/model.js";
import { viewKey, VIEW_FIELDS } from "../src/storage.js";
import { slipDay } from "../src/slip.js";

const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const [fsHost, fsPort] = FS.split(":");
// A refusal from the rules. A check that says no shows as "false for …". A save that ran out of the rules' 1,000 steps
// instead has no such answer: the test fails, because the save may be one that should go through (shipping once did),
// and the check the test is about may never have run. "Maximum … reached" alone is no sign: refusals by a check have it too.
const DENIED = e => {
  const why = `${e.code} ${e.message}`;
  assert.match(why, /permission/i);
  if (/maximum of \d+ expressions/i.test(why)) assert.match(why, /false for '/, "refused because the rules ran out of steps, not by a check");
  return true;
};
// Writes to an item as the app makes them (catch-up sync, ADR 0016): every change stamped with ch, and a delete with its
// deleted note. The rules' own checks of both use rawSet, rawUpdate and rawDelete.
const isItem = ref => ref.path.startsWith("items/");
const setDoc = (ref, d, o) => rawSet(ref, isItem(ref) ? { ...d, ch: serverTimestamp() } : d, ...(o ? [o] : []));
const updateDoc = (ref, d) => rawUpdate(ref, isItem(ref) ? { ...d, ch: serverTimestamp() } : d);
const deleteDoc = ref => {
  if (!isItem(ref)) return rawDelete(ref);
  const b = writeBatch(ref.firestore);
  b.delete(ref); b.set(doc(ref.firestore, "deleted", ref.id), { at: serverTimestamp() });
  return b.commit();
};
const DAY = 86400000;
// Each phone keeps reserved label numbers in its browser storage; Node has none, so give it a simple one.
const store = new Map();
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
let n = 0;

// A signed-in (or signed-out) browser session, like one person on one phone. Each gets its own copy of sync.js.
// keep: the phone keeps its copy of the database between visits, as a browser does (catch-up sync, ADR 0016).
async function client(name, email, { keep = false } = {}) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake-key", authDomain: "localhost" }, name + n++);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://" + AU, { disableWarnings: true });
  const db = keep ? initializeFirestore(app, { localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }) }) : getFirestore(app);
  connectFirestoreEmulator(db, fsHost, Number(fsPort));
  let user = null;
  if (email) user = (await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: name, email, email_verified: true, name: name[0].toUpperCase() + name.slice(1) + " Tester" })))).user;
  const sync = await import("../src/sync.js?" + name + n++);
  sync.init(db, auth, user, { keepsCopy: keep });
  return { app, db, sync, user };
}
const item = (o = {}) => ({ code: "I-7F3K", job: "Job 4100", po: "PO-1", note: "", type: "pallet", l: 40, w: 48, h: 50, rack: "R2", side: "w", level: "top", at: 10,
  flag: false, by: "Alice T.", t: Date.now(), addedAt: Date.now(), addedBy: "alice@example.com", status: "stored", ...o });
// An item that needs a spot: linked to a blank label, not on a rack yet.
const needsSpot = (o = {}) => (({ side, level, at, ...r }) => r)(item({ rack: null, status: "needsSpot", ...o }));
// A load on the floor (BA:4b): in floor storage A, not on a rack.
const onFloor = (o = {}) => (({ side, level, at, ...r }) => r)(item({ rack: null, floor: "A", ...o }));
const HOUR = 3600000;
const plan = () => ({ v: 3, items: [{ id: "WALL", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 900, h: 500 }], rev: 1, updatedBy: "Alice T." });
const wait = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error("timed out"); await new Promise(r => setTimeout(r, 50)); } };

describe("warehouse map against the emulators", () => {
  let alice, ana, bob, nobody;
  beforeEach(async () => {
    store.clear(); await clearAll(); await allow("alice@example.com", { admin: true }); await allow("ana@example.com");
    alice = await client("alice", "alice@example.com"); // on the allowed list, and an admin
    ana = await client("ana", "ana@example.com");       // also on the list (not an admin): a second phone
    bob = await client("bob", "bob@example.com");       // signed in but NOT on the list
    nobody = await client("nobody", null);              // not signed in
  });
  afterEach(async () => { for (const c of [alice, ana, bob, nobody]) { await terminate(c.db); await deleteApp(c.app); } });

  describe("who can get in", () => {
    for (const [who, get] of [["a signed-in stranger", () => bob], ["a signed-out visitor", () => nobody]]) {
      test(`${who} cannot read or write anything`, async () => {
        await put("items/a", item());
        const c = get();
        await assert.rejects(getDocs(collection(c.db, "items")), DENIED);
        await assert.rejects(getDoc(doc(c.db, "items", "a")), DENIED);
        await assert.rejects(setDoc(doc(c.db, "items", "b"), item()), DENIED);
        await assert.rejects(updateDoc(doc(c.db, "items", "a"), { job: "Job 1" }), DENIED);
        await assert.rejects(deleteDoc(doc(c.db, "items", "a")), DENIED);
        for (const m of ["racks", "picklist", "counts", "seq", "layout", "cleanup", "migrated"]) await assert.rejects(getDoc(doc(c.db, "meta", m)), DENIED);
        await assert.rejects(setDoc(doc(c.db, "meta", "seq"), { item: 9000 }), DENIED);
        await assert.rejects(setDoc(doc(c.db, "meta", "racks"), { racks: {} }), DENIED);
        await assert.rejects(setDoc(doc(c.db, "meta", "layout"), plan()), DENIED);
        await assert.rejects(getDocs(collection(c.db, "boxes")), DENIED);
      });
    }
    test("unknown collections are closed", async () => {
      await assert.rejects(setDoc(doc(alice.db, "photos", "x"), { a: 1 }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "other", "x"), { a: 1 }), DENIED);
    });
    // Go-live readiness, 2026-12-11: only a proven (verified) email gets in. An Email/Password account made with a listed
    // person's address isn't verified; if that sign-in method were ever turned on, it must not get in as them.
    test("an unverified account with a listed person's email gets nothing, not even as an admin", async () => {
      await allow("carol@example.com", { admin: true });
      await put("items/a", item());
      const app = initializeApp({ projectId: PROJECT, apiKey: "fake-key", authDomain: "localhost" }, "carol" + n++);
      const auth = getAuth(app);
      connectAuthEmulator(auth, "http://" + AU, { disableWarnings: true });
      const db = getFirestore(app);
      connectFirestoreEmulator(db, fsHost, Number(fsPort));
      try {
        const u = (await createUserWithEmailAndPassword(auth, "carol@example.com", "not-google-1")).user;
        assert.equal(u.emailVerified, false);
        await assert.rejects(getDoc(doc(db, "allowed", "carol@example.com")), DENIED);
        await assert.rejects(getDocs(collection(db, "items")), DENIED);
        await assert.rejects(setDoc(doc(db, "items", "b"), item({ addedBy: "carol@example.com" })), DENIED);
        await assert.rejects(updateDoc(doc(db, "items", "a"), { job: "Job 1" }), DENIED);
        for (const m of ["racks", "picklist", "counts", "seq", "layout", "cleanup"]) await assert.rejects(getDoc(doc(db, "meta", m)), DENIED);
        await assert.rejects(setDoc(doc(db, "meta", "racks"), { racks: {} }), DENIED);
        await assert.rejects(setDoc(doc(db, "meta", "layout"), plan()), DENIED);
        // Nor the allowed list (SU:5a): an unverified admin can't read it or add, change or remove anyone.
        await assert.rejects(getDocs(collection(db, "allowed")), DENIED);
        await assert.rejects(setDoc(doc(db, "allowed", "friend@example.com"), { admin: true }), DENIED);
        await assert.rejects(updateDoc(doc(db, "allowed", "ana@example.com"), { admin: true }), DENIED);
        await assert.rejects(deleteDoc(doc(db, "allowed", "ana@example.com")), DENIED);
      } finally {
        await terminate(db);
        await deleteApp(app);
      }
    });
    // SU:5b: a password account gets in once its email is confirmed (the link Firebase sends), like a Google one. An
    // email typed with capitals comes back from Firebase in lower case, so it matches the allowed list's lower-case id.
    test("a password account gets in once its email is confirmed, its email in lower case though typed with capitals", async () => {
      await allow("dana.park@example.com");
      await put("items/a", item());
      const app = initializeApp({ projectId: PROJECT, apiKey: "fake-key", authDomain: "localhost" }, "dana" + n++);
      const auth = getAuth(app);
      connectAuthEmulator(auth, "http://" + AU, { disableWarnings: true });
      const db = getFirestore(app);
      connectFirestoreEmulator(db, fsHost, Number(fsPort));
      try {
        const u = (await createUserWithEmailAndPassword(auth, "Dana.Park@Example.com", "dana-pass-1")).user;
        assert.equal(u.email, "dana.park@example.com");
        await assert.rejects(getDocs(collection(db, "items")), DENIED);
        await sendEmailVerification(u);
        const box = (await (await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()).oobCodes;
        const code = box.filter(o => o.email === "dana.park@example.com" && o.requestType === "VERIFY_EMAIL").pop().oobCode;
        assert.ok((await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ oobCode: code }) })).ok);
        await u.reload();
        const claims = (await u.getIdTokenResult(true)).claims;
        assert.equal(claims.email, "dana.park@example.com");
        assert.equal(claims.email_verified, true);
        assert.equal((await getDocs(collection(db, "items"))).size, 1);
        await setDoc(doc(db, "items", "b"), item({ addedBy: "dana.park@example.com" }));
        // A worker still: the allowed list stays out of reach.
        await assert.rejects(getDocs(collection(db, "allowed")), DENIED);
        await assert.rejects(setDoc(doc(db, "allowed", "friend@example.com"), { admin: false }), DENIED);
      } finally {
        await terminate(db);
        await deleteApp(app);
      }
    });
    test("the old map's boxes can be read but not changed", async () => {
      await put("boxes/b1", { label: "Job 1", status: "stored", movedBy: "Sam" });
      assert.equal((await getDocs(collection(alice.db, "boxes"))).size, 1);
      await assert.rejects(updateDoc(doc(alice.db, "boxes", "b1"), { label: "x" }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "boxes", "b2"), { label: "Job 2", movedBy: "Sam" }), DENIED);
      await assert.rejects(deleteDoc(doc(alice.db, "boxes", "b1")), DENIED);
    });
  });

  describe("admins", () => {
    test("only admins change rack sizes and the floor plan", async () => {
      await assert.rejects(setDoc(doc(ana.db, "meta", "racks"), { racks: { R2: { len: 900 } } }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "layout"), plan()), DENIED);
      await setDoc(doc(alice.db, "meta", "racks"), { racks: { R2: { len: 900 } } });
      await setDoc(doc(alice.db, "meta", "layout"), plan());
      assert.equal((await getDoc(doc(ana.db, "meta", "layout"))).data().rev, 1); // everyone can still read them
    });
    test("shelves (BA:6): a shelf's entry sits beside the racks', and no entry is ever removed", async () => {
      const shelf = { kind: "shelf", letter: "J", reach: "f", len: 73, depth: 24, levels: [{ id: "l1", name: "Level 1", clear: 18 }], levelsGuess: true };
      await assert.rejects(setDoc(doc(ana.db, "meta", "racks"), { racks: { S1: shelf } }), DENIED);
      await setDoc(doc(alice.db, "meta", "racks"), { racks: { R2: { len: 900 }, S1: shelf } });
      await setDoc(doc(alice.db, "meta", "racks"), { racks: { S9: { ...shelf, letter: "Q" } }, updatedBy: "Alice", updatedAt: 1 }, { merge: true });
      assert.deepEqual(Object.keys((await getDoc(doc(ana.db, "meta", "racks"))).data().racks).sort(), ["R2", "S1", "S9"]);
      // Saved whole without one of them (a deleted shelf's letter would be free again): refused.
      await assert.rejects(setDoc(doc(alice.db, "meta", "racks"), { racks: { R2: { len: 900 }, S1: shelf } }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "meta", "racks"), { "racks.S9": deleteField() }), DENIED);
    });
    test("racks added on screen (SU:3a): an entry beside the others; printed is kept apart, any listed person adds it, nobody takes it off", async () => {
      const rack = { kind: "rack", sides: { w: "A", e: "B" }, len: 1200, levels: [{ id: "l1", name: "Level 1", clear: 60 }], levelsGuess: true };
      await assert.rejects(setDoc(doc(ana.db, "meta", "racks"), { racks: { R1: rack } }), DENIED);
      await setDoc(doc(alice.db, "meta", "racks"), { racks: { R1: rack } });
      // A worker prints Rack 1's labels: recorded. A stranger and a signed-out visitor can't; nothing but true; never taken off.
      await setDoc(doc(ana.db, "meta", "printed"), { racks: { R1: true } }, { merge: true });
      assert.deepEqual((await getDoc(doc(alice.db, "meta", "printed"))).data().racks, { R1: true });
      await assert.rejects(setDoc(doc(bob.db, "meta", "printed"), { racks: { R2: true } }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(nobody.db, "meta", "printed"), { racks: { R2: true } }, { merge: true }), DENIED);
      await assert.rejects(getDoc(doc(bob.db, "meta", "printed")), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { racks: { R2: false } }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { racks: { R2: true }, by: "Ana" }, { merge: true }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "meta", "printed"), { "racks.R1": deleteField() }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "printed"), { racks: { R2: true } }), DENIED); // saved whole without R1
      // Racks tried and deleted during setup each keep an entry: up to 200 fit.
      const many = Object.fromEntries(Array.from({ length: 199 }, (_, i) => ["X" + i, { len: 900 }]));
      await setDoc(doc(alice.db, "meta", "racks"), { racks: { R1: rack, ...many } });
      await assert.rejects(setDoc(doc(alice.db, "meta", "racks"), { racks: { R1: rack, ...many, X999: { len: 900 } } }), DENIED);
    });
    test("labels printed for the setup checklist (SU:4): a worker adds shelves, floor storage, docks and the last import; nothing taken off or made smaller", async () => {
      // Made by anyone on the list, from Print labels (standard 32): a worker, here.
      await setDoc(doc(ana.db, "meta", "printed"), { racks: { R1: true } }, { merge: true });
      await setDoc(doc(ana.db, "meta", "printed"), { faces: { R1e: true } }, { merge: true });
      await setDoc(doc(ana.db, "meta", "printed"), { shelves: { S1: true } }, { merge: true });
      await setDoc(doc(ana.db, "meta", "printed"), { floors: { A: true } }, { merge: true });
      await setDoc(doc(ana.db, "meta", "printed"), { docks: 2 }, { merge: true });
      await setDoc(doc(ana.db, "meta", "printed"), { importAt: 1797000000000 }, { merge: true });
      assert.deepEqual((await getDoc(doc(alice.db, "meta", "printed"))).data(), { racks: { R1: true }, faces: { R1e: true }, shelves: { S1: true }, floors: { A: true }, docks: 2, importAt: 1797000000000 });
      // A stranger and a signed-out visitor can't.
      await assert.rejects(setDoc(doc(bob.db, "meta", "printed"), { floors: { B: true } }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(nobody.db, "meta", "printed"), { docks: 3 }, { merge: true }), DENIED);
      // Nothing but true; numbers only grow, docks at most 9; whole numbers only.
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { floors: { B: false } }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { docks: 1 }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { docks: 10 }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { docks: 2.5 }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { importAt: 1 }, { merge: true }), DENIED);
      await setDoc(doc(ana.db, "meta", "printed"), { docks: 3, importAt: 1797000000001 }, { merge: true });
      // Never taken off: a key removed, or the document saved whole without one.
      await assert.rejects(updateDoc(doc(alice.db, "meta", "printed"), { "shelves.S1": deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "meta", "printed"), { faces: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "meta", "printed"), { docks: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "meta", "printed"), { floors: deleteField() }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "printed"), { racks: { R1: true }, faces: { R1e: true }, shelves: { S1: true }, floors: { A: true }, docks: 3 }), DENIED); // without importAt
      await assert.rejects(setDoc(doc(ana.db, "meta", "printed"), { shelves: { S2: true }, by: "Ana" }, { merge: true }), DENIED);
    });
    test("a floor plan save must come from the latest version (its revision goes up by one)", async () => {
      await setDoc(doc(alice.db, "meta", "layout"), plan());
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), plan()), DENIED); // rev 1 again: made from an old copy
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...plan(), rev: 3 }), DENIED);
      await setDoc(doc(alice.db, "meta", "layout"), { ...plan(), rev: 2, prev: { items: plan().items, rev: 1, updatedBy: "Alice T." } });
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...plan(), rev: 3, extra: 1 }), DENIED); // unknown field
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...plan(), rev: 3, prev: "x" }), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "meta", "layout"), { ...plan(), rev: 3 }), DENIED); // not an admin
      // An app from before floor storage (format 1, or none) would drop floor storage: its saves are refused (BA:3).
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...plan(), v: 1, rev: 3 }), DENIED);
      // An app from before measured floor plans (format 2) would drop every typed size: refused too (BA:5a).
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...plan(), v: 2, rev: 3 }), DENIED);
      const { v, ...noFormat } = plan();
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { ...noFormat, rev: 3 }), DENIED);
      // An old saved floor plan with no revision number can still be saved over.
      await put("meta/layout", { items: plan().items, updatedBy: "Old map" });
      await setDoc(doc(alice.db, "meta", "layout"), plan());
    });
    test("saving the floor plan: someone else's save in between is caught, and the version before is kept", async () => {
      await allow("ana@example.com", { admin: true });
      const mine = [{ id: "WALL", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 900, h: 500 }];
      const theirs = [{ ...mine[0], w: 950 }];
      assert.deepEqual(await alice.sync.saveLayout(mine, 0), { rev: 1 });
      // Ana started editing before Alice saved (from revision 0): she's told who saved, and nothing is written.
      const c = await ana.sync.saveLayout(theirs, 0);
      assert.equal(c.conflict.rev, 1); assert.equal(c.conflict.by, "Alice T."); assert.deepEqual(c.conflict.items, mine);
      assert.equal((await get("meta/layout")).items[0].w, 900);
      // She chooses to keep hers: saved on top of Alice's, which becomes the version before the last save.
      assert.deepEqual(await ana.sync.saveLayout(theirs, c.conflict.rev), { rev: 2 });
      const d = await get("meta/layout");
      assert.equal(d.items[0].w, 950); assert.equal(d.updatedBy, "Ana T.");
      assert.deepEqual(d.prev.items, mine); assert.equal(d.prev.updatedBy, "Alice T.");
    });
    test("every phone hears about a saved floor plan", async () => {
      const got = [];
      const l = ana.sync.listen(d => { if (d.layout) got.push(d.layout); }, () => {});
      await alice.sync.saveLayout([{ id: "WALL", kind: "building", name: "Warehouse walls", x: 0, y: 0, w: 900, h: 500 }], 0);
      const p = await wait(() => got.find(x => x.rev === 1));
      assert.equal(p.items[0].w, 900); assert.equal(p.by, "Alice T."); assert.equal(p.prev, null);
      l.stop();
    });
    // The allowed list on screen (SU:5a, standard 8): only admins read it and add, change or remove people, and nobody
    // changes or removes their own entry, so the last admin can never go.
    describe("the allowed list (SU:5a)", () => {
      const keys = async () => (await list("allowed")).map(d => d.id).sort().join();
      test("an admin reads the whole list, adds a worker and an admin, changes and removes them", async () => {
        const all = await getDocs(collection(alice.db, "allowed"));
        assert.deepEqual(all.docs.map(d => d.id).sort(), ["alice@example.com", "ana@example.com"]);
        assert.equal((await getDoc(doc(alice.db, "allowed", "ana@example.com"))).exists(), true);
        await setDoc(doc(alice.db, "allowed", "jo.park@acme.com"), { admin: false });
        await setDoc(doc(alice.db, "allowed", "kim@example.com"), { admin: true });
        assert.deepEqual(await get("allowed/kim@example.com"), { admin: true });
        await updateDoc(doc(alice.db, "allowed", "kim@example.com"), { admin: false });
        await updateDoc(doc(alice.db, "allowed", "ana@example.com"), { admin: true });
        assert.deepEqual(await get("allowed/ana@example.com"), { admin: true });
        await deleteDoc(doc(alice.db, "allowed", "jo.park@acme.com"));
        assert.equal(await keys(), "alice@example.com,ana@example.com,kim@example.com");
      });
      test("only the admin flag changes: anything else set in the console stays, and nothing else can be added", async () => {
        await allow("lee@example.com", { admin: false, note: "set in the console" });
        await updateDoc(doc(alice.db, "allowed", "lee@example.com"), { admin: true });
        assert.deepEqual(await get("allowed/lee@example.com"), { admin: true, note: "set in the console" });
        await assert.rejects(updateDoc(doc(alice.db, "allowed", "lee@example.com"), { note: "x" }), DENIED);
        await assert.rejects(updateDoc(doc(alice.db, "allowed", "lee@example.com"), { admin: "yes" }), DENIED);
        await assert.rejects(setDoc(doc(alice.db, "allowed", "new@example.com"), { admin: true, name: "New" }), DENIED);
        await assert.rejects(setDoc(doc(alice.db, "allowed", "new@example.com"), { admin: "yes" }), DENIED);
        // An email in lower case only, and shaped like one.
        for (const bad of ["Jo.Park@acme.com", "jo park@acme.com", "nobody", "a@b", "@acme.com", "x".repeat(250) + "@a.co"])
          await assert.rejects(setDoc(doc(alice.db, "allowed", bad), { admin: false }), DENIED, bad);
        assert.equal(await keys(), "alice@example.com,ana@example.com,lee@example.com");
      });
      test("nobody changes or removes their own entry, so the last admin can't go", async () => {
        await assert.rejects(updateDoc(doc(alice.db, "allowed", "alice@example.com"), { admin: false }), DENIED);
        await assert.rejects(setDoc(doc(alice.db, "allowed", "alice@example.com"), { admin: false }), DENIED);
        await assert.rejects(deleteDoc(doc(alice.db, "allowed", "alice@example.com")), DENIED);
        assert.deepEqual(await get("allowed/alice@example.com"), { admin: true });
        // With a second admin, each can take the other's admin away, but never their own.
        await updateDoc(doc(alice.db, "allowed", "ana@example.com"), { admin: true });
        await updateDoc(doc(ana.db, "allowed", "alice@example.com"), { admin: false });
        await assert.rejects(updateDoc(doc(ana.db, "allowed", "ana@example.com"), { admin: false }), DENIED);
        await assert.rejects(deleteDoc(doc(ana.db, "allowed", "ana@example.com")), DENIED);
        // Alice is a worker now: she can't touch the list at all.
        await assert.rejects(deleteDoc(doc(alice.db, "allowed", "ana@example.com")), DENIED);
        assert.deepEqual(await get("allowed/ana@example.com"), { admin: true });
      });
      for (const [who, c] of [["a worker", () => ana], ["a signed-in stranger", () => bob], ["a signed-out visitor", () => nobody]]) {
        test(`${who} can't read the list or add, change or remove anyone`, async () => {
          const db = c().db;
          await assert.rejects(getDocs(collection(db, "allowed")), DENIED);
          await assert.rejects(getDoc(doc(db, "allowed", "alice@example.com")), DENIED);
          await assert.rejects(setDoc(doc(db, "allowed", "bob@example.com"), { admin: true }), DENIED);
          await assert.rejects(setDoc(doc(db, "allowed", "friend@example.com"), {}), DENIED);
          await assert.rejects(updateDoc(doc(db, "allowed", "alice@example.com"), { admin: false }), DENIED);
          await assert.rejects(updateDoc(doc(db, "allowed", "ana@example.com"), { admin: true }), DENIED);
          await assert.rejects(deleteDoc(doc(db, "allowed", "alice@example.com")), DENIED);
          await assert.rejects(deleteDoc(doc(db, "allowed", "ana@example.com")), DENIED);
          assert.equal(await keys(), "alice@example.com,ana@example.com");
          assert.deepEqual(await get("allowed/alice@example.com"), { admin: true });
        });
      }
    });
    // Settings › Email alerts (ADR 0021, standards 8 and 32): an admin ticks and unticks, through src/sync.js; the
    // server's notes (emailAt, backupAt and their errors) are read-only; a worker, a stranger and a visitor get nothing.
    test("email alerts: an admin ticks and unticks emails, keeping another admin's tick; only the server writes when it ran", async () => {
      await allow("ana@example.com", { admin: true });
      alice.sync.setAlert("alice@example.com", true);
      ana.sync.setAlert("ana@example.com", true);
      await wait(async () => (await get("meta/alerts"))?.to?.length === 2);
      alice.sync.setAlert("ana@example.com", false);
      await wait(async () => (await get("meta/alerts"))?.to?.join() === "alice@example.com");
      await put("meta/alerts", { to: ["alice@example.com"], emailAt: 1 });
      assert.equal((await getDoc(doc(alice.db, "meta", "alerts"))).data().emailAt, 1);
      await assert.rejects(rawUpdate(doc(alice.db, "meta", "alerts"), { emailAt: 2 }), DENIED);
      await assert.rejects(rawUpdate(doc(alice.db, "meta", "alerts"), { to: Array.from({ length: 21 }, (_, i) => `p${i}@example.com`) }), DENIED);
      await assert.rejects(rawUpdate(doc(alice.db, "meta", "alerts"), { to: "alice@example.com" }), DENIED);
      await allow("ana@example.com", { admin: false });
      for (const db of [ana.db, bob.db, nobody.db]) {
        await assert.rejects(getDoc(doc(db, "meta", "alerts")), DENIED);
        await assert.rejects(rawSet(doc(db, "meta", "alerts"), { to: ["bob@example.com"] }), DENIED);
      }
      assert.deepEqual(await get("meta/alerts"), { to: ["alice@example.com"], emailAt: 1 });
    });
    test("you can see your own allowed-list entry (to know if you're an admin), nobody else's", async () => {
      assert.equal((await getDoc(doc(alice.db, "allowed", "alice@example.com"))).data().admin, true);
      assert.deepEqual((await getDoc(doc(ana.db, "allowed", "ana@example.com"))).data(), {});
      await assert.rejects(getDoc(doc(ana.db, "allowed", "alice@example.com")), DENIED);
      await assert.rejects(getDoc(doc(nobody.db, "allowed", "alice@example.com")), DENIED);
    });
    test("the map is told who is an admin, and when that changes", async () => {
      const got = { alice: {}, ana: {} };
      const la = alice.sync.listen(d => Object.assign(got.alice, d), () => {}), lb = ana.sync.listen(d => Object.assign(got.ana, d), () => {});
      await wait(() => got.alice.admin === true && got.ana.admin === false);
      await allow("ana@example.com", { admin: true });
      await wait(() => got.ana.admin === true);
      la.stop(); lb.stop();
    });
  });

  describe("items", () => {
    test("a good item saves; broken ones are refused", async () => {
      await setDoc(doc(alice.db, "items", "ok"), item());
      await setDoc(doc(alice.db, "items", "spot"), needsSpot());
      await setDoc(doc(alice.db, "items", "shipped"), item({ status: "shipped", shippedAt: Date.now(), dock: 1 }));
      await setDoc(doc(alice.db, "items", "unknown"), item({ job: "", po: "", unknown: true }));
      await setDoc(doc(alice.db, "items", "full"), item({ customer: "Test Builders", job: "Ridgeview Elementary", itemNo: "12" }));
      // Several codes in one item number, up to 100 characters (MAX_ITEM_NO in src/model.js; 40 before 2026-12-16).
      await setDoc(doc(alice.db, "items", "codes"), item({ itemNo: "43, 56C, 23BND".padEnd(100, "X") }));
      await setDoc(doc(alice.db, "items", "heavy"), item({ weight: 10000 }));
      await setDoc(doc(alice.db, "items", "light"), item({ weight: 1 }));
      // Long stock (II): up to 1,200 in (100 ft) each way, MAX_SIZE in src/model.js; an imported unknown item, no customer.
      await setDoc(doc(alice.db, "items", "long"), item({ l: 1200, w: 1200, h: 1200, job: "", unknown: true, itemNo: "AB-12/C" }));
      await setDoc(doc(alice.db, "items", "floor"), onFloor());
      await setDoc(doc(alice.db, "items", "stacked"), onFloor({ floor: "Z", stacked: true }));
      await setDoc(doc(alice.db, "items", "shippedFromFloor"), onFloor({ status: "shipped", shippedAt: Date.now(), dock: 1 }));
      await setDoc(doc(alice.db, "items", "leftFloor"), needsSpot({ floor: null }));
      await setDoc(doc(alice.db, "items", "leftFloorToRack"), item({ floor: null }));
      // On the floor – other (BA:4c): floor "OTHER" with a note of where it stands; the note is null once it has left.
      await setDoc(doc(alice.db, "items", "other"), onFloor({ floor: "OTHER", floorNote: "by Dock 2", stacked: true }));
      await setDoc(doc(alice.db, "items", "otherLongest"), onFloor({ floor: "OTHER", floorNote: "x".repeat(40) }));
      await setDoc(doc(alice.db, "items", "leftOther"), item({ floor: null, floorNote: null }));
      // Last seen and the pin (FP:1, ADR 0014): only on the floor – other; null once it has left.
      await setDoc(doc(alice.db, "items", "seenOther"), onFloor({ floor: "OTHER", floorNote: "by Dock 2", seenAt: Date.now(), pin: { x: 120, y: -4.5 } }));
      await setDoc(doc(alice.db, "items", "leftOtherSeen"), needsSpot({ floor: null, floorNote: null, seenAt: null, pin: null }));
      // On a shelf (BA:6): the shelf's id as its rack, the side it's reached from (f or b) as its side.
      await setDoc(doc(alice.db, "items", "shelfFront"), item({ rack: "S1", side: "f", level: "l1", at: 0 }));
      await setDoc(doc(alice.db, "items", "shelfBack"), item({ rack: "TS", side: "b", level: "l4", at: 360 }));
      // A rack of any length (no 4,000 in cap): an item can sit up to 10,000 in (RACK_LEN_MAX) along it, never past.
      await setDoc(doc(alice.db, "items", "farAlong"), item({ at: 10000 }));
      const bad = {
        "past the longest rack": item({ at: 10001 }),
        "a side in capitals": item({ rack: "S1", side: "F" }),
        "a small floor letter": onFloor({ floor: "a" }), "two floor letters": onFloor({ floor: "AB" }), "a number as floor": onFloor({ floor: 1 }),
        "on the floor and on a rack": item({ floor: "A" }), "on the floor but needs a spot": onFloor({ status: "needsSpot" }),
        "stacked but not on the floor": item({ stacked: true }), "stacked after leaving the floor": needsSpot({ floor: null, stacked: true }),
        "other with no note": onFloor({ floor: "OTHER" }), "other with an empty note": onFloor({ floor: "OTHER", floorNote: "" }),
        "other with a long note": onFloor({ floor: "OTHER", floorNote: "x".repeat(41) }), "other with a null note": onFloor({ floor: "OTHER", floorNote: null }),
        "other with a note of spaces": onFloor({ floor: "OTHER", floorNote: "   " }),
        "a note on floor storage": onFloor({ floorNote: "by Dock 2" }), "a note on a rack": item({ floorNote: "by Dock 2" }),
        "other on a rack": item({ floor: "OTHER", floorNote: "by Dock 2" }), "a small other": onFloor({ floor: "other", floorNote: "by Dock 2" }),
        "last seen on floor storage": onFloor({ seenAt: 5 }), "last seen on a rack": item({ seenAt: 5 }), "last seen as text": onFloor({ floor: "OTHER", floorNote: "by Dock 2", seenAt: "today" }),
        "last seen once shipped": onFloor({ floor: "OTHER", floorNote: "by Dock 2", seenAt: 5, status: "shipped", shippedAt: 6, dock: 1 }),
        "a pin on floor storage": onFloor({ pin: { x: 1, y: 2 } }), "a pin on a rack": item({ pin: { x: 1, y: 2 } }),
        "a pin with no y": onFloor({ floor: "OTHER", floorNote: "by Dock 2", pin: { x: 1 } }), "a pin with more": onFloor({ floor: "OTHER", floorNote: "by Dock 2", pin: { x: 1, y: 2, z: 3 } }),
        "a pin as text": onFloor({ floor: "OTHER", floorNote: "by Dock 2", pin: "1,2" }), "a pin far away": onFloor({ floor: "OTHER", floorNote: "by Dock 2", pin: { x: 1e9, y: 2 } }),
        "a pin of text": onFloor({ floor: "OTHER", floorNote: "by Dock 2", pin: { x: "1", y: 2 } }),
        "stacked false": onFloor({ stacked: false }), "stacked as text": onFloor({ stacked: "yes" }),
        "a weight of 0": item({ weight: 0 }), "a weight over 10,000 lbs": item({ weight: 10001 }), "half a pound": item({ weight: 2.5 }),
        "a weight as text": item({ weight: "300" }), "an empty weight": item({ weight: null }),
        "an empty job on a known item": item({ job: "" }), "an empty job with unknown false": item({ job: "", unknown: false }), "a text unknown": item({ unknown: "yes" }),
        "an empty customer": item({ customer: "" }), "a long customer": item({ customer: "x".repeat(81) }), "a number as customer": item({ customer: 5 }),
        "a long item number": item({ itemNo: "x".repeat(101) }), "a number as item number": item({ itemNo: 12 }),
        "an unknown field": item({ owner: "x" }), "a made-up type": item({ type: "barrel" }), "no job": item({ job: "" }), "a long job": item({ job: "x".repeat(81) }),
        "a bad code": item({ code: "7F3K" }), "a size of 0": item({ h: 0 }), "a huge size": item({ l: 1201 }), "stored but not on a rack": item({ rack: null }),
        "shipped without a date": item({ status: "shipped" }), "a ship date while stored": item({ shippedAt: 5 }), "a made-up status": item({ status: "lost" }),
        "the old status new": needsSpot({ status: "new" }), "needs a spot but on a rack": item({ status: "needsSpot" }),
        "added by someone else": item({ addedBy: "ana@example.com" }), "no added by": (({ addedBy, ...r }) => r)(item()), "no added time": (({ addedAt, ...r }) => r)(item()),
        "added more than 5 minutes ahead": item({ addedAt: Date.now() + 10 * 60000 }), "a number as added by": item({ addedBy: 5 }),
        "a long note": item({ note: "x".repeat(301) }), "a long history": item({ hist: Array(61).fill({}) }), "a bad side": item({ side: "n" }), "a text flag": item({ flag: "yes" })
      };
      for (const [why, d] of Object.entries(bad)) await assert.rejects(setDoc(doc(alice.db, "items", "bad"), d), DENIED, why);
      assert.equal((await list("items")).length, 22);
    });
    test("a little fast phone clock can still link; addedBy and addedAt never change afterwards", async () => {
      await setDoc(doc(ana.db, "items", "a"), item({ addedBy: "ana@example.com", addedAt: Date.now() + 2 * 60000 }));
      await setDoc(doc(alice.db, "items", "b"), item({ addedAt: Date.now() - 5 * HOUR })); // linked offline long ago, sent now
      await assert.rejects(updateDoc(doc(alice.db, "items", "a"), { addedBy: "alice@example.com" }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "a"), { addedAt: Date.now() }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "items", "b"), { addedAt: Date.now() }), DENIED);
      await updateDoc(doc(ana.db, "items", "a"), { flag: true, job: "Job 9" }); // everything else can still change
      // Items from before addedBy existed can still be moved, but can't be given one.
      await put("items/old", (({ addedBy, ...r }) => r)(item()));
      await updateDoc(doc(ana.db, "items", "old"), { level: "middle" });
      await assert.rejects(updateDoc(doc(ana.db, "items", "old"), { addedBy: "ana@example.com" }), DENIED);
    });
    test("an item's weight is removed only by an Edit details save that says so; an older app's change is refused", async () => {
      const hist = [{ how: "scan", what: "", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(alice.db, "items", "w"), item({ weight: 350, hist }));
      // An older app moving it: it doesn't know weight, so its change deletes it (with a new move in the history).
      await assert.rejects(updateDoc(doc(ana.db, "items", "w"), { level: "middle", weight: deleteField(), hist: [...hist, { how: "screen", what: "", by: "Ana T.", t: 2, from: "", to: "" }] }), DENIED);
      // …or flagging it, with no history entry.
      await assert.rejects(updateDoc(doc(ana.db, "items", "w"), { flag: true, weight: deleteField() }), DENIED);
      // …or an older Edit details, which never names the weight.
      await assert.rejects(updateDoc(doc(ana.db, "items", "w"), { job: "Job 9", weight: deleteField(), hist: [...hist, { how: "details", what: "job", by: "Ana T.", t: 3, from: "", to: "" }] }), DENIED);
      // Changes that keep the weight are fine, from any app.
      await updateDoc(doc(ana.db, "items", "w"), { level: "middle", weight: 400 });
      // The new app's Edit details emptying the weight writes "weight" in a new history entry.
      const emptied = [...hist, { how: "details", what: "weight", by: "Sam R.", t: 4, from: "", to: "" }];
      await updateDoc(doc(ana.db, "items", "w"), { weight: deleteField(), hist: emptied });
      assert.ok(!("weight" in (await get("items/w"))));
      // An old entry naming the weight doesn't let a later change drop a new weight.
      await updateDoc(doc(ana.db, "items", "w"), { weight: 200 });
      await assert.rejects(updateDoc(doc(ana.db, "items", "w"), { flag: true, weight: deleteField() }), DENIED);
    });
    test("an own field's value is removed only by an Edit details save that clears it; an older app's change is refused", async () => {
      const hist = [{ how: "scan", what: "", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(alice.db, "items", "o"), item({ c1: "BOL-123", c3: "Seal 9", hist }));
      // An older app's move or Edit details drops c1 and c3: refused.
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { level: "middle", c1: deleteField(), c3: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { job: "Job 9", c1: deleteField(), hist: [...hist, { how: "details", what: "job", by: "Ana T.", t: 2, from: "", to: "" }] }), DENIED);
      // Too long, or empty, is refused; changing it is fine (a worker, from Edit details).
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { c1: "x".repeat(101) }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { c2: "" }), DENIED);
      await updateDoc(doc(ana.db, "items", "o"), { c1: "BOL-124" });
      // The new app's Edit details emptying BOL lists c1 in the new history entry: only c1 goes.
      const cleared = [...hist, { how: "details", what: "BOL", by: "Ana T.", t: 3, from: "", to: "", cleared: ["c1"] }];
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { c1: deleteField(), c3: deleteField(), hist: cleared }), DENIED);
      await updateDoc(doc(ana.db, "items", "o"), { c1: deleteField(), hist: cleared });
      const d = await get("items/o");
      assert.ok(!("c1" in d) && d.c3 === "Seal 9");
      // An everyday item, its own field and its weight emptied one at a time, stays within the rules' 1,000 steps.
      const less = (what, o) => ({ ...o, hist: [...hist, { how: "details", what, by: "Ana T.", t: 4, from: "", to: "", ...(o.c1 ? { cleared: ["c1"] } : {}) }] });
      await setDoc(doc(alice.db, "items", "q"), item({ customer: "Acme Steel", c1: "BOL-1", c2: "b", weight: 50, hist }));
      await updateDoc(doc(ana.db, "items", "q"), less("BOL", { c1: deleteField() }));
      await updateDoc(doc(ana.db, "items", "q"), less("weight", { weight: deleteField() }));
      // The most an item holds: all five, a weight and a full history, all five cleared at once.
      const full = Array.from({ length: 50 }, (_, t) => ({ how: "scan", what: "", by: "Ana T.", t, from: "Rack 1", to: "Rack 2" }));
      await setDoc(doc(alice.db, "items", "p"), item({ c1: "a", c2: "b", c3: "c", c4: "d", c5: "e", weight: 50, hist: full }));
      const all = ["c1", "c2", "c3", "c4", "c5"];
      await updateDoc(doc(ana.db, "items", "p"), { ...Object.fromEntries(all.map(k => [k, deleteField()])), hist: [...full.slice(1), { how: "details", what: "BOL", by: "Ana T.", t: 99, from: "", to: "", cleared: all }] });
    });
    // Damaged on arrival (7A): anyone on the list, linking a blank label (create) or in Edit details (update).
    test("damaged on arrival: a worker marks and clears it; an older app's change to a damaged item is refused", async () => {
      const hist = [{ how: "damage", what: "Corner crushed", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(ana.db, "items", "d"), needsSpot({ damage: "Corner crushed", hist, addedBy: "ana@example.com" }));
      // Empty, only spaces, over 100 or not text: refused.
      for (const damage of ["", "   ", "x".repeat(101), 5]) await assert.rejects(updateDoc(doc(ana.db, "items", "d"), { damage }), DENIED);
      // An older app doesn't know damage: every change it saves deletes it. Refused.
      await assert.rejects(updateDoc(doc(ana.db, "items", "d"), { flag: true, damage: deleteField() }), DENIED);
      assert.equal((await get("items/d")).damage, "Corner crushed");
      // The new app: changed, cleared to null, then an older app may change it again (the null going is harmless).
      await updateDoc(doc(ana.db, "items", "d"), { damage: "x".repeat(100) });
      await updateDoc(doc(ana.db, "items", "d"), { damage: null });
      await updateDoc(doc(ana.db, "items", "d"), { flag: true, damage: deleteField() });
    });
    // Hold (6A): only an admin puts an item on hold or releases it (standard 32: alice, an admin, from the item's details);
    // while it is set nobody saves it as shipped, and an older app's change is refused.
    test("hold: an admin puts it on hold and releases it; a worker can't; a held item never ships", async () => {
      await setDoc(doc(alice.db, "items", "h"), item());
      await assert.rejects(updateDoc(doc(ana.db, "items", "h"), { hold: "Unpaid" }), DENIED, "a worker puts it on hold");
      await assert.rejects(setDoc(doc(ana.db, "items", "h2"), item({ hold: "Unpaid", addedBy: "ana@example.com" })), DENIED, "a worker's new item on hold");
      for (const hold of ["", "   ", "x".repeat(101), 5]) await assert.rejects(updateDoc(doc(alice.db, "items", "h"), { hold }), DENIED);
      await updateDoc(doc(alice.db, "items", "h"), { hold: "Unpaid" });
      for (const c of [ana, alice]) await assert.rejects(updateDoc(doc(c.db, "items", "h"), { status: "shipped", shippedAt: Date.now(), dock: 1 }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "h"), { hold: null }), DENIED, "a worker releases it");
      await assert.rejects(updateDoc(doc(ana.db, "items", "h"), { flag: true, hold: deleteField() }), DENIED, "an older app drops it");
      await updateDoc(doc(ana.db, "items", "h"), { flag: true }); // a worker's other changes still go
      await updateDoc(doc(alice.db, "items", "h"), { hold: null });
      await updateDoc(doc(ana.db, "items", "h"), { status: "shipped", shippedAt: Date.now(), dock: 1 });
      assert.equal((await get("items/h")).status, "shipped");
    });
    // Group holds (ADR 0033): alice, an admin, from an item's details; the key is made here and in the rules alike.
    test("everything of a customer or a job on hold: admins only, and nothing of theirs ships, new arrivals too", async () => {
      const ship = { status: "shipped", shippedAt: Date.now(), dock: 1 }, h = (o = {}) => ({ customer: "Harbor  Glass", why: "Unpaid", by: "Alice T.", t: 1, ...o });
      const save = (c, hold, key = holdKey(hold.customer, hold.job)) => setDoc(doc(c.db, "meta", "holds"), { holds: { [key]: hold }, last: key }, { merge: true });
      const drop = (c, key) => setDoc(doc(c.db, "meta", "holds"), { holds: { [key]: deleteField() }, last: key }, { merge: true });
      await assert.rejects(save(ana, h()), DENIED, "a worker");
      for (const bad of [h({ why: " " }), h({ why: "x".repeat(101) }), h({ extra: 1 })]) await assert.rejects(save(alice, bad), DENIED);
      await assert.rejects(save(alice, h(), "someone else"), DENIED, "a key that isn't its customer's");
      await save(alice, h());
      await save(alice, h({ customer: "Acme Steel", job: "Pier 9" }));
      const mine = { addedBy: "ana@example.com" };
      await setDoc(doc(ana.db, "items", "g1"), item({ customer: "HARBOR Glass ", job: "Any", ...mine }));
      await setDoc(doc(ana.db, "items", "g2"), item({ customer: "Acme Steel", job: "pier  9", ...mine }));
      await setDoc(doc(ana.db, "items", "g3"), item({ customer: "Acme Steel", job: "Pier 10", ...mine }));
      for (const id of ["g1", "g2"]) await assert.rejects(updateDoc(doc(ana.db, "items", id), ship), DENIED, id);
      await updateDoc(doc(ana.db, "items", "g1"), { flag: true }); // everything but shipping still goes
      await updateDoc(doc(ana.db, "items", "g3"), ship);
      await assert.rejects(drop(ana, holdKey("Harbor Glass")), DENIED, "a worker releases it");
      await drop(alice, holdKey("Harbor Glass"));
      await updateDoc(doc(ana.db, "items", "g1"), ship);
      await assert.rejects(updateDoc(doc(ana.db, "items", "g2"), ship), DENIED, "the other hold stays");
      await drop(alice, holdKey("Acme Steel", "Pier 9"));
    });
    // The rules stop at 1,000 steps for one save: the fullest item there is, with holds saved for others, still ships.
    test("the fullest item ships while others are on hold: on a rack, damaged, pinned on the floor; held, it doesn't", async () => {
      const line = (o = {}) => ({ how: "scan", what: "x".repeat(30), by: "Ana T.", t: 1, from: "Rack 1", to: "Rack 2", ...o }), hist = Array.from({ length: 50 }, () => line());
      const full = { customer: "C".repeat(80), job: "J".repeat(80), po: "P".repeat(40), itemNo: "1".repeat(100), note: "n".repeat(300), unknown: false, type: "stock", l: 1200, w: 1200, h: 1200, weight: 10000, flag: true, hold: null, hist,
        ...Object.fromEntries(["c1", "c2", "c3", "c4", "c5"].map(k => [k, k.repeat(50)])) }, damage = "d".repeat(100);
      const pinned = { floor: "OTHER", floorNote: "f".repeat(40), seenAt: 1000, pin: { x: 1.5, y: 2.5 }, stacked: true };
      // As the app ships one (toDoc): a worker, a new history line, last seen and pin gone to null.
      const ship = (id, o = {}) => updateDoc(doc(ana.db, "items", id), { status: "shipped", shippedAt: Date.now(), dock: 1, by: "Ana T.", t: Date.now(), hist: [...hist.slice(1), line({ how: "ship", slip: 1001 })], ...o });
      const gone = { seenAt: null, pin: null }, h = o => ({ why: "Unpaid", by: "Alice T.", t: 1, ...o });
      const held = [h({ customer: "Harbor Glass" }), h({ customer: "Acme Steel", job: "Pier 9" })];
      await put("meta/holds", { holds: Object.fromEntries(held.map(x => [holdKey(x.customer, x.job), x])), last: "harbor glass" });
      await put("items/rack", item(full)); await put("items/damaged", item({ ...full, damage })); await put("items/floor", onFloor({ ...full, ...pinned, damage }));
      await put("items/small", item({ customer: "Acme Steel", c1: "BOL-1", weight: 50, damage }));
      // Nothing slips in with a ship unchecked: a field that isn't an item's, a value too long, a name emptied, a field dropped.
      for (const bad of [{ extra: 1 }, { c1: "x".repeat(101) }, { customer: "" }, { weight: deleteField() }, { damage: deleteField() }]) await assert.rejects(ship("small", bad), DENIED, Object.keys(bad)[0]);
      await ship("rack"); await ship("damaged"); await ship("floor", gone);
      for (const id of ["rack", "damaged", "floor"]) assert.equal((await get("items/" + id)).status, "shipped", id);
      // Held, in other capitals and spaces: by its customer, by its job, by its own hold.
      await put("items/byCustomer", item({ ...full, customer: " HARBOR   glass " })); await put("items/byJob", onFloor({ ...full, ...pinned, damage, customer: "ACME  Steel", job: " pier   9" }));
      await put("items/own", item({ ...full, hold: "Unpaid" }));
      for (const [id, o] of [["byCustomer"], ["byJob", gone], ["own"]]) await assert.rejects(ship(id, o), DENIED, id);
    });
    test("a load on the floor keeps its floor field; an older app's change to it is refused", async () => {
      const hist = [{ how: "scan", what: "", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(alice.db, "items", "f"), onFloor({ stacked: true, hist }));
      // An older app doesn't know floor or stacked: every change it saves deletes both, and its own status is Needs a spot.
      await assert.rejects(updateDoc(doc(ana.db, "items", "f"), { flag: true, floor: deleteField(), stacked: deleteField(), status: "needsSpot" }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "f"), { job: "Job 9", floor: deleteField(), stacked: deleteField(), status: "needsSpot",
        hist: [...hist, { how: "details", what: "job", by: "Ana T.", t: 2, from: "", to: "" }] }), DENIED);
      // …even moving it onto a rack (the phone is told to reload; the new app's move keeps the field, as null).
      await assert.rejects(updateDoc(doc(ana.db, "items", "f"), { rack: "R2", side: "w", level: "top", at: 10, floor: deleteField(), stacked: deleteField() }), DENIED);
      assert.equal((await get("items/f")).floor, "A");
      // A load on the floor is stored: only an admin deletes it (Delete item, 9B, its own test).
      await assert.rejects(deleteDoc(doc(ana.db, "items", "f")), DENIED);
      // The new app: unstacked, moved to Floor B, then back to Needs a spot (floor: null), all fine.
      await updateDoc(doc(ana.db, "items", "f"), { stacked: deleteField() });
      await updateDoc(doc(ana.db, "items", "f"), { floor: "B", stacked: true });
      await updateDoc(doc(ana.db, "items", "f"), { floor: null, stacked: deleteField(), status: "needsSpot" });
      // Once it has left the floor, an older app may change it again (it drops the null floor, which is harmless).
      await updateDoc(doc(ana.db, "items", "f"), { flag: true, floor: deleteField() });
      assert.equal((await get("items/f")).status, "needsSpot");
    });
    test("a load on the floor – other keeps its note; an app from before BA:4c can't change it", async () => {
      const hist = [{ how: "scan", what: "", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(alice.db, "items", "o"), onFloor({ floor: "OTHER", floorNote: "by Dock 2", hist }));
      // A BA:4b app reads "OTHER" as no floor (floor null) and doesn't know floorNote, so every change it saves deletes it.
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { flag: true, floorNote: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { flag: true, floor: null, floorNote: deleteField(), status: "needsSpot" }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { floor: "A", floorNote: deleteField() }), DENIED);
      assert.equal((await get("items/o")).floorNote, "by Dock 2");
      // The new app: a new note, then Floor A (note null), back to Other, then onto a rack (both null).
      await updateDoc(doc(ana.db, "items", "o"), { floorNote: "behind Rack 5" });
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { floorNote: "" }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "o"), { floor: "A" }), DENIED); // the note must go with it
      await updateDoc(doc(ana.db, "items", "o"), { floor: "A", floorNote: null });
      await updateDoc(doc(ana.db, "items", "o"), { floor: "OTHER", floorNote: "by Dock 2" });
      await updateDoc(doc(ana.db, "items", "o"), { floor: null, floorNote: null, rack: "R2", side: "w", level: "top", at: 10 });
      // Once it has left, an older app may change it again (it drops the null note, which is harmless).
      await updateDoc(doc(ana.db, "items", "o"), { flag: true, floor: deleteField(), floorNote: deleteField() });
      assert.equal((await get("items/o")).rack, "R2");
    });
    test("a load on the floor – other keeps its last seen and pin; an app from before FP:1 can't change it", async () => {
      const hist = [{ how: "scan", what: "", by: "Ana T.", t: 1, from: "", to: "" }];
      await setDoc(doc(alice.db, "items", "s"), onFloor({ floor: "OTHER", floorNote: "by Dock 2", seenAt: 1000, pin: { x: 120, y: 40.5 }, hist }));
      // A BA:4c app doesn't know seenAt or pin, so every change it saves deletes them: refused while either is set.
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { flag: true, seenAt: deleteField(), pin: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { flag: true, seenAt: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { flag: true, pin: deleteField() }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { floor: "A", floorNote: null, seenAt: deleteField(), pin: deleteField() }), DENIED);
      // The new app: Still here (a new last seen), the pin removed (null), moved to Floor A (both null).
      await updateDoc(doc(ana.db, "items", "s"), { seenAt: 2000 });
      await updateDoc(doc(ana.db, "items", "s"), { pin: null });
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { floor: "A", floorNote: null }), DENIED); // last seen must go with it
      await updateDoc(doc(ana.db, "items", "s"), { floor: "A", floorNote: null, seenAt: null });
      // Back to Other, then shipped from there: last seen null once shipped.
      await updateDoc(doc(ana.db, "items", "s"), { floor: "OTHER", floorNote: "by Dock 2", seenAt: 3000, pin: { x: 1, y: 2 } });
      await assert.rejects(updateDoc(doc(ana.db, "items", "s"), { status: "shipped", shippedAt: 4000, dock: 1 }), DENIED);
      await updateDoc(doc(ana.db, "items", "s"), { status: "shipped", shippedAt: 4000, dock: 1, seenAt: null, pin: null });
      // Once both are null, an older app may change it again (it drops the null fields, which is harmless).
      await updateDoc(doc(ana.db, "items", "s"), { flag: true, seenAt: deleteField(), pin: deleteField() });
      // A load from before FP:1 (neither field) is changed by an older app as before.
      await setDoc(doc(alice.db, "items", "old"), onFloor({ floor: "OTHER", floorNote: "by Dock 2" }));
      await updateDoc(doc(ana.db, "items", "old"), { flag: true });
      // A last seen in the future (a phone clock days ahead) is refused; 5 minutes ahead is allowed.
      await assert.rejects(updateDoc(doc(ana.db, "items", "old"), { seenAt: Date.now() + 2 * 24 * HOUR }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "items", "ahead"), onFloor({ floor: "OTHER", floorNote: "by Dock 2", seenAt: Date.now() + HOUR })), DENIED);
      await updateDoc(doc(ana.db, "items", "old"), { seenAt: Date.now() + 2 * 60000 });
      await updateDoc(doc(ana.db, "items", "old"), { seenAt: 1000 }); // Undo: an older one back
      // A stranger and a signed-out visitor still can't change either.
      await assert.rejects(updateDoc(doc(bob.db, "items", "old"), { seenAt: 5 }), DENIED);
      await assert.rejects(updateDoc(doc(nobody.db, "items", "old"), { pin: { x: 1, y: 2 } }), DENIED);
      assert.equal((await get("items/old")).seenAt, 1000);
    });
    test("an item that needs a spot: only whoever linked it (within 2 hours) or an admin can delete it", async () => {
      await allow("ann@example.com"); const ann = await client("ann", "ann@example.com"); // a second coworker, not an admin
      const now = Date.now();
      await put("items/mine", needsSpot({ addedBy: "ana@example.com", addedAt: now - 10 * 60000 }));
      await put("items/late", needsSpot({ addedBy: "ana@example.com", addedAt: now - 3 * HOUR }));
      await put("items/coworker", needsSpot({ addedBy: "ann@example.com", addedAt: now }));
      await put("items/nobody", (({ addedBy, ...r }) => r)(needsSpot()));
      await put("items/s", item({ addedBy: "ana@example.com" })); await put("items/x", item({ status: "shipped", shippedAt: 1 }));
      for (const c of [bob, nobody]) for (const id of ["mine", "late", "coworker", "s", "x"]) await assert.rejects(deleteDoc(doc(c.db, "items", id)), DENIED, id);
      await assert.rejects(deleteDoc(doc(ana.db, "items", "late")), DENIED);     // her own, but over 2 hours ago
      await assert.rejects(deleteDoc(doc(ana.db, "items", "coworker")), DENIED); // someone else's
      await assert.rejects(deleteDoc(doc(ann.db, "items", "mine")), DENIED);
      await assert.rejects(deleteDoc(doc(ana.db, "items", "nobody")), DENIED);   // nobody known linked it
      await assert.rejects(deleteDoc(doc(ana.db, "items", "s")), DENIED);        // stored items: never, not even your own
      await deleteDoc(doc(ana.db, "items", "mine"));
      await deleteDoc(doc(alice.db, "items", "late")); await deleteDoc(doc(alice.db, "items", "coworker")); await deleteDoc(doc(alice.db, "items", "nobody"));
      await deleteDoc(doc(ana.db, "items", "x"));                                // shipped: anyone (the 60-day cleanup)
      assert.deepEqual((await list("items")).map(i => i.id), ["s"]);
      await terminate(ann.db); await deleteApp(ann.app);
    });
    // Delete item (9B): an admin deletes a stored item (on a rack or the floor), with its deleted note. Nobody else.
    test("a stored item: only an admin can delete it, never once shipped, always with its deleted note", async () => {
      const now = Date.now();
      await put("items/s", item({ addedBy: "ana@example.com" })); await put("items/f", onFloor());
      await put("items/recent", item({ status: "shipped", shippedAt: now - 10 * DAY }));
      for (const c of [bob, nobody, ana]) for (const id of ["s", "f"]) await assert.rejects(deleteDoc(doc(c.db, "items", id)), DENIED, id);
      await assert.rejects(rawDelete(doc(alice.db, "items", "s")), DENIED);       // no deleted note
      await assert.rejects(deleteDoc(doc(alice.db, "items", "recent")), DENIED);  // shipped: only the 60-day cleanup
      await alice.sync.deleteItem("s"); await deleteDoc(doc(alice.db, "items", "f")); // from the screen (src/sync.js)
      assert.deepEqual((await list("items")).map(i => i.id), ["recent"]);
      assert.ok((await get("deleted/s")) && (await get("deleted/f")));
    });
  });

  describe("catch-up sync (ADR 0016)", () => {
    test("every item change carries the database's time, and a delete its deleted note", async () => {
      const now = Date.now();
      await put("items/a", item()); await put("items/mine", needsSpot({ addedBy: "ana@example.com", addedAt: now }));
      await assert.rejects(rawSet(doc(ana.db, "items", "b"), item({ addedBy: "ana@example.com" })), DENIED);        // an older app: no ch
      await assert.rejects(rawUpdate(doc(ana.db, "items", "a"), { flag: true }), DENIED);
      await assert.rejects(rawUpdate(doc(ana.db, "items", "a"), { flag: true, ch: new Date() }), DENIED);          // the phone's own clock
      await assert.rejects(rawDelete(doc(ana.db, "items", "mine")), DENIED);                                      // no deleted note
      await assert.rejects(rawSet(doc(ana.db, "deleted", "a"), { at: serverTimestamp() }), DENIED);               // the item is still there
      await assert.rejects(rawSet(doc(ana.db, "deleted", "never"), { at: serverTimestamp() }), DENIED);           // no such item
      await put("items/recent", item({ status: "shipped", shippedAt: now - 10 * DAY }));
      await assert.rejects(rawDelete(doc(alice.db, "items", "recent")), DENIED);                                  // shipped under 59 days ago
      await put("deleted/old", { at: new Date(now - 31 * DAY) });
      for (const c of [bob, nobody]) {
        await assert.rejects(getDocs(collection(c.db, "deleted")), DENIED);
        await assert.rejects(rawDelete(doc(c.db, "deleted", "old")), DENIED);
        await assert.rejects(deleteDoc(doc(c.db, "items", "mine")), DENIED);                                      // with its note
      }
      await deleteDoc(doc(ana.db, "items", "mine"));                                                              // a worker's Undo
      assert.ok(await get("deleted/mine"));
      await assert.rejects(rawDelete(doc(alice.db, "deleted", "mine")), DENIED);                                  // kept 30 days
      await ana.sync.cleanup();                                                                                   // on a worker's phone
      assert.deepEqual((await list("deleted")).map(d => d.id), ["mine"]);
    });
    test("a second visit reads only what changed since, from the phone's copy, and hears deletes", async () => {
      const kay = await client("kay", "ana@example.com", { keep: true });
      await put("items/q", item({ job: "Job 1" })); // saved before catch-up sync: no ch
      const a = { id: "a", ...item({ addedBy: "ana@example.com" }) };
      ana.sync.push({ items: [a, { id: "n", ...needsSpot({ addedBy: "ana@example.com" }) }] });
      await wait(async () => (await get("items/a")) && (await get("items/n")));
      const seen = new Map(), on = d => d.items && d.items.forEach((v, k) => seen.set(k, v));
      let l = kay.sync.listen(on, () => {}); await l.firstIn;           // first visit: reads everything
      await wait(() => seen.get("a") && seen.get("n") && seen.get("q") && localStorage.getItem("wm-sync-" + PROJECT + "-" + kay.user.uid));
      assert.ok(!("ch" in seen.get("a")));
      l.stop();
      // Away: Ana moves a and deletes n; q is changed by something that doesn't stamp ch, so only a full read finds it.
      ana.sync.push({ items: [{ ...a, level: "middle" }] });
      await ana.sync.deleteItem("n");
      await put("items/q", item({ job: "Job 2" }));
      seen.clear();
      l = kay.sync.listen(on, () => {}); await l.firstIn;
      await wait(() => seen.get("a")?.level === "middle" && seen.get("n") === null);
      assert.equal(seen.get("q")?.job, "Job 1", "q came from the phone's copy, not the database");
      ana.sync.push({ items: [{ ...a, level: "middle", flag: true }] }); // live, while open
      await wait(() => seen.get("a")?.flag === true);
      l.stop(); await terminate(kay.db); await deleteApp(kay.app);
    });
    // A backup put back keeps each item's old ch, so catching up alone never hears it: meta/restored, written by hand.
    for (const open of [false, true])
      test(`a phone ${open ? "open during" : "opened after"} a restore shows what was put back, and reads everything only once for it`, async () => {
        const kay = await client("kay", "ana@example.com", { keep: true }), key = "wm-sync-" + PROJECT + "-" + kay.user.uid;
        const mine = o => item({ addedBy: "ana@example.com", ...o }), old = new Date(Date.now() - 20 * HOUR);
        await put("items/a", { ...mine({ level: "middle" }), ch: new Date(Date.now() - 5 * HOUR) }); // moved since the backup
        await put("items/z", { ...mine(), ch: new Date() }); await put("items/q", mine());
        const seen = new Map(), on = d => d.items && d.items.forEach((v, k) => seen.set(k, v));
        const visit = async () => { seen.clear(); const l = kay.sync.listen(on, () => {}); await l.firstIn; return l; };
        const restore = async () => {
          await put("items/a", { ...mine(), ch: old }); await put("items/back", { ...mine(), ch: old });
          await put("meta/restored", { at: "2026-12-25 8 pm" });
        };
        let l = await visit();
        await wait(() => seen.get("a")?.level === "middle" && localStorage.getItem(key));
        l.stop();
        if (!open) await restore();
        l = await visit();
        if (open) { assert.equal(seen.get("a")?.level, "middle"); await restore(); }
        await wait(() => seen.get("a")?.level === "top" && seen.get("back"));
        await wait(() => JSON.parse(localStorage.getItem(key)).r);
        l.stop();
        // The next visit catches up again: a change without ch isn't heard, so not everything was read.
        await put("items/q", mine({ job: "Job 2" }));
        const full = JSON.parse(localStorage.getItem(key)).full;
        l = await visit();
        await new Promise(r => setTimeout(r, 1000));
        assert.equal(seen.get("q")?.job, "Job 4100");
        assert.equal(JSON.parse(localStorage.getItem(key)).full, full);
        l.stop(); await terminate(kay.db); await deleteApp(kay.app);
      });
    test("everyone on the list can read meta/restored, and nobody can write it from the app", async () => {
      await put("meta/restored", { at: "1" });
      assert.ok((await getDoc(doc(ana.db, "meta", "restored"))).exists());
      for (const c of [alice, ana, bob, nobody]) await assert.rejects(rawSet(doc(c.db, "meta", "restored"), { at: "2" }), DENIED);
      for (const c of [bob, nobody]) await assert.rejects(getDoc(doc(c.db, "meta", "restored")), DENIED);
    });
  });

  describe("live sync between two phones", () => {
    test("a move on one phone shows on the other, and only changed fields are sent", async () => {
      await put("items/a", item({ hist: [] }));
      const seen = { alice: new Map(), ana: new Map() };
      const la = alice.sync.listen(d => d.items && d.items.forEach((v, k) => seen.alice.set(k, v)), () => {});
      const lb = ana.sync.listen(d => d.items && d.items.forEach((v, k) => seen.ana.set(k, v)), () => {});
      await la.firstIn; await lb.firstIn;
      assert.equal(seen.ana.get("a").level, "top");
      // Alice moves it; at the same moment Ana flags it. Both changes must survive.
      const mine = { ...seen.alice.get("a"), id: "a", level: "middle", at: 300, hist: [{ from: "x", to: "y", by: "Alice T.", t: 1, how: "drag" }] };
      const hers = { ...seen.ana.get("a"), id: "a", flag: true };
      alice.sync.push({ items: [mine] }); ana.sync.push({ items: [hers] });
      const d = await wait(async () => { const x = await get("items/a"); return x && x.level === "middle" && x.flag === true && x; });
      assert.equal(d.at, 300); assert.equal(d.hist.length, 1);
      await wait(() => { const x = seen.ana.get("a"); return x && x.level === "middle" && x.flag; });
      await wait(() => { const x = seen.alice.get("a"); return x && x.flag; });
      la.stop(); lb.stop();
    });
    test("an item dropping out of the map is never deleted; Undo deletes only the item being undone", async () => {
      const la = alice.sync.listen(() => {}, () => {}); await la.firstIn;
      const n1 = { id: "n1", ...needsSpot() }, n2 = { id: "n2", ...needsSpot() };
      alice.sync.push({ items: [n1, n2] });
      await wait(async () => (await get("items/n1"))?.status === "needsSpot" && (await get("items/n2"))?.status === "needsSpot");
      alice.sync.push({ items: [n2] }); // n1 left this phone's list (another phone could have placed it): no delete
      await alice.sync.deleteItem("n2");
      assert.ok(!(await get("items/n2")));
      assert.equal((await get("items/n1"))?.status, "needsSpot");
      const s = { id: "s1", ...item() };
      alice.sync.push({ items: [s] }); await wait(async () => (await get("items/s1"))?.status === "stored");
      alice.sync.push({ items: [{ ...s, shippedAt: Date.now(), dock: 2 }] });
      await wait(async () => (await get("items/s1"))?.status === "shipped");
      alice.sync.push({ items: [s] });
      const back = await wait(async () => { const x = await get("items/s1"); return x?.status === "stored" && x; });
      assert.ok(!("shippedAt" in back) && !("dock" in back));
      la.stop();
    });
    test("a refused delete puts the item back on the map", async () => {
      await put("items/late", needsSpot({ addedBy: "ana@example.com", addedAt: Date.now() - 3 * HOUR }));
      const seen = new Map();
      const lb = ana.sync.listen(d => d.items && d.items.forEach((v, k) => seen.set(k, v)), () => {}); await lb.firstIn;
      assert.ok(seen.get("late"));
      seen.clear();
      await assert.rejects(ana.sync.deleteItem("late"), DENIED);
      await wait(() => seen.get("late")?.status === "needsSpot");
      assert.ok(await get("items/late"));
      lb.stop();
    });
    test("rack sizes, the pick list and counts are shared, field by field", async () => {
      const got = { alice: {}, ana: {} };
      const la = alice.sync.listen(d => Object.assign(got.alice, d), () => {}), lb = ana.sync.listen(d => Object.assign(got.ana, d), () => {});
      const racks = { R2: { id: "R2", len: 1200, levels: [{ id: "bottom", name: "Bottom", clear: 90 }] }, R3: { id: "R3", len: 1200, levels: [{ id: "bottom", name: "Bottom", clear: 90 }] } };
      alice.sync.setBaseRacks(racks); ana.sync.setBaseRacks(racks);
      await allow("ana@example.com", { admin: true }); // two admins changing rack sizes at once
      await la.firstIn; await lb.firstIn;
      await wait(() => got.alice.pl && got.ana.pl && got.alice.counts && got.ana.counts && got.alice.racks && got.ana.racks);
      // Different racks edited on two phones at once: both kept.
      alice.sync.push({ items: [], racks: { ...racks, R2: { ...racks.R2, len: 1300 } } });
      ana.sync.push({ items: [], racks: { ...racks, R3: { ...racks.R3, len: 900 } } });
      await wait(async () => { const r = (await get("meta/racks"))?.racks; return r && r.R2?.len === 1300 && r.R3?.len === 900; });
      await wait(() => got.ana.racks?.R2?.len === 1300 && got.alice.racks?.R3?.len === 900);
      // Weight limits (BA:4a): saved as a map beside the levels and read back onto them on the other phone.
      const mid = lv => ({ ...lv, maxWeight: 300 }), levels = l => ({ id: l.id, name: l.name, clear: l.clear });
      alice.sync.push({ items: [], racks: { ...racks, R2: { ...racks.R2, len: 1300, levels: racks.R2.levels.map(mid) }, R3: { ...racks.R3, len: 900 } } });
      await wait(async () => (await get("meta/racks"))?.racks?.R2?.maxWeight?.bottom === 300);
      await wait(() => got.ana.racks?.R2?.levels?.[0]?.maxWeight === 300);
      // An older app saves the levels as a list with no weight limits: the limit is kept.
      await setDoc(doc(ana.db, "meta", "racks"), { racks: { R2: { len: 1250, levels: racks.R2.levels.map(levels) } } }, { merge: true });
      await wait(async () => (await get("meta/racks"))?.racks?.R2?.len === 1250);
      assert.equal((await get("meta/racks")).racks.R2.maxWeight.bottom, 300);
      // A limit emptied in the rack form is deleted.
      await wait(() => got.alice.racks?.R2?.len === 1250);
      alice.sync.push({ items: [], racks: { ...racks, R2: { ...racks.R2, len: 1250 }, R3: { ...racks.R3, len: 900 } } });
      await wait(async () => !("bottom" in ((await get("meta/racks"))?.racks?.R2?.maxWeight || {})));
      // Pick list: two people add different items at the same time; both stay.
      alice.sync.push({ items: [], pl: { ids: ["a"], picked: [] } }); ana.sync.push({ items: [], pl: { ids: ["b"], picked: [] } });
      await wait(async () => { const p = await get("meta/picklist"); return p && p.ids.includes("a") && p.ids.includes("b"); });
      await wait(() => got.alice.pl.ids.length === 2 && got.ana.pl.ids.length === 2);
      alice.sync.push({ items: [], pl: { ids: ["b"], picked: ["b"] } });
      await wait(async () => { const p = await get("meta/picklist"); return p.ids.join() === "b" && p.picked.join() === "b"; });
      // Counts per aisle side; a removed count (Undo) is deleted.
      alice.sync.push({ items: [], counts: { R2w: { t: 1, found: 3, total: 4, missing: 1, extra: 0 } } });
      await wait(async () => (await get("meta/counts"))?.faces?.R2w?.found === 3);
      await wait(() => got.ana.counts?.R2w?.found === 3);
      alice.sync.push({ items: [], counts: {} });
      await wait(async () => { const c = await get("meta/counts"); return c && !c.faces.R2w; });
      // A phone that hasn't heard of another admin's newer limit sends only what it changed: the newer limit stays.
      alice.sync.push({ items: [], racks: { ...racks, R2: { ...racks.R2, len: 1250, levels: racks.R2.levels.map(mid) }, R3: { ...racks.R3, len: 900 } } });
      await wait(() => got.ana.racks?.R2?.levels?.[0]?.maxWeight === 300);
      la.stop();
      await setDoc(doc(ana.db, "meta", "racks"), { racks: { R2: { maxWeight: { bottom: 500 } } } }, { merge: true });
      await wait(async () => (await get("meta/racks"))?.racks?.R2?.maxWeight?.bottom === 500);
      alice.sync.push({ items: [], racks: { ...racks, R2: { ...racks.R2, len: 1260, levels: racks.R2.levels.map(mid) }, R3: { ...racks.R3, len: 900 } } });
      await wait(async () => (await get("meta/racks"))?.racks?.R2?.len === 1260);
      assert.equal((await get("meta/racks")).racks.R2.maxWeight.bottom, 500);
      lb.stop();
    });
    test("broken meta data is refused", async () => {
      await assert.rejects(setDoc(doc(alice.db, "meta", "racks"), { racks: "x" }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "racks"), { racks: {}, extra: 1 }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "picklist"), { ids: "a" }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "picklist"), { ids: Array(501).fill("x") }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "counts"), { faces: [] }), DENIED);
    });
    // Standard 32: ana, a worker, saves counts and adds items.
    test("a count is saved as the app saves it, and a new item under the app's kind of id; anything else is refused", async () => {
      const counts = (c, faces) => setDoc(doc(c.db, "meta", "counts"), { faces }, { merge: true }),
        one = (o = {}) => ({ t: Date.now(), found: 3, total: 4, missing: 1, extra: 0, ...o });
      // One from before these checks stays, and never stops another place's.
      await put("meta/counts", { faces: { R1e: { t: 1, found: "3 or 4" } } });
      await counts(ana, { R2w: one() });
      for (const bad of [{ found: "3" }, { total: null }, { missing: [1] }, { extra: { a: 1 } }, { t: "now" }, { note: "x" }, { found: new Date() }]) await assert.rejects(counts(ana, { "F-A": one(bad) }), DENIED, JSON.stringify(bad));
      await assert.rejects(counts(ana, { "Aisle <B>": one() }), DENIED, "the place");
      const eight = Object.fromEntries(Array.from({ length: 8 }, (_, k) => ["S" + k + "f", one({ t: k })]));
      await assert.rejects(counts(ana, { ...eight, S7f: one({ extra: "x" }) }), DENIED, "the last of eight");
      await counts(ana, eight);
      await updateDoc(doc(ana.db, "meta", "counts"), { "faces.R2w": deleteField() });
      const mine = item({ addedBy: "ana@example.com" });
      for (const id of ["a b", "a<b", 'a"b', "x".repeat(41)]) await assert.rejects(setDoc(doc(ana.db, "items", id), mine), DENIED, id);
      await setDoc(doc(ana.db, "items", ana.sync.newId()), mine);
      // One saved before under another id still changes.
      await put("items/a b", item());
      await updateDoc(doc(ana.db, "items", "a b"), { flag: true });
    });
  });

  describe("label numbers", () => {
    test("two phones never get the same item or blank label numbers", async t => {
      const la = alice.sync.listen(() => {}, () => {}), lb = ana.sync.listen(() => {}, () => {});
      t.after(() => { la.stop(); lb.stop(); }); // stopped even when a check fails, so a failure can't hang the run
      await la.firstIn; await lb.firstIn;
      const [a, b] = await Promise.all([alice.sync.reserveBlank(30), ana.sync.reserveBlank(30)]);
      assert.notEqual(a, b); assert.ok(Math.abs(a - b) >= 30); assert.ok(Math.min(a, b) >= BLANK_START);
      // Item labels: each phone takes from its own reserved block. Wait until both phones hold their 20 numbers, not
      // only until the database shows them handed out: the database can show the block a moment before the phone
      // has saved it, and a phone with none yet gives out a fallback code (it failed that way now and then in CI).
      const held = () => [...store].filter(([k]) => k.startsWith("wm-codes-")).map(([, v]) => JSON.parse(v).length);
      await wait(async () => held().length === 2 && held().every(l => l >= 20));
      const used = new Set(), codes = [];
      for (let i = 0; i < 15; i++) { codes.push(alice.sync.takeCode(c => used.has(c))); codes.push(ana.sync.takeCode(c => used.has(c))); }
      assert.equal(new Set(codes).size, 30);
      const firstBlock = new Set(Array.from({ length: 60 }, (_, k) => codeFor(ITEM_START + k)));
      assert.ok(codes.every(c => firstBlock.has(c)), "codes come from the reserved numbers");
    });
    test("label numbers only go up, a limited amount at a time", async () => {
      await setDoc(doc(alice.db, "meta", "seq"), { item: 5020 });
      await setDoc(doc(alice.db, "meta", "seq"), { item: 5040 }, { merge: true });
      await assert.rejects(setDoc(doc(alice.db, "meta", "seq"), { item: 5000 }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "seq"), { item: 9000 }, { merge: true }), DENIED);
      await setDoc(doc(alice.db, "meta", "seq"), { blank: BLANK_START + 300 }, { merge: true });
      await assert.rejects(setDoc(doc(alice.db, "meta", "seq"), { blank: 10 }, { merge: true }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "seq"), { item: 5050, other: 1 }, { merge: true }), DENIED);
    });
  });


  describe("the company's name and logo (SU:2b)", () => {
    const co = (o = {}) => ({ name: "Acme Storage", ...o });
    const logo = n => "data:image/png;base64," + "A".repeat(n);
    test("anyone signed in reads it (the not-authorized page shows the name); a signed-out visitor doesn't", async () => {
      await put("meta/company", co());
      for (const c of [alice, ana, bob]) assert.equal((await getDoc(doc(c.db, "meta", "company"))).data().name, "Acme Storage");
      await assert.rejects(getDoc(doc(nobody.db, "meta", "company")), DENIED);
    });
    test("only an admin changes it: a non-admin, a stranger and a signed-out visitor can't; nobody deletes it", async () => {
      await setDoc(doc(alice.db, "meta", "company"), co({ logo: logo(400) }));
      for (const c of [ana, bob, nobody]) {
        await assert.rejects(setDoc(doc(c.db, "meta", "company"), co({ name: "Not Us" })), DENIED);
        await assert.rejects(setDoc(doc(c.db, "meta", "company"), { logo: deleteField() }, { merge: true }), DENIED);
        await assert.rejects(deleteDoc(doc(c.db, "meta", "company")), DENIED);
      }
      await assert.rejects(deleteDoc(doc(alice.db, "meta", "company")), DENIED);
      assert.equal((await get("meta/company")).name, "Acme Storage");
    });
    test("the demo's shared admin (ADR 0026) can't change the company's name, contact, logo or theme, or People; Stored too long still saves", async () => {
      await put("meta/company", co({ tooLongDays: 90 }));
      await allow("demo@example.com", { admin: true });
      const demo = await client("demo", "demo@example.com");
      try {
        const company = doc(demo.db, "meta", "company");
        for (const ch of [{ name: "Visitor Co" }, { contact: "Me" }, { logo: logo(400) }, { theme: "pink" }])
          await assert.rejects(setDoc(company, ch, { merge: true }), DENIED, JSON.stringify(ch));
        await setDoc(company, { tooLongDays: 30 }, { merge: true });
        await assert.rejects(setDoc(doc(demo.db, "allowed", "friend@example.com"), { admin: false }), DENIED);
        await assert.rejects(updateDoc(doc(demo.db, "allowed", "ana@example.com"), { admin: true }), DENIED);
        await assert.rejects(deleteDoc(doc(demo.db, "allowed", "ana@example.com")), DENIED);
        assert.equal((await getDocs(collection(demo.db, "allowed"))).size, 3, "People still lists everyone");
        assert.deepEqual(await get("meta/company"), co({ tooLongDays: 30 }));
        assert.deepEqual((await list("allowed")).map(d => d.id).sort(), ["alice@example.com", "ana@example.com", "demo@example.com"]);
      } finally { await terminate(demo.db); await deleteApp(demo.app); }
    });
    test("the app's own saves go through: the name alone, a logo, then the logo removed, each keeping the other", async () => {
      alice.sync.saveCompany({ name: "Acme Storage" });
      await wait(async () => (await get("meta/company"))?.name === "Acme Storage");
      alice.sync.saveCompany({ logo: logo(1000) });
      await wait(async () => (await get("meta/company"))?.logo?.length === 1022);
      alice.sync.saveCompany({ logo: null });
      await wait(async () => { const d = await get("meta/company"); return d && !("logo" in d) && d.name === "Acme Storage"; });
      assert.ok(!("updatedBy" in (await get("meta/company"))), "who saved it isn't kept where strangers read it");
    });
    test("a name that's empty, only spaces or over 60 characters, and a logo too big or of the wrong kind, are refused", async () => {
      await setDoc(doc(alice.db, "meta", "company"), co({ name: "x".repeat(60), logo: logo(137000 - 22) }));
      const bad = [
        { name: "" }, { name: "   " }, { name: "x".repeat(61) }, { name: 5 },
        { logo: logo(137000 - 21) },
        { logo: "data:image/svg+xml;base64,PHN2Zz4=" }, { logo: "data:text/html;base64,PGI+" }, { logo: "https://example.com/logo.png" },
        { logo: "data:image/png;base64,<script>" }, { logo: 7 },
        { other: 1 }, { updatedBy: "Alice T." }, { updatedAt: 1 },
      ];
      for (const b of bad) await assert.rejects(setDoc(doc(alice.db, "meta", "company"), co(b)), DENIED, JSON.stringify(b).slice(0, 80));
      assert.deepEqual(Object.keys(await get("meta/company")).sort(), ["logo", "name"]);
    });
    test("the company's theme (SU:2c): an admin's save of one of the themes goes through, keeping the name; anything else, or anyone else, is refused", async () => {
      await put("meta/company", co());
      alice.sync.saveCompany({ theme: "teal" });
      await wait(async () => (await get("meta/company"))?.theme === "teal");
      assert.equal((await get("meta/company")).name, "Acme Storage");
      for (const c of [ana, bob, nobody]) await assert.rejects(setDoc(doc(c.db, "meta", "company"), { theme: "blue" }, { merge: true }), DENIED);
      for (const t of ["red", "Blue", "", null, 3, ["blue"]]) await assert.rejects(setDoc(doc(alice.db, "meta", "company"), { theme: t }, { merge: true }), DENIED, JSON.stringify(t));
      assert.equal((await get("meta/company")).theme, "teal");
    });
    test("Stored too long's limit: an admin's whole days from 0 (off) to 3650 go through, keeping the name; anything else, or anyone else, is refused", async () => {
      await put("meta/company", co());
      alice.sync.saveCompany({ tooLongDays: 150 });
      await wait(async () => (await get("meta/company"))?.tooLongDays === 150);
      assert.equal((await get("meta/company")).name, "Acme Storage");
      for (const v of [0, 3650]) await setDoc(doc(alice.db, "meta", "company"), { tooLongDays: v }, { merge: true });
      for (const c of [ana, bob, nobody]) await assert.rejects(setDoc(doc(c.db, "meta", "company"), { tooLongDays: 30 }, { merge: true }), DENIED);
      for (const v of [-1, 3651, 1.5, "90", null]) await assert.rejects(setDoc(doc(alice.db, "meta", "company"), { tooLongDays: v }, { merge: true }), DENIED, JSON.stringify(v));
      assert.equal((await get("meta/company")).tooLongDays, 3650);
    });
    test("who to contact: an admin's save goes through keeping the name, and \"\" removes it; anything else, or anyone else, is refused", async () => {
      await put("meta/company", co());
      alice.sync.saveCompany({ contact: "Maria L., 909-555-0100" });
      await wait(async () => (await get("meta/company"))?.contact === "Maria L., 909-555-0100");
      assert.equal((await get("meta/company")).name, "Acme Storage");
      for (const c of [ana, bob, nobody]) await assert.rejects(setDoc(doc(c.db, "meta", "company"), { contact: "Not Us" }, { merge: true }), DENIED);
      for (const v of ["", "   ", "x".repeat(101), 5, null]) await assert.rejects(setDoc(doc(alice.db, "meta", "company"), { contact: v }, { merge: true }), DENIED, JSON.stringify(v));
      alice.sync.saveCompany({ contact: "" });
      await wait(async () => { const d = await get("meta/company"); return d && !("contact" in d) && d.name === "Acme Storage"; });
    });
    test("what you track: an admin's save goes through keeping the name, a later one replaces the own fields; anything else, or anyone else, is refused", async () => {
      await put("meta/company", co());
      const F = own => ({ po: false, itemNo: true, own });
      alice.sync.saveCompany({ fields: F([{ id: "c1", name: "BOL", on: true }, { id: "c2", name: "Seal #", on: false }]) });
      await wait(async () => (await get("meta/company"))?.fields?.own?.length === 2);
      alice.sync.saveCompany({ fields: F([{ id: "c2", name: "Seal #", on: true }]) });
      await wait(async () => (await get("meta/company"))?.fields?.own?.length === 1);
      assert.deepEqual((await get("meta/company")).fields, F([{ id: "c2", name: "Seal #", on: true }]));
      assert.equal((await get("meta/company")).name, "Acme Storage");
      for (const c of [ana, bob, nobody]) await assert.rejects(setDoc(doc(c.db, "meta", "company"), { fields: F([]) }, { merge: true }), DENIED);
      const f = (id, name, on = true) => ({ id, name, on });
      for (const v of [
        { po: true, itemNo: true }, { ...F([]), other: 1 }, { ...F([]), po: "yes" },
        F([f("c6", "BOL")]), F([f("c1", "")]), F([f("c1", "   ")]), F([f("c1", "x".repeat(31))]), F([{ ...f("c1", "BOL"), by: "x" }]), F([f("c1", "BOL", "on")]),
        F(["c1", "c2", "c3", "c4", "c5", "c1"].map(id => f(id, "X"))), F([f("c1", "BOL"), f("c2", 5)]),
      ]) await assert.rejects(setDoc(doc(alice.db, "meta", "company"), { fields: v }), DENIED, JSON.stringify(v).slice(0, 80));
    });
  });

  // Customer access (CV, ADR 0018): a customer contact reads only their own customer's view, never an item, the
  // allowed list or another customer's view, and changes nothing. Staff (a worker too) save views; admins add contacts.
  describe("customer access (CV)", () => {
    const ACME = viewKey("Acme Steel"), CORTEZ = viewKey("Cortez Flooring");
    const view = (o = {}) => ({ name: "Acme Steel", count: 1, sqft: 13.3, lbs: 640, noWeight: 0, at: serverTimestamp(),
      items: [{ code: "I-7F3K", job: "Riverside Lofts", po: "PO-1", itemNo: "", type: "pallet", l: 48, w: 40, h: 50, lbs: 640, sqft: 13.3, since: Date.now(), spot: false }], ...o });
    let dana;
    beforeEach(async () => {
      await put("customers/dana@example.com", { view: ACME, name: "Acme Steel" });
      await put("views/" + ACME, { name: "Acme Steel", count: 1, sqft: 13.3, lbs: 640, noWeight: 0, items: [] });
      await put("views/" + CORTEZ, { name: "Cortez Flooring", count: 1, sqft: 10, lbs: 0, noWeight: 1, items: [] });
      await put("items/a", item({ customer: "Acme Steel" }));
      dana = await client("dana", "dana@example.com");
    });
    afterEach(async () => { await terminate(dana.db); await deleteApp(dana.app); });

    test("a customer reads their own view, not another customer's, and can't list views", async () => {
      assert.deepEqual(await dana.sync.customerLink("dana@example.com"), { view: ACME, name: "Acme Steel" });
      assert.equal((await getDoc(doc(dana.db, "views", ACME))).data().name, "Acme Steel");
      await assert.rejects(getDoc(doc(dana.db, "views", CORTEZ)), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "views")), DENIED);
      await assert.rejects(getDoc(doc(dana.db, "customers", "alice@example.com")), DENIED);
    });
    test("a customer reads no item, person or warehouse setting", async () => {
      await assert.rejects(getDoc(doc(dana.db, "items", "a")), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "items")), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "allowed")), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "customers")), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "deleted")), DENIED);
      for (const m of ["racks", "picklist", "counts", "seq", "layout", "printed"]) await assert.rejects(getDoc(doc(dana.db, "meta", m)), DENIED, m);
    });
    test("a customer changes nothing: not their view, not their link, not an item", async () => {
      await assert.rejects(setDoc(doc(dana.db, "views", ACME), view()), DENIED);
      await assert.rejects(setDoc(doc(dana.db, "views", CORTEZ), view({ name: "Cortez Flooring" })), DENIED);
      await assert.rejects(setDoc(doc(dana.db, "customers", "dana@example.com"), { view: CORTEZ, name: "Cortez Flooring" }), DENIED);
      await assert.rejects(deleteDoc(doc(dana.db, "customers", "dana@example.com")), DENIED);
      await assert.rejects(updateDoc(doc(dana.db, "items", "a"), { job: "Job 1" }), DENIED);
      assert.equal((await get("customers/dana@example.com")).view, ACME);
    });
    test("an unverified account with a customer's email reads nothing", async () => {
      const app = initializeApp({ projectId: PROJECT, apiKey: "fake-key", authDomain: "localhost" }, "cu" + n++);
      const auth = getAuth(app);
      connectAuthEmulator(auth, "http://" + AU, { disableWarnings: true });
      const db = getFirestore(app);
      connectFirestoreEmulator(db, fsHost, Number(fsPort));
      try {
        await put("customers/eve@example.com", { view: ACME, name: "Acme Steel" });
        assert.equal((await createUserWithEmailAndPassword(auth, "eve@example.com", "eve-pass-1")).user.emailVerified, false);
        await assert.rejects(getDoc(doc(db, "customers", "eve@example.com")), DENIED);
        await assert.rejects(getDoc(doc(db, "views", ACME)), DENIED);
      } finally { await terminate(db); await deleteApp(app); }
    });
    test("only an admin gives or takes away access; a worker can't", async () => {
      await assert.rejects(setDoc(doc(ana.db, "customers", "kim@example.com"), { view: ACME, name: "Acme Steel" }), DENIED);
      await assert.rejects(deleteDoc(doc(ana.db, "customers", "dana@example.com")), DENIED);
      await assert.rejects(getDocs(collection(ana.db, "customers")), DENIED);
      alice.sync.addCustomer("kim@example.com", "  Acme   Steel ");
      await wait(async () => (await get("customers/kim@example.com")) !== null);
      assert.deepEqual(await get("customers/kim@example.com"), { view: ACME, name: "Acme Steel" });
      alice.sync.removeCustomer("kim@example.com");
      await wait(async () => (await get("customers/kim@example.com")) === null);
      await assert.rejects(setDoc(doc(alice.db, "customers", "kim@example.com"), { view: ACME, name: "Acme Steel", admin: true }), DENIED);
    });
    test("Email them drop-offs (DR:3): an admin's tick is kept when the contact gets another customer; a worker and the contact can't change it", async () => {
      const saved = () => get("customers/dana@example.com");
      alice.sync.setCustomerEmails("dana@example.com", false);
      await wait(async () => (await saved()).emailDrops === false);
      alice.sync.addCustomer("dana@example.com", "Cortez Flooring");
      await wait(async () => (await saved()).view === CORTEZ);
      assert.deepEqual(await saved(), { view: CORTEZ, name: "Cortez Flooring", emailDrops: false });
      assert.equal((await getDoc(doc(dana.db, "customers", "dana@example.com"))).data().emailDrops, false, "the contact reads it");
      for (const c of [ana, dana, bob, nobody]) await assert.rejects(updateDoc(doc(c.db, "customers", "dana@example.com"), { emailDrops: true }), DENIED);
      await assert.rejects(updateDoc(doc(alice.db, "customers", "dana@example.com"), { emailDrops: "yes" }), DENIED);
    });
    test("one role per email: a customer can't be put on the allowed list, nor someone on it made a customer", async () => {
      await assert.rejects(setDoc(doc(alice.db, "allowed", "dana@example.com"), { admin: false }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "customers", "ana@example.com"), { view: ACME, name: "Acme Steel" }), DENIED);
      assert.equal(await get("allowed/dana@example.com"), null);
    });
    test("a worker's phone saves a customer's view with only the customer's fields; a wrong shape is refused", async () => {
      ana.sync.viewWait(10);
      ana.sync.push({ items: [{ id: "w1", ...item({ customer: "Acme Steel", weight: 500, note: "fragile", addedBy: "ana@example.com" }) }] });
      const v = await wait(async () => { const d = await get("views/" + ACME); return d && d.count === 1 && d.items.length === 1 && d; });
      assert.equal(v.lbs, 500);
      assert.deepEqual(Object.keys(v.items[0]).sort(), VIEW_FIELDS.filter(k => k !== "damage").sort()); // damage only when damaged (7A)
      assert.ok(!JSON.stringify(v).includes("ana@example.com") && !JSON.stringify(v).includes("fragile"));
      await assert.rejects(setDoc(doc(ana.db, "views", ACME), view({ hist: [] })), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "views", ACME), view({ at: Date.now() })), DENIED);
      await assert.rejects(setDoc(doc(ana.db, "views", ACME), view({ items: Array(3001).fill(0) })), DENIED);
      await assert.rejects(setDoc(doc(bob.db, "views", ACME), view()), DENIED);
    });
    test("QA wave 3: the pick list's change saves which of a customer's items are on it, in seconds", async () => {
      let heard = false;
      const l = ana.sync.listen(d => { if (d.pl) heard = true; }, () => {});
      await wait(() => heard);
      ana.sync.push({ items: [{ id: "w1", ...item({ customer: "Acme Steel", addedBy: "ana@example.com" }) }] });
      ana.sync.push({ items: [], pl: { ids: ["w1"], picked: [], asked: {} } });
      await wait(async () => (await get("views/" + ACME))?.items?.[0]?.pick === true, 4000);
      ana.sync.push({ items: [], pl: { ids: [], picked: [], asked: {} } });
      await wait(async () => (await get("views/" + ACME))?.items?.[0]?.pick === false, 4000);
      l.stop();
    });
  });

  // Customer requests (CR, ADR 0020): the one thing a customer writes. Only for items in their own view now, as
  // themselves, open; staff (a worker too) answer each once; deleted 60 days on.
  describe("customer requests (CR)", () => {
    const ACME = viewKey("Acme Steel"), CORTEZ = viewKey("Cortez Flooring"), LINK = { view: ACME, name: "Acme Steel" };
    const ask = (o = {}) => ({ view: ACME, name: "Acme Steel", by: "dana@example.com", codes: ["I-7F3K"], note: "", status: "open", at: serverTimestamp(), ...o });
    let dana;
    beforeEach(async () => {
      await put("customers/dana@example.com", LINK);
      await put("views/" + ACME, { name: "Acme Steel", count: 2, sqft: 1, lbs: 0, noWeight: 2, items: [], codes: ["I-7F3K", "I-7F3M"] });
      await put("views/" + CORTEZ, { name: "Cortez Flooring", count: 1, sqft: 1, lbs: 0, noWeight: 1, items: [], codes: ["I-7F3N"] });
      dana = await client("dana", "dana@example.com");
    });
    afterEach(async () => { await terminate(dana.db); await deleteApp(dana.app); });

    test("a customer asks for their own items and reads their own requests; nothing else gets in", async () => {
      await dana.sync.sendRequest(LINK, "dana@example.com", ["I-7F3K", "I-7F3M", "I-7F3K"], "  Monday please ");
      const [r] = await list("requests");
      assert.deepEqual([r.codes, r.note, r.status], [["I-7F3K", "I-7F3M"], "Monday please", "open"]);
      assert.equal((await getDocs(query(collection(dana.db, "requests"), where("view", "==", ACME)))).size, 1);
      await assert.rejects(getDocs(query(collection(dana.db, "requests"), where("view", "==", CORTEZ))), DENIED);
      await assert.rejects(getDocs(collection(dana.db, "requests")), DENIED);
      const refused = [
        ["another customer's item", ask({ codes: ["I-7F3N"] })],
        ["another customer's view", ask({ view: CORTEZ, name: "Cortez Flooring", codes: ["I-7F3N"] })],
        ["as someone else", ask({ by: "ana@example.com" })],
        ["already answered", ask({ status: "added" })],
        ["no items", ask({ codes: [] })],
        ["too many", ask({ codes: Array(201).fill("I-7F3K") })],
        ["a long note", ask({ note: "x".repeat(301) })],
        ["another field", ask({ rack: "R2" })],
      ];
      for (const [why, d] of refused) await assert.rejects(setDoc(doc(collection(dana.db, "requests")), d), DENIED, why);
      for (const c of [ana, bob, nobody]) await assert.rejects(setDoc(doc(collection(c.db, "requests")), ask()), DENIED);
      for (const c of [bob, nobody]) await assert.rejects(getDocs(collection(c.db, "requests")), DENIED);
    });
    test("a worker answers a request once, from the pick list; the customer can't change it", async () => {
      await put("requests/r1", { ...ask(), at: new Date() });
      await assert.rejects(updateDoc(doc(dana.db, "requests", "r1"), { status: "dismissed" }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "requests", "r1"), { status: "added", codes: ["I-7F3N"] }), DENIED);
      await assert.rejects(updateDoc(doc(ana.db, "requests", "r1"), { status: "added", doneBy: "Ana T." }), DENIED);
      ana.sync.answerRequest("r1", "added");
      await wait(async () => (await get("requests/r1")).status === "added");
      await assert.rejects(updateDoc(doc(alice.db, "requests", "r1"), { status: "dismissed" }), DENIED);
      // QA wave 3: every item shipped since it was sent; any other answer is refused.
      await put("requests/r2", { ...ask(), at: new Date() });
      await assert.rejects(updateDoc(doc(ana.db, "requests", "r2"), { status: "gone" }), DENIED);
      ana.sync.answerRequest("r2", "shipped");
      await wait(async () => (await get("requests/r2")).status === "shipped");
    });
    test("requests are deleted 60 days on by the cleanup, and never sooner or by a stranger", async () => {
      await put("requests/old", { ...ask(), at: new Date(Date.now() - 61 * DAY) });
      await put("requests/new", { ...ask(), at: new Date() });
      for (const c of [bob, nobody, dana]) await assert.rejects(deleteDoc(doc(c.db, "requests", "old")), DENIED);
      await assert.rejects(deleteDoc(doc(ana.db, "requests", "new")), DENIED);
      await ana.sync.cleanup();
      assert.deepEqual((await list("requests")).map(r => r.id), ["new"]);
    });
  });

  // The shipping record (5B, ADR 0023). Standard 32: made by a worker (anyone on the list ships), as the app makes it.
  describe("shipping record", () => {
    const rec = (o = {}) => ({ at: Date.now(), dock: 2, by: "Ana T.", email: "ana@example.com", customer: "Test Builders", view: viewKey("Test Builders"),
      items: [{ id: "a", code: "I-7F3K", job: "Job 4100", type: "pallet", l: 40, w: 48, h: 50, from: "Floor A" }], ...o });
    const raw = (c, o) => rawSet(doc(collection(c.db, "shipments")), { ...rec(o), saved: serverTimestamp() });
    test("a worker's ship saves a record anyone on the list reads; a stranger or signed-out visitor can't read or make one", async () => {
      const [{ id }] = ana.sync.recordShipments([rec()]);
      const got = await wait(async () => (await get("shipments/" + id)));
      assert.deepEqual([got.dock, got.by, got.email, got.customer, got.items.length], [2, "Ana T.", "ana@example.com", "Test Builders", 1]);
      assert.ok(got.saved instanceof Date && got.saved.getTime() > Date.now() - 60000, "saved: the database's time");
      assert.equal((await getDocs(collection(alice.db, "shipments"))).size, 1);
      for (const c of [bob, nobody]) {
        await assert.rejects(getDocs(collection(c.db, "shipments")), DENIED);
        await assert.rejects(getDoc(doc(c.db, "shipments", id)), DENIED);
        await assert.rejects(raw(c, { email: "bob@example.com" }), DENIED);
      }
    });
    // 100 full items at once, with a hold saved: each is checked on its own, so one refused doesn't hold back the rest.
    test("a worker ships 100 items and one is refused: the rest ship, the record is saved again without it, and the phone says which", async () => {
      const N = 100, ids = Array.from({ length: N }, (_, k) => "big" + k), full = { customer: "Test Builders", itemNo: "1".repeat(100), c1: "x".repeat(50), c5: "y".repeat(50), weight: 500, damage: "dent" };
      await put("meta/holds", { holds: { [holdKey("Acme Steel", "")]: { customer: "Acme Steel", why: "Unpaid", by: "Alice T.", t: 1 } }, last: holdKey("Acme Steel", "") });
      await Promise.all(ids.map(id => put("items/" + id, item(full))));
      const heard = new Map(); let said = null;
      const L = ana.sync.listen(d => { if (d.items) d.items.forEach((v, k) => heard.set(k, v)); if (d.notSaved) said = d.notSaved; }, () => {});
      try {
        await L.firstIn;
        await wait(() => heard.size === N);
        await disableNetwork(ana.db);
        const at = Date.now(), [{ id }] = ana.sync.recordShipments([rec({ at, items: ids.map(id => ({ id, code: "I-7F3K", job: "Job 4100" })) })]);
        ana.sync.push({ items: ids.map(id => ({ ...heard.get(id), id, status: "shipped", shippedAt: at, dock: 2, hist: [{ t: at, how: "ship", by: "Ana T." }] })) });
        await put("items/big7", { ...item(full), hold: "Unpaid" });
        await enableNetwork(ana.db);
        await wait(() => said, 20000);
        assert.deepEqual([said.ship.at, said.ship.stayed.map(r => r.id), said.ship.noSlip], [at, ["big7"], []]);
        const [left] = await wait(async () => { const r = await list("shipments"); return r.length === 1 && r[0].id !== id && r; });
        assert.equal(left.items.length, N - 1);
        assert.ok(!left.items.some(r => r.id === "big7"));
        assert.deepEqual((await list(`views/${left.view}/shipped`)).map(r => [r.id, r.items.length]), [[left.id, N - 1]]);
        assert.equal((await list("items")).filter(d => d.status === "shipped").length, N - 1);
        assert.equal(heard.get("big7").status, "stored", "back in stock on the phone");
        // The app keeps the database's answer to itself, so the held item is asked for again: refused by a check.
        await assert.rejects(updateDoc(doc(ana.db, "items", "big7"), { status: "shipped", shippedAt: at, dock: 2 }), DENIED);
        await wait(() => store.get("wm-ships-" + PROJECT + "-" + ana.user.uid) === "{}");
      } finally { L.stop(); }
    });
    test("a broken record is refused, and nobody changes one", async () => {
      const refused = [
        ["as someone else", { email: "alice@example.com" }],
        ["no items", { items: [] }],
        ["too many items", { items: Array(501).fill({ code: "I-7F3K" }) }],
        ["dock 0", { dock: 0 }],
        ["dock 10", { dock: 10 }],
        ["dock as text", { dock: "2" }],
        ["no one", { by: "" }],
        ["a long customer", { customer: "x".repeat(81) }],
        ["in the future", { at: Date.now() + 3600000 }],
        ["over 30 days ago", { at: Date.now() - 31 * DAY }],
        ["another field", { note: "x" }],
      ];
      for (const [why, o] of refused) await assert.rejects(raw(ana, o), DENIED, why);
      await assert.rejects(rawSet(doc(collection(ana.db, "shipments")), { ...rec(), saved: Date.now() }), DENIED, "saved not the database's time");
      const [{ id }] = ana.sync.recordShipments([rec()]);
      await wait(async () => !!(await get("shipments/" + id)));
      for (const c of [ana, alice]) await assert.rejects(rawUpdate(doc(c.db, "shipments", id), { dock: 3 }), DENIED);
    });
    // Packing slips (6A): a worker's ship numbers its records from meta/seq, a few at a time (standard 32: ana).
    test("packing slips: a worker takes today's numbers and saves them on the record; a bad number is refused", async () => {
      await ana.sync.refillSlips();
      const day = slipDay(), nos = ana.sync.takeSlips(2);
      assert.deepEqual(nos, [`PS-${day}-001`, `PS-${day}-002`]);
      const [{ id }] = ana.sync.recordShipments([rec({ slip: nos[0] })]);
      assert.equal((await wait(async () => await get("shipments/" + id))).slip, nos[0]);
      for (const slip of ["", "PS-1-1", "14", "PS-20261217-01"]) await assert.rejects(raw(ana, { slip }), DENIED, slip);
      for (const o of [{ slipDay: day, slip: 900 }, { slipDay: "2026-12-17", slip: 4 }]) await assert.rejects(setDoc(doc(ana.db, "meta", "seq"), o, { merge: true }), DENIED);
    });
    // Standard 8: deleting is a one-way door.
    test("Undo deletes it, only by who shipped and within 8 days; the cleanup deletes it 2 years on, never sooner", async () => {
      const [{ id: mine }] = ana.sync.recordShipments([rec()]);
      await wait(async () => !!(await get("shipments/" + mine)));
      for (const c of [alice, bob, nobody]) await assert.rejects(rawDelete(doc(c.db, "shipments", mine)), DENIED);
      ana.sync.dropShipments([mine]);
      await wait(async () => !(await get("shipments/" + mine)));
      await put("shipments/week", { ...rec({ at: Date.now() - 9 * DAY }), saved: new Date() });
      await assert.rejects(rawDelete(doc(ana.db, "shipments", "week")), DENIED, "Undo after 8 days");
      await put("shipments/old", { ...rec({ at: Date.now() - 731 * DAY }), saved: new Date() });
      for (const c of [bob, nobody]) await assert.rejects(rawDelete(doc(c.db, "shipments", "old")), DENIED);
      await ana.sync.cleanup();
      assert.deepEqual((await list("shipments")).map(r => r.id), ["week"]);
    });
  });

  // Shipped history (6B): each record's customer copy. A customer contact reads only their own customer's; it is made
  // only beside its record (standard 32: by a worker's ship) and goes only with it (standard 8).
  describe("shipped history (6B)", () => {
    const TB = viewKey("Test Builders"), CORTEZ = viewKey("Cortez Flooring");
    const rec = (o = {}) => ({ at: Date.now(), dock: 2, by: "Ana T.", email: "ana@example.com", customer: "Test Builders", view: TB,
      items: [{ id: "a", code: "I-7F3K", job: "Job 4100", c1: "BOL-9", type: "pallet", l: 40, w: 48, h: 50, from: "Floor A" }], ...o });
    const copyPath = (key, id) => `views/${key}/shipped/${id}`;
    let dana;
    beforeEach(async () => {
      await put("customers/dana@example.com", { view: TB, name: "Test Builders" });
      dana = await client("dana", "dana@example.com");
    });
    afterEach(async () => { await terminate(dana.db); await deleteApp(dana.app); });
    test("a worker's ship saves the customer's copy beside the record; only that customer's contact and staff read it", async () => {
      const [mine, none] = ana.sync.recordShipments([rec(), rec({ customer: "", view: "" })]);
      assert.equal(none.view, "", "no customer: no copy");
      const got = await wait(async () => await get(copyPath(TB, mine.id)));
      assert.deepEqual(Object.keys(got).sort(), ["at", "dock", "items", "saved"]);
      assert.deepEqual(got.items, [{ code: "I-7F3K", job: "Job 4100", type: "pallet", l: 40, w: 48, h: 50 }], "never own fields or where from");
      const q = c => getDocs(collection(c.db, "views", TB, "shipped"));
      for (const c of [dana, ana]) assert.equal((await q(c)).size, 1);
      // As their page reads it: newest first, at most n.
      const seen = await new Promise(ok => { const off = dana.sync.listenShipped(TB, 30, l => { if (l && l.length) { off(); ok(l); } }); });
      assert.deepEqual(seen.map(x => [x.id, x.dock, x.slip]), [[mine.id, 2, ""]]);
      await assert.rejects(getDoc(doc(dana.db, "shipments", mine.id)), DENIED, "the record itself stays staff-only");
      await assert.rejects(getDocs(collection(dana.db, "views", CORTEZ, "shipped")), DENIED);
      for (const c of [bob, nobody]) await assert.rejects(q(c), DENIED);
    });
    test("a copy without its record, for another customer, or saying something else is refused; nobody changes one", async () => {
      const [{ id }] = ana.sync.recordShipments([rec()]);
      await wait(async () => !!(await get(copyPath(TB, id))));
      const copy = (o = {}) => ({ at: 0, dock: 2, items: [{ code: "I-7F3K" }], saved: serverTimestamp(), ...o });
      const real = await get("shipments/" + id);
      await assert.rejects(rawSet(doc(ana.db, "views", TB, "shipped", "nope"), copy({ at: real.at })), DENIED, "no record");
      await assert.rejects(rawSet(doc(ana.db, "views", CORTEZ, "shipped", id), copy({ at: real.at })), DENIED, "another customer");
      await assert.rejects(rawUpdate(doc(ana.db, "views", TB, "shipped", id), { dock: 3 }), DENIED, "changed");
      await assert.rejects(rawSet(doc(dana.db, "views", TB, "shipped", "x"), copy()), DENIED, "a customer");
      // When it was dropped off (DR:3) is the server part's to write.
      const drops = [{ key: "k", at: 1, codes: ["I-7F3K"] }];
      for (const c of [dana, ana]) await assert.rejects(rawUpdate(doc(c.db, "views", TB, "shipped", id), { drops }), DENIED, "drops");
      const { saved, ...record } = real;
      await put("shipments/bare", { ...record, saved: new Date() });
      await assert.rejects(rawSet(doc(ana.db, "views", TB, "shipped", "bare"), copy({ at: real.at, drops })), DENIED, "a copy made with drops");
      await rawSet(doc(ana.db, "views", TB, "shipped", "bare"), copy({ at: real.at }));
    });
    test("Undo and the cleanup delete the copy with its record; nobody deletes a copy while its record stays", async () => {
      const [mine] = ana.sync.recordShipments([rec()]);
      await wait(async () => !!(await get(copyPath(TB, mine.id))));
      for (const c of [alice, ana, dana, bob]) await assert.rejects(rawDelete(doc(c.db, "views", TB, "shipped", mine.id)), DENIED);
      ana.sync.dropShipments([mine]);
      await wait(async () => !(await get(copyPath(TB, mine.id))) && !(await get("shipments/" + mine.id)));
      await put("shipments/old", { ...rec({ at: Date.now() - 731 * DAY }), saved: new Date() });
      await put(copyPath(TB, "old"), { at: Date.now() - 731 * DAY, dock: 2, items: [{ code: "I-7F3K" }], saved: new Date() });
      await ana.sync.cleanup();
      assert.deepEqual([await get("shipments/old"), await get(copyPath(TB, "old"))], [null, null]);
    });
  });

  describe("billing (ADR 0027)", () => {
    const KEY = viewKey("Test Builders");
    const charge = (o = {}) => ({ month: "2026-12", key: KEY, customer: "Test Builders", kind: "manual", desc: "Forklift and two people for an hour", qty: 1, unit: 8500, cents: 8500, at: Date.now(), by: "Alice T.", email: "alice@example.com", ...o });
    const bill = (o = {}) => ({ month: "2026-11", key: KEY, customer: "Test Builders", sections: { storage: { lines: [], cents: 2475, rate: 0.05 } }, cents: 2475, by: "Alice T.", email: "alice@example.com", ...o });
    // Made by admins in Settings › Billing; read by everyone on the list (Add supplies picks from its price list, 2A).
    test("an admin saves Settings › Billing a field at a time; a worker reads it but can't change it; a stranger or a signed-out visitor can't read it", async () => {
      alice.sync.saveBilling({ method: "lb", rates: { lb: 0.05 }, divisor: 194, partial: "full" });
      await wait(async () => (await get("meta/billing"))?.divisor === 194);
      alice.sync.saveBilling({ rates: { lb: 0.035 } });
      const got = await wait(async () => { const d = await get("meta/billing"); return d?.rates?.lb === 0.035 && d; });
      assert.deepEqual([got.divisor, got.partial, got.method], [194, "full", "lb"], "one field saved leaves the others");
      alice.sync.saveBilling({ handling: { crate: { in: 5, out: 7.5 } } });
      await wait(async () => (await get("meta/billing"))?.handling?.crate?.out === 7.5);
      await assert.rejects(rawSet(doc(ana.db, "meta", "billing"), { divisor: 139 }, { merge: true }), DENIED, "a worker");
      alice.sync.saveBilling({ due: 30, pay: "By check" });
      await wait(async () => (await get("meta/billing"))?.pay === "By check");
      alice.sync.saveBilling({ supplies: [{ name: "Blanket", cents: 1500 }] });
      assert.deepEqual((await wait(async () => { const d = (await getDoc(doc(ana.db, "meta", "billing"))).data(); return d?.supplies && d; })).supplies, [{ name: "Blanket", cents: 1500 }], "a worker reads the price list");
      await assert.rejects(rawSet(doc(ana.db, "meta", "billing"), { supplies: [] }, { merge: true }), DENIED, "a worker can't change it");
      for (const c of [bob, nobody]) await assert.rejects(getDoc(doc(c.db, "meta", "billing")), DENIED);
      for (const [why, d] of [["divisor 0", { divisor: 0 }], ["divisor 1.5", { divisor: 1.5 }], ["a minus rate", { rates: { lb: -1 } }], ["another method", { method: "pallet" }], ["another rule", { partial: "week" }], ["another field", { note: "x" }], ["a due date of half a day", { due: 1.5 }], ["over a year to pay", { due: 366 }], ["301 letters on how to pay", { pay: "x".repeat(301) }], ["a minus handling price", { handling: { crate: { in: -1 } } }], ["another type", { handling: { truck: { in: 5 } } }], ["41 supplies", { supplies: Array.from({ length: 41 }, (_, i) => ({ name: "S" + i, cents: 100 })) }]])
        await assert.rejects(rawSet(doc(alice.db, "meta", "billing"), d, { merge: true }), DENIED, why);
    });
    // Supplies (wave 2A): Add supplies on an item or a shipment, by anyone on the list (a worker here); Undo by who
    // added it, within 10 minutes.
    test("a worker adds a supplies charge and takes it back; not someone else's, not a late one, not another kind; a stranger can't add one", async () => {
      const sup = (o = {}) => charge({ kind: "supplies", desc: "Blanket", qty: 2, unit: 1500, cents: 3000, item: "I-7Z8Y", by: "Ana", email: "ana@example.com", ...o });
      const p = ana.sync.addCharge({ month: "2026-12", key: KEY, customer: "Test Builders", kind: "supplies", desc: "Blanket", qty: 2, unit: 1500, cents: 3000, item: "I-7Z8Y" });
      await p;
      assert.equal((await get("charges/" + p.id)).cents, 3000);
      await assert.rejects(getDocs(collection(ana.db, "charges")), DENIED, "a worker doesn't read the ledger");
      for (const [why, o] of [["another kind", { kind: "manual" }], ["cents not quantity × price", { cents: 2900 }], ["half a blanket", { qty: 1.5, cents: 2250 }], ["a minus price", { unit: -1500, cents: -3000 }], ["as someone else", { email: "alice@example.com" }]])
        await assert.rejects(rawSet(doc(collection(ana.db, "charges")), sup(o)), DENIED, why);
      await assert.rejects(rawSet(doc(collection(bob.db, "charges")), sup({ email: "bob@example.com" })), DENIED, "a stranger");
      await rawSet(doc(ana.db, "charges", "old"), sup({ at: Date.now() - 11 * 60000 }));
      await rawSet(doc(alice.db, "charges", "alices"), sup({ by: "Alice T.", email: "alice@example.com" }));
      for (const id of ["old", "alices"]) await assert.rejects(rawDelete(doc(ana.db, "charges", id)), DENIED, id);
      await rawSet(doc(alice.db, "charges", "man"), charge());
      await assert.rejects(rawDelete(doc(ana.db, "charges", "man")), DENIED, "Other charges");
      ana.sync.removeCharge(p.id);
      await wait(async () => !(await get("charges/" + p.id)));
    });
    // Other charges: made and removed by admins on the Bills page.
    test("an admin adds and removes a charge; a worker, a stranger or a signed-out visitor can't read or add one; a broken one is refused", async () => {
      alice.sync.addCharge({ month: "2026-12", key: KEY, customer: "Test Builders", kind: "manual", desc: "Forklift", qty: 1, unit: 8500, cents: 8500 });
      const [d] = await wait(async () => { const q = await getDocs(collection(alice.db, "charges")); return q.size && q.docs; });
      assert.deepEqual([d.data().cents, d.data().by, d.data().email], [8500, "Alice T.", "alice@example.com"]);
      for (const c of [ana, bob, nobody]) {
        await assert.rejects(getDocs(collection(c.db, "charges")), DENIED);
        await assert.rejects(rawSet(doc(collection(c.db, "charges")), charge({ email: c === ana ? "ana@example.com" : "bob@example.com" })), DENIED);
        await assert.rejects(rawDelete(doc(c.db, "charges", d.id)), DENIED);
      }
      for (const [why, o] of [["no amount", { cents: 0 }], ["cents with a fraction", { cents: 85.5 }], ["no words", { desc: "" }], ["long words", { desc: "x".repeat(121) }], ["a kind the ledger has no section for", { kind: "storage" }], ["a bad month", { month: "2026-13" }], ["as someone else", { email: "ana@example.com" }], ["over 30 days ago", { at: Date.now() - 31 * DAY }], ["another field", { note: "x" }]])
        await assert.rejects(rawSet(doc(collection(alice.db, "charges")), charge(o)), DENIED, why);
      await rawSet(doc(collection(alice.db, "charges")), charge({ cents: -1000, unit: -1000, desc: "Credit" }));
      alice.sync.removeCharge(d.id);
      await wait(async () => !(await get("charges/" + d.id)));
    });
    test("Close month saves each customer's bill and the month's mark, after which no charge of that month can be added or removed (any customer); Reopen month deletes them; only admins, and nobody changes one", async () => {
      await rawSet(doc(alice.db, "charges", "k1"), charge({ month: "2026-11" }));
      await alice.sync.closeMonth("2026-11", [{ month: "2026-11", key: KEY, customer: "Test Builders", sections: { storage: { lines: [{ code: "I-7Z8Y", billed: 495, lbs: null, cents: 2475 }], cents: 2475, rate: 0.05, divisor: 194 } }, cents: 2475 }]);
      const got = await get(`bills/2026-11_${KEY}`);
      assert.deepEqual([got.cents, got.by, got.sections.storage.lines[0].billed], [2475, "Alice T.", 495]);
      assert.equal((await get("bills/2026-11")).by, "Alice T.", "the month's mark");
      await assert.rejects(rawSet(doc(collection(alice.db, "charges")), charge({ month: "2026-11" })), DENIED, "no new charge on a closed month");
      await assert.rejects(rawSet(doc(collection(alice.db, "charges")), charge({ month: "2026-11", key: viewKey("Other Co"), customer: "Other Co" })), DENIED, "nor for a customer with no bill that month");
      await assert.rejects(rawDelete(doc(alice.db, "charges", "k1")), DENIED, "nor taking one off");
      await rawSet(doc(collection(alice.db, "charges")), charge({ month: "2026-12" })); // another month still takes them
      await assert.rejects(rawSet(doc(alice.db, "bills", `2026-11_${KEY}`), { ...bill(), closedAt: serverTimestamp() }), DENIED, "nobody changes one");
      for (const c of [ana, bob, nobody]) {
        await assert.rejects(getDocs(collection(c.db, "bills")), DENIED);
        await assert.rejects(rawDelete(doc(c.db, "bills", `2026-11_${KEY}`)), DENIED);
        await assert.rejects(rawSet(doc(c.db, "bills", `2026-10_${KEY}`), { ...bill({ month: "2026-10", email: "ana@example.com" }), closedAt: serverTimestamp() }), DENIED);
      }
      await assert.rejects(rawSet(doc(alice.db, "bills", `2026-09_${KEY}`), { ...bill(), closedAt: serverTimestamp() }), DENIED, "its id is its month and customer");
      await assert.rejects(rawSet(doc(alice.db, "bills", `2026-10_${KEY}`), { ...bill({ month: "2026-10" }), closedAt: Date.now() }), DENIED, "closed at the database's time");
      await alice.sync.reopenMonth("2026-11", [KEY]);
      assert.equal(await get(`bills/2026-11_${KEY}`), null);
      assert.equal(await get("bills/2026-11"), null);
      await rawDelete(doc(alice.db, "charges", "k1"));
    });
    // Sent bills: an admin sends a closed bill to the customer's page; only that customer's contacts read it.
    test("an admin sends a closed bill (its total and customer as closed) that only that customer's contacts read; Reopen month takes it back", async () => {
      const copy = { month: "2026-11", key: KEY, customer: "Test Builders", sections: { storage: { lines: [{ code: "I-7Z8Y", billed: 495, cents: 2475 }], cents: 2475, rate: 0.05 } }, cents: 2475, closedAt: Date.now() };
      await assert.rejects(alice.sync.sendBill(copy), DENIED, "not before the month is closed");
      await alice.sync.closeMonth("2026-11", [{ month: "2026-11", key: KEY, customer: "Test Builders", sections: copy.sections, cents: 2475 }]);
      await assert.rejects(alice.sync.sendBill({ ...copy, cents: 1 }), DENIED, "not with another total");
      await assert.rejects(ana.sync.sendBill(copy), DENIED, "not by a worker");
      await assert.rejects(alice.sync.sendBill({ ...copy, due: 30, pay: "x".repeat(301) }), DENIED, "how to pay is at most 300 letters");
      await alice.sync.sendBill({ ...copy, due: 30, pay: "By check" });
      await put("customers/tess@example.com", { view: KEY, name: "Test Builders" });
      await put("customers/olga@example.com", { view: viewKey("Other Co"), name: "Other Co" });
      const tess = await client("tess", "tess@example.com"), olga = await client("olga", "olga@example.com");
      const heard = await new Promise(ok => { const stop = tess.sync.listenMyBills(KEY, l => { if (l && l.length) { stop(); ok(l); } }); });
      assert.deepEqual([heard[0].month, heard[0].cents, heard[0].key, heard[0].due, heard[0].pay], ["2026-11", 2475, KEY, 30, "By check"]);
      await assert.rejects(getDocs(query(collection(olga.db, "sent"), where("key", "==", KEY))), DENIED, "another customer's contact");
      for (const c of [ana, olga]) await assert.rejects(getDoc(doc(c.db, "sent", `2026-11_${KEY}`)), DENIED);
      await assert.rejects(rawDelete(doc(tess.db, "sent", `2026-11_${KEY}`)), DENIED, "a customer can't remove it");
      await alice.sync.reopenMonth("2026-11", [KEY]);
      assert.equal(await get(`sent/2026-11_${KEY}`), null);
      for (const c of [tess, olga]) { await terminate(c.db); await deleteApp(c.app); }
    });
    test("the Bills page hears the items shipped since the month began, the month's charges and its closed bills", async () => {
      const from = new Date(2026, 11, 1).getTime();
      await put("items/s1", item({ code: "I-5001", status: "shipped", rack: null, shippedAt: from + DAY, customer: "Test Builders" }));
      await put("items/s0", item({ code: "I-5000", status: "shipped", rack: null, shippedAt: from - DAY, customer: "Test Builders" }));
      await put("charges/k1", charge());
      await put("charges/k0", charge({ month: "2026-11" }));
      await put(`bills/2026-12_${KEY}`, bill({ month: "2026-12" })); // a customer's bill without the month's mark: not closed
      const heard = {};
      const stop = alice.sync.listenBills("2026-12", from, d => Object.assign(heard, d));
      await wait(() => heard.shipped && heard.charges && heard.closed);
      stop();
      assert.deepEqual([heard.shipped.map(x => x.code), heard.charges.map(x => x.id), heard.closed.size], [["I-5001"], ["k1"], 0]);
      await put("bills/2026-12", { month: "2026-12", by: "Alice T.", email: "alice@example.com" });
      const again = {};
      const stop2 = alice.sync.listenBills("2026-12", from, d => Object.assign(again, d));
      await wait(() => again.closed && again.closed.size === 1);
      stop2();
    });
  });

  // Trips (DR:1, ADR 0032): the only part of the database open to someone who isn't signed in. Standard 32: a trip is made
  // and turned off by a worker (the truck page), and what the driver presses is written by someone signed out with its id.
  describe("a trip sent to a driver (DR:1)", () => {
    const ID = "Ab3dEf6hIj9kLm2nOp5qRs", MARK = "trips/" + ID + "/marks/", late = { min: 60, why: "traffic", note: "" };
    const trip = (o = {}) => ({ company: "Sample Storage Co", theme: "teal", name: "North route", plan: "p1", stops: [{ name: "Acme Steel", n: 7 }, { name: "Harbor Library", n: 5 }], made: new Date(), off: false, doneAt: null, ...o });
    const ref = (c, ...more) => doc(c.db, "trips", ID, ...more);
    const press = (c, k, change, o) => rawSet(ref(c, "marks", String(k)), { ...change, at: serverTimestamp() }, o || { merge: true });
    const send = (c, o = {}) => c.sync.sendTrip({ plan: "p1", name: "North route", company: "Sample Storage Co", theme: "teal", seen: [], stops: [{ name: "Acme Steel", items: [{ id: "a", code: "I-7F3K", job: "Tower B", customer: "Acme Steel" }] }], ...o });
    const ago = ms => new Date(Date.now() - ms);

    test("a worker sends it and turns it off, a new link turns the old one off, and the open part names nobody on the staff", async () => {
      await send(ana);
      await send(ana);
      const all = await list("trips"), t = all.find(x => !x.off);
      assert.equal(all.length, 2);
      assert.ok(t && all.find(x => x.off), "at most one link works");
      assert.match(t.id, /^[0-9A-Za-z]{22}$/);
      assert.deepEqual(Object.keys(t).sort(), ["company", "doneAt", "id", "made", "name", "off", "plan", "stops", "theme"]);
      assert.deepEqual(t.stops, [{ name: "Acme Steel", n: 1 }]);
      const { who, stops } = await get(`trips/${t.id}/staff/items`);
      assert.match(who, /^\w+ T\.$/);
      assert.deepEqual({ stops }, { stops: [{ items: [{ id: "a", code: "I-7F3K", job: "Tower B", customer: "Acme Steel", view: viewKey("Acme Steel") }] }] });
      await ana.sync.turnOffTrips([t.id]);
      assert.equal((await get("trips/" + t.id)).off, true);
      await assert.rejects(rawUpdate(doc(ana.db, "trips", t.id), { off: false }), DENIED, "for good");
    });
    test("nobody else makes one, and a broken one is refused", async () => {
      const make = (c, id, o = {}, staff = { who: "Ana T.", stops: [{ items: [] }, { items: [] }] }) => {
        const b = writeBatch(c.db);
        b.set(doc(c.db, "trips", id), trip({ made: serverTimestamp(), ...o }));
        if (staff) b.set(doc(c.db, "trips", id, "staff", "items"), staff);
        return b.commit();
      };
      for (const c of [bob, nobody]) await assert.rejects(make(c, ID), DENIED);
      for (const [why, o] of [["another field", { who: "Ana T." }], ["made on another day", { made: ago(DAY) }], ["no stops", { stops: [] }], ["another theme", { theme: "red" }], ["off already", { off: true }]])
        await assert.rejects(make(ana, ID, o), DENIED, why);
      await assert.rejects(make(ana, "short"), DENIED, "an id that could be guessed");
      await assert.rejects(make(ana, ID, {}, null), DENIED, "without its staff part");
      await make(ana, ID);
      await assert.rejects(rawSet(ref(ana, "staff", "items"), { who: "Ana T.", stops: [] }), DENIED, "nobody changes the staff part");
    });
    test("someone signed out with the link reads it, marks a stop, undoes it, reports a delay and marks the last one", async () => {
      await put("trips/" + ID, trip());
      const d = nobody;
      assert.equal((await getDoc(ref(d))).data().stops.length, 2);
      await press(d, 0, { late });
      await press(d, 0, { done: Date.now() });
      assert.deepEqual((await get(MARK + 0)).late, late, "the delay stays");
      await press(d, 0, { done: null });
      await press(d, 0, { late: { min: null, why: "nobody", note: "Gate is shut" } });
      await press(d, 0, { done: 5 }); // a wrong phone clock is taken: doneTime in src/trips.js shows the database's time
      const b = writeBatch(d.db);
      b.set(ref(d, "marks", "1"), { done: Date.now(), at: serverTimestamp() }, { merge: true });
      b.update(ref(d), { doneAt: serverTimestamp() });
      await b.commit();
      assert.ok((await get("trips/" + ID)).doneAt);
      await rawUpdate(ref(d), { doneAt: null });
      assert.equal((await getDocs(collection(d.db, "trips", ID, "marks"))).size, 2);
    });
    test("…and nothing else, nor does a customer or a stranger", async () => {
      await put("trips/" + ID, trip());
      await put(`trips/${ID}/staff/items`, { who: "Ana T.", stops: [] });
      await put(MARK + 1, { done: Date.now() - 80000, late, at: ago(80000) });
      await put("customers/dana@example.com", { view: viewKey("Acme Steel"), name: "Acme Steel" });
      const dana = await client("dana", "dana@example.com");
      for (const c of [nobody, bob, dana]) {
        assert.ok((await getDoc(ref(c))).exists(), "with the link");
        await assert.rejects(getDocs(collection(c.db, "trips")), DENIED, "list");
        await assert.rejects(getDocs(query(collection(c.db, "trips"), where("plan", "==", "p1"))), DENIED, "find by plan");
        await assert.rejects(getDocs(collectionGroup(c.db, "marks")), DENIED, "every trip's marks");
        await assert.rejects(getDoc(ref(c, "staff", "items")), DENIED);
        await assert.rejects(rawSet(ref(c, "staff", "items"), { who: "x", stops: [] }), DENIED);
        for (const x of [{ name: "Other" }, { stops: [] }, { off: true }, { made: serverTimestamp() }, { doneAt: ago(-DAY) }, { note: "x" }]) await assert.rejects(rawUpdate(ref(c), x), DENIED, JSON.stringify(x));
        for (const k of ["2", "-1", "01", "x", "1.0"]) await assert.rejects(press(c, k, { done: 1 }), DENIED, "no stop " + k);
        for (const x of [{ done: "now" }, { done: 1.5 }, { done: 1, told: true }, { late: "late" }, { late: { ...late, min: 45 } }, { late: { ...late, why: "x" } }, { late: { ...late, note: "x".repeat(201) } }, { late: { min: 60, why: "traffic" } }, { late: { ...late, more: 1 } }])
          await assert.rejects(press(c, 0, x), DENIED, JSON.stringify(x));
        await assert.rejects(rawSet(ref(c, "marks", "0"), { done: 1, at: ago(HOUR) }), DENIED, "another time");
        await assert.rejects(press(c, 1, { done: null }), DENIED, "undo after 75 seconds");
        await assert.rejects(press(c, 1, { done: Date.now() }), DENIED, "a done stop's time");
        await assert.rejects(press(c, 1, { late: { ...late, min: 30 } }), DENIED, "a done stop's delay, which would start its Undo again");
        await assert.rejects(rawDelete(ref(c, "marks", "1")), DENIED);
        await assert.rejects(rawDelete(ref(c)), DENIED); // standard 8
      }
      await terminate(dana.db); await deleteApp(dana.app);
    });
    test("a link that has stopped shows nothing; a press kept with no signal is taken up to 7 days, unless it is off", async () => {
      for (const [why, o, reads, writes] of [["off", { off: true }, false, false], ["3 days old", { made: ago(3 * DAY + 60000) }, false, true], ["a day after its last stop", { made: ago(2 * DAY), doneAt: ago(DAY + 60000) }, false, true],
        ["7 days old", { made: ago(7 * DAY + 60000) }, false, false], ["almost 3 days old", { made: ago(3 * DAY - 60000) }, true, true]]) {
        await clearAll(); await allow("ana@example.com");
        await put("trips/" + ID, trip(o));
        for (const read of [() => getDocFromServer(ref(nobody)), () => getDocsFromServer(collection(nobody.db, "trips", ID, "marks"))])
          if (reads) await read(); else await assert.rejects(read(), DENIED, why);
        if (writes) await press(nobody, 0, { done: Date.now() }); else await assert.rejects(press(nobody, 0, { done: Date.now() }), DENIED, why);
        assert.ok((await getDocFromServer(ref(ana))).exists(), "staff still see it");
      }
    });
    test("a worker marks a stop not done at any time, link on or off, keeping the delay; nobody else can, and nobody writes what was emailed (DR:2)", async () => {
      const at = ago(2 * DAY), done = { done: at.getTime(), late, at };
      for (const off of [false, true]) {
        await put("trips/" + ID, trip({ made: ago(2.5 * DAY), doneAt: at, off }));
        await put(MARK + 0, done);
        await assert.rejects(ana.sync.markNotDone(ID, 0, at.getTime() - 1), /changed-since/, "marked at another time than was shown");
        await ana.sync.markNotDone(ID, 0, at.getTime());
        const m = await get(MARK + 0), t = await get("trips/" + ID);
        assert.deepEqual([m.done, m.late, t.doneAt, t.off], [null, late, null, off]);
        await assert.rejects(ana.sync.markNotDone(ID, 0, at.getTime()), /changed-since/);
      }
      await put(MARK + 0, done);
      const raw = (c, x) => rawUpdate(ref(c, "marks", "0"), { at: serverTimestamp(), ...x });
      for (const x of [{ done: null, late: null }, { done: 5 }, { done: null, at: ago(HOUR) }]) await assert.rejects(raw(ana, x), DENIED, JSON.stringify(x));
      await put("trips/" + ID, trip());
      for (const c of [nobody, bob]) await assert.rejects(raw(c, { done: null }), DENIED);
      await put(`trips/${ID}/staff/told`, { total: 1, stops: {} });
      for (const c of [ana, alice, nobody, bob]) {
        await assert.rejects(rawSet(ref(c, "staff", "told"), { total: 0, stops: {} }), DENIED);
        await assert.rejects(rawDelete(ref(c, "staff", "told")), DENIED);
      }
      await put("trips/new", trip());
      await assert.rejects(rawSet(doc(ana.db, "trips", "new", "staff", "told"), { total: 0, stops: {} }), DENIED);
    });
    test("the 60-day cleanup deletes a trip with what is under it, and never sooner; the download has all of it", async () => {
      for (const [id, days] of [["old", 61], ["kept", 59]]) {
        await put("trips/" + id, trip({ made: ago(days * DAY) }));
        await put(`trips/${id}/marks/0`, { done: 1, late: null, at: ago(days * DAY) });
        await put(`trips/${id}/staff/items`, { who: "Ana T.", stops: [] });
      }
      await put("trips/old/staff/told", { total: 1, stops: {} });
      await assert.rejects(rawDelete(doc(ana.db, "trips", "kept")), DENIED);
      await assert.rejects(rawDelete(doc(ana.db, "trips", "kept", "marks", "0")), DENIED);
      await ana.sync.cleanup();
      assert.deepEqual((await list("trips")).map(t => t.id), ["kept"]);
      assert.deepEqual([(await list("trips/old/marks")).length, (await list("trips/old/staff")).length, (await list("trips/kept/marks")).length], [0, 0, 1]);
      const { trips } = await alice.sync.readEverything(["trips"], [], BACKUP_UNDER);
      assert.deepEqual(Object.keys(trips).sort(), ["kept", "kept/marks/0", "kept/staff/items"]);
    });
  });

  // Our trucks and saved plans (TP:6, ADR 0030). Standard 32: trucks are made by an admin (Which truck?), plans by a
  // worker (Save plan).
  describe("our trucks and saved truck plans (TP:6)", () => {
    const truck = (o = {}) => ({ name: "Box truck 2", kind: "box", l: 288, w: 96, h: 90, doorW: 92, doorH: 80, maxLbs: 9500, ...o });
    const saveTruck = (c, id, t, key = t.name.toLowerCase()) => c.sync.saveTruck(id, t, key);
    const plan6 = (o = {}) => ({ name: "Thursday, north route", truck: truck(), ids: ["a", "b"], by: "job", order: ["4100"], stackOn: ["a"], fit: 2, of: 2, stops: 1, ...o });
    let k = 0;
    const save = (c, id, o, was = "") => c.sync.savePlan(id, plan6(o), { save: "s" + ++k, was });
    test("an admin saves, changes and deletes a truck that everyone picks; a worker can't, and a customer or stranger reads nothing", async () => {
      await saveTruck(alice, "t1", truck());
      await assert.rejects(saveTruck(ana, "t2", truck({ name: "Box truck 5" })), DENIED);
      await assert.rejects(ana.sync.saveTruck("t1", { maxLbs: 1 }), DENIED);
      await assert.rejects(ana.sync.saveTruck("t1", null), DENIED);
      assert.equal((await getDoc(doc(ana.db, "meta", "trucks"))).data().trucks.t1.l, 288);
      await save(ana, "p1");
      await put("customers/dana@example.com", { view: viewKey("Test Builders"), name: "Test Builders" });
      const dana = await client("dana", "dana@example.com");
      for (const c of [dana, bob, nobody]) {
        await assert.rejects(getDoc(doc(c.db, "meta", "trucks")), DENIED);
        await assert.rejects(getDocs(collection(c.db, "plans")), DENIED);
        await assert.rejects(save(c, "p2"), DENIED);
        await assert.rejects(rawDelete(doc(c.db, "plans", "p1")), DENIED); // standard 8
      }
      await terminate(dana.db); await deleteApp(dana.app);
      await alice.sync.saveTruck("t1", { maxLbs: 9000 });
      assert.deepEqual((await get("meta/trucks")).trucks.t1, truck({ maxLbs: 9000 }));
      await alice.sync.saveTruck("t1", null);
      assert.deepEqual((await get("meta/trucks")).trucks, {});
    });
    test("a truck no road has is refused, and two alike, and a save that touches another truck", async () => {
      await saveTruck(alice, "t1", truck());
      for (const [why, o] of [["too long", { l: 721 }], ["a part inch", { w: 96.5 }], ["a door wider than the inside", { doorW: 97 }], ["a door taller than the inside", { doorH: 91 }],
        ["a long name", { name: "x".repeat(41) }], ["only spaces", { name: "  " }], ["another kind", { kind: "bus" }], ["another field", { note: "x" }]])
        await assert.rejects(saveTruck(alice, "t2", truck({ name: "Other", ...o })), DENIED, why);
      await assert.rejects(saveTruck(alice, "t2", truck({ name: "BOX TRUCK 2" })), DENIED, "the same name");
      await assert.rejects(rawSet(doc(alice.db, "meta", "trucks"), { trucks: { t2: truck({ name: "Other" }) }, names: { t2: "other" }, last: "t2" }), DENIED, "the first one dropped");
    });
    test("axle numbers (WD:2): an admin saves them, and an app from before them can't lose or mix them up", async () => {
      const { box26: axles, trailer53 } = AXLES;
      await saveTruck(alice, "t0", truck({ name: "Van" })); // none: as good as before
      await saveTruck(alice, "t1", truck({ axles }));
      await assert.rejects(ana.sync.saveTruck("t1", { axles: { maxTotal: 25000 } }), DENIED, "a worker");
      for (const [why, ch] of [["an empty axle at its limit", { empty: { front: 10000 } }], ["no number for an axle", { max: { rear: null } }]])
        await assert.rejects(alice.sync.saveTruck("t1", { axles: ch }), DENIED, why);
      // As an app from before them changes a truck.
      await alice.sync.saveTruck("t1", { maxLbs: 9000 });
      assert.deepEqual((await get("meta/trucks")).trucks.t1, truck({ axles, maxLbs: 9000 }));
      await assert.rejects(alice.sync.saveTruck("t1", { kind: "trailer" }), DENIED, "a box truck's axles on a trailer");
      await alice.sync.saveTruck("t1", { kind: "trailer", axles: changesTo(axles, trailer53) });
      assert.deepEqual((await get("meta/trucks")).trucks.t1.axles, trailer53);
      await alice.sync.saveTruck("t1", { axles: null });
      assert.equal((await get("meta/trucks")).trucks.t1.axles, undefined, "the usual ones again");
      // A plan's own copy. The save without them is as that older app makes it.
      await save(ana, "p1", { truck: truck({ axles }) });
      const { save: was } = await get("plans/p1");
      await assert.rejects(save(ana, "p1", {}, was), DENIED, "dropped from a plan");
      await ana.sync.savePlan("p1", { name: "Friday" }, { save: "new", was });
      await save(ana, "p1", { truck: truck({ kind: "trailer", axles: trailer53 }) }, "new");
      assert.deepEqual((await get("plans/p1")).truck.axles, trailer53);
    });
    test("a liftgate limit (WD:5): an admin saves it, and an app from before it can't lose it", async () => {
      await saveTruck(alice, "t0", truck({ name: "Van" })); // none: as good as before
      await saveTruck(alice, "t1", truck({ liftgate: 1250 }));
      await assert.rejects(ana.sync.saveTruck("t1", { liftgate: 5000 }), DENIED, "a worker");
      await assert.rejects(alice.sync.saveTruck("t1", { liftgate: 10001 }), DENIED, "more than any takes");
      // As an app from before it changes a truck, then a plan's own copy.
      await alice.sync.saveTruck("t1", { maxLbs: 9000 });
      assert.deepEqual((await get("meta/trucks")).trucks.t1, truck({ liftgate: 1250, maxLbs: 9000 }));
      await save(ana, "p1", { truck: truck({ liftgate: 1250 }) });
      const { save: was } = await get("plans/p1");
      await assert.rejects(save(ana, "p1", {}, was), DENIED, "dropped from a plan");
      await save(ana, "p1", { truck: truck({ liftgate: 0 }) }, was);
      assert.equal((await get("plans/p1")).truck.liftgate, 0);
    });
    test("a van (SV:2): an admin saves one, and an app from before vans can't make it a box truck", async () => {
      const own = { ...TRUCKS.sprinter3500, name: "White Sprinter" }, van = truckDoc(own), copy = planTruckDoc(own), asBox = { ...copy, kind: "box", liftgate: 3000 };
      delete asBox.between; delete asBox.sideDoor;
      await saveTruck(alice, "t1", van);
      assert.deepEqual((await get("meta/trucks")).trucks.t1, van);
      await assert.rejects(ana.sync.saveTruck("t1", { between: 40 }), DENIED, "a worker");
      const without = (o, k) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)), bad = (why, t) => assert.rejects(saveTruck(alice, "t2", { name: "Other", ...without(t, "name") }), DENIED, why);
      for (const k of ["between", "axles", "liftgate"]) await bad(`a van without ${k}`, without(van, k));
      for (const [why, o] of [["wider than the inside", { between: 71 }], ["under 24", { between: 23 }], ["a part inch", { between: 39.5 }], ["a liftgate", { liftgate: 500 }], ["wells past the doors", { l: 129 }],
        ["a truck's axle limit", { axles: { ...van.axles, max: { front: 4070, rear: 19000 } } }]]) await bad(why, { ...van, ...o });
      await bad("a box truck with wheel wells", truck({ between: 53 }));
      await alice.sync.saveTruck("t1", { between: 40, axles: { rear: 114 } });
      assert.deepEqual((await get("meta/trucks")).trucks.t1, { ...van, between: 40, axles: { ...van.axles, rear: 114 } });
      await assert.rejects(alice.sync.saveTruck("t1", { kind: "box" }), DENIED, "only its kind changed, as an older app would");
      // As the form makes it another kind, and back.
      await alice.sync.saveTruck("t1", { kind: "box", axles: null, liftgate: null, between: null });
      await alice.sync.saveTruck("t1", { kind: "van", axles: van.axles, liftgate: false, between: 39 });
      assert.deepEqual((await get("meta/trucks")).trucks.t1, van);

      // A saved plan, by a worker: from a box truck to the van; then as an app from before vans saves it; then to another truck.
      await save(ana, "p1", { truck: planTruckDoc(TRUCKS.box26) });
      await ana.sync.savePlan("p1", plan6({ truck: copy }), { save: "van", was: (await get("plans/p1")).save });
      assert.deepEqual((await get("plans/p1")).truck, copy);
      await assert.rejects(save(ana, "p1", { truck: { ...copy, liftgate: false } }, "van"), DENIED, "an older app would show another truck");
      await assert.rejects(save(ana, "p1", { truck: asBox, order: ["4200"] }, "van"), DENIED, "a box truck in its place");
      await ana.sync.savePlan("p1", { name: "Friday" }, { save: "name", was: "van" }); // a rename leaves it, in any app
      assert.deepEqual((await get("plans/p1")).truck, copy);
      await save(ana, "p1", { truck: planTruckDoc(TRUCKS.box26) }, "name");
      assert.equal((await get("plans/p1")).truck.kind, "box");
    });
    test("a plan that uses a van's side door (SV:4): saved by a worker, and an app from before it can't save over it", async () => {
      const van = TRUCKS.sprinter3500, on = planTruckDoc(van, true), { sideDoor, ...older } = on, { between, ...asBox } = { ...older, kind: "box", liftgate: 3000 }, kept = { at: ["130/0/40/48/1/0//a"], off: ["pass/b"] };
      const to = (o, name, was) => ana.sync.savePlan("p1", plan6(o), { save: name, was });
      await assert.rejects(to({ truck: { ...on, sideDoor: 1 } }, "x", ""), DENIED);
      await assert.rejects(to({ truck: { ...planTruckDoc(TRUCKS.box26), sideDoor: true } }, "x", ""), DENIED, "a box truck has none");
      await assert.rejects(alice.sync.saveTruck("t1", { ...truckDoc(van), sideDoor: true }, "van"), DENIED, "it belongs to the plan");
      await to({ truck: older }, "old", ""); // a plan from before it
      await to({ truck: older, order: ["4200"] }, "old2", "old"); // which that app still saves
      await to({ truck: on }, "on", "old2");
      assert.equal((await get("plans/p1")).truck.sideDoor, true);
      for (const o of [{ truck: older }, { truck: older, places: kept }, { truck: asBox }]) await assert.rejects(to(o, "x", "on"), DENIED, JSON.stringify(o));
      await ana.sync.savePlan("p1", { name: "Friday" }, { save: "name", was: "on" });
      await to({ truck: planTruckDoc(van) }, "off", "name");
      await to({ truck: older }, "old3", "off");
      await to({ truck: on }, "on2", "old3");
      await to({ truck: planTruckDoc(TRUCKS.box26) }, "box", "on2"); // another truck in its place, from any app
      assert.equal((await get("plans/p1")).truck.kind, "box");
    });
    test("a broken plan is refused, and one saved from an older save than the one there", async () => {
      for (const [why, o] of [["a long name", { name: "x".repeat(61) }], ["no items", { ids: [] }], ["too many items", { ids: Array(501).fill("a") }],
        ["a bad truck", { truck: truck({ doorH: 91 }) }], ["another field", { note: "x" }]])
        await assert.rejects(save(ana, "p1", o), DENIED, why);
      await ana.sync.savePlan("p1", plan6(), { save: "one", was: "" });
      await alice.sync.savePlan("p1", { name: "Friday" }, { save: "two", was: "one" });
      await assert.rejects(ana.sync.savePlan("p1", plan6(), { save: "three", was: "one" }), DENIED);
      await assert.rejects(ana.sync.savePlan("p1", plan6(), { save: "four", was: "three" }), DENIED, "nor the one after it, sent from offline");
      const p = await get("plans/p1");
      assert.deepEqual([p.name, p.who, p.ids], ["Friday", "Alice T.", ["a", "b"]]);
    });
    test("a plan with items moved by hand (TP:7) keeps their places, and no save can leave them beside another plan", async () => {
      const id = "Ab3dEf6hIj9kLm2nOp5q", places = { at: Array.from({ length: 500 }, (_, k) => `${k}/0/48/40/1/0/${k ? id : ""}/${id}`), off: ["hand/b", "new/c"] };
      for (const [why, o] of [["a part inch", { at: ["1.5/0/48/40/0/0//a"] }], ["a word for a number", { at: ["0/0/48/40/0/0//a", "0/x/48/40/0/0//b"] }], ["over 500", { at: [...places.at, places.at[0]] }], ["another field", { note: "x" }]])
        await assert.rejects(save(ana, "p1", { places: { ...places, ...o } }), DENIED, why);
      await ana.sync.savePlan("p1", plan6({ places }), { save: "one", was: "" });
      assert.deepEqual((await get("plans/p1")).places, { ...places, save: "one" });
      await alice.sync.savePlan("p1", { name: "Friday" }, { save: "two", was: "one" });
      assert.equal((await get("plans/p1")).places.at.length, 500, "a new name leaves them");
      // As an app from before them saves: everything but the places.
      for (const o of [{ truck: truck({ l: 300 }) }, { ids: ["a"] }, { order: ["4200"] }, { by: "customer" }, { stackOn: [] }])
        await assert.rejects(ana.sync.savePlan("p1", plan6(o), { save: "three", was: "two" }), DENIED, JSON.stringify(o));
      await ana.sync.savePlan("p1", plan6({ order: ["4200"], places }), { save: "three", was: "two" });
      await ana.sync.savePlan("p1", plan6({ places: null }), { save: "four", was: "three" });
      assert.equal((await get("plans/p1")).places, undefined, "packed again");
    });
    // The rules stop at 1,000 steps for one save, and a trailer's three axles with places by hand take the most.
    test("the plans that take the rules the longest are saved: moved by hand, a van made a trailer, saved again, renamed", async () => {
      const places = { at: Array.from({ length: 500 }, (_, k) => `${k}/0/48/40/1/0//i${k}`), off: ["hand/b"] }, trailer = planTruckDoc(TRUCKS.trailer53);
      let was = "";
      for (const t of [planTruckDoc(TRUCKS.sprinter3500, true), planTruckDoc(TRUCKS.sprinter2500, true), trailer, { ...trailer, l: 600 }]) {
        await save(ana, "p1", { truck: t, places }, was);
        const p = await get("plans/p1");
        assert.deepEqual(p.truck, t);
        was = p.save;
      }
      await ana.sync.savePlan("p1", { name: "Friday" }, { save: "name", was });
      assert.equal((await get("plans/p1")).name, "Friday");
    });
    test("the 60-day cleanup deletes plans 60 days after their last change", async () => {
      for (const [id, days] of [["old", 61], ["kept", 59]]) await put("plans/" + id, { ...plan6(), who: "Ana T.", at: new Date(Date.now() - days * DAY), save: "s", was: "" });
      await ana.sync.cleanup();
      assert.deepEqual((await list("plans")).map(p => p.id), ["kept"]);
    });
  });

  describe("60-day cleanup", () => {
    test("cleanup deletes only items shipped more than 60 days ago, at most once a day", async () => {
      const now = Date.now();
      await put("items/old", item({ status: "shipped", shippedAt: now - 61 * DAY }));
      await put("items/recent", item({ status: "shipped", shippedAt: now - 10 * DAY }));
      await put("items/here", item({ t: now - 400 * DAY }));
      assert.equal(await alice.sync.cleanup(), 1);
      assert.deepEqual((await list("items")).map(i => i.id).sort(), ["here", "recent"]);
      await put("items/old2", item({ status: "shipped", shippedAt: now - 90 * DAY }));
      assert.equal(await alice.sync.cleanup(), 0, "already ran today");
    });
  });
});
