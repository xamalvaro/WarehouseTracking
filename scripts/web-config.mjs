// Writes src/firebase.js from a copy's FIREBASE_WEB_CONFIG_... secret (the publish job in .github/workflows/tests.yml).
// Only the settings are kept, so pasting the whole snippet from Firebase console also works. That snippet also has
// imports, initializeApp and getAnalytics, which stop the build in Node ("window is not defined"), and main.js starts
// Firebase itself anyway. The settings are read as text (key: "value" pairs), never run.
// Run with:  WEB_CONFIG="..." node scripts/web-config.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The settings in the text, or null. Takes the braces after "firebaseConfig", or else the first braces (plain JSON).
export function webConfig(text) {
  const s = String(text || ""),
    at = s.search(/firebaseConfig\s*=\s*\{/),
    from = s.indexOf("{", at < 0 ? 0 : at),
    to = s.indexOf("}", from);
  if (from < 0 || to < 0) return null;
  const cfg = {};
  for (const m of s.slice(from + 1, to).matchAll(/["']?([A-Za-z]\w*)["']?\s*:\s*(["'])([^"'\n]*)\2/g)) cfg[m[1]] = m[3];
  return cfg.apiKey && cfg.projectId ? cfg : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = webConfig(process.env.WEB_CONFIG);
  if (!cfg) {
    console.error(`::error::The secret ${process.env.WEB_NAME || "FIREBASE_WEB_CONFIG_..."} has no firebaseConfig with an apiKey and a projectId in it. Paste the settings from Firebase console > Project settings > Your apps > Web app > Config (docs/new-customer.md).`);
    process.exit(1);
  }
  writeFileSync(fileURLToPath(new URL("../src/firebase.js", import.meta.url)), `export const firebaseConfig = ${JSON.stringify(cfg, null, 2)};\n`);
}
