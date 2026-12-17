// The allowed list on screen (SU:5a): Settings › People, for admins. No page, no Firebase: checking a typed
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

// Send invite (8A): an email the admin sends from their own email app (a mailto: link; the map sends nothing itself),
// with the map's address and how to sign in. o: { to, company, site, admin, customer, from }. customer: the customer
// a customer contact sees (Customer access); without it, a person on People (admin as ticked).
export function inviteLink(o) {
  const signIn =
    `Sign in with this email, ${o.to}:\n` +
    `- If it's a Google account, press Sign in with Google.\n` +
    `- If not, press "First time? Create a password", then open the link in the email it sends you.`;
  const subject = o.customer ? `See your goods stored at ${o.company}` : `You're on the ${o.company} warehouse map`;
  const what = o.customer
    ? `You can now see ${o.customer}'s goods stored at ${o.company} online: what's in the warehouse, how long each has been stored and what has shipped. You can also tick items and send a request for them.`
    : `I've added you to the ${o.company} warehouse map${o.admin ? " as an admin" : ""}.`;
  const body = `Hi,\n\n${what}\n\nOpen it here: ${o.site}\n\n${signIn}${o.from ? `\n\n${o.from}` : ""}`;
  // The address stays readable (some email apps don't turn %40 back into @); everything else is encoded.
  return `mailto:${encodeURIComponent(o.to).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
