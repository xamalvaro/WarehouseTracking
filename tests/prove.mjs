// npm run test:prove: shows the browser checks in tests/sabotage.mjs catch what they guard (coding standard 14).
// Breaks the app in every listed way at once, runs the whole browser test (npm run test:e2e), puts the source back
// (always, even when stopped with Ctrl+C), then says for each sabotage whether every check named for it failed.
// Exits 1 when any wasn't caught. Takes as long as one browser run.
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { SABOTAGE, sabotaged, proveReport } from "./sabotage.mjs";

const root = new URL("..", import.meta.url),
  read = f => readFileSync(new URL(f, root), "utf8"),
  broken = sabotaged(read),
  original = Object.fromEntries(Object.keys(broken).map(f => [f, read(f)]));
const restore = () => {
  for (const [f, t] of Object.entries(original)) writeFileSync(new URL(f, root), t);
};
// Ctrl+C, or a stop from outside (a time limit): put the source back first (SU:5b: a stopped run left it broken).
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(sig, () => {
    restore();
    process.exit(130);
  });
let out = "";
try {
  for (const [f, t] of Object.entries(broken)) writeFileSync(new URL(f, root), t);
  console.log(`Broken on purpose in ${SABOTAGE.length} ways; running the browser test…`);
  out = await new Promise(res => {
    let buf = "";
    const p = spawn("npm", ["run", "test:e2e"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", d => (buf += d));
    p.stderr.on("data", d => (buf += d));
    p.on("close", () => res(buf));
  });
} finally {
  restore();
}
const total = out.match(/(\d+) passed, (\d+) failed/);
console.log(total ? `Browser test: ${total[0]}.` : "The browser test didn't finish:\n" + out.slice(-2000));
let missed = 0;
for (const r of proveReport(out)) {
  if (!r.caught) missed++;
  console.log(
    `${r.caught ? "caught    " : "NOT CAUGHT"} ${r.name}` +
      (r.passing.length ? `\n           still passing: ${r.passing.join(" | ")}` : "") +
      (r.neverRan.length ? `\n           never ran (the browser test stopped before it): ${r.neverRan.join(" | ")}` : ""),
  );
}
process.exit(missed || !total ? 1 : 0);
