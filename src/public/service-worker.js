const unregister = async () => {
  await self.registration.unregister();

  // Remove caches left behind by any older service worker so stale assets cannot persist.
  try {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map((name) => caches.delete(name)));
  } catch {
    // Cache API unavailable; unregistering is enough.
  }
};

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(unregister());
});
