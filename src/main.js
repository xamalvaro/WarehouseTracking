// Starts the app: sign-in, the allowed-list check, the database connection, then the map (app.js).
import "./style.css";
import { initializeApp, getApps } from "firebase/app";
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut,
  connectAuthEmulator, signInWithCredential, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, updateProfile, signInWithCustomToken,
  initializeAuth, inMemoryPersistence, browserPopupRedirectResolver
} from "firebase/auth";
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, CACHE_SIZE_UNLIMITED,
  doc, getDoc
} from "firebase/firestore";
import * as Sync from "./sync.js";
import { sendFirst, clearDevice, finishSignOut, FLAG } from "./signout.js";
import { useSaved } from "./floorplan.js";
import { COPY } from "./copy.js";
import { companyOf } from "./company.js";
import { cleanEmail } from "./people.js";
import { signInEmailProblem, passwordProblem, cleanName, nameProblem, needsConfirming, hasGoogle, authWords } from "./signin.js";
import { newsToShow, newsEntries } from "./whats-new.js";
import { errorReport, sameError, KEEP_MAX, VISIT_MAX } from "./errors.js";
const WHATS_NEW = newsEntries(import.meta.glob("./whats-new/*.json", { eager: true, import: "default" }));

// Test builds (npm run build:emu) talk to the Firebase emulators on this computer, never to the live project.
const EMU = import.meta.env.VITE_EMULATORS === "1";
// src/firebase.js holds your project's settings and is never committed. See src/firebase.example.js.
const settings = Object.values(import.meta.glob("./firebase.js", { eager: true }))[0];
const $ = id => document.getElementById(id);

function firebaseApp() {
  if (EMU) return initializeApp({ projectId: "demo-warehouse", apiKey: "fake-key", authDomain: "localhost" });
  if (getApps().length) return getApps()[0];            // an older firebase.js that starts Firebase itself
  if (settings && settings.firebaseConfig) return initializeApp(settings.firebaseConfig);
  return null;
}

// The screen over the map until it opens. opts.view: "signin" (Google, email and password), "create" (Create a password),
// "forgot" (Forgot password?) or "verify" (Confirm your email), SU:5b; opts.signOut: Use a different account.
const VIEWS = { signin: "gSignIn", create: "gCreate", forgot: "gForgot", verify: "gVerify" };
// What the sign-in screen says. A demo copy (9C) offers Try the demo first.
const SIGN_IN_WORDS = COPY.demo ? "See where every pallet is, move it with two scans, and let customers look up their own stock." : "Sign in with the account your office added to the map.";
let shownView = "";
function gate(title, msg, opts = {}) {
  $("gate").hidden = false; document.body.classList.add("locked");
  $("gateTitle").textContent = title; $("gateMsg").textContent = msg;
  const view = opts.view || (opts.signIn ? "signin" : "");
  for (const [k, id] of Object.entries(VIEWS)) $(id).hidden = k !== view;
  if (view !== shownView) for (const id of ["gSignInMsg", "gCreateMsg", "gForgotMsg", "gVerifyMsg", "gDemoMsg"]) say(id, "");
  shownView = view;
  $("gateOut").hidden = !opts.signOut;
  $("gLeave").hidden = true;
}
// The demo folds staff sign-in away (demoButton); everywhere else it is always open.
function openStaff() { $("gStaffShow").hidden = true; $("gStaff").hidden = false; }
// A line under a sign-in form: bad (red) or not.
function say(id, text, bad = true) { const m = $(id); m.textContent = text; m.classList.toggle("bad", bad); m.classList.toggle("ok", !bad && !!text); }
function openUp() { $("gate").hidden = true; document.body.classList.remove("locked"); }
// While signing out, nothing behind the gate can be pressed, typed into or scanned at.
const behind = on => { for (const el of document.body.children) if (el.id !== "gate" && el.tagName !== "SCRIPT") el.inert = on; };

const cfg = settings && settings.firebaseConfig;
const FIX = "Open src/firebase.js, paste the settings from Firebase console > Project settings > Your apps > Web app (apiKey starts with AIza), then run npm run build and npx firebase deploy again.";
if (!EMU && !getApps().length && !cfg) gate("Settings missing", "src/firebase.js is missing. Copy src/firebase.example.js to src/firebase.js. " + FIX);
else if (!EMU && cfg && !/^AIza/.test(cfg.apiKey || "")) gate("Settings incomplete", "The Firebase apiKey in src/firebase.js is empty or isn't a Firebase key. " + FIX);
else {
  try { boot(firebaseApp()); }
  catch (e) {
    const bad = e && /invalid-api-key|api-key/.test(e.code || e.message || "");
    gate(bad ? "Settings incorrect" : "Couldn't start", bad ? "Firebase didn't accept the apiKey in src/firebase.js. " + FIX : (e && e.message) || "Reload to try again.");
  }
}

