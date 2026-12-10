// Reading a label's code (BA:6b): scanned from its QR code, or typed by hand. No Firebase and no page here, so it is
// unit-tested (tests/unit.test.js). Which letters a rack or shelf label can start with comes from the rack setup and
// the shelves' setup (labelLetters in src/racks.js), so a shelf added in Edit floor plan is read at once.
//
// Codes: I-7KQ2 (an item label), L-B2-03 (aisle B or a shelf's letter, level 2, section 3), D-1 (Dock 1),
// F-A (Floor A), F-OTHER (on the floor – other).

const pattern = letters => `[${letters.filter(c => /^[A-Z]$/.test(c)).join("") || "-"}]`;

// A scanned code (or a link holding one: ...#s=L-J2-01): what it names, or null when it isn't a Warehouse map label.
// { kind: "item", code } | { kind: "loc", code, letter, lvl, sec } | { kind: "dock", code, n } | { kind: "floor", code, letter }
export function readCode(raw, letters) {
  let t = String(raw || "").trim();
  const m = t.match(/[#?&/]s[=/]([A-Za-z0-9-]+)/);
  if (m) t = m[1];
  t = t.toUpperCase();
  if (/^I-[0-9A-Z]{4}$/.test(t)) return { kind: "item", code: t };
  let k = t.match(new RegExp(`^L-(${pattern(letters)})(\\d)-(\\d{1,2})$`));
  if (k) return { kind: "loc", code: t, letter: k[1], lvl: +k[2], sec: +k[3] };
  k = t.match(/^D-(\d)$/);
  if (k) return { kind: "dock", code: t, n: +k[1] };
  k = t.match(/^F-([A-Z]|OTHER)$/); // a floor storage label (BA:4b): F-A is Floor A; F-OTHER, on the floor – other (BA:4c)
  if (k) return { kind: "floor", code: t, letter: k[1] };
  return null;
}

// A code typed by hand: 7KQ2 (an item), B2-3, b-2-03, J2-1 or B203 (a rack or shelf label), Dock 1, FA, Other.
// A letter and three digits (B203) is a rack or shelf label when the letter is one of theirs, not an item's code.
export function readTyped(raw, letters) {
  const L = pattern(letters);
  let t = String(raw)
    .trim()
    .toUpperCase()
    .replace(/[·\s_.]+/g, "-")
    .replace(/-+/g, "-");
  if (/^[0-9A-Z]{4}$/.test(t) && !new RegExp(`^${L}\\d{3}$`).test(t)) t = "I-" + t;
  let m = t.match(new RegExp(`^L?-?(${L})-?(\\d)-?(\\d{1,2})$`));
  if (m) t = `L-${m[1]}${m[2]}-${m[3].padStart(2, "0")}`;
  m = t.match(/^D(?:OCK)?-?(\d)$/);
  if (m) t = "D-" + m[1];
  m = t.match(/^F(?:LOOR)?-?([A-Z])$/); // FA, F-A, Floor A
  if (m) t = "F-" + m[1];
  if (/^(?:F(?:LOOR)?-?)?OTHER$/.test(t)) t = "F-OTHER"; // F-OTHER, FOTHER, Other, Floor other
  return readCode(t, letters);
}

// A rack or shelf label's code: L-J2-01 for letter J, level 2, section (or unit) 1.
export const locCode = (letter, level, section) => `L-${letter}${level}-${String(section).padStart(2, "0")}`;
