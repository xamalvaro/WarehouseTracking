// The Shipped list (6B's, shared by 9A): shipments newest first, each with when, the dock, how many, its packing slip
// (with Reprint slip) and its items. The customer page lists its own customer's copies of the shipping record
// (src/customer.js, views/{key}/shipped); staff list every customer's records (Account menu › Shipped, src/app.js,
// shipments). Staff also see whose it is and who shipped it; a customer never does (ADR 0018).
// No page and no Firebase here, so tests/unit/ checks the search. Styles: the .cu* rules in src/style.css.
import { dateWords, labelWords } from "./storage.js";
import { askedWords, matchesAsked } from "./model.js";

// How many shipments are asked for at first, and how many more each Show older adds.
export const SHIPPED_PAGE = 30;
export const TYPE_WORDS = { pallet: "Pallet", crate: "Crate", box: "Box", unpal: "Un-palletized", stock: "Stock items" };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = n => Number(n || 0).toLocaleString("en-US");
// "Today 2:15 PM", "Nov 7 9:02 AM" (the year when it isn't this year, as dateWords writes it).
export const shippedWhen = (ms, now = Date.now()) =>
  `${new Date(ms).toDateString() === new Date(now).toDateString() ? "Today" : dateWords(ms, now)} ${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;

// The shipments with something matching the search, each with rows: its items that match. Every word typed must be
// found (in any order) in the item or in the shipment itself; a word found in the shipment (staff: its customer, packing
// slip number or who shipped it) counts for every item in it, so "acme 0C1S" finds that label in Acme's shipments and
// "PS-20261217-014" lists the whole shipment. fields: the company's (src/company.js) for PO and Item #.
// staff: search whose it is, its slip and who shipped it too (the customer page searches only its items).
// Nothing has them all: searched again as a question ("did job 4100 ship?", askedWords).
export function shippedMatches(ships, q, fields = {}, staff = false) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean),
    list = withWords(ships, words, fields, staff);
  if (list.length || !words.length) return list;
  const asked = askedWords(q, true);
  return asked.length ? withWords(ships, asked, fields, staff, true) : list;
}
function withWords(ships, words, fields, staff, asked = false) {
  const has = (xs, w) => xs.some(x => String(x || "").toLowerCase().includes(w));
  return (ships || [])
    .map(sh => {
      const items = Array.isArray(sh.items) ? sh.items : [];
      if (!words.length) return { ...sh, rows: items };
      const top = staff ? [sh.customer, sh.slip, sh.by] : [];
      const rows = items.filter(r => {
        const its = [r.code, labelWords(r.code || ""), r.job, fields.po && r.po, fields.itemNo && r.itemNo, TYPE_WORDS[r.type]];
        return words.every(w => has(top, w) || (asked ? matchesAsked([w], its, r.job, fields.po && r.po) : has(its, w)));
      });
      return { ...sh, rows };
    })
    .filter(sh => sh.rows.length);
}

// When a shipment's items were dropped off (DR:3), a line for each drop-off: "Dropped off today 2:14 PM", or "3 of 5
// items dropped off …" when only some were. drops: [{ key, at, codes }], on the customer's copies only.
export const dropWords = (sh, now = Date.now()) =>
  (sh.drops || [])
    .slice()
    .sort((a, b) => a.at - b.at)
    .map(d => {
      const n = sh.items.filter(r => d.codes.includes(r.code)).length,
        when = shippedWhen(d.at, now).replace(/^Today/, "today");
      return n < sh.items.length ? `${num(n)} of ${num(sh.items.length)} items dropped off ${when}` : `Dropped off ${when}`;
    });

// The list's HTML. list: shippedMatches's. q: what was searched (the "(2 match)" note). po: the PO column shows.
// reprint: a Reprint slip button by each slip number (data-reprint: the shipment's id). staff: the shipment is headed by
// its customer, and says who shipped it. supplies: staff only, supplyButton (src/supplies.js) for Add supplies on a
// shipment with a customer (data-supship: its id).
export function shippedHtml(list, { q = "", po = false, reprint = false, staff = false, supplies = null, now = Date.now() } = {}) {
  const size = r => (r.l ? esc(`${r.l}×${r.w}×${r.h}`) : ""),
    lbs = r => (r.weight ? num(r.weight) : "—");
  return list
    .map(sh => {
      const n = sh.items.length,
        count = `${num(n)} ${n === 1 ? "item" : "items"}${q.trim() && sh.rows.length < n ? ` (${num(sh.rows.length)} match)` : ""}`,
        head = staff
          ? `<b>${esc(sh.customer || "No customer")}</b><span>${shippedWhen(sh.at, now)} · Dock ${num(sh.dock)} · ${count}${sh.by ? ` · ${esc(sh.by)}` : ""}</span>`
          : `<b>${shippedWhen(sh.at, now)}</b><span>Dock ${num(sh.dock)} · ${count}</span>`;
      return (
        `<article class="cushp" data-ship="${esc(sh.id)}"><header class="cushh"><div>${head}</div>` +
        (sh.slip || (supplies && sh.customer)
          ? `<div class="cuslip">${sh.slip ? `<span>Packing slip <b>${esc(sh.slip)}</b></span>${reprint ? `<button class="btn" type="button" data-reprint="${esc(sh.id)}">Reprint slip</button>` : ""}` : ""}${supplies && sh.customer ? supplies(`data-supship="${esc(sh.id)}"`) : ""}</div>`
          : "") +
        `</header>` +
        dropWords(sh, now).map(w => `<p class="cudrop"><span aria-hidden="true">✓</span> ${esc(w)}</p>`).join("") +
        `<table class="cutbl"><thead><tr><th>Label</th><th>Job</th>${po ? "<th>PO</th>" : ""}<th>Type</th><th class="n">Size (in)</th><th class="n">Weight (lbs)</th></tr></thead><tbody>` +
        sh.rows.map(r => `<tr><td class="cucode">${esc(labelWords(r.code || ""))}</td><td>${esc(r.job)}</td>${po ? `<td>${esc(r.po)}</td>` : ""}<td>${esc(TYPE_WORDS[r.type] || r.type)}</td><td class="n">${size(r)}</td><td class="n">${lbs(r)}</td></tr>`).join("") +
        `</tbody></table><ul class="culist">` +
        sh.rows.map(r => `<li><div class="curb"><div class="cur1"><b>${esc(r.job)}</b></div><div class="cur2"><span class="cucode">${esc(labelWords(r.code || ""))}</span>${po && r.po ? ` · ${esc(r.po)}` : ""} · ${esc(TYPE_WORDS[r.type] || r.type)}</div><div class="cur3">${size(r) ? `<span>${size(r)} in</span>` : ""}<span>${r.weight ? `${num(r.weight)} lbs` : "—"}</span></div></div></li>`).join("") +
        `</ul></article>`
      );
    })
    .join("");
}
