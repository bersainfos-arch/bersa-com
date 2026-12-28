import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";

const workerSource = await readFile(resolve(process.cwd(), "public/sw.js"), "utf8");
const editorSource = await readFile(resolve(process.cwd(), "src/components/HomeEditor.tsx"), "utf8");
const localStoreSource = await readFile(resolve(process.cwd(), "src/lib/writer-local-store.ts"), "utf8");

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

  it("garde la sauvegarde locale active sans réseau et reprend la synchronisation au retour", () => {
    expect(editorSource).toContain('if (typeof navigator !== "undefined" && !navigator.onLine)');
    expect(editorSource).toContain("Hors ligne — brouillon conservé sur cet appareil");
    expect(editorSource).toContain('window.addEventListener("offline", onOffline)');
    expect(editorSource).toContain('window.addEventListener("online", onOnline)');
    expect(editorSource).toContain("scheduleCloudSave(0)");
    expect(editorSource).toContain("saveWriterLocalDraft(key, json)");
    expect(editorSource).toContain("await readWriterLocalDraft(draftKey)");
  });

  it("utilise IndexedDB comme stockage local adapté aux documents volumineux", () => {
    expect(localStoreSource).toContain('indexedDB.open(DATABASE_NAME, DATABASE_VERSION)');
    expect(localStoreSource).toContain('database.transaction(STORE_NAME, "readwrite")');
    expect(localStoreSource).toContain('database.transaction(STORE_NAME, "readonly")');
    expect(localStoreSource).toContain("onblocked");
  });
});
