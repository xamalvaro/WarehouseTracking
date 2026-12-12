// Standard 14 as a command (retro 2026-12-10, BA:6b): ways to break the app on purpose, each with the browser checks
// that must fail when it is broken that way. `npm run test:prove` applies them all, runs the browser test once and
// says which were caught (tests/prove.mjs). Each `find` must be in its file exactly once: tests/unit.test.js checks
// that, so a reformatted line (Prettier) is caught at once instead of silently not breaking anything. Each name in
// `fails` is a browser check's name, exactly as tests/e2e.mjs prints it; the unit test checks they exist.
// A new check that guards a fix gets a line here when it is added. A line with suite "copy" names checks in
// tests/new-copy.mjs (a new customer's copy, npm run test:copy) instead; test:prove runs that suite too when one is listed.
export const SABOTAGE = [
  // SU:3a: racks are added and deleted on a new copy only, so these are checked by tests/new-copy.mjs (suite "copy").
  {
    name: "A deleted rack's printed letters are given again (SU:3a)",
    suite: "copy",
    file: "src/racks.js",
    find: ".filter(([id, r]) => !r.gone && (!onPlan || onPlan.has(id) || r.printed))",
    put: ".filter(([id, r]) => !r.gone && (!onPlan || onPlan.has(id)))",
    fails: ["SU:3a: a new rack gets D (given back) and E, never B or C (printed)"],
  },
  {
    name: "A rack with items on it can be deleted (SU:3a)",
    suite: "copy",
    file: "src/editor.js",
    find: "  if (r.items) {",
    put: "  if (false) {",
    fails: [
      "SU:3a: …a rack with an item on it can't be deleted",
      "SU:3a: …an item put on it after the question: Delete Rack 1 refuses, nothing deleted (standard 24)",
    ],
  },
  {
    name: "A rack whose labels were printed is deleted without asking (SU:3a)",
    suite: "copy",
    file: "src/editor.js",
    find: "  if (r.printed && !(sure && E.delAsk === it.id)) {",
    put: "  if (false) {",
    fails: ["SU:3a: a rack whose labels were printed asks before it's deleted, naming B and C"],
  },
  {
    name: "Printing rack labels doesn't mark the rack printed (SU:3a)",
    suite: "copy",
    file: "src/app.js",
    find: '  if (LB.what === "rack" && !LB.one) rackPrinted(FC(LB.face));',
    put: "",
    fails: ["SU:3a: …printing Rack 1's labels marks it printed"],
  },
  {
    name: "A deleted rack whose letters were given again isn't marked gone (SU:3a)",
    suite: "copy",
    file: "src/app.js",
    find: "      RACK_SET[id] = { ...r, gone: true };",
    put: "      void id;",
    fails: ["SU:3a: …saved: the new rack has D and E, the old Rack 2 is marked gone, Rack 1 keeps B and C"],
  },
  {
    name: "A new shelf takes a deleted rack's letter without marking the rack gone (SU:3a review)",
    suite: "copy",
    file: "src/app.js",
    find: "    retireFreed([letter], onPlan); // a deleted rack's letter given to a new shelf (SU:3a)",
    put: "",
    fails: ["SU:3a: …saved: that rack is marked gone, so an older plan can't bring it back with F"],
  },
  {
    name: "A deleted rack's printed label reads as no aisle (SU:3a)",
    suite: "copy",
    file: "src/app.js",
    find: "Object.values(RACK_SET).some(r => r.printed && Object.values(r.sides).includes(p.letter))",
    put: "false",
    fails: ["SU:3a: …scanning a deleted rack's printed label says to take its labels down"],
  },
  // ST:1, shown failing by hand instead (2026-12-12): Esc with the search list open closing Settings too can't be a
  // line here, because "Esc doesn't leave Settings" below breaks the same handler in the same run. Without the
  // header scrolled back sideways, Chromium still shows it (the line is kept for other browsers), so it isn't a line either.
  {
    name: "Settings stays over an aisle already open when a search result is in it (ST:1)",
    file: "src/app.js",
    find: '  rvAdd("i", id);\n  leaveSettings();',
    put: '  rvAdd("i", id);',
    fails: ["settings: a search result in the aisle already open underneath shows it too"],
  },
  {
    name: "Settings stays over the plan when a pinned load is shown (ST:1)",
    file: "src/app.js",
    find: "async function toOverview() {\n  leaveSettings();",
    put: "async function toOverview() {",
    fails: ["settings: a pinned load found by search while on Settings shows its pin on the plan"],
  },
  {
    name: "Settings stays over the floor view (ST:1)",
    file: "src/app.js",
    find: "  if (!floorOf(code)) return;\n  leaveSettings();",
    put: "  if (!floorOf(code)) return;",
    fails: ["settings: a floor storage opened while on Settings shows its floor view"],
  },
  {
    name: "Esc doesn't leave Settings (ST:1)",
    file: "src/app.js",
    find: '    leaveSettings("button");\n  },\n  true,',
    put: "  },\n  true,",
    fails: ["settings: Esc leaves it, the cursor on the account button"],
  },
  {
    name: "the map under Settings can still take the cursor (ST:1)",
    file: "src/app.js",
    find: '    el.inert = (s && el.id !== "settings") || (u && el.id !== "setup" && el.id !== "settings");',
    put: '    el.inert = u && el.id !== "setup" && el.id !== "settings";',
    fails: ["settings: while it's open the map underneath can't take the cursor"],
  },
  {
    name: "leaving Settings for a search result leaves its history step behind (ST:1)",
    file: "src/app.js",
    find: '      history.scrollRestoration = "manual"; // the page stays where it is now; popstate puts "auto" back\n      history.back();',
    put: '      if (how === "button") history.back();',
    fails: ["…and its step in the browser's history is gone back over (Back won't land on the same map again)"],
  },
  {
    name: "Sign out on Settings comes back on Settings (ST:1)",
    file: "src/app.js",
    find: '    if (e.target.closest("[data-acct]"))',
    put: "    if (false)",
    fails: ["settings: Sign out on Your account goes back to the sign-in screen, not on Settings"],
  },
  {
    name: "reloaded on Settings, the map shows (ST:1)",
    file: "src/app.js",
    find: '  if (location.hash === "#settings") {',
    put: "  if (false) {",
    fails: ["settings: reloaded on Settings, it opens again"],
  },
  {
    name: "Settings stays over the map when a search result opens an aisle (ST:1)",
    file: "src/app.js",
    find: '  if (!opt.found) rvAdd("f", f);\n  leaveSettings();',
    put: '  if (!opt.found) rvAdd("f", f);',
    fails: ["settings: a search result opened while on Settings shows it on the map"],
  },
  {
    name: "the For admins heading shows to everyone (ST:1)",
    file: "src/app.js",
    find: '    $("#adminSet").hidden = !ADMIN;',
    put: '    $("#adminSet").hidden = false;',
    fails: ["settings: someone who isn't an admin sees only For you, in one column on a phone"],
  },
  {
    name: "the phone's Back doesn't leave Settings (ST:1)",
    file: "src/app.js",
    find: '  else leaveSettings("popstate");',
    put: "",
    fails: ["settings: the browser's Back goes back to the map"],
  },
  {
    name: "Settings' buttons back to the 38 px of other cards (ST:1)",
    file: "src/style.css",
    find: ".setin .btn{min-height:44px}",
    put: "",
    fails: ["settings: ‹ Map and the Your account and Export buttons are at least 44 px tall", "settings: on a phone its buttons are at least 44 px tall"],
  },
  {
    name: "Print their labels leaves Settings over the labels (ST:1)",
    file: "src/app.js",
    find: '    renderLabels();\n    leaveSettings();',
    put: '    renderLabels();',
    fails: ["import: Print their labels opens Labels for the last import (Settings steps aside), with a label for each imported item"],
  },
  {
    name: "your own row in People gets Make worker and Remove (SU:5a)",
    file: "src/app.js",
    find: ': x.email === me ? "me" :',
    put: ': false ? "me" :',
    fails: ["people: an admin sees the list, themselves first with no buttons, then each worker with Make admin and Remove", "…as an admin, with People showing them first with no buttons"],
  },
  {
    name: "another admin's change to the list drops a Remove being asked (SU:5a, standard 23)",
    file: "src/app.js",
    find: '  if (!list.some(x => x.email === ppAsk)) ppAsk = "";',
    put: '  ppAsk = "";',
    fails: ["people: another admin's change shows within seconds, the question and the typed email staying"],
  },
  {
    name: "a removed person's phone waits for the next change before it is refused (SU:5a)",
    file: "src/sync.js",
    find: "    if (!s.exists() && !s.metadata.fromCache) { stopPeople(); onStatus({ refused: true }); return; }",
    put: "",
    fails: ["…and their phone is sent to the not-authorized page within seconds"],
  },
  {
    name: "an email is added as typed, capitals and all (SU:5a)",
    file: "src/people.js",
    find: '.trim().toLowerCase();',
    put: ".trim();",
    fails: ["people: Add person saves the email in lower case, with Admin as ticked"],
  },
  {
    name: "the company's theme overrides a phone's own pick (SU:2c)",
    file: "src/app.js",
    find: "  html.dataset.theme = shownTheme(MY_THEME, COMPANY.theme);",
    put: "  html.dataset.theme = shownTheme(null, COMPANY.theme);",
    fails: [
      "themes: picking Purple on a phone shows it on that phone only, and saves nothing to the database",
      "themes: the company's next theme (Teal) leaves that phone on Purple, its Company's theme button now reading Teal",
    ],
  },
  {
    name: "the theme pickers are made again on another phone's change, losing the cursor (SU:2c, standard 23)",
    file: "src/app.js",
    find: "function showTheme() {",
    put: 'function showTheme() {\n  $("#myTheme").innerHTML = $("#myTheme").innerHTML;',
    fails: ["…and the cursor stays on the button it was on"],
  },
  {
    name: "a theme's day writing colour is too light to read (SU:2c)",
    file: "src/style.css",
    find: "[data-theme=teal][data-lights=day]{--accentT:#0b6e69}",
    put: "[data-theme=teal][data-lights=day]{--accentT:#3ccfc6}",
    fails: ["themes: every theme in night and day keeps 4.5:1 text contrast (writing on a Save button, accent writing on a card, the page and the floor)"],
  },
  {
    name: "the page opens without the theme kept on the phone (SU:2c)",
    file: "index.html",
    find: "var k=m||c;",
    put: "var k=null;",
    fails: [
      "themes: a phone's own theme shows as the page opens, before the app has loaded",
      "…and the page then opens in the company's last theme heard, Teal, before the app has loaded",
    ],
  },
  {
    name: "another admin's company name overwrites what this admin typed (SU:2b, standard 7)",
    file: "src/app.js",
    find: '  if (box.value === (box.dataset.base ?? "") || box.dataset.base === undefined) box.value = c.name;',
    put: "  box.value = c.name;",
    fails: ["…but what this admin typed stays, while the top of the map follows the new name"],
  },
  {
    name: "the logo is shown taller than 40 px (SU:2b)",
    file: "src/style.css",
    find: "max-height:40px;max-width:160px",
    put: "max-height:90px;max-width:360px",
    fails: ["…kept at most 480 × 120 and shown at the top at most 40 px tall"],
  },
  {
    name: "saving the logo also sends a name (SU:2b, standard 7)",
    file: "src/sync.js",
    find: '  if ("name" in ch) out.name = ch.name;',
    put: '  out.name = ch.name ?? "Acme Storage";',
    fails: ["…keeping the name another admin saved (only the logo is sent)"],
  },
  {
    name: "the not-authorized page isn't given the company's name (SU:2b)",
    file: "src/main.js",
    find: '    try { sessionStorage.setItem("wm-company", companyOf(co, COPY.name).name); } catch (x) { /* private mode */ }',
    put: "",
    fails: ["company: the not-authorized page shows the company's name, in the tab too"],
  },
  {
    name: "a pin left on a rack isn't listed under Needs attention (FP:2)",
    file: "src/app.js",
    find: "      if (w) p.push(w);",
    put: "",
    fails: ["…a pin a plan edit left on a rack is listed under Needs attention"],
  },
  {
    name: "placing a pin doesn't set last seen (FP:2)",
    file: "src/app.js",
    find: "    it.pin = at;\n    it.seenAt = now;",
    put: "    it.pin = at;",
    fails: ["…a click on open floor places it there: pin saved, Pin placed in its history, last seen now"],
  },
  {
    name: "a pin's tap target is smaller than 44 px (FP:2)",
    file: "src/app.js",
    find: 'r="${(22 * u).toFixed(2)}"',
    put: 'r="${(12 * u).toFixed(2)}"',
    fails: ["…on a phone the pin can be tapped: 44 px", "…and held sideways"],
  },
  {
    name: "Esc after placing a pin keeps the new spot (FP:2 review)",
    file: "src/app.js",
    find: "  if (PN.on) cancelPin();\n  else endPin();",
    put: "  endPin();",
    fails: ["…Esc after a new spot was clicked puts the old pin back"],
  },
  {
    name: "Put it in Floor A from the pin does nothing (FP:2 review)",
    file: "src/app.js",
    find: '    const moved = putOnFloor(ids, code, "screen");',
    put: "    const moved = [];",
    fails: ["…Put it in Floor A from the pin puts it there, its note and pin dropped (null, never deleted)"],
  },
  {
    name: "Remove pin can't be undone (FP:2)",
    file: "src/app.js",
    find: '  if (moves.length) LOG.push({ kind: "move", moves, t: now });\n  changed();\n  return moves;',
    put: "  changed();\n  return moves;",
    fails: ["…Undo puts the pin back"],
  },
  {
    name: "pins don't follow the plan when the walls' real size changes (FP:2)",
    file: "src/editor.js",
    find: "    moved = E.pinBase && H.pinsFollow ? H.pinsFollow(E.pinBase, E.draft) : 0;",
    put: "    moved = 0;",
    fails: ["…a change to the walls' real size moves each pin with the shape it was nearest to, saying so in its history"],
  },
  {
    name: "a pin can go on a rack (FP:2)",
    file: "src/pin.js",
    find: "  if (r) return { why: `That's on ${r.name}: a load on a ${r.kind} goes on it, not on the floor.`, on: r.name };",
    put: "",
    fails: ["…a spot on Rack 3 is refused, saying why, and nothing is saved"],
  },
  {
    name: "a load on the floor – other not seen for 2 days isn't listed under Needs attention (FP:1)",
    file: "src/app.js",
    find: "    if (stillHereDue(it)) p.push(stillHereWords(it));",
    put: "",
    fails: ["Still here?: a load on the floor – other put down 3 days ago is under Needs attention, on both phones"],
  },
  {
    name: "Still here doesn't set last seen (FP:1)",
    file: "src/app.js",
    find: "    it.seenAt = Date.now();\n    (it.hist = it.hist || []).push({",
    put: "    (it.hist = it.hist || []).push({",
    fails: ["…Still here: last seen becomes now, written in its history; who moved it last and when stay"],
  },
  {
    name: "putting a load on the floor – other doesn't set last seen (FP:1)",
    file: "src/app.js",
    find: '      it.seenAt = typeof s.seenAt === "number" ? s.seenAt : s.t;',
    put: "",
    fails: ["…putting a load on the floor – other sets its last seen to when it was put there"],
  },
  {
    name: "Not found can't be undone (FP:1 review)",
    file: "src/app.js",
    find: "  LOG.push({ kind: \"flag\", moves: [], flags: [{ id, flag: it.flag, note: it.note }], t: Date.now() });",
    put: "",
    fails: ["…Undo of Not found puts the flag and note back as they were"],
  },
  {
    name: "Move it leaves the Still here? question up (FP:1)",
    file: "src/app.js",
    find: "    FD.moveIt = true;",
    put: "",
    fails: ["…Move it: the question goes and the cursor is on Pick up to scan, with the usual move choices"],
  },
  {
    name: "Change note doesn't set last seen (FP:1)",
    file: "src/app.js",
    find: "    Object.assign(it, { floorNote: note, by: ME(), t: now, seenAt: now });",
    put: "    Object.assign(it, { floorNote: note, by: ME(), t: now });",
    fails: ["…Change note sets last seen to now, and it isn't listed"],
  },
  {
    name: "a count of On the floor – other doesn't set last seen (FP:1)",
    file: "src/app.js",
    find: "  if (ctFloor(CT.face) === OTHER)\n    CT.seen.forEach(id => {",
    put: "  if (false)\n    CT.seen.forEach(id => {",
    fails: ["…a count of On the floor – other that finds it sets last seen to now; the other phone stops listing it"],
  },
  {
    name: "Import goes ahead with an old check after the map changed on another phone (SU:1, standard 24)",
    file: "src/app.js",
    find: "  if (now.err || now.ready.length !== shown.ready.length || now.skipped.length !== shown.skipped.length) {",
    put: "  if (now.err) {",
    fails: ["import: when the map changed since the check, Import shows the new check and saves nothing"],
  },
  {
    name: "Import items shown to someone who isn't an admin (SU:1)",
    file: "src/app.js",
    find: '    $("#importCard").hidden = !ADMIN;',
    put: '    $("#importCard").hidden = false;',
    fails: ["import: someone who isn't an admin doesn't see Import items"],
  },
  {
    name: "a row like an item already on the map is imported again (SU:1)",
    file: "src/importcsv.js",
    find: "    else if (have.get(sameKey(x.item))) {",
    put: "    else if (false) {",
    fails: ["import: the file is checked first: ready rows, rows that can't be imported with their row and why, skipped rows, columns not read"],
  },
  {
    name: "a count doesn't follow its shelf turned around or deleted on another phone (BA:6b review)",
    file: "src/app.js",
    find: "  if (!CT || ctFloor(CT.face) || FC(CT.face)) return;",
    put: "  return;",
    fails: ["…the count goes on", "…and Count opens on its choices, not the stopped count"],
  },
  {
    name: "a short item code that reads like a shelf label is read as the label (BA:6b review)",
    file: "src/app.js",
    find: '  return p && p.kind === "loc" && /^[0-9A-Z]{4}$/.test(s) && byCode("I-" + s) ? { kind: "item", code: "I-" + s } : p;',
    put: "  return p;",
    fails: ["typing a short item code that reads like a shelf label (K455) picks up the item"],
  },
  {
    name: "a label sheet switches by itself when its shelf is deleted (BA:6b review)",
    file: "src/app.js",
    find: "const labShelfFace = () => (LB.shelf ? labShelves().find(f => f.rack === LB.shelf) || null : labShelves()[0] || null);",
    put: "const labShelfFace = () => labShelves().find(f => f.rack === LB.shelf) || labShelves()[0] || null;",
    fails: ["…the label sheet stays on it and says it's gone"],
  },
  {
    name: "an open Edit shelf form keeps showing the old side after another phone turns the shelf (standard 27)",
    file: "src/app.js",
    find: "  if (!D || !D.shelf || !RK(D.id) || RK(D.id).reach === D.reach0) return;",
    put: "  return;",
    fails: ["…the open Edit shelf form shows the side it's reached from now, keeping what was typed"],
  },
  {
    name: "Save shelf refuses a side change nobody made here, after another phone turned the shelf (standard 27)",
    file: "src/app.js",
    find: "  if (sh && D.reach !== D.reach0 && D.reach !== r.reach) {",
    put: "  if (sh && D.reach !== r.reach) {",
    fails: ["…Save shelf on the form saves what was typed, the shelf still reached from the back"],
  },
  {
    name: "the label sheet isn't redrawn when the editor closes on a plan without its shelf (standard 27)",
    file: "src/app.js",
    find: "    countFollowsShelf();\n    renderLabels();\n    checkSetup();",
    put: "    checkSetup();",
    fails: ["…the label sheet stays on it and says it's gone"],
  },
  {
    name: "Find a spot leaves shelves out (BA:6c)",
    file: "src/app.js",
    find: "  for (const F of [...Object.values(SHELF_FACES), ...Object.values(FACES)]) {",
    put: "  for (const F of Object.values(FACES)) {",
    fails: ["Find a spot offers a small box a shelf first: Shelf 1, level 1, unit 1"],
  },
  {
    name: "the Space card and Excel file leave shelf space out (BA:6c)",
    file: "src/app.js",
    find: "  ...shownSpace(spaceReport(counted(ITEMS_L), rackInputs(), floorLoads(), shelfInputs())),",
    put: "  ...shownSpace(spaceReport(counted(ITEMS_L), rackInputs(), floorLoads())),",
    fails: [
      "BA:6c: the Space card has a Shelf space table after Rack space",
      "the Excel Space sheet has the Shelf space table: Shelf 1 48, 4 used, 44 free, levels to check",
    ],
  },
  {
    name: "free shelf space isn't shaded on the plan (BA:6c)",
    file: "src/app.js",
    find: "    if (S && free)",
    put: "    if (false)",
    fails: [
      "…free shelf space is shaded on Shelf 1 on the plan: three whole levels, and level 1's free runs beside the box (from its left)",
      "…on Shelf 4 (reached from the back, standing the other way) level 1's free run runs from its top to just short of the box at its bottom end",
    ],
  },
  {
    name: "Find a spot sorts shelf and rack spots together, not shelves first (BA:6c review)",
    file: "src/racks.js",
    find: "  for (const s of [...by(true), ...by(false)]) {",
    put: "  for (const s of [...spots].sort((p, q) => p.score - q.score)) {",
    fails: ["Find a spot offers a shelf first even when a rack level wastes less height (Shelf 2's 80 in level, a 50 in box)"],
  },
  {
    name: "an open Find a spot keeps offering a shelf turned around or deleted on another phone (BA:6c review, standard 27)",
    file: "src/app.js",
    find: '  if (!$("#spot").hidden && !typing($("#spotbox"))) renderSpotList();',
    put: "",
    fails: ["…turned around on another phone: the open list follows it (reached from the back)", "…deleted on another phone: the open list stops offering it"],
  },
  {
    name: "misfit lets a too-deep item on a rack or shelf (too deep)",
    file: "src/model.js",
    find: '  if (tooDeep(it, depth)) return "deep";',
    put: "",
    // Not "too deep: Find a spot offers a 36 in box no shelf …": "Find a spot leaves shelves out" above, applied in the
    // same run, keeps it passing.
    fails: [
      "…a 60 in crate is too deep for every rack side (50 in takes up to 53 in) and shelf, and Find a spot says so",
      "…scanning it, then a shelf label (L-J1-01), is refused: too deep for Shelf 1, and why",
      "a box too deep for a shelf is refused there: Too deep for Shelf 1: 36 in, limit 27 in (24 in deep)",
    ],
  },
  {
    name: "no overhang allowed: a box exactly 3 in over a shelf's depth is refused (too deep)",
    file: "src/model.js",
    find: "export const OVERHANG = 3;",
    put: "export const OVERHANG = 0;",
    fails: ["…a 27 in box (exactly 24 + 3 in) is still offered a shelf first"],
  },
  {
    name: "an item already too deep for its rack or shelf isn't listed under Needs attention (too deep)",
    file: "src/app.js",
    find: "  if (tooDeep(it, r.depth))\n",
    put: "  if (false)\n",
    fails: ["…an item already on a shelf it's too deep for is listed under Needs attention, saying why"],
  },
  {
    name: "the other spot offered after a refusal ignores depth (too deep, review)",
    file: "src/app.js",
    find: "      .filter(l => !misfit(it, l, r.depth))\n      .sort(",
    put: "      .filter(l => !misfit(it, l, null))\n      .sort(",
    fails: ["…its card offers Find a spot, not another level of the same shelf"],
  },
  {
    name: "Edit details doesn't say a new size makes the item too deep where it stands (too deep, review)",
    file: "src/app.js",
    find: "/^Too (tall|heavy|deep)/",
    put: "/^Too (tall|heavy)/",
    fails: ["…a size typed in Edit details that makes an item too deep for its shelf is saved, and says to move it"],
  },
  {
    name: "the aisle view's header buttons are 40.5 px on a phone",
    file: "src/style.css",
    find: "#fv .avtop .btn,#av .avtop .btn{min-height:44px}",
    put: "#fv .avtop .btn,#av.shelfv .avtop .btn{min-height:44px}",
    fails: ["phone: the aisle view's header buttons are 44 px tall"],
  },
  {
    name: "Use GK's measured sizes leaves the plan as it was (the live site's sketch plan)",
    file: "src/editor.js",
    find: "    change(() => (E.draft = useBuiltIn(E.draft, H.racks())));",
    put: "    change(() => {});",
    fails: ["Use GK's measured sizes makes the plan measured: JK reads 5,005 sq ft, not about", "…and the other phone shows JK at 5,005 sq ft"],
  },
  {
    name: "an account whose email isn't confirmed skips Confirm your email (SU:5b)",
    file: "src/main.js",
    find: "    if (needsConfirming(user)) {",
    put: "    if (false) {",
    fails: ["…then shows Confirm your email with the email, and the map stays covered"],
  },
  {
    name: "Create a password doesn't save the name typed (SU:5b)",
    file: "src/main.js",
    find: "      try { await updateProfile(cred.user, { displayName: typedName }); }",
    put: "      try { }",
    fails: ["password: Create password makes the sign-in in lower case, with the name typed", "…with the name typed: Jo P. on Settings"],
  },
  {
    name: "I've confirmed it checks the allowed list with the old sign-in, which says not confirmed (SU:5b)",
    file: "src/main.js",
    find: "    try { await u.getIdToken(true); }",
    put: "    try { }",
    fails: ["…and I've confirmed it opens the map"],
  },
  {
    name: "Switch account opens Google's chooser for a password account (SU:5b)",
    file: "src/main.js",
    find: ' || !hasGoogle(auth.currentUser)) { await signOut(auth); return; }',
    put: ') { await signOut(auth); return; }',
    fails: ["password: Switch account goes back to the sign-in screen"],
  },
  {
    name: "Forgot password? tells an email with no password that it has none (SU:5b)",
    file: "src/main.js",
    find: '      catch (x) { if (!x || x.code !== "auth/user-not-found") return refuse(',
    put: '      catch (x) { if (true) return refuse(',
    fails: ["…an email with no password gets the same words and no link"],
  },
  {
    name: "coming back to the tab after opening the link doesn't check again (SU:5b)",
    file: "src/main.js",
    find: '  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") enter.recheck(true); });',
    put: "",
    fails: ["password: a stranger who confirms the link and comes back to the tab lands on the not-authorized page"],
  },
  {
    name: "Create a password sends no confirmation email (SU:5b)",
    file: "src/main.js",
    find: "    }).then(() => cred && sendConfirm(cred.user)",
    put: "    }).then(() => cred && Promise.resolve()",
    fails: ["…and the confirmation email was sent"],
  },
];

