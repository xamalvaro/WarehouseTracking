// Everything the app saves in the browser of a phone or computer, and what Sign out does with it (ADR 0034). Something
// new fails here until it has a line, so nobody's work stays behind for the next person because it was forgotten.
// Not in the list, because they aren't saved by name: the database's own copy (deleted on sign out, checked in
// tests/e2e/sign-out.mjs) and the app's files kept for no signal (kept).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { srcFiles } from "../app-source.mjs";
import { finishSignOut, FLAG } from "../../src/signout.js";

const CLEAR = "clear on sign out", KEEP = "keep",
  UNSENT = "keep until sent"; // work the database hasn't answered: lost only when the person chooses (standard 45)
// A name ending in - or : goes on with whose it is (an id or an email).
const SAVED = {
  "wm-local-v1": CLEAR, "wm-sync-": CLEAR, "wm-views-": CLEAR, "wm-ok-": CLEAR, "wm-had-": CLEAR, "wm-import-": CLEAR,
  "ns-lastlink": CLEAR, "ns-recent": CLEAR, "ns-truck": CLEAR, "ns-truck-stops": CLEAR, "ns-truck-loads": CLEAR,
  "wm-wipe": CLEAR, // sign out's own note, gone when it finishes
  "wm-ships-": UNSENT, "ns-truck-saves": UNSENT,
  // The device's own choices, and what it has already shown.
  "ns-theme": KEEP, "ns-mytheme": KEEP, "ns-cotheme": KEEP, "ns-motion": KEEP, "ns-text": KEEP, "ns-tilt": KEEP,
  "ns-truck-look": KEEP, "ns-hint": KEEP, "wm-tour:": KEEP, "wm-news": KEEP, "wm-sck-": KEEP,
  // Label and slip numbers set aside for this device, and error reports not yet sent (no screen data).
  "wm-codes-": KEEP, "wm-slips-": KEEP, "wm-errors": KEEP,
  "wm-driver:": KEEP, // the driver's page, which has no sign-in
  // Kept only until the tab closes (sessionStorage).
  "wm-name-": KEEP, "wm-refused": KEEP, "wm-company": KEEP, "wm-contact": KEEP, "wm-demo-seen": KEEP, "wm-demo-lastmonth": KEEP,
  "wm-copy-left": KEEP, "wm-switch-failed": KEEP,
};
// A save whose name is handed in by its caller: the callers' names are read instead.
const HANDED_IN = ["src/app/base/company-now.js", "src/signout.js"];

const root = new URL("../../", import.meta.url);
const read = f => readFileSync(new URL(f, root), "utf8");
// The offline helpers (sw-template.js) name only the app's file stores.
const files = [...srcFiles().filter(f => !f.endsWith("sw-template.js")), "index.html", ...readdirSync(new URL("public/", root)).filter(f => f.endsWith(".html")).map(f => "public/" + f)];
const NAME = /(["'`])((?:wm|ns)-[\w:.-]*)/g;

test("everything the app saves on a device is listed as cleared or kept on sign out", () => {
  const all = files.map(read).join("\n");
  const found = new Set([...all.matchAll(NAME)].map(m => m[2]));
  assert.deepEqual([...found].filter(n => !SAVED[n]), [], "saved on a device but not listed in SAVED (clear it in src/signout.js, or keep it)");
  assert.deepEqual(Object.keys(SAVED).filter(n => !found.has(n)), [], "listed in SAVED but nothing uses it");
  // A name held in a variable must be one of the names above, so a save can't slip past by being called something else.
  for (const f of files) {
    const text = read(f);
    for (const [, arg] of text.matchAll(/(?:(?:local|session)Storage\.setItem|\bstore\.set)\(\s*([^,]+),/g)) {
      if (/^["'`](wm|ns)-/.test(arg) || (arg === "k" && HANDED_IN.includes(f))) continue;
      const id = arg.match(/^[A-Za-z_]\w*/)?.[0];
      const named = t => new RegExp(`\\b${id}\\b\\s*(=|\\([^)]*\\)\\s*\\{)[^;]*?["'\`](wm|ns)-`).test(t);
      // Its own file first: two files can use one variable name for different things.
      const own = new RegExp(`\\b${id}\\b\\s*(=|\\([^)]*\\)\\s*\\{)`).test(text);
      assert.ok(id && (own ? named(text) : named(all)), `${f} saves under ${arg}: give it a name starting wm- or ns- and list it in SAVED`);
    }
  }
});

// The list is held to what Sign out really does, so a line can't say "clear" while the thing stays.
test("Sign out removes what is listed as cleared and leaves the rest", async () => {
  const storage = at => ({ getItem: k => at[k] ?? null, setItem: (k, v) => { at[k] = String(v); }, removeItem: k => { delete at[k]; } });
  const full = name => (/[-:]$/.test(name) ? name + "demo-u1" : name);
  const local = {};
  for (const name of Object.keys(SAVED)) local[full(name)] = "{}";
  local[FLAG] = JSON.stringify({ how: "", uid: "u1" });
  // Object.keys(localStorage) lists the saved names, as in a browser.
  globalThis.localStorage = new Proxy(local, { get: (at, k) => storage(at)[k] });
  globalThis.sessionStorage = storage({});
  await finishSignOut(null, () => {});
  for (const [name, mark] of Object.entries(SAVED)) assert.equal(full(name) in local, mark !== CLEAR, `${name} is listed as "${mark}"`);
});
