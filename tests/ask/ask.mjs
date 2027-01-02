// Asks each AI the questions and says how many each read correctly, how fast, and what it cost.
// node ask.mjs          asks for real (keys: ASK_TEST_OPENAI_KEY, ASK_TEST_CLAUDE_KEY; an AI with no key is skipped)
// node ask.mjs --dry    checks the questions and the scoring, asks nobody and costs nothing
import { QUESTIONS as EVERYDAY, HARDER, EMPTY, TODAY } from "./questions.mjs";

const QUESTIONS = [...EVERYDAY, ...HARDER];

const orNull = s => ({ anyOf: [s, { type: "null" }] });
const pick = (...xs) => orNull({ type: "string", enum: xs });
const PROPS = {
  cannot: { type: "boolean" },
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

- cannot: true when it isn't a lookup of items (it asks to change, move, ship or delete something, or is about bills, prices or anything else). Then leave every other field empty: [], null, "here", false.
- find: each customer, job, PO, label or jobsite named, as typed, without words like "job", "PO" or "label". [] when none is named. Never guess one.
- type: the kind of item, only when asked for.
- place: an aisle, rack, shelf, floor storage or dock, in English lowercase like "aisle c", "rack 4", "floor a".
- list: "shipped" when it asks about what shipped, left or went out, including whether something has. Otherwise "here".
- only: "hold" for on hold, "damaged" for damaged on arrival, "needs_spot" for not put away yet.
- over_days: stored longer than this many days. under_days: came in within this many days. Only when the question asks to filter by it, not when someone mentions in passing how long it has been.
- shipped_from, shipped_to: the first and last day asked about, as YYYY-MM-DD. "Since" a day ends today. null when no day or period is given.
- longest_first: true when it asks for the oldest or what has been here longest.`;

// ---- scoring: every field must be right; names are compared without capitals, punctuation or order ----
const plain = s => String(s).toLowerCase().replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const names = xs => (Array.isArray(xs) ? xs : []).flatMap(x => plain(x).split(" ")).filter(w => w && !["job", "po", "label"].includes(w)).sort().join(" ");
export function wrong(got, want) {
  if (!got || typeof got !== "object") return ["no answer"];
  if (want.cannot || got.cannot) return want.cannot === got.cannot ? [] : ["cannot"];
  return Object.keys(EMPTY).filter(k =>
    k === "find" ? names(got.find) !== names(want.find) : k === "place" ? plain(got.place ?? "") !== plain(want.place ?? "") : got[k] !== want[k]);
}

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
const AIS = [
  gpt("GPT-6.2 Sol, medium", "gpt-6.2-sol", "medium", [2, 10]),
  claude("Claude Sonnet 5.6, low", "claude-sonnet-5-6", "low", [2, 10]),
  gpt("GPT-6.1 Terra, low", "gpt-6.1-terra", "low", [1, 5]),
  gpt("GPT-6 Luna, low", "gpt-6-luna", "low", [0.1, 0.5]),
  claude("Claude Haiku 5.5, low", "claude-haiku-5-5", "low", [0.1, 0.5]),
];

function checkQuestions() {
  if (new Set(QUESTIONS.map(x => x.q)).size !== QUESTIONS.length) throw new Error("A question is there twice.");
  for (const { q, want } of QUESTIONS) {
    const bad = Object.keys(want).filter(k => !(k in PROPS));
    if (bad.length || wrong(want, want).length) throw new Error(`Check the answer to "${q}"`);
    const other = { ...want, cannot: !want.cannot }, more = { ...want, find: [...want.find, "zzz"] };
    if (!wrong(other, want).length || (!want.cannot && !wrong(more, want).length)) throw new Error(`The scoring can't fail "${q}"`);
  }
}

async function run(ai) {
  const ask = await ai.open(), rows = [], left = [...QUESTIONS];
  const worker = async () => {
    for (let x; (x = left.shift()); ) {
      const t = Date.now();
      try {
        const r = await ask(x.q);
        let got = null;
        try { got = JSON.parse(r.text); } catch { /* counted as no answer */ }
        rows.push({ ...x, got, stop: r.stop, use: r.use, ms: Date.now() - t, bad: wrong(got, x.want) });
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
  const right = L => `${rows.filter(r => !r.bad.length && L.some(x => x.q === r.q)).length} of ${L.length}`;
  console.log(`Right: everyday ${right(EVERYDAY)}, harder ${right(HARDER)}${errors ? ` (${errors} couldn't be asked)` : ""}`);
  console.log(`Whole answer: ${at(0.5)} s usually, ${at(0.9)} s for the slow ones`);
  console.log(`Cost: $${cost.toFixed(3)} for ${rows.length} (${sum(0)} tokens in, ${sum(1)} out), about $${((cost / rows.length) * 4400).toFixed(2)} a month at 4,400 questions`);
  for (const r of rows.filter(r => r.bad.length))
    console.log(`  ✗ "${r.q}" ${r.got ? r.bad.map(k => `${k}: ${JSON.stringify(r.got[k])}, should be ${JSON.stringify(r.want[k])}`).join("; ") : `no answer (${r.stop})`}`);
  if (errors === rows.length) broke = true;
}
process.exit(broke ? 1 : 0);
