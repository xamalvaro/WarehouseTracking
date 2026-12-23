// Builds the site into dist/ and writes the service worker (dist/sw.js) that makes the map installable
// and lets it open without signal. The worker's version is a fingerprint of the built files, so every
// deploy with a change gets a new worker, and phones offer "A new version is ready".
import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyProblems, escHtml } from "./src/copy.js";

// Which copy this build is for (ADR 0015): WM_COPY names its id in copies.json (scripts/build-live.mjs sets it from the
// Firebase project); none means GK's. WM_COPY_JSON gives a whole made-up copy, for tests only (npm run test:copy): read
// only in the emulator build (--mode emu), and checked like a line of copies.json.
function pickCopy(mode) {
  const list = JSON.parse(readFileSync(new URL("./copies.json", import.meta.url), "utf8")).copies;
  const bad = copyProblems(list);
  if (bad.length) throw new Error(bad.join("\n"));
  if (process.env.WM_COPY_JSON && mode === "emu") {
    const t = JSON.parse(process.env.WM_COPY_JSON),
      tBad = copyProblems([list.find(x => x.id === "gk"), t]);
    if (tBad.length) throw new Error(tBad.join("\n"));
    return t;
  }
  const id = process.env.WM_COPY || "gk",
    c = list.find(x => x.id === id);
  if (!c) throw new Error(`No copy "${id}" in copies.json.`);
  return c;
}
// The company's name in index.html (%COPY_NAME%), so nothing of GK's is written into another copy's page.
function copyName(COPY) {
  return { name: "warehouse-copy-name", transformIndexHtml: html => html.replaceAll("%COPY_NAME%", escHtml(COPY.name)) };
}

function serviceWorker() {
  return {
    name: "warehouse-service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      // A page with no script of its own (terms.html, privacy.html) gets an empty chunk that Vite never writes: left out,
      // or the worker's install would fetch a file that isn't there and fail.
      const files = Object.keys(bundle)
        .filter(f => !f.endsWith(".map") && !(bundle[f].type === "chunk" && !bundle[f].code.trim()))
        .sort();
      const hash = createHash("sha256");
      for (const f of files) { const b = bundle[f]; hash.update(f); hash.update(b.type === "chunk" ? b.code : b.source); }
      // The 3D code (three.js, the 3D view, the 3D truck) is left out: only a phone that opens it fetches it, and keeps it
      // then (saved()).
      const precache = ["/", ...files.filter(f => !f.endsWith(".html") && !/^assets\/(three|floor3d|truck3d)-/.test(f)).map(f => "/" + f), "/manifest.webmanifest",
        "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];
      const src = readFileSync(new URL("./src/sw-template.js", import.meta.url), "utf8")
        .replace("__VERSION__", hash.digest("hex").slice(0, 12))
        .replace("__PRECACHE__", JSON.stringify(precache));
      this.emitFile({ type: "asset", fileName: "sw.js", source: src });
    }
  };
}

// Firebase (sign-in and database) is one large file; it is loaded once and then kept by the service worker.
export default defineConfig(({ mode }) => {
  const COPY = pickCopy(mode);
  return {
    plugins: [copyName(COPY), serviceWorker()],
    define: { __COPY__: JSON.stringify(COPY) },
    // terms.html and privacy.html (linked from the sign-in screen and the customer page) are pages of their own, built
    // like index.html so %COPY_NAME% is the copy's name.
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        input: { main: "index.html", terms: "terms.html", privacy: "privacy.html" },
        // Two lazy files draw with three.js: it gets a file of its own with a name that is known, so it can be left out above.
        output: { manualChunks: id => (id.includes("/node_modules/three/") ? "three" : undefined) }
      }
    }
  };
});
