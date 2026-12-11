// Builds the site into dist/ and writes the service worker (dist/sw.js) that makes the map installable
// and lets it open without signal. The worker's version is a fingerprint of the built files, so every
// deploy with a change gets a new worker, and phones offer "A new version is ready".
import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyProblems } from "./src/copy.js";

// Which copy this build is for (ADR 0015): WM_COPY names its id in copies.json (scripts/build-live.mjs sets it from the
// Firebase project); none means GK's. WM_COPY_JSON gives a whole made-up copy, for tests only (npm run test:copy).
function pickCopy() {
  const list = JSON.parse(readFileSync(new URL("./copies.json", import.meta.url), "utf8")).copies;
  const bad = copyProblems(list);
  if (bad.length) throw new Error(bad.join("\n"));
  if (process.env.WM_COPY_JSON) return JSON.parse(process.env.WM_COPY_JSON);
  const id = process.env.WM_COPY || "gk",
    c = list.find(x => x.id === id);
  if (!c) throw new Error(`No copy "${id}" in copies.json.`);
  return c;
}
const COPY = pickCopy();
const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// The company's name in index.html (%COPY_NAME%), so nothing of GK's is written into another copy's page.
function copyName() {
  return { name: "warehouse-copy-name", transformIndexHtml: html => html.replaceAll("%COPY_NAME%", esc(COPY.name)) };
}

function serviceWorker() {
  return {
    name: "warehouse-service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(f => !f.endsWith(".map")).sort();
      const hash = createHash("sha256");
      for (const f of files) { const b = bundle[f]; hash.update(f); hash.update(b.type === "chunk" ? b.code : b.source); }
      const precache = ["/", ...files.filter(f => f !== "index.html").map(f => "/" + f), "/manifest.webmanifest",
        "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];
      const src = readFileSync(new URL("./src/sw-template.js", import.meta.url), "utf8")
        .replace("__VERSION__", hash.digest("hex").slice(0, 12))
        .replace("__PRECACHE__", JSON.stringify(precache));
      this.emitFile({ type: "asset", fileName: "sw.js", source: src });
    }
  };
}

// Firebase (sign-in and database) is one large file; it is loaded once and then kept by the service worker.
export default defineConfig({
  plugins: [copyName(), serviceWorker()],
  define: { __COPY__: JSON.stringify(COPY) },
  build: { chunkSizeWarningLimit: 800 }
});
