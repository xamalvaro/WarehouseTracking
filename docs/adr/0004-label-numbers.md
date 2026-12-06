# 0004: Label numbers are handed out by the database, 20 at a time per phone
Status: accepted (Batch 3, 2026-12-05)
Context: Two labels must never share a code, but phones must be able to label items without signal.
Decision: `meta/seq` counts up (item labels from 5000, blank labels from 600000); rules only let it go up, by at most 1000. Each phone reserves 20 item numbers ahead. A phone that is offline with none left uses a random number from 400000–599999. Blank labels reserve their numbers at print time, which needs a connection. A label number becomes a code (`I-XXXX`) by a one-to-one mixing step.
Consequences: Easy: labelling offline; no duplicate printed labels. Hard: reserved numbers can go unused (gaps are fine); the offline fallback could, very rarely, collide; codes are 4 characters, so about one million labels in total.
