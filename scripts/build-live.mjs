// Builds the site for the live map, and refuses to when the Firebase settings are missing or wrong, so a
// "Settings missing" site can never be published (architecture survey T3).
// `npx firebase deploy` runs this first (firebase.json "predeploy"), so deploying always builds, from the files as they are now.
// It stops before anything is uploaded when:
//   - src/firebase.js is missing (it's never committed: a fresh clone doesn't have it), or has a mistake in it
//   - its apiKey is empty or isn't a Firebase key
//   - it belongs to another Firebase project than the one this deploy goes to
//   - the built site doesn't contain the key after all
// Options (for tests): --settings=<file> checks another file; --check-only skips the build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const arg = name => (process.argv.find(a => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
const file = arg("settings") || ROOT + "src/firebase.js";
const HOW = "Paste the settings from Firebase console > Project settings > Your apps > Web app (README, One-time setup).";
function stop(msg) {
  console.error(`\nNot published: ${msg}\n`);
  process.exit(1);
}

if (!existsSync(file))
  stop(`src/firebase.js is missing (it's never in git, so a new copy of the project doesn't have it). Copy src/firebase.example.js to src/firebase.js. ${HOW}`);
let cfg;
try {
  cfg = (await import(pathToFileURL(file).href)).firebaseConfig;
} catch (e) {
  stop(`src/firebase.js has a mistake in it, so the site couldn't read it: ${e.message}. Compare it with src/firebase.example.js: it must start with "export const firebaseConfig = {".`);
}
if (!cfg || typeof cfg !== "object") stop(`src/firebase.js must set firebaseConfig, like src/firebase.example.js. ${HOW}`);
if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(cfg.apiKey || "")) stop(`the apiKey in src/firebase.js is empty or isn't a Firebase key (it starts with AIza). ${HOW}`);
if (!cfg.projectId) stop(`src/firebase.js has no projectId. ${HOW}`);
// Firebase tells deploy steps which project they're publishing to.
const target = process.env.GCLOUD_PROJECT;
if (target && target !== cfg.projectId)
  stop(`src/firebase.js is for the project "${cfg.projectId}", but this deploy goes to "${target}". Use the settings of the project you're publishing to.`);

if (process.argv.includes("--check-only")) process.exit(0);

execSync("npx vite build", { cwd: ROOT, stdio: "inherit" });
const dist = ROOT + "dist/assets/";
const built = readdirSync(dist).filter(f => f.endsWith(".js")).map(f => readFileSync(dist + f, "utf8")).join("\n");
if (!built.includes(cfg.apiKey)) stop("the built site doesn't contain the apiKey from src/firebase.js. Run npx firebase deploy again; if it keeps happening, delete the dist folder first.");
console.log(`\nBuilt for ${cfg.projectId}: the Firebase settings are in the site.\n`);
