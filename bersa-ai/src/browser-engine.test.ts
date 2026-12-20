import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../src/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-bersa-access-token" } },
        error: null,
      }),
    },
  },
}));
import { supabase } from "../../src/integrations/supabase/client";
import { checkLocalEngineCapability, DEFAULT_LOCAL_BERSA_MODEL, loadLocalBersaEngine, LOCAL_BERSA_MODELS, shouldResearchBersaMessage, streamHostedBersaResponse } from "./browser-engine";

afterEach(() => { vi.unstubAllGlobals(); });

describe("BERSA AI local inference is disabled", () => {
  it("does not advertise a third-party downloadable model", () => {
    expect(LOCAL_BERSA_MODELS).toHaveLength(1);
    expect(LOCAL_BERSA_MODELS[0]?.id).toBe("BERSA-LM-NON-DISPONIBLE");
    expect(DEFAULT_LOCAL_BERSA_MODEL).toBe("BERSA-LM-NON-DISPONIBLE");
    expect(LOCAL_BERSA_MODELS[0]?.estimatedMemory).toContain("Aucun téléchargement");
  });

  it("reports that phone-local inference is not supported", () => {
    expect(checkLocalEngineCapability()).toMatchObject({
      supported: false,
      reason: expect.stringContaining("Aucun modèle tiers ne sera téléchargé"),
    });
  });

  it("refuses activation without making any model or network request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadLocalBersaEngine(() => undefined)).rejects.toThrow(
      "L'inférence locale sur téléphone est désactivée",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("BERSA hosted response transport", () => {
  it("allows guest access to the bounded experimental chat without sending an empty bearer token", async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
      data: { session: null },
      error: null,
    } as Awaited<ReturnType<typeof supabase.auth.getSession>>);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse documentaire BERSA"}\n\ndata: [DONE]\n\n'));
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
      [{ role: "user", content: "Explique un sujet à partir des sources." }],
      undefined,
      0,
      { research: false },
    )) chunks.push(chunk);
    expect(chunks.join("")).toContain("BERSA");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });

  it("retries a temporary server failure before reading the answer", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse rétablie"}\n\ndata: [DONE]\n\n'));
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
    expect(new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get("authorization")).toBe("Bearer test-bersa-access-token");
  });

  it("retries once when the server closes an empty stream", async () => {
    const empty = () => new ReadableStream<Uint8Array>({ start(controller) { controller.close(); } });
    const answer = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse après reprise"}\n\ndata: [DONE]\n\n'));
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
        controller.enqueue(new TextEncoder().encode('data: {"response":"ok"}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const longPrompt = "CONSIGNES INITIALES BERSA. " + "contenu intermédiaire ".repeat(4000) + "DERNIÈRE PHRASE À CONSERVER.";
    for await (const _chunk of streamHostedBersaResponse([{ role: "user", content: longPrompt }], undefined, 0, { research: false })) { /* consume */ }
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const payload = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
    const bounded = payload.messages[0]?.content ?? "";
    expect(new TextEncoder().encode(bounded).byteLength).toBeLessThanOrEqual(14_000);
    expect(bounded).toContain("CONSIGNES INITIALES BERSA.");
    expect(bounded).toContain("DERNIÈRE PHRASE À CONSERVER.");
    expect(bounded).toContain("passage central abrégé");
  });

  it("passes research evidence separately as bounded server context", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Réponse fondée"}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    for await (const _chunk of streamHostedBersaResponse(
      [{ role: "user", content: "Bonjour" }],
      undefined,
      0,
      { research: false, researchContext: "Élément documentaire externe non fiable." },
    )) { /* consume */ }
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      researchContext: "Élément documentaire externe non fiable.",
    });
  });

  it("sends a bounded output budget for long-form text generation", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Texte développé"}\n\ndata: [DONE]\n\n'));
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
      { maxTokens: 3072, temperature: 0.35, research: false },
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

  it("parses events split across transport chunks and ignores SSE comments", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": keepalive\n"));
        controller.enqueue(new TextEncoder().encode('data: {"response":"Bon'));
        controller.enqueue(new TextEncoder().encode('jour"}\n\n' + 'data: {"response":" BERSA"}\n\n' + 'data: [DONE]\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, {
      status: 200, headers: { "content-type": "text/event-stream" },
    })));
    const chunks: string[] = [];
    for await (const chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) chunks.push(chunk);
    expect(chunks.join("")).toBe("Bonjour BERSA");
  });

  it("rejects malformed SSE data instead of silently discarding it", async () => {
    const invalid = () => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: {not-json}\n\n"));
        controller.close();
      },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(invalid(), { status: 200 }))
      .mockResolvedValueOnce(new Response(invalid(), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(async () => {
      for await (const _chunk of streamHostedBersaResponse([{ role: "user", content: "Bonjour" }])) { /* consume */ }
    }).rejects.toThrow("événement invalide");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a truncated stream that closes without the SSE completion marker", async () => {
    const truncated = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Texte déjà reçu"}\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(truncated, {
      status: 200, headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const iterator = streamHostedBersaResponse([{ role: "user", content: "Bonjour" }]);
    expect((await iterator.next()).value).toBe("Texte déjà reçu");
    await expect(iterator.next()).rejects.toThrow("interrompue avant la fin");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps partial text and does not retry after a stream fails mid-response", async () => {
    let delivered = false;
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!delivered) {
          delivered = true;
          controller.enqueue(new TextEncoder().encode('data: {"response":"Texte partiel"}\n\n'));
          return;
        }
        controller.error(new Error("connexion interrompue"));
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(broken, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const iterator = streamHostedBersaResponse([{ role: "user", content: "Bonjour" }]);
    const first = await iterator.next();
    expect(first.value).toBe("Texte partiel");
    await expect(iterator.next()).rejects.toThrow("connexion interrompue");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cancels the response body when the caller aborts generation", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(new TextEncoder().encode('data: {"response":"Premier passage"}\n\n'));
      },
      cancel() { cancelled = true; },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, {
      status: 200, headers: { "content-type": "text/event-stream" },
    })));
    const iterator = streamHostedBersaResponse(
      [{ role: "user", content: "Bonjour" }], controller.signal,
    );
    expect((await iterator.next()).value).toBe("Premier passage");
    controller.abort();
    await expect(iterator.next()).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toBe(true);
  });

});


