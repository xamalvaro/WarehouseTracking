// Email and password sign-in (SU:5b): the checks and words of the sign-in screen. No page, no Firebase, so it can be
// unit tested; src/main.js does the signing in. Emails are cleaned like the People card's (src/people.js): lower case,
// so "Jo.Park@Acme.com" signs in as the jo.park@acme.com an admin added.
import { cleanEmail, EMAIL_MAX, EMAIL_SHAPE } from "./people.js";

export const PASSWORD_MIN = 8;
// Firebase refuses passwords over 4096 characters; a person never types one that long.
export const PASSWORD_MAX = 4096;
// A password account's name, typed once on Create a password. "Moved by" shows it as "Jo P." (Sync.me()).
export const NAME_MAX = 60;

// Why a typed sign-in email can't be used, or "".
export function signInEmailProblem(s) {
  const e = cleanEmail(s);
  if (!e) return "Type your email.";
  if (e.length > EMAIL_MAX || !EMAIL_SHAPE.test(e)) return "That isn't an email address. It looks like jo@example.com.";
  return "";
}

// Why a new password can't be used, or "". Spaces count: a password is kept exactly as typed.
export function passwordProblem(p) {
  const s = String(p == null ? "" : p);
  if (!s) return "Type a password.";
  if ([...s].length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (s.length > PASSWORD_MAX) return "That password is too long.";
  return "";
}

// A typed name as it's saved: spaces around it dropped, runs of spaces made one.
export const cleanName = s => String(s == null ? "" : s).trim().replace(/\s+/g, " ");

// Why a typed name can't be used, or "".
export function nameProblem(s) {
  const n = cleanName(s);
  if (!n) return "Type your name. It shows on the moves you make.";
  if ([...n].length > NAME_MAX) return `Use at most ${NAME_MAX} characters.`;
  return "";
}

// A password account (or any account) whose email Firebase hasn't marked confirmed: the database refuses it everything
// (verified() in firestore.rules), so it sees Confirm your email instead of the map.
export const needsConfirming = user => !!user && user.emailVerified !== true;

// Has the account a Google sign-in? Switch account opens Google's chooser for those; a password account goes back to
// the sign-in screen instead.
export const hasGoogle = user => !!user && (user.providerData || []).some(p => p && p.providerId === "google.com");

// What to say when Firebase refuses a sign-in, a new password or a reset. step: "signIn", "google", "create", "reset", "confirm".
export function authWords(code, step, online = true) {
  if (!online || code === "auth/network-request-failed") return "You're offline. Signing in needs a connection.";
  switch (code) {
    // Wrong password, no such account, or a Google-only account: Firebase doesn't say which, on purpose.
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Try again, use Forgot password?, or Sign in with Google if that's how you signed in before.";
    case "auth/email-already-in-use":
      return "This email already has a password or a Google sign-in. Sign in instead, or use Forgot password?";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "That isn't an email address. It looks like jo@example.com.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "That password is too easy to guess. Try a longer one.";
    case "auth/too-many-requests":
      return "Too many tries from this phone. Wait a few minutes, then try again.";
    case "auth/user-disabled":
      return "This sign-in has been switched off. Ask your office.";
    // Sign in with Google for an email that has a password and isn't a Google address: sign in with the password.
    case "auth/account-exists-with-different-credential":
      return "This email signs in with a password. Use it below, or Forgot password?";
    case "auth/popup-blocked":
      return "The Google window was blocked. Allow pop-ups for this site, then try again.";
    case "auth/operation-not-allowed":
      return "Signing in with an email and password isn't switched on for this map yet. Ask your office, or sign in with Google.";
    default:
      return step === "create" ? "Couldn't create the password. Try again." : step === "reset" ? "Couldn't send the link. Try again."
        : step === "confirm" ? "Couldn't send the email. Try again in a minute." : step === "google" ? "Couldn't sign in with Google. Try again." : "Couldn't sign in. Try again.";
  }
}
