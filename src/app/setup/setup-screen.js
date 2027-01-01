// Set up your warehouse (SU:3b): the screen a new copy's admin sees first.
import { LAYOUT, useSaved } from "../../floorplan.js";
import { DEFAULT_LAYOUT } from "../../layout.js";
import * as Editor from "../../editor.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { setupPlan, setupSizes } from "../../setup.js";
import { sameFields } from "../../fields.js";
import { nameProblem, cleanName, THEMES } from "../../company.js";
import { $, esc, toast, html } from "../base/dom.js";
import { ITEMS_L, RACK_SET, usePlan } from "../base/racks-drawn.js";
import { renderOverview } from "../map/overview.js";
import { setDV, DV } from "../aisle/aisle.js";
import { setBeforeEdit } from "../map/edit-plan.js";
import { persist } from "../data/saving.js";
import { started, ADMIN, SAVED, setSaved, giveRackLetters } from "../data/from-server.js";
import { renderLabels } from "../scan/print-labels.js";
import { COMPANY } from "../base/company-now.js";
import { swatch, showCompany } from "../settings/company.js";
import { readTrack, trackChoice } from "../settings/what-you-track.js";
import { coverMap, placeSettings } from "../settings/settings.js";
import { renderChecklist } from "./checklist-card.js";

