// How-to clips (QA wave 4, 4B): short drawings that play on a 12 s loop (slowed from 6 s on 2026-12-18: Alvaro found
// the steps went by too fast to read), in the map's own look ("Item looks, alive"): the loads are drawn by the map's
// own drawItem (passed in as `load`), the colours are the app's in both Lights, and the accent follows the company
// theme. Each clip has its steps written under it as a list, a Pause button, and a still frame (its still point) for
// people who turn motion off. Help lists every clip; each one also plays where its task is explained (a .clipslot in
// index.html: Labels and scanning, the step-by-step guide's topics, Find a spot), so nobody has to go to Help to find it.
// Coding standard 11: every movement is transform or opacity only; tests/fps.mjs times them playing ("the how-to
// clips playing"), and the browser test reads every running keyframe's properties.
// Made-up names only (coding standard 2).
import { onMotion } from "./motion.js";

const LOOP = 12; // seconds; every clip's timings below are percent of it

// Each animated thing is one element with class "a" and its own keyframes, written into one <style> by howtoClips.
function keys() {
  const css = [];
  let n = 0;
  // frames: [[percent, "css"], …]; ease: the timing between frames.
  const A = (frames, ease = "", extra = "") => {
    const id = `hc${n++}`;
    css.push(`@keyframes ${id}{${frames.map(([t, v]) => `${t}%{${v}}`).join("")}}`);
    return `class="a${extra ? " " + extra : ""}" style="animation-name:${id}${ease ? ";animation-timing-function:" + ease : ""}"`;
  };
  // Shown from a to b (percent of the loop), fading in and out over 2%.
  const shown = (a, b) => [
    [0, "opacity:0"],
    [a, "opacity:0"],
    [a + 2, "opacity:1"],
    [b - 2, "opacity:1"],
    [b, "opacity:0"],
    [100, "opacity:0"],
  ];
  const during = (a, b) => A(shown(a, b), "linear");
  // Pops in with a small bounce (a bubble, a card, a tick), and fades out at b.
  const pop = (a, b) =>
    A(
      [
        [0, "opacity:0;transform:translateY(6px) scale(.9)"],
        [a, "opacity:0;transform:translateY(6px) scale(.9)"],
        [a + 4, "opacity:1;transform:none"],
        [b - 2, "opacity:1;transform:none"],
        [b, "opacity:0;transform:none"],
        [100, "opacity:0;transform:none"],
      ],
      "cubic-bezier(.34,1.56,.64,1)",
      "pop",
    );
  // Moves through points [[percent, x, y, opacity]]: snappy, each step settling at its point.
  const move = pts =>
    A(
      pts.map(([t, x, y, o = 1]) => [t, `transform:translate(${x}px,${y}px);opacity:${o}`]),
      "cubic-bezier(.2,.8,.2,1)",
    );
  return { A, during, pop, move, css };
}

/* ----- the set: drawn in a 480 × 230 view, floor at y 200 ----- */
const FLOOR = 200,
  S = 1.25; // pixels per inch for the loads
const PALLET = { type: "pallet", l: 40, w: 48, h: 48, job: "Ridgeview Elementary" }, // 50 × 60 drawn
  CRATE = { type: "crate", l: 36, w: 44, h: 40, job: "Oak Street Clinic" }, // 45 × 50 drawn
  BOX = { type: "box", l: 20, w: 16, h: 16, job: "Harbor Mall" };
const f = n => +n.toFixed(1);
const set = () =>
  `<rect width="480" height="${FLOOR}" fill="var(--cwall)"/><rect y="${FLOOR}" width="480" height="30" fill="var(--floor)"/>`;
