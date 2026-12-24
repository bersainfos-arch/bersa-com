const BERSA_APP_VERSION = "writer-two-row-selection-2026-12-24-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({ type: "BERSA_APP_UPDATED", version: BERSA_APP_VERSION });
    }
  })());
});
