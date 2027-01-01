// Import items (SU:1, admins): choosing a file, checking it, and adding what is good.
import { levelsIn } from "../../racks.js";
import * as Sync from "../../sync.js";
import { COPY } from "../../copy.js";
import { OTHER, cleanNote } from "../../model.js";
import { ME, $, esc, plural } from "../base/dom.js";
import { SHELF_FACES, RK, faceName } from "../base/racks-drawn.js";
import { along, misfitWords, lvWords } from "../base/items.js";
import { ITEMS, LOST, SHIPPED, needsSpot, FLOOR_LOADS, findAny } from "../base/item-lists.js";
import { faceByLetter, whereText, locInfo, locName } from "../base/places.js";
import { ADMIN } from "../data/from-server.js";
import { freeAt } from "../items/moves.js";
import { changed } from "../data/redraw.js";
import { floorOf, OTHER_NAME } from "../base/floor-places.js";
import { LB, setLabSeen, renderLabels } from "../scan/print-labels.js";
import { ownOn } from "./what-you-track.js";
import { showLabels } from "./settings.js";

// Import items (SU:1, admins): a CSV file checked row by row (src/importcsv.js, loaded only now), then every good row
// added with a new item label number claimed from the database: where its Where cell says (IW), or to Needs a spot.
// Nothing is saved before Import.
// The ids of this phone's last import are kept on the phone, for Print labels › Labels for the last import.
const importKey = () => "wm-import-" + Sync.uid();
export function lastImport() {
  let ids = [];
  try {
    ids = JSON.parse(localStorage.getItem(importKey()) || "[]");
  } catch (e) {}
  return (Array.isArray(ids) ? ids : [])
    .map(findAny)
    .filter(it => it && !it.shippedAt)
    .sort((a, b) => (a.code < b.code ? -1 : 1));
}
const IM = {
  name: "",
  text: "",
  res: null,
  err: "",
  busy: false,
  done: 0,
  placed: 0,
  hasWhere: false,
  note: "",
  shown: "",
  answers: new Map(), // "Did you mean…?" (readItems' ask): typed name in lower case → the name to use, or "" to keep it
};
// Import's Where column (IW): where each row goes on the map as it is now, in the file's order, each taking its room
// before the next (side by side from the start of the section). { put: { F, r, lv, at } | { floor, note } } or
// { why } (it goes to Needs a spot, saying why). readWhere (src/importcsv.js) reads the cell without the map.
function planWhere(rows, readWhere) {
  const more = [];
  return rows.map(({ item, where }) => {
    const w = readWhere(where);
    if (!w) return { why: "no Where." };
    if (w.kind === "needs") return { why: "the file says Needs a spot." };
    if (w.kind === "bad") return { why: `"${where.slice(0, 40)}" isn't a label or a Where from the export.` };
    if (w.kind === "past") return { why: `"${where.slice(0, 60)}" is past the end, not a place on it.` };
    if (w.kind === "gone") return { why: "the export says its rack or shelf is no longer on the map." };
    if (w.kind === "floor")
      return floorOf(w.letter) ? { put: { floor: w.letter } } : { why: `there's no Floor ${w.letter} on the map.` };
    if (w.kind === "other") {
      const note = cleanNote(w.note);
      return note
        ? { put: { floor: OTHER, note } }
        : { why: `${OTHER_NAME} needs a note of where (${OTHER_NAME}: by Dock 2).` };
    }
    let L;
    if (w.kind === "shelf") {
      const F = Object.values(SHELF_FACES).find(f => tidyName(RK(f.rack).name) === w.name);
      if (!F) return { why: `there's no ${where.split(",")[0].trim().slice(0, 40)} on the map.` };
      const r = RK(F.rack),
        lv = r.levels.find(l => l.name.toLowerCase() === w.level);
      if (!lv) return { why: `${r.name} has no ${w.level}.` };
      L = { F, r, lv, a: 0, b: r.len };
    } else {
      let p = w;
      if (w.kind === "aisle") {
        const F = faceByLetter(w.letter),
          lvs = F ? levelsIn(RK(F.rack), w.sec) : [], // that bay's levels (4A)
          k = lvs.findIndex(l => [l.name.toLowerCase(), lvWords(l).toLowerCase()].includes(w.level));
        if (F && k < 0)
          return { why: `${faceName(F.id)} has no ${/^level \d/.test(w.level) ? w.level : `${w.level} level`}.` };
        p = { letter: w.letter, lvl: k + 1, sec: w.sec };
      }
      L = locInfo(p);
      // The scan screen's words, without its advice about labels: "there's no Aisle Q on the map."
      if (L.err)
        return {
          why: L.err
            .replace(/^There is no aisle (\w)\.$/, "there's no Aisle $1 on the map.")
            .replace(/ (Take its labels down|Print new labels for .*)\.$/, "")
            .replace(/^./, c => c.toLowerCase()),
        };
    }
    const place = L.sec ? locName(L) : `${faceName(L.F.id)}, ${lvWords(L.lv)}`,
      misfitWhy = misfitWords(item, L.lv, L.r);
    if (misfitWhy) return { why: misfitWhy.charAt(0).toLowerCase() + misfitWhy.slice(1) };
    // Longer than the whole section (only when no depth is entered, or Too deep would have said so first).
    const run = along(item, L.r);
    if (run > L.b - L.a) return { why: `too long for ${place}: ${run} in along it, ${L.b - L.a} in there.` };
    const at = freeAt(L.F.id, L.lv.id, L.a, L.b, run, [], more);
    if (at == null) return { why: `${place} is full.` };
    more.push({ rack: L.F.rack, side: L.F.side, level: L.lv.id, at, l: item.l, w: item.w });
    return { put: { F: L.F, r: L.r, lv: L.lv, at } };
  });
}
// A shelf's name as readWhere gives it: lower case, dashes as hyphens, single spaces.
const tidyName = n =>
  String(n)
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
// Where each row goes, in short, so Import can tell the plan shown from the plan now (standard 24), not just how many.
const planKey = plan =>
  plan
    .map(x =>
      !x.put ? "-" : x.put.F ? `${x.put.F.id}|${x.put.lv.id}|${x.put.at}` : `${x.put.floor}|${x.put.note || ""}`,
    )
    .join(",");
