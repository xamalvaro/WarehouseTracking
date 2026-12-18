// Errors on phones reach Alvaro (pre-sale, 2026-12-18; docs/error-alerts.md). An error the app didn't catch is kept on
// the phone and sent to the copy's server part (functions/index.js, reportError) once someone is signed in and online.
// The server writes it to the copy's Cloud Logging as an error, and one Cloud Monitoring alert per copy emails Alvaro
// about it, and about any function (backup, summary, request email) that fails.
// Only what the error says and where in the code it happened: never what is on the screen, and no email address (the
// server notes the account's id). Shared with the server part (scripts/functions-shared.mjs), so both cut the same way.

export const ERROR_MAX = { message: 300, stack: 2000, page: 100, agent: 200 };
export const KEEP_MAX = 5; // kept on the phone while offline or signed out, oldest dropped
export const VISIT_MAX = 5; // sent in one visit (page load), so an error in a loop sends five, not thousands

// Noise no fix in this app can stop: a browser extension's own errors, a cross-origin script that says nothing, and
// Chrome's harmless ResizeObserver warning.
const NOISE = /^(Script error\.?|ResizeObserver loop)/i;
const cut = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

// A window "error" or "unhandledrejection" event as a report, or null when it isn't the app's.
// origin: this page's (location.origin); a file from anywhere else (an extension) isn't ours.
export function errorReport(ev, { origin = "", page = "", agent = "", online = true, now = Date.now() } = {}) {
  const e = ev && ("reason" in ev ? ev.reason : ev.error);
  const message = String((e && e.message) || (ev && ev.message) || e || "").trim();
  if (!message || NOISE.test(message)) return null;
  const file = (ev && ev.filename) || "";
  if (file && origin && !file.startsWith(origin)) return null;
  return cleanReport({ message: (e && e.name && e.name !== "Error" ? e.name + ": " : "") + message, stack: e && e.stack, page, agent, online, at: now });
}

// What the server keeps of what a phone sent: known fields only, each cut to its size. null when there's no message.
export function cleanReport(d) {
  if (!d || typeof d !== "object") return null;
  const message = cut(d.message, ERROR_MAX.message).trim();
  if (!message) return null;
  return {
    message,
    stack: cut(d.stack, ERROR_MAX.stack),
    page: cut(d.page, ERROR_MAX.page),
    agent: cut(d.agent, ERROR_MAX.agent),
    online: d.online !== false,
    at: Number.isFinite(d.at) ? d.at : 0,
  };
}

// The same error twice in a visit is sent once.
export const sameError = (a, b) => a.message === b.message && a.stack.split("\n")[1] === b.stack.split("\n")[1];
