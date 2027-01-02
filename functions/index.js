// The server part of a copy (ADR 0021): emails to the admins ticked in Settings › Email alerts, and the nightly
// backup. Published by GitHub to a copy only once its RESEND_API_KEY_<ID> secret is set (README, Emails and nightly
// backup); a copy without it has none of this and works as before.
// - requestEmail: a customer sends a request (requests/{id}, ADR 0020): one email to the ticked admins.
// - driverAlert: a driver marks a stop done or reports a delay (trips/{id}/marks/{k}, ADR 0032): one email to the ticked
//   admins, a drop-off's 90 seconds later if it still stands, and then one to each contact of the customers whose items
//   were dropped off (DR:3). Staff mark it not done after that: those contacts get a correction.
// - morningSummary: every morning at 7, what Needs attention, Needs a spot and open requests (none when there's nothing).
// - nightlyBackup: every night at 2, the whole database exported to the bucket <project>-backups, kept 30 days.
// - reportError: an error a phone didn't catch (src/errors.js), written to the copy's Cloud Logging as an error. Every
//   copy with a server part has it, a demo copy too. Errors there, and any function that fails, are emailed to Alvaro
//   by one Cloud Monitoring alert per copy (docs/error-alerts.md).
// Each writes when it last ran (or why it failed) to meta/alerts, which Settings › Email alerts shows.
// The words of each email are in alerts.js.
// - askQuestion: a question typed in Ask (ask.js, ADR 0035), only on a copy with "ask": true in copies.json.
// A demo copy (9C, ADR 0026: "demo": true in copies.json) gets none of these, and two of its own instead (demo.js):
// - demoSignIn: Try the demo on the sign-in screen asks it for a sign-in as the shared demo admin; its Client and Driver
//   buttons, for one as a customer contact and for a driver's trip.
// - demoReset: every night at 3, the sample warehouse is put back.
// Which set a copy gets is decided when firebase deploy reads this file for that project (GCLOUD_PROJECT), so the demo's
// functions are never published to GK's or a customer's copy.
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import firestoreApi from "@google-cloud/firestore"; // CommonJS: its v1 admin client comes from the default export
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";
import { readFileSync } from "node:fs";
import { defineSecret, defineString } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { REQUEST_EMAILS, summaryEmail, requestEmail, recipients, sendEmail, companyName, bucketLocation, backupFolder, BACKUP_DAYS } from "./alerts.js";
import { driverPressed } from "./driver-alerts.js";
import { demoToken, resetDemo } from "./demo.js";
import { askAI, claimQuestion, cleanQuestion } from "./ask.js";
import { isDemoCopy, DEMO_RESET } from "./shared/demo.js";
import { cleanReport } from "./shared/errors.js";

initializeApp();
const db = getFirestore();

const project = () => process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId;
// copies.json (copied to shared/ by scripts/functions-shared.mjs). The emulator tests (functions/.env.local, never
// published) add their own project as a demo copy, and keep the emails too, so both can be tried in one run.
const EMU_DEMO = process.env.FUNCTIONS_EMULATOR === "true" && process.env.WM_DEMO_TEST === "1";
const COPIES = [
  ...JSON.parse(readFileSync(new URL("./shared/copies.json", import.meta.url), "utf8")).copies,
  ...(EMU_DEMO ? [{ id: "emu", project: project(), name: "Test", builtInPlan: false, demo: true, ask: true }] : []),
];
const DEMO = isDemoCopy(COPIES, project()),
  EMAILS = !DEMO || EMU_DEMO;
// The copy's Resend key (Google Secret Manager; set from GitHub by the publish job). Declared only where emails are
// published: firebase deploy refuses to publish while a declared secret isn't set, and a demo copy has none.
const RESEND_API_KEY = EMAILS ? defineSecret("RESEND_API_KEY") : null;
// Ask (ADR 0035): only on a copy with "ask": true in copies.json, whose Claude key the publish job sets the same way.
const ASK = COPIES.some(c => c.project === project() && c.ask === true),
  ASK_API_KEY = ASK ? defineSecret("ASK_API_KEY") : null;
// The address emails come from, on a domain verified in Resend. Until one is, Resend's own test address only reaches
// the Resend account's owner. Set once for every copy in functions/.env.
const ALERTS_FROM = defineString("ALERTS_FROM", { default: "onboarding@resend.dev" });
// The warehouse's time zone, for 7 in the morning and 2 at night. functions/.env.<project id> sets another for one copy.
const ALERTS_TIME_ZONE = defineString("ALERTS_TIME_ZONE", { default: "America/Los_Angeles" });
// Tests only (functions/.env.local, emulator): a stand-in for Resend.
const RESEND_API = process.env.RESEND_API_URL || "https://api.resend.com";

