// Supplies (billing wave 2A, ADR 0027): the supplies price list in Settings › Billing (admins) and Add supplies (anyone
// on the list) on an item's details and on a shipment (Account menu › Shipped). A supply added is a ledger charge of
// kind "supplies" on that customer's bill for this month (supplyCharge in src/billing.js), listed under Supplies on the
// Bills page. Who added one can take it back (Undo) for SUPPLY_UNDO_MS, from the toast or by opening Add supplies again.
// src/app/settings/settings.js hands over what it needs with initSupplies and tells it the price list with setSupplyList.
import * as B from "./billing.js";
import * as Sync from "./sync.js";

// H: from src/app/settings/settings.js. $, esc, toast(text, { onUndo }), openDlg(id), closeDlg(id), admin().
let H = null;
let LIST = []; // the price list as saved (suppliesOf)
let HEARD = false;
// The Settings form: the list it was drawn from (JSON), so another admin's save redraws it only while it is unchanged.
let BASE = "[]";
// What Add supplies is open for: { on, customer, item?, slip?, what }. on: "item:{id}" or "ship:{id}" (its Undo list);
// what: "label 0C1S" or "packing slip PS-…".
let FOR = null;
// Supplies this phone added, for Undo: [{ id, key: what it was added on, customer, desc, qty, cents, at }].
const RECENT = [];

export const hasSupplies = () => LIST.length > 0;
// The button on an item's details or a shipment: only once the price list has a supply. data: the attribute that says
// what it is for (data-supitem="{item id}", data-supship="{shipment id}").
export const supplyButton = data => (LIST.length ? `<button class="btn" type="button" ${data}>Add supplies</button>` : "");

// ---- the price list (Settings › Billing) ----
export function setSupplyList(raw) {
  HEARD = true;
  LIST = B.billingOf(raw).supplies;
  if (!H) return;
  // Redrawn only while this admin hasn't changed the rows (standard 23); else BASE stays, so Save warns first.
  if (!changed()) {
    BASE = JSON.stringify(LIST);
    draw(LIST);
    H.$("#supListForm").dataset.drawn = BASE;
  }
  if (FOR) drawDlg();
}
// The rows as typed: [{ name, price }] (text), blank rows left out.
function formRows() {
  return [...H.$("#supRows").querySelectorAll(".suprow")]
    .map(r => ({ name: B.supplyName(r.querySelector("[data-supname]").value), price: r.querySelector("[data-supprice]").value.trim() }))
    .filter(r => r.name || r.price);
}
const priceWords = c => (c / 100).toFixed(2);
const formList = () => JSON.stringify(formRows().map(r => ({ name: r.name, cents: B.readPrice(r.price) ?? r.price })));
const changed = () => formList() !== BASE;
const rowHtml = (s = { name: "", cents: 0 }) => {
  const { esc } = H;
  return `<li class="suprow"><label>Supply<input data-supname type="text" maxlength="${B.SUPPLY_NAME_MAX}" autocomplete="off" value="${esc(s.name)}" placeholder="Blanket"></label><label>Price each, $<input data-supprice type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${s.cents ? priceWords(s.cents) : ""}" placeholder="15.00"></label><button class="btn" type="button" data-supdel aria-label="Remove ${esc(s.name || "this supply")}">Remove</button></li>`;
};
function draw(list) {
  H.$("#supRows").innerHTML = list.map(rowHtml).join("");
  H.$("#supNone").hidden = list.length > 0;
}
function saveList(e) {
  e.preventDefault();
  const { $ } = H,
    msg = $("#supListMsg"),
    rows = formRows(),
    out = [],
    seen = new Set();
  msg.className = "msg bad";
  const boxes = [...$("#supRows").querySelectorAll(".suprow")].filter(r => r.querySelector("[data-supname]").value.trim() || r.querySelector("[data-supprice]").value.trim());
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i],
      cents = B.readPrice(r.price),
      box = boxes[i];
    if (!r.name) {
      msg.textContent = "Give every supply a name, like Blanket.";
      return box.querySelector("[data-supname]").focus();
    }
    if (seen.has(r.name.toLowerCase())) {
      msg.textContent = `${r.name} is on the list twice. Remove one.`;
      return box.querySelector("[data-supname]").focus();
    }
    if (cents === null) {
      msg.textContent = `Type ${r.name}'s price in dollars, like 15 or 2.50 (up to $${(B.SUPPLY_PRICE_MAX / 100).toLocaleString("en-US")}).`;
      return box.querySelector("[data-supprice]").focus();
    }
    seen.add(r.name.toLowerCase());
    out.push({ name: r.name, cents });
  }
  if (out.length > B.SUPPLIES_MAX) {
    msg.textContent = `The list takes up to ${B.SUPPLIES_MAX} supplies.`;
    return;
  }
  if (!H.admin()) {
    msg.textContent = "Only an admin can change the supplies list.";
    return;
  }
  if (!HEARD) {
    msg.textContent = "Billing is still loading. Check the connection and press Save supplies again.";
    return;
  }
  // The whole list is one field: saved over another admin's change made since this form was drawn only once they
  // have been told (standard 7), and this admin's rows stay as typed.
  if (JSON.stringify(LIST) !== H.$("#supListForm").dataset.drawn) {
    H.$("#supListForm").dataset.drawn = JSON.stringify(LIST);
    msg.textContent = "Another admin changed the supplies list while you were editing. Press Save supplies again to save yours over it.";
    return;
  }
  Sync.saveBilling({ supplies: out });
  LIST = out;
  BASE = JSON.stringify(out);
  draw(out);
  H.$("#supListForm").dataset.drawn = BASE;
  msg.className = "msg ok";
  msg.textContent = out.length ? `Saved ${out.length === 1 ? "1 supply" : `${out.length} supplies`}. Staff can add them on an item or a shipment.` : "Saved. The supplies list is empty.";
}