// A label: a white plate with a square code on it.
const plate = (x, y, w = 22, h = 16) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#e9edf5" stroke="#5c4529" stroke-width=".8"/><path d="M${f(x + w * 0.18)} ${f(y + h * 0.2)}h${f(w * 0.22)}v${f(h * 0.28)}h-${f(w * 0.22)}zM${f(x + w * 0.6)} ${f(y + h * 0.2)}h${f(w * 0.22)}v${f(h * 0.28)}h-${f(w * 0.22)}zM${f(x + w * 0.18)} ${f(y + h * 0.56)}h${f(w * 0.22)}v${f(h * 0.26)}h-${f(w * 0.22)}zM${f(x + w * 0.5)} ${f(y + h * 0.55)}h${f(w * 0.14)}v${f(h * 0.2)}h-${f(w * 0.14)}z" fill="#1a2133"/>`;
// A loading door with its dock label beside it.
const dock = (x, name) =>
  `<rect x="${x}" y="86" width="62" height="${FLOOR - 86}" fill="var(--cdoor)"/><path d="M${x} 86h62" stroke="var(--accent)" stroke-width="6" stroke-dasharray="8 8"/><text x="${x + 31}" y="78" fill="var(--mist)" font-size="12" text-anchor="middle">${name}</text>${plate(x + 68, 112)}`;
// A rack side: bays of 112, posts 7 wide, levels at y 193 (Bottom) and 118 (Middle); a rack label on each bay's
// left post at the bottom level.
const RTOP = 40,
  BAY = 112,
  BOTTOM = 193,
  MIDDLE = 118;
const rack = (x, bays) => {
  let g = "";
  for (let i = 0; i <= bays; i++)
    g += `<rect x="${x + i * BAY}" y="${RTOP}" width="7" height="${FLOOR - RTOP}" fill="var(--steel)"/>`;
  for (const y of [RTOP, MIDDLE, BOTTOM])
    g += `<rect x="${x}" y="${y}" width="${bays * BAY + 7}" height="7" fill="var(--steel2)"/>`;
  for (let i = 0; i < bays; i++) g += plate(x + i * BAY - 7, 150);
  return g;
};
// The item label on a load drawn at x (its left edge, w wide), standing on yb.
const sticker = (x, w, yb) => plate(f(x + w / 2 - 8), yb - 22, 16, 12);
// A worker in the accent vest, holding a phone; x is the left of their 32 px, standing on yb.
const worker = (x, yb = FLOOR) =>
  `<g transform="translate(${x},${yb})"><ellipse cx="16" cy="0" rx="16" ry="3" fill="#000" opacity=".25"/><rect x="7" y="-28" width="7" height="28" rx="2" fill="var(--cpants)"/><rect x="18" y="-28" width="7" height="28" rx="2" fill="var(--cpants)"/><rect x="3" y="-66" width="26" height="40" rx="7" fill="var(--accent)" stroke="#5c4529"/><rect x="3" y="-50" width="26" height="4" fill="#e9edf5" opacity=".85"/><circle cx="16" cy="-76" r="10" fill="var(--cskin)" stroke="#5c4529"/><path d="M5 -79a11 11 0 0 1 22 0z" fill="var(--accent)" stroke="#5c4529"/><rect x="28" y="-62" width="11" height="18" rx="2" fill="#0e1320" stroke="var(--steel)"/></g>`;
