// End-to-end checks of the built app (npm run build:emu) against the Firebase emulators, in a real browser.
// Two people on two devices at once, scanning, offline use, installing, and the layout on desktop and phones.
// Run with:  npm run test:e2e      (first time on a computer: npx playwright install chromium)
// Add --mutate=<name> to break one thing on purpose and see the checks catch it.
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
for (const part of PARTS) await import(`./e2e/${part}.mjs`);

await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