// The rows Import would add, in the file's order: the ready ones, and the skipped ones too when Import them anyway.
const importRows = (r, anyway) => [...r.ready, ...(anyway ? r.skipped : [])].sort((a, b) => a.line - b.line);
const onMapNow = () => [...ITEMS, ...LOST, ...FLOOR_LOADS, ...needsSpot];
// The file checked against the map as it is now, with the answers so far.
const checkFile = () =>
  IM.readItems(
    IM.text,
    onMapNow(),
    ownOn(),
    [...onMapNow(), ...SHIPPED].map(i => i.customer),
    IM.answers,
  );
// "Did you mean Harbor Glass?" (as the forms ask, src/app/items/customer-name.js), once for each name in the file.
const askCard = (a, k) =>
  `<div class="scard bad didyou"><b class="big">Did you mean ${esc(a.name)}?</b><p>${a.rows === 1 ? "1 row says" : `${a.rows} rows say`} ${esc(a.typed)}${a.also ? `. ${esc(a.name)} is also in this file, and neither is a customer yet.` : ", and there is no customer called that yet."} Until you answer, ${a.rows === 1 ? "it is" : "they are"} imported as typed.</p><div class="btns"><button class="btn go" type="button" data-imp="use" data-ask="${k}">Yes, use ${esc(a.name)}</button><button class="btn" type="button" data-imp="keep" data-ask="${k}">No, ${esc(a.typed)} is new</button></div></div>`;
