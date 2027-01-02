// The setup checklist card (SU:4).
import { LAYOUT } from "../../floorplan.js";
import { isMeasured, unmeasured } from "../../layout.js";
import { checklist, WATCH } from "../../checklist.js";
import { CLIP_IDS, CLIP_LOOP } from "../../clips.js";
import * as Editor from "../../editor.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { $, esc, RM, PHONE, toast } from "../base/dom.js";
import { ITEMS_L, RACKS, FACES, SHELVES, FC, sizesNow } from "../base/racks-drawn.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS } from "../base/item-lists.js";
import { started, ADMIN, SAVED } from "../data/from-server.js";
import { floorStorages } from "../base/floor-places.js";
import { LB, labShelfFace, labShelves } from "../scan/print-labels.js";
import { lastImport } from "../settings/import-items.js";
import { PEOPLE } from "../settings/people.js";
import { leaveSettings, openClip } from "../settings/settings.js";
import { coachEnd, showMe } from "./show-me.js";

const NARROW = matchMedia("(max-width:1060px)");
// The setup checklist (SU:4): labels printed for it (meta/printed), whether the whole list is open on a narrow screen,
// and whether Settings asked for it after every step was done.
export const SCK = {
  prints: { faces: {}, shelves: {}, floors: {}, docks: 0, importAt: 0 },
  all: false,
  forced: false,
  was: null,
};
// On a new copy (no built-in plan), for admins, once the map is set up: the steps to get the warehouse going, each
// ticked from the data (src/checklist.js). Hide for now and "every step done" are kept on this phone only.
function sckKey(k) {
  return `wm-sck-${k}-${Sync.uid()}`;
}
export function sckFlag(k) {
  try {
    return localStorage.getItem(sckKey(k)) === "1";
  } catch (e) {
    return false;
  }
}
export function sckSet(k, on) {
  try {
    if (on) localStorage.setItem(sckKey(k), "1");
    else localStorage.removeItem(sckKey(k));
  } catch (e) {}
}
// When an item was imported (its first history line), or 0.
function importTime(it) {
  const h = it.hist && it.hist[0];
  return h && h.how === "import" ? h.t || 0 : 0;
}
function shapeName(i) {
  return i.kind === "floor" ? `Floor ${i.code}` : i.name || "A shape";
}
export function sckFacts() {
  const onMap = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot],
    um = unmeasured(ITEMS_L, sizesNow()),
    me = Sync.email().toLowerCase();
  const byName = (a, b) => a.name.localeCompare(b.name, "en", { numeric: true });
  return {
    racks: Object.values(RACKS)
      .sort(byName)
      .map(r => ({
        id: r.id,
        name: r.name,
        depth: r.depth,
        levelsGuess: !!r.levelsGuess,
        // Every side's rack labels printed (a rack with two aisles has two sheets).
        printed: Object.values(FACES).every(f => f.rack !== r.id || !!SCK.prints.faces[f.id]),
      })),
    shelves: Object.values(SHELVES)
      .sort(byName)
      .map(r => ({
        id: r.id,
        name: r.name,
        levelsGuess: !!r.levelsGuess,
        printed: !!SCK.prints.shelves[r.id],
      })),
    measured: isMeasured(ITEMS_L),
    unmeasured: [...um.size, ...um.guess].map(shapeName),
    unmeasuredIds: [...um.size, ...um.guess].map(i => i.id),
    floors: floorStorages().map(f => ({ code: f.code, printed: !!SCK.prints.floors[f.code] })),
    docks: LAYOUT.filter(o => o.kind === "dock").length,
    docksPrinted: SCK.prints.docks,
    others: !PEOPLE || PEOPLE.unknown ? null : PEOPLE.list.filter(p => p.email !== me).length,
    items: {
      count: onMap.length,
      stored: ITEMS.length + FLOOR_LOADS.length, // not LOST: on a rack or shelf this app doesn't know
      needsSpot: needsSpot.length,
      scanned: [...onMap, ...SHIPPED].some(i => (i.hist || []).some(h => h.how === "scan")),
      importAt: Math.max(0, ...onMap.map(importTime)),
      importPrintedAt: SCK.prints.importAt,
    },
  };
}
function sckDue() {
  return started && ADMIN && !COPY.builtInPlan && !!SAVED && !!SAVED.items && !Editor.editing();
}
export function renderChecklist() {
  const box = $("#sck");
  if (!box) return;
  if (!sckDue()) {
    box.hidden = true;
    return;
  }
  // Hidden on this phone (Hide for now, or every step done): nothing to work out.
  // On the demo a buyer sees a finished warehouse: it shows only once asked for in Settings.
  if ((COPY.demo || sckFlag("done") || sckFlag("hide")) && !SCK.forced) {
    box.hidden = true;
    SCK.was = null;
    return;
  }
  const c = checklist(sckFacts());
  // Shown again from Settings: it stays while every step is ticked; once one isn't, it goes away as usual when done.
  if (!c.finished && !COPY.demo) SCK.forced = false;
  // Every step ticked while it was showing here: it goes away for good on this phone (Settings brings it back).
  if (c.finished && !SCK.forced) {
    sckSet("done", true);
    if (SCK.was === false && !box.hidden)
      toast("Setup checklist done: every step is ticked. Settings › Setup checklist shows it again.");
    SCK.was = null;
    box.hidden = true;
    return;
  }
  SCK.was = c.finished;
  const short = NARROW.matches && !SCK.all,
    // On a phone (UI review 1): one line, so the floor plan shows: the bar, "Setup · 7 of 9 done" (a tap opens every
    // step), the next step (with what's left when that's short, so it stays at two lines) and its Show me.
    oneLine = short && PHONE.matches,
    pct = Math.round((c.done / c.total) * 100),
    // Where a step is easiest done (Computer, Printer, Any), and its how-to clip on Help when there is one.
    where = st => `<span class="sckwhere">${st.where}</span>`,
    watch = st =>
      CLIP_IDS.includes(WATCH[st.id])
        ? `<button class="sckwatch" type="button" data-sck-watch="${WATCH[st.id]}" aria-label="Watch how: ${esc(st.title)}"><span aria-hidden="true">▶</span> Watch (${CLIP_LOOP} s)</button>`
        : "",
    row = (st, label) =>
      `<li class="${st.done ? "done" : st === c.next ? "next" : ""}"><span class="tk" aria-hidden="true">${st.done ? "✓" : ""}</span><span class="nm">${label} ${where(st)}<span class="sr">${st.done ? " (done)" : " (not done yet)"}</span><small>${esc(st.words)}</small>${st.note ? `<small>${esc(st.note)}</small>` : ""}${st.done ? "" : watch(st)}</span>${st.done ? "" : `<button class="btn${st === c.next ? " go" : ""}" type="button" data-sck-show="${esc(st.id)}" aria-label="Show me: ${esc(st.title)}">Show me</button>`}</li>`,
    // A stage's name and its "n of m"; its steps follow in their own list.
    stageHead = g =>
      `<h4 class="sckstage"><span>${g.n} · ${esc(g.title)}</span><span class="sckn">${g.done} of ${g.total}</span></h4>`,
    nextStage = c.next && c.stages.find(g => g.steps.includes(c.next)),
    hideBtn = `<button class="btn" type="button" data-sck="hide">Hide for now</button>`,
    html = oneLine
      ? `<div class="sckbar" role="progressbar" aria-label="Setup checklist" aria-valuemin="0" aria-valuemax="${c.total}" aria-valuenow="${c.done}"><i style="width:${pct}%"></i></div>` +
        `<div class="sckone"><h3 id="sckTitle" tabindex="-1"><button class="sckmore" type="button" data-sck="all" aria-expanded="false" aria-label="Setup checklist, ${c.done} of ${c.total} done: show all ${c.total} steps">Setup · ${c.done} of ${c.total} done</button></h3>` +
        (c.next
          ? `<p class="sckwhat">Next: ${esc(c.next.title)}${(c.next.title + c.next.words).length <= 56 ? ` · ${esc(c.next.words)}` : ""}</p><button class="btn go" type="button" data-sck-show="${esc(c.next.id)}" aria-label="Show me: ${esc(c.next.title)}">Show me</button>`
          : `<p class="sckwhat">Every step is done</p>`) +
        `</div>`
      : `<div class="sckh"><h3 id="sckTitle" tabindex="-1">Setup checklist</h3><span class="legend">${c.done} of ${c.total} done</span>${short || NARROW.matches ? "" : hideBtn}</div>` +
        `<div class="sckbar" role="progressbar" aria-label="Setup checklist" aria-valuemin="0" aria-valuemax="${c.total}" aria-valuenow="${c.done}"><i style="width:${pct}%"></i></div>` +
        (short
          ? `${nextStage ? stageHead(nextStage) : ""}<ol>${c.next ? row(c.next, `Next: ${esc(c.next.title)}`) : `<li class="done"><span class="tk" aria-hidden="true">✓</span><span class="nm">Every step is done</span></li>`}</ol><div class="sckfoot"><button class="btn" type="button" data-sck="all" aria-expanded="false">All ${c.total} steps</button>${hideBtn}</div>`
          : c.stages
              .map(g => `${stageHead(g)}<ol>${g.steps.map(st => row(st, esc(st.title))).join("")}</ol>`)
              .join("") +
            (NARROW.matches
              ? `<div class="sckfoot"><button class="btn" type="button" data-sck="all" aria-expanded="true">Only the next step</button>${hideBtn}</div>`
              : `<p class="legend" style="margin:8px 0 0">Each step ticks itself when it's done. Once every step is ticked it goes away; Settings › Setup checklist shows it again.</p>`));
  box.hidden = false;
  box.classList.toggle("sckslim", oneLine);
  if (box.innerHTML === html) return;
  // Redrawn as the data changes: the cursor stays on the button it was on.
  const f = document.activeElement,
    keep = f && box.contains(f) ? f.dataset.sckShow || f.dataset.sck || f.dataset.sckWatch : null;
  box.innerHTML = html;
  if (keep) {
    const b = box.querySelector(`[data-sck-show="${keep}"], [data-sck="${keep}"], [data-sck-watch="${keep}"]`);
    (b || box.querySelector("h3")).focus({ preventScroll: true });
  }
}
// Labels printed (Print labels): on a new copy, noted for the checklist, for everyone (meta/printed). Racks are noted
// by rackPrinted (SU:3a). Only what wasn't noted yet is sent, and a number only when it's bigger.
export function checklistPrinted() {
  if (COPY.builtInPlan || LB.one) return;
  const P = SCK.prints;
  if (LB.what === "rack") {
    const F = FC(LB.face);
    if (F && FACES[F.id] && !P.faces[F.id]) {
      P.faces = { ...P.faces, [F.id]: true };
      Sync.markPrints({ faces: { [F.id]: true } });
    }
  } else if (LB.what === "shelf") {
    const F = labShelfFace();
    if (F && !P.shelves[F.rack]) {
      P.shelves = { ...P.shelves, [F.rack]: true };
      Sync.markPrints({ shelves: { [F.rack]: true } });
    }
  } else if (LB.what === "floor") {
    const add = floorStorages().filter(f => !P.floors[f.code] && f.code && f.code.length <= 40);
    if (add.length) {
      P.floors = { ...P.floors, ...Object.fromEntries(add.map(f => [f.code, true])) };
      Sync.markPrints({ floors: Object.fromEntries(add.map(f => [f.code, true])) });
    }
  } else if (LB.what === "dock") {
    const n = Math.min(9, LAYOUT.filter(o => o.kind === "dock").length);
    if (n > P.docks) {
      P.docks = n;
      Sync.markPrints({ docks: n });
    }
  } else if (LB.what === "all") {
    // Everything at once: one note holding only what wasn't noted yet, with the same limits as each kind alone.
    const faces = Object.keys(FACES).filter(id => !P.faces[id]),
      shelves = labShelves().filter(f => !P.shelves[f.rack]),
      floors = floorStorages().filter(f => !P.floors[f.code] && f.code && f.code.length <= 40),
      docks = Math.min(9, LAYOUT.filter(o => o.kind === "dock").length),
      add = {};
    if (faces.length) add.faces = Object.fromEntries(faces.map(id => [id, true]));
    if (shelves.length) add.shelves = Object.fromEntries(shelves.map(f => [f.rack, true]));
    if (floors.length) add.floors = Object.fromEntries(floors.map(f => [f.code, true]));
    if (docks > P.docks) add.docks = docks;
    if (Object.keys(add).length) {
      P.faces = { ...P.faces, ...add.faces };
      P.shelves = { ...P.shelves, ...add.shelves };
      P.floors = { ...P.floors, ...add.floors };
      if (add.docks) P.docks = add.docks;
      Sync.markPrints(add);
    }
  } else if (LB.what === "import") {
    const t = Math.max(0, ...lastImport().map(importTime));
    if (t > P.importAt) {
      P.importAt = t;
      Sync.markPrints({ importAt: t });
    }
  }
  renderChecklist();
}

