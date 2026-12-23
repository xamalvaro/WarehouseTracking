// Today's activity: its card on the overview and its pop-up.
import { todayActivity, countWords } from "../../today.js";
import * as Sync from "../../sync.js";
import { ME, $, esc, RM, plural } from "../base/dom.js";
import { itemName, typeName } from "../base/items.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { renderOverview } from "./overview.js";
import { st } from "../base/state.js";
import { goToItem } from "../items/search.js";
import { whereText } from "../base/places.js";
import { openDlg, closeDlg } from "../base/dialogs.js";

// Everything moved, added or shipped today, grouped by who did it (src/today.js), from what every item already carries:
// no reads of its own. Opened from the Recently moved card; drawn again when a change arrives from another phone
// (the row that had the cursor keeps it). A row for an item still in the warehouse opens it, as search does.
function openToday() {
  openDlg("today");
  renderToday();
}
export const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function todayLine(e) {
  const to = esc(e.to || ""),
    from = esc(e.from || "");
  if (e.kind === "shipped") return `Shipped${from ? ` from ${from}` : ""}`;
  if (e.kind === "added")
    return e.how === "import"
      ? `Imported${to && e.to !== "Needs a spot" ? ` to ${to}` : " · needs a spot"}`
      : `Added${to ? (e.to === "Needs a spot" ? " · needs a spot" : ` to ${to}`) : ""}`;
  return `Moved to <b>${to}</b>${from ? ` from ${from}` : ""}${e.how === "scan" ? " · scanned" : ""}`;
}
export function renderToday() {
  const all = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot, ...SHIPPED],
    A = todayActivity(all, { where: whereText, you: { email: Sync.email(), name: ME() } }),
    had = document.activeElement?.closest?.("#todayBody [data-tkey]")?.dataset.tkey,
    day = new Date().toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  let h = `<p class="tsub" id="todaySum">${esc(day)} · ${A.total.all ? `${countWords(A.total)} by ${plural(A.people.length, "person", "people")}` : "nothing moved, added or shipped yet"}</p>`;
  if (A.people.length)
    h +=
      `<ul class="ctlist todaylist">` +
      A.people
        .map(
          p =>
            `<li class="cthead"><span class="twho">${esc(p.who)}</span><span class="tcount">${countWords(p)}</span></li>` +
            p.events
              .map(e => {
                const it = findAny(e.id),
                  name = it ? `<b>${esc(itemName(it))}</b> · ${esc(typeName(it))}` : "<b>An item since deleted</b>",
                  body = `<span class="tkind t-${e.kind}">${e.kind === "moved" ? "Moved" : e.kind === "added" ? "Added" : "Shipped"}</span><span class="tbody">${name}<small>${todayLine(e)} · ${clock(e.t)}</small></span>`,
                  key = esc(`${e.id}:${e.kind}:${e.t}`),
                  open = it && !it.shippedAt;
                return open
                  ? `<li class="trow"><button type="button" data-tkey="${key}" data-titem="${esc(e.id)}">${body}</button></li>`
                  : `<li class="trow" data-tkey="${key}">${body}</li>`;
              })
              .join(""),
        )
        .join("") +
      `</ul>`;
  else h += `<p class="legend">Moves, new items and shipping show here as they happen, by whoever did them.</p>`;
  $("#todayBody").innerHTML = h;
  if (had) $(`#todayBody button[data-tkey="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTodayCard() {
  $("#todayOpen").addEventListener("click", openToday);
  // Show all / Show fewer under Needs attention, and the need attention tile (QA 2): the tile opens the whole list and
  // brings the card into view.
  $("#attnMore").addEventListener("click", () => {
    st.attnAll = !st.attnAll;
    renderOverview();
  });
  $("#tiles").addEventListener("click", e => {
    if (!e.target.closest("#attnTile")) return;
    st.attnAll = true;
    renderOverview();
    // Its heading clear of the header, which is taller on a phone (two rows).
    $("#attnCard").style.scrollMarginTop = $(".top").offsetHeight + 12 + "px";
    $("#attnCard").scrollIntoView({ block: "start", behavior: RM.matches ? "auto" : "smooth" });
  });
  $("#today").addEventListener("click", e => {
    const b = e.target.closest("[data-titem]");
    if (!b) return;
    closeDlg("today");
    goToItem(b.dataset.titem);
  });
}
