// What a driver pressed, emailed to the company (DR:2, docs/specs/driver-dropoff.md) and to the customers whose items
// were dropped off (DR:3): which press is worth an email, and each one only once. The words are in alerts.js, what a trip
// and a mark mean in the app's own src/trips.js. index.js calls it for every write of trips/{id}/marks/{k}. Nothing here
// logs or throws a trip's id (the id is the link) or anyone's email address.
import { createHash } from "node:crypto";
import {
  TRIP_EMAILS,
  DELAY_EMAILS,
  companyName,
  correctionEmail,
  customerDropOffEmail,
  delayEmail,
  delayRoom,
  dropOffEmail,
} from "./alerts.js";
import { viewKey } from "./shared/storage.js";
import { CUSTOMER_EMAILS, doneTime } from "./shared/trips.js";

// Undo is there for 1 minute, and the rules take it for 75 seconds: only a drop-off that still stands then is emailed.
// Tests make it shorter (functions/.env.local, emulator).
const WAIT = Number(process.env.DROP_OFF_WAIT_MS) || 90000;
// Presses waited for on one trip. Each holds a place for 90 seconds, and driverAlert (index.js) has 160 for every trip of
// the copy: pressing and undoing over and over on one link can't take them all.
const TRIP_WAITS = 100;
// An email on its way when staff mark the stop not done has arrived, or failed, by then (sendEmail tries for some 8
// seconds): the correction waits, so it never comes first.
const ON_ITS_WAY = WAIT / 9;
// How many of a customer's newest shipments are looked in for what was dropped off.
const SHIPMENTS_BACK = 50;
const same = (a, b) => (!a && !b) || (!!a && !!b && a.min === b.min && a.why === b.why && a.note === b.note);
const isDone = m => (m?.done ?? null) !== null;
const hash = s => createHash("sha256").update(s).digest("hex").slice(0, 20);

// before, after: the mark's fields around this write (undefined: none). whoGets: the company's emails to send to.
// company(): meta/company. send(mail, to, company, replyTo). Returns what it did, for the log.
//
// trips/{id}/staff/told: { total: emails to the company about this trip, waits: drop-offs waited for, stops: { "0": {
//   done: the `at` of the drop-off emailed to the company, late: the last delay emailed, lates: how many,
//   customers: { [view key]: { name, items: how many, sent: how many times they were emailed, corrections counted,
//     done: the `at` of the drop-off they were last told about, at: when (ms), to: the contacts it went to,
//     bad: those of them Resend refused it for, fixed: the contacts sent the correction, once there is one } },
//   ships: the customers' shipment copies that say it was dropped off } } }.
// Staff read it and only admins read who the contacts are, so a contact is a hash here, never an email address.
// Each is written before the email is sent: Google can hand over one write twice, and two emails are worse than one that
// failed, which Settings › Email alerts and the error alert show.
export async function driverPressed({ db, id, k, before, after, whoGets, company, send, site, timeZone }) {
  const done = isDone(after) && !isDone(before),
    // The same delay sent again while the stop was left to do counts too: the first may never have been emailed.
    late = !!after?.late && !isDone(after) && !isDone(before);
  const trip = db.doc(`trips/${id}`),
    toldRef = trip.collection("staff").doc("told"),
    markRef = trip.collection("marks").doc(k),
    about = { db, id, k, trip, toldRef, markRef, company, send, site, timeZone };
  if (after && isDone(before) && !isDone(after)) return takeBack({ ...about, was: before.at, whoGets });
  if (!done && !late) return "nothing to email";
  const none = { total: 0, waits: 0, stops: {} };
  if (late) {
    const { lates = 0, late: last } = (await toldRef.get()).data()?.stops[k] || {};
    if (lates >= DELAY_EMAILS || same(last, after.late)) return "emailed already, or no more emails for this";
  } else {
    const wait = await db.runTransaction(async tx => {
      const [t, d] = (await tx.getAll(trip, toldRef)).map(s => s.data()),
        told = d || none;
      if (!t || told.waits >= TRIP_WAITS) return false;
      tx.set(toldRef, { ...told, waits: told.waits + 1 });
      return true;
    });
    if (!wait) return "no more emails for this trip";
    await new Promise(r => setTimeout(r, Math.min(WAIT, after.at.toMillis() + WAIT - Date.now())));
  }
  const to = await whoGets(),
    // The customers first, whatever the company gets: its email says who was told.
    // Whatever goes wrong there, the company still gets its email.
    told = done
      ? await tellCustomers({ ...about, mark: after, replyTo: to }).catch(e => ({
          customers: [],
          sent: 0,
          broken: true,
          error: clean(e, id),
        }))
      : null,
    did = await tellCompany({ ...about, to, done, after, told, none });
  if (told?.error) throw told.error;
  return told ? `${did}, ${told.sent} to customers` : did;
}

