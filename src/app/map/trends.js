// The trends card.
import { allLevels } from "../../racks.js";
import { $, esc, plural } from "../base/dom.js";
import { FACES, RK, FC, faceName } from "../base/racks-drawn.js";
import { lvWords, itemName, typeName, fillOf, when } from "../base/items.js";
import { ITEMS, SHIPPED, FLOOR_LOADS } from "../base/item-lists.js";
import { placeText } from "../base/places.js";

// Moves per day for the last 7 days, from every recorded move (last moves, history and shipping).
function trendData() {
  const days = [],
    t0 = new Date();
  t0.setHours(0, 0, 0, 0);
  for (let k = 6; k >= 0; k--) {
    const d = new Date(t0);
    d.setDate(d.getDate() - k);
    days.push({ d, n: 0 });
  }
  const seen = new Set(),
    add = (id, t) => {
      if (!t) return;
      const key = id + ":" + Math.round(t / 1000);
      if (seen.has(key)) return;
      seen.add(key);
      for (let k = 6; k >= 0; k--)
        if (t >= days[k].d.getTime()) {
          if (k < 6 || t < days[6].d.getTime() + 864e5) days[k].n++;
          return;
        }
    };
  [...ITEMS, ...FLOOR_LOADS, ...SHIPPED].forEach(it => {
    add(it.id, it.t);
    // Not moves: details changed, imported, Still here (FP:1), pins (FP:2), damage marks (7A) and holds (6A).
    (it.hist || []).forEach(
      h => !["details", "import", "seen", "pin", "damage", "hold", "flag"].includes(h.how) && add(it.id, h.t),
    );
    if (it.shippedAt) add(it.id, it.shippedAt);
  });
  return days;
}
const dayName = (d, k) => (k === 6 ? "Today" : d.toLocaleDateString([], { weekday: "short" }));
function trendSvg(days) {
  const W = 320,
    H = 150,
    pl = 30,
    pt = 18,
    pb = 24,
    ih = H - pt - pb,
    mx = Math.max(1, ...days.map(x => x.n)),
    step = mx <= 4 ? 1 : mx <= 10 ? 5 : mx <= 40 ? 10 : mx <= 100 ? 25 : 50,
    top = Math.ceil(mx / step) * step,
    cw = (W - pl) / 7,
    bw = cw * 0.58,
    y = v => pt + ih - (v / top) * ih,
    peak = days.reduce((a, b, k) => (b.n > days[a].n ? k : a), 0);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Moves per day for the last 7 days: ${days.map((x, k) => `${dayName(x.d, k)} ${x.n}`).join(", ")}.">`;
  [top / 2, top].forEach(v => {
    s += `<line class="c-grid" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="c-lbl" x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  });
  days.forEach((x, k) => {
    const cx = pl + cw * k + cw / 2,
      x0 = cx - bw / 2,
      y0 = y(x.n),
      h = pt + ih - y0,
      r = Math.min(4, h);
    if (x.n)
      s += `<path class="c-bar" data-i="${k}" d="M${x0} ${pt + ih}V${y0 + r}Q${x0} ${y0} ${x0 + r} ${y0}H${x0 + bw - r}Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + r}V${pt + ih}Z"/>`;
    if (k === 6 || k === peak) s += `<text class="c-val" x="${cx}" y="${y0 - 5}" text-anchor="middle">${x.n}</text>`;
    s += `<text class="c-lbl" x="${cx}" y="${H - 7}" text-anchor="middle"${k === 6 ? ' font-weight="700"' : ""}>${dayName(x.d, k)}</text><rect class="c-hit" data-i="${k}" x="${pl + cw * k}" y="0" width="${cw}" height="${H}"/>`;
  });
  return s + `<line class="c-base" x1="${pl}" x2="${W}" y1="${pt + ih}" y2="${pt + ih}"/></svg>`;
}
export function renderTrends() {
  const days = trendData(),
    all = [];
  Object.values(FACES).forEach(F =>
    allLevels(RK(F.rack)).forEach(l => all.push({ f: F.id, l, p: fillOf(F.id, l.id) })),
  );
  const full = all.sort((a, b) => b.p - a.p).slice(0, 3),
    old = ITEMS.slice()
      .sort((a, b) => a.t - b.t)
      .slice(0, 3),
    wk = days.reduce((a, b) => a + b.n, 0);
  $("#trends").innerHTML =
    `<p class="tsub">Moves recorded each day, last 7 days · ${wk} in all</p><div class="chartwrap">${trendSvg(days)}<div class="ttip" hidden></div></div>
 <details class="tdata"><summary>Show as a table</summary><table><thead><tr><th>Day</th><th>Moves</th></tr></thead><tbody>${days.map((x, k) => `<tr><td>${dayName(x.d, k)} ${x.d.toLocaleDateString([], { month: "short", day: "numeric" })}</td><td>${x.n}</td></tr>`).join("")}</tbody></table></details>
 <h4 class="hh">Fullest levels</h4><ul class="list">${full.map(x => `<li><button type="button" data-face="${esc(x.f)}"><b>${esc(faceName(x.f))}</b> · ${esc(lvWords(x.l))}<small>${Math.round(x.p * 100)}% full · ${esc(RK(FC(x.f).rack).name)}</small></button></li>`).join("")}</ul>
 <h4 class="hh">Sitting longest</h4><ul class="list">${old.map(i => `<li><button type="button" data-item="${esc(i.id)}"><b>${esc(itemName(i))}</b> · ${esc(typeName(i))}<small>Not moved since ${when(i.t)} · ${esc(placeText(i))}</small></button></li>`).join("")}</ul>`;
  const wrap = $("#trends .chartwrap"),
    tip = wrap.querySelector(".ttip"),
    svg = wrap.querySelector("svg");
  const show = e => {
      const h = e.target.closest(".c-hit");
      if (!h) {
        hide();
        return;
      }
      const k = +h.dataset.i,
        x = days[k],
        b = svg.getBoundingClientRect(),
        wb = wrap.getBoundingClientRect(),
        vb = 320,
        sc = b.width / vb,
        bar = svg.querySelector(`.c-bar[data-i="${k}"]`);
      svg.classList.add("hov");
      svg.querySelectorAll(".c-bar.on").forEach(n => n.classList.remove("on"));
      if (bar) bar.classList.add("on");
      tip.textContent = `${dayName(x.d, k)} ${x.d.toLocaleDateString([], { month: "short", day: "numeric" })} · ${plural(x.n, "move", "moves")}`;
      tip.hidden = false;
      const r = h.getBoundingClientRect(),
        by = bar ? bar.getBoundingClientRect().top : b.top + b.height * 0.8;
      tip.style.left = Math.max(70, Math.min(wb.width - 70, r.left + r.width / 2 - wb.left)) + "px";
      tip.style.top = by - wb.top + "px";
    },
    hide = () => {
      tip.hidden = true;
      svg.classList.remove("hov");
    };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointerdown", show);
}
