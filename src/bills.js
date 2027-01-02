// The Bills page and Settings › Billing (wave 1, ADR 0027; admins). The sums are src/billing.js's; this file draws
// them, keeps the page's month listened to while it shows, and makes the Excel file. src/app/settings/settings.js opens and leaves the page
// (Settings' layer, address #bills) and hands over what it needs with initBills.
import * as B from "./billing.js";
import * as Sync from "./sync.js";
import { billHtml } from "./custbill.js";

// H: from src/app/settings/settings.js. $, esc, plural, toast, saveFile, dateWords, labelWords, typeWord(it), items() (every item in the
// warehouse now), admin() and showSettings(page, section) (opens another page of the layer, or a section of Settings).
let H = null;
let SETTINGS = B.billingOf(null);
// Settings › Billing has been heard from the database (null: nobody saved it yet). Until then nothing is closed or saved
// with the starting values, which might not be the saved ones.
let HEARD = false;
// The page's month and what it has heard for it: undefined until heard, null when the database refused.
// sent: Map key -> sentAt of the month's bills on customers' pages (Check and send); check: the customer being checked.
const BILL = { month: "", open: "", stop: null, shipped: undefined, charges: undefined, closed: undefined, sent: undefined, check: "", reopen: false, busy: false };

export const billsShown = () => !H.$("#settings").hidden && !H.$("#billPage").hidden;

// ---- the page ----
export function openBills() {
  if (!BILL.month) BILL.month = demoLastMonth() ? B.monthBefore(B.monthOf()) : B.monthOf();
  listen();
  renderBills();
}
// The demo's Billing button (src/main.js) asks for last month, once: after that the page opens on this month, as always.
function demoLastMonth() {
  try {
    const asked = sessionStorage.getItem("wm-demo-lastmonth") === "1";
    sessionStorage.removeItem("wm-demo-lastmonth");
    return asked;
  } catch (e) {
    return false;
  }
}
export function stopBills() {
  if (BILL.stop) BILL.stop();
  Object.assign(BILL, { month: "", open: "", stop: null, shipped: undefined, charges: undefined, closed: undefined, sent: undefined, check: "", reopen: false, busy: false });
  H.$("#billAdd").reset();
  H.$("#billAddMsg").textContent = "";
}
function listen() {
  if (BILL.stop) BILL.stop();
  Object.assign(BILL, { stop: null, shipped: undefined, charges: undefined, closed: undefined, sent: undefined, check: "", reopen: false });
  if (!H.admin()) return;
  const m = BILL.month,
    heard = d => {
      if (BILL.month !== m) return;
      Object.assign(BILL, d);
      renderBills();
    },
    offs = [Sync.listenBills(m, B.monthStart(m), heard), Sync.listenSent(m, sent => heard({ sent }))];
  BILL.stop = () => offs.forEach(o => o());
}
const loaded = () => HEARD && BILL.shipped !== undefined && BILL.charges !== undefined && BILL.closed !== undefined;
const failed = () => BILL.shipped === null || BILL.charges === null || BILL.closed === null;
// The month's bills as shown now: the items in the warehouse and those shipped since the month began (one list: an
// item shipped in the last 8 days is in neither twice, billsFor takes each id once).
function current() {
  return B.billsFor({
    items: [...(BILL.shipped || []), ...H.items()],
    charges: BILL.charges || [],
    closed: BILL.closed,
    settings: SETTINGS,
    month: BILL.month,
  });
}
const stateOf = R => (R.closed ? "closed" : B.monthState(R.month));
const PILL = { open: ["open", "Open · counting to today"], ended: ["", "Ended, not closed"], closed: ["closed", "Closed"] };

