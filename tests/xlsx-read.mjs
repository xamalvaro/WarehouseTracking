// Reads an .xlsx file back for the tests (unit and browser), written apart from src/xlsx.js so a mistake there isn't
// repeated here. Checks the zip on the way (every file's checksum and size), and refuses anything it doesn't expect.
// Returns { sheets: [{ name, rows: [[{ v, t, bold, fmt }]], frozen, widths }], files: { name: text } }.
//   v: the number, or the text; t: "n" (number) or "s" (text); fmt: Excel's number format id (3 1,234 · 9 60% ·
//   14 date · 22 date and time); bold: the cell's font is bold.
import { crc32, inflateRawSync } from "node:zlib";
import assert from "node:assert/strict";

// bytes: each file as a Buffer (a file inside a zip, like Download everything's .xlsx), not as text.
export function unzip(buf, bytes = false) {
  const b = Buffer.from(buf),
    end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "no end of zip");
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(b.readUInt32LE(at), 0x02014b50, "central directory entry");
    const method = b.readUInt16LE(at + 10),
      crc = b.readUInt32LE(at + 16),
      csize = b.readUInt32LE(at + 20),
      size = b.readUInt32LE(at + 24),
      nlen = b.readUInt16LE(at + 28),
      elen = b.readUInt16LE(at + 30),
      clen = b.readUInt16LE(at + 32),
      off = b.readUInt32LE(at + 42),
      name = b.toString("utf8", at + 46, at + 46 + nlen);
    assert.equal(b.readUInt32LE(off), 0x04034b50, `local header of ${name}`);
    assert.equal(b.toString("utf8", off + 30, off + 30 + b.readUInt16LE(off + 26)), name, `local name of ${name}`);
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28),
      raw = b.subarray(start, start + csize),
      data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : assert.fail(`method ${method}`);
    assert.equal(data.length, size, `size of ${name}`);
    assert.equal(crc32(data), crc, `checksum of ${name}`);
    files[name] = bytes ? data : data.toString("utf8");
    at += 46 + nlen + elen + clen;
  }
  return files;
}

const attr = (tag, n) => (tag.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1];
const unxml = s =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))); // as Excel reads cell text
const colIndex = ref => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function readXlsx(buf) {
  const files = unzip(buf);
  for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml"])
    assert.ok(files[f], `missing ${f}`);
  const fonts = [...files["xl/styles.xml"].match(/<fonts[^>]*>([\s\S]*?)<\/fonts>/)[1].matchAll(/<font>([\s\S]*?)<\/font>/g)].map(m => /<b\/>/.test(m[1])),
    xfs = [...files["xl/styles.xml"].match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*>/g)].map(m => ({
      fmt: +attr(m[0], "numFmtId"),
      bold: fonts[+attr(m[0], "fontId")],
    }));
  const rels = Object.fromEntries([...files["xl/_rels/workbook.xml.rels"].matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], "Id"), attr(m[0], "Target")]));
  const sheets = [...files["xl/workbook.xml"].matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const path = "xl/" + rels[attr(m[0], "r:id")],
      xml = files[path];
    assert.ok(xml, `missing ${path}`);
    assert.ok(files["[Content_Types].xml"].includes(`PartName="/${path}"`), `content type for ${path}`);
    const rows = [];
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const y = +attr(r[0], "r") - 1,
        row = (rows[y] = []);
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = "<c" + c[1] + ">",
          ref = attr(tag, "r"),
          st = xfs[+(attr(tag, "s") || 0)],
          t = attr(tag, "t");
        assert.equal(+ref.match(/\d+$/)[0], y + 1, `cell ${ref} in row ${y + 1}`);
        let v;
        if (t === "inlineStr") v = unxml(c[2].match(/<t\b[^>]*>([\s\S]*?)<\/t>/)[1]);
        else if (!t || t === "n") v = Number(c[2].match(/<v>([^<]*)<\/v>/)[1]);
        else assert.fail(`cell type ${t}`);
        row[colIndex(ref)] = { v, t: typeof v === "number" ? "n" : "s", bold: st.bold, fmt: st.fmt };
      }
    }
    for (let y = 0; y < rows.length; y++) rows[y] = rows[y] || [];
    return {
      name: unxml(attr(m[0], "name")),
      rows,
      frozen: /<pane\b[^>]*ySplit="1"[^>]*state="frozen"/.test(xml),
      widths: [...xml.matchAll(/<col\b[^>]*>/g)].map(m => +attr(m[0], "width")),
    };
  });
  return { sheets, files };
}

// A sheet's rows as plain values ("" for an empty cell), for comparing whole tables.
export const values = sheet => sheet.rows.map(r => Array.from(r, c => (c ? c.v : "")));