function boot(app) {
  const auth = getAuth(app);
  reportErrors(app, auth);
  let db, keepsCopy = false;
  // Keeps a copy of the map on this phone, so it opens and works without signal. Never trimmed by size: catch-up sync
  // (ADR 0016) reads the warehouse from it and asks the database only for what changed.
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED }) });
    keepsCopy = true;
  }
  catch (e) { db = getFirestore(app); }
  if (EMU) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    // The first-time tour (src/tour.js) is marked seen first, so it doesn't cover what a check taps; { tour: true } leaves it due.
    window.__testSignIn = (email, name, o = {}) => {
      if (!o.tour) localStorage.setItem("wm-tour:" + email.toLowerCase(), "admin");
      return signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name })));
    };
  }
  $("gateBtn").addEventListener("click", async () => {
    const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(auth, p); }
    catch (e) {
      if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment")) return signInWithRedirect(auth, p);
      if (e && e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request")
        { gate("Couldn't sign in", "Sign in with the account your office added to the map.", { signIn: true }); say("gSignInMsg", authWords(e && e.code, "google", navigator.onLine)); }
    }
  });
  $("gateOut").addEventListener("click", () => signOut(auth));
  if (COPY.demo) demoButton(app, auth);

  let started = false, startedUid = "", refusing = false, leaving = false, onCustomerPage = false;
  // Not on the allowed list (or taken off it): sign out and show the "not authorized" page.
  // had: this browser may hold a copy of the map (or of their page) from when they could use it.
  async function refuse(email, had) {
    if (refusing) return; // the lists and the allowed list can each say so
    refusing = true;
    gate("Not authorized", "This account isn't on the map's allowed list.");
    try { sessionStorage.setItem("wm-refused", email || ""); } catch (x) { /* private mode */ }
    // The company's name for that page (SU:2b): anyone signed in may read it, strangers too. Read here, like the floor
    // plan below, because the map (and src/sync.js) never starts for them. 1.5 seconds at most, else the starting name.
    let co = null, t = 0;
    try { co = await Promise.race([getDoc(doc(db, "meta", "company")).then(s => s.data()), new Promise(r => { t = setTimeout(r, 1500); })]); } catch (x) { /* offline */ }
    clearTimeout(t);
    // And who to contact there (Settings › Company), or none.
    const c = companyOf(co, COPY.name);
    try { sessionStorage.setItem("wm-company", c.name); sessionStorage.setItem("wm-contact", c.contact); } catch (x) { /* private mode */ }
    const out = async () => { try { await signOut(auth); } catch (x) { /* already signed out */ } };
    const uid = auth.currentUser ? auth.currentUser.uid : "";
    // Removed from People: the copy goes before the page says so. What wasn't sent would be refused, so it goes too.
    if (had) {
      try { await Sync.close(); } catch (x) { /* never started */ }
      const done = await clearDevice(db, signingOut, { how: "removed", uid }, out, out);
      // It doesn't move on as if nothing were left behind.
      if (!done.gone) return gate("Not authorized", "This account isn't on the map's allowed list. The map saved on this device couldn't be removed: clear this site's data in the browser.");
    } else await out();
    location.replace("/not-authorized.html");
  }
  const signingOut = (title, msg) => gate(title, msg);
  // Had this account ever got in on this device? (wm-ok: the map, before wm-had was kept.)
  const hadCopy = uid => { try { return localStorage.getItem("wm-had-" + uid) === "1" || localStorage.getItem("wm-ok-" + uid) === "1"; } catch (x) { return false; } };
  const markCopy = uid => { try { localStorage.setItem("wm-had-" + uid, "1"); } catch (x) { /* private mode */ } };

  // Sign out and Switch account (ADR 0034). next: what changes the account once everything is sent or given up.
  async function leave(title, next) {
    if (leaving || refusing) return;
    // Nobody got in yet (no map, no customer page): there is nothing of theirs here.
    if (!started) return next();
    leaving = true;
    // A delete still waiting out its Undo goes now, so it is sent, or counted, with the rest.
    if (!onCustomerPage) (await import("./app/items/moves.js")).sendAllDeletes();
    const back = document.activeElement;
    behind(true);
    const ui = {
      title, screen: signingOut,
      buttons(which, onStay, onLose) {
        $("gLeave").hidden = false;
        $("gLose").hidden = which !== "ask";
        $("gStay").onclick = onStay;
        $("gLose").onclick = onLose;
        $("gStay").focus(); // Enter, from a hand or a scanner gun, is the safe answer
      }
    };
    const extra = onCustomerPage ? null : () => import("./app/truck/waiting.js").then(m => m.checkWaiting());
    const how = await sendFirst(ui, extra, EMU ? window.__sendWait : undefined);
    // Signed out or switched some other way while we waited: nothing here is this account's any more.
    if (auth.currentUser?.uid !== startedUid) return location.reload();
    if (how == null) { leaving = false; behind(false); openUp(); if (back && back.isConnected) back.focus(); return; }
    signingOut(title, "Clearing this device.");
    try { await Sync.close(); } catch (x) { /* stopped already */ }
    try {
      const done = await clearDevice(db, signingOut, { how, uid: startedUid }, next, () => signOut(auth));
      if (!done.switched) try { sessionStorage.setItem("wm-switch-failed", "1"); } catch (x) { /* private mode */ }
    } catch (x) { /* not even signing out worked: the page starts again, still signed in, and says so by showing the map */ }
    location.reload();
  }
  const leaveOut = () => leave("Signing out…", () => signOut(auth));
  // The account menu in the header: Switch account opens Google's account chooser straight from the tap
  // (a popup must come from a tap), on a sign-in of its own, so the map stays as it is until someone else is chosen and
  // what waits has been sent; if the chooser is blocked, sign out so the sign-in screen offers it.
  // A password account (SU:5b) goes back to the sign-in screen, where Google or another password can be chosen.
  let chooser = null; // made once someone is in, so the tap can open it at once
  function makeChooser() {
    if (chooser) return;
    if (EMU) window.__testChoose = async email => {
      const cred = GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: email.split("@")[0] }));
      return { user: (await signInWithCredential(chooser, cred)).user, cred };
    };
    chooser = initializeAuth(initializeApp(app.options, "switch"), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
    if (EMU) connectAuthEmulator(chooser, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest && e.target.closest("[data-acct]");
    if (!b) return;
    if (b.dataset.acct === "out" || !hasGoogle(auth.currentUser) || !chooser) return leaveOut();
    const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    let picked;
    // The browser test can't reach Google's chooser, so it stands in for it (test builds only).
    try { picked = await (EMU && window.__testChooser ? window.__testChooser() : signInWithPopup(chooser, p)); }
    catch (x) {
      const code = x && x.code;
      // Blocked: sign out, and the sign-in screen offers the chooser. Anything else leaves things as they are.
      if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") await leaveOut();
      else if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") alert(authWords(code, "google", navigator.onLine));
      return;
    }
    const cred = picked.cred || GoogleAuthProvider.credentialFromResult(picked), same = picked.user.uid === startedUid;
    await signOut(chooser);
    if (!same) await leave("Switching account…", () => signInWithCredential(auth, cred));
  });
  // Another tab is signing out: this one stops showing the map at once (its database is about to be deleted under it,
  // and what is pressed on it then is lost), and starts again to help finish.
  addEventListener("storage", e => { if (e.key === FLAG && e.newValue != null && started && !refusing) location.reload(); });
  // Started once nothing of a signed-out account is left here.
  finishSignOut(db, signingOut).then(() => {
    onAuthStateChanged(auth, async user => {
      // Signed out by refuse(), which goes to the not-authorized page, or by leave(), which reloads once the device is
      // clear: a reload here would race them.
      if (refusing || leaving) return;
      // Signed out, or switched to another account: start again with the new one.
      if (started) { if (!user || user.uid !== startedUid) location.reload(); return; }
      if (!user) {
        gate("Warehouse map", SIGN_IN_WORDS, { signIn: true });
        const once = k => { try { const v = sessionStorage.getItem(k) === "1"; sessionStorage.removeItem(k); return v; } catch (x) { return false; } };
        const left = once("wm-copy-left"), failed = once("wm-switch-failed");
        if (left || failed) openStaff();
        if (left) say("gSignInMsg", "Signed out, but the map saved on this device couldn't be removed. Clear this site's data in the browser.");
        else if (failed) say("gSignInMsg", "Couldn't switch account. Sign in again.");
        return;
      }
      enter(user);
    });
  });
  // Confirm your email (SU:5b): the database refuses an account whose email isn't confirmed, so it waits here. Pressing
  // I've confirmed it (or coming back to this tab) asks Firebase again and, once it's confirmed, gets a sign-in that
  // says so (the old one still says not confirmed) before checking the allowed list.
  enter.recheck = async (quiet) => {
    const u = auth.currentUser;
    if (!u || started || shownView !== "verify") return;
    try { await u.reload(); }
    catch (e) { if (!quiet) say("gVerifyMsg", authWords(e && e.code, "signIn", navigator.onLine)); return; }
    if (auth.currentUser !== u || started) return;
    if (!u.emailVerified) {
      if (!quiet) say("gVerifyMsg", "Not confirmed yet. Open the link in the email, then press I've confirmed it.");
      return;
    }
    try { await u.getIdToken(true); } catch (e) { if (!quiet) say("gVerifyMsg", authWords(e && e.code, "signIn", navigator.onLine)); return; }
    // Pressing I've confirmed it while coming back to the tab checks twice: the map starts once.
    if (started || auth.currentUser !== u) return;
    enter(u);
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") enter.recheck(true); });
  passwordScreens(auth, () => enter.recheck(false));
  let entering = null;
  function enter(user) {
    if (entering === user) return;
    entering = user;
    return check(user).finally(() => { if (entering === user) entering = null; });
  }
  // A customer contact's page (CV): their own items, read-only, from one document (src/customer.js). Signing out or
  // switching account starts again, as for the map.
  async function customerPage(user, link) {
    started = true;
    startedUid = user.uid;
    onCustomerPage = true;
    markCopy(user.uid);
    makeChooser();
    Sync.init(db, auth, user, { keepsCopy });
    gate("Loading…", "Getting what you have in the warehouse.");
    const C = await import("./customer.js");
    C.start({ email: cleanEmail(user.email), name: user.displayName || "", link, listen: Sync.listenView, readCompany: () => getDoc(doc(db, "meta", "company")).then(s => s.data()), fallbackName: COPY.name, listenRequests: Sync.listenRequests, sendRequest: Sync.sendRequest, listenShipped: Sync.listenShipped, ask: COPY.ask ? Sync.askServer : null, shipmentsBetween: Sync.shipmentsBetween, listenMyBills: Sync.listenMyBills, buy: COPY.demo ? $("gDemoBuy").href : "" });
    openUp();
    showNews("customer", false);
    if (EMU) window.__customer = { ready: true };
  }
  async function check(user) {
    if (started) return;
    if (needsConfirming(user)) {
      const first = shownView !== "verify";
      gate("Confirm your email", "", { view: "verify" });
      const m = $("gateMsg");
      m.append("We sent a link to ", Object.assign(document.createElement("b"), { textContent: user.email || "your email" }),
        ". Open it on this phone or any other, then come back here. Check spam if it isn't there in a minute.");
      // The cursor moves off the form that was just hidden (a screen reader then reads this screen). A page opened or
      // reloaded after the link was opened asks Firebase once, quietly, so it doesn't wait for I've confirmed it.
      if (first) { $("gConfirmed").focus(); enter.recheck(true); }
      return;
    }
    // A name typed on Create a password that couldn't be saved then (connection lost): saved now, before the map starts.
    let pending = ""; try { pending = sessionStorage.getItem("wm-name-" + user.uid) || ""; } catch (x) { /* private mode */ }
    if (pending && !(user.displayName || "").trim()) { try { await updateProfile(user, { displayName: pending }); } catch (x) { /* "Moved by" uses the email's first part */ } }
    if (pending) try { sessionStorage.removeItem("wm-name-" + user.uid); } catch (x) { /* ignore */ }
    gate("Checking access…", "Signed in as " + (user.email || "you") + ".");
    const okKey = "wm-ok-" + user.uid;
    let knownPhone = false; try { knownPhone = localStorage.getItem(okKey) === "1"; } catch (x) { /* private mode */ }
    let layout = null;
    try {
      // Reading the floor plan doubles as the allowed-list check: the rules refuse anyone not on the list.
      const s = await getDoc(doc(db, "meta", "layout"));
      layout = s.exists() ? s.data() : null;
      try { localStorage.setItem(okKey, "1"); } catch (e) { /* private mode */ }
    } catch (e) {
      if (e && e.code === "permission-denied") {
        const had = hadCopy(user.uid);
        if (had) markCopy(user.uid); // kept if the signal drops before we know whether they are a customer
        try { localStorage.removeItem(okKey); } catch (x) { /* ignore */ }
        // Not on the allowed list: a customer contact (CV, ADR 0018) gets their customer's page instead of the map.
        let link = null, asked = false;
        try { Sync.init(db, auth, user, { keepsCopy }); link = await Sync.customerLink(cleanEmail(user.email)); asked = true; } catch (x) { /* not a customer, or offline */ }
        if (link && link.view) return customerPage(user, link);
        // Only when the database answered: a copy is never deleted on a guess.
        return refuse(user.email, asked && had);
      }
      // Offline: let in someone who has opened the map on this phone before.
      let ok = false; try { ok = localStorage.getItem(okKey) === "1"; } catch (x) { /* ignore */ }
      if (!ok) return gate("No connection", "This phone hasn't opened the map before. Connect to Wi-Fi or data once, then reload.", { signOut: true });
    }
    started = true;
    startedUid = user.uid;
    markCopy(user.uid);
    makeChooser();
    useSaved(layout);
    gate("Loading the map…", "Getting the latest from the warehouse.");
    Sync.init(db, auth, user, { keepsCopy });
    const App = await import("./app.js");
    // A refusal only counts while this same account is still signed in (signing out also cuts reading off).
    const L = Sync.listen(App.fromServer, s => {
      if (!s.refused) return showNet(s);
      if (auth.currentUser && auth.currentUser.uid === user.uid) refuse(user.email, true);
    });
    await Promise.race([L.firstIn, new Promise(r => setTimeout(r, 8000))]);
    App.account(Sync.me(), user.email || "");
    const onBills = location.hash === "#bills"; // the demo's Billing button: its card waits for the next visit
    App.start();
    openUp();
    showNews("map", knownPhone);
    if (COPY.demo && !onBills) showDemoCard(App);
    if (EMU) window.__app = { ready: true, peek: App._peek, lists: App._lists, uid: () => Sync.uid(), v3d: App._v3d, truck3d: App._truck3d };
    if (navigator.onLine) {
      Sync.cleanup().catch(() => {});
    }
    if (settings && settings.firebaseConfig && settings.firebaseConfig.measurementId && !EMU)
      import("firebase/analytics").then(({ isSupported, getAnalytics }) => isSupported().then(ok => ok && getAnalytics(app))).catch(() => {});
  }
}

