import { describe, expect, it, vi } from "vitest";
import { createBersaNativeComputeHandler } from "./native-compute-handler";
import { createLocalBersaProvider } from "./local-provider";
import type { BersaNativeEngineManager } from "./native-engine-manager";
import type { BersaProvider } from "./types";

function makeManager(
  provider: BersaProvider,
  state: "ready" | "unavailable" = "ready",
  versionId: string | null = state === "ready" ? "v-test" : null,
) {
  return {
    status: () => ({ state, versionId, lastError: null }),
    provider: () => provider,
  } as unknown as BersaNativeEngineManager;
}

function makeProvider(healthy = true): BersaProvider {
  return {
    kind: "self-hosted",
    generate: async () => "not used",
    async *stream() {
      yield "Réponse ";
      yield "BERSA";
    },
    health: async () => healthy,
  };
}

function request(path: string, method = "GET", body?: unknown): Request {
  return new Request("https://compute.internal" + path, {
    method,
    headers: {
      "x-bersa-internal-protocol": "1",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("private BERSA native compute handler", () => {
  it("connects the existing remote HTTP provider to the authenticated native BERSA gateway", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
      internalToken: "private-test-token",
      modelId: "BERSA-LM",
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      return handler(new Request(String(input), init));
    });
    const provider = createLocalBersaProvider({
      baseUrl: "https://compute.internal",
      model: "BERSA-LM",
      internalToken: "private-test-token",
    });

    await expect(provider.health()).resolves.toBe(true);
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Bonjour BERSA" }],
      maxTokens: 32,
    })) chunks.push(chunk);
    expect(chunks.join("")).toBe("Réponse BERSA");
  });

  it("rejects requests without the private protocol marker", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    const response = await handler(new Request("https://compute.internal/internal/bersa-ai/health"));
    expect(response.status).toBe(403);
  });

  it("does not expose OpenAI-compatible routes without remote authentication", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    const response = await handler(new Request("https://compute.internal/v1/models"));
    expect(response.status).toBe(503);
  });

  it("authenticates the remote model-list endpoint and reports the active native model", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
      internalToken: "private-test-token",
      modelId: "BERSA-LM-110M",
    });
    const response = await handler(new Request("https://compute.internal/v1/models", {
      headers: { authorization: "Bearer private-test-token" },
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      data: [{ id: "BERSA-LM-110M", object: "model" }],
    });
  });

  it("rejects an incorrect bearer token before loading the native model", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
      internalToken: "private-test-token",
    });
    const response = await handler(new Request("https://compute.internal/v1/models", {
      headers: { authorization: "Bearer wrong-token" },
    }));
    expect(response.status).toBe(403);
    expect(ensureReady).not.toHaveBeenCalled();
  });

  it("serves authenticated OpenAI-compatible streaming chat from the native runtime", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
      internalToken: "private-test-token",
      modelId: "BERSA-LM",
    });
    const response = await handler(new Request("https://compute.internal/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: "Bearer private-test-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "BERSA-LM",
        stream: true,
        messages: [{ role: "user", content: "Bonjour BERSA" }],
        maxTokens: 32,
      }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain('"content":"Réponse "');
    expect(body).toContain("data: [DONE]");
  });

  it("serves authenticated non-streaming chat for the remote HTTP provider", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
      internalToken: "private-test-token",
    });
    const response = await handler(new Request("https://compute.internal/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: "Bearer private-test-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "BERSA-LM",
        stream: false,
        messages: [{ role: "user", content: "Bonjour BERSA" }],
        maxTokens: 32,
      }),
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      choices: [{ message: { role: "assistant", content: "not used" }, finish_reason: "stop" }],
    });
  });

  it("reports readiness only after the active native provider is healthy", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
    });
    const response = await handler(request("/internal/bersa-ai/health"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ready: true, model: "BERSA-LM", versionId: "v-test" });
    expect(ensureReady).toHaveBeenCalledOnce();
  });

  it("returns HTTP 503 when the loaded provider fails its health check", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider(false)),
      ensureReady: async () => {},
    });
    const response = await handler(request("/internal/bersa-ai/health"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      ready: false,
      model: "",
      versionId: null,
    });
  });

  it("does not report ready without a valid active version identity", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider(), "ready", null),
      ensureReady: async () => {},
    });
    const response = await handler(request("/internal/bersa-ai/health"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      ready: false,
      versionId: null,
    });
  });

  it("returns not-ready when model startup fails", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider(), "unavailable"),
      ensureReady: async () => { throw new Error("private artifact path"); },
    });
    const response = await handler(request("/internal/bersa-ai/health"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ready: false, model: "", versionId: null });
  });

  it("streams the existing chat SSE envelope from the native provider", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    const response = await handler(request("/internal/bersa-ai/chat", "POST", {
      messages: [{ role: "user", content: "Bonjour" }],
      maxTokens: 32,
      temperature: 0.2,
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain('"content":"Réponse "');
    expect(body).toContain('"content":"BERSA"');
    expect(body).toContain("data: [DONE]");
  });

  it("accepts long multi-message context and generation limits supported by the gateway", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    const response = await handler(request("/internal/bersa-ai/chat", "POST", {
      messages: [
        { role: "user", content: "A".repeat(15_000) },
        { role: "assistant", content: "B".repeat(15_000) },
        { role: "user", content: "C".repeat(15_000) },
      ],
      maxTokens: 2048,
      temperature: 0.4,
    }));
    expect(response.status).toBe(200);
  });

  it("accepts case-insensitive JSON content types with charset parameters", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    const response = await handler(new Request("https://compute.internal/internal/bersa-ai/chat", {
      method: "POST",
      headers: {
        "x-bersa-internal-protocol": "1",
        "content-type": "Application/JSON; charset=utf-8",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
    }));
    expect(response.status).toBe(200);
  });

  it("rejects non-JSON content types before parsing the body", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
    });
    const response = await handler(new Request("https://compute.internal/internal/bersa-ai/chat", {
      method: "POST",
      headers: {
        "x-bersa-internal-protocol": "1",
        "content-type": "text/plain",
      },
      body: "{}",
    }));
    expect(response.status).toBe(415);
    expect(ensureReady).not.toHaveBeenCalled();
  });

  it("rejects null and array request payloads without crashing", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
    });
    const nullResponse = await handler(request("/internal/bersa-ai/chat", "POST", null));
    const arrayResponse = await handler(request("/internal/bersa-ai/chat", "POST", []));
    expect(nullResponse.status).toBe(400);
    expect(arrayResponse.status).toBe(400);
    expect(ensureReady).not.toHaveBeenCalled();
  });

  it("rejects malformed message content before starting inference", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
    });
    const response = await handler(request("/internal/bersa-ai/chat", "POST", {
      messages: [{ role: "user", content: " " }],
    }));
    expect(response.status).toBe(400);
    expect(ensureReady).not.toHaveBeenCalled();
  });

  it("rejects out-of-range generation parameters before loading the engine", async () => {
    const ensureReady = vi.fn(async () => {});
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady,
      maximumTokens: 64,
    });
    const response = await handler(request("/internal/bersa-ai/chat", "POST", {
      messages: [{ role: "user", content: "Test" }],
      maxTokens: 65,
      temperature: 2.1,
    }));
    expect(response.status).toBe(400);
    expect(ensureReady).not.toHaveBeenCalled();
  });

  it("enforces request body size limits", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
      maximumRequestBytes: 30,
    });
    const response = await handler(request("/internal/bersa-ai/chat", "POST", {
      messages: [{ role: "user", content: "Cette demande dépasse la limite." }],
    }));
    expect(response.status).toBe(413);
  });

  it("rejects unsupported methods and paths", async () => {
    const handler = createBersaNativeComputeHandler({
      manager: makeManager(makeProvider()),
      ensureReady: async () => {},
    });
    expect((await handler(request("/internal/bersa-ai/chat", "GET"))).status).toBe(405);
    expect((await handler(request("/internal/bersa-ai/unknown"))).status).toBe(404);
  });
});