// The checklist brought on screen, the cursor on its title (Settings' Show it on the overview, and Show me's last rack).
export function goToChecklist() {
  const box = $("#sck");
  if (box.hidden) return;
  const h = box.querySelector("h3");
  h.scrollIntoView({ block: "center", behavior: RM.matches ? "auto" : "smooth" }); // the title: the card can be taller than the screen
  h.focus({ preventScroll: true });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireChecklistCard() {
  $("#sck").setAttribute("tabindex", "-1");
  NARROW.addEventListener("change", renderChecklist);
  PHONE.addEventListener("change", renderChecklist);
  $("#sck").addEventListener("click", e => {
    const b = e.target.closest("[data-sck], [data-sck-show], [data-sck-watch]");
    if (!b) return;
    if (b.dataset.sckShow) return showMe(b.dataset.sckShow);
    // Watch: Help, at that step's how-to clip, the cursor on its name.
    if (b.dataset.sckWatch) {
      coachEnd();
      return openClip(b.dataset.sckWatch);
    }
    if (b.dataset.sck === "all") {
      SCK.all = !SCK.all;
      renderChecklist();
      $("#sck [data-sck='all']").focus();
      return;
    }
    if (b.dataset.sck === "hide") {
      sckSet("hide", true);
      SCK.forced = false;
      coachEnd();
      renderChecklist();
      toast("Setup checklist hidden on this phone. Settings › Setup checklist shows it again.");
      $("#acct").focus();
    }
  });
  $("#sckShow").addEventListener("click", () => {
    sckSet("hide", false);
    sckSet("done", false);
    SCK.forced = true;
    leaveSettings();
    renderChecklist();
    goToChecklist();
  });
}
