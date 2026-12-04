// Runs the real src/data.js and the real firestore.rules against the Firebase emulators.
// Nothing here can touch your live project: the project id starts with "demo-".
// Run with:  npm run test:rules
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithCredential, GoogleAuthProvider } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, collection, doc, getDocs, setDoc, updateDoc, deleteDoc, terminate } from "firebase/firestore";
import * as data from "../src/data.js";

const PROJECT = "demo-warehouse";
const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const [fsHost, fsPort] = FS.split(":");
const DENIED = /permission|PERMISSION_DENIED/i;
const DAY = 86400000, ago = d => new Date(Date.now() - d * DAY).toISOString();

// A signed-in (or signed-out) browser session, like one person using the app.
async function client(name, email) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake-key", authDomain: "localhost" }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://" + AU, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, fsHost, Number(fsPort));
  if (email) await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: name, email, email_verified: true })));
  return { app, db };
}
const as = (c, fn) => { data._useDb(c.db); return fn(); };

// Emulator-only helpers that bypass the rules, used to set up and reset test data.
const base = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const clearAll = () => fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
const allow = email => fetch(`${base}/allowed?documentId=${encodeURIComponent(email)}`, { method: "POST", headers: { Authorization: "Bearer owner", "content-type": "application/json" }, body: "{\"fields\":{}}" });
const newBox = (o = {}) => ({ label: "Job 1", po: "PO-1", location: "Reno", status: "stored", movedBy: "Sam", spot: "S1", side: "c", level: "middle", pos: .5, x: 0, y: 0, addedAt: ago(1), ...o });
const allDocs = async (c, name) => (await getDocs(collection(c.db, name))).docs.map(d => ({ id: d.id, ...d.data() }));
const stored = () => new Promise((ok, no) => { const un = data.watchStored(l => { un(); ok(l); }, no); });