function renderImport() {
  const box = $("#importBox"),
    r = IM.res,
    rowList = (rows, words, max = 50) =>
      `<ul class="implist">${rows
        .slice(0, max)
        .map(x => `<li>Row ${x.line}: ${esc(words(x))}</li>`)
        .join(
          "",
        )}${rows.length > max ? `<li>and ${plural(rows.length - max, "more row", "more rows")}</li>` : ""}</ul>`;
  if (IM.busy) box.innerHTML = `<p>Importing ${esc(IM.name)}…</p>`;
  else if (IM.done) {
    const left = IM.done - IM.placed,
      said =
        IM.placed === IM.done
          ? `Imported ${plural(IM.done, "item", "items")}, ${IM.done === 1 ? "where" : "each where"} the file said.`
          : IM.placed
            ? `Imported ${plural(IM.done, "item", "items")}: ${IM.placed} ${IM.placed === 1 ? "is" : "are"} where the file said, and ${left} ${left === 1 ? "is" : "are"} listed under Needs a spot until ${left === 1 ? "it is" : "they are"} put away.`
            : `Imported ${plural(IM.done, "item", "items")}. ${IM.done === 1 ? "It is" : "They are"} listed under Needs a spot until ${IM.done === 1 ? "it is" : "they are"} put away.`;
    box.innerHTML = `<p class="msg ok">${said} Print their labels and stick one on each.</p><div class="btns"><button class="btn go" type="button" data-imp="print">Print their labels</button></div>`;
  } else if (IM.err) box.innerHTML = `<p class="msg bad">${esc(IM.err)}</p>`;
  else if (r) {
    const anyway = !!$("#impAnyway")?.checked,
      n = r.ready.length + (anyway ? r.skipped.length : 0),
      rows = importRows(r, anyway),
      plan = r.hasWhere && IM.readWhere ? planWhere(rows, IM.readWhere) : [],
      put = plan.filter(x => x.put).length,
      off = rows.map((x, k) => ({ line: x.line, why: plan[k]?.why })).filter(x => x.why),
      // Rows whose quantity isn't 1: each still adds one item, said plainly so the count isn't wrong from day one.
      counted = rows.filter(x => x.qty),
      // Rows read leniently (II): imported, each saying what was read differently from the file.
      eased = rows.filter(x => x.warn?.length);
    IM.shown = r.hasWhere ? planKey(plan) : "";
    const whereHtml =
      r.hasWhere && n
        ? `<p><b>${put === n ? (n === 1 ? "It goes" : `All ${n} go`) : put ? `${put} ${put === 1 ? "goes" : "go"}` : "None go"} where the file says.</b>${off.length ? ` ${off.length} ${off.length === 1 ? "goes" : "go"} to Needs a spot:` : ""}</p>${off.length ? rowList(off, x => x.why) : ""}`
        : "";
    box.innerHTML = `${IM.note ? `<p class="msg bad">${esc(IM.note)}</p>` : ""}<p><b>${esc(IM.name)}</b>: ${plural(r.ready.length, "item", "items")} ready to import.</p>${r.ask.map(askCard).join("")}${
      counted.length
        ? `<div class="warnbox">${plural(counted.length, "row has", "rows have")} a quantity, but each row adds only 1 item. If the quantity means separate items, give each one its own row in the file and import it again. If it means pieces in one load, import it as it is.</div>${rowList(counted, x => `${x.qty.head} says ${x.qty.says}, but it adds 1 item.`)}`
        : ""
    }${whereHtml}${
      r.refused.length
        ? `<div class="warnbox">${plural(r.refused.length, "row can't", "rows can't")} be imported. Fix ${r.refused.length === 1 ? "it" : "them"} in the file and import it again${r.ready.length ? ", or import the rest now" : ""}.</div>${rowList(r.refused, x => x.why)}`
        : ""
    }${
      eased.length
        ? `<p>${plural(eased.length, "row is", "rows are")} imported with a change. Check ${eased.length === 1 ? "it" : "them"}, or fix the file and import it again:</p>${rowList(
            eased,
            x => x.warn.join("; ").replace(/^./, c => c.toUpperCase()) + ".",
            // A changed customer is listed on every one of its rows (standard 34): the list scrolls.
            eased.some(x => x.warn.some(w => w.startsWith("customer "))) ? eased.length : 50,
          )}`
        : ""
    }${
      r.skipped.length
        ? `<p>${plural(r.skipped.length, "row has", "rows have")} the same customer, job, PO and item # as an item already on the map, so ${r.skipped.length === 1 ? "it is" : "they are"} skipped.</p>${rowList(r.skipped, x => `${x.item.customer} · ${x.item.job}${x.item.po ? ` · PO ${x.item.po}` : ""}${x.warn.filter(w => w.startsWith("customer ")).map(w => ` (${w})`)}`)}<label class="chk"><input type="checkbox" id="impAnyway"${anyway ? " checked" : ""}> Import ${r.skipped.length === 1 ? "it" : "them"} anyway</label>`
        : ""
    }${r.ignored.length ? `<p class="legend">Columns not read: ${esc(r.ignored.join(", "))}.</p>` : ""}<div class="btns">${
      n ? `<button class="btn go" type="button" data-imp="go">Import ${plural(n, "item", "items")}</button>` : ""
    }<button class="btn" type="button" data-imp="cancel">${n ? "Cancel" : "Close"}</button></div>`;
  } else box.innerHTML = "";
}

// Taps, typing and what is drawn once at the start. Called by src/app.js.
export function wireImportItems() {
  $("#importChoose").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = ""; // the same file can be chosen again
    if (!f) return;
    Object.assign(IM, { name: f.name, text: "", res: null, err: "", done: 0, note: "", answers: new Map() });
    try {
      const { readItems, decodeCsv, readWhere, MAX_BYTES } = await import("../../importcsv.js");
      Object.assign(IM, { readItems, readWhere });
      // An Excel file (II) is read as it is, its first sheet turned into CSV (src/xlsxread.js) and then checked the
      // same way. The old .xls isn't a zip of XML: it has to be saved again.
      const xlsx = /\.xlsx$/i.test(f.name) || /spreadsheetml/.test(f.type);
      if (f.size > MAX_BYTES) IM.err = "This file is over 2 MB. Split it into smaller files.";
      else if (/\.xls$/i.test(f.name))
        IM.err =
          "This is an older Excel file (.xls). In Excel: File › Save As, then choose Excel Workbook (.xlsx) or CSV.";
      else if (!xlsx && !/\.(csv|txt)$/i.test(f.name) && !/csv|text/.test(f.type))
        IM.err = "Choose an Excel (.xlsx) or CSV file.";
      else if (xlsx) {
        const { xlsxToCsv } = await import("../../xlsxread.js");
        IM.text = await xlsxToCsv(new Uint8Array(await f.arrayBuffer())).catch(err => {
          IM.err = err.message;
          return "";
        });
      } else IM.text = decodeCsv(new Uint8Array(await f.arrayBuffer()));
      // An empty file has no text, and says so too.
      if (!IM.err) {
        const r = checkFile();
        if (r.err) IM.err = r.err;
        else IM.res = r;
      }
    } catch (err) {
      console.error(err);
      IM.err = "The file couldn't be read. Try again.";
    }
    renderImport();
  });
  // The demo only (ADR 0026): Use a sample file, a few made-up items (src/demofile.js) checked and imported as a chosen
  // file is. The tour ends on it (DEMO_STOPS in src/tour.js). Not in index.html, so no other copy has the button.
  if (COPY.demo) {
    const b = Object.assign(document.createElement("button"), {
      className: "btn",
      id: "importSample",
      type: "button",
      textContent: "Use a sample file",
    });
    $("#importChoose").after(b);
    b.addEventListener("click", async () => {
      if (IM.busy) return;
      Object.assign(IM, { name: "", text: "", res: null, err: "", done: 0, note: "", answers: new Map() });
      try {
        const [{ readItems, readWhere }, { sampleCsv, SAMPLE_FILE }] = await Promise.all([
          import("../../importcsv.js"),
          import("../../demofile.js"),
        ]);
        Object.assign(IM, { readItems, readWhere, name: SAMPLE_FILE });
        // Other visitors' items may fill the bays it names: a few tries find free ones. When none do, the check says
        // what goes to Needs a spot, as for any file.
        for (let k = 0; k < 20; k++) {
          IM.text = sampleCsv();
          IM.res = checkFile();
          if (planWhere(IM.res.ready, readWhere).every((x, i) => x.put || !IM.res.ready[i].where)) break;
        }
      } catch (err) {
        console.error(err);
        IM.res = null;
        IM.err = "The sample file couldn't be opened. Try again.";
      }
      renderImport();
    });
  }
  $("#importTpl").addEventListener("click", async () => {
    const { templateCsv } = await import("../../importcsv.js"),
      a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv" }));
    a.download = "items-template.csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  });
  $("#importBox").addEventListener("change", e => {
    if (e.target.id === "impAnyway") {
      renderImport();
      $("#impAnyway").focus();
    }
  });
  $("#importBox").addEventListener("click", async e => {
    const b = e.target.closest("[data-imp]");
    if (!b) return;
    const act = b.dataset.imp;
    if (act === "cancel") {
      Object.assign(IM, { res: null, text: "", note: "" });
      renderImport();
      return;
    }
    if (act === "print") {
      setLabSeen(true);
      LB.one = null;
      LB.what = "import";
      LB.page = 0;
      $("#labWhat").value = "import";
      renderLabels();
      showLabels();
      return;
    }
    if ((act === "use" || act === "keep") && IM.res) {
      const a = IM.res.ask[+b.dataset.ask];
      IM.answers.set(a.typed.toLowerCase(), act === "use" ? a.name : "");
      IM.res = checkFile();
      IM.note = "";
      renderImport();
      ($("#importBox .didyou button") || $("#importBox [data-imp=go]") || $("#importBox [data-imp=cancel]")).focus();
      return;
    }
    if (act !== "go" || !IM.res || IM.busy) return;
    if (!ADMIN) {
      IM.note = "Only admins can import items.";
      renderImport();
      return;
    }
    // Checked again against the map as it is now (standard 24): items added on another phone since the check may change
    // what is skipped, and Import goes ahead only with what it said.
    const { readWhere } = IM,
      anyway = !!$("#impAnyway")?.checked,
      shown = IM.res,
      now = checkFile(),
      rows = now.err ? [] : importRows(now, anyway),
      // Where each goes, worked out again on the map as it is now (another phone may have filled a section).
      plan = !now.err && now.hasWhere ? planWhere(rows, readWhere) : [];
    if (
      now.err ||
      now.ready.length !== shown.ready.length ||
      now.skipped.length !== shown.skipped.length ||
      JSON.stringify(now.ask) !== JSON.stringify(shown.ask) ||
      (now.hasWhere ? planKey(plan) : "") !== IM.shown
    ) {
      IM.res = now.err ? null : now;
      IM.err = now.err || "";
      IM.note = "The map changed since the file was checked. Here is the new check.";
      renderImport();
      return;
    }
    IM.busy = true;
    renderImport();
    let codes;
    try {
      const used = new Set([...onMapNow(), ...SHIPPED].map(i => i.code));
      codes = await Sync.reserveItems(rows.length, c => used.has(c));
    } catch (err) {
      IM.busy = false;
      IM.note = err.message;
      renderImport();
      return;
    }
    const t = Date.now(),
      from = IM.name.slice(0, 60),
      made = rows.map(({ item }, k) => {
        const it = {
            id: Sync.newId(),
            addedAt: t,
            addedBy: Sync.email(),
            code: codes[k],
            ...item,
            rack: null,
            flag: false,
            by: ME(),
            t,
          },
          p = plan[k]?.put;
        // Where the file says (IW), or Needs a spot.
        if (p && p.F) Object.assign(it, { rack: p.F.rack, side: p.F.side, level: p.lv.id, at: p.at });
        else if (p) Object.assign(it, { floor: p.floor }, p.floor === OTHER ? { floorNote: p.note, seenAt: t } : {});
        (p ? (p.F ? ITEMS : FLOOR_LOADS) : needsSpot).push(it);
        it.hist = [{ how: "import", from, to: whereText(it), by: ME(), t }];
        return it;
      });
    try {
      localStorage.setItem(importKey(), JSON.stringify(made.map(i => i.id)));
    } catch (e) {}
    Object.assign(IM, {
      busy: false,
      res: null,
      text: "",
      note: "",
      done: made.length,
      placed: plan.filter(x => x.put).length,
    });
    changed();
    renderImport();
    $("#importBox [data-imp=print]").focus();
  });
}
