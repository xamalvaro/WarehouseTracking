// What this phone is doing now: the open view, what is chosen, what is in hand (SC) and the Undo list (LOG).

export const st = {
  filters: new Set(),
  dirty: true,
  view: "ov",
  face: null,
  sel: null,
  more: null, // the item whose More list is open in its details (UX 8)
  found: null,
  mode: "info",
  place: null,
  busy: false,
  draft: null,
  spaceOpen: new Set(), // racks opened on the Space card to show their levels
  spaceHow: new Set(), // the Space card's "How is this worked out?" opened, by table
  floor: null, // the floor storage open in the floor view (BA:5): its letter
  attnAll: false, // the Needs attention card lists every item, not the first ATTN_FIRST (QA 2)
};
export let LOG = []; // this phone's Undo list
export const setLog = v => (LOG = v);
export const SC = { carry: [], multi: false, view: null, camOn: false };
