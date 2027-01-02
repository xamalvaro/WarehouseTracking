// Ask's button and panel (ADR 0035): a magnifying glass with a star beside a search box, and under it a place to type a
// question, with the answer there. Shared by the map (src/app/items/ask.js) and a customer contact's page
// (src/customer.js). Each hands in how to ask, what it can list and what its pages are called; the words for a list are
// made here. Nothing is kept: closed and opened again, it starts empty.
import { ASK_MAX, askedFor, byName, dayOf, narrow, notOnRecords } from "./ask.js";
import { readCode } from "./labels.js";

export const ASK_SHOWN = 50;
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ICON = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M11.2 5.1A7 7 0 1 0 16.9 12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="m15 17 5.6 5.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M17.6.6c.8 4 2 5.2 6 6-4 .8-5.2 2-6 6-.8-4-2-5.2-6-6 4-.8 5.2-2 6-6Z" fill="currentColor"/></svg>`;
const LOOK = { kind: "items", find: [], type: null, place: null, list: "here", only: null, over: null, under: null, from: null, to: null, longest: false };

// The last 7 days, today counted, as a lookup of what shipped.
export const shippedLately = () => ({ list: "shipped", from: dayOf(Date.now() - 6 * 864e5), to: dayOf() });

const OLDER = "Only the newest shipments were looked through. Shipped goes back 2 years.";
const LOOSE = "Nothing has that as its customer, job, PO or label. It's in these items' notes or other details:";
// What a lookup finds: { look (as answered), rows, head, note }, or { cant } when the records don't say. here(): the
// rows in the warehouse now. shipped(from, to): a promise of { rows, more } (more: older ones weren't read). A name
// that isn't here, as whole words, is looked for in what shipped too, and the other way round: "where is job 41" is
// answered after 41 left, not with job 4100.
export async function lookUp(look, { here, shipped }, now = Date.now()) {
  const other = list => ({ ...LOOK, find: look.find, type: look.type, list }),
    answer = (l, m, head = "", note = "") => {
      const rows = narrow(l, m.rows, now),
        n = m.rows.length,
        none = !rows.length && l.find.length && n ? `${n.toLocaleString("en-US")} ${n === 1 ? "item has" : "items have"} that name, but not the rest of what you asked.` : "";
      return { look: { ...l, find: m.find }, rows, head: head || (m.loose && rows.length ? LOOSE : ""), note: [none, note].filter(Boolean).join(" ") };
    };
  if (look.list === "shipped") {
    if (notOnRecords(look)) return { cant: `Shipping records don't say ${notOnRecords(look)}.` };
    const got = await shipped(look.from, look.to),
      m = byName(got.rows, look.find);
    if (!m.exact) {
      const still = byName(here(), look.find),
        a = still.exact && answer(other("here"), still, got.more ? "Not in the newest shipments. Still here:" : look.from || look.to ? "Not shipped then. Still here:" : "Not shipped. Still here:");
      if (a && a.rows.length) return a;
    }
    return answer(look, m, "", got.more ? OLDER : "");
  }
  const m = byName(here(), look.find);
  if (m.exact) return answer(look, m);
  const got = await shipped(null, null),
    gone = byName(got.rows, look.find);
  if (gone.exact || (gone.rows.length && !gone.loose && (!m.rows.length || m.loose))) {
    const a = answer(other("shipped"), gone, "Not in the warehouse now. It shipped:");
    if (a.rows.length) return a;
  }
  return answer(look, m, "", !m.rows.length && got.more ? OLDER : "");
}

