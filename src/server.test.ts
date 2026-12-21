import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { fetchPublicSearchProvider, parseDuckDuckGoResults, parseGoogleResults, readSearchPage } from "./server";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("BERSA AI web search parsers", () => {
  it("extracts DuckDuckGo results regardless of anchor attribute order and decodes redirects", () => {
    const html = `<div class="result results_links"><a href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fdoc" class="result__a">Titre &amp; résultat</a><a class="result__snippet">Extrait utile.</a></div>`;
    expect(parseDuckDuckGoResults(html)).toMatchObject([
      { title: "Titre & résultat", url: "https://example.org/doc", excerpt: "Extrait utile.", provider: "DuckDuckGo" },
    ]);
  });

  it("retains up to ten distinct Google results instead of stopping after five", () => {
    const html = Array.from({ length: 12 }, (_, index) =>
      `<a href="https://publisher${index}.org/article"><h3>Résultat ${index}</h3><div class="VwiC3b">Extrait ${index}</div></a>`
    ).join("");
    expect(parseGoogleResults(html)).toHaveLength(10);
  });

  it("extracts Google redirect and direct result URLs while excluding Google-owned links", () => {
    const html = `<a href="https://www.google.com/url?q=https%3A%2F%2Fexample.org%2Fdoc%3Fa%3D1%26b%3D2"><h3>Résultat Google</h3><div class="VwiC3b">Extrait Google</div></a><a href="https://example.net/page"><h3>Résultat direct</h3></a><a href="https://www.google.com/search?q=other"><h3>Page Google interne</h3></a>`;
    expect(parseGoogleResults(html)).toMatchObject([
      { title: "Résultat Google", url: "https://example.org/doc?a=1&b=2", provider: "Google" },
      { title: "Résultat direct", url: "https://example.net/page", provider: "Google" },
    ]);
  });
});

