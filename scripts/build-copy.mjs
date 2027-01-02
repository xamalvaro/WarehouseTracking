// Builds a made-up company's copy into dist-copy/ for npm run test:copy (ADR 0015), against the emulators; with --demo,
// a made-up demo copy (9C, ADR 0026) into dist-demo/ for npm run test:demo.
// A script rather than "WM_COPY_JSON=... vite build" in package.json, because Windows (PowerShell, cmd) can't set a
// variable in front of a command that way.
import { build } from "vite";
import { fileURLToPath } from "node:url";

const demo = process.argv.includes("--demo");
// Never a real customer's name (standard 2); tests/new-copy.mjs and tests/demo.mjs check for these names.
process.env.WM_COPY_JSON = JSON.stringify(
  demo
    ? { id: "sample", project: "demo-warehouse", name: "Sample Storage Co", builtInPlan: false, demo: true, ask: true }
    : { id: "example", project: "demo-warehouse", name: "Example Storage Co", builtInPlan: false },
);
await build({ root: fileURLToPath(new URL("..", import.meta.url)), mode: "emu", build: { outDir: demo ? "dist-demo" : "dist-copy" } });
