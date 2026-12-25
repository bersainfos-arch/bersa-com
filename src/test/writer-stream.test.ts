import { afterEach, beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
const getUser = vi.fn();
const geminiCalls = vi.hoisted(() => [] as Array<{ contents: unknown; system: string; options?: unknown }>);

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser }, rpc }),
}));

vi.mock("@/lib/knowledge.server", () => ({ knowledgeContext: async () => "" }));
vi.mock("@/lib/writer.functions", () => ({ ACTIONS: { correct: "Corrige", generate: "Génère" } }));
vi.mock("@/lib/ai/gemini.server", () => ({
  geminiStream: async function* (contents: unknown, system: string, _signal?: unknown, options?: unknown) { geminiCalls.push({ contents, system, options }); yield "Texte académique généré avec rigueur."; },
  GeminiError: class extends Error { constructor(message: string, public status: number) { super(message); } },
}));
vi.mock("@/lib/redaction-center/research.server", () => ({
  researchSources: async () => [{ title: "Source de test", authors: "Auteur et al.", year: 2024, doi: "10.1000/182" }],
}));

import { handleWriterStream } from "@/lib/writer-stream.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  geminiCalls.length = 0;
});

beforeEach(() => {
  // Les tests utilisent un client Supabase simulé : fournir les variables attendues
  // évite que le garde-fou de configuration réelle retourne 503 avant les assertions.
  vi.stubEnv("SUPABASE_URL", "https://test-project.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key");
  getUser.mockResolvedValue({ data: { user: { id: "test-user-id" } }, error: null });
  rpc.mockResolvedValue({ data: null, error: new Error("quota RPC must not be called") });
});

const generationId = "2d931510-d99f-494a-8c67-87feb05e1594";
const request = (body: Record<string, unknown> = { action: "correct", text: "Bonjour" }, authenticated = true) =>
  new Request("https://bersa.test/api/writer", {
    method: "POST",
    headers: authenticated ? { Authorization: "Bearer test-valid-token" } : {},
    body: JSON.stringify(body),
  });

it("permet la génération Gemini sans session Supabase, comme avant le 4 décembre", async () => {
  const result = await handleWriterStream(request({ action: "correct", text: "Texte d'essai" }, false));
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
  expect(rpc).not.toHaveBeenCalled();
});

it("ne bloque pas Gemini lorsqu'un ancien jeton est invalide ou expiré", async () => {
  getUser.mockResolvedValue({ data: { user: null }, error: new Error("invalid session") });
  const result = await handleWriterStream(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toContain("text/event-stream");
  expect(rpc).not.toHaveBeenCalled();
});

it("ne dépend pas du service de quota pour générer", async () => {
  const result = await handleWriterStream(request());
  expect(result.status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
  const stream = await result.text();
  expect(stream).toContain("Texte académique généré avec rigueur.");
  expect(geminiCalls[0]?.options).toMatchObject({ preferDirect: true, grounding: false });
});

it("renvoie les sources documentaires uniquement à un utilisateur authentifié", async () => {
  const result = await handleWriterStream(request({ phase: "research", text: "Impact du droit minier en RDC" }));
  expect(result.status).toBe(200);
  expect(Array.isArray(await result.json())).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
});

it("génère un document sans appeler le quota ni exiger un identifiant", async () => {
  const result = await handleWriterStream(request({ phase: "plan", action: "generate", text: "Plan d'un mémoire en droit constitutionnel" }));
  expect(result.status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
  expect(await result.text()).toContain("Texte académique généré avec rigueur.");
});

it("ignore un ancien identifiant de génération invalide sans bloquer Gemini", async () => {
  const result = await handleWriterStream(request({ phase: "generation", action: "generate", generationId: "ancien-id-invalide", text: "Rédige un mémoire" }));
  expect(result.status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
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
                                                       


it("isole les consignes des boutons Writer des autres clients du même endpoint", async () => {
  const writerResponse = await handleWriterStream(request({ surface: "writer", action: "correct", text: "Texte à corriger" }));
  await writerResponse.text();
  const writerPrompt = JSON.stringify(geminiCalls[geminiCalls.length - 1]?.contents);
  expect(writerPrompt).toContain("Corrige uniquement");

  const otherResponse = await handleWriterStream(request({ action: "correct", text: "Texte d'une autre page" }));
  await otherResponse.text();
  const otherPrompt = JSON.stringify(geminiCalls[geminiCalls.length - 1]?.contents);
  expect(otherPrompt).toContain("DIRECTIVES GÉNÉRALES");
  expect(otherPrompt).not.toContain("Corrige uniquement");
});
 
it("transmet le contexte du document et l'historique à Gemini dans le bon ordre", async () => {
  const result = await handleWriterStream(request({
    surface: "writer",
    action: "correct",
    text: "Corrige ce passage en tenant compte du document.",
    documentContext: "CONTEXTE DOCUMENT : chapitre sur le droit constitutionnel.",
    messages: [
      { role: "user", content: "Explique le contexte précédent." },
      { role: "assistant", content: "Nous parlions du contrôle de constitutionnalité." },
    ],
  }));
  expect(result.status).toBe(200);
  await result.text();

  const contents = geminiCalls[0]?.contents as Array<{ role: string; parts: Array<{ text?: string }> }>;
  expect(contents).toHaveLength(3);
  expect(contents[0]?.role).toBe("user");
  expect(contents[0]?.parts[0]?.text).toContain("Explique le contexte précédent.");
  expect(contents[1]?.role).toBe("model");
  expect(contents[1]?.parts[0]?.text).toContain("contrôle de constitutionnalité");
  expect(contents[2]?.role).toBe("user");
  expect(contents[2]?.parts[0]?.text).toContain("CONTEXTE DU DOCUMENT ACTUEL (référence à respecter");
  expect(contents[2]?.parts[0]?.text).toContain("\\nCONTEXTE DOCUMENT : chapitre sur le droit constitutionnel.");
});