// o: { input (the search box it sits beside), inline (the panel is part of the page, not over it),
//      hint, tries (questions to tap while it's empty: [words, () => what to look up, as LOOK]),
//      names (what to try when it isn't sure),
//      ask(q, today) (src/sync.js askServer), here(), shipped(from, to), row(r, list) -> HTML of a row's inside,
//      tap(r, list) -> attributes for a row that can be tapped, or "", cant(look) -> why this screen can't say, or "", short() -> what to say when this
//      screen doesn't hold every item, or "",
//      page(p) -> { title, words, button, go (neither when this person can't open it) } or null, onOpen(), busy() (a pop-up has the keys) }
export function startAsk(o) {
  const btn = o.button || document.createElement("button");
  btn.type = "button";
  btn.classList.add("askbtn");
  btn.innerHTML = ICON;
  btn.title = "Ask a question";
  btn.setAttribute("aria-label", "Ask a question (AI)");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "askPan");
  btn.hidden = false;
  if (!btn.isConnected) o.input.after(btn);
  const pan = document.createElement("section");
  pan.id = "askPan";
  pan.className = "askpan" + (o.inline ? " in" : "");
  pan.hidden = true;
  pan.setAttribute("aria-labelledby", "askT");
  pan.innerHTML = `<h2 id="askT">${ICON}Ask<button class="askx" id="askX" type="button" aria-label="Close Ask">✕</button></h2>
<form id="askForm"><input id="askQ" type="text" maxlength="${ASK_MAX}" autocomplete="off" enterkeyhint="send" placeholder="Type a question" aria-label="Type a question"><button class="btn go" id="askGo" type="submit">Ask</button></form>
<div class="askans" id="askAns" aria-live="polite"></div><p class="legend askai">An AI works out what you're asking. What's listed comes from the warehouse's own records.</p>`;
  if (o.inline) btn.after(pan);
  else o.input.parentElement.append(pan);
  const $ = id => pan.querySelector("#" + id),
    hint = () => ($("askAns").innerHTML = `<p class="legend">${esc(o.hint)}</p><div class="asktry" role="group" aria-label="Questions to try">${o.tries.map(([words], k) => `<button class="btn" type="button" data-try="${k}">${esc(words)}</button>`).join("")}</div>`);
  let turn = 0, // the question being answered: a late answer to an older one, or to a closed panel, is dropped
    go = null;

  function close(focus) {
    if (pan.hidden) return;
    turn++;
    pan.hidden = true;
    btn.classList.remove("on");
    btn.setAttribute("aria-expanded", "false");
    if (focus) btn.focus({ preventScroll: true });
  }
  function open() {
    o.onOpen?.();
    $("askQ").value = "";
    hint();
    busy(false);
    pan.hidden = false;
    btn.classList.add("on");
    btn.setAttribute("aria-expanded", "true");
    fit();
    $("askQ").focus({ preventScroll: true });
    // Part of the page: brought up when its answers would start below the screen.
    if (o.inline && innerHeight - pan.getBoundingClientRect().top < 420) pan.scrollIntoView({ block: "start" });
  }
  // It ends above the bottom of the screen, or above a phone's keyboard, and scrolls inside. Larger text zooms the box it
  // is in, so its height is set in that box's own pixels.
  const view = window.visualViewport;
  function fit() {
    if (o.inline || pan.hidden) return;
    const r = pan.getBoundingClientRect(),
      bar = document.getElementById("scanBar")?.getBoundingClientRect(),
      end = view ? view.offsetTop + view.height : innerHeight,
      bottom = bar?.height && bar.top > r.top ? Math.min(end, bar.top) : end; // a phone's Scan button stays clear
    pan.style.maxHeight = `${Math.max(180, (bottom - r.top - 10) / (r.width / pan.offsetWidth || 1))}px`;
  }
  (view || window).addEventListener("resize", fit);
  function busy(on) {
    $("askGo").disabled = on;
  }
  const say = (title, words, button) =>
    ($("askAns").innerHTML = `<p><b>${esc(title)}</b></p>${words ? `<p class="legend">${esc(words)}</p>` : ""}${button ? `<p><button class="btn go" id="askOpen" type="button">${esc(button)}</button></p>` : ""}`);
  // A page that can answer: its name and a button to it, or why this person can't open it.
  function toPage(title, p, more = "") {
    const pg = p && o.page(p);
    go = (pg && pg.go) || null;
    say(pg?.title && title === null ? pg.title : title || "Ask can't answer that.", [more, pg?.words].filter(Boolean).join(" "), go && pg.button);
  }
  function list(got) {
    const which = got.look.list,
      n = got.rows.length,
      count = n > ASK_SHOWN ? `Showing ${ASK_SHOWN} of ${n.toLocaleString("en-US")} items` : `${n} ${n === 1 ? "item" : "items"}`,
      order = n > 1 ? (which === "shipped" ? ", newest first" : ", longest here first") : "";
    $("askAns").innerHTML =
      `<p><b id="askFor">${esc(askedFor(got.look))}</b></p>` +
      (got.head ? `<p>${esc(got.head)}</p>` : "") +
      (n
        ? `<p class="legend" id="askN">${count}${order}</p><ul class="asklist">${got.rows.slice(0, ASK_SHOWN).map(r => { const a = o.tap(r, which); return `<li>${a ? `<button type="button" ${a}>` : "<div>"}${o.row(r, which)}${a ? "</button>" : "</div>"}</li>`; }).join("")}</ul>`
        : `<p>Nothing found.</p><p class="legend">Not what you meant? Say it another way.</p>`) +
      (got.note ? `<p class="legend">${esc(got.note)}</p>` : "") +
      (which === "here" && o.short?.() ? `<p class="legend">${esc(o.short())}</p>` : "");
  }
  // ready: a question to try, already worked out (o.tries), so the AI isn't asked and it uses none of the day's questions.
  async function ask(ready) {
    const q = $("askQ").value.replace(/\s+/g, " ").trim();
    if (!q || $("askGo").disabled) return;
    const mine = ++turn,
      old = () => mine !== turn;
    go = null;
    const code = ready ? null : readCode(q, LETTERS);
    if (code && code.kind !== "item") {
      $("askQ").value = "";
      return say("That's a label for a place, not a question.", "To see what's there, scan it with Scan.");
    }
    if ((ready ? ready.list === "shipped" : !code) && navigator.onLine === false) return say("Ask needs a connection.", "The search box still works without one.");
    busy(true);
    $("askAns").innerHTML = `<p class="legend">Looking…</p>`;
    try {
      // An item's label, scanned or typed whole, is looked up as it is: nothing to work out.
      const look = ready ? { ...LOOK, ...ready } : code ? { ...LOOK, find: [code.code] } : await o.ask(q, dayOf());
      if (old()) return;
      if (look.kind === "items") {
        const cant = o.cant?.(look);
        if (cant) say("Ask can't answer that.", cant);
        else {
          const got = await lookUp(look, o);
          if (old()) return;
          if (got.cant) toPage("Ask can't answer that.", "shipped", got.cant);
          else list(got);
        }
      } else if (look.kind === "page") toPage(null, look.page);
      else if (look.kind === "unsure") toPage("I'm not sure what you mean.", look.page || "items", `Try ${o.names}.`);
      else say("Ask can't answer that.", "It finds items: where they are, how long they've been here, and what shipped.");
    } catch (e) {
      if (old()) return;
      const full = /resource-exhausted/.test((e && e.code) || "");
      say(full ? "That's all the questions for today." : "Ask couldn't answer just now.", full ? "Ask works again tomorrow. The search box still works." : "Try again in a minute. The search box still works.");
    }
    busy(false);
  }
  btn.addEventListener("click", () => (pan.hidden ? open() : close(true)));
  $("askX").addEventListener("click", () => close(true));
  $("askForm").addEventListener("submit", e => {
    e.preventDefault();
    ask();
  });
  pan.addEventListener("click", e => {
    const t = e.target.closest("[data-try]");
    if (t) {
      const [words, look] = o.tries[t.dataset.try];
      $("askQ").value = words;
      $("askQ").focus({ preventScroll: true }); // the button goes as the answer comes
      return ask(look());
    }
    if (!e.target.closest("#askOpen") || !go) return;
    const f = go;
    close();
    f();
  });
  // Before the page's own listeners: an item tapped in the list opens as it does anywhere, with the panel closed.
  document.addEventListener(
    "click",
    e => {
      if (pan.hidden || btn.contains(e.target)) return;
      if (e.target.closest("[data-item],[data-shipq]") || (!o.inline && !pan.contains(e.target))) close();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    e => {
      if (e.key !== "Escape" || pan.hidden || o.busy?.()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(true);
    },
    true,
  );
  return { close, showing: () => !pan.hidden };
}
