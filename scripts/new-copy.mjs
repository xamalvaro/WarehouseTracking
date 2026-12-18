// Sets up a new customer's copy (ADR 0015) from Alvaro's computer, in place of most of docs/new-customer.md's console
// clicks: the Firebase project, Google and email sign-in, the database, the publishing key, the copy's GitHub secrets,
// the first admin, the nightly backup (once Blaze is on) and the copies.json line. Billing (Blaze and the $1 budget
// alert) and Resend stay hand steps (docs/new-customer.md). Run it again after any failure or after switching to Blaze:
// each step first looks whether it is done already and skips it, so nothing is made twice.
//
// Needs: gcloud (signed in: gcloud auth login) and gh (signed in: gh auth login), run from this repository.
// Run with:
//   node scripts/new-copy.mjs --id=acme --project=acme-warehouse --name="Acme Storage" --admin=boss@acme.com --location=us-west2
//   add --dry-run to see every step without calling anything.
// A demo copy for buyers (9C, ADR 0026): add --demo (--admin is then optional: the sample's demo admin is the one used).
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyProblems, copySecrets } from "../src/copy.js";
import { webConfig } from "./web-config.mjs";

export const APP_NAME = "Warehouse map"; // the web app's nickname in Firebase console
export const PUBLISHER = "github-publish"; // the service account GitHub publishes with
// The services a new project needs before anything else (sign-in, database, publishing, the API key the site uses).
export const APIS = [
  "firebase.googleapis.com", "firestore.googleapis.com", "identitytoolkit.googleapis.com", "firebasehosting.googleapis.com",
  "firebaserules.googleapis.com", "apikeys.googleapis.com", "iam.googleapis.com", "cloudresourcemanager.googleapis.com",
  "serviceusage.googleapis.com",
];
// github-publish's roles: the site and rules (step 4 of the old guide), Cloud Datastore Viewer (its "When something goes
// wrong"), and the server part's (step 4c.4), given now so turning on emails later needs no IAM clicks.
export const PUBLISH_ROLES = [
  "roles/firebasehosting.admin", "roles/firebaserules.admin", "roles/serviceusage.apiKeysViewer",
  "roles/serviceusage.serviceUsageConsumer", "roles/datastore.viewer",
  "roles/cloudfunctions.admin", "roles/run.admin", "roles/cloudscheduler.admin", "roles/eventarc.admin",
  "roles/secretmanager.admin", "roles/iam.serviceAccountUser", "roles/artifactregistry.admin",
  "roles/serviceusage.serviceUsageAdmin",
];
// The server part is built by the default compute service account. Google gives it the Cloud Build role on its own,
// except under a company Google Workspace that turns that off (first real run, 2026-12-17: "missing permission on the
// build service account"), so the script gives it, alongside each server part's roles below.
const BUILD_ROLE = "roles/cloudbuild.builds.builder";
// The default compute service account's roles for the nightly export (step 4c.5). It exists only once Blaze is on.
export const BACKUP_ROLES = ["roles/datastore.importExportAdmin", "roles/storage.admin", BUILD_ROLE];
// A demo copy's instead (9C): Try the demo makes a sign-in (signing it needs Token Creator and the IAM Credentials
// API), and the nightly reset deletes visitors' sign-ins and rewrites the database.
export const DEMO_ROLES = ["roles/iam.serviceAccountTokenCreator", "roles/firebaseauth.admin", "roles/datastore.user", BUILD_ROLE];
export const DEMO_APIS = ["iamcredentials.googleapis.com", "cloudfunctions.googleapis.com", "run.googleapis.com", "cloudbuild.googleapis.com",
  "artifactregistry.googleapis.com", "cloudscheduler.googleapis.com", "eventarc.googleapis.com", "pubsub.googleapis.com"];