async function tellCompany({ db, k, trip, toldRef, markRef, company, send, timeZone, to, done, after, told, none }) {
  const late = !done;
  if (!to.length) return "nobody is ticked in Settings › Email alerts";
  const claim = await db.runTransaction(async tx => {
    const [t, m, d] = (await tx.getAll(trip, markRef, toldRef)).map(s => s.data()),
      told = d || none,
      stop = told.stops[k] || {};
    if (!t?.stops[k] || !m) return { no: "the trip is gone" };
    if (done && !stands(m, after.at)) return { no: "undone in time" };
    if (done && stop.done?.isEqual(m.at)) return { no: "emailed already" };
    if (late && (isDone(m) || !same(m.late, after.late))) return { no: "changed since" };
    if (late && same(stop.late, m.late)) return { no: "emailed already" };
    const room = late ? delayRoom(t) : TRIP_EMAILS;
    if (told.total >= room || (late && (stop.lates || 0) >= DELAY_EMAILS)) return { no: "no more emails for this" };
    const next = done ? { ...stop, done: m.at } : { ...stop, late: m.late, lates: (stop.lates || 0) + 1 };
    tx.set(toldRef, { ...told, total: told.total + 1, stops: { ...told.stops, [k]: next } });
    return { trip: t, last: told.total + 1 >= room || (late && next.lates === DELAY_EMAILS) };
  });
  if (claim.no) return claim.no;
  const ms = m => ({ done: m.done ?? null, late: m.late ?? null, at: m.at.toMillis() }),
    marks = Object.fromEntries((await trip.collection("marks").get()).docs.map(x => [x.id, ms(x.data())]));
  marks[k] = ms(after); // the press this is about, whatever came after it
  const about = { ...claim, trip: { ...claim.trip, made: claim.trip.made.toMillis(), marks }, k: Number(k), timeZone };
  await send(done ? dropOffEmail({ ...about, told }) : delayEmail(about), to, await company());
  return done ? "a drop-off emailed" : "a delay emailed";
}

// ---------- The customers (DR:3) ----------
// The drop-off marked at `at` is still there.
const stands = (m, at) => isDone(m) && m.at.isEqual(at);

// What was on the stop, by customer: { groups: [{ view, name, items: [{ code, job, shippedAt }] }], noCustomer, deleted,
// notShipped }. All of it comes from the map as it is now, only which items they are from the trip: one put under the
// right customer or job since isn't told to the wrong one, or with the other's job. One deleted since is told to nobody.
async function stopItems({ db, trip, k }) {
  const sent = ((await trip.collection("staff").doc("items").get()).data()?.stops[k]?.items || []).filter(
      it => it?.id && typeof it.id === "string" && !it.id.includes("/"),
    ),
    now = sent.length ? await db.getAll(...sent.map(it => db.collection("items").doc(it.id))) : [],
    groups = new Map();
  let noCustomer = 0,
    deleted = 0,
    notShipped = 0;
  for (const s of now) {
    const d = s.data();
    if (!d) {
      deleted++;
      continue;
    }
    const name = d.customer || "",
      view = viewKey(name);
    if (!d.shippedAt) notShipped++;
    if (!view) {
      noCustomer++;
      continue;
    }
    if (!groups.has(view)) groups.set(view, { view, name, items: [] });
    groups.get(view).items.push({ code: d.code, job: d.job, shippedAt: d.shippedAt || null });
  }
  return { groups: [...groups.values()], noCustomer, deleted, notShipped };
}
// The contacts of one customer in Settings › Customer access: [{ email, key, ticked }]. One without the tick saved is ticked.
const contactsOf = async ({ db, id, view }) =>
  (await db.collection("customers").where("view", "==", view).get()).docs.map(d => ({
    email: d.id,
    key: hash(`${id}/${d.id}`),
    ticked: d.data().emailDrops !== false,
  }));