describe("warehouse map against the emulators", () => {
  let alice, bob, nobody;
  // Each test starts with an empty database and brand-new sessions. Fresh sessions matter: the app
  // remembers boxes it has seen, so reusing one across tests would show boxes from earlier tests.
  beforeEach(async () => {
    await clearAll(); await allow("alice@example.com");
    alice = await client("alice", "alice@example.com"); // on the allowed list
    bob = await client("bob", "bob@example.com");       // signed in but NOT on the list
    nobody = await client("nobody", null);              // not signed in
  });
  afterEach(async () => { for (const c of [alice, bob, nobody]) { await terminate(c.db); await deleteApp(c.app); } });

  describe("who can get in", () => {
    for (const [who, get] of [["a signed-in stranger", () => bob], ["a signed-out visitor", () => nobody]]) {
      test(`${who} cannot read or write anything`, async () => {
        const c = get();
        await assert.rejects(as(c, () => data.getShipped()), DENIED);
        await assert.rejects(as(c, () => data.addBox(newBox())), DENIED);
        await assert.rejects(as(c, () => data.runCleanup(60)), DENIED);
        await assert.rejects(getDocs(collection(c.db, "boxes")), DENIED);
        await assert.rejects(getDocs(collection(c.db, "meta")), DENIED);
        await assert.rejects(as(c, () => data.saveLayout([], 0, "Eve")), DENIED);
        await assert.rejects(as(c, () => new Promise((ok, no) => data.watchLayout(ok, no))), DENIED);
      });
    }
    test("a stranger cannot add themselves to the allowed list", async () => {
      await assert.rejects(setDoc(doc(bob.db, "allowed", "bob@example.com"), {}), DENIED);
      await assert.rejects(getDocs(collection(bob.db, "boxes")), DENIED);
    });
    test("even an allowed person cannot edit the allowed list from the app", async () => {
      await assert.rejects(setDoc(doc(alice.db, "allowed", "friend@example.com"), {}), DENIED);
      await assert.rejects(getDocs(collection(alice.db, "allowed")), DENIED);
    });
    test("unknown collections are closed, including the old photos collection", async () => {
      await assert.rejects(setDoc(doc(alice.db, "other", "x"), { a: 1 }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "photos", "x"), { boxId: "b", data: "x" }), DENIED);
      await assert.rejects(getDocs(collection(alice.db, "photos")), DENIED);
    });
    test("a stranger cannot delete or change an existing box", async () => {
      const id = await as(alice, () => data.addBox(newBox()));
      await assert.rejects(deleteDoc(doc(bob.db, "boxes", id)), DENIED);
      await assert.rejects(updateDoc(doc(bob.db, "boxes", id), { label: "hacked" }), DENIED);
      assert.equal((await allDocs(alice, "boxes"))[0].label, "Job 1");
    });
  });

  describe("what an allowed person can do", () => {
    test("add, list, mark shipped, find it as shipped, restore", async () => {
      const id = await as(alice, () => data.addBox(newBox()));
      assert.equal((await as(alice, stored)).length, 1);
      const now = new Date().toISOString();
      await as(alice, () => data.updateBox(id, { status: "shipped", shippedAt: now, movedBy: "Pat", movedAt: now, updatedAt: now }));
      assert.equal((await as(alice, stored)).length, 0);
      const sh = await as(alice, () => data.getShipped());
      assert.deepEqual(sh.map(b => b.id), [id]);
      await as(alice, () => data.updateBox(id, { status: "stored", shippedAt: "", movedBy: "Pat", updatedAt: now }));
      assert.equal((await as(alice, stored)).length, 1);
      assert.equal((await as(alice, () => data.getShipped())).length, 0);
    });
    test("bad boxes are rejected: no name of who added it, empty label, label over 80 characters", async () => {
      await assert.rejects(as(alice, () => data.addBox(newBox({ movedBy: "" }))), DENIED);
      const { movedBy, ...noMover } = newBox();
      await assert.rejects(as(alice, () => data.addBox(noMover)), DENIED);
      await assert.rejects(as(alice, () => data.addBox(newBox({ label: "" }))), DENIED);
      await assert.rejects(as(alice, () => data.addBox(newBox({ label: "x".repeat(81) }))), DENIED);
      const id = await as(alice, () => data.addBox(newBox()));
      await assert.rejects(as(alice, () => data.updateBox(id, { label: "" })), DENIED);
    });
    test("deleting a box removes it", async () => {
      const a = await as(alice, () => data.addBox(newBox({ label: "A" })));
      await as(alice, () => data.addBox(newBox({ label: "B" })));
      await as(alice, () => data.deleteBox(a));
      assert.deepEqual((await allDocs(alice, "boxes")).map(x => x.label), ["B"]);
    });
  });

  describe("the floor plan", () => {
    const watchOnce = () => new Promise((ok, no) => { const un = data.watchLayout(d => { un(); ok(d); }, no); });
    const items = [{ id: "WALL", kind: "building", name: "Walls", x: 0, y: 0, w: 100, h: 100 }, { id: "R1", kind: "rack", name: "Rack 1", x: 5, y: 5, w: 20, h: 60, sides: { e: "Aisle A" } }];
    test("before anyone saves, there is no stored layout (the app shows the built-in one)", async () => {
      assert.equal(await as(alice, watchOnce), null);
    });
    test("an allowed person saves a layout; the next save keeps the previous one for restoring", async () => {
      assert.equal(await as(alice, () => data.saveLayout(items, 0, "Alice")), 1);
      const moved = [items[0], { ...items[1], x: 50 }];
      assert.equal(await as(alice, () => data.saveLayout(moved, 1, "Pat")), 2);
      const d = await as(alice, watchOnce);
      assert.equal(d.rev, 2); assert.equal(d.updatedBy, "Pat"); assert.equal(d.items[1].x, 50);
      assert.equal(d.prev.items[1].x, 5); assert.equal(d.prev.updatedBy, "Alice");
    });
    test("a save based on an old version is refused unless forced", async () => {
      await as(alice, () => data.saveLayout(items, 0, "Alice"));
      await assert.rejects(as(alice, () => data.saveLayout(items, 0, "Pat")), e => e.code === "layout/conflict");
      assert.equal(await as(alice, () => data.saveLayout(items, 0, "Pat", true)), 2);
    });
    test("broken layouts are rejected and nobody can delete it", async () => {
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { rev: 1, items: "x", updatedBy: "A" }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { rev: 1, items: [], updatedBy: "" }), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "layout"), { rev: 1, items: Array(401).fill({ id: "x" }), updatedBy: "A" }), DENIED);
      await as(alice, () => data.saveLayout(items, 0, "Alice"));
      await assert.rejects(deleteDoc(doc(alice.db, "meta", "layout")), DENIED);
      await assert.rejects(setDoc(doc(alice.db, "meta", "other"), { a: 1 }), DENIED);
    });
  });

  describe("the 60-day cleanup", () => {
    async function seed() {
      const old = await as(alice, () => data.addBox(newBox({ label: "OLD", status: "shipped", shippedAt: ago(70) })));
      const recent = await as(alice, () => data.addBox(newBox({ label: "RECENT", status: "shipped", shippedAt: ago(10) })));
      const edge = await as(alice, () => data.addBox(newBox({ label: "DAY59", status: "shipped", shippedAt: ago(59) })));
      const inStock = await as(alice, () => data.addBox(newBox({ label: "STORED", status: "stored", shippedAt: ago(200) })));
      return { old, recent, edge, inStock };
    }
    test("removes only shipped boxes older than 60 days", async () => {
      const ids = await seed();
      assert.equal(await as(alice, () => data.runCleanup(60)), 1);
      const left = (await allDocs(alice, "boxes")).map(b => b.label).sort();
      assert.deepEqual(left, ["DAY59", "RECENT", "STORED"]);
      assert.ok(!left.includes("OLD") && ids.old);
    });
    test("runs at most once a day", async () => {
      await seed();
      assert.equal(await as(alice, () => data.runCleanup(60)), 1);
      await as(alice, () => data.addBox(newBox({ label: "OLD2", status: "shipped", shippedAt: ago(90) })));
      assert.equal(await as(alice, () => data.runCleanup(60)), 0);
      assert.ok((await allDocs(alice, "boxes")).some(b => b.label === "OLD2"));
    });
    test("with nothing expired it removes nothing", async () => {
      await as(alice, () => data.addBox(newBox({ status: "shipped", shippedAt: ago(5) })));
      assert.equal(await as(alice, () => data.runCleanup(60)), 0);
      assert.equal((await allDocs(alice, "boxes")).length, 1);
    });
  });
});
