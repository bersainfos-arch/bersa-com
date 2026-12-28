const BERSA_APP_VERSION = "__BERSA_BUILD_VERSION__";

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
