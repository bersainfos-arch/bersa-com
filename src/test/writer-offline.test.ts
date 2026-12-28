import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";

const workerSource = await readFile(new URL("../../public/sw.js", import.meta.url), "utf8");

describe("accès hors ligne BERSA Writer", () => {
  it("conserve un service worker syntaxiquement valide", () => {
    expect(() => new Script(workerSource)).not.toThrow();
  });

  it("précharge la page d’entrée et les scripts/styles de l’application", () => {
    expect(workerSource).toContain('fetch(APP_ENTRY, { cache: "reload" })');
    expect(workerSource).toContain('html.matchAll(/(?:src|href)=');
    expect(workerSource).toContain("isAppAsset(assetUrl.pathname)");
    expect(workerSource).toContain("await cacheSuccessfulResponse(cache, assetUrl.href, response)");
  });

  it("met en cache chaque route visitée et la restaure avant la page d’accueil", () => {
    expect(workerSource).toContain("await cacheSuccessfulResponse(cache, request, response)");
    expect(workerSource).toContain("await cache.match(request) || await cache.match(APP_ENTRY)");
  });

  it("ne met pas en cache les API ni les requêtes vers d’autres domaines", () => {
    expect(workerSource).toContain("if (!isSameOrigin(url) || isApiRequest(url.pathname)) return;");
    expect(workerSource).toContain('pathname.startsWith("/api/")');
    expect(workerSource).toContain('pathname.startsWith("/storage/")');
  });

  it("reconnaît correctement les extensions des ressources statiques", () => {
    expect(workerSource).toContain("/\\.(?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico)$/i");
    expect(workerSource).not.toContain("/\\\\.(?:js|mjs|css");
  });
});
