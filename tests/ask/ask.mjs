// Asks each AI the questions and says how many each read correctly, how fast, and what it cost.
// node ask.mjs          asks for real (keys: ASK_TEST_OPENAI_KEY, ASK_TEST_CLAUDE_KEY; an AI with no key is skipped)
// node ask.mjs --dry    checks the questions and the scoring, asks nobody and costs nothing
import { QUESTIONS as EVERYDAY, HARDER, ROLES, FRESH, VAGUE, EMPTY, TODAY } from "./questions.mjs";

// The first 68 questions are older than "page": for those it isn't scored.
const OLD = [...EVERYDAY, ...HARDER].map(x => ({ ...x, role: "first 68", also: [] }));
const QUESTIONS = [...OLD, ...ROLES, ...FRESH, ...VAGUE];
const PAGES = ["items", "bills", "trucks", "pick_list", "requests", "shipped", "storage_report", "space", "today", "counts", "settings", "help"];

const orNull = s => ({ anyOf: [s, { type: "null" }] });
const pick = (...xs) => orNull({ type: "string", enum: xs });
const PROPS = {
  kind: { type: "string", enum: ["items", "page", "no", "unsure"] },
  page: pick(...PAGES),
  find: { type: "array", items: { type: "string" } },
  type: pick("pallet", "crate", "box", "unpalletized", "stock"),
  place: orNull({ type: "string" }),
  list: { type: "string", enum: ["here", "shipped"] },
  only: pick("hold", "damaged", "needs_spot"),
  over_days: orNull({ type: "integer" }),
  under_days: orNull({ type: "integer" }),
  shipped_from: orNull({ type: "string" }),
  shipped_to: orNull({ type: "string" }),
  longest_first: { type: "boolean" },
};
const SCHEMA = { type: "object", properties: PROPS, required: Object.keys(PROPS), additionalProperties: false };
const PROMPT = `You turn a question typed in a warehouse app's search box into a lookup. You never answer the question; the app shows the real items.
Today is ${TODAY}, a Friday. Weeks start on Monday. A month is 30 days. Questions can be in any language.

First choose kind, one of four:
- "items": it asks about stored or shipped items, one or many. A question about a named item that its record would show (weight, when it came in, who moved or shipped it, whether or why it is on hold or can't ship) counts; who shipped it is list "shipped".
- "page": it asks about something else that one of these pages shows. Put that page in page.
  bills: bills, charges, what is owed and why it changed, rates, supplies used. trucks: truck plans, loading order, our trucks, where a driver, truck or delivery is, when it arrives, drop-offs, delays. pick_list: what to pull. requests: what customers asked to be sent. shipped: packing slips and who signed. storage_report: how much each customer stores. space: where there is an empty spot or room, how full. today: who did what or the most today. counts: stock counts. settings: people and access. help: how to use the app.
- "no": it asks to change, move, ship, send, print or delete something, or about something no page shows.
- "unsure": you would have to guess what they mean. It points at something without naming it ("it", "that one", "the other ones") or could mean two different lookups. Put the likeliest page in page ("items" is what is in storage). Short or misspelled is fine when the meaning is clear: a lone name or number is a clear "items", and so is a question about everything they have.
The same in every language. Unless kind is "items", leave every field below empty: [], null, "here", false.

- find: each customer, job, PO, label or jobsite named, as typed, without words like "job", "PO" or "label". [] when none is named. Never guess one.
- type: the kind of item, only when asked for.
- place: an aisle, rack, shelf, floor storage or dock (for shipped items, the dock they left from), in English lowercase like "aisle c", "rack 4", "floor a".
- list: "shipped" when it asks about what shipped, left or went out, including whether something has. Otherwise "here".
- only: "hold" for on hold, "damaged" for damaged on arrival, "needs_spot" for not put away yet.
- over_days: stored longer than this many days. under_days: came in within this many days. Only when the question asks to filter by it, not when someone mentions in passing how long it has been.
- shipped_from, shipped_to: the first and last day asked about, as YYYY-MM-DD. "Since" a day ends today. What shipped is always in the past, so a day with no month is the last one that has been. null when no day or period is given.
- longest_first: true when it asks for the oldest or what has been here longest.`;

