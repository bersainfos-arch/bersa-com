import { afterEach, expect, it, vi } from "vitest";
import { geminiText } from "../lib/ai/gemini.server";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("streams Gemini through the linked server connection", async () => {
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "test-connection");
  vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
  vi.stubEnv("GEMINI_API_KEY", "");
  const fetcher = vi.fn().mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"Bonjour BERSA"}}]}\n\ndata: [DONE]\n\n'));
  vi.stubGlobal("fetch", fetcher);
  expect(await geminiText([{ role: "user", parts: [{ text: "Bonjour" }] }])).toBe("Bonjour BERSA");
  expect(fetcher.mock.calls[0]?.[0]).toBe("https://connector-gateway.lovable.dev/udc_gemini_bersa/v1beta/openai/chat/completions");
});

it("restores the historical Lovable Gemini connection priority when both connections exist", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-direct-gemini");
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "test-connection");
  vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
  const fetcher = vi.fn().mockResolvedValue(
    new Response('data: {"choices":[{"delta":{"content":"Réponse via la connexion historique"}}]}\n\ndata: [DONE]\n\n'),
  );
  vi.stubGlobal("fetch", fetcher);
  expect(await geminiText([{ role: "user", parts: [{ text: "Bonjour" }] }])).toBe("Réponse via la connexion historique");
  expect(fetcher.mock.calls[0]?.[0]).toBe("https://connector-gateway.lovable.dev/udc_gemini_bersa/v1beta/openai/chat/completions");
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("X-Connection-Api-Key")).toBe("test-connection");
});

it("uses the direct Gemini API key when Writer explicitly requests it, even if the legacy gateway exists", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-direct-gemini");
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "test-connection");
  vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
  const fetcher = vi.fn().mockResolvedValue(
    new Response('data: {"candidates":[{"content":{"parts":[{"text":"Réponse Gemini directe"}]}}]}\\n\\n'),
  );
  vi.stubGlobal("fetch", fetcher);
  expect(await geminiText(
    [{ role: "user", parts: [{ text: "Bonjour" }] }],
    undefined,
    undefined,
    { preferDirect: true },
  )).toBe("Réponse Gemini directe");
  expect(String(fetcher.mock.calls[0]?.[0])).toContain("generativelanguage.googleapis.com");
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("x-goog-api-key")).toBe("test-direct-gemini");
});

it("accepts the established UDC_GEMINI_BERSA Cloudflare binding name", async () => {
  vi.stubEnv("UDC_GEMINI_BERSA", "test-legacy-connection");
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "");
  vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
  vi.stubEnv("GEMINI_API_KEY", "");
  const fetcher = vi.fn().mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"Connexion active"}}]}\n\ndata: [DONE]\n\n'));
  vi.stubGlobal("fetch", fetcher);
  expect(await geminiText([{ role: "user", parts: [{ text: "Bonjour" }] }])).toBe("Connexion active");
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("X-Connection-Api-Key")).toBe("test-legacy-connection");
});

it("does not expose provider error bodies to callers", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-provider");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":{"message":"private-provider-diagnostic"}}', { status: 401 })));
  await expect(geminiText([{ role: "user", parts: [{ text: "Bonjour" }] }])).rejects.toThrow("Assistant indisponible (401).");
});
it("tries the next free model when one is over quota, without search grounding", async () => {
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "");
  vi.stubEnv("GEMINI_API_KEY", "test-provider");
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response("{}", { status: 429 }))
    .mockResolvedValueOnce(new Response("{}", { status: 404 }))
    .mockResolvedValue(new Response('data: {"candidates":[{"content":{"parts":[{"text":"Repli"}]}}]}\n\n'));
  vi.stubGlobal("fetch", fetcher);
  expect(await geminiText([{ role: "user", parts: [{ text: "Bonjour" }] }])).toBe("Repli");
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetcher.mock.calls[0]?.[1].body).tools).toBeUndefined();
});


it("uses the fast bounded configuration for plan generation", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-provider");
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "");
  vi.stubEnv("LOVABLE_API_KEY", "");
  const fetcher = vi.fn().mockResolvedValue(
    new Response('data: {"candidates":[{"content":{"parts":[{"text":"INTRODUCTION - I. Contexte"}]}}]}\n\n'),
  );
  vi.stubGlobal("fetch", fetcher);
  const { geminiText } = await import("../lib/ai/gemini.server");
  const result = await geminiText(
    [{ role: "user", parts: [{ text: "Créer un plan" }] }],
    "Architecte universitaire",
    undefined,
    {
      grounding: false,
      maxOutputTokens: 4096,
      temperature: 0.2,
      models: ["gemini-flash-lite-latest", "gemini-flash-latest"],
      retryRateLimit: false,
    },
  );
  expect(result).toContain("INTRODUCTION");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0]?.[0])).toContain("/gemini-flash-lite-latest:");
  expect(JSON.parse(fetcher.mock.calls[0]?.[1].body).generationConfig).toEqual({
    temperature: 0.2,
    maxOutputTokens: 4096,
  });
});


it("switches automatically to the secondary Gemini key when the primary key is rate-limited", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-primary-key");
  vi.stubEnv("GEMINI_API_KEY_2", "test-secondary-key");
  vi.stubEnv("UDC_GEMINI_BERSA_API_KEY", "");
  vi.stubEnv("LOVABLE_API_KEY", "");
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response("{}", { status: 429 }))
    .mockResolvedValueOnce(new Response('data: {"candidates":[{"content":{"parts":[{"text":"Rédaction poursuivie avec la clé de secours."}]}}]}\n\n'));
  vi.stubGlobal("fetch", fetcher);

  const result = await geminiText(
    [{ role: "user", parts: [{ text: "Poursuis la rédaction." }] }],
    "Assistant BERSA",
    undefined,
    { models: ["gemini-flash-lite-latest"], retryRateLimit: false },
  );

  expect(result).toContain("clé de secours");
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("x-goog-api-key")).toBe("test-primary-key");
  expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("x-goog-api-key")).toBe("test-secondary-key");
});
