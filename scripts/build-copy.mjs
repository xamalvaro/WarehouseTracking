// Builds a made-up company's copy into dist-copy/ for npm run test:copy (ADR 0015), against the emulators.
// A script rather than "WM_COPY_JSON=... vite build" in package.json, because Windows (PowerShell, cmd) can't set a
// variable in front of a command that way.
import { build } from "vite";
import { fileURLToPath } from "node:url";

// Never a real customer's name (standard 2); tests/new-copy.mjs checks for this name.
process.env.WM_COPY_JSON = JSON.stringify({ id: "example", project: "demo-warehouse", name: "Example Storage Co", builtInPlan: false });
await build({ root: fileURLToPath(new URL("..", import.meta.url)), mode: "emu", build: { outDir: "dist-copy" } });
