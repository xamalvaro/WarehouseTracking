// Quick checks of the app as a whole: What's new, error reports, animations, the 3D scene and its wording.
import { test } from "node:test";
import assert from "node:assert/strict";
import { srcFiles, appSource } from "../app-source.mjs";
import { readFileSync } from "node:fs";
import { newsToShow, NEWS_LINE_MAX, NEWS_SHOWN_MAX } from "../../src/whats-new.js";
import { WHATS_NEW, WHATS_NEW_FILES } from "../whats-new-files.mjs";
import { sceneOf } from "../../src/scene3d.js";
import { errorReport, cleanReport, sameError, ERROR_MAX } from "../../src/errors.js";

// Retro 2026-12-15 (3D and the Lights slider): the sun stop carried data-lights="day", so the page's own
// [data-lights=day] colours (style.css) matched it and it went dark-on-dark at night. Only the page itself (<html>,
// set by script) carries the Lights, larger text and 3D markers; nothing in index.html or src/ writes one on an element.
test("only the page itself carries the Lights, larger text and 3D markers", () => {
  const files = ["index.html", ...srcFiles()];
  const bad = files.flatMap(f =>
    readFileSync(new URL("../../" + f, import.meta.url), "utf8")
      .split("\n")
      .filter(l => /[\s"'`]data-(lights|text|tilt|pref)=/.test(l))
      .map(l => f + ": " + l.trim().slice(0, 100)),
  );
  assert.deepEqual(bad, [], "a data-lights, data-text, data-tilt or data-pref on an element: the page's colour rules match it too");
});

// Retro (how-to clips, PR 80; Alvaro, 2026-12-17: "add the test to this PR"): an animation that loops forever has a
// Pause. The browser check covers the five how-to clips; this covers any later loop. A CSS rule that loops (infinite)
// needs a rule pausing it under its first class with .paused (".clip .a" → ".clip.paused …{animation-play-state:paused}"),
// and a script's animate() never loops (iterations: Infinity) without one written for it.
test("every looping animation has a Pause", () => {
  const css = readFileSync(new URL("../../src/style.css", import.meta.url), "utf8").replace(/\/\*[^]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  const loops = rules.filter(r => /\binfinite\b/.test(r.body));
  assert.ok(loops.length >= 1, "found the how-to clips' loop");
  const pausers = rules.filter(r => /animation-play-state\s*:\s*paused/.test(r.body)).map(r => r.sel).join(",");
  for (const r of loops)
    for (const s of r.sel.split(",")) {
      const first = (s.trim().match(/^\.[\w-]+/) || [""])[0];
      assert.ok(first && pausers.includes(`${first}.paused`), `"${s.trim()}" loops forever with no ${first || "class"}.paused rule pausing it`);
    }
  const js = appSource() + "\n" + ["clips.js", "editor.js", "floor3d.js", "customer.js"].map(f => readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8")).join("\n");
  assert.ok(!/iterations\s*:\s*Infinity/.test(js), "an animate() loops forever: give it a Pause and a browser check like the how-to clips'");
});

// ---------- What's new (8C) ----------

test("what's new: each entry is a file named by when it was written (YYYYMMDDHHMM.json), one to three plain lines, nothing else", () => {
  for (const f of WHATS_NEW_FILES) assert.match(f, /^(\d|1[0-3]|20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d)\.json$/, `src/whats-new/${f}: name a new entry by the date and time, like 202612181930.json`);
  WHATS_NEW.forEach(e => {
    assert.deepEqual(Object.keys(e).filter(x => !["n", "map", "customer"].includes(x)), [], `entry ${e.n}: unknown key`);
    const lines = [...(e.map || []), ...(e.customer || [])];
    assert.ok(lines.length >= 1 && lines.length <= 3, `entry ${e.n}: one to three lines`);
    for (const l of lines) {
      assert.ok(typeof l === "string" && l.length <= NEWS_LINE_MAX && /^[A-Z0-9“"]/.test(l) && /[.!?]$/.test(l), `entry ${e.n}: "${l}" is a sentence of at most ${NEWS_LINE_MAX} characters`);
      assert.doesNotMatch(l, /\b(sync|firestore|firebase|cache|PR|commit|deploy|bug fix)\b/i, "no technical words on screen (standard 9)");
    }
  });
});

test("what's new: a new phone shows nothing; a phone shows what it hasn't seen, for its own page, newest first", () => {
  const L = [{ n: 3, map: ["C."], customer: ["Cc."] }, { n: 2, map: ["B."] }, { n: 1, map: ["A."] }];
  assert.deepEqual(newsToShow(null, "map", false, L), { lines: [], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(null, "map", true, L), { lines: ["C.", "B.", "A."], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(1, "map", false, L), { lines: ["C.", "B."], more: 0, mark: 3 });
  assert.deepEqual(newsToShow(2, "customer", false, L).lines, ["Cc."]);
  assert.deepEqual(newsToShow(3, "map", true, L).lines, []);
  assert.deepEqual(newsToShow(1, "customer", false, [{ n: 2, map: ["B."] }, { n: 1, map: ["A."] }]), { lines: [], more: 0, mark: 2 });
  const many = Array.from({ length: 6 }, (_, k) => ({ n: 6 - k, map: ["L" + (6 - k) + "."] }));
  assert.deepEqual(newsToShow(0, "map", false, many), { lines: ["L6.", "L5.", "L4.", "L3."].slice(0, NEWS_SHOWN_MAX), more: 6 - NEWS_SHOWN_MAX, mark: 6 });
});

// ---- 3D view (2026-12-17): an item on a shelf stopped the whole 3D view from opening ("r is not defined": the
// shelf loop used the rack loop's bay levels). Shelves have no bays.
test("3D view: an item on a shelf is drawn on its level, and the scene builds", () => {
  const sc = sceneOf({
    plan: [{ kind: "building", x: 0, y: 0, w: 400, h: 300 }],
    racks: [],
    shelves: [{ id: "S1", name: "Shelf 1", b: { x: 10, y: 10, w: 73, h: 24 }, len: 73, reach: "f", levels: [{ id: "l1", clear: 20 }, { id: "l2", clear: 20 }] }],
    items: [{ id: "a", rack: "S1", side: "f", level: "l2", at: 0, l: 20, w: 20, h: 10, type: "box" }],
    floor: [],
    pinned: [],
    fpu: 0.1,
    tone: { pallet: "#a00", box: "#0a0" },
  });
  const a = sc.loads.find(o => o.id === "a");
  assert.ok(a, "the shelf item is drawn");
  assert.ok(a.y > 0, "on the upper level, not the floor");
});

// ---------- Errors on phones reach Alvaro (src/errors.js, docs/error-alerts.md) ----------
test("error reports: only the app's own errors, only what they say, each cut to size", () => {
  const at = { origin: "https://x.web.app", page: "/", agent: "Phone", now: 5 };
  const e = new TypeError("Cannot read properties of undefined (reading 'rack')");
  const r = errorReport({ error: e, message: e.message, filename: "https://x.web.app/assets/app.js" }, at);
  assert.equal(r.message, "TypeError: Cannot read properties of undefined (reading 'rack')");
  assert.ok(r.stack.includes("app.test.js") && r.page === "/" && r.at === 5);
  assert.equal(errorReport({ reason: new Error("Save failed") }, at).message, "Save failed", "a promise nobody caught");
  assert.equal(errorReport({ error: e, message: e.message, filename: "chrome-extension://abc/x.js" }, at), null, "an extension's error isn't ours");
  assert.equal(errorReport({ message: "Script error.", filename: "" }, at), null);
  assert.equal(errorReport({ message: "ResizeObserver loop completed with undelivered notifications." }, at), null);
  const big = cleanReport({ message: "m".repeat(999), stack: "s".repeat(9999), page: "/", email: "jo@example.com", name: "Jo" });
  assert.equal(big.message.length, ERROR_MAX.message);
  assert.equal(big.stack.length, ERROR_MAX.stack);
  assert.deepEqual(Object.keys(big).sort(), ["agent", "at", "message", "online", "page", "stack"], "nothing it doesn't know, like an email");
  assert.equal(cleanReport({ message: "  " }), null);
  assert.equal(cleanReport("boom"), null);
  assert.ok(sameError(r, { ...r, at: 9 }) && !sameError(r, { ...r, message: "other" }));
});

test("UX 5: a level is written by lvWords, never as its name plus \"level\" (\"Level 2 level\" on numbered levels)", () => {
  const src = appSource(),
    bad = src.split("\n").filter(l => /\.name\)?\}\s+level\b/.test(l) && !/^\s*!lv \? "\? level"/.test(l));
  assert.deepEqual(bad, [], "write the level with lvWords(level) (\"Middle level\", \"level 2\")");
});
