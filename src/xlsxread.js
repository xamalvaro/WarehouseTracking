// Reads the first sheet of an Excel file (.xlsx) as CSV text, for Import items (II, Alvaro 2026-12-16: import a
// stock sheet without saving it as CSV first). No outside library: an .xlsx is a zip of XML files, unzipped with the
// browser's own DecompressionStream. Loaded only when an admin chooses an .xlsx (src/app.js). No page and no Firebase
// here, so it is unit-tested (tests/unit.test.js, with files made by src/xlsx.js and by hand, compressed as Excel does).
//
// The CSV it gives is then read by readItems (src/importcsv.js) exactly like a CSV file, so the two can't disagree.
// Text cells stay as typed ("00123" keeps its zeros), numbers as Excel shows them unformatted (48.5, 1200), dates
// as 2026-12-16, TRUE/FALSE as words, errors (#N/A) as empty. Throws an Error with words for the screen when the
// file isn't one it can read.

const MAX_UNZIPPED = 40 * 1024 * 1024; // a few MB of cells at most: more means it isn't an item list (or a zip bomb)
const bad = () => new Error("This Excel file couldn't be read. Save it again in Excel as .xlsx, or as CSV.");

// The zip's files by name, as bytes, read from its central directory (sizes there are right even when the local
// headers leave them out). `want`: the names to unzip; the rest are skipped.
async function unzip(bytes, want) {
  const b = bytes,
    dv = new DataView(b.buffer, b.byteOffset, b.byteLength),
    u16 = i => dv.getUint16(i, true),
    u32 = i => dv.getUint32(i, true);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--)
    if (u32(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw bad();
  const files = {};
  let at = u32(end + 16),
    total = 0;
  for (let n = u16(end + 10); n > 0; n--) {
    if (at + 46 > b.length || u32(at) !== 0x02014b50) throw bad();
    const method = u16(at + 10),
      csize = u32(at + 20),
      size = u32(at + 24),
      nlen = u16(at + 28),
      off = u32(at + 42),
      name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nlen)).replace(/^\//, "");
    at += 46 + nlen + u16(at + 30) + u16(at + 32);
    if (!want(name)) continue;
    if ((total += size) > MAX_UNZIPPED || off + 30 > b.length || u32(off) !== 0x04034b50) throw bad();
    const start = off + 30 + u16(off + 26) + u16(off + 28),
      raw = b.subarray(start, start + csize);
    if (method === 0) files[name] = raw;
    else if (method === 8) files[name] = await inflate(raw, size);
    else throw bad();
  }
  return files;
}
// Deflate, stopped as soon as it gives more than the zip said (a file that lies about its size isn't read).
async function inflate(raw, size) {
  const out = new Uint8Array(size),
    rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    if (n + value.length > size) {
      rd.cancel();
      throw bad();
    }
    out.set(value, n);
    n += value.length;
  }
  return out;
}

const text = u8 => new TextDecoder().decode(u8);
// Tag names without a namespace prefix (<x:c> → <c>): some programs write them that way.
const plain = xml => xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, "<$1");
const attr = (tag, n) => (tag.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1];
const unxml = s =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
// The words of a shared string or an inline string: every <t>, not the pronunciation guides (<rPh>).
const words = xml => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join("");
const colIndex = ref => [...ref.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

// Which number formats are dates: Excel's built-in ones, and any custom one with a day, month or year in it.
function dateStyles(xml) {
  if (!xml) return [];
  xml = plain(xml);
  const custom = {};
  for (const m of xml.matchAll(/<numFmt\b[^>]*>/g)) custom[attr(m[0], "numFmtId")] = unxml(attr(m[0], "formatCode") || "");
  const xfs = (xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || "";
  return [...xfs.matchAll(/<xf\b[^>]*>/g)].map(m => {
    const id = +attr(m[0], "numFmtId") || 0;
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = (custom[id] || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return /[dy]/i.test(code) || /m/i.test(code.replace(/[hs]+:?m+|m+:?s+/gi, ""));
  });
}
// An Excel day number as 2026-12-16 (with the time when it has one).
function dayText(n) {
  const d = new Date(Math.round((n - 25569) * 86400000)),
    iso = d.toISOString();
  return n % 1 ? iso.slice(0, 16).replace("T", " ") : iso.slice(0, 10);
}
// A number as Excel shows it unformatted: 0.1 + 0.2 stored as 0.30000000000000004 reads 0.3.
const numText = v => String(+(+v).toPrecision(15));

// The first sheet's cells as rows of text: [["Customer", "Job", ...], ...]; blank rows kept, so a CSV's line numbers
// match Excel's row numbers.
export async function readXlsxRows(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const files = await unzip(u8, n => /^(xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml))$/i.test(n));
  const wb = files["xl/workbook.xml"] && plain(text(files["xl/workbook.xml"]));
  const first = wb && (wb.match(/<sheet\b[^>]*>/) || [])[0];
  if (!first) throw bad();
  const rels = plain(text(files["xl/_rels/workbook.xml.rels"] || new Uint8Array())),
    rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find(m => attr(m[0], "Id") === (attr(first, "r:id") || attr(first, "id"))),
    target = rel && attr(rel[0], "Target"),
    path = target && (target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "")),
    sheet = path && files[path];
  if (!sheet) throw bad();
  const shared = files["xl/sharedStrings.xml"] ? [...plain(text(files["xl/sharedStrings.xml"])).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\/>/g)].map(m => words(m[1] || "")) : [],
    isDate = dateStyles(files["xl/styles.xml"] && text(files["xl/styles.xml"])),
    rows = [];
  let y = -1;
  for (const r of plain(text(sheet)).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    y = attr(r[0], "r") ? +attr(r[0], "r") - 1 : y + 1;
    const row = (rows[y] = []);
    let x = -1;
    for (const c of (r[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = "<c" + c[1] + ">",
        ref = attr(tag, "r"),
        t = attr(tag, "t") || "n",
        body = c[2] || "",
        v = (body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
      x = ref ? colIndex(ref.match(/^[A-Za-z]+/)[0]) : x + 1;
      let out = "";
      if (t === "s") out = shared[+v] ?? "";
      else if (t === "inlineStr") out = words(body);
      else if (t === "str") out = unxml(v || "");
      else if (t === "b") out = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (t === "e") out = "";
      else if (v != null && v !== "" && isFinite(+v)) out = isDate[+(attr(tag, "s") || 0)] ? dayText(+v) : numText(v);
      row[x] = out;
    }
  }
  return Array.from(rows, r => Array.from(r || [], v => v ?? ""));
}

// The first sheet as CSV text, for readItems.
export async function xlsxToCsv(bytes) {
  // A line break inside a cell becomes a space, so each CSV line is one Excel row and "Row 5" means the same in both.
  const q = v => ((v = v.replace(/\r\n|\r|\n/g, " ")), /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return (await readXlsxRows(bytes)).map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
}