// The scan: an accent frame around what is being scanned.
const beam = (k, x, y, w, h) =>
  `<rect ${k} x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
// What the phone says, in a bubble: good (green, saved) or plain.
const bubble = (k, x, y, w, t, good = true) =>
  `<g ${k}><rect x="${x}" y="${y}" width="${w}" height="32" rx="8" fill="var(--panel)" stroke="${good ? "var(--good)" : "var(--line)"}" stroke-width="1.5"/><text x="${x + w / 2}" y="${y + 21.5}" fill="${good ? "var(--goodT)" : "var(--ink)"}" font-size="15" font-weight="600" text-anchor="middle">${t}</text></g>`;
// A card on the phone's screen: a title and rows of text.
const card = (x, y, w, h, title) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="var(--panel)" stroke="var(--line)"/><text x="${x + 10}" y="${y + 21}" fill="var(--ink)" font-family="Oxanium" font-weight="700" font-size="15">${title}</text>`;
const row = (x, y, t, fill = "var(--mist)") => `<text x="${x}" y="${y}" fill="${fill}" font-size="14">${t}</text>`;
const tickBox = (x, y) => `<rect x="${x}" y="${y}" width="13" height="13" rx="2" fill="none" stroke="var(--mist)"/>`;
const tick = (k, x, y) =>
  `<path ${k} d="M${x + 2} ${y + 7}l3.5 3.5l7 -8" fill="none" stroke="var(--good)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;

// A button on a card: the accent one (go), or a plain one.
const button = (x, y, w, t, go = true) =>
  `<rect x="${x}" y="${y}" width="${w}" height="24" rx="6" fill="${go ? "var(--accent)" : "var(--floor)"}" stroke="${go ? "none" : "var(--line)"}"/><text x="${x + w / 2}" y="${y + 16.5}" fill="${go ? "var(--onAccent)" : "var(--ink)"}" font-size="13" font-weight="600" text-anchor="middle">${t}</text>`;
// A rack label as printed (a square code and its level), 30 × 13.
const lab = (x, y, t) =>
  `<rect x="${x}" y="${y}" width="30" height="13" rx="1.5" fill="#fff" stroke="#1a2133" stroke-width=".7"/><rect x="${x + 2}" y="${y + 2}" width="9" height="9" fill="#1a2133"/><text x="${x + 13}" y="${y + 9.6}" fill="#1a2133" font-size="7.5" font-weight="700">${t}</text>`;

// The clips. scene(K, load) returns the drawing; steps are the words under it, one per fifth of the loop (0–20%,
// 20–40%, …); still is the point (percent of the loop) shown to people who turn motion off.
const CLIPS = [
  {
    id: "labels",
    title: "Print and stick rack labels",
    guide: "print",
    alt: "Rack labels for one aisle are printed on a label sheet, and one section's Top, Middle and Bottom labels are stuck on its post",
    steps: [
      "On Labels and scanning, pick Rack labels and the aisle",
      "Tap Print, at 100% (Actual size)",
      "Take one section's labels: Top, Middle, Bottom",
      "Stick them on its post at chest height",
      "Top first. Then the next post, and the next",
    ],
    still: 90,
    scene: ({ during, pop, move }) => {
      // The sheet comes up out of the printer (it stands on the floor, in front of the sheet). Its left column's first
      // three labels are section 1's, which go to the post at chest height: 4 to 5 ft up, the worker being about 6 ft.
      let spots = "";
      for (let r = 0; r < 4; r++)
        spots += `<rect x="106" y="${60 + r * 16}" width="20" height="12" rx="1.5" fill="none" stroke="#aab3c4"/>`;
      return `${set()}
<g ${move([
        [0, 0, 68, 0],
        [22, 0, 68, 1],
        [36, 0, 0],
        [97, 0, 0],
        [100, 0, 0, 0],
      ])}><rect x="70" y="56" width="60" height="68" rx="2" fill="#f4f6fa" stroke="#aab3c4"/>${spots}</g>
<rect x="46" y="122" width="108" height="${FLOOR - 122}" rx="6" fill="var(--steel)"/><rect x="58" y="120" width="84" height="6" rx="2" fill="#0e1320"/><rect x="58" y="150" width="84" height="5" rx="2" fill="#0e1320" opacity=".5"/><circle cx="140" cy="138" r="3" fill="var(--good)"/>
<g fill="var(--steel)"><rect x="330" y="${RTOP}" width="7" height="${FLOOR - RTOP}"/><rect x="442" y="${RTOP}" width="7" height="${FLOOR - RTOP}"/></g>
<g fill="var(--steel2)"><rect x="330" y="${RTOP}" width="119" height="7"/><rect x="330" y="${MIDDLE}" width="119" height="7"/><rect x="330" y="${BOTTOM}" width="119" height="7"/></g>
<text x="389" y="${MIDDLE - 10}" fill="var(--mist)" font-size="12" text-anchor="middle">Section 1</text>
<g ${move([
        [0, 0, 0, 0],
        [38, 0, 0, 0],
        [42, 0, 0],
        [56, 80, 0],
        [97, 80, 0],
        [100, 80, 0, 0],
      ])}>${worker(190)}</g>
