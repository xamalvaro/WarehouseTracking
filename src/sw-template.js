// The service worker. vite.config.js fills in VERSION and PRECACHE at build time and saves it as dist/sw.js.
// Rules, so nobody gets stuck on an old version:
// - The page itself (index.html) always comes from the network when there is one; the saved copy is only for offline.
// - Built files (/assets/...) have their fingerprint in the name, so a saved copy is always the right one.
// - Database and sign-in traffic is never touched here; Firestore keeps its own offline copy.
// - A new version waits until the person taps "A new version is ready", then takes over and the page reloads.
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;
const CACHE = "wm-" + VERSION, FONTS = "wm-fonts";

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("wm-") && k !== CACHE && k !== FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", e => { if (e.data === "skipWaiting") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    if (/^\/(driver(\/|$)|assets\/driver-)/.test(u.pathname)) return; // the driver's page has its own worker (DR:1)
    if (r.mode === "navigate") { e.respondWith(page(r)); return; }
    if (u.pathname.startsWith("/assets/") || PRECACHE.includes(u.pathname)) { e.respondWith(saved(r)); return; }
    return;
  }
  if (u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") e.respondWith(fonts(r));
});

async function page(r) {
  try {
    const res = await fetch(r);
    // Only the map itself is saved as the offline copy, never another page (like "not authorized").
    if (res.ok && (u => u.pathname === "/" || u.pathname === "/index.html")(new URL(r.url))) (await caches.open(CACHE)).put("/", res.clone());
    return res;
  } catch (e) {
    return (await caches.match("/", { cacheName: CACHE })) || (await caches.match("/")) || new Response("Offline, and this phone has no saved copy of the map yet.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
async function saved(r) {
  const hit = await caches.match(r);
  if (hit) return hit;
  const res = await fetch(r);
  if (res.ok && new URL(r.url).pathname.startsWith("/assets/")) (await caches.open(CACHE)).put(r, res.clone());
  return res;
}
// Fonts: the saved copy right away, refreshed in the background.
async function fonts(r) {
  const c = await caches.open(FONTS), hit = await c.match(r);
  const net = fetch(r).then(res => { if (res.ok || res.type === "opaque") c.put(r, res.clone()); return res; }).catch(() => hit || Response.error());
  return hit || net;
}