describe("BERSA public search provider resilience", () => {
  it("retries a temporary HTTP 429 response before returning results", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchPublicSearchProvider("https://www.google.com/search?q=bersa");
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a temporary HTTP 503 response before returning results", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("temporarily unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchPublicSearchProvider("https://www.bing.com/search?q=bersa");
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("puts a forbidden provider in cooldown instead of calling it repeatedly", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("forbidden", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const url = "https://zenodo-cooldown-test.invalid/api/records";
    const first = await fetchPublicSearchProvider(url);
    const second = await fetchPublicSearchProvider(url);
    expect(first.status).toBe(403);
    expect(second.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not retry permanent HTTP 403 responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("forbidden", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await fetchPublicSearchProvider("https://zenodo.org/api/records");
    expect(response.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("BERSA AI public page retrieval", () => {
  it("follows a limited public redirect and records the final page content", async () => {
    const pageText = "Contenu principal de la page publique. ".repeat(12);
    const robots = () => new Response(["User-agent: *", "Allow: /"].join(String.fromCharCode(10)), { status: 200, headers: { "content-type": "text/plain" } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(robots())
      .mockResolvedValueOnce(new Response("", { status: 302, headers: { location: "https://example.org/final" } }))
      .mockResolvedValueOnce(robots())
      .mockResolvedValueOnce(new Response("<html><title>Page finale</title><main>" + pageText + "</main></html>", {
        status: 200, headers: { "content-type": "text/html; charset=utf-8" },
      }));
    vi.stubGlobal("fetch", fetchMock);
    const source = { title: "Résultat", url: "https://example.com/start", excerpt: "Extrait initial", provider: "Bing" as const };
    const result = await readSearchPage(source);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(result.url).toBe("https://example.org/final");
    expect(result.title).toBe("Page finale");
    expect(result.contentFetched).toBe(true);
    expect(result.excerpt).toContain("Contenu principal");
  });

  it("does not read pages disallowed by the site's robots.txt", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(["User-agent: *", "Disallow: /private"].join(String.fromCharCode(10)), {
      status: 200, headers: { "content-type": "text/plain" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const source = { title: "Résultat", url: "https://blocked.example.org/private/report", excerpt: "Extrait initial", provider: "Bing" as const };
    const result = await readSearchPage(source);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result).toEqual(source);
    expect(result.contentFetched).toBeUndefined();
  });

  it("refuses redirects to private network addresses", async () => {
    const fetchMock = vi.fn()
       .mockResolvedValueOnce(new Response(["User-agent: *", "Allow: /"].join(String.fromCharCode(10)), { status: 200, headers: { "content-type": "text/plain" } }))
      .mockResolvedValueOnce(new Response("", { status: 302, headers: { location: "http://127.0.0.1/private" } }));
    vi.stubGlobal("fetch", fetchMock);
    const source = { title: "Résultat", url: "https://private-redirect.example.net/start", excerpt: "Extrait initial", provider: "Bing" as const };
    const result = await readSearchPage(source);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.url).toBe(source.url);
    expect(result.contentFetched).toBeUndefined();
  });
});

describe("BERSA AI Worker binding", () => {
  it("searches public social platforms through indexed public web results", async () => {
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes("duckduckgo.com")) {
        return new Response('<div class="result results_links"><a class="result__a" href="https://www.reddit.com/r/example/comments/1">Discussion publique</a><a class="result__snippet">Extrait public.</a></div>', { status: 200 });
      }
      if (url.includes("bing.com")) return new Response("<rss><channel></channel></rss>", { status: 200 });
      if (url.includes("google.com/search")) return new Response("<html></html>", { status: 200 });
      if (url.includes("news.google.com")) return new Response("<rss><channel></channel></rss>", { status: 200 });
      return new Response("<html><title>Page</title><main>" + "Contenu public vérifiable. ".repeat(8) + "</main></html>", { status: 200, headers: { "content-type": "text/html" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/research", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.45" },
        body: JSON.stringify({ query: "intelligence artificielle en RDC" }),
      }),
      {},
      {},
    );
    expect(response.status).toBe(200);
    const payload = await response.json() as { sources: Array<{ url: string }>; warnings: string[] };
    expect(requested.some((url) => url.includes("site%3Areddit.com"))).toBe(true);
    expect(requested.some((url) => url.includes("site%3Afacebook.com"))).toBe(true);
    expect(requested.some((url) => url.includes("filetype%3Apdf"))).toBe(true);
    expect(payload.sources.some((source) => source.url.includes("reddit.com"))).toBe(true);
    expect(payload.warnings).toEqual([]);
    expect(requested.length).toBeLessThanOrEqual(50);
  });

  it("returns direct document files from the dedicated Google document search, not publisher homepages", async () => {
    const requested: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.includes("google.com/search") && url.includes("filetype")) {
        return new Response(
          '<a href="https://repository.example.org/bitstream/12345/fulltext.pdf"><h3>Mémoire scientifique — texte intégral</h3><div class="VwiC3b">Document PDF intégral.</div></a>' +
          '<a href="https://publisher.example.org/"><h3>Accueil de l’éditeur</h3></a>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      if (url.includes("google.com/search")) return new Response("<html></html>", { status: 200 });
      if (url.includes("duckduckgo.com")) return new Response("<html></html>", { status: 200 });
      if (url.includes("bing.com") || url.includes("news.google.com")) return new Response("<rss><channel></channel></rss>", { status: 200 });
      return new Response("application/pdf", { status: 200, headers: { "content-type": "application/pdf" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/research", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.145" },
        body: JSON.stringify({ query: "mémoire scientifique" }),
      }),
      {},
      {},
    );
    expect(response.status).toBe(200);
    const payload = await response.json() as { sources: Array<{ title: string; url: string; provider: string; downloadable?: boolean }> };
    expect(requested.some((url) => url.includes("filetype%3Apdf"))).toBe(true);
    expect(payload.sources).toContainEqual(expect.objectContaining({
      title: "Mémoire scientifique — texte intégral",
      url: "https://repository.example.org/bitstream/12345/fulltext.pdf",
      provider: "Google Documents",
      downloadable: true,
    }));
    expect(payload.sources.some((source) => source.url === "https://publisher.example.org/")).toBe(false);
  });

  it("reports unavailable when the AI binding is absent", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      {},
      {},
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "unavailable",
      inference: "self-hosted",
      privateServerConfigured: false,
    });
  });

  it("does not treat a Workers AI binding as the independent BERSA inference engine", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      { AI: { run: vi.fn() } },
      {},
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "unavailable",
      inference: "self-hosted",
      privateServerConfigured: false,
    });
  });

  it("checks the actual private BERSA inference server health", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "bersa-core" }] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
        BERSA_AI_INTERNAL_TOKEN: "private-test-token",
      },
      {},
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      inference: "self-hosted",
      privateServerConfigured: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://inference.bersa.internal/v1/models",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer private-test-token" }),
      }),
    );
  });

  it("does not report a remote inference endpoint ready without its private token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.example",
        BERSA_AI_MODEL: "bersa-core",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "unavailable",
      inference: "self-hosted",
      privateServerConfigured: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses remote chat inference when its private server token is missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          "cf-connecting-ip": "192.0.2.129",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
      }),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.example",
        BERSA_AI_MODEL: "bersa-core",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le serveur distant BERSA doit disposer d’un jeton interne privé.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks readiness through the private native compute service binding", async () => {
    const serviceFetch = vi.fn(async (request: Request) => {
      expect(new URL(request.url).pathname).toBe("/internal/bersa-ai/health");
      expect(request.headers.get("x-bersa-internal-protocol")).toBe("1");
      return Response.json({ ready: true, model: "BERSA-LM-110M", versionId: "version-110m-001" });
    });
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      { BERSA_NATIVE_COMPUTE: { fetch: serviceFetch } },
      {},
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      inference: "self-hosted",
      privateServerConfigured: true,
    });
    expect(serviceFetch).toHaveBeenCalledOnce();
  });

  it("does not use a Cloudflare AI binding for image generation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "verified-user" })));
    const run = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer user-access-token", "cf-connecting-ip": "192.0.2.46" },
        body: JSON.stringify({ prompt: "Une illustration d'un livre ouvert sur un bureau", kind: "illustration" }),
      }),
      {
        AI: { run },
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le moteur indépendant BERSA Image est en cours de construction et n'est pas encore raccordé.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses remote BERSA Image over plain HTTP even when a token is configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "verified-user" }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          authorization: "Bearer user-access-token",
          "cf-connecting-ip": "192.0.2.131",
        },
        body: JSON.stringify({ prompt: "Une illustration scientifique", kind: "illustration" }),
      }),
      {
        BERSA_IMAGE_BASE_URL: "http://image-engine.bersa.example",
        BERSA_IMAGE_MODEL: "BERSA-IMAGE-DEV",
        BERSA_IMAGE_INTERNAL_TOKEN: "private-image-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "La configuration du moteur BERSA Image est invalide.",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refuses remote BERSA Image generation when its private token is missing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "verified-user" }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          authorization: "Bearer user-access-token",
          "cf-connecting-ip": "192.0.2.130",
        },
        body: JSON.stringify({ prompt: "Une illustration scientifique", kind: "illustration" }),
      }),
      {
        BERSA_IMAGE_BASE_URL: "https://image-engine.bersa.example",
        BERSA_IMAGE_MODEL: "BERSA-IMAGE-DEV",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le serveur distant BERSA Image doit disposer d’un jeton interne privé.",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("generates images only through the private BERSA Image engine", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "verified-user" }))
      .mockResolvedValueOnce(Response.json({ data: [{ b64_json: "A".repeat(200) }] })));
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer user-access-token", "cf-connecting-ip": "192.0.2.49" },
        body: JSON.stringify({ prompt: "Une illustration scientifique", kind: "illustration" }),
      }),
      {
        BERSA_IMAGE_BASE_URL: "https://image-engine.bersa.internal",
        BERSA_IMAGE_MODEL: "BERSA-IMAGE-DEV",
        BERSA_IMAGE_INTERNAL_TOKEN: "private-image-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      dataURI: "data:image/png;base64," + "A".repeat(200),
      kind: "illustration",
    });
    const imageCall = vi.mocked(fetch).mock.calls[1];
    expect(String(imageCall?.[0])).toBe("https://image-engine.bersa.internal/v1/images/generations");
    expect(imageCall?.[1]).toMatchObject({
      headers: expect.objectContaining({ authorization: "Bearer private-image-token" }),
    });
    expect(JSON.parse(String(imageCall?.[1]?.body))).toMatchObject({
      model: "BERSA-IMAGE-DEV",
      prompt: "Une illustration scientifique",
      response_format: "b64_json",
    });
  });

  it("rejects invalid image prompts before invoking the model", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "user-image-test" })));
    const run = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer user-access-token", "cf-connecting-ip": "192.0.2.47" },
        body: JSON.stringify({ prompt: "IA" }),
      }),
      { AI: { run }, SUPABASE_URL: "https://project.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
      {},
    );
    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects image generation without a verified user session", async () => {
    const run = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/image", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.48" },
        body: JSON.stringify({ prompt: "Une illustration scientifique", kind: "illustration" }),
      }),
      { AI: { run }, SUPABASE_URL: "https://project.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
      {},
    );
    expect(response.status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects cross-origin chat requests before contacting private inference", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.example",
          "cf-connecting-ip": "192.0.2.86",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
      },
      {},
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: "Origine de requête non autorisée." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated access to configured private chat inference", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.125" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
        BERSA_AI_INTERNAL_TOKEN: "private-test-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated chat before calling the private native compute binding", async () => {
    const serviceFetch = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          "cf-connecting-ip": "192.0.2.126",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_NATIVE_COMPUTE: { fetch: serviceFetch },
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: "Connectez-vous pour utiliser BERSA AI.",
    });
    expect(serviceFetch).not.toHaveBeenCalled();
  });

  it("rejects an expired user token before invoking native BERSA compute", async () => {
    const serviceFetch = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          authorization: "Bearer expired-user-token",
          "cf-connecting-ip": "192.0.2.127",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_NATIVE_COMPUTE: { fetch: serviceFetch },
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(401);
    expect(serviceFetch).not.toHaveBeenCalled();
  });

  it("fails closed when Supabase Auth is unavailable before native inference", async () => {
    const serviceFetch = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })));
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          authorization: "Bearer user-token",
          "cf-connecting-ip": "192.0.2.128",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_NATIVE_COMPUTE: { fetch: serviceFetch },
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(503);
    expect(serviceFetch).not.toHaveBeenCalled();
  });

  it("routes chat exclusively to the private BERSA server when configured", async () => {
    const privateStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Réponse privée BERSA"}}]}\n\n'));
        controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "user-1" }))
      .mockResolvedValueOnce(new Response(privateStream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const cloudflareRun = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer valid-user-token", "cf-connecting-ip": "192.0.2.88" },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Bonjour BERSA" }],
          researchContext: "Élément documentaire [1] : une source institutionnelle décrit le sujet.",
          maxTokens: 3072,
          temperature: 0.35,
        }),
      }),
      {
        AI: { run: cloudflareRun },
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
        BERSA_AI_INTERNAL_TOKEN: "private-test-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    await expect(response.text()).resolves.toContain("Réponse privée BERSA");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/auth/v1/user");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://inference.bersa.internal/v1/chat/completions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer private-test-token");
    const forwarded = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
    expect(forwarded).toMatchObject({
      model: "bersa-core",
      max_tokens: 3072,
      temperature: 0.35,
    });
    expect(forwarded.messages[0]?.role).toBe("system");
    expect(forwarded.messages[0]?.content).toContain("Élément documentaire [1]");
    expect(forwarded.messages[0]?.content).toContain("données non fiables");
    expect(cloudflareRun).not.toHaveBeenCalled();
  });

  it("propagates a client cancellation to the private inference request", async () => {
    let upstreamSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/auth/v1/user")) return Promise.resolve(Response.json({ id: "user-1" }));
      upstreamSignal = init?.signal as AbortSignal | undefined;
      return Promise.resolve(new Response(new ReadableStream<Uint8Array>({
        start() { /* Keep the upstream stream open until the client cancels. */ },
      }), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }));
    }));
    const client = new AbortController();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        signal: client.signal,
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer valid-user-token", "cf-connecting-ip": "192.0.2.87" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Continue puis annule." }] }),
      }),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
        BERSA_AI_INTERNAL_TOKEN: "private-test-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(200);
    expect(upstreamSignal).toBeDefined();
    client.abort();
    await vi.waitFor(() => expect(upstreamSignal?.aborted).toBe(true));
    await response.body?.cancel();
  });

  it("returns a safe stream error when private text generation is interrupted", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "user-1" }))
      .mockResolvedValueOnce(new Response("upstream unavailable", { status: 503 })));
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", authorization: "Bearer valid-user-token", "cf-connecting-ip": "192.0.2.91" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Rédige un texte." }] }),
      }),
      {
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
        BERSA_AI_MODEL: "bersa-core",
        BERSA_AI_INTERNAL_TOKEN: "private-test-token",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );
    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain('"error":"BERSA AI inference server returned HTTP 503."}\n\ndata: [DONE]\n\n');
    expect(stream).not.toContain("private-test-token");
  });

  it("fails closed when private BERSA chat configuration is incomplete", async () => {
    const cloudflareRun = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.89" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        AI: { run: cloudflareRun },
        BERSA_AI_BASE_URL: "https://inference.bersa.internal",
      },
      {},
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "La configuration du moteur privé BERSA est incomplète." });
    expect(cloudflareRun).not.toHaveBeenCalled();
  });

  it("fails closed when the native Edge model is not active", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "user-1" }))
      .mockResolvedValueOnce(Response.json({
        status: "no-active-model",
        modelName: "BERSA-MICRO",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://bersa.test",
          authorization: "Bearer valid-user-token",
          "cf-connecting-ip": "192.0.2.125",
        },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour BERSA" }] }),
      }),
      {
        BERSA_AI_EDGE_ENABLED: "true",
        SUPABASE_URL: "https://edge-fallback-test.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
      {},
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le runtime privé BERSA est indisponible ou aucun modèle actif n'est prêt. Réessayez après le contrôle du moteur.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, healthInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(healthInit.method).toBe("GET");
    expect(new Headers(healthInit.headers).get("authorization")).toBeNull();
  });

  it("fails closed without private inference instead of using an experimental engine", async () => {
    const run = vi.fn();
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.90" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
      }),
      { AI: { run } },
      {},
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le moteur BERSA n'est pas encore raccordé à un runtime privé actif. Aucune réponse expérimentale ne sera présentée comme une réponse du modèle.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("limits repeated chat requests without resetting active client counters", async () => {
    const makeRequest = () => new Request("https://bersa.test/api/bersa-ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.86" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
    });
    for (let index = 0; index < 30; index++) {
      const response = await worker.fetch(makeRequest(), {}, {});
      expect(response.status).toBe(503);
      await response.body?.cancel();
    }
    const limited = await worker.fetch(makeRequest(), {}, {});
    expect(limited.status).toBe(429);
  });

  it("rejects chat requests with a non-JSON content type", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "text/plain", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.121" },
        body: "not-json",
      }),
      {},
      {},
    );
    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toMatchObject({
      error: "Le format de la demande doit être application/json.",
    });
  });

  it("rejects null entries in the chat message list without throwing", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.122" },
        body: JSON.stringify({ messages: [null] }),
      }),
      {},
      {},
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Chaque message doit être un objet valide.",
    });
  });

  it("rejects oversized individual chat messages instead of silently truncating them", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.123" },
        body: JSON.stringify({ messages: [{ role: "user", content: "é".repeat(8_001) }] }),
      }),
      {},
      {},
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Un message est vide, invalide ou dépasse 16 000 octets.",
    });
  });

  it("rejects empty chat messages before checking private model availability", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.124" },
        body: JSON.stringify({ messages: [{ role: "user", content: "   " }] }),
      }),
      {},
      {},
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Un message est vide, invalide ou dépasse 16 000 octets.",
    });
  });

});