// Redrawn on every change while it shows (an item moved on another phone, a charge added); the cursor stays on the
// button it was on (standard 23), and the Add a charge form is never redrawn, so what is typed in it stays.
export function renderBills() {
  if (!H || !billsShown()) return;
  const { $, esc } = H,
    body = $("#billBody"),
    had = body.contains(document.activeElement) ? document.activeElement.dataset.billfocus : undefined;
  $("#billBanner").innerHTML = SETTINGS.placeholder
    ? `<div class="billbanner" id="billPlaceholder">These are placeholder rates (${B.rateWords(SETTINGS.rates.lb)} per lb a month, divisor ${SETTINGS.divisor}). <button type="button" class="linkbtn" data-billgo="settings" data-billfocus="go">Check them in Settings › Billing</button> before sending a bill.</div>`
    : "";
  let add = false;
  $("#billTotal").innerHTML = "";
  // The Add a charge form is shown or hidden only when that changes: hiding it would take the cursor out of it.
  const showForm = () => {
    if ($("#billAdd").hidden !== !add) $("#billAdd").hidden = !add;
  };
  if (!H.admin()) {
    body.innerHTML = `<p class="legend">Only admins see bills.</p>`;
    return showForm();
  }
  // Opened by its address before this phone heard it's an admin's (the demo's Billing button): listening starts now.
  if (!BILL.stop) listen();
  if (!loaded() || failed()) {
    body.innerHTML = monthBar(null) + `<p class="legend">${failed() ? "Couldn't load the bills. Check the connection and open Bills again." : "Loading…"}</p>`;
    showForm();
    return focusBack(had);
  }
  const R = current(),
    b = BILL.open && R.customers.find(c => c.key === BILL.open),
    ck = BILL.check && sending(R) && R.customers.find(c => c.key === BILL.check);
  if (ck) {
    body.innerHTML = checkView(R, ck);
  } else if (BILL.open && !b && !R.closed && B.monthState(R.month) !== "future") {
    // A customer with nothing on this month's bill (all its charges removed): their bill shows empty, still open.
    body.innerHTML = customerBill(R, { key: BILL.open, name: BILL.openName || "", sections: {}, cents: 0 });
    add = canAdd(R);
  } else if (b) {
    body.innerHTML = customerBill(R, b);
    add = canAdd(R);
  } else {
    BILL.open = "";
    body.innerHTML = monthBar(R) + monthList(R);
  }
  showForm();
  focusBack(had);
}
function focusBack(had) {
  if (had === undefined) return;
  const el = H.$(`#billPage [data-billfocus="${CSS.escape(had)}"]`);
  if (el && !el.disabled) el.focus({ preventScroll: true });
}
const canAdd = R => ["open", "ended"].includes(stateOf(R));

// The month, its state, and what can be done with it (Close, Reopen, Download Excel).
function monthBar(R) {
  const m = BILL.month,
    st = R ? stateOf(R) : B.monthState(m),
    [cls, words] = PILL[st] || PILL.open,
    name = B.monthName(m),
    next = B.monthAfter(m) > B.monthOf();
  let acts = "";
  if (R && st === "ended" && R.customers.length)
    acts += `<button type="button" class="btn go" data-billclose data-billfocus="close" ${BILL.busy ? "disabled" : ""}>${BILL.busy ? "Closing…" : `Close ${name}`}</button>`;
  if (R && st === "closed" && !BILL.reopen) acts += `<button type="button" class="btn" data-billreopen data-billfocus="reopen">Reopen ${name}</button>`;
  if (R && R.customers.length) acts += `<button type="button" class="btn" data-billxlsx="" data-billfocus="xlsx">Download Excel</button>`;
  let note = "";
  if (R && st === "ended")
    note = `<p class="legend billnote" id="billDue">Close it by ${H.dateWords(B.closeBy(m))}: shipped items are deleted 60 days after they ship, so one shipped on the 1st couldn't be counted after that. Closing saves every customer's bill as it is, so later rate changes never change it.</p>`;
  if (R && st === "closed") {
    const c = R.customers.find(x => x.closedAt);
    note = `<p class="legend billnote" id="billClosedNote">Closed${c ? ` ${H.dateWords(c.closedAt)} by ${H.esc(c.closedBy)}` : ""}: these bills are saved as they were, with the rates used then.</p>`;
    const nSent = sentCount(R);
    if (sending(R) && !BILL.reopen) {
      const next = R.customers.find(x => !isSent(x.key));
      note += `<div class="billbanner" id="billSendNote">Customers see a bill only after you check it and send it to their page. <b>${nSent} of ${R.customers.length} sent.</b>${next ? ` <button type="button" class="btn" data-billcheck="${H.esc(next.key)}" data-billfocus="checknext">Check and send ${nSent ? "the next" : "the first"}</button>` : ""}</div>`;
    }
    if (BILL.reopen)
      note += `<div class="warnbox" id="billReopenAsk">Reopening works ${H.esc(name)} out again with today's rates, from the items the map still has: items shipped more than 60 days ago are gone and drop off.${nSent ? ` It also takes back the ${H.plural(nSent, "bill", "bills")} sent to customers: ${nSent === 1 ? "it leaves" : "they leave"} their page${nSent === 1 ? "" : "s"} until you send again.` : ""} <div class="btns"><button type="button" class="btn" data-billreopen="yes" data-billfocus="reopenyes">Reopen ${H.esc(name)}</button><button type="button" class="btn" data-billreopen="no" data-billfocus="reopenno">Keep it closed</button></div></div>`;
  }
  return `<div class="billbar"><div class="billmonth"><button type="button" class="btn billarrow" data-billmonth="-1" data-billfocus="prev" aria-label="Month before">‹</button><b id="billMonthName" aria-live="polite">${B.monthWords(m)}</b><button type="button" class="btn billarrow" data-billmonth="1" data-billfocus="next" aria-label="Month after" ${next ? "disabled" : ""}>›</button></div><div class="billacts"><span class="pill ${cls}" id="billState">${words}</span>${acts}</div></div>${note}`;
}
// Which sections have anything this month (Storage always), as the list's columns.
const usedSections = R => B.SECTIONS.filter(x => x.id === "storage" || R.customers.some(c => c.sections[x.id]));
function monthList(R) {
  const { esc } = H;
  if (!R.customers.length)
    return `<p class="legend" id="billNone">Nothing to bill for ${esc(B.monthWords(R.month))}${R.noCustomer ? "" : ": no customer had items in the warehouse"}.</p>${noCustomer(R)}`;
  // While Storage is the only section it would repeat the Total beside it: one column, "Total (storage)" (visual 11).
  const used = usedSections(R),
    one = used.length === 1,
    secs = one ? [] : used,
    row = `brow${one ? " one" : ""}`,
    cell = (c, label) => `<span class="bc">${c ? B.money(c) : "–"}<span class="bu"> ${label}</span></span>`;
  return `<div class="billsum"><div><small>Total</small><b id="billGrand">${B.money(R.cents)}</b></div><div><small>Customers</small><b>${R.customers.length}</b></div><div><small>Items billed</small><b>${R.items.toLocaleString("en-US")}</b></div></div>
<div class="${row} bhead" aria-hidden="true" style="--cols:${secs.length}"><span>Customer</span>${secs.map(x => `<span>${x.title}</span>`).join("")}<span>${one ? `Total (${used[0].title.toLowerCase()})` : "Total"}</span></div>
<ul class="blist">${R.customers
    .map(
      c =>
        `<li><button type="button" class="${row} bcust" style="--cols:${secs.length}" data-billcust="${esc(c.key)}" data-billfocus="c:${esc(c.key)}"><span class="bname">${esc(c.name)}${sentChip(R, c.key)}</span>${secs.map(x => cell(c.sections[x.id]?.cents, x.title)).join("")}<span class="bc btot">${B.money(c.cents)}<span class="bu"> total</span></span></button></li>`,
    )
    .join("")}</ul>${noCustomer(R)}`;
}
const noCustomer = R =>
  R.noCustomer ? `<p class="legend" id="billNoCust">${H.plural(R.noCustomer, "item has", "items have")} no customer (Not set) and ${R.noCustomer === 1 ? "isn't" : "aren't"} on any bill. Fill in a customer with Edit details.</p>` : "";

