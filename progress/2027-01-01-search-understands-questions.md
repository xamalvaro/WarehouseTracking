# 2027-01-01: Search understands questions

- Asked (Alvaro, from planning the AI chat): "where is job 4100" found nothing, because every word typed had to match. No AI in this: the AI plan stays on its own branch.
- Done: the map's search, the customer page's list and both Shipped lists try the words as typed first, as before. Only when that finds nothing do they try again without the words that only ask ("where", "is", "for", `askedWords` in `src/model.js`). Words that change the answer ("not", "over 90 days") stay, so those still find nothing. "Where is my stuff?" finds nothing rather than everything. The customer's list now also finds words in any order ("pallet ridgeview"), and Shipped finds "job 4100".
- Evidence: unit tests for the words, for Shipped, and that a question never searches who shipped for a customer; browser checks that type a question on the map and on a customer's page (another customer's job still finds nothing).
- Review (fresh context): five findings fixed before merging. Single letters match only what is saved; something that shipped lately and matches as typed is still listed first; "PO 4100" never finds job 4100; "#4100" works; "on hold" stays whole.
- Merge danger: **two-way door**, blast radius the search boxes, and only for searches that found nothing before. Nothing saved changes.
