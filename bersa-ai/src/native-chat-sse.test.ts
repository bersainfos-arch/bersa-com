import { describe, expect, it, vi } from "vitest";
import type { BersaGenerationRequest, BersaProvider } from "./types";
import { createBersaNativeSseResponse } from "./native-chat-sse";

function providerFrom(
  streamFactory: BersaProvider["stream"],
): BersaProvider {
  return {
    kind: "self-hosted",
    generate: async () => "unused",
    stream: streamFactory,
    health: async () => true,
  };
}

describe("native BERSA chat SSE adapter", () => {
  it("preserves the existing chat delta and done event format", async () => {
    const stream = vi.fn(async function* () {
      yield "Bonjour ";
      yield "depuis BERSA.";
    });
    const response = createBersaNativeSseResponse(providerFrom(stream), {
      messages: [{ role: "user", content: "Bonjour" }],
      maxTokens: 128,
    });
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const body = await response.text();
    expect(body).toContain('{"choices":[{"delta":{"content":"Bonjour "}}]}');
    expect(body).toContain('{"choices":[{"delta":{"content":"depuis BERSA."}}]}');
    expect(body.trimEnd().endsWith("data: [DONE]")).toBe(true);
    expect(stream).toHaveBeenCalledOnce();
  });

  it("returns a safe SSE error without exposing internal exceptions", async () => {
    const response = createBersaNativeSseResponse(providerFrom(async function* () {
      yield "partiel";
      throw new Error("private bucket key / secret token");
    }), {
      messages: [{ role: "user", content: "Test" }],
    });
    const body = await response.text();
    expect(body).toContain("partiel");
    expect(body).toContain("La génération du texte BERSA a été interrompue");
    expect(body).not.toContain("private bucket key");
    expect(body).not.toContain("secret token");
    expect(body.trimEnd().endsWith("data: [DONE]")).toBe(true);
  });

  it("closes quietly when the request signal is aborted during generation", async () => {
    const controller = new AbortController();
    const stream = vi.fn(async function* (request: BersaGenerationRequest) {
      await new Promise<void>((resolve) => {
        request.signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      throw new DOMException("Aborted", "AbortError");
    });
    const response = createBersaNativeSseResponse(providerFrom(stream), {
      messages: [{ role: "user", content: "Annuler" }],
      signal: controller.signal,
    });
    controller.abort();
    await expect(response.text()).resolves.toBe("");
  });

  it("stops the provider generator when the client cancels the SSE response", async () => {
    let started = false;
    let finalized = false;
    const provider = providerFrom(async function* (request: BersaGenerationRequest) {
      started = true;
      try {
        yield "premier fragment";
        await new Promise<void>((resolve) => {
          request.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
      } finally {
        finalized = true;
      }
    });
    const response = createBersaNativeSseResponse(provider, {
      messages: [{ role: "user", content: "Annuler côté client" }],
    });
    const reader = response.body!.getReader();
    await vi.waitFor(() => expect(started).toBe(true));
    await reader.read();
    await reader.cancel();
    await vi.waitFor(() => expect(finalized).toBe(true));
  });

  it("provides an internal cancellable signal to the provider", async () => {
    const controller = new AbortController();
    let receivedSignal: AbortSignal | undefined;
    const stream = vi.fn(async function* (request: BersaGenerationRequest) {
      receivedSignal = request.signal;
      if (!request.signal?.aborted) yield "ok";
    });
    const response = createBersaNativeSseResponse(providerFrom(stream), {
      messages: [{ role: "user", content: "Test" }],
      signal: controller.signal,
    });
    await response.text();
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal).not.toBe(controller.signal);
  });
});
