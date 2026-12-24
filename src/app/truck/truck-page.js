// The truck page (TP:3): what on the pick list fits in a truck, what doesn't and why, and the order to load it in.
import "../../truck.css";
import { TRUCKS, LIMITS, goodTruck, packTruck, trucksNeeded } from "../../packer.js";
import { goodWeight, onHold } from "../../model.js";
import { $, esc, plural, toast } from "../base/dom.js";
import { dlgClosed, openDlg, closeDlg } from "../base/dialogs.js";
import { findAny } from "../base/item-lists.js";
import { goToItem } from "../items/search.js";
import { PL } from "../lists/pick-list.js";
import { colored, flatView } from "./flat-view.js";
import { close3dTruck, leaveLook, renderLook, show3dTruck, wants3d, wireLook } from "./look-3d.js";
import { emptyWords, leftHtml, nameHtml, sizeWords } from "./left-out.js";

// It covers the pick list, which stays open underneath as it was. Nothing here is saved to the database: the plan is
// worked out again from the pick list each time something changes, on this phone or another; the truck last chosen and
// the sizes typed for it are kept on this phone.
const TK = { truck: "box26", sizes: {}, picked: null, open: new Set(), key: "", plan: null };
const KEEP = "ns-truck",
  SIZE_KEYS = Object.keys(LIMITS),
  SIZE_NAMES = {
    l: "Inside length",
    w: "Inside width",
    h: "Inside height",
    doorW: "Door width",
    doorH: "Door height",
    maxLbs: "Weight limit",
  };

const truckNow = () => ({ ...TRUCKS[TK.truck], ...TK.sizes[TK.truck] });
function keep() {
  try {
    localStorage.setItem(KEEP, JSON.stringify({ truck: TK.truck, sizes: TK.sizes }));
  } catch (e) {} // private mode: this visit only
}
function loadKept() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(KEEP) || "null");
  } catch (e) {}
  if (d && Object.hasOwn(TRUCKS, d.truck)) TK.truck = d.truck;
  for (const id of Object.keys(TRUCKS)) {
    const s = d?.sizes?.[id];
    if (s && goodTruck(s)) TK.sizes[id] = Object.fromEntries(SIZE_KEYS.map(k => [k, s[k]]));
  }
}

// The plan for what is on the pick list now. Worked out again only when an item's size or weight, the list or the truck
// changed: other changes on the map draw this page again too.
function planNow() {
  const its = [...new Set(PL.ids)].map(findAny).filter(it => it && !it.shippedAt),
    held = its.filter(onHold),
    truck = truckNow(),
    items = its
      .filter(it => !onHold(it))
      .map(it => ({ id: it.id, l: it.l, w: it.w, h: it.h, ...(goodWeight(it.weight) ? { weight: it.weight } : {}) })),
    key = JSON.stringify([truck, items]);
  if (key !== TK.key) {
    const plan = packTruck({ truck, items });
    TK.plan = { ...plan, trucks: plan.left.length ? trucksNeeded({ truck, items }) : 1 };
    TK.key = key;
  }
  const { placed, left, totals, trucks } = TK.plan;
  return {
    truck,
    held,
    totals,
    trucks,
    count: its.length,
    loads: colored(placed, id => findAny(id).type),
    left: left.map(x => ({ it: findAny(x.id), why: x.why })),
  };
}

