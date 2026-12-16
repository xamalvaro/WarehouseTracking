// Test data for the emulators: the allowed list and a warehouse full of made-up items.
// Writes straight to the Firestore emulator (bypassing the rules), never to a live project.
import { codeFor } from "../src/model.js";
import { DEFAULT_RACK_SETUP } from "../src/racks.js";

export const PROJECT = "demo-warehouse";
const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const base = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const H = { Authorization: "Bearer owner", "content-type": "application/json" };

export const clearAll = () => fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
export const clearAuth = () => fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });

// Firestore REST values.
function val(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(val) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
}
export async function put(path, data) {
  const r = await fetch(`${base}/${path}`, { method: "PATCH", headers: H, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, val(x)])) }) });
  if (!r.ok) throw new Error(`seed ${path}: ${r.status} ${await r.text()}`);
}
// Many documents in one request.
export async function putMany(docs) {
  for (let i = 0; i < docs.length; i += 300) {
    const writes = docs.slice(i, i + 300).map(([path, data]) => ({ update: { name: `projects/${PROJECT}/databases/(default)/documents/${path}`, fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, val(x)])) } }));
    const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes }) });
    if (!r.ok) throw new Error(`seed commit: ${r.status} ${await r.text()}`);
  }
}
export async function get(path) {
  const r = await fetch(`${base}/${path}`, { headers: H });
  if (r.status === 404) return null;
  const j = await r.json();
  return j.fields ? unval({ mapValue: { fields: j.fields } }) : null;
}
export async function list(coll) {
  const out = [];
  let token = "";
  do {
    const r = await fetch(`${base}/${coll}?pageSize=300${token ? "&pageToken=" + encodeURIComponent(token) : ""}`, { headers: H });
    const j = await r.json();
    for (const d of j.documents || []) out.push({ id: d.name.split("/").pop(), ...unval({ mapValue: { fields: d.fields || {} } }) });
    token = j.nextPageToken || "";
  } while (token);
  return out;
}
function unval(v) {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return new Date(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(unval);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, unval(x)]));
  return undefined;
}
// An account on the allowed list. Admins ({ admin: true }) can also change rack sizes and the floor plan.
export const allow = (email, extra = {}) => put(`allowed/${encodeURIComponent(email)}`, extra);
// Deletes one document (bypassing the rules), like an item a check put in only for itself.
export const remove = path => fetch(`${base}/${path}`, { method: "DELETE", headers: H });
export const disallow = email => fetch(`${base}/allowed/${encodeURIComponent(email)}`, { method: "DELETE", headers: H });

// A full warehouse of made-up items, the same every time (racks 1 to 5, both sides, every level 45-90% full).
const FACES = [["R1", "e"], ["R2", "w"], ["R2", "e"], ["R3", "w"], ["R3", "e"], ["R4", "w"], ["R4", "e"], ["R5", "w"]];
const LEVELS = [["bottom", 90], ["middle", 60], ["top", 75]];
export function warehouse({ fill = 1, now = Date.now() } = {}) {
  let seed = 20261204; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (a, b) => Math.round(a + rnd() * (b - a)), people = ["Sam R.", "Ana T.", "Lee K.", "Jo M.", "Max P."];
  const out = []; let job = 4100, n = 0;
  for (const [rack, side] of FACES) for (const [level, clear] of LEVELS) {
    const len = DEFAULT_RACK_SETUP.racks.find(r => r.id === rack).len, target = (.45 + rnd() * .45) * fill;
    let at = 2;
    for (;;) {
      const r = rnd(), type = r < .6 ? "pallet" : r < .75 ? "crate" : r < .85 ? "box" : r < .93 ? "unpal" : "stock";
      const d = type === "pallet" ? { l: 40, w: 48, h: between(30, clear - 6) } : type === "crate" ? { l: 36, w: 44, h: between(24, Math.min(46, clear - 6)) }
        : type === "box" ? { l: between(14, 24), w: between(12, 20), h: between(10, 20) } : type === "unpal" ? { l: 36, w: 32, h: between(20, 40) } : { l: 36, w: 22, h: between(12, 30) };
      const wd = Math.min(d.l, d.w);
      if (at + wd > target * len) break;
      const id = "seed" + String(n).padStart(4, "0");
      out.push([`items/${id}`, { code: codeFor(n), job: "Job " + job++, po: "PO-" + between(10000, 99999), type, ...d, rack, side, level, at,
        flag: false, by: people[n % 5], t: now - between(1, 72 * 60) * 60000, addedAt: now - 20 * 864e5, note: "", status: "stored" }]);
      at += wd + 2 + (rnd() < .2 ? between(10, 60) : 0); n++;
    }
  }
  return out;
}
