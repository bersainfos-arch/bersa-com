import { afterEach, beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
const getUser = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser }, rpc }),
}));

vi.mock("@/lib/knowledge.server", () => ({ knowledgeContext: async () => "" }));
vi.mock("@/lib/writer.functions", () => ({ ACTIONS: { correct: "Corrige", generate: "Génère" } }));
vi.mock("@/lib/ai/gemini.server", () => ({
  geminiStream: async function* () { yield "Texte académique généré avec rigueur."; },
  GeminiError: class extends Error { constructor(message: string, public status: number) { super(message); } },
}));
vi.mock("@/lib/redaction-center/research.server", () => ({
  researchSources: async () => [{ title: "Source de test", authors: "Auteur et al.", year: 2024, doi: "10.1000/182" }],
}));

import { handleWriterStream } from "@/lib/writer-stream.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

beforeEach(() => {
  // Les tests utilisent un client Supabase simulé : fournir les variables attendues
  // évite que le garde-fou de configuration réelle retourne 503 avant les assertions.
  vi.stubEnv("SUPABASE_URL", "https://test-project.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key");
  getUser.mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });
  rpc.mockResolvedValue({ data: { ok: true, used: 1, limit: 20 }, error: null });
});

const generationId = "2d931510-d99f-494a-8c67-87feb05e1594";
const request = (body: Record<string, unknown> = { action: "correct", text: "Bonjour" }, authenticated = true) =>
  new Request("https://bersa.test/api/writer", {
    method: "POST",
    headers: authenticated ? { Authorization: "Bearer test-valid-token" } : {},
    body: JSON.stringify(body),
  });

it("refuse les requêtes sans session", async () => {
  const result = await handleWriterStream(request({ action: "correct", text: "Texte d'essai" }, false));
  expect(result.status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
});

it("refuse un jeton invalide ou expiré", async () => {
  getUser.mockResolvedValue({ data: { user: null }, error: new Error("invalid session") });
  const result = await handleWriterStream(request());
  expect(result.status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
});

it("bloque strictement lorsque le quota quotidien est atteint", async () => {
  rpc.mockResolvedValue({ data: { ok: false, used: 20, limit: 20 }, error: null });
  const result = await handleWriterStream(request());
  expect(result.status).toBe(429);
  expect(await result.text()).toContain("(20/20). Renouvellement à 00:00 UTC.");
});

it("échoue de manière sécurisée si le service de quota est indisponible", async () => {
  rpc.mockResolvedValue({ data: null, error: new Error("database timeout") });
  const result = await handleWriterStream(request());
  expect(result.status).toBe(503);
});

it("renvoie les sources documentaires uniquement à un utilisateur authentifié", async () => {
  const result = await handleWriterStream(request({ phase: "research", text: "Impact du droit minier en RDC" }));
  expect(result.status).toBe(200);
  expect(Array.isArray(await result.json())).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
});

it("compte une génération académique via son identifiant idempotent", async () => {
  const result = await handleWriterStream(request({ phase: "plan", action: "generate", generationId, text: "Plan d'un mémoire en droit constitutionnel" }));
  expect(result.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("consume_ai_generation", { _generation_id: generationId });
});

it("refuse une génération académique sans identifiant de session", async () => {
  const result = await handleWriterStream(request({ phase: "generation", action: "generate", text: "Rédige un mémoire" }));
  expect(result.status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it("utilise le quota normal pour les opérations ponctuelles", async () => {
  const result = await handleWriterStream(request());
  expect(result.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("consume_ai_quota");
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
                                                       
