# 0001: Firebase for data, sign-in and hosting, with an allowed list
Status: accepted (in place before 2026-12)
Context: A small team needs a shared map on phones and computers, with no server to run and a free tier that fits a few thousand items.
Decision: Firestore holds the data, Google sign-in identifies people, Firebase Hosting serves the site. Only Google accounts listed in `allowed/{email}` can read or write anything; the database rules enforce it, not the page.
Consequences: Easy: no server, live updates, offline cache built in. Hard: all checks must live in `firestore.rules` (anything the page checks, someone can skip); no automatic backup on the free plan; adding a coworker means adding their exact email in the console.