export const truckShown = () => !$("#truck").hidden;
// Only what changed is written, so a tap or the cursor on the rest isn't lost when another phone's change arrives.
function put(sel, h) {
  const el = $(sel);
  if (el.shown !== h) el.innerHTML = el.shown = h;
}
export function renderTruck() {
  const P = planNow(),
    { truck, totals, loads, left, held } = P,
    out = left.length + held.length,
    a = document.activeElement,
    // The button with the cursor, to find it again once its list is drawn again.
    on = a?.closest?.("#tkOrder [data-tload], #tkLeft [data-tshow]"),
    was = on && {
      row: on.dataset.tload,
      group: on.dataset.tshow,
      k: [...$("#tkOrder").children].indexOf(on.parentElement),
    };
  if (!loads.some(p => p.id === TK.picked)) TK.picked = null;
  $("#tkSub").textContent = `From the pick list · ${plural(P.count, "item", "items")}`;
  for (const b of $("#tkTrucks").children) b.setAttribute("aria-pressed", String(b.dataset.truck === TK.truck));
  put(
    "#tkTiles",
    `<div><b>${loads.length}<i> of ${P.count}</i></b> <span>${P.count === 1 ? "item fits" : "items fit"}</span></div><div><b>${Math.round(totals.floorPct)}%</b> <span>floor used</span></div><div><b>${totals.lbs.toLocaleString("en-US")}</b> <span>lbs of ${truck.maxLbs.toLocaleString("en-US")}</span></div>`,
  );
  $("#tkBar").style.width = `${Math.min(100, (100 * totals.lbs) / truck.maxLbs).toFixed(1)}%`;
  $("#tkNoWt").hidden = !totals.noWeight;
  $("#tkNoWt").textContent =
    `${plural(totals.noWeight, "item has", "items have")} no weight entered, so the real total is higher.`;
  $("#tkOut").hidden = !out;
  $("#tkOutN").textContent = out;
  put("#tkLeft", leftHtml({ left, held, truck, trucks: P.trucks, open: TK.open }));
  $("#tkLoad").hidden = !loads.length;
  put(
    "#tkOrder",
    loads
      .map((p, k) => {
        const it = findAny(p.id),
          sel = p.id === TK.picked;
        return `<li${sel ? ` class="here"` : ""}><button type="button" data-tload="${esc(p.id)}" aria-pressed="${sel}"><u style="background:${p.c}">${k + 1}</u><span>${nameHtml(it)}<small>${sizeWords(it)}</small></span></button></li>`;
      })
      .join(""),
  );
  if (was && !on.isConnected) {
    const rows = $("#tkOrder").children,
      to = was.group
        ? $(`#tkLeft [data-tshow="${was.group}"]`)
        : $(`#tkOrder [data-tload="${CSS.escape(was.row)}"]`) || rows[Math.min(was.k, rows.length - 1)]?.firstChild;
    (to || $("#truck .dclose")).focus({ preventScroll: true });
  }
  renderDrawing(P);
  renderPicked(loads);
}
// The drawing, at the size of the space it has: again when that changes (the window, a phone turned, Truck size opened).
const TALL = matchMedia("(max-width: 760px), (max-height: 500px)"); // the page is one column that scrolls (src/truck.css)
const drawAgain = () => truckShown() && renderDrawing(planNow());
function pickItem(id) {
  TK.picked = id;
  renderTruck();
}
function renderDrawing({ truck, loads, left, held }) {
  const in3d = wants3d() && loads.length > 0; // an empty truck says why instead
  // 3D going away by itself (it stopped, the last item shipped) doesn't lose the cursor from its buttons.
  if (!in3d && $("#tk3dBox").contains(document.activeElement)) $("#truck .dclose").focus({ preventScroll: true });
  $("#tkDraw").hidden = in3d;
  $("#tk3dBox").hidden = !in3d;
  renderLook();
  if (in3d)
    return show3dTruck(
      { truck, loads, picked: TK.picked, typeOf: id => findAny(id).type },
      { redraw: drawAgain, onPick: pickItem },
    );
  close3dTruck();
  const host = $("#tkDraw"),
    cs = getComputedStyle(host),
    width = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    height = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  put(
    "#tkDraw",
    loads.length
      ? flatView({ truck, loads, picked: TK.picked, width, height: TALL.matches ? 0 : height })
      : `<p class="tkempty">${esc(emptyWords({ left, held, truck }))}</p>`,
  );
}
// The bar: what the picked item is. Only its words are drawn again, so Open it keeps the cursor.
function renderPicked(loads) {
  const k = loads.findIndex(p => p.id === TK.picked),
    it = k >= 0 && findAny(TK.picked);
  $("#tkBarBox").hidden = !loads.length;
  $("#tkBarBox").classList.toggle("on", !!it);
  if (!it && document.activeElement === $("#tkOpen")) $("#truck .dclose").focus({ preventScroll: true });
  $("#tkOpen").hidden = !it;
  put(
    "#tkWhat",
    it
      ? `${nameHtml(it)}<small>${it.customer ? `${esc(it.customer)} · ` : ""}${sizeWords(it)}</small><small>Loads ${k + 1} of ${loads.length}</small>`
      : `<small>Tap an item in the drawing or the list to see what it is.</small>`,
  );
}