<g ${move([
        [0, 0, 0, 0],
        [34, 0, 0, 0],
        [36, 0, 0],
        [42, 0, 0],
        [56, 248, 52],
        [97, 248, 52],
        [100, 248, 52, 0],
      ])}>${lab(72, 60, "TOP")}${lab(72, 76, "MID")}${lab(72, 92, "BOT")}</g>
${beam(during(61, 67), 317, 110, 36, 18)}${beam(during(67, 73), 317, 126, 36, 18)}${beam(during(73, 80), 317, 142, 36, 18)}
<g ${pop(2, 38)}>${card(232, 6, 240, 104, "Print labels")}${row(244, 50, "Rack labels for one aisle", "var(--ink)")}${row(244, 72, "Aisle A · Avery 5163")}${button(244, 80, 64, "Print")}${beam(during(20, 34), 241, 77, 70, 30)}</g>
${bubble(pop(82, 97), 150, 4, 300, "✓ Section 1: Top, Middle, Bottom")}`;
    },
  },
  {
    id: "new",
    title: "Put away a new arrival",
    guide: "new",
    alt: "A worker scans a blank label on a new pallet, types its customer, job and size, and puts it on a rack",
    steps: [
      "Stick a blank item label on it",
      "Tap Scan and scan that label",
      "Type the customer, job and size",
      "Save and pick it up, then take it to the rack",
      "Scan the rack label. It's put away",
    ],
    still: 90,
    scene: ({ during, pop, move }, load) => {
      const px = 92;
      return `${set()}${dock(0, "Dock 2")}${rack(330, 1)}
<rect ${during(84, 97)} x="337" y="125" width="105" height="68" fill="var(--accent)" fill-opacity=".16"/>
<g ${move([
        [0, -70, 0, 0],
        [2, -70, 0, 1],
        [8, 0, 0],
        [64, 0, 0],
        [74, 255, -7],
        [97, 255, -7],
        [100, 255, -7, 0],
      ])}>${load(PALLET, px, FLOOR, S)}<g ${pop(10, 100)}>${sticker(px, 50, FLOOR)}</g>${beam(during(22, 32), px + 13, FLOOR - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [12, 0, 0, 0],
        [16, 0, 0],
        [64, 0, 0],
        [74, 110, 0],
        [97, 110, 0],
        [100, 110, 0, 0],
      ])}>${worker(170)}</g>
<g ${pop(30, 63)}>${card(210, 4, 262, 130, "Blank label: what is it on?")}<g ${during(38, 63)}>${row(222, 52, "Customer: Test Builders", "var(--ink)")}</g><g ${during(43, 63)}>${row(222, 74, "Job: Ridgeview Elementary", "var(--ink)")}</g><g ${during(48, 63)}>${row(222, 96, "Pallet · 40 × 48 × 48 in", "var(--ink)")}</g><g ${during(53, 63)}>${button(222, 104, 160, "Save and pick it up")}</g>${beam(during(57, 63), 219, 101, 166, 30)}</g>
${beam(during(76, 83), 318, 145, 32, 26)}
${bubble(pop(84, 97), 148, 4, 324, "✓ Moved to Aisle A · Bottom · section 3")}`;
    },
  },
  {
    id: "move",
    title: "Move by scanning",
    guide: "move",
    alt: "A worker labels a pallet, scans it, takes it to a rack and scans the rack label",
    steps: [
      "A pallet comes in: stick a blank item label on it",
      "Tap Scan and scan the item label",
      "Take it to the rack",
      "Scan the rack label where it goes",
      "Moved. Undo shows for a few seconds",
    ],
    still: 90,
    scene: ({ during, pop, move }, load) => {
      const px = 92; // the pallet's left edge at the dock; it ends in section 3 at 92 + 255
      return `${set()}${dock(0, "Dock 2")}${rack(330, 1)}
