// The driver's page's own worker (DR:1): keeps only this page's files, so it opens again with no signal. The map's
// (src/sw-template.js) would save the whole map on a driver's phone. vite.config.js fills in VERSION and PRECACHE and
// saves it as dist/driver/sw.js, so it is only ever asked about pages under /driver/.
// The page always comes from the network when that answers in time, so nobody is kept on an old version. A new worker takes
// over at once: a page that is open has all its files already.
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;
const CACHE = "driver-" + VERSION, // never "wm-": the map's worker deletes those
  FONTS = "driver-fonts",
  WAIT = 4000; // a weak signal can hang for minutes

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", e => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("driver-") && k !== CACHE && k !== FONTS) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (r.mode === "navigate") e.respondWith(page(r));
  else if (u.origin === location.origin && PRECACHE.includes(u.pathname)) e.respondWith(kept(CACHE, r));
  else if (u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") e.respondWith(kept(FONTS, r));
});
async function page(r) {
  const hit = await caches.match("/driver/", { cacheName: CACHE });
  const net = fetch(r);
  if (!hit) return net;
  return Promise.race([net.catch(() => hit), new Promise(ok => setTimeout(() => ok(hit), WAIT))]);
}
async function kept(name, r) {
  const c = await caches.open(name),
    hit = await c.match(r);
  if (hit) return hit;
  const res = await fetch(r);
  if (res.ok || res.type === "opaque") c.put(r, res.clone());
  return res;
}
