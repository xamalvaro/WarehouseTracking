// Settings › People (SU:5a, admins).
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { cleanEmail, emailProblem, inviteLink, peopleInOrder, roleWords } from "../../people.js";
import { $, esc } from "../base/dom.js";
import { ADMIN } from "../data/from-server.js";
import { COMPANY } from "../base/company-now.js";
import { CUSTS } from "./customer-access.js";
import { renderChecklist } from "../setup/checklist-card.js";

// The list is heard from the database (src/sync.js) while this person is an admin. Another admin's change redraws the
// list but leaves this person's work alone: the email box, the Admin tick, a Remove still being asked, and the cursor
// on the same button (standard 23).
export let PEOPLE = null, // { list: [{ email, admin }], unknown } or null: not an admin, or not heard yet
  ppAsk = ""; // the email whose Remove is being asked
export const ppMe = () => cleanEmail(Sync.email());
// Send invite (8A): a link by each person (People) and each customer contact (Customer access) that opens the admin's
// own email app. Its text is written again on each tap from the company's name then, so a row kept while the name
// changes never sends the old one. a: <a data-inv="email" data-admin or data-cust="customer">.
export function inviteHref(a) {
  const d = a.dataset;
  a.href = inviteLink({
    to: d.inv,
    company: COMPANY.name,
    site: location.origin + "/",
    from: Sync.me(),
    admin: "admin" in d,
    customer: d.cust,
  });
}
export function showPeople(p) {
  PEOPLE = p;
  renderChecklist();
  const box = $("#ppList"),
    f = document.activeElement,
    keep = f && box.contains(f) && f.closest("[data-pp]") ? [f.closest("[data-pp]").dataset.pp, f.dataset.ppact] : null;
  if (!p) {
    ppAsk = "";
    $("#ppHead").textContent = "On the list";
    box.innerHTML = `<p class="legend">Loading the list…</p>`;
    return;
  }
  if (p.unknown) {
    ppAsk = "";
    $("#ppHead").textContent = "On the list";
    box.innerHTML = `<p class="legend">The list shows once this phone is online.</p>`;
    return;
  }
  const me = ppMe(),
    list = peopleInOrder(p.list, me);
  if (!list.some(x => x.email === ppAsk)) ppAsk = "";
  $("#ppHead").textContent = `On the list (${list.length})`;
  // Rows are kept by email and made again only when what they show changes (standard 23: another admin's change
  // never remakes the buttons someone may be on).
  const old = new Map([...box.querySelectorAll("[data-pp]")].map(r => [r.dataset.pp, r])),
    want = list.map(x => {
      const look = x.email === ppAsk ? "ask" : x.email === me ? "me" : x.admin ? "admin" : "worker",
        r = old.get(x.email);
      if (r && r.dataset.look === look) return r;
      const d = document.createElement("div"),
        e = esc(x.email);
      d.className = "pprow" + (look === "ask" ? " ppask" : "");
      d.dataset.pp = x.email;
      d.dataset.look = look;
      d.innerHTML =
        look === "ask"
          ? `<span class="ppnm">${e}<small>Remove ${e}? They can't open the map from now on.</small></span><button class="btn bad" type="button" data-ppact="yes">Remove</button><button class="btn" type="button" data-ppact="no">Cancel</button>`
          : `<span class="ppnm">${e}<small>${roleWords(x, me)}</small></span>` +
            (look === "me" || COPY.demo
              ? ""
              : `<a class="btn" data-inv="${e}"${x.admin ? " data-admin" : ""}>Send invite</a><button class="btn" type="button" data-ppact="role">${x.admin ? "Make worker" : "Make admin"}</button><button class="btn" type="button" data-ppact="remove">Remove</button>`);
      return d;
    });
  [...box.children].forEach(c => want.includes(c) || c.remove());
  // Put rows in order, moving only those out of place (a kept row with the cursor stays where it is).
  want.forEach((r, i) => {
    if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
  });
  box.querySelectorAll("a[data-inv]").forEach(inviteHref);
  if (keep && !box.contains(document.activeElement)) {
    const row = want.find(r => r.dataset.pp === keep[0]);
    const b = row && (row.querySelector(`[data-ppact="${keep[1]}"]`) || row.querySelector("[data-ppact]"));
    (b || $("#ppHead")).focus();
  }
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wirePeople() {
  for (const ev of ["click", "contextmenu"])
    document.addEventListener(ev, e => {
      const a = e.target.closest && e.target.closest("a[data-inv]");
      if (a) inviteHref(a);
    });
  showPeople(null);
  $("#ppForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#ppEmail"),
      msg = $("#ppMsg"),
      bad = emailProblem(box.value),
      email = cleanEmail(box.value),
      admin = $("#ppAdmin").checked,
      say = (cls, t) => {
        msg.className = "msg " + cls;
        msg.textContent = t;
      };
    if (bad) {
      say("bad", bad);
      $("#ppEmail").focus();
      return;
    }
    if (!ADMIN) return say("bad", "Only an admin can add people.");
    if (!PEOPLE || PEOPLE.unknown) return say("bad", "Adding people needs a connection until the list has shown once.");
    if (email === ppMe()) return say("bad", "That's you: you're already on the list.");
    if (CUSTS && CUSTS.list.some(x => x.email === email))
      return say("bad", `${email} is a customer contact. Remove them under Customer access first.`);
    const there = PEOPLE && PEOPLE.list.find(x => x.email === email);
    if (there)
      return say(
        "bad",
        `${email} is already on the list${there.admin ? " as an admin" : ""}.` +
          (admin && !there.admin ? " Press Make admin on their row." : ""),
      );
    Sync.addPerson(email, admin);
    box.value = "";
    $("#ppAdmin").checked = false;
    say("ok", `Added ${email}${admin ? " as an admin" : ""}. Tell them how to sign in with Send invite on their row.`);
    $("#ppEmail").focus();
  });
  $("#ppEmail").addEventListener("input", () => {
    if ($("#ppMsg").classList.contains("bad")) $("#ppMsg").textContent = "";
  });
  $("#ppList").addEventListener("click", e => {
    const b = e.target.closest("[data-ppact]"),
      row = b && b.closest("[data-pp]");
    if (!row || !PEOPLE) return;
    const email = row.dataset.pp,
      x = PEOPLE.list.find(p => p.email === email),
      msg = $("#ppMsg"),
      act = b.dataset.ppact;
    if (!x) return;
    if (!ADMIN || email === ppMe()) {
      msg.className = "msg bad";
      msg.textContent = !ADMIN ? "Only an admin can change the list." : "Another admin changes your own entry.";
      return;
    }
    msg.className = "msg ok";
    if (act === "role") {
      Sync.setAdmin(email, !x.admin);
      msg.textContent = x.admin ? `${email} is a worker now.` : `${email} is an admin now.`;
      showPeople({ ...PEOPLE, list: PEOPLE.list.map(p => (p.email === email ? { ...p, admin: !x.admin } : p)) });
    } else if (act === "remove") {
      ppAsk = email;
      msg.textContent = "";
      showPeople(PEOPLE);
      $("#ppList").querySelector('.ppask [data-ppact="yes"]').focus();
    } else if (act === "no") {
      ppAsk = "";
      showPeople(PEOPLE);
      const r = [...$("#ppList").querySelectorAll("[data-pp]")].find(r => r.dataset.pp === email);
      (r && r.querySelector('[data-ppact="remove"]')).focus();
    } else if (act === "yes") {
      ppAsk = "";
      Sync.removePerson(email);
      msg.textContent = `Removed ${email}. They can't open the map from now on.`;
      showPeople({ ...PEOPLE, list: PEOPLE.list.filter(p => p.email !== email) });
      $("#ppHead").focus();
    }
  });
}