<rect ${during(82, 97)} x="337" y="125" width="105" height="68" fill="var(--accent)" fill-opacity=".16"/>
<g ${move([
        [0, -70, 0, 0],
        [2, -70, 0, 1],
        [8, 0, 0],
        [42, 0, 0],
        [56, 255, -7],
        [97, 255, -7],
        [100, 255, -7, 0],
      ])}>${load(PALLET, px, FLOOR, S)}<g ${pop(10, 100)}>${sticker(px, 50, FLOOR)}</g>${beam(during(24, 34), px + 13, FLOOR - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [12, 0, 0, 0],
        [16, 0, 0],
        [42, 0, 0],
        [56, 110, 0],
        [97, 110, 0],
        [100, 110, 0, 0],
      ])}>${worker(170)}</g>
${beam(during(63, 76), 318, 145, 32, 26)}
${bubble(pop(27, 40), 70, 28, 250, "In hand: Ridgeview Elementary", false)}
${bubble(pop(82, 97), 148, 4, 324, "✓ Moved to Aisle A · Bottom · section 3")}`;
    },
  },
  {
    id: "several",
    title: "Move several at once",
    guide: "several",
    alt: "A worker ticks Move several at once, scans a pallet and a crate, takes both to a rack and scans one rack label",
    steps: [
      "In the scanner, tick Move several at once",
      "Scan each item's label",
      "Take them all to the rack",
      "Scan one rack label",
      "All moved. Untick it when you're done",
    ],
    still: 90,
    scene: ({ during, pop, move }, load) => {
      const a = 40,
        b = 98; // the pallet's and the crate's left edges; they end side by side in section 3
      return `${set()}${rack(330, 1)}
<rect ${during(82, 97)} x="337" y="125" width="105" height="68" fill="var(--accent)" fill-opacity=".16"/>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [44, 0, 0],
        [56, 300, -7],
        [97, 300, -7],
        [100, 300, -7, 0],
      ])}>${load(PALLET, a, FLOOR, S)}${sticker(a, 50, FLOOR)}${beam(during(21, 29), a + 13, FLOOR - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [44, 0, 0],
        [56, 297, -7],
        [97, 297, -7],
        [100, 297, -7, 0],
      ])}>${load(CRATE, b, FLOOR, S)}${sticker(b, 45, FLOOR)}${beam(during(30, 38), b + 10.5, FLOOR - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [44, 0, 0],
        [56, 120, 0],
        [97, 120, 0],
        [100, 120, 0, 0],
      ])}>${worker(160)}</g>
<g ${pop(2, 60)}>${card(6, 8, 230, 40, "")}${tickBox(18, 21)}${row(40, 33, "Move several at once", "var(--ink)")}<g ${during(9, 60)}>${tick("", 18, 21)}</g></g>
${bubble(pop(31, 60), 250, 8, 170, "In hand: 2 items", false)}
${beam(during(63, 76), 318, 145, 32, 26)}
${bubble(pop(82, 97), 140, 4, 332, "✓ Moved 2 items to Aisle A · section 3")}`;
    },
  },
  {
    id: "floor",
    title: "Put a load on the floor",
    guide: "floor",
    alt: "A worker scans a pallet, sets it down in floor storage and scans the floor storage label",
    steps: [
      "Tap Scan and scan the item",
      "Set it down in floor storage",
      "Scan the floor storage label",
      "Put on Floor A",
      "Sitting on another load? Tick Stacked",
    ],
    still: 70,
    scene: ({ during, pop, move }, load) => {
      const px = 70;
      return `${set()}