// ---- email and password (SU:5b): Sign in, Create a password, Forgot password?, Confirm your email ----
// Admins never set or see a password: each person creates their own with the email an admin added.
function passwordScreens(auth, recheck) {
  // The link in an email comes back to the map. Firebase refuses a site address it doesn't know (a new custom domain),
  // so then the link goes to Firebase's own "confirmed" page instead.
  const back = () => ({ url: location.origin + "/" });
  const withBack = async send => {
    try { await send(back()); }
    catch (e) { if (e && /continue-uri|unauthorized-domain/.test(e.code || "")) await send(undefined); else throw e; }
  };
  const sendConfirm = u => withBack(s => sendEmailVerification(u, s));
  // The email typed in one view follows to the next (Create a password, Forgot password?, Back).
  let typed = "";
  const show = view => {
    const from = shownView;
    const em = from && VIEWS[from] && $(VIEWS[from]).querySelector('input[name="email"]');
    if (em) typed = em.value;
    if (view === "signin") gate("Warehouse map", SIGN_IN_WORDS, { view });
    else if (view === "create") gate("Create a password", "Use the email your office added to the map. Your name shows on the moves you make.", { view });
    else if (view === "forgot") gate("Forgot password?", "We'll email you a link to choose a new one.", { view });
    const to = $(VIEWS[view]).querySelector('input[name="email"]');
    if (to && typed && !to.value) to.value = typed;
    // The cursor goes to the first empty box, or back to the link that opened the view.
    if (view === "signin") { const l = $("gSignIn").querySelector(`[data-gate="${from}"]`); if (l) l.focus(); }
    else { const first = [...$(VIEWS[view]).querySelectorAll("input")].find(i => !i.value) || $(VIEWS[view]).querySelector("input"); if (first) first.focus(); }
  };
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-gate]");
    if (!b) return;
    if (b.dataset.gate === "out") signOut(auth).catch(() => {});
    else show(b.dataset.gate);
  });
  // One press at a time: the button says what's happening and can't be pressed twice.
  const busy = async (btn, words, fn) => {
    if (btn.disabled) return;
    const was = btn.textContent;
    btn.disabled = true; btn.textContent = words;
    try { await fn(); } finally { btn.disabled = false; btn.textContent = was; }
  };
  const refuse = (msgId, input, text) => { say(msgId, text); if (input) input.focus(); };

  $("gSignInForm").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.currentTarget, email = f.elements.email, pw = f.elements.password;
    const bad = signInEmailProblem(email.value);
    if (bad) return refuse("gSignInMsg", email, bad);
    if (!pw.value) return refuse("gSignInMsg", pw, "Type your password.");
    say("gSignInMsg", "");
    busy(f.querySelector('[type="submit"]'), "Signing in…", async () => {
      try { await signInWithEmailAndPassword(auth, cleanEmail(email.value), pw.value); pw.value = ""; }
      catch (x) { refuse("gSignInMsg", pw, authWords(x && x.code, "signIn", navigator.onLine)); }
    });
  });

  $("gCreate").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.currentTarget, name = f.elements.name, email = f.elements.email, pw = f.elements.password;
    for (const [input, bad] of [[name, nameProblem(name.value)], [email, signInEmailProblem(email.value)], [pw, passwordProblem(pw.value)]])
      if (bad) return refuse("gCreateMsg", input, bad);
    say("gCreateMsg", "");
    let cred = null;
    busy(f.querySelector('[type="submit"]'), "Creating…", async () => {
      try { cred = await createUserWithEmailAndPassword(auth, cleanEmail(email.value), pw.value); }
      catch (x) { return refuse("gCreateMsg", x && x.code === "auth/email-already-in-use" ? email : pw, authWords(x && x.code, "create", navigator.onLine)); }
      pw.value = "";
      // Signed in now, not confirmed: Confirm your email shows (onAuthStateChanged). The name is saved on the sign-in
      // before the link is sent, so it's there once the map opens; if that fails, it's kept on this phone and saved
      // when the map opens (check()).
      const typedName = cleanName(name.value);
      try { await updateProfile(cred.user, { displayName: typedName }); }
      catch (x) { try { sessionStorage.setItem("wm-name-" + cred.user.uid, typedName); } catch (y) { /* private mode */ } }
    }).then(() => cred && sendConfirm(cred.user)
      .catch(x => say("gVerifyMsg", authWords(x && x.code, "confirm", navigator.onLine) + " Then press Send it again.")));
  });

  $("gForgot").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.currentTarget, email = f.elements.email;
    const bad = signInEmailProblem(email.value);
    if (bad) return refuse("gForgotMsg", email, bad);
    say("gForgotMsg", "");
    const to = cleanEmail(email.value);
    busy(f.querySelector('[type="submit"]'), "Sending…", async () => {
      try { await withBack(s => sendPasswordResetEmail(auth, to, s)); }
      catch (x) { if (!x || x.code !== "auth/user-not-found") return refuse("gForgotMsg", email, authWords(x && x.code, "reset", navigator.onLine)); }
      // The same words whether or not the email has a password, so nobody learns who can use the map.
      say("gForgotMsg", `If ${to} can use the map, the link is on its way.`, false);
    });
  });

  $("gConfirmed").addEventListener("click", e => busy(e.currentTarget, "Checking…", recheck));
  $("gResend").addEventListener("click", e => busy(e.currentTarget, "Sending…", async () => {
    const u = auth.currentUser;
    if (!u) return;
    try { await sendConfirm(u); say("gVerifyMsg", `Sent again to ${u.email}.`, false); }
    catch (x) { say("gVerifyMsg", authWords(x && x.code, "confirm", navigator.onLine)); }
  }));
}

