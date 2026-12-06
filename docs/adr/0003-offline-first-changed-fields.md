# 0003: Works offline; saves send only the fields that changed
Status: accepted (Batch 3, 2026-12-05)
Context: Signal in the warehouse is patchy, and several people may touch the same item.
Decision: Each phone keeps a copy of the data (Firestore's local cache) and queues changes while offline. A save compares the item with the last copy seen from the database and sends only the changed fields; removed fields are deleted. For the same field, the change that reaches the database last wins.
Consequences: Easy: scanning works with no signal; two people editing different fields of one item both keep their change. Hard: two people changing the same field offline can overwrite each other without a warning; any new field must follow `diffFields` in `src/model.js` (standards rule 5 and 7).
