// Download everything (admins, Settings): one .zip with everything in this copy's database. Loaded only when the
// button is pressed (src/app/data/download.js). No page and no Firebase here, so it is unit-tested (tests/unit/).
// - warehouse.xlsx: for people to read (Items, Shipped, History, People, Space).
// - data.json: an exact copy of every document, for putting the data back later.
// Firestore's own nightly backup is separate and set up in the Google Cloud console (docs/go-live-checklist.md, ADR 0017).
import { zip } from "./xlsx.js";

// Every collection and every meta document firestore.rules lets anyone read. tests/unit/ compares these lists
// with the rules, so a new collection or meta document can't be left out of the file without a test failing.
export const BACKUP_COLLECTIONS = ["items", "deleted", "allowed", "boxes", "customers", "views", "requests", "shipments", "charges", "bills", "sent", "plans", "trips"];
// Collections under those that nothing else can make again: what a driver pressed, and a trip's staff part (DR:1).
export const BACKUP_UNDER = { trips: ["marks", "staff"] };
export const BACKUP_META = ["racks", "printed", "picklist", "counts", "seq", "migrated", "cleanup", "layout", "company", "alerts", "billing", "trucks", "holds", "restored"];
export const BACKUP_FORMAT = "warehouse-backup";
export const BACKUP_VERSION = 1;

// data: { items: { id: fields }, deleted, allowed, boxes, meta: { racks: fields, … } }, as src/sync.js reads it
// (database times already written as { $timestamp: "…Z" }). about: { project, madeAt (ms), madeBy (email) }.
export function backupJson(data, about) {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    project: about.project,
    madeAt: new Date(about.madeAt).toISOString(),
    madeBy: about.madeBy,
    counts: Object.fromEntries([...BACKUP_COLLECTIONS, "meta"].map(c => [c, Object.keys(data[c] || {}).length])),
    collections: Object.fromEntries([...BACKUP_COLLECTIONS, "meta"].map(c => [c, data[c] || {}])),
  });
}

// The file's name: warehouse-backup-2026-12-15.zip (the phone's own date).
export function backupName(ms) {
  const d = new Date(ms),
    p = n => String(n).padStart(2, "0");
  return `warehouse-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.zip`;
}

// The .zip: the Excel file's bytes and data.json's text.
export const backupZip = (xlsxBytes, json) => zip([
  ["warehouse.xlsx", xlsxBytes],
  ["data.json", new TextEncoder().encode(json)],
]);