// ---- errors on phones reach Alvaro (src/errors.js, docs/error-alerts.md) ----
// An error the app didn't catch is kept on this phone (at most KEEP_MAX) and sent to the server part's reportError
// once someone is signed in and online, at most VISIT_MAX a visit. Firebase's functions code is loaded only when there
// is something to send. One the server refuses (a copy without the server part, a stranger) is dropped, not retried.
function reportErrors(app, auth) {
  const KEY = "wm-errors", AGAIN = ["functions/unavailable", "functions/internal", "functions/deadline-exceeded"];
  let kept = [];
  try { kept = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { /* private mode or spoilt: none kept */ }
  if (!Array.isArray(kept)) kept = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch (e) { /* private mode: this visit only */ } };
  const seen = [];
  let sent = 0, sending = false, fns = null;
  async function send() {
    if (sending || !kept.length || sent >= VISIT_MAX || !auth.currentUser || navigator.onLine === false) return;
    sending = true;
    try {
      const F = await import("firebase/functions");
      if (!fns) { fns = F.getFunctions(app); if (EMU) F.connectFunctionsEmulator(fns, "127.0.0.1", 5001); }
      while (kept.length && sent < VISIT_MAX) {
        try { await F.httpsCallable(fns, "reportError", { timeout: 15000 })(kept[0]); }
        catch (e) { if (AGAIN.includes(e && e.code)) return; /* offline or busy: kept for later */ }
        sent++; kept.shift(); save();
      }
    } catch (e) { /* the functions code couldn't load (offline): kept for later */ }
    finally { sending = false; }
  }
  const note = ev => {
    const r = errorReport(ev, { origin: location.origin, page: location.pathname, agent: navigator.userAgent, online: navigator.onLine !== false });
    if (!r || seen.length >= 50 || seen.some(s => sameError(s, r))) return;
    seen.push(r);
    kept = [...kept, r].slice(-KEEP_MAX);
    save(); send();
  };
  addEventListener("error", note);
  addEventListener("unhandledrejection", note);
  addEventListener("online", send);
  onAuthStateChanged(auth, send);
}

