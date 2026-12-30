const BERSA_APP_VERSION = "__BERSA_BUILD_VERSION__";
const CACHE_PREFIX = "bersa-writer-shell-";
const CACHE_NAME = CACHE_PREFIX + BERSA_APP_VERSION;
const APP_ENTRY = "/";
const PRECACHE_URLS = [
  APP_ENTRY,
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/favicon.png",
];

function isSameOrigin(requestUrl) {
  return requestUrl.origin === self.location.origin;
}

function isApiRequest(pathname) {
  return pathname.startsWith("/api/") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/rest/") ||
    pathname.startsWith("/functions/") ||
    pathname.startsWith("/storage/");
}

function isAppAsset(pathname) {
  return pathname.startsWith("/assets/") ||
    pathname.startsWith("/_build/") ||
    /\.(?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico)$/i.test(pathname) ||
    pathname === "/manifest.webmanifest";
}

async function cacheSuccessfulResponse(cache, request, response) {
  if (!response || !response.ok || response.type === "opaque") return;
  await cache.put(request, response.clone());
}

// Les fichiers du shell (JS, CSS, polices et icônes) sont nécessaires au
// démarrage hors ligne : ils ne doivent jamais être supprimés par la rotation
// des pages consultées. Seules les anciennes pages HTML de navigation sont
// limitées, en conservant les 150 dernières.
async function trimCachedNavigationPages(cache) {
  const keys = await cache.keys();
  const navigationKeys = keys.filter(key => {
    const url = new URL(typeof key === "string" ? key : key.url, self.location.origin);
    return url.origin === self.location.origin &&
      url.pathname !== APP_ENTRY &&
      !isApiRequest(url.pathname) &&
      !isAppAsset(url.pathname);
  });
  if (navigationKeys.length > 150) {
    await Promise.all(navigationKeys
      .slice(0, navigationKeys.length - 150)
      .map(key => cache.delete(key)));
  }
}

async function cacheNavigationResponse(cache, request, response) {
  await cacheSuccessfulResponse(cache, request, response);
  await trimCachedNavigationPages(cache);
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Mettre en cache la page d’entrée ET les scripts/styles qu’elle référence.
    // Sans ces ressources, le HTML seul ne permettrait pas de démarrer hors ligne.
    try {
      const rootResponse = await fetch(APP_ENTRY, { cache: "reload" });
      await cacheSuccessfulResponse(cache, APP_ENTRY, rootResponse);
      if (rootResponse.ok) {
        const html = await rootResponse.clone().text();
        const linkedAssets = Array.from(html.matchAll(/(?:src|href)=["']([^"']+)["']/g), match => match[1])
          .filter(value => value && !value.startsWith("data:") && !value.startsWith("javascript:"));
        await Promise.allSettled(linkedAssets.map(async value => {
          const assetUrl = new URL(value, self.location.origin);
          if (assetUrl.origin !== self.location.origin || !isAppAsset(assetUrl.pathname)) return;
          const response = await fetch(assetUrl.href, { cache: "reload" });
          await cacheSuccessfulResponse(cache, assetUrl.href, response);
        }));
      }
    } catch {
      // Une première installation hors ligne ne doit pas bloquer l’installation du Worker.
    }
    await Promise.allSettled(PRECACHE_URLS.filter(url => url !== APP_ENTRY).map(async url => {
      const response = await fetch(url, { cache: "reload" });
      await cacheSuccessfulResponse(cache, url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({ type: "BERSA_APP_UPDATED", version: BERSA_APP_VERSION });
    }
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!isSameOrigin(url) || isApiRequest(url.pathname)) return;

  if (request.mode === "navigate") {
    // La page d'accueil est une coque SSR sans données privées : la servir depuis
    // le cache évite d'attendre le réseau à chaque lancement de l'application.
    // La version fraîche est récupérée en arrière-plan et remplace le cache.
    const isPlainHome = url.pathname === APP_ENTRY && !url.search;
    const cachePromise = caches.open(CACHE_NAME);
    const cachedHomePromise = isPlainHome
      ? cachePromise.then(cache => cache.match(APP_ENTRY))
      : Promise.resolve(undefined);
    const refreshHomePromise = cachedHomePromise.then(cached => {
      if (!cached) return null;
      return fetch(request, { cache: "no-cache" }).then(async response => {
        const cache = await cachePromise;
        await cacheSuccessfulResponse(cache, APP_ENTRY, response);
        return response;
      }).catch(() => null);
    });
    event.waitUntil(refreshHomePromise.then(() => undefined));

    event.respondWith((async () => {
      const cache = await cachePromise;
      if (isPlainHome) {
        const cachedHome = await cachedHomePromise;
        if (cachedHome) return cachedHome;
      }
      try {
        const response = await fetch(request);
        // Conserver chaque route réellement visitée (Accueil, Rédaction, etc.).
        // Ainsi le mode avion peut rouvrir la dernière route utilisée, pas seulement "/".
        await cacheNavigationResponse(cache, request, response);
        return response;
      } catch {
        const cachedPage = await cache.match(request) || await cache.match(APP_ENTRY);
        if (cachedPage) return cachedPage;
        return new Response(
          "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>BERSA hors ligne</title><body style=\"font:16px system-ui;padding:24px\"><h1>BERSA Writer</h1><p>La connexion est indisponible et la première ouverture de l’application n’a pas encore été mise en cache. Reconnectez-vous une fois pour préparer l’accès hors ligne.</p></body></html>",
          { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 200 },
        );
      }
    })());
    return;
  }

  if (!isAppAsset(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      await cacheSuccessfulResponse(cache, request, response);
      return response;
    } catch {
      return new Response("", { status: 503, statusText: "Hors ligne" });
    }
  })());
});
