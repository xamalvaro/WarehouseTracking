# 2027-01-01: Customer request status and emails (ticket 2, Q4, S5, part of Q14)
- Done: an accepted request says Shipped, or how many of how many have, once the customer's shipping copies from after it say so. At most 10 request emails per customer in 24 hours; the 10th says so. The customer page's "View only" is now "Customer page".
- Evidence: functions emulator test (12 requests, 10 emails, another customer's still sent) and browser checks, both seen failing first.
- Merge danger: two-way door. Wrong status words on the customer page, or a missed request email (the request stays on the pick list and in the morning summary).
- After publishing: nothing to do by hand.