// ---- Try the demo (9C, ADR 0026): a demo copy only ----
// The server part (functions/index.js, demoSignIn) answers with a sign-in as the shared demo admin; from there the map
// opens as for anyone (the allowed list, then the map). Firebase's functions code is loaded only on the press.
// The three under it (data-demo) show one part first: Client signs in as a made-up customer's contact, Driver opens the
// driver's page on a trip of the visitor's own, and Billing is the same admin, on the Bills page (its address, #bills).
function demoButton(app, auth) {
  $("gDemo").hidden = false;
  $("acctBuy").hidden = false;
  // Staff sign-in waits behind one link: a buyer needs none of it.
  $("gStaff").hidden = true;
  $("gStaffShow").addEventListener("click", () => { openStaff(); $("gateBtn").focus(); });
  $("gateBtn").classList.remove("go");
  const all = [$("gDemoBtn"), ...document.querySelectorAll("[data-demo]")];
  let fns = null;
  const open = async b => {
    const as = b.dataset.demo || "", words = b === all[0] ? b : b.querySelector("b"), was = words.textContent;
    for (const x of all) x.disabled = true;
    words.textContent = b === all[0] ? "Opening the demo…" : "Opening…"; say("gDemoMsg", "");
    try {
      const F = await import("firebase/functions");
      if (!fns) { fns = F.getFunctions(app); if (EMU) F.connectFunctionsEmulator(fns, "127.0.0.1", 5001); }
      const r = await F.httpsCallable(fns, "demoSignIn", { timeout: 30000 })({ as });
      if (as === "driver") {
        if (!r.data.trip) throw new Error("no trip");
        location.assign("/driver/#" + r.data.trip);
      } else {
        history.replaceState(null, "", as === "billing" ? "#bills" : location.pathname);
        // Last month, which is whole: early in a month this one's bills are almost empty (openBills, src/bills.js).
        if (as === "billing") try { sessionStorage.setItem("wm-demo-lastmonth", "1"); } catch (e) { /* private mode: this month */ }
        await signInWithCustomToken(auth, r.data.token);
      }
    } catch (e) {
      try { sessionStorage.removeItem("wm-demo-lastmonth"); } catch (e2) { /* private mode: never set */ }
      say("gDemoMsg", navigator.onLine === false ? "You're offline. The demo needs a connection." : "The demo couldn't open. Try again in a minute.");
    } finally { for (const x of all) x.disabled = false; words.textContent = was; }
  };
  for (const b of all) b.addEventListener("click", () => open(b));
}
// Once the map opens on a demo copy: what the demo is, once per visit (a reload in the same tab doesn't show it again).
// It is the tour's welcome too: Take the tour or Look around, so no second card follows it.
function showDemoCard(App) {
  try { if (sessionStorage.getItem("wm-demo-seen")) return; sessionStorage.setItem("wm-demo-seen", "1"); } catch (e) { /* private mode: shown each time */ }
  if ($("newsCard")) return;
  const card = document.createElement("aside");
  card.id = "demoCard"; card.className = "newscard"; card.setAttribute("aria-labelledby", "demoTitle");
  const h = Object.assign(document.createElement("h2"), { id: "demoTitle", textContent: "Welcome to the demo" });
  const ul = document.createElement("ul");
  for (const l of ["Every item, customer and person here is made up.", "You're an admin: try scanning, the pick list, the 3D view and Settings.",
    "Others may be trying it too. Everything goes back to the sample at 3 AM (Pacific time) each night."])
    ul.append(Object.assign(document.createElement("li"), { textContent: l }));
  const close = () => { card.remove(); document.body.style.removeProperty("--newsH"); App.tourSeen(); };
  const button = (id, cls, words, press) => Object.assign(document.createElement("button"), { type: "button", className: cls, id, textContent: words, onclick: press });
  const btns = Object.assign(document.createElement("div"), { className: "btns" });
  btns.append(button("demoTour", "btn go", "Take the 2-minute tour", () => { close(); App.startTour("all", { welcome: false }); }), button("demoOk", "btn", "Look around", close));
  card.append(h, ul, btns);
  document.body.appendChild(card);
  document.body.style.setProperty("--newsH", card.offsetHeight + "px");
}

