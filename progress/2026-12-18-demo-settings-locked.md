# 2026-12-18: Demo settings locked for visitors (pre-sale)

- Asked (Alvaro, pre-sale checklist): on a demo copy, visitors can't change Settings › Company (name, logo, theme) or People.
- Done: `firestore.rules` refuses the demo's shared admin (`demo@example.com`, ADR 0026) any add, change or removal on the allowed list, and any change to the company's name, contact, logo or theme; Stored too long and What you track still save. On a demo copy Settings shows both cards locked ("Locked on the demo…"), their inputs and buttons disabled and People's rows without buttons. ADR 0026 and `docs/demo.md` updated (the next-morning check no longer renames the company).
- Evidence: rules **75/75** (one new check, shown failing without the rule change), demo **14/14** (the existing People check also asserts the lock), unit 210/210, format check. GK's e2e not run (the screen change is demo copies only).
- Merge danger: **two-way door** (rules and screen, demo copies only; the reset and Try the demo use the server, which the rules don't touch).
