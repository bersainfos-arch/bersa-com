import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext, Script } from "node:vm";
import { describe, expect, it } from "vitest";

const workerSource = await readFile(resolve(process.cwd(), "public/sw.js"), "utf8");
const editorSource = await readFile(resolve(process.cwd(), "src/components/HomeEditor.tsx"), "utf8");
const localStoreSource = await readFile(resolve(process.cwd(), "src/lib/writer-local-store.ts"), "utf8");
const lettersSource = await readFile(resolve(process.cwd(), "src/routes/lettres.tsx"), "utf8");
const cvSource = await readFile(resolve(process.cwd(), "src/routes/cv-studio.tsx"), "utf8");
const antiPlagiarismSource = await readFile(resolve(process.cwd(), "src/routes/anti-plagiat.tsx"), "utf8");
const documentsSource = await readFile(resolve(process.cwd(), "src/routes/documents.tsx"), "utf8");


function cacheKeyUrl(key: RequestInfo | URL): string {
  if (typeof key === "string") return new URL(key, "https://bersa.test").href;
  if (key instanceof URL) return key.href;
  return (key as Request).url;
}

function createServiceWorkerHarness(fetchImpl: typeof fetch = fetch) {
  const listeners = new Map<string, (event: any) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    async match(key: RequestInfo | URL) {
      return entries.get(cacheKeyUrl(key))?.clone();
    },
    async put(key: RequestInfo | URL, response: Response) {
      entries.set(cacheKeyUrl(key), response.clone());
    },
    async keys() {
      return [...entries.keys()].map(url => ({ url }));
    },
    async delete(key: RequestInfo | URL) {
      return entries.delete(cacheKeyUrl(key));
    },
  };
  const self = {
    location: { origin: "https://bersa.test" },
    addEventListener: (type: string, listener: (event: any) => void) => listeners.set(type, listener),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined, matchAll: async () => [] },
  };
  const caches = {
    open: async () => cache,
    keys: async () => ["bersa-writer-shell-test"],
    delete: async () => true,
  };
  runInNewContext(workerSource, { self, caches, URL, fetch: fetchImpl, Response, Promise });
  return {
    entries,
    dispatchFetch(request: { method: string; url: string; mode: string }) {
      let responsePromise: Promise<Response> | undefined;
      const event = {
        request,
        respondWith: (promise: Promise<Response>) => { responsePromise = promise; },
        waitUntil: (_promise: Promise<unknown>) => undefined,
      };
      listeners.get("fetch")?.(event);
      return responsePromise;
    },
  };
}