// ---- connection pill: offline, back online, changes waiting, still connecting, or a save that failed ----
// Offline shows at once; coming back shows "Back online" for 3 s; "Connecting…" only if it lasts over 4 s.
const NET = { last: null, wasOffline: false, backUntil: 0, sentAtBack: 0, slowSince: 0, timer: 0 };
function announce(t) { const l = $("netLive"); if (l) { l.textContent = ""; setTimeout(() => { l.textContent = t; }, 50); } }
function showNet(s) {
  if (s) NET.last = s; else s = NET.last;
  if (!s) return;
  const now = Date.now(), b = $("net");
  clearTimeout(NET.timer);
  if (!s.online) { NET.wasOffline = true; NET.backUntil = 0; NET.sentAtBack = Math.max(NET.sentAtBack, s.waiting); }
  else if (NET.wasOffline) { NET.wasOffline = false; NET.backUntil = now + 3000; announce("You're back online."); }
  // Sent while "Back online" still shows: say both together, so the first message isn't cut off.
  if (s.online && NET.sentAtBack && !s.waiting) {
    const sent = NET.sentAtBack === 1 ? "1 change sent." : `${NET.sentAtBack} changes sent.`;
    announce(now < NET.backUntil ? "You're back online. " + sent : sent);
    NET.sentAtBack = 0;
  }
  NET.slowSince = s.online && !s.live ? NET.slowSince || now : 0;
  const back = now < NET.backUntil, slow = NET.slowSince && now - NET.slowSince > 4000;
  let cls = "", text = "", title = "";
  if (s.error) { cls = "err"; text = "Not saved"; title = s.error; }
  else if (!s.online) { cls = "off"; text = s.waiting ? `Offline · ${s.waiting} waiting` : "Offline"; title = "No connection. Changes are kept on this phone and sent when it's back online."; }
  else if (back) { cls = "on"; text = "Back online"; title = "The connection is back." + (s.waiting ? " Sending your changes." : ""); }
  else if (s.waiting) { text = `Sending ${s.waiting}…`; title = "Sending changes."; }
  else if (slow) { cls = "off"; text = "Connecting…"; title = "Online, but the map can't reach the warehouse data yet. Changes are kept on this phone."; }
  // The scanner covers the pill, and its "✓ Moved" looks the same with no signal: it says so itself.
  const sn = $("scanNet"), noSignal = !s.online || slow ? "No signal. Scans are saved on this phone and sent when the signal is back." : "";
  if (sn && sn.textContent !== noSignal) sn.textContent = noSignal;
  b.hidden = !text;
  b.className = "netpill" + (cls ? " " + cls : "");
  b.textContent = text;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.onclick = () => alert(title);
  // Come back when "Back online" ends or "Connecting…" is due.
  const next = back ? NET.backUntil - now : NET.slowSince && !slow ? NET.slowSince + 4001 - now : 0;
  if (next > 0) NET.timer = setTimeout(() => showNet(), next + 20);
  const n = $("syncNote");
  if (n) n.textContent = s.error ? s.error : s.offline ? "Offline. The map shows what this phone last saw; your changes are kept and sent when the connection is back." : "Live: changes from other phones show up within a second or two.";
}