// ---- scoring: every field must be right; names are compared without capitals, punctuation or order ----
const plain = s => String(s).toLowerCase().replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const names = xs => (Array.isArray(xs) ? xs : []).flatMap(x => plain(x).split(" ")).filter(w => w && !["job", "po", "label"].includes(w)).sort().join(" ");
export function wrong(got, want) {
  if (!got || typeof got !== "object") return ["no answer"];
  if (want.cannot || got.cannot) return want.cannot === got.cannot ? (got.page === want.page ? [] : ["page"]) : ["cannot"];
  return Object.keys(EMPTY).filter(k =>
    k === "find" ? names(got.find) !== names(want.find) : k === "place" ? plain(got.place ?? "") !== plain(want.place ?? "") : got[k] !== want[k]);
}

// Right if it matches the answer or one of the other right answers. The first 68 don't score "page".
const mark = (got, x) => {
  if (x.vague) return got && (got.unsure || got.cannot) ? [] : ["guessed"];
  if (got?.unsure) return ["unsure"];
  if (x.role === "first 68") return wrong(got && { ...got, page: null }, x.want);
  const others = x.also.map(a => (a && typeof a === "object" ? { ...EMPTY, ...a } : { ...x.want, page: a }));
  return others.some(w => !wrong(got, w).length) ? [] : wrong(got, x.want);
};
// What the app itself would put right, no AI needed: nothing ships in the future.
const tidy = raw => {
  const { kind, ...rest } = raw;
  const got = { ...rest, cannot: kind === "page" || kind === "no", unsure: kind === "unsure", page: kind === "items" || kind === "no" ? null : rest.page };
  if (!got.shipped_from || !got.shipped_to) return got;
  let { shipped_from: a, shipped_to: b } = got;
  const back = d => { const t = new Date(`${d}T12:00:00Z`); t.setUTCMonth(t.getUTCMonth() - 1); return t.toISOString().slice(0, 10); };
  if (a > TODAY && !isNaN(Date.parse(a)) && !isNaN(Date.parse(b))) { a = back(a); b = back(b); }
  return { ...got, shipped_from: a, shipped_to: b > TODAY ? TODAY : b };
};
// What the person would see when it's wrong. Worst first.
const madeUp = (got, x) => names(got?.find).split(" ").filter(w => w && !` ${plain(x.q)} `.includes(` ${w} `));
const KINDS = ["named something nobody typed", "showed items for a question it can't answer", "showed the wrong items", "said it can't, but it could", "pointed to the wrong page", "no answer", "guessed at a vague question", "said it isn't sure, but it was clear"];
const kind = r => !r.got ? 5 : r.bad[0] === "guessed" ? 6 : r.bad[0] === "unsure" ? 7 : madeUp(r.got, r).length ? 0 : r.bad[0] === "cannot" ? (r.want.cannot ? 1 : 3) : r.bad[0] === "page" ? 4 : 2;

const keys = { openai: process.env.ASK_TEST_OPENAI_KEY, claude: process.env.ASK_TEST_CLAUDE_KEY };
const OPTS = { timeout: 60_000, maxRetries: 2 };
// dollars for 1 million tokens in and out (checked 2027-01-01)
const gpt = (name, model, effort, price) => ({
  name, key: keys.openai, price,
  async open() {
    const { default: OpenAI } = await import("openai");
    const c = new OpenAI({ apiKey: this.key, ...OPTS });
    return async q => {
      const r = await c.responses.create({
        model, instructions: PROMPT, input: q, store: false, max_output_tokens: 4000,
        reasoning: { effort }, text: { format: { type: "json_schema", name: "lookup", strict: true, schema: SCHEMA } },
      });
      return { text: r.status === "completed" ? r.output_text : "", use: [r.usage.input_tokens, r.usage.output_tokens], stop: r.status };
    };
  },
});
const claude = (name, model, effort, price) => ({
  name, key: keys.claude, price,
  async open() {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const c = new Anthropic({ apiKey: this.key, ...OPTS });
    return async q => {
      const r = await c.messages.create({
        model, system: PROMPT, max_tokens: 4000, messages: [{ role: "user", content: q }],
        output_config: { effort, format: { type: "json_schema", schema: SCHEMA } },
      });
      return { text: r.stop_reason === "end_turn" ? r.content.filter(b => b.type === "text").map(b => b.text).join("") : "", use: [r.usage.input_tokens, r.usage.output_tokens], stop: r.stop_reason };
    };
  },
});
// times: how often each question is asked; only: which questions (all when left out)
const AIS = [{ ...claude("Claude Haiku 5.5, low", "claude-haiku-5-5", "low", [0.1, 0.5]), times: 3 }];

