// Ask (ADR 0035): one question, read by Claude Haiku, comes back as a lookup (src/ask.js). Nothing about the warehouse
// is sent with it, and neither the question nor the answer is kept or logged.
import Anthropic from "@anthropic-ai/sdk";
import { ASK_MAX, ASK_SCHEMA, askPrompt, cleanLookup, dayOf } from "./shared/ask.js";

// Questions in one day (UTC) for the whole copy, and for one person. At about $0.00025 each, a copy's whole day is
// about 13 cents; were every answer as long as max_tokens lets it be, and asked twice, well under $1. A demo copy's visitors share one sign-in, so there only the whole copy's limit counts.
export const ASK_COPY_MAX = 500,
  ASK_PERSON_MAX = 100;

// Counts this question before it is asked: false when the day's are used. askCount/today: { day, n, by: { uid: n } }.
// firestore.rules names no such collection, so only this server part reads or writes it.
export const claimQuestion = (db, uid, { now = Date.now(), perPerson = true } = {}) =>
  db.runTransaction(async tx => {
    const ref = db.doc("askCount/today"),
      day = new Date(now).toISOString().slice(0, 10),
      was = (await tx.get(ref)).data(),
      c = was && was.day === day ? was : { day, n: 0, by: {} },
      mine = (c.by && c.by[uid]) || 0;
    if (c.n >= ASK_COPY_MAX || (perPerson && mine >= ASK_PERSON_MAX)) return false;
    tx.set(ref, { day, n: c.n + 1, by: { ...c.by, [uid]: mine + 1 } });
    return true;
  });

// The question and the asker's own date, or null when it isn't a question. Their date can be a day either side of the
// server's (time zones); anything else is the server's.
export function cleanQuestion(data, now = Date.now()) {
  const q = typeof data?.q === "string" ? data.q.replace(/\s+/g, " ").trim() : "";
  if (!q || q.length > ASK_MAX) return null;
  const near = [-1, 0, 1].map(d => new Date(now + d * 864e5).toISOString().slice(0, 10));
  return { q, today: near.includes(data.today) ? data.today : dayOf(now) };
}

export async function askAI({ key, q, today, baseURL }) {
  const ai = new Anthropic({ apiKey: key, timeout: 15000, maxRetries: 1, ...(baseURL ? { baseURL } : {}) });
  const r = await ai.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 1500,
    system: askPrompt(today),
    messages: [{ role: "user", content: q }],
    output_config: { effort: "low", format: { type: "json_schema", schema: ASK_SCHEMA } },
  });
  // Cut short, refused or out of shape: not sure, never half an answer.
  let raw = null;
  if (r.stop_reason === "end_turn")
    try { raw = JSON.parse(r.content.filter(b => b.type === "text").map(b => b.text).join("")); } catch (e) { /* not sure */ }
  return cleanLookup(raw, today);
}