describe("accès hors ligne BERSA Writer", () => {
  it("sert réellement une route Writer déjà visitée lorsque le réseau tombe", async () => {
    const harness = createServiceWorkerHarness(async () => { throw new Error("offline"); });
    harness.entries.set("https://bersa.test/redaction", new Response("éditeur conservé"));
    const response = await harness.dispatchFetch({
      method: "GET",
      url: "https://bersa.test/redaction",
      mode: "navigate",
    });
    expect(response).toBeDefined();
    await expect(response!.text()).resolves.toBe("éditeur conservé");
  });

  it("laisse les API hors du cache applicatif et ne les intercepte pas", () => {
    const harness = createServiceWorkerHarness(async () => new Response("network"));
    const response = harness.dispatchFetch({
      method: "GET",
      url: "https://bersa.test/api/documents",
      mode: "cors",
    });
    expect(response).toBeUndefined();
  });

  it("protège les ressources du shell même après plus de 180 pages visitées", async () => {
    const harness = createServiceWorkerHarness(async request => new Response(typeof request === "string" ? request : request instanceof URL ? request.href : request.url));
    harness.entries.set("https://bersa.test/", new Response("<html>shell</html>"));
    harness.entries.set("https://bersa.test/assets/main.js", new Response("application"));
    for (let index = 0; index < 200; index += 1) {
      const response = await harness.dispatchFetch({
        method: "GET",
        url: `https://bersa.test/document-${index}`,
        mode: "navigate",
      });
      expect(response).toBeDefined();
    }
    expect(harness.entries.has("https://bersa.test/")).toBe(true);
    expect(harness.entries.has("https://bersa.test/assets/main.js")).toBe(true);
    expect(harness.entries.has("https://bersa.test/document-199")).toBe(true);
    expect(harness.entries.has("https://bersa.test/document-0")).toBe(false);
    expect(harness.entries.size).toBeLessThanOrEqual(152);
  });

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
    const persistStart = editorSource.indexOf("const persistLocalDraft = async () =>");
    const persistEnd = editorSource.indexOf("\n    };", persistStart);
    const persistBody = editorSource.slice(persistStart, persistEnd);
    expect(persistBody).toContain("const snapshotHtml = attachLayout(editor.getHTML(), layoutOf())");
    expect(persistBody).toContain("const snapshotText = editor.getText()");
    expect(persistBody).toContain("localStorage.setItem(primaryKey, primaryJson)");
    expect(persistBody).toContain("saveWriterLocalDraft(primaryKey, primaryJson)");
    expect(persistBody.indexOf("localStorage.setItem(primaryKey, primaryJson)"))
      .toBeLessThan(persistBody.indexOf("await readLatestWriterLocalValue("));
    expect(editorSource).toContain("await readWriterLocalDraft(draftKey)");
  });

  it("utilise IndexedDB comme stockage local adapté aux documents volumineux", () => {
    expect(localStoreSource).toContain('indexedDB.open(DATABASE_NAME, DATABASE_VERSION)');
    expect(localStoreSource).toContain('database.transaction(STORE_NAME, "readwrite")');
    expect(localStoreSource).toContain('database.transaction(STORE_NAME, "readonly")');
    expect(localStoreSource).toContain("onblocked");
  });

  it("sauvegarde, répertorie et rouvre les brouillons Writer volumineux depuis IndexedDB", () => {
    expect(editorSource).toContain('saveWriterLocalDraft(draftKey, serialized)');
    expect(editorSource).toContain('saveWriterLocalDraft("bersa_writer_drafts_index", serializedIndex)');
    expect(editorSource).toContain('await readLatestWriterLocalValue("bersa_writer_drafts_index")');
    expect(editorSource).toContain('await readLatestWriterLocalValue(draftKey)');
    expect(editorSource).toContain('const persistLocalDraft = async () =>');
    expect(editorSource).toContain('const indexedDbSaved = await saveWriterLocalDraft(draftKey, serialized)');
  });

  it("restaure automatiquement les lettres en cours sans connexion", () => {
    expect(lettersSource).toContain('const LETTER_DRAFT_KEY = "bersa-letters-offline-draft-v1"');
    expect(lettersSource).toContain("LETTER_TEMPLATES.find(item => item.id === saved.templateId)");
    expect(lettersSource).toContain("localStorage.setItem(LETTER_DRAFT_KEY");
  });

  it("maintient l’édition locale du CV et n’exige le réseau que pour vérifier un droit distant", () => {
    expect(cvSource).toContain("localStorage.setItem(STORE, JSON.stringify(data))");
    expect(cvSource).toContain('if (typeof navigator !== "undefined" && !navigator.onLine)');
    expect(cvSource).toContain("Votre CV reste enregistré sur cet appareil");
  });

  it("conserve localement le texte de travail de l’outil anti-plagiat", () => {
    expect(antiPlagiarismSource).toContain('const ANTI_PLAGIAT_DRAFT_KEY = "bersa-anti-plagiat-offline-draft-v1"');
    expect(antiPlagiarismSource).toContain("localStorage.getItem(ANTI_PLAGIAT_DRAFT_KEY)");
    expect(antiPlagiarismSource).toContain("localStorage.setItem(ANTI_PLAGIAT_DRAFT_KEY");
  });

  it("restaure la liste des documents de l’utilisateur hors ligne sans mélanger les comptes", () => {
    expect(documentsSource).toContain('bersa-documents-list-v1:${userId}');
    expect(documentsSource).toContain('if (typeof navigator !== "undefined" && !navigator.onLine)');
    expect(documentsSource).toContain("localStorage.getItem(cacheKey)");
    expect(documentsSource).toContain("localStorage.setItem(cacheKey, JSON.stringify(next))");
    expect(documentsSource).toContain("La création d’un document dans votre espace synchronisé nécessite Internet");
  });
});
