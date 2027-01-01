# AI chat plan: "Where's my pallet?"

**Draft, 2027-01-01. Nothing is approved to build.** Alvaro asked to plan an AI on the website, on its own branch.

The plan: teach the search box we have to understand questions first, without AI. Then add AI to that same box, on the demo only, as something to show buyers. Turn it on for a paying warehouse when one wants it.

## What we found

- **Our search fails on questions today.** It needs every typed word to match an item. Run through the search's own matching on a made-up item, "acme 4100" finds it, but "where is job 4100" and "pallets for acme" find nothing, because of "where is" and "for".
- **Much of "Where's my pallet?" needs no AI.** Skipping words like "where", "is", "my" and "for" makes those questions work. It's free, instant, works with no signal and can't make anything up.
- **AI earns its place on harder questions**, such as "what has Acme had here over 90 days?" or "what left last week on job 4100?"
- **Bigger rivals have it.** [Extensiv AI](https://www.extensiv.com/extensiv-ai) answers questions about live stock, and its warehouses' customers can use it. [Made4net](https://www.supplychain247.com/article/made4net-warehouse-management-software-ai-search/global_logistics) announced AI search on December 17, 2026.

## How it would work

1. Someone types a question in the search box. There is no new chat screen to learn.
2. The normal search tries first. If it finds the answer, AI is never used.
3. Otherwise the person taps **Ask**. Our server sends the AI the question and the list of things it may look up, but no items.
4. The AI returns a lookup, such as "customer Acme, stored over 90 days". It never writes the answer.
5. The app runs that lookup on the items already on that person's screen or phone, and shows the real items.
6. Above them it says what it understood: "Acme · over 90 days". A wrong guess is easy to see and fix.

This one choice settles the main risks:

- **Made-up answers:** the AI can misread a question, but it can't invent a pallet. No match says "Nothing found".
- **Privacy:** a customer's page only ever holds that customer's own items, so a trick question can't reach anyone else's.
- **Changes:** it can only look things up. It can't move, ship or edit.
- **Cost:** sending a question is tiny. Sending the whole warehouse each time is not.

With no signal, or if the AI is down, the normal search still works.

## What it costs to run

These are estimates from assumed sizes: 1,500 tokens (pieces of words) in and 300 out per question. We'd measure real ones on the demo. Prices are from [Anthropic's price page](https://platform.claude.com/docs/en/about-claude/pricing), checked 2027-01-01.

| Way of doing it | Per 1,000 questions | A busy warehouse, 4,400 questions a month |
| --- | --- | --- |
| Claude Haiku 5.5, question only | about $0.30 | about $1.30 |
| Claude Sonnet 5.6, question only (recommended) | about $6 | about $26 |
| Claude Haiku 5.5, sending 3,000 items every time | about $90 | about $400 |

- It needs its own pay-as-you-go API account. A Claude subscription can't power it.
- Use Sonnet at its low effort setting. In [Artificial Analysis tests](https://artificialanalysis.ai/models/comparisons/claude-haiku-5-5-vs-claude-sonnet-5-6), it scored 46 for intelligence against 17 for Haiku at low effort, and started answering in about the same time (6.4 and 6.0 seconds). Those tests use harder prompts than ours, so we time both on our own questions before choosing for good.
- Each person and each copy gets a daily limit, and the API account gets a monthly spending limit. The demo needs this most, because anyone can open it.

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
2. **Mock-up of Ask.** Pictures of the box, the "what I understood" line and "Nothing found", on a phone and a computer.
3. **Ask on the demo only.** Medium. The server part, the limits, and about 40 made-up test questions it must read correctly.
4. **Pitch with it.** Note what buyers ask, and whether they care.
5. **Turn it on for a real warehouse.** Only once one wants it. Try it on the Test copy first, and add the AI company to the privacy page and the service agreement.

A copy gets Ask only if its AI key is set, the same way emails work now. So merging the code changes nothing for GK or any client.

**Not included:** answers in sentences, moving or shipping by chat, a voice assistant (the phone keyboard's microphone already types for you), questions about bills, and a chat bubble.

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