// ---- What's new (8C): a short card, once per phone, listing what the version it just took changed ----
// Lines come from the files in src/whats-new/ (see src/whats-new.js). The number seen is saved as soon as the card shows, so a reload never shows it again.
// No cursor goes to it (a scanner gun types into whatever has the cursor), and it never covers the gate.
const NEWS_KEY = "wm-news";
function showNews(who, knownPhone) {
  let seen = null;
  try { const v = localStorage.getItem(NEWS_KEY); if (v != null && /^\d+$/.test(v)) seen = Number(v); } catch (e) { return; /* private mode: no card */ }
  const { lines, more, mark } = newsToShow(seen, who, knownPhone, WHATS_NEW);
  try { localStorage.setItem(NEWS_KEY, String(mark)); } catch (e) { /* private mode */ }
  const old = $("newsCard"); if (old) old.remove();
  if (!lines.length) return;
  const card = document.createElement("aside");
  card.id = "newsCard"; card.className = "newscard"; card.setAttribute("aria-labelledby", "newsTitle");
  const h = Object.assign(document.createElement("h2"), { id: "newsTitle", textContent: "What's new" });
  const ul = document.createElement("ul");
  for (const l of lines) ul.append(Object.assign(document.createElement("li"), { textContent: l }));
  if (more) ul.append(Object.assign(document.createElement("li"), { className: "newsmore", textContent: more === 1 ? "And 1 more change." : `And ${more} more changes.` }));
  const b = Object.assign(document.createElement("button"), { type: "button", className: "btn", id: "newsOk", textContent: "Got it" });
  b.onclick = () => { card.remove(); document.body.style.removeProperty("--newsH"); };
  card.append(h, ul, b);
  document.body.appendChild(card);
  document.body.style.setProperty("--newsH", card.offsetHeight + "px"); // a toast goes above the card
}

// ---- installable app and updates ----
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener("load", async () => {
    let reg;
    try { reg = await navigator.serviceWorker.register("/sw.js"); } catch (e) { return; }
    const offer = w => {
      if (!w || !navigator.serviceWorker.controller) return;
      let b = $("updbar");
      if (!b) { b = document.createElement("button"); b.id = "updbar"; b.type = "button"; b.className = "updbar"; document.body.appendChild(b); }
      b.textContent = "A new version is ready. Tap to update.";
      b.onclick = () => { b.disabled = true; w.postMessage("skipWaiting"); };
    };
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener("updatefound", () => { const w = reg.installing; w && w.addEventListener("statechange", () => { if (w.state === "installed") offer(w); }); });
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading && $("updbar")) { reloading = true; location.reload(); } });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  });
}
