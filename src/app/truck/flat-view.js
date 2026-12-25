// The truck plan's flat view, in SVG: from above (numbered in loading order) and from the side.
import { esc } from "../base/dom.js";
import { sideDoorOf, wellsOf } from "../../packer.js";
import { TOP } from "../map/floor-plan.js";
import { doorNumbers, numberSize, numbersAbove } from "./steps.js";
import { wordsFor } from "./van-words.js";

const EDGE = 4, // inches of room around the truck, for its walls
  WORD = 16; // a number's size on screen, in pixels, where its item has the room

// One of the two drawings. px: pixels on screen per inch. The front wall is on the left, so the left wall (y 0, facing
// the front wall) is at the bottom from above, and nearest from the side.
// While loading (TP:5) an item not loaded yet (`later`) is an outline with no number, the one being loaded (`now`) is
// in the theme's colour, and each keeps the number (`n`) it has in the whole plan.
function drawing({ truck, loads, picked, px, side }) {
  const H = side ? truck.h : truck.w,
    at = p => ({ x: p.x, y: side ? H - p.z - p.h : H - p.y - p.w, w: p.l, h: side ? p.h : p.w }),
    order = loads
      .map((p, k) => ({ n: k + 1, ...p, sel: p.id === picked }))
      // What is nearest is drawn last: on top from above, at the left wall from the side.
      .sort((a, b) => (side ? b.y - a.y : a.z - b.z)),
    above = side ? new Map() : numbersAbove(order.filter(p => !p.later)),
    sel = loads.find(p => p.id === picked),
    line = 1 / px;
  const items = order
    .map(p => {
      const b = at(p),
        all = above.get(p.id),
        // A stack too tall for all of them to be read shows its top number.
        [say, size] =
          [all, String(p.n)].map(t => [t, all && numberSize(t, b.w, b.h, px, WORD)]).find(([, z]) => z) || [];
      return (
        `<g class="tkitem${p.later ? " later" : p.now ? " now" : ""}${p.sel ? " sel" : ""}" data-tload="${esc(p.id)}"><rect x="${b.x + 0.4}" y="${b.y + 0.4}" width="${Math.max(0.2, b.w - 0.8)}" height="${Math.max(0.2, b.h - 0.8)}" rx="${Math.min(2, b.w / 4, b.h / 4)}" fill="${p.c}" stroke-width="${line}"/>` +
        (size
          ? `<text x="${b.x + b.w / 2}" y="${b.y + b.h / 2}" dy=".35em" font-size="${size.toFixed(2)}" stroke-width="${(size * 0.2).toFixed(2)}">${say}</text>`
          : "") +
        `</g>`
      );
    })
    .join("");
  let ring = "";
  if (sel) {
    // Drawn inside the item's edge and over everything, so a picked item behind others still shows from the side.
    const b = at(sel),
      t = Math.min(3 * line, b.w / 4, b.h / 4);
    // On a dark line, so it shows on a stop's colour near the theme's own.
    const box = `x="${b.x + t / 2}" y="${b.y + t / 2}" width="${b.w - t}" height="${b.h - t}"`;
    ring = `<rect class="tkringback" ${box} stroke-width="${t * 1.8}"/><rect class="tkring" ${box} stroke-width="${t}"/>`;
  }
  // A van's wheel wells, under the items: one in front of a well is between the two. Its side door is in the right wall.
  const wells = wellsOf(truck)
      .map(q => at({ ...q, z: 0 }))
      .map(b => `<rect class="tkwell" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`)
      .join(""),
    door = !side && sideDoorOf(truck);
  return `<svg viewBox="${-EDGE} ${-EDGE} ${truck.l + 2 * EDGE} ${H + 2 * EDGE}" role="img" aria-label="${wordsFor(truck, side ? "The truck from the side" : "The truck from above, items numbered in loading order")}"><rect class="tkwall" width="${truck.l}" height="${H}" stroke-width="${2 * line}"/>${wells}${door ? `<path class="tkdoor" d="M${door.x} 0h${door.l}" stroke-width="${6 * line}"/>` : ""}${items}${ring}</svg>`;
}

// Both drawings at the biggest size that fits: `width` wide and, when given, `height` tall with their words.
const WORDS = 120, // pixels the two captions and the two Front wall / Doors lines take
  DOOR_WORDS = 18; // and a van's Side door
// low: no taller for its width than a box truck's, so that a van, which is short and wide, leaves the loading steps their
// room on a phone (TP:10). A plan that uses the side door has a line more in each step.
const LOW = 0.67,
  LOWER = 0.6;
export function flatView({ truck, loads, picked, width, height, low = false }) {
  const l = truck.l + 2 * EDGE,
    tall = truck.w + truck.h + 4 * EDGE,
    door = sideDoorOf(truck),
    by = doorNumbers(loads.map((p, k) => ({ n: k + 1, ...p }))),
    words = WORDS + (door ? DOOR_WORDS : 0),
    px = Math.max(
      0.1,
      Math.min(
        width / l,
        height ? Math.max(120, height - words) / tall : low ? (width * (by ? LOWER : LOW)) / tall : Infinity,
      ),
    ),
    part = side =>
      `<p class="tkcap">${side ? "From the side" : "From above"}</p>${door && !side ? `<p class="tksidedoor" style="padding-left:${((100 * (door.x + EDGE)) / l).toFixed(1)}%">Side door${by && ` <b>${by}</b>`}</p>` : ""}${drawing({ truck, loads, picked, px, side })}<p class="tkends"><span>${wordsFor(truck, "Front wall")}</span><span>Doors</span></p>`;
  return `<div class="tkflat" style="width:${Math.floor(l * px)}px">${part(false)}${part(true)}</div>`;
}

// An item's colour when the truck has one stop: its type's.
export const typeColor = type => TOP[type] || TOP.pallet;
