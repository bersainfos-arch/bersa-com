import { afterEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
const getUser = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser },
    rpc,
  }),
}));

vi.mock("@/lib/knowledge.server", () => ({
  knowledgeContext: async () => "",
}));

vi.mock("@/lib/writer.functions", () => ({
  ACTIONS: { correct: "Corrige", generate: "Génère" },
}));

vi.mock("@/lib/ai/gemini.server", () => ({
  geminiStream: async function* () {
    yield "Texte académique généré avec rigueur.";
  },
  GeminiError: class extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));

vi.mock("@/lib/redaction-center/research.server", () => ({
  researchSources: async () => [
    { title: "Source de test", authors: "Auteur et al.", year: 2024, doi: "10.1000/182" },
  ],
}));

import { handleWriterStream } from "@/lib/writer-stream.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const request = (body: Record<string, unknown> = { action: "correct", text: "Bonjour" }) =>
  new Request("https://bersa.test/api/writer", {
    method: "POST",
    headers: { Authorization: "Bearer test-valid-token" },
    body: JSON.stringify(body),
  });

it("autorise les requêtes sans session en mode direct fluide", async () => {
  const result = await handleWriterStream(
    new Request("https://bersa.test/api/writer", {
      method: "POST",
      body: JSON.stringify({ action: "correct", text: "Texte d'essai" }),
    })
  );
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
});

it("assure la continuité de génération si le jeton est invalide ou expiré", async () => {
  vi.stubEnv("SUPABASE_URL", "https://service.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  getUser.mockResolvedValue({ data: { user: null }, error: new Error("invalid session") });

  const result = await handleWriterStream(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
});

it("bloque strictement lorsque le quota quotidien est atteint", async () => {
  vi.stubEnv("SUPABASE_URL", "https://service.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  getUser.mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });
  rpc.mockResolvedValue({ data: { ok: false, used: 20, limit: 20 }, error: null });

  const result = await handleWriterStream(request());
  expect(result.status).toBe(429);
  expect(await result.text()).toContain("(20/20). Renouvellement à 00:00 UTC.");
});

it("continue la rédaction même si le service de quota rencontre un incident temporaire", async () => {
  vi.stubEnv("SUPABASE_URL", "https://service.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  getUser.mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });
  rpc.mockResolvedValue({ data: null, error: new Error("database timeout") });

  const result = await handleWriterStream(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
});

it("renvoie les sources documentaires en phase de recherche sans consommer le flux", async () => {
  const result = await handleWriterStream(
    request({ phase: "research", text: "Impact du droit minier en RDC" })
  );
  expect(result.status).toBe(200);
  const data = await result.json();
  expect(Array.isArray(data)).toBe(true);
  expect(data[0].title).toBe("Source de test");
});

it("génère le plan d'un mémoire avec le grounding activé", async () => {
  const result = await handleWriterStream(
    request({ phase: "plan", text: "Plan d'un mémoire en droit constitutionnel" })
  );
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
});

it("rejette les requêtes avec un texte vide", async () => {
  const result = await handleWriterStream(request({ text: "   " }));
  expect(result.status).toBe(400);
});

it("refuse les méthodes HTTP autres que POST", async () => {
  const result = await handleWriterStream(
    new Request("https://bersa.test/api/writer", { method: "GET" })
  );
  expect(result.status).toBe(405);
});
                                                       
