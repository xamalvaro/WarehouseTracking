// npm run test:prove: shows the browser checks in tests/sabotage.mjs catch what they guard (coding standard 14).
// Breaks the app in every listed way at once, runs the whole browser test (npm run test:e2e), puts the source back
// (always, even when stopped with Ctrl+C), then says for each sabotage whether every check named for it failed.
// Exits 1 when any wasn't caught. Takes as long as one browser run, longer the more lines are broken at once.
// npm run test:prove -- --only=ST:1 breaks only the lines whose name has that text (a ticket's tag), to prove a
// ticket's new checks in one ordinary run; the full run stays for before a merge (retro 2026-12-12, ST:1).
// Add --each (npm run test:prove -- --only=SU:3b --each) to break each line on its own, one run per line, when a run
// with them all broken says NOT CAUGHT: one line that stops a screen showing can hide the others' failures (SU:3b).
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { SABOTAGE, sabotaged, proveReport } from "./sabotage.mjs";

const only = (process.argv.find(a => a.startsWith("--only=")) || "").slice(7),
  // --each (retro 2026-12-12, SU:3b): each line broken on its own, one browser run per line. A line that stops a
  // screen from showing hides the other lines' failures in a run where they're all broken at once.
  each = process.argv.includes("--each"),
  LIST = only ? SABOTAGE.filter(s => s.name.includes(only)) : SABOTAGE;
if (!LIST.length) {
  console.log(`No sabotage line has "${only}" in its name.`);
  process.exit(1);
}
const root = new URL("..", import.meta.url),
  read = f => readFileSync(new URL(f, root), "utf8");
let original = {};
const restore = () => {
  for (const [f, t] of Object.entries(original)) writeFileSync(new URL(f, root), t);
};
// Ctrl+C, or a stop from outside (a time limit): put the source back first (SU:5b: a stopped run left it broken).
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(sig, () => {
    restore();
    process.exit(130);
  });
// Breaks the code in every way listed, runs the browser tests they need, puts the source back. { out, finished }.
async function prove(list) {
  const broken = sabotaged(read, list);
  original = Object.fromEntries(Object.keys(broken).map(f => [f, read(f)]));
  let out = "";
  // GK's browser test for lines without a suite; a new copy's (test:copy) for lines with suite "copy" (SU:3a).
  const runs = [...new Set(list.map(s => (s.suite === "copy" ? "test:copy" : "test:e2e")))];
  try {
    for (const [f, t] of Object.entries(broken)) writeFileSync(new URL(f, root), t);
    console.log(`Broken on purpose in ${list.length === 1 ? `1 way (${list[0].name})` : `${list.length} ways`}${only && list.length > 1 ? ` (those with "${only}")` : ""}; running ${runs.join(" and ")}…`);
    for (const run of runs)
      out += await new Promise(res => {
        let buf = "";
        const p = spawn("npm", ["run", run], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
        p.stdout.on("data", d => (buf += d));
        p.stderr.on("data", d => (buf += d));
        p.on("close", () => res(buf));
      });
  } finally {
    restore();
    original = {};
  }
  const totals = [...out.matchAll(/(\d+) passed, (\d+) failed/g)].map(m => m[0]),
    finished = totals.length === runs.length; // each run finished
  console.log(finished ? `Browser test: ${totals.join("; ")}.` : "The browser test didn't finish:\n" + out.slice(-2000));
  return { out, finished };
}
let missed = 0,
  allFinished = true;
for (const list of each ? LIST.map(s => [s]) : [LIST]) {
  const { out, finished } = await prove(list);
  allFinished &&= finished;
  for (const r of proveReport(out, list)) {
    if (!r.caught) missed++;
    console.log(
      `${r.caught ? "caught    " : "NOT CAUGHT"} ${r.name}` +
        (r.passing.length ? `\n           still passing: ${r.passing.join(" | ")}` : "") +
        (r.neverRan.length ? `\n           never ran (the browser test stopped before it): ${r.neverRan.join(" | ")}` : ""),
    );
  }
}
process.exit(missed || !allFinished ? 1 : 0);
