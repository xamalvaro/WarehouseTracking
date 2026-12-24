// The app's source files, for the unit tests that read the code itself (src/app.js and src/app/ are read as one text).
import { readFileSync, readdirSync } from "node:fs";
const root = new URL("..", import.meta.url);
// Every .js file under src/, in its folders too, as "src/app/map/pins.js".
export const srcFiles = () =>
  readdirSync(new URL("src/", root), { recursive: true })
    .filter(f => f.endsWith(".js"))
    .map(f => "src/" + f.replaceAll("\\", "/"));
export const appSource = () =>
  srcFiles()
    .filter(f => /^src\/app[./]/.test(f))
    .map(f => readFileSync(new URL(f, root), "utf8"))
    .join("\n");
// The whole browser test as one text: tests/e2e.mjs and its parts in tests/e2e/.
export const e2eSource = () =>
  ["e2e.mjs", ...readdirSync(new URL("tests/e2e/", root)).map(f => "e2e/" + f)]
    .map(f => readFileSync(new URL("tests/" + f, root), "utf8"))
    .join("\n");
