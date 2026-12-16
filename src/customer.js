// A customer contact's page (CV, ADR 0018): what their customer has in the warehouse now, read-only. Loaded only for
// someone on the customer list (src/main.js), never with the map. It reads one document, the customer's view, which
// staff phones save from their items (viewsOf in src/storage.js; src/sync.js). Nothing here can change anything.
import { companyOf } from "./company.js";
import { daysStored } from "./storage.js";
import { toXlsx } from "./xlsx.js";

const TYPE_WORDS = { pallet: "Pallet", crate: "Crate", box: "Box", unpal: "Un-palletized", stock: "Stock items" };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n, d = 0) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const day = ms => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(new Date(ms).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
const daysWords = d => (d === null ? "" : d === 0 ? "Today" : d === 1 ? "1 day" : `${num(d)} days`);
const initials = s => (String(s).trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("") || "?");

// o: { email, name (their sign-in name), link: { view, name }, listen (src/sync.js listenView), readCompany, fallbackName }
export function start(o) {
  const S = { view: null, heard: false, sort: "long", q: "", company: companyOf(null, o.fallbackName), error: "" };
  const box = document.createElement("div");
  box.id = "cust";
  box.className = "cust";
  const who = o.name ? esc(o.name) : esc(o.email);
  box.innerHTML = `<header class="top"><div class="brand"><img class="brandlogo" id="cuLogo" alt="" hidden><div class="brandtx"><b id="cuCo"></b><span>Your goods in storage</span></div></div>
<div class="cuwho"><span class="curo">View only</span><div class="cuchip"><span class="cuav" aria-hidden="true">${esc(initials(o.name || o.email))}</span><span class="cuid"><b>${who}</b><small>${esc(o.link.name)}</small></span></div><button class="btn" type="button" data-acct="out">Sign out</button></div></header>
<main class="wrap cuwrap"><div class="cuhead"><div><h1 id="cuName">${esc(o.link.name)}</h1><p id="cuSub"></p></div><p class="cuupd" id="cuUpd" aria-live="polite"></p></div>
<div class="cutiles" id="cuTiles"></div>
<section class="card cucard"><div class="cutools"><input id="cuQ" type="search" autocomplete="off" placeholder="Find a job, PO or label" aria-label="Find a job, PO or label">
<div class="cuseg" role="group" aria-label="Order"><button type="button" class="btn" data-sort="long" aria-pressed="true">Longest first</button><button type="button" class="btn" data-sort="job" aria-pressed="false">By job</button></div>
<button class="btn" id="cuXlsx" type="button">Download Excel</button></div>
<div id="cuList"></div><p class="legend cufoot" id="cuFoot"></p></section></main>`;
  document.body.appendChild(box);
  document.body.classList.add("cust");
  const $ = id => box.querySelector("#" + id);

  const rows = () => {
    const v = S.view,
      q = S.q.trim().toLowerCase(),
      now = Date.now();
    let list = (v && Array.isArray(v.items) ? v.items : []).map(r => ({ ...r, days: Number.isFinite(r.since) ? daysStored(r.since, now) : null }));
    if (q) list = list.filter(r => [r.code, r.job, r.po, r.itemNo, TYPE_WORDS[r.type]].some(x => String(x || "").toLowerCase().includes(q)));
    if (S.sort === "job") list.sort((a, b) => a.job.localeCompare(b.job, undefined, { sensitivity: "base" }) || (b.days ?? -1) - (a.days ?? -1));
    return list;
  };
  const long = d => S.company.tooLongDays > 0 && d !== null && d > S.company.tooLongDays;

  function draw() {
    const v = S.view;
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
      const lbs = r => (r.lbs ? num(r.lbs) : "—"),
        tag = r => (r.spot ? ` <span class="cutag">Not put away yet</span>` : "");
      L.innerHTML =
        `<table class="cutbl"><thead><tr><th>Label</th><th>Job</th><th>PO</th><th>Type</th><th class="n">Size (in)</th><th class="n">Weight (lbs)</th><th class="n">Sq ft</th><th>In since</th><th class="n">Stored</th></tr></thead><tbody>` +
        list
          .map(r => `<tr data-code="${esc(r.code)}"><td class="cucode">${esc(r.code)}</td><td>${esc(r.job)}${tag(r)}</td><td>${esc(r.po)}</td><td>${esc(TYPE_WORDS[r.type] || r.type)}</td><td class="n">${r.l}×${r.w}×${r.h}</td><td class="n">${lbs(r)}</td><td class="n">${num(r.sqft, 1)}</td><td>${Number.isFinite(r.since) ? day(r.since) : ""}</td><td class="n${long(r.days) ? " culong" : ""}">${daysWords(r.days)}</td></tr>`)
          .join("") +
        `</tbody></table><ul class="culist">` +
        list
          .map(r => `<li data-code="${esc(r.code)}"><div class="cur1"><b>${esc(r.job)}</b><span class="${long(r.days) ? "culong" : ""}">${daysWords(r.days)}</span></div><div class="cur2"><span class="cucode">${esc(r.code)}</span>${r.po ? ` · ${esc(r.po)}` : ""} · ${esc(TYPE_WORDS[r.type] || r.type)}${tag(r)}</div><div class="cur3"><span>${r.l}×${r.w}×${r.h} in</span><span>${r.lbs ? `${num(r.lbs)} lbs` : "—"}</span><span>${num(r.sqft, 1)} sq ft</span>${Number.isFinite(r.since) ? `<span>In since ${day(r.since)}</span>` : ""}</div></li>`)
          .join("") +
        `</ul>`;
    }
    const shown = v && v.items ? v.items.length : 0;
    $("cuFoot").textContent =
      (v && v.count > shown ? `Showing the ${num(shown)} stored longest of ${num(v.count)}. ` : "") +
      `Sizes are length × width × height in inches. Square feet are each item's footprint. A dash means no weight entered yet. Questions about an item? Call ${S.company.name} with its label number.`;
    $("cuXlsx").disabled = !(v && v.items && v.items.length);
  }
  function showCompany() {
    const c = S.company,
      img = $("cuLogo");
    $("cuCo").textContent = c.name;
    if (c.logo) { img.src = c.logo; img.hidden = false; } else img.hidden = true;
    let mine = null;
    try { mine = localStorage.getItem("ns-mytheme"); } catch (e) { /* private mode */ }
    if (!mine) document.documentElement.dataset.theme = c.theme;
    document.title = `${c.name} · ${o.link.name}`;
  }

  $("cuQ").addEventListener("input", e => { S.q = e.target.value; draw(); });
  box.querySelector(".cuseg").addEventListener("click", e => {
    const b = e.target.closest("[data-sort]");
    if (!b) return;
    S.sort = b.dataset.sort;
    box.querySelectorAll("[data-sort]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    draw();
  });
  $("cuXlsx").addEventListener("click", () => {
    const v = S.view;
    if (!v) return;
    const bold = t => ({ v: t, b: true });
    const sheet = {
      name: "Storage",
      widths: [12, 26, 14, 14, 16, 11, 11, 11, 10, 10, 12, 12],
      rows: [
        [bold(o.link.name), `${num(v.count)} items · ${num(v.sqft, 1)} sq ft · ${num(v.lbs)} lbs`],
        [],
        ["Label", "Job", "PO", "Item #", "Type", "Length (in)", "Width (in)", "Height (in)", "Lbs", "Sq ft", "Came in", "Days stored"].map(bold),
        ...rows().map(r => [r.code, r.job, r.po, r.itemNo, TYPE_WORDS[r.type] || r.type, r.l, r.w, r.h, r.lbs || null, r.sqft, Number.isFinite(r.since) ? { v: r.since, f: "date" } : null, r.days]),
      ],
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toXlsx([sheet])], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `${o.link.name.replace(/[^\w .-]+/g, "").trim() || "storage"} storage ${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  showCompany();
  draw();
  o.readCompany().then(d => { S.company = companyOf(d, o.fallbackName); showCompany(); draw(); }, () => {});
  o.listen(o.email, o.link.view, m => {
    if (m.gone) return location.reload();
    if ("error" in m) S.error = m.error || "";
    if ("view" in m) { S.view = m.view; S.heard = true; S.error = ""; }
    draw();
  });
  // Days stored go up at midnight without a new save: draw again every few minutes while the page is open.
  setInterval(draw, 5 * 60000);
}