const COPIES = fileURLToPath(new URL("../copies.json", import.meta.url));
const USAGE = `Sets up a new customer's copy (docs/new-customer.md).

  node scripts/new-copy.mjs --id=acme --project=acme-warehouse --name="Acme Storage" --admin=boss@acme.com --location=us-west2

  --id        the copy's id: 2 to 20 small letters or digits, starting with a letter. Names its GitHub secrets.
  --project   the Firebase project id, 6 to 30 small letters, digits and dashes. Also the address: acme-warehouse.web.app
  --name      the company's starting name, shown at the top of the map (an admin can change it on screen)
  --admin     the first admin's email (their Google account, or the email they'll make a password with)
  --demo      a demo copy for buyers: Try the demo on its sign-in screen, the sample put back every night, no emails.
              --admin is optional then (the nightly reset takes everyone off but the demo admin)
  --location  where the database lives; it can't be changed later. us-west2 (Los Angeles), us-central1 (Iowa),
              us-east1 (South Carolina), nam5 (several US places), europe-west2 (London)... the full list:
              https://firebase.google.com/docs/firestore/locations
  --repo      the GitHub repository for the secrets (owner/name). Leave it out for this folder's repository.
  --new-key   make a new publishing key even if GitHub already has one (the old key stays until you delete it)
  --dry-run   show every step and change nothing`;

// ---- arguments (no calls, so the unit tests can check them) ----

