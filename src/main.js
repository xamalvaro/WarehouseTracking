// Starts the app: sign-in, the allowed-list check, the database connection, then the map (app.js).
import "./style.css";
import { initializeApp, getApps } from "firebase/app";
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut,
  connectAuthEmulator, signInWithCredential
} from "firebase/auth";
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
  doc, getDoc
} from "firebase/firestore";
import * as Sync from "./sync.js";
import { useSaved } from "./floorplan.js";
import { COPY } from "./copy.js";
import { companyOf } from "./company.js";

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

function gate(title, msg, opts = {}) {
  $("gate").hidden = false; document.body.classList.add("locked");
  $("gateTitle").textContent = title; $("gateMsg").textContent = msg;
  $("gateBtn").hidden = !opts.signIn; $("gateOut").hidden = !opts.signOut;
}
function openUp() { $("gate").hidden = true; document.body.classList.remove("locked"); }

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
  let db;
  // Keeps a copy of the map on this phone, so it opens and works without signal.
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { db = getFirestore(app); }
  if (EMU) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    window.__testSignIn = (email, name) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name })));
  }
  $("gateBtn").addEventListener("click", async () => {
    const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(auth, p); }
    catch (e) {
      if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment")) return signInWithRedirect(auth, p);
      if (e && e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request")
        gate("Couldn't sign in", (e.message || "Try again.") + (navigator.onLine ? "" : " You're offline: signing in needs a connection the first time."), { signIn: true });
    }
  });
  $("gateOut").addEventListener("click", () => signOut(auth));

  let started = false, startedUid = "";
  // Not on the allowed list (or taken off it): sign out and show the "not authorized" page.
  async function refuse(email) {
    gate("Not authorized", "This account isn't on the map's allowed list.");
    try { sessionStorage.setItem("wm-refused", email || ""); } catch (x) { /* private mode */ }
    // The company's name for that page (SU:2b): anyone signed in may read it, strangers too. Read here, like the floor
    // plan below, because the map (and src/sync.js) never starts for them. 1.5 seconds at most, else the starting name.
    let co = null, t = 0;
    try { co = await Promise.race([getDoc(doc(db, "meta", "company")).then(s => s.data()), new Promise(r => { t = setTimeout(r, 1500); })]); } catch (x) { /* offline */ }
    clearTimeout(t);
    try { sessionStorage.setItem("wm-company", companyOf(co, COPY.name).name); } catch (x) { /* private mode */ }
    try { await signOut(auth); } catch (x) { /* already signed out */ }
    location.replace("/not-authorized.html");
  }
  // The account menu in the header: Switch account opens Google's account chooser straight from the tap
  // (a popup must come from a tap); if it's blocked, sign out so the sign-in screen offers the chooser.
  document.addEventListener("click", async e => {
    const b = e.target.closest && e.target.closest("[data-acct]");
    if (!b) return;
    if (b.dataset.acct === "out") { await signOut(auth); return; }
    const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(auth, p); }
    catch (x) { if (!x || (x.code !== "auth/popup-closed-by-user" && x.code !== "auth/cancelled-popup-request")) await signOut(auth); }
  });
  onAuthStateChanged(auth, async user => {
    // Signed out, or switched to another account: start again with the new one.
    if (started) { if (!user || user.uid !== startedUid) location.reload(); return; }
    if (!user) return gate("Warehouse map", "Sign in with the Google account your office added to the map.", { signIn: true });
    gate("Checking access…", "Signed in as " + (user.email || "you") + ".");
    const okKey = "wm-ok-" + user.uid;
    let layout = null;
    try {
      // Reading the floor plan doubles as the allowed-list check: the rules refuse anyone not on the list.
      const s = await getDoc(doc(db, "meta", "layout"));
      layout = s.exists() ? s.data() : null;
      try { localStorage.setItem(okKey, "1"); } catch (e) { /* private mode */ }
    } catch (e) {
      if (e && e.code === "permission-denied") {
        try { localStorage.removeItem(okKey); } catch (x) { /* ignore */ }
        return refuse(user.email);
      }
      // Offline: let in someone who has opened the map on this phone before.
      let ok = false; try { ok = localStorage.getItem(okKey) === "1"; } catch (x) { /* ignore */ }
      if (!ok) return gate("No connection", "This phone hasn't opened the map before. Connect to Wi-Fi or data once, then reload.", { signOut: true });
    }
    started = true;
    startedUid = user.uid;
    useSaved(layout);
    gate("Loading the map…", "Getting the latest from the warehouse.");
    Sync.init(db, auth, user);
    const App = await import("./app.js");
    // A refusal only counts while this same account is still signed in (signing out also cuts reading off).
    const L = Sync.listen(App.fromServer, s => {
      if (!s.refused) return showNet(s);
      if (auth.currentUser && auth.currentUser.uid === user.uid) refuse(user.email);
    });
    await Promise.race([L.firstIn, new Promise(r => setTimeout(r, 8000))]);
    App.account(Sync.me(), user.email || "");
    App.start();
    openUp();
    if (EMU) window.__app = { ready: true, peek: App._peek, lists: App._lists };
    if (navigator.onLine) {
      Sync.cleanup().catch(() => {});
    }
    if (settings && settings.firebaseConfig && settings.firebaseConfig.measurementId && !EMU)
      import("firebase/analytics").then(({ isSupported, getAnalytics }) => isSupported().then(ok => ok && getAnalytics(app))).catch(() => {});
  });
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