// ---- sending bills to customers' pages (Settings › Billing's switch on, a closed month) ----
const sending = R => SETTINGS.send && R.closed && BILL.sent instanceof Map;
const isSent = k => BILL.sent instanceof Map && BILL.sent.has(k);
// What a closed bill says about paying it: as it was sent, or as Settings › Billing has it now.
const termsFor = k => (isSent(k) ? BILL.sent.get(k) : { due: SETTINGS.due, pay: SETTINGS.pay });
const sentCount = R => (BILL.sent instanceof Map ? R.customers.filter(c => BILL.sent.has(c.key)).length : 0);
const sentChip = (R, k) =>
  sending(R) ? ` <span class="pill ${isSent(k) ? "closed" : ""} bsentpill">${isSent(k) ? `Sent${BILL.sent.get(k).at ? ` ${H.dateWords(BILL.sent.get(k).at)}` : ""}` : "Not sent"}</span>` : "";
function sendButtons(R, k) {
  if (!sending(R)) return "";
  const e = H.esc(k);
  return isSent(k)
    ? `<span class="pill closed" id="billSentState">${sentChip(R, k).replace(/<[^>]+>/g, "").trim()}</span><button type="button" class="btn" data-billtake="${e}" data-billfocus="take">Take back</button>`
    : `<button type="button" class="btn go" data-billcheck="${e}" data-billfocus="check">Check and send</button>`;
}
// Check and send: the bill exactly as the customer will see it, what to look at first, then send.
function checkView(R, b) {
  const { esc } = H,
    checks = B.billChecks(b, SETTINGS);
  return `<div class="billbar"><div><h3 class="billwho" id="billWho">Check ${esc(b.name)}'s bill before sending</h3><p class="legend billsub">This is exactly what ${esc(b.name)}'s contacts will see on their page.</p></div><div class="billacts"><button type="button" class="btn" data-billcheckback data-billfocus="checkback">Back</button></div></div>
<ul class="billchecks" id="billChecks">${checks.map(c => `<li class="${c.ok ? "ok" : "warn"}">${esc(c.text)}</li>`).join("")}</ul>
<div class="cbframe">${billHtml(B.customerCopy(R.month, b, b.closedAt, SETTINGS), { status: "Not sent yet", draft: true, contact: H.contact() })}</div>
<div class="btns billsendbar"><span class="legend">Something wrong? Reopen the month, fix it and close it again.</span><button type="button" class="btn" data-billcheckback data-billfocus="checkback2">Back</button><button type="button" class="btn go" id="billSendGo" data-billsend="${esc(b.key)}" data-billfocus="send" ${BILL.busy ? "disabled" : ""}>${BILL.busy ? "Sending…" : `Looks right, send to ${esc(b.name)}`}</button></div>`;
}
async function sendBill(key) {
  const R = current(),
    b = R.customers.find(c => c.key === key);
  if (BILL.busy || !b || !sending(R)) return;
  BILL.busy = true;
  renderBills();
  try {
    const { due, pay } = SETTINGS;
    await Sync.sendBill(B.customerCopy(R.month, b, b.closedAt, { due, pay }));
    BILL.sent.set(key, { at: Date.now(), due, pay });
    H.toast(`Sent: ${b.name}'s ${B.monthName(R.month)} bill is on their page.`);
    // The next one not sent yet, so a month is checked one after another.
    const next = R.customers.find(c => !isSent(c.key));
    BILL.check = next ? next.key : "";
    BILL.open = "";
  } catch (e) {
    console.error(e);
    H.toast(`${b.name}'s bill couldn't be sent. Check the connection and try again.`, { stay: true });
  }
  BILL.busy = false;
  renderBills();
  H.$("#billMain").scrollIntoView({ block: "start" });
  H.$(BILL.check ? "#billSendGo" : "#billPage [data-billfocus=checknext], #billPage [data-billfocus=prev]")?.focus({ preventScroll: true });
}
async function takeBack(key) {
  const R = current(),
    b = R.customers.find(c => c.key === key);
  try {
    await Sync.takeBackBill(R.month, key);
    H.toast(`Taken back: ${b ? b.name + "'s" : "the"} bill is off their page.`);
  } catch (e) {
    console.error(e);
    H.toast("Couldn't take it back. Check the connection and try again.", { stay: true });
  }
}

