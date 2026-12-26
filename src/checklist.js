// The setup checklist (SU:4): the steps a new copy's admin works through after Set up your warehouse, each ticked
// from the data, never by a click. Pure (no Firebase, no page), so it is unit-tested; src/app/setup/checklist-card.js gathers the facts,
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

// Each step: its stage (1 Build your map, 2 Invite your team, 3 Bring items in) and where it's easiest done: Computer,
// Printer or Any (a phone works). note: a line shown with the step whether it is ticked or not.
export const STEPS = [
  { id: "draw", title: "Draw your racks and shelves", stage: 1, where: "Computer" },
  { id: "depth", title: "Type each rack's depth", stage: 1, where: "Computer" },
  { id: "measure", title: "Measure every shape", stage: 1, where: "Computer" },
  { id: "levels", title: "Check each rack's and shelf's levels", stage: 1, where: "Computer" },
  { id: "people", title: "Add people", stage: 2, where: "Any" },
  { id: "items", title: "Add or import items", stage: 3, where: "Computer" },
  { id: "places", title: "Print labels for racks, shelves, floor storage and docks", stage: 3, where: "Printer" },
  {
    id: "itemlabels",
    title: "Print the items' labels",
    stage: 3,
    where: "Printer",
    note: "Also print a sheet of blank item labels: workers stick one on each new arrival.",
  },
  { id: "away", title: "Put the items away", stage: 3, where: "Any" },
  { id: "scan", title: "Scan a first item", stage: 3, where: "Any" },
];
export const STAGES = ["Build your map", "Invite your team", "Bring items in"];

// Watch links (setup tutorial, change 8): a step's how-to clip on Help, by the clip's id in src/clips.js. Only clips
// that exist; add a step here as its clip lands. src/app.js links only ids it finds among the clips.
export const WATCH = { places: "labels", away: "new", scan: "move" };

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "Rack 2, Rack 3 and 2 more": at most three names.
export function someNames(names) {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

// The steps for these facts: [{ id, title, stage, where, done, words }], the measure step only on a measured floor plan. words: what's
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
  step("draw", both.length > 0, both.length ? drawn.filter(Boolean).join(", ") : "Add each rack and shelf on the floor plan");

  const noDepth = racks.filter(r => !(r.depth > 0));
  step("depth", racks.length > 0 && !noDepth.length, !racks.length ? "Once a rack is drawn" : noDepth.length ? `Not entered yet: ${someNames(noDepth.map(r => r.name))}` : "Every rack has its depth");

  if (f.measured) {
    const left = f.unmeasured || [];
    step("measure", !left.length, left.length ? `Check this: ${someNames(left)}` : "Every shape has its real size");
  }

  const guess = both.filter(r => r.levelsGuess);
  step("levels", both.length > 0 && !guess.length, !both.length ? "Once a rack or shelf is drawn" : guess.length ? `Check this: ${someNames(guess.map(r => r.name))}` : "Every level is checked");

  const others = f.others;
  step("people", others > 0, others ? `${plural(others, "person", "people")} added` : "Who may use the map, and who's an admin");

  step("items", it.count > 0, it.count ? `${plural(it.count, "item", "items")} on the map` : "From Excel, or one at a time");

  const unprinted = [
    ...racks.filter(r => !r.printed).map(r => r.name),
    ...shelves.filter(s => !s.printed).map(s => s.name),
    ...floors.filter(x => !x.printed).map(x => `Floor ${x.code}`),
    ...Array.from({ length: Math.max(0, docks - (f.docksPrinted || 0)) }, (_, k) => `Dock ${(f.docksPrinted || 0) + k + 1}`),
  ];
  const places = both.length + floors.length + docks;
  step("places", places > 0 && !unprinted.length, !places ? "Once racks, shelves, floor storage or docks are drawn" : unprinted.length ? `Not printed yet: ${someNames(unprinted)}` : "Every label is printed");

  const importDue = it.importAt > 0 && !(it.importPrintedAt >= it.importAt);
  step("itemlabels", it.count > 0 && !importDue, importDue ? "The last import's labels aren't printed yet" : it.count ? "Every imported item's label is printed" : "Once items are imported");

  step("away", it.stored > 0 && !it.needsSpot, it.needsSpot ? `${plural(it.needsSpot, "item needs", "items need")} a spot` : it.stored ? "Nothing in Needs a spot" : "Once items are added: Find a spot, or scan");

  step("scan", !!it.scanned, it.scanned ? "An item was moved by scanning" : "Scan an item's label, then a rack label");

  const done = steps.filter(s => s.done).length,
    // The stages with their steps and "n of m"; a stage with no steps (none today) is left out.
    stages = STAGES.map((title, i) => {
      const own = steps.filter(s => s.stage === i + 1);
      return { n: i + 1, title, steps: own, done: own.filter(s => s.done).length, total: own.length };
    }).filter(g => g.total);
  return { steps, stages, done, total: steps.length, next: steps.find(s => !s.done) || null, finished: done === steps.length };
}
