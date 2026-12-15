import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./server";
import { env as cloudflareEnv } from "cloudflare:workers";

const cloudflareBindings = cloudflareEnv as Record<string, unknown>;

afterEach(() => {
  delete cloudflareBindings["AI"];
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

  it("finds the native Cloudflare AI binding and reports ready", async () => {
    cloudflareBindings["AI"] = {
      run: vi.fn(),
    };

    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/health"),
      {},
      {},
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      aiBinding: true,
    });
  });

  it("uses the native binding to stream an AI answer", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse BERSA"}\n\n'));
        controller.close();
      },
    });
    const run = vi.fn().mockResolvedValue(stream);
    cloudflareBindings["AI"] = { run };

    const response = await worker.fetch(
      new Request("https://bersa.test/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://bersa.test" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Bonjour" }] }),
      }),
      {},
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
