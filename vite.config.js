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

// The demo's link, sent by text or email, shows what the app is and a picture of it (Open Graph). Only the demo: the
// other copies are private. The picture is not in the service worker's list (this plugin comes after it).
const DEMO_URL = "https://warehousesdemo.com/",
  DEMO_TITLE = "Warehouse map: try the demo",
  DEMO_WORDS = "See where every pallet is, move it with two scans, and let customers look up their own stock. A sample warehouse to try, no sign-up.";
function demoShare(COPY) {
  const meta = (k, v) => ({ tag: "meta", attrs: { property: k, content: v }, injectTo: "head" });
  return {
    name: "warehouse-demo-share",
    transformIndexHtml: (html, ctx) =>
      COPY.demo && ctx.path === "/index.html"
        ? { html: html.replace(/(<meta name="description" content=")[^"]*/, `$1${DEMO_WORDS}`), tags: [meta("og:type", "website"), meta("og:url", DEMO_URL), meta("og:title", DEMO_TITLE), meta("og:description", DEMO_WORDS), meta("og:image", DEMO_URL + "demo-share.png"), meta("og:image:width", "1200"), meta("og:image:height", "630"), { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" }, injectTo: "head" }] }
        : html,
    generateBundle() {
      if (COPY.demo) this.emitFile({ type: "asset", fileName: "demo-share.png", source: readFileSync(new URL("./design/demo-share.png", import.meta.url)) });
    }
  };
}

function serviceWorker() {
  return {
    name: "warehouse-service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      // A page with no script of its own (terms.html, privacy.html) gets an empty chunk that Vite never writes: left out,
      // or the worker's install would fetch a file that isn't there and fail.
      const built = Object.keys(bundle)
        .filter(f => !f.endsWith(".map") && !(bundle[f].type === "chunk" && !bundle[f].code.trim()))
        .sort();
      const versionOf = list => {
        const hash = createHash("sha256");
        for (const f of list) { const b = bundle[f]; hash.update(f); hash.update(b.type === "chunk" ? b.code : b.source); }
        return hash.digest("hex").slice(0, 12);
      };
      const worker = (template, fileName, version, precache) =>
        this.emitFile({
          type: "asset",
          fileName,
          source: readFileSync(new URL(template, import.meta.url), "utf8").replace("__VERSION__", version).replace("__PRECACHE__", JSON.stringify(precache)),
        });
      // The driver's page (DR:1) has a worker of its own with only its files, and the map's worker has none of them.
      const isDriver = f => f.startsWith("driver/") || /^assets\/driver-/.test(f),
        files = built.filter(f => !isDriver(f));
      const start = built.find(f => bundle[f].type === "chunk" && bundle[f].isEntry && bundle[f].name === "driver"),
        needs = new Set();
      const add = f => {
        if (needs.has(f)) return;
        needs.add(f);
        for (const x of [...bundle[f].imports, ...(bundle[f].viteMetadata?.importedCss || [])]) if (bundle[x]?.type === "chunk") add(x); else needs.add(x);
      };
      add(start);
      const mine = [...needs].sort();
      worker("./src/driver/sw-template.js", "driver/sw.js", versionOf([...built.filter(f => f === "driver/index.html"), ...mine]), ["/driver/", ...mine.map(f => "/" + f), "/icons/icon.svg"]);
      // The 3D code (three.js, the 3D view, the 3D truck) is left out: only a phone that opens it fetches it, and keeps it
      // then (saved()).
      const precache = ["/", ...files.filter(f => !f.endsWith(".html") && !/^assets\/(three|floor3d|truck3d)-/.test(f)).map(f => "/" + f), "/manifest.webmanifest",
        "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];
      worker("./src/sw-template.js", "sw.js", versionOf(files), precache);
    }
  };
}

// Firebase (sign-in and database) is one large file; it is loaded once and then kept by the service worker.
export default defineConfig(({ mode }) => {
  const COPY = pickCopy(mode);
  return {
    plugins: [copyName(COPY), serviceWorker(), demoShare(COPY)],
    define: { __COPY__: JSON.stringify(COPY) },
    // terms.html and privacy.html (linked from the sign-in screen and the customer page) are pages of their own, built
    // like index.html so %COPY_NAME% is the copy's name. So is driver/index.html, the driver's page (DR:1).
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        input: { main: "index.html", terms: "terms.html", privacy: "privacy.html", driver: "driver/index.html" },
        // Two lazy files draw with three.js: it gets a file of its own with a name that is known, so it can be left out above.
        output: { manualChunks: id => (id.includes("/node_modules/three/") ? "three" : undefined) }
      }
    }
  };
});