export function openTruck() {
  TK.picked = null;
  TK.open.clear();
  sizeForm(false);
  openDlg("truck"); // before the pick list goes out of reach, so Close knows where the cursor was
  $("#pick").inert = true;
  $("#truck").scrollTop = $("#tkSide").scrollTop = 0;
  renderTruck();
}

// ---------- Truck size ----------
const sizeBox = k => $(`#tkSize [name="${k}"]`);
function fillSizes() {
  const t = truckNow();
  for (const k of SIZE_KEYS) {
    sizeBox(k).value = t[k];
    sizeBox(k).removeAttribute("aria-invalid");
  }
  $("#tkSizeH").textContent = `${t.name} size`;
  sayOfSize("");
}
function sayOfSize(words, bad) {
  $("#tkSizeMsg").className = `msg${bad ? " bad" : ""}`;
  $("#tkSizeMsg").textContent = words;
}
function sizeForm(on) {
  $("#tkSize").hidden = !on;
  $("#tkSizeBtn").setAttribute("aria-expanded", String(on));
  if (on) fillSizes();
}
function saveSizes() {
  const s = Object.fromEntries(SIZE_KEYS.map(k => [k, sizeBox(k).value.trim() ? +sizeBox(k).value : NaN])),
    bad = SIZE_KEYS.filter(k => !(Number.isInteger(s[k]) && s[k] >= LIMITS[k][0] && s[k] <= LIMITS[k][1])),
    door = bad.length ? [] : [s.doorW > s.w && "doorW", s.doorH > s.h && "doorH"].filter(Boolean);
  for (const k of SIZE_KEYS)
    if (bad.includes(k) || door.includes(k)) sizeBox(k).setAttribute("aria-invalid", "true");
    else sizeBox(k).removeAttribute("aria-invalid");
  if (!goodTruck(s)) {
    const [k] = bad,
      n = v => v.toLocaleString("en-US");
    return sayOfSize(
      k
        ? `${SIZE_NAMES[k]}: whole ${k === "maxLbs" ? "pounds" : "inches"} from ${n(LIMITS[k][0])} to ${n(LIMITS[k][1])}.`
        : `The door can't be ${door[0] === "doorW" ? "wider" : "taller"} than the inside of the truck.`,
      true,
    );
  }
  TK.sizes[TK.truck] = s;
  keep();
  sizeForm(false);
  $("#tkSizeBtn").focus({ preventScroll: true });
  renderTruck();
  toast("Truck size saved on this phone.");
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireTruck() {
  loadKept();
  dlgClosed.truck = () => {
    leaveLook();
    $("#pick").inert = false;
    // The pick list may have been drawn again meanwhile, its Plan truck button with it (or gone: nothing left to pick).
    ($('#pickBody [data-pk="truck"]') || $("#pick .dclose")).focus({ preventScroll: true });
  };
  $("#truck").addEventListener("click", e => {
    const b = e.target.closest("[data-truck], [data-tload], [data-tshow]");
    if (!b) return;
    if (b.dataset.truck) {
      if (b.dataset.truck === TK.truck) return;
      TK.truck = b.dataset.truck;
      keep();
      if (!$("#tkSize").hidden) fillSizes();
    } else if (b.dataset.tload) TK.picked = b.dataset.tload;
    else if (!TK.open.delete(b.dataset.tshow)) TK.open.add(b.dataset.tshow);
    renderTruck();
  });
  $("#tkOpen").addEventListener("click", () => {
    const id = TK.picked;
    closeDlg("truck");
    closeDlg("pick");
    goToItem(id);
  });
  $("#tkSizeBtn").addEventListener("click", () => sizeForm($("#tkSize").hidden));
  $("#tkSize").addEventListener("submit", e => {
    e.preventDefault();
    saveSizes();
  });
  $("#tkUsual").addEventListener("click", () => {
    delete TK.sizes[TK.truck];
    keep();
    fillSizes();
    sayOfSize("Back to the usual size.");
    renderTruck();
  });
  // Esc with Truck size open closes only that. Heard before the page's own Esc, which closes the truck page.
  addEventListener(
    "keydown",
    e => {
      if (e.key !== "Escape" || !truckShown() || $("#tkSize").hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      sizeForm(false);
      $("#tkSizeBtn").focus({ preventScroll: true });
    },
    true,
  );
  wireLook(drawAgain);
  new ResizeObserver(drawAgain).observe($("#tkDraw"));
}