// One customer's bill, line by line.
// A closed bill's number, due date and how to pay, as the customer reads them.
function closedLine(R, b) {
  if (!R.closed) return "";
  const t = termsFor(b.key),
    due = B.dueDay({ ...b, ...t });
  return `<p class="legend billsub" id="billNo">Bill number ${H.esc(B.billNumber(R.month, b.key))}${due ? ` · Due ${H.esc(H.dateWords(due))}` : ""}</p>${t.pay && b.cents > 0 ? `<p class="legend billsub cbhow">How to pay: ${H.esc(t.pay)}</p>` : ""}`;
}
function customerBill(R, b) {
  const { esc } = H,
    m = R.month,
    st = stateOf(R),
    [cls, words] = PILL[st] || PILL.open,
    last = B.daysInMonth(m),
    head = `<div class="billbar"><div><h3 class="billwho" id="billWho">${esc(b.name)}</h3><p class="legend billsub">${esc(B.monthWords(m))} · ${B.monthName(m).slice(0, 3)} 1 to ${B.monthName(m).slice(0, 3)} ${last} · <span class="pill ${cls}">${words}</span></p>${closedLine(R, b)}</div><div class="billacts"><button type="button" class="btn" data-billback data-billfocus="back">‹ All customers</button>${sendButtons(R, b.key)}<button type="button" class="btn" data-billxlsx="${esc(b.key)}" data-billfocus="xlsx1">Download Excel</button></div></div>`;
  H.$("#billTotal").innerHTML = totalLine(R, b);
  return head + sendHelp(b, m, st) + B.SECTIONS.map(x => section(R, b, x, st)).join("");
}
// How to send this bill, while its page has no Check and send yet: the month still open, or sending not turned on.
function sendHelp(b, m, st) {
  if ((st === "closed" && SETTINGS.send) || !Object.keys(b.sections).length) return "";
  const on = SETTINGS.send ? "" : `<button type="button" class="linkbtn" data-billgo="send" data-billfocus="gosend">turn on sending bills</button>`,
    close = st === "closed" ? "" : `close ${B.monthName(m)}${st === "open" ? " once it's over" : ""}`;
  return `<p class="legend billnote" id="billSendHelp">To send this bill to ${H.esc(b.name)}'s page, ${[on, close].filter(Boolean).join(", then ")}. Or email the Excel file.</p>`;
}
function section(R, b, x, st) {
  const { esc } = H,
    s = b.sections[x.id];
  if (x.id === "storage") {
    const t = s && s.rate !== undefined ? s : { method: SETTINGS.method, rate: SETTINGS.rates[SETTINGS.method], divisor: SETTINGS.divisor, partial: SETTINGS.partial };
    const lines = s ? s.lines : [];
    return `<section class="bsec" data-billsec="storage"><div class="bsechead"><h4>Storage <span class="legend">· ${esc(B.termsWords(t))}</span></h4><b class="bamt">${B.money(s ? s.cents : 0)}</b></div>${
      lines.length
        ? `<div class="bline bhead" aria-hidden="true"><span>Item</span><span>Size (in)</span><span>Actual</span><span>Dimensional</span><span>Billed</span><span>Charge</span></div><ul class="blines">${lines.map(l => storageRow(l, t, R.month)).join("")}</ul>`
        : `<p class="legend">No items stored this month.</p>`
    }</section>`;
  }
  if (x.id === "handling") {
    if (!s) return "";
    return `<section class="bsec" data-billsec="handling"><div class="bsechead"><h4>Handling <span class="legend">· each item's type, in and out</span></h4><b class="bamt">${B.money(s.cents)}</b></div><ul class="blines">${s.lines
      .map(
        l =>
          `<li class="bcharge" data-billline="${esc(l.code)}"><span class="bname"><b>${esc(H.labelWords(l.code))}</b> · ${esc(typeWord(l))}<small>${l.dir === "out" ? "Out" : "In"} ${l.at ? H.dateWords(l.at) : ""} · ${esc(l.job || "No job")}</small></span><span></span><b class="bc">${B.money(Number(l.cents) || 0)}</b></li>`,
      )
      .join("")}</ul></section>`;
  }
  if (!s && x.id !== "manual") return "";
  const lines = s ? s.lines : [];
  return `<section class="bsec" data-billsec="${esc(x.id)}"><div class="bsechead"><h4>${x.title}</h4><b class="bamt">${B.money(s ? s.cents : 0)}</b></div>${
    lines.length
      ? `<ul class="blines">${lines
          .sort((a, c) => a.at - c.at)
          .map(
            l =>
              `<li class="bcharge"><span class="bname">${esc(l.desc)}${l.qty !== 1 ? ` × ${int(l.qty)}` : ""}<small>${l.at ? H.dateWords(l.at) : ""}${l.by ? ` · ${esc(l.by)}` : ""}${B.usedOn(l) ? ` · ${esc(B.usedOn(l))}` : ""}</small></span>${
                st === "closed" ? "<span></span>" : `<button type="button" class="btn bremove" data-billremove="${esc(l.id)}" data-billfocus="r:${esc(l.id)}" aria-label="Remove ${esc(l.desc)}">Remove</button>`
              }<b class="bc">${B.money(l.cents)}</b></li>`,
          )
          .join("")}</ul>`
      : `<p class="legend">None this month.</p>`
  }</section>`;
}
// A closed bill's lines are read back from the database: every number goes through int() before it is shown.
const int = v => (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString("en-US");
function storageRow(l, t, m) {
  const { esc, dateWords, labelWords } = H,
    tag = l.used === "dim" ? `<span class="btag dim">dimensional</span>` : `<span class="btag">actual</span>`,
    when = `In ${l.from ? dateWords(l.from) : "not known"}${l.to ? ` · out ${dateWords(l.to)}` : ""}${t.partial === "days" ? ` · ${int(l.days)} of ${B.daysInMonth(m)} days` : ""}`;
  return `<li class="bline" data-billline="${esc(l.code)}"><span class="bname"><b>${esc(labelWords(l.code))}</b> · ${esc(typeWord(l))}<small>${esc(l.job || "No job")} · ${esc(when)}</small></span><span class="bc"><span class="bu">Size </span>${int(l.l)} × ${int(l.w)} × ${int(l.h)}<span class="bu"> in</span></span><span class="bc ${l.lbs === null ? "bmuted" : ""}"><span class="bu">Actual </span>${l.lbs === null ? `<span class="bne">not entered</span>` : `${int(l.lbs)} lb`}</span><span class="bc"><span class="bu">Dimensional </span>${int(l.dim)} lb</span><span class="bc bbilled"><span class="bu">Billed </span><b>${int(l.billed)} lb</b>${tag}</span><b class="bc">${B.money(Number(l.cents) || 0)}</b></li>`;
}
// A type's name as the map writes it ("Crate · Medium"); a type the map doesn't know (a closed bill read back) as saved.
// A line with no size (handling on a bill closed before 2026-12-26) is only "Crate", never a size it may not be.
function typeWord(l) {
  if (![l.l, l.w, l.h].every(Number.isFinite)) return B.TYPE_NAMES[l.type] || String(l.type || "");
  try {
    return H.typeWord(l);
  } catch (e) {
    return String(l.type || "");
  }
}
const totalLine = (R, b) =>
  `<div class="bgrand" id="billCustTotal"><span>Total for ${H.esc(B.monthName(R.month))}</span><b>${B.money(b.cents)}</b></div>`;

// ---- what the page does ----
async function closeMonth() {
  if (BILL.busy || !loaded() || failed()) return;
  const R = current();
  if (R.closed || B.monthState(R.month) !== "ended" || !R.customers.length) return;
  const m = R.month;
  BILL.busy = true;
  renderBills();
  try {
    await Sync.closeMonth(m, B.closedBills(R));
    H.toast(`${B.monthName(m)} is closed: its bills are saved as they are.`);
  } catch (e) {
    console.error(e);
    H.toast(`${B.monthName(m)} couldn't be closed. Check the connection and try again.`, { stay: true });
  }
  BILL.busy = false;
  if (BILL.month === m) renderBills();
}
async function reopenMonth() {
  const m = BILL.month,
    keys = [...(BILL.closed || new Map()).keys()];
  BILL.reopen = false;
  if (!keys.length) return renderBills();
  BILL.busy = true;
  try {
    await Sync.reopenMonth(m, keys);
    H.toast(`${B.monthName(m)} is open again.`);
  } catch (e) {
    console.error(e);
    H.toast(`${B.monthName(m)} couldn't be reopened. Check the connection and try again.`, { stay: true });
  }
  BILL.busy = false;
  if (BILL.month === m) renderBills();
}
async function download(key) {
  if (!loaded() || failed()) return;
  const R = current(),
    list = key ? R.customers.filter(c => c.key === key) : R.customers;
  if (!list.length) return;
  try {
    const { toXlsx } = await import("./xlsx.js");
    const sheets = B.billSheets(R, R.closed ? list.map(c => ({ ...c, ...termsFor(c.key) })) : list, typeWord, !key),
      slug = key ? "-" + list[0].name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) : "";
    H.saveFile(toXlsx(sheets), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `bill-${R.month}${slug}.xlsx`);
  } catch (e) {
    console.error(e);
    H.toast("The Excel file couldn't be made. Try again.");
  }
}
function addCharge(e) {
  e.preventDefault();
  const { $ } = H,
    msg = $("#billAddMsg"),
    amt = B.readCents($("#billAmt").value),
    desc = $("#billDesc").value.replace(/\s+/g, " ").trim();
  msg.className = "msg bad";
  if (amt === null) {
    msg.textContent = "Type an amount in dollars, like 85 or 85.50 (a minus amount takes it off the bill), up to $100,000.";
    return $("#billAmt").focus();
  }
  if (!desc) {
    msg.textContent = "Say what it's for, so the customer can see why.";
    return $("#billDesc").focus();
  }
  if (!loaded() || failed()) return;
  const R = current(),
    st = stateOf(R);
  if (st !== "open" && st !== "ended") {
    msg.textContent = `${B.monthName(R.month)} is closed: reopen it to add a charge.`;
    return;
  }
  const b = R.customers.find(c => c.key === BILL.open);
  const name = b ? b.name : BILL.openName,
    m = R.month;
  // Refused when the month was closed on another phone meantime: said, so a charge never seems saved when it isn't.
  Sync.addCharge({ month: m, key: BILL.open, customer: name.slice(0, 80), kind: "manual", desc: desc.slice(0, B.DESC_MAX), qty: 1, unit: amt, cents: amt }).catch(e => {
    console.error(e);
    msg.className = "msg bad";
    msg.textContent = `The ${B.money(amt)} charge wasn't saved: ${B.monthName(m)} may have been closed on another phone. Reopen it, or check the connection, and add it again.`;
  });
  $("#billAdd").reset();
  msg.className = "msg ok";
  msg.textContent = `Added ${B.money(amt)} to ${name}'s bill for ${B.monthName(R.month)}.`;
  $("#billAmt").focus();
}