const site = () => `https://${project()}.web.app`;
const alertsDoc = () => db.doc("meta/alerts");
const data = async path => ((await db.doc(path).get()).data() || {});

// Who gets the email: ticked in Settings › Email alerts and an admin now.
async function whoGets() {
  const to = (await data("meta/alerts")).to;
  if (!Array.isArray(to) || !to.length) return [];
  const people = Object.fromEntries((await db.collection("allowed").get()).docs.map(d => [d.id, d.data()]));
  return recipients(to, people);
}

// Sends one email and notes it in meta/alerts (emailAt, or emailError with why).
async function send(mail, to, company, replyTo) {
  try {
    await sendEmail({ key: RESEND_API_KEY.value(), from: ALERTS_FROM.value(), name: companyName(company), to, replyTo, api: RESEND_API, ...mail });
    await alertsDoc().set({ emailAt: Date.now(), emailError: FieldValue.delete() }, { merge: true });
  } catch (e) {
    await alertsDoc().set({ emailError: String(e.message).slice(0, 300) }, { merge: true });
    throw e;
  }
}

// Counts this email against the customer's REQUEST_EMAILS a day, before it is sent: which one it is (1, 2 …), or 0 when
// there is none left. requestMail/{view key}: { sent: [ms] }. firestore.rules names no such collection, so only this
// server part reads or writes it.
const claimRequestEmail = view =>
  db.runTransaction(async tx => {
    const ref = db.doc(`requestMail/${view}`),
      now = Date.now(),
      sent = ((await tx.get(ref)).data()?.sent || []).filter(t => t > now - 864e5);
    if (sent.length >= REQUEST_EMAILS) return 0;
    tx.set(ref, { sent: [...sent, now] });
    return sent.length + 1;
  });

// A customer's request: read who asked for which items, and tell the ticked admins.
export const requestAlert = !EMAILS ? undefined : onDocumentCreated({ document: "requests/{id}", secrets: [RESEND_API_KEY] }, async event => {
  const request = event.data && event.data.data();
  if (!request || !Array.isArray(request.codes) || !request.codes.length) return;
  const to = await whoGets();
  if (!to.length) return logger.info("Request: nobody is ticked in Settings › Email alerts.");
  const items = [];
  for (let i = 0; i < request.codes.length; i += 30) {
    const s = await db.collection("items").where("code", "in", request.codes.slice(i, i + 30)).get();
    s.forEach(d => items.push(d.data()));
  }
  const company = await data("meta/company");
  // Counted by customer, not contact. The request is saved either way, and still in the morning summary.
  const nth = await claimRequestEmail(request.view || "none");
  if (!nth) return logger.info("Request: this customer's emails for 24 hours are used.");
  await send(requestEmail({ request, items, company, site: site(), last: nth === REQUEST_EMAILS }), to, company, request.by);
});

// What a driver pressed (driver-alerts.js). A drop-off is waited for inside the function: waiting costs next to nothing,
// and one instance waits for 80 at once.
export const driverAlert = !EMAILS ? undefined : onDocumentWritten(
  { document: "trips/{id}/marks/{k}", secrets: [RESEND_API_KEY], timeoutSeconds: 300, memory: "256MiB", maxInstances: 2 },
  async event => {
    const { id, k } = event.params;
    try {
      const did = await driverPressed({
        db, id, k, before: event.data?.before.data(), after: event.data?.after.data(), whoGets, site: site(),
        // The copy's own name until an admin saves one, never one a trip was sent with.
        company: async () => { const co = await data("meta/company"); return { ...co, name: co.name || COPIES.find(c => c.project === project())?.name }; }, send, timeZone: ALERTS_TIME_ZONE.value(),
      });
      logger.info(`Driver: ${did}.`);
    } catch (e) {
      // Another email of the same press may have gone since the one that failed, and send() cleared this.
      await alertsDoc().set({ emailError: String(e.message).slice(0, 300) }, { merge: true });
      throw e;
    }
  },
);

// The morning summary.
export async function morning(now = Date.now()) {
  const to = await whoGets();
  if (!to.length) return "nobody ticked";
  const [items, requests, company] = await Promise.all([
    db.collection("items").get().then(s => s.docs.map(d => d.data())),
    db.collection("requests").where("status", "==", "open").get().then(s => s.docs.map(d => d.data())),
    data("meta/company"),
  ]);
  const mail = summaryEmail({ items, requests, company, site: site(), now });
  if (!mail) return "nothing to say";
  await send(mail, to, company);
  return "sent";
}
export const morningSummary = !EMAILS ? undefined : onSchedule(
  { schedule: "every day 07:00", timeZone: ALERTS_TIME_ZONE, secrets: [RESEND_API_KEY] },
  async () => logger.info(`Morning summary: ${await morning()}.`),
);

