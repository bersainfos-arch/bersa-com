import { describe, expect, it, vi } from "vitest";
import { createBersaServiceBindingProvider, type BersaServiceBinding } from "./service-binding-provider";

function sseResponse(...chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("BERSA private compute Service Binding provider", () => {
  it("streams text through the private binding without a public API token", async () => {
    const fetch = vi.fn(async (request: Request) => {
      expect(request.url).toBe("https://bersa.internal/internal/bersa-ai/chat");
      expect(request.headers.get("x-bersa-internal-protocol")).toBe("1");
      expect(request.headers.has("authorization")).toBe(false);
      expect(await request.json()).toMatchObject({
        messages: [{ role: "user", content: "Bonjour" }],
        maxTokens: 64,
      });
      return sseResponse(
        'data: {"choices":[{"delta":{"content":"Bonjour "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"BERSA"}}]}\n\n',
        "data: [DONE]\n\n",
      );
    });
    const provider = createBersaServiceBindingProvider({
      service: { fetch } as BersaServiceBinding,
    });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Bonjour" }],
      maxTokens: 64,
    })) chunks.push(chunk);
    expect(chunks).toEqual(["Bonjour ", "BERSA"]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("reports healthy only when the bound BERSA engine is ready", async () => {
    const fetch = vi.fn(async () => Response.json({ ready: true, model: "BERSA-LM-110M", versionId: "version-110m-001" }));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    await expect(provider.health()).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not report ready when the bound engine has no active model", async () => {
    const fetch = vi.fn(async () => Response.json({ ready: false, model: "", versionId: null }));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    await expect(provider.health()).resolves.toBe(false);
  });

  it("does not report ready when the active version identity is missing", async () => {
    const fetch = vi.fn(async () => Response.json({ ready: true, model: "BERSA-LM-110M" }));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    await expect(provider.health()).resolves.toBe(false);
  });

  it("validates requests before contacting the compute service", async () => {
    const fetch = vi.fn();
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    await expect(provider.generate({
      messages: [{ role: "user", content: " " }],
    })).rejects.toThrow("Un message de la conversation est invalide");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps unavailable compute service to a safe BERSA error", async () => {
    const fetch = vi.fn(async () => new Response("private details", { status: 503 }));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    await expect(provider.generate({
      messages: [{ role: "user", content: "Test" }],
    })).rejects.toThrow("Le moteur natif BERSA n'est pas encore disponible");
  });

  it("rejects malformed internal event streams", async () => {
    const fetch = vi.fn(async () => sseResponse("data: not-json\n\n"));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    const chunks: string[] = [];
    await expect(async () => {
      for await (const chunk of provider.stream({
        messages: [{ role: "user", content: "Test" }],
      })) chunks.push(chunk);
    }).rejects.toThrow("Le flux interne BERSA est mal formé");
  });

  it("rejects an incomplete private binding stream after preserving received chunks", async () => {
    const fetch = vi.fn(async () => sseResponse(
      'data: {"choices":[{"delta":{"content":"Fragment privé"}}]}\n\n',
    ));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    const chunks: string[] = [];
    await expect(async () => {
      for await (const chunk of provider.stream({
        messages: [{ role: "user", content: "Test de flux incomplet" }],
      })) chunks.push(chunk);
    }).rejects.toThrow("avant le marqueur de fin");
    expect(chunks.join("")).toBe("Fragment privé");
  });

  it("cancels the bound inference response when the consumer closes early", async () => {
    let cancelled = false;
    const fetch = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Premier"}}]}\n\n'));
      },
      cancel() { cancelled = true; },
    }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const provider = createBersaServiceBindingProvider({ service: { fetch } });
    const iterator = provider.stream({ messages: [{ role: "user", content: "Test annulation" }] });
    expect((await iterator.next()).value).toBe("Premier");
    await iterator.return?.();
    expect(cancelled).toBe(true);
  });

});
