// Joins the first-time tours (src/tour.js) to the app, and closes the layer and the menu.
import { initTour, startTour, touring } from "../../tour.js";
import { CLIP_IDS } from "../../clips.js";
import * as Editor from "../../editor.js";
import { COPY } from "../../copy.js";
import { $, esc } from "../base/dom.js";
import { askOpen } from "../items/ask.js";
import { CO, coachEnd } from "../setup/show-me.js";
import { started, ADMIN, roleHeard, SAVED } from "../data/from-server.js";
import { ACCOUNT, acctMenu } from "./account-menu.js";
import { modalOpen, placeSettings, showSettings, leaveSettings, openClip } from "./settings.js";

const covered = () => !$("#settings").hidden || !$("#setup").hidden;

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTours() {
  // ---- First-time tours (TR, src/tour.js) ----
  // It starts by itself once the map is ready and nothing else is open: not over the setup screen, Edit floor plan, a
  // pop-up, Settings, the account menu, the search list, Show me, or the What's new or demo card.
  initTour({
    $,
    esc,
    demo: COPY.demo === true,
    ask: COPY.ask === true,
    admin: () => ADMIN,
    email: () => ACCOUNT.email,
    name: () => {
      // The demo's shared admin is "Demo visitor": a buyer is greeted "Hi there", not "Hi Demo".
      if (COPY.demo) return "";
      const n = (ACCOUNT.name || "").trim().split(/\s+/)[0] || "";
      return n.includes("@") ? "" : n;
    },
    acctMenu: open => ($("#acctMenu").hidden !== !open ? acctMenu(open) : null),
    showSettings: (page, sec) => showSettings(true, page, sec),
    leaveSettings,
    modalOpen,
    coachEnd,
    clipTitle: id => (CLIP_IDS.includes(id) ? $(`#clip-${id}-t`)?.textContent || "" : ""),
    openClip,
    canStart: () =>
      started &&
      roleHeard &&
      !!SAVED &&
      (COPY.builtInPlan || !!SAVED.items) &&
      !Editor.editing() &&
      $("#setup").hidden &&
      $("#settings").hidden &&
      $("#acctMenu").hidden &&
      $("#res").hidden &&
      !askOpen() &&
      !modalOpen() &&
      !CO.ring &&
      !$("#newsCard") &&
      !$("#demoCard"),
  });
  // Help › Tours: the tour again (the admin part on its own, for admins). Settings gets out of the way first.
  $("#tourAll").addEventListener("click", () => {
    leaveSettings();
    startTour("all");
  });
  $("#tourAdmin").addEventListener("click", () => {
    leaveSettings();
    startTour("admin");
  });
  addEventListener("popstate", () => {
    history.scrollRestoration = "auto";
    if (history.state?.settings) showSettings(false, history.state.page || "settings", history.state.sec || null);
    else leaveSettings("popstate");
  });
  // Sign out or Switch account on Settings reloads the page: the next person starts on the map, not on Settings.
  $("#settings").addEventListener(
    "click",
    e => {
      if (e.target.closest("[data-acct]"))
        try {
          history.replaceState(null, "", location.pathname);
        } catch (x) {}
    },
    true,
  );
  addEventListener("resize", () => covered() && placeSettings());
  new ResizeObserver(() => covered() && placeSettings()).observe($(".top"));
  // Esc leaves Settings, unless something on top of it takes Esc first (a pop-up, the search list, a menu). Checked
  // before their own Esc handlers run, so the one that closes a pop-up doesn't also close Settings.
  document.addEventListener(
    "keydown",
    e => {
      // Show me (SU:4) takes Esc first: it ends the ring, Settings stays.
      if (e.key !== "Escape" || $("#settings").hidden || modalOpen() || CO.ring || touring()) return;
      if (!$("#res").hidden || !$("#acctMenu").hidden || !$("#qmenu").hidden) return;
      leaveSettings("button");
    },
    true,
  );
  $("#acct").addEventListener("click", e => {
    e.stopPropagation();
    acctMenu($("#acctMenu").hidden);
  });
  document.addEventListener("click", e => {
    if (!$("#acctMenu").hidden && (!e.target.closest("#acctMenu") || e.target.closest("#acctBuy"))) acctMenu(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#acctMenu").hidden) {
      acctMenu(false);
      $("#acct").focus();
    }
  });
}