// An admin's first visit to a copy with no built-in plan and no saved floor plan (meta/layout never saved): one page
// covering the map like Settings (Settings opens over it). Workers see the walls-only map meanwhile. Set up the map
// saves the floor plan (its first save, rev 1; the sample's racks get their letters as Add › Rack's do), then the
// company, and opens Edit floor plan on it. Showing something on the map (leaveSettings) sets it aside: "Set up your
// warehouse" in the floor plan's tools brings it back. Another admin setting up the map first closes it.
const SU = {
  aside: false, // set aside for now (something was shown on the map)
  busy: false, // Set up the map is saving
  filled: false, // the boxes were filled in when it was first shown (never again: what's typed stays)
  logo: null, // the logo chosen here, or null for the company's own
  noLogo: false, // Remove logo pressed: no logo
  theme: null, // the theme chosen here
  name: "", // the company's name when the box was filled (or last followed): sent only if the box differs from it
  step: 1, // the question showing: 1 Company, 2 Start with, 3 Building size, 4 What you track
};
const SU_STEPS = 4;
const setupDue = () => ADMIN && !COPY.builtInPlan && !!SAVED && !SAVED.items && !Editor.editing();
function suLogoShown() {
  const logo = SU.noLogo ? null : SU.logo || COMPANY.logo;
  if (logo) $("#suLogo").src = logo;
  else $("#suLogo").removeAttribute("src");
  $("#suLogoBox").hidden = !logo;
  $("#suNoLogo").hidden = !logo;
}
function suThemeShown() {
  const th = SU.theme || COMPANY.theme;
  document
    .querySelectorAll("#suTheme [data-sutheme]")
    .forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sutheme === th)));
}
export function setupFollows() {
  const box = $("#suName");
  if (SU.filled && box.value === SU.name) box.value = SU.name = COMPANY.name;
  suThemeShown();
}
function showSetup() {
  const u = $("#setup");
  if (!u.hidden) return;
  if (!SU.filled) {
    SU.filled = true;
    $("#suName").value = SU.name = COMPANY.name;
    const W = (DEFAULT_LAYOUT.items || []).find(i => i.kind === "building") || {};
    $("#suLen").value = W.lengthFt ?? "";
    $("#suWid").value = W.widthFt ?? "";
    if (W.lengthFt && W.widthFt) $('[name="suSize"][value="yes"]').checked = true;
    suSizeShown();
    suStep(1, false);
  }
  $("#suWho").textContent =
    $("#acctName").textContent + ($("#acctMail").textContent ? ` · ${$("#acctMail").textContent}` : "");
  suLogoShown();
  suThemeShown();
  u.hidden = false;
  placeSettings();
  u.scrollTop = 0;
  html.classList.add("insetup");
  coverMap();
  $("#setupOpen").hidden = true;
  if ($("#settings").hidden) $("#suTitle").focus({ preventScroll: true });
}
// Set up your warehouse asks one question at a time (TU:1): Back and Next move between them; what's typed stays.
function suStep(n, focus = true) {
  SU.step = n;
  document.querySelectorAll("#setup [data-sustep]").forEach(x => (x.hidden = +x.dataset.sustep !== n));
  document
    .querySelectorAll("#setup .susteps li")
    .forEach((li, k) => (li.className = k + 1 === n ? "on" : k + 1 < n ? "dn" : ""));
  $("#suCount").textContent = `Step ${n} of ${SU_STEPS}`;
  $("#suLead").hidden = n !== 1;
  $("#suBack").hidden = n === 1;
  $("#suGo").textContent = n === SU_STEPS ? "Set up the map" : "Next ›";
  $("#suMsg").textContent = "";
  $("#suMsg").className = "msg";
  if (!focus) return;
  $("#setup").scrollTop = 0;
  $(`#setup [data-sustep="${n}"] .suq`).focus({ preventScroll: true });
}
// The size boxes show only under "Yes, I'll type it".
function suSizeShown() {
  $("#suSizes").hidden = !$('[name="suSize"][value="yes"]').checked;
}
// What a step's answer is wrong with: { text, box } (the box to put the cursor in), or null when it's fine.
function suStepProblem(n) {
  if (n === 1) {
    const bad = nameProblem($("#suName").value);
    if (bad) return { text: bad, box: $("#suName") };
  }
  if (n === 3 && suMeasured()) {
    const sz = setupSizes($("#suLen").value, $("#suWid").value, true);
    if (sz.problem)
      return {
        text: sz.problem,
        box: $("#suLen").value.trim() && !$("#suWid").value.trim() ? $("#suWid") : $("#suLen"),
      };
  }
  return null;
}
const suMeasured = () => $('[name="suSize"][value="yes"]').checked;
function hideSetup() {
  const u = $("#setup");
  if (u.hidden) return;
  const had = u.contains(document.activeElement);
  u.hidden = true;
  html.classList.remove("insetup");
  coverMap();
  if (had) $("#acct").focus({ preventScroll: true });
}
// Something is shown on the map (a search result, a scanned label…): the setup screen gets out of the way.
export function setupAside() {
  if ($("#setup").hidden) return;
  SU.aside = true;
  hideSetup();
  checkSetup();
}
// Shows or closes the setup screen as things are now (an admin, no saved plan, not editing).
export function checkSetup() {
  if (!started) return;
  renderChecklist();
  const due = setupDue();
  $("#setupOpen").hidden = !due || !$("#setup").hidden || !SU.aside;
  if (due && !SU.aside) showSetup();
  else if (!due && !$("#setup").hidden && !SU.busy) {
    hideSetup();
    // A save that went through though the phone was told it failed arrives as this admin's own.
    if (SAVED && SAVED.items)
      toast(
        SAVED.by && SAVED.by === Sync.me()
          ? "The map is set up. Edit floor plan to change it."
          : "Another admin has set up the map.",
      );
  }
}
// What's wrong, said under the button, with the cursor in the box to fix.
function setupProblem(text, box) {
  $("#suMsg").className = "msg bad";
  $("#suMsg").textContent = text;
  if (box) box.focus();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireSetupScreen() {
  $("#suTheme").innerHTML = THEMES.map(
    t => `<button type="button" data-sutheme="${esc(t.id)}">${swatch(t.id)}${esc(t.name)}</button>`,
  ).join("");
  $("#setup").addEventListener("change", e => {
    if (e.target.name === "suSize") suSizeShown();
  });
  $("#suBack").addEventListener("click", () => {
    if (SU.step > 1 && !SU.busy) suStep(SU.step - 1);
  });
  $("#setupOpen").addEventListener("click", () => {
    SU.aside = false;
    checkSetup();
  });
  $("#suTheme").addEventListener("click", e => {
    const b = e.target.closest("[data-sutheme]");
    if (!b) return;
    SU.theme = b.dataset.sutheme;
    suThemeShown();
  });
  $("#suChoose").addEventListener("click", () => $("#suFile").click());
  $("#suNoLogo").addEventListener("click", () => {
    SU.logo = null;
    SU.noLogo = true;
    suLogoShown();
    $("#suLogoMsg").textContent = "No logo. Choose logo puts one in.";
    $("#suChoose").focus();
  });
  $("#suFile").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0],
      msg = $("#suLogoMsg");
    e.target.value = ""; // the same picture can be chosen again
    if (!f) return;
    msg.textContent = "Making the picture smaller…";
    $("#suChoose").disabled = true;
    try {
      const { shrinkLogo } = await import("../../logo.js");
      SU.logo = await shrinkLogo(f);
      SU.noLogo = false;
      suLogoShown();
      msg.textContent = "Saved with the rest when you press Set up the map.";
    } catch (err) {
      console.error(err);
      msg.textContent = "This picture couldn't be read. Try a PNG or JPG file.";
    } finally {
      $("#suChoose").disabled = false;
    }
  });
  $("#suForm").addEventListener("input", () => {
    if ($("#suMsg").classList.contains("bad")) $("#suMsg").textContent = "";
  });
  $("#suForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (SU.busy) return;
    // Next (Enter in a box too): the step's answer is checked, then the next question shows.
    if (SU.step < SU_STEPS) {
      const p = suStepProblem(SU.step);
      if (p) return setupProblem(p.text, p.box);
      return suStep(SU.step + 1);
    }
    const measured = suMeasured(),
      sample = $('[name="suStart"]:checked').value === "sample",
      // Not yet: a sketch with no building size (whatever was typed under Yes before changing to Not yet).
      sz = measured ? setupSizes($("#suLen").value, $("#suWid").value, true) : { lengthFt: null, widthFt: null };
    const fields = trackChoice($("#suTrack"), $("#suMsg"));
    if (!fields) return;
    if (!ADMIN) return setupProblem("Only an admin can set up the map.");
    if (!setupDue()) return checkSetup();
    SU.busy = true;
    const go = $("#suGo");
    go.disabled = true;
    $("#suBack").disabled = true;
    go.textContent = "Setting up…";
    $("#suMsg").className = "msg";
    $("#suMsg").textContent = "";
    try {
      const walls = DEFAULT_LAYOUT.items.find(i => i.kind === "building"),
        { items, racks } = setupPlan(walls, { ...sz, sample, measured }, Object.keys(RACK_SET)),
        r = await Sync.saveLayout(items, 0);
      if (r.conflict) {
        // Another admin saved a floor plan first: theirs shows (the listener brings it), nothing of this is saved.
        SU.busy = false;
        SU.aside = true; // until their floor plan arrives (it closes this for good)
        hideSetup();
        toast("Another admin has set up the map. Their floor plan is showing.");
        return;
      }
      // The company: only what was changed here (standard 7).
      const name = cleanName($("#suName").value),
        ch = {};
      // The box follows another admin's newer name while nothing is typed in it (setupFollows), so the name it started
      // with isn't put back over theirs (standard 7).
      if (name !== COMPANY.name) ch.name = name;
      if (SU.theme && SU.theme !== COMPANY.theme) ch.theme = SU.theme;
      if (SU.logo && SU.logo !== COMPANY.logo) ch.logo = SU.logo;
      if (SU.noLogo && COMPANY.logo) ch.logo = null;
      // What you track: only when the boxes were changed here (they follow another admin's save until then).
      if (
        $("#suTrack").dataset.base !== JSON.stringify(readTrack($("#suTrack"))) &&
        !sameFields(fields, COMPANY.fields)
      )
        ch.fields = fields;
      if (Object.keys(ch).length) {
        Sync.saveCompany(ch);
        showCompany({ ...COMPANY, ...ch });
      }
      // As a save in Edit floor plan ends: the plan shown, the new racks' letters given and their setup saved.
      setSaved({ items, rev: r.rev, by: Sync.me(), at: Date.now(), prev: null });
      $("#editPlan").disabled = false;
      useSaved({ items });
      giveRackLetters(LAYOUT, racks);
      usePlan(LAYOUT);
      persist();
      setDV(DV + 1);
      hideSetup();
      renderOverview();
      renderLabels();
      setBeforeEdit(ITEMS_L);
      Editor.start(SAVED);
      toast(
        sample
          ? "Map set up with the sample warehouse. Change it, then Save."
          : "Map set up. Add racks, shelves and docks, then Save.",
      );
    } catch (err) {
      if (!(err && /offline/.test(err.message))) console.error(err);
      setupProblem(
        navigator.onLine === false
          ? "You're offline. Connect to the internet to set up the map; what you chose here stays."
          : "The map couldn't be set up. Check the connection and press Set up the map again.",
      );
    } finally {
      SU.busy = false;
      go.disabled = false;
      $("#suBack").disabled = false;
      go.textContent = SU.step === SU_STEPS ? "Set up the map" : "Next ›";
    }
  });
}
