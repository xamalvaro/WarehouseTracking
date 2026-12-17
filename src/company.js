// The company's name, logo and theme (SU:2b, SU:2c, ADR 0015): one database document, meta/company { name, logo, theme, tooLongDays, contact }, read
// by anyone signed in and changed by admins (firestore.rules). Until an admin saves a name, the copy's starting name from copies.json (COPY.name) is shown. No Firebase and no page here: src/logo.js shrinks the
// picture on the phone, src/sync.js saves it, src/app.js shows it.

import { goodTooLong, TOO_LONG_DAYS } from "./model.js";
import { fieldsOf } from "./fields.js";

// The company's name: 1 to 60 characters, not only spaces.
export const NAME_MAX = 60;
// Who to contact on the "not authorized" page: a name, and a phone or email if the admin likes, as one line of up to
// 100 characters, not only spaces (firestore.rules checks the same). Empty means none: that page then says to ask
// whoever runs the map. Strangers read it, so it is only what the admin chose to show them.
export const CONTACT_MAX = 100;
export const contactProblem = s =>
  [...cleanName(s)].length > CONTACT_MAX ? `The contact can be at most ${CONTACT_MAX} characters.` : "";
const goodContact = v => typeof v === "string" && !!cleanName(v) && !contactProblem(v);
// The logo is saved in the database as a picture written out as text (a data URL), shrunk on the phone to at most
// 100 KB (Alvaro, 2026-12-11). 100 KB written out as text is 136,560 characters with its "data:image/…" start;
// firestore.rules refuses a logo over LOGO_MAX_CHARS (the unit test checks the two numbers agree).
export const LOGO_MAX_BYTES = 100 * 1024;
export const LOGO_MAX_CHARS = 137000;
// The picture an admin may choose, before it is shrunk.
export const PICK_MAX_BYTES = 10 * 1024 * 1024;
// The logo is shown at most 40 px tall at the top of the map; it is kept 3 times as big (120 px) so it stays sharp on
// phones' fine screens, and at most 480 px wide (a wide logo is shown 160 px wide, 40 px tall).
export const LOGO_H = 120, LOGO_W = 480, LOGO_SHOWN_H = 40;
// Only these kinds of picture are saved (the phone writes every logo as one of them; never an SVG, which can hold code).
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

// A name as typed: spaces at the ends dropped, runs of spaces made one.
export const cleanName = s => String(s ?? "").replace(/\s+/g, " ").trim();
// Why a typed name can't be saved, or "" when it can.
export function nameProblem(s) {
  const n = cleanName(s);
  if (!n) return "Type the company's name.";
  if ([...n].length > NAME_MAX) return `The name can be at most ${NAME_MAX} characters.`;
  return "";
}
export const goodLogo = v => typeof v === "string" && v.length <= LOGO_MAX_CHARS && LOGO_RE.test(v);
// How many bytes the picture in a data URL holds.
export const logoBytes = url => {
  const b = String(url).split(",")[1] || "";
  return Math.floor((b.length * 3) / 4) - (b.endsWith("==") ? 2 : b.endsWith("=") ? 1 : 0);
};

// Themes (SU:2c): the accent colour, made for both Lights (night and day stay each phone's own switch). The colours
// are in src/style.css ([data-theme=…]); firestore.rules lists the same ids (the unit test checks all three agree).
// Amber, today's look, is the starting theme. No red or green: in the app red means a problem and green means OK.
export const THEMES = [
  { id: "amber", name: "Amber" },
  { id: "blue", name: "Blue" },
  { id: "teal", name: "Teal" },
  { id: "purple", name: "Purple" },
  { id: "indigo", name: "Indigo" },
  { id: "pink", name: "Pink" },
  { id: "yellow", name: "Yellow" },
];
export const START_THEME = "amber";
export const goodTheme = v => THEMES.some(t => t.id === v);
export const themeName = id => (THEMES.find(t => t.id === id) || THEMES[0]).name;
// The theme a phone shows: its own choice (Settings › Theme on this phone), or else the company's.
export const shownTheme = (mine, company) => (goodTheme(mine) ? mine : goodTheme(company) ? company : START_THEME);

// The company as the app uses it, from meta/company as read (or nothing saved yet): { name, logo, theme, contact, tooLongDays, fields }. A name,
// logo or theme that isn't right is left out (the starting name, no logo, Amber), never shown.
export function companyOf(d, startName) {
  const name = d && typeof d.name === "string" && !nameProblem(d.name) ? cleanName(d.name) : startName;
  return {
    name,
    logo: d && goodLogo(d.logo) ? d.logo : null,
    theme: d && goodTheme(d.theme) ? d.theme : START_THEME,
    contact: d && goodContact(d.contact) ? cleanName(d.contact) : "",
    // Stored too long's limit in days (src/model.js): 0 is off; none saved, or one that isn't right, is the 90 days.
    tooLongDays: d && goodTooLong(d.tooLongDays) ? d.tooLongDays : TOO_LONG_DAYS,
    // What you track (src/fields.js): PO and Item # on, no own fields until an admin saves a choice.
    fields: fieldsOf(d && d.fields),
  };
}
// The browser tab: "Warehouse map · Acme Storage".
export const tabTitle = name => `Warehouse map · ${name}`;

// The sizes to try when shrinking a picture w × h: first as big as is kept (at most LOGO_W × LOGO_H, never bigger than
// the picture), then smaller each time, down to LOGO_SHOWN_H tall, which always fits in 100 KB
// (40 × 160 px is at most 25 KB even unpacked). Whole pixels, at least 1.
export function logoSizes(w, h) {
  if (!(w > 0 && h > 0)) return [];
  const fit = (maxH, maxW) => {
    const k = Math.min(1, maxH / h, maxW / w);
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  };
  const out = [];
  for (const f of [1, 0.75, 0.55, 0.4, LOGO_SHOWN_H / LOGO_H]) {
    const s = fit(LOGO_H * f, LOGO_W * f);
    if (!out.some(o => o[0] === s[0] && o[1] === s[1])) out.push(s);
  }
  return out;
}
