// The setup checklist (SU:4): the steps a new copy's admin works through after Set up your warehouse, each ticked
// from the data, never by a click. Pure (no Firebase, no page), so it is unit-tested; src/app.js gathers the facts,
// draws the card and does Show me.
//
// Facts (all from what the phone already has):
//   racks:    [{ id, name, depth, levelsGuess, printed }]  racks on the floor plan
//   shelves:  [{ id, name, levelsGuess, printed }]         shelves on the floor plan
//   measured: the floor plan is measured; unmeasured: names of shapes with no size or a size to check
//   floors:   [{ code, printed }]                           floor storage on the floor plan
//   docks:    how many docks are on the floor plan; docksPrinted: how many had their labels printed
//   others:   how many people are on the list besides this admin (null: the list hasn't shown yet)
//   items:    { count, stored, needsSpot, scanned, importAt, importPrintedAt }
//             count: items not shipped; stored: on a rack, shelf or the floor; scanned: an item was ever moved by a
//             scan; importAt: when the newest import (still on the map) was made, 0 for none; importPrintedAt: the
//             newest import whose labels were printed (meta/printed).

export const STEPS = [
  { id: "draw", title: "Draw your racks and shelves" },
  { id: "depth", title: "Type each rack's depth" },
  { id: "measure", title: "Measure every shape" },
  { id: "levels", title: "Check each rack's and shelf's levels" },
  { id: "people", title: "Add people" },
  { id: "items", title: "Add or import items" },
  { id: "places", title: "Print labels for racks, shelves, floor storage and docks" },
  { id: "itemlabels", title: "Print the items' labels" },
  { id: "away", title: "Put the items away" },
  { id: "scan", title: "Scan a first item" },
];

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "Rack 2, Rack 3 and 2 more": at most three names.
export function someNames(names) {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

// The steps for these facts: [{ id, title, done, words }], the measure step only on a measured floor plan. words: what's
// left to do (or what was done), in a short line.
export function checklist(f) {
  const racks = f.racks || [],
    shelves = f.shelves || [],
    floors = f.floors || [],
    docks = f.docks || 0,
    it = f.items || {},
    both = [...racks, ...shelves],
    steps = [];
  const step = (id, done, words) => steps.push({ ...STEPS.find(s => s.id === id), done, words });

  const drawn = [racks.length ? plural(racks.length, "rack", "racks") : "", shelves.length ? plural(shelves.length, "shelf", "shelves") : ""];
  step("draw", both.length > 0, both.length ? drawn.filter(Boolean).join(", ") : "Edit floor plan › Add › Rack or Shelf");

  const noDepth = racks.filter(r => !(r.depth > 0));
  step("depth", racks.length > 0 && !noDepth.length, !racks.length ? "Once a rack is drawn" : noDepth.length ? `Not entered yet: ${someNames(noDepth.map(r => r.name))}` : "Every rack has its depth");

  if (f.measured) {
    const left = f.unmeasured || [];
    step("measure", !left.length, left.length ? `Check this: ${someNames(left)}` : "Every shape has its real size");
  }

  const guess = both.filter(r => r.levelsGuess);
  step("levels", both.length > 0 && !guess.length, !both.length ? "Once a rack or shelf is drawn" : guess.length ? `Check this: ${someNames(guess.map(r => r.name))}` : "Every level is checked");

  const others = f.others;
  step("people", others > 0, others == null ? "Settings › People (the list shows once this phone is online)" : others ? `${plural(others, "person", "people")} added` : "Settings › People");

  step("items", it.count > 0, it.count ? `${plural(it.count, "item", "items")} on the map` : "Settings › Import items, or Add item in an aisle");

  const unprinted = [
    ...racks.filter(r => !r.printed).map(r => r.name),
    ...shelves.filter(s => !s.printed).map(s => s.name),
    ...floors.filter(x => !x.printed).map(x => `Floor ${x.code}`),
    ...Array.from({ length: Math.max(0, docks - (f.docksPrinted || 0)) }, (_, k) => `Dock ${(f.docksPrinted || 0) + k + 1}`),
  ];
  const places = both.length + floors.length + docks;
  step("places", places > 0 && !unprinted.length, !places ? "Once racks, shelves, floor storage or docks are drawn" : unprinted.length ? `Not printed yet: ${someNames(unprinted)}` : "Every label is printed");

  const importDue = it.importAt > 0 && !(it.importPrintedAt >= it.importAt);
  step("itemlabels", it.count > 0 && !importDue, importDue ? "Print labels › Labels for the last import" : it.count ? "Every imported item's label is printed" : "Once items are imported");

  step("away", it.stored > 0 && !it.needsSpot, it.needsSpot ? `${plural(it.needsSpot, "item needs", "items need")} a spot` : it.stored ? "Nothing in Needs a spot" : "Once items are added: Find a spot, or scan");

  step("scan", !!it.scanned, it.scanned ? "An item was moved by scanning" : "Scan an item's label, then a rack label");

  const done = steps.filter(s => s.done).length;
  return { steps, done, total: steps.length, next: steps.find(s => !s.done) || null, finished: done === steps.length };
}
