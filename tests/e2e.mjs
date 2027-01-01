// End-to-end checks of the built app (npm run build:emu) against the Firebase emulators, in a real browser.
// Two people on two devices at once, scanning, offline use, installing, and the layout on desktop and phones.
// Run with:  npm run test:e2e      (first time on a computer: npx playwright install chromium)
// Add --mutate=<name> to break one thing on purpose and see the checks catch it.
// To re-check a fix without the whole run, name the parts: PARTS=sign-out,bills npm run test:e2e (in PowerShell,
// $env:PARTS="sign-out,bills" first, and Remove-Item Env:PARTS after). "start" and "last" always run. Only a full run
// counts before a merge.
//
// The checks are in tests/e2e/, a file per area. They run one after the other, in this order, on one database and with
// the same two people signed in: a part can count on what the parts before it left. A new area gets its own file and a
// line here, before "last".
import { browser, server, pass, fail } from "./e2e/tools.mjs";

const PARTS = [
  "start",
  "two-people",
  "look",
  "rack-limits",
  "edit-floor-plan",
  "on-the-floor",
  "floor-other",
  "measured-plan",
  "past-end-floor-view",
  "free-floor",
  "shelves",
  "shelf-space",
  "lists-pins",
  "import",
  "company-people",
  "sign-out",
  "customers",
  "offline-install",
  "layout-screens",
  "settings",
  "bays-fields",
  "bills",
  "tours-errors",
  "refused-saves",
  "last",
];
// The earlier parts a part counts on, added to a run that names it. One that fails alone but not in a full run is
// missing here.
const NEEDS = {
  "rack-limits": ["two-people"],
  "edit-floor-plan": ["two-people"],
  "measured-plan": ["two-people", "edit-floor-plan"],
  "import": ["lists-pins"],
};
const named = (process.env.PARTS || "").split(",").map(p => p.trim()).filter(Boolean);
const unknown = named.filter(p => !PARTS.includes(p));
if (unknown.length) {
  console.error(`No part called ${unknown.join(", ")}. The parts: ${PARTS.join(", ")}`);
  await browser.close(); server.close();
  process.exit(2);
}
const wanted = ["start", "last", ...named, ...named.flatMap(p => NEEDS[p] || [])];
const run = named.length ? PARTS.filter(p => wanted.includes(p)) : PARTS;
const only = named.length ? `Only ${run.join(", ")} (and any part they build on): not the full run.` : "";
if (only) console.log(only);
for (const part of run) await import(`./e2e/${part}.mjs`);

await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed${only ? `\n${only}` : ""}`);
process.exit(fail ? 1 : 0);
