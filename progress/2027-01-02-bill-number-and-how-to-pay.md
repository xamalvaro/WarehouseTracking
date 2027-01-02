# 2027-01-02: Bill number, due date and how to pay (website review, suggestion 6)

- Asked (Alvaro, 2027-01-01 Pacific): "lets go with your recommendation": build 6, keep 11 (one Space card) on hold until GK says which space cards they use.
- Done: a closed bill has a number, and the due date and how to pay typed once in Settings › Billing: on the customer's page, print, Check and send, the admin's closed bill and Excel. Check and send warns when either is missing or the due date has passed.
- Evidence: checks extended in `tests/unit/billing.test.js`, `tests/emulator.test.js`, `tests/e2e/bills.mjs` and `tests/demo.mjs`.
- Merge danger: **two-way door**. Two optional fields; older bills still show, with a number.
