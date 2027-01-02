// A sent bill as the customer reads it (ADR 0027, "Sent bills"): the customer page's Bills tab (src/customer.js) and
// the admin's Check and send (src/bills.js) draw it with this one function, so what the admin checks is exactly what
// the customer sees. No staff names (ADR 0018): a sent bill's lines never carry who added them (customerCopy).
// No page and no Firebase here. Styles: the .cb* rules in src/style.css.
import { SECTIONS, money, termsWords, usedOn, monthWords, monthName, billNumber, dueDay } from "./billing.js";
import { dateWords, labelWords } from "./storage.js";
import { TYPE_WORDS } from "./shippedlist.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// A sent bill is read back from the database: every number goes through int() or cents() before it is shown.
const int = v => (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString("en-US");
const cents = v => money(Number.isInteger(Number(v)) ? Number(v) : 0);
const day = v => (Number(v) > 0 ? esc(dateWords(Number(v))) : "");
const type = l => esc(TYPE_WORDS[l.type] || l.type || "");
const sec = (title, c, body, note = "") =>
  `<section class="cbsec"><div class="cbsechead"><h4>${title}</h4><b>${cents(c)}</b></div>${note ? `<p class="cbterms">${note}</p>` : ""}${body}</section>`;
const table = (head, rows) => `<table class="cbtbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;

// b: { month, key, customer, sections, cents, closedAt, due?, pay? }. o: { status: words in the pill ("Final", "Not sent yet"), draft: true
// for one not sent yet (a grey pill),
// contact: Settings › Company's who to contact, or "" }.
export function billHtml(b, o = {}) {
  const s = b.sections || {},
    parts = [];
  for (const x of SECTIONS) {
    const v = s[x.id],
      lines = v && Array.isArray(v.lines) ? v.lines : [];
    if (!v) continue;
    if (x.id === "storage") {
      const t = v.rate !== undefined ? termsWords(v) : "";
      parts.push(sec("Storage", v.cents,
        table(`<th>Label</th><th class="cbw">Job</th><th class="cbw">Type</th><th class="n">Billed lb</th><th class="n">Days</th><th class="n">Charge</th>`,
          lines.map(l => `<tr><td><span class="cucode">${esc(labelWords(l.code))}</span><small class="cbn">${esc(l.job)}</small></td><td class="cbw">${esc(l.job)}</td><td class="cbw">${type(l)}</td><td class="n">${int(l.billed)}${l.used === "dim" ? ` <small>(size)</small>` : ""}</td><td class="n">${int(l.days)}</td><td class="n">${cents(l.cents)}</td></tr>`).join("")),
        `${t ? esc(t[0].toUpperCase() + t.slice(1)) + " · " : ""}${int(lines.length)} ${lines.length === 1 ? "item" : "items"}. Billed weight is the higher of the actual weight and the weight worked out from the size.`));
    } else if (x.id === "handling") {
      parts.push(sec("Handling", v.cents,
        table(`<th>Label</th><th>In or out</th><th>Date</th><th class="n">Charge</th>`,
          lines.map(l => `<tr><td><span class="cucode">${esc(labelWords(l.code))}</span></td><td>${l.dir === "out" ? "Out" : "In"}</td><td>${day(l.at)}</td><td class="n">${cents(l.cents)}</td></tr>`).join(""))));
    } else {
      const each = x.id === "supplies";
      parts.push(sec(esc(x.title), v.cents,
        table(`<th>Date</th><th>What it's for</th>${each ? `<th class="n">Qty</th><th class="n cbw">Each</th>` : ""}<th class="n">Charge</th>`,
          [...lines].sort((a, c) => (Number(a.at) || 0) - (Number(c.at) || 0))
            .map(l => `<tr><td>${day(l.at)}</td><td>${esc([l.desc, usedOn(l)].filter(Boolean).join(", "))}${!each && Number(l.qty) !== 1 ? ` × ${int(l.qty)}` : ""}</td>${each ? `<td class="n">${int(l.qty)}</td><td class="n cbw">${cents(l.unit)}</td>` : ""}<td class="n">${cents(l.cents)}</td></tr>`).join(""))));
    }
  }
  const due = dueDay(b),
    pay = b.pay && b.cents > 0 ? String(b.pay) : "";
  return `<div class="cbill"><div class="cbhead"><h3>Bill for ${esc(monthWords(b.month))}</h3><p>Bill number <b class="cbno">${esc(billNumber(b.month, b.key))}</b>${due ? ` · <b class="cbno">Due ${day(due)}</b>` : ""}</p><p>${b.closedAt ? `Closed ${day(b.closedAt)} · ` : ""}<span class="cbpill${o.draft ? " cbdraft" : ""}">${esc(o.status || "Final")}</span></p></div>
${parts.join("") || `<p class="legend">Nothing was charged this month.</p>`}
<div class="cbtotal"><span>Total for ${esc(monthName(b.month))}</span><b>${cents(b.cents)}</b></div>
${due || pay ? `<div class="cbpay">${due ? `<p><b>Due ${day(due)}</b></p>` : ""}${pay ? `<h4>How to pay</h4><p class="cbhow">${esc(pay)}</p>` : ""}</div>` : ""}
${o.contact ? `<p class="legend cbfoot">Questions about this bill? Contact ${esc(String(o.contact).replace(/\.$/, ""))}.</p>` : ""}</div>`;
}
