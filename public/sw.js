// Replaced by scripts/precache.mjs after the Vite build.
const CACHE_PREFIX = "tournois-eps-pwa-";
const BUILD = "__BUILD__";
const CACHE_NAME = CACHE_PREFIX + BUILD;
const ASSETS = /* generated */ [];

self.addEventListener("install", (event) => {
  if (!ASSETS.length) {
    event.waitUntil(Promise.reject(new Error("Run npm run build before serving the PWA")));
    return;
  }
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(
    ASSETS.map(path => new Request(new URL(path, self.registration.scope), { cache: "reload" }))
  )));
});

// Let tabs using the previous worker finish before retiring their bundle.
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  const navigation = request.mode === "navigate";
  const url = new URL(request.url);
  const path = "./" + url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!navigation && !ASSETS.includes(path)) return;
  const result = (async () => {
    const cache = await caches.open(CACHE_NAME);
    const key = navigation ? "./index.html" : path;
    const cached = await cache.match(key);
    if (cached) return { response: cached };
    const response = await fetch(new URL(key, self.registration.scope));
    if (!response.ok || response.redirected || response.status === 206) return { response };
    const copy = response.clone();
    return { response, write: cache.put(key, copy).catch(() => {}) };
  })();
  event.respondWith(result.then(item => item.response));
  event.waitUntil(result.then(item => item.write, () => {}));
});
