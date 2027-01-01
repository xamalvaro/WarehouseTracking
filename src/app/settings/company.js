// Settings › Company: name, logo, theme, contact and Stored too long; and this phone's theme and animations.
import { calm, motionPref, setMotion, onMotion } from "../../motion.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { OWN_NAME_MAX, fieldBoxes, sameFields } from "../../fields.js";
import { contactProblem, nameProblem, cleanName, tabTitle, THEMES, themeName, shownTheme } from "../../company.js";
import { goodTooLong, TOO_LONG_MAX } from "../../model.js";
import { $, esc, plural, html } from "../base/dom.js";
import { setTooLong, store, COMPANY, setCompany, MY_THEME, setMyTheme } from "../base/company-now.js";
import { started, ADMIN } from "../data/from-server.js";
import { redrawRemote } from "../data/redraw.js";
import { showTrack, trackChoice } from "./what-you-track.js";
import { setupFollows } from "../setup/setup-screen.js";

// The two pickers are made once; another phone's change only moves which one is pressed and the "Company's theme
// (Blue)" words, so the button someone is on stays (standard 23).
export const swatch = id => `<span class="sw" data-theme="${id}" aria-hidden="true"></span>`;
function showTheme() {
  html.dataset.theme = shownTheme(MY_THEME, COMPANY.theme);
  $("#myTheme .coth").textContent = themeName(COMPANY.theme);
  $("#myTheme [data-mytheme=''] .sw").dataset.theme = COMPANY.theme;
  document
    .querySelectorAll("#myTheme [data-mytheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mytheme === (MY_THEME || ""))));
  document
    .querySelectorAll("#coTheme [data-cotheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.cotheme === COMPANY.theme)));
}
// ---- What you track (wave 5, src/fields.js): PO and Item # ticks, then the company's own fields, each a tick and a
// name, and Add a field (up to OWN_MAX). The same boxes on the setup screen and in Settings (admins).
export const ownRow = f =>
  `<div class="tkrow" data-tid="${esc(f.id)}"><label class="chk tkon"><input type="checkbox" data-tkon${f.on ? " checked" : ""}><span class="sr">Show this field</span></label><input data-tkname maxlength="${OWN_NAME_MAX}" autocomplete="off" value="${esc(f.name)}" placeholder="Field name, like BOL" aria-label="Field name"></div>`;
export function showCompany(c) {
  const was = COMPANY;
  setCompany(c);
  store.set("ns-cotheme", c.theme);
  showTheme();
  if (was.theme !== c.theme && $("#coThemeMsg").classList.contains("ok")) $("#coThemeMsg").textContent = "";
  $(".brand .brandtx span").textContent = c.name;
  document.title = tabTitle(c.name);
  for (const img of [$("#brandLogo"), $("#coLogo")]) {
    if (c.logo) {
      if (img.getAttribute("src") !== c.logo) img.src = c.logo;
    } else img.removeAttribute("src");
    img.hidden = !c.logo;
  }
  $("#coNoLogo").hidden = !!c.logo;
  // Another admin removed the logo while this one was on Remove logo: the cursor goes to Choose logo (standard 23).
  if (!c.logo && document.activeElement === $("#coRemove")) $("#coChoose").focus();
  $("#coRemove").hidden = !c.logo;
  // The name box follows another admin's save only while this admin hasn't changed it (standards 7 and 23).
  const box = $("#coName");
  if (box.value === (box.dataset.base ?? "") || box.dataset.base === undefined) box.value = c.name;
  box.dataset.base = c.name;
  if (was.name !== c.name && $("#coMsg").classList.contains("ok")) $("#coMsg").textContent = "";
  // Who to contact on the not-authorized page: follows another admin's save the same way.
  const ct = $("#coContact");
  if (ct.value === (ct.dataset.base ?? "") || ct.dataset.base === undefined) ct.value = c.contact;
  ct.dataset.base = c.contact;
  if (was.contact !== c.contact && $("#coContactMsg").classList.contains("ok")) $("#coContactMsg").textContent = "";
  // Stored too long's limit: the box follows another admin's save only while this admin hasn't changed it, as the name.
  setTooLong(c.tooLongDays);
  const days = $("#longDays"),
    shown = c.tooLongDays ? String(c.tooLongDays) : "";
  if (days.value === (days.dataset.base ?? "") || days.dataset.base === undefined) days.value = shown;
  days.dataset.base = shown;
  if (was.tooLongDays !== c.tooLongDays && $("#longMsg").classList.contains("ok")) $("#longMsg").textContent = "";
  // What you track: the boxes follow another admin's save while unchanged here; open forms and lists show the change.
  showTrack($("#trackBox"), c.fields);
  showTrack($("#suTrack"), c.fields);
  if (!sameFields(was.fields, c.fields) && $("#trackMsg").classList.contains("ok")) $("#trackMsg").textContent = "";
  if (started && !sameFields(was.fields, c.fields)) redrawRemote();
  // The setup screen (SU:3b) follows another admin's name and theme too, while its own box hasn't been changed.
  if (started) setupFollows();
}
// Animations on this phone (9D): Always on, or Follow device (off while the phone's Reduce motion is on), or
// Fastest (screens change at once; where an iPhone starts).
function showMotion() {
  const p = motionPref();
  document
    .querySelectorAll("#motionPick [data-anim]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.anim === p)));
  $("#motionMsg").className = "msg";
  $("#motionMsg").textContent =
    p === "always"
      ? "Animations play on this phone."
      : p === "quick"
        ? "Screens change at once on this phone."
        : calm()
          ? "This phone's Reduce motion is on, so animations are off."
          : "This phone's Reduce motion is off, so animations play.";
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireCompany() {
  $("#myTheme").innerHTML =
    `<button type="button" data-mytheme="">${swatch(COMPANY.theme)}<span>Company's theme (<span class="coth"></span>)</span></button>` +
    THEMES.map(t => `<button type="button" data-mytheme="${esc(t.id)}">${swatch(t.id)}${esc(t.name)}</button>`).join(
      "",
    );
  $("#coTheme").innerHTML = THEMES.map(
    t => `<button type="button" data-cotheme="${esc(t.id)}">${swatch(t.id)}${esc(t.name)}</button>`,
  ).join("");
  // The demo (ADR 0026): every buyer is the same admin, so the rules refuse their changes to the company's name, contact,
  // logo and theme, and to People, for the next visitor. Shown locked, with why; People's rows have no buttons (showPeople).
  if (COPY.demo) {
    for (const card of ["#companyCard", "#peopleCard"]) {
      const p = document.createElement("p");
      p.className = "legend";
      p.textContent = "Locked on the demo, so every visitor sees the same sample.";
      $(card + " h3").after(p);
    }
    document
      .querySelectorAll(
        "#coForm :is(input, button), #coContactForm :is(input, button), #coChoose, #coRemove, #coTheme button, #ppForm :is(input, button)",
      )
      .forEach(b => (b.disabled = true));
  }
  showCompany(COMPANY);
  $("#coForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#coName"),
      msg = $("#coMsg"),
      bad = nameProblem(box.value),
      name = cleanName(box.value);
    msg.className = "msg " + (bad ? "bad" : "ok");
    if (bad) {
      msg.textContent = bad;
      box.focus();
      return;
    }
    box.value = name;
    if (!ADMIN) {
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change the name.";
      return;
    }
    if (name !== COMPANY.name) {
      Sync.saveCompany({ name });
      showCompany({ ...COMPANY, name });
    }
    msg.textContent = "Saved. The name at the top of the map has changed.";
  });
  // Who to contact on the not-authorized page (admins): up to CONTACT_MAX characters, or empty for none.
  $("#coContactForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#coContact"),
      msg = $("#coContactMsg"),
      bad = contactProblem(box.value),
      contact = cleanName(box.value);
    msg.className = "msg bad";
    if (bad) {
      msg.textContent = bad;
      box.focus();
      return;
    }
    if (!ADMIN) {
      msg.textContent = "Only an admin can change the contact.";
      return;
    }
    box.value = contact;
    if (contact !== COMPANY.contact) {
      Sync.saveCompany({ contact });
      showCompany({ ...COMPANY, contact });
    }
    msg.className = "msg ok";
    msg.textContent = contact
      ? "Saved. The page for anyone who isn't on the list says to contact " + contact + "."
      : "Saved. The page for anyone who isn't on the list names no contact.";
  });
  $("#coContact").addEventListener("input", () => {
    if ($("#coContactMsg").classList.contains("bad")) $("#coContactMsg").textContent = "";
  });
  // Stored too long's limit (admins): whole days from 1 to TOO_LONG_MAX, or empty for off (saved as 0).
  $("#longForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#longDays"),
      msg = $("#longMsg"),
      typed = box.value.trim(),
      days = typed === "" ? 0 : Number(typed);
    msg.className = "msg bad";
    if (box.validity.badInput || !goodTooLong(days) || (typed !== "" && days < 1)) {
      msg.textContent = `Type a whole number of days, from 1 to ${TOO_LONG_MAX.toLocaleString()}, or leave it empty.`;
      box.focus();
      return;
    }
    if (!ADMIN) {
      msg.textContent = "Only an admin can change the limit.";
      return;
    }
    box.value = days ? String(days) : ""; // "090" shows as saved, 90, so the box keeps following other admins' saves
    if (days !== COMPANY.tooLongDays) {
      Sync.saveCompany({ tooLongDays: days });
      showCompany({ ...COMPANY, tooLongDays: days });
      redrawRemote();
    }
    msg.className = "msg ok";
    msg.textContent = days
      ? `Saved. Items in for more than ${plural(days, "day", "days")} are listed under Needs attention.`
      : "Saved. Nothing is flagged for being stored too long.";
  });
  // What you track (admins): saved whole, then shown on every phone's forms, details, search and Export.
  $("#trackForm").addEventListener("submit", e => {
    e.preventDefault();
    const box = $("#trackBox"),
      msg = $("#trackMsg");
    if (!ADMIN) {
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change what everyone tracks.";
      return;
    }
    const fields = trackChoice(box, msg);
    if (!fields) return;
    delete box.dataset.base; // drawn again as saved (a new field's id, an emptied one gone)
    if (!sameFields(fields, COMPANY.fields)) {
      Sync.saveCompany({ fields });
      showCompany({ ...COMPANY, fields });
    } else showTrack(box, COMPANY.fields);
    msg.className = "msg ok";
    const on = fieldBoxes(fields).map(b => b.name);
    msg.textContent = `Saved. Items have a customer, a job${on.length ? `, ${on.join(", ")}` : ""}, a type, a size and notes.`;
  });
  $("#trackForm").addEventListener("input", () => {
    if ($("#trackMsg").classList.contains("bad")) $("#trackMsg").textContent = "";
  });
  $("#longDays").addEventListener("input", () => {
    if ($("#longMsg").classList.contains("bad")) $("#longMsg").textContent = "";
  });
  // A "type the name" message goes once something is typed.
  $("#coName").addEventListener("input", () => {
    if ($("#coMsg").classList.contains("bad")) $("#coMsg").textContent = "";
  });
  $("#coChoose").addEventListener("click", () => $("#coFile").click());
  $("#coFile").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0],
      msg = $("#coLogoMsg");
    e.target.value = ""; // the same picture can be chosen again
    if (!f) return;
    msg.className = "msg";
    msg.textContent = "Making the picture smaller…";
    $("#coChoose").disabled = true;
    try {
      const { shrinkLogo } = await import("../../logo.js"),
        logo = await shrinkLogo(f);
      // Admin taken away while the picture was being shrunk: the database would refuse it.
      if (!ADMIN) throw Object.assign(new Error("Only an admin can change the logo."), { forPerson: true });
      Sync.saveCompany({ logo });
      showCompany({ ...COMPANY, logo });
      msg.className = "msg ok";
      msg.textContent = "Saved. The logo is at the top of the map.";
    } catch (err) {
      const mine = err && err.forPerson;
      if (!mine) console.error(err);
      msg.className = "msg bad";
      msg.textContent = mine ? err.message : "This picture couldn't be read. Try a PNG or JPG file.";
    } finally {
      $("#coChoose").disabled = false;
    }
  });
  $("#myTheme").addEventListener("click", e => {
    const b = e.target.closest("[data-mytheme]");
    if (!b) return;
    setMyTheme(b.dataset.mytheme || null);
    store.set("ns-mytheme", MY_THEME);
    showTheme();
    $("#myThemeMsg").className = "msg ok";
    $("#myThemeMsg").textContent = MY_THEME
      ? `This phone shows ${themeName(MY_THEME)}.`
      : `This phone follows the company's theme (${themeName(COMPANY.theme)}).`;
  });
  $("#motionPick").addEventListener("click", e => {
    const b = e.target.closest("[data-anim]");
    if (!b) return;
    setMotion(b.dataset.anim);
    showMotion();
  });
  onMotion(showMotion);
  showMotion();
  $("#coTheme").addEventListener("click", e => {
    const b = e.target.closest("[data-cotheme]"),
      msg = $("#coThemeMsg");
    if (!b) return;
    if (!ADMIN) {
      msg.className = "msg bad";
      msg.textContent = "Only an admin can change the company's theme.";
      return;
    }
    const theme = b.dataset.cotheme;
    if (theme !== COMPANY.theme) {
      Sync.saveCompany({ theme });
      showCompany({ ...COMPANY, theme });
    }
    msg.className = "msg ok";
    msg.textContent = MY_THEME
      ? `Saved. Phones on the company's theme show ${themeName(theme)}. This phone shows ${themeName(MY_THEME)} (Theme on this phone).`
      : `Saved. Every phone on the company's theme shows ${themeName(theme)}.`;
  });
  $("#coRemove").addEventListener("click", () => {
    const old = COMPANY.logo;
    if (!old) return;
    Sync.saveCompany({ logo: null });
    showCompany({ ...COMPANY, logo: null });
    $("#coLogoMsg").className = "msg ok";
    $("#coChoose").focus();
    $("#coLogoMsg").textContent = "Logo removed. Choose logo puts one back.";
  });
}
