// The server part of a copy (ADR 0021): emails to the admins ticked in Settings › Email alerts, and the nightly
// backup. Published by GitHub to a copy only once its RESEND_API_KEY_<ID> secret is set (README, Emails and nightly
// backup); a copy without it has none of this and works as before.
// - requestEmail: a customer sends a request (requests/{id}, ADR 0020): one email to the ticked admins.
// - morningSummary: every morning at 7, what Needs attention, Needs a spot and open requests (none when there's nothing).
// - nightlyBackup: every night at 2, the whole database exported to the bucket <project>-backups, kept 30 days.
// Each writes when it last ran (or why it failed) to meta/alerts, which Settings › Email alerts shows.
// The words of each email are in alerts.js.
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import firestoreApi from "@google-cloud/firestore"; // CommonJS: its v1 admin client comes from the default export
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret, defineString } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { summaryEmail, requestEmail, recipients, sendEmail, companyName, bucketLocation, backupFolder, BACKUP_DAYS } from "./alerts.js";

initializeApp();
const db = getFirestore();

// The copy's Resend key (Google Secret Manager; set from GitHub by the publish job).
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
// The address emails come from, on a domain verified in Resend. Until one is, Resend's own test address only reaches
// the Resend account's owner. Set once for every copy in functions/.env.
const ALERTS_FROM = defineString("ALERTS_FROM", { default: "onboarding@resend.dev" });
// The warehouse's time zone, for 7 in the morning and 2 at night. functions/.env.<project id> sets another for one copy.
const ALERTS_TIME_ZONE = defineString("ALERTS_TIME_ZONE", { default: "America/Los_Angeles" });
// Tests only (functions/.env.local, emulator): a stand-in for Resend.
const RESEND_API = process.env.RESEND_API_URL || "https://api.resend.com";

const project = () => process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId;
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

// A customer's request: read who asked for which items, and tell the ticked admins.
export const requestAlert = onDocumentCreated({ document: "requests/{id}", secrets: [RESEND_API_KEY] }, async event => {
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
  await send(requestEmail({ request, items, company, site: site() }), to, company, request.by);
});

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
export const morningSummary = onSchedule(
  { schedule: "every day 07:00", timeZone: ALERTS_TIME_ZONE, secrets: [RESEND_API_KEY] },
  async () => logger.info(`Morning summary: ${await morning()}.`),
);

// The nightly backup: Firestore's own export of every collection to gs://<project>-backups/<date>/. The bucket is made
// the first time, next to the database, with a rule that deletes anything older than 30 days.
export const nightlyBackup = onSchedule({ schedule: "every day 02:00", timeZone: ALERTS_TIME_ZONE, timeoutSeconds: 540 }, async () => {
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
