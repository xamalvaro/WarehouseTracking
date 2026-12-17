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
// model.js and the files it imports.
const SHARED = ["model.js", "storage.js", "space.js", "layout.js", "racks.js", "copy.js"];

rmSync(ROOT + "functions/shared", { recursive: true, force: true });
mkdirSync(ROOT + "functions/shared");
for (const f of SHARED) cpSync(ROOT + "src/" + f, ROOT + "functions/shared/" + f);
if (!existsSync(ROOT + "functions/node_modules")) execSync("npm ci", { cwd: ROOT + "functions", stdio: "inherit" });
if (process.argv.includes("--test")) {
  writeFileSync(ROOT + "functions/.env.local", "RESEND_API_URL=http://127.0.0.1:9199\n");
  writeFileSync(ROOT + "functions/.secret.local", "RESEND_API_KEY=test-key\n");
}