// { opts, problems } from the command line; problems is a list of plain sentences, empty when all is well.
export function readArgs(argv, copiesText) {
  const opts = { dryRun: false, newKey: false };
  const problems = [];
  for (const a of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/s.exec(a);
    if (!m) { problems.push(`"${a}" isn't an option (they look like --id=acme).`); continue; }
    const [, key, value] = m;
    if (key === "dry-run" || key === "new-key" || key === "help" || key === "demo") { opts[key === "dry-run" ? "dryRun" : key === "new-key" ? "newKey" : key] = true; continue; }
    if (!["id", "project", "name", "admin", "location", "repo", "copies"].includes(key)) { problems.push(`--${key} isn't an option.`); continue; }
    if (value == null) { problems.push(`--${key} needs a value: --${key}=...`); continue; }
    opts[key] = value.trim();
  }
  if (opts.help) return { opts, problems: [] };
  for (const k of ["id", "project", "name", ...(opts.demo ? [] : ["admin"]), "location"]) if (!opts[k]) problems.push(`--${k} is missing.`);
  if (opts.admin) {
    opts.admin = opts.admin.toLowerCase(); // the allowed list is in lower case (firestore.rules, goodEmail)
    if (opts.admin.length > 254 || !/^[^@\s/"]+@[^@\s/"]+\.[^@\s/".]+$/.test(opts.admin)) problems.push(`--admin "${opts.admin}" isn't an email.`);
  }
  if (opts.location && !/^[a-z][a-z0-9-]{2,30}$/.test(opts.location)) problems.push(`--location "${opts.location}" isn't a place name like us-west2 or nam5.`);
  if (opts.repo && !/^[\w.-]+\/[\w.-]+$/.test(opts.repo)) problems.push(`--repo must be owner/name, like xamalvaro/WarehouseTracking.`);
  if (!opts.id || !opts.project || !opts.name) return { opts, problems };

  // The new line must keep copies.json's rules (src/copy.js). The same line already there is fine: a re-run.
  let list;
  try { list = JSON.parse(copiesText).copies; } catch { return { opts, problems: ["copies.json has a mistake in it; fix it first."] }; }
  const line = { id: opts.id, project: opts.project, name: opts.name, builtInPlan: false, ...(opts.demo ? { demo: true } : {}) };
  const same = (list || []).find(c => c.id === line.id && c.project === line.project);
  if (same && same.name !== line.name) problems.push(`copies.json already has ${line.id} as "${same.name}"; use that --name, or change it in copies.json.`);
  if (same && !!same.demo !== !!opts.demo) problems.push(`copies.json already has ${line.id} ${same.demo ? "as a demo copy: add --demo" : "as a real copy: leave --demo out"}.`);
  opts.listed = !!same;
  const bad = copyProblems(same ? list : [...(list || []), line]).map(p => p.replace(/^copies\.json, copy \d+(: )?/, "").replace(/is used twice\.$/, "is already another copy's in copies.json."));
  return { opts, problems: [...problems, ...bad.map(p => (p.startsWith(" ") ? "This copy" + p : p))] };
}

// The line added to copies.json, written like the ones there.
export const copyLine = o => `{ "id": ${JSON.stringify(o.id)}, "project": ${JSON.stringify(o.project)}, "name": ${JSON.stringify(o.name)}, "builtInPlan": false${o.demo ? ', "demo": true' : ""} }`;

// The Google Cloud project's display name: 4 to 30 letters, digits, spaces, ' ! and -. The company name, or the id.
export function cloudName(o) {
  const n = o.name.replace(/[^A-Za-z0-9' !-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30).trim();
  return n.length >= 4 ? n : o.project;
}

// ---- running commands and Google's APIs ----

class Stop extends Error {}
const stop = msg => { throw new Stop(msg); };
const WIN = process.platform === "win32";
// Runs a command without a shell (gcloud is a .cmd file on Windows, which needs one; every value passed here was
// checked above, so none holds a quote). Secrets only ever go in as input, never on the command line.
function sh(cmd, args, { input, allowFail = false } = {}) {
  const r = spawnSync(cmd, WIN ? args.map(a => (/[\s&()^|<>]/.test(a) ? `"${a}"` : a)) : args, { input, encoding: "utf8", shell: WIN, maxBuffer: 1 << 26 });
  if (r.error) stop(`${cmd} didn't start (${r.error.code}). Is it installed? (docs/new-customer.md, "Before you start")`);
  const out = { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
  if (!out.ok && !allowFail) stop(`This didn't work:\n  ${cmd} ${args.join(" ")}\n${out.err || out.out}`);
  return out;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function google(project) {
  let token;
  // One call to a Google API with gcloud's sign-in; the new project pays the quota (x-goog-user-project).
  async function call(method, url, body, { missingOk = false } = {}) {
    token ??= sh("gcloud", ["auth", "print-access-token"]).out;
    const r = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "x-goog-user-project": project, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await r.json().catch(() => ({}));
    if (r.status === 404 && missingOk) return null;
    if (!r.ok) stop(`Google said no (${r.status}) to ${method} ${url.replace(/\?.*/, "")}:\n${json.error?.message || JSON.stringify(json)}`);
    return json;
  }
  // Waits for a long-running Firebase operation (up to 3 minutes) and gives its result.
  async function done(op) {
    for (let i = 0; !op.done; i++) {
      if (i > 90) stop(`Firebase is still working on ${op.name} after 3 minutes; run the same command again later.`);
      await sleep(2000);
      op = await call("GET", `https://firebase.googleapis.com/v1beta1/${op.name}`);
    }
    if (op.error) stop(`Firebase couldn't finish: ${op.error.message}`);
    return op.response || {};
  }
  return { call, done };
}

// Adds roles to a member of the project's IAM policy in one write (several add-iam-policy-binding calls can trip over
// each other). A service account made a moment ago can take a minute to be known, so it tries for a while.
async function grant(project, member, roles) {
  const dir = mkdtempSync(join(tmpdir(), "wm-iam-"));
  try {
    for (let i = 0; ; i++) {
      const policy = JSON.parse(sh("gcloud", ["projects", "get-iam-policy", project, "--format=json"]).out);
      policy.bindings ||= [];
      const missing = roles.filter(role => !policy.bindings.some(b => b.role === role && b.members?.includes(member)));
      if (!missing.length) return 0;
      for (const role of missing) {
        const b = policy.bindings.find(x => x.role === role && !x.condition);
        if (b) b.members.push(member); else policy.bindings.push({ role, members: [member] });
      }
      writeFileSync(join(dir, "policy.json"), JSON.stringify(policy));
      const r = sh("gcloud", ["projects", "set-iam-policy", project, join(dir, "policy.json"), "--format=none"], { allowFail: i < 6 });
      if (r.ok) return missing.length;
      await sleep(10000);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// The default compute service account (the server part runs as it), once it exists: it appears a little after the
// Compute service is turned on, which needs Blaze.
async function computeAccount(p) {
  const number = sh("gcloud", ["projects", "describe", p, "--format=value(projectNumber)"]).out;
  const compute = `${number}-compute@developer.gserviceaccount.com`;
  for (let i = 0; !sh("gcloud", ["iam", "service-accounts", "describe", compute, `--project=${p}`, "--format=none"], { allowFail: true }).ok; i++) {
    if (i > 12) stop("The default compute account hasn't appeared after 2 minutes; run the same command again later.");
    await sleep(10000);
  }
  return compute;
}

// ---- the steps ----
// Each step: what it does (shown by --dry-run), and run(ctx), which looks first and does only what isn't done.
export function steps(o) {
  const p = o.project, secrets = copySecrets(o.id), sa = `${PUBLISHER}@${p}.iam.gserviceaccount.com`;
  const fb = `https://firebase.googleapis.com/v1beta1/projects/${p}`;
  const list = [
    {
      title: "Check gcloud and gh are signed in",
      does: ["gcloud auth list (your Google account)", `gh api repos/${o.repo || "<this repository>"} (you can set its secrets)`],
      async run(ctx) {
        ctx.account = sh("gcloud", ["auth", "list", "--filter=status:ACTIVE", "--format=value(account)"]).out.split("\n")[0];
        if (!ctx.account) stop("gcloud isn't signed in: run gcloud auth login, then this again.");
        ctx.repo = o.repo || sh("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).out;
        const admin = sh("gh", ["api", `repos/${ctx.repo}`, "--jq", ".permissions.admin"], { allowFail: true });
        if (admin.out !== "true") stop(`gh can't set secrets on ${ctx.repo}: run gh auth login with an account that owns it. ${admin.err}`);
        return `Google account ${ctx.account}, GitHub repository ${ctx.repo}`;
      },
    },
    {
      title: "Create the Google Cloud project",
      does: [`gcloud projects create ${p} --name="${cloudName(o)}"`],
      async run() {
        if (sh("gcloud", ["projects", "describe", p, "--format=value(projectId)"], { allowFail: true }).ok) return "already there";
        const r = sh("gcloud", ["projects", "create", p, `--name=${cloudName(o)}`], { allowFail: true });
        if (!r.ok) stop(/already|in use|exists/i.test(r.err) ? `The project id ${p} is taken by someone else: pick another --project.` : `Couldn't create ${p}:\n${r.err}`);
        return "created";
      },
    },
    {
      title: "Turn on the services it needs",
      does: [`gcloud services enable ${APIS.join(" ")}`],
      async run() { sh("gcloud", ["services", "enable", ...APIS, `--project=${p}`]); return "on"; },
    },
    {
      title: "Make it a Firebase project",
      does: [`POST ${fb}:addFirebase`],
      async run(ctx) {
        if (await ctx.g.call("GET", fb, undefined, { missingOk: true })) return "already";
        await ctx.g.done(await ctx.g.call("POST", `${fb}:addFirebase`, {}));
        return "done";
      },
    },
    {
      title: `Register the web app "${APP_NAME}" and read its settings`,
      does: [`POST ${fb}/webApps { displayName: "${APP_NAME}" }`, `GET ${fb}/webApps/<app>/config`],
      async run(ctx) {
        const apps = (await ctx.g.call("GET", `${fb}/webApps`)).apps || [];
        let app = apps.find(a => a.displayName === APP_NAME && a.state !== "DELETED"), made = false;
        if (!app) { app = await ctx.g.done(await ctx.g.call("POST", `${fb}/webApps`, { displayName: APP_NAME })); made = true; }
        ctx.appId = app.appId;
        // The API key can take a moment to appear on a new app.
        for (let i = 0; i < 10; i++) {
          const c = await ctx.g.call("GET", `${fb}/webApps/${app.appId}/config`);
          ctx.webText = `export const firebaseConfig = ${JSON.stringify({ apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, storageBucket: c.storageBucket, messagingSenderId: c.messagingSenderId, appId: c.appId }, null, 2)};\n`;
          if (c.apiKey) break;
          await sleep(3000);
        }
        // The same check the publish job makes (scripts/web-config.mjs), so a bad secret is caught here, not there.
        const cfg = webConfig(ctx.webText);
        if (!cfg || cfg.projectId !== p) stop(`The web app's settings came back without an API key or for another project. Look in Firebase console › Project settings › Your apps, then run this again.`);
        return made ? "registered" : "already registered";
      },
    },
    {
      title: "Turn on sign-in with Google and with email and password",
      does: [
        "POST https://firebase.googleapis.com/v1alpha/firebase:provisionFirebaseApp (Google sign-in, support email: your Google account)",
        "PATCH identitytoolkit admin/v2 config: email with a password on (not email links)",
      ],
      async run(ctx) {
        const idp = `https://identitytoolkit.googleapis.com/admin/v2/projects/${p}`;
        const before = await ctx.g.call("GET", `${idp}/config`, undefined, { missingOk: true });
        const google = before && (await ctx.g.call("GET", `${idp}/defaultSupportedIdpConfigs/google.com`, undefined, { missingOk: true }));
        if (!google?.enabled) {
          // The same call `firebase deploy --only auth` makes: it starts sign-in and makes Google's sign-in client.
          const op = await ctx.g.call("POST", "https://firebase.googleapis.com/v1alpha/firebase:provisionFirebaseApp", {
            appNamespace: ctx.appId, parent: `projects/${p}`, displayName: APP_NAME, webInput: {},
            firebaseAuthInput: {
              emailAuthProviderMode: "PROVIDER_ENABLED", googleSigninProviderMode: "PROVIDER_ENABLED",
              googleSigninProviderConfig: { publicDisplayName: o.name, customerSupportEmail: ctx.account, oauthRedirectUris: [`https://${p}.firebaseapp.com/__/auth/handler`, `https://${p}.web.app/__/auth/handler`] },
            },
          });
          await ctx.g.done(op);
        }
        if (!before?.signIn?.email?.enabled || !before.signIn.email.passwordRequired)
          await ctx.g.call("PATCH", `${idp}/config?updateMask=signIn.email.enabled,signIn.email.passwordRequired`, { signIn: { email: { enabled: true, passwordRequired: true } } });
        return google?.enabled && before?.signIn?.email?.passwordRequired ? "already on" : "on";
      },
    },
    {
      title: `Create the database in ${o.location}`,
      does: [`gcloud firestore databases create --location=${o.location} (it starts closed; the rules come with the first publish)`],
      async run() {
        const now = sh("gcloud", ["firestore", "databases", "describe", "--database=(default)", `--project=${p}`, "--format=value(locationId)"], { allowFail: true });
        if (now.ok) return now.out === o.location ? "already there" : `already there, in ${now.out} (not ${o.location}: a database can't move)`;
        sh("gcloud", ["firestore", "databases", "create", `--location=${o.location}`, `--project=${p}`, "--format=none"]);
        return "created";
      },
    },
    {
      title: "Turn on Hosting (the website)",
      does: [`GET https://firebasehosting.googleapis.com/v1beta1/projects/${p}/sites, add the site ${p} if there's none`],
      async run(ctx) {
        const url = `https://firebasehosting.googleapis.com/v1beta1/projects/${p}/sites`;
        if ((await ctx.g.call("GET", url)).sites?.length) return "already on";
        await ctx.g.call("POST", `${url}?siteId=${p}`, {});
        return `on: https://${p}.web.app`;
      },
    },
    {
      title: `Make the publishing account ${PUBLISHER} and give it its roles`,
      does: [`gcloud iam service-accounts create ${PUBLISHER}`, `roles: ${PUBLISH_ROLES.map(r => r.slice(6)).join(", ")}`],
      async run() {
        let made = false;
        if (!sh("gcloud", ["iam", "service-accounts", "describe", sa, `--project=${p}`, "--format=none"], { allowFail: true }).ok) {
          sh("gcloud", ["iam", "service-accounts", "create", PUBLISHER, "--display-name=GitHub publish", `--project=${p}`, "--format=none"]);
          made = true;
        }
        const added = await grant(p, `serviceAccount:${sa}`, PUBLISH_ROLES);
        return `${made ? "made" : "already there"}, ${added ? `${added} roles added` : "roles already given"}`;
      },
    },
    {
      title: `Add the GitHub secrets ${secrets.webConfig} and ${secrets.serviceAccount}`,
      does: [`gh secret set ${secrets.webConfig} (the web app's settings)`, `gcloud iam service-accounts keys create (a key for ${PUBLISHER}), gh secret set ${secrets.serviceAccount}, then the key file is deleted`],
      async run(ctx) {
        sh("gh", ["secret", "set", secrets.webConfig, `--repo=${ctx.repo}`], { input: ctx.webText });
        const have = JSON.parse(sh("gh", ["secret", "list", `--repo=${ctx.repo}`, "--json", "name"]).out).some(s => s.name === secrets.serviceAccount);
        if (have && !o.newKey) return `${secrets.webConfig} set; ${secrets.serviceAccount} already there (--new-key makes a new one)`;
        const dir = mkdtempSync(join(tmpdir(), "wm-key-")), file = join(dir, "key.json");
        try {
          const r = sh("gcloud", ["iam", "service-accounts", "keys", "create", file, `--iam-account=${sa}`, `--project=${p}`], { allowFail: true });
          if (!r.ok) stop(/disableServiceAccountKeyCreation|Key creation is not allowed/i.test(r.err) ? 'Google refused to make a key ("Key creation is disabled"): a company Google Workspace blocks it. In Google Cloud console › IAM & Admin › Organization Policies (this project), override "Disable service account key creation" to Off (docs/demo.md, "Under a company Google Workspace"), or use your own Google account (gcloud auth login), then run this again.' : `Couldn't make a key:\n${r.err}`);
          sh("gh", ["secret", "set", secrets.serviceAccount, `--repo=${ctx.repo}`], { input: readFileSync(file, "utf8") });
        } finally { rmSync(dir, { recursive: true, force: true }); }
        return "both set";
      },
    },
    o.admin && {
      title: `Add ${o.admin} as the first admin`,
      does: [`allowed/${o.admin} = { admin: true } in the database`],
      async run(ctx) {
        const url = `https://firestore.googleapis.com/v1/projects/${p}/databases/(default)/documents/allowed/${encodeURIComponent(o.admin)}`;
        const now = await ctx.g.call("GET", url, undefined, { missingOk: true });
        if (now?.fields?.admin?.booleanValue === true) return "already an admin";
        await ctx.g.call("PATCH", `${url}?updateMask.fieldPaths=admin`, { fields: { admin: { booleanValue: true } } });
        return "added";
      },
    },
    o.demo && {
      title: "Try the demo's sign-in and nightly reset (only once the project is on Blaze)",
      does: [`gcloud services enable ${DEMO_APIS.join(" ")}`, `the default compute account gets ${DEMO_ROLES.map(r => r.slice(6)).join(", ")}`],
      async run(ctx) {
        const billing = sh("gcloud", ["billing", "projects", "describe", p, "--format=value(billingEnabled)"], { allowFail: true });
        if (billing.out.toLowerCase() !== "true") {
          ctx.noBlaze = true;
          return billing.ok ? "skipped: not on Blaze yet" : `skipped: couldn't tell whether Blaze is on (${billing.err.split("\n")[0]})`;
        }
        sh("gcloud", ["services", "enable", ...DEMO_APIS, "compute.googleapis.com", `--project=${p}`]);
        const compute = await computeAccount(p);
        await grant(p, `serviceAccount:${compute}`, DEMO_ROLES);
        return "services on, roles given";
      },
    },
    !o.demo && {
      title: "Nightly backup (only once the project is on Blaze)",
      does: ["gcloud firestore backups schedules create --recurrence=daily --retention=30d", `the default compute account gets ${BACKUP_ROLES.map(r => r.slice(6)).join(" and ")} (for the server part's nightly export)`],
      async run(ctx) {
        const billing = sh("gcloud", ["billing", "projects", "describe", p, "--format=value(billingEnabled)"], { allowFail: true });
        if (billing.out.toLowerCase() !== "true") {
          ctx.noBlaze = true;
          return billing.ok ? "skipped: not on Blaze yet" : `skipped: couldn't tell whether Blaze is on (${billing.err.split("\n")[0]})`;
        }
        const db = ["--database=(default)", `--project=${p}`];
        const have = JSON.parse(sh("gcloud", ["firestore", "backups", "schedules", "list", ...db, "--format=json"]).out || "[]");
        if (!have.some(s => s.dailyRecurrence)) sh("gcloud", ["firestore", "backups", "schedules", "create", ...db, "--recurrence=daily", "--retention=30d", "--format=none"]);
        sh("gcloud", ["services", "enable", "compute.googleapis.com", `--project=${p}`]);
        const compute = await computeAccount(p);
        await grant(p, `serviceAccount:${compute}`, BACKUP_ROLES);
        return "daily backup kept 30 days, export roles given";
      },
    },
    {
      title: "Add the copy to copies.json",
      does: [`${copyLine(o)}`],
      async run() {
        if (o.listed) return "already there";
        const text = readFileSync(o.copies, "utf8");
        const at = text.lastIndexOf("}", text.lastIndexOf("]"));
        writeFileSync(o.copies, `${text.slice(0, at + 1)},\n    ${copyLine(o)}${text.slice(at + 1)}`);
        const list = JSON.parse(readFileSync(o.copies, "utf8")).copies;
        if (copyProblems(list).length || !list.some(c => c.id === o.id)) stop("copies.json didn't take the new line cleanly: add it by hand (docs/new-customer.md step 6).");
        return "added (not committed yet)";
      },
    },
  ];
  return list.filter(Boolean);
}

// What's left by hand, said at the end.
export function after(o, ctx) {
  const out = [];
  if (ctx.noBlaze) out.push(`Switch ${o.project} to Blaze, with a $1 budget alert (docs/new-customer.md, "By hand"), then run this same command again: it adds ${o.demo ? "what Try the demo needs" : "the nightly backup"} and skips the rest.`);
  out.push(`Commit copies.json (if it changed) on a branch and open a pull request; once it's merged and the tests pass, "Publish to ${o.name}" puts the site at https://${o.project}.web.app`);
  if (o.demo) {
    out.push(`Then open https://${o.project}.web.app and press Try the demo: the first press writes the sample warehouse (docs/demo.md).`);
    return out;
  }
  out.push(`Emails (optional): the Resend key as the secret ${copySecrets(o.id).resendKey} (docs/new-customer.md, "By hand").`);
  out.push(`Then sign in there as ${o.admin}: Set up your warehouse opens.`);
  return out;
}

async function main() {
  const { opts, problems } = readArgs(process.argv.slice(2), (() => { try { return readFileSync(process.argv.find(a => a.startsWith("--copies="))?.slice(9) || COPIES, "utf8"); } catch { return ""; } })());
  if (opts.help) return console.log(USAGE);
  if (problems.length) {
    console.error(`Nothing was changed:\n${problems.map(p => `  - ${p}`).join("\n")}\n\nnode scripts/new-copy.mjs --help says what each option is.`);
    process.exit(1);
  }
  opts.copies ||= COPIES;
  const list = steps(opts);
  if (opts.dryRun) {
    console.log(`Dry run for ${opts.name} (${opts.id}, ${opts.project}${opts.demo ? ", a demo copy" : ""}): nothing is called or changed.\n`);
    list.forEach((s, n) => console.log(`${n + 1}. ${s.title}\n${s.does.map(d => `     ${d}`).join("\n")}`));
    console.log(`\nAfter it, by hand:\n${after(opts, { noBlaze: true }).map(a => `  - ${a}`).join("\n")}`);
    return;
  }
  const ctx = { g: google(opts.project) };
  for (const [n, s] of list.entries()) {
    process.stdout.write(`${n + 1}/${list.length} ${s.title}... `);
    try {
      console.log(await s.run(ctx));
    } catch (e) {
      console.log("stopped");
      console.error(`\n${e instanceof Stop ? e.message : e.stack}\n\nFix that, then run the same command again: the steps already done are skipped.`);
      process.exit(1);
    }
  }
  console.log(`\n${opts.name}'s copy is set up. Left by hand:\n${after(opts, ctx).map(a => `  - ${a}`).join("\n")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