// The nightly backup: Firestore's own export of every collection to gs://<project>-backups/<date>/. The bucket is made
// the first time, next to the database, with a rule that deletes anything older than 30 days.
export const nightlyBackup = !EMAILS ? undefined : onSchedule({ schedule: "every day 02:00", timeZone: ALERTS_TIME_ZONE, timeoutSeconds: 540 }, async () => {
  try {
    const admin = new firestoreApi.v1.FirestoreAdminClient(),
      name = admin.databasePath(project(), "(default)"),
      bucket = getStorage().bucket(`${project()}-backups`);
    if (!(await bucket.exists())[0]) {
      const [base] = await admin.getDatabase({ name });
      await bucket.create({ location: bucketLocation(base.locationId), storageClass: "STANDARD" });
      await bucket.addLifecycleRule({ action: { type: "Delete" }, condition: { age: BACKUP_DAYS } });
    }
    const path = `gs://${bucket.name}/${backupFolder(Date.now())}`;
    const [op] = await admin.exportDocuments({ name, outputUriPrefix: path, collectionIds: [] });
    await op.promise();
    await alertsDoc().set({ backupAt: Date.now(), backupError: FieldValue.delete() }, { merge: true });
    logger.info(`Backup saved to ${path}.`);
  } catch (e) {
    await alertsDoc().set({ backupError: String(e.message).slice(0, 300) }, { merge: true });
    throw e;
  }
});

// Someone on the allowed list, or a customer contact with a confirmed email; anyone else is refused.
async function mustBeListed(req, confirmed = false) {
  const email = req.auth && req.auth.token.email;
  if (!email) throw new HttpsError("unauthenticated", "Sign in first.");
  const [a, c] = await Promise.all([db.doc(`allowed/${email}`).get(), db.doc(`customers/${email.toLowerCase()}`).get()]);
  if ((!a.exists && !c.exists) || (confirmed && !req.auth.token.email_verified)) throw new HttpsError("permission-denied", "Not on this map's list.");
}

// ---- Ask (ask.js, ADR 0035) ----
// Made by anyone on the allowed list or a customer contact. Only the question is sent to the AI, and it is never
// logged: a failure says what kind it was, and nothing else.
export const askQuestion = !ASK ? undefined : onCall({ invoker: "public", cors: true, maxInstances: 3, timeoutSeconds: 60, secrets: [ASK_API_KEY] }, async req => {
  await mustBeListed(req, true);
  const question = cleanQuestion(req.data);
  if (!question) throw new HttpsError("invalid-argument", "Nothing to ask.");
  if (!(await claimQuestion(db, req.auth.uid, { perPerson: !DEMO }))) throw new HttpsError("resource-exhausted", "No questions left today.");
  try {
    return await askAI({ key: ASK_API_KEY.value().trim(), baseURL: process.env.ASK_API_URL, ...question });
  } catch (e) {
    logger.error(`Ask: the AI didn't answer (${e.status || e.name || "error"}).`);
    throw new HttpsError("unavailable", "Ask couldn't answer.");
  }
});

// ---- errors on phones (src/errors.js, docs/error-alerts.md) ----
// Made by anyone on the allowed list or a customer contact (the customer page), signed in. A stranger's is refused, so
// nobody outside can fill the log or set off the alert. At most 2 at once; a phone sends at most 5 a visit.
export const reportError = onCall({ invoker: "public", cors: true, maxInstances: 2 }, async req => {
  await mustBeListed(req);
  const r = cleanReport(req.data);
  if (!r) throw new HttpsError("invalid-argument", "Nothing to report.");
  // Written as it is (logger.error would put the server's own stack in place of the phone's message).
  logger.write({ severity: "ERROR", ...r, message: `Phone error: ${r.message}`, phoneError: true, uid: req.auth.uid });
  return { ok: true };
});

// ---- the demo copy (9C, ADR 0026) ----
// Try the demo: a sign-in as the shared demo admin, for anyone (no sign-in needed to ask). At most 3 at once, so a
// flood of presses costs nothing much; each answer is a few reads. data.as: "client" or "driver" (demoToken).
export const demoSignIn = !DEMO ? undefined : onCall({ invoker: "public", cors: true, maxInstances: 3 }, async req => {
  try {
    return await demoToken({ auth: getAuth(), db, copies: COPIES, project: project(), as: req.data?.as });
  } catch (e) {
    logger.error(`Try the demo: ${e.message}`);
    throw new HttpsError("unavailable", "The demo couldn't start. Try again in a minute.");
  }
});
// Every night at 3: the sample put back, whatever visitors changed.
export const demoReset = !DEMO ? undefined : onSchedule({ schedule: DEMO_RESET, timeZone: ALERTS_TIME_ZONE, timeoutSeconds: 300 }, async () =>
  logger.info(`Demo reset: ${await resetDemo({ auth: getAuth(), db, copies: COPIES, project: project() })}.`),
);
