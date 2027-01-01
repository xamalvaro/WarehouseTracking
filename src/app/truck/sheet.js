// The printed loading sheet (TP:5): one truck's plan on paper, with a box to tick for each item. Approved design:
// project files truck-packer/mockup-loading-sheet.png. Like src/slip.js it has no page and no Firebase, only what it is
// handed. Its styles are in src/truck.css under `.tksheet`. Black on white only: a stop is told apart by its number, and
// by a grey that its items' numbers can still be read on (5 to 1 at least).
import { dateWords } from "../../storage.js";
import { sideDoorOf, wellsOf } from "../../packer.js";
import { estimateWords, legOver, linesOf, missingWords, oversOf, sideAdvice, sideLine } from "./axle-words.js";
import { holdSheetHtml } from "./holding.js";
import { doorNumbers, numberSize, numbersAbove } from "./steps.js";
import { wordsFor } from "./van-words.js";

const GREYS = ["#ffffff", "#d9d9d9", "#a6a6a6", "#7d7d7d"]; // a fifth stop starts over
const grey = k => GREYS[k % GREYS.length];
const esc = s =>
  String(s ?? "").replace(
    /[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const count = n => (n === 1 ? "1 item" : `${n} items`);
const badge = k => `<i class="shstop" style="background:${grey(k)}">${k + 1}</i>`;

// The truck from above, as big as fits a box 650 by 165 pixels.
function drawing(truck, rows, holding) {
  const px = Math.min(650 / truck.l, 165 / truck.w),
    line = 1.5 / px,
    say = numbersAbove(rows);
  const items = [...rows]
    .sort((a, b) => a.z - b.z)
    .map(p => {
      const y = truck.w - p.y - p.w,
        [words, size] =
          [say.get(p.id), say.has(p.id) && `${p.n}`]
            .map(t => [t, t && numberSize(t, p.l, p.w, px, 20)])
            .find(([, z]) => z) || [];
      return (
        `<rect x="${p.x}" y="${y}" width="${p.l}" height="${p.w}" fill="${grey(p.stop)}" stroke="#000" stroke-width="${line.toFixed(2)}"/>` +
        (size
          ? `<text x="${p.x + p.l / 2}" y="${y + p.w / 2}" dy=".35em" font-size="${size.toFixed(2)}">${words}</text>`
          : "")
      );
    })
    .join("");
  // The load bars: a thick dashed line across the floor, in the space it stands in.
  const thick = 9 / px,
    bar = (x, wide) =>
      `<path d="M${x} 0V${truck.w}" stroke="#000" stroke-width="${wide.toFixed(2)}" stroke-dasharray="${15 / px} ${7 / px}"/>`,
    ahead = holding?.front && Math.min(thick, holding.front.at),
    after = holding?.back && Math.min(thick, truck.l - holding.back.at),
    bars =
      (ahead ? bar(holding.front.at - ahead / 2, ahead) : "") + (after ? bar(holding.back.at + after / 2, after) : "");
  // A van's wheel wells, hatched so that no stop's grey is like them, and its side door, a thick line in the right wall.
  const edge = 2 * line,
    hatch = 6 / px,
    wells = wellsOf(truck)
      .map(
        q =>
          `<rect class="shwell" x="${q.x}" y="${truck.w - q.y - q.w}" width="${q.l}" height="${q.w}" fill="url(#shhatch)" stroke="#000" stroke-width="${line.toFixed(2)}"/>`,
      )
      .join(""),
    door = sideDoorOf(truck),
    by = doorNumbers(rows),
    hatched =
      wells &&
      `<defs><pattern id="shhatch" width="${hatch.toFixed(2)}" height="${hatch.toFixed(2)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V${hatch.toFixed(2)}" stroke="#000" stroke-width="${(hatch / 1.5).toFixed(2)}"/></pattern></defs>`,
    doorLine = door ? `<path d="M${door.x} 0h${door.l}" stroke="#000" stroke-width="${(3 * edge).toFixed(2)}"/>` : "",
    doorWords = door
      ? `<p class="shdoor" style="padding-left:${((100 * (door.x + edge)) / (truck.l + 2 * edge)).toFixed(1)}%">Side door${by && `: ${by}`}</p>`
      : "";
  return `<div class="shdraw" style="width:${Math.round(truck.l * px)}px">${doorWords}<svg viewBox="${-edge} ${-edge} ${truck.l + 2 * edge} ${truck.w + 2 * edge}" role="img" aria-label="${wordsFor(truck, "The truck from above, items numbered in loading order")}">${hatched}${wells}${items}${bars}<rect width="${truck.l}" height="${truck.w}" fill="none" stroke="#000" stroke-width="${edge.toFixed(2)}"/>${doorLine}</svg><p><span>${wordsFor(truck, "Front wall")}</span><span>Doors</span></p></div>`;
}

// The weight on each axle of the full truck, what is over on a later leg, and how many weights are missing (WD:3). What
// is over is in a frame, as there is no colour. w: from legWeights in src/axles.js.
function axles(truck, w) {
  const over = words => `<b class="shover">${words}</b>`,
    line = l => `<span>${esc(l.name)} ${l.state === "over" ? over(l.words) : l.words}</span>`,
    later = w.legs.flatMap((leg, k) => (k && legOver(leg) ? oversOf(w, k) : [])),
    side = sideLine(w, 0),
    advice = side && sideAdvice(w, 0);
  return `<p class="shaxles">${linesOf(w, 0).map(line).join("")}${side ? `<span>${esc(side.name)} ${side.state === "heavy" ? over(side.words) : side.words}</span>` : ""}${advice ? `<span>${advice}</span>` : ""}${later.map(over).join("")}${w.noWeight ? `<b>${missingWords(w)}</b>` : ""}<small>${estimateWords(truck)}</small></p>`;
}

// truck: its name and sizes. weights: legWeights for what is on it. holding: from holdingOf in holding.js.
// rows: the items in loading order, each { n, id, label, type, size, weight, from, put, stop }
// with its place in the truck (x, y, z, l, w, on); stop: its stop's place in `stops`. stops: [{ key, name, who }], first
// delivery first: one stop has no headings. left: [{ why, names }]. totals: packTruck's.
export function sheetHtml({
  truck,
  weights,
  holding = null,
  rows,
  stops,
  left,
  totals,
  name = "",
  logo = null,
  printedAt = Date.now(),
}) {
  const several = stops.length > 1,
    d = new Date(printedAt),
    day = `${d.toLocaleDateString("en-US", { weekday: "short" })}, ${dateWords(printedAt, 0)}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`,
    lbs = n => n.toLocaleString("en-US"),
    row = r =>
      `<tr><td><i class="shbox"></i></td><td class="shn">${r.n}</td><td>${esc(r.label)} ${esc(r.type)}</td><td class="shsize">${esc(r.size)}</td><td class="shlbs">${r.weight ? lbs(r.weight) : ""}</td><td>${esc(r.from)}</td><td>${esc(r.put)}</td></tr>`,
    // In loading order, a heading each time the stop changes: the last stop comes first, and items moved by hand (TP:7)
    // can put one stop's between another's.
    groups = rows.reduce((all, r) => {
      if (all.at(-1)?.k !== r.stop) all.push({ s: stops[r.stop], k: r.stop, own: [] });
      all.at(-1).own.push(r);
      return all;
    }, []),
    head = ({ s, k }) =>
      several
        ? `<tr class="shhead"><th colspan="7" scope="colgroup">Stop ${k + 1} · ${esc([s.name, s.who].filter(Boolean).join(" · "))}</th></tr>`
        : "",
    out = left.reduce((n, g) => n + g.names.length, 0);
  return `<section class="tksheet"><header class="shtop"><div><h1>Loading sheet</h1><p>${esc([truck.name, !several && stops[0]?.key && stops[0].name, day].filter(Boolean).join(" · "))}</p></div>${logo ? `<img src="${esc(logo)}" alt="${esc(name)}">` : `<b>${esc(name)}</b>`}</header>
<p class="shsum"><b>${count(rows.length)}</b><b>${lbs(totals.lbs)} lbs of ${lbs(truck.maxLbs)}</b>${totals.noWeight ? `<span>${totals.noWeight} not weighed</span>` : ""}</p>
${rows.length ? axles(truck, weights) : ""}
${several ? `<p class="shstops">${stops.map((s, k) => `<span>${badge(k)} ${esc(s.name)}</span>`).join("")}</p>` : ""}
${drawing(truck, rows, holding)}
${holding ? holdSheetHtml(holding) : ""}
<table><thead><tr><th></th><th>#</th><th>Item</th><th>Size (in)</th><th class="shlbs">Lbs</th><th>Get it from</th><th>Put it</th></tr></thead>${groups
    .map(g => `<tbody>${head(g)}${g.own.map(row).join("")}</tbody>`)
    .join("")}</table>
${out ? `<div class="shout"><b>${wordsFor(truck, "Not on this truck")} (${out}):</b> ${left.map(g => `${esc(g.names.join(", "))}. ${esc(g.why)}.`).join(" ")}</div>` : ""}
<div class="shsign"><span>Loaded by</span><span>Date</span></div></section>`;
}
