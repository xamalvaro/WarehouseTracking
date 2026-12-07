// Publishing can't skip the build, or publish a site without Firebase settings (survey T3).
// `npx firebase deploy` runs scripts/build-live.mjs first (firebase.json "predeploy"). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = new URL("../scripts/build-live.mjs", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "wm-settings-"));
// Made-up settings in the shape Firebase console gives (not a real key).
const GOOD = `export const firebaseConfig = {
  apiKey: "AIzaFakeKeyForTests0123456789abcdefghi",
  authDomain: "demo-test.firebaseapp.com",
  projectId: "demo-test",
  appId: "1:1:web:1"
};
`;
function check(settings, env = {}) {
  let path = join(dir, "none.js");
  if (settings != null) { path = join(dir, `s${Math.random().toString(36).slice(2)}.js`); writeFileSync(path, settings); }
  const r = spawnSync(process.execPath, [SCRIPT, "--check-only", "--settings=" + path], { encoding: "utf8", env: { ...process.env, GCLOUD_PROJECT: "", ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("publish: no src/firebase.js stops the deploy, saying what to do", () => {
  const r = check(null);
  assert.equal(r.code, 1); assert.match(r.out, /Not published: src\/firebase\.js is missing/); assert.match(r.out, /firebase\.example\.js/);
});
test("publish: a typing mistake in src/firebase.js stops the deploy", () => {
  // The mistake from 2026-12-07: the name written twice, as when pasting over the example's first line.
  const r = check(GOOD.replace("export const firebaseConfig =", "export const firebaseConfig firebaseConfig ="));
  assert.equal(r.code, 1); assert.match(r.out, /Not published: src\/firebase\.js has a mistake in it/);
});
test("publish: an empty or wrong apiKey stops the deploy", () => {
  for (const bad of ['apiKey: ""', 'apiKey: "abc123"']) {
    const r = check(GOOD.replace(/apiKey: "[^"]*"/, bad));
    assert.equal(r.code, 1, bad); assert.match(r.out, /Not published: the apiKey in src\/firebase\.js/);
  }
  const r = check("export const somethingElse = {};");
  assert.equal(r.code, 1); assert.match(r.out, /firebaseConfig/);
});
test("publish: settings for another Firebase project stop the deploy", () => {
  const r = check(GOOD, { GCLOUD_PROJECT: "warehouse-other" });
  assert.equal(r.code, 1); assert.match(r.out, /Not published: src\/firebase\.js is for the project "demo-test", but this deploy goes to "warehouse-other"/);
});
test("publish: good settings pass", () => {
  assert.equal(check(GOOD).code, 0);
  assert.equal(check(GOOD, { GCLOUD_PROJECT: "demo-test" }).code, 0);
});
test("publish: `firebase deploy` builds the site with the check first", () => {
  const hosting = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8")).hosting;
  assert.deepEqual(hosting.predeploy, ["node scripts/build-live.mjs"]);
});
