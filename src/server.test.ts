import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./server";
afterEach(() => {
  vi.restoreAllMocks();
});

describe("BERSA AI Worker binding", () => {
  it("reports unavailable when the AI binding is absent", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      {},
      {},
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "unavailable",
      aiBinding: false,
    });
  });

  it("finds the Cloudflare AI binding from the Worker environment and reports ready", async () => {
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      { AI: { run: vi.fn() } },
      {},
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      aiBinding: true,
    });
  });

  it("falls back to the faster model when the primary model fails before streaming", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse de secours"}\\n\\n'));
        controller.close();
      },
    });
    const run = vi.fn()
      .mockRejectedValueOnce(new Error("Primary model unavailable"))
      .mockResolvedValueOnce(stream);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test", "cf-connecting-ip": "192.0.2.44" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Explique le sujet" }] }),
      }),
      { AI: { run } },
      {},
    );

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toContain("Réponse de secours");
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0]?.[0]).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    expect(run.mock.calls[1]?.[0]).toBe("@cf/meta/llama-3.1-8b-instruct-fast");
  });

  it("uses the Worker AI binding to stream an AI answer", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse BERSA"}\n\n'));
        controller.close();
      },
    });
    const run = vi.fn().mockResolvedValue(stream);
    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
      }),
      { AI: { run } },
      {},
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    await expect(response.text()).resolves.toContain("Réponse BERSA");
    expect(run).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith(
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      expect.objectContaining({ stream: true }),
    );
  });
});
