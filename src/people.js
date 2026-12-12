// The allowed list on screen (SU:5a): Data and account › People, for admins. No page, no Firebase: checking a typed
// email and putting the list in order. The database rules (firestore.rules, /allowed) check the same email shape.
export const EMAIL_MAX = 254;
// The shape the rules accept: something@something.something, no spaces or slashes. Lower case is made here.
export const EMAIL_SHAPE = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/;

// An email as it's saved: spaces around it dropped, lower case (Firebase gives sign-in emails in lower case).
export const cleanEmail = s => String(s == null ? "" : s).trim().toLowerCase();

// Why a typed email can't be added, or "" when it can.
export function emailProblem(s) {
  const e = cleanEmail(s);
  if (!e) return "Type the person's email.";
  if (e.length > EMAIL_MAX) return "That email is too long.";
  if (!EMAIL_SHAPE.test(e)) return "That isn't an email address. It looks like jo@example.com.";
  return "";
}

// The list in order: you first, then admins, then workers, each A to Z. entries: [{ email, admin }].
export function peopleInOrder(entries, me) {
  const rank = p => (p.email === me ? 0 : p.admin ? 1 : 2);
  return entries.slice().sort((a, b) => rank(a) - rank(b) || (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
}

// The small line under each email: "Admin · You", "Admin", "Worker".
export const roleWords = (p, me) => (p.admin ? "Admin" : "Worker") + (p.email === me ? " · You" : "");
