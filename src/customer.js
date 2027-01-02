// A customer contact's page (CV, ADR 0018): what their customer has in the warehouse now, read-only. Loaded only for
// someone on the customer list (src/main.js), never with the map. It reads one document, the customer's view, which
// staff phones save from their items (viewsOf in src/storage.js; src/sync.js). The one thing it writes is a request
// (CR, ADR 0020): the customer ticks items and sends them as one request, which staff see on the pick list.
// Bills (ADR 0027, sent bills): a Bills tab, there only once the warehouse has sent this customer a bill
// (sent/{month}_{key}, src/sync.js listenMyBills); the bill is drawn by src/custbill.js, as the admin checked it.
// Shipped history (6B, ADR 0025): a Shipped tab lists what left, when and from which dock, with its packing slip
// number, from the customer's copies of the shipping record (views/{key}/shipped, src/sync.js listenShipped).
import { companyOf } from "./company.js";
import { daysStored, dateWords as day, labelWords, REQUEST_MAX, REQUEST_NOTE_MAX as NOTE_MAX } from "./storage.js";
import { toXlsx } from "./xlsx.js";
import { storageListSheet, storageListFile } from "./storagelist.js";
import { askedWords, matchesAsked, matchesWords } from "./model.js";
import { SHIPPED_PAGE, TYPE_WORDS, shippedMatches, shippedHtml, shippedWhen } from "./shippedlist.js";
import { shippedLately, startAsk } from "./askpanel.js";
import { billHtml } from "./custbill.js";
import { billSheets, billingOf, monthWords, money } from "./billing.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n, d = 0) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const daysWords = d => (d === null ? "" : d === 0 ? "Today" : d === 1 ? "1 day" : `${num(d)} days`);
const initials = s => (String(s).trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("") || "?");

// o: { email, name (their sign-in name), link: { view, name }, listen (src/sync.js listenView), readCompany, fallbackName,
//      listenRequests, sendRequest, listenShipped (src/sync.js) }
// A request's answer as the customer reads it. Accepted, not "On the pick list": staff may take an item off the list
// later, so each item says that from its own row instead (pick, below).
const REQ_WORDS = { open: "Requested", added: "Accepted", shipped: "Already shipped", dismissed: "Not taken" };
// What comes next for a request still waiting or accepted (UX 12), so nobody has to call to ask. co: the company, escaped.
const REQ_NEXT = {
  open: co => `${co} will add these to their next pick list. You'll see <b>Accepted</b> here, then each one under <b>Shipped</b> with its packing slip.`,
  added: co => `On ${co}'s pick list. Once they ship, they're under <b>Shipped</b> with the packing slip.`,
};
// An accepted request with items staff took off the pick list since, or that shipped and came back. off: how many of n.
const REQ_OFF = (co, off, n) =>
  off === n
    ? `${n === 1 ? "This isn't" : "These aren't"} on ${co}'s pick list now. Still need ${n === 1 ? "it" : "them"}? Tick ${n === 1 ? "it" : "them"} below and send a new request, or call ${co}.`
    : `${num(off)} of ${num(n)} items ${off === 1 ? "isn't" : "aren't"} on ${co}'s pick list now. Still need ${off === 1 ? "it" : "them"}? Tick ${off === 1 ? "it" : "them"} below and send a new request, or call ${co}. The rest are under <b>Shipped</b> once they ship.`;
// The most shipments read to tell which accepted requests have shipped (only those since the oldest of them).
const REQ_SHIPS = 100;
// An accepted request with k of its n items shipped since it was sent.
const REQ_LEFT = (co, k, n) =>
  k === n
    ? `${n === 1 ? "It has" : "All of it has"} shipped. See <b>Shipped</b> for the packing slip.`
    : `${num(k)} of ${num(n)} items ${k === 1 ? "has" : "have"} shipped: see <b>Shipped</b> for the packing slip. The rest show there once ${co} ships them.`;
