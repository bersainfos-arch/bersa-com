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
