// Which copy of the app this is (ADR 0015: one copy per customer warehouse, each its own website and database, all from
// this code). The build puts the copy's line from copies.json in as __COPY__ (vite.config.js); the Firebase project id
// picks the line when publishing (scripts/build-live.mjs). Unit tests in Node and `npm run dev` get GK's copy.
// No Firebase and no page here.
/* global __COPY__ */
export const GK_COPY = Object.freeze({ id: "gk", project: "warehousepackagetracking", name: "GK Logistics", builtInPlan: true });

// The copy this build is for: { id, project, name, builtInPlan }.
//   name         the company's name, shown at the top, in the browser tab, on the "not authorized" page and as the
//                installed app's name (SU:2b lets an admin change it on screen).
//   builtInPlan  true: GK's built-in floor plan and racks (GK's copy only). false: a new copy starts with the walls only,
//                no racks or shelves, and is set up on screen.
//   demo         optional, true only on a demo copy for buyers (9C, ADR 0026): the sign-in screen offers Try the demo,
//                and the server part puts the sample warehouse back every night instead of sending emails.
//   early        optional, true on a copy that takes every new version first (Test and the demo): GitHub publishes it on
//                every green push to main. Every other copy (GK and each paying client) waits for Publish to clients
//                (README, Publishing by itself), so a mistake the tests miss reaches the early copies only.
//   ask          optional, true on a copy with Ask (ADR 0035): the button shows, and the server part answers it. It needs
//                the copy's GitHub secret ASK_KEY_<ID>, or nothing is published to it.
export const COPY = Object.freeze(typeof __COPY__ === "object" && __COPY__ ? { ...__COPY__ } : { ...GK_COPY });

// The rules every line in copies.json keeps; refused lines say why. Used by vite.config.js, scripts/build-live.mjs and
// the unit tests (so a mistake in copies.json stops the tests, not a publish halfway through the copies).
export function copyProblems(list) {
  const out = [];
  if (!Array.isArray(list) || !list.length) return ["copies.json must list at least one copy (GK's)."];
  const ids = new Set(), projects = new Set();
  list.forEach((c, n) => {
    const at = `copies.json, copy ${n + 1}`;
    if (!c || typeof c !== "object") return out.push(`${at} isn't a { } line.`);
    const extra = Object.keys(c).filter(k => !["id", "project", "name", "builtInPlan", "demo", "early", "ask"].includes(k));
    if (extra.length) out.push(`${at} has ${extra.join(", ")}, which isn't read (id, project, name, builtInPlan, demo, early, ask).`);
    // GK is a paying client: it takes a new version only with Publish to clients, never first.
    if ("early" in c && c.early !== true) out.push(`${at}: early is true on a copy that takes new versions first, or left out.`);
    else if (c.early === true && c.id === "gk") out.push(`${at}: GK's copy can't be early (it takes new versions with Publish to clients).`);
    // A demo copy's database is emptied every night (functions/demo.js): never GK's, never by a typo like "demo": "no".
    if ("demo" in c && c.demo !== true) out.push(`${at}: demo is true on a demo copy, or left out.`);
    else if (c.demo === true && c.id === "gk") out.push(`${at}: GK's copy can't be a demo copy (a demo's data is put back every night).`);
    if ("ask" in c && c.ask !== true) out.push(`${at}: ask is true on a copy with Ask, or left out.`);
    if (typeof c.id !== "string" || !/^[a-z][a-z0-9]{1,19}$/.test(c.id))
      out.push(`${at}: id must be 2 to 20 small letters or digits, starting with a letter (it names the copy's GitHub secrets).`);
    else if (ids.has(c.id)) out.push(`${at}: id "${c.id}" is used twice.`);
    else ids.add(c.id);
    if (typeof c.project !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(c.project))
      out.push(`${at}: project must be the Firebase project id (Firebase console › Project settings › Project ID).`);
    else if (projects.has(c.project)) out.push(`${at}: project "${c.project}" is used twice.`);
    else projects.add(c.project);
    if (typeof c.name !== "string" || !c.name.trim() || c.name.length > 60 || !/^[\p{L}\p{N} &.,'()-]+$/u.test(c.name))
      out.push(`${at}: name must be the company's name, 1 to 60 letters, digits, spaces and & . , ' ( ) -.`);
    if (typeof c.builtInPlan !== "boolean") out.push(`${at}: builtInPlan must be true or false.`);
    else if (c.builtInPlan !== (c.id === "gk")) out.push(`${at}: builtInPlan is true for GK's copy only (GK's floor plan and racks).`);
  });
  if (!ids.has("gk")) out.push("copies.json must keep GK's copy (id gk).");
  return out;
}

// The copies one publish goes to (.github/workflows/tests.yml): a push to main reaches the early copies and every demo
// copy only; Publish to clients (clients true) reaches every copy on the list. smooth: the frame-rate check passed.
// Anything but true leaves the demo copies only (Alvaro, 2026-12-22): GK, Test and every copy added later wait for it.
export const copiesToPublish = (list, clients, smooth) =>
  list.filter(c => c.demo === true || (smooth === true && (clients || c.early === true)));

// The company's name as written into a page (index.html, %COPY_NAME%): vite.config.js and scripts/build-live.mjs.
export const escHtml = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The GitHub secrets that publish a copy: GK's keep their first names, every other copy's end in its id. resendKey is
// optional: once it is set, the copy's server part (emails and the nightly backup, ADR 0021) is published too.
export const copySecrets = id => {
  const end = id === "gk" ? "" : "_" + id.toUpperCase();
  return { webConfig: "FIREBASE_WEB_CONFIG" + end, serviceAccount: "FIREBASE_SERVICE_ACCOUNT" + end, resendKey: "RESEND_API_KEY" + end, askKey: "ASK_KEY" + end };
};
