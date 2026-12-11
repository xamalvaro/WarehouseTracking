// Builds the site for the live map, and refuses to when the Firebase settings are missing or wrong, so a
// "Settings missing" site can never be published (architecture survey T3).
// `npx firebase deploy` runs this first (firebase.json "predeploy"), so deploying always builds, from the files as they are now.
// It stops before anything is uploaded when:
//   - src/firebase.js is missing (it's never committed: a fresh clone doesn't have it), or has a mistake in it
//   - its apiKey is empty or isn't a Firebase key
//   - it belongs to another Firebase project than the one this deploy goes to
//   - its project isn't a copy in copies.json (ADR 0015), or copies.json has a mistake in it
//   - the built site doesn't contain the key, or the copy's company name, after all
// The copy's line in copies.json (found by the Firebase project id) goes into the build: GK's built-in plan or none,
// and the company's name (vite.config.js).
// Options (for tests): --settings=<file> checks another file; --copies=<file> another list; --check-only skips the build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyProblems, escHtml } from "../src/copy.js";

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

// Which copy this is (ADR 0015).
let copies;
try {
  copies = JSON.parse(readFileSync(arg("copies") || ROOT + "copies.json", "utf8")).copies;
} catch (e) {
  stop(`copies.json has a mistake in it: ${e.message}.`);
}
const bad = copyProblems(copies);
if (bad.length) stop(bad.join(" "));
const copy = copies.find(c => c.project === cfg.projectId);
if (!copy)
  stop(`the Firebase project "${cfg.projectId}" isn't a copy in copies.json. Add its line first (docs/new-customer.md).`);

if (process.argv.includes("--check-only")) process.exit(0);

const env = { ...process.env, WM_COPY: copy.id };
delete env.WM_COPY_JSON; // a test's made-up copy never reaches a live build
execSync("npx vite build", { cwd: ROOT, stdio: "inherit", env });
const dist = ROOT + "dist/assets/";
const built = readdirSync(dist).filter(f => f.endsWith(".js")).map(f => readFileSync(dist + f, "utf8")).join("\n");
if (!built.includes(cfg.apiKey)) stop("the built site doesn't contain the apiKey from src/firebase.js. Run npx firebase deploy again; if it keeps happening, delete the dist folder first.");
const page = readFileSync(ROOT + "dist/index.html", "utf8");
if (page.includes("%COPY_NAME%") || !page.includes(`<span>${escHtml(copy.name)}</span>`))
  stop(`the built page doesn't show the company's name "${copy.name}" from copies.json. Delete the dist folder and run npx firebase deploy again.`);
console.log(`\nBuilt for ${cfg.projectId} (copy "${copy.id}", ${copy.name}): the Firebase settings are in the site.\n`);
