// Quick checks of the company's name and logo, themes, people, sign-in and what you track.
import { test } from "node:test";
import assert from "node:assert/strict";
import { srcFiles } from "../app-source.mjs";
import { readFileSync } from "node:fs";
import {
  NAME_MAX, CONTACT_MAX, contactProblem, LOGO_MAX_BYTES, LOGO_MAX_CHARS, LOGO_H, LOGO_W, LOGO_SHOWN_H, cleanName,
  nameProblem, goodLogo, logoBytes, companyOf, tabTitle, logoSizes, THEMES, START_THEME, shownTheme, themeName,
} from "../../src/company.js";
import { cleanEmail, emailProblem, inviteLink, peopleInOrder, roleWords, EMAIL_MAX } from "../../src/people.js";
import * as SI from "../../src/signin.js";
import { fieldsOf, fieldBoxes, checkFields } from "../../src/fields.js";
import { readItems as readOwn } from "../../src/importcsv.js";

test("company (SU:2b): a name is 1 to 60 characters, not only spaces; a bad saved name or logo shows the starting name and no logo", () => {
  assert.equal(cleanName("  Acme   Storage "), "Acme Storage");
  assert.equal(nameProblem("   "), "Type the company's name.");
  assert.equal(nameProblem("x".repeat(NAME_MAX)), "");
  assert.match(nameProblem("x".repeat(NAME_MAX + 1)), /at most 60/);
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.deepEqual(companyOf({ name: " Acme  Storage ", logo: png, theme: "blue" }, "Start Co"), { name: "Acme Storage", logo: png, theme: "blue", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.deepEqual(companyOf(null, "Start Co"), { name: "Start Co", logo: null, theme: "amber", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.deepEqual(companyOf({ name: "  ", logo: "data:image/svg+xml;base64,PHN2Zz4=", theme: "red" }, "Start Co"), { name: "Start Co", logo: null, theme: "amber", tooLongDays: 90, contact: "", fields: { po: true, itemNo: true, own: [] } });
  assert.equal(companyOf({ logo: "javascript:alert(1)" }, "S").logo, null);
  assert.equal(companyOf({ logo: "https://example.com/a.png" }, "S").logo, null);
  assert.equal(companyOf({ logo: "data:image/png;base64," + "A".repeat(LOGO_MAX_CHARS) }, "S").logo, null);
  assert.equal(tabTitle("Acme Storage"), "Warehouse map · Acme Storage");
  // Who to contact on the not-authorized page: tidied; only spaces, too long or not text is none.
  assert.equal(companyOf({ contact: "  Maria  L., 909-555-0100 " }, "S").contact, "Maria L., 909-555-0100");
  for (const c of ["   ", "x".repeat(CONTACT_MAX + 1), 5]) assert.equal(companyOf({ contact: c }, "S").contact, "");
  assert.equal(contactProblem("x".repeat(CONTACT_MAX)), "");
  assert.match(contactProblem("x".repeat(CONTACT_MAX + 1)), /at most 100/);
});
test("company (SU:2b): 100 KB of logo fits under the database's limit, and firestore.rules uses the same numbers", () => {
  const full = "data:image/jpeg;base64," + "A".repeat(Math.ceil(LOGO_MAX_BYTES / 3) * 4);
  assert.ok(full.length <= LOGO_MAX_CHARS && logoBytes(full) >= LOGO_MAX_BYTES, `${full.length} ${logoBytes(full)}`);
  assert.equal(logoBytes("data:image/png;base64,QUJD"), 3);
  assert.equal(logoBytes("data:image/png;base64,QUI="), 2);
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"),
    block = rules.slice(rules.indexOf("function validCompany"), rules.indexOf("match /meta/company"));
  assert.match(block, new RegExp(`d\\.logo\\.size\\(\\) <= ${LOGO_MAX_CHARS}\\b`));
  assert.match(block, new RegExp(`str\\(d\\.name, 1, ${NAME_MAX}\\)`));
  assert.match(block, new RegExp(`str\\(d\\.contact, 1, ${CONTACT_MAX}\\)`));
  assert.ok(goodLogo("data:image/webp;base64,UklGRg==") && !goodLogo("data:image/gif;base64,R0lG"));
});
test("company (SU:2b): a logo is shrunk to at most 480 × 120, never made bigger, down to 40 px tall", () => {
  const s = logoSizes(4000, 1000);
  assert.deepEqual(s[0], [LOGO_W, LOGO_H]);
  assert.deepEqual(s[s.length - 1], [160, LOGO_SHOWN_H]);
  assert.ok(s.every(([w, h], i) => i === 0 || (w <= s[i - 1][0] && h <= s[i - 1][1])));
  assert.deepEqual(logoSizes(60, 30)[0], [60, 30]); // a small logo isn't made bigger
  assert.deepEqual(logoSizes(3000, 100)[0], [480, 16]); // a very wide one is held by its width
  assert.ok(logoSizes(3000, 3000).every(([w, h]) => w <= LOGO_W && h <= LOGO_H));
  assert.deepEqual(logoSizes(0, 10), []);
  // The smallest size always fits in 100 KB, even unpacked (4 bytes a pixel).
  const [w, h] = s[s.length - 1];
  assert.ok(w * h * 4 < LOGO_MAX_BYTES);
});

test("themes (SU:2c): THEMES, firestore.rules and src/theme.css name the same themes; a phone's own choice goes first", () => {
  const ids = THEMES.map(t => t.id);
  assert.equal(START_THEME, "amber");
  assert.equal(new Set(ids).size, ids.length);
  ids.forEach(id => assert.match(id, /^[a-z]+$/, "index.html only takes plain lowercase ids"));
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"),
    block = rules.slice(rules.indexOf("function validCompany"), rules.indexOf("match /meta/company")),
    listed = (block.match(/d\.theme in \[([^\]]*)\]/) || [, ""])[1].match(/'([a-z]+)'/g)?.map(x => x.slice(1, -1));
  assert.deepEqual(listed, ids, "firestore.rules' theme list");
  assert.match(block, /hasOnly\(\['name', 'logo', 'theme', 'tooLongDays', 'contact', 'fields'\]\)/);
  const css = readFileSync(new URL("../../src/theme.css", import.meta.url), "utf8");
  for (const id of ids) {
    const night = css.match(new RegExp(`\\[data-theme=${id}\\]\\{([^}]*)\\}`)), day = css.match(new RegExp(`\\[data-theme=${id}\\]\\[data-lights=day\\]\\{([^}]*)\\}`));
    assert.ok(night && /--accent:/.test(night[1]) && /--accentT:/.test(night[1]) && /--onAccent:/.test(night[1]), `${id}: night colours in src/theme.css`);
    assert.ok(day && /--accentT:/.test(day[1]), `${id}: day writing colour in src/theme.css`);
  }
  assert.ok(!/\[data-theme=(day|night)\]/.test(css), "Lights are data-lights, not data-theme");
  // The not-authorized page (UI review 10) can't load src/theme.css: it carries the same theme lines.
  const na = readFileSync(new URL("../../public/not-authorized.html", import.meta.url), "utf8");
  for (const line of css.split("\n").filter(l => l.startsWith("[data-theme="))) assert.ok(na.includes(line), `public/not-authorized.html: ${line}`);
  assert.equal(shownTheme("teal", "blue"), "teal");
  assert.equal(shownTheme(null, "blue"), "blue");
  assert.equal(shownTheme("orange", "red"), "amber");
  assert.equal(themeName("purple"), "Purple");
});

test("themes (SU:2c): no colour named amber is left in the app's code (it is --accent, which follows the theme)", () => {
  for (const f of ["src/style.css", "src/editor.js", "index.html", ...srcFiles().filter(f => /^src\/app[./]/.test(f))]) {
    const t = readFileSync(new URL("../../" + f, import.meta.url), "utf8");
    // The Amber theme's own colours live only in src/theme.css.
    assert.ok(!/--amber/.test(t) && (!/#ffb547|rgba\(255, ?181, ?71/i.test(t)), f);
  }
});

// Retro SU:2 (2026-12-11): a colour renamed or mistyped is invisible to every browser check (the guide's arrows kept
// --amberT after it became --accentT, and .netpill.err used a --bad that never existed). Every var(--name) the app uses
// is set somewhere in src/style.css or src/theme.css, or has a fallback.
test("every colour name the app uses (var(--name)) is set in src/style.css or src/theme.css", () => {
  const read = f => readFileSync(new URL("../../" + f, import.meta.url), "utf8"),
    css = read("src/style.css") + read("src/theme.css"),
    set = new Set([...css.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map(m => m[1])),
    files = ["src/style.css", "src/driver/driver.css", "index.html", ...srcFiles()],
    missing = files.flatMap(f => [...read(f).matchAll(/var\((--[\w-]+)\s*([,)])/g)].filter(m => m[2] === ")" && !set.has(m[1])).map(m => `${f}: ${m[1]}`));
  assert.deepEqual([...new Set(missing)], []);
});

test("people (SU:5a): a typed email is checked like the database rules check it", () => {
  // The rules' own pattern and length (firestore.rules, goodEmail), so the screen and the rules can't drift apart.
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"),
    m = rules.match(/function goodEmail\(e\) \{\s*return e\.size\(\) <= (\d+) && e == e\.lower\(\) && e\.matches\('([^']+)'\);/);
  assert.ok(m, "goodEmail in firestore.rules");
  assert.equal(Number(m[1]), EMAIL_MAX);
  const ruleOk = e => e.length <= EMAIL_MAX && e === e.toLowerCase() && new RegExp("^(?:" + m[2].replace(/\\\\/g, "\\") + ")$").test(e);
  const tries = ["jo@example.com", "jo.park@acme.co.uk", "a+b@x.io", "nobody", "a@b", "@acme.com", "jo park@acme.com", "jo@acme.com.",
    "jo@@acme.com", "jo/x@acme.com", "x".repeat(250) + "@a.co", "x".repeat(245) + "@a.co"];
  for (const t of tries) assert.equal(emailProblem(t) === "", ruleOk(cleanEmail(t)), t);
  assert.equal(cleanEmail("  Jo.Park@ACME.com "), "jo.park@acme.com");
  assert.equal(emailProblem("  Jo.Park@ACME.com "), "");
  assert.equal(emailProblem("   "), "Type the person's email.");
  assert.match(emailProblem("jo"), /isn't an email/);
});
test("people (SU:5a): you first, then admins, then workers, each A to Z", () => {
  const l = [{ email: "zed@x.com", admin: false }, { email: "kim@x.com", admin: true }, { email: "me@x.com", admin: true }, { email: "abe@x.com", admin: false }, { email: "ann@x.com", admin: true }];
  assert.deepEqual(peopleInOrder(l, "me@x.com").map(p => p.email), ["me@x.com", "ann@x.com", "kim@x.com", "abe@x.com", "zed@x.com"]);
  assert.equal(roleWords(l[2], "me@x.com"), "Admin · You");
  assert.equal(roleWords(l[0], "me@x.com"), "Worker");
});
test("Send invite (8A): an email to the person with the map's address and how to sign in, every part encoded", () => {
  const open = h => { const u = new URL(h); return { to: decodeURIComponent(u.pathname), raw: u.pathname, subject: u.searchParams.get("subject"), body: u.searchParams.get("body") }; };
  const w = open(inviteLink({ to: "jo+yard&co@example.com", company: "Cedar & Sons", site: "https://map.example.com/", admin: true, from: "Sam R." }));
  assert.equal(w.raw, "jo%2Byard%26co@example.com", "the @ stays readable, the rest is encoded");
  assert.equal(w.to, "jo+yard&co@example.com");
  assert.equal(w.subject, "You're on the Cedar & Sons warehouse map");
  assert.match(w.body, /added you to the Cedar & Sons warehouse map as an admin\./);
  assert.match(w.body, /Open it here: https:\/\/map\.example\.com\/\n/);
  assert.match(w.body, /Sign in with this email, jo\+yard&co@example\.com:\n- If it's a Google account, press Sign in with Google\.\n- If not, press "First time\? Create a password"/);
  assert.match(w.body, /\n\nSam R\.$/);
  const c = open(inviteLink({ to: "dana@example.com", company: "Cedar", site: "https://m.example.com/", customer: "Acme Steel" }));
  assert.equal(c.subject, "See your goods stored at Cedar");
  assert.match(c.body, /see Acme Steel's goods stored at Cedar/);
  assert.doesNotMatch(c.body, /as an admin/);
});

// SU:5b: the sign-in screen's checks and words (src/signin.js); src/main.js does the signing in.
test("password sign-in (SU:5b): emails, passwords of at least 8 characters, and a name", () => {
  assert.equal(SI.signInEmailProblem(" Jo.Park@Example.com "), "");
  assert.match(SI.signInEmailProblem("  "), /Type your email/);
  assert.match(SI.signInEmailProblem("jo park"), /isn't an email/);
  assert.equal(SI.PASSWORD_MIN, 8);
  assert.match(SI.passwordProblem(""), /Type a password/);
  assert.match(SI.passwordProblem("1234567"), /at least 8/);
  assert.equal(SI.passwordProblem("12345678"), "");
  assert.equal(SI.passwordProblem("       x"), "", "spaces count: kept exactly as typed");
  assert.match(SI.passwordProblem("x".repeat(4097)), /too long/);
  assert.equal(SI.cleanName("  Jo   Park "), "Jo Park");
  assert.match(SI.nameProblem(" "), /Type your name/);
  assert.equal(SI.nameProblem("x".repeat(SI.NAME_MAX)), "");
  assert.match(SI.nameProblem("x".repeat(SI.NAME_MAX + 1)), /at most 60/);
  // A name the rules take as who moved an item ("by", 1 to 60 characters, firestore.rules) once shortened to "Jo P.".
  assert.ok(/str\(d\.by, 1, 60\)/.test(readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8")));
});
test("password sign-in (SU:5b): who must confirm their email, who has Google, and what each refusal says", () => {
  assert.equal(SI.needsConfirming({ emailVerified: false }), true);
  assert.equal(SI.needsConfirming({ emailVerified: true }), false);
  assert.equal(SI.needsConfirming(null), false);
  assert.equal(SI.hasGoogle({ providerData: [{ providerId: "password" }] }), false);
  assert.equal(SI.hasGoogle({ providerData: [{ providerId: "password" }, { providerId: "google.com" }] }), true);
  // Wrong password and no account read the same, so nobody learns who has one.
  for (const c of ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"]) assert.match(SI.authWords(c, "signIn"), /don't match/);
  assert.match(SI.authWords("auth/network-request-failed", "signIn"), /offline/);
  assert.match(SI.authWords("anything", "signIn", false), /offline/);
  assert.match(SI.authWords("auth/operation-not-allowed", "signIn"), /isn't switched on/);
  assert.match(SI.authWords("auth/email-already-in-use", "create"), /already has/);
  assert.match(SI.authWords("auth/too-many-requests", "reset"), /Too many tries/);
  assert.match(SI.authWords("auth/something-new", "create"), /Couldn't create/);
  assert.match(SI.authWords("auth/account-exists-with-different-credential", "google"), /signs in with a password/);
  assert.match(SI.authWords("auth/something-new", "google"), /with Google/);
  // No technical words on screen (standard 9).
  for (const c of ["auth/invalid-credential", "auth/email-already-in-use", "auth/weak-password", "auth/operation-not-allowed", "auth/account-exists-with-different-credential", "auth/x"])
    for (const step of ["signIn", "google", "create", "reset", "confirm"]) assert.doesNotMatch(SI.authWords(c, step), /auth\/|firebase|credential/i);
});

// ---- What you track (wave 5) ----
test("what you track: a saved choice is read safely, a field holding values can't be removed, new ones take a free slot; Import reads an own column", () => {
  assert.deepEqual(fieldsOf(null), { po: true, itemNo: true, own: [] });
  // Bad entries left out: a slot that doesn't exist, an empty name, a second c1.
  const F = fieldsOf({ po: false, own: [{ id: "c1", name: " BOL ", on: true }, { id: "c9", name: "X", on: true }, { id: "c2", name: " ", on: true }, { id: "c1", name: "Again", on: true }, { id: "c3", name: "Seal #", on: false }] });
  assert.deepEqual(F, { po: false, itemNo: true, own: [{ id: "c1", name: "BOL", on: true }, { id: "c3", name: "Seal #", on: false }] });
  assert.deepEqual(fieldBoxes(F).map(b => b.key), ["itemNo", "c1"]);
  const items = [{ c1: "B-1" }, { c3: "" }];
  const rows = own => ({ po: true, itemNo: false, own });
  assert.match(checkFields(F, rows([{ id: "c1", name: "", on: true }]), items).problem, /1 item has a BOL, so it can't be removed/);
  assert.match(checkFields(F, rows([{ id: "", name: "item#", on: true }]), items).problem, /already has/);
  assert.match(checkFields(F, rows([{ id: "", name: "Seal", on: true }, { id: "", name: " seal ", on: true }]), items).problem, /can't both be called/);
  // Seal # (empty everywhere) removed, BOL renamed, a new field takes c2 (the first slot no field still has).
  assert.deepEqual(checkFields(F, rows([{ id: "c1", name: "Bill of lading", on: false }, { id: "c3", name: "", on: true }, { id: "", name: "Seal", on: true }, { id: "", name: "", on: true }]), items).fields,
    { po: true, itemNo: false, own: [{ id: "c1", name: "Bill of lading", on: false }, { id: "c2", name: "Seal", on: true }] });
  // A card drawn before another admin turned PO off and added Seal: saving only an untick of BOL keeps both of theirs.
  const drawn = rows([{ id: "c1", name: "BOL", on: true }]);
  const now = { po: false, itemNo: false, own: [{ id: "c1", name: "BOL", on: true }, { id: "c3", name: "Seal", on: true }] };
  assert.deepEqual(checkFields(now, { ...drawn, own: [{ id: "c1", name: "BOL", on: false }] }, items, { ...drawn, po: true }).fields,
    { po: false, itemNo: false, own: [{ id: "c1", name: "BOL", on: false }, { id: "c3", name: "Seal", on: true }] });
  const r = readOwn("Length,Width,Height,B O L\n10,10,10,BOL-1\n10,10,10,\n10,10,10," + "x".repeat(101), [], [{ id: "c1", name: "BOL" }]);
  assert.deepEqual([r.ready[0].item.c1, "c1" in r.ready[1].item, String(r.refused[0].why), r.ignored], ["BOL-1", false, "BOL is over 100 characters", []]);
});