<rect x="262" y="${FLOOR}" width="210" height="9" fill="var(--accent)" fill-opacity=".3"/><path d="M262 ${FLOOR + 1}h210" stroke="var(--accent)" stroke-width="2" stroke-dasharray="7 5"/>
<rect ${during(62, 80)} x="262" y="${FLOOR}" width="210" height="9" fill="var(--accent)" fill-opacity=".5"/>
<rect x="318" y="44" width="96" height="44" rx="6" fill="var(--panel)" stroke="var(--line)"/><text x="330" y="71" fill="var(--ink)" font-family="Oxanium" font-weight="700" font-size="14">Floor A</text>${plate(384, 58)}
${load(CRATE, 410, FLOOR, S)}
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [22, 0, 0],
        [36, 230, 0],
        [97, 230, 0],
        [100, 230, 0, 0],
      ])}>${load(PALLET, px, FLOOR, S)}${sticker(px, 50, FLOOR)}${beam(during(5, 15), px + 13, FLOOR - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [22, 0, 0],
        [36, 115, 0],
        [97, 115, 0],
        [100, 115, 0, 0],
      ])}>${worker(130)}</g>
${beam(during(44, 56), 379, 53, 32, 26)}
${bubble(pop(8, 20), 24, 40, 250, "In hand: Ridgeview Elementary", false)}
${bubble(pop(62, 80), 24, 40, 170, "✓ Put on Floor A")}
<g ${pop(82, 97)}>${card(24, 38, 230, 36, "")}${tickBox(36, 49)}${row(56, 61, "Stacked on another load", "var(--ink)")}<g ${during(88, 97)}>${tick("", 36, 49)}</g></g>`;
    },
  },
  {
    id: "spot",
    title: "Find a spot",
    guide: "new",
    alt: "Find a spot lists the best section for a pallet's size, and a worker takes it there",
    steps: [
      "Tap Find a spot on the map",
      "Type the size, or pick the item",
      "Sections with room, best fit first",
      "Take it there and scan the rack label",
      "Moved to the best fit",
    ],
    still: 50,
    scene: ({ during, pop, move }, load) => {
      const px = 92;
      return `${set()}${dock(0, "Dock 2")}${rack(330, 1)}${load(CRATE, 368, MIDDLE, S)}
<rect ${during(44, 97)} x="337" y="125" width="105" height="68" fill="var(--accent)" fill-opacity=".16"/>
<g ${pop(2, 62)}>${card(76, 6, 248, 102, "Find a spot")}<g ${during(22, 62)}>${row(86, 47, "40 × 48 × 48 in · Medium", "var(--ink)")}</g><g ${during(42, 62)}><rect x="81" y="55" width="238" height="22" rx="4" fill="var(--accent)" fill-opacity=".22"/>${row(88, 71, "Aisle A · Bottom · section 3", "var(--ink)")}${row(88, 97, "Aisle D · Top · section 7")}</g></g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [62, 0, 0],
        [72, 255, -7],
        [97, 255, -7],
        [100, 255, -7, 0],
      ])}>${load(PALLET, px, FLOOR, S)}${sticker(px, 50, FLOOR)}</g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [62, 0, 0],
        [72, 110, 0],
        [97, 110, 0],
        [100, 110, 0, 0],
      ])}>${worker(170)}</g>
${beam(during(73, 81), 318, 145, 32, 26)}
${bubble(pop(82, 97), 148, 4, 324, "✓ Moved to Aisle A · Bottom · section 3")}`;
    },
  },
  {
    id: "lookup",
    title: "See what's in a section",
    guide: "lookup",
    alt: "A worker with nothing in hand scans a rack label, and the phone lists the two items on that level of that section",
    steps: [
      "With nothing in hand, tap Scan",
      "Scan a rack label",
      "It lists what's on that level and section",
      "Tap Pick up to move one of them",
      "Or Show on the rack to see it on the map",
    ],
    still: 90,
    scene: ({ during, pop, move }, load) => {
      return `${set()}${rack(330, 1)}${load(PALLET, 340, BOTTOM, S)}${sticker(340, 50, BOTTOM)}${load(CRATE, 395, BOTTOM, S)}${sticker(395, 45, BOTTOM)}
<rect ${during(84, 97)} x="337" y="125" width="105" height="68" rx="3" fill="var(--accent)" fill-opacity=".2" stroke="var(--accent)" stroke-width="2"/>
<g ${move([
        [0, -60, 0, 0],
        [3, -60, 0, 1],
        [16, 0, 0],
        [97, 0, 0],
        [100, 0, 0, 0],
      ])}>${worker(282)}</g>