// ---- Settings › Billing ----
// The boxes follow another admin's save while this admin hasn't changed them (as Stored too long's), and the example
// follows what is typed.
export function setBilling(raw) {
  HEARD = true;
  SETTINGS = B.billingOf(raw);
  if (!H) return;
  showBillingForm();
  renderBills();
}
function follow(box, v) {
  if (box.value === (box.dataset.base ?? "") || box.dataset.base === undefined) box.value = v;
  box.dataset.base = v;
}
function showBillingForm() {
  const { $ } = H,
    f = $("#billForm");
  follow($("#billRate"), String(SETTINGS.rates.lb));
  follow($("#billDivisor"), String(SETTINGS.divisor));
  for (const t of Object.keys(B.TYPE_NAMES))
    for (const d of ["in", "out"]) follow($(`#bill-${d}-${t}`), SETTINGS.handling[t][d] ? String(SETTINGS.handling[t][d]) : "");
  const was = f.dataset.partial,
    picked = f.querySelector('input[name="billPartial"]:checked')?.value;
  if (!picked || picked === was) f.querySelector(`input[name="billPartial"][value="${SETTINGS.partial}"]`).checked = true;
  f.dataset.partial = SETTINGS.partial;
  $("#billSend").checked = SETTINGS.send;
  follow($("#billDays"), SETTINGS.due ? String(SETTINGS.due) : "");
  follow($("#billPay"), SETTINGS.pay);
  example();
}
// "a crate 40 × 48 × 50 in is 495 lb dimensional weight…" with what is in the boxes now.
function example() {
  const { $ } = H,
    rate = B.readRate($("#billRate").value),
    div = Number($("#billDivisor").value),
    ex = $("#billEx");
  if (rate === null || !B.goodDivisor(div)) {
    ex.textContent = "";
    return;
  }
  const s = { ...SETTINGS, rates: { lb: rate }, divisor: div, partial: "full" },
    crate = { l: 40, w: 48, h: 50 },
    dim = B.dimWeight(crate, div),
    light = B.storageLine({ ...crate, weight: 300, addedAt: 1 }, s, "2026-01", Date.UTC(2026, 1, 1)),
    heavy = B.storageLine({ ...crate, weight: 700, addedAt: 1 }, s, "2026-01", Date.UTC(2026, 1, 1));
  ex.innerHTML = `Example: a crate 40 × 48 × 50 in is <b>${dim.toLocaleString("en-US")} lb</b> dimensional weight. Weighing 300 lb, it's billed ${light.billed.toLocaleString("en-US")} lb: <b>${B.money(light.cents)}</b> a month. Weighing 700 lb, it's billed ${heavy.billed.toLocaleString("en-US")} lb: <b>${B.money(heavy.cents)}</b>.`;
}
function saveBilling(e) {
  e.preventDefault();
  const { $ } = H,
    msg = $("#billMsg"),
    f = $("#billForm"),
    rate = B.readRate($("#billRate").value),
    divBox = $("#billDivisor"),
    div = Number(divBox.value),
    partial = f.querySelector('input[name="billPartial"]:checked')?.value || SETTINGS.partial;
  msg.className = "msg bad";
  if (rate === null) {
    msg.textContent = `Type the rate in dollars per lb a month, like 0.05 (at most 4 decimals, up to $${B.RATE_MAX.toLocaleString()}).`;
    return $("#billRate").focus();
  }
  if (divBox.validity.badInput || !B.goodDivisor(div)) {
    msg.textContent = `Type the divisor as a whole number from 1 to ${B.DIVISOR_MAX.toLocaleString()}, like 194.`;
    return divBox.focus();
  }
  // Handling: an empty box is $0 (no fee).
  const handling = {};
  let hChanged = false;
  for (const t of Object.keys(B.TYPE_NAMES)) {
    handling[t] = {};
    for (const d of ["in", "out"]) {
      const box = $(`#bill-${d}-${t}`),
        v = box.value.trim() === "" ? 0 : B.readRate(box.value);
      if (v === null) {
        msg.textContent = `Type the ${B.TYPE_NAMES[t].toLowerCase()} ${d} price in dollars, like 5 or 7.50 (leave it empty for none).`;
        return box.focus();
      }
      handling[t][d] = v;
      if (v !== (box.dataset.base === "" ? 0 : Number(box.dataset.base))) hChanged = true;
    }
  }
  if (!H.admin()) {
    msg.textContent = "Only an admin can change billing.";
    return;
  }
  if (!HEARD) {
    msg.textContent = "Billing is still loading. Check the connection and press Save again.";
    return;
  }
  // Only what was changed in the form since it showed (standard 7); everything the first time (it makes meta/billing).
  const ch = {},
    first = SETTINGS.placeholder;
  if (first || rate !== Number($("#billRate").dataset.base)) ch.rates = { lb: rate };
  if (first || div !== Number(divBox.dataset.base)) ch.divisor = div;
  if (first || partial !== f.dataset.partial) ch.partial = partial;
  if (first || hChanged) ch.handling = handling;
  if (first) ch.method = "lb";
  if (Object.keys(ch).length) {
    Sync.saveBilling(ch);
    const now = { ...SETTINGS, method: SETTINGS.method, rates: { ...SETTINGS.rates }, divisor: SETTINGS.divisor, partial: SETTINGS.partial, supplies: SETTINGS.supplies };
    if (ch.rates) now.rates.lb = rate;
    if (ch.divisor) now.divisor = div;
    if (ch.partial) now.partial = partial;
    now.handling = ch.handling || SETTINGS.handling;
    for (const t of Object.keys(handling)) for (const d of ["in", "out"]) $(`#bill-${d}-${t}`).value = handling[t][d] ? String(handling[t][d]) : "";
    $("#billRate").value = String(rate);
    divBox.value = String(div);
    setBilling(now);
  }
  msg.className = "msg ok";
  msg.textContent = `Saved. Storage is ${B.rateWords(rate)} per lb a month, divisor ${div}, ${partial === "days" ? "only the days stored" : "the full month"}.${ch.handling && !first ? " Handling prices saved." : ""}${Object.keys(ch).length ? " This changes every month that isn't closed yet, last month too. Closed months keep their prices." : ""}`;
}

