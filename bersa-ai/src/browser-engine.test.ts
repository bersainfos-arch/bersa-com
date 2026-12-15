import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOCAL_BERSA_MODEL, LOCAL_BERSA_MODELS, streamHostedBersaResponse } from "./browser-engine";

afterEach(() => { vi.unstubAllGlobals(); });

describe("BERSA AI local model profiles", () => {
  it("offers a lightweight model and a balanced model", () => {
    expect(LOCAL_BERSA_MODELS.map((model) => model.id)).toEqual([
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    ]);
  });

  it("keeps the lightweight 0.5B model as the default for compatible mobile devices", () => {
    expect(LOCAL_BERSA_MODELS.some((model) => model.id === DEFAULT_LOCAL_BERSA_MODEL)).toBe(true);
    expect(DEFAULT_LOCAL_BERSA_MODEL).toBe("Qwen2.5-0.5B-Instruct-q4f16_1-MLC");
  });

  it("provides an estimated download size and guidance for each model", () => {
    for (const model of LOCAL_BERSA_MODELS) {
      expect(model.estimatedMemory.length).toBeGreaterThan(0);
      expect(model.description.length).toBeGreaterThan(0);
    }
  });
});

describe("BERSA hosted response transport", () => {
  it("retries a temporary server failure before reading the answer", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse rétablie"}\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "Service temporairement indisponible" }, { status: 503 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const chunks: string[] = [];
    for await (const chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) chunks.push(chunk);
    expect(chunks.join("")).toBe("Réponse rétablie");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries once when the server closes an empty stream", async () => {
    const empty = () => new ReadableStream<Uint8Array>({ start(controller) { controller.close(); } });
    const answer = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse après reprise"}\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(empty(), { status: 200 }))
      .mockResolvedValueOnce(new Response(answer, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const chunks: string[] = [];
    for await (const chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) chunks.push(chunk);
    expect(chunks.join("")).toBe("Réponse après reprise");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });


  it("does not expose internal diagnostics in the conversation error", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        error: "Moteur momentanément indisponible",
        diagnostic: "Workers AI inference rejected",
      }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        error: "Moteur momentanément indisponible",
        diagnostic: "Workers AI inference rejected",
      }, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(async () => {
      for await (const _chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) { /* consume */ }
    }).rejects.toThrow("Moteur momentanément indisponible");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });


  it("keeps both the instructions and the latest passage when bounding a long prompt", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"ok"}\\n\\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const longPrompt = "CONSIGNES INITIALES BERSA. " + "contenu intermédiaire ".repeat(4000) + "DERNIÈRE PHRASE À CONSERVER.";
    for await (const _chunk of streamHostedBersaResponse([{ role: "user", content: longPrompt }])) { /* consume */ }
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const payload = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
    const bounded = payload.messages[0]?.content ?? "";
    expect(new TextEncoder().encode(bounded).byteLength).toBeLessThanOrEqual(14_000);
    expect(bounded).toContain("CONSIGNES INITIALES BERSA.");
    expect(bounded).toContain("DERNIÈRE PHRASE À CONSERVER.");
    expect(bounded).toContain("passage central abrégé");
  });

  it("sends a bounded output budget for long-form text generation", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Texte développé"}\\n\\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const chunks: string[] = [];
    for await (const chunk of streamHostedBersaResponse(
      [{ role: "user", content: "Rédige une section" }],
      undefined,
      0,
      { maxTokens: 3072, temperature: 0.35 },
    )) chunks.push(chunk);
    expect(chunks.join("")).toBe("Texte développé");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      maxTokens: 3072,
      temperature: 0.35,
    });
  });

  it("reports an empty successful stream after the retry is exhausted", async () => {
    const empty = () => new ReadableStream<Uint8Array>({ start(controller) { controller.close(); } });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(empty(), { status: 200 }))
      .mockResolvedValueOnce(new Response(empty(), { status: 200 })));
    await expect(async () => {
      for await (const _chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) { /* consume */ }
    }).rejects.toThrow("sans fournir de texte");
  });
});