${beam(during(22, 34), 318, 145, 32, 26)}
<g ${pop(37, 97)}>${card(6, 6, 272, 124, "Aisle A · Bottom · section 3")}${row(16, 54, "Ridgeview Elementary", "var(--ink)")}${button(198, 37, 70, "Pick up")}${row(16, 84, "Oak Street Clinic", "var(--ink)")}${button(198, 67, 70, "Pick up")}${button(16, 97, 140, "Show on the rack", false)}${beam(during(62, 80), 195, 34, 76, 30)}${beam(during(82, 97), 13, 94, 146, 30)}</g>
${bubble(pop(65, 80), 6, 136, 260, "In hand: Ridgeview Elementary", false)}`;
    },
  },
  {
    id: "count",
    title: "Count an aisle",
    guide: "count",
    alt: "A worker walks along a rack scanning each item, and one missing item is marked Missing",
    steps: [
      "Tap Count, pick the aisle, then Start count",
      "Walk the aisle and scan each item label",
      "Each one is ticked off the list",
      "Not there? Tap Missing",
      "Tap Finish count, then Save count",
    ],
    still: 70,
    scene: ({ during, pop, move }, load) => {
      return `${set()}${rack(176, 2)}${load(PALLET, 206, BOTTOM, S)}${sticker(206, 50, BOTTOM)}${load(CRATE, 316, BOTTOM, S)}${sticker(316, 45, BOTTOM)}
<rect ${during(62, 97)} x="308" y="${MIDDLE - 50}" width="45" height="50" rx="3" fill="var(--brick)" fill-opacity=".12" stroke="var(--brick)" stroke-width="2" stroke-dasharray="6 4"/>
<g ${pop(2, 97)}>${card(6, 8, 162, 100, "Count · Aisle A")}${row(16, 47, "Ridgeview")}${row(16, 70, "Oak Street")}${row(16, 93, "Harbor Mall")}<g ${during(31, 97)}>${tick("", 148, 37)}</g><g ${during(51, 97)}>${tick("", 148, 60)}</g><text ${during(64, 97)} x="162" y="93" fill="var(--brickT)" font-size="14" font-weight="600" text-anchor="end">Missing</text></g>
<g ${move([
        [0, 0, 0, 0],
        [4, 0, 0, 1],
        [20, 0, 0],
        [26, 90, 0],
        [40, 90, 0],
        [46, 195, 0],
        [97, 195, 0],
        [100, 195, 0, 0],
      ])}>${worker(176)}</g>
${beam(during(27, 36), 219, BOTTOM - 26, 24, 20)}${beam(during(47, 56), 326, BOTTOM - 26, 24, 20)}
${bubble(pop(82, 97), 176, 4, 300, "✓ Count saved · 1 missing to look for")}`;
    },
  },
  {
    id: "ship",
    title: "Ship from the pick list",
    guide: "pick",
    alt: "A worker ticks a pallet off the pick list by scanning it, takes it to the dock and scans the dock label",
    steps: [
      "Open the Pick list: it's in walking order",
      "Tap Scan to pick and scan each item",
      "Take them to the dock",
      "Scan the dock label by that door",
      "Shipped, all at once. Undo if one was wrong",
    ],
    still: 90,
    scene: ({ during, pop, move }, load) => {
      const px = 360;
      return `${set()}${dock(0, "Dock 2")}${rack(330, 1)}${load(CRATE, 368, MIDDLE, S)}
<g ${pop(2, 80)}>${card(110, 10, 200, 76, "Pick list")}${tickBox(120, 36)}${row(138, 46, "Ridgeview Elementary · A3")}${tickBox(120, 58)}${tick("", 120, 58)}${row(138, 68, "Harbor Mall · Shelf 1")}<g ${during(31, 80)}>${tick("", 120, 36)}</g></g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [42, 0, 0],
        [56, -270, 7],
        [84, -270, 7],
        [94, -330, 7, 0],
        [100, -330, 7, 0],
      ])}>${load(PALLET, px, BOTTOM, S)}${sticker(px, 50, BOTTOM)}${beam(during(24, 34), px + 13, BOTTOM - 26, 24, 20)}</g>