// ---- Add supplies ----
// t: { on, customer, item?, slip?, what }. Opened from an item's details (src/app/aisle/aisle.js) or a shipment on the Shipped page.
export function openSupplies(t) {
  FOR = t;
  H.$("#supQty").value = "1";
  H.$("#supMsg").textContent = "";
  drawDlg();
  H.openDlg("supply");
  H.$(LIST.length && customer() ? "#supPick" : "#supply .dclose").focus({ preventScroll: true });
}
const customer = () => B.customerOf(FOR && FOR.customer).key;
const recentFor = () => RECENT.filter(r => r.on === FOR.on && Date.now() - r.at < B.SUPPLY_UNDO_MS - 30000);
function drawDlg() {
  const { $, esc } = H,
    c = B.customerOf(FOR.customer),
    pick = $("#supPick"),
    was = pick.value,
    can = !!c.key && LIST.length > 0;
  $("#supFor").textContent = c.key
    ? `On ${FOR.what}. It goes on ${c.name}'s bill for ${B.monthName(B.monthOf())}.`
    : `On ${FOR.what}. It has no customer, so there's no bill to put supplies on. Set its customer in Edit details first.`;
  pick.innerHTML = LIST.map((s, i) => `<option value="${i}">${esc(s.name)}, ${B.money(s.cents)} each</option>`).join("");
  if (LIST[was]) pick.value = was;
  $("#supPickRow").hidden = !can;
  $("#supAdd").hidden = !can;
  $("#supEmpty").hidden = LIST.length > 0;
  sum();
  const rec = recentFor();
  $("#supRecent").innerHTML = rec.length
    ? `<h4>Added here in the last ${B.SUPPLY_UNDO_MS / 60000} minutes</h4><ul class="suprecent">${rec
        .map(r => `<li><span>${esc(r.desc)} × ${r.qty} · ${B.money(r.cents)}</span><button class="btn" type="button" data-supundo="${esc(r.id)}" aria-label="Undo ${esc(r.desc)} × ${r.qty}">Undo</button></li>`)
        .join("")}</ul>`
    : "";
}
// "2 × $15.00 = $30.00" as the boxes say now.
function sum() {
  const { $ } = H,
    s = LIST[$("#supPick").value],
    q = B.readQty($("#supQty").value);
  $("#supSum").textContent = s && q ? `${q} × ${B.money(s.cents)} = ${B.money(s.cents * q)}` : "";
}
function add(e) {
  e.preventDefault();
  const { $ } = H,
    msg = $("#supMsg"),
    s = LIST[$("#supPick").value],
    qty = B.readQty($("#supQty").value);
  msg.className = "msg bad";
  if (!s) return;
  if (qty === null) {
    msg.textContent = `Type how many, a whole number from 1 to ${B.SUPPLY_QTY_MAX.toLocaleString("en-US")}.`;
    return $("#supQty").focus();
  }
  const c = B.supplyCharge({ customer: FOR.customer, supply: s, qty, item: FOR.item, slip: FOR.slip });
  if (!c) return;
  const p = Sync.addCharge(c),
    r = { id: p.id, on: FOR.on, customer: c.customer, desc: c.desc, qty, cents: c.cents, at: Date.now() };
  RECENT.push(r);
  // Refused when the month was closed on another phone meantime: said, so a charge never seems saved when it isn't.
  p.catch(err => {
    console.error(err);
    drop(r.id);
    H.toast(`${c.desc} × ${qty} wasn't saved on ${c.customer}'s bill. Check the connection and add it again.`, { stay: true });
  });
  H.closeDlg("supply");
  FOR = null;
  H.toast(`Added ${c.desc} × ${qty} (${B.money(c.cents)}) to ${c.customer}'s bill.`, { onUndo: () => undo(r.id) });
}
const drop = id => {
  const i = RECENT.findIndex(r => r.id === id);
  return i < 0 ? null : RECENT.splice(i, 1)[0];
};
function undo(id) {
  const r = drop(id);
  if (!r || Date.now() - r.at >= B.SUPPLY_UNDO_MS) return;
  Sync.removeCharge(id);
  H.toast(`Undone: ${r.desc} × ${r.qty} is off ${r.customer}'s bill.`);
  if (FOR) drawDlg();
}

// ---- wiring (once) ----
export function initSupplies(h) {
  H = h;
  const { $ } = H;
  BASE = JSON.stringify(LIST);
  draw(LIST);
  $("#supListForm").dataset.drawn = BASE;
  $("#supListForm").addEventListener("submit", saveList);
  $("#supListForm").addEventListener("click", e => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.id === "supNew") {
      $("#supRows").insertAdjacentHTML("beforeend", rowHtml());
      $("#supNone").hidden = true;
      $("#supRows .suprow:last-child [data-supname]").focus();
    } else if (t.dataset.supdel !== undefined) {
      const row = t.closest(".suprow"),
        next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (next ? next.querySelector("[data-supdel]") : $("#supNew")).focus();
    }
  });
  $("#supForm").addEventListener("submit", add);
  $("#supForm").addEventListener("input", sum);
  $("#supForm").addEventListener("change", sum);
  $("#supply").addEventListener("click", e => {
    const t = e.target.closest("[data-supundo]");
    if (t) undo(t.dataset.supundo);
  });
}
