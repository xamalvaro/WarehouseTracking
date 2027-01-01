// The demo copy's server part (9C, ADR 0026): Try the demo's sign-in, and putting the sample back every night.
// Loaded by index.js only on a copy marked "demo": true in copies.json (and in the emulator tests). Every function here
// checks that again before it signs anyone in or deletes anything, so GK's or a customer's copy can never be reset.
// The sample itself is src/demo.js (copied to shared/ by scripts/functions-shared.mjs).
import { randomInt } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { demoData, demoTrip, isDemoCopy, CLIENT_EMAIL, CLIENT_NAME, CLIENT_UID, DEMO_COLLECTIONS, DEMO_META, DEMO_SAMPLE, DEMO_STAMPS, DEMO_EMAIL, DEMO_UID, DEMO_NAME } from "./shared/demo.js";
import { ITEM_START } from "./shared/model.js";

// Refuses unless project is a demo copy. copies: copies.json's list.
export function mustBeDemo(copies, project) {
  if (!isDemoCopy(copies, project)) throw new Error(`${project} isn't a demo copy in copies.json: nothing was done.`);
}

// What a press on the demo's sign-in screen gets. as: "client" (the Client button), "driver" (the Driver button), anything
// else the demo admin (Try the demo, Billing). { token } for a sign-in, or { trip } for the driver's page. Their entry on
// the allowed list or the customer list is put back if a visitor changed it, and the sample is written when it isn't
// there yet (a copy just published) or is an older one (DEMO_SAMPLE). auth: firebase-admin's Auth.
export async function demoToken({ auth, db, copies, project, as = "", now = Date.now() }) {
  mustBeDemo(copies, project);
  if ((await db.doc("meta/demo").get()).data()?.sample !== DEMO_SAMPLE) await resetDemo({ auth, db, copies, project, now });
  if (as === "driver") return { trip: await newTrip(db, copies.find(c => c.project === project).name) };
  if (as === "client") {
    const mine = `customers/${CLIENT_EMAIL}`,
      want = demoData(now).docs.find(([p]) => p === mine)[1];
    if ((await db.doc(mine).get()).data()?.view !== want.view) await db.doc(mine).set(want);
    return { token: await signInAs(auth, CLIENT_UID, CLIENT_EMAIL, CLIENT_NAME) };
  }
  const me = await db.doc(`allowed/${DEMO_EMAIL}`).get();
  if (me.data()?.admin !== true) await db.doc(`allowed/${DEMO_EMAIL}`).set({ admin: true });
  return { token: await signInAs(auth, DEMO_UID, DEMO_EMAIL, DEMO_NAME) };
}

// A trip of the visitor's own, with its plan, gone at the next reset. At TRIPS_MAX the oldest one goes first, so a flood of presses
// can't fill the database.
export const TRIPS_MAX = 20;
const ID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
async function newTrip(db, company) {
  const had = (await db.collection("trips").where("plan", ">=", "demo-").where("plan", "<", "demo.").get()).docs;
  had.sort((a, b) => a.data().made.toMillis() - b.data().made.toMillis());
  for (const old of had.slice(0, Math.max(0, had.length - TRIPS_MAX + 1))) {
    await db.recursiveDelete(old.ref); // what was pressed and its staff part too
    await db.doc("plans/" + old.data().plan).delete();
  }
  const id = Array.from({ length: 22 }, () => ID_CHARS[randomInt(62)]).join(""), // as newTripId in src/sync.js
    ref = db.doc("trips/" + id),
    planId = "demo-" + id,
    at = FieldValue.serverTimestamp(),
    { plan, trip, staff } = demoTrip(planId, company),
    b = db.batch();
  b.set(db.doc("plans/" + planId), { ...plan, at });
  b.set(ref, { ...trip, made: at });
  b.set(ref.collection("staff").doc("items"), staff);
  await b.commit();
  return id;
}

