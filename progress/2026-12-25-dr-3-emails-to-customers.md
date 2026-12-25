# 2026-12-25: DR:3, emails to customers and their Shipped tab
- Asked (Alvaro, 2026-12-24): tell the customer too once a drop-off is done. "Approve, start ticked" on the picture in the project files (`driver-dropoff/mockup-step-3.png`). Brief `docs/briefs/driver-dropoff-wave-3.md`.
- Done: each contact of a customer whose items were dropped off gets an email about their own items, 90 seconds after the press. Staff marking the stop not done after that sends them a correction, and the question says so first. **Email them drop-offs** on each contact in Settings › Customer access, ticked from the start. The customer's Shipped tab says when a shipment was dropped off. The company's email says who was told and who to call.
- Saved data: `customers/{email}.emailDrops`, `drops` on a customer's shipment copies, `customers` and `ships` in a trip's `staff/told` (ADRs 0025, 0032).
- Chosen:
  1. Whose an item is comes from the map when the drop-off is emailed, not from the trip as it was sent: an item put under the right customer since is never told to the wrong one.
  2. Contacts are kept as hashes in `staff/told`: workers can read it, and only admins may see who the contacts are.
  3. The correction also goes to a contact unticked since they were told, if they still have access.
  4. Items with no customer are counted in the company's email, since nobody is told about them.
  5. Told by Resend to slow down, an email is tried again, 5 times at most.
  6. A correction waits 10 seconds, so it can't arrive before the email it corrects.
- Reviews in fresh contexts: no way for a customer to be told of another's items by the map as it stands. Fixed from them: an item whose job was put right too was sent with the old job; a deleted item was still told to its old customer; trouble telling a customer could stop the company's email; a correction could come first, or miss someone whose email had an unclear result. What was left is in ADR 0032.
- Evidence: see the pull request.
- Not tested: a real email, and the 90 seconds on Google's servers (the emulator waits 3).
- Merge danger: real customers get emails from then on, on every copy with email set up, but only once a trip is sent and its driver presses. The rules must be published with the app.