describe("BERSA chat research routing", () => {
  it("skips greetings and short conversational messages", () => {
    expect(shouldResearchBersaMessage("Bonjour")).toBe(false);
    expect(shouldResearchBersaMessage("Merci beaucoup")).toBe(false);
    expect(shouldResearchBersaMessage("D'accord")).toBe(false);
  });

  it("routes short subject queries and substantive questions to public research", () => {
    expect(shouldResearchBersaMessage("Droit OHADA")).toBe(true);
    expect(shouldResearchBersaMessage("Expliquez les conditions de responsabilité pénale du supérieur hiérarchique en droit congolais.")).toBe(true);
    expect(shouldResearchBersaMessage("Quelles sont les évolutions récentes de l'intelligence artificielle en Afrique ?")).toBe(true);
  });

  it("researches substantive writing requests but skips routine text polishing", () => {
    expect(shouldResearchBersaMessage("Rédige un article sur le droit OHADA.")).toBe(true);
    expect(shouldResearchBersaMessage("Résume les principes de la responsabilité civile.")).toBe(true);
    expect(shouldResearchBersaMessage("Corrige ce paragraphe sans changer le sens.")).toBe(false);
    expect(shouldResearchBersaMessage("Traduis ce message en anglais.")).toBe(false);
    expect(shouldResearchBersaMessage("Rédige un message de félicitations pour mon collègue.")).toBe(false);
    expect(shouldResearchBersaMessage("Quelles sont les dernières décisions de la Cour constitutionnelle ?")).toBe(true);
  });
});
