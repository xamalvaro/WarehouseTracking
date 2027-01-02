// Publishing can't skip the build, or publish a site without Firebase settings (survey T3).
// `npx firebase deploy` runs scripts/build-live.mjs first (firebase.json "predeploy"). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/build-live.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "wm-settings-"));
// Made-up settings in the shape Firebase console gives (not a real key).
const GOOD = `export const firebaseConfig = {
  apiKey: "AIzaFakeKeyForTests0123456789abcdefghi",
  authDomain: "demo-test.firebaseapp.com",
  projectId: "demo-test",
  appId: "1:1:web:1"
};
`;
// A list of copies with the made-up project in it (ADR 0015); copies.json itself is checked below.
const LIST = { copies: [{ id: "gk", project: "warehousepackagetracking", name: "GK Logistics", builtInPlan: true }, { id: "test", project: "demo-test", name: "Example Storage Co", builtInPlan: false }] };
function check(settings, env = {}, list = LIST) {
  let path = join(dir, "none.js");
  if (settings != null) { path = join(dir, `s${Math.random().toString(36).slice(2)}.js`); writeFileSync(path, settings); }
  const copies = join(dir, `c${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(copies, typeof list === "string" ? list : JSON.stringify(list));
  const r = spawnSync(process.execPath, [SCRIPT, "--check-only", "--settings=" + path, "--copies=" + copies], { encoding: "utf8", env: { ...process.env, GCLOUD_PROJECT: "", ...env } });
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

// ---- copies (SU:2a, ADR 0015) ----
import { copyProblems, copySecrets, escHtml, copiesToPublish } from "../src/copy.js";
const COPIES = JSON.parse(readFileSync(new URL("../copies.json", import.meta.url), "utf8")).copies;
test("publish: every page has the browser policy, with the fingerprint of each script written in a page and no other way in for one", () => {
  const { headers } = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8")).hosting,
    of = (source, key) => headers.find(h => h.source === source).headers.find(h => h.key.startsWith(key))?.value || "",
    policies = ["/", "**/*.@(html|webmanifest)", "/driver/**"].map(s => (assert.equal(of(s, "X-Frame-Options"), "DENY", s), of(s, "Content-Security-Policy"))),
    scripts = policies[0].match(/script-src ([^;]*)/)[1],
    pages = ["index.html", "driver/index.html", "terms.html", "privacy.html", "public/not-authorized.html"];
  assert.equal(new Set(policies).size, 1, "the same policy everywhere");
  assert.match(policies[0], /connect-src [^;]*https:\/\/\*\.cloudfunctions\.net/, "Try the demo and error reports");
  assert.doesNotMatch(scripts, /unsafe|data:|blob:|\*/);
  for (const p of pages)
    for (const [, text] of readFileSync(new URL("../" + p, import.meta.url), "utf8").matchAll(/<script>([^]*?)<\/script>/g))
      assert.ok(scripts.includes(createHash("sha256").update(text).digest("base64")), `${p}: put this script's fingerprint in firebase.json: ${text.slice(0, 60)}`);
});
test("copies: copies.json is well-formed, keeps GK's copy, and only GK's has the built-in plan", () => {
  assert.deepEqual(copyProblems(COPIES), []);
  const gk = COPIES.find(c => c.id === "gk");
  assert.equal(gk.project, "warehousepackagetracking"); assert.equal(gk.builtInPlan, true);
});
test("copies: a broken list is refused, saying why", () => {
  const gk = { id: "gk", project: "warehousepackagetracking", name: "GK Logistics", builtInPlan: true };
  const acme = { id: "acme", project: "acme-warehouse", name: "Acme Storage", builtInPlan: false };
  assert.deepEqual(copyProblems([gk, acme]), []);
  const said = (list, re) => assert.ok(copyProblems(list).some(m => re.test(m)), JSON.stringify(copyProblems(list)));
  said([], /at least one copy/);
  said([acme], /keep GK's copy/);
  said([gk, { ...acme, id: "gk" }], /used twice/);
  said([gk, { ...acme, project: gk.project }], /used twice/);
  said([gk, { ...acme, builtInPlan: true }], /GK's copy only/);
  said([gk, { ...acme, id: "Acme Co" }], /id must be/);
  said([gk, { ...acme, project: "Acme" }], /Firebase project id/);
  said([gk, { ...acme, name: "" }], /company's name/);
  said([gk, { ...acme, plan: true }], /isn't read/);
  said([gk, { ...acme, early: "yes" }], /early is true/);
  said([{ ...gk, early: true }], /GK's copy can't be early/);
  said([gk, { ...acme, name: 'Acme "$(curl x)"' }], /company's name/); // never pasted into a shell or page as code
  assert.deepEqual(copyProblems([gk, { ...acme, name: "O'Neil & Sons (West), Inc." }]), []);
  assert.equal(escHtml("O'Neil & Sons <b>"), "O&#39;Neil &amp; Sons &lt;b&gt;");
});
test("copies: a push to main publishes the early copies (and demos) only; Publish to clients publishes every copy", () => {
  const ids = (list, clients, smooth = true) => copiesToPublish(list, clients, smooth).map(c => c.id);
  assert.deepEqual(ids(COPIES, false), ["test", "demo"]);
  assert.deepEqual(ids(COPIES, true), ["gk", "test", "demo"]);
  const acme = { id: "acme", project: "acme-warehouse", name: "Acme Storage", builtInPlan: false };
  assert.deepEqual(ids([...COPIES, acme, { ...acme, id: "demo2", demo: true }], false), ["test", "demo", "demo2"]); // a new client waits
  // The frame-rate check failed (or its result is missing): the demo only, never GK, Test or a copy added later.
  for (const clients of [false, true]) for (const smooth of [false, null, "true"])
    assert.deepEqual(ids([...COPIES, acme, { ...acme, id: "acme2", early: true }], clients, smooth), ["demo"]);
});
test("copies: each copy's GitHub secrets are named after it; GK's keep their first names", () => {
  assert.deepEqual(copySecrets("gk"), { webConfig: "FIREBASE_WEB_CONFIG", serviceAccount: "FIREBASE_SERVICE_ACCOUNT", resendKey: "RESEND_API_KEY", askKey: "ASK_KEY" });
  assert.deepEqual(copySecrets("acme"), { webConfig: "FIREBASE_WEB_CONFIG_ACME", serviceAccount: "FIREBASE_SERVICE_ACCOUNT_ACME", resendKey: "RESEND_API_KEY_ACME", askKey: "ASK_KEY_ACME" });
});
test("publish: a Firebase project that isn't a copy in copies.json stops the deploy", () => {
  const r = check(GOOD, {}, { copies: [LIST.copies[0]] });
  assert.equal(r.code, 1); assert.match(r.out, /Not published: the Firebase project "demo-test" isn't a copy in copies\.json/);
  const broken = check(GOOD, {}, "{ copies: ");
  assert.equal(broken.code, 1); assert.match(broken.out, /Not published: copies\.json has a mistake in it/);
  const twice = check(GOOD, {}, { copies: [...LIST.copies, { ...LIST.copies[1], id: "again" }] });
  assert.equal(twice.code, 1); assert.match(twice.out, /used twice/);
});
test("publish: a copy's web config secret keeps only the settings, even pasted as Firebase console's whole snippet", async () => {
  const { webConfig } = await import("../scripts/web-config.mjs");
  const want = { apiKey: "AIzaFakeKeyForTests0123456789abcdefghi", authDomain: "demo-test.firebaseapp.com", projectId: "demo-test", appId: "1:1:web:1" };
  const whole = `import { initializeApp } from "firebase/app";\nimport { getAnalytics } from "firebase/analytics";\n// Your web app's Firebase configuration\nconst firebaseConfig = {\n  apiKey: "${want.apiKey}",\n  authDomain: "demo-test.firebaseapp.com",\n  projectId: "demo-test",\n  appId: "1:1:web:1"\n};\nconst app = initializeApp(firebaseConfig);\nconst analytics = getAnalytics(app);\n`;
  assert.deepEqual(webConfig(whole), want);
  assert.deepEqual(webConfig(GOOD), want);
  assert.deepEqual(webConfig(JSON.stringify(want)), want);
  assert.equal(webConfig(""), null); assert.equal(webConfig('const firebaseConfig = { projectId: "demo-test" };'), null);
});

// ---- the setup script for a new copy (8B, scripts/new-copy.mjs) ----
// Only what can run without Google or GitHub: its refusals, the dry run, and the copies.json line it adds.
const NEW_COPY = fileURLToPath(new URL("../scripts/new-copy.mjs", import.meta.url));
const ACME = ["--id=acme", "--project=acme-warehouse", "--name=Acme Storage", "--admin=Boss@Example.com", "--location=us-west2"];
function newCopy(args) {
  const copies = join(dir, `n${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(copies, JSON.stringify(LIST, null, 2));
  const r = spawnSync(process.execPath, [NEW_COPY, ...args, "--copies=" + copies], { encoding: "utf8", env: { ...process.env, PATH: "" } });
  return { code: r.status, out: r.stdout + r.stderr, copies: readFileSync(copies, "utf8") };
}
test("new copy: wrong or missing options are refused all together, saying why, before anything is called", () => {
  const r = newCopy(["--id=Acme", "--project=demo-test", '--name=Acme "x"', "--admin=nope", "--location=US", "--colour=red"]);
  assert.equal(r.code, 1); assert.match(r.out, /Nothing was changed/);
  for (const re of [/--colour isn't an option/, /isn't an email/, /isn't a place name/, /id must be/, /"demo-test" is already another copy's/, /company's name/]) assert.match(r.out, re);
  assert.match(newCopy(["--id=acme"]).out, /--project is missing[\s\S]*--location is missing/);
  assert.match(newCopy([...ACME.slice(1), "--id=test"]).out, /id "test" is already another copy.s/);
  assert.equal(r.copies, JSON.stringify(LIST, null, 2));
});
test("new copy: the dry run names every step and both secrets and changes nothing; the copies.json line keeps the list valid", async () => {
  const r = newCopy([...ACME, "--dry-run"]);
  assert.equal(r.code, 0, r.out); // PATH is empty, so it can't have called gcloud or gh
  for (const re of [/gcloud projects create acme-warehouse/, /firestore databases create --location=us-west2/, /FIREBASE_WEB_CONFIG_ACME/, /FIREBASE_SERVICE_ACCOUNT_ACME/, /allowed\/boss@example\.com/, /Blaze/])
    assert.match(r.out, re);
  assert.equal(r.copies, JSON.stringify(LIST, null, 2));
  const { steps, readArgs } = await import("../scripts/new-copy.mjs");
  const copies = join(dir, "add.json");
  writeFileSync(copies, readFileSync(new URL("../copies.json", import.meta.url), "utf8"));
  const { opts, problems } = readArgs([...ACME, "--copies=" + copies], readFileSync(copies, "utf8"));
  assert.deepEqual(problems, []);
  await steps(opts).at(-1).run({});
  const list = JSON.parse(readFileSync(copies, "utf8")).copies;
  assert.deepEqual(copyProblems(list), []); assert.deepEqual(list.at(-1), { id: "acme", project: "acme-warehouse", name: "Acme Storage", builtInPlan: false });
  assert.equal(readArgs([...ACME, "--copies=" + copies], readFileSync(copies, "utf8")).opts.listed, true); // a re-run adds nothing
});

// ---- the demo copy for buyers (9C, ADR 0026) ----
import { isDemoCopy, demoData, demoPlan } from "../src/demo.js";
import { buildRacks, EMPTY_RACK_SETUP } from "../src/racks.js";
import { alongOf } from "../src/model.js";
test("demo copy: only a line with demo: true is one, never GK's; the script's --demo adds that line and needs no admin", () => {
  const gk = LIST.copies[0], demo = { id: "demo", project: "acme-demo", name: "Sample Storage Co", builtInPlan: false, demo: true };
  assert.deepEqual(copyProblems([gk, demo]), []);
  assert.ok(copyProblems([gk, { ...demo, demo: "yes" }]).some(m => /demo is true/.test(m)));
  assert.ok(copyProblems([{ ...gk, demo: true }]).some(m => /GK's copy can't be a demo/.test(m)));
  assert.equal(isDemoCopy([gk, demo], "acme-demo"), true);
  assert.equal(isDemoCopy([gk, demo], gk.project), false);
  assert.equal(isDemoCopy([gk, { ...demo, demo: undefined }], "acme-demo"), false);
  const r = newCopy(["--id=demo", "--project=acme-demo", "--name=Sample Storage Co", "--location=us-west2", "--demo", "--dry-run"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /"demo": true/); assert.match(r.out, /iam\.serviceAccountTokenCreator/); assert.doesNotMatch(r.out, /first admin|backups schedules/);
});
test("demo copy: the sample's items fit their racks: on a level and side that exist, under its height, none overlapping, every label different", () => {
  const { docs } = demoData(Date.UTC(2026, 11, 17)),
    plan = demoPlan(),
    built = buildRacks(EMPTY_RACK_SETUP, plan.items, plan.racks),
    items = docs.filter(([p]) => p.startsWith("items/")).map(([, d]) => d),
    runs = {};
  assert.equal(new Set(items.map(i => i.code)).size, items.length);
  for (const it of items.filter(i => i.rack)) {
    const r = built.racks[it.rack], lv = r && r.levels.find(l => l.id === it.level);
    assert.ok(lv && built.faces[it.rack + it.side], `${it.code} isn't on a rack side and level that exist`);
    assert.ok(it.h <= lv.clear && it.at + alongOf(it, r.depth) <= r.len, `${it.code} doesn't fit its level`);
    (runs[it.rack + it.side + it.level] ||= []).push([it.at, it.at + alongOf(it, r.depth)]);
  }
  for (const [k, list] of Object.entries(runs)) list.sort((a, b) => a[0] - b[0]).forEach((x, i) => i && assert.ok(x[0] >= list[i - 1][1], `${k}: two items overlap`));
});
