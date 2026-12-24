// The database emulator's 400 answers that lose nothing, so a browser test's "no errors" check leaves them out.
// The emulator answers 400 to a phone closing its write stream (TYPE=terminate) when it has already dropped that stream;
// nothing is lost, the phone is leaving it anyway. It made "no page errors" checks fail now and then (BA:1 to PR 65).
export const CLOSED_STREAM = /Firestore\/Write\/channel\?[^ ]*TYPE=terminate/;
// A transaction (label numbers, meta/seq) is saved only if the document hasn't changed since the phone read it. When it
// has, the emulator answers 400 FAILED_PRECONDITION, or 409 ALREADY_EXISTS if the document was new, and the phone reads
// it again and takes the next numbers: nothing is lost and no number is given twice. Seen when two phones open at once
// (P5, ticket 3; billing wave 2A), and now and then with one phone: Chromium sent the same commit twice, 1.6 ms apart on
// two connections, so the first was saved and the page got the second's 400 (seen in the network traffic, 2026-12-24).
// Every other refused commit is still reported, by the browser tests' response listener.
export const COMMIT = /\/documents:commit/;
export const REFUSED = [400, 409];
export const RETRIED = (body, sent) => /FAILED_PRECONDITION|ALREADY_EXISTS/.test(body) && /"currentDocument"/.test(sent);
