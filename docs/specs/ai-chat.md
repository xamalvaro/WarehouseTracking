# AI chat plan: "Where's my pallet?"

**Built for the demo, 2027-01-02** (ADR 0035), after Alvaro approved the mock-up with Ask as its own button. Where this plan and the ADR differ, the ADR is right.

The plan: teach the search box we have to understand questions first, without AI. Then add AI to that same box, on the demo only, as something to show buyers. Turn it on for a paying warehouse when one wants it.

## What we found

- **Our search fails on questions today.** It needs every typed word to match an item. Run through the search's own matching on a made-up item, "acme 4100" finds it, but "where is job 4100" and "pallets for acme" find nothing, because of "where is" and "for".
- **Much of "Where's my pallet?" needs no AI.** Skipping words like "where", "is", "my" and "for" makes those questions work. It's free, instant, works with no signal and can't make anything up.
- **AI earns its place on harder questions**, such as "what has Acme had here over 90 days?" or "what left last week on job 4100?"
- **Bigger rivals have it.** [Extensiv AI](https://www.extensiv.com/extensiv-ai) answers questions about live stock, and its warehouses' customers can use it. [Made4net](https://www.supplychain247.com/article/made4net-warehouse-management-software-ai-search/global_logistics) announced AI search on December 17, 2026.

## How it would work

1. Beside the search box is a button: a magnifying glass with a star (Alvaro, 2027-01-02). It opens the Ask panel, with its own box to type a question in.
2. The search box stays as it is and never uses AI.
3. The person taps **Ask**. Our server sends the AI the question and the list of things it may look up, but no items.
4. The AI returns a lookup, such as "customer Acme, stored over 90 days". It never writes the answer.
5. The app runs that lookup on the items already on that person's screen or phone, and shows the real items in the Ask panel.
6. Above them it says what it understood: "Acme · over 90 days". A wrong guess is easy to see and fix.

This one choice settles the main risks:

- **Made-up answers:** the AI can misread a question, but it can't invent a pallet. No match says "Nothing found".
- **Privacy:** a customer's page only ever holds that customer's own items, so a trick question can't reach anyone else's.
- **Changes:** it can only look things up. It can't move, ship or edit.
- **Cost:** sending a question is tiny. Sending the whole warehouse each time is not.

With no signal, or if the AI is down, the normal search still works.

## What it costs to run

These are estimates from assumed sizes: 1,500 tokens (pieces of words) in and 300 out per question. We'd measure real ones on the demo. Prices are from [OpenAI](https://developers.openai.com/docs/models/gpt-6.2-sol) and [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), checked 2027-01-01. Thinking counts as tokens out, so the real cost could be higher.

| Way of doing it | Per 1,000 questions | A busy warehouse, 4,400 questions a month |
| --- | --- | --- |
| GPT-6.2 Sol or Claude Sonnet 5.6, question only (recommended) | about $6 | about $26 |
| Claude Haiku 5.5, the cheapest Claude, sending 3,000 items every time | about $90 | about $400 |

- It needs its own pay-as-you-go API account. A ChatGPT or Claude subscription can't power it.
- Each person and each copy gets a daily limit, and the API account gets a monthly spending limit. The demo needs this most, because anyone can open it.

## When it isn't sure

**Decided by Alvaro on 2027-01-02: use Claude Haiku 5.5, and when it isn't sure, point to a page instead of showing a guess.** [See the mock-up](https://claude.ai/artifact/QCnBU9Ux5EgmhWdMRMuLra).

The AI sorts each question into one of four kinds: items, another page, can't do that, or not sure. Only the first shows items.

Tested with 186 made-up questions, 18 of them vague ("where is it", "the big one"), each asked 3 times:

- It never guessed at a vague question, never showed the wrong items, and made nothing up.
- 541 of 558 answers were right. Of the other 17, 14 said "not sure" to a clear question, mostly ones no page answers, such as "what are your hours". 3 left out the page.
- Asking it two separate yes/no questions ("can't answer?" and "not sure?") worked much worse, so the build must use the one choice of four.

Usually 0.8 seconds, and about $1 a month for 4,400 questions. The questions are in `tests/ask/`.

## Test across the whole app

**Run on 2027-01-02: Claude Haiku 5.5 read every question about items correctly, and made nothing up.** 168 made-up questions from workers, admins and customers, each asked 3 times.

| Questions about | How many | Haiku, after clearer instructions |
| --- | --- | --- |
| Items: where, how long, on hold, damaged, shipped | 89, asked 267 times | all right |
| Anything else: bills, trucks, requests, space, help | 79, asked 237 times | 206 right; 21 said "can't answer" but named no page or the wrong one; 10 showed items that don't answer the question |

On the first try Haiku got 85% of the 78 new role questions right, against 94% for Claude Sonnet 5.6 and 92% for GPT-6.2 Sol. Its real mistakes were a date read as next month and "who shipped it" looked up in what's still here. Clearer instructions and a date check in the app fixed both. Another 22 questions written before that run, and not used to adjust anything, all came out right. Sonnet and GPT weren't asked again with the clearer instructions.

**Now recommended: Claude Haiku 5.5, low**, at about $1 a month for 4,400 questions. Its mistakes left are unhelpful, not false: the app only ever shows real records.

What Ask can answer:

- **As planned:** items by customer, job, PO, label, type, place, days stored, hold, damage, no spot yet; what shipped, when and from which dock.
- **By pointing to the right page (a small addition to this plan):** bills, truck plans and drivers, customer requests, packing slips, free space, today's activity, counts, the pick list, help. The app opens a page only for someone allowed to see it.
- **Not recorded, so it must say so:** which truck an item left on (a shipping record keeps the dock, the date and who shipped it), whether a bill was paid.
- **Never:** changing, moving, shipping or sending anything.

## Test results

**Run on 2027-01-02: GPT-6.2 Sol and Claude Sonnet 5.6 both read all 68 questions correctly. Sonnet was a little faster, and GPT cost about half.** The questions are made up: 40 everyday ones and 28 harder ones, each asked once.

| AI | Right, of 68 | Usual time | Slow ones | Cost a month, 4,400 questions |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5.6, low | 68 | 1.0 seconds | 1.2 seconds | $16 |
| GPT-6.2 Sol, medium | 68 | 1.3 seconds | 2.2 seconds | $8 |
| Claude Haiku 5.5, low | 67 | 0.8 seconds | 1.6 seconds | $0.78 |
| GPT-6 Luna, low | 67 | 1.0 seconds | 1.5 seconds | $0.44 |
| GPT-6.1 Terra, low | 67 | 1.6 seconds | 2.0 seconds | $4 |

**Recommended after this first test: Claude Sonnet 5.6**, because Alvaro asked for good reasoning without slowness: it tied for most right and was faster than GPT-6.2 Sol. GPT-6.2 Sol is just as sound if cost matters more. These results replace the scores and estimates under "Which AI", which came from harder, general questions.

Times are from GitHub's computers to the AI and back, so a phone adds a little. Each run cost under $0.50.

## Which AI

**Before the test, the pick was GPT-6.2 Sol (OpenAI, the company behind ChatGPT) at medium effort, with Claude Sonnet 5.6 as the backup.** They cost the same and score about the same, and GPT starts answering in less than half the time. Checked 2027-01-01.

| Choice | Intelligence score | Starts answering | Estimated cost a month, busy warehouse | Catch |
| --- | --- | --- | --- | --- |
| **GPT-6.2 Sol, medium** | 48 | 2.7 seconds | $26 | None found that rules it out |
| GPT-6.2 Sol, low | 36 | 1.4 seconds | $26 | Less accurate |
| Claude Sonnet 5.6, low | 46 | 6.4 seconds | $26 | Slower |
| Claude Opus 5.6, low | 59 | 8.7 seconds | $53 | Slowest good one, and more than we need |
| Grok 5 (beta), low | 48 | 3.1 seconds | $11, then $21 after the promotion | Only open to selected enterprise teams |
| Grok 4.7, low | 28 | 13.4 seconds | $21 | Slow and weaker |
| Gemini Helium, low | 25 | 2.9 seconds | $20 | Weaker for a similar price |
| DeepSeek V4.1 Flash, no thinking | 25 | 0.7 seconds | $1 to $2 | Weaker, and a Chinese company, which buyers may question |
| GPT-6 Luna, low | 9 | 1.9 seconds | $1.30 | Weakest |
| Claude Haiku 5.5, low | 17 | 6.0 seconds | $1.30 | Weak and not faster |
| Local: Qwen4 35B on our own computer | 24 at its highest effort | Depends on the computer | Computer from about $1,699, plus power | One more machine to keep running |

Scores and times are from Artificial Analysis ([OpenAI](https://artificialanalysis.ai/providers/openai), [Claude](https://artificialanalysis.ai/providers/anthropic), [Grok](https://artificialanalysis.ai/providers/xai), [Google](https://artificialanalysis.ai/providers/google), [DeepSeek](https://artificialanalysis.ai/providers/deepseek)). Its questions are harder than ours, so ours should be quicker. Mistral 5 is left out because only its slowest setting was tested there.

**Why not local:** the app lives on the web, so the computer would have to stay on and reachable all day, for every warehouse. It saves about $26 a month, scores about half as well, and becomes yours to fix when it stops. It makes sense only if a buyer refuses to let questions leave the building.

**Before choosing for good:** run the same 40 warehouse questions through GPT-6.2 Sol and Sonnet 5.6, and keep the one that reads more of them correctly. The server part is written so that changing the AI touches one file. The test is ready in `tests/ask/`: changing `tests/ask/run.txt` on this branch makes GitHub run it with the repository secrets `ASK_TEST_OPENAI_KEY` and `ASK_TEST_CLAUDE_KEY`. Its log is public, so it prints made-up questions only, never a key. Delete both secrets and keys after choosing; the app gets its own.

## Good cop and bad cop

| Good cop: we're doing this | Bad cop: we're not doing this |
| --- | --- |
| It can replace the "where is it?" calls and emails your boss's warehouse gets now. | Nobody has paid yet, and no warehouse has asked for AI. |
| It makes a strong demo moment, and rivals are advertising it. | A flashy demo that misreads one question hurts the sale. |
| There is nothing new to learn: it's the same search box. | Typing a question is slower than scanning a label, so floor workers won't use it. |
| It costs about $26 a month for a busy warehouse, and less for a quiet one. | The real cost is your time, one more account to run, and one more thing to support. |

**Verdict:** the bad cop wins on building all of it now. The good cop wins on step 1, which helps everyone for free, and on a small demo version if it helps you pitch.

## Steps

Each step is its own branch and pull request, and waits for your yes.

1. **Search understands questions (no AI).** Small. Covers the map, the customer's page and its Shipped tab.
2. **Mock-up of Ask.** Made 2027-01-02, waiting for Alvaro's yes. Pictures of the box, the "what I understood" line and "Nothing found", on a phone and a computer.
3. **Ask on the demo only.** Medium. The server part, the limits, and about 40 made-up test questions it must read correctly.
4. **Pitch with it.** Note what buyers ask, and whether they care.
5. **Turn it on for a real warehouse.** Only once one wants it. Try it on the Test copy first, and add the AI company to the privacy page and the service agreement.

A copy gets Ask only if its AI key is set, the same way emails work now. So merging the code changes nothing for GK or any client.

**Not included:** answers in sentences, moving or shipping by chat, a voice assistant (the phone keyboard's microphone already types for you), amounts from bills (Ask only opens the Bills page), and a chat bubble.

## Stop if

- Step 1 already answers what people really type.
- Ask reads fewer than 9 in 10 of the test questions correctly.
- Buyers see it in the demo and don't mention it.

## Questions for Alvaro

1. When to build the mock-up (step 2): now, or after the first pitches?
2. Later: is it included in the price, or an add-on?

Decided 2027-01-01: Alvaro wants it for customers, the office and floor workers. Step 1 goes to main on its own (PR 206); everything with AI stays on this branch.

## For whoever builds it

- Search today: `searchWords` and `matchesWords` in `src/model.js`, `search` in `src/app/items/search.js`, `src/customer.js`, `shippedMatches` in `src/shippedlist.js`.
- "Skip small words" must not drop a word that matches an item (a customer named "The Home Co", a label or job with "for"): try every word first, and skip only when that finds nothing.
- Server: one callable function in `functions/`, checking `allowed` or `customers` the way `reportError` does (ADR 0021), with the daily count kept the way `requestMail` is. The key is a secret declared only where set.
- The AI returns a fixed shape (words, customer, type, status, days stored, shipped between). The server checks it, and the app treats it as untrusted text.
- Customers never see racks or spots (ADR 0018). Their answers use only what their page already shows.
- Items older than what the device holds (shipped over 8 days ago on staff phones) go through the Shipped page's own search.
- Write an ADR when step 3 is approved. Keep tests lean: unit tests for step 1, one server test, and the question list run by hand because it costs money.