// Due date and how to pay: only the box that was changed is saved (standard 7).
function savePay(e) {
  e.preventDefault();
  const { $ } = H,
    msg = $("#billPayMsg"),
    dueBox = $("#billDays"),
    payBox = $("#billPay"),
    due = B.readDue(dueBox.value),
    pay = payBox.value.trim();
  msg.className = "msg bad";
  if (due === null) {
    msg.textContent = `Type the days as a whole number up to ${B.DUE_MAX}, like 30, or leave it empty for no due date.`;
    return dueBox.focus();
  }
  if (!H.admin() || !HEARD) {
    msg.textContent = !H.admin() ? "Only an admin can change billing." : "Billing is still loading. Check the connection and press Save again.";
    return;
  }
  const ch = {};
  if (due !== Number(dueBox.dataset.base || 0)) ch.due = due;
  if (pay !== payBox.dataset.base) ch.pay = pay;
  dueBox.value = due ? String(due) : "";
  payBox.value = pay;
  if (Object.keys(ch).length) {
    Sync.saveBilling(ch);
    SETTINGS = { ...SETTINGS, ...ch };
    showBillingForm();
    renderBills();
  }
  msg.className = "msg ok";
  msg.textContent = `Saved. ${due ? `Bills are due ${due === 1 ? "1 day" : `${due} days`} after you close the month` : "Bills show no due date"}${pay ? "" : ", and don't say how to pay"}.`;
}