// A sign-in token for one of the demo's two accounts, made again as it should be if a visitor changed or deleted it (an
// email, a password, a name).
async function signInAs(auth, uid, email, displayName) {
  const want = { email, emailVerified: true, displayName, disabled: false };
  let user = null;
  try { user = await auth.getUser(uid); } catch (e) { if (e.code !== "auth/user-not-found") throw e; }
  if (!user) {
    // Someone else's account with the demo email (a visitor's Create a password) goes first: the email is the demo's.
    try { await auth.deleteUser((await auth.getUserByEmail(email)).uid); } catch (e) { if (e.code !== "auth/user-not-found") throw e; }
    await auth.createUser({ uid, ...want });
  } else if (user.email !== want.email || !user.emailVerified || user.displayName !== want.displayName || user.disabled || user.providerData.length)
    await auth.updateUser(uid, { ...want, ...(user.providerData.length ? { providersToUnlink: user.providerData.map(p => p.providerId) } : {}) });
  return auth.createCustomToken(uid);
}

// Puts the sample back: every collection the map writes is emptied and the sample written again, with times counted
// from now. Items a visitor added get a deleted note (catch-up sync, ADR 0016), so a phone that opened the demo
// yesterday takes them off its map too. Every sign-in but the demo's own two is deleted (visitors' Create a password).
// meta/seq (label and slip numbers) is only ever raised. Returns what it did, for the log.
export async function resetDemo({ auth, db, copies, project, now = Date.now() }) {
  mustBeDemo(copies, project);
  const { docs, labels } = demoData(now),
    keep = new Set(docs.map(([p]) => p)),
    gone = [];
  let deleted = 0;
  const writer = db.bulkWriter();
  for (const name of DEMO_COLLECTIONS) {
    const snap = await db.collection(name).get();
    for (const d of snap.docs) {
      // The demo admin's own entry stays throughout: without it, a visitor using the demo at 3 AM would be refused for
      // a moment, and the map signs out anyone refused.
      if (d.ref.path === `allowed/${DEMO_EMAIL}`) continue;
      if (name === "items" && !keep.has(d.ref.path)) gone.push(d.id);
      if (name === "views" || name === "trips") for (const sub of await d.ref.listCollections()) for (const x of (await sub.get()).docs) { writer.delete(x.ref); deleted++; }
      writer.delete(d.ref);
      deleted++;
    }
  }
  await writer.close();
  const batch = db.bulkWriter(),
    stamp = FieldValue.serverTimestamp();
  for (const [path, data] of docs) {
    const parts = path.split("/"),
      coll = parts.length > 2 ? parts[parts.length - 2] : parts[0],
      out = { ...data };
    for (const f of DEMO_STAMPS[coll] || []) out[f] = stamp;
    batch.set(db.doc(path), out);
  }
  for (const id of gone) batch.set(db.doc(`deleted/${id}`), { at: stamp });
  // meta documents not in the sample are emptied (a visitor's counts, pick list).
  for (const m of DEMO_META) if (!keep.has(`meta/${m}`)) batch.delete(db.doc(`meta/${m}`));
  await batch.close();
  // Label numbers: past the sample's, and never lower than a phone may already hold.
  const seq = (await db.doc("meta/seq").get()).data() || {};
  if (!(Number.isInteger(seq.item) && seq.item >= ITEM_START + labels)) await db.doc("meta/seq").set({ item: ITEM_START + labels }, { merge: true });
  // Sign-ins: only the demo's own two stay.
  let signIns = 0;
  for (let page; ; ) {
    const r = await auth.listUsers(1000, page);
    const others = r.users.filter(u => u.uid !== DEMO_UID && u.uid !== CLIENT_UID).map(u => u.uid);
    if (others.length) signIns += (await auth.deleteUsers(others)).successCount;
    if (!(page = r.pageToken)) break;
  }
  await db.doc("meta/demo").set({ resetAt: now, sample: DEMO_SAMPLE });
  return `${docs.length} written, ${deleted} deleted (${gone.length} visitors' items), ${signIns} sign-ins removed`;
}
