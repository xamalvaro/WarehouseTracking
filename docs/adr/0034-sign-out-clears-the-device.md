# 0034: Sign out clears the device

Status: accepted (2027-01-01)

Context: every device keeps a copy of the database so the map works with no signal (ADR 0016). Signing out, switching account and being removed from People left it behind for whoever used the device next.

Decision: all three delete it, with what the person's work left in the browser (`src/signout.js`).
- Changes still waiting are sent first. Ones that can't be (no signal, or a minute passes) are counted and lost only on a second press, **Sign out and lose them**. Someone removed isn't asked: theirs would be refused.
- Firestore gives no count of waiting writes, so its list of them (`mutations`) is read. If a newer Firebase stores them another way, no number is said and the person is still asked. The browser test checks the number.
- A shipment or truck plan save the database hasn't answered stays on the device, under the person's id, until it is settled the next time they sign in (coding standard 45).
- A delete still waiting out its Undo is sent first. Other tabs of the map start again the moment one begins to sign out, because what is pressed on a tab whose database is being deleted is lost.
- The driver's page has its own copy and no sign-in, so it is left alone.

Consequences: the next sign-in on that device needs a signal and reads the whole map again (more database reads). Anything new that a person's work leaves in `localStorage` gets its key in `src/signout.js`, or it stays for the next person. Everything saved by name is listed in `tests/unit/device-saves.test.js`, which fails until something new has a line.