// The source with every sabotage applied, file by file: { "src/app.js": text }. Throws, naming it, when a `find`
// isn't in its file exactly once.
export function sabotaged(read, list = SABOTAGE) {
  const out = {};
  for (const s of list) {
    const text = out[s.file] ?? read(s.file),
      n = text.split(s.find).length - 1;
    if (n !== 1) throw new Error(`Sabotage "${s.name}": its line is in ${s.file} ${n} times, not once.`);
    out[s.file] = text.replace(s.find, s.put);
  }
  return out;
}

// What a browser run says about each sabotage (retro 2026-12-11, BA:6c): caught when every check it names failed;
// otherwise each named check that didn't fail is "still passing" (printed "ok") or "never ran" (not printed at all: the
// browser test stopped early, so the run proves nothing about it; before, these read as "still passing").
// out: the browser test's output. Returns [{ name, caught, passing: [names], neverRan: [names] }].
export function proveReport(out, sabotage = SABOTAGE) {
  const lines = out.split("\n"),
    failed = new Set(lines.filter(l => l.startsWith("FAIL ")).map(l => l.slice(5).split("  -> ")[0])),
    passed = new Set(lines.filter(l => l.startsWith("ok   ")).map(l => l.slice(5)));
  return sabotage.map(s => {
    const not = s.fails.filter(n => !failed.has(n));
    return { name: s.name, caught: !not.length, passing: not.filter(n => passed.has(n)), neverRan: not.filter(n => !passed.has(n)) };
  });
}
