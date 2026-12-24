// The database emulator's 400 answers that lose nothing, so a browser test's "no errors" check leaves them out.
// The emulator answers 400 to a phone closing its write stream (TYPE=terminate) when it has already dropped that stream;
// nothing is lost, the phone is leaving it anyway. It made "no page errors" checks fail now and then (BA:1 to PR 65).
export const CLOSED_STREAM = /Firestore\/Write\/channel\?[^ ]*TYPE=terminate/;
// A transaction (label numbers, meta/seq) sent while another phone's changed the same document is answered 400
// FAILED_PRECONDITION (its currentDocument no longer matches) and the phone runs it again: nothing is refused or lost.
// Two phones opening at once both reserve label numbers, so "no page errors" failed now and then (P5, ticket 3; found
// 2026-12-18, billing wave 2A). Every other 400 on a commit is still reported, by the response listener below.
export const COMMIT = /\/documents:commit/;
export const RETRIED = (body, sent) => /FAILED_PRECONDITION/.test(body) && /"currentDocument"/.test(sent);
