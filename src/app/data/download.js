// Export to Excel and Download everything.
import * as Sync from "../../sync.js";
import { SLOTS, fieldBoxes, fieldValue } from "../../fields.js";
import { goodWeight } from "../../model.js";
import { onHold, holdWhy } from "../base/holds.js";
import { $, plural, toast } from "../base/dom.js";
import { RK, FC, isShelf, faceOfItem } from "../base/racks-drawn.js";
import { TYPES, SIZEN, sizeOf, along, levelOf, needsAttn } from "../base/items.js";
import { ITEMS, LOST, needsSpot, FLOOR_LOADS } from "../base/item-lists.js";
import { spaceNow } from "../map/overview.js";
import { secOf, whereText } from "../base/places.js";
import { ADMIN } from "./from-server.js";
import { storageRows } from "../lists/storage-report.js";
import { holdWhat, damageWhat } from "../items/item-details.js";
import { flagWhat } from "../items/flag.js";
import { pinnedOf } from "../base/floor-places.js";
import { PIN_WORDS } from "../map/pins.js";
import { COMPANY } from "../base/company-now.js";

// Export to Excel (BA:2b): a real .xlsx with an Items sheet and a Space sheet. The file maker (src/export.js) is
// loaded only now; the service worker keeps it like every built file, so this works offline too.
// One row of the Items (or Shipped) sheet. A shipped item's Where is where it left from, as its history says.
function exportRow(it) {
  const shipped = !!it.shippedAt,
    F = it.rack && !shipped ? faceOfItem(it) : null,
    lv = it.rack && !shipped ? levelOf(it) : null,
    t = TYPES[it.type],
    shipFrom = shipped ? ((it.hist || []).filter(h => h.how === "ship").pop() || {}).from || "" : "";
  return {
    customer: it.customer || "",
    job: it.job,
    po: it.po === "None" ? "" : it.po, // older items may have the word saved; it means no PO
    itemNo: it.itemNo || "",
    ...Object.fromEntries(SLOTS.map(k => [k, fieldValue(it, k)])), // the company's own fields (What you track)
    label: it.code,
    type: t.name,
    size: t.sized ? SIZEN[sizeOf(it)] : "",
    l: it.l,
    w: it.w,
    h: it.h,
    weight: goodWeight(it.weight) ? it.weight : null,
    // On a shelf (BA:6): no aisle; its section is the unit its label names (BA:6b); where says "Shelf 1, level 2".
    aisle: F && !isShelf(F) ? FC(F).letter : "",
    level: lv ? lv.name : "",
    section: F && !(isShelf(F) && it.at + along(it) > RK(it.rack).len) ? secOf(it) : null,
    where: shipped ? shipFrom : whereText(it),
    // On the floor – other with a pin (FP:2): Yes; blank otherwise.
    onMap: !shipped && pinnedOf(it) ? "Yes" : "",
    attention: !shipped && needsAttn(it) ? "Yes" : "",
    damaged: it.damage || "",
    hold: onHold(it) ? holdWhy(it) : "",
    notes: it.note || "",
    by: it.by || "",
    movedAt: it.t || null,
    addedAt: it.addedAt || null,
    shippedAt: it.shippedAt || null,
    dock: it.dock || "",
  };
}
// Hands the person a file: the phone's own download.
export function saveFile(bytes, type, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
async function excelExport() {
  const items = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot].map(exportRow);
  const btn = $("#xlsxBtn");
  btn.disabled = true;
  try {
    const { workbook } = await import("../../export.js");
    const d = new Date(),
      p = n => String(n).padStart(2, "0");
    saveFile(
      workbook(items, spaceNow(), storageRows(), fieldBoxes(COMPANY.fields)),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      `warehouse-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`,
    );
  } catch (e) {
    console.error(e);
    toast("The Excel file couldn't be made. Try again.");
  } finally {
    btn.disabled = false;
  }
}
// Download everything (admins): a .zip with an Excel file to read (src/export.js) and data.json, an exact copy of every
// document read fresh from the database (Sync.readEverything), for putting the data back later (src/backup.js).
// Needs a connection; reads each document once per press. Firestore's nightly backup is separate (ADR 0017).
// One History row per history entry, in the words the item's History uses (histHtml).
function historyWhat(h) {
  if (h.how === "details") return `Details changed${h.what ? `: ${h.what}` : ""}`;
  if (h.how === "import") return "Imported";
  if (h.how === "seen") return `Still here, ${h.what || ""}`;
  if (h.how === "pin") return PIN_WORDS[h.what] || "Pin moved";
  if (h.how === "damage") return damageWhat(h);
  if (h.how === "hold") return holdWhat(h);
  if (h.how === "flag") return flagWhat(h);
  if (h.how === "ship") return "Shipped";
  return h.how === "scan" ? "Moved (scanned)" : "Moved";
}
async function downloadEverything() {
  const btn = $("#backupBtn"),
    msg = $("#backupMsg");
  if (!ADMIN) return;
  btn.disabled = true;
  msg.className = "msg";
  msg.textContent = "Making the file…";
  try {
    const [{ everythingWorkbook }, B] = await Promise.all([import("../../export.js"), import("../../backup.js")]);
    const data = await Sync.readEverything(B.BACKUP_COLLECTIONS, B.BACKUP_META, B.BACKUP_UNDER),
      onMap = [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot],
      // Shipped items from the fresh read: the phone keeps only the last 8 days of them, the database 60.
      shipped = Object.entries(data.items)
        .filter(([, d]) => d.shippedAt)
        .map(([id, d]) => ({ ...d, id }))
        .sort((a, b) => b.shippedAt - a.shippedAt),
      history = [...onMap, ...shipped].flatMap(it =>
        (it.hist || []).map(h => ({
          label: it.code,
          customer: it.customer || "",
          job: it.job,
          t: h.t,
          by: h.by,
          what: historyWhat(h),
          from: h.from || "",
          to: h.to || "",
        })),
      ),
      // The shipping record (5B): one row per item shipped, newest first.
      shipments = Object.values(data.shipments || {})
        .sort((a, b) => b.at - a.at)
        .flatMap(sh =>
          (Array.isArray(sh.items) ? sh.items : []).map(r => ({
            ...r,
            at: sh.at,
            dock: sh.dock,
            by: sh.by,
            customer: sh.customer,
            label: r.code,
            type: (TYPES[r.type] || {}).name || r.type || "",
          })),
        ),
      people = Object.entries(data.allowed)
        .map(([email, p]) => ({ email, admin: !!p.admin }))
        .sort((a, b) => (a.email < b.email ? -1 : 1)),
      xlsx = everythingWorkbook({
        items: onMap.map(exportRow),
        shipped: shipped.map(exportRow),
        shipments,
        history,
        people,
        space: spaceNow(),
        boxes: fieldBoxes(COMPANY.fields),
      }),
      now = Date.now(),
      json = B.backupJson(data, { project: Sync.projectId(), madeAt: now, madeBy: Sync.email() });
    saveFile(B.backupZip(xlsx, json), "application/zip", B.backupName(now));
    msg.textContent = `Downloaded: ${plural(Object.keys(data.items).length, "item", "items")} and ${plural(people.length, "person", "people")}.`;
  } catch (e) {
    if (navigator.onLine) console.error(e);
    msg.className = "msg bad";
    msg.textContent = navigator.onLine
      ? "The file couldn't be made. Try again."
      : "Download everything needs an internet connection. Try again once you're online.";
  } finally {
    btn.disabled = false;
  }
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireDownload() {
  $("#xlsxBtn").addEventListener("click", excelExport);
  $("#backupBtn").addEventListener("click", downloadEverything);
}