// ---- wiring (once) ----
export function initBills(h) {
  H = h;
  const { $ } = H;
  $("#billHandling").innerHTML = Object.entries(B.TYPE_NAMES)
    .map(([t, n]) => `<span class="bhtype">${n}</span><input id="bill-in-${t}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0.00" aria-label="${n}, in, $"><input id="bill-out-${t}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0.00" aria-label="${n}, out, $">`)
    .join("");
  $("#billPage").addEventListener("click", e => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.billmonth) {
      const m = d.billmonth === "1" ? B.monthAfter(BILL.month) : B.monthBefore(BILL.month);
      if (m > B.monthOf()) return;
      Object.assign(BILL, { month: m, open: "", check: "" });
      listen();
      renderBills();
    } else if (d.billcust !== undefined) {
      BILL.open = d.billcust;
      BILL.openName = t.querySelector(".bname")?.textContent || "";
      H.$("#billAddMsg").textContent = "";
      renderBills();
      H.$("#billPage [data-billback]")?.focus({ preventScroll: true });
      H.$("#billMain").scrollIntoView({ block: "start" });
    } else if (d.billback !== undefined) {
      const k = BILL.open;
      BILL.open = "";
      H.$("#billAdd").reset();
      H.$("#billAddMsg").textContent = "";
      renderBills();
      H.$(`#billPage [data-billcust="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
    } else if (d.billxlsx !== undefined) download(d.billxlsx);
    else if (d.billclose !== undefined) closeMonth();
    else if (d.billcheck) {
      BILL.check = d.billcheck;
      renderBills();
      H.$("#billMain").scrollIntoView({ block: "start" });
      H.$("#billSendGo")?.focus({ preventScroll: true });
    } else if (d.billcheckback !== undefined) {
      const k = BILL.check;
      BILL.check = "";
      renderBills();
      H.$(`#billPage [data-billcust="${CSS.escape(k)}"], #billPage [data-billcheck="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
    } else if (d.billsend) sendBill(d.billsend);
    else if (d.billtake) takeBack(d.billtake);
    else if (d.billreopen === "yes") reopenMonth();
    else if (d.billreopen === "no") {
      BILL.reopen = false;
      renderBills();
      H.$('#billPage [data-billreopen=""]')?.focus();
    } else if (d.billreopen !== undefined) {
      BILL.reopen = true;
      renderBills();
      H.$('#billPage [data-billreopen="yes"]')?.focus();
    } else if (d.billremove) {
      Sync.removeCharge(d.billremove);
      H.toast("Charge removed.");
    } else if (d.billgo === "settings") {
      H.showSettings("settings", "billing");
      const c = H.$("#billCard");
      c.scrollIntoView({ block: "start" });
      H.$("#billRate").focus({ preventScroll: true });
    } else if (d.billgo === "send") {
      H.showSettings("settings", "billing");
      H.$("#billSendCard").scrollIntoView({ block: "start" });
      H.$("#billSend").focus({ preventScroll: true });
    }
  });
  $("#billAdd").addEventListener("submit", addCharge);
  $("#billForm").addEventListener("submit", saveBilling);
  $("#billForm").addEventListener("input", example);
  $("#billPayForm").addEventListener("submit", savePay);
  // Send bills to customers' pages: saved as soon as it is ticked or unticked.
  $("#billSend").addEventListener("change", e => {
    const msg = $("#billSendMsg"),
      on = e.target.checked;
    msg.className = "msg bad";
    if (!H.admin() || !HEARD) {
      e.target.checked = SETTINGS.send;
      msg.textContent = !H.admin() ? "Only an admin can change billing." : "Billing is still loading. Check the connection and try again.";
      return;
    }
    Sync.saveBilling({ send: on });
    SETTINGS = { ...SETTINGS, send: on };
    renderBills();
    msg.className = "msg ok";
    msg.textContent = on ? "On. After you close a month, Bills shows Check and send for each customer." : "Off. Bills already sent stay on customers' pages until you take them back.";
  });
  showBillingForm();
}
