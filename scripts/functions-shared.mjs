// Gets the server part (functions/, ADR 0021) ready to load: copies the app's own calculations it reuses into
// functions/shared/ (never committed), so an email counts Stored too long and Still here? exactly as the map does
// (standard 35), and installs functions/node_modules the first time.
// `npx firebase deploy --only functions` runs this first (firebase.json "predeploy"); so do the tests, with --test,
// which also points the emulator's emails at the tests' stand-in for Resend (functions/.env.local and .secret.local:
// emulator only, never committed or published). Plain Node, so it works the same on Windows.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// model.js and the files it imports; the demo's sample (demo.js, 9C) and the files it imports (billing.js, ourtrucks.js, packer.js and axles.js too); errors.js (reportError); trips.js (driver-alerts.js).
const SHARED = ["ask.js", "model.js", "storage.js", "dates.js", "space.js", "layout.js", "racks.js", "copy.js", "demo.js", "setup.js", "shipments.js", "fields.js", "slip.js", "errors.js", "trips.js", "billing.js", "ourtrucks.js", "packer.js", "axles.js"];

rmSync(ROOT + "functions/shared", { recursive: true, force: true });
mkdirSync(ROOT + "functions/shared");
for (const f of SHARED) cpSync(ROOT + "src/" + f, ROOT + "functions/shared/" + f);
// Which copies are demo copies (functions/index.js): the demo's functions are published to those only.
cpSync(ROOT + "copies.json", ROOT + "functions/shared/copies.json");
if (!existsSync(ROOT + "functions/node_modules")) execSync("npm ci", { cwd: ROOT + "functions", stdio: "inherit" });
if (process.argv.includes("--test")) {
  // DROP_OFF_WAIT_MS: a drop-off is emailed after 3 seconds, not 90 (functions/driver-alerts.js).
  // WM_DEMO_TEST: the emulator's project counts as a demo copy too (functions/index.js), for tests/demo.mjs.
  writeFileSync(ROOT + "functions/.env.local", "RESEND_API_URL=http://127.0.0.1:9199\nWM_DEMO_TEST=1\nDROP_OFF_WAIT_MS=3000\nASK_API_URL=http://127.0.0.1:9198\n");
  writeFileSync(ROOT + "functions/.secret.local", "RESEND_API_KEY=test-key\nASK_API_KEY=test-ask-key\n");
}
