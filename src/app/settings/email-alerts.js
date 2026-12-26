// Settings › Email alerts (ADR 0021, admins).
import * as Sync from "../../sync.js";
import { peopleInOrder } from "../../people.js";
import { $, esc } from "../base/dom.js";
import { when } from "../base/items.js";
import { ADMIN } from "../data/from-server.js";
import { PEOPLE, ppMe } from "./people.js";

// The ticks are heard from meta/alerts and the admins from People (src/sync.js). Each row is kept by email and only its
// tick changes when another admin's change arrives, so the cursor stays where it is (standard 23). Only admins are
// listed: someone made a worker keeps their tick in the database but gets nothing (functions/alerts.js, recipients).
let ALERTS = null; // { to, emailAt, backupAt, emailError, backupError }, or null: not an admin, or not heard yet
export const setAlerts = v => (ALERTS = v);
// Whether the server part has ever run for this map: until it has, ticking someone sends them nothing.
const emailsOn = () => !!ALERTS && !!(ALERTS.emailAt || ALERTS.backupAt || ALERTS.emailError || ALERTS.backupError);
export function showAlerts() {
  const box = $("#alList");
  if (!PEOPLE || PEOPLE.unknown || !ALERTS) {
    box.innerHTML = `<p class="legend">The list shows once this phone is online.</p>`;
    $("#alState").textContent = "";
    return;
  }
  const me = ppMe(),
    old = new Map([...box.querySelectorAll("[data-al]")].map(r => [r.dataset.al, r])),
    want = peopleInOrder(
      PEOPLE.list.filter(p => p.admin),
      me,
    ).map(p => {
      let r = old.get(p.email);
      if (!r) {
        r = document.createElement("label");
        r.className = "chk";
        r.dataset.al = p.email;
        r.innerHTML = `<input type="checkbox"><span>${esc(p.email)}${p.email === me ? " (you)" : ""}</span>`;
      }
      r.querySelector("input").checked = ALERTS.to.includes(p.email);
      return r;
    });
  [...box.children].forEach(c => want.includes(c) || c.remove());
  want.forEach((r, i) => {
    if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
  });
  const a = ALERTS,
    st = [];
  if (a.emailError) st.push(`The last email wasn't sent: ${a.emailError}`);
  if (a.backupError) st.push(`The last nightly backup didn't work: ${a.backupError}`);
  if (!emailsOn())
    st.push(
      "Emails and the nightly backup aren't turned on for this map yet, so nothing is sent. Ticks are kept for when they are.",
    );
  else {
    st.push(a.emailAt ? `Last email: ${when(a.emailAt)}.` : "No email sent yet.");
    st.push(a.backupAt ? `Last nightly backup: ${when(a.backupAt)}.` : "No nightly backup yet.");
  }
  $("#alState").textContent = st.join(" ");
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireEmailAlerts() {
  $("#alList").addEventListener("change", e => {
    const row = e.target.closest("[data-al]"),
      msg = $("#alMsg");
    if (!row) return;
    const email = row.dataset.al,
      on = e.target.checked;
    if (!ADMIN) {
      e.target.checked = !on;
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change who gets emails.";
      return;
    }
    Sync.setAlert(email, on);
    msg.className = "msg ok";
    msg.textContent = !on
      ? `${email} no longer gets the emails.`
      : `${email} gets the emails ${emailsOn() ? "from now on" : "once they're turned on for this map"}.`;
  });
}