// A packing slip's reprint (6A's src/slip.js): there once that work is in this build, else no Reprint button.
const SLIP = import.meta.glob ? import.meta.glob("./slip.js") : {};
export function start(o) {
  const S = { view: null, heard: false, sort: "long", q: "", company: companyOf(null, o.fallbackName), error: "", tick: new Set(), reqs: [], sending: false, lag: new Map(), left: null, leftSince: Infinity,
    tab: "now", ships: null, shipN: SHIPPED_PAGE, shipQ: "", shipOff: null, bills: [], billM: "", billOpen: false };
  const box = document.createElement("div");
  box.id = "cust";
  box.className = "cust";
  const who = o.name ? esc(o.name) : esc(o.email);
  // The demo only (o.buy: where a buyer writes to us): back to its first screen, where the other views are, and how to get it.
  const demo = o.buy ? `<div class="cudemo"><button class="linkbtn" type="button" data-acct="out">‹ Back to the demo</button><a class="btn" href="${esc(o.buy)}" target="_blank" rel="noopener">Get this for my warehouse</a></div>` : "";
  box.innerHTML = `${demo}<header class="top"><div class="brand"><img class="brandlogo" id="cuLogo" alt="" hidden><div class="brandtx"><b id="cuCo"></b><span>Your goods in storage</span></div></div>
<div class="cuwho"><span class="curo">Customer page</span><div class="cuchip"><span class="cuav" aria-hidden="true">${esc(initials(o.name || o.email))}</span><span class="cuid"><b>${who}</b><small>${esc(o.link.name)}</small></span></div><button class="btn" type="button" data-acct="out">Sign out</button></div></header>
<main class="wrap cuwrap"><div class="cuhead"><div><h1 id="cuName">${esc(o.link.name)}</h1><p id="cuSub"></p><p class="cucontact" id="cuContact" hidden></p></div><p class="cuupd" id="cuUpd" aria-live="polite"></p></div>
<div class="cutiles" id="cuTiles"></div>
<section class="card cureqs" id="cuReqs" hidden aria-labelledby="cuReqsT"><h2 id="cuReqsT">Your requests</h2><ul id="cuReqList"></ul></section>
<div class="cutabs" role="tablist" aria-label="Show"><button type="button" class="btn" role="tab" id="cuTabNow" aria-controls="cuNow" data-tab="now" aria-selected="true">In storage</button><button type="button" class="btn" role="tab" id="cuTabShip" aria-controls="cuShip" data-tab="shipped" aria-selected="false" tabindex="-1">Shipped</button></div>
<section class="card cucard cubills" id="cuBills" role="tabpanel" aria-labelledby="cuTabBills" hidden><div class="cbside"><h2 class="cbtitle">Your bills</h2><ul class="cbmonths" id="cuBillList"></ul><p class="legend cufoot" id="cuBillNote"></p></div>
<div class="cbmain"><button class="linkbtn cbback" id="cuBillBack" type="button">‹ All bills</button><div class="cbacts"><button class="btn" id="cuBillXlsx" type="button">Download Excel</button><button class="btn" id="cuBillPrint" type="button">Print</button></div><div id="cuBill"></div></div></section>
<section class="card cucard" id="cuShip" role="tabpanel" aria-labelledby="cuTabShip" hidden><div class="cutools"><input id="cuSQ" type="search" autocomplete="off" placeholder="Did it ship? Find a job, PO or label" aria-label="Find a shipped job, PO or label"></div>
<div id="cuShipList"></div><button class="btn" id="cuMore" type="button" hidden>Show older</button><p class="legend cufoot" id="cuShipFoot"></p></section>
<section class="card cucard" id="cuNow" role="tabpanel" aria-labelledby="cuTabNow"><div class="cutools"><input id="cuQ" type="search" autocomplete="off" placeholder="Find a job, PO or label" aria-label="Find a job, PO or label">
<div class="cuseg" role="group" aria-label="Order"><button type="button" class="btn" data-sort="long" aria-pressed="true">Longest first</button><button type="button" class="btn" data-sort="job" aria-pressed="false">By job</button></div>
<button class="btn" id="cuXlsx" type="button">Download Excel</button></div>
<div class="cuaskhint" id="cuHint" hidden><p>Need something sent? Tick the items, then <b>Send request</b>.</p><button class="btn" id="cuAll" type="button">Tick all shown</button></div>
<div id="cuList"></div>
<div class="cuask" id="cuAsk" hidden><b id="cuAskN" aria-live="polite"></b><input id="cuNote" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="Note (optional): when or where" aria-label="Note for your request (optional)"><button class="btn" id="cuClear" type="button">Clear</button><button class="btn go" id="cuSend" type="button">Send request</button></div>
<p class="msg" id="cuMsg" aria-live="polite"></p><p class="legend cufoot" id="cuFoot"></p></section>
<p class="legallinks" id="cuLegal"><a href="/terms.html">Terms of service</a><a href="/privacy.html">Privacy policy</a></p></main>`;
  document.body.appendChild(box);
  document.body.classList.add("cust");
  const $ = id => box.querySelector("#" + id);

  const rows = () => {
    const v = S.view,
      q = S.q.trim().toLowerCase(),
      now = Date.now();
    let list = (v && Array.isArray(v.items) ? v.items : []).map(r => ({ ...r, days: Number.isFinite(r.since) ? daysStored(r.since, now) : null }));
    if (q) {
      // As typed first; when nothing has that, as a question or words in any order ("where is job 4100", askedWords).
      const texts = r => [r.code, r.job, S.company.fields.po && r.po, S.company.fields.itemNo && r.itemNo, TYPE_WORDS[r.type]],
        typed = list.filter(r => matchesWords([q], texts(r))),
        words = askedWords(q);
      list = typed.length ? typed : list.filter(r => matchesAsked(words, texts(r), r.job, S.company.fields.po && r.po));
    }
    if (S.sort === "job") list.sort((a, b) => a.job.localeCompare(b.job, undefined, { sensitivity: "base" }) || (b.days ?? -1) - (a.days ?? -1));
    return list;
  };
  const long = d => S.company.tooLongDays > 0 && d !== null && d > S.company.tooLongDays;
  // Labels asked for and not ticked again: "Requested" while a request waits, "On the pick list" once it's accepted
  // and while the item is on the list (its row's pick; a view saved by an older app has none, and is taken at its
  // word). An item taken off the list since, or in a request turned down, can be asked for again.
  const rowsNow = () => new Map((S.view && Array.isArray(S.view.items) ? S.view.items : []).map(r => [r.code, r]));
  // Still here and not on the pick list, though its request was accepted. A request accepted while this page is open
  // arrives a moment before the list that says its items are on it: until that comes (S.lag), they're taken as on it.
  const offList = (r, row) => r.status === "added" && !!row && row.pick === false && !(S.lag.has(r.id) && S.lag.get(r.id) === S.view.at);
  // The same, as its request says it: unless a newer request asks for that item again, which has its own answer.
  const reqOff = (r, c, rows) => offList(r, rows.get(c)) && !S.reqs.some(x => x.at > r.at && x.codes.includes(c));
  const asked = () => {
    const m = new Map(),
      rows = rowsNow();
    for (const r of [...S.reqs].reverse())
      for (const c of r.codes)
        if (r.status === "open") m.set(c, "Requested");
        else if (r.status === "added" && !offList(r, rows.get(c))) m.set(c, "On the pick list");
    return m;
  };
  const when = ms => `${new Date(ms).toDateString() === new Date().toDateString() ? "Today" : day(ms)} ${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  // The send bar: how many are ticked, shown while any are.
  function drawAsk() {
    const n = S.tick.size;
    $("cuAsk").hidden = !n;
    $("cuAskN").textContent = n ? `${num(n)} ${n === 1 ? "item" : "items"} ticked` : "";
    $("cuSend").disabled = S.sending;
    $("cuSend").textContent = S.sending ? "Sending…" : "Send request";
  }
  // How many of an accepted request's items have shipped since it was sent. Gone from the list isn't enough (it may
  // have been deleted): a shipped copy from after the request says so. 0 when it can't tell.
  function shippedOf(r, rows) {
    if (r.status !== "added" || !S.view || !S.left) return 0;
    const n = r.codes.filter(c => !rows.has(c) && S.left.some(s => s.at > r.at && s.items.some(x => x.code === c))).length;
    // Only the newest REQ_SHIPS came: an older request's count could be short.
    return n < r.codes.length && S.left.length >= REQ_SHIPS && r.at < S.left[S.left.length - 1].at ? 0 : n;
  }
  // Reads the shipping copies only while a shown request is accepted and an item of it has left the list, and only
  // those since the oldest such request.
  function listenLeft(list, rows) {
    if (!S.view) return;
    const since = Math.min(...list.filter(r => r.status === "added" && r.codes.some(c => !rows.has(c))).map(r => r.at));
    if (since >= S.leftSince) return;
    S.leftSince = since;
    S.leftStop?.();
    S.leftStop = o.listenShipped(o.link.view, REQ_SHIPS, ships => {
      if (!ships) return;
      S.left = ships;
      drawReqs();
    }, since);
  }
  function drawReqs() {
    const list = S.reqs.slice(0, 10);
    $("cuReqs").hidden = !list.length;
    const rows = rowsNow();
    listenLeft(list, rows);
    $("cuReqList").innerHTML = list
      .map(r => {
        const off = r.codes.filter(c => reqOff(r, c, rows)).length,
          all = off === r.codes.length,
          co = esc(S.company.name),
          n = r.codes.length,
          gone = shippedOf(r, rows),
          status = gone === n ? "shipped" : r.status,
          words = gone ? (gone === n ? "Shipped" : `${num(gone)} of ${num(n)} shipped`) : all ? "Not on the pick list" : REQ_WORDS[r.status] || "",
          next = off ? REQ_OFF(co, off, n) + (gone ? ` ${num(gone)} already shipped: see <b>Shipped</b>.` : "") : gone ? REQ_LEFT(co, gone, n) : REQ_NEXT[r.status] ? REQ_NEXT[r.status](co) : "";
        return `<li><span><b>${when(r.at)}</b> · ${num(r.codes.length)} ${r.codes.length === 1 ? "item" : "items"}${r.note ? ` · “${esc(r.note)}”` : ""}</span><span class="cust-${esc(status)}">${esc(words)}${r.status === "dismissed" ? `: call ${esc(S.company.name)}` : ""}</span>${reqItems(r, rows)}${next ? `<p class="cureqnext">${next}</p>` : ""}</li>`;
      })
      .join("");
  }
  // A request's items (UX 12): label · job · type, from the customer's list while each is still on it (one shipped
  // since is shown by its label alone). Those no longer on the pick list first, saying so. The first 5, then how many more.
  function reqItems(r, by) {
    const off = c => reqOff(r, c, by),
      line = c => {
        const x = by.get(c);
        return `<li>${esc(labelWords(c))}${x ? ` · ${esc(x.job)} · ${esc(TYPE_WORDS[x.type] || x.type)}` : ""}${off(c) ? ` <span class="cutag">Not on the pick list</span>` : ""}</li>`;
      },
      more = r.codes.length - 5;
    return `<ul class="cureqits">${[...r.codes.filter(off), ...r.codes.filter(c => !off(c))].slice(0, 5).map(line).join("")}${more > 0 ? `<li>and ${num(more)} more</li>` : ""}</ul>`;
  }

  function draw() {
    const v = S.view,
      focus = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.tick,
      req = asked();
    // Ticks only for items still on the list and not asked for already.
    const codes = new Set((v && v.items ? v.items : []).map(r => r.code));
    for (const c of [...S.tick]) if (!codes.has(c) || req.has(c)) S.tick.delete(c);
    $("cuSub").textContent = `What you have at ${S.company.name} now`;
    $("cuUpd").textContent = S.error ? "Couldn't load your list. Reload to try again." : v && v.at ? `Updated ${new Date(v.at).toDateString() === new Date().toDateString() ? "today" : day(v.at)} ${new Date(v.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "";
    const longest = v && v.items && v.items.length ? Math.max(...v.items.map(r => (Number.isFinite(r.since) ? daysStored(r.since) : 0))) : null;
    $("cuTiles").innerHTML = v
      ? `<div class="cutile"><small>Items</small><b>${num(v.count)}</b></div>` +
        `<div class="cutile"><small>Floor space</small><b>${num(v.sqft, 1)}</b><span>sq ft</span></div>` +
        `<div class="cutile"><small>Weight</small><b>${num(v.lbs)}</b><span>lbs</span>${v.noWeight ? `<em>${num(v.noWeight)} ${v.noWeight === 1 ? "item" : "items"} not weighed</em>` : ""}</div>` +
        `<div class="cutile"><small>Longest stored</small><b>${longest === null ? "–" : num(longest)}</b>${longest === null ? "" : `<span>${longest === 1 ? "day" : "days"}</span>`}</div>`
      : "";
    const list = rows(),
      L = $("cuList");
    if (!S.heard) L.innerHTML = `<p class="legend">Loading…</p>`;
    else if (!v) L.innerHTML = `<p class="legend" id="cuNone">Your list isn't ready yet. It shows here once ${esc(S.company.name)} next updates the warehouse.</p>`;
    else if (!v.items.length) L.innerHTML = `<p class="legend" id="cuNone">Nothing in the warehouse now.</p>`;
    else if (!list.length) L.innerHTML = `<p class="legend" id="cuNone">Nothing matches “${esc(S.q.trim())}”.</p>`;
    else {
      // PO only while the company tracks it (What you track, src/fields.js).
      const po = S.company.fields.po,
        lbs = r => (r.lbs ? num(r.lbs) : "—"),
        tag = r => (r.damage ? ` <span class="cutag cudmg">Damaged on arrival: ${esc(r.damage)}</span>` : "") + (r.spot ? ` <span class="cutag">Not put away yet</span>` : "") + (req.has(r.code) ? ` <span class="cutag cureq">${esc(req.get(r.code))}</span>` : ""),
        tick = r => (req.has(r.code) ? "" : `<label class="cutick"><input type="checkbox" data-tick="${esc(r.code)}"${S.tick.has(r.code) ? " checked" : ""} aria-label="Ask for ${esc(labelWords(r.code))} (${esc(r.job)}) to be sent"></label>`);
      L.innerHTML =
        `<table class="cutbl"><thead><tr><th class="cutk"><span class="sr">Ask to send</span></th><th>Label</th><th>Job</th>${po ? "<th>PO</th>" : ""}<th>Type</th><th class="n">Size (in)</th><th class="n">Weight (lbs)</th><th class="n">Sq ft</th><th>In since</th><th class="n">Stored</th></tr></thead><tbody>` +
        list
          .map(r => `<tr data-code="${esc(r.code)}"><td class="cutk">${tick(r)}</td><td class="cucode">${esc(labelWords(r.code))}</td><td>${esc(r.job)}${tag(r)}</td>${po ? `<td>${esc(r.po)}</td>` : ""}<td>${esc(TYPE_WORDS[r.type] || r.type)}</td><td class="n">${esc(`${r.l}×${r.w}×${r.h}`)}</td><td class="n">${lbs(r)}</td><td class="n">${num(r.sqft, 1)}</td><td>${Number.isFinite(r.since) ? day(r.since) : ""}</td><td class="n${long(r.days) ? " culong" : ""}">${daysWords(r.days)}</td></tr>`)
          .join("") +
        `</tbody></table><ul class="culist">` +
        list
          .map(r => `<li data-code="${esc(r.code)}">${tick(r)}<div class="curb"><div class="cur1"><b>${esc(r.job)}</b><span class="${long(r.days) ? "culong" : ""}">${daysWords(r.days)}</span></div><div class="cur2"><span class="cucode">${esc(labelWords(r.code))}</span>${po && r.po ? ` · ${esc(r.po)}` : ""} · ${esc(TYPE_WORDS[r.type] || r.type)}${tag(r)}</div><div class="cur3"><span>${esc(`${r.l}×${r.w}×${r.h}`)} in</span><span>${r.lbs ? `${num(r.lbs)} lbs` : "—"}</span><span>${num(r.sqft, 1)} sq ft</span>${Number.isFinite(r.since) ? `<span>In since ${day(r.since)}</span>` : ""}</div></div></li>`)
          .join("") +
        `</ul>`;
    }
    const shown = v && v.items ? v.items.length : 0;
    $("cuFoot").textContent =
      (v && v.count > shown ? `Showing the ${num(shown)} stored longest of ${num(v.count)}. ` : "") +
      `Sizes are length × width × height in inches. Square feet are each item's footprint. A dash means no weight entered yet. Questions about an item? Call ${S.company.name} with its label number.`;
    $("cuXlsx").disabled = !(v && v.items && v.items.length);
    $("cuHint").hidden = !(list.length && list.some(r => !req.has(r.code)));
    drawReqs();
    drawAsk();
    // A live redraw keeps the cursor on the tick it was on (one per row: the table's, or the phone list's).
    if (focus) [...box.querySelectorAll(`[data-tick="${CSS.escape(focus)}"]`)].find(x => x.offsetParent)?.focus({ preventScroll: true });
  }
  // Shipped history: each shipment newest first (when, dock, how many, its slip), its items under it (src/shippedlist.js,
  // shared with staff's Shipped page). A search keeps the shipments with a matching item and shows only those items.
  function drawShipped() {
    const L = $("cuShipList"),
      F = S.company.fields,
      list = shippedMatches(S.ships, S.shipQ, F);
    const more = S.ships && S.ships.length >= S.shipN;
    $("cuMore").hidden = !more;
    if (S.ships === null) L.innerHTML = `<p class="legend">${S.shipOff === false ? "Couldn't load what shipped. Reload to try again." : "Loading…"}</p>`;
    else if (!S.ships.length) L.innerHTML = `<p class="legend" id="cuShipNone">Nothing has shipped yet. Each time ${esc(S.company.name)} ships your items, they're listed here for 2 years.</p>`;
    else if (!list.length) L.innerHTML = `<p class="legend" id="cuShipNone">No shipment ${more ? "shown " : ""}has “${esc(S.shipQ.trim())}”.${more ? " Tap Show older to look further back." : ""}</p>`;
    else L.innerHTML = shippedHtml(list, { q: S.shipQ, po: F.po, reprint: Object.keys(SLIP).length > 0 });
    $("cuShipFoot").textContent = S.ships && S.ships.length
      ? `Shipments from the last 2 years${more ? `, the latest ${num(S.ships.length)} shown` : ""}. Questions about a shipment? Call ${S.company.name} with its packing slip or label number.`
      : "";
  }
  function listenShipped() {
    if (S.shipStop) S.shipStop();
    S.shipStop = o.listenShipped(o.link.view, S.shipN, list => {
      if (list === null) { S.shipOff = false; if (!S.ships) drawShipped(); return; }
      S.ships = list;
      drawShipped();
    });
  }
  // Bills: the months sent, newest first, and the one picked (on a phone, the list or the bill: ‹ All bills).
  const billOf = () => S.bills.find(b => b.month === S.billM) || S.bills[0];
  function drawBills() {
    const b = billOf();
    // The Bills tab is there only once a bill has been sent to this customer (not merely hidden: a hidden tab is still a
    // tab to anything that counts them).
    const tab = $("cuTabBills");
    if (S.bills.length && !tab)
      box.querySelector(".cutabs").insertAdjacentHTML("beforeend", `<button type="button" class="btn" role="tab" id="cuTabBills" aria-controls="cuBills" data-tab="bills" aria-selected="${S.tab === "bills"}" tabindex="${S.tab === "bills" ? 0 : -1}">Bills</button>`);
    else if (!S.bills.length && tab) tab.remove();
    if (!S.bills.length && S.tab === "bills") return showTab("now");
    if (!b) return;
    $("cuBills").classList.toggle("open", S.billOpen);
    $("cuBillList").innerHTML = S.bills
      .map(x => `<li><button type="button" class="cbmonth${x === b ? " on" : ""}" data-billm="${esc(x.month)}" aria-current="${x === b}"><span><b>${esc(monthWords(x.month))}</b><small>${x.closedAt ? `Closed ${day(x.closedAt)}` : ""}</small></span><span class="cbamt">${esc(money(x.cents))}</span></button></li>`)
      .join("");
    $("cuBillNote").textContent = `A month shows here once ${S.company.name} sends its bill.`;
    $("cuBill").innerHTML = billHtml(b, { status: "Final", contact: S.company.contact });
  }
  function showTab(t, focus) {
    S.tab = t;
    box.querySelectorAll("[data-tab]").forEach(b => {
      const on = b.dataset.tab === t;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $("cuNow").hidden = t !== "now";
    $("cuShip").hidden = t !== "shipped";
    $("cuBills").hidden = t !== "bills";
    if (t === "bills") drawBills();
    // Shipped history is read only once someone opens it (a visit that never does costs no reads).
    if (t === "shipped" && !S.shipStop) listenShipped();
    if (t === "shipped") drawShipped();
  }
  function showCompany() {
    const c = S.company,
      img = $("cuLogo");
    $("cuCo").textContent = c.name;
    // Who to contact (8A): the same Settings › Company line as the not-authorized page, and nothing when none is saved.
    const k = $("cuContact");
    k.hidden = !c.contact;
    k.textContent = c.contact ? `Questions? Contact ${c.contact.replace(/\.$/, "")}.` : "";
    if (c.logo) { img.src = c.logo; img.hidden = false; } else img.hidden = true;
    let mine = null;
    try { mine = localStorage.getItem("ns-mytheme"); } catch (e) { /* private mode */ }
    if (!mine) document.documentElement.dataset.theme = c.theme;
    document.title = `${c.name} · ${o.link.name}`;
  }

  // Ask (ADR 0035), on a copy with it: this customer's own items and shipments, all this page has or may read.
  if (o.ask) {
    const call = () => `Call ${S.company.name}.`,
      mine = r => [o.link.name, r.job, r.job && `job ${r.job}`, r.po, r.itemNo, r.code, labelWords(r.code || "")],
      tab = (t, button, title, words) => ({ title, words, button, go: () => { showTab(t, true); box.querySelector(".cutabs").scrollIntoView({ block: "start" }); } });
    $("cuQ").closest(".cutools").classList.add("hasask");
    startAsk({
      input: $("cuQ"),
      inline: true,
      names: "a job, PO or label",
      hint: "Ask what you have here, how long it's been here, or what shipped.",
      tries: [["What's been here over 90 days?", () => ({ over: 90, longest: true })], ["What shipped in the last 7 days?", shippedLately]],
      ask: o.ask,
      here: () => (S.view && Array.isArray(S.view.items) ? S.view.items : []).map(r => ({ it: r, names: mine(r), customer: o.link.name, type: r.type, places: [], hold: false, damaged: !!r.damage, spot: !!r.spot, since: Number.isFinite(r.since) ? r.since : null })),
      shipped: async (from, to) => {
        const got = await o.shipmentsBetween(from, to, o.link.view);
        return { more: got.more, rows: got.list.flatMap(s => s.items.map(r => ({ it: r, names: [...mine(r), s.slip], customer: o.link.name, type: r.type, dock: s.dock, at: s.at, slip: s.slip }))) };
      },
      short: () => (S.view && S.view.count > S.view.items.length ? `Only the ${num(S.view.items.length)} stored longest of your ${num(S.view.count)} items were looked through.` : ""),
      cant: l => (!S.view ? `Your list isn't ready yet. Try again in a minute.` : l.list === "here" && l.only === "hold" ? `This page doesn't show what's on hold. ${call()}` : l.list === "here" && l.place ? `This page doesn't show where items are kept. ${call()}` : ""),
      tap: () => "",
      row: (r, list) => `<b>${esc(r.it.job || "No job")}</b> · ${esc(TYPE_WORDS[r.type] || r.type)}<small>Label ${esc(labelWords(r.it.code || ""))} · ${list === "here" ? `in storage${r.since === null ? "" : ` · ${daysWords(daysStored(r.since)).toLowerCase()}`}${r.damaged ? " · damaged on arrival" : ""}` : `shipped ${esc(shippedWhen(r.at).replace(/^Today/, "today"))} from Dock ${esc(r.dock)}${r.slip ? ` · packing slip ${esc(r.slip)}` : ""}`}</small>`,
      page: p =>
        p === "bills" ? (S.bills.length ? tab("bills", "Open your bills", "Ask can't answer that. Your bills can.", "Each month's bill shows every charge.") : { words: `Your bills show on this page once ${S.company.name} sends one.` })
        : p === "shipped" ? tab("shipped", "See what shipped", "Ask can't answer that. Shipped can.", "Shipped lists everything that left in the last 2 years, with its packing slip.")
        : p === "items" || p === "storage_report" || p === "counts" ? tab("now", "See what's in storage", "Ask can't answer that. Your list can.", "Everything you have here is listed on this page.")
        : p === "requests" || p === "pick_list" ? tab("now", "See what's in storage", "Ask can't answer that.", "To have something sent, tick it on your list and press Send request. Requests you've sent are at the top of this page.")
        : { words: `It isn't on this page. ${call()}` },
    });
  }
  $("cuQ").addEventListener("input", e => { S.q = e.target.value; draw(); });
  const tabs = box.querySelector(".cutabs");
  tabs.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
  // Arrow keys move between the two tabs, as tabs do.
  tabs.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const ts = [...box.querySelectorAll("[data-tab]")].map(b => b.dataset.tab),
      i = ts.indexOf(S.tab),
      n = e.key === "Home" ? 0 : e.key === "End" ? ts.length - 1 : (i + (e.key === "ArrowRight" ? 1 : ts.length - 1)) % ts.length;
    showTab(ts[n], true);
  });
  $("cuSQ").addEventListener("input", e => { S.shipQ = e.target.value; drawShipped(); });
  $("cuMore").addEventListener("click", () => {
    S.shipN += SHIPPED_PAGE;
    listenShipped();
  });
  $("cuShipList").addEventListener("click", async e => {
    const b = e.target.closest("[data-reprint]");
    const sh = b && (S.ships || []).find(x => x.id === b.dataset.reprint);
    if (!sh) return;
    const { slipHtml } = await Object.values(SLIP)[0]();
    let area = document.getElementById("printArea");
    if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.appendChild(area); }
    // The customer's copy names nobody who shipped it (ADR 0018), so the slip's shipper line is left to fill by hand.
    area.innerHTML = slipHtml({ ...sh, by: "", customer: o.link.name }, { name: S.company.name, logo: S.company.logo, printedAt: Date.now() });
    document.body.classList.add("printing");
    window.addEventListener("afterprint", () => document.body.classList.remove("printing"), { once: true });
    window.print();
  });
  box.querySelector(".cuseg").addEventListener("click", e => {
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    S.sort = b.dataset.sort;
    box.querySelectorAll("[data-sort]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    draw();
  });
  // Ticking changes only the send bar (and the other list's box for the same item), never the list itself.
  $("cuList").addEventListener("change", e => {
    const c = e.target.closest("[data-tick]");
    if (!c) return;
    if (c.checked) S.tick.add(c.dataset.tick);
    else S.tick.delete(c.dataset.tick);
    box.querySelectorAll(`[data-tick="${CSS.escape(c.dataset.tick)}"]`).forEach(x => (x.checked = c.checked));
    $("cuMsg").textContent = "";
    drawAsk();
  });
  $("cuAll").addEventListener("click", () => {
    const req = asked();
    rows().forEach(r => { if (!req.has(r.code)) S.tick.add(r.code); });
    draw();
  });
  $("cuClear").addEventListener("click", () => {
    S.tick.clear();
    draw();
    $("cuAll").focus();
  });
  $("cuSend").addEventListener("click", async () => {
    if (S.sending || !S.tick.size) return;
    const msg = $("cuMsg"),
      codes = [...S.tick],
      say = (t, ok) => { msg.className = "msg " + (ok ? "ok" : "bad"); msg.textContent = t; };
    if (navigator.onLine === false) return say("You're offline. Send it once you're back online.");
    // One request holds at most REQUEST_MAX items (the rules refuse more): never cut it short without saying.
    if (codes.length > REQUEST_MAX) return say(`One request can hold up to ${num(REQUEST_MAX)} items, and ${num(codes.length)} are ticked. Untick some and send the rest in another request.`);
    S.sending = true;
    drawAsk();
    let timer = 0;
    const sent = o.sendRequest(o.link, o.email, codes, $("cuNote").value),
      slow = new Promise(ok => (timer = setTimeout(() => ok("slow"), 20000)));
    try {
      // A slow connection: the request is kept on this device and goes once the connection is back, so it isn't
      // "couldn't send" (it shows as Requested already).
      const r = await Promise.race([sent, slow]);
      S.tick.clear();
      $("cuNote").value = "";
      if (r === "slow") {
        say("Still sending: the connection is slow. Your request goes through once it's back; keep this page open.", true);
        sent.then(() => say(`Sent. ${S.company.name} has your request for ${num(codes.length)} ${codes.length === 1 ? "item" : "items"}.`, true), () => say("Couldn't send your last request. Tick the items and try again."));
      } else say(`Sent. ${S.company.name} has your request for ${num(codes.length)} ${codes.length === 1 ? "item" : "items"}.`, true);
    } catch (e) {
      say(e && e.code === "permission-denied"
        ? "Couldn't send: an item may have just left the warehouse, or your list is being updated. Try again in a minute."
        : "Couldn't send. Check your connection and try again.");
    }
    clearTimeout(timer);
    S.sending = false;
    draw();
    if (!S.tick.size) (!$("cuHint").hidden ? $("cuAll") : $("cuQ")).focus({ preventScroll: true });
  });
  $("cuXlsx").addEventListener("click", () => {
    const v = S.view;
    if (!v) return;
    const sheet = storageListSheet(o.link.name, v, rows(), S.company.fields);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toXlsx([sheet])], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = storageListFile(o.link.name);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  $("cuBillList").addEventListener("click", e => {
    const b = e.target.closest("[data-billm]");
    if (!b) return;
    S.billM = b.dataset.billm;
    S.billOpen = true;
    drawBills();
    $("cuBills").scrollIntoView({ block: "start" });
    (getComputedStyle($("cuBillBack")).display !== "none" ? $("cuBillBack") : $("cuBillList").querySelector(".on"))?.focus({ preventScroll: true });
  });
  $("cuBillBack").addEventListener("click", () => {
    const m = billOf()?.month;
    S.billOpen = false;
    drawBills();
    $("cuBillList").querySelector(`[data-billm="${CSS.escape(m || "")}"]`)?.focus();
  });
  $("cuBillXlsx").addEventListener("click", () => {
    const b = billOf();
    if (!b) return;
    const sheets = billSheets({ month: b.month, closed: true, settings: billingOf(null) }, [{ name: o.link.name, sections: b.sections, cents: b.cents }], l => TYPE_WORDS[l.type] || l.type || "", false);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toXlsx(sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `${o.link.name.replace(/[^\w .-]+/g, "").trim() || "bill"} bill ${b.month}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });
  $("cuBillPrint").addEventListener("click", () => {
    const b = billOf();
    if (!b) return;
    let area = document.getElementById("printArea");
    if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.appendChild(area); }
    area.innerHTML = `<div class="pg cbprint"><p class="cbprco"><b>${esc(S.company.name)}</b> · ${esc(o.link.name)}</p>${billHtml(b, { status: "Final", contact: S.company.contact })}</div>`;
    document.body.classList.add("printing");
    window.addEventListener("afterprint", () => document.body.classList.remove("printing"), { once: true });
    window.print();
  });
  if (o.listenMyBills)
    o.listenMyBills(o.link.view, list => {
      if (!list) return;
      S.bills = list;
      drawBills();
    });

  showCompany();
  draw();
  o.readCompany().then(d => { S.company = companyOf(d, o.fallbackName); showCompany(); draw(); if (S.tab === "shipped") drawShipped(); if (S.bills.length) drawBills(); }, () => {});
  o.listen(o.email, o.link.view, m => {
    if (m.gone) return location.reload();
    if ("error" in m) S.error = m.error || "";
    if ("view" in m) { S.view = m.view; S.heard = true; S.error = ""; }
    draw();
  });
  o.listenRequests(o.link.view, list => {
    for (const r of list) if (r.status === "added" && S.view && S.reqs.some(x => x.id === r.id && x.status === "open")) S.lag.set(r.id, S.view.at);
    S.reqs = list;
    draw();
  });
  // Days stored go up at midnight without a new save: draw again every few minutes while the page is open.
  setInterval(() => { draw(); if (S.tab === "shipped") drawShipped(); }, 5 * 60000);
}