<g ${move([
        [0, 0, 0, 0],
        [3, 0, 0, 1],
        [42, 0, 0],
        [56, -150, 0],
        [97, -150, 0],
        [100, -150, 0, 0],
      ])}>${worker(290)}</g>
${beam(during(63, 76), 63, 107, 32, 26)}
${bubble(pop(82, 97), 120, 30, 250, "✓ Shipped 2 items from Dock 2")}`;
    },
  },
];

const escTxt = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");

// The clips' keyframes, and a function drawing one clip. load(item, x, yb, s): the map's own drawing of a load, its
// left edge at x, standing on yb, s pixels per inch. clip(id, pre, full): the clip's HTML, its ids starting with pre
// (so one clip can be on two screens); full adds Full steps (Help's, which opens the step-by-step guide at that task).
export function howtoClips(load) {
  const K = keys(),
    drawn = {};
  for (const c of CLIPS) {
    const steps = c.steps
      .map((t, i) => `<li ${K.during(i * 20, i * 20 + 20)}><b>${i + 1}</b> ${escTxt(t)}</li>`)
      .join("");
    const scene = c.scene(K, load); // drawn once: its keyframes are written into K.css, shared by every copy
    drawn[c.id] = (pre, full) =>
      `<article class="clip card" id="${pre}clip-${c.id}" style="--loop:${LOOP}s;--still:${f((c.still / 100) * LOOP)}s" aria-labelledby="${pre}clip-${c.id}-t"><h4 id="${pre}clip-${c.id}-t">${c.title}</h4><svg viewBox="0 0 480 230" role="img" aria-label="${escTxt(c.alt)}">${scene}</svg><ol class="clipsteps">${steps}</ol><div class="btns"><button class="btn clippause" type="button" aria-label="Pause ${c.title}">Pause</button>${full ? `<button class="btn" type="button" data-guide="${c.guide}">Full steps</button>` : ""}</div></article>`;
  }
  return {
    html: CLIPS.map(c => drawn[c.id]("", true)).join(""),
    clip: (id, pre) => (drawn[id] ? drawn[id](pre, false) : ""),
    css: K.css.join("\n"),
  };
}
export const CLIP_IDS = CLIPS.map(c => c.id);
export const CLIP_LOOP = LOOP;

// Pause and Play on each clip; a clip out of sight (scrolled away, a closed guide topic, a page not showing) stops,
// and starts again from step 1 when it is seen, so it is never caught halfway. It is drawn on the main thread.
export function wireClips(box) {
  box.addEventListener("click", e => {
    const b = e.target.closest(".clippause");
    if (!b) return;
    const c = b.closest(".clip"),
      on = c.classList.toggle("paused"),
      t = c.querySelector("h4").textContent;
    b.textContent = on ? "Play" : "Pause";
    b.setAttribute("aria-label", `${on ? "Play" : "Pause"} ${t}`);
  });
  const clips = () => [...box.querySelectorAll(".clip")];
  const restart = c => c.getAnimations({ subtree: true }).forEach(a => (a.currentTime = 0));
  // Motion turned off while the page is open (Follow device in Settings, and the phone's Reduce motion): each clip
  // goes to its still frame (its CSS is paused, and delayed by --still, so the frame at the start of the clock is the
  // still one).
  onMotion(c => {
    if (c) clips().forEach(restart);
  });
  if (typeof IntersectionObserver === "undefined") return;
  const io = new IntersectionObserver(es =>
    es.forEach(e => {
      const c = e.target;
      if (e.isIntersecting && c.classList.contains("off")) restart(c);
      c.classList.toggle("off", !e.isIntersecting);
    }),
  );
  clips().forEach(c => {
    c.classList.add("off");
    io.observe(c);
  });
}
