// Who is signed in, and the account menu in the header.
import { $ } from "../base/dom.js";

// Who is signed in: on Settings, and on the account button in the header.
export let ACCOUNT = { name: "", email: "" };
export function account(name, email) {
  ACCOUNT = { name, email };
  $("#who").textContent = `Signed in as ${name}${email ? ` (${email})` : ""}`;
  $("#whoCard").textContent = `${name}${email ? ` (${email})` : ""}`;
  const parts = name.replace(/\./g, "").split(/\s+/).filter(Boolean),
    ini = ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase(),
    b = $("#acct");
  $("#acctIn").textContent = ini;
  $("#acctName").textContent = name;
  $("#acctMail").textContent = email;
  $("#acctFull").textContent = email || name;
  b.setAttribute("aria-label", `Account: ${name}${email ? `, ${email}` : ""}`);
  b.title = email || name;
  b.hidden = false;
}
// Under the button, its right edge lined up with the button's, but never past either edge of the screen (or its
// bottom: it scrolls there): on a phone the button can wrap to the start of a second row (a wide logo), where lining up the right edges put the menu off the left.
function placeAcctMenu() {
  const m = $("#acctMenu"),
    r = $("#acct").getBoundingClientRect(),
    W = document.documentElement.clientWidth;
  m.style.top = Math.round(r.bottom + 6) + "px";
  // A short screen (a phone sideways): the menu scrolls rather than running off the bottom.
  m.style.maxHeight = Math.max(120, Math.round(innerHeight - r.bottom - 14)) + "px";
  m.style.left = Math.round(Math.max(8, Math.min(W - m.offsetWidth - 8, r.right - m.offsetWidth))) + "px";
}
export function acctMenu(open) {
  const m = $("#acctMenu"),
    b = $("#acct");
  // The button's tap doesn't reach the page (it would close the menu again), so the search list closes here.
  if (open) $("#res").hidden = true;
  m.hidden = !open;
  if (open) placeAcctMenu();
  b.setAttribute("aria-expanded", String(open));
  if (open) m.querySelector("button").focus();
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireAccountMenu() {
  addEventListener("resize", () => {
    if (!$("#acctMenu").hidden) placeAcctMenu();
  });
}