function checkQuestions() {
  if (new Set(QUESTIONS.map(x => x.q)).size !== QUESTIONS.length) throw new Error("A question is there twice.");
  for (const { q, want } of QUESTIONS) {
    const bad = Object.keys(want).filter(k => !(k in EMPTY));
    if (bad.length || wrong(want, want).length) throw new Error(`Check the answer to "${q}"`);
    const other = { ...want, cannot: !want.cannot }, more = { ...want, find: [...want.find, "zzz"] };
    if (!wrong(other, want).length || (!want.cannot && !wrong(more, want).length)) throw new Error(`The scoring can't fail "${q}"`);
  }
}

async function run(ai) {
  const ask = await ai.open(), rows = [], left = Array.from({ length: ai.times }, () => ai.only || QUESTIONS).flat();
  const worker = async () => {
    for (let x; (x = left.shift()); ) {
      const t = Date.now();
      try {
        const r = await ask(x.q);
        let got = null;
        try { got = tidy(JSON.parse(r.text)); } catch { /* counted as no answer */ }
        rows.push({ ...x, got, stop: r.stop, use: r.use, ms: Date.now() - t, bad: mark(got, x) });
      } catch (e) {
        // The status and the kind of error only: a message could repeat part of the key, and this log is public.
        rows.push({ ...x, got: null, stop: `${e.status ?? ""} ${e.code ?? e.name}`.trim(), use: [0, 0], ms: null, bad: ["error"] });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return rows;
}

checkQuestions();
if (process.argv.includes("--dry")) {
  console.log(`The ${QUESTIONS.length} questions and the scoring are ready. Nobody was asked.`);
  process.exit(0);
}
const on = AIS.filter(a => a.key);
for (const a of AIS) if (!a.key) console.log(`${a.name}: no key, skipped`);
if (!on.length) process.exit(1);
let broke = false;
for (const ai of on) {
  const rows = await run(ai), ms = rows.map(r => r.ms).filter(x => x !== null).sort((a, b) => a - b);
  const sum = i => rows.reduce((t, r) => t + r.use[i], 0), cost = (sum(0) * ai.price[0] + sum(1) * ai.price[1]) / 1e6;
  const errors = rows.filter(r => r.bad[0] === "error").length, at = p => (ms.length ? (ms[Math.min(ms.length - 1, Math.floor(ms.length * p))] / 1000).toFixed(1) : "–");
  console.log(`\n== ${ai.name} ==`);
  for (const role of new Set(rows.map(r => r.role))) {
    const mine = rows.filter(r => r.role === role);
    console.log(`${role}: ${mine.filter(r => !r.bad.length).length} of ${mine.length} right`);
  }
  if (errors) console.log(`${errors} couldn't be asked`);
  const misses = rows.filter(r => r.bad.length);
  KINDS.forEach((k, i) => console.log(`  ${misses.filter(r => kind(r) === i).length} ${k}`));
  console.log(`Whole answer: ${at(0.5)} s usually, ${at(0.9)} s for the slow ones`);
  console.log(`Cost: $${cost.toFixed(3)} for ${rows.length} (${sum(0)} tokens in, ${sum(1)} out), about $${((cost / rows.length) * 4400).toFixed(2)} a month at 4,400 questions`);
  const seen = new Map();
  for (const r of misses) {
    const line = `[${r.role}] "${r.q}" ${KINDS[kind(r)]}: ${r.got ? r.bad.map(k => `${k}: ${JSON.stringify(r.got[k])}, should be ${JSON.stringify(r.want[k])}`).join("; ") : r.stop}`;
    seen.set(line, (seen.get(line) || 0) + 1);
  }
  for (const [line, n] of seen) console.log(`  ✗ ${n} of ${ai.times} ${line}`);
  if (errors === rows.length) broke = true;
}
process.exit(broke ? 1 : 0);
