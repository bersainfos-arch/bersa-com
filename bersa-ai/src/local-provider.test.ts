import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalBersaProvider } from "./local-provider";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("BERSA private inference provider", () => {
  it("rejects an invalid private inference URL", () => {
    expect(() => createLocalBersaProvider({
      baseUrl: "file:///tmp/model",
      model: "bersa-core",
    })).toThrow("BERSA AI server URL must use HTTP or HTTPS.");
  });

  it("rejects credentials embedded in an inference server URL", () => {
    expect(() => createLocalBersaProvider({
      baseUrl: "https://user:password@inference.example.com",
      model: "bersa-core",
      internalToken: "private-test-token",
    })).toThrow("BERSA AI server URL must not contain credentials, query parameters, or fragments.");
  });

  it("rejects query parameters and fragments in an inference server URL", () => {
    for (const baseUrl of [
      "https://inference.example.com?token=secret",
      "https://inference.example.com#private",
    ]) {
      expect(() => createLocalBersaProvider({
        baseUrl,
        model: "bersa-core",
        internalToken: "private-test-token",
      })).toThrow("BERSA AI server URL must not contain credentials, query parameters, or fragments.");
    }
  });

  it("requires HTTPS for remote inference servers", () => {
    expect(() => createLocalBersaProvider({
      baseUrl: "http://inference.example.com",
      model: "bersa-core",
    })).toThrow("Remote BERSA AI server URLs must use HTTPS.");
  });

  it("allows HTTP only for loopback development servers", () => {
    expect(() => createLocalBersaProvider({
      baseUrl: "http://127.0.0.1:8000",
      model: "bersa-core",
    })).not.toThrow();
  });

  it("requires a private token before connecting to a remote inference server", () => {
    expect(() => createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
    })).toThrow("A private internal token is required for remote BERSA AI servers.");
  });

  it("reports ready only when the configured model is actually served", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: "bersa-core" }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });

    await expect(provider.health()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://inference.bersa.internal/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer private-test-token" }),
      }),
    );
  });

  it("does not report ready when the configured model is missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: "another-model" }],
    }), { status: 200, headers: { "content-type": "application/json" } })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });

    await expect(provider.health()).resolves.toBe(false);
  });

  it("sends generation requests to the configured private model", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "Réponse du modèle privé BERSA." } }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal/",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const answer = await provider.generate({
      messages: [{ role: "user", content: "Bonjour" }],
    });

    expect(answer).toBe("Réponse du modèle privé BERSA.");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://inference.bersa.internal/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer private-test-token");
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "bersa-core",
      stream: false,
      messages: [{ role: "user", content: "Bonjour" }],
    });
  });

  it("streams only generated text chunks from the private server", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"BERSA "}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Core"}}]}\n\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));

    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Présente-toi" }],
    })) chunks.push(chunk);

    expect(chunks).toEqual(["BERSA ", "Core"]);
  });


  it("rejects a section when the private model reports output truncation", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"Texte partiel"},"finish_reason":null}]}\n\n' +
          'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
        ));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const chunks: string[] = [];
    await expect(async () => {
      for await (const chunk of provider.stream({
        messages: [{ role: "user", content: "Rédige une section longue" }],
      })) chunks.push(chunk);
    }).rejects.toThrow("atteint sa limite de sortie");
    expect(chunks.join("")).toBe("Texte partiel");
  });

  it("flushes a final SSE event when the upstream omits its trailing newline", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Dernier fragment"}}]}\n\ndata: [DONE]'));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Test de fin de flux" }],
    })) chunks.push(chunk);
    expect(chunks).toEqual(["Dernier fragment"]);
  });

  it("rejects a truncated private stream while preserving its received text", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Texte reçu"}}]}\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const chunks: string[] = [];
    await expect(async () => {
      for await (const chunk of provider.stream({
        messages: [{ role: "user", content: "Test flux tronqué" }],
      })) chunks.push(chunk);
    }).rejects.toThrow("avant le marqueur de fin");
    expect(chunks.join("")).toBe("Texte reçu");
  });

  it("parses CRLF-delimited SSE events", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"CRLF"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Test CRLF" }],
    })) chunks.push(chunk);
    expect(chunks).toEqual(["CRLF"]);
  });

  it("does not expose private tokens in browser-facing model output", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "Réponse sans secret." } }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "never-return-this",
    });
    const answer = await provider.generate({ messages: [{ role: "user", content: "Test" }] });

    expect(answer).toBe("Réponse sans secret.");
    expect(answer).not.toContain("never-return-this");
  });

  it("cancels the private HTTP response body when generation is stopped early", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Premier"}}]}\n\n'));
      },
      cancel() { cancelled = true; },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const provider = createLocalBersaProvider({
      baseUrl: "https://inference.bersa.internal",
      model: "bersa-core",
      internalToken: "private-test-token",
    });
    const iterator = provider.stream({ messages: [{ role: "user", content: "Test annulation" }] });
    expect((await iterator.next()).value).toBe("Premier");
    await iterator.return?.();
    expect(cancelled).toBe(true);
  });

});
