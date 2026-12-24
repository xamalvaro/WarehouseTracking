// What a driver pressed, emailed to the company (DR:2, docs/specs/driver-dropoff.md): which press is worth an email, and
// each one only once. The words are in alerts.js, what a trip and a mark mean in the app's own src/trips.js. index.js
// calls it for every write of trips/{id}/marks/{k}. Nothing here logs or throws a trip's id: the id is the link.
import { TRIP_EMAILS, DELAY_EMAILS, delayRoom, dropOffEmail, delayEmail } from "./alerts.js";

// Undo is there for 1 minute, and the rules take it for 75 seconds: only a drop-off that still stands then is emailed.
// Tests make it shorter (functions/.env.local, emulator).
const WAIT = Number(process.env.DROP_OFF_WAIT_MS) || 90000;
// Presses waited for on one trip. Each holds a place for 90 seconds, and driverAlert (index.js) has 160 for every trip of
// the copy: pressing and undoing over and over on one link can't take them all.
const TRIP_WAITS = 100;
const same = (a, b) => (!a && !b) || (!!a && !!b && a.min === b.min && a.why === b.why && a.note === b.note);

// before, after: the mark's fields around this write (undefined: none). whoGets: the emails to send to. send(mail, to).
// Returns what it did, for the log.
//
// trips/{id}/staff/told: { total: emails about this trip, waits: drop-offs waited for, stops: { "0": { done: the `at` of the drop-off emailed,
// late: the last delay emailed, lates: how many } } }. Written before the email is sent: Google can hand over one write
// twice, and two emails are worse than one that failed, which Settings › Email alerts and the error alert show.
export async function driverPressed({ db, id, k, before, after, whoGets, send, timeZone }) {
  const done = !!after && (after.done ?? null) !== null && (before?.done ?? null) === null,
    // The same delay sent again while the stop was left to do counts too: the first may never have been emailed.
    late = !!after?.late && (after.done ?? null) === null && (before?.done ?? null) === null;
  if (!done && !late) return "nothing to email";
  const trip = db.doc(`trips/${id}`),
    toldRef = trip.collection("staff").doc("told"),
    markRef = trip.collection("marks").doc(k);
  const none = { total: 0, waits: 0, stops: {} };
  if (late) {
    const { lates = 0, late: last } = (await toldRef.get()).data()?.stops[k] || {};
    if (lates >= DELAY_EMAILS || same(last, after.late)) return "emailed already, or no more emails for this";
  } else {
    const wait = await db.runTransaction(async tx => {
      const [t, d] = (await tx.getAll(trip, toldRef)).map(s => s.data()),
        told = d || none;
      if (!t || told.total >= TRIP_EMAILS || told.waits >= TRIP_WAITS) return false;
      tx.set(toldRef, { ...told, waits: told.waits + 1 });
      return true;
    });
    if (!wait) return "no more emails for this trip";
    await new Promise(r => setTimeout(r, Math.min(WAIT, after.at.toMillis() + WAIT - Date.now())));
  }
  const to = await whoGets();
  if (!to.length) return "nobody is ticked in Settings › Email alerts";
  const claim = await db.runTransaction(async tx => {
    const [t, m, d] = (await tx.getAll(trip, markRef, toldRef)).map(s => s.data()),
      told = d || none,
      stop = told.stops[k] || {};
    if (!t?.stops[k] || !m) return { no: "the trip is gone" };
    if (done && ((m.done ?? null) === null || !m.at.isEqual(after.at))) return { no: "undone in time" };
    if (done && stop.done?.isEqual(m.at)) return { no: "emailed already" };
    if (late && ((m.done ?? null) !== null || !same(m.late, after.late))) return { no: "changed since" };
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
  await send(done ? dropOffEmail(about) : delayEmail(about), to);
  return done ? "a drop-off emailed" : "a delay emailed";
}