// Changes one customer's part of staff/told in a transaction: change(theirs, mark) gives what to save, or null.
const claim = ({ db, k, toldRef, markRef, view }, change) =>
  db.runTransaction(async tx => {
    const [m, d] = (await tx.getAll(markRef, toldRef)).map(s => s.data()),
      next = d && change(d.stops[k]?.customers?.[view], m);
    if (next) tx.update(toldRef, { [`stops.${k}.customers.${view}`]: next });
    return next || null;
  });

// Emails each customer's contacts about their own items, and puts the drop-off on their Shipped tab. Returns what the
// company's email says of it: { customers: [{ name, sent, failed: [{ email, unsure }], full }], noCustomer, deleted,
// notShipped }, with how many were sent now and the error to end with. One customer's trouble stops no other's emails.
async function tellCustomers(about) {
  const { id, trip, mark, company } = about,
    [t, { groups, ...counts }, co] = await Promise.all([trip.get().then(s => s.data()), stopItems(about), company()]),
    out = { ...counts, customers: [], sent: 0, error: null };
  if (!t) return out;
  const at = doneTime({ done: mark.done, at: mark.at.toMillis() }, t.made.toMillis());
  await showDropped({ ...about, at, groups }).catch(e => (out.error = clean(e, id)));
  for (const group of groups)
    try {
      await tellCustomer({ ...about, at, co }, group, out);
    } catch (e) {
      out.error = clean(e, id);
      out.broken = true;
    }
  return out;
}
async function tellCustomer(about, { view, name, items }, out) {
  const { id, k, mark, at, co, send, site, timeZone, replyTo } = about,
    mail = customerDropOffEmail({
      company: companyName(co),
      customer: name,
      items,
      at,
      sentAt: mark.at.toMillis(),
      site,
      timeZone,
      replies: replyTo.length > 0,
      contact: co.contact,
    }),
    failed = [];
  let full = false;
  for (const c of (await contactsOf({ ...about, view })).filter(c => c.ticked)) {
    const mine = await claim({ ...about, view }, (was, m) => {
      if (!stands(m, mark.at)) return null;
      const again = was?.done.isEqual(mark.at);
      if (again) return was.to.includes(c.key) ? null : { ...was, to: [...was.to, c.key] };
      full = (was?.sent || 0) >= CUSTOMER_EMAILS;
      return full
        ? null
        : { name, items: items.length, sent: (was?.sent || 0) + 1, done: mark.at, at: Date.now(), to: [c.key], bad: [] };
    });
    if (!mine) continue;
    try {
      await send(mail, [c.email], co, replyTo);
      out.sent++;
    } catch (e) {
      // Only a refusal says they have nothing to correct later.
      failed.push({ email: c.email, unsure: !e.refused });
      out.error = notSent(e, id);
      if (e.refused) await claim({ ...about, view }, was => was && { ...was, bad: [...was.bad, c.key] });
    }
  }
  const theirs = (await about.toldRef.get()).data()?.stops[k]?.customers?.[view],
    sent = theirs?.done.isEqual(mark.at) ? theirs.to.length - theirs.bad.length : 0;
  out.customers.push({ name, sent: sent - failed.filter(f => f.unsure).length, failed, full });
}
// What the function fails with, so Settings › Email alerts and the error alert show it, without what it may hold: the
// trip's id (the database names the document) or an address (Resend does).
const clean = (e, id, start = "Telling a customer about a drop-off failed.") =>
  new Error(
    `${start} ${String(e.message)
      .replaceAll(id, "(a trip)")
      .replace(/[^\s"'`<>(]+@[^\s"'`<>)]+/g, "(their address)")}`,
  );
const notSent = (e, id) => clean(e, id, "An email to a customer wasn't sent.");

// A line on the customer's copies of the shipments the items left in (views/{view}/shipped/{id}, ADR 0025): drops:
// [{ key, at, codes }]. key stands for this stop of this trip; the trip's id is the link, so a customer never gets it.
// An item not marked as shipped yet has no copy, so no line.
const dropKey = ({ id, k }) => hash(`${id}/${k}`);
async function showDropped({ db, k, toldRef, markRef, mark, id, at, groups }) {
  const key = dropKey({ id, k });
  await db.runTransaction(async tx => {
    const [m, told] = (await tx.getAll(markRef, toldRef)).map(s => s.data());
    if (!told || !stands(m, mark.at)) return;
    const found = [];
    for (const { view, items } of groups) {
      if (!items.some(it => it.shippedAt)) continue;
      const copies = await tx.get(db.collection(`views/${view}/shipped`).orderBy("at", "desc").limit(SHIPMENTS_BACK));
      for (const c of copies.docs) {
        const d = c.data(),
          has = new Set(d.items.map(r => r?.code)),
          // The shipment it left in last, not an older one it came back from.
          codes = items.filter(it => it.code && it.shippedAt === d.at && has.has(it.code)).map(it => it.code);
        if (codes.length) found.push({ ref: c.ref, drops: [...(d.drops || []).filter(x => x.key !== key), { key, at, codes }] });
      }
    }
    for (const f of found) tx.update(f.ref, { drops: f.drops });
    if (found.length) tx.update(toldRef, { [`stops.${k}.ships`]: found.map(f => f.ref.path) });
  });
}

// Staff marked a stop not done (a driver's own Undo comes before anything here was sent): the line goes from the Shipped
// tab, and whoever was emailed about it gets the correction, once. was: the `at` of the mark that was taken back.
async function takeBack(about) {
  const { db, id, k, toldRef, was, whoGets, company, send, timeZone } = about,
    read = async () => (await toldRef.get()).data()?.stops[k],
    first = await read();
  let sent = 0,
    error = null;
  if (first?.ships?.length) await hideDropped(about).catch(e => (error = clean(e, id)));
  if (!Object.values(first?.customers || {}).some(c => c.done.isEqual(was))) {
    if (error) throw error;
    return "nothing to email";
  }
  await new Promise(r => setTimeout(r, ON_ITS_WAY));
  const stop = await read(),
    told = Object.entries(stop?.customers || {}).filter(([, c]) => c.done.isEqual(was));
  const [replyTo, co] = await Promise.all([whoGets(), company()]);
  for (const [view, { name, items, at }] of told) {
    const mail = again =>
      correctionEmail({
        customer: name,
        n: items,
        toldAt: at,
        now: Date.now(),
        again,
        timeZone,
        replies: replyTo.length > 0,
        contact: co.contact,
      });
    // Whoever was told and still has access, the tick taken off since or not: what they were told is wrong.
    for (const c of await contactsOf({ ...about, view })) {
      const mine = await claim({ db, k, toldRef, markRef: about.markRef, view }, now => {
        if (!now?.done.isEqual(was) || !now.to.includes(c.key) || now.bad.includes(c.key)) return null;
        if (now.fixed) return now.fixed.includes(c.key) ? null : { ...now, fixed: [...now.fixed, c.key] };
        return now.sent >= CUSTOMER_EMAILS ? null : { ...now, sent: now.sent + 1, fixed: [c.key] };
      });
      if (!mine) continue;
      try {
        await send(mail(c.ticked), [c.email], co, replyTo);
        sent++;
      } catch (e) {
        error = notSent(e, id);
      }
    }
  }
  if (error) throw error;
  return `${sent} corrections to customers`;
}
async function hideDropped({ db, k, id, toldRef, markRef }) {
  const key = dropKey({ id, k });
  await db.runTransaction(async tx => {
    const [m, told] = (await tx.getAll(markRef, toldRef)).map(s => s.data()),
      ships = told?.stops[k]?.ships || [];
    // Done again since, and the line is that drop-off's.
    if (!ships.length || isDone(m)) return;
    const copies = await tx.getAll(...ships.map(p => db.doc(p)));
    for (const c of copies) if (c.exists) tx.update(c.ref, { drops: (c.data().drops || []).filter(x => x.key !== key) });
    tx.update(toldRef, { [`stops.${k}.ships`]: [] });
  });
}
