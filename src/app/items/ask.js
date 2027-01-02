// Ask on the map (ADR 0035), only on a copy with it: what it can list, and the pages it points to. The button and its
// panel are src/askpanel.js's, shared with a customer's page.
import { COPY } from "../../copy.js";
import { shippedLately, startAsk } from "../../askpanel.js";
import { cameIn, daysStored, labelWords } from "../../storage.js";
import { shippedWhen, TYPE_WORDS } from "../../shippedlist.js";
import { onFloor } from "../../model.js";
import { fieldBoxes, fieldValue } from "../../fields.js";
import * as Sync from "../../sync.js";
import { onHold } from "../base/holds.js";
import { $, esc, plural } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { ITEMS, LOST, needsSpot, FLOOR_LOADS } from "../base/item-lists.js";
import { placeText } from "../base/places.js";
import { RK } from "../base/racks-drawn.js";
import { COMPANY } from "../base/company-now.js";
import { ADMIN, SAVED } from "../data/from-server.js";
import { openPick } from "../lists/pick-list.js";
import { openCount } from "../lists/count.js";
import { modalOpen, leaveSettings, showSettings } from "../settings/settings.js";
import { st } from "../base/state.js";
import { itemTexts, showRes, toggleFilter } from "./search.js";

const hereRows = () =>
  [...needsSpot, ...LOST, ...FLOOR_LOADS, ...ITEMS].map(i => ({
    id: i.id,
    it: i,
    names: [
      i.customer,
      i.job,
      i.job && `job ${i.job}`,
      i.code,
      labelWords(i.code),
      ...fieldBoxes(COMPANY.fields).map(b => fieldValue(i, b.key)),
    ],
    texts: itemTexts(i),
    customer: i.customer || "",
    type: i.type,
    where: placeText(i),
    // A rack by its own name too: "rack 4" is how people say it, the screen says its aisle.
    places: [placeText(i), i.rack && !onFloor(i) && RK(i.rack)?.name, onFloor(i) && "on the floor storage"].filter(
      Boolean,
    ),
    hold: !!onHold(i),
    damaged: !!i.damage,
    spot: !i.rack && !onFloor(i),
    since: cameIn(i),
  }));
const shippedRows = ships =>
  ships.flatMap(s =>
    s.items.map(i => ({
      it: i,
      names: [s.customer, i.job, i.job && `job ${i.job}`, i.po, i.itemNo, i.code, labelWords(i.code), s.slip],
      texts: [s.by],
      customer: s.customer,
      type: i.type,
      dock: s.dock,
      at: s.at,
      by: s.by,
    })),
  );
const onMap = f => () => {
  leaveSettings();
  f();
};
const layer = (page, button, words) => ({ button, words, go: () => showSettings(true, page) });
const PAGES = {
  items: () => ({
    title: "Ask can't answer that. The search box might.",
    button: "Use the search box",
    go: onMap(() => $("#q").focus()),
  }),
  bills: () =>
    ADMIN
      ? {
          title: "Ask can't answer that. Bills can.",
          ...layer("bills", "Open Bills", "Bills shows every customer's charges for a month."),
        }
      : { words: "It's on Bills, which only admins can open. Ask an admin." },
  trucks: () => ({
    title: "Ask can't answer that. Plan truck can.",
    words: "It's on the pick list: what goes on a truck, its stops and its driver.",
    button: "Open the pick list",
    go: onMap(openPick),
  }),
  pick_list: () => ({
    title: "Ask can't answer that. The pick list can.",
    words: "It shows what's going out next.",
    button: "Open the pick list",
    go: onMap(openPick),
  }),
  requests: () => ({
    title: "Ask can't answer that. The pick list can.",
    words: "What customers asked for is at the top of it.",
    button: "Open the pick list",
    go: onMap(openPick),
  }),
  shipped: () => ({
    title: "Ask can't answer that. Shipped can.",
    ...layer("ship", "Open Shipped", "Shipped has everything that left in the last 2 years, with its packing slips."),
  }),
  storage_report: () => ({
    title: "Ask can't answer that. The storage report can.",
    ...layer("store", "Open the storage report", "It adds up what each customer has here."),
  }),
  space: () => ({
    title: "Ask can't answer that. Empty space can.",
    words: "It shows the free floor and every gap on the racks.",
    button: "Show empty space",
    go: onMap(() => {
      if (!st.filters.has("space")) toggleFilter("space");
      $("#q").value = "";
      showRes();
    }),
  }),
  today: () => ({
    title: "Ask can't answer that. Today's activity can.",
    words: "It lists what came in, moved and shipped today.",
    button: "Open Today's activity",
    go: onMap(() => $("#todayOpen").click()),
  }),
  counts: () => ({
    title: "Ask can't answer that. Count can.",
    words: "It checks a rack or floor against the map.",
    button: "Open Count",
    go: onMap(openCount),
  }),
  settings: () => ({
    title: "Ask can't answer that. Settings might.",
    ...layer(
      "settings",
      "Open Settings",
      ADMIN ? "Company, people, prices and alerts are there." : "An admin can change the rest.",
    ),
  }),
  help: () => ({
    title: "Ask can't answer that. Help can.",
    ...layer("help", "Open Help", "It shows how to do each job in the app."),
  }),
};

let panel = null;
export const askOpen = () => !!panel?.showing();

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireAsk() {
  if (!COPY.ask) return;
  $(".srch").classList.add("hasask");
  panel = startAsk({
    input: $("#q"),
    button: $("#askBtn"),
    names: "a customer, job, PO or label",
    hint: "Ask where something is, how long it's been here, or what shipped.",
    tries: [
      ["What's been here over 90 days?", () => ({ over: 90, longest: true })],
      ["What shipped in the last 7 days?", shippedLately],
      ["What's on hold?", () => ({ only: "hold" })],
    ],
    ask: Sync.askServer,
    here: hereRows,
    shipped: async (from, to) => {
      const got = await Sync.shipmentsBetween(from, to);
      return { rows: shippedRows(got.list), more: got.more };
    },
    tap: (r, list) =>
      list === "here" ? `data-item="${esc(r.id)}"` : `data-shipq="${esc(labelWords(r.it.code || "") || r.it.job)}"`,
    row: (r, list) =>
      list === "here"
        ? `<b>${esc(itemName(r.it))}</b> · ${esc(typeName(r.it))}<small>${esc(r.where)}${r.since === null ? "" : ` · here ${plural(daysStored(r.since), "day", "days")}`}${r.hold ? " · on hold" : ""}${r.damaged ? " · damaged on arrival" : ""}</small>`
        : `<b>${esc([r.customer, r.it.job].filter(Boolean).join(" · "))}</b> · ${esc(TYPE_WORDS[r.type] || r.type)}<small>Shipped ${esc(shippedWhen(r.at))} from Dock ${esc(r.dock)}${r.by ? ` · ${esc(r.by)}` : ""}</small>`,
    cant: () => (COPY.builtInPlan || SAVED.items ? "" : "The map is still loading. Try again in a minute."),
    page: p => PAGES[p]?.() || null,
    onOpen: () => ($("#res").hidden = true),
    busy: modalOpen,
  });
  // The search box and its list take the panel's place.
  $("#q").addEventListener("focus", () => panel.close());
}
