// The company as last heard (name, logo, theme, what it tracks) and what this phone keeps of it.
import { COPY } from "../../copy.js";
import { fieldsOf } from "../../fields.js";
import { START_THEME, goodTheme } from "../../company.js";
import { TOO_LONG_DAYS } from "../../model.js";

// Stored too long's limit in days (0: off), from meta/company (showCompany); kept here so problems() can run before
// the company is read.
export let TOO_LONG = TOO_LONG_DAYS;
export const setTooLong = v => (TOO_LONG = v);
// The company's name, logo and theme (SU:2b, SU:2c, src/company.js): at the top of the map, in the browser tab, in the
// colours, and in Settings › Company, where admins change them. Until an admin saves a name, the copy's
// starting name (copies.json). The last company theme heard is kept on the phone ("ns-cotheme") so the page opens in
// it (index.html); a theme picked in Theme on this phone ("ns-mytheme") goes before it.
export const store = {
  get: k => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null; // private mode
    }
  },
  set: (k, v) => {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {
      /* private mode: kept until the page closes */
    }
  },
};
export let COMPANY = {
    name: COPY.name,
    logo: null,
    theme: goodTheme(store.get("ns-cotheme")) ? store.get("ns-cotheme") : START_THEME,
    tooLongDays: TOO_LONG_DAYS,
    contact: "",
    fields: fieldsOf(null),
  },
  MY_THEME = goodTheme(store.get("ns-mytheme")) ? store.get("ns-mytheme") : null;
export const setCompany = v => (COMPANY = v);
export const setMyTheme = v => (MY_THEME = v);
