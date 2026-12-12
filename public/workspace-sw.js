const cacheName = "plivex-workspace-offline-v1";
const offlinePage = "/workspace-offline.html";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.add(offlinePage)));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== cacheName && key.startsWith("plivex-workspace-offline-")).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate" || new URL(request.url).origin !== self.location.origin) return;
  // Cache only the standalone notice. Workspace records, tokens and client
  // navigations always go to the network and are never replayed by this worker.
  event.respondWith(fetch(request).catch(async () => (
    await caches.match(offlinePage, { cacheName }) || Response.error()
  )));
});
