// Settings › Customer access (CV, ADR 0018, admins).
import { storageReport } from "../../storage.js";
import * as Sync from "../../sync.js";
import { cleanEmail, emailProblem } from "../../people.js";
import { $, esc } from "../base/dom.js";
import { ADMIN } from "../data/from-server.js";
import { inWarehouse, storageShown, renderStorage } from "../lists/storage-report.js";
import { PEOPLE, ppMe, inviteHref } from "./people.js";

// Heard from the database like People. A contact is an email and the customer it sees (a name from the Storage
// report). An email can't be both on People and here (the rules refuse it too).
export let CUSTS = null, // { list: [{ email, view, name, emailDrops }], unknown } or null
  cuAsk = "";
// The customers to choose from: every customer with items in the warehouse now, as the Storage report names them.
function custNames() {
  return storageReport(inWarehouse())
    .customers.filter(c => c.key)
    .map(c => c.name);
}
export function fillCustPick() {
  const sel = $("#cuPick"),
    was = sel.value,
    names = custNames();
  sel.innerHTML =
    `<option value="">Choose a customer</option>` +
    names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (names.includes(was)) sel.value = was;
}
export function showCustomers(c) {
  CUSTS = c;
  const box = $("#cuRows");
  if (document.activeElement !== $("#cuPick")) fillCustPick();
  if (!c || c.unknown) {
    cuAsk = "";
    $("#cuHead").textContent = "Customers with access";
    box.innerHTML = `<p class="legend">${c ? "The list shows once this phone is online." : "Loading the list…"}</p>`;
    return;
  }
  const list = c.list
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || (a.email < b.email ? -1 : 1));
  if (!list.some(x => x.email === cuAsk)) cuAsk = "";
  const have = new Set(custNames().map(n => n.replace(/\s+/g, " ").trim().toLowerCase()));
  $("#cuHead").textContent = `Customers with access (${list.length})`;
  const f = document.activeElement,
    keep = f && box.contains(f) && f.closest("[data-cu]") ? [f.closest("[data-cu]").dataset.cu, f.dataset.cuact] : null;
  box.innerHTML = list.length
    ? list
        .map(x => {
          const e = esc(x.email),
            none = have.has(x.name.toLowerCase()) ? "" : " · no items now";
          return x.email === cuAsk
            ? `<div class="pprow ppask" data-cu="${e}"><span class="ppnm">${e}<small>Remove ${e}? They can't see ${esc(x.name)}'s items from now on.</small></span><button class="btn bad" type="button" data-cuact="yes">Remove</button><button class="btn" type="button" data-cuact="no">Cancel</button></div>`
            : `<div class="pprow" data-cu="${e}"><span class="ppnm">${e}<small>${esc(x.name)}${none}</small></span><label class="chk"><input type="checkbox" data-cuact="mail"${x.emailDrops ? " checked" : ""}><span>Email them drop-offs</span></label><a class="btn" data-inv="${e}" data-cust="${esc(x.name)}">Send invite</a><button class="btn" type="button" data-cuact="remove">Remove</button></div>`;
        })
        .join("")
    : `<p class="legend">No customers have access yet.</p>`;
  box.querySelectorAll("a[data-inv]").forEach(inviteHref);
  if (keep) {
    const row = [...box.querySelectorAll("[data-cu]")].find(r => r.dataset.cu === keep[0]);
    const b = row && (row.querySelector(`[data-cuact="${keep[1]}"]`) || row.querySelector("[data-cuact]"));
    (b || $("#cuHead")).focus();
  }
  // The Storage report's rows say who can see each customer (UX 11).
  if (storageShown()) renderStorage();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireCustomerAccess() {
  showCustomers(null);
  $("#cuPick").addEventListener("focus", fillCustPick);
  $("#cuForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#cuEmail"),
      msg = $("#cuMsg"),
      bad = emailProblem(box.value),
      email = cleanEmail(box.value),
      name = $("#cuPick").value,
      say = (cls, t) => {
        msg.className = "msg " + cls;
        msg.textContent = t;
      };
    if (bad) {
      say("bad", bad);
      box.focus();
      return;
    }
    if (!name) {
      say("bad", "Choose the customer they can see.");
      $("#cuPick").focus();
      return;
    }
    if (!ADMIN) return say("bad", "Only an admin can give access.");
    if (!CUSTS || CUSTS.unknown || !PEOPLE || PEOPLE.unknown)
      return say("bad", "Giving access needs a connection until the lists have shown once.");
    if (PEOPLE.list.some(x => x.email === email) || email === ppMe())
      return say(
        "bad",
        `${email} is on People, so they already see the whole warehouse. A customer needs their own email.`,
      );
    const there = CUSTS.list.find(x => x.email === email);
    if (there && there.name.toLowerCase() === name.toLowerCase())
      return say("bad", `${email} already sees ${there.name}.`);
    Sync.addCustomer(email, name);
    // Their customer's list is saved now, so it's there when they first sign in.
    Sync.saveViews(true);
    box.value = "";
    say(
      "ok",
      there
        ? `${email} sees ${name} now, instead of ${there.name}.`
        : `${email} can see ${name}'s items now. Tell them how to sign in with Send invite on their row.`,
    );
    box.focus();
  });
  $("#cuEmail").addEventListener("input", () => {
    if ($("#cuMsg").classList.contains("bad")) $("#cuMsg").textContent = "";
  });
  $("#cuRows").addEventListener("change", e => {
    const email = e.target.closest("[data-cu]")?.dataset.cu,
      on = e.target.checked,
      msg = $("#cuMsg");
    if (!email) return;
    if (!ADMIN) {
      e.target.checked = !on;
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change who gets emails.";
      return;
    }
    Sync.setCustomerEmails(email, on);
    msg.className = "msg ok";
    msg.textContent = on
      ? `${email} gets an email when a driver drops off their items.`
      : `${email} no longer gets emails about drop-offs.`;
  });
  $("#cuRows").addEventListener("click", e => {
    const b = e.target.closest("[data-cuact]"),
      row = b && b.closest("[data-cu]");
    if (!row || !CUSTS) return;
    const email = row.dataset.cu,
      x = CUSTS.list.find(p => p.email === email),
      msg = $("#cuMsg"),
      act = b.dataset.cuact;
    if (!x || act === "mail") return;
    if (!ADMIN) {
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change who has access.";
      return;
    }
    if (act === "remove") {
      cuAsk = email;
      msg.textContent = "";
      showCustomers(CUSTS);
      $("#cuRows").querySelector('.ppask [data-cuact="yes"]').focus();
    } else if (act === "no") {
      cuAsk = "";
      showCustomers(CUSTS);
      const r = [...$("#cuRows").querySelectorAll("[data-cu]")].find(r => r.dataset.cu === email);
      (r && r.querySelector('[data-cuact="remove"]')).focus();
    } else if (act === "yes") {
      cuAsk = "";
      Sync.removeCustomer(email);
      msg.className = "msg ok";
      msg.textContent = `Removed ${email}. They can't see ${x.name}'s items from now on.`;
      showCustomers({ ...CUSTS, list: CUSTS.list.filter(p => p.email !== email) });
      $("#cuHead").focus();
    }
  });
}
