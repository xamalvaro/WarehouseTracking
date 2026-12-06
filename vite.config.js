// Builds the site into dist/ and writes the service worker (dist/sw.js) that makes the map installable
// and lets it open without signal. The worker's version is a fingerprint of the built files, so every
// deploy with a change gets a new worker, and phones offer "A new version is ready".
import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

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
export default defineConfig({ plugins: [serviceWorker()], build: { chunkSizeWarningLimit: 800 } });
